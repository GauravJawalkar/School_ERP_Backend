import { z } from "zod";
import { idParamSchema, positiveInt, trimmedString } from "./common.validator";

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const visitorPurposeEnum = z.enum([
    "PARENT_MEETING",
    "ADMISSION_INQUIRY",
    "DELIVERY",
    "VENDOR",
    "OFFICIAL",
    "OTHER"
]);

export const visitorStatusEnum = z.enum(["CHECKED_IN", "CHECKED_OUT"]);

export const listVisitorsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        status: visitorStatusEnum.optional(),
        purpose: visitorPurposeEnum.optional(),
        fromDate: dateYYYYMMDD.optional(),
        toDate: dateYYYYMMDD.optional(),
        search: z.string().trim().max(120).optional(),
        format: z.enum(["json", "csv"]).optional()
    })
};

export const createVisitorSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        visitorName: trimmedString("Visitor name", 2, 120),
        phone: trimmedString("Phone number", 7, 20),
        idProofType: z.string().trim().max(40).optional().nullable(),
        idProofLast4: z.string().trim().max(12).optional().nullable(),
        purpose: visitorPurposeEnum.default("PARENT_MEETING"),
        purposeDetail: z.string().trim().max(240).optional().nullable(),
        hostUserId: z.string().uuid().optional().nullable(),
        hostName: z.string().trim().max(120).optional().nullable(),
        vehicleNo: z.string().trim().max(30).optional().nullable(),
        badgeNo: z.string().trim().max(24).optional().nullable(),
        remarks: z.string().trim().max(400).optional().nullable()
    })
};

export const checkoutVisitorSchema = {
    params: idParamSchema,
    body: z.object({
        remarks: z.string().trim().max(400).optional().nullable()
    })
};

// ============================================================
// MESSAGES
// ============================================================

export const messageThreadTypeEnum = z.enum(["DIRECT", "BROADCAST"]);
export const messageAudienceEnum = z.enum([
    "ALL",
    "TEACHERS",
    "STAFF",
    "STUDENTS",
    "PARENTS"
]);

export const listRecipientsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        search: z.string().trim().max(120).optional()
    })
};

export const listThreadsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        threadType: messageThreadTypeEnum.optional(),
        search: z.string().trim().max(120).optional()
    })
};

export const createThreadSchema = {
    body: z
        .object({
            instituteId: positiveInt.optional(),
            threadType: messageThreadTypeEnum.default("DIRECT"),
            subject: trimmedString("Subject", 2, 180),
            body: trimmedString("Message body", 1, 4000),
            recipientUserId: z.string().uuid().optional().nullable(),
            targetAudience: messageAudienceEnum.optional().nullable()
        })
        .refine(
            (d) =>
                d.threadType === "DIRECT"
                    ? Boolean(d.recipientUserId)
                    : Boolean(d.targetAudience),
            { message: "Select a recipient for direct messages or an audience for broadcasts" }
        )
};

export const replyMessageSchema = {
    params: idParamSchema,
    body: z.object({
        body: trimmedString("Reply", 1, 4000)
    })
};
