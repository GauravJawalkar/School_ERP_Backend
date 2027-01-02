import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 20,
    connectionTimeoutMillis: 30_000,
    idleTimeoutMillis: 20_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000
});

pool.on("error", (err) => {
    console.error("Unexpected PostgreSQL pool error:", err.message);
});

export const db = drizzle({ client: pool });

const TRANSIENT_DB_CODES = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EPIPE",
    "57P01", // admin_shutdown
    "57P02", // crash_shutdown
    "57P03", // cannot_connect_now
    "08000", // connection_exception
    "08003", // connection_does_not_exist
    "08006"  // connection_failure
]);

/**
 * Detects transient PostgreSQL / network connection errors (including errors
 * wrapped by Drizzle ORM on `.cause`).
 */
export function isDatabaseConnectionError(err: unknown): boolean {
    if (!err || typeof err !== "object") return false;
    const anyErr = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
    const code = anyErr.code || anyErr.cause?.code;
    if (code && TRANSIENT_DB_CODES.has(code)) return true;

    const combined = `${anyErr.message || ""} ${anyErr.cause?.message || ""}`.toLowerCase();
    return (
        combined.includes("connection terminated") ||
        combined.includes("connection timeout") ||
        combined.includes("timeout exceeded when trying to connect") ||
        combined.includes("failed to connect") ||
        combined.includes("client has encountered a connection error")
    );
}

/**
 * Extracts the real underlying Postgres/network error code and message
 * from Drizzle-wrapped errors (which hide the root error on `.cause`).
 */
export function getDatabaseErrorSummary(err: unknown): string {
    if (!err || typeof err !== "object") return String(err);
    const anyErr = err as {
        code?: string;
        message?: string;
        cause?: { code?: string; message?: string; cause?: { code?: string; message?: string } };
    };
    const root = anyErr.cause?.cause || anyErr.cause || anyErr;
    const code = root.code || anyErr.cause?.code || anyErr.code || "UNKNOWN";
    const msg = root.message || anyErr.cause?.message || anyErr.message || "Unknown DB error";
    return `[${code}] ${msg}`;
}

export async function verifyDatabaseConnection(): Promise<boolean> {
    try {
        const client = await pool.connect();
        client.release();
        console.log("PostgreSQL connection verified");
        return true;
    } catch (err: any) {
        console.error(
            `PostgreSQL connection failed (${err?.code || "UNKNOWN"}): ${err?.message || err}. Ensure PostgreSQL is running and DATABASE_URL is correct.`
        );
        return false;
    }
}
