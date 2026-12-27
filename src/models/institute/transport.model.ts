import {
    boolean,
    date,
    index,
    integer,
    numeric,
    pgEnum,
    pgTable,
    timestamp,
    uniqueIndex,
    varchar
} from "drizzle-orm/pg-core";
import { instituteProfileTable } from "./instituteProfile.model";
import { academicYearsTable } from "../acedemics/academics.model";
import { studentsTable } from "../students/students.model";

export const vehicleTypeEnum = pgEnum("vehicle_type", [
    "BUS",
    "VAN",
    "MINI_BUS",
    "OTHER"
]);

export const vehicleStatusEnum = pgEnum("vehicle_status", [
    "ACTIVE",
    "MAINTENANCE",
    "INACTIVE"
]);

export const transportVehiclesTable = pgTable(
    "transportVehiclesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        vehicleNumber: varchar("vehicleNumber", { length: 40 }).notNull(),
        vehicleType: vehicleTypeEnum("vehicleType").default("BUS").notNull(),
        capacity: integer("capacity").notNull(),
        model: varchar("model", { length: 80 }),
        driverName: varchar("driverName", { length: 120 }).notNull(),
        driverPhone: varchar("driverPhone", { length: 20 }).notNull(),
        driverLicenseNo: varchar("driverLicenseNo", { length: 60 }),
        attendantName: varchar("attendantName", { length: 120 }),
        attendantPhone: varchar("attendantPhone", { length: 20 }),
        insuranceExpiry: date("insuranceExpiry"),
        fitnessExpiry: date("fitnessExpiry"),
        status: vehicleStatusEnum("status").default("ACTIVE").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_transport_vehicles_inst_num").on(t.instituteId, t.vehicleNumber),
        index("idx_transport_vehicles_inst_status").on(t.instituteId, t.status)
    ]
);

export const transportRoutesTable = pgTable(
    "transportRoutesTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        vehicleId: integer("vehicleId").references(() => transportVehiclesTable.id, {
            onDelete: "set null"
        }),
        routeName: varchar("routeName", { length: 120 }).notNull(),
        routeCode: varchar("routeCode", { length: 32 }).notNull(),
        startPoint: varchar("startPoint", { length: 120 }).notNull(),
        endPoint: varchar("endPoint", { length: 120 }).notNull(),
        monthlyFee: numeric("monthlyFee", { precision: 10, scale: 2 }).default("0.00").notNull(),
        isActive: boolean("isActive").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_transport_routes_inst_code").on(t.instituteId, t.routeCode),
        index("idx_transport_routes_inst_vehicle").on(t.instituteId, t.vehicleId)
    ]
);

export const transportStopsTable = pgTable(
    "transportStopsTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        routeId: integer("routeId")
            .references(() => transportRoutesTable.id, { onDelete: "cascade" })
            .notNull(),
        stopName: varchar("stopName", { length: 120 }).notNull(),
        pickupTime: varchar("pickupTime", { length: 10 }).notNull(),
        dropTime: varchar("dropTime", { length: 10 }).notNull(),
        stopFee: numeric("stopFee", { precision: 10, scale: 2 }),
        sequenceOrder: integer("sequenceOrder").default(1).notNull()
    },
    (t) => [index("idx_transport_stops_route_seq").on(t.routeId, t.sequenceOrder)]
);

export const studentTransportTable = pgTable(
    "studentTransportTable",
    {
        id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer("instituteId")
            .references(() => instituteProfileTable.id, { onDelete: "cascade" })
            .notNull(),
        academicYearId: integer("academicYearId")
            .references(() => academicYearsTable.id, { onDelete: "cascade" })
            .notNull(),
        studentId: integer("studentId")
            .references(() => studentsTable.id, { onDelete: "cascade" })
            .notNull(),
        routeId: integer("routeId")
            .references(() => transportRoutesTable.id, { onDelete: "cascade" })
            .notNull(),
        stopId: integer("stopId").references(() => transportStopsTable.id, {
            onDelete: "set null"
        }),
        assignedDate: date("assignedDate").notNull(),
        monthlyFeeOverride: numeric("monthlyFeeOverride", { precision: 10, scale: 2 }),
        isActive: boolean("isActive").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").$onUpdate(() => new Date())
    },
    (t) => [
        uniqueIndex("uq_student_transport_inst_year_student").on(
            t.instituteId,
            t.academicYearId,
            t.studentId
        ),
        index("idx_student_transport_inst_route").on(t.instituteId, t.routeId, t.isActive)
    ]
);
