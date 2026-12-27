import { z } from "zod";
import {
    emailSchema,
    genderSchema,
    idParamSchema,
    passwordSchema,
    phoneSchema,
    positiveInt,
    slugParamSchema,
    trimmedString
} from "./common.validator";

export const createSchoolAdminSchema = {
    body: z
        .object({
            firstName: trimmedString("First name", 1, 100),
            lastName: trimmedString("Last name", 1, 100),
            email: emailSchema,
            phone: phoneSchema,
            gender: genderSchema.optional(),
            password: passwordSchema.optional(),
            instituteId: positiveInt,
            roleName: z.string().trim().max(100).optional(),
            isActive: z.boolean().optional()
        })
        .passthrough()
};

export const createClassSchema = {
    body: z
        .object({
            className: trimmedString("Class name", 1, 60),
            board: z.string().trim().max(60).optional(),
            academicYearId: positiveInt,
            capacity: positiveInt.nullable().optional(),
            orderIndex: z.coerce.number().int().min(0).nullable().optional(),
            instituteId: positiveInt.optional()
        })
        .passthrough()
};

export const updateClassSchema = {
    params: idParamSchema,
    body: z
        .object({
            className: trimmedString("Class name", 1, 60).optional(),
            board: z.string().trim().max(60).optional(),
            academicYearId: positiveInt.optional(),
            capacity: positiveInt.nullable().optional(),
            orderIndex: z.coerce.number().int().min(0).nullable().optional()
        })
        .passthrough()
};

export const createSectionSchema = {
    body: z
        .object({
            name: trimmedString("Section name", 1, 40),
            classId: positiveInt,
            capacity: positiveInt.nullable().optional(),
            roomNumber: z.string().trim().max(40).optional().nullable(),
            classTeacherId: positiveInt.nullable().optional()
        })
        .passthrough()
};

export const updateSectionSchema = {
    params: idParamSchema,
    body: z
        .object({
            name: trimmedString("Section name", 1, 40).optional(),
            capacity: positiveInt.nullable().optional(),
            roomNumber: z.string().trim().max(40).optional().nullable(),
            classTeacherId: positiveInt.nullable().optional()
        })
        .passthrough()
};

export const updateUserStatusSchema = {
    body: z.object({
        userId: trimmedString("User ID", 1, 128),
        isActive: z.boolean({ message: "isActive must be a boolean" })
    })
};

export const updateSchoolStatusSchema = {
    params: slugParamSchema,
    body: z.object({
        status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED", "PENDING_APPROVAL"], {
            message: "Invalid school status"
        })
    })
};

export const createSubjectSchema = {
    body: z
        .object({
            name: trimmedString("Subject name", 1, 100),
            type: z.string().trim().max(50).optional(),
            code: z.string().trim().max(40).optional(),
            instituteId: positiveInt.optional()
        })
        .passthrough()
};

export const schoolSlugParamSchema = {
    params: slugParamSchema
};
