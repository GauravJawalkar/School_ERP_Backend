import { z } from "zod";
import {
    idParamSchema,
    nonNegativeAmount,
    paginationQueryFields,
    positiveAmount,
    positiveInt,
    studentIdParamSchema,
    trimmedString
} from "./common.validator";

export const feeTypeEnum = z.enum(["ACADEMIC", "TRANSPORT", "LIBRARY", "EXAM", "OTHER"], {
    message: "Invalid fee type"
});

export const feeFrequencyEnum = z.enum(
    ["ONE_TIME", "MONTHLY", "QUARTERLY", "HALF_YEARLY", "ANNUALLY"],
    { message: "Invalid fee frequency" }
);

export const paymentModeEnum = z.enum(
    ["CASH", "UPI", "CHEQUE", "BANK_TRANSFER", "CARD", "ONLINE"],
    { message: "Invalid payment mode" }
);

export const invoiceStatusEnum = z.enum(
    ["ALL", "UNPAID", "PARTIAL", "PAID", "OVERDUE", "CANCELLED"],
    { message: "Invalid invoice status" }
);

export const createFeeHeadSchema = {
    body: z.object({
        feeName: trimmedString("Fee name", 1, 100),
        feeType: feeTypeEnum,
        description: z.string().trim().max(500).optional().nullable(),
        ledgerName: z.string().trim().max(100).optional().nullable(),
        taxPercentage: z.coerce.number().min(0).max(100).optional().default(0),
        isRefundable: z.boolean().optional().default(false),
        instituteId: positiveInt.optional()
    })
};

export const createFeeStructureSchema = {
    body: z.object({
        academicYearId: positiveInt,
        classId: positiveInt,
        feeHeadId: positiveInt,
        amount: positiveAmount,
        frequency: feeFrequencyEnum,
        isCompulsory: z.boolean().optional().default(true),
        dueDay: z.coerce.number().int().min(1).max(31).nullable().optional(),
        instituteId: positiveInt.optional()
    })
};

export const listFeeStructuresQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        classId: positiveInt.optional(),
        academicYearId: positiveInt.optional()
    })
};

export const updateFeeStructureSchema = {
    params: idParamSchema,
    body: z.object({
        amount: positiveAmount.optional(),
        frequency: feeFrequencyEnum.optional(),
        isCompulsory: z.boolean().optional(),
        dueDay: z.coerce.number().int().min(1).max(31).nullable().optional()
    })
};

export const deleteFeeStructureSchema = {
    params: idParamSchema
};

export const listInstallmentsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional()
    })
};

export const createInstallmentSchema = {
    body: z.object({
        academicYearId: positiveInt,
        name: trimmedString("Installment name", 1, 100),
        installmentNumber: positiveInt,
        dueDate: trimmedString("Due date", 4, 30),
        lateFeeStartDate: z.string().trim().optional().nullable(),
        finePerDay: nonNegativeAmount.optional().default(50),
        maxFine: nonNegativeAmount.optional().nullable(),
        description: z.string().trim().max(400).optional().nullable(),
        instituteId: positiveInt.optional()
    })
};

export const updateInstallmentSchema = {
    params: idParamSchema,
    body: z.object({
        name: trimmedString("Installment name", 1, 100).optional(),
        dueDate: trimmedString("Due date", 4, 30).optional(),
        lateFeeStartDate: z.string().trim().optional().nullable(),
        finePerDay: nonNegativeAmount.optional(),
        maxFine: nonNegativeAmount.optional().nullable(),
        description: z.string().trim().max(400).optional().nullable()
    })
};

export const assignFeesSchema = {
    params: idParamSchema,
    body: z.object({
        classId: positiveInt,
        academicYearId: positiveInt,
        discountPercentage: z.coerce.number().min(0).max(100).optional().default(0),
        discountReason: z.string().trim().max(200).optional().nullable(),
        isWaived: z.boolean().optional().default(false),
        waivedReason: z.string().trim().max(400).optional().nullable(),
        instituteId: positiveInt.optional()
    })
};

export const generateInvoiceSchema = {
    body: z.object({
        studentId: positiveInt,
        installmentId: positiveInt,
        instituteId: positiveInt.optional()
    })
};

export const bulkGenerateInvoicesSchema = {
    body: z.object({
        classId: positiveInt,
        academicYearId: positiveInt,
        installmentId: positiveInt,
        sectionId: positiveInt.optional().nullable(),
        instituteId: positiveInt.optional()
    })
};

export const studentFeesParamSchema = {
    params: studentIdParamSchema,
    query: z.object({
        instituteId: positiveInt.optional()
    })
};

export const listInvoicesQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        studentId: positiveInt.optional(),
        classId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        status: invoiceStatusEnum.optional(),
        search: z.string().trim().max(120).optional(),
        page: positiveInt.optional(),
        limit: z.coerce.number().int().min(1).max(100).optional()
    })
};

export const collectPaymentSchema = {
    body: z.object({
        invoiceId: positiveInt,
        amount: positiveAmount,
        paymentMode: paymentModeEnum,
        lateFine: nonNegativeAmount.optional(),
        paymentDetails: z.record(z.string(), z.any()).optional().nullable(),
        notes: z.string().trim().max(400).optional().nullable(),
        instituteId: positiveInt.optional()
    })
};

export const receiptParamSchema = {
    params: z.object({
        receiptNo: trimmedString("Receipt number", 3, 60)
    }),
    query: z.object({
        instituteId: positiveInt.optional()
    })
};

export const applyWaiverSchema = {
    body: z
        .object({
            invoiceId: positiveInt.optional(),
            assignmentId: positiveInt.optional(),
            amount: nonNegativeAmount.optional(),
            waiveFull: z.boolean().optional().default(false),
            reason: trimmedString("Reason", 3, 400),
            instituteId: positiveInt.optional()
        })
        .refine(
            (d) => Boolean(d.invoiceId || d.assignmentId),
            "Either invoiceId or assignmentId is required"
        )
        .refine(
            (d) => d.waiveFull || (d.amount !== undefined && d.amount > 0),
            "Provide a waiver amount > 0 or choose full waiver"
        )
};

export const refundPaymentSchema = {
    body: z.object({
        transactionId: positiveInt,
        reason: trimmedString("Refund reason", 3, 400),
        instituteId: positiveInt.optional()
    })
};

export const defaultersQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        classId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        minOverdueDays: z.coerce.number().int().min(0).optional(),
        ...paginationQueryFields
    })
};

export const financeReportsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        classId: positiveInt.optional(),
        fromDate: z.string().trim().optional(),
        toDate: z.string().trim().optional()
    })
};
