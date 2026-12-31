import type { Request, Response } from "express";
import { and, desc, eq, gte, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { classesTable, noticesTable, studentsTable, usersTable } from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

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

export const listNotices = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveScope(req, q.instituteId);
    const isAdmin = auth.isSuperAdmin || auth.isSchoolAdmin;

    const conditions = [eq(noticesTable.instituteId, auth.targetInstituteId)];

    if (!isAdmin) {
        const today = todayISO();
        conditions.push(eq(noticesTable.isPublished, true));
        conditions.push(or(isNull(noticesTable.expiresAt), gte(noticesTable.expiresAt, today))!);

        if (auth.roles.includes("TEACHER")) {
            conditions.push(inArray(noticesTable.audience, ["ALL", "TEACHERS", "STAFF"]));
        } else if (auth.roles.includes("STUDENT")) {
            const [st] = await db
                .select({ currentClassId: studentsTable.currentClassId })
                .from(studentsTable)
                .where(eq(studentsTable.userId, auth.loggedInUserId))
                .limit(1);
            if (st) {
                conditions.push(
                    or(
                        inArray(noticesTable.audience, ["ALL", "STUDENTS"]),
                        and(
                            eq(noticesTable.audience, "CLASS"),
                            eq(noticesTable.targetClassId, st.currentClassId)
                        )
                    )!
                );
            } else {
                conditions.push(inArray(noticesTable.audience, ["ALL", "STUDENTS"]));
            }
        } else if (auth.roles.includes("PARENT")) {
            conditions.push(inArray(noticesTable.audience, ["ALL", "PARENTS", "STUDENTS"]));
        } else {
            conditions.push(inArray(noticesTable.audience, ["ALL", "STAFF"]));
        }
    } else if (q.includeDrafts !== "true") {
        // Admins see all by default when querying notices board unless explicitly filtered
    }

    if (q.audience) {
        conditions.push(eq(noticesTable.audience, q.audience));
    }
    if (q.priority) {
        conditions.push(eq(noticesTable.priority, q.priority));
    }
    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });
    const noticePattern = buildSafeIlikePattern(q.search);
    if (noticePattern) {
        conditions.push(or(ilike(noticesTable.title, noticePattern), ilike(noticesTable.content, noticePattern))!);
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(noticesTable)
            .where(whereClause),
        db
            .select({
                id: noticesTable.id,
                title: noticesTable.title,
                content: noticesTable.content,
                audience: noticesTable.audience,
                targetClassId: noticesTable.targetClassId,
                targetClassName: classesTable.className,
                priority: noticesTable.priority,
                isPinned: noticesTable.isPinned,
                isPublished: noticesTable.isPublished,
                publishDate: noticesTable.publishDate,
                expiresAt: noticesTable.expiresAt,
                createdAt: noticesTable.createdAt,
                authorFirstName: usersTable.firstName,
                authorLastName: usersTable.lastName
            })
            .from(noticesTable)
            .leftJoin(classesTable, eq(noticesTable.targetClassId, classesTable.id))
            .leftJoin(usersTable, eq(noticesTable.createdBy, usersTable.id))
            .where(whereClause)
            .orderBy(desc(noticesTable.isPinned), desc(noticesTable.publishDate), desc(noticesTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched notices successfully",
        data: rows.map((r) => ({
            ...r,
            authorName: `${r.authorFirstName || ""} ${r.authorLastName || ""}`.trim() || "Admin"
        })),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const createNotice = async (req: Request, res: Response) => {
    const {
        instituteId,
        title,
        content,
        audience,
        targetClassId,
        priority,
        isPinned = false,
        isPublished = true,
        publishDate,
        expiresAt
    } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveScope(req, instituteId);

    if (audience === "CLASS" && targetClassId) {
        const [cls] = await db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(
                and(eq(classesTable.id, targetClassId), eq(classesTable.instituteId, targetInstituteId))
            )
            .limit(1);
        if (!cls) throw new ApiError(404, "Target class not found in this institute");
    }

    const [created] = await db
        .insert(noticesTable)
        .values({
            instituteId: targetInstituteId,
            title,
            content,
            audience,
            targetClassId: audience === "CLASS" ? targetClassId || null : null,
            priority,
            isPinned: Boolean(isPinned),
            isPublished: Boolean(isPublished),
            publishDate: publishDate || todayISO(),
            expiresAt: expiresAt || null,
            createdBy: loggedInUserId || null
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Notice published successfully",
        data: created
    });
};

export const updateNotice = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(noticesTable)
        .where(eq(noticesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Notice not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot update notices from another institute");
    }

    const payload: Partial<typeof noticesTable.$inferInsert> = { updatedAt: new Date() };
    for (const key of [
        "title",
        "content",
        "audience",
        "targetClassId",
        "priority",
        "isPinned",
        "isPublished",
        "publishDate",
        "expiresAt"
    ] as const) {
        if (req.body[key] !== undefined) {
            (payload as any)[key] = req.body[key];
        }
    }
    if (payload.audience && payload.audience !== "CLASS") {
        payload.targetClassId = null;
    }

    const [updated] = await db
        .update(noticesTable)
        .set(payload)
        .where(eq(noticesTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Notice updated successfully",
        data: updated
    });
};

export const deleteNotice = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(noticesTable)
        .where(eq(noticesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Notice not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot delete notices from another institute");
    }

    await db.delete(noticesTable).where(eq(noticesTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Notice deleted successfully"
    });
};
