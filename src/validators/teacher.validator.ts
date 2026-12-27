import { z } from "zod";
import {
    emailSchema,
    genderSchema,
    nonNegativeAmount,
    optionalDateString,
    passwordSchema,
    phoneSchema,
    positiveInt,
    trimmedString,
    userIdParamSchema
} from "./common.validator";

export const createTeacherSchema = {
    body: z
        .object({
            firstName: trimmedString("First name", 1, 100),
            lastName: trimmedString("Last name", 1, 100),
            email: emailSchema,
            phone: phoneSchema,
            gender: genderSchema.optional(),
            password: passwordSchema.optional(),
            employeeCode: z.string().trim().max(60).optional(),
            designation: z.string().trim().max(120).optional(),
            department: z.string().trim().max(120).optional(),
            joiningDate: optionalDateString,
            salaryBasic: nonNegativeAmount.optional(),
            qualification: z.array(z.string()).optional(),
            majorSubjects: z.array(z.string()).optional(),
            isClassTeacher: z.boolean().optional(),
            instituteId: positiveInt.optional()
        })
        .passthrough()
};

export const updateTeacherSchema = {
    params: userIdParamSchema,
    body: z
        .object({
            firstName: trimmedString("First name", 1, 100).optional(),
            lastName: trimmedString("Last name", 1, 100).optional(),
            email: emailSchema.optional(),
            phone: phoneSchema.optional(),
            gender: genderSchema.optional(),
            designation: z.string().trim().max(120).optional(),
            department: z.string().trim().max(120).optional(),
            salaryBasic: nonNegativeAmount.optional(),
            qualification: z.array(z.string()).optional(),
            majorSubjects: z.array(z.string()).optional(),
            isClassTeacher: z.boolean().optional(),
            isActive: z.boolean().optional()
        })
        .passthrough()
};

export const toggleTeacherStatusSchema = {
    params: userIdParamSchema
};
