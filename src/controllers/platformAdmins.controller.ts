import type { Request, Response } from "express";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db } from "../db";
import { instituteProfileTable, rolesTable, userRoleTable, usersTable } from "../models";
import { superAdmin } from "../constants/auth.constants";
import type { TokenUser } from "../interface";
import { ApiError } from "../utils/ApiError";
import {
    createUserAccountInTx,
    sendWelcomeEmailSafely
} from "../services/onboarding.service";
import { invalidateUserStatusCache } from "../helpers/userStatusCache";

export const listSuperAdmins = async (_req: Request, res: Response) => {
    const rows = await db
        .select({
            id: usersTable.id,
            firstName: usersTable.firstName,
            lastName: usersTable.lastName,
            email: usersTable.email,
            phone: usersTable.phone,
            gender: usersTable.gender,
            isActive: usersTable.isActive,
            createdAt: usersTable.createdAt
        })
        .from(usersTable)
        .innerJoin(userRoleTable, eq(userRoleTable.userId, usersTable.id))
        .innerJoin(rolesTable, eq(userRoleTable.roleId, rolesTable.id))
        .where(eq(rolesTable.name, superAdmin))
        .orderBy(desc(usersTable.createdAt));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched platform administrators",
        data: rows
    });
};

export const createSuperAdminAccount = async (req: Request, res: Response) => {
    const { firstName, lastName, email, phone, gender, password, sendWelcomeEmail } = req.body;
    const tokenUser =
        req.user && typeof req.user !== "string" && "id" in req.user
            ? (req.user as TokenUser)
            : null;
    const assignedBy = tokenUser?.id ?? null;

    // users.instituteId is NOT NULL in PostgreSQL: anchor platform admin to creator's institute or first institute
    let anchorInstituteId = tokenUser?.instituteId ? Number(tokenUser.instituteId) : 0;
    if (!anchorInstituteId) {
        const [firstInst] = await db
            .select({ id: instituteProfileTable.id })
            .from(instituteProfileTable)
            .orderBy(asc(instituteProfileTable.id))
            .limit(1);
        if (!firstInst) {
            throw new ApiError(
                400,
                "At least one institute record must exist before creating a SUPER_ADMIN account"
            );
        }
        anchorInstituteId = firstInst.id;
    }

    const created = await db.transaction(async (tx) => {
        return createUserAccountInTx(tx, {
            firstName,
            lastName,
            email,
            phone,
            gender,
            password,
            instituteId: anchorInstituteId,
            roleName: superAdmin,
            assignedBy,
            isActive: true,
            allowSuperAdmin: true
        });
    });

    const emailSent = sendWelcomeEmail
        ? await sendWelcomeEmailSafely({
              email: created.email,
              fullName: `${created.firstName} ${created.lastName}`.trim(),
              temporaryPassword: password,
              roleName: superAdmin,
              schoolName: "School ERP Platform"
          })
        : false;

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Platform administrator created successfully",
        data: { admin: created, emailSent }
    });
};

export const updateSuperAdminStatus = async (req: Request, res: Response) => {
    const targetId = String(req.params.id);
    const { isActive } = req.body;
    const currentUserId =
        req.user && typeof req.user !== "string" && "id" in req.user
            ? (req.user as TokenUser).id
            : null;

    if (currentUserId && targetId === currentUserId && !isActive) {
        throw new ApiError(400, "You cannot deactivate your own active administrator account");
    }

    const [target] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .innerJoin(userRoleTable, eq(userRoleTable.userId, usersTable.id))
        .innerJoin(rolesTable, eq(userRoleTable.roleId, rolesTable.id))
        .where(and(eq(usersTable.id, targetId), eq(rolesTable.name, superAdmin)))
        .limit(1);

    if (!target) {
        throw new ApiError(404, "Platform administrator not found");
    }

    if (!isActive) {
        const [otherActive] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .innerJoin(userRoleTable, eq(userRoleTable.userId, usersTable.id))
            .innerJoin(rolesTable, eq(userRoleTable.roleId, rolesTable.id))
            .where(
                and(
                    eq(rolesTable.name, superAdmin),
                    eq(usersTable.isActive, true),
                    ne(usersTable.id, targetId)
                )
            )
            .limit(1);

        if (!otherActive) {
            throw new ApiError(400, "At least one active SUPER_ADMIN account must remain");
        }
    }

    const [updated] = await db
        .update(usersTable)
        .set({ isActive })
        .where(eq(usersTable.id, targetId))
        .returning({
            id: usersTable.id,
            firstName: usersTable.firstName,
            lastName: usersTable.lastName,
            email: usersTable.email,
            isActive: usersTable.isActive
        });

    invalidateUserStatusCache(targetId);

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Administrator ${isActive ? "activated" : "deactivated"} successfully`,
        data: updated
    });
};
