import type { Response } from "express";
import { eq } from "drizzle-orm";
import { db, isDatabaseConnectionError } from "../db";
import { usersTable } from "../models";

export type UserAccountStatus = "ACTIVE" | "DEACTIVATED" | "REMOVED";

const TTL_MS = 30_000; // 30s hot cache; invalidated immediately on any status change / delete
const MAX_CACHE_ENTRIES = 5_000;
const RETRY_DELAYS_MS = [500, 1500] as const;

const cache = new Map<string, { status: UserAccountStatus; expiresAt: number }>();
const inFlight = new Map<string, Promise<UserAccountStatus>>();

function pruneIfNeeded() {
    if (cache.size < MAX_CACHE_ENTRIES) return;
    const now = Date.now();
    for (const [key, entry] of cache.entries()) {
        if (entry.expiresAt <= now) cache.delete(key);
    }
    if (cache.size >= MAX_CACHE_ENTRIES) {
        cache.clear();
    }
}

export function setUserStatusCache(userId: string, status: UserAccountStatus) {
    if (!userId) return;
    pruneIfNeeded();
    cache.set(userId, { status, expiresAt: Date.now() + TTL_MS });
}

export function invalidateUserStatusCache(userId?: string | null) {
    if (!userId) return;
    cache.delete(userId);
    // Drop any in-flight lookup so stale pre-change results never repopulate the cache
    inFlight.delete(userId);
}

async function fetchUserAccountStatusWithRetry(userId: string): Promise<UserAccountStatus> {
    let row: { isActive: boolean } | undefined;
    let lastError: unknown;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
            [row] = await db
                .select({ isActive: usersTable.isActive })
                .from(usersTable)
                .where(eq(usersTable.id, userId))
                .limit(1);
            return !row ? "REMOVED" : row.isActive ? "ACTIVE" : "DEACTIVATED";
        } catch (err) {
            if (!isDatabaseConnectionError(err) || attempt === RETRY_DELAYS_MS.length) {
                throw err;
            }
            lastError = err;
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        }
    }

    throw lastError;
}

/**
 * Checks whether a user still exists and is active.
 * - 30s in-memory TTL cache (write-through invalidated on every deactivate/delete)
 * - In-flight promise deduplication so concurrent requests share one DB query
 * - Bounded retry backoff on transient DB / Neon cold-start errors
 */
export async function getUserAccountStatus(
    userId: string,
    options?: { bypassCache?: boolean }
): Promise<UserAccountStatus> {
    if (!userId) return "REMOVED";

    if (!options?.bypassCache) {
        const cached = cache.get(userId);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.status;
        }
        const pending = inFlight.get(userId);
        if (pending) {
            return pending;
        }
    }

    const request = fetchUserAccountStatusWithRetry(userId);
    inFlight.set(userId, request);

    try {
        const status = await request;
        // Only cache if this lookup wasn't invalidated while in flight
        if (inFlight.get(userId) === request) {
            setUserStatusCache(userId, status);
        }
        return status;
    } finally {
        if (inFlight.get(userId) === request) {
            inFlight.delete(userId);
        }
    }
}

export function clearAuthCookies(res: Response) {
    const isProd = process.env.NODE_ENV === "production";
    const opts = {
        httpOnly: true,
        secure: isProd,
        sameSite: (isProd ? "none" : "lax") as "none" | "lax"
    };
    res.clearCookie("accessToken", opts);
    res.clearCookie("refreshToken", opts);
}

export function rejectInactiveAccount(res: Response, status: UserAccountStatus) {
    clearAuthCookies(res);
    if (status === "REMOVED") {
        return res.status(401).json({
            success: false,
            status: 401,
            code: "ACCOUNT_REMOVED",
            message: "Your account no longer exists. Please sign in again."
        });
    }
    return res.status(403).json({
        success: false,
        status: 403,
        code: "ACCOUNT_DEACTIVATED",
        message: "Your account has been deactivated. Please contact your administrator."
    });
}
