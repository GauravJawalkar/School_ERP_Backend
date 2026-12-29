import { z } from "zod";
import {
    emailSchema,
    genderSchema,
    passwordSchema,
    phoneSchema,
    positiveInt,
    trimmedString
} from "./common.validator";

const optionalBoolean = z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .optional();

export const onboardSchoolSchema = {
    body: z.object({
        // School basics
        schoolName: trimmedString("School name", 2, 160),
        primaryEmail: emailSchema,
        affiliationNumber: trimmedString("Affiliation number", 2, 80),
        main_phone: phoneSchema,
        website: z.string().trim().max(255).optional().nullable(),
        city: trimmedString("City", 2, 100),
        state: trimmedString("State", 2, 100),
        address: trimmedString("Address", 4, 400),
        landmark: z.string().trim().max(200).optional().nullable(),
        office_hours_Mon_Fri: z.string().trim().max(120).optional().nullable(),
        office_hours_Sat: z.string().trim().max(120).optional().nullable(),
        pincode: trimmedString("Pincode", 4, 12),
        medium: z.string().trim().max(60).optional().nullable(),
        establishedYear: z.string().trim().max(10).optional().nullable(),
        founderName: z.string().trim().max(120).optional().nullable(),
        missionStatement: z.string().trim().max(2000).optional().nullable(),
        visionStatement: z.string().trim().max(2000).optional().nullable(),

        // Optional subscription plan
        planId: positiveInt.optional().nullable(),
        billingPeriod: z.enum(["MONTHLY", "HALF_YEARLY", "ANNUALLY"]).optional(),

        // Primary School Administrator (atomic)
        adminFirstName: trimmedString("Admin first name", 1, 100),
        adminLastName: trimmedString("Admin last name", 1, 100),
        adminEmail: emailSchema,
        adminPhone: phoneSchema,
        adminGender: genderSchema,
        adminPassword: passwordSchema,
        sendWelcomeEmail: optionalBoolean
    })
};

export const createSuperAdminSchema = {
    body: z.object({
        firstName: trimmedString("First name", 1, 100),
        lastName: trimmedString("Last name", 1, 100),
        email: emailSchema,
        phone: phoneSchema,
        gender: genderSchema,
        password: passwordSchema,
        sendWelcomeEmail: z.boolean().optional().default(true)
    })
};

export const updateSuperAdminStatusSchema = {
    params: z.object({
        id: z.string().uuid("Invalid administrator ID")
    }),
    body: z.object({
        isActive: z.boolean()
    })
};
