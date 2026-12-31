import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, ne, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    classesTable,
    classSubjectsTable,
    examSchedulesTable,
    examsTable,
    gradingScalesTable,
    marksTable,
    subjectsTable
} from "../models";
import { DEFAULT_GRADING_SCALE, type GradeBand } from "../helpers/grading.helper";
import { getLoggedInUserDetails } from "../services/auth.service";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";
import { ApiError } from "../utils/ApiError";

export async function resolveExamScope(
    req: Request,
    explicitInstituteId?: number | string | null
) {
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

export async function getInstituteGradingBands(instituteId: number): Promise<{
    isDefault: boolean;
    bands: GradeBand[];
}> {
    const rows = await db
        .select({
            grade: gradingScalesTable.grade,
            minPercentage: gradingScalesTable.minPercentage,
            maxPercentage: gradingScalesTable.maxPercentage,
            gradePoint: gradingScalesTable.gradePoint,
            remarks: gradingScalesTable.remarks,
            isPass: gradingScalesTable.isPass
        })
        .from(gradingScalesTable)
        .where(eq(gradingScalesTable.instituteId, instituteId))
        .orderBy(desc(gradingScalesTable.minPercentage));

    if (rows.length === 0) {
        return { isDefault: true, bands: DEFAULT_GRADING_SCALE };
    }

    return {
        isDefault: false,
        bands: rows.map((r) => ({
            grade: r.grade,
            minPercentage: Number(r.minPercentage),
            maxPercentage: Number(r.maxPercentage),
            gradePoint: Number(r.gradePoint),
            remarks: r.remarks || "",
            isPass: r.isPass
        }))
    };
}

// ============================================================
// EXAMS CRUD
// ============================================================

export const listExams = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveExamScope(req, q.instituteId);

    const { page, limit, offset } = parsePaginationParams(q, {
        defaultLimit: 15,
        maxLimit: 100,
        allowAll: true
    });

    const conditions = [eq(examsTable.instituteId, targetInstituteId)];
    if (q.academicYearId) {
        conditions.push(eq(examsTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.status) {
        conditions.push(eq(examsTable.status, q.status));
    }
    const examPattern = buildSafeIlikePattern(q.search);
    if (examPattern) {
        conditions.push(ilike(examsTable.name, examPattern));
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(examsTable)
            .where(whereClause),
        db
            .select({
                id: examsTable.id,
                instituteId: examsTable.instituteId,
                academicYearId: examsTable.academicYearId,
                academicYearName: academicYearsTable.name,
                name: examsTable.name,
                examType: examsTable.examType,
                resultDisplayMode: examsTable.resultDisplayMode,
                startDate: examsTable.startDate,
                endDate: examsTable.endDate,
                status: examsTable.status,
                description: examsTable.description,
                createdAt: examsTable.createdAt,
                scheduleCount: sql<number>`count(${examSchedulesTable.id})::int`,
                publishedScheduleCount: sql<number>`count(${examSchedulesTable.id}) filter (where ${examSchedulesTable.isPublished} = true)::int`
            })
            .from(examsTable)
            .innerJoin(academicYearsTable, eq(examsTable.academicYearId, academicYearsTable.id))
            .leftJoin(examSchedulesTable, eq(examSchedulesTable.examId, examsTable.id))
            .where(whereClause)
            .groupBy(examsTable.id, academicYearsTable.name)
            .orderBy(desc(examsTable.startDate), desc(examsTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched exams successfully",
        data: rows,
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const createExam = async (req: Request, res: Response) => {
    const {
        instituteId,
        academicYearId,
        name,
        examType,
        resultDisplayMode = "BOTH",
        startDate,
        endDate,
        status = "DRAFT",
        description
    } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveExamScope(req, instituteId);

    const [year] = await db
        .select({ id: academicYearsTable.id })
        .from(academicYearsTable)
        .where(
            and(
                eq(academicYearsTable.id, academicYearId),
                eq(academicYearsTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (!year) throw new ApiError(404, "Academic year not found in this institute");

    const [dup] = await db
        .select({ id: examsTable.id })
        .from(examsTable)
        .where(
            and(
                eq(examsTable.instituteId, targetInstituteId),
                eq(examsTable.academicYearId, academicYearId),
                ilike(examsTable.name, name)
            )
        )
        .limit(1);

    if (dup) {
        throw new ApiError(409, "An exam with this name already exists in this academic year");
    }

    const [created] = await db
        .insert(examsTable)
        .values({
            instituteId: targetInstituteId,
            academicYearId,
            name,
            examType,
            resultDisplayMode,
            startDate,
            endDate,
            status,
            description: description || null,
            createdBy: loggedInUserId || null
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Exam created successfully",
        data: created
    });
};

export const updateExam = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { name, examType, resultDisplayMode, startDate, endDate, status, description } =
        req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveExamScope(req);

    const [existing] = await db
        .select()
        .from(examsTable)
        .where(eq(examsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Exam not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot update exams from another institute");
    }

    const nextStart = startDate ?? existing.startDate;
    const nextEnd = endDate ?? existing.endDate;
    if (nextEnd < nextStart) {
        throw new ApiError(400, "End date cannot be before start date");
    }

    if (name !== undefined && name.toLowerCase() !== existing.name.toLowerCase()) {
        const [dup] = await db
            .select({ id: examsTable.id })
            .from(examsTable)
            .where(
                and(
                    eq(examsTable.instituteId, existing.instituteId),
                    eq(examsTable.academicYearId, existing.academicYearId),
                    ilike(examsTable.name, name),
                    ne(examsTable.id, id)
                )
            )
            .limit(1);
        if (dup) {
            throw new ApiError(409, "Another exam with this name already exists");
        }
    }

    const payload: Partial<typeof examsTable.$inferInsert> = { updatedAt: new Date() };
    if (name !== undefined) payload.name = name;
    if (examType !== undefined) payload.examType = examType;
    if (resultDisplayMode !== undefined) payload.resultDisplayMode = resultDisplayMode;
    if (startDate !== undefined) payload.startDate = startDate;
    if (endDate !== undefined) payload.endDate = endDate;
    if (status !== undefined) payload.status = status;
    if (description !== undefined) payload.description = description || null;

    const [updated] = await db
        .update(examsTable)
        .set(payload)
        .where(eq(examsTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Exam updated successfully",
        data: updated
    });
};

export const deleteExam = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveExamScope(req);

    const [existing] = await db
        .select()
        .from(examsTable)
        .where(eq(examsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Exam not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot delete exams from another institute");
    }

    const [marksCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(marksTable)
        .innerJoin(examSchedulesTable, eq(marksTable.examScheduleId, examSchedulesTable.id))
        .where(eq(examSchedulesTable.examId, id));

    if (Number(marksCount?.count || 0) > 0) {
        throw new ApiError(
            409,
            "Cannot delete this exam because student marks have already been recorded"
        );
    }

    await db.delete(examsTable).where(eq(examsTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Exam deleted successfully"
    });
};

// ============================================================
// EXAM SCHEDULES CRUD
// ============================================================

export const listSchedules = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveExamScope(req, q.instituteId);

    const conditions = [eq(examSchedulesTable.instituteId, targetInstituteId)];
    if (q.examId) conditions.push(eq(examSchedulesTable.examId, Number(q.examId)));
    if (q.classId) conditions.push(eq(examSchedulesTable.classId, Number(q.classId)));

    const rows = await db
        .select({
            id: examSchedulesTable.id,
            examId: examSchedulesTable.examId,
            examName: examsTable.name,
            examStatus: examsTable.status,
            resultDisplayMode: examsTable.resultDisplayMode,
            classId: examSchedulesTable.classId,
            className: classesTable.className,
            classSubjectId: examSchedulesTable.classSubjectId,
            subjectName: subjectsTable.name,
            displayName: classSubjectsTable.displayName,
            subjectType: subjectsTable.type,
            examDate: examSchedulesTable.examDate,
            startTime: examSchedulesTable.startTime,
            endTime: examSchedulesTable.endTime,
            roomNumber: examSchedulesTable.roomNumber,
            maxMarks: examSchedulesTable.maxMarks,
            passingMarks: examSchedulesTable.passingMarks,
            isPublished: examSchedulesTable.isPublished,
            publishedAt: examSchedulesTable.publishedAt,
            marksCount: sql<number>`count(${marksTable.id})::int`
        })
        .from(examSchedulesTable)
        .innerJoin(examsTable, eq(examSchedulesTable.examId, examsTable.id))
        .innerJoin(classesTable, eq(examSchedulesTable.classId, classesTable.id))
        .innerJoin(
            classSubjectsTable,
            eq(examSchedulesTable.classSubjectId, classSubjectsTable.id)
        )
        .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .leftJoin(marksTable, eq(marksTable.examScheduleId, examSchedulesTable.id))
        .where(and(...conditions))
        .groupBy(
            examSchedulesTable.id,
            examsTable.name,
            examsTable.status,
            examsTable.resultDisplayMode,
            classesTable.className,
            subjectsTable.name,
            classSubjectsTable.displayName,
            subjectsTable.type
        )
        .orderBy(asc(examSchedulesTable.examDate), asc(classesTable.className), asc(subjectsTable.name));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched exam schedules successfully",
        data: rows
    });
};

export const createSchedule = async (req: Request, res: Response) => {
    const {
        instituteId,
        examId,
        classId,
        classSubjectId,
        examDate,
        startTime,
        endTime,
        roomNumber,
        maxMarks,
        passingMarks
    } = req.body;
    const { targetInstituteId } = await resolveExamScope(req, instituteId);

    const [[exam], [cls], [cs]] = await Promise.all([
        db
            .select({ id: examsTable.id })
            .from(examsTable)
            .where(and(eq(examsTable.id, examId), eq(examsTable.instituteId, targetInstituteId)))
            .limit(1),
        db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(and(eq(classesTable.id, classId), eq(classesTable.instituteId, targetInstituteId)))
            .limit(1),
        db
            .select({ id: classSubjectsTable.id, classId: classSubjectsTable.classId })
            .from(classSubjectsTable)
            .where(eq(classSubjectsTable.id, classSubjectId))
            .limit(1)
    ]);

    if (!exam) throw new ApiError(404, "Exam not found in this institute");
    if (!cls) throw new ApiError(404, "Class not found in this institute");
    if (!cs || cs.classId !== classId) {
        throw new ApiError(404, "Selected class subject does not belong to this class");
    }

    const [dup] = await db
        .select({ id: examSchedulesTable.id })
        .from(examSchedulesTable)
        .where(
            and(
                eq(examSchedulesTable.examId, examId),
                eq(examSchedulesTable.classId, classId),
                eq(examSchedulesTable.classSubjectId, classSubjectId)
            )
        )
        .limit(1);

    if (dup) {
        throw new ApiError(409, "This subject is already scheduled for this exam and class");
    }

    const [created] = await db
        .insert(examSchedulesTable)
        .values({
            instituteId: targetInstituteId,
            examId,
            classId,
            classSubjectId,
            examDate,
            startTime: startTime || null,
            endTime: endTime || null,
            roomNumber: roomNumber || null,
            maxMarks,
            passingMarks
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Subject scheduled for exam",
        data: created
    });
};

export const updateSchedule = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { examDate, startTime, endTime, roomNumber, maxMarks, passingMarks } = req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveExamScope(req);

    const [existing] = await db
        .select()
        .from(examSchedulesTable)
        .where(eq(examSchedulesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Exam schedule not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot update schedules from another institute");
    }

    const nextMax = maxMarks ?? existing.maxMarks;
    const nextPass = passingMarks ?? existing.passingMarks;
    if (nextPass > nextMax) {
        throw new ApiError(400, "Passing marks cannot exceed maximum marks");
    }

    if (maxMarks !== undefined && maxMarks < existing.maxMarks) {
        const [highest] = await db
            .select({ maxEntered: sql<string>`coalesce(max(${marksTable.marksObtained}), 0)` })
            .from(marksTable)
            .where(eq(marksTable.examScheduleId, id));
        const maxEnteredVal = Number(highest?.maxEntered || 0);
        if (maxMarks < maxEnteredVal) {
            throw new ApiError(
                400,
                `Cannot lower max marks below ${maxEnteredVal} because higher student marks are already entered`
            );
        }
    }

    const payload: Partial<typeof examSchedulesTable.$inferInsert> = { updatedAt: new Date() };
    if (examDate !== undefined) payload.examDate = examDate;
    if (startTime !== undefined) payload.startTime = startTime || null;
    if (endTime !== undefined) payload.endTime = endTime || null;
    if (roomNumber !== undefined) payload.roomNumber = roomNumber || null;
    if (maxMarks !== undefined) payload.maxMarks = maxMarks;
    if (passingMarks !== undefined) payload.passingMarks = passingMarks;

    const [updated] = await db
        .update(examSchedulesTable)
        .set(payload)
        .where(eq(examSchedulesTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Exam schedule updated successfully",
        data: updated
    });
};

export const deleteSchedule = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveExamScope(req);

    const [existing] = await db
        .select()
        .from(examSchedulesTable)
        .where(eq(examSchedulesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Exam schedule not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot delete schedules from another institute");
    }
    if (existing.isPublished) {
        throw new ApiError(409, "Unlock published marks before deleting this schedule");
    }

    await db.delete(examSchedulesTable).where(eq(examSchedulesTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Exam schedule deleted successfully"
    });
};

// ============================================================
// GRADING SCALE
// ============================================================

export const getGradingScale = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveExamScope(req, q.instituteId);
    const result = await getInstituteGradingBands(targetInstituteId);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched grading scale successfully",
        data: result
    });
};

export const saveGradingScale = async (req: Request, res: Response) => {
    const { instituteId, bands } = req.body;
    const { targetInstituteId } = await resolveExamScope(req, instituteId);

    const saved = await db.transaction(async (tx) => {
        await tx
            .delete(gradingScalesTable)
            .where(eq(gradingScalesTable.instituteId, targetInstituteId));

        return tx
            .insert(gradingScalesTable)
            .values(
                bands.map((b: any) => ({
                    instituteId: targetInstituteId,
                    grade: String(b.grade).trim().toUpperCase(),
                    minPercentage: Number(b.minPercentage).toFixed(2),
                    maxPercentage: Number(b.maxPercentage).toFixed(2),
                    gradePoint: Number(b.gradePoint || 0).toFixed(2),
                    remarks: b.remarks || "",
                    isPass: Boolean(b.isPass)
                }))
            )
            .returning();
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Grading scale saved successfully",
        data: { isDefault: false, bands: saved }
    });
};
