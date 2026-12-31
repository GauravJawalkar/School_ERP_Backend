import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, lt, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    classesTable,
    libraryBooksTable,
    libraryIssuesTable,
    librarySettingsTable,
    sectionsTable,
    staffTable,
    studentsTable,
    usersTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import { buildCsv } from "../helpers/csv.helper";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

const DEFAULT_FINE_PER_DAY = 5;
const DEFAULT_MAX_FINE = 500;
const DEFAULT_LOAN_DAYS = 14;

function todayISO(): string {
    return new Date().toISOString().split("T")[0]!;
}

function diffDays(fromDate: string, toDate: string): number {
    const a = new Date(`${fromDate}T00:00:00Z`).getTime();
    const b = new Date(`${toDate}T00:00:00Z`).getTime();
    return Math.max(0, Math.floor((b - a) / 86_400_000));
}

function roundMoney(v: number): number {
    return Math.round((Number(v) || 0) * 100) / 100;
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

async function getSettingsForInstitute(instituteId: number) {
    const [row] = await db
        .select()
        .from(librarySettingsTable)
        .where(eq(librarySettingsTable.instituteId, instituteId))
        .limit(1);

    return {
        finePerDay: row ? Number(row.finePerDay) : DEFAULT_FINE_PER_DAY,
        maxFine: row ? Number(row.maxFine) : DEFAULT_MAX_FINE,
        defaultLoanDays: row ? row.defaultLoanDays : DEFAULT_LOAN_DAYS
    };
}

// ============================================================
// SETTINGS
// ============================================================

export const getLibrarySettings = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const settings = await getSettingsForInstitute(targetInstituteId);
    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched library settings",
        data: settings
    });
};

export const updateLibrarySettings = async (req: Request, res: Response) => {
    const { instituteId, finePerDay, maxFine, defaultLoanDays } = req.body;
    const { targetInstituteId } = await resolveScope(req, instituteId);

    const [saved] = await db
        .insert(librarySettingsTable)
        .values({
            instituteId: targetInstituteId,
            finePerDay: roundMoney(finePerDay).toFixed(2),
            maxFine: roundMoney(maxFine).toFixed(2),
            defaultLoanDays
        })
        .onConflictDoUpdate({
            target: librarySettingsTable.instituteId,
            set: {
                finePerDay: roundMoney(finePerDay).toFixed(2),
                maxFine: roundMoney(maxFine).toFixed(2),
                defaultLoanDays,
                updatedAt: new Date()
            }
        })
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Library settings updated",
        data: {
            finePerDay: Number(saved?.finePerDay ?? finePerDay),
            maxFine: Number(saved?.maxFine ?? maxFine),
            defaultLoanDays: saved?.defaultLoanDays ?? defaultLoanDays
        }
    });
};

// ============================================================
// BOOKS CATALOG
// ============================================================

export const listBooks = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const { page, limit, offset } = parsePaginationParams(q, {
        defaultLimit: 15,
        maxLimit: 100,
        allowAll: true
    });
    const conditions = [eq(libraryBooksTable.instituteId, targetInstituteId)];

    if (q.category) conditions.push(eq(libraryBooksTable.category, String(q.category)));
    if (q.activeOnly === "true") conditions.push(eq(libraryBooksTable.isActive, true));
    const bookPattern = buildSafeIlikePattern(q.search);
    if (bookPattern) {
        conditions.push(
            or(
                ilike(libraryBooksTable.title, bookPattern),
                ilike(libraryBooksTable.author, bookPattern),
                ilike(libraryBooksTable.isbn, bookPattern),
                ilike(libraryBooksTable.category, bookPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(libraryBooksTable)
            .where(whereClause),
        db
            .select()
            .from(libraryBooksTable)
            .where(whereClause)
            .orderBy(asc(libraryBooksTable.title), asc(libraryBooksTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched library books",
        data: rows.map((r) => ({
            ...r,
            issuedCopies: Math.max(0, r.totalCopies - r.availableCopies),
            unitPrice: r.unitPrice ? Number(r.unitPrice) : null
        })),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const createBook = async (req: Request, res: Response) => {
    const body = req.body;
    const { targetInstituteId } = await resolveScope(req, body.instituteId);

    const [created] = await db
        .insert(libraryBooksTable)
        .values({
            instituteId: targetInstituteId,
            title: body.title,
            author: body.author,
            isbn: body.isbn || null,
            category: body.category || null,
            publisher: body.publisher || null,
            publishYear: body.publishYear ?? null,
            rackLocation: body.rackLocation || null,
            totalCopies: body.totalCopies,
            availableCopies: body.totalCopies,
            unitPrice: body.unitPrice != null ? roundMoney(body.unitPrice).toFixed(2) : null,
            isActive: body.isActive ?? true
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Book added to catalog",
        data: created
    });
};

export const updateBook = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(libraryBooksTable)
            .where(eq(libraryBooksTable.id, id))
            .limit(1);

        if (!existing) throw new ApiError(404, "Book not found");
        if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden");
        }

        const payload: Partial<typeof libraryBooksTable.$inferInsert> = {
            updatedAt: new Date()
        };
        for (const key of [
            "title",
            "author",
            "isbn",
            "category",
            "publisher",
            "publishYear",
            "rackLocation",
            "isActive"
        ] as const) {
            if (req.body[key] !== undefined) (payload as any)[key] = req.body[key] ?? null;
        }
        if (req.body.unitPrice !== undefined) {
            payload.unitPrice =
                req.body.unitPrice != null ? roundMoney(req.body.unitPrice).toFixed(2) : null;
        }
        if (req.body.totalCopies !== undefined) {
            const currentlyIssued = Math.max(0, existing.totalCopies - existing.availableCopies);
            if (req.body.totalCopies < currentlyIssued) {
                throw new ApiError(
                    409,
                    `Cannot reduce total copies below currently issued count (${currentlyIssued})`
                );
            }
            payload.totalCopies = req.body.totalCopies;
            payload.availableCopies = req.body.totalCopies - currentlyIssued;
        }

        const [row] = await tx
            .update(libraryBooksTable)
            .set(payload)
            .where(eq(libraryBooksTable.id, id))
            .returning();

        return row;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Book updated",
        data: updated
    });
};

export const deleteBook = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(libraryBooksTable)
        .where(eq(libraryBooksTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Book not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const [activeIssue] = await db
        .select({ id: libraryIssuesTable.id })
        .from(libraryIssuesTable)
        .where(
            and(eq(libraryIssuesTable.bookId, id), eq(libraryIssuesTable.status, "ISSUED"))
        )
        .limit(1);

    if (activeIssue) {
        throw new ApiError(409, "Cannot delete a book that has copies currently issued");
    }

    const [historyIssue] = await db
        .select({ id: libraryIssuesTable.id })
        .from(libraryIssuesTable)
        .where(eq(libraryIssuesTable.bookId, id))
        .limit(1);

    if (historyIssue) {
        await db
            .update(libraryBooksTable)
            .set({ isActive: false, updatedAt: new Date() })
            .where(eq(libraryBooksTable.id, id));
        return res.status(200).json({
            success: true,
            status: 200,
            message: "Book archived (borrow history preserved)"
        });
    }

    await db.delete(libraryBooksTable).where(eq(libraryBooksTable.id, id));
    return res.status(200).json({
        success: true,
        status: 200,
        message: "Book deleted"
    });
};

// ============================================================
// ISSUES & RETURNS
// ============================================================

export const listIssues = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveScope(req, q.instituteId);
    const settings = await getSettingsForInstitute(auth.targetInstituteId);
    const today = todayISO();
    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });

    const conditions = [eq(libraryIssuesTable.instituteId, auth.targetInstituteId)];

    if (auth.roles.includes("STUDENT") && !auth.isSuperAdmin) {
        const [student] = await db
            .select({ id: studentsTable.id })
            .from(studentsTable)
            .where(eq(studentsTable.userId, auth.loggedInUserId))
            .limit(1);
        if (!student) throw new ApiError(404, "Student profile not found");
        conditions.push(eq(libraryIssuesTable.studentId, student.id));
    } else {
        if (q.status) conditions.push(eq(libraryIssuesTable.status, q.status));
        if (q.borrowerType) conditions.push(eq(libraryIssuesTable.borrowerType, q.borrowerType));
        if (q.overdueOnly === "true") {
            conditions.push(eq(libraryIssuesTable.status, "ISSUED"));
            conditions.push(lt(libraryIssuesTable.dueDate, today));
        }
        const issuePattern = buildSafeIlikePattern(q.search);
        if (issuePattern) {
            conditions.push(
                or(
                    ilike(libraryBooksTable.title, issuePattern),
                    ilike(libraryBooksTable.isbn, issuePattern),
                    ilike(studentsTable.firstName, issuePattern),
                    ilike(studentsTable.lastName, issuePattern),
                    ilike(usersTable.firstName, issuePattern),
                    ilike(usersTable.lastName, issuePattern)
                )!
            );
        }
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(libraryIssuesTable)
            .innerJoin(libraryBooksTable, eq(libraryIssuesTable.bookId, libraryBooksTable.id))
            .leftJoin(studentsTable, eq(libraryIssuesTable.studentId, studentsTable.id))
            .leftJoin(staffTable, eq(libraryIssuesTable.staffId, staffTable.id))
            .leftJoin(usersTable, eq(staffTable.userId, usersTable.id))
            .where(whereClause),
        db
            .select({
                id: libraryIssuesTable.id,
                bookId: libraryIssuesTable.bookId,
                bookTitle: libraryBooksTable.title,
                bookAuthor: libraryBooksTable.author,
                isbn: libraryBooksTable.isbn,
                borrowerType: libraryIssuesTable.borrowerType,
                studentId: libraryIssuesTable.studentId,
                staffId: libraryIssuesTable.staffId,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                admissionNo: studentsTable.admissionNo,
                className: classesTable.className,
                sectionName: sectionsTable.name,
                staffName: sql<string>`concat(${usersTable.firstName}, ' ', ${usersTable.lastName})`,
                issueDate: libraryIssuesTable.issueDate,
                dueDate: libraryIssuesTable.dueDate,
                returnDate: libraryIssuesTable.returnDate,
                status: libraryIssuesTable.status,
                fineAmount: libraryIssuesTable.fineAmount,
                fineStatus: libraryIssuesTable.fineStatus,
                fineNote: libraryIssuesTable.fineNote,
                remarks: libraryIssuesTable.remarks
            })
            .from(libraryIssuesTable)
            .innerJoin(libraryBooksTable, eq(libraryIssuesTable.bookId, libraryBooksTable.id))
            .leftJoin(studentsTable, eq(libraryIssuesTable.studentId, studentsTable.id))
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .leftJoin(staffTable, eq(libraryIssuesTable.staffId, staffTable.id))
            .leftJoin(usersTable, eq(staffTable.userId, usersTable.id))
            .where(whereClause)
            .orderBy(desc(libraryIssuesTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched library issue records",
        data: rows.map((r) => {
            const refDate = r.returnDate ? String(r.returnDate) : today;
            const overdueDays =
                r.status === "ISSUED" ? diffDays(String(r.dueDate), refDate) : 0;
            const suggestedFine =
                overdueDays > 0
                    ? Math.min(settings.maxFine, roundMoney(overdueDays * settings.finePerDay))
                    : 0;
            return {
                ...r,
                borrowerName:
                    r.borrowerType === "STUDENT"
                        ? r.studentName?.trim() || "Student"
                        : r.staffName?.trim() || "Staff",
                overdueDays,
                suggestedFine,
                fineAmount: Number(r.fineAmount)
            };
        }),
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const issueBook = async (req: Request, res: Response) => {
    const body = req.body;
    const auth = await resolveScope(req, body.instituteId);

    const created = await db.transaction(async (tx) => {
        const [book] = await tx
            .select()
            .from(libraryBooksTable)
            .where(
                and(
                    eq(libraryBooksTable.id, body.bookId),
                    eq(libraryBooksTable.instituteId, auth.targetInstituteId)
                )
            )
            .limit(1);

        if (!book) throw new ApiError(404, "Book not found in this institute");
        if (!book.isActive) throw new ApiError(400, "This book is archived and cannot be issued");
        if (book.availableCopies < 1) {
            throw new ApiError(409, "No available copies left for this book");
        }

        if (body.borrowerType === "STUDENT") {
            const [student] = await tx
                .select({ id: studentsTable.id })
                .from(studentsTable)
                .where(
                    and(
                        eq(studentsTable.id, body.studentId),
                        eq(studentsTable.instituteId, auth.targetInstituteId)
                    )
                )
                .limit(1);
            if (!student) throw new ApiError(404, "Student not found in this institute");

            const [dup] = await tx
                .select({ id: libraryIssuesTable.id })
                .from(libraryIssuesTable)
                .where(
                    and(
                        eq(libraryIssuesTable.bookId, body.bookId),
                        eq(libraryIssuesTable.studentId, body.studentId),
                        eq(libraryIssuesTable.status, "ISSUED")
                    )
                )
                .limit(1);
            if (dup) throw new ApiError(409, "This student already has this book issued");
        } else {
            const [staff] = await tx
                .select({ id: staffTable.id })
                .from(staffTable)
                .where(
                    and(
                        eq(staffTable.id, body.staffId),
                        eq(staffTable.instituteId, auth.targetInstituteId)
                    )
                )
                .limit(1);
            if (!staff) throw new ApiError(404, "Staff member not found in this institute");

            const [dup] = await tx
                .select({ id: libraryIssuesTable.id })
                .from(libraryIssuesTable)
                .where(
                    and(
                        eq(libraryIssuesTable.bookId, body.bookId),
                        eq(libraryIssuesTable.staffId, body.staffId),
                        eq(libraryIssuesTable.status, "ISSUED")
                    )
                )
                .limit(1);
            if (dup) throw new ApiError(409, "This staff member already has this book issued");
        }

        const [decremented] = await tx
            .update(libraryBooksTable)
            .set({
                availableCopies: sql`${libraryBooksTable.availableCopies} - 1`,
                updatedAt: new Date()
            })
            .where(
                and(
                    eq(libraryBooksTable.id, body.bookId),
                    sql`${libraryBooksTable.availableCopies} > 0`
                )
            )
            .returning();

        if (!decremented) {
            throw new ApiError(409, "No available copies left for this book");
        }

        const [issue] = await tx
            .insert(libraryIssuesTable)
            .values({
                instituteId: auth.targetInstituteId,
                bookId: body.bookId,
                borrowerType: body.borrowerType,
                studentId: body.borrowerType === "STUDENT" ? body.studentId : null,
                staffId: body.borrowerType === "STAFF" ? body.staffId : null,
                issueDate: body.issueDate,
                dueDate: body.dueDate,
                status: "ISSUED",
                issuedBy: auth.loggedInUserId || null,
                remarks: body.remarks || null
            })
            .returning();

        return issue;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Book issued successfully",
        data: created
    });
};

export const returnBook = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { status, returnDate, fineAmount, fineStatus, fineNote, remarks } = req.body;
    const auth = await resolveScope(req);
    const settings = await getSettingsForInstitute(auth.targetInstituteId);

    const updated = await db.transaction(async (tx) => {
        const [issue] = await tx
            .select()
            .from(libraryIssuesTable)
            .where(eq(libraryIssuesTable.id, id))
            .limit(1);

        if (!issue) throw new ApiError(404, "Issue record not found");
        if (!auth.isSuperAdmin && issue.instituteId !== auth.targetInstituteId) {
            throw new ApiError(403, "Forbidden");
        }
        if (issue.status !== "ISSUED") {
            throw new ApiError(409, "This book has already been returned or marked lost");
        }

        const overdueDays = diffDays(String(issue.dueDate), returnDate);
        const computedFine =
            overdueDays > 0
                ? Math.min(settings.maxFine, roundMoney(overdueDays * settings.finePerDay))
                : 0;
        const finalFine = fineAmount !== undefined ? roundMoney(fineAmount) : computedFine;

        let resolvedFineStatus: "NONE" | "UNPAID" | "PAID" | "WAIVED" = "NONE";
        if (finalFine > 0) {
            resolvedFineStatus = fineStatus || "UNPAID";
        } else if (computedFine > 0 && fineStatus === "WAIVED") {
            resolvedFineStatus = "WAIVED";
        }

        const [row] = await tx
            .update(libraryIssuesTable)
            .set({
                status,
                returnDate,
                fineAmount: finalFine.toFixed(2),
                fineStatus: resolvedFineStatus,
                fineNote: fineNote || null,
                remarks: remarks ?? issue.remarks,
                returnedTo: auth.loggedInUserId || null,
                updatedAt: new Date()
            })
            .where(eq(libraryIssuesTable.id, id))
            .returning();

        if (status === "RETURNED") {
            await tx
                .update(libraryBooksTable)
                .set({
                    availableCopies: sql`LEAST(${libraryBooksTable.totalCopies}, ${libraryBooksTable.availableCopies} + 1)`,
                    updatedAt: new Date()
                })
                .where(eq(libraryBooksTable.id, issue.bookId));
        }

        return row;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: status === "LOST" ? "Book marked as lost" : "Book returned successfully",
        data: updated
    });
};

export const updateLibraryFine = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { fineAmount, fineStatus, fineNote } = req.body;
    const auth = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(libraryIssuesTable)
        .where(eq(libraryIssuesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Issue record not found");
    if (!auth.isSuperAdmin && existing.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const [updated] = await db
        .update(libraryIssuesTable)
        .set({
            ...(fineAmount !== undefined ? { fineAmount: roundMoney(fineAmount).toFixed(2) } : {}),
            fineStatus,
            fineNote: fineNote ?? existing.fineNote,
            updatedAt: new Date()
        })
        .where(eq(libraryIssuesTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Fine marked as ${fineStatus.toLowerCase()}`,
        data: updated
    });
};

// ============================================================
// REPORT
// ============================================================

export const getLibraryReport = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);
    const today = todayISO();

    const [stockRow] = await db
        .select({
            totalTitles: sql<number>`count(*)::int`,
            totalCopies: sql<number>`coalesce(sum(${libraryBooksTable.totalCopies}), 0)::int`,
            availableCopies: sql<number>`coalesce(sum(${libraryBooksTable.availableCopies}), 0)::int`
        })
        .from(libraryBooksTable)
        .where(
            and(
                eq(libraryBooksTable.instituteId, targetInstituteId),
                eq(libraryBooksTable.isActive, true)
            )
        );

    const [issueRow] = await db
        .select({
            currentlyIssued: sql<number>`count(*) filter (where ${libraryIssuesTable.status} = 'ISSUED')::int`,
            overdueCount: sql<number>`count(*) filter (where ${libraryIssuesTable.status} = 'ISSUED' and ${libraryIssuesTable.dueDate} < ${today})::int`,
            unpaidFines: sql<number>`coalesce(sum(${libraryIssuesTable.fineAmount}) filter (where ${libraryIssuesTable.fineStatus} = 'UNPAID'), 0)::float`,
            collectedFines: sql<number>`coalesce(sum(${libraryIssuesTable.fineAmount}) filter (where ${libraryIssuesTable.fineStatus} = 'PAID'), 0)::float`
        })
        .from(libraryIssuesTable)
        .where(eq(libraryIssuesTable.instituteId, targetInstituteId));

    const categoryBreakdown = await db
        .select({
            category: sql<string>`coalesce(${libraryBooksTable.category}, 'Uncategorized')`,
            titles: sql<number>`count(*)::int`,
            copies: sql<number>`coalesce(sum(${libraryBooksTable.totalCopies}), 0)::int`
        })
        .from(libraryBooksTable)
        .where(
            and(
                eq(libraryBooksTable.instituteId, targetInstituteId),
                eq(libraryBooksTable.isActive, true)
            )
        )
        .groupBy(sql`coalesce(${libraryBooksTable.category}, 'Uncategorized')`)
        .orderBy(desc(sql`sum(${libraryBooksTable.totalCopies})`));

    if (q.format === "csv") {
        const csv = buildCsv(
            ["Category", "Titles", "Total Copies"],
            categoryBreakdown.map((c) => [c.category, c.titles, c.copies])
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="library-report-${today}.csv"`);
        return res.status(200).send(csv);
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched library report",
        data: {
            kpis: {
                totalTitles: stockRow?.totalTitles ?? 0,
                totalCopies: stockRow?.totalCopies ?? 0,
                availableCopies: stockRow?.availableCopies ?? 0,
                currentlyIssued: issueRow?.currentlyIssued ?? 0,
                overdueCount: issueRow?.overdueCount ?? 0,
                unpaidFines: roundMoney(issueRow?.unpaidFines ?? 0),
                collectedFines: roundMoney(issueRow?.collectedFines ?? 0)
            },
            categoryBreakdown
        }
    });
};
