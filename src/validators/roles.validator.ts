import { z } from "zod";
import { positiveInt, trimmedString } from "./common.validator";

export const createRoleSchema = {
    body: z
        .object({
            name: trimmedString("Role name", 2, 100),
            description: z.string().trim().max(300).optional(),
            permissionIds: z.array(positiveInt).optional(),
            permissions: z.array(z.union([z.string(), positiveInt])).optional()
        })
        .passthrough()
};

export const updateRolePermissionsSchema = {
    body: z
        .object({
            roleId: positiveInt,
            permissionIds: z.array(positiveInt).optional(),
            permissions: z.array(z.union([z.string(), positiveInt])).optional()
        })
        .passthrough()
};

export const deleteRoleSchema = {
    body: z
        .object({
            roleId: positiveInt.optional(),
            id: positiveInt.optional()
        })
        .passthrough()
        .refine((d) => Boolean(d.roleId || d.id), "Role ID is required")
};
