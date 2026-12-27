import { z } from "zod";
import { positiveInt, trimmedString } from "./common.validator";

export const assignCustomRoleSchema = {
    body: z
        .object({
            userId: trimmedString("User ID", 1, 128),
            roleId: positiveInt.optional(),
            roleName: z.string().trim().max(100).optional()
        })
        .passthrough()
        .refine((d) => Boolean(d.roleId || d.roleName), "Role ID or Role Name is required")
};

export const modifyRolePermissionsSchema = {
    body: z
        .object({
            roleId: positiveInt.optional(),
            roleName: z.string().trim().max(100).optional(),
            permissions: z.array(z.union([z.string(), positiveInt])).optional(),
            permissionIds: z.array(positiveInt).optional(),
            permissionSlugs: z.array(z.string()).optional()
        })
        .passthrough()
};

export const updateRoleNameSchema = {
    body: z
        .object({
            roleId: positiveInt.optional(),
            id: positiveInt.optional(),
            name: trimmedString("Role name", 2, 100).optional(),
            newRoleName: trimmedString("New role name", 2, 100).optional()
        })
        .passthrough()
};
