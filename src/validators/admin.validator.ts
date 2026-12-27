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
    uuidOrIdParamSchema
} from "./common.validator";

export const createAcademicYearSchema = {
    body: z.object({
        name: trimmedString("Academic year name", 2, 50),
        startDate: trimmedString("Start date", 4, 40),
        endDate: trimmedString("End date", 4, 40),
        isActive: z.boolean().optional(),
        instituteId: positiveInt.optional()
    })
};

export const updateAcademicYearStatusSchema = {
    body: z.object({
        id: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        isActive: z.boolean().optional(),
        instituteId: positiveInt.optional()
    })
};

export const createStaffSchema = {
    body: z
        .object({
            firstName: trimmedString("First name", 1, 100),
            lastName: trimmedString("Last name", 1, 100),
            email: emailSchema,
            phone: phoneSchema,
            gender: genderSchema,
            password: passwordSchema.optional(),
            roleName: trimmedString("Role name", 1, 100),
            employeeCode: z.string().trim().max(60).optional(),
            designation: z.string().trim().max(120).optional(),
            department: z.string().trim().max(120).optional(),
            joiningDate: optionalDateString,
            salaryBasic: nonNegativeAmount.optional(),
            instituteId: positiveInt.optional(),
            isActive: z.boolean().optional(),
            bankName: z.string().trim().max(120).optional().nullable(),
            bankAccHolderName: z.string().trim().max(120).optional().nullable(),
            bankAccNo: z.string().trim().max(60).optional().nullable(),
            bankIFSC: z.string().trim().max(30).optional().nullable(),
            bankBranchName: z.string().trim().max(120).optional().nullable(),
            bankAccType: z.string().trim().max(40).optional().nullable(),
            upiId: z.string().trim().max(100).optional().nullable()
        })
        .passthrough()
};

export const updateStaffSchema = {
    params: uuidOrIdParamSchema,
    body: z
        .object({
            firstName: trimmedString("First name", 1, 100).optional(),
            lastName: trimmedString("Last name", 1, 100).optional(),
            email: emailSchema.optional(),
            phone: phoneSchema.optional(),
            gender: genderSchema.optional(),
            isActive: z.boolean().optional(),
            roleName: z.string().trim().min(1).max(100).optional(),
            employeeCode: z.string().trim().max(60).optional(),
            designation: z.string().trim().max(120).optional(),
            department: z.string().trim().max(120).optional(),
            joiningDate: optionalDateString,
            salaryBasic: nonNegativeAmount.optional()
        })
        .passthrough()
};

export const deleteStaffSchema = {
    params: uuidOrIdParamSchema
};

export const optionalInstituteQuerySchema = {
    query: z
        .object({
            instituteId: positiveInt.optional()
        })
        .passthrough()
};
