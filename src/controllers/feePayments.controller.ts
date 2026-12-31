import type { Request, Response } from "express";
import crypto from "crypto";
import { and, asc, desc, eq, gt, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    classesTable,
    feeHeadsTable,
    feeInstallmentsTable,
    feeStructuresTable,
    instituteProfileTable,
    invoiceLineItemsTable,
    invoicesTable,
    parentsTable,
    sectionsTable,
    studentFeeAssignmentsTable,
    studentsTable,
    transactionsTable,
    usersTable
} from "../models";
import {
    calculateLateFine,
    generateReceiptNumber,
    roundMoney
} from "../helpers/generateInvoiceNumber";
import { resolveFinanceScope } from "./finance.controller";
import { ApiError } from "../utils/ApiError";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
}

function decorateInvoiceWithFine<
    T extends {
        status: string;
        balanceAmount: string;
        lateFine: string | null;
        dueDate?: string | Date | null;
        lateFeeStartDate?: string | Date | null;
        finePerDay?: string | null;
        maxFine?: string | null;
    }
>(inv: T) {
    const balance = roundMoney(Number(inv.balanceAmount || 0));
    const existingFine = roundMoney(Number(inv.lateFine || 0));
    const isCollectible =
        inv.status !== "PAID" && inv.status !== "CANCELLED" && balance > 0;

    if (!isCollectible) {
        return {
            ...inv,
            overdueDays: 0,
            ratePerDay: roundMoney(Number(inv.finePerDay ?? 50)),
            suggestedLateFine: existingFine,
            additionalSuggestedFine: 0
        };
    }

    const { overdueDays, suggestedFine, ratePerDay } = calculateLateFine({
        dueDate: inv.dueDate,
        lateFeeStartDate: inv.lateFeeStartDate,
        finePerDay: inv.finePerDay,
        maxFine: inv.maxFine
    });

    const totalSuggested = Math.max(existingFine, suggestedFine);
    const additionalSuggestedFine = roundMoney(Math.max(0, totalSuggested - existingFine));

    return {
        ...inv,
        overdueDays,
        ratePerDay,
        suggestedLateFine: totalSuggested,
        additionalSuggestedFine
    };
}

// GET /api/v1/finance/student/:studentId/fees
const getStudentFeesOverview = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId, roles, loggedInUserId, isSuperAdmin } =
        await resolveFinanceScope(req, q.instituteId);

    const [student] = await db
        .select({
            id: studentsTable.id,
            userId: studentsTable.userId,
            instituteId: studentsTable.instituteId,
            admissionNo: studentsTable.admissionNo,
            rollNo: studentsTable.rollNo,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            status: studentsTable.status,
            currentClassId: studentsTable.currentClassId,
            className: classesTable.className,
            currentSectionId: studentsTable.currentSectionId,
            sectionName: sectionsTable.name,
            email: usersTable.email,
            phone: usersTable.phone,
            fatherName: parentsTable.fatherName,
            primaryPhone: parentsTable.primaryPhone
        })
        .from(studentsTable)
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .leftJoin(usersTable, eq(studentsTable.userId, usersTable.id))
        .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
        .where(
            and(
                eq(studentsTable.id, studentId),
                ...(isSuperAdmin && q.instituteId ? [eq(studentsTable.instituteId, targetInstituteId)] : !isSuperAdmin ? [eq(studentsTable.instituteId, targetInstituteId)] : [])
            )
        )
        .limit(1);

    if (!student) {
        throw new ApiError(404, "Student not found");
    }

    // Students may only view their own fee overview
    if (roles.includes("STUDENT") && !isSuperAdmin && student.userId !== loggedInUserId) {
        throw new ApiError(403, "Forbidden: You can only view your own fee records");
    }

    const scopeInstituteId = student.instituteId;

    const [assignments, rawInvoices, transactions] = await Promise.all([
        db
            .select({
                id: studentFeeAssignmentsTable.id,
                feeStructureId: studentFeeAssignmentsTable.feeStructureId,
                feeHeadId: feeHeadsTable.id,
                feeName: feeHeadsTable.feeName,
                feeType: feeHeadsTable.feeType,
                academicYearId: feeStructuresTable.academicYearId,
                academicYearName: academicYearsTable.name,
                frequency: feeStructuresTable.frequency,
                baseAmount: feeStructuresTable.amount,
                discountPercentage: studentFeeAssignmentsTable.discountPercentage,
                discountReason: studentFeeAssignmentsTable.discountReason,
                isWaived: studentFeeAssignmentsTable.isWaived,
                waivedReason: studentFeeAssignmentsTable.waivedReason,
                effectiveAmount: studentFeeAssignmentsTable.effectiveAmount,
                assignedAt: studentFeeAssignmentsTable.assignedAt
            })
            .from(studentFeeAssignmentsTable)
            .innerJoin(
                feeStructuresTable,
                eq(studentFeeAssignmentsTable.feeStructureId, feeStructuresTable.id)
            )
            .innerJoin(feeHeadsTable, eq(feeStructuresTable.feeHeadId, feeHeadsTable.id))
            .innerJoin(
                academicYearsTable,
                eq(feeStructuresTable.academicYearId, academicYearsTable.id)
            )
            .where(
                and(
                    eq(studentFeeAssignmentsTable.studentId, studentId),
                    eq(studentFeeAssignmentsTable.instituteId, scopeInstituteId)
                )
            )
            .orderBy(desc(feeStructuresTable.academicYearId), asc(feeHeadsTable.feeName)),

        db
            .select({
                id: invoicesTable.id,
                invoiceNo: invoicesTable.invoiceNo,
                studentId: invoicesTable.studentId,
                installmentId: invoicesTable.installmentId,
                installmentName: feeInstallmentsTable.installmentName,
                installmentNumber: feeInstallmentsTable.installmentNumber,
                dueDate: feeInstallmentsTable.dueDate,
                lateFeeStartDate: feeInstallmentsTable.lateFeeStartDate,
                finePerDay: feeInstallmentsTable.finePerDay,
                maxFine: feeInstallmentsTable.maxFine,
                academicYearId: invoicesTable.academicYearId,
                academicYearName: academicYearsTable.name,
                totalAmount: invoicesTable.totalAmount,
                paidAmount: invoicesTable.paidAmount,
                balanceAmount: invoicesTable.balanceAmount,
                lateFine: invoicesTable.lateFine,
                status: invoicesTable.status,
                generatedAt: invoicesTable.generatedAt,
                paidAt: invoicesTable.paidAt,
                notes: invoicesTable.notes
            })
            .from(invoicesTable)
            .innerJoin(
                feeInstallmentsTable,
                eq(invoicesTable.installmentId, feeInstallmentsTable.id)
            )
            .innerJoin(
                academicYearsTable,
                eq(invoicesTable.academicYearId, academicYearsTable.id)
            )
            .where(
                and(
                    eq(invoicesTable.studentId, studentId),
                    eq(invoicesTable.instituteId, scopeInstituteId)
                )
            )
            .orderBy(desc(invoicesTable.generatedAt)),

        db
            .select({
                id: transactionsTable.id,
                transactionId: transactionsTable.transactionId,
                receiptNo: transactionsTable.receiptNo,
                invoiceId: transactionsTable.invoiceId,
                invoiceNo: invoicesTable.invoiceNo,
                amount: transactionsTable.amount,
                paymentMode: transactionsTable.paymentMode,
                paymentDetails: transactionsTable.paymentDetails,
                transactionDate: transactionsTable.transactionDate,
                status: transactionsTable.status,
                notes: transactionsTable.notes,
                collectedByName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`
            })
            .from(transactionsTable)
            .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
            .leftJoin(usersTable, eq(transactionsTable.collectedBy, usersTable.id))
            .where(
                and(
                    eq(invoicesTable.studentId, studentId),
                    eq(invoicesTable.instituteId, scopeInstituteId)
                )
            )
            .orderBy(desc(transactionsTable.transactionDate))
    ]);

    const invoices = rawInvoices.map(decorateInvoiceWithFine);

    const activeInvoices = invoices.filter((inv) => inv.status !== "CANCELLED");
    const totalBilled = roundMoney(
        activeInvoices.reduce(
            (sum, inv) => sum + Number(inv.totalAmount || 0) + Number(inv.lateFine || 0),
            0
        )
    );
    const totalPaid = roundMoney(
        activeInvoices.reduce((sum, inv) => sum + Number(inv.paidAmount || 0), 0)
    );
    const totalBalance = roundMoney(
        activeInvoices.reduce((sum, inv) => sum + Number(inv.balanceAmount || 0), 0)
    );
    const totalAdditionalSuggestedFine = roundMoney(
        activeInvoices.reduce((sum, inv) => sum + inv.additionalSuggestedFine, 0)
    );

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched student fees overview successfully",
        data: {
            student,
            summary: {
                totalBilled,
                totalPaid,
                totalBalance,
                totalAdditionalSuggestedFine,
                invoiceCount: activeInvoices.length,
                isCleared: activeInvoices.length > 0 && totalBalance === 0
            },
            assignments,
            invoices,
            transactions
        }
    });
};

// GET /api/v1/finance/invoices
const listInvoices = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);

    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });

    const filters = [eq(invoicesTable.instituteId, targetInstituteId)];

    if (q.studentId) {
        filters.push(eq(invoicesTable.studentId, Number(q.studentId)));
    }
    if (q.classId) {
        filters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }
    if (q.academicYearId) {
        filters.push(eq(invoicesTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.status && q.status !== "ALL") {
        if (q.status === "OVERDUE") {
            filters.push(
                and(
                    inArray(invoicesTable.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
                    gt(invoicesTable.balanceAmount, "0"),
                    sql`${feeInstallmentsTable.dueDate} < CURRENT_DATE`
                )!
            );
        } else {
            filters.push(eq(invoicesTable.status, q.status));
        }
    }
    const invoiceSearchPattern = buildSafeIlikePattern(q.search);
    if (invoiceSearchPattern) {
        filters.push(
            or(
                ilike(invoicesTable.invoiceNo, invoiceSearchPattern),
                ilike(studentsTable.firstName, invoiceSearchPattern),
                ilike(studentsTable.lastName, invoiceSearchPattern),
                ilike(feeInstallmentsTable.installmentName, invoiceSearchPattern)
            )!
        );
    }

    const whereClause = and(...filters);

    const [rows, [countRow]] = await Promise.all([
        db
            .select({
                id: invoicesTable.id,
                invoiceNo: invoicesTable.invoiceNo,
                studentId: invoicesTable.studentId,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                admissionNo: studentsTable.admissionNo,
                className: classesTable.className,
                sectionName: sectionsTable.name,
                installmentId: invoicesTable.installmentId,
                installmentName: feeInstallmentsTable.installmentName,
                dueDate: feeInstallmentsTable.dueDate,
                lateFeeStartDate: feeInstallmentsTable.lateFeeStartDate,
                finePerDay: feeInstallmentsTable.finePerDay,
                maxFine: feeInstallmentsTable.maxFine,
                academicYearId: invoicesTable.academicYearId,
                academicYearName: academicYearsTable.name,
                totalAmount: invoicesTable.totalAmount,
                paidAmount: invoicesTable.paidAmount,
                balanceAmount: invoicesTable.balanceAmount,
                lateFine: invoicesTable.lateFine,
                status: invoicesTable.status,
                generatedAt: invoicesTable.generatedAt,
                paidAt: invoicesTable.paidAt
            })
            .from(invoicesTable)
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .innerJoin(
                feeInstallmentsTable,
                eq(invoicesTable.installmentId, feeInstallmentsTable.id)
            )
            .innerJoin(
                academicYearsTable,
                eq(invoicesTable.academicYearId, academicYearsTable.id)
            )
            .where(whereClause)
            .orderBy(desc(invoicesTable.generatedAt))
            .limit(limit)
            .offset(offset),

        db
            .select({ count: sql<number>`count(*)::int` })
            .from(invoicesTable)
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .innerJoin(
                feeInstallmentsTable,
                eq(invoicesTable.installmentId, feeInstallmentsTable.id)
            )
            .where(whereClause)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched invoices successfully",
        data: rows.map(decorateInvoiceWithFine),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

// GET /api/v1/finance/invoices/:id
const getInvoiceById = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveFinanceScope(req);

    const [invoice] = await db
        .select({
            id: invoicesTable.id,
            invoiceNo: invoicesTable.invoiceNo,
            instituteId: invoicesTable.instituteId,
            studentId: invoicesTable.studentId,
            studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
            admissionNo: studentsTable.admissionNo,
            rollNo: studentsTable.rollNo,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            installmentId: invoicesTable.installmentId,
            installmentName: feeInstallmentsTable.installmentName,
            dueDate: feeInstallmentsTable.dueDate,
            lateFeeStartDate: feeInstallmentsTable.lateFeeStartDate,
            finePerDay: feeInstallmentsTable.finePerDay,
            maxFine: feeInstallmentsTable.maxFine,
            academicYearId: invoicesTable.academicYearId,
            academicYearName: academicYearsTable.name,
            totalAmount: invoicesTable.totalAmount,
            paidAmount: invoicesTable.paidAmount,
            balanceAmount: invoicesTable.balanceAmount,
            lateFine: invoicesTable.lateFine,
            status: invoicesTable.status,
            generatedAt: invoicesTable.generatedAt,
            paidAt: invoicesTable.paidAt,
            notes: invoicesTable.notes
        })
        .from(invoicesTable)
        .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .innerJoin(
            feeInstallmentsTable,
            eq(invoicesTable.installmentId, feeInstallmentsTable.id)
        )
        .innerJoin(
            academicYearsTable,
            eq(invoicesTable.academicYearId, academicYearsTable.id)
        )
        .where(eq(invoicesTable.id, id))
        .limit(1);

    if (!invoice) {
        throw new ApiError(404, "Invoice not found");
    }

    if (!isSuperAdmin && invoice.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view invoices from another institute");
    }

    const [lineItems, transactions] = await Promise.all([
        db
            .select({
                id: invoiceLineItemsTable.id,
                feeHeadId: invoiceLineItemsTable.feeHeadId,
                feeName: feeHeadsTable.feeName,
                description: invoiceLineItemsTable.description,
                amount: invoiceLineItemsTable.amount,
                taxPercentage: invoiceLineItemsTable.taxPercentage,
                taxAmount: invoiceLineItemsTable.taxAmount,
                totalAmount: invoiceLineItemsTable.totalAmount
            })
            .from(invoiceLineItemsTable)
            .leftJoin(feeHeadsTable, eq(invoiceLineItemsTable.feeHeadId, feeHeadsTable.id))
            .where(eq(invoiceLineItemsTable.invoiceId, invoice.id)),

        db
            .select({
                id: transactionsTable.id,
                transactionId: transactionsTable.transactionId,
                receiptNo: transactionsTable.receiptNo,
                amount: transactionsTable.amount,
                paymentMode: transactionsTable.paymentMode,
                paymentDetails: transactionsTable.paymentDetails,
                transactionDate: transactionsTable.transactionDate,
                status: transactionsTable.status,
                notes: transactionsTable.notes,
                collectedByName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`
            })
            .from(transactionsTable)
            .leftJoin(usersTable, eq(transactionsTable.collectedBy, usersTable.id))
            .where(eq(transactionsTable.invoiceId, invoice.id))
            .orderBy(desc(transactionsTable.transactionDate))
    ]);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched invoice details successfully",
        data: {
            invoice: decorateInvoiceWithFine(invoice),
            lineItems,
            transactions
        }
    });
};

// POST /api/v1/finance/collect
const collectFeePayment = async (req: Request, res: Response) => {
    const {
        invoiceId,
        amount,
        paymentMode,
        lateFine,
        paymentDetails,
        notes,
        instituteId
    } = req.body;
    const { targetInstituteId, loggedInUserId, isSuperAdmin } =
        await resolveFinanceScope(req, instituteId);

    const paymentAmount = roundMoney(Number(amount));
    if (paymentAmount <= 0) {
        throw new ApiError(400, "Payment amount must be greater than 0");
    }

    const result = await db.transaction(async (tx) => {
        const [invoice] = await tx
            .select({
                id: invoicesTable.id,
                invoiceNo: invoicesTable.invoiceNo,
                instituteId: invoicesTable.instituteId,
                studentId: invoicesTable.studentId,
                totalAmount: invoicesTable.totalAmount,
                paidAmount: invoicesTable.paidAmount,
                balanceAmount: invoicesTable.balanceAmount,
                lateFine: invoicesTable.lateFine,
                status: invoicesTable.status,
                paidAt: invoicesTable.paidAt,
                dueDate: feeInstallmentsTable.dueDate,
                lateFeeStartDate: feeInstallmentsTable.lateFeeStartDate,
                finePerDay: feeInstallmentsTable.finePerDay,
                maxFine: feeInstallmentsTable.maxFine
            })
            .from(invoicesTable)
            .innerJoin(
                feeInstallmentsTable,
                eq(invoicesTable.installmentId, feeInstallmentsTable.id)
            )
            .where(eq(invoicesTable.id, invoiceId))
            .limit(1);

        if (!invoice) {
            throw new ApiError(404, "Invoice not found");
        }

        if (!isSuperAdmin && invoice.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot collect payment for another institute");
        }

        if (invoice.status === "CANCELLED") {
            throw new ApiError(400, "Cannot collect payment on a cancelled invoice");
        }

        if (invoice.status === "PAID") {
            throw new ApiError(400, "This invoice is already fully paid");
        }

        const existingFine = roundMoney(Number(invoice.lateFine || 0));
        const currentPaid = roundMoney(Number(invoice.paidAmount || 0));
        const totalBase = roundMoney(Number(invoice.totalAmount || 0));

        // Accountant explicit override (including 0 to waive) takes priority over auto fine
        let targetFine: number;
        if (lateFine !== undefined && lateFine !== null && lateFine !== "") {
            targetFine = Math.max(0, roundMoney(Number(lateFine)));
        } else {
            const auto = calculateLateFine({
                dueDate: invoice.dueDate,
                lateFeeStartDate: invoice.lateFeeStartDate,
                finePerDay: invoice.finePerDay,
                maxFine: invoice.maxFine
            });
            targetFine = Math.max(existingFine, auto.suggestedFine);
        }

        const totalPayableWithFine = roundMoney(totalBase + targetFine);
        const remainingBeforePay = roundMoney(Math.max(0, totalPayableWithFine - currentPaid));

        if (remainingBeforePay <= 0) {
            throw new ApiError(400, "No balance remains on this invoice");
        }

        if (paymentAmount > remainingBeforePay) {
            throw new ApiError(
                400,
                `Payment amount (₹${paymentAmount.toFixed(2)}) exceeds the remaining balance (₹${remainingBeforePay.toFixed(2)})`
            );
        }

        const newPaidAmount = roundMoney(currentPaid + paymentAmount);
        const newBalanceAmount = roundMoney(Math.max(0, totalPayableWithFine - newPaidAmount));
        const newStatus = newBalanceAmount === 0 ? "PAID" : "PARTIAL";

        const receiptNo = await generateReceiptNumber(invoice.instituteId, tx);
        const transactionId = `TXN-${invoice.instituteId}-${Date.now()}-${crypto
            .randomBytes(3)
            .toString("hex")
            .toUpperCase()}`;

        const [txRow] = await tx
            .insert(transactionsTable)
            .values({
                transactionId,
                invoiceId: invoice.id,
                amount: paymentAmount.toFixed(2),
                paymentMode,
                paymentDetails: paymentDetails || null,
                collectedBy: loggedInUserId || null,
                receiptNo,
                notes: notes || null,
                status: "SUCCESS"
            })
            .returning();

        const [updatedInvoice] = await tx
            .update(invoicesTable)
            .set({
                paidAmount: newPaidAmount.toFixed(2),
                balanceAmount: newBalanceAmount.toFixed(2),
                lateFine: targetFine.toFixed(2),
                status: newStatus,
                paidAt: newBalanceAmount === 0 ? new Date() : invoice.paidAt,
                updatedAt: new Date()
            })
            .where(eq(invoicesTable.id, invoice.id))
            .returning();

        return { transaction: txRow, invoice: updatedInvoice };
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message:
            result.invoice?.status === "PAID"
                ? "Full payment collected — invoice cleared"
                : `Partial payment collected — remaining balance ₹${result.invoice?.balanceAmount}`,
        data: result
    });
};

// GET /api/v1/finance/receipt/:receiptNo
const getReceipt = async (req: Request, res: Response) => {
    const receiptNo = String(req.params.receiptNo).trim();
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId, roles, loggedInUserId, isSuperAdmin } =
        await resolveFinanceScope(req, q.instituteId);

    const [txRecord] = await db
        .select({
            id: transactionsTable.id,
            transactionId: transactionsTable.transactionId,
            receiptNo: transactionsTable.receiptNo,
            amount: transactionsTable.amount,
            paymentMode: transactionsTable.paymentMode,
            paymentDetails: transactionsTable.paymentDetails,
            transactionDate: transactionsTable.transactionDate,
            status: transactionsTable.status,
            notes: transactionsTable.notes,
            collectedByName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`,
            invoiceId: invoicesTable.id,
            invoiceNo: invoicesTable.invoiceNo,
            instituteId: invoicesTable.instituteId,
            totalAmount: invoicesTable.totalAmount,
            paidAmount: invoicesTable.paidAmount,
            balanceAmount: invoicesTable.balanceAmount,
            lateFine: invoicesTable.lateFine,
            invoiceStatus: invoicesTable.status,
            installmentName: feeInstallmentsTable.installmentName,
            academicYearName: academicYearsTable.name,
            studentId: studentsTable.id,
            studentUserId: studentsTable.userId,
            studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
            admissionNo: studentsTable.admissionNo,
            rollNo: studentsTable.rollNo,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            fatherName: parentsTable.fatherName,
            primaryPhone: parentsTable.primaryPhone,
            schoolName: instituteProfileTable.schoolName,
            schoolAddress: instituteProfileTable.address,
            schoolLogo: instituteProfileTable.logoUrl,
            schoolContactInfo: instituteProfileTable.contactInfo
        })
        .from(transactionsTable)
        .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
        .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
        .innerJoin(
            instituteProfileTable,
            eq(invoicesTable.instituteId, instituteProfileTable.id)
        )
        .innerJoin(
            feeInstallmentsTable,
            eq(invoicesTable.installmentId, feeInstallmentsTable.id)
        )
        .innerJoin(
            academicYearsTable,
            eq(invoicesTable.academicYearId, academicYearsTable.id)
        )
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
        .leftJoin(usersTable, eq(transactionsTable.collectedBy, usersTable.id))
        .where(eq(transactionsTable.receiptNo, receiptNo))
        .limit(1);

    if (!txRecord) {
        throw new ApiError(404, "Receipt not found");
    }

    if (!isSuperAdmin && txRecord.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view receipts from another institute");
    }

    if (roles.includes("STUDENT") && !isSuperAdmin && txRecord.studentUserId !== loggedInUserId) {
        throw new ApiError(403, "Forbidden: You can only view your own fee receipts");
    }

    const lineItems = await db
        .select({
            id: invoiceLineItemsTable.id,
            description: invoiceLineItemsTable.description,
            amount: invoiceLineItemsTable.amount,
            taxPercentage: invoiceLineItemsTable.taxPercentage,
            taxAmount: invoiceLineItemsTable.taxAmount,
            totalAmount: invoiceLineItemsTable.totalAmount
        })
        .from(invoiceLineItemsTable)
        .where(eq(invoiceLineItemsTable.invoiceId, txRecord.invoiceId));

    const contactInfo = txRecord.schoolContactInfo as Record<string, any> | null;

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched receipt successfully",
        data: {
            receiptNo: txRecord.receiptNo,
            transactionId: txRecord.transactionId,
            transactionDate: txRecord.transactionDate,
            amount: txRecord.amount,
            paymentMode: txRecord.paymentMode,
            paymentDetails: txRecord.paymentDetails,
            status: txRecord.status,
            notes: txRecord.notes,
            collectedByName: txRecord.collectedByName || "System",
            school: {
                name: txRecord.schoolName,
                address: txRecord.schoolAddress,
                logoUrl: txRecord.schoolLogo,
                phone: contactInfo?.phone || contactInfo?.primaryPhone || null,
                email: contactInfo?.email || null
            },
            student: {
                id: txRecord.studentId,
                name: txRecord.studentName,
                admissionNo: txRecord.admissionNo,
                rollNo: txRecord.rollNo,
                className: txRecord.className,
                sectionName: txRecord.sectionName,
                fatherName: txRecord.fatherName,
                primaryPhone: txRecord.primaryPhone
            },
            invoice: {
                id: txRecord.invoiceId,
                invoiceNo: txRecord.invoiceNo,
                installmentName: txRecord.installmentName,
                academicYearName: txRecord.academicYearName,
                totalAmount: txRecord.totalAmount,
                lateFine: txRecord.lateFine,
                paidAmount: txRecord.paidAmount,
                balanceAmount: txRecord.balanceAmount,
                status: txRecord.invoiceStatus
            },
            lineItems
        }
    });
};

// POST /api/v1/finance/waiver
const applyWaiver = async (req: Request, res: Response) => {
    const { invoiceId, assignmentId, amount, waiveFull = false, reason, instituteId } = req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveFinanceScope(req, instituteId);

    const data = await db.transaction(async (tx) => {
        if (assignmentId) {
            const [assignment] = await tx
                .select()
                .from(studentFeeAssignmentsTable)
                .where(eq(studentFeeAssignmentsTable.id, assignmentId))
                .limit(1);

            if (!assignment) {
                throw new ApiError(404, "Student fee assignment not found");
            }
            if (!isSuperAdmin && assignment.instituteId !== targetInstituteId) {
                throw new ApiError(403, "Forbidden: Cannot waive fees for another institute");
            }

            const [updated] = await tx
                .update(studentFeeAssignmentsTable)
                .set({
                    isWaived: true,
                    waivedReason: reason,
                    effectiveAmount: "0.00",
                    updatedAt: new Date()
                })
                .where(eq(studentFeeAssignmentsTable.id, assignmentId))
                .returning();

            return { type: "assignment", record: updated };
        }

        const [invoice] = await tx
            .select()
            .from(invoicesTable)
            .where(eq(invoicesTable.id, invoiceId))
            .limit(1);

        if (!invoice) {
            throw new ApiError(404, "Invoice not found");
        }
        if (!isSuperAdmin && invoice.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot waive invoices for another institute");
        }
        if (invoice.status === "CANCELLED") {
            throw new ApiError(400, "Cannot apply waiver to a cancelled invoice");
        }
        if (invoice.status === "PAID") {
            throw new ApiError(400, "Cannot apply waiver to an already paid invoice");
        }

        const currentBalance = roundMoney(Number(invoice.balanceAmount || 0));
        const currentPaid = roundMoney(Number(invoice.paidAmount || 0));
        const currentTotal = roundMoney(Number(invoice.totalAmount || 0));
        const currentFine = roundMoney(Number(invoice.lateFine || 0));

        const waiverAmount = waiveFull ? currentBalance : roundMoney(Number(amount || 0));

        if (waiverAmount <= 0 || waiverAmount > currentBalance) {
            throw new ApiError(
                400,
                `Waiver amount must be between ₹0.01 and ₹${currentBalance.toFixed(2)}`
            );
        }

        // Waive late fine portion first, then principal total
        const fineWaived = Math.min(currentFine, waiverAmount);
        const principalWaived = roundMoney(waiverAmount - fineWaived);
        const newFine = roundMoney(currentFine - fineWaived);
        const newTotal = roundMoney(Math.max(currentPaid, currentTotal - principalWaived));
        const newBalance = roundMoney(Math.max(0, currentBalance - waiverAmount));

        let newStatus: typeof invoicesTable.$inferSelect.status = invoice.status;
        let newPaidAt = invoice.paidAt;
        if (newBalance === 0) {
            if (currentPaid === 0) {
                newStatus = "CANCELLED";
            } else {
                newStatus = "PAID";
                newPaidAt = new Date();
            }
        }

        const waiverNote = `[Waiver ₹${waiverAmount.toFixed(2)}: ${reason}]`;
        const combinedNotes = invoice.notes ? `${invoice.notes}\n${waiverNote}` : waiverNote;

        const [updated] = await tx
            .update(invoicesTable)
            .set({
                totalAmount: newTotal.toFixed(2),
                lateFine: newFine.toFixed(2),
                balanceAmount: newBalance.toFixed(2),
                status: newStatus,
                paidAt: newPaidAt,
                notes: combinedNotes,
                updatedAt: new Date()
            })
            .where(eq(invoicesTable.id, invoice.id))
            .returning();

        return { type: "invoice", waiverAmount, record: updated };
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fee waiver applied successfully",
        data
    });
};

// POST /api/v1/finance/refund
const refundTransaction = async (req: Request, res: Response) => {
    const { transactionId, reason, instituteId } = req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveFinanceScope(req, instituteId);

    const data = await db.transaction(async (tx) => {
        const [txRow] = await tx
            .select()
            .from(transactionsTable)
            .where(eq(transactionsTable.id, transactionId))
            .limit(1);

        if (!txRow) {
            throw new ApiError(404, "Transaction not found");
        }

        if (txRow.status !== "SUCCESS") {
            throw new ApiError(400, `Cannot refund transaction with status ${txRow.status}`);
        }

        const [invoice] = await tx
            .select()
            .from(invoicesTable)
            .where(eq(invoicesTable.id, txRow.invoiceId))
            .limit(1);

        if (!invoice) {
            throw new ApiError(404, "Associated invoice not found");
        }

        if (!isSuperAdmin && invoice.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot refund transactions for another institute");
        }

        const refundAmount = roundMoney(Number(txRow.amount || 0));
        const currentPaid = roundMoney(Number(invoice.paidAmount || 0));
        const totalWithFine = roundMoney(
            Number(invoice.totalAmount || 0) + Number(invoice.lateFine || 0)
        );
        const newPaid = roundMoney(Math.max(0, currentPaid - refundAmount));
        const newBalance = roundMoney(Math.max(0, totalWithFine - newPaid));
        const newStatus = newPaid === 0 ? "UNPAID" : "PARTIAL";

        const refundNote = `[Refund ₹${refundAmount.toFixed(2)}: ${reason}]`;

        const [updatedTx] = await tx
            .update(transactionsTable)
            .set({
                status: "REFUNDED",
                notes: txRow.notes ? `${txRow.notes}\n${refundNote}` : refundNote
            })
            .where(eq(transactionsTable.id, txRow.id))
            .returning();

        const [updatedInvoice] = await tx
            .update(invoicesTable)
            .set({
                paidAmount: newPaid.toFixed(2),
                balanceAmount: newBalance.toFixed(2),
                status: newStatus,
                paidAt: null,
                notes: invoice.notes ? `${invoice.notes}\n${refundNote}` : refundNote,
                updatedAt: new Date()
            })
            .where(eq(invoicesTable.id, invoice.id))
            .returning();

        return { transaction: updatedTx, invoice: updatedInvoice };
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Payment refunded and invoice balance updated",
        data
    });
};

// GET /api/v1/finance/defaulters
const getDefaulters = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);

    const filters = [
        eq(invoicesTable.instituteId, targetInstituteId),
        inArray(invoicesTable.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
        gt(invoicesTable.balanceAmount, "0")
    ];

    if (q.classId) {
        filters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }
    if (q.academicYearId) {
        filters.push(eq(invoicesTable.academicYearId, Number(q.academicYearId)));
    }
    const defaulterPattern = buildSafeIlikePattern(q.search);
    if (defaulterPattern) {
        filters.push(
            or(
                ilike(studentsTable.firstName, defaulterPattern),
                ilike(studentsTable.lastName, defaulterPattern),
                ilike(parentsTable.fatherName, defaulterPattern),
                ilike(parentsTable.primaryPhone, defaulterPattern),
                ilike(invoicesTable.invoiceNo, defaulterPattern)
            )!
        );
    }

    const rows = await db
        .select({
            invoiceId: invoicesTable.id,
            invoiceNo: invoicesTable.invoiceNo,
            studentId: studentsTable.id,
            studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
            admissionNo: studentsTable.admissionNo,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            fatherName: parentsTable.fatherName,
            primaryPhone: parentsTable.primaryPhone,
            balanceAmount: invoicesTable.balanceAmount,
            lateFine: invoicesTable.lateFine,
            dueDate: feeInstallmentsTable.dueDate,
            lateFeeStartDate: feeInstallmentsTable.lateFeeStartDate,
            finePerDay: feeInstallmentsTable.finePerDay,
            maxFine: feeInstallmentsTable.maxFine,
            status: invoicesTable.status
        })
        .from(invoicesTable)
        .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
        .innerJoin(
            feeInstallmentsTable,
            eq(invoicesTable.installmentId, feeInstallmentsTable.id)
        )
        .where(and(...filters));

    const map = new Map<
        number,
        {
            studentId: number;
            studentName: string;
            admissionNo: number | null;
            className: string | null;
            sectionName: string | null;
            fatherName: string | null;
            primaryPhone: string | null;
            invoiceCount: number;
            totalDue: number;
            suggestedFine: number;
            oldestDueDate: string | null;
            overdueDays: number;
        }
    >();

    for (const row of rows) {
        const decorated = decorateInvoiceWithFine(row);
        const existing = map.get(row.studentId);
        const balance = roundMoney(Number(row.balanceAmount || 0));
        const dueStr = row.dueDate ? String(row.dueDate) : null;

        if (!existing) {
            map.set(row.studentId, {
                studentId: row.studentId,
                studentName: row.studentName,
                admissionNo: row.admissionNo,
                className: row.className,
                sectionName: row.sectionName,
                fatherName: row.fatherName,
                primaryPhone: row.primaryPhone,
                invoiceCount: 1,
                totalDue: balance,
                suggestedFine: decorated.additionalSuggestedFine,
                oldestDueDate: dueStr,
                overdueDays: decorated.overdueDays
            });
        } else {
            existing.invoiceCount += 1;
            existing.totalDue = roundMoney(existing.totalDue + balance);
            existing.suggestedFine = roundMoney(
                existing.suggestedFine + decorated.additionalSuggestedFine
            );
            if (dueStr && (!existing.oldestDueDate || dueStr < existing.oldestDueDate)) {
                existing.oldestDueDate = dueStr;
            }
            if (decorated.overdueDays > existing.overdueDays) {
                existing.overdueDays = decorated.overdueDays;
            }
        }
    }

    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });
    const minOverdueDays = q.minOverdueDays !== undefined ? Number(q.minOverdueDays) : 0;

    const allFiltered = Array.from(map.values())
        .filter((d) => d.overdueDays >= minOverdueDays)
        .sort((a, b) => b.totalDue - a.totalDue);

    const summary = {
        totalDefaulters: allFiltered.length,
        totalOverdueAmount: roundMoney(allFiltered.reduce((sum, d) => sum + d.totalDue, 0)),
        totalSuggestedFines: roundMoney(allFiltered.reduce((sum, d) => sum + d.suggestedFine, 0))
    };

    const pagedDefaulters = allFiltered.slice(offset, offset + limit);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched fee defaulters successfully",
        data: pagedDefaulters,
        summary,
        pagination: buildPaginationMeta(allFiltered.length, page, limit)
    });
};

async function computeFinanceReportData(
    targetInstituteId: number,
    q: Record<string, any>
) {
    const invFilters = [
        eq(invoicesTable.instituteId, targetInstituteId),
        sql`${invoicesTable.status} <> 'CANCELLED'`
    ];
    if (q.academicYearId) {
        invFilters.push(eq(invoicesTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.classId) {
        invFilters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }

    const txFilters = [eq(invoicesTable.instituteId, targetInstituteId)];
    if (q.academicYearId) {
        txFilters.push(eq(invoicesTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.classId) {
        txFilters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }
    if (q.fromDate) {
        txFilters.push(gte(transactionsTable.transactionDate, new Date(q.fromDate)));
    }
    if (q.toDate) {
        const end = new Date(q.toDate);
        end.setHours(23, 59, 59, 999);
        txFilters.push(lte(transactionsTable.transactionDate, end));
    }

    const [
        [invoiceTotals],
        [refundTotalRow],
        monthlyRows,
        paymentModeRows,
        classRows,
        feeHeadRows
    ] = await Promise.all([
        db
            .select({
                totalBilled: sql<string>`coalesce(sum(${invoicesTable.totalAmount} + coalesce(${invoicesTable.lateFine}, 0)), 0)`,
                totalCollected: sql<string>`coalesce(sum(${invoicesTable.paidAmount}), 0)`,
                totalPending: sql<string>`coalesce(sum(${invoicesTable.balanceAmount}), 0)`,
                invoiceCount: sql<number>`count(*)::int`
            })
            .from(invoicesTable)
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .where(and(...invFilters)),

        db
            .select({
                totalRefunded: sql<string>`coalesce(sum(${transactionsTable.amount}), 0)`
            })
            .from(transactionsTable)
            .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .where(and(...txFilters, eq(transactionsTable.status, "REFUNDED"))),

        db
            .select({
                month: sql<string>`to_char(${transactionsTable.transactionDate}, 'YYYY-MM')`,
                label: sql<string>`to_char(${transactionsTable.transactionDate}, 'Mon YY')`,
                amount: sql<string>`coalesce(sum(${transactionsTable.amount}), 0)`,
                count: sql<number>`count(*)::int`
            })
            .from(transactionsTable)
            .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .where(and(...txFilters, eq(transactionsTable.status, "SUCCESS")))
            .groupBy(
                sql`to_char(${transactionsTable.transactionDate}, 'YYYY-MM')`,
                sql`to_char(${transactionsTable.transactionDate}, 'Mon YY')`
            )
            .orderBy(sql`to_char(${transactionsTable.transactionDate}, 'YYYY-MM') ASC`),

        db
            .select({
                paymentMode: transactionsTable.paymentMode,
                amount: sql<string>`coalesce(sum(${transactionsTable.amount}), 0)`,
                count: sql<number>`count(*)::int`
            })
            .from(transactionsTable)
            .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .where(and(...txFilters, eq(transactionsTable.status, "SUCCESS")))
            .groupBy(transactionsTable.paymentMode)
            .orderBy(sql`coalesce(sum(${transactionsTable.amount}), 0) DESC`),

        db
            .select({
                classId: classesTable.id,
                className: classesTable.className,
                billed: sql<string>`coalesce(sum(${invoicesTable.totalAmount} + coalesce(${invoicesTable.lateFine}, 0)), 0)`,
                collected: sql<string>`coalesce(sum(${invoicesTable.paidAmount}), 0)`,
                pending: sql<string>`coalesce(sum(${invoicesTable.balanceAmount}), 0)`
            })
            .from(invoicesTable)
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .innerJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .where(and(...invFilters))
            .groupBy(classesTable.id, classesTable.className)
            .orderBy(asc(classesTable.className)),

        db
            .select({
                feeHeadId: feeHeadsTable.id,
                feeName: feeHeadsTable.feeName,
                feeType: feeHeadsTable.feeType,
                billed: sql<string>`coalesce(sum(${invoiceLineItemsTable.totalAmount}), 0)`
            })
            .from(invoiceLineItemsTable)
            .innerJoin(invoicesTable, eq(invoiceLineItemsTable.invoiceId, invoicesTable.id))
            .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
            .innerJoin(feeHeadsTable, eq(invoiceLineItemsTable.feeHeadId, feeHeadsTable.id))
            .where(and(...invFilters))
            .groupBy(feeHeadsTable.id, feeHeadsTable.feeName, feeHeadsTable.feeType)
            .orderBy(sql`coalesce(sum(${invoiceLineItemsTable.totalAmount}), 0) DESC`)
    ]);

    const totalBilled = roundMoney(Number(invoiceTotals?.totalBilled || 0));
    const totalCollected = roundMoney(Number(invoiceTotals?.totalCollected || 0));
    const totalPending = roundMoney(Number(invoiceTotals?.totalPending || 0));
    const totalRefunded = roundMoney(Number(refundTotalRow?.totalRefunded || 0));
    const collectionRatePct =
        totalBilled > 0 ? roundMoney((totalCollected / totalBilled) * 100) : 0;

    return {
        summary: {
            totalBilled,
            totalCollected,
            totalPending,
            totalRefunded,
            invoiceCount: Number(invoiceTotals?.invoiceCount || 0),
            collectionRatePct
        },
        monthlyCollection: monthlyRows.map((r) => ({
            month: r.month,
            label: r.label,
            amount: roundMoney(Number(r.amount || 0)),
            count: Number(r.count || 0)
        })),
        byPaymentMode: paymentModeRows.map((r) => ({
            paymentMode: r.paymentMode,
            amount: roundMoney(Number(r.amount || 0)),
            count: Number(r.count || 0)
        })),
        byClass: classRows.map((r) => ({
            classId: r.classId,
            className: r.className,
            billed: roundMoney(Number(r.billed || 0)),
            collected: roundMoney(Number(r.collected || 0)),
            pending: roundMoney(Number(r.pending || 0))
        })),
        byFeeHead: feeHeadRows.map((r) => ({
            feeHeadId: r.feeHeadId,
            feeName: r.feeName,
            feeType: r.feeType,
            billed: roundMoney(Number(r.billed || 0))
        }))
    };
}

// GET /api/v1/finance/reports
const getFinanceReports = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);
    const data = await computeFinanceReportData(targetInstituteId, q);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched finance reports successfully",
        data
    });
};

// GET /api/v1/finance/reports/export
const exportFinanceReportCsv = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);

    const filters = [eq(invoicesTable.instituteId, targetInstituteId)];
    if (q.academicYearId) {
        filters.push(eq(invoicesTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.classId) {
        filters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }

    const rows = await db
        .select({
            invoiceNo: invoicesTable.invoiceNo,
            studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
            admissionNo: studentsTable.admissionNo,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            installmentName: feeInstallmentsTable.installmentName,
            dueDate: feeInstallmentsTable.dueDate,
            totalAmount: invoicesTable.totalAmount,
            lateFine: invoicesTable.lateFine,
            paidAmount: invoicesTable.paidAmount,
            balanceAmount: invoicesTable.balanceAmount,
            status: invoicesTable.status,
            generatedAt: invoicesTable.generatedAt
        })
        .from(invoicesTable)
        .innerJoin(studentsTable, eq(invoicesTable.studentId, studentsTable.id))
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .innerJoin(
            feeInstallmentsTable,
            eq(invoicesTable.installmentId, feeInstallmentsTable.id)
        )
        .where(and(...filters))
        .orderBy(desc(invoicesTable.generatedAt));

    const headers = [
        "Invoice No",
        "Student Name",
        "Admission No",
        "Class",
        "Section",
        "Installment",
        "Due Date",
        "Base Amount",
        "Late Fine",
        "Paid Amount",
        "Balance Amount",
        "Status",
        "Generated At"
    ];

    const lines = [
        headers.map(csvCell).join(","),
        ...rows.map((r) =>
            [
                r.invoiceNo,
                r.studentName,
                r.admissionNo,
                r.className,
                r.sectionName,
                r.installmentName,
                r.dueDate,
                r.totalAmount,
                r.lateFine,
                r.paidAmount,
                r.balanceAmount,
                r.status,
                r.generatedAt ? new Date(r.generatedAt).toISOString().split("T")[0] : ""
            ]
                .map(csvCell)
                .join(",")
        )
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
        "Content-Disposition",
        `attachment; filename="finance-report-${new Date().toISOString().split("T")[0]}.csv"`
    );
    return res.status(200).send(lines.join("\n"));
};

export {
    getStudentFeesOverview,
    listInvoices,
    getInvoiceById,
    collectFeePayment,
    getReceipt,
    applyWaiver,
    refundTransaction,
    getDefaulters,
    getFinanceReports,
    exportFinanceReportCsv
};
