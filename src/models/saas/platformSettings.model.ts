import { pgTable, integer, varchar, boolean, timestamp } from "drizzle-orm/pg-core";

export const platformSettingsTable = pgTable("platformSettingsTable", {
    id: integer("id").primaryKey().default(1),
    platformName: varchar("platformName", { length: 120 }).notNull().default("LayerN Looms ERP"),
    supportEmail: varchar("supportEmail", { length: 255 }).notNull().default("support@layernlooms.com"),
    baseDomain: varchar("baseDomain", { length: 120 }).notNull().default("layernlooms.com"),
    trialPeriodDays: integer("trialPeriodDays").notNull().default(14),
    allowRegistration: boolean("allowRegistration").notNull().default(false),

    stripePublicKey: varchar("stripePublicKey", { length: 255 }).notNull().default(""),
    stripeSecretKey: varchar("stripeSecretKey", { length: 255 }).notNull().default(""),
    razorpayKeyId: varchar("razorpayKeyId", { length: 255 }).notNull().default(""),
    razorpayKeySecret: varchar("razorpayKeySecret", { length: 255 }).notNull().default(""),
    sandboxMode: boolean("sandboxMode").notNull().default(true),

    defaultStudentLimit: integer("defaultStudentLimit").notNull().default(1000),
    defaultStaffLimit: integer("defaultStaffLimit").notNull().default(100),
    maxUploadSizeMb: integer("maxUploadSizeMb").notNull().default(10),
    backupInterval: varchar("backupInterval", { length: 20 }).notNull().default("DAILY"),
    maintenanceMode: boolean("maintenanceMode").notNull().default(false),

    smtpHost: varchar("smtpHost", { length: 255 }).notNull().default(""),
    smtpPort: integer("smtpPort").notNull().default(587),
    smtpSender: varchar("smtpSender", { length: 255 }).notNull().default(""),
    smtpUsername: varchar("smtpUsername", { length: 255 }).notNull().default(""),
    smtpPassword: varchar("smtpPassword", { length: 255 }).notNull().default(""),

    updatedAt: timestamp("updatedAt").defaultNow().$onUpdate(() => new Date())
});
