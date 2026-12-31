import type { Request, Response } from "express";
import { and, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    classesTable,
    classSubjectsTable,
    homeworkTable,
    sectionsTable,
    staffTable,
    studentsTable,
    subjectAllocationsTable,
    subjectsTable,
    usersTable
} from "../models";
import { uploadImageToCloudinary } from "../helpers/uploadToCloudinary";
import { MAX_HOMEWORK_FILE_SIZE_BYTES } from "../middlewares/multer.middleware";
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

export const listHomework = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveScope(req, q.instituteId);
    const conditions = [eq(homeworkTable.instituteId, auth.targetInstituteId)];

    if (auth.roles.includes("STUDENT") && !auth.isSuperAdmin) {
        const [student] = await db
            .select({
                currentClassId: studentsTable.currentClassId,
                currentSectionId: studentsTable.currentSectionId
            })
            .from(studentsTable)
            .where(eq(studentsTable.userId, auth.loggedInUserId))
            .limit(1);
        if (!student) throw new ApiError(404, "Student profile not found");
        conditions.push(eq(homeworkTable.classId, student.currentClassId));
        if (student.currentSectionId) {
            conditions.push(
                or(
                    sql`${homeworkTable.sectionId} IS NULL`,
                    eq(homeworkTable.sectionId, student.currentSectionId)
                )!
            );
        }
    } else {
        if (q.classId) conditions.push(eq(homeworkTable.classId, Number(q.classId)));
        if (q.sectionId) conditions.push(eq(homeworkTable.sectionId, Number(q.sectionId)));
        if (q.classSubjectId) {
            conditions.push(eq(homeworkTable.classSubjectId, Number(q.classSubjectId)));
        }
    }

    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });
    const today = todayISO();
    if (q.status === "OVERDUE") {
        conditions.push(lt(homeworkTable.dueDate, today));
    } else if (q.status === "ACTIVE") {
        conditions.push(gte(homeworkTable.dueDate, today));
    }

    const hwPattern = buildSafeIlikePattern(q.search);
    if (hwPattern) {
        conditions.push(
            or(
                ilike(homeworkTable.title, hwPattern),
                ilike(homeworkTable.description, hwPattern),
                ilike(subjectsTable.name, hwPattern),
                ilike(classSubjectsTable.displayName, hwPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(homeworkTable)
            .innerJoin(classSubjectsTable, eq(homeworkTable.classSubjectId, classSubjectsTable.id))
            .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
            .where(whereClause),
        db
            .select({
                id: homeworkTable.id,
                academicYearId: homeworkTable.academicYearId,
                classId: homeworkTable.classId,
                className: classesTable.className,
                sectionId: homeworkTable.sectionId,
                sectionName: sectionsTable.name,
                classSubjectId: homeworkTable.classSubjectId,
                subjectName: sql<string>`coalesce(${classSubjectsTable.displayName}, ${subjectsTable.name})`,
                title: homeworkTable.title,
                description: homeworkTable.description,
                dueDate: homeworkTable.dueDate,
                attachmentUrl: homeworkTable.attachmentUrl,
                attachmentName: homeworkTable.attachmentName,
                referenceLink: homeworkTable.referenceLink,
                assignedBy: homeworkTable.assignedBy,
                assignedByName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`,
                createdAt: homeworkTable.createdAt
            })
            .from(homeworkTable)
            .innerJoin(classesTable, eq(homeworkTable.classId, classesTable.id))
            .leftJoin(sectionsTable, eq(homeworkTable.sectionId, sectionsTable.id))
            .innerJoin(classSubjectsTable, eq(homeworkTable.classSubjectId, classSubjectsTable.id))
            .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
            .leftJoin(usersTable, eq(homeworkTable.assignedBy, usersTable.id))
            .where(whereClause)
            .orderBy(desc(homeworkTable.dueDate), desc(homeworkTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched homework successfully",
        data: rows.map((r) => ({ ...r, isOverdue: String(r.dueDate) < today })),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const createHomework = async (req: Request, res: Response) => {
    const body = req.body;
    const auth = await resolveScope(req, body.instituteId);
    const classId = Number(body.classId);
    const academicYearId = Number(body.academicYearId);
    const classSubjectId = Number(body.classSubjectId);
    const sectionId = body.sectionId ? Number(body.sectionId) : null;

    // Teacher assignment check (bypassed for Admin/Super Admin)
    if (!auth.isSuperAdmin && !auth.isSchoolAdmin && auth.roles.includes("TEACHER")) {
        const [staff] = await db
            .select({ id: staffTable.id })
            .from(staffTable)
            .where(
                and(
                    eq(staffTable.userId, auth.loggedInUserId),
                    eq(staffTable.instituteId, auth.targetInstituteId)
                )
            )
            .limit(1);
        if (!staff) throw new ApiError(403, "Teacher staff record not found");

        const [alloc] = await db
            .select({ id: subjectAllocationsTable.id })
            .from(subjectAllocationsTable)
            .where(
                and(
                    eq(subjectAllocationsTable.teacherId, staff.id),
                    eq(subjectAllocationsTable.classId, classId),
                    eq(subjectAllocationsTable.classSubjectId, classSubjectId)
                )
            )
            .limit(1);

        if (!alloc) {
            throw new ApiError(
                403,
                "You can only assign homework for subjects & classes allocated to you"
            );
        }
    }

    const [[cls], [cs]] = await Promise.all([
        db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(and(eq(classesTable.id, classId), eq(classesTable.instituteId, auth.targetInstituteId)))
            .limit(1),
        db
            .select({ id: classSubjectsTable.id, classId: classSubjectsTable.classId })
            .from(classSubjectsTable)
            .where(eq(classSubjectsTable.id, classSubjectId))
            .limit(1)
    ]);

    if (!cls) throw new ApiError(404, "Class not found in this institute");
    if (!cs || cs.classId !== classId) {
        throw new ApiError(404, "Subject does not belong to this class");
    }

    let attachmentUrl: string | null = null;
    let attachmentName: string | null = null;

    if (req.file) {
        const uploaded = await uploadImageToCloudinary(req.file.path, "school_erp/homework", {
            maxSizeBytes: MAX_HOMEWORK_FILE_SIZE_BYTES
        });
        if (uploaded?.secure_url || uploaded?.url) {
            attachmentUrl = uploaded.secure_url || uploaded.url;
            attachmentName = req.file.originalname;
        }
    }

    const [created] = await db
        .insert(homeworkTable)
        .values({
            instituteId: auth.targetInstituteId,
            academicYearId,
            classId,
            sectionId,
            classSubjectId,
            title: String(body.title).trim(),
            description: String(body.description).trim(),
            dueDate: String(body.dueDate).trim(),
            attachmentUrl,
            attachmentName,
            referenceLink: body.referenceLink ? String(body.referenceLink).trim() : null,
            assignedBy: auth.loggedInUserId || null
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Homework assigned successfully",
        data: created
    });
};

export const updateHomework = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const auth = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(homeworkTable)
        .where(eq(homeworkTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Homework not found");
    if (!auth.isSuperAdmin && existing.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot edit homework from another institute");
    }
    if (
        !auth.isSuperAdmin &&
        !auth.isSchoolAdmin &&
        existing.assignedBy !== auth.loggedInUserId
    ) {
        throw new ApiError(403, "You can only edit homework you assigned");
    }

    const payload: Partial<typeof homeworkTable.$inferInsert> = { updatedAt: new Date() };
    if (req.body.title !== undefined) payload.title = req.body.title;
    if (req.body.description !== undefined) payload.description = req.body.description;
    if (req.body.dueDate !== undefined) payload.dueDate = req.body.dueDate;
    if (req.body.referenceLink !== undefined) {
        payload.referenceLink = req.body.referenceLink || null;
    }

    const [updated] = await db
        .update(homeworkTable)
        .set(payload)
        .where(eq(homeworkTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Homework updated successfully",
        data: updated
    });
};

export const deleteHomework = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const auth = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(homeworkTable)
        .where(eq(homeworkTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Homework not found");
    if (!auth.isSuperAdmin && existing.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot delete homework from another institute");
    }
    if (
        !auth.isSuperAdmin &&
        !auth.isSchoolAdmin &&
        existing.assignedBy !== auth.loggedInUserId
    ) {
        throw new ApiError(403, "You can only delete homework you assigned");
    }

    await db.delete(homeworkTable).where(eq(homeworkTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Homework deleted successfully"
    });
};
