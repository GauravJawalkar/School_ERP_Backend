import type { Request, Response } from "express";
import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "../db";
import {
    classesTable,
    examSchedulesTable,
    examsTable,
    invoicesTable,
    libraryBooksTable,
    libraryIssuesTable,
    marksTable,
    payslipsTable,
    sectionsTable,
    studentDailyAttendanceTable,
    studentsTable,
    studentTransportTable,
    transactionsTable,
    transportRoutesTable,
    visitorLogsTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import { buildCsv } from "../helpers/csv.helper";

function roundMoney(v: number): number {
    return Math.round((Number(v) || 0) * 100) / 100;
}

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

// 1. ACADEMIC REPORT
export const getAcademicReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const conds = [eq(examSchedulesTable.instituteId, targetInstituteId)];
    if (q.examId) conds.push(eq(examSchedulesTable.examId, Number(q.examId)));
    if (q.classId) conds.push(eq(examSchedulesTable.classId, Number(q.classId)));

    const rows = await db
        .select({
            examId: examsTable.id,
            examName: examsTable.name,
            className: classesTable.className,
            totalEntries: sql<number>`count(${marksTable.id})::int`,
            passed: sql<number>`count(${marksTable.id}) filter (where ${marksTable.entryStatus} = 'PRESENT' and ${marksTable.marksObtained} >= ${examSchedulesTable.passingMarks})::int`,
            failed: sql<number>`count(${marksTable.id}) filter (where ${marksTable.entryStatus} = 'PRESENT' and ${marksTable.marksObtained} < ${examSchedulesTable.passingMarks})::int`,
            avgPercentage: sql<number>`coalesce(avg(case when ${marksTable.entryStatus} = 'PRESENT' and ${examSchedulesTable.maxMarks} > 0 then (${marksTable.marksObtained}::float / ${examSchedulesTable.maxMarks}) * 100 end), 0)::float`
        })
        .from(examSchedulesTable)
        .innerJoin(examsTable, eq(examSchedulesTable.examId, examsTable.id))
        .innerJoin(classesTable, eq(examSchedulesTable.classId, classesTable.id))
        .leftJoin(marksTable, eq(marksTable.examScheduleId, examSchedulesTable.id))
        .where(and(...conds))
        .groupBy(examsTable.id, examsTable.name, classesTable.className)
        .orderBy(asc(examsTable.name), asc(classesTable.className));

    const summary = rows.reduce(
        (acc, r) => ({
            totalEntries: acc.totalEntries + r.totalEntries,
            passed: acc.passed + r.passed,
            failed: acc.failed + r.failed
        }),
        { totalEntries: 0, passed: 0, failed: 0 }
    );

    const formatted = rows.map((r) => ({
        ...r,
        avgPercentage: roundMoney(r.avgPercentage),
        passRate: r.passed + r.failed > 0 ? roundMoney((r.passed / (r.passed + r.failed)) * 100) : 0
    }));

    if (q.format === "csv") {
        const csv = buildCsv(
            ["Exam", "Class", "Entries", "Passed", "Failed", "Avg %", "Pass Rate %"],
            formatted.map((r) => [
                r.examName,
                r.className,
                r.totalEntries,
                r.passed,
                r.failed,
                r.avgPercentage,
                r.passRate
            ])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="academic-report-${todayISO()}.csv"`);
        return res.status(200).send(csv);
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched academic report",
        data: {
            kpis: {
                ...summary,
                overallPassRate:
                    summary.passed + summary.failed > 0
                        ? roundMoney((summary.passed / (summary.passed + summary.failed)) * 100)
                        : 0,
                groups: formatted.length
            },
            breakdown: formatted
        }
    });
};

// 2. FINANCIAL REPORT
export const getFinancialReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const invConds = [eq(invoicesTable.instituteId, targetInstituteId)];
    if (q.academicYearId) invConds.push(eq(invoicesTable.academicYearId, Number(q.academicYearId)));

    const [invRow] = await db
        .select({
            totalBilled: sql<number>`coalesce(sum(${invoicesTable.totalAmount}), 0)::float`,
            totalCollected: sql<number>`coalesce(sum(${invoicesTable.paidAmount}), 0)::float`,
            totalBalance: sql<number>`coalesce(sum(${invoicesTable.balanceAmount}), 0)::float`,
            overdueBalance: sql<number>`coalesce(sum(${invoicesTable.balanceAmount}) filter (where ${invoicesTable.status} = 'OVERDUE'), 0)::float`
        })
        .from(invoicesTable)
        .where(and(...invConds));

    const [payrollRow] = await db
        .select({
            totalPayrollPaid: sql<number>`coalesce(sum(${payslipsTable.netSalary}) filter (where ${payslipsTable.status} = 'PAID'), 0)::float`
        })
        .from(payslipsTable)
        .where(eq(payslipsTable.instituteId, targetInstituteId));

    const modeRows = await db
        .select({
            mode: transactionsTable.paymentMode,
            amount: sql<number>`coalesce(sum(${transactionsTable.amount}), 0)::float`,
            count: sql<number>`count(*)::int`
        })
        .from(transactionsTable)
        .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
        .where(and(...invConds))
        .groupBy(transactionsTable.paymentMode);

    const monthlyRows = await db
        .select({
            month: sql<string>`to_char(${transactionsTable.transactionDate}, 'YYYY-MM')`,
            collected: sql<number>`coalesce(sum(${transactionsTable.amount}), 0)::float`
        })
        .from(transactionsTable)
        .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
        .where(and(...invConds))
        .groupBy(sql`to_char(${transactionsTable.transactionDate}, 'YYYY-MM')`)
        .orderBy(asc(sql`to_char(${transactionsTable.transactionDate}, 'YYYY-MM')`));

    if (q.format === "csv") {
        const csv = buildCsv(
            ["Month", "Collected Amount"],
            monthlyRows.map((r) => [r.month, roundMoney(r.collected)])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="financial-report-${todayISO()}.csv"`);
        return res.status(200).send(csv);
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched financial report",
        data: {
            kpis: {
                totalBilled: roundMoney(invRow?.totalBilled ?? 0),
                totalCollected: roundMoney(invRow?.totalCollected ?? 0),
                totalBalance: roundMoney(invRow?.totalBalance ?? 0),
                overdueBalance: roundMoney(invRow?.overdueBalance ?? 0),
                totalPayrollPaid: roundMoney(payrollRow?.totalPayrollPaid ?? 0)
            },
            byPaymentMode: modeRows.map((m) => ({ ...m, amount: roundMoney(m.amount) })),
            monthlyTrend: monthlyRows.map((m) => ({ ...m, collected: roundMoney(m.collected) }))
        }
    });
};

// 3. STUDENT REPORT
export const getStudentReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const conds = [eq(studentsTable.instituteId, targetInstituteId)];
    if (q.classId) conds.push(eq(studentsTable.currentClassId, Number(q.classId)));

    const [byClass, byGender, byStatus] = await Promise.all([
        db
            .select({
                className: sql<string>`coalesce(${classesTable.className}, 'Unassigned')`,
                total: sql<number>`count(*)::int`,
                active: sql<number>`count(*) filter (where ${studentsTable.status} = 'ACTIVE')::int`
            })
            .from(studentsTable)
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .where(and(...conds))
            .groupBy(classesTable.className)
            .orderBy(asc(classesTable.className)),
        db
            .select({
                gender: studentsTable.gender,
                count: sql<number>`count(*)::int`
            })
            .from(studentsTable)
            .where(and(...conds))
            .groupBy(studentsTable.gender),
        db
            .select({
                status: studentsTable.status,
                count: sql<number>`count(*)::int`
            })
            .from(studentsTable)
            .where(and(...conds))
            .groupBy(studentsTable.status)
    ]);

    const total = byStatus.reduce((a, b) => a + b.count, 0);
    const active = byStatus.find((s) => s.status === "ACTIVE")?.count ?? 0;

    if (q.format === "csv") {
        const csv = buildCsv(
            ["Class", "Total Students", "Active Students"],
            byClass.map((c) => [c.className, c.total, c.active])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="student-report-${todayISO()}.csv"`);
        return res.status(200).send(csv);
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched student report",
        data: {
            kpis: {
                totalStudents: total,
                activeStudents: active,
                classesCount: byClass.length,
                inactiveOrLeft: Math.max(0, total - active)
            },
            byClass,
            byGender,
            byStatus
        }
    });
};

// 4. ATTENDANCE REPORT
export const getAttendanceReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const conds = [eq(studentDailyAttendanceTable.instituteId, targetInstituteId)];
    if (q.classId) conds.push(eq(studentDailyAttendanceTable.classId, Number(q.classId)));
    if (q.fromDate) conds.push(gte(studentDailyAttendanceTable.date, q.fromDate));
    if (q.toDate) conds.push(lte(studentDailyAttendanceTable.date, q.toDate));

    const [byClass, chronic] = await Promise.all([
        db
            .select({
                className: classesTable.className,
                present: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} in ('PRESENT', 'LATE', 'HALF_DAY'))::int`,
                absent: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} = 'ABSENT')::int`,
                total: sql<number>`count(*)::int`
            })
            .from(studentDailyAttendanceTable)
            .innerJoin(classesTable, eq(studentDailyAttendanceTable.classId, classesTable.id))
            .where(and(...conds))
            .groupBy(classesTable.className)
            .orderBy(asc(classesTable.className)),
        db
            .select({
                studentId: studentsTable.id,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                className: classesTable.className,
                present: sql<number>`count(*) filter (where ${studentDailyAttendanceTable.status} in ('PRESENT', 'LATE', 'HALF_DAY'))::int`,
                total: sql<number>`count(*)::int`
            })
            .from(studentDailyAttendanceTable)
            .innerJoin(studentsTable, eq(studentDailyAttendanceTable.studentId, studentsTable.id))
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .where(and(...conds))
            .groupBy(studentsTable.id, studentsTable.firstName, studentsTable.lastName, classesTable.className)
            .having(
                sql`count(*) > 0 and (count(*) filter (where ${studentDailyAttendanceTable.status} in ('PRESENT', 'LATE', 'HALF_DAY'))::float / count(*)) < 0.75`
            )
            .limit(50)
    ]);

    const classRows = byClass.map((c) => ({
        ...c,
        attendancePct: c.total > 0 ? roundMoney((c.present / c.total) * 100) : 0
    }));
    const chronicRows = chronic.map((s) => ({
        ...s,
        attendancePct: s.total > 0 ? roundMoney((s.present / s.total) * 100) : 0
    }));

    const totalMarks = byClass.reduce((a, b) => a + b.total, 0);
    const totalPresent = byClass.reduce((a, b) => a + b.present, 0);

    if (q.format === "csv") {
        const csv = buildCsv(
            ["Class", "Present", "Absent", "Total Marked", "Attendance %"],
            classRows.map((c) => [c.className, c.present, c.absent, c.total, c.attendancePct])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="attendance-report-${todayISO()}.csv"`);
        return res.status(200).send(csv);
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched attendance report",
        data: {
            kpis: {
                totalMarked: totalMarks,
                totalPresent,
                overallPct: totalMarks > 0 ? roundMoney((totalPresent / totalMarks) * 100) : 0,
                belowThresholdCount: chronicRows.length
            },
            byClass: classRows,
            belowThreshold: chronicRows
        }
    });
};

// 5. CUSTOM REPORT BUILDER (strictly allowlisted datasets & columns)
export const runCustomReport = async (req: Request, res: Response) => {
    const { dataset, columns, classId, fromDate, toDate, status, format, instituteId } = req.body;
    const { targetInstituteId } = await resolveScope(req, instituteId);
    const limit = format === "csv" ? 5000 : 100;

    let rawRows: Record<string, unknown>[] = [];
    let allowedCols: string[] = [];

    if (dataset === "students") {
        allowedCols = ["admissionNo", "name", "className", "sectionName", "gender", "status"];
        const conds = [eq(studentsTable.instituteId, targetInstituteId)];
        if (classId) conds.push(eq(studentsTable.currentClassId, Number(classId)));
        if (status) conds.push(eq(studentsTable.status, status as any));
        rawRows = await db
            .select({
                admissionNo: studentsTable.admissionNo,
                name: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                className: classesTable.className,
                sectionName: sectionsTable.name,
                gender: studentsTable.gender,
                status: studentsTable.status
            })
            .from(studentsTable)
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .where(and(...conds))
            .limit(limit);
    } else if (dataset === "attendance") {
        allowedCols = ["date", "studentName", "className", "status", "remarks"];
        const conds = [eq(studentDailyAttendanceTable.instituteId, targetInstituteId)];
        if (classId) conds.push(eq(studentDailyAttendanceTable.classId, Number(classId)));
        if (fromDate) conds.push(gte(studentDailyAttendanceTable.date, fromDate));
        if (toDate) conds.push(lte(studentDailyAttendanceTable.date, toDate));
        rawRows = await db
            .select({
                date: studentDailyAttendanceTable.date,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                className: classesTable.className,
                status: studentDailyAttendanceTable.status,
                remarks: studentDailyAttendanceTable.remarks
            })
            .from(studentDailyAttendanceTable)
            .innerJoin(studentsTable, eq(studentDailyAttendanceTable.studentId, studentsTable.id))
            .innerJoin(classesTable, eq(studentDailyAttendanceTable.classId, classesTable.id))
            .where(and(...conds))
            .orderBy(desc(studentDailyAttendanceTable.date))
            .limit(limit);
    } else if (dataset === "fees") {
        allowedCols = ["invoiceNo", "studentName", "totalAmount", "paidAmount", "balanceAmount", "status"];
        const conds = [eq(invoicesTable.instituteId, targetInstituteId)];
        if (status) conds.push(eq(invoicesTable.status, status as any));
        rawRows = await db
            .select({
                invoiceNo: invoicesTable.invoiceNo,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                totalAmount: invoicesTable.totalAmount,
                paidAmount: invoicesTable.paidAmount,
                balanceAmount: invoicesTable.balanceAmount,
                status: invoicesTable.status
            })
            .from(invoicesTable)
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .where(and(...conds))
            .orderBy(desc(invoicesTable.id))
            .limit(limit);
    } else if (dataset === "library") {
        allowedCols = ["bookTitle", "borrowerType", "issueDate", "dueDate", "status", "fineAmount"];
        const conds = [eq(libraryIssuesTable.instituteId, targetInstituteId)];
        if (status) conds.push(eq(libraryIssuesTable.status, status as any));
        rawRows = await db
            .select({
                bookTitle: libraryBooksTable.title,
                borrowerType: libraryIssuesTable.borrowerType,
                issueDate: libraryIssuesTable.issueDate,
                dueDate: libraryIssuesTable.dueDate,
                status: libraryIssuesTable.status,
                fineAmount: libraryIssuesTable.fineAmount
            })
            .from(libraryIssuesTable)
            .innerJoin(libraryBooksTable, eq(libraryIssuesTable.bookId, libraryBooksTable.id))
            .where(and(...conds))
            .orderBy(desc(libraryIssuesTable.id))
            .limit(limit);
    } else if (dataset === "transport") {
        allowedCols = ["studentName", "routeCode", "routeName", "assignedDate"];
        rawRows = await db
            .select({
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                routeCode: transportRoutesTable.routeCode,
                routeName: transportRoutesTable.routeName,
                assignedDate: studentTransportTable.assignedDate
            })
            .from(studentTransportTable)
            .innerJoin(studentsTable, eq(studentTransportTable.studentId, studentsTable.id))
            .innerJoin(transportRoutesTable, eq(studentTransportTable.routeId, transportRoutesTable.id))
            .where(eq(studentTransportTable.instituteId, targetInstituteId))
            .limit(limit);
    } else if (dataset === "visitors") {
        allowedCols = ["visitorName", "phone", "purpose", "hostName", "checkInAt", "status"];
        const conds = [eq(visitorLogsTable.instituteId, targetInstituteId)];
        if (status) conds.push(eq(visitorLogsTable.status, status as any));
        rawRows = await db
            .select({
                visitorName: visitorLogsTable.visitorName,
                phone: visitorLogsTable.phone,
                purpose: visitorLogsTable.purpose,
                hostName: visitorLogsTable.hostName,
                checkInAt: visitorLogsTable.checkInAt,
                status: visitorLogsTable.status
            })
            .from(visitorLogsTable)
            .where(and(...conds))
            .orderBy(desc(visitorLogsTable.checkInAt))
            .limit(limit);
    }

    const selectedCols = (columns as string[]).filter((c) => allowedCols.includes(c));
    if (selectedCols.length === 0) {
        throw new ApiError(400, "No valid columns selected for this dataset");
    }

    if (format === "csv") {
        const csv = buildCsv(
            selectedCols,
            rawRows.map((r) => selectedCols.map((c) => r[c] ?? ""))
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="custom-${dataset}-${todayISO()}.csv"`
        );
        return res.status(200).send(csv);
    }

    const projected = rawRows.map((r) => {
        const obj: Record<string, unknown> = {};
        for (const c of selectedCols) obj[c] = r[c] ?? null;
        return obj;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Generated custom report",
        data: { columns: selectedCols, rows: projected, totalPreview: projected.length }
    });
};
