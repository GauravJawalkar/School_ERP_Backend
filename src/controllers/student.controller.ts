import type { Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { and, asc, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    admissionsTable,
    classesTable,
    instituteProfileTable,
    instituteSubscriptionsTable,
    parentsTable,
    rolesTable,
    sectionsTable,
    studentDocumentsTable,
    studentEnrollmentTable,
    studentFeeAssignmentsTable,
    studentParentMapTable,
    studentsTable,
    subscriptionPlansTable,
    userRoleTable,
    usersTable
} from "../models";
import { promoteSingleStudent, type PromotionType } from "../services/promotion.service";
import { getNextYearClass, getSameLevelNextYearClass } from "../utils/promotion.utils";
import { getLoggedInUserDetails } from "../services/auth.service";
import { sendFirstTimeCredentialsEmail } from "../helpers/firstTimeLoginEmail";
import { ApiError } from "../utils/ApiError";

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

function generateTempPassword(): string {
    return crypto.randomBytes(6).toString("base64url").slice(0, 10) + "A1!";
}

function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    // Guard against spreadsheet formula injection
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
}

// 1. GET /api/v1/student — List with server-side filters & pagination
const getStuentsForSchool = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const [instituteExists] = await db
        .select({ id: instituteProfileTable.id })
        .from(instituteProfileTable)
        .where(eq(instituteProfileTable.id, targetInstituteId))
        .limit(1);

    if (!instituteExists) {
        throw new ApiError(404, "Institute not found");
    }

    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 15));
    const offset = (page - 1) * limit;

    const filters = [eq(studentsTable.instituteId, targetInstituteId)];

    const statusParam = q.status ? String(q.status).toUpperCase() : "ACTIVE";
    if (statusParam !== "ALL") {
        filters.push(eq(studentsTable.status, statusParam as any));
    }

    if (q.classId) {
        filters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }

    if (q.sectionId) {
        filters.push(eq(studentsTable.currentSectionId, Number(q.sectionId)));
    }

    if (q.gender) {
        filters.push(eq(studentsTable.gender, String(q.gender).toUpperCase() as any));
    }

    if (q.search && String(q.search).trim()) {
        const pattern = `%${String(q.search).trim()}%`;
        filters.push(
            or(
                ilike(studentsTable.firstName, pattern),
                ilike(studentsTable.lastName, pattern),
                ilike(usersTable.email, pattern),
                ilike(usersTable.phone, pattern),
                ilike(parentsTable.primaryPhone, pattern),
                sql`CAST(${studentsTable.admissionNo} AS TEXT) ILIKE ${pattern}`,
                sql`CAST(${studentsTable.rollNo} AS TEXT) ILIKE ${pattern}`
            )!
        );
    }

    const whereClause = and(...filters);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`COUNT(DISTINCT ${studentsTable.id})::int` })
            .from(studentsTable)
            .leftJoin(usersTable, eq(studentsTable.userId, usersTable.id))
            .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
            .where(whereClause),
        db
            .select({
                id: studentsTable.id,
                userId: studentsTable.userId,
                instituteId: studentsTable.instituteId,
                admissionNo: studentsTable.admissionNo,
                firstName: studentsTable.firstName,
                lastName: studentsTable.lastName,
                DOB: studentsTable.DOB,
                gender: studentsTable.gender,
                category: studentsTable.category,
                status: studentsTable.status,
                rollNo: studentsTable.rollNo,
                currentClassId: studentsTable.currentClassId,
                currentSectionId: studentsTable.currentSectionId,
                className: classesTable.className,
                sectionName: sectionsTable.name,
                email: usersTable.email,
                phone: usersTable.phone,
                profileImage: usersTable.profileImage,
                isActive: usersTable.isActive,
                fatherName: parentsTable.fatherName,
                motherName: parentsTable.motherName,
                primaryPhone: parentsTable.primaryPhone,
                createdAt: usersTable.createdAt
            })
            .from(studentsTable)
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .leftJoin(usersTable, eq(studentsTable.userId, usersTable.id))
            .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
            .where(whereClause)
            .orderBy(asc(classesTable.className), asc(studentsTable.rollNo), asc(studentsTable.firstName))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Students fetched successfully",
        data: rows,
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit))
        }
    });
};

// 2. GET /api/v1/student/export — CSV export
const exportStudentsCsv = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const filters = [eq(studentsTable.instituteId, targetInstituteId)];
    const statusParam = q.status ? String(q.status).toUpperCase() : "ACTIVE";
    if (statusParam !== "ALL") {
        filters.push(eq(studentsTable.status, statusParam as any));
    }
    if (q.classId) {
        filters.push(eq(studentsTable.currentClassId, Number(q.classId)));
    }
    if (q.sectionId) {
        filters.push(eq(studentsTable.currentSectionId, Number(q.sectionId)));
    }

    const rows = await db
        .select({
            id: studentsTable.id,
            admissionNo: studentsTable.admissionNo,
            rollNo: studentsTable.rollNo,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            gender: studentsTable.gender,
            DOB: studentsTable.DOB,
            category: studentsTable.category,
            status: studentsTable.status,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            email: usersTable.email,
            phone: usersTable.phone,
            fatherName: parentsTable.fatherName,
            motherName: parentsTable.motherName,
            primaryPhone: parentsTable.primaryPhone,
            city: parentsTable.city,
            state: parentsTable.state
        })
        .from(studentsTable)
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .leftJoin(usersTable, eq(studentsTable.userId, usersTable.id))
        .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
        .where(and(...filters))
        .orderBy(asc(classesTable.className), asc(studentsTable.rollNo), asc(studentsTable.firstName));

    const headers = [
        "Student ID",
        "Admission No",
        "Roll No",
        "First Name",
        "Last Name",
        "Gender",
        "DOB",
        "Category",
        "Status",
        "Class",
        "Section",
        "Email",
        "Phone",
        "Father Name",
        "Mother Name",
        "Parent Phone",
        "City",
        "State"
    ];

    const lines = [
        headers.map(csvCell).join(","),
        ...rows.map((r) =>
            [
                r.id,
                r.admissionNo,
                r.rollNo,
                r.firstName,
                r.lastName,
                r.gender,
                r.DOB,
                r.category,
                r.status,
                r.className,
                r.sectionName,
                r.email,
                r.phone,
                r.fatherName,
                r.motherName,
                r.primaryPhone,
                r.city,
                r.state
            ]
                .map(csvCell)
                .join(",")
        )
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="students-${Date.now()}.csv"`);
    return res.status(200).send(lines.join("\n"));
};

// 3. GET /api/v1/student/:studentId/getProfile — Single enriched profile object
const getStudentProfile = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { isSuperAdmin, loggedInUserId, roles, targetInstituteId } = await resolveScope(
        req,
        q.instituteId
    );

    const [student] = await db
        .select({
            id: studentsTable.id,
            userId: studentsTable.userId,
            instituteId: studentsTable.instituteId,
            schoolSlug: instituteProfileTable.slug,
            admissionNo: studentsTable.admissionNo,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            DOB: studentsTable.DOB,
            gender: studentsTable.gender,
            category: studentsTable.category,
            status: studentsTable.status,
            rollNo: studentsTable.rollNo,
            currentClassId: studentsTable.currentClassId,
            currentSectionId: studentsTable.currentSectionId,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            email: usersTable.email,
            phone: usersTable.phone,
            profileImage: usersTable.profileImage,
            isActive: usersTable.isActive,
            createdAt: usersTable.createdAt
        })
        .from(studentsTable)
        .leftJoin(instituteProfileTable, eq(studentsTable.instituteId, instituteProfileTable.id))
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .leftJoin(usersTable, eq(studentsTable.userId, usersTable.id))
        .where(
            and(
                eq(studentsTable.id, studentId),
                ...(isSuperAdmin ? [] : [eq(studentsTable.instituteId, targetInstituteId)])
            )
        )
        .limit(1);

    if (!student) {
        throw new ApiError(404, "Student not found in this institute");
    }

    // If caller is strictly STUDENT role, restrict to own profile
    if (roles.length === 1 && roles[0] === "STUDENT" && student.userId !== loggedInUserId) {
        throw new ApiError(403, "Access denied");
    }

    const [parentRows, enrollmentHistory, documents, feeSummaryRows] = await Promise.all([
        db
            .select()
            .from(parentsTable)
            .where(eq(parentsTable.studentId, studentId))
            .limit(1),
        db
            .select({
                id: studentEnrollmentTable.id,
                classId: studentEnrollmentTable.classId,
                className: classesTable.className,
                sectionId: studentEnrollmentTable.sectionId,
                sectionName: sectionsTable.name,
                academicYearId: studentEnrollmentTable.academicYearId,
                academicYearName: academicYearsTable.name,
                rollNo: studentEnrollmentTable.rollNo,
                enrollmentDate: studentEnrollmentTable.enrollmentDate,
                status: studentEnrollmentTable.status,
                exitDate: studentEnrollmentTable.exitDate,
                exitReason: studentEnrollmentTable.exitReason
            })
            .from(studentEnrollmentTable)
            .leftJoin(classesTable, eq(studentEnrollmentTable.classId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentEnrollmentTable.sectionId, sectionsTable.id))
            .leftJoin(academicYearsTable, eq(studentEnrollmentTable.academicYearId, academicYearsTable.id))
            .where(eq(studentEnrollmentTable.studentId, studentId))
            .orderBy(desc(studentEnrollmentTable.enrollmentDate), desc(studentEnrollmentTable.id)),
        db
            .select()
            .from(studentDocumentsTable)
            .where(eq(studentDocumentsTable.studentId, studentId))
            .orderBy(desc(studentDocumentsTable.uploadedAt)),
        db
            .select({
                totalAssigned: sql<number>`COALESCE(SUM(${studentFeeAssignmentsTable.effectiveAmount}::numeric), 0)::float`,
                count: sql<number>`COUNT(*)::int`
            })
            .from(studentFeeAssignmentsTable)
            .where(eq(studentFeeAssignmentsTable.studentId, studentId))
    ]);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Student profile fetched successfully",
        data: {
            ...student,
            parent: parentRows[0] || null,
            enrollmentHistory,
            documents,
            feeSummary: {
                totalAssigned: Number(feeSummaryRows[0]?.totalAssigned || 0),
                assignmentCount: Number(feeSummaryRows[0]?.count || 0)
            }
        }
    });
};

// 4. GET /api/v1/student/class/:classId or /section/:sectionId
const getStudentsByClassOrSection = async (req: Request, res: Response) => {
    const { classId, sectionId } = req.params;
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const filters = [
        eq(studentsTable.instituteId, targetInstituteId),
        eq(studentsTable.status, "ACTIVE")
    ];

    if (classId) {
        filters.push(eq(studentsTable.currentClassId, Number(classId)));
    }
    if (sectionId) {
        filters.push(eq(studentsTable.currentSectionId, Number(sectionId)));
    }

    const students = await db
        .select({
            id: studentsTable.id,
            admissionNo: studentsTable.admissionNo,
            firstName: studentsTable.firstName,
            lastName: studentsTable.lastName,
            rollNumber: studentsTable.rollNo,
            gender: studentsTable.gender,
            primaryPhone: parentsTable.primaryPhone,
            fatherName: parentsTable.fatherName
        })
        .from(studentsTable)
        .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
        .where(and(...filters))
        .orderBy(asc(studentsTable.rollNo));

    return res.status(200).json({
        success: true,
        count: students.length,
        data: students
    });
};

// Shared internal transactional creator (used by both createStudent and bulkImportStudents)
async function insertStudentRecord(
    payload: any,
    instituteId: number,
    studentRoleId: number
): Promise<{ student: any; temporaryPassword: string }> {
    const tempPassword = payload.password || generateTempPassword();
    const saltRounds = Number(process.env.SALT_ROUNDS || 10);
    const passwordHash = bcrypt.hashSync(tempPassword, saltRounds);

    const student = await db.transaction(async (tx) => {
        // Check email uniqueness inside tx
        const [existingUser] = await tx
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(eq(usersTable.email, payload.email))
            .limit(1);

        if (existingUser) {
            throw new ApiError(409, `Email "${payload.email}" is already registered`);
        }

        // Verify class belongs to institute
        const [targetClass] = await tx
            .select()
            .from(classesTable)
            .where(
                and(
                    eq(classesTable.id, Number(payload.currentClassId)),
                    eq(classesTable.instituteId, instituteId)
                )
            )
            .limit(1);

        if (!targetClass) {
            throw new ApiError(404, `Class ${payload.currentClassId} not found in this institute`);
        }

        // Verify academic year belongs to institute
        const [targetYear] = await tx
            .select({ id: academicYearsTable.id })
            .from(academicYearsTable)
            .where(
                and(
                    eq(academicYearsTable.id, Number(payload.academicYearId)),
                    eq(academicYearsTable.instituteId, instituteId)
                )
            )
            .limit(1);

        if (!targetYear) {
            throw new ApiError(404, `Academic year ${payload.academicYearId} not found in this institute`);
        }

        let sectionId: number | null = payload.currentSectionId
            ? Number(payload.currentSectionId)
            : null;
        if (sectionId) {
            const [sec] = await tx
                .select({ id: sectionsTable.id, classId: sectionsTable.classId })
                .from(sectionsTable)
                .where(eq(sectionsTable.id, sectionId))
                .limit(1);

            if (!sec || sec.classId !== targetClass.id) {
                throw new ApiError(400, "Selected section does not belong to the selected class");
            }
        }

        // 1. Create login user
        const [newUser] = await tx
            .insert(usersTable)
            .values({
                firstName: payload.firstName,
                lastName: payload.lastName,
                instituteId,
                email: payload.email,
                phone: payload.phone,
                gender: payload.gender,
                password_hash: passwordHash,
                isActive: true
            })
            .returning({ id: usersTable.id, email: usersTable.email });

        if (!newUser) {
            throw new ApiError(500, "Failed to create student user account");
        }

        // 2. Assign STUDENT role
        await tx.insert(userRoleTable).values({
            userId: newUser.id,
            roleId: studentRoleId,
            assignedBy: newUser.id
        });

        // 3. Create student record
        const [newStudent] = await tx
            .insert(studentsTable)
            .values({
                instituteId,
                admissionNo: payload.admissionNo ?? null,
                userId: newUser.id,
                firstName: payload.firstName,
                lastName: payload.lastName,
                DOB: payload.DOB,
                gender: payload.gender,
                currentClassId: targetClass.id,
                currentSectionId: sectionId,
                category: payload.category ?? null,
                status: "ACTIVE",
                rollNo: payload.rollNo ?? null
            })
            .returning();

        if (!newStudent) {
            throw new ApiError(500, "Failed to create student profile");
        }

        // 4. Create parent record & map
        const [parent] = await tx
            .insert(parentsTable)
            .values({
                studentId: newStudent.id,
                instituteId,
                fatherName: payload.fatherName,
                fatherPhone: payload.fatherPhone ?? null,
                fatherEmail: payload.fatherEmail ?? null,
                motherName: payload.motherName,
                motherPhone: payload.motherPhone ?? null,
                motherEmail: payload.motherEmail ?? null,
                guardianName: payload.guardianName ?? null,
                guardianRelation: payload.guardianRelation ?? null,
                guardianPhone: payload.guardianPhone ?? null,
                guardianEmail: payload.guardianEmail ?? null,
                primaryPhone: payload.primaryPhone,
                whatsAppNo: payload.whatsAppNo ?? null,
                address: payload.address,
                city: payload.city ?? null,
                state: payload.state ?? null,
                pincode: payload.pincode ?? null
            })
            .returning({ id: parentsTable.id });

        if (parent) {
            await tx.insert(studentParentMapTable).values({
                studentId: newStudent.id,
                parentId: parent.id,
                relation: "FATHER",
                isEmergencyContact: true
            });
        }

        // 5. Initial enrollment record
        await tx.insert(studentEnrollmentTable).values({
            studentId: newStudent.id,
            classId: targetClass.id,
            sectionId,
            academicYearId: targetYear.id,
            rollNo: payload.rollNo ?? null,
            enrollmentDate: new Date().toISOString().split("T")[0]!,
            status: "ACTIVE"
        });

        return newStudent;
    });

    return { student, temporaryPassword: tempPassword };
}

// 5. POST /api/v1/student — Direct enrollment
const createStudent = async (req: Request, res: Response) => {
    const { targetInstituteId } = await resolveScope(req, req.body.instituteId);

    const [studentRole] = await db
        .select({ id: rolesTable.id })
        .from(rolesTable)
        .where(eq(rolesTable.name, "STUDENT"))
        .limit(1);

    if (!studentRole) {
        throw new ApiError(500, "STUDENT role is not seeded in the database");
    }

    const { student, temporaryPassword } = await insertStudentRecord(
        req.body,
        targetInstituteId,
        studentRole.id
    );

    // Non-blocking welcome email
    sendFirstTimeCredentialsEmail({
        parentEmail: req.body.fatherEmail || req.body.email,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        temporaryPassword,
        instituteId: targetInstituteId
    }).catch((err) => console.error("Welcome email error:", err?.message || err));

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Student enrolled successfully",
        data: student
    });
};

// 6. POST /api/v1/student/bulk-import — Skip duplicates/invalid rows & report per-row errors
const bulkImportStudents = async (req: Request, res: Response) => {
    const { isSuperAdmin, targetInstituteId } = await resolveScope(req, req.body.instituteId);
    const { academicYearId, rows } = req.body as { academicYearId: number; rows: any[] };

    // Seat limit pre-check for non-super-admins
    if (!isSuperAdmin) {
        const [sub] = await db
            .select({ maxStudents: subscriptionPlansTable.maxStudents })
            .from(instituteSubscriptionsTable)
            .innerJoin(
                subscriptionPlansTable,
                eq(instituteSubscriptionsTable.planId, subscriptionPlansTable.id)
            )
            .where(
                and(
                    eq(instituteSubscriptionsTable.instituteId, targetInstituteId),
                    eq(instituteSubscriptionsTable.status, "ACTIVE")
                )
            )
            .limit(1);

        if (sub && sub.maxStudents !== -1) {
            const [cnt] = await db
                .select({ count: sql<number>`COUNT(*)::int` })
                .from(studentsTable)
                .where(eq(studentsTable.instituteId, targetInstituteId));
            const current = Number(cnt?.count || 0);
            const remaining = Math.max(0, sub.maxStudents - current);
            if (rows.length > remaining) {
                throw new ApiError(
                    403,
                    `Bulk import exceeds plan student limit. Remaining seats: ${remaining}, rows submitted: ${rows.length}.`
                );
            }
        }
    }

    const [studentRole] = await db
        .select({ id: rolesTable.id })
        .from(rolesTable)
        .where(eq(rolesTable.name, "STUDENT"))
        .limit(1);

    if (!studentRole) {
        throw new ApiError(500, "STUDENT role is not seeded in the database");
    }

    const succeeded: Array<{ rowIndex: number; studentId: number; email: string }> = [];
    const failed: Array<{ rowIndex: number; email: string; reason: string }> = [];

    for (let i = 0; i < rows.length; i++) {
        const row = { ...rows[i], academicYearId: rows[i].academicYearId || academicYearId };
        try {
            const { student } = await insertStudentRecord(
                row,
                targetInstituteId,
                studentRole.id
            );
            succeeded.push({ rowIndex: i + 1, studentId: student.id, email: row.email });
        } catch (err: any) {
            failed.push({
                rowIndex: i + 1,
                email: row.email || "—",
                reason: err?.message || "Failed to import row"
            });
        }
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Imported ${succeeded.length} student(s). ${failed.length} skipped.`,
        data: {
            importedCount: succeeded.length,
            failedCount: failed.length,
            succeeded,
            failed
        }
    });
};

// 7. POST /api/v1/student/:studentId/transfer — Transactional + tenant-isolated
const transferStudent = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const { newSectionId, reason, instituteId: bodyInstId } = req.body;
    const { isSuperAdmin, targetInstituteId } = await resolveScope(req, bodyInstId);

    const result = await db.transaction(async (tx) => {
        const [student] = await tx
            .select()
            .from(studentsTable)
            .where(eq(studentsTable.id, studentId))
            .limit(1);

        if (!student) {
            throw new ApiError(404, "Student not found");
        }

        if (!isSuperAdmin && student.instituteId !== targetInstituteId) {
            throw new ApiError(403, "Access denied. Student belongs to another institute.");
        }

        const [newSection] = await tx
            .select({
                id: sectionsTable.id,
                classId: sectionsTable.classId,
                name: sectionsTable.name,
                classInstituteId: classesTable.instituteId
            })
            .from(sectionsTable)
            .innerJoin(classesTable, eq(sectionsTable.classId, classesTable.id))
            .where(eq(sectionsTable.id, Number(newSectionId)))
            .limit(1);

        if (!newSection) {
            throw new ApiError(404, "Target section not found");
        }

        if (newSection.classInstituteId !== student.instituteId) {
            throw new ApiError(403, "Target section belongs to another institute");
        }

        if (!newSection.classId) {
            throw new ApiError(400, "Target section is not linked to a class");
        }

        const targetClassId = newSection.classId;

        await tx
            .update(studentsTable)
            .set({
                currentSectionId: newSection.id,
                currentClassId: targetClassId
            })
            .where(eq(studentsTable.id, studentId));

        await tx
            .update(studentEnrollmentTable)
            .set({
                sectionId: newSection.id,
                classId: targetClassId,
                updatedAt: new Date()
            })
            .where(
                and(
                    eq(studentEnrollmentTable.studentId, studentId),
                    eq(studentEnrollmentTable.status, "ACTIVE")
                )
            );

        if (student.admissionNo) {
            await tx
                .update(admissionsTable)
                .set({ classId: targetClassId })
                .where(
                    and(
                        eq(admissionsTable.id, Number(student.admissionNo)),
                        eq(admissionsTable.applicationStatus, "APPROVED")
                    )
                );
        }

        return {
            studentId,
            newSectionId: newSection.id,
            newClassId: newSection.classId,
            reason: reason || "Section transfer"
        };
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Student transferred successfully",
        data: result
    });
};

// 8. PUT /api/v1/student/:studentId/update — Handles null/0 rollNo & parent updates
const updateStudent = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const { isSuperAdmin, targetInstituteId } = await resolveScope(req, req.body.instituteId);

    const {
        firstName,
        lastName,
        DOB,
        gender,
        category,
        rollNumber,
        phone,
        fatherName,
        motherName,
        primaryPhone,
        address,
        city,
        state,
        pincode,
        whatsAppNo
    } = req.body;

    const updatedStudent = await db.transaction(async (tx) => {
        const [existingStudent] = await tx
            .select()
            .from(studentsTable)
            .where(
                and(
                    eq(studentsTable.id, studentId),
                    ...(isSuperAdmin ? [] : [eq(studentsTable.instituteId, targetInstituteId)])
                )
            )
            .limit(1);

        if (!existingStudent) {
            throw new ApiError(404, "Student not found");
        }

        const nextRollNo: number | null =
            rollNumber !== undefined ? rollNumber : existingStudent.rollNo;

        if (typeof nextRollNo === "number" && existingStudent.currentSectionId) {
            const [dupRoll] = await tx
                .select({ id: studentsTable.id })
                .from(studentsTable)
                .where(
                    and(
                        eq(studentsTable.instituteId, existingStudent.instituteId),
                        eq(studentsTable.currentClassId, existingStudent.currentClassId),
                        eq(studentsTable.currentSectionId, existingStudent.currentSectionId),
                        eq(studentsTable.rollNo, nextRollNo),
                        eq(studentsTable.status, "ACTIVE"),
                        ne(studentsTable.id, studentId)
                    )
                )
                .limit(1);

            if (dupRoll) {
                throw new ApiError(
                    409,
                    `Roll number ${nextRollNo} is already assigned to another student in this section.`
                );
            }
        }

        const [updated] = await tx
            .update(studentsTable)
            .set({
                firstName: firstName ?? existingStudent.firstName,
                lastName: lastName ?? existingStudent.lastName,
                DOB: DOB ?? existingStudent.DOB,
                gender: gender ?? existingStudent.gender,
                category: category !== undefined ? category : existingStudent.category,
                rollNo: nextRollNo
            })
            .where(eq(studentsTable.id, studentId))
            .returning();

        // Sync basic user fields
        if (firstName !== undefined || lastName !== undefined || phone !== undefined || gender !== undefined) {
            await tx
                .update(usersTable)
                .set({
                    ...(firstName !== undefined ? { firstName } : {}),
                    ...(lastName !== undefined ? { lastName } : {}),
                    ...(phone !== undefined ? { phone } : {}),
                    ...(gender !== undefined ? { gender } : {}),
                    updatedAt: new Date()
                })
                .where(eq(usersTable.id, existingStudent.userId));
        }

        // Update parent details if supplied
        const parentUpdates: Record<string, any> = {};
        if (fatherName !== undefined) parentUpdates.fatherName = fatherName;
        if (motherName !== undefined) parentUpdates.motherName = motherName;
        if (primaryPhone !== undefined) parentUpdates.primaryPhone = primaryPhone;
        if (address !== undefined) parentUpdates.address = address;
        if (city !== undefined) parentUpdates.city = city;
        if (state !== undefined) parentUpdates.state = state;
        if (pincode !== undefined) parentUpdates.pincode = pincode;
        if (whatsAppNo !== undefined) parentUpdates.whatsAppNo = whatsAppNo;

        if (Object.keys(parentUpdates).length > 0) {
            parentUpdates.updatedAt = new Date();
            await tx
                .update(parentsTable)
                .set(parentUpdates)
                .where(eq(parentsTable.studentId, studentId));
        }

        return updated;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Student updated successfully",
        data: updatedStudent
    });
};

// 9. PATCH /api/v1/student/:studentId/status — Soft lifecycle management
const updateStudentStatus = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const { status, reason, instituteId: bodyInstId } = req.body;
    const { isSuperAdmin, targetInstituteId } = await resolveScope(req, bodyInstId);

    const updated = await db.transaction(async (tx) => {
        const [student] = await tx
            .select()
            .from(studentsTable)
            .where(
                and(
                    eq(studentsTable.id, studentId),
                    ...(isSuperAdmin ? [] : [eq(studentsTable.instituteId, targetInstituteId)])
                )
            )
            .limit(1);

        if (!student) {
            throw new ApiError(404, "Student not found");
        }

        const [nextStudent] = await tx
            .update(studentsTable)
            .set({ status })
            .where(eq(studentsTable.id, studentId))
            .returning();

        // Sync user login active state
        await tx
            .update(usersTable)
            .set({ isActive: status === "ACTIVE", updatedAt: new Date() })
            .where(eq(usersTable.id, student.userId));

        if (status !== "ACTIVE") {
            const enrollStatus = status === "WITHDRAWN" ? "WITHDRAWN" : status === "TRANSFRRED" ? "TRANSFERRED" : "COMPLETED";
            await tx
                .update(studentEnrollmentTable)
                .set({
                    status: enrollStatus,
                    exitDate: new Date().toISOString().split("T")[0]!,
                    exitReason: reason || `Status changed to ${status}`,
                    updatedAt: new Date()
                })
                .where(
                    and(
                        eq(studentEnrollmentTable.studentId, studentId),
                        eq(studentEnrollmentTable.status, "ACTIVE")
                    )
                );
        }

        return nextStudent;
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Student status updated to ${status}`,
        data: updated
    });
};

// 10. POST /api/v1/student/:studentId/promote — Tenant-isolated + transactional
const autoPromoteStudent = async (req: Request, res: Response) => {
    const studentId = Number(req.params.studentId);
    const {
        targetAcademicYearId,
        targetClassId,
        targetSectionId,
        promotionType = "PROMOTED" as PromotionType,
        instituteId: bodyInstId
    } = req.body;
    const { isSuperAdmin, targetInstituteId } = await resolveScope(req, bodyInstId);

    const [student] = await db
        .select({
            id: studentsTable.id,
            instituteId: studentsTable.instituteId,
            currentClassId: studentsTable.currentClassId
        })
        .from(studentsTable)
        .where(eq(studentsTable.id, studentId))
        .limit(1);

    if (!student) {
        throw new ApiError(404, "Student not found");
    }

    if (!isSuperAdmin && student.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Access denied. Student belongs to another institute.");
    }

    let finalTargetClassId = targetClassId;
    if (!finalTargetClassId) {
        finalTargetClassId =
            promotionType === "PROMOTED"
                ? await getNextYearClass(student.currentClassId, targetAcademicYearId)
                : await getSameLevelNextYearClass(student.currentClassId, targetAcademicYearId);

        if (!finalTargetClassId) {
            throw new ApiError(400, "Could not determine target class for the selected academic year");
        }
    }

    const result = await promoteSingleStudent({
        studentId,
        targetAcademicYearId,
        targetClassId: finalTargetClassId,
        targetSectionId: targetSectionId ?? undefined,
        promotionType,
        instituteId: targetInstituteId,
        isSuperAdmin
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Student ${promotionType.toLowerCase()} successfully`,
        data: result
    });
};

// 11. POST /api/v1/student/bulk-promote
const bulkPromoteStudents = async (req: Request, res: Response) => {
    const {
        studentIds,
        targetAcademicYearId,
        targetClassId,
        targetSectionId,
        promotionType = "PROMOTED" as PromotionType,
        instituteId: bodyInstId
    } = req.body;
    const { isSuperAdmin, targetInstituteId } = await resolveScope(req, bodyInstId);

    const succeeded: any[] = [];
    const failed: Array<{ studentId: number; reason: string }> = [];

    for (const studentId of studentIds as number[]) {
        try {
            const [student] = await db
                .select({
                    id: studentsTable.id,
                    instituteId: studentsTable.instituteId,
                    currentClassId: studentsTable.currentClassId
                })
                .from(studentsTable)
                .where(eq(studentsTable.id, studentId))
                .limit(1);

            if (!student) {
                throw new ApiError(404, "Student not found");
            }
            if (!isSuperAdmin && student.instituteId !== targetInstituteId) {
                throw new ApiError(403, "Student belongs to another institute");
            }

            let resolvedClassId = targetClassId;
            if (!resolvedClassId) {
                resolvedClassId =
                    promotionType === "PROMOTED"
                        ? await getNextYearClass(student.currentClassId, targetAcademicYearId)
                        : await getSameLevelNextYearClass(student.currentClassId, targetAcademicYearId);
            }

            if (!resolvedClassId) {
                throw new ApiError(400, "Could not determine target class");
            }

            const result = await promoteSingleStudent({
                studentId,
                targetAcademicYearId,
                targetClassId: resolvedClassId,
                targetSectionId: targetSectionId ?? undefined,
                promotionType,
                instituteId: targetInstituteId,
                isSuperAdmin
            });
            succeeded.push(result);
        } catch (err: any) {
            failed.push({
                studentId,
                reason: err?.message || "Failed to promote student"
            });
        }
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Processed ${studentIds.length} student(s): ${succeeded.length} succeeded, ${failed.length} failed.`,
        data: { succeeded, failed }
    });
};

export {
    getStudentProfile,
    getStuentsForSchool,
    getStudentsByClassOrSection,
    exportStudentsCsv,
    createStudent,
    bulkImportStudents,
    transferStudent,
    updateStudent,
    updateStudentStatus,
    autoPromoteStudent,
    bulkPromoteStudents
};
