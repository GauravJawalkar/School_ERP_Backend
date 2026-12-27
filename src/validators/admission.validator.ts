import { z } from "zod";
import { idParamSchema, phoneSchema, positiveInt, trimmedString } from "./common.validator";

const admissionStatusEnum = z.enum(["PENDING", "INQUIRY", "APPROVED", "REJECTED"], {
    message: "Invalid admission status"
});

export const createAdmissionSchema = {
    body: z
        .object({
            name: trimmedString("Student name", 1, 150),
            parentPhoneNo: phoneSchema,
            classId: positiveInt,
            academicYearId: positiveInt,
            board: z.string().trim().max(50).optional(),
            admissionDate: z.string().trim().optional(),
            instituteId: positiveInt.optional()
        })
        .passthrough()
};

export const approveAdmissionSchema = {
    params: idParamSchema,
    body: z.record(z.string(), z.any()).optional()
};

export const updateAdmissionStatusSchema = {
    body: z
        .object({
            admissionId: positiveInt.optional(),
            id: positiveInt.optional(),
            status: admissionStatusEnum.optional(),
            applicationStatus: admissionStatusEnum.optional()
        })
        .passthrough()
        .refine(
            (d) => Boolean(d.admissionId || d.id),
            "Admission ID is required"
        )
        .refine(
            (d) => Boolean(d.status || d.applicationStatus),
            "Application status is required"
        )
};

export const yearIdParamSchema = {
    params: z.object({
        yearId: positiveInt
    })
};

export const admissionIdParamSchema = {
    params: z.object({
        addmissionId: positiveInt
    })
};

export const admissionSoftIdParamSchema = {
    params: z.object({
        admissionId: positiveInt
    })
};
