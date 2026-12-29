import bcrypt from "bcrypt";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { rolesTable, userRoleTable, usersTable } from "../models";
import { ApiError } from "../utils/ApiError";
import { sendAdminWelcomeEmail } from "../helpers/firstTimeLoginEmail";

type DbOrTx = Pick<typeof db, "select" | "insert" | "delete" | "update">;

export interface CreateUserAccountInput {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    gender: "MALE" | "FEMALE" | "OTHER";
    password: string;
    instituteId: number;
    roleName: string;
    assignedBy?: string | null;
    isActive?: boolean;
    profileImage?: string | null;
    allowSuperAdmin?: boolean;
}

export interface CreatedUserResult {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    instituteId: number;
    isActive: boolean;
    role: string;
}

export async function createUserAccountInTx(
    executor: DbOrTx,
    input: CreateUserAccountInput
): Promise<CreatedUserResult> {
    const email = input.email.trim().toLowerCase();
    const roleName = input.roleName.trim().toUpperCase();

    if (roleName === "SUPER_ADMIN" && !input.allowSuperAdmin) {
        throw new ApiError(403, "You cannot assign the SUPER_ADMIN role via this endpoint");
    }

    const [existingUser] = await executor
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, email))
        .limit(1);

    if (existingUser) {
        throw new ApiError(409, `A user with email "${email}" already exists`);
    }

    const roleWhere =
        roleName === "SUPER_ADMIN"
            ? eq(rolesTable.name, roleName)
            : input.instituteId
              ? and(eq(rolesTable.name, roleName))
              : eq(rolesTable.name, roleName);

    const [targetRole] = await executor
        .select({ id: rolesTable.id, name: rolesTable.name })
        .from(rolesTable)
        .where(roleWhere)
        .limit(1);

    if (!targetRole) {
        throw new ApiError(404, `Role '${roleName}' not found in the database`);
    }

    const saltRounds = Number(process.env.SALT_ROUNDS || 10);
    const passwordHash = await bcrypt.hash(input.password, Number.isFinite(saltRounds) ? saltRounds : 10);

    const [newUser] = await executor
        .insert(usersTable)
        .values({
            firstName: input.firstName.trim(),
            lastName: input.lastName.trim(),
            instituteId: input.instituteId,
            profileImage: input.profileImage || null,
            email,
            phone: input.phone.replace(/\D/g, "").slice(-10) || input.phone.trim().slice(0, 10),
            gender: input.gender,
            password_hash: passwordHash,
            isActive: input.isActive ?? true
        })
        .returning({
            id: usersTable.id,
            firstName: usersTable.firstName,
            lastName: usersTable.lastName,
            email: usersTable.email,
            phone: usersTable.phone,
            instituteId: usersTable.instituteId,
            isActive: usersTable.isActive
        });

    if (!newUser) {
        throw new ApiError(500, "Failed to create user account");
    }

    await executor.insert(userRoleTable).values({
        userId: newUser.id,
        roleId: targetRole.id,
        assignedBy: input.assignedBy || newUser.id
    });

    return {
        ...newUser,
        role: targetRole.name
    };
}

export async function sendWelcomeEmailSafely(params: {
    email: string;
    fullName: string;
    temporaryPassword: string;
    roleName: string;
    schoolName: string;
}): Promise<boolean> {
    try {
        const res = await sendAdminWelcomeEmail(params);
        return Boolean(res?.success);
    } catch (err) {
        console.error("Non-blocking welcome email failure:", err);
        return false;
    }
}
