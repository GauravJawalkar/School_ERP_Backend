import type { Request, Response } from "express";
import { and, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import { usersTable, visitorLogsTable } from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import { buildCsv } from "../helpers/csv.helper";

function todayISO(): string {
    return new Date().toISOString().split("T")[0]!;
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

export const listVisitors = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const conditions = [eq(visitorLogsTable.instituteId, targetInstituteId)];

    if (q.status) conditions.push(eq(visitorLogsTable.status, q.status));
    if (q.purpose) conditions.push(eq(visitorLogsTable.purpose, q.purpose));
    if (q.fromDate) conditions.push(gte(visitorLogsTable.checkInAt, new Date(`${q.fromDate}T00:00:00Z`)));
    if (q.toDate) conditions.push(lte(visitorLogsTable.checkInAt, new Date(`${q.toDate}T23:59:59Z`)));
    if (q.search && String(q.search).trim()) {
        const pattern = `%${String(q.search).trim()}%`;
        conditions.push(
            or(
                ilike(visitorLogsTable.visitorName, pattern),
                ilike(visitorLogsTable.phone, pattern),
                ilike(visitorLogsTable.hostName, pattern),
                ilike(visitorLogsTable.badgeNo, pattern)
            )!
        );
    }

    const rows = await db
        .select({
            id: visitorLogsTable.id,
            visitorName: visitorLogsTable.visitorName,
            phone: visitorLogsTable.phone,
            idProofType: visitorLogsTable.idProofType,
            idProofLast4: visitorLogsTable.idProofLast4,
            purpose: visitorLogsTable.purpose,
            purposeDetail: visitorLogsTable.purposeDetail,
            hostUserId: visitorLogsTable.hostUserId,
            hostName: visitorLogsTable.hostName,
            vehicleNo: visitorLogsTable.vehicleNo,
            badgeNo: visitorLogsTable.badgeNo,
            checkInAt: visitorLogsTable.checkInAt,
            checkOutAt: visitorLogsTable.checkOutAt,
            status: visitorLogsTable.status,
            remarks: visitorLogsTable.remarks,
            loggedByName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`
        })
        .from(visitorLogsTable)
        .leftJoin(usersTable, eq(visitorLogsTable.loggedBy, usersTable.id))
        .where(and(...conditions))
        .orderBy(desc(visitorLogsTable.checkInAt));

    if (q.format === "csv") {
        const csv = buildCsv(
            [
                "Visitor Name",
                "Phone",
                "Purpose",
                "Host",
                "Badge",
                "Check In",
                "Check Out",
                "Status"
            ],
            rows.map((r) => [
                r.visitorName,
                r.phone,
                r.purpose,
                r.hostName || "",
                r.badgeNo || "",
                r.checkInAt ? new Date(r.checkInAt).toISOString() : "",
                r.checkOutAt ? new Date(r.checkOutAt).toISOString() : "",
                r.status
            ])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="visitors-${todayISO()}.csv"`
        );
        return res.status(200).send(csv);
    }

    const startOfDay = new Date(`${todayISO()}T00:00:00Z`);
    const [kpiRow] = await db
        .select({
            todayTotal: sql<number>`count(*) filter (where ${visitorLogsTable.checkInAt} >= ${startOfDay})::int`,
            currentlyInside: sql<number>`count(*) filter (where ${visitorLogsTable.status} = 'CHECKED_IN')::int`,
            checkedOutToday: sql<number>`count(*) filter (where ${visitorLogsTable.status} = 'CHECKED_OUT' and ${visitorLogsTable.checkOutAt} >= ${startOfDay})::int`
        })
        .from(visitorLogsTable)
        .where(eq(visitorLogsTable.instituteId, targetInstituteId));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched visitor log",
        data: {
            kpis: {
                todayTotal: kpiRow?.todayTotal ?? 0,
                currentlyInside: kpiRow?.currentlyInside ?? 0,
                checkedOutToday: kpiRow?.checkedOutToday ?? 0
            },
            items: rows
        }
    });
};

export const checkInVisitor = async (req: Request, res: Response) => {
    const body = req.body;
    const auth = await resolveScope(req, body.instituteId);

    if (body.hostUserId) {
        const [host] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(
                and(
                    eq(usersTable.id, body.hostUserId),
                    eq(usersTable.instituteId, auth.targetInstituteId)
                )
            )
            .limit(1);
        if (!host) throw new ApiError(404, "Host user not found in this institute");
    }

    const [created] = await db
        .insert(visitorLogsTable)
        .values({
            instituteId: auth.targetInstituteId,
            visitorName: body.visitorName,
            phone: body.phone,
            idProofType: body.idProofType || null,
            idProofLast4: body.idProofLast4 || null,
            purpose: body.purpose,
            purposeDetail: body.purposeDetail || null,
            hostUserId: body.hostUserId || null,
            hostName: body.hostName || null,
            vehicleNo: body.vehicleNo || null,
            badgeNo: body.badgeNo || null,
            remarks: body.remarks || null,
            status: "CHECKED_IN",
            loggedBy: auth.loggedInUserId || null
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Visitor checked in",
        data: created
    });
};

export const checkOutVisitor = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(visitorLogsTable)
        .where(eq(visitorLogsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Visitor entry not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }
    if (existing.status === "CHECKED_OUT") {
        throw new ApiError(409, "Visitor is already checked out");
    }

    const [updated] = await db
        .update(visitorLogsTable)
        .set({
            status: "CHECKED_OUT",
            checkOutAt: new Date(),
            remarks: req.body?.remarks ?? existing.remarks
        })
        .where(eq(visitorLogsTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Visitor checked out",
        data: updated
    });
};

export const deleteVisitor = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(visitorLogsTable)
        .where(eq(visitorLogsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Visitor entry not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    await db.delete(visitorLogsTable).where(eq(visitorLogsTable.id, id));
    return res.status(200).json({
        success: true,
        status: 200,
        message: "Visitor entry deleted"
    });
};
