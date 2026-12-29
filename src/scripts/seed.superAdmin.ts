import { db } from "../db";
import { asc, eq } from "drizzle-orm";
import { instituteProfileTable, usersTable } from "../models";
import { superAdmin } from "../constants/auth.constants";
import { createUserAccountInTx } from "../services/onboarding.service";

/**
 * Idempotent CLI bootstrap script for creating the initial SUPER_ADMIN account.
 * Reads credentials safely from environment variables — never hardcode secrets.
 *
 * Required env vars:
 *   SUPER_ADMIN_EMAIL
 *   SUPER_ADMIN_PASSWORD
 * Optional env vars:
 *   SUPER_ADMIN_FIRST_NAME (default: "Platform")
 *   SUPER_ADMIN_LAST_NAME  (default: "Admin")
 *   SUPER_ADMIN_PHONE      (default: "9999999999")
 *
 * Run: bun --env-file=.env src/scripts/seed.superAdmin.ts
 */
async function seedSuperAdmin() {
    const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.SUPER_ADMIN_PASSWORD?.trim();
    const firstName = process.env.SUPER_ADMIN_FIRST_NAME?.trim() || "Platform";
    const lastName = process.env.SUPER_ADMIN_LAST_NAME?.trim() || "Admin";
    const phone = process.env.SUPER_ADMIN_PHONE?.trim() || "9999999999";

    if (!email || !password) {
        throw new Error(
            "Missing SUPER_ADMIN_EMAIL or SUPER_ADMIN_PASSWORD environment variables."
        );
    }
    if (password.length < 8) {
        throw new Error("SUPER_ADMIN_PASSWORD must be at least 8 characters long.");
    }

    const [existing] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, email))
        .limit(1);

    if (existing) {
        console.log(`SUPER_ADMIN already exists for ${email}. Skipping.`);
        return;
    }

    let anchorInstituteId = process.env.SUPER_ADMIN_INSTITUTE_ID
        ? Number(process.env.SUPER_ADMIN_INSTITUTE_ID)
        : 0;
    if (!anchorInstituteId) {
        const [firstInst] = await db
            .select({ id: instituteProfileTable.id })
            .from(instituteProfileTable)
            .orderBy(asc(instituteProfileTable.id))
            .limit(1);
        if (!firstInst) {
            throw new Error(
                "No institute exists yet. Create an initial institute row or set SUPER_ADMIN_INSTITUTE_ID."
            );
        }
        anchorInstituteId = firstInst.id;
    }

    const created = await db.transaction(async (tx) =>
        createUserAccountInTx(tx, {
            firstName,
            lastName,
            email,
            phone,
            gender: "OTHER",
            password,
            instituteId: anchorInstituteId,
            roleName: superAdmin,
            isActive: true,
            allowSuperAdmin: true
        })
    );

    console.log(`Created SUPER_ADMIN account: ${created.email} (id: ${created.id})`);
}

if (require.main === module) {
    seedSuperAdmin()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error("Failed to seed SUPER_ADMIN:", err?.message || err);
            process.exit(1);
        });
}

export { seedSuperAdmin };
