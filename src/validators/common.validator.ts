import { z } from "zod";

export const positiveInt = z.coerce
    .number()
    .int("Must be an integer")
    .positive("Must be a positive number");

export const nonNegativeInt = z.coerce
    .number()
    .int("Must be an integer")
    .min(0, "Must be zero or greater");

export const nonNegativeAmount = z.coerce
    .number()
    .min(0, "Amount cannot be negative");

export const positiveAmount = z.coerce
    .number()
    .positive("Amount must be greater than zero");

export const trimmedString = (label: string, min = 1, max = 255) =>
    z
        .string({ message: `${label} is required` })
        .trim()
        .min(min, `${label} must be at least ${min} character${min === 1 ? "" : "s"}`)
        .max(max, `${label} must be at most ${max} characters`);

export const emailSchema = z
    .string({ message: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Please provide a valid email address")
    .max(255);

export const phoneSchema = z
    .string({ message: "Phone number is required" })
    .trim()
    .min(7, "Phone number is too short")
    .max(20, "Phone number is too long");

export const passwordSchema = z
    .string({ message: "Password is required" })
    .min(6, "Password must be at least 6 characters")
    .max(128, "Password must be at most 128 characters");

export const genderSchema = z.enum(["MALE", "FEMALE", "OTHER"], {
    message: "Gender must be MALE, FEMALE, or OTHER"
});

export const idParamSchema = z.object({
    id: positiveInt
});

export const slugParamSchema = z.object({
    slug: z.string().trim().min(1, "Slug is required").max(200)
});

export const uuidOrIdParamSchema = z.object({
    id: z.string().trim().min(1, "ID is required").max(128)
});

export const userIdParamSchema = z.object({
    userId: z.string().trim().min(1, "User ID is required").max(128)
});

export const studentIdParamSchema = z.object({
    studentId: positiveInt
});

export const optionalDateString = z
    .string()
    .trim()
    .optional()
    .nullable();

export const paginationQueryFields = {
    page: positiveInt.optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(120).optional()
};

export const paginationWithAllQueryFields = {
    ...paginationQueryFields,
    all: z.enum(["true", "false"]).optional()
};
