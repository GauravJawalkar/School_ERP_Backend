import type { Request, Response } from "express";
import { db } from "../db";
import {
    usersTable,
    staffTable,
    teacherProfileTable,
    rolesTable,
    userRoleTable,
    instituteProfileTable,
    sectionsTable,
    classesTable,
    subjectsTable,
    classSubjectsTable,
    subjectAllocationsTable,
    academicYearsTable
} from "../models";
import { and, asc, eq, inArray, isNotNull, or, ilike, sql } from "drizzle-orm";
import bcrypt from "bcrypt";
import { getLoggedInUserDetails } from "../services/auth.service";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

// 1. Get all teachers with profile details
export const getTeachers = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, roles } = await getLoggedInUserDetails(req);
        const isSuperAdmin = roles.includes("SUPER_ADMIN");
        let targetInstituteId = loggedInInstId;

        const schoolSlug = (req.query.schoolSlug || req.query.instituteSlug || req.query.slug) as string | undefined;
        const queryInstId = req.query.instituteId ? Number(req.query.instituteId) : undefined;

        if (queryInstId && !isNaN(queryInstId)) {
            targetInstituteId = queryInstId;
        } else if (schoolSlug) {
            const [inst] = await db
                .select({ id: instituteProfileTable.id })
                .from(instituteProfileTable)
                .where(eq(instituteProfileTable.slug, schoolSlug))
                .limit(1);
            if (inst) {
                targetInstituteId = inst.id;
            }
        }

        if (!targetInstituteId || isNaN(targetInstituteId)) {
            return res.status(400).json({
                success: false,
                message: "Valid institute identifier (schoolSlug or instituteId) is required",
                status: 400
            });
        }

        if (!isSuperAdmin) {
            if (!loggedInInstId) {
                return res.status(403).json({
                    success: false,
                    message: "User is not associated with an institute",
                    status: 403
                });
            }
            targetInstituteId = loggedInInstId;
        }

        const { page, limit, offset } = parsePaginationParams(req.query as Record<string, any>, {
            defaultLimit: 15,
            maxLimit: 100,
            allowAll: true
        });

        const conditions = [
            eq(staffTable.instituteId, targetInstituteId),
            or(
                sql`EXISTS (
                    SELECT 1 FROM "userRoleTable" ur
                    INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                    WHERE ur."userId" = ${usersTable.id} AND r.name = 'TEACHER'
                )`,
                isNotNull(teacherProfileTable.id),
                ilike(staffTable.designation, "%Teacher%")
            )!
        ];

        const statusFilter = String(req.query.status || "ALL").toUpperCase();
        if (statusFilter === "ACTIVE") {
            conditions.push(eq(usersTable.isActive, true));
        } else if (statusFilter === "INACTIVE") {
            conditions.push(eq(usersTable.isActive, false));
        }

        const teacherType = String(req.query.type || "ALL").toUpperCase();
        const isClassTeacherSql = sql`(
            COALESCE(${teacherProfileTable.isClassTeacher}, false) = true
            OR EXISTS (
                SELECT 1 FROM "sectionsTable" s
                WHERE s."classTeacherId" = ${staffTable.id}
            )
        )`;
        if (teacherType === "CLASS_TEACHER") {
            conditions.push(isClassTeacherSql);
        } else if (teacherType === "SUBJECT_TEACHER") {
            conditions.push(sql`NOT ${isClassTeacherSql}`);
        }

        const searchPattern = buildSafeIlikePattern(req.query.search);
        if (searchPattern) {
            conditions.push(
                or(
                    ilike(usersTable.firstName, searchPattern),
                    ilike(usersTable.lastName, searchPattern),
                    ilike(usersTable.email, searchPattern),
                    ilike(usersTable.phone, searchPattern),
                    ilike(staffTable.employeeCode, searchPattern),
                    ilike(staffTable.designation, searchPattern),
                    ilike(staffTable.department, searchPattern)
                )!
            );
        }

        const whereClause = and(...conditions);

        const [[countRow], teachers] = await Promise.all([
            db
                .select({ count: sql<number>`COUNT(DISTINCT ${staffTable.id})::int` })
                .from(staffTable)
                .innerJoin(usersTable, eq(staffTable.userId, usersTable.id))
                .leftJoin(teacherProfileTable, eq(staffTable.id, teacherProfileTable.staffId))
                .where(whereClause),
            db
                .select({
                    userId: usersTable.id,
                    firstName: usersTable.firstName,
                    lastName: usersTable.lastName,
                    email: usersTable.email,
                    phone: usersTable.phone,
                    gender: usersTable.gender,
                    isActive: usersTable.isActive,

                    staffId: staffTable.id,
                    employeeCode: staffTable.employeeCode,
                    designation: staffTable.designation,
                    department: staffTable.department,
                    joiningDate: staffTable.joiningDate,
                    salaryBasic: staffTable.salaryBasic,
                    bankDetails: staffTable.bankDetails,

                    teacherProfileId: teacherProfileTable.id,
                    qualification: teacherProfileTable.qualification,
                    majorSubjects: teacherProfileTable.majorSubjects,
                    weeklyWorkloadLimit: teacherProfileTable.weeklyWorkloadLimit,
                    isClassTeacher: teacherProfileTable.isClassTeacher,
                    schoolName: instituteProfileTable.schoolName
                })
                .from(staffTable)
                .innerJoin(usersTable, eq(staffTable.userId, usersTable.id))
                .leftJoin(teacherProfileTable, eq(staffTable.id, teacherProfileTable.staffId))
                .leftJoin(instituteProfileTable, eq(staffTable.instituteId, instituteProfileTable.id))
                .where(whereClause)
                .orderBy(asc(usersTable.firstName), asc(usersTable.lastName), asc(staffTable.id))
                .limit(limit)
                .offset(offset)
        ]);

        const total = Number(countRow?.count || 0);
        const staffIds = teachers.map((t) => t.staffId).filter(Boolean) as number[];

        let classTeacherAssignments: any[] = [];
        let subjectAllocations: any[] = [];

        if (staffIds.length > 0) {
            // Fetch class teacher assignments
            classTeacherAssignments = await db
                .select({
                    staffId: sectionsTable.classTeacherId,
                    classId: classesTable.id,
                    className: classesTable.className,
                    sectionId: sectionsTable.id,
                    sectionName: sectionsTable.name
                })
                .from(sectionsTable)
                .innerJoin(classesTable, eq(sectionsTable.classId, classesTable.id))
                .where(inArray(sectionsTable.classTeacherId, staffIds));

            // Fetch subject allocations
            subjectAllocations = await db
                .select({
                    staffId: subjectAllocationsTable.teacherId,
                    classId: classesTable.id,
                    className: classesTable.className,
                    sectionId: sectionsTable.id,
                    sectionName: sectionsTable.name,
                    subjectId: subjectsTable.id,
                    subjectName: subjectsTable.name
                })
                .from(subjectAllocationsTable)
                .innerJoin(classesTable, eq(subjectAllocationsTable.classId, classesTable.id))
                .innerJoin(sectionsTable, eq(subjectAllocationsTable.sectionId, sectionsTable.id))
                .innerJoin(classSubjectsTable, eq(subjectAllocationsTable.classSubjectId, classSubjectsTable.id))
                .innerJoin(subjectsTable, eq(classSubjectsTable.subjectId, subjectsTable.id))
                .where(inArray(subjectAllocationsTable.teacherId, staffIds));
        }

        // Map assignments to teachers
        const teachersWithAssignments = teachers.map((teacher) => {
            const classTeacherFor = classTeacherAssignments
                .filter((assign) => assign.staffId === teacher.staffId)
                .map((assign) => ({
                    classId: assign.classId,
                    className: assign.className,
                    sectionId: assign.sectionId,
                    sectionName: assign.sectionName
                }));

            const subjectTeacherFor = subjectAllocations
                .filter((alloc) => alloc.staffId === teacher.staffId)
                .map((alloc) => ({
                    classId: alloc.classId,
                    className: alloc.className,
                    sectionId: alloc.sectionId,
                    sectionName: alloc.sectionName,
                    subjectId: alloc.subjectId,
                    subjectName: alloc.subjectName
                }));

            return {
                ...teacher,
                isClassTeacher: classTeacherFor.length > 0 || !!teacher.isClassTeacher,
                classTeacherFor,
                subjectTeacherFor
            };
        });

        return res.status(200).json({
            success: true,
            message: "Teachers retrieved successfully",
            status: 200,
            data: teachersWithAssignments,
            pagination: buildPaginationMeta(total, page, limit)
        });
    } catch (error) {
        console.error("Error in getTeachers:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error retrieving teachers",
            status: 500
        });
    }
};

// 2. Create a new teacher
export const createTeacher = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, roles, loggedInUserId } = await getLoggedInUserDetails(req);
        const isSuperAdmin = roles.includes("SUPER_ADMIN");

        const {
            firstName,
            lastName,
            email,
            phone,
            gender,
            password,
            employeeCode,
            designation,
            department,
            joiningDate,
            salaryBasic,
            bankDetails,
            qualification,
            majorSubjects,
            reqInstId,
            instituteId,
            schoolSlug,
            classTeacherSections,
            subjectTeacherAllocations
        } = req.body;

        let targetInstituteId = loggedInInstId;
        const incomingInstId = instituteId || reqInstId;

        if (isSuperAdmin && incomingInstId) {
            targetInstituteId = Number(incomingInstId);
        } else if (isSuperAdmin && schoolSlug) {
            const [inst] = await db
                .select({ id: instituteProfileTable.id })
                .from(instituteProfileTable)
                .where(eq(instituteProfileTable.slug, schoolSlug))
                .limit(1);
            if (inst) {
                targetInstituteId = inst.id;
            }
        }

        if (!targetInstituteId || isNaN(targetInstituteId)) {
            return res.status(400).json({
                success: false,
                message: "Valid institute ID or schoolSlug is required",
                status: 400
            });
        }

        if (!firstName || !lastName || !email || !phone || !gender || !password || !employeeCode || !joiningDate || !salaryBasic) {
            return res.status(400).json({
                success: false,
                message: "Please fill in all required fields",
                status: 400
            });
        }

        // Check if email already exists
        const [existingUser] = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.email, email))
            .limit(1);

        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: "Email is already registered in the system",
                status: 400
            });
        }

        // Fetch TEACHER role
        const [teacherRole] = await db
            .select({ id: rolesTable.id })
            .from(rolesTable)
            .where(eq(rolesTable.name, "TEACHER"))
            .limit(1);

        if (!teacherRole) {
            return res.status(404).json({
                success: false,
                message: "System role 'TEACHER' not found",
                status: 404
            });
        }

        const encryptedPassword = bcrypt.hashSync(password, Number(process.env.SALT_ROUNDS || 10));

        // Create user, role assignment, staff, and teacher profile in a transaction
        const result = await db.transaction(async (tx) => {
            const [newUser] = await tx
                .insert(usersTable)
                .values({
                    firstName,
                    lastName,
                    instituteId: targetInstituteId,
                    email,
                    phone,
                    gender,
                    password_hash: encryptedPassword,
                    isActive: true
                })
                .returning();

            if (!newUser) {
                throw new Error("Failed to register user credentials");
            }

            await tx.insert(userRoleTable).values({
                userId: newUser.id,
                roleId: teacherRole.id,
                assignedBy: loggedInUserId
            });

            const [newStaff] = await tx
                .insert(staffTable)
                .values({
                    userId: newUser.id,
                    instituteId: targetInstituteId,
                    employeeCode,
                    firstName,
                    lastName,
                    designation: designation || "Teacher",
                    department: department || "Academic",
                    joiningDate,
                    salaryBasic: String(salaryBasic),
                    bankDetails: bankDetails || {}
                })
                .returning();

            if (!newStaff) {
                throw new Error("Failed to register staff record");
            }

            const [newTeacherProfile] = await tx
                .insert(teacherProfileTable)
                .values({
                    staffId: newStaff.id,
                    instituteId: targetInstituteId,
                    qualification: qualification || [],
                    majorSubjects: majorSubjects || [],
                    isClassTeacher: (classTeacherSections && classTeacherSections.length > 0)
                })
                .returning();

            // 1. Assign class teacher sections
            if (classTeacherSections && classTeacherSections.length > 0) {
                for (const item of classTeacherSections) {
                    await tx
                        .update(sectionsTable)
                        .set({ classTeacherId: newStaff.id })
                        .where(eq(sectionsTable.id, item.sectionId));
                }
            }

            // 2. Assign subject allocations
            if (subjectTeacherAllocations && subjectTeacherAllocations.length > 0) {
                const [activeYear] = await tx
                    .select({ id: academicYearsTable.id })
                    .from(academicYearsTable)
                    .where(
                        and(
                            eq(academicYearsTable.instituteId, targetInstituteId),
                            eq(academicYearsTable.isActive, true)
                        )
                    )
                    .limit(1);

                let academicYearId = activeYear?.id;
                if (!academicYearId) {
                    const [fallbackYear] = await tx
                        .select({ id: academicYearsTable.id })
                        .from(academicYearsTable)
                        .where(eq(academicYearsTable.instituteId, targetInstituteId))
                        .limit(1);
                    academicYearId = fallbackYear?.id;
                }

                if (!academicYearId) {
                    throw new Error("No academic year found for this institute. Please create an Academic Year before assigning subjects.");
                }

                for (const alloc of subjectTeacherAllocations) {
                    await tx
                        .insert(subjectAllocationsTable)
                        .values({
                            academicYearId,
                            instituteId: targetInstituteId,
                            classId: alloc.classId,
                            sectionId: alloc.sectionId,
                            classSubjectId: alloc.subjectId,
                            teacherId: newStaff.id
                        });
                }
            }

            return {
                userId: newUser.id,
                staffId: newStaff.id,
                teacherProfileId: newTeacherProfile?.id
            };
        });

        return res.status(201).json({
            success: true,
            message: "Teacher account and profile created successfully",
            status: 201,
            data: result
        });
    } catch (error) {
        console.error("Error creating teacher:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error creating teacher profile",
            status: 500
        });
    }
};

// 3. Update an existing teacher
export const updateTeacher = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, roles } = await getLoggedInUserDetails(req);
        const isSuperAdmin = roles.includes("SUPER_ADMIN");
        const targetUserId = req.params.userId;

        if (!targetUserId) {
            return res.status(400).json({
                success: false,
                message: "User ID parameter is required",
                status: 400
            });
        }

        // Fetch existing staff/user to verify permissions
        const [existingUser] = await db
            .select({
                id: usersTable.id,
                instituteId: usersTable.instituteId
            })
            .from(usersTable)
            .where(eq(usersTable.id, targetUserId))
            .limit(1);

        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: "Teacher user not found",
                status: 404
            });
        }

        if (!isSuperAdmin && existingUser.instituteId !== loggedInInstId) {
            return res.status(403).json({
                success: false,
                message: "Access denied. You do not have permission to manage this teacher.",
                status: 403
            });
        }

        const {
            firstName,
            lastName,
            email,
            phone,
            gender,
            password,
            employeeCode,
            designation,
            department,
            joiningDate,
            salaryBasic,
            bankDetails,
            qualification,
            majorSubjects,
            isActive,
            classTeacherSections,
            subjectTeacherAllocations
        } = req.body;

        // Perform updates in transaction
        await db.transaction(async (tx) => {
            // Update User details
            const userUpdatePayload: any = {
                firstName,
                lastName,
                email,
                phone,
                gender,
                isActive: isActive !== undefined ? !!isActive : undefined
            };

            if (password) {
                userUpdatePayload.password_hash = bcrypt.hashSync(password, Number(process.env.SALT_ROUNDS || 10));
            }

            // Clean undefined values
            Object.keys(userUpdatePayload).forEach(key => userUpdatePayload[key] === undefined && delete userUpdatePayload[key]);

            await tx
                .update(usersTable)
                .set(userUpdatePayload)
                .where(eq(usersTable.id, targetUserId));

            // Update Staff details
            const [staff] = await tx
                .select({ id: staffTable.id })
                .from(staffTable)
                .where(eq(staffTable.userId, targetUserId))
                .limit(1);

            if (staff) {
                const staffUpdatePayload: any = {
                    employeeCode,
                    firstName,
                    lastName,
                    designation,
                    department,
                    joiningDate,
                    salaryBasic: salaryBasic !== undefined ? String(salaryBasic) : undefined,
                    bankDetails
                };

                Object.keys(staffUpdatePayload).forEach(key => staffUpdatePayload[key] === undefined && delete staffUpdatePayload[key]);

                await tx
                    .update(staffTable)
                    .set(staffUpdatePayload)
                    .where(eq(staffTable.id, staff.id));

                // Update or create Teacher Profile details
                const teacherProfilePayload: any = {
                    qualification,
                    majorSubjects,
                    isClassTeacher: classTeacherSections !== undefined ? (classTeacherSections.length > 0) : undefined
                };

                Object.keys(teacherProfilePayload).forEach(key => teacherProfilePayload[key] === undefined && delete teacherProfilePayload[key]);

                const [existingProfile] = await tx
                    .select({ id: teacherProfileTable.id })
                    .from(teacherProfileTable)
                    .where(eq(teacherProfileTable.staffId, staff.id))
                    .limit(1);

                if (existingProfile) {
                    if (Object.keys(teacherProfilePayload).length > 0) {
                        await tx
                            .update(teacherProfileTable)
                            .set(teacherProfilePayload)
                            .where(eq(teacherProfileTable.staffId, staff.id));
                    }
                } else {
                    await tx
                        .insert(teacherProfileTable)
                        .values({
                            staffId: staff.id,
                            instituteId: existingUser.instituteId,
                            qualification: qualification || [],
                            majorSubjects: majorSubjects || [],
                            isClassTeacher: classTeacherSections !== undefined ? (classTeacherSections.length > 0) : false
                        });
                }

                // 1. Sync Class Teacher Sections
                if (classTeacherSections !== undefined) {
                    // First, clear this teacher from all sections they were class teacher of
                    await tx
                        .update(sectionsTable)
                        .set({ classTeacherId: null })
                        .where(eq(sectionsTable.classTeacherId, staff.id));

                    // Then, assign new ones
                    for (const item of classTeacherSections) {
                        await tx
                            .update(sectionsTable)
                            .set({ classTeacherId: staff.id })
                            .where(eq(sectionsTable.id, item.sectionId));
                    }
                }

                // 2. Sync Subject Teacher Allocations
                if (subjectTeacherAllocations !== undefined) {
                    // First, delete existing subject allocations
                    await tx
                        .delete(subjectAllocationsTable)
                        .where(eq(subjectAllocationsTable.teacherId, staff.id));

                    // Then insert new ones
                    if (subjectTeacherAllocations.length > 0) {
                        // Fetch active academic year
                        const [activeYear] = await tx
                            .select({ id: academicYearsTable.id })
                            .from(academicYearsTable)
                            .where(
                                and(
                                    eq(academicYearsTable.instituteId, existingUser.instituteId),
                                    eq(academicYearsTable.isActive, true)
                                )
                            )
                            .limit(1);

                        let academicYearId = activeYear?.id;
                        if (!academicYearId) {
                            const [fallbackYear] = await tx
                                .select({ id: academicYearsTable.id })
                                .from(academicYearsTable)
                                .where(eq(academicYearsTable.instituteId, existingUser.instituteId))
                                .limit(1);
                            academicYearId = fallbackYear?.id;
                        }

                        if (!academicYearId) {
                            throw new Error("No academic year found for this institute. Please create an Academic Year before assigning subjects.");
                        }

                        for (const alloc of subjectTeacherAllocations) {
                            await tx
                                .insert(subjectAllocationsTable)
                                .values({
                                    academicYearId,
                                    instituteId: existingUser.instituteId,
                                    classId: alloc.classId,
                                    sectionId: alloc.sectionId,
                                    classSubjectId: alloc.subjectId,
                                    teacherId: staff.id
                                });
                        }
                    }
                }
            }
        });

        return res.status(200).json({
            success: true,
            message: "Teacher details updated successfully",
            status: 200
        });
    } catch (error) {
        console.error("Error updating teacher:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error updating teacher details",
            status: 500
        });
    }
};

// 4. Toggle active status (Soft delete / Deactivate)
export const toggleTeacherStatus = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, roles } = await getLoggedInUserDetails(req);
        const isSuperAdmin = roles.includes("SUPER_ADMIN");
        const targetUserId = req.params.userId;

        if (!targetUserId) {
            return res.status(400).json({
                success: false,
                message: "User ID parameter is required",
                status: 400
            });
        }

        const [existingUser] = await db
            .select({
                id: usersTable.id,
                instituteId: usersTable.instituteId,
                isActive: usersTable.isActive
            })
            .from(usersTable)
            .where(eq(usersTable.id, targetUserId))
            .limit(1);

        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: "Teacher user not found",
                status: 404
            });
        }

        if (!isSuperAdmin && existingUser.instituteId !== loggedInInstId) {
            return res.status(403).json({
                success: false,
                message: "Access denied. You do not have permission to manage this teacher.",
                status: 403
            });
        }

        const newStatus = !existingUser.isActive;

        await db
            .update(usersTable)
            .set({ isActive: newStatus })
            .where(eq(usersTable.id, targetUserId));

        return res.status(200).json({
            success: true,
            message: `Teacher ${newStatus ? "activated" : "deactivated"} successfully`,
            status: 200,
            data: { isActive: newStatus }
        });
    } catch (error) {
        console.error("Error toggling teacher status:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error toggling status",
            status: 500
        });
    }
};
