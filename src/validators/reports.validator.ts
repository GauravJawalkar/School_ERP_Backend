import { z } from "zod";
import { positiveInt } from "./common.validator";

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const reportFilterQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        classId: positiveInt.optional(),
        sectionId: positiveInt.optional(),
        examId: positiveInt.optional(),
        fromDate: dateYYYYMMDD.optional(),
        toDate: dateYYYYMMDD.optional(),
        format: z.enum(["json", "csv"]).default("json")
    })
};

export const customReportDatasetEnum = z.enum([
    "students",
    "attendance",
    "fees",
    "library",
    "transport",
    "visitors"
]);

export const customReportSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        dataset: customReportDatasetEnum,
        columns: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
        classId: positiveInt.optional(),
        fromDate: dateYYYYMMDD.optional(),
        toDate: dateYYYYMMDD.optional(),
        status: z.string().trim().max(40).optional(),
        format: z.enum(["json", "csv"]).default("json")
    })
};
