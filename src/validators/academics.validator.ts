import { z } from "zod";
import { idParamSchema, positiveInt, studentIdParamSchema, trimmedString } from "./common.validator";

export const subjectTypeEnum = z.enum(["THEORY", "PRACTICAL", "LAB"], {
    message: "Subject type must be THEORY, PRACTICAL, or LAB"
});

export const dayOfWeekEnum = z.enum(["1", "2", "3", "4", "5", "6", "7"], {
    message: "Day of week must be between 1 (Mon) and 7 (Sun)"
});

export const timetableSlotTypeEnum = z.enum(["CLASS", "SHORT_BREAK", "LONG_BREAK"], {
    message: "Slot type must be CLASS, SHORT_BREAK, or LONG_BREAK"
});

export const studentDailyAttendanceStatusEnum = z.enum(
    ["PRESENT", "ABSENT", "LATE", "EXCUSED", "HALF_DAY"],
    { message: "Invalid attendance status" }
);

const timeHHMM = z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in 24-hour HH:MM format");

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

const monthYYYYMM = z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be in YYYY-MM format");

// --- Subjects ---
export const listSubjectsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        search: z.string().trim().max(100).optional(),
        type: subjectTypeEnum.optional(),
        includeInactive: z.enum(["true", "false"]).optional()
    })
};

export const createSubjectBodySchema = {
    body: z.object({
        name: trimmedString("Subject name", 1, 50),
        code: z.string().trim().max(20).optional().nullable(),
        type: subjectTypeEnum,
        description: z.string().trim().max(255).optional().nullable(),
        isActive: z.boolean().optional().default(true),
        instituteId: positiveInt.optional()
    })
};

export const updateSubjectSchema = {
    params: idParamSchema,
    body: z.object({
        name: trimmedString("Subject name", 1, 50).optional(),
        code: z.string().trim().max(20).optional().nullable(),
        type: subjectTypeEnum.optional(),
        description: z.string().trim().max(255).optional().nullable(),
        isActive: z.boolean().optional()
    })
};

export const deleteByIdSchema = {
    params: idParamSchema
};

// --- Class Subjects ---
export const listClassSubjectsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        classId: positiveInt.optional(),
        academicYearId: positiveInt.optional()
    })
};

export const createClassSubjectSchema = {
    body: z
        .object({
            classId: positiveInt,
            subjectId: positiveInt,
            academicYearId: positiveInt,
            displayName: trimmedString("Display name", 1, 100),
            maxMarks: z.coerce.number().int().min(1).max(1000).optional().nullable(),
            minPassingMarks: z.coerce.number().int().min(0).max(1000).optional().nullable(),
            isCompulsory: z.boolean().optional().default(true),
            isActive: z.boolean().optional().default(true),
            instituteId: positiveInt.optional()
        })
        .refine(
            (d) =>
                d.maxMarks === undefined ||
                d.maxMarks === null ||
                d.minPassingMarks === undefined ||
                d.minPassingMarks === null ||
                d.minPassingMarks <= d.maxMarks,
            {
                message: "Minimum passing marks cannot exceed maximum marks",
                path: ["minPassingMarks"]
            }
        )
};

export const updateClassSubjectSchema = {
    params: idParamSchema,
    body: z
        .object({
            displayName: trimmedString("Display name", 1, 100).optional(),
            maxMarks: z.coerce.number().int().min(1).max(1000).optional().nullable(),
            minPassingMarks: z.coerce.number().int().min(0).max(1000).optional().nullable(),
            isCompulsory: z.boolean().optional(),
            isActive: z.boolean().optional()
        })
        .refine(
            (d) =>
                d.maxMarks === undefined ||
                d.maxMarks === null ||
                d.minPassingMarks === undefined ||
                d.minPassingMarks === null ||
                d.minPassingMarks <= d.maxMarks,
            {
                message: "Minimum passing marks cannot exceed maximum marks",
                path: ["minPassingMarks"]
            }
        )
};

// --- Teacher Allocations ---
export const listAllocationsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        classId: positiveInt.optional(),
        sectionId: positiveInt.optional(),
        teacherId: positiveInt.optional()
    })
};

export const createAllocationSchema = {
    body: z.object({
        academicYearId: positiveInt,
        classId: positiveInt,
        sectionId: positiveInt,
        classSubjectId: positiveInt.optional(),
        subjectId: positiveInt.optional(), // backwards-compatible alias used by legacy callers
        staffId: positiveInt,
        instituteId: positiveInt.optional()
    }).refine(
        (d) => Boolean(d.classSubjectId || d.subjectId),
        { message: "classSubjectId is required", path: ["classSubjectId"] }
    )
};

// --- Timetable ---
export const listTimetableQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        classId: positiveInt.optional(),
        sectionId: positiveInt.optional(),
        teacherId: positiveInt.optional()
    })
};

export const createTimetableSlotSchema = {
    body: z
        .object({
            classId: positiveInt,
            sectionId: positiveInt,
            dayOfWeek: dayOfWeekEnum,
            startTime: timeHHMM,
            endTime: timeHHMM,
            slotType: timetableSlotTypeEnum.optional().default("CLASS"),
            label: z.string().trim().max(80).optional().nullable(),
            subjectAllocationId: positiveInt.optional().nullable(),
            classSubjectId: positiveInt.optional(),
            subjectId: positiveInt.optional(),
            staffId: positiveInt.optional(),
            roomNumber: z.string().trim().max(30).optional().nullable(),
            instituteId: positiveInt.optional()
        })
        .refine((d) => d.endTime > d.startTime, {
            message: "End time must be after start time",
            path: ["endTime"]
        })
        .refine(
            (d) =>
                d.slotType !== "CLASS" ||
                Boolean(d.subjectAllocationId) ||
                Boolean((d.classSubjectId || d.subjectId) && d.staffId),
            {
                message: "Select an allocated subject & teacher, or choose a subject and teacher",
                path: ["subjectAllocationId"]
            }
        )
};

export const updateTimetableSlotSchema = {
    params: idParamSchema,
    body: z
        .object({
            dayOfWeek: dayOfWeekEnum.optional(),
            startTime: timeHHMM.optional(),
            endTime: timeHHMM.optional(),
            slotType: timetableSlotTypeEnum.optional(),
            label: z.string().trim().max(80).optional().nullable(),
            subjectAllocationId: positiveInt.optional().nullable(),
            classSubjectId: positiveInt.optional(),
            subjectId: positiveInt.optional(),
            staffId: positiveInt.optional(),
            roomNumber: z.string().trim().max(30).optional().nullable()
        })
        .refine(
            (d) => !d.startTime || !d.endTime || d.endTime > d.startTime,
            { message: "End time must be after start time", path: ["endTime"] }
        )
};

// --- Student Attendance ---
export const getAttendanceSheetQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        classId: positiveInt,
        sectionId: positiveInt.optional(),
        date: dateYYYYMMDD
    })
};

export const bulkMarkAttendanceSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt,
        classId: positiveInt,
        sectionId: positiveInt.optional().nullable(),
        date: dateYYYYMMDD,
        records: z
            .array(
                z.object({
                    studentId: positiveInt,
                    status: studentDailyAttendanceStatusEnum,
                    remarks: z.string().trim().max(300).optional().nullable()
                })
            )
            .min(1, "Provide at least one student attendance record")
            .max(250, "Maximum 250 student records per batch")
    })
};

export const updateAttendanceRecordSchema = {
    params: idParamSchema,
    body: z.object({
        status: studentDailyAttendanceStatusEnum,
        remarks: z.string().trim().max(300).optional().nullable()
    })
};

export const studentAttendanceHistorySchema = {
    params: studentIdParamSchema,
    query: z.object({
        instituteId: positiveInt.optional(),
        month: monthYYYYMM.optional(),
        academicYearId: positiveInt.optional()
    })
};

export const attendanceReportQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        classId: positiveInt,
        sectionId: positiveInt.optional(),
        month: monthYYYYMM
    })
};
