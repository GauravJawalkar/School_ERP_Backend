import type { Request, Response } from "express";
import { db } from "../db";
import { academicYearsTable, instituteProfileTable, rolesTable, userRoleTable, usersTable, studentsTable, parentsTable } from "../models";
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { BankDetails, TokenUser } from "../interface";
import bcrypt from "bcrypt";
import { staffTable, teacherProfileTable } from "../models/staff/staff.model";
import { getLoggedInUserDetails } from "../services/auth.service";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

const createAcademicYear = async (req: Request, res: Response) => {
    try {
        const { name, startDate, endDate, isActive } = req.body;
        const { instituteId } = await getLoggedInUserDetails(req);

        // Validation
        if (!name || !startDate || !endDate || !instituteId) {
            return res.status(400).json({
                message: "Name, startDate, endDate, and instituteId are required",
                status: 400,
            });
        }

        // Validate date order
        const start = new Date(startDate);
        const end = new Date(endDate);

        if (end <= start) {
            return res
                .status(400)
                .json({ message: "End date must be after start date", status: 400 });
        }

        // Check for duplicate academic year name for this institute
        const existingYear = await db
            .select()
            .from(academicYearsTable)
            .where(
                and(
                    eq(academicYearsTable.instituteId, instituteId),
                    eq(academicYearsTable.name, name)
                )
            )
            .limit(1);

        if (existingYear.length > 0) {
            return res.status(409).json({
                message:
                    "Academic year with this name already exists for this institute",
                status: 409,
            });
        }

        // If isActive is true, deactivate all other academic years for this institute
        if (isActive) {
            await db
                .update(academicYearsTable)
                .set({ isActive: false })
                .where(eq(academicYearsTable.instituteId, instituteId));
        }

        const [academicYear] = await db
            .insert(academicYearsTable)
            .values({
                name,
                instituteId,
                startDate,
                endDate,
                isActive,
            })
            .returning();

        if (!academicYear) {
            return res
                .status(400)
                .json({ message: "Failed to create academic Year", status: 400 });
        }

        return res
            .status(201)
            .json({ message: "Academic Year created successfully", status: 201 });
    } catch (error) {
        console.error("Error creating academic Year: ", error);
        return res.status(500).json({
            message: "Internal Server Error creating academic year",
            status: 500,
        });
    }
};

const createStaff = async (req: Request, res: Response) => {
    try {
        const { firstName, lastName, email, phone, gender, password, isActive, roleName, employeeCode, designation, joiningDate, salaryBasic, bankName, bankAccHolderName, bankAccNo, bankIFSC, bankBranchName, bankAccType, upiId } = req.body;

        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
        const targetInstituteId = isSuperAdmin && req.body.reqInstId ? Number(req.body.reqInstId) : loggedInInstId;
        console.log("🚀 ~ createStaff ~ targetInstituteId:", targetInstituteId)

        if ([firstName, lastName, email, phone, gender, password, roleName, employeeCode, designation, joiningDate, bankName, bankAccHolderName, bankAccNo, bankIFSC, bankAccType,].some((field) => !field || field?.trim() === "")
        ) {
            return res
                .status(400)
                .json({
                    message: "Please check if all the required fields are provided",
                    status: 400,
                });
        }

        const bankDetails: BankDetails = {
            bankName,
            bankAccHolderName,
            bankAccNo,
            bankIFSC,
            bankBranchName,
            bankAccType,
            upiId,
        };

        const [existingUser] = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.email, email))
            .limit(1);

        // TODO: if the user with this email already exist then create a new api where you can just add that user to the StaffTable

        if (existingUser) {
            return res
                .status(400)
                .json({ message: "User with this email already exists", status: 400 });
        }

        if (roleName === "SUPER_ADMIN") {
            return res
                .status(403)
                .json({ status: 403, message: "You Cannot assign SUPER_ADMIN role" });
        }

        const [targetRole] = await db
            .select({ id: rolesTable.id, name: rolesTable.name })
            .from(rolesTable)
            .where(eq(rolesTable.name, roleName))
            .limit(1);

        if (!targetRole) {
            return res
                .status(404)
                .json({
                    status: 404,
                    message: `Role '${roleName}' not found in the database.`,
                });
        }

        const encryptedPassword = bcrypt
            .hashSync(password, Number(process.env.SALT_ROUNDS))
            .toString();

        const [newUser] = await db
            .insert(usersTable)
            .values({
                firstName,
                lastName,
                instituteId: targetInstituteId,
                email,
                phone,
                gender,
                password_hash: encryptedPassword,
                isActive,
            }).returning();

        if (!newUser) {
            return res
                .status(500)
                .json({ message: "Failed to create user", status: 500 });
        }

        const assignedBy = (req.user && typeof req.user !== "string" && "id" in req.user) ? (req.user as TokenUser).id : undefined;

        const [userRoleAssignment] = await db.insert(userRoleTable).values({
            userId: newUser.id,         // The user we just created
            roleId: targetRole.id,      // The role they should have (TEACHER, ACCOUNTANT, etc.)
            assignedBy: assignedBy, // The admin who is assigning this role
        }).returning();

        if (!userRoleAssignment) {
            // Rollback: Delete the user if role assignment fails
            await db.delete(usersTable).where(eq(usersTable.id, newUser.id));
            return res
                .status(500)
                .json({ status: 500, message: "Failed to assign role to user" });
        }

        const [newStaff] = await db
            .insert(staffTable)
            .values({
                userId: newUser.id,
                instituteId: targetInstituteId,
                employeeCode,
                firstName,
                lastName,
                designation,
                joiningDate,
                salaryBasic,
                bankDetails,
            }).returning();

        if (!newStaff) {
            // Rollback: Delete the user and user role assignment if staff creation fails
            await db.delete(userRoleTable).where(eq(userRoleTable.userId, newUser.id));
            await db.delete(usersTable).where(eq(usersTable.id, newUser.id));
            return res
                .status(500)
                .json({ status: 500, message: "Failed to create staff record" });
        }

        if (roleName === "TEACHER") {
            // Create teacher profile entry
            try {
                await db.insert(teacherProfileTable).values({
                    staffId: newStaff.id,
                    instituteId: targetInstituteId
                })
            } catch (error) {
                console.error("Error creating teacher profile: ", error);
                // Rollback: Delete the staff, user role assignment, and user if teacher profile creation fails
                await db.delete(staffTable).where(eq(staffTable.id, newStaff.id));
                await db.delete(userRoleTable).where(eq(userRoleTable.userId, newUser.id));
                await db.delete(usersTable).where(eq(usersTable.id, newUser.id));
                return res
                    .status(500)
                    .json({ status: 500, message: "Failed to create teacher profile" });
            }
        }

        return res.status(201).json({
            success: true,
            message: `Staff created successfully with ${roleName} role`,
            data: {
                user: newUser.id,
                staff: newStaff.id,
                role: targetRole.name,
                schoolId: targetInstituteId,
            },
        });

    } catch (error) {
        console.error("Error creating Staff : ", error);
        return res
            .status(500)
            .json({
                message: "Internal Server Error creating/adding staff",
                status: 500,
            });
    }
};

const getStaffByInstitute = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
        const targetInstituteId = isSuperAdmin && req.query.instituteId ? Number(req.query.instituteId) : loggedInInstId;

        if (!targetInstituteId) {
            return res.status(400).json({
                message: "Institute ID is required and must be a valid number",
                status: 400,
            });
        }

        const { page, limit, offset } = parsePaginationParams(req.query as Record<string, any>, {
            defaultLimit: 15,
            maxLimit: 100,
            allowAll: true
        });

        const conditions = [
            eq(usersTable.instituteId, targetInstituteId),
            or(
                sql`${staffTable.id} IS NOT NULL`,
                sql`EXISTS (
                    SELECT 1 FROM "userRoleTable" ur
                    INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                    WHERE ur."userId" = ${usersTable.id} AND r.name = 'SCHOOL_ADMIN'
                )`
            )!
        ];

        const roleFilter = String(req.query.role || "ALL").toUpperCase();
        if (roleFilter !== "ALL") {
            conditions.push(
                sql`EXISTS (
                    SELECT 1 FROM "userRoleTable" ur
                    INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                    WHERE ur."userId" = ${usersTable.id} AND UPPER(r.name) = ${roleFilter}
                )`
            );
        }

        const statusFilter = String(req.query.status || "ALL").toUpperCase();
        if (statusFilter === "ACTIVE") {
            conditions.push(eq(usersTable.isActive, true));
        } else if (statusFilter === "INACTIVE") {
            conditions.push(eq(usersTable.isActive, false));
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

        const [[countRow], rows] = await Promise.all([
            db
                .select({ count: sql<number>`COUNT(DISTINCT ${usersTable.id})::int` })
                .from(usersTable)
                .leftJoin(staffTable, eq(staffTable.userId, usersTable.id))
                .where(whereClause),
            db
                .select({
                    id: staffTable.id,
                    userId: usersTable.id,
                    employeeCode: staffTable.employeeCode,
                    staffFirstName: staffTable.firstName,
                    staffLastName: staffTable.lastName,
                    userFirstName: usersTable.firstName,
                    userLastName: usersTable.lastName,
                    designation: staffTable.designation,
                    department: staffTable.department,
                    joiningDate: staffTable.joiningDate,
                    salaryBasic: staffTable.salaryBasic,
                    bankDetails: staffTable.bankDetails,
                    email: usersTable.email,
                    phone: usersTable.phone,
                    gender: usersTable.gender,
                    isActive: usersTable.isActive,
                    roleName: sql<string>`COALESCE(
                        (
                            SELECT r.name FROM "userRoleTable" ur
                            INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                            WHERE ur."userId" = ${usersTable.id}
                            ORDER BY CASE WHEN r.name = 'SCHOOL_ADMIN' THEN 0 ELSE 1 END, ur.id ASC
                            LIMIT 1
                        ),
                        'STAFF'
                    )`
                })
                .from(usersTable)
                .leftJoin(staffTable, eq(staffTable.userId, usersTable.id))
                .where(whereClause)
                .orderBy(asc(usersTable.firstName), asc(usersTable.lastName), asc(usersTable.id))
                .limit(limit)
                .offset(offset)
        ]);

        const staffMembers = rows.map((row) => {
            const hasStaffRecord = row.id !== null && row.id !== undefined;
            if (hasStaffRecord) {
                return {
                    id: row.id as number,
                    userId: row.userId,
                    employeeCode: row.employeeCode,
                    firstName: row.staffFirstName || row.userFirstName || "Staff",
                    lastName: row.staffLastName || row.userLastName || "",
                    designation: row.designation,
                    department: row.department,
                    joiningDate: row.joiningDate,
                    salaryBasic: row.salaryBasic,
                    bankDetails: row.bankDetails,
                    email: row.email,
                    phone: row.phone,
                    gender: row.gender,
                    isActive: row.isActive,
                    roleName: row.roleName
                };
            }
            return {
                id: 0,
                userId: row.userId,
                employeeCode: `ADM-${row.userId.substring(0, 8).toUpperCase()}`,
                firstName: row.userFirstName || "School",
                lastName: row.userLastName || "Admin",
                designation: "School Administrator",
                department: "Administration",
                joiningDate: "",
                salaryBasic: "0",
                bankDetails: null,
                email: row.email,
                phone: row.phone || "N/A",
                gender: row.gender || "OTHER",
                isActive: row.isActive !== false,
                roleName: row.roleName || "SCHOOL_ADMIN"
            };
        });

        const total = Number(countRow?.count || 0);

        return res.status(200).json({
            message: "Staff members fetched successfully",
            status: 200,
            data: staffMembers,
            pagination: buildPaginationMeta(total, page, limit)
        });

    } catch (error) {
        console.error("Error fetching staff by school: ", error);
        return res.status(500).json({
            message: "Internal Server Error fetching staff by school",
            status: 500,
        });
    }
}

const updateStaff = async (req: Request, res: Response) => {
    try {
        const paramId = req.params.id;
        const staffId = Number(paramId);
        const { instituteId, isSuperAdmin } = await getLoggedInUserDetails(req);

        const {
            firstName,
            lastName,
            email,
            phone,
            gender,
            isActive,
            roleName,
            employeeCode,
            designation,
            joiningDate,
            salaryBasic,
            bankName,
            bankAccHolderName,
            bankAccNo,
            bankIFSC,
            bankBranchName,
            bankAccType,
            upiId
        } = req.body;

        if (!paramId) {
            return res.status(400).json({ message: "Staff ID or User ID is required", status: 400 });
        }

        let targetUserId: string | null = null;
        let staffRecord: any = null;

        if (!isNaN(staffId) && staffId > 0) {
            const [staff] = await db
                .select()
                .from(staffTable)
                .where(eq(staffTable.id, staffId))
                .limit(1);

            if (staff) {
                staffRecord = staff;
                targetUserId = staff.userId;
            }
        }

        if (!targetUserId && paramId) {
            const [user] = await db
                .select()
                .from(usersTable)
                .where(eq(usersTable.id, paramId))
                .limit(1);

            if (user) {
                targetUserId = user.id;
                const [staff] = await db
                    .select()
                    .from(staffTable)
                    .where(eq(staffTable.userId, user.id))
                    .limit(1);
                if (staff) {
                    staffRecord = staff;
                }
            }
        }

        if (!targetUserId) {
            return res.status(404).json({ message: "Staff member or user profile not found", status: 404 });
        }

        if (!isSuperAdmin && staffRecord && staffRecord.instituteId !== instituteId) {
            return res.status(403).json({ message: "Access denied. You do not have permission to manage this school's staff.", status: 403 });
        }

        // Validate basic fields
        if ([firstName, lastName, email, phone, gender, roleName].some((field) => field === undefined || (typeof field === "string" && field.trim() === ""))) {
            return res.status(400).json({ message: "Please provide all required fields", status: 400 });
        }

        // Check if email is in use by another user
        const [existingEmail] = await db
            .select()
            .from(usersTable)
            .where(and(eq(usersTable.email, email), sql`${usersTable.id} != ${targetUserId}`))
            .limit(1);

        if (existingEmail) {
            return res.status(400).json({ message: "Email is already in use by another user", status: 400 });
        }

        const [targetRole] = await db
            .select()
            .from(rolesTable)
            .where(
                and(
                    eq(rolesTable.name, roleName),
                    or(
                        eq(rolesTable.isSystemRole, true),
                        eq(rolesTable.instituteId, instituteId)
                    )
                )
            )
            .limit(1);

        if (!targetRole) {
            return res.status(404).json({ message: `Role '${roleName}' not found in the database`, status: 404 });
        }

        const bankDetails: BankDetails = {
            bankName,
            bankAccHolderName,
            bankAccNo,
            bankIFSC,
            bankBranchName,
            bankAccType,
            upiId,
        };

        await db.transaction(async (tx) => {
            // Update usersTable
            await tx
                .update(usersTable)
                .set({
                    firstName,
                    lastName,
                    email,
                    phone,
                    gender,
                    isActive: isActive ?? true
                })
                .where(eq(usersTable.id, targetUserId!));

            // Update userRoleTable (upsert)
            const updatedUserRole = await tx
                .update(userRoleTable)
                .set({ roleId: targetRole.id })
                .where(eq(userRoleTable.userId, targetUserId!))
                .returning();

            if (updatedUserRole.length === 0) {
                await tx.insert(userRoleTable).values({
                    userId: targetUserId!,
                    roleId: targetRole.id
                });
            }

            // Update staffTable if staff record exists
            if (staffRecord) {
                await tx
                    .update(staffTable)
                    .set({
                        firstName,
                        lastName,
                        employeeCode,
                        designation,
                        joiningDate,
                        salaryBasic: String(salaryBasic || 0),
                        bankDetails
                    })
                    .where(eq(staffTable.id, staffRecord.id));
            }

            // If role is updated to TEACHER, ensure teacher profile exists
            if (roleName === "TEACHER" && staffRecord) {
                const [existingProfile] = await tx
                    .select()
                    .from(teacherProfileTable)
                    .where(eq(teacherProfileTable.staffId, staffRecord.id))
                    .limit(1);

                if (!existingProfile) {
                    await tx.insert(teacherProfileTable).values({
                        staffId: staffRecord.id,
                        instituteId: staffRecord.instituteId || instituteId
                    });
                }
            }
        });

        return res.status(200).json({
            success: true,
            message: "Staff member updated successfully",
            status: 200
        });

    } catch (error: any) {
        console.error("Error updating staff: ", error);
        return res.status(500).json({
            message: error?.message || "Internal Server Error updating staff",
            status: 500
        });
    }
}

const deleteStaff = async (req: Request, res: Response) => {
    try {
        const paramId = req.params.id;
        const staffId = Number(paramId);
        const { instituteId, isSuperAdmin } = await getLoggedInUserDetails(req);

        if (!paramId) {
            return res.status(400).json({ message: "Staff ID or User ID is required", status: 400 });
        }

        let targetUserId: string | null = null;

        if (!isNaN(staffId) && staffId > 0) {
            const [staff] = await db
                .select()
                .from(staffTable)
                .where(eq(staffTable.id, staffId))
                .limit(1);

            if (staff) {
                if (!isSuperAdmin && staff.instituteId !== instituteId) {
                    return res.status(403).json({ message: "Access denied. You do not have permission to manage this school's staff.", status: 403 });
                }
                targetUserId = staff.userId;
            }
        }

        // Fallback: Check if paramId is a direct userId (e.g. for standalone SCHOOL_ADMIN)
        if (!targetUserId && paramId) {
            const [user] = await db
                .select()
                .from(usersTable)
                .where(eq(usersTable.id, paramId))
                .limit(1);

            if (user) {
                if (!isSuperAdmin && user.instituteId !== instituteId) {
                    return res.status(403).json({ message: "Access denied.", status: 403 });
                }
                targetUserId = user.id;
            }
        }

        if (!targetUserId) {
            return res.status(404).json({ message: "Staff member or user profile not found", status: 404 });
        }

        // Delete user (cascades to staffTable, userRoleTable, teacherProfileTable, etc.)
        const [deletedUser] = await db
            .delete(usersTable)
            .where(eq(usersTable.id, targetUserId))
            .returning();

        if (!deletedUser) {
            return res.status(400).json({ message: "Failed to delete staff member", status: 400 });
        }

        return res.status(200).json({
            success: true,
            message: "Staff member deleted successfully",
            status: 200
        });

    } catch (error: any) {
        console.error("Error deleting staff: ", error);
        return res.status(500).json({
            message: error?.message || "Internal Server Error deleting staff",
            status: 500
        });
    }
}

const getAcademicYears = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
        const targetInstituteId = isSuperAdmin && req.query.instituteId ? Number(req.query.instituteId) : loggedInInstId;

        if (!targetInstituteId) {
            return res.status(400).json({
                message: "Institute ID is required and must be a valid number",
                status: 400,
            });
        }

        const academicYears = await db
            .select()
            .from(academicYearsTable)
            .where(eq(academicYearsTable.instituteId, targetInstituteId))
            .orderBy(academicYearsTable.id);

        return res.status(200).json({
            message: "Academic years fetched successfully",
            status: 200,
            data: academicYears,
        });

    } catch (error) {
        return res.status(500).json({
            message: "Internal Server Error fetching academic years",
            status: 500,
        });
    }
}

// Getting all school Admins for superAdmin
const getAllSchoolAdmins = async (req: Request, res: Response) => {
    try {
        const { roles } = await getLoggedInUserDetails(req);

        if (!roles.includes('SUPER_ADMIN')) {
            return res.status(401).json({ message: "Unauthorized", status: 401 });
        }

        const [schoolAdminRole] = await db
            .select({ id: rolesTable.id })
            .from(rolesTable)
            .where(
                and(
                    eq(rolesTable.name, 'SCHOOL_ADMIN'),
                    eq(rolesTable.isSystemRole, true)
                )
            )
            .limit(1);

        if (!schoolAdminRole) {
            return res.status(404).json({ message: "SCHOOL_ADMIN role not found", status: 404 });
        }

        const q = req.query as Record<string, any>;
        const { page, limit, offset } = parsePaginationParams(q, {
            defaultLimit: 15,
            maxLimit: 100,
            allowAll: true
        });

        const conditions: any[] = [];
        const statusFilter = q.status ? String(q.status).toUpperCase() : "ALL";
        if (statusFilter !== "ALL") {
            conditions.push(eq(instituteProfileTable.status, statusFilter as any));
        }

        const searchPattern = buildSafeIlikePattern(q.search);
        if (searchPattern) {
            conditions.push(
                or(
                    ilike(instituteProfileTable.schoolName, searchPattern),
                    ilike(instituteProfileTable.slug, searchPattern),
                    ilike(instituteProfileTable.affiliationNumber, searchPattern),
                    sql`EXISTS (
                        SELECT 1 FROM "users" u
                        INNER JOIN "userRoleTable" ur ON ur."userId" = u.id
                        WHERE u."instituteId" = ${instituteProfileTable.id}
                          AND ur."roleId" = ${schoolAdminRole.id}
                          AND (
                              u.firstname ILIKE ${searchPattern}
                              OR u.lastname ILIKE ${searchPattern}
                              OR u.email ILIKE ${searchPattern}
                              OR u.phone ILIKE ${searchPattern}
                          )
                    )`
                )!
            );
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [[countRow], pagedSchools] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(instituteProfileTable)
                .where(whereClause),
            db
                .select({
                    schoolId: instituteProfileTable.id,
                    schoolName: instituteProfileTable.schoolName,
                    schoolSlug: instituteProfileTable.slug,
                    schoolStatus: instituteProfileTable.status,
                    schoolInfo: instituteProfileTable.contactInfo,
                    affiliationNumber: instituteProfileTable.affiliationNumber
                })
                .from(instituteProfileTable)
                .where(whereClause)
                .orderBy(asc(instituteProfileTable.schoolName), asc(instituteProfileTable.id))
                .limit(limit)
                .offset(offset)
        ]);

        const total = Number(countRow?.count || 0);
        if (pagedSchools.length === 0) {
            return res.status(200).json({
                message: "School admins fetched successfully",
                data: [],
                pagination: buildPaginationMeta(total, page, limit),
                status: 200
            });
        }

        const schoolIds = pagedSchools.map((s) => s.schoolId);
        const adminRows = await db
            .select({
                schoolId: usersTable.instituteId,
                userId: usersTable.id,
                firstName: usersTable.firstName,
                lastName: usersTable.lastName,
                email: usersTable.email,
                phone: usersTable.phone,
                isActive: usersTable.isActive,
                assignedAt: userRoleTable.assignedAt
            })
            .from(usersTable)
            .innerJoin(userRoleTable, eq(userRoleTable.userId, usersTable.id))
            .where(
                and(
                    eq(userRoleTable.roleId, schoolAdminRole.id),
                    sql`${usersTable.instituteId} = ANY(${sql`ARRAY[${sql.join(schoolIds.map((id) => sql`${id}`), sql`, `)}]::int[]`})`
                )
            );

        const adminsBySchool: Record<number, any[]> = {};
        for (const row of adminRows) {
            if (!adminsBySchool[row.schoolId]) adminsBySchool[row.schoolId] = [];
            adminsBySchool[row.schoolId]!.push({
                userId: row.userId,
                firstName: row.firstName,
                lastName: row.lastName,
                email: row.email,
                phone: row.phone,
                isActive: row.isActive,
                assignedAt: row.assignedAt
            });
        }

        const grouped = pagedSchools.map((s) => ({
            ...s,
            admins: adminsBySchool[s.schoolId] || []
        }));

        return res.status(200).json({
            message: "School admins fetched successfully",
            data: grouped,
            pagination: buildPaginationMeta(total, page, limit),
            status: 200
        });

    } catch (error) {
        console.error("Error fetching school admins:", error);
        return res.status(500).json({ message: "Internal Server Error", status: 500 });
    }
}

const getSchoolAdmins = async (req: Request, res: Response) => {
    try {
        const { slug } = req.params;

        if (!slug) {
            return res.status(400).json({ message: "School slug is required", status: 400 });
        }

        const school = await db
            .select({ id: instituteProfileTable.id })
            .from(instituteProfileTable)
            .where(eq(instituteProfileTable.slug, slug))
            .limit(1);

        if (!school) {
            return res.status(404).json({ message: "School not found", status: 404 });
        }

        const schoolId = school[0]?.id;

        if (!schoolId) {
            return res.status(404).json({ message: "School ID not found", status: 404 });
        }

        const schoolAdmins = await db
            .select({
                userId: usersTable.id,
                firstName: usersTable.firstName,
                lastName: usersTable.lastName,
                email: usersTable.email,
                phone: usersTable.phone,
                isActive: usersTable.isActive,
                assignedAt: userRoleTable.assignedAt,
            })
            .from(usersTable)
            .innerJoin(
                userRoleTable,
                eq(userRoleTable.userId, usersTable.id)
            )
            .innerJoin(
                rolesTable,
                eq(rolesTable.id, userRoleTable.roleId)
            )
            .where(
                and(
                    eq(usersTable.instituteId, schoolId),
                    eq(rolesTable.name, 'SCHOOL_ADMIN'),
                    eq(rolesTable.isSystemRole, true)
                )
            );

        if (schoolAdmins.length === 0) {
            return res.status(200).json({ message: "No admins found for this school", status: 200, data: [] });
        }

        const totalAdmins = schoolAdmins.length;
        const totalActiveAdmins = schoolAdmins.filter(a => a.isActive).length;

        return res.status(200).json({
            message: "School admins fetched successfully",
            data: schoolAdmins,
            totalAdmins,
            totalActiveAdmins,
            status: 200
        });
    } catch (error) {
        console.error("Error fetching school admins:", error);
        return res.status(500).json({ message: "Internal Server Error Getting School Admins", status: 500 });
    }
}

const getUnifiedSchoolDirectory = async (req: Request, res: Response) => {
    try {
        const { instituteId: loggedInInstId, roles } = await getLoggedInUserDetails(req);

        let targetInstituteId = loggedInInstId;
        const isSuperAdmin = roles.includes("SUPER_ADMIN");

        if (isSuperAdmin && req.query.instituteId) {
            targetInstituteId = Number(req.query.instituteId);
        }

        if (!targetInstituteId || isNaN(targetInstituteId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid or missing instituteId",
                status: 400
            });
        }

        const { page, limit, offset } = parsePaginationParams(req.query as Record<string, any>, {
            defaultLimit: 15,
            maxLimit: 100,
            allowAll: true
        });

        const conditions = [
            eq(usersTable.instituteId, targetInstituteId),
            or(isNull(studentsTable.id), eq(studentsTable.status, "ACTIVE"))!,
            sql`NOT EXISTS (
                SELECT 1 FROM "userRoleTable" ur
                INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                WHERE ur."userId" = ${usersTable.id} AND r.name = 'SUPER_ADMIN'
            )`
        ];

        const roleFilter = String(req.query.role || "ALL").toUpperCase();
        if (roleFilter === "STUDENT") {
            conditions.push(sql`${studentsTable.id} IS NOT NULL`);
        } else if (roleFilter === "STAFF") {
            conditions.push(sql`${staffTable.id} IS NOT NULL`);
        } else if (roleFilter !== "ALL") {
            conditions.push(
                sql`EXISTS (
                    SELECT 1 FROM "userRoleTable" ur
                    INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                    WHERE ur."userId" = ${usersTable.id} AND UPPER(r.name) = ${roleFilter}
                )`
            );
        }

        const statusFilter = String(req.query.status || "ALL").toUpperCase();
        if (statusFilter === "ACTIVE") {
            conditions.push(eq(usersTable.isActive, true));
        } else if (statusFilter === "INACTIVE") {
            conditions.push(eq(usersTable.isActive, false));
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
                    sql`CAST(${studentsTable.admissionNo} AS TEXT) ILIKE ${searchPattern}`,
                    sql`EXISTS (
                        SELECT 1 FROM "userRoleTable" ur
                        INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                        WHERE ur."userId" = ${usersTable.id} AND r.name ILIKE ${searchPattern}
                    )`
                )!
            );
        }

        const whereClause = and(...conditions);

        const [[countRow], rows] = await Promise.all([
            db
                .select({ count: sql<number>`COUNT(DISTINCT ${usersTable.id})::int` })
                .from(usersTable)
                .leftJoin(staffTable, eq(staffTable.userId, usersTable.id))
                .leftJoin(studentsTable, eq(studentsTable.userId, usersTable.id))
                .where(whereClause),
            db
                .select({
                    userId: usersTable.id,
                    firstName: usersTable.firstName,
                    lastName: usersTable.lastName,
                    email: usersTable.email,
                    phone: usersTable.phone,
                    isActive: usersTable.isActive,
                    roleName: sql<string>`COALESCE(
                        (
                            SELECT r.name FROM "userRoleTable" ur
                            INNER JOIN "rolesTable" r ON r.id = ur."roleId"
                            WHERE ur."userId" = ${usersTable.id}
                            ORDER BY ur.id ASC
                            LIMIT 1
                        ),
                        'USER'
                    )`,
                    staffId: staffTable.id,
                    employeeCode: staffTable.employeeCode,
                    designation: staffTable.designation,
                    studentId: studentsTable.id,
                    admissionNo: studentsTable.admissionNo,
                    rollNo: studentsTable.rollNo,
                    studentStatus: studentsTable.status
                })
                .from(usersTable)
                .leftJoin(staffTable, eq(staffTable.userId, usersTable.id))
                .leftJoin(studentsTable, eq(studentsTable.userId, usersTable.id))
                .where(whereClause)
                .orderBy(asc(usersTable.firstName), asc(usersTable.lastName), asc(usersTable.id))
                .limit(limit)
                .offset(offset)
        ]);

        const unifiedUsers: any[] = rows.map((u) => {
            const primaryRole = u.roleName || "USER";
            if (u.studentId) {
                return {
                    id: u.studentId + 20000,
                    userId: u.userId,
                    firstName: u.firstName || "Student",
                    lastName: u.lastName || "Member",
                    employeeCode: u.admissionNo ? `ADM-${u.admissionNo}` : `STUD-${u.studentId}`,
                    designation: `Student (Roll No: ${u.rollNo || "N/A"})`,
                    email: u.email,
                    phone: u.phone || "N/A",
                    roleName: "STUDENT",
                    isActive: u.isActive !== false
                };
            }
            if (u.staffId) {
                return {
                    id: u.staffId,
                    userId: u.userId,
                    firstName: u.firstName || "Staff",
                    lastName: u.lastName || "Member",
                    employeeCode: u.employeeCode || `EMP-${u.staffId}`,
                    designation: u.designation || "Staff",
                    email: u.email,
                    phone: u.phone || "N/A",
                    roleName: primaryRole,
                    isActive: u.isActive !== false
                };
            }
            return {
                id: u.userId,
                userId: u.userId,
                firstName: u.firstName || "User",
                lastName: u.lastName || "Member",
                employeeCode: `ADM-${u.userId.substring(0, 8).toUpperCase()}`,
                designation: primaryRole === "SCHOOL_ADMIN" ? "School Administrator" : primaryRole,
                email: u.email,
                phone: u.phone || "N/A",
                roleName: primaryRole,
                isActive: u.isActive !== false
            };
        });

        const total = Number(countRow?.count || 0);

        return res.status(200).json({
            success: true,
            message: "Unified directory retrieved successfully",
            data: unifiedUsers,
            pagination: buildPaginationMeta(total, page, limit),
            status: 200
        });

    } catch (error: any) {
        console.error("Error in getUnifiedSchoolDirectory:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error loading directory",
            error: error.message,
            status: 500
        });
    }
};

const updateAcademicYearStatus = async (req: Request, res: Response) => {
    try {
        const { id, isActive } = req.body;
        const { instituteId, roles } = await getLoggedInUserDetails(req);

        if (!roles.includes('SUPER_ADMIN')) {
            return res.status(403).json({
                message: "Unauthorized. Only Super Admins can manage academic year statuses.",
                status: 403,
            });
        }

        if (id === undefined || id === null || !instituteId) {
            return res.status(400).json({
                message: "Academic Year ID is required",
                status: 400,
            });
        }

        // Validate the academic year exists and belongs to this institute
        const year = await db
            .select()
            .from(academicYearsTable)
            .where(
                and(
                    eq(academicYearsTable.id, id),
                    eq(academicYearsTable.instituteId, instituteId)
                )
            )
            .limit(1);

        if (year.length === 0) {
            return res.status(404).json({
                message: "Academic year not found for this institute",
                status: 404,
            });
        }

        // If setting active, deactivate all other years of this institute first
        if (isActive) {
            await db
                .update(academicYearsTable)
                .set({ isActive: false })
                .where(eq(academicYearsTable.instituteId, instituteId));
        }

        // Update target year status
        const [updatedYear] = await db
            .update(academicYearsTable)
            .set({ isActive })
            .where(
                and(
                    eq(academicYearsTable.id, id),
                    eq(academicYearsTable.instituteId, instituteId)
                )
            )
            .returning();

        return res.status(200).json({
            message: `Academic year marked as ${isActive ? "active" : "inactive"} successfully`,
            status: 200,
            data: updatedYear,
        });

    } catch (error) {
        console.error("Error updating academic year status: ", error);
        return res.status(500).json({
            message: "Internal Server Error updating academic year status",
            status: 500,
        });
    }
};

export { createAcademicYear, createStaff, getStaffByInstitute, getAcademicYears, getAllSchoolAdmins, getSchoolAdmins, getUnifiedSchoolDirectory, updateAcademicYearStatus, updateStaff, deleteStaff };


// TODOS : Automate the creation of next academic year based on current year end date. (Future Feature)
// 1. Admin clicks ONE button: "Setup Next Academic Year"
// 2. System automatically:
// - Creates academic year
//     - Clones ALL classes from current year
//         - Clones ALL sections
//             - Assigns default subjects
// 3. Admin reviews and confirms
// 4. Admin clicks: "Promote All Students"
// 5. System promotes everyone automatically
// 6. Admin manually adjusts exceptions(detained students)