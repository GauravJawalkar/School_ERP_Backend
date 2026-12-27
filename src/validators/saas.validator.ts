import { z } from "zod";
import { nonNegativeAmount, positiveInt, trimmedString, idParamSchema } from "./common.validator";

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
            amount: nonNegativeAmount,
            paymentMethod: z.string().trim().max(60).optional(),
            dueDate: z.string().trim().optional()
        })
        .passthrough()
};

export const instituteStatusParamSchema = {
    params: z.object({
        instituteId: positiveInt
    })
};
