import { z } from "zod";
import {
    idParamSchema,
    nonNegativeAmount,
    paginationQueryFields,
    positiveInt,
    trimmedString
} from "./common.validator";

const dateYYYYMMDD = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

const timeHHMM = z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in HH:MM (24-hour) format");

export const vehicleTypeEnum = z.enum(["BUS", "VAN", "MINI_BUS", "OTHER"]);
export const vehicleStatusEnum = z.enum(["ACTIVE", "MAINTENANCE", "INACTIVE"]);

export const createVehicleSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        vehicleNumber: trimmedString("Vehicle number", 2, 40),
        vehicleType: vehicleTypeEnum.default("BUS"),
        capacity: z.coerce.number().int().min(1).max(120),
        model: z.string().trim().max(80).optional().nullable(),
        driverName: trimmedString("Driver name", 2, 120),
        driverPhone: trimmedString("Driver phone", 7, 20),
        driverLicenseNo: z.string().trim().max(60).optional().nullable(),
        attendantName: z.string().trim().max(120).optional().nullable(),
        attendantPhone: z.string().trim().max(20).optional().nullable(),
        insuranceExpiry: dateYYYYMMDD.optional().nullable(),
        fitnessExpiry: dateYYYYMMDD.optional().nullable(),
        status: vehicleStatusEnum.default("ACTIVE")
    })
};

export const updateVehicleSchema = {
    params: idParamSchema,
    body: z.object({
        vehicleNumber: trimmedString("Vehicle number", 2, 40).optional(),
        vehicleType: vehicleTypeEnum.optional(),
        capacity: z.coerce.number().int().min(1).max(120).optional(),
        model: z.string().trim().max(80).optional().nullable(),
        driverName: trimmedString("Driver name", 2, 120).optional(),
        driverPhone: trimmedString("Driver phone", 7, 20).optional(),
        driverLicenseNo: z.string().trim().max(60).optional().nullable(),
        attendantName: z.string().trim().max(120).optional().nullable(),
        attendantPhone: z.string().trim().max(20).optional().nullable(),
        insuranceExpiry: dateYYYYMMDD.optional().nullable(),
        fitnessExpiry: dateYYYYMMDD.optional().nullable(),
        status: vehicleStatusEnum.optional()
    })
};

const stopInputSchema = z.object({
    stopName: trimmedString("Stop name", 1, 120),
    pickupTime: timeHHMM,
    dropTime: timeHHMM,
    stopFee: nonNegativeAmount.max(100000).optional().nullable(),
    sequenceOrder: z.coerce.number().int().min(1).max(200)
});

export const createRouteSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        vehicleId: positiveInt.optional().nullable(),
        routeName: trimmedString("Route name", 2, 120),
        routeCode: trimmedString("Route code", 1, 32),
        startPoint: trimmedString("Start point", 2, 120),
        endPoint: trimmedString("End point", 2, 120),
        monthlyFee: nonNegativeAmount.max(100000).default(0),
        isActive: z.boolean().default(true),
        stops: z.array(stopInputSchema).max(60).default([])
    })
};

export const updateRouteSchema = {
    params: idParamSchema,
    body: z.object({
        vehicleId: positiveInt.optional().nullable(),
        routeName: trimmedString("Route name", 2, 120).optional(),
        routeCode: trimmedString("Route code", 1, 32).optional(),
        startPoint: trimmedString("Start point", 2, 120).optional(),
        endPoint: trimmedString("End point", 2, 120).optional(),
        monthlyFee: nonNegativeAmount.max(100000).optional(),
        isActive: z.boolean().optional(),
        stops: z.array(stopInputSchema).max(60).optional()
    })
};

export const listAssignmentsQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        routeId: positiveInt.optional(),
        ...paginationQueryFields
    })
};

export const assignStudentTransportSchema = {
    body: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt,
        studentId: positiveInt,
        routeId: positiveInt,
        stopId: positiveInt.optional().nullable(),
        assignedDate: dateYYYYMMDD.optional(),
        monthlyFeeOverride: nonNegativeAmount.max(100000).optional().nullable()
    })
};

export const transportReportQuerySchema = {
    query: z.object({
        instituteId: positiveInt.optional(),
        academicYearId: positiveInt.optional(),
        format: z.enum(["json", "csv"]).default("json")
    })
};
