import {
    boolean,
    date,
    index,
    integer,
    numeric,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    varchar
} from "drizzle-orm/pg-core";
import { instituteProfileTable } from "./instituteProfile.model";
import { studentsTable } from "../students/students.model";
import { staffTable } from "../staff/staff.model";
import { usersTable } from "../user/users.model";

export const libraryBorrowerTypeEnum = pgEnum("library_borrower_type", [
    "STUDENT",
    "STAFF"
]);

export const libraryIssueStatusEnum = pgEnum("library_issue_status", [
    "ISSUED",
    "RETURNED",
    "LOST"
]);

export const libraryFineStatusEnum = pgEnum("library_fine_status", [
    "NONE",
    "UNPAID",
    "PAID",
    "WAIVED"
]);

export const librarySettingsTable = pgTable("librarySettingsTable", {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    instituteId: integer("instituteId")
        .references(() => instituteProfileTable.id, { onDelete: "cascade" })
        .notNull()
        .unique(),
    finePerDay: numeric("finePerDay", { precision: 10, scale: 2 }).default("5.00").notNull(),
    maxFine: numeric("maxFine", { precision: 10, scale: 2 }).default("500.00").notNull(),
    defaultLoanDays: integer("defaultLoanDays").default(14).notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().$onUpdate(() => new Date())
});

export const libraryBooksTable = pgTable(
    "libraryBooksTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        title: varchar("title", { length: 200 }).notNull(),
        author: varchar("author", { length: 160 }).notNull(),
        isbn: varchar("isbn", { length: 32 }),
        category: varchar("category", { length: 80 }),
        publisher: varchar("publisher", { length: 120 }),
        publishYear: integer("publishYear"),
        rackLocation: varchar("rackLocation", { length: 60 }),
        totalCopies: integer("totalCopies").default(1).notNull(),
        availableCopies: integer("availableCopies").default(1).notNull(),
        unitPrice: numeric("unitPrice", { precision: 10, scale: 2 }),
        isActive: boolean("isActive").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_library_books_inst_isbn").on(t.instituteId, t.isbn),
        index("idx_library_books_inst_cat_active").on(t.instituteId, t.category, t.isActive)
    ]
);

export const libraryIssuesTable = pgTable(
    "libraryIssuesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        bookId: integer("bookId")
            .references(() => libraryBooksTable.id, { onDelete: "restrict" })
            .notNull(),
        borrowerType: libraryBorrowerTypeEnum("borrowerType").default("STUDENT").notNull(),
        studentId: integer("studentId").references(() => studentsTable.id, {
            onDelete: "cascade"
        }),
        staffId: integer("staffId").references(() => staffTable.id, {
            onDelete: "cascade"
        }),
        issueDate: date("issueDate").notNull(),
        dueDate: date("dueDate").notNull(),
        returnDate: date("returnDate"),
        status: libraryIssueStatusEnum("status").default("ISSUED").notNull(),
        fineAmount: numeric("fineAmount", { precision: 10, scale: 2 }).default("0.00").notNull(),
        fineStatus: libraryFineStatusEnum("fineStatus").default("NONE").notNull(),
        fineNote: text("fineNote"),
        issuedBy: uuid("issuedBy").references(() => usersTable.id, { onDelete: "set null" }),
        returnedTo: uuid("returnedTo").references(() => usersTable.id, { onDelete: "set null" }),
        remarks: text("remarks"),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        index("idx_library_issues_inst_status_due").on(t.instituteId, t.status, t.dueDate),
        index("idx_library_issues_inst_book").on(t.instituteId, t.bookId),
        index("idx_library_issues_inst_student").on(t.instituteId, t.studentId)
    ]
);
