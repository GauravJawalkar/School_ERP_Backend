import {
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
import { staffTable } from "./staff.model";
import { usersTable } from "../user/users.model";

export const payrollRunStatusEnum = pgEnum("payroll_run_status", [
    "DRAFT",
    "PROCESSED",
    "PAID"
]);

export const payslipStatusEnum = pgEnum("payslip_status", [
    "PENDING",
    "PAID"
]);

export const payrollPaymentModeEnum = pgEnum("payroll_payment_mode", [
    "BANK_TRANSFER",
    "CHEQUE",
    "CASH",
    "UPI"
]);

export const salaryStructuresTable = pgTable(
    "salaryStructuresTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        staffId: integer("staffId")
            .references(() => staffTable.id, { onDelete: "cascade" })
            .notNull(),
        basicSalary: decimal("basicSalary", { precision: 10, scale: 2 }).default("0.00").notNull(),
        hra: decimal("hra", { precision: 10, scale: 2 }).default("0.00").notNull(),
        da: decimal("da", { precision: 10, scale: 2 }).default("0.00").notNull(),
        otherAllowances: decimal("otherAllowances", { precision: 10, scale: 2 }).default("0.00").notNull(),
        pfDeduction: decimal("pfDeduction", { precision: 10, scale: 2 }).default("0.00").notNull(),
        taxDeduction: decimal("taxDeduction", { precision: 10, scale: 2 }).default("0.00").notNull(),
        otherDeductions: decimal("otherDeductions", { precision: 10, scale: 2 }).default("0.00").notNull(),
        effectiveFrom: date("effectiveFrom"),
        updatedBy: uuid("updatedBy").references(() => usersTable.id, { onDelete: "set null" }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_salary_structure_staff").on(t.staffId),
        index("idx_salary_structure_inst").on(t.instituteId)
    ]
);

export const payrollRunsTable = pgTable(
    "payrollRunsTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        month: varchar("month", { length: 7 }).notNull(), // YYYY-MM
        totalGross: decimal("totalGross", { precision: 12, scale: 2 }).default("0.00").notNull(),
        totalDeductions: decimal("totalDeductions", { precision: 12, scale: 2 }).default("0.00").notNull(),
        totalNet: decimal("totalNet", { precision: 12, scale: 2 }).default("0.00").notNull(),
        staffCount: integer("staffCount").default(0).notNull(),
        status: payrollRunStatusEnum("status").default("PROCESSED").notNull(),
        notes: text("notes"),
        processedBy: uuid("processedBy").references(() => usersTable.id, { onDelete: "set null" }),
        processedAt: timestamp("processedAt").defaultNow().notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_payroll_run_inst_month").on(t.instituteId, t.month),
        index("idx_payroll_run_inst").on(t.instituteId)
    ]
);

export const payslipsTable = pgTable(
    "payslipsTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        payrollRunId: integer("payrollRunId")
            .references(() => payrollRunsTable.id, { onDelete: "cascade" })
            .notNull(),
        staffId: integer("staffId")
            .references(() => staffTable.id, { onDelete: "cascade" })
            .notNull(),
        payslipNo: varchar("payslipNo", { length: 60 }).unique().notNull(),
        basicSalary: decimal("basicSalary", { precision: 10, scale: 2 }).default("0.00").notNull(),
        hra: decimal("hra", { precision: 10, scale: 2 }).default("0.00").notNull(),
        da: decimal("da", { precision: 10, scale: 2 }).default("0.00").notNull(),
        otherAllowances: decimal("otherAllowances", { precision: 10, scale: 2 }).default("0.00").notNull(),
        grossSalary: decimal("grossSalary", { precision: 10, scale: 2 }).default("0.00").notNull(),
        pfDeduction: decimal("pfDeduction", { precision: 10, scale: 2 }).default("0.00").notNull(),
        taxDeduction: decimal("taxDeduction", { precision: 10, scale: 2 }).default("0.00").notNull(),
        otherDeductions: decimal("otherDeductions", { precision: 10, scale: 2 }).default("0.00").notNull(),
        totalDeductions: decimal("totalDeductions", { precision: 10, scale: 2 }).default("0.00").notNull(),
        netSalary: decimal("netSalary", { precision: 10, scale: 2 }).default("0.00").notNull(),
        status: payslipStatusEnum("status").default("PENDING").notNull(),
        paymentMode: payrollPaymentModeEnum("paymentMode"),
        paymentReference: varchar("paymentReference", { length: 120 }),
        paidAt: timestamp("paidAt"),
        paidBy: uuid("paidBy").references(() => usersTable.id, { onDelete: "set null" }),
        remarks: text("remarks"),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_payslip_run_staff").on(t.payrollRunId, t.staffId),
        index("idx_payslip_inst_staff").on(t.instituteId, t.staffId)
    ]
);
