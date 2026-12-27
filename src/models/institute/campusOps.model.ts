import {
    boolean,
    index,
    integer,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uuid,
    varchar
} from "drizzle-orm/pg-core";
import { instituteProfileTable } from "./instituteProfile.model";
import { usersTable } from "../user/users.model";

export const visitorPurposeEnum = pgEnum("visitor_purpose", [
    "PARENT_MEETING",
    "ADMISSION_INQUIRY",
    "DELIVERY",
    "VENDOR",
    "OFFICIAL",
    "OTHER"
]);

export const visitorStatusEnum = pgEnum("visitor_status", [
    "CHECKED_IN",
    "CHECKED_OUT"
]);

export const messageThreadTypeEnum = pgEnum("message_thread_type", [
    "DIRECT",
    "BROADCAST"
]);

export const visitorLogsTable = pgTable(
    "visitorLogsTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        visitorName: varchar("visitorName", { length: 120 }).notNull(),
        phone: varchar("phone", { length: 20 }).notNull(),
        idProofType: varchar("idProofType", { length: 40 }),
        idProofLast4: varchar("idProofLast4", { length: 12 }),
        purpose: visitorPurposeEnum("purpose").default("PARENT_MEETING").notNull(),
        purposeDetail: varchar("purposeDetail", { length: 240 }),
        hostUserId: uuid("hostUserId").references(() => usersTable.id, { onDelete: "set null" }),
        hostName: varchar("hostName", { length: 120 }),
        vehicleNo: varchar("vehicleNo", { length: 30 }),
        badgeNo: varchar("badgeNo", { length: 24 }),
        checkInAt: timestamp("checkInAt").defaultNow().notNull(),
        checkOutAt: timestamp("checkOutAt"),
        status: visitorStatusEnum("status").default("CHECKED_IN").notNull(),
        loggedBy: uuid("loggedBy").references(() => usersTable.id, { onDelete: "set null" }),
        remarks: text("remarks"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
    },
    (t) => [index("idx_visitor_logs_inst_status_in").on(t.instituteId, t.status, t.checkInAt)]
);

export const messageThreadsTable = pgTable(
    "messageThreadsTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        subject: varchar("subject", { length: 180 }).notNull(),
        threadType: messageThreadTypeEnum("threadType").default("DIRECT").notNull(),
        targetAudience: varchar("targetAudience", { length: 40 }),
        createdBy: uuid("createdBy")
            .references(() => usersTable.id, { onDelete: "cascade" })
            .notNull(),
        recipientUserId: uuid("recipientUserId").references(() => usersTable.id, {
            onDelete: "cascade"
        }),
        lastMessageAt: timestamp("lastMessageAt").defaultNow().notNull(),
        lastMessagePreview: varchar("lastMessagePreview", { length: 180 }),
        createdAt: timestamp("createdAt").defaultNow().notNull()
    },
    (t) => [
        index("idx_msg_threads_inst_recipient").on(
            t.instituteId,
            t.recipientUserId,
            t.lastMessageAt
        ),
        index("idx_msg_threads_inst_creator").on(t.instituteId, t.createdBy, t.lastMessageAt)
    ]
);

export const messagesTable = pgTable(
    "messagesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        threadId: integer("threadId")
            .references(() => messageThreadsTable.id, { onDelete: "cascade" })
            .notNull(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        senderId: uuid("senderId")
            .references(() => usersTable.id, { onDelete: "cascade" })
            .notNull(),
        body: text("body").notNull(),
        isRead: boolean("isRead").default(false).notNull(),
        readAt: timestamp("readAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
    },
    (t) => [index("idx_messages_thread_created").on(t.threadId, t.createdAt)]
);
