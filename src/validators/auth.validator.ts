import { z } from "zod";
import {
    emailSchema,
    genderSchema,
    passwordSchema,
    phoneSchema,
    positiveInt,
    trimmedString
} from "./common.validator";

export const signupSchema = {
    body: z.object({
        firstName: trimmedString("First name", 1, 100),
        lastName: trimmedString("Last name", 1, 100),
        instituteId: positiveInt,
        email: emailSchema,
        phone: phoneSchema,
        gender: genderSchema,
        password: passwordSchema,
        isActive: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .transform((v) => v === true || v === "true")
            .optional(),
        roleName: trimmedString("Role name", 1, 100)
    })
};

export const loginSchema = {
    body: z.object({
        email: emailSchema,
        password: z.string({ message: "Password is required" }).min(1, "Password is required")
    })
};

export const forgotPasswordSchema = {
    body: z.object({
        email: emailSchema
    })
};

export const resetPasswordSchema = {
    body: z.object({
        email: emailSchema,
        otp: z.string({ message: "OTP is required" }).trim().min(4, "OTP is required").max(12),
        newPassword: passwordSchema
    })
};

export const updateProfileSchema = {
    body: z.object({
        firstName: trimmedString("First name", 1, 100),
        lastName: trimmedString("Last name", 1, 100),
        email: emailSchema,
        phone: phoneSchema,
        gender: genderSchema
    })
};
