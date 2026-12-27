import type { Request, Response } from "express";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    classesTable,
    sectionsTable,
    studentDailyAttendanceTable,
    studentsTable
} from "../models";
import { resolveAcademicScope } from "./academics.controller";
import { ApiError } from "../utils/ApiError";

function todayISO(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function getMonthBounds(month: string): { startDate: string; endDate: string } {
    const [yStr, mStr] = month.split("-");
    const year = Number(yStr);
    const mon = Number(mStr);
    const lastDay = new Date(year, mon, 0).getDate();
    return {
        startDate: `${year}-${String(mon).padStart(2, "0")}-01`,
        endDate: `${year}-${String(mon).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`
    };
}

function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
}

// GET /api/v1/attendance/sheet?classId=...&sectionId=...&date=YYYY-MM-DD
export const getAttendanceSheet = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveAcademicScope(req, q.instituteId);
    const classId = Number(q.classId);
    const sectionId = q.sectionId ? Number(q.sectionId) : undefined;
    const targetDate = String(q.date);

    const [cls] = await db
        .select({
            id: classesTable.id,
            className: classesTable.className,
            academicYearId: classesTable.academicYearId
        })
        .from(classesTable)
        .where(and(eq(classesTable.id, classId), eq(classesTable.instituteId, targetInstituteId)))
        .limit(1);

    if (!cls) {
        throw new ApiError(404, "Class not found in this institute");
    }

    const studentFilters = [
        eq(studentsTable.instituteId, targetInstituteId),
        eq(studentsTable.currentClassId, classId),
        eq(studentsTable.status, "ACTIVE")
    ];
    if (sectionId) {
        studentFilters.push(eq(studentsTable.currentSectionId, sectionId));
    }

    const students = await db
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
        .orderBy(asc(studentsTable.rollNo), asc(studentsTable.firstName), asc(studentsTable.lastName));

    const studentIds = students.map((s) => s.studentId);

    const existingRows =
        studentIds.length > 0
            ? await db
                  .select({
                      id: studentDailyAttendanceTable.id,
                      studentId: studentDailyAttendanceTable.studentId,
                      status: studentDailyAttendanceTable.status,
                      remarks: studentDailyAttendanceTable.remarks,
                      updatedAt: studentDailyAttendanceTable.updatedAt
                  })
                  .from(studentDailyAttendanceTable)
                  .where(
                      and(
                          eq(studentDailyAttendanceTable.instituteId, targetInstituteId),
                          eq(studentDailyAttendanceTable.date, targetDate),
                          inArray(studentDailyAttendanceTable.studentId, studentIds)
                      )
                  )
            : [];

    const rowMap = new Map(existingRows.map((r) => [r.studentId, r]));

    const sheet = students.map((s) => {
        const rec = rowMap.get(s.studentId);
        return {
            attendanceId: rec?.id ?? null,
            studentId: s.studentId,
            studentName: `${s.firstName} ${s.lastName}`,
            rollNo: s.rollNo,
            admissionNo: s.admissionNo,
            sectionId: s.sectionId,
            sectionName: s.sectionName,
            status: rec?.status ?? null,
            remarks: rec?.remarks ?? ""
        };
    });

    const summary = {
        total: sheet.length,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        halfDay: 0,
        unmarked: 0
    };
    for (const item of sheet) {
        if (!item.status) summary.unmarked++;
        else if (item.status === "PRESENT") summary.present++;
        else if (item.status === "ABSENT") summary.absent++;
        else if (item.status === "LATE") summary.late++;
        else if (item.status === "EXCUSED") summary.excused++;
        else if (item.status === "HALF_DAY") summary.halfDay++;
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched attendance sheet successfully",
        data: {
            date: targetDate,
            classId: cls.id,
            className: cls.className,
            academicYearId: cls.academicYearId,
            sectionId: sectionId ?? null,
            isAlreadyMarked: existingRows.length > 0,
            summary,
            students: sheet
        }
    });
};

// POST /api/v1/attendance/mark
export const bulkMarkAttendance = async (req: Request, res: Response) => {
    const { instituteId, academicYearId, classId, sectionId, date, records } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveAcademicScope(req, instituteId);

    if (date > todayISO()) {
        throw new ApiError(400, "Cannot mark attendance for a future date");
    }

    const [[cls], [year]] = await Promise.all([
        db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(and(eq(classesTable.id, classId), eq(classesTable.instituteId, targetInstituteId)))
            .limit(1),
        db
            .select({ id: academicYearsTable.id })
            .from(academicYearsTable)
            .where(
                and(
                    eq(academicYearsTable.id, academicYearId),
                    eq(academicYearsTable.instituteId, targetInstituteId)
                )
            )
            .limit(1)
    ]);

    if (!cls) throw new ApiError(404, "Class not found in this institute");
    if (!year) throw new ApiError(404, "Academic year not found in this institute");

    const studentIds = Array.from(new Set(records.map((r: any) => Number(r.studentId)))) as number[];

    const validStudents = await db
        .select({
            id: studentsTable.id,
            currentSectionId: studentsTable.currentSectionId
        })
        .from(studentsTable)
        .where(
            and(
                eq(studentsTable.instituteId, targetInstituteId),
                eq(studentsTable.currentClassId, classId),
                inArray(studentsTable.id, studentIds)
            )
        );

    const validMap = new Map(validStudents.map((s) => [s.id, s]));
    if (validMap.size !== studentIds.length) {
        throw new ApiError(
            400,
            "One or more student IDs do not belong to the selected class in this institute"
        );
    }

    const saved = await db.transaction(async (tx) => {
        const upsertedIds: number[] = [];
        for (const rec of records as Array<{ studentId: number; status: any; remarks?: string | null }>) {
            const st = validMap.get(Number(rec.studentId));
            const [row] = await tx
                .insert(studentDailyAttendanceTable)
                .values({
                    instituteId: targetInstituteId,
                    academicYearId,
                    classId,
                    sectionId: sectionId ?? st?.currentSectionId ?? null,
                    studentId: rec.studentId,
                    date,
                    status: rec.status,
                    remarks: rec.remarks || null,
                    markedBy: loggedInUserId || null
                })
                .onConflictDoUpdate({
                    target: [studentDailyAttendanceTable.studentId, studentDailyAttendanceTable.date],
                    set: {
                        status: rec.status,
                        remarks: rec.remarks || null,
                        classId,
                        sectionId: sectionId ?? st?.currentSectionId ?? null,
                        academicYearId,
                        markedBy: loggedInUserId || null,
                        updatedAt: new Date()
                    }
                })
                .returning({ id: studentDailyAttendanceTable.id });

            if (row) upsertedIds.push(row.id);
        }
        return upsertedIds;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Saved attendance for ${saved.length} student(s) on ${date}`,
        data: { count: saved.length, date }
    });
};

// PATCH /api/v1/attendance/:id
export const updateAttendanceRecord = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { status, remarks } = req.body;
    const { targetInstituteId, loggedInUserId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select()
        .from(studentDailyAttendanceTable)
        .where(eq(studentDailyAttendanceTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Attendance record not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot edit attendance for another institute");
    }

    const [updated] = await db
        .update(studentDailyAttendanceTable)
        .set({
            status,
            remarks: remarks !== undefined ? remarks || null : existing.remarks,
            markedBy: loggedInUserId || existing.markedBy,
            updatedAt: new Date()
        })
        .where(eq(studentDailyAttendanceTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Attendance record updated successfully",
        data: updated
    });
};

// DELETE /api/v1/attendance/:id
export const deleteAttendanceRecord = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select()
        .from(studentDailyAttendanceTable)
        .where(eq(studentDailyAttendanceTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Attendance record not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot delete attendance for another institute");
    }

    await db.delete(studentDailyAttendanceTable).where(eq(studentDailyAttendanceTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Attendance record deleted successfully"
    });
};

// GET /api/v1/attendance/student/:studentId
export const getStudentAttendanceHistory = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId, roles, loggedInUserId, isSuperAdmin } =
        await resolveAcademicScope(req, q.instituteId);

    const [student] = await db
        .select({
            id: studentsTable.id,
            userId: studentsTable.userId,
            instituteId: studentsTable.instituteId,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            rollNo: studentsTable.rollNo,
            admissionNo: studentsTable.admissionNo,
            className: classesTable.className,
            sectionName: sectionsTable.name
        })
        .from(studentsTable)
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .where(eq(studentsTable.id, studentId))
        .limit(1);

    if (!student) throw new ApiError(404, "Student not found");
    if (!isSuperAdmin && student.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view attendance from another institute");
    }
    if (roles.includes("STUDENT") && !isSuperAdmin && student.userId !== loggedInUserId) {
        throw new ApiError(403, "Forbidden: You can only view your own attendance");
    }

    const filters = [
        eq(studentDailyAttendanceTable.studentId, studentId),
        eq(studentDailyAttendanceTable.instituteId, student.instituteId)
    ];
    if (q.academicYearId) {
        filters.push(eq(studentDailyAttendanceTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.month) {
        const { startDate, endDate } = getMonthBounds(String(q.month));
        filters.push(gte(studentDailyAttendanceTable.date, startDate));
        filters.push(lte(studentDailyAttendanceTable.date, endDate));
    }

    const records = await db
        .select()
        .from(studentDailyAttendanceTable)
        .where(and(...filters))
        .orderBy(desc(studentDailyAttendanceTable.date));

    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    let halfDay = 0;
    for (const r of records) {
        if (r.status === "PRESENT") present++;
        else if (r.status === "ABSENT") absent++;
        else if (r.status === "LATE") late++;
        else if (r.status === "EXCUSED") excused++;
        else if (r.status === "HALF_DAY") halfDay++;
    }
    const effectivePresent = present + late + halfDay * 0.5;
    const totalMarked = records.length;
    const attendancePct =
        totalMarked > 0 ? Math.round((effectivePresent / totalMarked) * 1000) / 10 : 0;

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched student attendance history successfully",
        data: {
            student,
            summary: { totalMarked, present, absent, late, excused, halfDay, attendancePct },
            records
        }
    });
};

async function computeMonthlyReport(targetInstituteId: number, q: Record<string, any>) {
    const classId = Number(q.classId);
    const sectionId = q.sectionId ? Number(q.sectionId) : undefined;
    const { startDate, endDate } = getMonthBounds(String(q.month));

    const attFilters = [
        eq(studentDailyAttendanceTable.instituteId, targetInstituteId),
        eq(studentDailyAttendanceTable.classId, classId),
        gte(studentDailyAttendanceTable.date, startDate),
        lte(studentDailyAttendanceTable.date, endDate)
    ];
    if (sectionId) {
        attFilters.push(eq(studentDailyAttendanceTable.sectionId, sectionId));
    }
    if (q.academicYearId) {
        attFilters.push(eq(studentDailyAttendanceTable.academicYearId, Number(q.academicYearId)));
    }

    const studentFilters = [
        eq(studentsTable.instituteId, targetInstituteId),
        eq(studentsTable.currentClassId, classId),
        eq(studentsTable.status, "ACTIVE")
    ];
    if (sectionId) {
        studentFilters.push(eq(studentsTable.currentSectionId, sectionId));
    }

    const [students, studentAggs, dailyTrend] = await Promise.all([
        db
            .select({
                studentId: studentsTable.id,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                rollNo: studentsTable.rollNo,
                admissionNo: studentsTable.admissionNo,
                sectionName: sectionsTable.name
            })
            .from(studentsTable)
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .where(and(...studentFilters))
            .orderBy(asc(studentsTable.rollNo), asc(studentsTable.firstName)),

        db
            .select({
                studentId: studentDailyAttendanceTable.studentId,
                present: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'PRESENT')::int`,
                absent: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'ABSENT')::int`,
                late: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'LATE')::int`,
                excused: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'EXCUSED')::int`,
                halfDay: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'HALF_DAY')::int`,
                totalMarked: sql<number>`count(*)::int`
            })
            .from(studentDailyAttendanceTable)
            .where(and(...attFilters))
            .groupBy(studentDailyAttendanceTable.studentId),

        db
            .select({
                date: studentDailyAttendanceTable.date,
                present: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'PRESENT')::int`,
                absent: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'ABSENT')::int`,
                late: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'LATE')::int`,
                excused: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'EXCUSED')::int`,
                halfDay: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'HALF_DAY')::int`,
                total: sql<number>`count(*)::int`
            })
            .from(studentDailyAttendanceTable)
            .where(and(...attFilters))
            .groupBy(studentDailyAttendanceTable.date)
            .orderBy(asc(studentDailyAttendanceTable.date))
    ]);

    const aggMap = new Map(studentAggs.map((a) => [a.studentId, a]));

    const studentRows = students.map((s) => {
        const a = aggMap.get(s.studentId);
        const present = Number(a?.present || 0);
        const absent = Number(a?.absent || 0);
        const late = Number(a?.late || 0);
        const excused = Number(a?.excused || 0);
        const halfDay = Number(a?.halfDay || 0);
        const totalMarked = Number(a?.totalMarked || 0);
        const effective = present + late + halfDay * 0.5;
        const attendancePct =
            totalMarked > 0 ? Math.round((effective / totalMarked) * 1000) / 10 : 0;

        return {
            studentId: s.studentId,
            studentName: s.studentName,
            rollNo: s.rollNo,
            admissionNo: s.admissionNo,
            sectionName: s.sectionName,
            present,
            absent,
            late,
            excused,
            halfDay,
            totalMarked,
            attendancePct
        };
    });

    const daily = dailyTrend.map((d) => {
        const eff = Number(d.present) + Number(d.late) + Number(d.halfDay) * 0.5;
        const total = Number(d.total);
        return {
            date: d.date,
            label: String(d.date).slice(5), // MM-DD
            present: Number(d.present),
            absent: Number(d.absent),
            late: Number(d.late),
            excused: Number(d.excused),
            halfDay: Number(d.halfDay),
            total,
            attendancePct: total > 0 ? Math.round((eff / total) * 1000) / 10 : 0
        };
    });

    const withRecords = studentRows.filter((r) => r.totalMarked > 0);
    const avgAttendancePct =
        withRecords.length > 0
            ? Math.round(
                  (withRecords.reduce((acc, r) => acc + r.attendancePct, 0) / withRecords.length) *
                      10
              ) / 10
            : 0;
    const below75Count = withRecords.filter((r) => r.attendancePct < 75).length;

    return {
        month: String(q.month),
        summary: {
            totalDays: daily.length,
            totalStudents: studentRows.length,
            avgAttendancePct,
            below75Count
        },
        students: studentRows,
        dailyTrend: daily
    };
}

// GET /api/v1/attendance/report
export const getAttendanceMonthlyReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveAcademicScope(req, q.instituteId);
    const data = await computeMonthlyReport(targetInstituteId, q);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched monthly attendance report successfully",
        data
    });
};

// GET /api/v1/attendance/report/export
export const exportAttendanceCsv = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveAcademicScope(req, q.instituteId);
    const report = await computeMonthlyReport(targetInstituteId, q);

    const headers = [
        "Roll No",
        "Admission No",
        "Student Name",
        "Section",
        "Present",
        "Absent",
        "Late",
        "Excused",
        "Half Day",
        "Total Marked",
        "Attendance (%)"
    ];

    const lines = [
        headers.map(csvCell).join(","),
        ...report.students.map((s) =>
            [
                s.rollNo,
                s.admissionNo,
                s.studentName,
                s.sectionName,
                s.present,
                s.absent,
                s.late,
                s.excused,
                s.halfDay,
                s.totalMarked,
                s.attendancePct
            ]
                .map(csvCell)
                .join(",")
        )
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
        "Content-Disposition",
        `attachment; filename="attendance-${report.month}.csv"`
    );
    return res.status(200).send(lines.join("\n"));
};
