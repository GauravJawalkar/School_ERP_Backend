import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    messagesTable,
    messageThreadsTable,
    rolesTable,
    userRoleTable,
    usersTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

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

function getMatchingAudiences(roles: string[]): string[] {
    const matched = ["ALL"];
    if (roles.some((r) => r === "TEACHER" || r === "SCHOOL_ADMIN")) matched.push("TEACHERS");
    if (roles.some((r) => r !== "STUDENT" && r !== "PARENT")) matched.push("STAFF");
    if (roles.includes("STUDENT")) matched.push("STUDENTS");
    if (roles.includes("PARENT")) matched.push("PARENTS");
    return matched;
}

export const listRecipients = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveScope(req, q.instituteId);
    const conditions = [
        eq(usersTable.instituteId, auth.targetInstituteId),
        eq(usersTable.isActive, true),
        ne(usersTable.id, auth.loggedInUserId)
    ];

    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 20, maxLimit: 100 });
    const recipientPattern = buildSafeIlikePattern(q.search);
    if (recipientPattern) {
        conditions.push(
            or(
                ilike(usersTable.firstName, recipientPattern),
                ilike(usersTable.lastName, recipientPattern),
                ilike(usersTable.email, recipientPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`COUNT(DISTINCT ${usersTable.id})::int` })
            .from(usersTable)
            .where(whereClause),
        db
            .select({
                id: usersTable.id,
                firstName: usersTable.firstName,
                lastName: usersTable.lastName,
                email: usersTable.email,
                roleName: sql<string>`COALESCE(
                    (
                        SELECT r.name FROM "userRoleTable" ur
                        INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                        WHERE ur."userId" = ${usersTable.id}
                        ORDER BY ur.id ASC
                        LIMIT 1
                    ),
                    'USER'
                )`
            })
            .from(usersTable)
            .where(whereClause)
            .orderBy(asc(usersTable.firstName), asc(usersTable.lastName), asc(usersTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched directory recipients",
        data: rows.map((r) => ({
            id: r.id,
            name: `${r.firstName || ""} ${r.lastName || ""}`.trim() || r.email,
            email: r.email,
            role: r.roleName || "USER"
        })),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const listThreads = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveScope(req, q.instituteId);
    const audiences = getMatchingAudiences(auth.roles);

    const conditions = [eq(messageThreadsTable.instituteId, auth.targetInstituteId)];

    if (!auth.isSuperAdmin) {
        conditions.push(
            or(
                eq(messageThreadsTable.createdBy, auth.loggedInUserId),
                eq(messageThreadsTable.recipientUserId, auth.loggedInUserId),
                and(
                    eq(messageThreadsTable.threadType, "BROADCAST"),
                    inArray(messageThreadsTable.targetAudience, audiences)
                )!
            )!
        );
    }

    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 20, maxLimit: 100 });
    if (q.threadType) {
        conditions.push(eq(messageThreadsTable.threadType, q.threadType));
    }
    const threadPattern = buildSafeIlikePattern(q.search);
    if (threadPattern) {
        conditions.push(
            or(
                ilike(messageThreadsTable.subject, threadPattern),
                ilike(messageThreadsTable.lastMessagePreview, threadPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], threads] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(messageThreadsTable)
            .where(whereClause),
        db
            .select({
                id: messageThreadsTable.id,
                subject: messageThreadsTable.subject,
                threadType: messageThreadsTable.threadType,
                targetAudience: messageThreadsTable.targetAudience,
                createdBy: messageThreadsTable.createdBy,
                recipientUserId: messageThreadsTable.recipientUserId,
                lastMessageAt: messageThreadsTable.lastMessageAt,
                lastMessagePreview: messageThreadsTable.lastMessagePreview,
                createdAt: messageThreadsTable.createdAt
            })
            .from(messageThreadsTable)
            .where(whereClause)
            .orderBy(desc(messageThreadsTable.lastMessageAt), desc(messageThreadsTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    if (threads.length === 0) {
        return res.status(200).json({
            success: true,
            status: 200,
            message: "Fetched message threads",
            data: [],
            pagination: buildPaginationMeta(total, page, limit)
        });
    }

    const userIds = Array.from(
        new Set(
            threads
                .flatMap((t) => [t.createdBy, t.recipientUserId])
                .filter((id): id is string => Boolean(id))
        )
    );
    const threadIds = threads.map((t) => t.id);

    const [userRows, unreadRows] = await Promise.all([
        db
            .select({
                id: usersTable.id,
                firstName: usersTable.firstName,
                lastName: usersTable.lastName
            })
            .from(usersTable)
            .where(inArray(usersTable.id, userIds)),
        db
            .select({
                threadId: messagesTable.threadId,
                unreadCount: sql<number>`count(*)::int`
            })
            .from(messagesTable)
            .where(
                and(
                    inArray(messagesTable.threadId, threadIds),
                    eq(messagesTable.isRead, false),
                    ne(messagesTable.senderId, auth.loggedInUserId)
                )
            )
            .groupBy(messagesTable.threadId)
    ]);

    const userMap = new Map(
        userRows.map((u) => [u.id, `${u.firstName || ""} ${u.lastName || ""}`.trim() || "User"])
    );
    const unreadMap = new Map(unreadRows.map((u) => [u.threadId, u.unreadCount]));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched message threads",
        data: threads.map((t) => ({
            ...t,
            creatorName: userMap.get(t.createdBy) || "User",
            recipientName: t.recipientUserId ? userMap.get(t.recipientUserId) || "User" : null,
            unreadCount: unreadMap.get(t.id) ?? 0
        })),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const getThreadDetail = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const auth = await resolveScope(req);
    const audiences = getMatchingAudiences(auth.roles);

    const [thread] = await db
        .select()
        .from(messageThreadsTable)
        .where(eq(messageThreadsTable.id, id))
        .limit(1);

    if (!thread) throw new ApiError(404, "Message thread not found");
    if (!auth.isSuperAdmin && thread.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const canAccess =
        auth.isSuperAdmin ||
        thread.createdBy === auth.loggedInUserId ||
        thread.recipientUserId === auth.loggedInUserId ||
        (thread.threadType === "BROADCAST" &&
            thread.targetAudience &&
            audiences.includes(thread.targetAudience));

    if (!canAccess) {
        throw new ApiError(403, "You do not have access to this conversation");
    }

    await db
        .update(messagesTable)
        .set({ isRead: true, readAt: new Date() })
        .where(
            and(
                eq(messagesTable.threadId, id),
                eq(messagesTable.isRead, false),
                ne(messagesTable.senderId, auth.loggedInUserId)
            )
        );

    const messages = await db
        .select({
            id: messagesTable.id,
            senderId: messagesTable.senderId,
            senderName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`,
            body: messagesTable.body,
            isRead: messagesTable.isRead,
            createdAt: messagesTable.createdAt
        })
        .from(messagesTable)
        .innerJoin(usersTable, eq(messagesTable.senderId, usersTable.id))
        .where(eq(messagesTable.threadId, id))
        .orderBy(asc(messagesTable.createdAt));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched conversation",
        data: {
            thread,
            messages: messages.map((m) => ({
                ...m,
                isMine: m.senderId === auth.loggedInUserId
            }))
        }
    });
};

export const createThread = async (req: Request, res: Response) => {
    const body = req.body;
    const auth = await resolveScope(req, body.instituteId);

    if (
        body.threadType === "BROADCAST" &&
        !auth.isSuperAdmin &&
        !auth.isSchoolAdmin &&
        !auth.roles.includes("TEACHER")
    ) {
        throw new ApiError(403, "Only admins and teachers can send broadcast messages");
    }

    if (body.threadType === "DIRECT") {
        const [recipient] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(
                and(
                    eq(usersTable.id, body.recipientUserId),
                    eq(usersTable.instituteId, auth.targetInstituteId)
                )
            )
            .limit(1);
        if (!recipient) throw new ApiError(404, "Recipient not found in this institute");
    }

    const preview = String(body.body).slice(0, 170);

    const created = await db.transaction(async (tx) => {
        const [thread] = await tx
            .insert(messageThreadsTable)
            .values({
                instituteId: auth.targetInstituteId,
                subject: body.subject,
                threadType: body.threadType,
                targetAudience: body.threadType === "BROADCAST" ? body.targetAudience : null,
                createdBy: auth.loggedInUserId,
                recipientUserId: body.threadType === "DIRECT" ? body.recipientUserId : null,
                lastMessageAt: new Date(),
                lastMessagePreview: preview
            })
            .returning();

        await tx.insert(messagesTable).values({
            threadId: thread!.id,
            instituteId: auth.targetInstituteId,
            senderId: auth.loggedInUserId,
            body: body.body,
            isRead: false
        });

        return thread;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Message sent",
        data: created
    });
};

export const replyToThread = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { body } = req.body;
    const auth = await resolveScope(req);
    const audiences = getMatchingAudiences(auth.roles);

    const message = await db.transaction(async (tx) => {
        const [thread] = await tx
            .select()
            .from(messageThreadsTable)
            .where(eq(messageThreadsTable.id, id))
            .limit(1);

        if (!thread) throw new ApiError(404, "Message thread not found");
        if (!auth.isSuperAdmin && thread.instituteId !== auth.targetInstituteId) {
            throw new ApiError(403, "Forbidden");
        }

        const canAccess =
            auth.isSuperAdmin ||
            thread.createdBy === auth.loggedInUserId ||
            thread.recipientUserId === auth.loggedInUserId ||
            (thread.threadType === "BROADCAST" &&
                thread.targetAudience &&
                audiences.includes(thread.targetAudience));
        if (!canAccess) throw new ApiError(403, "Forbidden");

        const [msg] = await tx
            .insert(messagesTable)
            .values({
                threadId: id,
                instituteId: thread.instituteId,
                senderId: auth.loggedInUserId,
                body,
                isRead: false
            })
            .returning();

        await tx
            .update(messageThreadsTable)
            .set({
                lastMessageAt: new Date(),
                lastMessagePreview: String(body).slice(0, 170)
            })
            .where(eq(messageThreadsTable.id, id));

        return msg;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Reply sent",
        data: message
    });
};
