import { z } from "zod";
import {
    idParamSchema,
    paginationQueryFields,
    paginationWithAllQueryFields,
    positiveInt,
    trimmedString
} from "./common.validator";

export const examTypeEnum = z.enum([
    "UNIT_TEST",
    "MID_TERM",
    "FINAL",
    "PRACTICAL",
    "QUARTERLY",
    "HALF_YEARLY",
    "ANNUAL",
    "CUSTOM"
]);

export const examStatusEnum = z.enum([
    "DRAFT",
    "SCHEDULED",
    "ONGOING",
    "COMPLETED",
    "PUBLISHED"
]);

export const resultDisplayModeEnum = z.enum(["BOTH", "GRADE", "PERCENTAGE"]);

export const marksEntryStatusEnum = z.enum(["PRESENT", "ABSENT", "EXEMPT"]);

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

const timeHHMM = z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in 24-hour HH:MM format");

// --- Exams ---
export const listExamsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        status: examStatusEnum.optional(),
        ...paginationWithAllQueryFields
    })
};

export const createExamSchema = {
    body: z
        .object({
            instituteId: positiveInt.optional(),
            academicYearId: positiveInt,
            name: trimmedString("Exam name", 2, 120),
            examType: examTypeEnum.default("MID_TERM"),
            resultDisplayMode: resultDisplayModeEnum.default("BOTH"),
            startDate: dateYYYYMMDD,
            endDate: dateYYYYMMDD,
            status: examStatusEnum.optional().default("DRAFT"),
            description: z.string().trim().max(500).optional().nullable()
        })
        .refine((d) => d.endDate >= d.startDate, {
            message: "End date cannot be before start date",
            path: ["endDate"]
        })
};

export const updateExamSchema = {
    params: idParamSchema,
    body: z
        .object({
            name: trimmedString("Exam name", 2, 120).optional(),
            examType: examTypeEnum.optional(),
            resultDisplayMode: resultDisplayModeEnum.optional(),
            startDate: dateYYYYMMDD.optional(),
            endDate: dateYYYYMMDD.optional(),
            status: examStatusEnum.optional(),
            description: z.string().trim().max(500).optional().nullable()
        })
        .refine((d) => !d.startDate || !d.endDate || d.endDate >= d.startDate, {
            message: "End date cannot be before start date",
            path: ["endDate"]
        })
};

export const deleteByIdSchema = {
    params: idParamSchema
};

// --- Schedules ---
export const listSchedulesQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        examId: positiveInt.optional(),
        classId: positiveInt.optional()
    })
};

export const createScheduleSchema = {
    body: z
        .object({
            instituteId: positiveInt.optional(),
            examId: positiveInt,
            classId: positiveInt,
            classSubjectId: positiveInt,
            examDate: dateYYYYMMDD,
            startTime: timeHHMM.optional().nullable(),
            endTime: timeHHMM.optional().nullable(),
            roomNumber: z.string().trim().max(30).optional().nullable(),
            maxMarks: z.coerce.number().int().min(1).max(1000).default(100),
            passingMarks: z.coerce.number().int().min(0).max(1000).default(33)
        })
        .refine((d) => d.passingMarks <= d.maxMarks, {
            message: "Passing marks cannot exceed maximum marks",
            path: ["passingMarks"]
        })
        .refine((d) => !d.startTime || !d.endTime || d.endTime > d.startTime, {
            message: "End time must be after start time",
            path: ["endTime"]
        })
};

export const updateScheduleSchema = {
    params: idParamSchema,
    body: z
        .object({
            examDate: dateYYYYMMDD.optional(),
            startTime: timeHHMM.optional().nullable(),
            endTime: timeHHMM.optional().nullable(),
            roomNumber: z.string().trim().max(30).optional().nullable(),
            maxMarks: z.coerce.number().int().min(1).max(1000).optional(),
            passingMarks: z.coerce.number().int().min(0).max(1000).optional()
        })
        .refine(
            (d) =>
                d.maxMarks === undefined ||
                d.passingMarks === undefined ||
                d.passingMarks <= d.maxMarks,
            { message: "Passing marks cannot exceed maximum marks", path: ["passingMarks"] }
        )
        .refine((d) => !d.startTime || !d.endTime || d.endTime > d.startTime, {
            message: "End time must be after start time",
            path: ["endTime"]
        })
};

// --- Grading Scale ---
export const gradingScaleQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional()
    })
};

export const saveGradingScaleSchema = {
    body: z
        .object({
            instituteId: positiveInt.optional(),
            bands: z
                .array(
                    z
                        .object({
                            grade: trimmedString("Grade label", 1, 10),
                            minPercentage: z.coerce.number().min(0).max(100),
                            maxPercentage: z.coerce.number().min(0).max(100),
                            gradePoint: z.coerce.number().min(0).max(10).default(0),
                            remarks: z.string().trim().max(60).optional().default(""),
                            isPass: z.boolean().default(true)
                        })
                        .refine((b) => b.maxPercentage >= b.minPercentage, {
                            message: "Max percentage must be >= min percentage"
                        })
                )
                .min(1, "Provide at least one grade band")
                .max(20, "Maximum 20 grade bands allowed")
        })
        .refine(
            (d) => {
                const seen = new Set<string>();
                for (const b of d.bands) {
                    const key = b.grade.toUpperCase();
                    if (seen.has(key)) return false;
                    seen.add(key);
                }
                return true;
            },
            { message: "Duplicate grade labels are not allowed", path: ["bands"] }
        )
        .refine(
            (d) => {
                const sorted = [...d.bands].sort((a, b) => a.minPercentage - b.minPercentage);
                for (let i = 1; i < sorted.length; i++) {
                    if (sorted[i]!.minPercentage <= sorted[i - 1]!.maxPercentage) {
                        return false;
                    }
                }
                return true;
            },
            { message: "Grade percentage bands must not overlap", path: ["bands"] }
        )
};

// --- Marks ---
export const getMarksSheetQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        examScheduleId: positiveInt,
        sectionId: positiveInt.optional()
    })
};

export const bulkSaveMarksSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        examScheduleId: positiveInt,
        sectionId: positiveInt.optional().nullable(),
        records: z
            .array(
                z.object({
                    studentId: positiveInt,
                    entryStatus: marksEntryStatusEnum.default("PRESENT"),
                    marksObtained: z.coerce.number().min(0).max(1000).nullable().optional(),
                    remarks: z.string().trim().max(300).optional().nullable()
                })
            )
            .min(1, "Provide at least one marks record")
            .max(250, "Maximum 250 student records per batch")
    })
};

export const publishMarksSchema = {
    params: idParamSchema,
    body: z.object({
        instituteId: positiveInt.optional(),
        isPublished: z.boolean()
    })
};

export const marksAnalyticsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        examId: positiveInt,
        classId: positiveInt.optional()
    })
};

// --- Report Cards ---
export const listReportCardsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        examId: positiveInt,
        classId: positiveInt,
        sectionId: positiveInt.optional()
    })
};

export const studentReportCardParamSchema = {
    params: z.object({
        examId: positiveInt,
        studentId: positiveInt
    }),
    query: z.object({
        instituteId: positiveInt.optional()
    })
};
