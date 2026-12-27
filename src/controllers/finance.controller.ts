import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    classesTable,
    feeHeadsTable,
    feeInstallmentsTable,
    feeStructuresTable,
    invoiceLineItemsTable,
    invoicesTable,
    studentFeeAssignmentsTable,
    studentsTable
} from "../models";
import {
    DEFAULT_LATE_FINE_PER_DAY,
    generateInvoiceNumber,
    roundMoney
} from "../helpers/generateInvoiceNumber";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";

export async function resolveFinanceScope(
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

type DbExecutor = Pick<typeof db, "select" | "insert">;

interface InvoiceGenerationResult {
    invoice: {
        id: number;
        invoiceNo: string;
        studentId: number;
        studentName: string;
        admissionNo: number | null;
        installmentId: number;
        installment: string;
        totalAmount: string;
        paidAmount: string;
        balanceAmount: string;
        status: string;
        generatedAt: Date;
    };
    lineItems: Array<{
        id?: number;
        feeHeadId: number;
        feeHeadName: string;
        description: string;
        amount: string;
        taxPercentage: string;
        taxAmount: string;
        totalAmount: string;
        frequency: string;
    }>;
    summary: {
        subtotal: string;
        totalTax: string;
        grandTotal: string;
    };
}

async function generateInvoiceForStudentInTx(
    tx: DbExecutor,
    {
        targetInstituteId,
        studentId,
        installmentId,
        generatedBy
    }: {
        targetInstituteId: number;
        studentId: number;
        installmentId: number;
        generatedBy?: string;
    }
): Promise<InvoiceGenerationResult> {
    const [existingStudent] = await tx
        .select({
            id: studentsTable.id,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            admissionNo: studentsTable.admissionNo,
            instituteId: studentsTable.instituteId,
            currentClassId: studentsTable.currentClassId,
            status: studentsTable.status
        })
        .from(studentsTable)
        .where(
            and(
                eq(studentsTable.id, studentId),
                eq(studentsTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (!existingStudent) {
        throw new ApiError(404, "Student not found in this institute");
    }

    if (existingStudent.status !== "ACTIVE") {
        throw new ApiError(400, "Invoices can only be generated for active students");
    }

    const [installment] = await tx
        .select()
        .from(feeInstallmentsTable)
        .where(
            and(
                eq(feeInstallmentsTable.id, installmentId),
                eq(feeInstallmentsTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (!installment) {
        throw new ApiError(404, "Fee installment not found in this institute");
    }

    const [existingInvoice] = await tx
        .select({
            id: invoicesTable.id,
            invoiceNo: invoicesTable.invoiceNo
        })
        .from(invoicesTable)
        .where(
            and(
                eq(invoicesTable.studentId, studentId),
                eq(invoicesTable.installmentId, installmentId),
                eq(invoicesTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (existingInvoice) {
        throw new ApiError(
            409,
            `Invoice ${existingInvoice.invoiceNo} already exists for this student and installment`
        );
    }

    const feeAssignments = await tx
        .select({
            assignmentId: studentFeeAssignmentsTable.id,
            effectiveAmount: studentFeeAssignmentsTable.effectiveAmount,
            isWaived: studentFeeAssignmentsTable.isWaived,
            feeStructureId: feeStructuresTable.id,
            frequency: feeStructuresTable.frequency,
            amount: feeStructuresTable.amount,
            feeHeadId: feeHeadsTable.id,
            feeHeadName: feeHeadsTable.feeName,
            taxPercentage: feeHeadsTable.taxPercentage,
            feeType: feeHeadsTable.feeType
        })
        .from(studentFeeAssignmentsTable)
        .innerJoin(
            feeStructuresTable,
            eq(studentFeeAssignmentsTable.feeStructureId, feeStructuresTable.id)
        )
        .innerJoin(feeHeadsTable, eq(feeStructuresTable.feeHeadId, feeHeadsTable.id))
        .where(
            and(
                eq(studentFeeAssignmentsTable.studentId, studentId),
                eq(studentFeeAssignmentsTable.instituteId, targetInstituteId),
                eq(feeStructuresTable.academicYearId, installment.academicYearId)
            )
        );

    if (feeAssignments.length === 0) {
        throw new ApiError(
            404,
            "No fee assignments found for this student in the selected academic year"
        );
    }

    const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(feeInstallmentsTable)
        .where(
            and(
                eq(feeInstallmentsTable.academicYearId, installment.academicYearId),
                eq(feeInstallmentsTable.instituteId, targetInstituteId)
            )
        );

    const installmentCount = Math.max(1, Number(countRow?.count || 1));

    const lineItems = feeAssignments
        .map((assignment) => {
            const effectiveAmount = roundMoney(Number(assignment.effectiveAmount || 0));
            let amountForInstallment = 0;

            if (!assignment.isWaived) {
                switch (assignment.frequency) {
                    case "ANNUALLY":
                        amountForInstallment = effectiveAmount / installmentCount;
                        break;
                    case "QUARTERLY":
                        amountForInstallment = effectiveAmount;
                        break;
                    case "MONTHLY":
                        amountForInstallment = effectiveAmount;
                        break;
                    case "HALF_YEARLY":
                        amountForInstallment =
                            installment.installmentNumber <= 2 ? effectiveAmount / 2 : 0;
                        break;
                    case "ONE_TIME":
                        amountForInstallment =
                            installment.installmentNumber === 1 ? effectiveAmount : 0;
                        break;
                    default:
                        amountForInstallment = effectiveAmount / installmentCount;
                }
            }

            const roundedAmount = roundMoney(amountForInstallment);
            const taxPercentage = roundMoney(Number(assignment.taxPercentage || 0));
            const taxAmount = roundMoney((roundedAmount * taxPercentage) / 100);
            const totalAmount = roundMoney(roundedAmount + taxAmount);

            return {
                feeHeadId: assignment.feeHeadId,
                feeHeadName: assignment.feeHeadName,
                description: `${assignment.feeHeadName} - ${installment.installmentName}`,
                amount: roundedAmount.toFixed(2),
                taxPercentage: taxPercentage.toFixed(2),
                taxAmount: taxAmount.toFixed(2),
                totalAmount: totalAmount.toFixed(2),
                frequency: assignment.frequency
            };
        })
        .filter((item) => Number(item.totalAmount) > 0);

    if (lineItems.length === 0) {
        throw new ApiError(400, "No fees applicable for this installment");
    }

    const subtotal = roundMoney(lineItems.reduce((sum, item) => sum + Number(item.amount), 0));
    const totalTax = roundMoney(
        lineItems.reduce((sum, item) => sum + Number(item.taxAmount), 0)
    );
    const grandTotal = roundMoney(
        lineItems.reduce((sum, item) => sum + Number(item.totalAmount), 0)
    );

    const invoiceNo = await generateInvoiceNumber(targetInstituteId, tx);

    const [newInvoice] = await tx
        .insert(invoicesTable)
        .values({
            invoiceNo,
            instituteId: targetInstituteId,
            studentId,
            installmentId,
            academicYearId: installment.academicYearId,
            totalAmount: grandTotal.toFixed(2),
            paidAmount: "0.00",
            balanceAmount: grandTotal.toFixed(2),
            lateFine: "0.00",
            status: "UNPAID",
            generatedBy: generatedBy || null,
            notes: `Generated for ${installment.installmentName}`
        })
        .returning();

    if (!newInvoice) {
        throw new ApiError(500, "Failed to create invoice");
    }

    const createdLineItems = await tx
        .insert(invoiceLineItemsTable)
        .values(
            lineItems.map((item) => ({
                invoiceId: newInvoice.id,
                feeHeadId: item.feeHeadId,
                description: item.description,
                amount: item.amount,
                taxPercentage: item.taxPercentage,
                taxAmount: item.taxAmount,
                totalAmount: item.totalAmount
            }))
        )
        .returning();

    return {
        invoice: {
            id: newInvoice.id,
            invoiceNo: newInvoice.invoiceNo,
            studentId: existingStudent.id,
            studentName: `${existingStudent.firstName} ${existingStudent.lastName}`,
            admissionNo: existingStudent.admissionNo,
            installmentId: installment.id,
            installment: installment.installmentName,
            totalAmount: newInvoice.totalAmount,
            paidAmount: newInvoice.paidAmount,
            balanceAmount: newInvoice.balanceAmount,
            status: newInvoice.status,
            generatedAt: newInvoice.generatedAt
        },
        lineItems: lineItems.map((item, idx) => ({
            ...item,
            id: createdLineItems[idx]?.id
        })),
        summary: {
            subtotal: subtotal.toFixed(2),
            totalTax: totalTax.toFixed(2),
            grandTotal: grandTotal.toFixed(2)
        }
    };
}

// POST /api/v1/finance/createFeeHead
const createFeeHead = async (req: Request, res: Response) => {
    const {
        feeName,
        feeType,
        description,
        ledgerName,
        taxPercentage = 0,
        isRefundable = false,
        instituteId
    } = req.body;
    const { targetInstituteId } = await resolveFinanceScope(req, instituteId);

    const [existingFeeHead] = await db
        .select({ id: feeHeadsTable.id })
        .from(feeHeadsTable)
        .where(
            and(
                ilike(feeHeadsTable.feeName, feeName),
                eq(feeHeadsTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (existingFeeHead) {
        throw new ApiError(409, "This fee head already exists for this institute");
    }

    const [newFeeHead] = await db
        .insert(feeHeadsTable)
        .values({
            instituteId: targetInstituteId,
            feeName,
            feeType,
            description: description || null,
            ledgerName: ledgerName || null,
            taxPercentage: roundMoney(Number(taxPercentage)).toFixed(2),
            isRefundable: Boolean(isRefundable)
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "New fee head added successfully",
        data: newFeeHead
    });
};

// GET /api/v1/finance/feeHeads
const getFeeHeads = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);

    const feeHeads = await db
        .select()
        .from(feeHeadsTable)
        .where(eq(feeHeadsTable.instituteId, targetInstituteId))
        .orderBy(asc(feeHeadsTable.feeName));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched fee heads successfully",
        data: feeHeads
    });
};

// POST /api/v1/finance/createFeeStructure
const createFeeStructure = async (req: Request, res: Response) => {
    const {
        academicYearId,
        classId,
        feeHeadId,
        amount,
        frequency,
        isCompulsory = true,
        dueDay,
        instituteId
    } = req.body;
    const { targetInstituteId } = await resolveFinanceScope(req, instituteId);

    const [[academicYear], [cls], [feeHead]] = await Promise.all([
        db
            .select({ id: academicYearsTable.id })
            .from(academicYearsTable)
            .where(
                and(
                    eq(academicYearsTable.id, academicYearId),
                    eq(academicYearsTable.instituteId, targetInstituteId)
                )
            )
            .limit(1),
        db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(
                and(
                    eq(classesTable.id, classId),
                    eq(classesTable.instituteId, targetInstituteId)
                )
            )
            .limit(1),
        db
            .select({ id: feeHeadsTable.id })
            .from(feeHeadsTable)
            .where(
                and(
                    eq(feeHeadsTable.id, feeHeadId),
                    eq(feeHeadsTable.instituteId, targetInstituteId)
                )
            )
            .limit(1)
    ]);

    if (!academicYear) {
        throw new ApiError(404, "Academic year not found in this institute");
    }
    if (!cls) {
        throw new ApiError(404, "Class not found in this institute");
    }
    if (!feeHead) {
        throw new ApiError(404, "Fee head not found in this institute");
    }

    const [existingFeeStructure] = await db
        .select({ id: feeStructuresTable.id })
        .from(feeStructuresTable)
        .where(
            and(
                eq(feeStructuresTable.academicYearId, academicYearId),
                eq(feeStructuresTable.classId, classId),
                eq(feeStructuresTable.feeHeadId, feeHeadId),
                eq(feeStructuresTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (existingFeeStructure) {
        throw new ApiError(
            409,
            "This fee structure already exists for this class and academic year"
        );
    }

    const [newFeeStructure] = await db
        .insert(feeStructuresTable)
        .values({
            academicYearId,
            instituteId: targetInstituteId,
            classId,
            feeHeadId,
            amount: roundMoney(Number(amount)).toFixed(2),
            frequency,
            isCompulsory: Boolean(isCompulsory),
            dueDay: dueDay ?? null
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Fee structure created successfully",
        data: newFeeStructure
    });
};

// GET /api/v1/finance/feeStructures
const getFeeStructures = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);

    const conditions = [eq(feeStructuresTable.instituteId, targetInstituteId)];
    if (q.classId) {
        conditions.push(eq(feeStructuresTable.classId, Number(q.classId)));
    }
    if (q.academicYearId) {
        conditions.push(eq(feeStructuresTable.academicYearId, Number(q.academicYearId)));
    }

    const structures = await db
        .select({
            id: feeStructuresTable.id,
            academicYearId: feeStructuresTable.academicYearId,
            academicYearName: academicYearsTable.name,
            instituteId: feeStructuresTable.instituteId,
            classId: feeStructuresTable.classId,
            className: classesTable.className,
            feeHeadId: feeStructuresTable.feeHeadId,
            feeName: feeHeadsTable.feeName,
            feeType: feeHeadsTable.feeType,
            taxPercentage: feeHeadsTable.taxPercentage,
            amount: feeStructuresTable.amount,
            frequency: feeStructuresTable.frequency,
            isCompulsory: feeStructuresTable.isCompulsory,
            dueDay: feeStructuresTable.dueDay,
            createdAt: feeStructuresTable.createdAt,
            updatedAt: feeStructuresTable.updatedAt
        })
        .from(feeStructuresTable)
        .innerJoin(feeHeadsTable, eq(feeStructuresTable.feeHeadId, feeHeadsTable.id))
        .innerJoin(classesTable, eq(feeStructuresTable.classId, classesTable.id))
        .innerJoin(
            academicYearsTable,
            eq(feeStructuresTable.academicYearId, academicYearsTable.id)
        )
        .where(and(...conditions))
        .orderBy(asc(classesTable.className), asc(feeHeadsTable.feeName));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched fee structures successfully",
        data: structures
    });
};

// PATCH /api/v1/finance/feeStructure/:id
const updateFeeStructure = async (req: Request, res: Response) => {
    const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
    const id = Number(req.params.id);
    const { amount, frequency, isCompulsory, dueDay } = req.body;

    const [feeStructure] = await db
        .select()
        .from(feeStructuresTable)
        .where(eq(feeStructuresTable.id, id))
        .limit(1);

    if (!feeStructure) {
        throw new ApiError(404, "Fee structure not found");
    }

    if (!isSuperAdmin && feeStructure.instituteId !== loggedInInstId) {
        throw new ApiError(403, "Forbidden: You cannot update fee structures for other schools");
    }

    const updatePayload: Partial<typeof feeStructuresTable.$inferInsert> = {
        updatedAt: new Date()
    };
    if (amount !== undefined) updatePayload.amount = roundMoney(Number(amount)).toFixed(2);
    if (frequency !== undefined) updatePayload.frequency = frequency;
    if (isCompulsory !== undefined) updatePayload.isCompulsory = Boolean(isCompulsory);
    if (dueDay !== undefined) updatePayload.dueDay = dueDay;

    const [updatedStructure] = await db
        .update(feeStructuresTable)
        .set(updatePayload)
        .where(eq(feeStructuresTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fee structure updated successfully",
        data: updatedStructure
    });
};

// DELETE /api/v1/finance/feeStructure/:id
const deleteFeeStructure = async (req: Request, res: Response) => {
    const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
    const id = Number(req.params.id);

    const [feeStructure] = await db
        .select()
        .from(feeStructuresTable)
        .where(eq(feeStructuresTable.id, id))
        .limit(1);

    if (!feeStructure) {
        throw new ApiError(404, "Fee structure not found");
    }

    if (!isSuperAdmin && feeStructure.instituteId !== loggedInInstId) {
        throw new ApiError(403, "Forbidden: You cannot delete fee structures for other schools");
    }

    const [assignedCountRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(studentFeeAssignmentsTable)
        .where(eq(studentFeeAssignmentsTable.feeStructureId, id));

    if (Number(assignedCountRow?.count || 0) > 0) {
        throw new ApiError(
            409,
            "Cannot delete this fee structure because it is already assigned to students"
        );
    }

    await db.delete(feeStructuresTable).where(eq(feeStructuresTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fee structure deleted successfully"
    });
};

// POST /api/v1/finance/createFeeInstallment
const createFeeInstallment = async (req: Request, res: Response) => {
    const {
        academicYearId,
        name,
        installmentNumber,
        dueDate,
        lateFeeStartDate,
        finePerDay,
        maxFine,
        description,
        instituteId
    } = req.body;
    const { targetInstituteId } = await resolveFinanceScope(req, instituteId);

    const [academicYear] = await db
        .select({ id: academicYearsTable.id })
        .from(academicYearsTable)
        .where(
            and(
                eq(academicYearsTable.id, academicYearId),
                eq(academicYearsTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (!academicYear) {
        throw new ApiError(404, "Academic year not found in this institute");
    }

    const [existingByName] = await db
        .select({ id: feeInstallmentsTable.id })
        .from(feeInstallmentsTable)
        .where(
            and(
                eq(feeInstallmentsTable.instituteId, targetInstituteId),
                eq(feeInstallmentsTable.academicYearId, academicYearId),
                ilike(feeInstallmentsTable.installmentName, name)
            )
        )
        .limit(1);

    if (existingByName) {
        throw new ApiError(409, "An installment with this name already exists for this academic year");
    }

    const [existingByNumber] = await db
        .select({ id: feeInstallmentsTable.id })
        .from(feeInstallmentsTable)
        .where(
            and(
                eq(feeInstallmentsTable.instituteId, targetInstituteId),
                eq(feeInstallmentsTable.academicYearId, academicYearId),
                eq(feeInstallmentsTable.installmentNumber, installmentNumber)
            )
        )
        .limit(1);

    if (existingByNumber) {
        throw new ApiError(
            409,
            `Installment number ${installmentNumber} already exists for this academic year`
        );
    }

    const effectiveFinePerDay =
        finePerDay !== undefined && finePerDay !== null && finePerDay !== ""
            ? roundMoney(Number(finePerDay))
            : DEFAULT_LATE_FINE_PER_DAY;

    const [newFeeInstallment] = await db
        .insert(feeInstallmentsTable)
        .values({
            academicYearId,
            instituteId: targetInstituteId,
            installmentName: name,
            installmentNumber,
            dueDate,
            lateFeeStartDate: lateFeeStartDate || null,
            finePerDay: effectiveFinePerDay.toFixed(2),
            maxFine:
                maxFine !== undefined && maxFine !== null && maxFine !== ""
                    ? roundMoney(Number(maxFine)).toFixed(2)
                    : null,
            description: description || null
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Fee installment created successfully",
        data: newFeeInstallment
    });
};

// GET /api/v1/finance/installments
const getInstallments = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveFinanceScope(req, q.instituteId);

    const conditions = [eq(feeInstallmentsTable.instituteId, targetInstituteId)];
    if (q.academicYearId) {
        conditions.push(eq(feeInstallmentsTable.academicYearId, Number(q.academicYearId)));
    }

    const installments = await db
        .select({
            id: feeInstallmentsTable.id,
            academicYearId: feeInstallmentsTable.academicYearId,
            academicYearName: academicYearsTable.name,
            instituteId: feeInstallmentsTable.instituteId,
            installmentName: feeInstallmentsTable.installmentName,
            installmentNumber: feeInstallmentsTable.installmentNumber,
            dueDate: feeInstallmentsTable.dueDate,
            lateFeeStartDate: feeInstallmentsTable.lateFeeStartDate,
            finePerDay: feeInstallmentsTable.finePerDay,
            maxFine: feeInstallmentsTable.maxFine,
            description: feeInstallmentsTable.description,
            createdAt: feeInstallmentsTable.createdAt,
            updatedAt: feeInstallmentsTable.updatedAt
        })
        .from(feeInstallmentsTable)
        .innerJoin(
            academicYearsTable,
            eq(feeInstallmentsTable.academicYearId, academicYearsTable.id)
        )
        .where(and(...conditions))
        .orderBy(desc(feeInstallmentsTable.academicYearId), asc(feeInstallmentsTable.installmentNumber));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched fee installments successfully",
        data: installments
    });
};

// PATCH /api/v1/finance/installments/:id
const updateInstallment = async (req: Request, res: Response) => {
    const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
    const id = Number(req.params.id);
    const { name, dueDate, lateFeeStartDate, finePerDay, maxFine, description } = req.body;

    const [installment] = await db
        .select()
        .from(feeInstallmentsTable)
        .where(eq(feeInstallmentsTable.id, id))
        .limit(1);

    if (!installment) {
        throw new ApiError(404, "Fee installment not found");
    }

    if (!isSuperAdmin && installment.instituteId !== loggedInInstId) {
        throw new ApiError(403, "Forbidden: You cannot update installments for other schools");
    }

    const updatePayload: Partial<typeof feeInstallmentsTable.$inferInsert> = {
        updatedAt: new Date()
    };
    if (name !== undefined) updatePayload.installmentName = name;
    if (dueDate !== undefined) updatePayload.dueDate = dueDate;
    if (lateFeeStartDate !== undefined) updatePayload.lateFeeStartDate = lateFeeStartDate || null;
    if (finePerDay !== undefined) {
        updatePayload.finePerDay = roundMoney(Number(finePerDay)).toFixed(2);
    }
    if (maxFine !== undefined) {
        updatePayload.maxFine =
            maxFine !== null && maxFine !== ""
                ? roundMoney(Number(maxFine)).toFixed(2)
                : null;
    }
    if (description !== undefined) updatePayload.description = description || null;

    const [updated] = await db
        .update(feeInstallmentsTable)
        .set(updatePayload)
        .where(eq(feeInstallmentsTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fee installment updated successfully",
        data: updated
    });
};

// POST /api/v1/finance/assignFees/:id
const assignFees = async (req: Request, res: Response) => {
    const {
        classId,
        academicYearId,
        discountPercentage = 0,
        discountReason,
        isWaived = false,
        waivedReason,
        instituteId
    } = req.body;
    const studentId = Number(req.params.id);
    const { targetInstituteId, loggedInUserId } = await resolveFinanceScope(req, instituteId);

    const [student] = await db
        .select({ id: studentsTable.id, instituteId: studentsTable.instituteId })
        .from(studentsTable)
        .where(
            and(
                eq(studentsTable.id, studentId),
                eq(studentsTable.instituteId, targetInstituteId)
            )
        )
        .limit(1);

    if (!student) {
        throw new ApiError(404, "Student not found in this institute");
    }

    const feeStructures = await db
        .select()
        .from(feeStructuresTable)
        .where(
            and(
                eq(feeStructuresTable.classId, classId),
                eq(feeStructuresTable.academicYearId, academicYearId),
                eq(feeStructuresTable.instituteId, targetInstituteId),
                eq(feeStructuresTable.isCompulsory, true)
            )
        );

    if (feeStructures.length === 0) {
        throw new ApiError(
            404,
            "No compulsory fee structures found for this class and academic year"
        );
    }

    const structureIds = feeStructures.map((fs) => fs.id);
    const existingAssignments = await db
        .select({ feeStructureId: studentFeeAssignmentsTable.feeStructureId })
        .from(studentFeeAssignmentsTable)
        .where(
            and(
                eq(studentFeeAssignmentsTable.studentId, studentId),
                eq(studentFeeAssignmentsTable.instituteId, targetInstituteId),
                inArray(studentFeeAssignmentsTable.feeStructureId, structureIds)
            )
        );

    const existingSet = new Set(existingAssignments.map((a) => a.feeStructureId));
    const pendingStructures = feeStructures.filter((fs) => !existingSet.has(fs.id));

    if (pendingStructures.length === 0) {
        throw new ApiError(
            409,
            "All compulsory fees for this class and academic year are already assigned to this student"
        );
    }

    const safeDiscount = Math.min(100, Math.max(0, roundMoney(Number(discountPercentage || 0))));

    const assignmentsToInsert = pendingStructures.map((fs) => {
        const baseAmount = roundMoney(Number(fs.amount));
        const effectiveAmount = isWaived
            ? 0
            : roundMoney(baseAmount - (baseAmount * safeDiscount) / 100);

        return {
            studentId,
            instituteId: targetInstituteId,
            feeStructureId: fs.id,
            customAmount: null,
            discountPercentage: safeDiscount.toFixed(2),
            discountReason: discountReason || null,
            isWaived: Boolean(isWaived),
            waivedReason: waivedReason || null,
            effectiveAmount: Math.max(0, effectiveAmount).toFixed(2),
            assignedBy: loggedInUserId || null
        };
    });

    const assignedFees = await db.transaction(async (tx) => {
        return tx
            .insert(studentFeeAssignmentsTable)
            .values(assignmentsToInsert)
            .returning();
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: `Assigned ${assignedFees.length} fee item(s) successfully`,
        data: assignedFees
    });
};

// POST /api/v1/finance/generateInvoice
const generateInvoice = async (req: Request, res: Response) => {
    const { studentId, installmentId, instituteId } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveFinanceScope(req, instituteId);

    const result = await db.transaction(async (tx) =>
        generateInvoiceForStudentInTx(tx, {
            targetInstituteId,
            studentId,
            installmentId,
            generatedBy: loggedInUserId
        })
    );

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Invoice generated successfully",
        data: result
    });
};

// POST /api/v1/finance/invoices/bulk-generate
const bulkGenerateInvoices = async (req: Request, res: Response) => {
    const { classId, academicYearId, installmentId, sectionId, instituteId } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveFinanceScope(req, instituteId);

    const [[cls], [installment]] = await Promise.all([
        db
            .select({ id: classesTable.id, className: classesTable.className })
            .from(classesTable)
            .where(
                and(
                    eq(classesTable.id, classId),
                    eq(classesTable.instituteId, targetInstituteId)
                )
            )
            .limit(1),
        db
            .select({
                id: feeInstallmentsTable.id,
                academicYearId: feeInstallmentsTable.academicYearId,
                installmentName: feeInstallmentsTable.installmentName
            })
            .from(feeInstallmentsTable)
            .where(
                and(
                    eq(feeInstallmentsTable.id, installmentId),
                    eq(feeInstallmentsTable.instituteId, targetInstituteId)
                )
            )
            .limit(1)
    ]);

    if (!cls) {
        throw new ApiError(404, "Class not found in this institute");
    }
    if (!installment || installment.academicYearId !== academicYearId) {
        throw new ApiError(404, "Installment not found for the selected academic year");
    }

    const studentFilters = [
        eq(studentsTable.instituteId, targetInstituteId),
        eq(studentsTable.currentClassId, classId),
        eq(studentsTable.status, "ACTIVE")
    ];
    if (sectionId) {
        studentFilters.push(eq(studentsTable.currentSectionId, Number(sectionId)));
    }

    const students = await db
        .select({
            id: studentsTable.id,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName
        })
        .from(studentsTable)
        .where(and(...studentFilters))
        .orderBy(asc(studentsTable.firstName), asc(studentsTable.lastName));

    if (students.length === 0) {
        throw new ApiError(404, "No active students found matching the selected class/section");
    }

    const generated: Array<{ studentId: number; studentName: string; invoiceNo: string; totalAmount: string }> = [];
    const skipped: Array<{ studentId: number; studentName: string; reason: string }> = [];

    for (const student of students) {
        const studentName = `${student.firstName} ${student.lastName}`;
        try {
            const resData = await db.transaction(async (tx) =>
                generateInvoiceForStudentInTx(tx, {
                    targetInstituteId,
                    studentId: student.id,
                    installmentId,
                    generatedBy: loggedInUserId
                })
            );
            generated.push({
                studentId: student.id,
                studentName,
                invoiceNo: resData.invoice.invoiceNo,
                totalAmount: resData.invoice.totalAmount
            });
        } catch (err: any) {
            skipped.push({
                studentId: student.id,
                studentName,
                reason: err?.message || "Skipped"
            });
        }
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Generated ${generated.length} invoice(s), skipped ${skipped.length}`,
        data: {
            className: cls.className,
            installmentName: installment.installmentName,
            generatedCount: generated.length,
            skippedCount: skipped.length,
            generated,
            skipped
        }
    });
};

export {
    createFeeHead,
    getFeeHeads,
    createFeeStructure,
    getFeeStructures,
    updateFeeStructure,
    deleteFeeStructure,
    createFeeInstallment,
    getInstallments,
    updateInstallment,
    assignFees,
    generateInvoice,
    bulkGenerateInvoices
};
