import {
    boolean,
    date,
    decimal,
    index,
    integer,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    varchar
} from "drizzle-orm/pg-core";
import { instituteProfileTable } from "../institute/instituteProfile.model";
import {
    academicYearsTable,
    classesTable,
    classSubjectsTable
} from "./academics.model";
import { studentsTable } from "../students/students.model";
import { usersTable } from "../user/users.model";

// Lowercase snake_case PostgreSQL enum names avoid Drizzle-Kit casing errors on ALTER TABLE
export const examTypeEnum = pgEnum("exam_type", [
    "UNIT_TEST",
    "MID_TERM",
    "FINAL",
    "PRACTICAL",
    "QUARTERLY",
    "HALF_YEARLY",
    "ANNUAL",
    "CUSTOM"
]);

export const examStatusEnum = pgEnum("exam_status", [
    "DRAFT",
    "SCHEDULED",
    "ONGOING",
    "COMPLETED",
    "PUBLISHED"
]);

export const resultDisplayModeEnum = pgEnum("result_display_mode", [
    "BOTH",
    "GRADE",
    "PERCENTAGE"
]);

export const marksEntryStatusEnum = pgEnum("marks_entry_status", [
    "PRESENT",
    "ABSENT",
    "EXEMPT"
]);

export const examsTable = pgTable(
    "examsTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        academicYearId: integer("academicYearId")
            .references(() => academicYearsTable.id, { onDelete: "cascade" })
            .notNull(),
        name: varchar("name", { length: 120 }).notNull(),
        examType: examTypeEnum("examType").default("MID_TERM").notNull(),
        resultDisplayMode: resultDisplayModeEnum("resultDisplayMode")
            .default("BOTH")
            .notNull(),
        startDate: date("startDate").notNull(),
        endDate: date("endDate").notNull(),
        status: examStatusEnum("status").default("DRAFT").notNull(),
        description: text("description"),
        createdBy: uuid("createdBy").references(() => usersTable.id, {
            onDelete: "set null"
        }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_exam_inst_year_name").on(t.instituteId, t.academicYearId, t.name),
        index("idx_exams_inst_year").on(t.instituteId, t.academicYearId)
    ]
);

export const examSchedulesTable = pgTable(
    "examSchedulesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        examId: integer("examId")
            .references(() => examsTable.id, { onDelete: "cascade" })
            .notNull(),
        classId: integer("classId")
            .references(() => classesTable.id, { onDelete: "cascade" })
            .notNull(),
        classSubjectId: integer("classSubjectId")
            .references(() => classSubjectsTable.id, { onDelete: "cascade" })
            .notNull(),
        examDate: date("examDate").notNull(),
        startTime: varchar("startTime", { length: 10 }),
        endTime: varchar("endTime", { length: 10 }),
        roomNumber: varchar("roomNumber", { length: 30 }),
        maxMarks: integer("maxMarks").default(100).notNull(),
        passingMarks: integer("passingMarks").default(33).notNull(),
        isPublished: boolean("isPublished").default(false).notNull(),
        publishedAt: timestamp("publishedAt"),
        publishedBy: uuid("publishedBy").references(() => usersTable.id, {
            onDelete: "set null"
        }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_exam_schedule_class_subject").on(
            t.examId,
            t.classId,
            t.classSubjectId
        ),
        index("idx_exam_schedules_inst_exam").on(t.instituteId, t.examId)
    ]
);

export const gradingScalesTable = pgTable(
    "gradingScalesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        grade: varchar("grade", { length: 10 }).notNull(),
        minPercentage: decimal("minPercentage", { precision: 5, scale: 2 }).notNull(),
        maxPercentage: decimal("maxPercentage", { precision: 5, scale: 2 }).notNull(),
        gradePoint: decimal("gradePoint", { precision: 4, scale: 2 }).default("0.00").notNull(),
        remarks: varchar("remarks", { length: 60 }),
        isPass: boolean("isPass").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [uniqueIndex("uq_grading_scale_inst_grade").on(t.instituteId, t.grade)]
);

export const marksTable = pgTable(
    "marksTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        examScheduleId: integer("examScheduleId")
            .references(() => examSchedulesTable.id, { onDelete: "cascade" })
            .notNull(),
        studentId: integer("studentId")
            .references(() => studentsTable.id, { onDelete: "cascade" })
            .notNull(),
        marksObtained: decimal("marksObtained", { precision: 6, scale: 2 }),
        entryStatus: marksEntryStatusEnum("entryStatus").default("PRESENT").notNull(),
        remarks: text("remarks"),
        enteredBy: uuid("enteredBy").references(() => usersTable.id, {
            onDelete: "set null"
        }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_marks_schedule_student").on(t.examScheduleId, t.studentId),
        index("idx_marks_inst_student").on(t.instituteId, t.studentId)
    ]
);
