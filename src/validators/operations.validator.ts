import { z } from "zod";
import {
    idParamSchema,
    nonNegativeAmount,
    paginationQueryFields,
    positiveInt,
    trimmedString
} from "./common.validator";

const monthYYYYMM = z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be in YYYY-MM format");

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

// ============================================================
// PAYROLL
// ============================================================

export const payrollPaymentModeEnum = z.enum(["BANK_TRANSFER", "CHEQUE", "CASH", "UPI"]);

export const upsertSalaryStructureSchema = {
    params: z.object({ staffId: positiveInt }),
    body: z.object({
        instituteId: positiveInt.optional(),
        basicSalary: nonNegativeAmount,
        hra: nonNegativeAmount.default(0),
        da: nonNegativeAmount.default(0),
        otherAllowances: nonNegativeAmount.default(0),
        pfDeduction: nonNegativeAmount.default(0),
        taxDeduction: nonNegativeAmount.default(0),
        otherDeductions: nonNegativeAmount.default(0),
        effectiveFrom: dateYYYYMMDD.optional().nullable()
    })
};

export const generatePayrollRunSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        month: monthYYYYMM,
        notes: z.string().trim().max(400).optional().nullable()
    })
};

export const updatePayslipSchema = {
    params: idParamSchema,
    body: z.object({
        basicSalary: nonNegativeAmount.optional(),
        hra: nonNegativeAmount.optional(),
        da: nonNegativeAmount.optional(),
        otherAllowances: nonNegativeAmount.optional(),
        pfDeduction: nonNegativeAmount.optional(),
        taxDeduction: nonNegativeAmount.optional(),
        otherDeductions: nonNegativeAmount.optional(),
        remarks: z.string().trim().max(400).optional().nullable()
    })
};

export const markPayslipPaidSchema = {
    params: idParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        paymentMode: payrollPaymentModeEnum.default("BANK_TRANSFER"),
        paymentReference: z.string().trim().max(120).optional().nullable(),
        remarks: z.string().trim().max(400).optional().nullable()
    })
};

export const markRunPaidSchema = {
    params: idParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        paymentMode: payrollPaymentModeEnum.default("BANK_TRANSFER"),
        paymentReference: z.string().trim().max(120).optional().nullable()
    })
};

// ============================================================
// NOTICES
// ============================================================

export const noticeAudienceEnum = z.enum([
    "ALL",
    "TEACHERS",
    "STAFF",
    "STUDENTS",
    "PARENTS",
    "CLASS"
]);

export const noticePriorityEnum = z.enum(["NORMAL", "IMPORTANT", "URGENT"]);

export const listNoticesQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        audience: noticeAudienceEnum.optional(),
        priority: noticePriorityEnum.optional(),
        includeDrafts: z.enum(["true", "false"]).optional(),
        ...paginationQueryFields
    })
};

export const createNoticeSchema = {
    body: z
        .object({
            instituteId: positiveInt.optional(),
            title: trimmedString("Title", 2, 180),
            content: trimmedString("Content", 5, 5000),
            audience: noticeAudienceEnum.default("ALL"),
            targetClassId: positiveInt.optional().nullable(),
            priority: noticePriorityEnum.default("NORMAL"),
            isPinned: z.boolean().default(false),
            isPublished: z.boolean().default(true),
            publishDate: dateYYYYMMDD.optional(),
            expiresAt: dateYYYYMMDD.optional().nullable()
        })
        .refine(
            (d) => d.audience !== "CLASS" || Boolean(d.targetClassId),
            { message: "Select a target class when audience is CLASS", path: ["targetClassId"] }
        )
};

export const updateNoticeSchema = {
    params: idParamSchema,
    body: z.object({
        title: trimmedString("Title", 2, 180).optional(),
        content: trimmedString("Content", 5, 5000).optional(),
        audience: noticeAudienceEnum.optional(),
        targetClassId: positiveInt.optional().nullable(),
        priority: noticePriorityEnum.optional(),
        isPinned: z.boolean().optional(),
        isPublished: z.boolean().optional(),
        publishDate: dateYYYYMMDD.optional(),
        expiresAt: dateYYYYMMDD.optional().nullable()
    })
};

// ============================================================
// HOMEWORK
// ============================================================

export const listHomeworkQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        classId: positiveInt.optional(),
        sectionId: positiveInt.optional(),
        classSubjectId: positiveInt.optional(),
        status: z.enum(["ALL", "ACTIVE", "OVERDUE"]).optional(),
        ...paginationQueryFields
    })
};

export const createHomeworkSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt,
        classId: positiveInt,
        sectionId: positiveInt.optional().nullable(),
        classSubjectId: positiveInt,
        title: trimmedString("Title", 2, 180),
        description: trimmedString("Description", 3, 5000),
        dueDate: dateYYYYMMDD,
        referenceLink: z
            .string()
            .trim()
            .max(500)
            .optional()
            .nullable()
            .refine((v) => !v || /^https?:\/\//i.test(v), "Link must start with http:// or https://")
    })
};

export const updateHomeworkSchema = {
    params: idParamSchema,
    body: z.object({
        title: trimmedString("Title", 2, 180).optional(),
        description: trimmedString("Description", 3, 5000).optional(),
        dueDate: dateYYYYMMDD.optional(),
        referenceLink: z
            .string()
            .trim()
            .max(500)
            .optional()
            .nullable()
            .refine((v) => !v || /^https?:\/\//i.test(v), "Link must start with http:// or https://")
    })
};

// ============================================================
// CERTIFICATES
// ============================================================

export const certificateTypeEnum = z.enum([
    "BONAFIDE",
    "TRANSFER",
    "CHARACTER",
    "STUDY",
    "CUSTOM"
]);

export const certificateStatusEnum = z.enum(["ISSUED", "REVOKED"]);

export const createCertificateTemplateSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        name: trimmedString("Template name", 2, 120),
        certificateType: certificateTypeEnum.default("BONAFIDE"),
        title: trimmedString("Certificate title", 2, 160),
        bodyTemplate: trimmedString("Template body", 10, 8000),
        isActive: z.boolean().default(true)
    })
};

export const updateCertificateTemplateSchema = {
    params: idParamSchema,
    body: z.object({
        name: trimmedString("Template name", 2, 120).optional(),
        certificateType: certificateTypeEnum.optional(),
        title: trimmedString("Certificate title", 2, 160).optional(),
        bodyTemplate: trimmedString("Template body", 10, 8000).optional(),
        isActive: z.boolean().optional()
    })
};

export const listIssuedCertificatesQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        studentId: positiveInt.optional(),
        certificateType: certificateTypeEnum.optional(),
        status: certificateStatusEnum.optional(),
        ...paginationQueryFields
    })
};

export const issueCertificateSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        studentId: positiveInt,
        templateId: positiveInt.optional().nullable(),
        certificateType: certificateTypeEnum,
        title: z.string().trim().max(160).optional(),
        customBody: z.string().trim().max(8000).optional(),
        purpose: z.string().trim().max(200).optional().nullable(),
        remarks: z.string().trim().max(500).optional().nullable()
    })
};

export const revokeCertificateSchema = {
    params: idParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        reason: trimmedString("Revoke reason", 3, 400)
    })
};
