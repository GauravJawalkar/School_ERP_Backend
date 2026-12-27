import {
    date,
    index,
    integer,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid
} from "drizzle-orm/pg-core";
import { instituteProfileTable } from "../institute/instituteProfile.model";
import { academicYearsTable, classesTable, sectionsTable } from "../acedemics/academics.model";
import { studentsTable } from "./students.model";
import { usersTable } from "../user/users.model";

export const studentDailyAttendanceStatusEnum = pgEnum("studentDailyAttendanceStatus", [
    "PRESENT",
    "ABSENT",
    "LATE",
    "EXCUSED",
    "HALF_DAY"
]);

export const studentDailyAttendanceTable = pgTable(
    "studentDailyAttendanceTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        academicYearId: integer("academicYearId")
            .references(() => academicYearsTable.id, { onDelete: "cascade" })
            .notNull(),
        classId: integer("classId")
            .references(() => classesTable.id, { onDelete: "cascade" })
            .notNull(),
        sectionId: integer("sectionId").references(() => sectionsTable.id, {
            onDelete: "set null"
        }),
        studentId: integer("studentId")
            .references(() => studentsTable.id, { onDelete: "cascade" })
            .notNull(),
        date: date("date").notNull(),
        status: studentDailyAttendanceStatusEnum("status").notNull(),
        remarks: text("remarks"),
        markedBy: uuid("markedBy").references(() => usersTable.id, { onDelete: "set null" }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_student_attendance_student_date").on(t.studentId, t.date),
        index("idx_student_attendance_lookup").on(
            t.instituteId,
            t.classId,
            t.sectionId,
            t.date
        ),
        index("idx_student_attendance_year_date").on(
            t.instituteId,
            t.academicYearId,
            t.date
        )
    ]
);
