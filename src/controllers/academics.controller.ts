import type { Request, Response } from "express";
import { and, asc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    classesTable,
    classSubjectsTable,
    sectionsTable,
    staffTable,
    studentsTable,
    subjectAllocationsTable,
    subjectsTable,
    teacherProfileTable,
    timeTableSlotsTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import { buildSafeIlikePattern, MAX_LOOKUP_LIMIT } from "../helpers/pagination.helper";

export async function resolveAcademicScope(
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

function normalizeRoom(room?: string | null): string | null {
    if (!room) return null;
    const trimmed = room.trim();
    return trimmed.length > 0 ? trimmed : null;
}

// ============================================================
// SUBJECTS CRUD
// ============================================================

export const listSubjects = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveAcademicScope(req, q.instituteId);

    const conditions = [eq(subjectsTable.instituteId, targetInstituteId)];
    if (q.includeInactive !== "true") {
        conditions.push(eq(subjectsTable.isActive, true));
    }
    if (q.type) {
        conditions.push(eq(subjectsTable.type, q.type));
    }
    const pattern = buildSafeIlikePattern(q.search);
    if (pattern) {
        conditions.push(or(ilike(subjectsTable.name, pattern), ilike(subjectsTable.code, pattern))!);
    }

    const rows = await db
        .select()
        .from(subjectsTable)
        .where(and(...conditions))
        .orderBy(asc(subjectsTable.name))
        .limit(MAX_LOOKUP_LIMIT);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched subjects successfully",
        data: rows
    });
};

export const createSubject = async (req: Request, res: Response) => {
    const { name, code, type, description, isActive = true, instituteId } = req.body;
    const { targetInstituteId } = await resolveAcademicScope(req, instituteId);

    const [existing] = await db
        .select({ id: subjectsTable.id })
        .from(subjectsTable)
        .where(
            and(
                eq(subjectsTable.instituteId, targetInstituteId),
                ilike(subjectsTable.name, name),
                eq(subjectsTable.type, type)
            )
        )
        .limit(1);

    if (existing) {
        throw new ApiError(409, "A subject with this name and type already exists for this institute");
    }

    const [created] = await db
        .insert(subjectsTable)
        .values({
            instituteId: targetInstituteId,
            name,
            code: code || null,
            type,
            description: description || null,
            isActive: Boolean(isActive)
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Subject created successfully",
        data: created
    });
};

export const updateSubject = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { name, code, type, description, isActive } = req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select()
        .from(subjectsTable)
        .where(eq(subjectsTable.id, id))
        .limit(1);

    if (!existing) {
        throw new ApiError(404, "Subject not found");
    }
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: You cannot modify subjects for another institute");
    }

    const checkName = name ?? existing.name;
    const checkType = type ?? existing.type;
    if (name !== undefined || type !== undefined) {
        const [dup] = await db
            .select({ id: subjectsTable.id })
            .from(subjectsTable)
            .where(
                and(
                    eq(subjectsTable.instituteId, existing.instituteId!),
                    ilike(subjectsTable.name, checkName),
                    eq(subjectsTable.type, checkType),
                    ne(subjectsTable.id, id)
                )
            )
            .limit(1);
        if (dup) {
            throw new ApiError(409, "Another subject with this name and type already exists");
        }
    }

    const payload: Partial<typeof subjectsTable.$inferInsert> = { updatedAt: new Date() };
    if (name !== undefined) payload.name = name;
    if (code !== undefined) payload.code = code || null;
    if (type !== undefined) payload.type = type;
    if (description !== undefined) payload.description = description || null;
    if (isActive !== undefined) payload.isActive = Boolean(isActive);

    const [updated] = await db
        .update(subjectsTable)
        .set(payload)
        .where(eq(subjectsTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Subject updated successfully",
        data: updated
    });
};

export const deleteSubject = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select()
        .from(subjectsTable)
        .where(eq(subjectsTable.id, id))
        .limit(1);

    if (!existing) {
        throw new ApiError(404, "Subject not found");
    }
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: You cannot delete subjects for another institute");
    }

    const [mappedCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(classSubjectsTable)
        .where(eq(classSubjectsTable.subjectId, id));

    if (Number(mappedCount?.count || 0) > 0) {
        throw new ApiError(
            409,
            "Cannot delete this subject because it is mapped to one or more classes"
        );
    }

    await db.delete(subjectsTable).where(eq(subjectsTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Subject deleted successfully"
    });
};

// ============================================================
// CLASS SUBJECTS CRUD
// ============================================================

export const listClassSubjects = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveAcademicScope(req, q.instituteId);

    const conditions = [eq(classesTable.instituteId, targetInstituteId)];
    if (q.classId) {
        conditions.push(eq(classSubjectsTable.classId, Number(q.classId)));
    }
    if (q.academicYearId) {
        conditions.push(eq(classSubjectsTable.academicYearId, Number(q.academicYearId)));
    }

    const rows = await db
        .select({
            id: classSubjectsTable.id,
            classId: classSubjectsTable.classId,
            className: classesTable.className,
            subjectId: classSubjectsTable.subjectId,
            subjectName: subjectsTable.name,
            subjectCode: subjectsTable.code,
            subjectType: subjectsTable.type,
            academicYearId: classSubjectsTable.academicYearId,
            academicYearName: academicYearsTable.name,
            displayName: classSubjectsTable.displayName,
            maxMarks: classSubjectsTable.maxMarks,
            minPassingMarks: classSubjectsTable.minPassingMarks,
            isCompulsory: classSubjectsTable.isCompulsory,
            isActive: classSubjectsTable.isActive,
            createdAt: classSubjectsTable.createdAt
        })
        .from(classSubjectsTable)
        .innerJoin(classesTable, eq(classSubjectsTable.classId, classesTable.id))
        .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .innerJoin(academicYearsTable, eq(classSubjectsTable.academicYearId, academicYearsTable.id))
        .where(and(...conditions))
        .orderBy(asc(classesTable.className), asc(subjectsTable.name));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched class subjects successfully",
        data: rows
    });
};

export const createClassSubject = async (req: Request, res: Response) => {
    const {
        classId,
        subjectId,
        academicYearId,
        displayName,
        maxMarks,
        minPassingMarks,
        isCompulsory = true,
        isActive = true,
        instituteId
    } = req.body;
    const { targetInstituteId } = await resolveAcademicScope(req, instituteId);

    const [[cls], [subject], [year]] = await Promise.all([
        db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(and(eq(classesTable.id, classId), eq(classesTable.instituteId, targetInstituteId)))
            .limit(1),
        db
            .select({ id: subjectsTable.id })
            .from(subjectsTable)
            .where(
                and(eq(subjectsTable.id, subjectId), eq(subjectsTable.instituteId, targetInstituteId))
            )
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
    if (!subject) throw new ApiError(404, "Subject not found in this institute");
    if (!year) throw new ApiError(404, "Academic year not found in this institute");

    const [dup] = await db
        .select({ id: classSubjectsTable.id })
        .from(classSubjectsTable)
        .where(
            and(
                eq(classSubjectsTable.classId, classId),
                eq(classSubjectsTable.academicYearId, academicYearId),
                eq(classSubjectsTable.subjectId, subjectId)
            )
        )
        .limit(1);

    if (dup) {
        throw new ApiError(409, "This subject is already mapped to the selected class and year");
    }

    const [created] = await db
        .insert(classSubjectsTable)
        .values({
            classId,
            subjectId,
            academicYearId,
            displayName,
            maxMarks: maxMarks ?? null,
            minPassingMarks: minPassingMarks ?? null,
            isCompulsory: Boolean(isCompulsory),
            isActive: Boolean(isActive)
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Subject mapped to class successfully",
        data: created
    });
};

export const updateClassSubject = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { displayName, maxMarks, minPassingMarks, isCompulsory, isActive } = req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select({
            id: classSubjectsTable.id,
            maxMarks: classSubjectsTable.maxMarks,
            minPassingMarks: classSubjectsTable.minPassingMarks,
            instituteId: classesTable.instituteId
        })
        .from(classSubjectsTable)
        .innerJoin(classesTable, eq(classSubjectsTable.classId, classesTable.id))
        .where(eq(classSubjectsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Class subject mapping not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: You cannot modify class subjects for another institute");
    }

    const nextMax = maxMarks !== undefined ? maxMarks : existing.maxMarks;
    const nextMin = minPassingMarks !== undefined ? minPassingMarks : existing.minPassingMarks;
    if (nextMax !== null && nextMin !== null && nextMin > nextMax) {
        throw new ApiError(400, "Minimum passing marks cannot exceed maximum marks");
    }

    const payload: Partial<typeof classSubjectsTable.$inferInsert> = { updatedAt: new Date() };
    if (displayName !== undefined) payload.displayName = displayName;
    if (maxMarks !== undefined) payload.maxMarks = maxMarks;
    if (minPassingMarks !== undefined) payload.minPassingMarks = minPassingMarks;
    if (isCompulsory !== undefined) payload.isCompulsory = Boolean(isCompulsory);
    if (isActive !== undefined) payload.isActive = Boolean(isActive);

    const [updated] = await db
        .update(classSubjectsTable)
        .set(payload)
        .where(eq(classSubjectsTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Class subject updated successfully",
        data: updated
    });
};

export const deleteClassSubject = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select({
            id: classSubjectsTable.id,
            instituteId: classesTable.instituteId
        })
        .from(classSubjectsTable)
        .innerJoin(classesTable, eq(classSubjectsTable.classId, classesTable.id))
        .where(eq(classSubjectsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Class subject mapping not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: You cannot delete class subjects for another institute");
    }

    const [allocCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(subjectAllocationsTable)
        .where(eq(subjectAllocationsTable.classSubjectId, id));

    if (Number(allocCount?.count || 0) > 0) {
        throw new ApiError(
            409,
            "Cannot remove this class subject because teachers are allocated to it"
        );
    }

    await db.delete(classSubjectsTable).where(eq(classSubjectsTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Class subject removed successfully"
    });
};

// ============================================================
// TEACHER ALLOCATIONS CRUD
// ============================================================

export const listAllocations = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveAcademicScope(req, q.instituteId);

    const conditions = [eq(subjectAllocationsTable.instituteId, targetInstituteId)];
    if (q.academicYearId) {
        conditions.push(eq(subjectAllocationsTable.academicYearId, Number(q.academicYearId)));
    }
    if (q.classId) {
        conditions.push(eq(subjectAllocationsTable.classId, Number(q.classId)));
    }
    if (q.sectionId) {
        conditions.push(eq(subjectAllocationsTable.sectionId, Number(q.sectionId)));
    }
    if (q.teacherId) {
        conditions.push(eq(subjectAllocationsTable.teacherId, Number(q.teacherId)));
    }

    const rows = await db
        .select({
            id: subjectAllocationsTable.id,
            academicYearId: subjectAllocationsTable.academicYearId,
            academicYearName: academicYearsTable.name,
            classId: subjectAllocationsTable.classId,
            className: classesTable.className,
            sectionId: subjectAllocationsTable.sectionId,
            sectionName: sectionsTable.name,
            classSubjectId: subjectAllocationsTable.classSubjectId,
            displayName: classSubjectsTable.displayName,
            subjectName: subjectsTable.name,
            subjectType: subjectsTable.type,
            teacherId: subjectAllocationsTable.teacherId,
            teacherName: sql<string>`concat(${staffTable.firstName}, ' ', ${staffTable.lastName})`,
            employeeCode: staffTable.employeeCode
        })
        .from(subjectAllocationsTable)
        .innerJoin(classesTable, eq(subjectAllocationsTable.classId, classesTable.id))
        .innerJoin(sectionsTable, eq(subjectAllocationsTable.sectionId, sectionsTable.id))
        .innerJoin(
            classSubjectsTable,
            eq(subjectAllocationsTable.classSubjectId, classSubjectsTable.id)
        )
        .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .innerJoin(
            academicYearsTable,
            eq(subjectAllocationsTable.academicYearId, academicYearsTable.id)
        )
        .leftJoin(staffTable, eq(subjectAllocationsTable.teacherId, staffTable.id))
        .where(and(...conditions))
        .orderBy(asc(classesTable.className), asc(sectionsTable.name), asc(subjectsTable.name));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched teacher allocations successfully",
        data: rows
    });
};

export const createAllocation = async (req: Request, res: Response) => {
    const { academicYearId, classId, sectionId, staffId, instituteId } = req.body;
    const classSubjectId = Number(req.body.classSubjectId || req.body.subjectId);
    const { targetInstituteId } = await resolveAcademicScope(req, instituteId);

    const [[cls], [sec], [cs], [year], [teacher]] = await Promise.all([
        db
            .select({ id: classesTable.id })
            .from(classesTable)
            .where(and(eq(classesTable.id, classId), eq(classesTable.instituteId, targetInstituteId)))
            .limit(1),
        db
            .select({ id: sectionsTable.id, classId: sectionsTable.classId })
            .from(sectionsTable)
            .where(eq(sectionsTable.id, sectionId))
            .limit(1),
        db
            .select({ id: classSubjectsTable.id, classId: classSubjectsTable.classId })
            .from(classSubjectsTable)
            .where(eq(classSubjectsTable.id, classSubjectId))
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
            .limit(1),
        db
            .select({ id: teacherProfileTable.id, staffId: teacherProfileTable.staffId })
            .from(teacherProfileTable)
            .where(
                and(
                    eq(teacherProfileTable.staffId, staffId),
                    eq(teacherProfileTable.instituteId, targetInstituteId)
                )
            )
            .limit(1)
    ]);

    if (!cls) throw new ApiError(404, "Class not found in this institute");
    if (!sec || sec.classId !== classId) {
        throw new ApiError(404, "Section does not belong to the selected class");
    }
    if (!cs || cs.classId !== classId) {
        throw new ApiError(404, "Class subject does not belong to the selected class");
    }
    if (!year) throw new ApiError(404, "Academic year not found in this institute");
    if (!teacher) {
        throw new ApiError(
            404,
            "Selected staff member is not registered as a teacher in this institute"
        );
    }

    const [dup] = await db
        .select({ id: subjectAllocationsTable.id })
        .from(subjectAllocationsTable)
        .where(
            and(
                eq(subjectAllocationsTable.academicYearId, academicYearId),
                eq(subjectAllocationsTable.classId, classId),
                eq(subjectAllocationsTable.sectionId, sectionId),
                eq(subjectAllocationsTable.classSubjectId, classSubjectId),
                eq(subjectAllocationsTable.teacherId, staffId)
            )
        )
        .limit(1);

    if (dup) {
        throw new ApiError(
            409,
            "This subject is already allocated to this teacher for the selected class and section"
        );
    }

    const [created] = await db
        .insert(subjectAllocationsTable)
        .values({
            academicYearId,
            instituteId: targetInstituteId,
            classId,
            sectionId,
            classSubjectId,
            teacherId: staffId
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Teacher allocated successfully",
        data: created
    });
};

export const deleteAllocation = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select()
        .from(subjectAllocationsTable)
        .where(eq(subjectAllocationsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Teacher allocation not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: You cannot delete allocations for another institute");
    }

    const [slotCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(timeTableSlotsTable)
        .where(eq(timeTableSlotsTable.subjectAllocationId, id));

    if (Number(slotCount?.count || 0) > 0) {
        throw new ApiError(
            409,
            "Cannot remove this allocation because it is used in the timetable"
        );
    }

    await db.delete(subjectAllocationsTable).where(eq(subjectAllocationsTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Teacher allocation removed successfully"
    });
};

// ============================================================
// TIMETABLE CRUD WITH CONFLICT DETECTION
// ============================================================

type TxClient = Pick<typeof db, "select">;

async function assertNoTimetableConflict(
    tx: TxClient,
    params: {
        instituteId: number;
        academicYearId: number;
        classId: number;
        sectionId: number;
        teacherId: number | null;
        dayOfWeek: string;
        startTime: string;
        endTime: string;
        roomNumber: string | null;
        excludeSlotId?: number;
    }
) {
    const existingSlots = await tx
        .select({
            id: timeTableSlotsTable.id,
            slotType: timeTableSlotsTable.slotType,
            label: timeTableSlotsTable.label,
            classId: timeTableSlotsTable.classId,
            className: classesTable.className,
            sectionId: timeTableSlotsTable.sectionId,
            sectionName: sectionsTable.name,
            startTime: timeTableSlotsTable.startTime,
            endTime: timeTableSlotsTable.endTime,
            roomNumber: timeTableSlotsTable.roomNumber,
            teacherId: subjectAllocationsTable.teacherId,
            teacherName: sql<string>`concat(${staffTable.firstName}, ' ', ${staffTable.lastName})`,
            subjectName: subjectsTable.name
        })
        .from(timeTableSlotsTable)
        .innerJoin(classesTable, eq(timeTableSlotsTable.classId, classesTable.id))
        .innerJoin(sectionsTable, eq(timeTableSlotsTable.sectionId, sectionsTable.id))
        .leftJoin(
            subjectAllocationsTable,
            eq(timeTableSlotsTable.subjectAllocationId, subjectAllocationsTable.id)
        )
        .leftJoin(
            classSubjectsTable,
            eq(subjectAllocationsTable.classSubjectId, classSubjectsTable.id)
        )
        .leftJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .leftJoin(staffTable, eq(subjectAllocationsTable.teacherId, staffTable.id))
        .where(
            and(
                eq(classesTable.instituteId, params.instituteId),
                eq(classesTable.academicYearId, params.academicYearId),
                eq(timeTableSlotsTable.dayOfWeek, params.dayOfWeek as any),
                ...(params.excludeSlotId ? [ne(timeTableSlotsTable.id, params.excludeSlotId)] : [])
            )
        );

    const normalizedNewRoom = params.roomNumber ? params.roomNumber.toLowerCase() : null;

    for (const slot of existingSlots) {
        const overlaps = params.startTime < slot.endTime && params.endTime > slot.startTime;
        if (!overlaps) continue;

        const existingLabel =
            slot.slotType === "SHORT_BREAK"
                ? slot.label || "Short Break"
                : slot.slotType === "LONG_BREAK"
                  ? slot.label || "Long Break"
                  : slot.subjectName || "Class Period";

        if (slot.sectionId === params.sectionId) {
            throw new ApiError(
                409,
                `Section conflict: Class ${slot.className}-${slot.sectionName} already has ${existingLabel} from ${slot.startTime} to ${slot.endTime}`
            );
        }

        if (slot.slotType === "CLASS" && params.teacherId && slot.teacherId === params.teacherId) {
            throw new ApiError(
                409,
                `Teacher conflict: ${slot.teacherName || "This teacher"} is already assigned to Class ${slot.className}-${slot.sectionName} (${existingLabel}) from ${slot.startTime} to ${slot.endTime}`
            );
        }

        if (
            slot.slotType === "CLASS" &&
            normalizedNewRoom &&
            slot.roomNumber &&
            slot.roomNumber.trim().toLowerCase() === normalizedNewRoom
        ) {
            throw new ApiError(
                409,
                `Room conflict: Room ${slot.roomNumber} is already booked by Class ${slot.className}-${slot.sectionName} from ${slot.startTime} to ${slot.endTime}`
            );
        }
    }
}

export const getTimetable = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId, roles, loggedInUserId, isSuperAdmin } =
        await resolveAcademicScope(req, q.instituteId);

    const conditions = [eq(classesTable.instituteId, targetInstituteId)];

    if (roles.includes("STUDENT") && !isSuperAdmin) {
        const [student] = await db
            .select({
                currentClassId: studentsTable.currentClassId,
                currentSectionId: studentsTable.currentSectionId
            })
            .from(studentsTable)
            .where(
                and(
                    eq(studentsTable.userId, loggedInUserId),
                    eq(studentsTable.instituteId, targetInstituteId)
                )
            )
            .limit(1);

        if (!student) {
            throw new ApiError(404, "Student profile not found");
        }
        conditions.push(eq(timeTableSlotsTable.classId, student.currentClassId));
        if (student.currentSectionId) {
            conditions.push(eq(timeTableSlotsTable.sectionId, student.currentSectionId));
        }
    } else {
        if (q.academicYearId) {
            conditions.push(eq(classesTable.academicYearId, Number(q.academicYearId)));
        }
        if (q.classId) {
            conditions.push(eq(timeTableSlotsTable.classId, Number(q.classId)));
        }
        if (q.sectionId) {
            conditions.push(eq(timeTableSlotsTable.sectionId, Number(q.sectionId)));
        }
        if (q.teacherId) {
            conditions.push(eq(subjectAllocationsTable.teacherId, Number(q.teacherId)));
        }
    }

    const slots = await db
        .select({
            id: timeTableSlotsTable.id,
            instituteId: classesTable.instituteId,
            academicYearId: classesTable.academicYearId,
            classId: timeTableSlotsTable.classId,
            className: classesTable.className,
            sectionId: timeTableSlotsTable.sectionId,
            sectionName: sectionsTable.name,
            dayOfWeek: timeTableSlotsTable.dayOfWeek,
            startTime: timeTableSlotsTable.startTime,
            endTime: timeTableSlotsTable.endTime,
            slotType: timeTableSlotsTable.slotType,
            label: timeTableSlotsTable.label,
            roomNumber: timeTableSlotsTable.roomNumber,
            subjectAllocationId: timeTableSlotsTable.subjectAllocationId,
            subjectName: subjectsTable.name,
            displayName: classSubjectsTable.displayName,
            subjectType: subjectsTable.type,
            teacherId: subjectAllocationsTable.teacherId,
            teacherName: sql<string>`concat(${staffTable.firstName}, ' ', ${staffTable.lastName})`
        })
        .from(timeTableSlotsTable)
        .innerJoin(classesTable, eq(timeTableSlotsTable.classId, classesTable.id))
        .innerJoin(sectionsTable, eq(timeTableSlotsTable.sectionId, sectionsTable.id))
        .leftJoin(
            subjectAllocationsTable,
            eq(timeTableSlotsTable.subjectAllocationId, subjectAllocationsTable.id)
        )
        .leftJoin(
            classSubjectsTable,
            eq(subjectAllocationsTable.classSubjectId, classSubjectsTable.id)
        )
        .leftJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
        .leftJoin(staffTable, eq(subjectAllocationsTable.teacherId, staffTable.id))
        .where(and(...conditions))
        .orderBy(asc(timeTableSlotsTable.dayOfWeek), asc(timeTableSlotsTable.startTime));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched timetable successfully",
        data: slots
    });
};

type TimetableTx = Pick<typeof db, "select" | "insert">;

async function resolveOrCreateAllocationInTx(
    tx: TimetableTx,
    params: {
        targetInstituteId: number;
        classId: number;
        sectionId: number;
        subjectAllocationId?: number;
        classSubjectId?: number;
        subjectId?: number;
        staffId?: number;
    }
) {
    if (params.subjectAllocationId) {
        const [allocation] = await tx
            .select({
                id: subjectAllocationsTable.id,
                instituteId: subjectAllocationsTable.instituteId,
                academicYearId: subjectAllocationsTable.academicYearId,
                classId: subjectAllocationsTable.classId,
                sectionId: subjectAllocationsTable.sectionId,
                teacherId: subjectAllocationsTable.teacherId
            })
            .from(subjectAllocationsTable)
            .where(eq(subjectAllocationsTable.id, params.subjectAllocationId))
            .limit(1);

        if (!allocation || allocation.instituteId !== params.targetInstituteId) {
            throw new ApiError(404, "Subject allocation not found in this institute");
        }
        if (allocation.classId !== params.classId || allocation.sectionId !== params.sectionId) {
            throw new ApiError(
                400,
                "Selected subject allocation does not belong to this class and section"
            );
        }
        return allocation;
    }

    if (!params.staffId || (!params.classSubjectId && !params.subjectId)) {
        throw new ApiError(400, "Select a subject and teacher for this period");
    }

    const [[cls], [sec], [staff]] = await Promise.all([
        tx
            .select({
                id: classesTable.id,
                academicYearId: classesTable.academicYearId
            })
            .from(classesTable)
            .where(
                and(
                    eq(classesTable.id, params.classId),
                    eq(classesTable.instituteId, params.targetInstituteId)
                )
            )
            .limit(1),
        tx
            .select({ id: sectionsTable.id, classId: sectionsTable.classId })
            .from(sectionsTable)
            .where(eq(sectionsTable.id, params.sectionId))
            .limit(1),
        tx
            .select({ id: staffTable.id })
            .from(staffTable)
            .where(
                and(
                    eq(staffTable.id, params.staffId),
                    eq(staffTable.instituteId, params.targetInstituteId)
                )
            )
            .limit(1)
    ]);

    if (!cls) throw new ApiError(404, "Class not found in this institute");
    if (!sec || sec.classId !== params.classId) {
        throw new ApiError(404, "Section does not belong to the selected class");
    }
    if (!staff) {
        throw new ApiError(404, "Selected teacher was not found in this institute");
    }

    // Resolve or auto-create classSubjectsTable row
    let resolvedClassSubjectId = params.classSubjectId;
    if (resolvedClassSubjectId) {
        const [cs] = await tx
            .select({ id: classSubjectsTable.id, classId: classSubjectsTable.classId })
            .from(classSubjectsTable)
            .where(eq(classSubjectsTable.id, resolvedClassSubjectId))
            .limit(1);
        if (!cs || cs.classId !== params.classId) {
            throw new ApiError(404, "Selected class subject does not belong to this class");
        }
    } else if (params.subjectId) {
        const [subject] = await tx
            .select({ id: subjectsTable.id, name: subjectsTable.name })
            .from(subjectsTable)
            .where(
                and(
                    eq(subjectsTable.id, params.subjectId),
                    eq(subjectsTable.instituteId, params.targetInstituteId)
                )
            )
            .limit(1);
        if (!subject) {
            throw new ApiError(404, "Selected subject not found in this institute");
        }

        const [existingCs] = await tx
            .select({ id: classSubjectsTable.id })
            .from(classSubjectsTable)
            .where(
                and(
                    eq(classSubjectsTable.classId, params.classId),
                    eq(classSubjectsTable.academicYearId, cls.academicYearId),
                    eq(classSubjectsTable.subjectId, subject.id)
                )
            )
            .limit(1);

        if (existingCs) {
            resolvedClassSubjectId = existingCs.id;
        } else {
            const [newCs] = await tx
                .insert(classSubjectsTable)
                .values({
                    classId: params.classId,
                    subjectId: subject.id,
                    academicYearId: cls.academicYearId,
                    displayName: subject.name,
                    isCompulsory: true,
                    isActive: true
                })
                .returning({ id: classSubjectsTable.id });
            resolvedClassSubjectId = newCs!.id;
        }
    }

    // Reuse existing allocation for this exact (year, class, section, classSubject, teacher)
    const [existingAlloc] = await tx
        .select({
            id: subjectAllocationsTable.id,
            instituteId: subjectAllocationsTable.instituteId,
            academicYearId: subjectAllocationsTable.academicYearId,
            classId: subjectAllocationsTable.classId,
            sectionId: subjectAllocationsTable.sectionId,
            teacherId: subjectAllocationsTable.teacherId
        })
        .from(subjectAllocationsTable)
        .where(
            and(
                eq(subjectAllocationsTable.academicYearId, cls.academicYearId),
                eq(subjectAllocationsTable.classId, params.classId),
                eq(subjectAllocationsTable.sectionId, params.sectionId),
                eq(subjectAllocationsTable.classSubjectId, resolvedClassSubjectId!),
                eq(subjectAllocationsTable.teacherId, params.staffId)
            )
        )
        .limit(1);

    if (existingAlloc) return existingAlloc;

    const [createdAlloc] = await tx
        .insert(subjectAllocationsTable)
        .values({
            academicYearId: cls.academicYearId,
            instituteId: params.targetInstituteId,
            classId: params.classId,
            sectionId: params.sectionId,
            classSubjectId: resolvedClassSubjectId!,
            teacherId: params.staffId
        })
        .returning({
            id: subjectAllocationsTable.id,
            instituteId: subjectAllocationsTable.instituteId,
            academicYearId: subjectAllocationsTable.academicYearId,
            classId: subjectAllocationsTable.classId,
            sectionId: subjectAllocationsTable.sectionId,
            teacherId: subjectAllocationsTable.teacherId
        });

    return createdAlloc!;
}

export const createTimetableSlot = async (req: Request, res: Response) => {
    const {
        classId,
        sectionId,
        dayOfWeek,
        startTime,
        endTime,
        slotType = "CLASS",
        label,
        subjectAllocationId,
        classSubjectId,
        subjectId,
        staffId,
        roomNumber,
        instituteId
    } = req.body;
    const { targetInstituteId } = await resolveAcademicScope(req, instituteId);
    const isBreak = slotType === "SHORT_BREAK" || slotType === "LONG_BREAK";
    const cleanRoom = isBreak ? null : normalizeRoom(roomNumber);
    const cleanLabel = isBreak
        ? (label && String(label).trim()) ||
          (slotType === "SHORT_BREAK" ? "Short Break" : "Long Break")
        : null;

    const created = await db.transaction(async (tx) => {
        let academicYearId: number;
        let resolvedAllocationId: number | null = null;
        let teacherId: number | null = null;

        if (isBreak) {
            const [cls] = await tx
                .select({
                    id: classesTable.id,
                    academicYearId: classesTable.academicYearId
                })
                .from(classesTable)
                .where(
                    and(
                        eq(classesTable.id, classId),
                        eq(classesTable.instituteId, targetInstituteId)
                    )
                )
                .limit(1);
            if (!cls) throw new ApiError(404, "Class not found in this institute");
            const [sec] = await tx
                .select({ id: sectionsTable.id, classId: sectionsTable.classId })
                .from(sectionsTable)
                .where(eq(sectionsTable.id, sectionId))
                .limit(1);
            if (!sec || sec.classId !== classId) {
                throw new ApiError(404, "Section does not belong to the selected class");
            }
            academicYearId = cls.academicYearId;
        } else {
            const allocation = await resolveOrCreateAllocationInTx(tx, {
                targetInstituteId,
                classId,
                sectionId,
                subjectAllocationId: subjectAllocationId ?? undefined,
                classSubjectId,
                subjectId,
                staffId
            });
            academicYearId = allocation.academicYearId;
            resolvedAllocationId = allocation.id;
            teacherId = allocation.teacherId;
        }

        await assertNoTimetableConflict(tx, {
            instituteId: targetInstituteId,
            academicYearId,
            classId,
            sectionId,
            teacherId,
            dayOfWeek,
            startTime,
            endTime,
            roomNumber: cleanRoom
        });

        const [slot] = await tx
            .insert(timeTableSlotsTable)
            .values({
                instituteId: targetInstituteId,
                academicYearId,
                classId,
                sectionId,
                dayOfWeek,
                startTime,
                endTime,
                slotType,
                label: cleanLabel,
                subjectAllocationId: resolvedAllocationId,
                roomNumber: cleanRoom
            })
            .returning();

        return slot;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: isBreak ? `${cleanLabel} added to timetable` : "Timetable period added successfully",
        data: created
    });
};

export const updateTimetableSlot = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const {
        dayOfWeek,
        startTime,
        endTime,
        slotType,
        label,
        subjectAllocationId,
        classSubjectId,
        subjectId,
        staffId,
        roomNumber
    } = req.body;
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
            .select({
                id: timeTableSlotsTable.id,
                classId: timeTableSlotsTable.classId,
                sectionId: timeTableSlotsTable.sectionId,
                dayOfWeek: timeTableSlotsTable.dayOfWeek,
                startTime: timeTableSlotsTable.startTime,
                endTime: timeTableSlotsTable.endTime,
                slotType: timeTableSlotsTable.slotType,
                label: timeTableSlotsTable.label,
                subjectAllocationId: timeTableSlotsTable.subjectAllocationId,
                roomNumber: timeTableSlotsTable.roomNumber,
                instituteId: classesTable.instituteId,
                academicYearId: classesTable.academicYearId
            })
            .from(timeTableSlotsTable)
            .innerJoin(classesTable, eq(timeTableSlotsTable.classId, classesTable.id))
            .where(eq(timeTableSlotsTable.id, id))
            .limit(1);

        if (!existing) throw new ApiError(404, "Timetable period not found");
        if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Forbidden: Cannot update timetable for another institute");
        }

        const nextSlotType = slotType ?? existing.slotType;
        const isBreak = nextSlotType === "SHORT_BREAK" || nextSlotType === "LONG_BREAK";
        const nextDay = dayOfWeek ?? existing.dayOfWeek;
        const nextStart = startTime ?? existing.startTime;
        const nextEnd = endTime ?? existing.endTime;
        if (nextEnd <= nextStart) {
            throw new ApiError(400, "End time must be after start time");
        }

        let resolvedAllocationId: number | null = null;
        let teacherId: number | null = null;
        let nextRoom: string | null = null;
        let nextLabel: string | null = null;

        if (isBreak) {
            nextLabel =
                label !== undefined
                    ? (label && String(label).trim()) ||
                      (nextSlotType === "SHORT_BREAK" ? "Short Break" : "Long Break")
                    : existing.label ||
                      (nextSlotType === "SHORT_BREAK" ? "Short Break" : "Long Break");
        } else {
            const allocation = await resolveOrCreateAllocationInTx(tx, {
                targetInstituteId: existing.instituteId,
                classId: existing.classId,
                sectionId: existing.sectionId,
                subjectAllocationId:
                    subjectAllocationId ||
                    (!staffId && !classSubjectId && !subjectId
                        ? existing.subjectAllocationId ?? undefined
                        : undefined),
                classSubjectId,
                subjectId,
                staffId
            });
            resolvedAllocationId = allocation.id;
            teacherId = allocation.teacherId;
            nextRoom =
                roomNumber !== undefined ? normalizeRoom(roomNumber) : existing.roomNumber;
        }

        await assertNoTimetableConflict(tx, {
            instituteId: existing.instituteId,
            academicYearId: existing.academicYearId,
            classId: existing.classId,
            sectionId: existing.sectionId,
            teacherId,
            dayOfWeek: nextDay,
            startTime: nextStart,
            endTime: nextEnd,
            roomNumber: nextRoom,
            excludeSlotId: id
        });

        const [row] = await tx
            .update(timeTableSlotsTable)
            .set({
                instituteId: existing.instituteId,
                academicYearId: existing.academicYearId,
                dayOfWeek: nextDay,
                startTime: nextStart,
                endTime: nextEnd,
                slotType: nextSlotType,
                label: nextLabel,
                subjectAllocationId: resolvedAllocationId,
                roomNumber: nextRoom,
                updatedAt: new Date()
            })
            .where(eq(timeTableSlotsTable.id, id))
            .returning();

        return row;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Timetable slot updated successfully",
        data: updated
    });
};

export const deleteTimetableSlot = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveAcademicScope(req);

    const [existing] = await db
        .select({
            id: timeTableSlotsTable.id,
            instituteId: classesTable.instituteId
        })
        .from(timeTableSlotsTable)
        .innerJoin(classesTable, eq(timeTableSlotsTable.classId, classesTable.id))
        .where(eq(timeTableSlotsTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Timetable period not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot delete timetable periods for another institute");
    }

    await db.delete(timeTableSlotsTable).where(eq(timeTableSlotsTable.id, id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Timetable period deleted successfully"
    });
};
