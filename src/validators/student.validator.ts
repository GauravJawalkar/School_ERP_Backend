import { z } from "zod";
import {
    emailSchema,
    genderSchema,
    phoneSchema,
    positiveInt,
    studentIdParamSchema,
    trimmedString
} from "./common.validator";

export const studentProfileParamSchema = {
    params: studentIdParamSchema
};

export const studentsByClassParamSchema = {
    params: z.object({
        classId: positiveInt
    })
};

export const studentsBySectionParamSchema = {
    params: z.object({
        sectionId: positiveInt
    })
};

export const updateStudentSchema = {
    params: studentIdParamSchema,
    body: z
        .object({
            firstName: trimmedString("First name", 1, 100).optional(),
            lastName: trimmedString("Last name", 1, 100).optional(),
            email: emailSchema.optional(),
            phone: phoneSchema.optional(),
            gender: genderSchema.optional(),
            classId: positiveInt.optional(),
            sectionId: positiveInt.optional(),
            rollNumber: z.union([z.string(), z.number()]).optional()
        })
        .passthrough()
};

export const transferStudentSchema = {
    params: studentIdParamSchema,
    body: z.record(z.string(), z.any()).optional()
};

export const promoteStudentSchema = {
    params: studentIdParamSchema,
    body: z.record(z.string(), z.any()).optional()
};
