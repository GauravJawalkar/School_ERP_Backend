import type { Request, Response } from "express";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    classesTable,
    classSubjectsTable,
    examSchedulesTable,
    examsTable,
    instituteProfileTable,
    marksTable,
    parentsTable,
    sectionsTable,
    studentDailyAttendanceTable,
    studentsTable,
    subjectsTable
} from "../models";
import {
    calculateStudentResult,
    resolveGrade,
    round2
} from "../helpers/grading.helper";
import { getInstituteGradingBands, resolveExamScope } from "./exams.controller";
import { ApiError } from "../utils/ApiError";

function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
}

async function computeClassResults(
    instituteId: number,
    examId: number,
    classId: number,
    sectionId?: number,
    publishedOnly = false
) {
    const [exam] = await db
        .select({
            id: examsTable.id,
            name: examsTable.name,
            examType: examsTable.examType,
            resultDisplayMode: examsTable.resultDisplayMode,
            startDate: examsTable.startDate,
            endDate: examsTable.endDate,
            status: examsTable.status,
            academicYearName: academicYearsTable.name
        })
        .from(examsTable)
        .innerJoin(academicYearsTable, eq(examsTable.academicYearId, academicYearsTable.id))
        .where(and(eq(examsTable.id, examId), eq(examsTable.instituteId, instituteId)))
        .limit(1);

    if (!exam) throw new ApiError(404, "Exam not found in this institute");

    const scheduleFilters = [
        eq(examSchedulesTable.instituteId, instituteId),
        eq(examSchedulesTable.examId, examId),
        eq(examSchedulesTable.classId, classId)
    ];
    if (publishedOnly) {
        scheduleFilters.push(eq(examSchedulesTable.isPublished, true));
    }

    const schedules = await db
        .select({
            id: examSchedulesTable.id,
            maxMarks: examSchedulesTable.maxMarks,
            passingMarks: examSchedulesTable.passingMarks,
            isPublished: examSchedulesTable.isPublished,
            subjectName: sql<string>`coalesce(${classSubjectsTable.displayName}, ${subjectsTable.name})`,
            subjectType: subjectsTable.type
        })
        .from(examSchedulesTable)
        .innerJoin(
            classSubjectsTable,
            eq(examSchedulesTable.classSubjectId, classSubjectsTable.id)
        )
        .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .where(and(...scheduleFilters))
        .orderBy(asc(subjectsTable.name));

    const studentFilters = [
        eq(studentsTable.instituteId, instituteId),
        eq(studentsTable.currentClassId, classId),
        eq(studentsTable.status, "ACTIVE")
    ];
    if (sectionId) {
        studentFilters.push(eq(studentsTable.currentSectionId, sectionId));
    }

    const [students, grading] = await Promise.all([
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

        getInstituteGradingBands(instituteId)
    ]);

    const scheduleIds = schedules.map((s) => s.id);
    const marksRows =
        scheduleIds.length > 0 && students.length > 0
            ? await db
                  .select({
                      examScheduleId: marksTable.examScheduleId,
                      studentId: marksTable.studentId,
                      marksObtained: marksTable.marksObtained,
                      entryStatus: marksTable.entryStatus
                  })
                  .from(marksTable)
                  .where(inArray(marksTable.examScheduleId, scheduleIds))
            : [];

    const byStudent = new Map<number, Map<number, (typeof marksRows)[number]>>();
    for (const m of marksRows) {
        if (!byStudent.has(m.studentId)) byStudent.set(m.studentId, new Map());
        byStudent.get(m.studentId)!.set(m.examScheduleId, m);
    }

    const rows = students.map((st) => {
        const sMap = byStudent.get(st.studentId);
        const subjectInputs = schedules
            .map((sch) => {
                const rec = sMap?.get(sch.id);
                if (!rec) return null;
                return {
                    maxMarks: sch.maxMarks,
                    passingMarks: sch.passingMarks,
                    marksObtained:
                        rec.marksObtained !== null ? Number(rec.marksObtained) : null,
                    entryStatus: rec.entryStatus
                };
            })
            .filter(Boolean) as Array<{
            maxMarks: number;
            passingMarks: number;
            marksObtained: number | null;
            entryStatus: "PRESENT" | "ABSENT" | "EXEMPT";
        }>;

        const computed = calculateStudentResult(subjectInputs, grading.bands);
        return {
            studentId: st.studentId,
            studentName: st.studentName,
            rollNo: st.rollNo,
            admissionNo: st.admissionNo,
            sectionName: st.sectionName,
            subjectsEntered: subjectInputs.length,
            totalSubjects: schedules.length,
            publishedSubjects: schedules.filter((s) => s.isPublished).length,
            ...computed
        };
    });

    // Assign standard competition ranking (1, 2, 2, 4...) for students with marks
    const ranked = [...rows]
        .filter((r) => r.totalMax > 0)
        .sort((a, b) => b.percentage - a.percentage);

    const rankMap = new Map<number, number>();
    ranked.forEach((r, idx) => {
        if (idx > 0 && r.percentage === ranked[idx - 1]!.percentage) {
            rankMap.set(r.studentId, rankMap.get(ranked[idx - 1]!.studentId)!);
        } else {
            rankMap.set(r.studentId, idx + 1);
        }
    });

    const finalRows = rows
        .map((r) => ({ ...r, rank: rankMap.get(r.studentId) ?? null }))
        .sort((a, b) => (a.rank ?? 99999) - (b.rank ?? 99999));

    return { exam, gradingBands: grading.bands, schedules, rows: finalRows };
}

// GET /api/v1/report-cards?examId=...&classId=...&sectionId=...
export const listClassReportCards = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveExamScope(req, q.instituteId);
    const examId = Number(q.examId);
    const classId = Number(q.classId);
    const sectionId = q.sectionId ? Number(q.sectionId) : undefined;

    const result = await computeClassResults(
        auth.targetInstituteId,
        examId,
        classId,
        sectionId,
        auth.roles.includes("STUDENT") && !auth.isSuperAdmin
    );

    const withResults = result.rows.filter((r) => r.totalMax > 0);
    const passCount = withResults.filter((r) => r.resultStatus === "PASS").length;
    const avgPercentage =
        withResults.length > 0
            ? round2(
                  withResults.reduce((sum, r) => sum + r.percentage, 0) / withResults.length
              )
            : 0;

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched class report cards successfully",
        data: {
            exam: result.exam,
            summary: {
                totalStudents: result.rows.length,
                evaluatedCount: withResults.length,
                passCount,
                failCount: withResults.length - passCount,
                avgPercentage,
                passRatePct:
                    withResults.length > 0
                        ? round2((passCount / withResults.length) * 100)
                        : 0
            },
            gradingBands: result.gradingBands,
            students: result.rows
        }
    });
};

// GET /api/v1/report-cards/:examId/student/:studentId
export const getStudentReportCard = async (req: Request, res: Response) => {
    const examId = Number(req.params.examId);
    const studentId = Number(req.params.studentId);
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveExamScope(req, q.instituteId);
    const isStudentRole = auth.roles.includes("STUDENT") && !auth.isSuperAdmin;

    const [student] = await db
        .select({
            id: studentsTable.id,
            userId: studentsTable.userId,
            instituteId: studentsTable.instituteId,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            DOB: studentsTable.DOB,
            rollNo: studentsTable.rollNo,
            admissionNo: studentsTable.admissionNo,
            currentClassId: studentsTable.currentClassId,
            className: classesTable.className,
            currentSectionId: studentsTable.currentSectionId,
            sectionName: sectionsTable.name,
            fatherName: parentsTable.fatherName,
            motherName: parentsTable.motherName,
            schoolName: instituteProfileTable.schoolName,
            schoolAddress: instituteProfileTable.address,
            schoolLogo: instituteProfileTable.logoUrl,
            affiliationNumber: instituteProfileTable.affiliationNumber,
            schoolContactInfo: instituteProfileTable.contactInfo
        })
        .from(studentsTable)
        .innerJoin(
            instituteProfileTable,
            eq(studentsTable.instituteId, instituteProfileTable.id)
        )
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
        .where(eq(studentsTable.id, studentId))
        .limit(1);

    if (!student) throw new ApiError(404, "Student not found");
    if (!auth.isSuperAdmin && student.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view report card from another institute");
    }
    if (isStudentRole && student.userId !== auth.loggedInUserId) {
        throw new ApiError(403, "Forbidden: You can only view your own report card");
    }

    const [exam] = await db
        .select({
            id: examsTable.id,
            name: examsTable.name,
            examType: examsTable.examType,
            resultDisplayMode: examsTable.resultDisplayMode,
            startDate: examsTable.startDate,
            endDate: examsTable.endDate,
            status: examsTable.status,
            academicYearName: academicYearsTable.name
        })
        .from(examsTable)
        .innerJoin(academicYearsTable, eq(examsTable.academicYearId, academicYearsTable.id))
        .where(and(eq(examsTable.id, examId), eq(examsTable.instituteId, student.instituteId)))
        .limit(1);

    if (!exam) throw new ApiError(404, "Exam not found");

    const scheduleFilters = [
        eq(examSchedulesTable.instituteId, student.instituteId),
        eq(examSchedulesTable.examId, examId),
        eq(examSchedulesTable.classId, student.currentClassId)
    ];
    if (isStudentRole) {
        scheduleFilters.push(eq(examSchedulesTable.isPublished, true));
    }

    const [schedules, grading, attendanceAgg] = await Promise.all([
        db
            .select({
                id: examSchedulesTable.id,
                examDate: examSchedulesTable.examDate,
                maxMarks: examSchedulesTable.maxMarks,
                passingMarks: examSchedulesTable.passingMarks,
                isPublished: examSchedulesTable.isPublished,
                subjectName: sql<string>`coalesce(${classSubjectsTable.displayName}, ${subjectsTable.name})`,
                subjectCode: subjectsTable.code,
                subjectType: subjectsTable.type
            })
            .from(examSchedulesTable)
            .innerJoin(
                classSubjectsTable,
                eq(examSchedulesTable.classSubjectId, classSubjectsTable.id)
            )
            .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
            .where(and(...scheduleFilters))
            .orderBy(asc(examSchedulesTable.examDate), asc(subjectsTable.name)),

        getInstituteGradingBands(student.instituteId),

        db
            .select({
                total: sql<number>`count(*)::int`,
                present: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} in ('PRESENT','LATE'))::int`
            })
            .from(studentDailyAttendanceTable)
            .where(
                and(
                    eq(studentDailyAttendanceTable.studentId, studentId),
                    eq(studentDailyAttendanceTable.instituteId, student.instituteId),
                    gte(studentDailyAttendanceTable.date, exam.startDate),
                    lte(studentDailyAttendanceTable.date, exam.endDate)
                )
            )
    ]);

    if (isStudentRole && schedules.length === 0) {
        throw new ApiError(403, "Report card has not been published yet");
    }

    const scheduleIds = schedules.map((s) => s.id);
    const marksRows =
        scheduleIds.length > 0
            ? await db
                  .select()
                  .from(marksTable)
                  .where(
                      and(
                          eq(marksTable.studentId, studentId),
                          inArray(marksTable.examScheduleId, scheduleIds)
                      )
                  )
            : [];

    const marksMap = new Map(marksRows.map((m) => [m.examScheduleId, m]));

    const subjects = schedules.map((sch) => {
        const rec = marksMap.get(sch.id);
        const entryStatus = rec?.entryStatus ?? null;
        const obtained =
            rec && rec.marksObtained !== null ? Number(rec.marksObtained) : null;
        const pct =
            entryStatus === "PRESENT" && obtained !== null && sch.maxMarks > 0
                ? round2((obtained / sch.maxMarks) * 100)
                : null;
        const gradeInfo = pct !== null ? resolveGrade(pct, grading.bands) : null;

        return {
            scheduleId: sch.id,
            subjectName: sch.subjectName,
            subjectCode: sch.subjectCode,
            subjectType: sch.subjectType,
            maxMarks: sch.maxMarks,
            passingMarks: sch.passingMarks,
            isPublished: sch.isPublished,
            entryStatus,
            marksObtained: obtained,
            percentage: pct,
            grade: gradeInfo?.grade ?? (entryStatus === "ABSENT" ? "AB" : entryStatus === "EXEMPT" ? "EX" : null),
            gradePoint: gradeInfo?.gradePoint ?? null,
            status:
                entryStatus === "EXEMPT"
                    ? "EXEMPT"
                    : entryStatus === "ABSENT"
                      ? "ABSENT"
                      : obtained !== null
                        ? obtained >= sch.passingMarks
                            ? "PASS"
                            : "FAIL"
                        : "PENDING",
            remarks: rec?.remarks ?? ""
        };
    });

    const calcInputs = subjects
        .filter((s) => s.entryStatus !== null)
        .map((s) => ({
            maxMarks: s.maxMarks,
            passingMarks: s.passingMarks,
            marksObtained: s.marksObtained,
            entryStatus: s.entryStatus!
        }));

    const overall = calculateStudentResult(calcInputs, grading.bands);
    const contact = student.schoolContactInfo as Record<string, any> | null;
    const attTotal = Number(attendanceAgg[0]?.total || 0);
    const attPresent = Number(attendanceAgg[0]?.present || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched report card successfully",
        data: {
            school: {
                name: student.schoolName,
                address: student.schoolAddress,
                logoUrl: student.schoolLogo,
                affiliationNumber: student.affiliationNumber,
                phone: contact?.phone || contact?.main_phone || null,
                email: contact?.email || contact?.emails?.primary || null
            },
            exam,
            student: {
                id: student.id,
                name: `${student.firstName} ${student.lastName}`,
                DOB: student.DOB,
                rollNo: student.rollNo,
                admissionNo: student.admissionNo,
                className: student.className,
                sectionName: student.sectionName,
                fatherName: student.fatherName,
                motherName: student.motherName
            },
            attendance: {
                totalDays: attTotal,
                presentDays: attPresent,
                percentage: attTotal > 0 ? round2((attPresent / attTotal) * 100) : null
            },
            subjects,
            overall,
            gradingBands: grading.bands
        }
    });
};

// GET /api/v1/report-cards/export?examId=...&classId=...&sectionId=...
export const exportReportCardsCsv = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveExamScope(req, q.instituteId);
    const result = await computeClassResults(
        auth.targetInstituteId,
        Number(q.examId),
        Number(q.classId),
        q.sectionId ? Number(q.sectionId) : undefined,
        false
    );

    const headers = [
        "Rank",
        "Roll No",
        "Admission No",
        "Student Name",
        "Section",
        "Total Obtained",
        "Total Max",
        "Percentage (%)",
        "Grade",
        "GPA",
        "Result"
    ];

    const lines = [
        headers.map(csvCell).join(","),
        ...result.rows.map((r) =>
            [
                r.rank,
                r.rollNo,
                r.admissionNo,
                r.studentName,
                r.sectionName,
                r.totalObtained,
                r.totalMax,
                r.percentage,
                r.overallGrade,
                r.overallGpa,
                r.resultStatus
            ]
                .map(csvCell)
                .join(",")
        )
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
        "Content-Disposition",
        `attachment; filename="results-${result.exam.name.replace(/[^a-z0-9]/gi, "-").toLowerCase()}.csv"`
    );
    return res.status(200).send(lines.join("\n"));
};
