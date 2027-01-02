import { z } from "zod";
import { nonNegativeAmount, positiveAmount, positiveInt, trimmedString, idParamSchema } from "./common.validator";

const billingPeriodEnum = z.enum(["MONTHLY", "HALF_YEARLY", "ANNUALLY"], {
    message: "Billing period must be MONTHLY, HALF_YEARLY, or ANNUALLY"
});

const limitSchema = z.coerce
    .number()
    .int("Limit must be an integer")
    .refine((v) => v === -1 || v >= 0, "Limit must be -1 (Unlimited) or >= 0");

export const createPlanSchema = {
    body: z.object({
        name: trimmedString("Plan name", 2, 100),
        slug: trimmedString("Plan slug", 2, 100),
        description: z.string().trim().max(255).optional().nullable(),
        maxStudents: limitSchema.optional(),
        maxStaff: limitSchema.optional(),
        features: z.object({
            modules: z.array(z.string().trim().min(1))
        }),
        isActive: z.boolean().optional()
    })
};

export const updatePlanSchema = {
    params: idParamSchema,
    body: z
        .object({
            name: trimmedString("Plan name", 2, 100).optional(),
            slug: trimmedString("Plan slug", 2, 100).optional(),
            description: z.string().trim().max(255).optional().nullable(),
            maxStudents: limitSchema.optional(),
            maxStaff: limitSchema.optional(),
            features: z
                .object({
                    modules: z.array(z.string().trim().min(1))
                })
                .optional(),
            isActive: z.boolean().optional()
        })
        .refine((d) => Object.keys(d).length > 0, "At least one field must be provided")
};

export const createPriceSchema = {
    body: z.object({
        planId: positiveInt,
        billingPeriod: billingPeriodEnum,
        amount: nonNegativeAmount,
        currency: z.string().trim().min(3).max(10).optional(),
        isActive: z.boolean().optional()
    })
};

export const updatePriceSchema = {
    params: idParamSchema,
    body: z
        .object({
            billingPeriod: billingPeriodEnum.optional(),
            amount: nonNegativeAmount.optional(),
            currency: z.string().trim().min(3).max(10).optional(),
            isActive: z.boolean().optional()
        })
        .passthrough()
};

export const assignSubscriptionSchema = {
    body: z.object({
        instituteId: positiveInt,
        planId: positiveInt,
        priceId: positiveInt,
        billingPeriod: billingPeriodEnum,
        paymentGateway: z.string().trim().max(50).optional(),
        gatewayTransactionId: z.string().trim().max(120).optional(),
        amount: nonNegativeAmount.optional(),
        currency: z.string().trim().min(3).max(10).optional()
    })
};

export const reconcileInvoiceParamSchema = {
    params: z.object({
        invoiceId: trimmedString("Invoice ID", 1, 120)
    })
};

export const resendAlertSchema = {
    body: z.object({
        invoiceId: trimmedString("Invoice ID", 1, 120)
    })
};

export const issueInvoiceSchema = {
    body: z
        .object({
            schoolName: z.string().trim().max(200).optional(),
            schoolSlug: z.string().trim().max(200).optional(),
            instituteId: positiveInt.optional(),
            amount: positiveAmount,
            paymentMethod: z.string().trim().max(60).optional(),
            dueDate: z.string().trim().optional(),
            invoiceDate: z.string().trim().optional(),
            invoiceId: z.string().trim().max(120).optional()
        })
        .refine((d) => Boolean(d.instituteId || d.schoolSlug), {
            message: "Please select a client school (instituteId or schoolSlug is required)."
        })
};

export const instituteStatusParamSchema = {
    params: z.object({
        instituteId: positiveInt
    })
};

export const dashboardChartsQuerySchema = {
    query: z.object({
        year: z.coerce.number().int().min(2020).max(2100).optional()
    })
};

export const remindSubscriptionSchema = {
    body: z.object({
        instituteId: positiveInt
    })
};

export const updatePlatformSettingsSchema = {
    body: z.object({
        platformName: trimmedString("Platform name", 2, 120),
        supportEmail: z.string().trim().email("Valid support email is required").max(255),
        baseDomain: trimmedString("Base domain", 3, 120),
        trialPeriodDays: z.coerce.number().int().min(0).max(365),
        allowRegistration: z.boolean(),

        stripePublicKey: z.string().trim().max(255).optional().default(""),
        stripeSecretKey: z.string().trim().max(255).optional().default(""),
        razorpayKeyId: z.string().trim().max(255).optional().default(""),
        razorpayKeySecret: z.string().trim().max(255).optional().default(""),
        sandboxMode: z.boolean(),

        defaultStudentLimit: z.coerce.number().int().min(-1, "Limit must be -1 (Unlimited) or >= 0"),
        defaultStaffLimit: z.coerce.number().int().min(-1, "Limit must be -1 (Unlimited) or >= 0"),
        maxUploadSizeMb: z.coerce.number().int().min(1).max(100),
        backupInterval: z.enum(["HOURLY", "DAILY", "WEEKLY", "MONTHLY"]),
        maintenanceMode: z.boolean(),

        smtpHost: z.string().trim().max(255).optional().default(""),
        smtpPort: z.coerce.number().int().min(1).max(65535),
        smtpSender: z.string().trim().max(255).optional().default(""),
        smtpUsername: z.string().trim().max(255).optional().default(""),
        smtpPassword: z.string().trim().max(255).optional().default("")
    })
};
