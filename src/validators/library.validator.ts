import { z } from "zod";
import {
    idParamSchema,
    nonNegativeAmount,
    paginationQueryFields,
    paginationWithAllQueryFields,
    positiveInt,
    trimmedString
} from "./common.validator";

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const libraryBorrowerTypeEnum = z.enum(["STUDENT", "STAFF"]);
export const libraryIssueStatusEnum = z.enum(["ISSUED", "RETURNED", "LOST"]);
export const libraryFineStatusEnum = z.enum(["NONE", "UNPAID", "PAID", "WAIVED"]);

export const updateLibrarySettingsSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        finePerDay: nonNegativeAmount.max(1000),
        maxFine: nonNegativeAmount.max(50000),
        defaultLoanDays: z.coerce.number().int().min(1).max(365)
    })
};

export const listBooksQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        category: z.string().trim().max(80).optional(),
        activeOnly: z.enum(["true", "false"]).optional(),
        ...paginationWithAllQueryFields
    })
};

export const createBookSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        title: trimmedString("Book title", 1, 200),
        author: trimmedString("Author", 1, 160),
        isbn: z.string().trim().max(32).optional().nullable(),
        category: z.string().trim().max(80).optional().nullable(),
        publisher: z.string().trim().max(120).optional().nullable(),
        publishYear: z.coerce
            .number()
            .int()
            .min(1800)
            .max(new Date().getFullYear() + 1)
            .optional()
            .nullable(),
        rackLocation: z.string().trim().max(60).optional().nullable(),
        totalCopies: z.coerce.number().int().min(1, "At least 1 copy required").max(1000),
        unitPrice: nonNegativeAmount.max(100000).optional().nullable(),
        isActive: z.boolean().default(true)
    })
};

export const updateBookSchema = {
    params: idParamSchema,
    body: z.object({
        title: trimmedString("Book title", 1, 200).optional(),
        author: trimmedString("Author", 1, 160).optional(),
        isbn: z.string().trim().max(32).optional().nullable(),
        category: z.string().trim().max(80).optional().nullable(),
        publisher: z.string().trim().max(120).optional().nullable(),
        publishYear: z.coerce
            .number()
            .int()
            .min(1800)
            .max(new Date().getFullYear() + 1)
            .optional()
            .nullable(),
        rackLocation: z.string().trim().max(60).optional().nullable(),
        totalCopies: z.coerce.number().int().min(1).max(1000).optional(),
        unitPrice: nonNegativeAmount.max(100000).optional().nullable(),
        isActive: z.boolean().optional()
    })
};

export const listIssuesQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        status: libraryIssueStatusEnum.optional(),
        borrowerType: libraryBorrowerTypeEnum.optional(),
        overdueOnly: z.enum(["true", "false"]).optional(),
        ...paginationQueryFields
    })
};

export const issueBookSchema = {
    body: z
        .object({
            instituteId: positiveInt.optional(),
            bookId: positiveInt,
            borrowerType: libraryBorrowerTypeEnum,
            studentId: positiveInt.optional().nullable(),
            staffId: positiveInt.optional().nullable(),
            issueDate: dateYYYYMMDD,
            dueDate: dateYYYYMMDD,
            remarks: z.string().trim().max(400).optional().nullable()
        })
        .refine(
            (d) =>
                d.borrowerType === "STUDENT" ? Boolean(d.studentId) : Boolean(d.staffId),
            { message: "Select a valid student or staff borrower" }
        )
        .refine((d) => d.dueDate >= d.issueDate, {
            message: "Due date must be on or after issue date"
        })
};

export const returnBookSchema = {
    params: idParamSchema,
    body: z.object({
        status: z.enum(["RETURNED", "LOST"]).default("RETURNED"),
        returnDate: dateYYYYMMDD,
        fineAmount: nonNegativeAmount.max(50000).optional(),
        fineStatus: libraryFineStatusEnum.optional(),
        fineNote: z.string().trim().max(300).optional().nullable(),
        remarks: z.string().trim().max(400).optional().nullable()
    })
};

export const updateLibraryFineSchema = {
    params: idParamSchema,
    body: z.object({
        fineAmount: nonNegativeAmount.max(50000).optional(),
        fineStatus: z.enum(["PAID", "WAIVED", "UNPAID"]),
        fineNote: z.string().trim().max(300).optional().nullable()
    })
};

export const libraryReportQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        format: z.enum(["json", "csv"]).default("json")
    })
};
