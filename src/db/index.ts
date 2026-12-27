import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000
});

pool.on("error", (err) => {
    console.error("Unexpected PostgreSQL pool error:", err.message);
});

export const db = drizzle({ client: pool });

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
