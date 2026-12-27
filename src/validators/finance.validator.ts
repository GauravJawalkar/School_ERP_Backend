import { z } from "zod";
import {
    idParamSchema,
    nonNegativeAmount,
    positiveInt,
    trimmedString
} from "./common.validator";

export const createFeeHeadSchema = {
    body: z
        .object({
            feeName: trimmedString("Fee name", 1, 120),
            feeType: z.string().trim().max(60).optional(),
            description: z.string().trim().max(500).optional(),
            instituteId: positiveInt.optional()
        })
        .passthrough()
};

export const createFeeStructureSchema = {
    body: z
        .object({
            classId: positiveInt,
            feeHeadId: positiveInt,
            amount: nonNegativeAmount,
            frequency: trimmedString("Frequency", 1, 40),
            isCompulsory: z.boolean().optional(),
            dueDay: z.coerce.number().int().min(1).max(31).nullable().optional(),
            instituteId: positiveInt.optional()
        })
        .passthrough()
};

export const updateFeeStructureSchema = {
    params: idParamSchema,
    body: z
        .object({
            classId: positiveInt.optional(),
            feeHeadId: positiveInt.optional(),
            amount: nonNegativeAmount.optional(),
            frequency: z.string().trim().min(1).max(40).optional(),
            isCompulsory: z.boolean().optional(),
            dueDay: z.coerce.number().int().min(1).max(31).nullable().optional()
        })
        .passthrough()
};

export const deleteFeeStructureSchema = {
    params: idParamSchema
};

export const assignFeesSchema = {
    params: idParamSchema,
    body: z.record(z.string(), z.any()).optional()
};
