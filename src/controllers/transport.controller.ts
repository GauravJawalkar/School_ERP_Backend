import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    classesTable,
    sectionsTable,
    studentsTable,
    studentTransportTable,
    transportRoutesTable,
    transportStopsTable,
    transportVehiclesTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import { buildCsv } from "../helpers/csv.helper";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

function todayISO(): string {
    return new Date().toISOString().split("T")[0]!;
}

function roundMoney(v: number): number {
    return Math.round((Number(v) || 0) * 100) / 100;
}

async function resolveScope(req: Request, explicitInstituteId?: number | string | null) {
    const auth = await getLoggedInUserDetails(req);
    const parsedExplicit = explicitInstituteId ? Number(explicitInstituteId) : undefined;
    const targetInstituteId =
        auth.isSuperAdmin && parsedExplicit && !isNaN(parsedExplicit)
            ? parsedExplicit
            : auth.instituteId;
    if (!targetInstituteId || isNaN(targetInstituteId)) {
        throw new ApiError(400, "Institute context is required");
    }
    return { ...auth, targetInstituteId };
}

// ============================================================
// VEHICLES
// ============================================================

export const listVehicles = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const rows = await db
        .select()
        .from(transportVehiclesTable)
        .where(eq(transportVehiclesTable.instituteId, targetInstituteId))
        .orderBy(asc(transportVehiclesTable.vehicleNumber));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched transport vehicles",
        data: rows
    });
};

export const createVehicle = async (req: Request, res: Response) => {
    const body = req.body;
    const { targetInstituteId } = await resolveScope(req, body.instituteId);

    const [created] = await db
        .insert(transportVehiclesTable)
        .values({
            instituteId: targetInstituteId,
            vehicleNumber: body.vehicleNumber.toUpperCase(),
            vehicleType: body.vehicleType,
            capacity: body.capacity,
            model: body.model || null,
            driverName: body.driverName,
            driverPhone: body.driverPhone,
            driverLicenseNo: body.driverLicenseNo || null,
            attendantName: body.attendantName || null,
            attendantPhone: body.attendantPhone || null,
            insuranceExpiry: body.insuranceExpiry || null,
            fitnessExpiry: body.fitnessExpiry || null,
            status: body.status
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Vehicle added successfully",
        data: created
    });
};

export const updateVehicle = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(transportVehiclesTable)
        .where(eq(transportVehiclesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Vehicle not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const payload: Partial<typeof transportVehiclesTable.$inferInsert> = {
        updatedAt: new Date()
    };
    for (const key of [
        "vehicleType",
        "capacity",
        "model",
        "driverName",
        "driverPhone",
        "driverLicenseNo",
        "attendantName",
        "attendantPhone",
        "insuranceExpiry",
        "fitnessExpiry",
        "status"
    ] as const) {
        if (req.body[key] !== undefined) (payload as any)[key] = req.body[key] ?? null;
    }
    if (req.body.vehicleNumber !== undefined) {
        payload.vehicleNumber = String(req.body.vehicleNumber).toUpperCase();
    }

    const [updated] = await db
        .update(transportVehiclesTable)
        .set(payload)
        .where(eq(transportVehiclesTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Vehicle updated",
        data: updated
    });
};

export const deleteVehicle = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(transportVehiclesTable)
        .where(eq(transportVehiclesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Vehicle not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const [used] = await db
        .select({ id: transportRoutesTable.id })
        .from(transportRoutesTable)
        .where(
            and(eq(transportRoutesTable.vehicleId, id), eq(transportRoutesTable.isActive, true))
        )
        .limit(1);

    if (used) {
        throw new ApiError(409, "Cannot delete a vehicle currently assigned to an active route");
    }

    await db.delete(transportVehiclesTable).where(eq(transportVehiclesTable.id, id));
    return res.status(200).json({
        success: true,
        status: 200,
        message: "Vehicle deleted"
    });
};

// ============================================================
// ROUTES & STOPS
// ============================================================

export const listRoutes = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const [routes, stops, counts] = await Promise.all([
        db
            .select({
                id: transportRoutesTable.id,
                vehicleId: transportRoutesTable.vehicleId,
                routeName: transportRoutesTable.routeName,
                routeCode: transportRoutesTable.routeCode,
                startPoint: transportRoutesTable.startPoint,
                endPoint: transportRoutesTable.endPoint,
                monthlyFee: transportRoutesTable.monthlyFee,
                isActive: transportRoutesTable.isActive,
                vehicleNumber: transportVehiclesTable.vehicleNumber,
                vehicleCapacity: transportVehiclesTable.capacity,
                driverName: transportVehiclesTable.driverName,
                driverPhone: transportVehiclesTable.driverPhone
            })
            .from(transportRoutesTable)
            .leftJoin(
                transportVehiclesTable,
                eq(transportRoutesTable.vehicleId, transportVehiclesTable.id)
            )
            .where(eq(transportRoutesTable.instituteId, targetInstituteId))
            .orderBy(asc(transportRoutesTable.routeCode)),
        db
            .select()
            .from(transportStopsTable)
            .where(eq(transportStopsTable.instituteId, targetInstituteId))
            .orderBy(asc(transportStopsTable.sequenceOrder)),
        db
            .select({
                routeId: studentTransportTable.routeId,
                assignedCount: sql<number>`count(*)::int`
            })
            .from(studentTransportTable)
            .where(
                and(
                    eq(studentTransportTable.instituteId, targetInstituteId),
                    eq(studentTransportTable.isActive, true)
                )
            )
            .groupBy(studentTransportTable.routeId)
    ]);

    const countMap = new Map(counts.map((c) => [c.routeId, c.assignedCount]));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched transport routes",
        data: routes.map((r) => ({
            ...r,
            monthlyFee: Number(r.monthlyFee),
            assignedCount: countMap.get(r.id) ?? 0,
            stops: stops
                .filter((s) => s.routeId === r.id)
                .map((s) => ({
                    ...s,
                    stopFee: s.stopFee != null ? Number(s.stopFee) : null
                }))
        }))
    });
};

export const createRoute = async (req: Request, res: Response) => {
    const body = req.body;
    const { targetInstituteId } = await resolveScope(req, body.instituteId);

    const created = await db.transaction(async (tx) => {
        if (body.vehicleId) {
            const [veh] = await tx
                .select({ id: transportVehiclesTable.id })
                .from(transportVehiclesTable)
                .where(
                    and(
                        eq(transportVehiclesTable.id, body.vehicleId),
                        eq(transportVehiclesTable.instituteId, targetInstituteId)
                    )
                )
                .limit(1);
            if (!veh) throw new ApiError(404, "Selected vehicle not found in this institute");
        }

        const [route] = await tx
            .insert(transportRoutesTable)
            .values({
                instituteId: targetInstituteId,
                vehicleId: body.vehicleId ?? null,
                routeName: body.routeName,
                routeCode: body.routeCode.toUpperCase(),
                startPoint: body.startPoint,
                endPoint: body.endPoint,
                monthlyFee: roundMoney(body.monthlyFee).toFixed(2),
                isActive: body.isActive ?? true
            })
            .returning();

        if (route && Array.isArray(body.stops) && body.stops.length > 0) {
            await tx.insert(transportStopsTable).values(
                body.stops.map((s: any, idx: number) => ({
                    instituteId: targetInstituteId,
                    routeId: route.id,
                    stopName: s.stopName,
                    pickupTime: s.pickupTime,
                    dropTime: s.dropTime,
                    stopFee: s.stopFee != null ? roundMoney(s.stopFee).toFixed(2) : null,
                    sequenceOrder: s.sequenceOrder || idx + 1
                }))
            );
        }

        return route;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Route created successfully",
        data: created
    });
};

export const updateRoute = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(transportRoutesTable)
            .where(eq(transportRoutesTable.id, id))
            .limit(1);

        if (!existing) throw new ApiError(404, "Route not found");
        if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden");
        }

        const payload: Partial<typeof transportRoutesTable.$inferInsert> = {
            updatedAt: new Date()
        };
        for (const key of ["vehicleId", "routeName", "startPoint", "endPoint", "isActive"] as const) {
            if (req.body[key] !== undefined) (payload as any)[key] = req.body[key] ?? null;
        }
        if (req.body.routeCode !== undefined) {
            payload.routeCode = String(req.body.routeCode).toUpperCase();
        }
        if (req.body.monthlyFee !== undefined) {
            payload.monthlyFee = roundMoney(req.body.monthlyFee).toFixed(2);
        }

        const [route] = await tx
            .update(transportRoutesTable)
            .set(payload)
            .where(eq(transportRoutesTable.id, id))
            .returning();

        if (Array.isArray(req.body.stops)) {
            await tx.delete(transportStopsTable).where(eq(transportStopsTable.routeId, id));
            if (req.body.stops.length > 0) {
                await tx.insert(transportStopsTable).values(
                    req.body.stops.map((s: any, idx: number) => ({
                        instituteId: existing.instituteId,
                        routeId: id,
                        stopName: s.stopName,
                        pickupTime: s.pickupTime,
                        dropTime: s.dropTime,
                        stopFee: s.stopFee != null ? roundMoney(s.stopFee).toFixed(2) : null,
                        sequenceOrder: s.sequenceOrder || idx + 1
                    }))
                );
            }
        }

        return route;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Route updated successfully",
        data: updated
    });
};

export const deleteRoute = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(transportRoutesTable)
        .where(eq(transportRoutesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Route not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const [assigned] = await db
        .select({ id: studentTransportTable.id })
        .from(studentTransportTable)
        .where(
            and(eq(studentTransportTable.routeId, id), eq(studentTransportTable.isActive, true))
        )
        .limit(1);

    if (assigned) {
        throw new ApiError(409, "Unassign students from this route before deleting it");
    }

    await db.delete(transportRoutesTable).where(eq(transportRoutesTable.id, id));
    return res.status(200).json({
        success: true,
        status: 200,
        message: "Route deleted"
    });
};

// ============================================================
// STUDENT ASSIGNMENTS
// ============================================================

export const listAssignments = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const conditions = [
        eq(studentTransportTable.instituteId, targetInstituteId),
        eq(studentTransportTable.isActive, true)
    ];

    if (q.academicYearId) {
        conditions.push(eq(studentTransportTable.academicYearId, Number(q.academicYearId)));
    }
    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });
    if (q.routeId) conditions.push(eq(studentTransportTable.routeId, Number(q.routeId)));
    const assignPattern = buildSafeIlikePattern(q.search);
    if (assignPattern) {
        conditions.push(
            or(
                ilike(studentsTable.firstName, assignPattern),
                ilike(studentsTable.lastName, assignPattern),
                ilike(transportRoutesTable.routeName, assignPattern),
                ilike(transportRoutesTable.routeCode, assignPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(studentTransportTable)
            .innerJoin(studentsTable, eq(studentTransportTable.studentId, studentsTable.id))
            .innerJoin(transportRoutesTable, eq(studentTransportTable.routeId, transportRoutesTable.id))
            .where(whereClause),
        db
            .select({
                id: studentTransportTable.id,
                academicYearId: studentTransportTable.academicYearId,
                studentId: studentTransportTable.studentId,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                admissionNo: studentsTable.admissionNo,
                className: classesTable.className,
                sectionName: sectionsTable.name,
                routeId: studentTransportTable.routeId,
                routeName: transportRoutesTable.routeName,
                routeCode: transportRoutesTable.routeCode,
                routeMonthlyFee: transportRoutesTable.monthlyFee,
                stopId: studentTransportTable.stopId,
                stopName: transportStopsTable.stopName,
                pickupTime: transportStopsTable.pickupTime,
                stopFee: transportStopsTable.stopFee,
                monthlyFeeOverride: studentTransportTable.monthlyFeeOverride,
                assignedDate: studentTransportTable.assignedDate
            })
            .from(studentTransportTable)
            .innerJoin(studentsTable, eq(studentTransportTable.studentId, studentsTable.id))
            .innerJoin(transportRoutesTable, eq(studentTransportTable.routeId, transportRoutesTable.id))
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .leftJoin(transportStopsTable, eq(studentTransportTable.stopId, transportStopsTable.id))
            .where(whereClause)
            .orderBy(desc(studentTransportTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched student transport assignments",
        data: rows.map((r) => ({
            ...r,
            effectiveMonthlyFee: Number(
                r.monthlyFeeOverride ?? r.stopFee ?? r.routeMonthlyFee ?? 0
            )
        })),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const assignStudentTransport = async (req: Request, res: Response) => {
    const body = req.body;
    const { targetInstituteId } = await resolveScope(req, body.instituteId);

    const saved = await db.transaction(async (tx) => {
        const [[student], [route]] = await Promise.all([
            tx
                .select({ id: studentsTable.id })
                .from(studentsTable)
                .where(
                    and(
                        eq(studentsTable.id, body.studentId),
                        eq(studentsTable.instituteId, targetInstituteId)
                    )
                )
                .limit(1),
            tx
                .select({
                    id: transportRoutesTable.id,
                    vehicleId: transportRoutesTable.vehicleId,
                    capacity: transportVehiclesTable.capacity
                })
                .from(transportRoutesTable)
                .leftJoin(
                    transportVehiclesTable,
                    eq(transportRoutesTable.vehicleId, transportVehiclesTable.id)
                )
                .where(
                    and(
                        eq(transportRoutesTable.id, body.routeId),
                        eq(transportRoutesTable.instituteId, targetInstituteId)
                    )
                )
                .limit(1)
        ]);

        if (!student) throw new ApiError(404, "Student not found in this institute");
        if (!route) throw new ApiError(404, "Route not found in this institute");

        if (route.capacity) {
            const [existingForStudent] = await tx
                .select({ routeId: studentTransportTable.routeId })
                .from(studentTransportTable)
                .where(
                    and(
                        eq(studentTransportTable.instituteId, targetInstituteId),
                        eq(studentTransportTable.academicYearId, body.academicYearId),
                        eq(studentTransportTable.studentId, body.studentId)
                    )
                )
                .limit(1);

            if (!existingForStudent || existingForStudent.routeId !== body.routeId) {
                const [cnt] = await tx
                    .select({ count: sql<number>`count(*)::int` })
                    .from(studentTransportTable)
                    .where(
                        and(
                            eq(studentTransportTable.instituteId, targetInstituteId),
                            eq(studentTransportTable.routeId, body.routeId),
                            eq(studentTransportTable.isActive, true)
                        )
                    );
                if ((cnt?.count ?? 0) >= route.capacity) {
                    throw new ApiError(
                        409,
                        `Vehicle capacity full (${cnt?.count}/${route.capacity} seats occupied)`
                    );
                }
            }
        }

        const [row] = await tx
            .insert(studentTransportTable)
            .values({
                instituteId: targetInstituteId,
                academicYearId: body.academicYearId,
                studentId: body.studentId,
                routeId: body.routeId,
                stopId: body.stopId ?? null,
                assignedDate: body.assignedDate || todayISO(),
                monthlyFeeOverride:
                    body.monthlyFeeOverride != null
                        ? roundMoney(body.monthlyFeeOverride).toFixed(2)
                        : null,
                isActive: true
            })
            .onConflictDoUpdate({
                target: [
                    studentTransportTable.instituteId,
                    studentTransportTable.academicYearId,
                    studentTransportTable.studentId
                ],
                set: {
                    routeId: body.routeId,
                    stopId: body.stopId ?? null,
                    assignedDate: body.assignedDate || todayISO(),
                    monthlyFeeOverride:
                        body.monthlyFeeOverride != null
                            ? roundMoney(body.monthlyFeeOverride).toFixed(2)
                            : null,
                    isActive: true,
                    updatedAt: new Date()
                }
            })
            .returning();

        return row;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Student assigned to transport route",
        data: saved
    });
};

export const removeTransportAssignment = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(studentTransportTable)
        .where(eq(studentTransportTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Assignment not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    await db.delete(studentTransportTable).where(eq(studentTransportTable.id, id));
    return res.status(200).json({
        success: true,
        status: 200,
        message: "Student removed from route"
    });
};

// ============================================================
// REPORT
// ============================================================

export const getTransportReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const today = todayISO();
    const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().split("T")[0]!;

    const [vehicles, routes, assignments] = await Promise.all([
        db
            .select()
            .from(transportVehiclesTable)
            .where(eq(transportVehiclesTable.instituteId, targetInstituteId)),
        db
            .select({
                id: transportRoutesTable.id,
                routeCode: transportRoutesTable.routeCode,
                routeName: transportRoutesTable.routeName,
                monthlyFee: transportRoutesTable.monthlyFee,
                capacity: transportVehiclesTable.capacity
            })
            .from(transportRoutesTable)
            .leftJoin(
                transportVehiclesTable,
                eq(transportRoutesTable.vehicleId, transportVehiclesTable.id)
            )
            .where(eq(transportRoutesTable.instituteId, targetInstituteId)),
        db
            .select({
                routeId: studentTransportTable.routeId,
                routeMonthlyFee: transportRoutesTable.monthlyFee,
                stopFee: transportStopsTable.stopFee,
                monthlyFeeOverride: studentTransportTable.monthlyFeeOverride
            })
            .from(studentTransportTable)
            .innerJoin(
                transportRoutesTable,
                eq(studentTransportTable.routeId, transportRoutesTable.id)
            )
            .leftJoin(transportStopsTable, eq(studentTransportTable.stopId, transportStopsTable.id))
            .where(
                and(
                    eq(studentTransportTable.instituteId, targetInstituteId),
                    eq(studentTransportTable.isActive, true)
                )
            )
    ]);

    const totalCapacity = vehicles.reduce((acc, v) => acc + v.capacity, 0);
    const expiringDocs = vehicles.filter(
        (v) =>
            (v.insuranceExpiry && String(v.insuranceExpiry) <= soon) ||
            (v.fitnessExpiry && String(v.fitnessExpiry) <= soon)
    ).length;

    const expectedMonthlyFee = assignments.reduce(
        (acc, a) => acc + Number(a.monthlyFeeOverride ?? a.stopFee ?? a.routeMonthlyFee ?? 0),
        0
    );

    const routeBreakdown = routes.map((r) => {
        const assigned = assignments.filter((a) => a.routeId === r.id).length;
        return {
            routeCode: r.routeCode,
            routeName: r.routeName,
            assigned,
            capacity: r.capacity || 0,
            monthlyFee: Number(r.monthlyFee)
        };
    });

    if (q.format === "csv") {
        const csv = buildCsv(
            ["Route Code", "Route Name", "Assigned Students", "Vehicle Capacity", "Monthly Fee"],
            routeBreakdown.map((r) => [
                r.routeCode,
                r.routeName,
                r.assigned,
                r.capacity,
                r.monthlyFee
            ])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="transport-report-${today}.csv"`);
        return res.status(200).send(csv);
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched transport report",
        data: {
            kpis: {
                vehicles: vehicles.length,
                activeRoutes: routes.length,
                assignedStudents: assignments.length,
                totalCapacity,
                utilizationPct:
                    totalCapacity > 0 ? Math.round((assignments.length / totalCapacity) * 100) : 0,
                expectedMonthlyFee: roundMoney(expectedMonthlyFee),
                expiringDocs
            },
            routeBreakdown
        }
    });
};
