import type { Response } from "express";
import { eq } from "drizzle-orm";
import { db, isDatabaseConnectionError } from "../db";
import { usersTable } from "../models";

export type UserAccountStatus = "ACTIVE" | "DEACTIVATED" | "REMOVED";

const TTL_MS = 30_000; // 30s hot cache; invalidated immediately on any status change / delete
const MAX_CACHE_ENTRIES = 5_000;

const cache = new Map<string, { status: UserAccountStatus; expiresAt: number }>();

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
}

/**
 * Checks whether a user still exists and is active.
 * Uses a 30s in-memory TTL cache (write-through invalidated on every deactivate/delete)
 * so normal requests add zero DB overhead while revocations take effect immediately.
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
    }

    let row: { isActive: boolean } | undefined;
    try {
        [row] = await db
            .select({ isActive: usersTable.isActive })
            .from(usersTable)
            .where(eq(usersTable.id, userId))
            .limit(1);
    } catch (err) {
        if (!isDatabaseConnectionError(err)) throw err;
        // One brief retry lets pg-pool replace a dropped/stale idle TCP socket
        await new Promise((resolve) => setTimeout(resolve, 250));
        [row] = await db
            .select({ isActive: usersTable.isActive })
            .from(usersTable)
            .where(eq(usersTable.id, userId))
            .limit(1);
    }

    const status: UserAccountStatus = !row
        ? "REMOVED"
        : row.isActive
          ? "ACTIVE"
          : "DEACTIVATED";

    setUserStatusCache(userId, status);
    return status;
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
