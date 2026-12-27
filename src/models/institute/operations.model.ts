import {
    boolean,
    date,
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
import { instituteProfileTable } from "./instituteProfile.model";
import {
    academicYearsTable,
    classesTable,
    classSubjectsTable,
    sectionsTable
} from "../acedemics/academics.model";
import { studentsTable } from "../students/students.model";
import { usersTable } from "../user/users.model";

export const noticeAudienceEnum = pgEnum("notice_audience", [
    "ALL",
    "TEACHERS",
    "STAFF",
    "STUDENTS",
    "PARENTS",
    "CLASS"
]);

export const noticePriorityEnum = pgEnum("notice_priority", [
    "NORMAL",
    "IMPORTANT",
    "URGENT"
]);

export const certificateTypeEnum = pgEnum("certificate_type", [
    "BONAFIDE",
    "TRANSFER",
    "CHARACTER",
    "STUDY",
    "CUSTOM"
]);

export const certificateStatusEnum = pgEnum("certificate_status", [
    "ISSUED",
    "REVOKED"
]);

export const noticesTable = pgTable(
    "noticesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        title: varchar("title", { length: 180 }).notNull(),
        content: text("content").notNull(),
        audience: noticeAudienceEnum("audience").default("ALL").notNull(),
        targetClassId: integer("targetClassId").references(() => classesTable.id, {
            onDelete: "set null"
        }),
        priority: noticePriorityEnum("priority").default("NORMAL").notNull(),
        isPinned: boolean("isPinned").default(false).notNull(),
        isPublished: boolean("isPublished").default(true).notNull(),
        publishDate: date("publishDate").notNull(),
        expiresAt: date("expiresAt"),
        createdBy: uuid("createdBy").references(() => usersTable.id, { onDelete: "set null" }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [index("idx_notices_inst_pub").on(t.instituteId, t.isPublished, t.publishDate)]
);

export const homeworkTable = pgTable(
    "homeworkTable",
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
        classSubjectId: integer("classSubjectId")
            .references(() => classSubjectsTable.id, { onDelete: "cascade" })
            .notNull(),
        title: varchar("title", { length: 180 }).notNull(),
        description: text("description").notNull(),
        dueDate: date("dueDate").notNull(),
        attachmentUrl: text("attachmentUrl"),
        attachmentName: varchar("attachmentName", { length: 200 }),
        referenceLink: text("referenceLink"),
        assignedBy: uuid("assignedBy").references(() => usersTable.id, { onDelete: "set null" }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [index("idx_homework_inst_class_due").on(t.instituteId, t.classId, t.dueDate)]
);

export const certificateTemplatesTable = pgTable(
    "certificateTemplatesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        name: varchar("name", { length: 120 }).notNull(),
        certificateType: certificateTypeEnum("certificateType").default("BONAFIDE").notNull(),
        title: varchar("title", { length: 160 }).notNull(),
        bodyTemplate: text("bodyTemplate").notNull(),
        isActive: boolean("isActive").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [uniqueIndex("uq_cert_template_inst_name").on(t.instituteId, t.name)]
);

export const issuedCertificatesTable = pgTable(
    "issuedCertificatesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        studentId: integer("studentId")
            .references(() => studentsTable.id, { onDelete: "cascade" })
            .notNull(),
        templateId: integer("templateId").references(() => certificateTemplatesTable.id, {
            onDelete: "set null"
        }),
        certificateNo: varchar("certificateNo", { length: 60 }).unique().notNull(),
        certificateType: certificateTypeEnum("certificateType").notNull(),
        title: varchar("title", { length: 160 }).notNull(),
        renderedBody: text("renderedBody").notNull(),
        purpose: varchar("purpose", { length: 200 }),
        remarks: text("remarks"),
        status: certificateStatusEnum("status").default("ISSUED").notNull(),
        issuedDate: date("issuedDate").notNull(),
        issuedBy: uuid("issuedBy").references(() => usersTable.id, { onDelete: "set null" }),
        revokedAt: timestamp("revokedAt"),
        revokeReason: text("revokeReason"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
    },
    (t) => [index("idx_issued_cert_inst_student").on(t.instituteId, t.studentId)]
);
