import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    instituteProfileTable,
    payrollRunsTable,
    payslipsTable,
    salaryStructuresTable,
    staffTable,
    usersTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

function roundMoney(v: number): number {
    return Math.round((v + Number.EPSILON) * 100) / 100;
}

function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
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

function computeTotals(row: {
    basicSalary: number;
    hra: number;
    da: number;
    otherAllowances: number;
    pfDeduction: number;
    taxDeduction: number;
    otherDeductions: number;
}) {
    const grossSalary = roundMoney(row.basicSalary + row.hra + row.da + row.otherAllowances);
    const totalDeductions = roundMoney(row.pfDeduction + row.taxDeduction + row.otherDeductions);
    const netSalary = roundMoney(Math.max(0, grossSalary - totalDeductions));
    return { grossSalary, totalDeductions, netSalary };
}

// GET /api/v1/payroll/structures
export const listSalaryStructures = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const { page, limit, offset } = parsePaginationParams(q, {
        defaultLimit: 15,
        maxLimit: 100,
        allowAll: true
    });

    const conditions = [
        eq(staffTable.instituteId, targetInstituteId),
        eq(usersTable.isActive, true)
    ];

    const staffPattern = buildSafeIlikePattern(q.search);
    if (staffPattern) {
        conditions.push(
            or(
                ilike(staffTable.firstName, staffPattern),
                ilike(staffTable.lastName, staffPattern),
                ilike(staffTable.employeeCode, staffPattern),
                ilike(staffTable.designation, staffPattern),
                ilike(staffTable.department, staffPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(staffTable)
            .innerJoin(usersTable, eq(staffTable.userId, usersTable.id))
            .where(whereClause),
        db
            .select({
                staffId: staffTable.id,
                employeeCode: staffTable.employeeCode,
                firstName: staffTable.firstName,
                lastName: staffTable.lastName,
                designation: staffTable.designation,
                department: staffTable.department,
                defaultBasicSalary: staffTable.salaryBasic,
                structureId: salaryStructuresTable.id,
                basicSalary: salaryStructuresTable.basicSalary,
                hra: salaryStructuresTable.hra,
                da: salaryStructuresTable.da,
                otherAllowances: salaryStructuresTable.otherAllowances,
                pfDeduction: salaryStructuresTable.pfDeduction,
                taxDeduction: salaryStructuresTable.taxDeduction,
                otherDeductions: salaryStructuresTable.otherDeductions,
                effectiveFrom: salaryStructuresTable.effectiveFrom
            })
            .from(staffTable)
            .innerJoin(usersTable, eq(staffTable.userId, usersTable.id))
            .leftJoin(salaryStructuresTable, eq(salaryStructuresTable.staffId, staffTable.id))
            .where(whereClause)
            .orderBy(asc(staffTable.firstName), asc(staffTable.lastName), asc(staffTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    const data = rows.map((r) => {
        const basicSalary = Number(r.basicSalary ?? r.defaultBasicSalary ?? 0);
        const hra = Number(r.hra ?? 0);
        const da = Number(r.da ?? 0);
        const otherAllowances = Number(r.otherAllowances ?? 0);
        const pfDeduction = Number(r.pfDeduction ?? 0);
        const taxDeduction = Number(r.taxDeduction ?? 0);
        const otherDeductions = Number(r.otherDeductions ?? 0);
        const totals = computeTotals({
            basicSalary,
            hra,
            da,
            otherAllowances,
            pfDeduction,
            taxDeduction,
            otherDeductions
        });
        return {
            staffId: r.staffId,
            employeeCode: r.employeeCode,
            staffName: `${r.firstName} ${r.lastName}`,
            designation: r.designation,
            department: r.department,
            hasCustomStructure: Boolean(r.structureId),
            basicSalary,
            hra,
            da,
            otherAllowances,
            pfDeduction,
            taxDeduction,
            otherDeductions,
            effectiveFrom: r.effectiveFrom,
            ...totals
        };
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched salary structures successfully",
        data,
        pagination: buildPaginationMeta(total, page, limit)
    });
};

// PUT /api/v1/payroll/structures/:staffId
export const upsertSalaryStructure = async (req: Request, res: Response) => {
    const staffId = Number(req.params.staffId);
    const {
        instituteId,
        basicSalary,
        hra = 0,
        da = 0,
        otherAllowances = 0,
        pfDeduction = 0,
        taxDeduction = 0,
        otherDeductions = 0,
        effectiveFrom
    } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveScope(req, instituteId);

    const [staff] = await db
        .select({ id: staffTable.id, instituteId: staffTable.instituteId })
        .from(staffTable)
        .where(and(eq(staffTable.id, staffId), eq(staffTable.instituteId, targetInstituteId)))
        .limit(1);

    if (!staff) throw new ApiError(404, "Staff member not found in this institute");

    const values = {
        instituteId: targetInstituteId,
        staffId,
        basicSalary: roundMoney(Number(basicSalary)).toFixed(2),
        hra: roundMoney(Number(hra)).toFixed(2),
        da: roundMoney(Number(da)).toFixed(2),
        otherAllowances: roundMoney(Number(otherAllowances)).toFixed(2),
        pfDeduction: roundMoney(Number(pfDeduction)).toFixed(2),
        taxDeduction: roundMoney(Number(taxDeduction)).toFixed(2),
        otherDeductions: roundMoney(Number(otherDeductions)).toFixed(2),
        effectiveFrom: effectiveFrom || null,
        updatedBy: loggedInUserId || null
    };

    const [saved] = await db
        .insert(salaryStructuresTable)
        .values(values)
        .onConflictDoUpdate({
            target: salaryStructuresTable.staffId,
            set: { ...values, updatedAt: new Date() }
        })
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Salary structure saved successfully",
        data: saved
    });
};

// GET /api/v1/payroll/runs
export const listPayrollRuns = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });
    const conditions = [eq(payrollRunsTable.instituteId, targetInstituteId)];
    const runPattern = buildSafeIlikePattern(q.search);
    if (runPattern) {
        conditions.push(
            or(
                ilike(payrollRunsTable.month, runPattern),
                ilike(payrollRunsTable.notes, runPattern)
            )!
        );
    }
    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(payrollRunsTable)
            .where(whereClause),
        db
            .select({
                id: payrollRunsTable.id,
                month: payrollRunsTable.month,
                totalGross: payrollRunsTable.totalGross,
                totalDeductions: payrollRunsTable.totalDeductions,
                totalNet: payrollRunsTable.totalNet,
                staffCount: payrollRunsTable.staffCount,
                status: payrollRunsTable.status,
                notes: payrollRunsTable.notes,
                processedAt: payrollRunsTable.processedAt,
                paidCount: sql<number>`count(${payslipsTable.id}) filter (where ${payslipsTable.status} = 'PAID')::int`
            })
            .from(payrollRunsTable)
            .leftJoin(payslipsTable, eq(payslipsTable.payrollRunId, payrollRunsTable.id))
            .where(whereClause)
            .groupBy(payrollRunsTable.id)
            .orderBy(desc(payrollRunsTable.month))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched payroll runs successfully",
        data: rows,
        pagination: buildPaginationMeta(total, page, limit)
    });
};

// GET /api/v1/payroll/runs/:id
export const getPayrollRunDetails = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [run] = await db
        .select()
        .from(payrollRunsTable)
        .where(eq(payrollRunsTable.id, id))
        .limit(1);

    if (!run) throw new ApiError(404, "Payroll run not found");
    if (!isSuperAdmin && run.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view payroll from another institute");
    }

    const payslips = await db
        .select({
            id: payslipsTable.id,
            payslipNo: payslipsTable.payslipNo,
            staffId: payslipsTable.staffId,
            employeeCode: staffTable.employeeCode,
            staffName: sql<string>`concat(${staffTable.firstName}, ' ', ${staffTable.lastName})`,
            designation: staffTable.designation,
            department: staffTable.department,
            basicSalary: payslipsTable.basicSalary,
            hra: payslipsTable.hra,
            da: payslipsTable.da,
            otherAllowances: payslipsTable.otherAllowances,
            grossSalary: payslipsTable.grossSalary,
            pfDeduction: payslipsTable.pfDeduction,
            taxDeduction: payslipsTable.taxDeduction,
            otherDeductions: payslipsTable.otherDeductions,
            totalDeductions: payslipsTable.totalDeductions,
            netSalary: payslipsTable.netSalary,
            status: payslipsTable.status,
            paymentMode: payslipsTable.paymentMode,
            paymentReference: payslipsTable.paymentReference,
            paidAt: payslipsTable.paidAt,
            remarks: payslipsTable.remarks
        })
        .from(payslipsTable)
        .innerJoin(staffTable, eq(payslipsTable.staffId, staffTable.id))
        .where(eq(payslipsTable.payrollRunId, id))
        .orderBy(asc(staffTable.firstName), asc(staffTable.lastName));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched payroll run details successfully",
        data: { run, payslips }
    });
};

// POST /api/v1/payroll/runs/generate
export const generatePayrollRun = async (req: Request, res: Response) => {
    const { instituteId, month, notes } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveScope(req, instituteId);

    const [existing] = await db
        .select({ id: payrollRunsTable.id })
        .from(payrollRunsTable)
        .where(
            and(
                eq(payrollRunsTable.instituteId, targetInstituteId),
                eq(payrollRunsTable.month, month)
            )
        )
        .limit(1);

    if (existing) {
        throw new ApiError(409, `A payroll run for ${month} already exists`);
    }

    const staffRows = await db
        .select({
            staffId: staffTable.id,
            defaultBasic: staffTable.salaryBasic,
            basicSalary: salaryStructuresTable.basicSalary,
            hra: salaryStructuresTable.hra,
            da: salaryStructuresTable.da,
            otherAllowances: salaryStructuresTable.otherAllowances,
            pfDeduction: salaryStructuresTable.pfDeduction,
            taxDeduction: salaryStructuresTable.taxDeduction,
            otherDeductions: salaryStructuresTable.otherDeductions
        })
        .from(staffTable)
        .innerJoin(usersTable, eq(staffTable.userId, usersTable.id))
        .leftJoin(salaryStructuresTable, eq(salaryStructuresTable.staffId, staffTable.id))
        .where(and(eq(staffTable.instituteId, targetInstituteId), eq(usersTable.isActive, true)));

    if (staffRows.length === 0) {
        throw new ApiError(400, "No active staff members found to generate payroll");
    }

    const compactMonth = month.replace("-", "");

    const created = await db.transaction(async (tx) => {
        let sumGross = 0;
        let sumDed = 0;
        let sumNet = 0;

        const prepared = staffRows.map((s, idx) => {
            const basicSalary = Number(s.basicSalary ?? s.defaultBasic ?? 0);
            const hra = Number(s.hra ?? 0);
            const da = Number(s.da ?? 0);
            const otherAllowances = Number(s.otherAllowances ?? 0);
            const pfDeduction = Number(s.pfDeduction ?? 0);
            const taxDeduction = Number(s.taxDeduction ?? 0);
            const otherDeductions = Number(s.otherDeductions ?? 0);
            const totals = computeTotals({
                basicSalary,
                hra,
                da,
                otherAllowances,
                pfDeduction,
                taxDeduction,
                otherDeductions
            });
            sumGross = roundMoney(sumGross + totals.grossSalary);
            sumDed = roundMoney(sumDed + totals.totalDeductions);
            sumNet = roundMoney(sumNet + totals.netSalary);
            return {
                staffId: s.staffId,
                payslipNo: `PAY-${targetInstituteId}-${compactMonth}-${String(idx + 1).padStart(4, "0")}`,
                basicSalary: basicSalary.toFixed(2),
                hra: hra.toFixed(2),
                da: da.toFixed(2),
                otherAllowances: otherAllowances.toFixed(2),
                grossSalary: totals.grossSalary.toFixed(2),
                pfDeduction: pfDeduction.toFixed(2),
                taxDeduction: taxDeduction.toFixed(2),
                otherDeductions: otherDeductions.toFixed(2),
                totalDeductions: totals.totalDeductions.toFixed(2),
                netSalary: totals.netSalary.toFixed(2)
            };
        });

        const [run] = await tx
            .insert(payrollRunsTable)
            .values({
                instituteId: targetInstituteId,
                month,
                totalGross: sumGross.toFixed(2),
                totalDeductions: sumDed.toFixed(2),
                totalNet: sumNet.toFixed(2),
                staffCount: prepared.length,
                status: "PROCESSED",
                notes: notes || null,
                processedBy: loggedInUserId || null
            })
            .returning();

        await tx.insert(payslipsTable).values(
            prepared.map((p) => ({
                ...p,
                instituteId: targetInstituteId,
                payrollRunId: run!.id,
                status: "PENDING" as const
            }))
        );

        return run;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: `Generated payroll for ${month} (${staffRows.length} staff)`,
        data: created
    });
};

// PATCH /api/v1/payroll/payslips/:id
export const updatePayslip = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(payslipsTable)
            .where(eq(payslipsTable.id, id))
            .limit(1);

        if (!existing) throw new ApiError(404, "Payslip not found");
        if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot edit payslips from another institute");
        }
        if (existing.status === "PAID") {
            throw new ApiError(403, "Paid payslips are locked and cannot be edited");
        }

        const merged = {
            basicSalary: Number(req.body.basicSalary ?? existing.basicSalary),
            hra: Number(req.body.hra ?? existing.hra),
            da: Number(req.body.da ?? existing.da),
            otherAllowances: Number(req.body.otherAllowances ?? existing.otherAllowances),
            pfDeduction: Number(req.body.pfDeduction ?? existing.pfDeduction),
            taxDeduction: Number(req.body.taxDeduction ?? existing.taxDeduction),
            otherDeductions: Number(req.body.otherDeductions ?? existing.otherDeductions)
        };
        const totals = computeTotals(merged);

        const [row] = await tx
            .update(payslipsTable)
            .set({
                basicSalary: merged.basicSalary.toFixed(2),
                hra: merged.hra.toFixed(2),
                da: merged.da.toFixed(2),
                otherAllowances: merged.otherAllowances.toFixed(2),
                grossSalary: totals.grossSalary.toFixed(2),
                pfDeduction: merged.pfDeduction.toFixed(2),
                taxDeduction: merged.taxDeduction.toFixed(2),
                otherDeductions: merged.otherDeductions.toFixed(2),
                totalDeductions: totals.totalDeductions.toFixed(2),
                netSalary: totals.netSalary.toFixed(2),
                remarks: req.body.remarks !== undefined ? req.body.remarks || null : existing.remarks,
                updatedAt: new Date()
            })
            .where(eq(payslipsTable.id, id))
            .returning();

        // Re-aggregate parent run totals
        const [agg] = await tx
            .select({
                totalGross: sql<string>`coalesce(sum(${payslipsTable.grossSalary}), 0)`,
                totalDeductions: sql<string>`coalesce(sum(${payslipsTable.totalDeductions}), 0)`,
                totalNet: sql<string>`coalesce(sum(${payslipsTable.netSalary}), 0)`
            })
            .from(payslipsTable)
            .where(eq(payslipsTable.payrollRunId, existing.payrollRunId));

        await tx
            .update(payrollRunsTable)
            .set({
                totalGross: roundMoney(Number(agg?.totalGross || 0)).toFixed(2),
                totalDeductions: roundMoney(Number(agg?.totalDeductions || 0)).toFixed(2),
                totalNet: roundMoney(Number(agg?.totalNet || 0)).toFixed(2),
                updatedAt: new Date()
            })
            .where(eq(payrollRunsTable.id, existing.payrollRunId));

        return row;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Payslip updated successfully",
        data: updated
    });
};

// PATCH /api/v1/payroll/payslips/:id/pay
export const markPayslipPaid = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { paymentMode = "BANK_TRANSFER", paymentReference, remarks } = req.body;
    const { targetInstituteId, loggedInUserId, isSuperAdmin } = await resolveScope(req);

    const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(payslipsTable)
            .where(eq(payslipsTable.id, id))
            .limit(1);

        if (!existing) throw new ApiError(404, "Payslip not found");
        if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot update payslips from another institute");
        }
        if (existing.status === "PAID") {
            throw new ApiError(400, "Payslip is already marked as paid");
        }

        const [row] = await tx
            .update(payslipsTable)
            .set({
                status: "PAID",
                paymentMode,
                paymentReference: paymentReference || null,
                remarks: remarks !== undefined ? remarks || null : existing.remarks,
                paidAt: new Date(),
                paidBy: loggedInUserId || null,
                updatedAt: new Date()
            })
            .where(eq(payslipsTable.id, id))
            .returning();

        const [counts] = await tx
            .select({
                pending: sql<number>`count(*) filter (where ${payslipsTable.status} <> 'PAID')::int`
            })
            .from(payslipsTable)
            .where(eq(payslipsTable.payrollRunId, existing.payrollRunId));

        if (Number(counts?.pending || 0) === 0) {
            await tx
                .update(payrollRunsTable)
                .set({ status: "PAID", updatedAt: new Date() })
                .where(eq(payrollRunsTable.id, existing.payrollRunId));
        }

        return row;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Payslip marked as paid",
        data: updated
    });
};

// PATCH /api/v1/payroll/runs/:id/pay-all
export const markRunAllPaid = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { paymentMode = "BANK_TRANSFER", paymentReference } = req.body;
    const { targetInstituteId, loggedInUserId, isSuperAdmin } = await resolveScope(req);

    await db.transaction(async (tx) => {
        const [run] = await tx
            .select()
            .from(payrollRunsTable)
            .where(eq(payrollRunsTable.id, id))
            .limit(1);

        if (!run) throw new ApiError(404, "Payroll run not found");
        if (!isSuperAdmin && run.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot update payroll from another institute");
        }

        await tx
            .update(payslipsTable)
            .set({
                status: "PAID",
                paymentMode,
                paymentReference: paymentReference || null,
                paidAt: new Date(),
                paidBy: loggedInUserId || null,
                updatedAt: new Date()
            })
            .where(and(eq(payslipsTable.payrollRunId, id), eq(payslipsTable.status, "PENDING")));

        await tx
            .update(payrollRunsTable)
            .set({ status: "PAID", updatedAt: new Date() })
            .where(eq(payrollRunsTable.id, id));
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "All pending payslips marked as paid"
    });
};

// GET /api/v1/payroll/payslips/:id
export const getPayslip = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [row] = await db
        .select({
            id: payslipsTable.id,
            payslipNo: payslipsTable.payslipNo,
            instituteId: payslipsTable.instituteId,
            month: payrollRunsTable.month,
            basicSalary: payslipsTable.basicSalary,
            hra: payslipsTable.hra,
            da: payslipsTable.da,
            otherAllowances: payslipsTable.otherAllowances,
            grossSalary: payslipsTable.grossSalary,
            pfDeduction: payslipsTable.pfDeduction,
            taxDeduction: payslipsTable.taxDeduction,
            otherDeductions: payslipsTable.otherDeductions,
            totalDeductions: payslipsTable.totalDeductions,
            netSalary: payslipsTable.netSalary,
            status: payslipsTable.status,
            paymentMode: payslipsTable.paymentMode,
            paymentReference: payslipsTable.paymentReference,
            paidAt: payslipsTable.paidAt,
            remarks: payslipsTable.remarks,
            employeeCode: staffTable.employeeCode,
            staffName: sql<string>`concat(${staffTable.firstName}, ' ', ${staffTable.lastName})`,
            designation: staffTable.designation,
            department: staffTable.department,
            joiningDate: staffTable.joiningDate,
            bankDetails: staffTable.bankDetails,
            schoolName: instituteProfileTable.schoolName,
            schoolAddress: instituteProfileTable.address
        })
        .from(payslipsTable)
        .innerJoin(payrollRunsTable, eq(payslipsTable.payrollRunId, payrollRunsTable.id))
        .innerJoin(staffTable, eq(payslipsTable.staffId, staffTable.id))
        .innerJoin(
            instituteProfileTable,
            eq(payslipsTable.instituteId, instituteProfileTable.id)
        )
        .where(eq(payslipsTable.id, id))
        .limit(1);

    if (!row) throw new ApiError(404, "Payslip not found");
    if (!isSuperAdmin && row.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view payslips from another institute");
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched payslip successfully",
        data: row
    });
};

// GET /api/v1/payroll/runs/:id/export
export const exportPayrollCsv = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [run] = await db
        .select()
        .from(payrollRunsTable)
        .where(eq(payrollRunsTable.id, id))
        .limit(1);

    if (!run) throw new ApiError(404, "Payroll run not found");
    if (!isSuperAdmin && run.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const slips = await db
        .select({
            payslipNo: payslipsTable.payslipNo,
            employeeCode: staffTable.employeeCode,
            staffName: sql<string>`concat(${staffTable.firstName}, ' ', ${staffTable.lastName})`,
            designation: staffTable.designation,
            basicSalary: payslipsTable.basicSalary,
            hra: payslipsTable.hra,
            da: payslipsTable.da,
            otherAllowances: payslipsTable.otherAllowances,
            grossSalary: payslipsTable.grossSalary,
            totalDeductions: payslipsTable.totalDeductions,
            netSalary: payslipsTable.netSalary,
            status: payslipsTable.status,
            paymentMode: payslipsTable.paymentMode,
            paymentReference: payslipsTable.paymentReference
        })
        .from(payslipsTable)
        .innerJoin(staffTable, eq(payslipsTable.staffId, staffTable.id))
        .where(eq(payslipsTable.payrollRunId, id))
        .orderBy(asc(staffTable.firstName));

    const headers = [
        "Payslip No",
        "Employee Code",
        "Name",
        "Designation",
        "Basic",
        "HRA",
        "DA",
        "Other Allowances",
        "Gross",
        "Deductions",
        "Net Pay",
        "Status",
        "Payment Mode",
        "Reference"
    ];

    const lines = [
        headers.map(csvCell).join(","),
        ...slips.map((s) =>
            [
                s.payslipNo,
                s.employeeCode,
                s.staffName,
                s.designation,
                s.basicSalary,
                s.hra,
                s.da,
                s.otherAllowances,
                s.grossSalary,
                s.totalDeductions,
                s.netSalary,
                s.status,
                s.paymentMode,
                s.paymentReference
            ]
                .map(csvCell)
                .join(",")
        )
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="payroll-${run.month}.csv"`);
    return res.status(200).send(lines.join("\n"));
};
