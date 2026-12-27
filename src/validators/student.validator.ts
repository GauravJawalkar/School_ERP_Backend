import { z } from "zod";
import {
    emailSchema,
    genderSchema,
    nonNegativeInt,
    optionalDateString,
    passwordSchema,
    phoneSchema,
    positiveInt,
    studentIdParamSchema,
    trimmedString
} from "./common.validator";

export const studentStatusEnum = z.enum(["ACTIVE", "ALUMINI", "WITHDRAWN", "TRANSFRRED"], {
    message: "Invalid student status"
});

export const categoryEnum = z.enum(["GENERAL", "OBC", "SC/ST"], {
    message: "Category must be GENERAL, OBC, or SC/ST"
});

export const promotionTypeEnum = z.enum(["PROMOTED", "DETAINED", "REPEATED"], {
    message: "Promotion type must be PROMOTED, DETAINED, or REPEATED"
});

export const listStudentsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        classId: positiveInt.optional(),
        sectionId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        status: z.enum(["ALL", "ACTIVE", "ALUMINI", "WITHDRAWN", "TRANSFRRED"]).optional(),
        gender: genderSchema.optional(),
        search: z.string().trim().max(120).optional(),
        page: positiveInt.optional(),
        limit: z.coerce.number().int().min(1).max(100).optional()
    })
};

const studentRowBodySchema = z.object({
    firstName: trimmedString("First name", 1, 50),
    lastName: trimmedString("Last name", 1, 50),
    DOB: trimmedString("Date of birth", 4, 30),
    gender: genderSchema,
    category: categoryEnum.optional().nullable(),
    currentClassId: positiveInt,
    currentSectionId: positiveInt.optional().nullable(),
    academicYearId: positiveInt,
    rollNo: nonNegativeInt.optional().nullable(),
    admissionNo: positiveInt.optional().nullable(),
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema.optional(),
    // Parent details (required by parentsTable)
    fatherName: trimmedString("Father name", 1, 100),
    motherName: trimmedString("Mother name", 1, 100),
    primaryPhone: phoneSchema,
    address: trimmedString("Address", 3, 500),
    fatherPhone: z.string().trim().max(15).optional().nullable(),
    fatherEmail: z.string().trim().max(100).optional().nullable(),
    motherPhone: z.string().trim().max(15).optional().nullable(),
    motherEmail: z.string().trim().max(100).optional().nullable(),
    whatsAppNo: z.string().trim().max(20).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    state: z.string().trim().max(100).optional().nullable(),
    pincode: z.string().trim().max(10).optional().nullable(),
    guardianName: z.string().trim().max(100).optional().nullable(),
    guardianRelation: z.string().trim().max(50).optional().nullable(),
    guardianPhone: z.string().trim().max(15).optional().nullable(),
    guardianEmail: z.string().trim().max(100).optional().nullable()
});

export const createStudentSchema = {
    body: studentRowBodySchema.extend({
        instituteId: positiveInt.optional()
    })
};

export const bulkImportStudentsSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt,
        rows: z
            .array(
                studentRowBodySchema.extend({
                    academicYearId: positiveInt.optional()
                })
            )
            .min(1, "Provide at least one student row")
            .max(500, "Maximum 500 students per bulk import")
    })
};

export const studentProfileParamSchema = {
    params: studentIdParamSchema,
    query: z.object({
        instituteId: positiveInt.optional()
    })
};

export const studentsByClassParamSchema = {
    params: z.object({
        classId: positiveInt
    }),
    query: z.object({
        instituteId: positiveInt.optional()
    })
};

export const studentsBySectionParamSchema = {
    params: z.object({
        sectionId: positiveInt
    }),
    query: z.object({
        instituteId: positiveInt.optional()
    })
};

export const updateStudentSchema = {
    params: studentIdParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        firstName: trimmedString("First name", 1, 50).optional(),
        lastName: trimmedString("Last name", 1, 50).optional(),
        DOB: optionalDateString,
        gender: genderSchema.optional(),
        category: categoryEnum.optional().nullable(),
        rollNumber: z.coerce.number().int().min(0).max(9999).nullable().optional(),
        phone: phoneSchema.optional(),
        // Optional parent updates
        fatherName: trimmedString("Father name", 1, 100).optional(),
        motherName: trimmedString("Mother name", 1, 100).optional(),
        primaryPhone: phoneSchema.optional(),
        address: trimmedString("Address", 3, 500).optional(),
        city: z.string().trim().max(100).optional().nullable(),
        state: z.string().trim().max(100).optional().nullable(),
        pincode: z.string().trim().max(10).optional().nullable(),
        whatsAppNo: z.string().trim().max(20).optional().nullable()
    })
};

export const updateStudentStatusSchema = {
    params: studentIdParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        status: studentStatusEnum,
        reason: z.string().trim().max(300).optional()
    })
};

export const transferStudentSchema = {
    params: studentIdParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        newSectionId: positiveInt,
        reason: z.string().trim().max(300).optional()
    })
};

export const promoteStudentSchema = {
    params: studentIdParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        targetAcademicYearId: positiveInt,
        targetClassId: positiveInt.optional(),
        targetSectionId: positiveInt.optional().nullable(),
        promotionType: promotionTypeEnum.optional().default("PROMOTED")
    })
};

export const bulkPromoteSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        studentIds: z
            .array(positiveInt)
            .min(1, "Select at least one student")
            .max(200, "Maximum 200 students per bulk promotion"),
        targetAcademicYearId: positiveInt,
        targetClassId: positiveInt.optional(),
        targetSectionId: positiveInt.optional().nullable(),
        promotionType: promotionTypeEnum.optional().default("PROMOTED")
    })
};
