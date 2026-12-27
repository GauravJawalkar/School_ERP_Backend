import type { Request, Response } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
    classesTable,
    classSubjectsTable,
    examSchedulesTable,
    examsTable,
    marksTable,
    sectionsTable,
    staffTable,
    studentsTable,
    subjectAllocationsTable,
    subjectsTable
} from "../models";
import { resolveGrade, round2 } from "../helpers/grading.helper";
import { getInstituteGradingBands, resolveExamScope } from "./exams.controller";
import { ApiError } from "../utils/ApiError";

async function assertTeacherCanAccessSchedule(params: {
    roles: string[];
    isSuperAdmin: boolean;
    isSchoolAdmin: boolean;
    loggedInUserId: string;
    instituteId: number;
    classId: number;
    classSubjectId: number;
    sectionId?: number | null;
}) {
    if (params.isSuperAdmin || params.isSchoolAdmin) return;
    if (!params.roles.includes("TEACHER")) return;

    const [staff] = await db
        .select({ id: staffTable.id })
        .from(staffTable)
        .where(
            and(
                eq(staffTable.userId, params.loggedInUserId),
                eq(staffTable.instituteId, params.instituteId)
            )
        )
        .limit(1);

    if (!staff) {
        throw new ApiError(403, "Forbidden: Teacher staff record not found");
    }

    const filters = [
        eq(subjectAllocationsTable.instituteId, params.instituteId),
        eq(subjectAllocationsTable.teacherId, staff.id),
        eq(subjectAllocationsTable.classId, params.classId),
        eq(subjectAllocationsTable.classSubjectId, params.classSubjectId)
    ];
    if (params.sectionId) {
        filters.push(eq(subjectAllocationsTable.sectionId, params.sectionId));
    }

    const [alloc] = await db
        .select({ id: subjectAllocationsTable.id })
        .from(subjectAllocationsTable)
        .where(and(...filters))
        .limit(1);

    if (!alloc) {
        throw new ApiError(
            403,
            "Forbidden: You can only enter or edit marks for subjects & sections allocated to you"
        );
    }
}

// GET /api/v1/marks/sheet?examScheduleId=...&sectionId=...
export const getMarksSheet = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveExamScope(req, q.instituteId);
    const examScheduleId = Number(q.examScheduleId);
    const sectionId = q.sectionId ? Number(q.sectionId) : undefined;

    const [schedule] = await db
        .select({
            id: examSchedulesTable.id,
            instituteId: examSchedulesTable.instituteId,
            examId: examSchedulesTable.examId,
            examName: examsTable.name,
            resultDisplayMode: examsTable.resultDisplayMode,
            classId: examSchedulesTable.classId,
            className: classesTable.className,
            classSubjectId: examSchedulesTable.classSubjectId,
            subjectName: subjectsTable.name,
            displayName: classSubjectsTable.displayName,
            examDate: examSchedulesTable.examDate,
            maxMarks: examSchedulesTable.maxMarks,
            passingMarks: examSchedulesTable.passingMarks,
            isPublished: examSchedulesTable.isPublished,
            publishedAt: examSchedulesTable.publishedAt
        })
        .from(examSchedulesTable)
        .innerJoin(examsTable, eq(examSchedulesTable.examId, examsTable.id))
        .innerJoin(classesTable, eq(examSchedulesTable.classId, classesTable.id))
        .innerJoin(
            classSubjectsTable,
            eq(examSchedulesTable.classSubjectId, classSubjectsTable.id)
        )
        .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .where(eq(examSchedulesTable.id, examScheduleId))
        .limit(1);

    if (!schedule) throw new ApiError(404, "Exam schedule not found");
    if (!auth.isSuperAdmin && schedule.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view marks for another institute");
    }

    await assertTeacherCanAccessSchedule({
        roles: auth.roles,
        isSuperAdmin: auth.isSuperAdmin,
        isSchoolAdmin: auth.isSchoolAdmin,
        loggedInUserId: auth.loggedInUserId,
        instituteId: schedule.instituteId,
        classId: schedule.classId,
        classSubjectId: schedule.classSubjectId,
        sectionId
    });

    const studentFilters = [
        eq(studentsTable.instituteId, schedule.instituteId),
        eq(studentsTable.currentClassId, schedule.classId),
        eq(studentsTable.status, "ACTIVE")
    ];
    if (sectionId) {
        studentFilters.push(eq(studentsTable.currentSectionId, sectionId));
    }

    const [students, existingMarks, grading] = await Promise.all([
        db
            .select({
                studentId: studentsTable.id,
                firstName: studentsTable.firstName,
                lastName: studentsTable.lastName,
                rollNo: studentsTable.rollNo,
                admissionNo: studentsTable.admissionNo,
                sectionId: studentsTable.currentSectionId,
                sectionName: sectionsTable.name
            })
            .from(studentsTable)
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .where(and(...studentFilters))
            .orderBy(asc(studentsTable.rollNo), asc(studentsTable.firstName), asc(studentsTable.lastName)),

        db
            .select({
                id: marksTable.id,
                studentId: marksTable.studentId,
                marksObtained: marksTable.marksObtained,
                entryStatus: marksTable.entryStatus,
                remarks: marksTable.remarks
            })
            .from(marksTable)
            .where(eq(marksTable.examScheduleId, examScheduleId)),

        getInstituteGradingBands(schedule.instituteId)
    ]);

    const marksMap = new Map(existingMarks.map((m) => [m.studentId, m]));

    let entered = 0;
    let absent = 0;
    let exempt = 0;
    let passCount = 0;
    let failCount = 0;
    let sumMarks = 0;
    let scoredCount = 0;

    const sheet = students.map((s) => {
        const rec = marksMap.get(s.studentId);
        const entryStatus = rec?.entryStatus ?? "PRESENT";
        const obtained =
            rec && rec.marksObtained !== null ? Number(rec.marksObtained) : null;

        if (rec) {
            entered++;
            if (entryStatus === "ABSENT") {
                absent++;
                failCount++;
            } else if (entryStatus === "EXEMPT") {
                exempt++;
            } else if (obtained !== null) {
                sumMarks += obtained;
                scoredCount++;
                if (obtained >= schedule.passingMarks) passCount++;
                else failCount++;
            }
        }

        const percentage =
            entryStatus === "PRESENT" && obtained !== null && schedule.maxMarks > 0
                ? round2((obtained / schedule.maxMarks) * 100)
                : null;
        const gradeInfo =
            percentage !== null ? resolveGrade(percentage, grading.bands) : null;

        return {
            markId: rec?.id ?? null,
            studentId: s.studentId,
            studentName: `${s.firstName} ${s.lastName}`,
            rollNo: s.rollNo,
            admissionNo: s.admissionNo,
            sectionId: s.sectionId,
            sectionName: s.sectionName,
            entryStatus,
            marksObtained: obtained,
            percentage,
            grade: gradeInfo?.grade ?? null,
            isPass:
                entryStatus === "ABSENT"
                    ? false
                    : entryStatus === "EXEMPT"
                      ? true
                      : obtained !== null
                        ? obtained >= schedule.passingMarks
                        : null,
            remarks: rec?.remarks ?? ""
        };
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched marks sheet successfully",
        data: {
            schedule,
            summary: {
                total: sheet.length,
                entered,
                pending: sheet.length - entered,
                absent,
                exempt,
                passCount,
                failCount,
                averageMarks: scoredCount > 0 ? round2(sumMarks / scoredCount) : 0
            },
            gradingBands: grading.bands,
            students: sheet
        }
    });
};

// POST /api/v1/marks/bulk
export const bulkSaveMarks = async (req: Request, res: Response) => {
    const { instituteId, examScheduleId, sectionId, records } = req.body;
    const auth = await resolveExamScope(req, instituteId);

    const [schedule] = await db
        .select()
        .from(examSchedulesTable)
        .where(eq(examSchedulesTable.id, examScheduleId))
        .limit(1);

    if (!schedule) throw new ApiError(404, "Exam schedule not found");
    if (!auth.isSuperAdmin && schedule.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot enter marks for another institute");
    }
    if (schedule.isPublished) {
        throw new ApiError(
            403,
            "Marks are published and locked. Unlock this schedule before making edits."
        );
    }

    await assertTeacherCanAccessSchedule({
        roles: auth.roles,
        isSuperAdmin: auth.isSuperAdmin,
        isSchoolAdmin: auth.isSchoolAdmin,
        loggedInUserId: auth.loggedInUserId,
        instituteId: schedule.instituteId,
        classId: schedule.classId,
        classSubjectId: schedule.classSubjectId,
        sectionId
    });

    const studentIds = Array.from(new Set(records.map((r: any) => Number(r.studentId)))) as number[];

    const validStudents = await db
        .select({
            id: studentsTable.id,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName
        })
        .from(studentsTable)
        .where(
            and(
                eq(studentsTable.instituteId, schedule.instituteId),
                eq(studentsTable.currentClassId, schedule.classId),
                inArray(studentsTable.id, studentIds)
            )
        );

    const studentMap = new Map(validStudents.map((s) => [s.id, `${s.firstName} ${s.lastName}`]));
    if (studentMap.size !== studentIds.length) {
        throw new ApiError(
            400,
            "One or more students do not belong to this exam schedule's class"
        );
    }

    // Strict bounds validation against schedule.maxMarks
    for (const rec of records as Array<{
        studentId: number;
        entryStatus: "PRESENT" | "ABSENT" | "EXEMPT";
        marksObtained?: number | null;
    }>) {
        if (rec.entryStatus === "PRESENT") {
            if (rec.marksObtained === null || rec.marksObtained === undefined) {
                throw new ApiError(
                    400,
                    `Marks are required for ${studentMap.get(rec.studentId)} (marked Present)`
                );
            }
            const val = Number(rec.marksObtained);
            if (isNaN(val) || val < 0 || val > schedule.maxMarks) {
                throw new ApiError(
                    400,
                    `Marks for ${studentMap.get(rec.studentId)} must be between 0 and ${schedule.maxMarks}`
                );
            }
        }
    }

    const count = await db.transaction(async (tx) => {
        let savedCount = 0;
        for (const rec of records as Array<{
            studentId: number;
            entryStatus: "PRESENT" | "ABSENT" | "EXEMPT";
            marksObtained?: number | null;
            remarks?: string | null;
        }>) {
            const marksVal =
                rec.entryStatus === "PRESENT" && rec.marksObtained !== null && rec.marksObtained !== undefined
                    ? round2(Number(rec.marksObtained)).toFixed(2)
                    : null;

            await tx
                .insert(marksTable)
                .values({
                    instituteId: schedule.instituteId,
                    examScheduleId: schedule.id,
                    studentId: rec.studentId,
                    entryStatus: rec.entryStatus,
                    marksObtained: marksVal,
                    remarks: rec.remarks || null,
                    enteredBy: auth.loggedInUserId || null
                })
                .onConflictDoUpdate({
                    target: [marksTable.examScheduleId, marksTable.studentId],
                    set: {
                        entryStatus: rec.entryStatus,
                        marksObtained: marksVal,
                        remarks: rec.remarks || null,
                        enteredBy: auth.loggedInUserId || null,
                        updatedAt: new Date()
                    }
                });
            savedCount++;
        }
        return savedCount;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Saved marks for ${count} student(s)`,
        data: { savedCount: count }
    });
};

// PATCH /api/v1/marks/schedule/:id/publish
export const togglePublishMarks = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { isPublished } = req.body;
    const auth = await resolveExamScope(req, req.body.instituteId);

    const updated = await db.transaction(async (tx) => {
        const [schedule] = await tx
            .select()
            .from(examSchedulesTable)
            .where(eq(examSchedulesTable.id, id))
            .limit(1);

        if (!schedule) throw new ApiError(404, "Exam schedule not found");
        if (!auth.isSuperAdmin && schedule.instituteId !== auth.targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot publish marks for another institute");
        }

        const [row] = await tx
            .update(examSchedulesTable)
            .set({
                isPublished: Boolean(isPublished),
                publishedAt: isPublished ? new Date() : null,
                publishedBy: isPublished ? auth.loggedInUserId || null : null,
                updatedAt: new Date()
            })
            .where(eq(examSchedulesTable.id, id))
            .returning();

        // Sync parent exam status cleanly
        const [counts] = await tx
            .select({
                total: sql<number>`count(*)::int`,
                published: sql<number>`count(*) filter (where ${examSchedulesTable.isPublished} = true)::int`
            })
            .from(examSchedulesTable)
            .where(eq(examSchedulesTable.examId, schedule.examId));

        if (counts && Number(counts.total) > 0) {
            await tx
                .update(examsTable)
                .set({
                    status:
                        Number(counts.published) === Number(counts.total)
                            ? "PUBLISHED"
                            : "ONGOING",
                    updatedAt: new Date()
                })
                .where(eq(examsTable.id, schedule.examId));
        }

        return row;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: isPublished
            ? "Marks published and locked successfully"
            : "Marks unlocked for editing",
        data: updated
    });
};

// GET /api/v1/marks/analytics?examId=...&classId=...
export const getMarksAnalytics = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveExamScope(req, q.instituteId);
    const examId = Number(q.examId);

    const filters = [
        eq(examSchedulesTable.instituteId, targetInstituteId),
        eq(examSchedulesTable.examId, examId)
    ];
    if (q.classId) {
        filters.push(eq(examSchedulesTable.classId, Number(q.classId)));
    }

    const rows = await db
        .select({
            scheduleId: examSchedulesTable.id,
            className: classesTable.className,
            subjectName: sql<string>`coalesce(${classSubjectsTable.displayName}, ${subjectsTable.name})`,
            maxMarks: examSchedulesTable.maxMarks,
            passingMarks: examSchedulesTable.passingMarks,
            isPublished: examSchedulesTable.isPublished,
            entered: sql<number>`count(${marksTable.id})::int`,
            avgMarks: sql<string>`coalesce(avg(${marksTable.marksObtained}) filter (where ${marksTable.entryStatus} = 'PRESENT'), 0)`,
            highMarks: sql<string>`coalesce(max(${marksTable.marksObtained}) filter (where ${marksTable.entryStatus} = 'PRESENT'), 0)`,
            lowMarks: sql<string>`coalesce(min(${marksTable.marksObtained}) filter (where ${marksTable.entryStatus} = 'PRESENT'), 0)`,
            passCount: sql<number>`count(${marksTable.id}) filter (where ${marksTable.entryStatus} = 'PRESENT' and ${marksTable.marksObtained} >= ${examSchedulesTable.passingMarks})::int`
        })
        .from(examSchedulesTable)
        .innerJoin(classesTable, eq(examSchedulesTable.classId, classesTable.id))
        .innerJoin(
            classSubjectsTable,
            eq(examSchedulesTable.classSubjectId, classSubjectsTable.id)
        )
        .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .leftJoin(marksTable, eq(marksTable.examScheduleId, examSchedulesTable.id))
        .where(and(...filters))
        .groupBy(
            examSchedulesTable.id,
            classesTable.className,
            classSubjectsTable.displayName,
            subjectsTable.name
        )
        .orderBy(asc(classesTable.className), asc(subjectsTable.name));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched marks analytics successfully",
        data: rows.map((r) => ({
            ...r,
            avgMarks: round2(Number(r.avgMarks || 0)),
            highMarks: round2(Number(r.highMarks || 0)),
            lowMarks: round2(Number(r.lowMarks || 0)),
            passRatePct:
                Number(r.entered) > 0
                    ? round2((Number(r.passCount) / Number(r.entered)) * 100)
                    : 0
        }))
    });
};
