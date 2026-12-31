import type { Request, Response } from "express"
import { db } from "../db";
import { academicYearsTable, classesTable, classSubjectsTable, feeStructuresTable, feeHeadsTable, instituteProfileTable, rolesTable, sectionsTable, staffTable, studentsTable, subjectAllocationsTable, subjectsTable, teacherProfileTable, userRoleTable, usersTable, subscriptionPlansTable, subscriptionPricesTable, instituteSubscriptionsTable, subscriptionPaymentsTable } from "../models";
import { and, asc, countDistinct, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { uploadImageToCloudinary } from "../helpers/uploadToCloudinary";
import bcrypt from "bcrypt";
import type { TokenUser } from "../interface";
import { getLoggedInUserDetails } from "../services/auth.service";
import { slugify } from "../helpers/slugifyDeslugify";
import { sendAdminWelcomeEmail } from "../helpers/firstTimeLoginEmail";
import { invalidateUserStatusCache } from "../helpers/userStatusCache";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    MAX_LOOKUP_LIMIT,
    parsePaginationParams
} from "../helpers/pagination.helper";

const createSchool = async (req: Request, res: Response) => {
    try {
        const { schoolName, affiliationNumber, address, main_phone, primaryEmail, office_hours_Mon_Fri, office_hours_Sat, office_hours_Sun = "Off", website, landmark, area, city, state, pincode, medium, establishedYear, founderName, missionStatement, visionStatement, coreValues, tags, boardsAffiliated, notableAlumni, status } = req.body;

        if ([schoolName, affiliationNumber, address, main_phone, primaryEmail, office_hours_Mon_Fri, office_hours_Sat, website, landmark, city, state, pincode].some(field => field.trim() === "" || !field)) {
            return res.json({ status: 400, message: "Missing required fields" }).status(400);
        }

        const slug = slugify(schoolName);

        const contactInformation = {
            main_phone,
            emails: {
                primary: primaryEmail
            },
            office_hours: {
                monday_to_friday: office_hours_Mon_Fri,
                saturday: office_hours_Sat,
                sunday: office_hours_Sun
            },
            website,
            address_details: {
                landmark,
                area,
                city,
                state,
                pincode
            }
        }

        const additionalInformation = {
            establishedYear,
            founderName,
            missionStatement,
            visionStatement,
            coreValues,
            notableAlumni,
            tags,
            boardsAffiliated,
        }

        const [existingInstitute] = await db
            .select()
            .from(instituteProfileTable)
            .where(
                or(
                    eq(instituteProfileTable.schoolName, schoolName),
                    eq(instituteProfileTable.affiliationNumber, affiliationNumber),
                    eq(sql`${instituteProfileTable.contactInfo}->'emails'->>'primary'`, primaryEmail)
                )
            )
            .limit(1);

        if (existingInstitute) {
            return res.status(409).json({ status: 409, message: "This school already exists!" });
        }

        const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
        const logoImageLocalPath = files?.instituteLogo?.[0]?.path;

        if (!logoImageLocalPath) {
            return res.status(400).json({ status: 400, message: "Logo-image file is missing" })
        }

        const logoImage = await uploadImageToCloudinary(logoImageLocalPath, "School_Erp_Logos");

        if (!logoImage) {
            return res.status(500).json({ status: 500, message: "Failed to upload logo image" });
        }

        // 1. Validate plan and price BEFORE starting the transaction
        const { planId, billingPeriod } = req.body;
        let selectedPlanId = planId ? Number(planId) : null;
        let selectedPriceId = null;
        let selectedPeriod = billingPeriod || "MONTHLY";
        let subStatus = "ACTIVE";
        let endDate = new Date();
        let trialEndDate = null;

        if (planId) {
            // Validate that the plan exists
            const [plan] = await db.select().from(subscriptionPlansTable).where(eq(subscriptionPlansTable.id, selectedPlanId!)).limit(1);
            if (!plan) {
                return res.status(400).json({ status: 400, message: "Invalid planId: Selected plan does not exist" });
            }

            // Find matching price record
            const [price] = await db.select().from(subscriptionPricesTable).where(
                and(
                    eq(subscriptionPricesTable.planId, selectedPlanId!),
                    eq(subscriptionPricesTable.billingPeriod, selectedPeriod)
                )
            ).limit(1);

            if (!price) {
                return res.status(400).json({
                    status: 400,
                    message: `No price record matches planId: ${planId} and billingPeriod: ${selectedPeriod}`
                });
            }

            selectedPriceId = price.id;

            if (selectedPeriod === "MONTHLY") {
                endDate.setMonth(endDate.getMonth() + 1);
            } else if (selectedPeriod === "HALF_YEARLY") {
                endDate.setMonth(endDate.getMonth() + 6);
            } else if (selectedPeriod === "ANNUALLY") {
                endDate.setFullYear(endDate.getFullYear() + 1);
            }
        } else {
            // Default to lowest tier basic plan with 14-day trial
            const [basicPlan] = await db.select().from(subscriptionPlansTable).where(eq(subscriptionPlansTable.slug, 'basic')).limit(1);
            if (basicPlan) {
                selectedPlanId = basicPlan.id;
            } else {
                const [anyPlan] = await db.select().from(subscriptionPlansTable).limit(1);
                if (anyPlan) {
                    selectedPlanId = anyPlan.id;
                }
            }

            if (!selectedPlanId) {
                return res.status(400).json({ status: 400, message: "No subscription plans exist to assign a trial. Cannot complete onboarding." });
            }

            const [firstPrice] = await db.select().from(subscriptionPricesTable).where(eq(subscriptionPricesTable.planId, selectedPlanId)).limit(1);
            if (!firstPrice) {
                return res.status(400).json({ status: 400, message: "No price records exist for the trial plan. Cannot complete onboarding." });
            }
            selectedPriceId = firstPrice.id;

            subStatus = "TRIALING";
            trialEndDate = new Date();
            trialEndDate.setDate(trialEndDate.getDate() + 14);
            endDate = trialEndDate;
        }

        // 2. Perform both inserts inside a single database transaction
        let newInstitute;
        await db.transaction(async (tx) => {
            const [insertedInst] = await tx.insert(instituteProfileTable).values({
                schoolName,
                affiliationNumber,
                slug,
                status,
                address,
                logoUrl: logoImage?.secure_url,
                medium,
                contactInfo: contactInformation,
                additionalInfo: additionalInformation,
            }).returning();

            if (!insertedInst) {
                throw new Error("Failed to register the institute");
            }

            newInstitute = insertedInst;

            // Insert subscription mapping
            await tx.insert(instituteSubscriptionsTable).values({
                instituteId: newInstitute.id,
                planId: selectedPlanId!,
                priceId: selectedPriceId!,
                status: subStatus as any,
                startDate: new Date(),
                endDate: endDate,
                trialEndDate: trialEndDate,
                cancelAtPeriodEnd: false
            });
        });

        return res.status(201).json({ message: "Institute created Successfully", data: newInstitute });

    } catch (error) {
        console.error("Errro Creating institute : ", error);
        return res.status(500).json({ status: 500, message: "Internal Server Error" });
    }
}

// TODO: Send email to the school admin with his/her login credentials and other details after creating the school admin account.
const createSchoolAdmin = async (req: Request, res: Response) => {
    try {
        // const { instituteId } = await getLoggedInUserDetails(req)

        // Getting the instituteId from req.body because while creating school admin , the super admin will not be having instituteId in his token details as he is not linked to any institute but he can create multiple school admins for different schools using the same API and that is why sending instituteId in req.body
        const { firstName, lastName, email, phone, gender, password, isActive, roleName, instituteId } = req.body;

        if ([firstName, lastName, email, phone, gender, password, roleName].some(field => field.trim() === "" || !field)) {
            return res.status(400).json({ status: 400, message: "Provide all required fields" });
        }

        if (!instituteId) {
            return res.status(400).json({ status: 400, message: "Institute Id is required" });
        }

        const [existingUser] = await db.select().from(usersTable).where(eq(usersTable.email, email));

        if (existingUser) {
            return res.status(409).json({ message: "User with this email already exists!", status: 409 });
        }

        if (roleName === "SUPER_ADMIN") {
            return res.status(403).json({ status: 403, message: "You Cannot assign SUPER_ADMIN role" });
        }

        const [targetRole] = await db.select({ id: rolesTable.id, name: rolesTable.name }).from(rolesTable).where(eq(rolesTable.name, roleName)).limit(1);

        if (!targetRole) {
            return res.status(404).json({ status: 404, message: `Role '${roleName}' not found in the database.` });
        }

        const encryptedPassword = bcrypt.hashSync(password, Number(process.env.SALT_ROUNDS)).toString();

        const [schoolAdmin] = await db.insert(usersTable).values({
            firstName,
            lastName,
            instituteId,
            email,
            phone,
            gender,
            password_hash: encryptedPassword,
            isActive,
        }).returning({
            id: usersTable.id,
            firstName: usersTable.firstName,
            lastName: usersTable.lastName,
            email: usersTable.email
        });

        if (!schoolAdmin) {
            return res.status(404).json({ message: "Failed to register the admin" });
        }

        // Safely resolve assignedBy from req.user which can be string | JwtPayload
        const assignedBy = (req.user && typeof req.user !== "string" && "id" in req.user) ? (req.user as TokenUser).id : undefined;

        const [userRoleAssignment] = await db.insert(userRoleTable).values({
            userId: schoolAdmin.id,         // The user we just created
            roleId: targetRole.id,      // The role they should have (TEACHER, ACCOUNTANT, etc.)
            assignedBy: assignedBy      // Assigned by super admin only
        }).returning();

        if (!userRoleAssignment) {
            // Rollback: Delete the user if role assignment fails
            await db.delete(usersTable).where(eq(usersTable.id, schoolAdmin.id));
            return res
                .status(500)
                .json({ status: 500, message: "Failed to assign role to user" });
        }

        const [schoolInfo] = await db
            .select({ schoolName: instituteProfileTable.schoolName })
            .from(instituteProfileTable)
            .where(eq(instituteProfileTable.id, instituteId))
            .limit(1);

        // Non-blocking welcome email so SMTP issues never fail account creation
        const emailResult = await sendAdminWelcomeEmail({
            email,
            fullName: `${firstName} ${lastName}`.trim(),
            temporaryPassword: password,
            roleName: targetRole.name,
            schoolName: schoolInfo?.schoolName || "School ERP"
        });

        return res.status(201).json({
            success: true,
            message: `School Admin created successfully with ${roleName} role`,
            emailSent: emailResult.success,
            data: {
                user: schoolAdmin,
                role: targetRole.name,
                schoolId: instituteId
            },
        });

    } catch (error) {
        console.error("Error Creating School Admin : ", error);
        return res.status(500).json({ status: 500, message: "Internal Server Error Creating School Admin" })
    }
}

const createSchoolClass = async (req: Request, res: Response) => {
    try {
        const { className, academicYearId, capacity, board, instituteId: bodyInstituteId } = req.body;
        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
        const targetInstituteId = isSuperAdmin && bodyInstituteId ? Number(bodyInstituteId) : loggedInInstId;

        if (!targetInstituteId || !className || !academicYearId) {
            return res.status(400).json({ message: 'Please provide required fields', status: 400 })
        }

        const targetBoard = (board && typeof board === "string" && board.trim() !== "") ? board.trim().toUpperCase() : "CBSE";

        const [existingClass] = await db
            .select()
            .from(classesTable)
            .where(
                and(
                    eq(classesTable.className, className),
                    eq(classesTable.board, targetBoard),
                    eq(classesTable.academicYearId, academicYearId),
                    eq(classesTable.instituteId, targetInstituteId)
                )
            ).limit(1);

        if (existingClass) {
            return res.status(400).json({ message: `Class '${className}' (${targetBoard}) already exists for this academic year.`, status: 400 });
        }

        const [newClass] = await db.insert(classesTable).values({
            instituteId: targetInstituteId,
            className,
            board: targetBoard,
            academicYearId,
            capacity: capacity ? Number(capacity) : null
        }).returning();

        if (!newClass) {
            return res.status(400).json({ message: 'Failed to create the class', status: 400 });
        }

        return res.status(201).json({ message: 'Class Created Successfully', data: newClass, status: 201 });

    } catch (error) {
        return res.status(500).json({ message: `Internal Server Error creating class`, error: error })
    }
}

const createClassSection = async (req: Request, res: Response) => {
    try {
        const { name, classId, capacity, classTeacherId, roomNumber } = req.body;

        if (!name || !classId) {
            return res.status(400).json({ message: 'Please provide required fields', status: 400 });
        }

        // Fetch class capacity details
        const [targetClass] = await db
            .select()
            .from(classesTable)
            .where(eq(classesTable.id, Number(classId)))
            .limit(1);

        if (!targetClass) {
            return res.status(404).json({ message: 'Target class not found', status: 404 });
        }

        // Check if class has capacity constraint and if new section exceeds it
        if (targetClass.capacity) {
            const [sumResult] = await db
                .select({
                    total: sql<number>`COALESCE(SUM(${sectionsTable.capacity}), 0)`
                })
                .from(sectionsTable)
                .where(eq(sectionsTable.classId, Number(classId)));

            const currentTotalSectionCapacity = Number(sumResult?.total || 0);

            if ((currentTotalSectionCapacity + Number(capacity || 0)) > targetClass.capacity) {
                return res.status(400).json({
                    message: `Total section capacity (${currentTotalSectionCapacity + Number(capacity || 0)}) will exceed the class capacity limit of ${targetClass.capacity} seats.`,
                    status: 400
                });
            }
        }

        const [existingSection] = await db
            .select()
            .from(sectionsTable)
            .where(
                and(
                    eq(sectionsTable.name, name),
                    eq(sectionsTable.classId, Number(classId))
                )
            ).limit(1);

        if (existingSection) {
            return res.status(400).json({ message: 'The section with this name already exists for this class', status: 400 });
        }

        const [newSection] = await db.insert(sectionsTable).values({
            name,
            classId: Number(classId),
            classTeacherId: classTeacherId ? Number(classTeacherId) : null,
            capacity: capacity ? Number(capacity) : null,
            roomNumber
        }).returning();

        if (!newSection) {
            return res.status(400).json({ message: 'Failed to create the section', status: 400 });
        }

        return res.status(201).json({ message: 'Section created Successfully', data: newSection, status: 201 });

    } catch (error) {
        return res.status(500).json({ message: 'Internal server error creating section for class', error: error, status: 500 })
    }
}

const createSubject = async (req: Request, res: Response) => {
    try {
        const { instituteId } = await getLoggedInUserDetails(req)
        const { name, code, type, description, isActive } = req.body;

        if (!instituteId || !name || !type) {
            return res.status(400).json({ message: "Please provide the required fields", status: 400 });
        }

        const [existingSubject] = await db
            .select()
            .from(subjectsTable)
            .where(
                and(
                    eq(subjectsTable.name, name),
                    eq(subjectsTable.instituteId, instituteId),
                    eq(subjectsTable.type, type)
                )
            ).limit(1);

        if (existingSubject) {
            return res.status(400).json({ message: "The subject already exists for this school", status: 400 })
        }

        const [newSubject] = await db
            .insert(subjectsTable)
            .values({
                instituteId,
                name,
                type,
                code,
                description,
                isActive
            }).returning();

        if (!newSubject) {
            return res.status(400).json({ message: "Failed to create the subject", status: 400 })
        }

        return res.status(201).json({ message: "Subject created successfully", status: 201 });

    } catch (error) {
        return res.status(500).json({ message: 'Internal server error creating subject', status: 500 })
    }
}

const createClassSubject = async (req: Request, res: Response) => {
    try {
        const { classId, subjectId, academicYearId, displayName, maxMarks, minPassingMarks, isCompulsory, isActive } = req.body;

        if (!classId || !subjectId || !academicYearId || !displayName) {
            return res.status(400).json({
                message: "Please provide required fields for creating subject for this class",
                status: 400
            });
        }

        const [exstingClassSubject] = await db
            .select()
            .from(classSubjectsTable)
            .where(
                and(
                    eq(classSubjectsTable.classId, classId),
                    eq(classSubjectsTable.academicYearId, academicYearId),
                    eq(classSubjectsTable.subjectId, subjectId),
                )
            ).limit(1);

        if (exstingClassSubject) {
            return res.status(400).json({
                message: "This subject already exists for this class",
                status: 400
            });
        }

        const [newClassSubject] = await db
            .insert(classSubjectsTable)
            .values({
                classId,
                subjectId,
                academicYearId,
                displayName,
                maxMarks,
                minPassingMarks,
                isCompulsory,
                isActive
            }).returning();

        if (!newClassSubject) {
            return res.status(400).json({
                message: "Failed to create the classSubject",
                status: 400
            })
        }

        return res.status(201).json({
            message: "New Class Subject created successfully",
            status: 201
        });

    } catch (error) {
        return res.status(500).json({
            message: "Internal Server Error creating subject for a class",
            status: 500
        })
    }
}

const allocateTeacherToSubject = async (req: Request, res: Response) => {
    try {
        const { instituteId } = await getLoggedInUserDetails(req)
        const { academicYearId, classId, sectionId, subjectId, staffId } = req.body;

        if (!academicYearId || !classId || !sectionId || !subjectId || !staffId || !instituteId) {
            return res.status(400).json({
                message: "Please provide all the required fields",
                status: 400
            });
        }

        // Check if he/she is already a teacher
        const [isTeacherCheck] = await db
            .select()
            .from(teacherProfileTable)
            .where(
                and(
                    eq(teacherProfileTable.staffId, staffId),
                    eq(teacherProfileTable.instituteId, instituteId)
                )
            ).limit(1);

        if (!isTeacherCheck) {
            return res.status(400).json({
                message: "Please check if the user to which subject is being assigned is a teacher and is enrolled in your institute only",
                status: 400
            })
        }

        const [alreadyAllocated] = await db
            .select()
            .from(subjectAllocationsTable)
            .where(
                and(
                    eq(subjectAllocationsTable.academicYearId, academicYearId),
                    eq(subjectAllocationsTable.classSubjectId, subjectId),
                    eq(subjectAllocationsTable.classId, classId),
                    eq(subjectAllocationsTable.sectionId, sectionId),
                    eq(subjectAllocationsTable.teacherId, staffId)
                )
            ).limit(1);

        if (alreadyAllocated) {
            return res.status(400).json({
                success: false,
                message: "This subject is already allocated to this teacher for this class and section"
            });
        }

        const [newAllocation] = await db
            .insert(subjectAllocationsTable)
            .values(
                {
                    academicYearId,
                    instituteId,
                    classId,
                    sectionId,
                    classSubjectId: subjectId,
                    teacherId: staffId
                }
            ).returning();

        if (!newAllocation) {
            return res.status(400).json({
                message: "Failed to allocate the teacher for this subject",
                status: 400
            })
        }

        return res.status(201).json({
            message: "Teacher allocated successfully",
            status: 201
        });

    } catch (error) {
        return res.status(500).json({ message: "Internal Server Error allocating teacher to subject", status: 500 })
    }
}

// TODO: Create the plan , revenue tables and link it with the institutesTable id and then send it in the below API
const getAllSchools = async (req: Request, res: Response) => {
    try {
        const { roles } = await getLoggedInUserDetails(req);

        if (!roles.includes('SUPER_ADMIN')) {
            return res.status(401).json({ message: "Unauthorized User", status: 401 })
        }

        const q = req.query as Record<string, any>;
        const explicitPaging = q.page !== undefined || q.limit !== undefined;
        const { page, limit, offset } = explicitPaging
            ? parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100, allowAll: true })
            : { page: 1, limit: MAX_LOOKUP_LIMIT, offset: 0 };

        const conditions: any[] = [];
        const statusFilter = q.status ? String(q.status).toUpperCase() : "ALL";
        if (statusFilter === "SUB_ATTENTION") {
            conditions.push(
                sql`(
                    ${instituteSubscriptionsTable.id} IS NULL
                    OR UPPER(COALESCE(${instituteSubscriptionsTable.status}::text, '')) IN ('PAST_DUE', 'UNPAID', 'EXPIRED', 'CANCELED', '')
                    OR ${instituteSubscriptionsTable.endDate} <= (NOW() + INTERVAL '14 days')
                )`
            );
        } else if (statusFilter !== "ALL") {
            conditions.push(eq(instituteProfileTable.status, statusFilter as any));
        }

        const searchPattern = buildSafeIlikePattern(q.search);
        if (searchPattern) {
            conditions.push(
                or(
                    ilike(instituteProfileTable.schoolName, searchPattern),
                    ilike(instituteProfileTable.slug, searchPattern),
                    ilike(instituteProfileTable.affiliationNumber, searchPattern),
                    sql`COALESCE(${instituteProfileTable.contactInfo}::text, '') ILIKE ${searchPattern}`
                )!
            );
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const latestSubQuery = db
            .select({
                instituteId: instituteSubscriptionsTable.instituteId,
                latestSubId: sql<number>`max(${instituteSubscriptionsTable.id})`.as('latest_sub_id')
            })
            .from(instituteSubscriptionsTable)
            .groupBy(instituteSubscriptionsTable.instituteId)
            .as('latest_sub_query');

        const [[countRow], getAllSchools] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(instituteProfileTable)
                .where(whereClause),
            db
                .select({
                    // Institute fields
                    schoolId: instituteProfileTable.id,
                    schoolName: instituteProfileTable.schoolName,
                    schoolSlug: instituteProfileTable.slug,
                    affiliationNumber: instituteProfileTable.affiliationNumber,
                    schoolStatus: instituteProfileTable.status,
                    address: instituteProfileTable.address,
                    schoolInfo: instituteProfileTable.contactInfo,
                    createdAt: instituteProfileTable.createdAt,
                    // Counts
                    totalStudents: countDistinct(studentsTable.id),
                    totalStaff: countDistinct(staffTable.id),
                    // Subscription details
                    planName: subscriptionPlansTable.name,
                    planSlug: subscriptionPlansTable.slug,
                    planPrice: subscriptionPricesTable.amount,
                    planCurrency: subscriptionPricesTable.currency,
                    maxStudents: subscriptionPlansTable.maxStudents,
                    maxStaff: subscriptionPlansTable.maxStaff,
                    billingCycle: subscriptionPricesTable.billingPeriod,
                    subscriptionStatus: instituteSubscriptionsTable.status,
                    subscriptionStartDate: instituteSubscriptionsTable.startDate,
                    renewalDate: instituteSubscriptionsTable.endDate,
                    trialEndDate: instituteSubscriptionsTable.trialEndDate,
                    cancelAtPeriodEnd: instituteSubscriptionsTable.cancelAtPeriodEnd,
                })
                .from(instituteProfileTable)
                .leftJoin(studentsTable, eq(studentsTable.instituteId, instituteProfileTable.id))
                .leftJoin(staffTable, eq(staffTable.instituteId, instituteProfileTable.id))
                .leftJoin(latestSubQuery, eq(latestSubQuery.instituteId, instituteProfileTable.id))
                .leftJoin(instituteSubscriptionsTable, eq(instituteSubscriptionsTable.id, latestSubQuery.latestSubId))
                .leftJoin(subscriptionPlansTable, eq(instituteSubscriptionsTable.planId, subscriptionPlansTable.id))
                .leftJoin(subscriptionPricesTable, eq(instituteSubscriptionsTable.priceId, subscriptionPricesTable.id))
                .where(whereClause)
                .groupBy(
                    instituteProfileTable.id,
                    instituteSubscriptionsTable.id,
                    subscriptionPlansTable.id,
                    subscriptionPricesTable.id
                )
                .orderBy(asc(instituteProfileTable.schoolName), asc(instituteProfileTable.id))
                .limit(limit)
                .offset(offset)
        ]);

        const total = Number(countRow?.count || 0);

        return res.status(200).json({
            message: getAllSchools.length === 0 ? "No Schools Found" : "Fetched All Schools",
            data: getAllSchools,
            pagination: buildPaginationMeta(total, page, limit),
            status: 200
        });


    } catch (error) {
        console.error("Error fetching all the schools: ", error);
        return res.status(500).json({ message: "Internal Server Error fetching all schools", status: 500 })
    }
}

const getSchoolDetails = async (req: Request, res: Response) => {
    try {
        const { slug } = await req.params;

        if (!slug) {
            return res.status(400).json({ message: "Invalid School Slug", status: 400 });
        }

        const schoolDetails = await db
            .select({
                // --- HERO + QUICK STATS ---
                id: instituteProfileTable.id,
                schoolName: instituteProfileTable.schoolName,
                slug: instituteProfileTable.slug,
                affiliationNumber: instituteProfileTable.affiliationNumber,
                status: instituteProfileTable.status,
                address: instituteProfileTable.address,
                logoUrl: instituteProfileTable.logoUrl,
                medium: instituteProfileTable.medium,
                contactInfo: instituteProfileTable.contactInfo,
                additionalInfo: instituteProfileTable.additionalInfo,

                // --- CLASSES (Academics section) ---
                classes: sql<{
                    id: number;
                    className: string;
                    orderIndex: number | null;
                    capacity: number | null;
                    academicYearId: number;
                    academicYearName: string;
                    sections: {
                        id: number;
                        name: string;
                        capacity: number | null;
                        roomNumber: string | null;
                        classTeacherId: number | null;
                    }[];
                    classSubjects: {
                        id: number;
                        subjectId: number;
                        displayName: string;
                        isCompulsory: boolean;
                        subjectName: string;
                        subjectType: string;
                    }[];
                }[]>`
                    COALESCE(
                        json_agg(DISTINCT jsonb_build_object(
                            'id', ${classesTable.id},
                            'className', ${classesTable.className},
                            'board', ${classesTable.board},
                            'orderIndex', ${classesTable.orderIndex},
                            'capacity', ${classesTable.capacity},
                            'academicYearId', ${classesTable.academicYearId},
                            'academicYearName', ${academicYearsTable.name},
                            'sections', (
                                SELECT COALESCE(json_agg(json_build_object(
                                    'id', s.id,
                                    'name', s.name,
                                    'capacity', s.capacity,
                                    'roomNumber', s."roomNumber",
                                    'classTeacherId', s."classTeacherId"
                                )), '[]')
                                FROM "sectionsTable" s
                                WHERE s."classId" = ${classesTable.id}
                            ),
                            'classSubjects', (
                                SELECT COALESCE(json_agg(json_build_object(
                                    'id', cs.id,
                                    'subjectId', cs."subjectId",
                                    'displayName', cs."displayName",
                                    'isCompulsory', cs."isCompulsory",
                                    'subjectName', sub.name,
                                    'subjectType', sub.type
                                )), '[]')
                                FROM "classSubjectsTable" cs
                                INNER JOIN "subjectsTable" sub ON cs."subjectId" = sub.id
                                WHERE cs."classId" = ${classesTable.id}
                            )
                        )) FILTER (WHERE ${classesTable.id} IS NOT NULL),
                        '[]'
                    )
                `,

                // --- FEE STRUCTURES (Fee section) ---
                feeStructures: sql<{
                    id: number;
                    classId: number;
                    feeHeadId: number;
                    feeHeadName: string | null;
                    feeType: string | null;
                    amount: string;
                    frequency: string;
                    isCompulsory: boolean;
                    dueDay: number | null;
                }[]>`
                    COALESCE(
                        json_agg(DISTINCT jsonb_build_object(
                            'id', ${feeStructuresTable.id},
                            'classId', ${feeStructuresTable.classId},
                            'feeHeadId', ${feeStructuresTable.feeHeadId},
                            'feeHeadName', ${feeHeadsTable.feeName},
                            'feeType', ${feeHeadsTable.feeType},
                            'amount', ${feeStructuresTable.amount},
                            'frequency', ${feeStructuresTable.frequency},
                            'isCompulsory', ${feeStructuresTable.isCompulsory},
                            'dueDay', ${feeStructuresTable.dueDay}
                        )) FILTER (WHERE ${feeStructuresTable.id} IS NOT NULL),
                        '[]'
                    )
                `,

                // --- STAFF (Faculty section) ---
                staff: sql<{
                    id: number;
                    firstName: string;
                    lastName: string;
                    designation: string;
                    department: string | null;
                    joiningDate: string;
                }[]>`
                    COALESCE(
                        json_agg(DISTINCT jsonb_build_object(
                            'id', ${staffTable.id},
                            'firstName', ${staffTable.firstName},
                            'lastName', ${staffTable.lastName},
                            'designation', ${staffTable.designation},
                            'department', ${staffTable.department},
                            'joiningDate', ${staffTable.joiningDate}
                        )) FILTER (WHERE ${staffTable.id} IS NOT NULL),
                        '[]'
                    )
                `,

                // --- STUDENT COUNT (Quick Stats) ---
                totalStudents: sql<number>`
                    COUNT(DISTINCT ${studentsTable.id})
                `,
            })
            .from(instituteProfileTable)
            .leftJoin(classesTable, eq(classesTable.instituteId, instituteProfileTable.id))
            .leftJoin(academicYearsTable, eq(classesTable.academicYearId, academicYearsTable.id))
            .leftJoin(feeStructuresTable, eq(feeStructuresTable.instituteId, instituteProfileTable.id))
            .leftJoin(feeHeadsTable, eq(feeStructuresTable.feeHeadId, feeHeadsTable.id))
            .leftJoin(staffTable, eq(staffTable.instituteId, instituteProfileTable.id))
            .leftJoin(studentsTable, eq(studentsTable.instituteId, instituteProfileTable.id))
            .where(eq(instituteProfileTable.slug, slug))
            .groupBy(instituteProfileTable.id)
            .limit(1);

        if (!schoolDetails.length) {
            return res.status(404).json({
                message: "School not found",
                status: 404
            })
        }

        const instituteId = schoolDetails[0]!.id;

        const [latestSubscription] = await db
            .select({
                id: instituteSubscriptionsTable.id,
                planId: instituteSubscriptionsTable.planId,
                planName: subscriptionPlansTable.name,
                planSlug: subscriptionPlansTable.slug,
                maxStudents: subscriptionPlansTable.maxStudents,
                maxStaff: subscriptionPlansTable.maxStaff,
                amount: subscriptionPricesTable.amount,
                currency: subscriptionPricesTable.currency,
                billingCycle: subscriptionPricesTable.billingPeriod,
                status: instituteSubscriptionsTable.status,
                startDate: instituteSubscriptionsTable.startDate,
                endDate: instituteSubscriptionsTable.endDate,
                trialEndDate: instituteSubscriptionsTable.trialEndDate,
                cancelAtPeriodEnd: instituteSubscriptionsTable.cancelAtPeriodEnd,
            })
            .from(instituteSubscriptionsTable)
            .leftJoin(subscriptionPlansTable, eq(instituteSubscriptionsTable.planId, subscriptionPlansTable.id))
            .leftJoin(subscriptionPricesTable, eq(instituteSubscriptionsTable.priceId, subscriptionPricesTable.id))
            .where(eq(instituteSubscriptionsTable.instituteId, instituteId))
            .orderBy(desc(instituteSubscriptionsTable.id))
            .limit(1);

        const subscriptionPayments = await db
            .select({
                id: subscriptionPaymentsTable.id,
                amount: subscriptionPaymentsTable.amount,
                currency: subscriptionPaymentsTable.currency,
                paymentGateway: subscriptionPaymentsTable.paymentGateway,
                gatewayTransactionId: subscriptionPaymentsTable.gatewayTransactionId,
                invoiceNumber: subscriptionPaymentsTable.invoiceNumber,
                status: subscriptionPaymentsTable.status,
                invoiceUrl: subscriptionPaymentsTable.invoiceUrl,
                paidAt: subscriptionPaymentsTable.paidAt,
                dueDate: subscriptionPaymentsTable.dueDate,
                createdAt: subscriptionPaymentsTable.createdAt,
            })
            .from(subscriptionPaymentsTable)
            .where(eq(subscriptionPaymentsTable.instituteId, instituteId))
            .orderBy(desc(subscriptionPaymentsTable.createdAt))
            .limit(10);

        return res.status(200).json({
            message: "Fetched School Details Successfully",
            data: {
                ...schoolDetails[0],
                subscription: latestSubscription || null,
                subscriptionPayments,
            },
            status: 200
        });


    } catch (error) {
        console.error("Error fetching schoolDetails: ", error);
        return res.status(500).json({ message: "Internal Server Error fetching schoolDetails", status: 500 })
    }
}

const updateUserStatus = async (req: Request, res: Response) => {
    try {
        const { userId, isActive } = req.body;

        if (!userId || typeof isActive !== "boolean") {
            return res.status(400).json({ message: "Please provide required fields", status: 400 })
        }

        const [existingUser] = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.id, userId))
            .limit(1);

        if (!existingUser) {
            return res.status(404).json({ message: "User not found", status: 404 })
        }

        const {
            instituteId: loggedInInstId,
            isSuperAdmin,
            loggedInUserId
        } = await getLoggedInUserDetails(req);

        if (loggedInUserId && userId === loggedInUserId && !isActive) {
            return res.status(400).json({
                message: "You cannot deactivate your own active account.",
                status: 400
            });
        }

        if (!isSuperAdmin && existingUser.instituteId !== loggedInInstId) {
            return res.status(403).json({
                message: "Access denied. You cannot update users from another institute.",
                status: 403
            });
        }

        if (!isSuperAdmin) {
            const [isTargetSuper] = await db
                .select({ id: userRoleTable.id })
                .from(userRoleTable)
                .innerJoin(rolesTable, eq(userRoleTable.roleId, rolesTable.id))
                .where(
                    and(eq(userRoleTable.userId, userId), eq(rolesTable.name, "SUPER_ADMIN"))
                )
                .limit(1);
            if (isTargetSuper) {
                return res.status(403).json({
                    message: "Only a SUPER_ADMIN can modify a platform administrator.",
                    status: 403
                });
            }
        }

        const [updatedUser] = await db.update(usersTable)
            .set({ isActive })
            .where(eq(usersTable.id, userId))
            .returning({
                id: usersTable.id,
                firstName: usersTable.firstName,
                lastName: usersTable.lastName,
                email: usersTable.email,
                isActive: usersTable.isActive
            });

        if (!updatedUser) {
            return res.status(400).json({ message: "Failed to update user status", status: 400 })
        }

        // Immediate 0-second session revocation / reactivation
        invalidateUserStatusCache(userId);

        return res.status(200).json({ message: "User status updated successfully", data: updatedUser, status: 200 })

    } catch (error) {
        console.error("Error updating userStatus: ", error);
        return res.status(500).json({ message: "Internal Server Error updating userStatus", status: 500 })
    }
}

const updateSchoolDetails = async (req: Request, res: Response) => {
    try {
        const { slug } = req.params;

        if (!slug) {
            return res.status(400).json({ status: 400, message: "Invalid School Slug" });
        }

        const [existingInstitute] = await db
            .select()
            .from(instituteProfileTable)
            .where(eq(instituteProfileTable.slug, slug))

        if (!existingInstitute) {
            return res.status(404).json({ status: 404, message: "Institute not found" })
        }

        // ── scalar fields from req.body ──
        const {
            schoolName,
            primaryEmail,
            affiliationNumber,
            main_phone,
            website,
            city,
            state,
            address,
            landmark,
            office_hours_Mon_Fri,
            office_hours_Sat,
            office_hours_Sun = "Off",
            pincode,
            medium,
            establishedYear,
            founderName,
            missionStatement,
            visionStatement,
        } = req.body

        // ── array fields — normalize string | string[] → string[] ──
        const toArray = (val: any): string[] => {
            if (!val) return []
            return Array.isArray(val) ? val : [val]
        }

        const coreValues = toArray(req.body.coreValues)
        const tags = toArray(req.body.tags)
        const boardsAffiliated = toArray(req.body.boardsAffiliated)
        const notableAlumni = toArray(req.body.notableAlumni)

        // ── logo — only update if a new file was uploaded ──
        const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined
        const logoFile = files?.instituteLogo?.[0]
        let logoUrl = existingInstitute.logoUrl  // keep existing by default

        if (logoFile) {
            const uploaded = await uploadImageToCloudinary(logoFile.path, "School_Erp_Logos")
            if (!uploaded) {
                return res.status(500).json({ status: 500, message: "Failed to upload logo image" })
            }
            logoUrl = uploaded.secure_url
        }

        // ── build updated nested objects ──
        const contactInfo = {
            main_phone,
            emails: {
                primary: primaryEmail
            },
            office_hours: {
                monday_to_friday: office_hours_Mon_Fri,
                saturday: office_hours_Sat,
                sunday: office_hours_Sun,
            },
            website,
            address_details: {
                landmark,
                city,
                state,
                pincode,
            }
        }

        const additionalInfo = {
            establishedYear: establishedYear ? Number(establishedYear) : undefined,
            founderName,
            missionStatement,
            visionStatement,
            coreValues,
            notableAlumni,
            tags,
            boardsAffiliated,
        }

        // ── update ──
        const [updatedInstitute] = await db
            .update(instituteProfileTable)
            .set({
                schoolName,
                affiliationNumber,
                address,
                medium,
                logoUrl,
                contactInfo,
                additionalInfo,
                updatedAt: new Date()
            })
            .where(eq(instituteProfileTable.slug, slug))
            .returning()

        if (!updatedInstitute) {
            return res.status(500).json({ status: 500, message: "Failed to update institute" })
        }

        return res.status(200).json({
            status: 200,
            message: "Institute updated successfully",
            data: updatedInstitute
        })

    } catch (error) {
        console.error("Error updating SchoolDetails: ", error);
        return res.status(500).json({ message: "Internal Server Error updating schoolDetails", status: 500 })
    }
}

const updateSchoolStatus = async (req: Request, res: Response) => {
    try {
        const { slug } = req.params
        const { status } = req.body

        if (!slug) {
            return res.status(400).json({ message: "Invalid School Slug", status: 400 })
        }

        const VALID_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'PENDING_APPROVAL']

        if (!status || !VALID_STATUSES.includes(status)) {
            return res.status(400).json({ message: "Invalid status value", status: 400 })
        }

        const [existingInstitute] = await db
            .select()
            .from(instituteProfileTable)
            .where(eq(instituteProfileTable.slug, slug))

        if (!existingInstitute) {
            return res.status(404).json({ message: "Institute not found", status: 404 })
        }

        const [updatedInstitute] = await db
            .update(instituteProfileTable)
            .set({ status, updatedAt: new Date() })
            .where(eq(instituteProfileTable.slug, slug))
            .returning()

        if (!updatedInstitute) {
            return res.status(500).json({ message: "Failed to update school status", status: 500 })
        }

        return res.status(200).json({
            message: `School status updated to ${status} successfully`,
            data: updatedInstitute,
            status: 200
        })

    } catch (error) {
        console.error("Error updating school status:", error)
        return res.status(500).json({ message: "Internal Server Error updating school status", status: 500 })
    }
}

const updateSchoolClass = async (req: Request, res: Response) => {
    try {
        const classId = Number(req.params.id);
        const { className, academicYearId, capacity, board } = req.body;
        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);

        if (!classId) {
            return res.status(400).json({ message: "Class ID is required", status: 400 });
        }

        const [existingClass] = await db
            .select()
            .from(classesTable)
            .where(eq(classesTable.id, classId))
            .limit(1);

        if (!existingClass) {
            return res.status(404).json({ message: "Class not found", status: 404 });
        }

        // Check RBAC context
        if (!isSuperAdmin && existingClass.instituteId !== loggedInInstId) {
            return res.status(403).json({ message: "Forbidden: You cannot modify another school's class", status: 403 });
        }

        const checkBoard = (board && typeof board === "string" && board.trim() !== "") ? board.trim().toUpperCase() : existingClass.board;

        // Check uniqueness if class name, board, or academic year is changing
        if (
            (className && className !== existingClass.className) || 
            (academicYearId && Number(academicYearId) !== existingClass.academicYearId) ||
            (board && checkBoard !== existingClass.board)
        ) {
            const checkName = className || existingClass.className;
            const checkYear = academicYearId ? Number(academicYearId) : existingClass.academicYearId;

            const [duplicateClass] = await db
                .select()
                .from(classesTable)
                .where(
                    and(
                        eq(classesTable.className, checkName),
                        eq(classesTable.board, checkBoard),
                        eq(classesTable.academicYearId, checkYear),
                        eq(classesTable.instituteId, existingClass.instituteId),
                        ne(classesTable.id, classId)
                    )
                )
                .limit(1);

            if (duplicateClass) {
                return res.status(400).json({ message: `A class with name '${checkName}' (${checkBoard}) already exists for the selected academic year.`, status: 400 });
            }
        }

        const [updatedClass] = await db
            .update(classesTable)
            .set({
                className: className || existingClass.className,
                board: checkBoard,
                academicYearId: academicYearId ? Number(academicYearId) : existingClass.academicYearId,
                capacity: capacity !== undefined ? Number(capacity) : existingClass.capacity,
                updatedAt: new Date()
            })
            .where(eq(classesTable.id, classId))
            .returning();

        return res.status(200).json({ message: "Class Updated Successfully", data: updatedClass, status: 200 });

    } catch (error) {
        return res.status(500).json({ message: "Internal Server Error updating class", error });
    }
};

const deleteSchoolClass = async (req: Request, res: Response) => {
    try {
        const classId = Number(req.params.id);
        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);

        if (!classId) {
            return res.status(400).json({ message: "Class ID is required", status: 400 });
        }

        const [existingClass] = await db
            .select()
            .from(classesTable)
            .where(eq(classesTable.id, classId))
            .limit(1);

        if (!existingClass) {
            return res.status(404).json({ message: "Class not found", status: 404 });
        }

        // Check RBAC context
        if (!isSuperAdmin && existingClass.instituteId !== loggedInInstId) {
            return res.status(403).json({ message: "Forbidden: You cannot delete another school's class", status: 403 });
        }

        await db.delete(classesTable).where(eq(classesTable.id, classId));

        return res.status(200).json({ message: "Class Deleted Successfully", status: 200 });

    } catch (error) {
        return res.status(500).json({ message: "Internal Server Error deleting class", error });
    }
};

const updateClassSection = async (req: Request, res: Response) => {
    try {
        const sectionId = Number(req.params.id);
        const { name, capacity, classTeacherId, roomNumber } = req.body;

        if (!sectionId) {
            return res.status(400).json({ message: 'Section ID is required', status: 400 });
        }

        const [existingSection] = await db
            .select()
            .from(sectionsTable)
            .where(eq(sectionsTable.id, sectionId))
            .limit(1);

        if (!existingSection) {
            return res.status(404).json({ message: 'Section not found', status: 404 });
        }

        const classId = existingSection.classId;
        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);

        // Fetch parent class to enforce tenant isolation and capacity constraints
        const [targetClass] = classId
            ? await db
                .select()
                .from(classesTable)
                .where(eq(classesTable.id, classId))
                .limit(1)
            : [];

        if (!isSuperAdmin && targetClass && targetClass.instituteId !== loggedInInstId) {
            return res.status(403).json({
                message: "Access denied. You cannot modify sections from another institute.",
                status: 403
            });
        }

        // Verify total capacity constraints if capacity is updated
        if (capacity !== undefined && classId && targetClass && targetClass.capacity) {
            const [sumResult] = await db
                .select({
                    total: sql<number>`COALESCE(SUM(${sectionsTable.capacity}), 0)`
                })
                .from(sectionsTable)
                .where(
                    and(
                        eq(sectionsTable.classId, classId),
                        ne(sectionsTable.id, sectionId)
                    )
                );
            const currentTotalSectionCapacity = Number(sumResult?.total || 0);

            if ((currentTotalSectionCapacity + Number(capacity || 0)) > targetClass.capacity) {
                return res.status(400).json({
                    message: `Total section capacity (${currentTotalSectionCapacity + Number(capacity || 0)}) will exceed the class capacity limit of ${targetClass.capacity} seats.`,
                    status: 400
                });
            }
        }

        const [updatedSection] = await db
            .update(sectionsTable)
            .set({
                name: name || existingSection.name,
                capacity: capacity !== undefined ? Number(capacity) : existingSection.capacity,
                classTeacherId: classTeacherId !== undefined ? (classTeacherId ? Number(classTeacherId) : null) : existingSection.classTeacherId,
                roomNumber: roomNumber !== undefined ? roomNumber : existingSection.roomNumber,
                updatedAt: new Date()
            })
            .where(eq(sectionsTable.id, sectionId))
            .returning();

        return res.status(200).json({ message: 'Section updated Successfully', data: updatedSection, status: 200 });

    } catch (error) {
        return res.status(500).json({ message: 'Internal server error updating section', error, status: 500 });
    }
};

const deleteClassSection = async (req: Request, res: Response) => {
    try {
        const sectionId = Number(req.params.id);

        if (!sectionId) {
            return res.status(400).json({ message: 'Section ID is required', status: 400 });
        }

        const [existingSection] = await db
            .select()
            .from(sectionsTable)
            .where(eq(sectionsTable.id, sectionId))
            .limit(1);

        if (!existingSection) {
            return res.status(404).json({ message: 'Section not found', status: 404 });
        }

        const { instituteId: loggedInInstId, isSuperAdmin } = await getLoggedInUserDetails(req);
        if (!isSuperAdmin && existingSection.classId) {
            const [parentClass] = await db
                .select({ instituteId: classesTable.instituteId })
                .from(classesTable)
                .where(eq(classesTable.id, existingSection.classId))
                .limit(1);
            if (parentClass && parentClass.instituteId !== loggedInInstId) {
                return res.status(403).json({
                    message: "Access denied. You cannot delete sections from another institute.",
                    status: 403
                });
            }
        }

        await db.delete(sectionsTable).where(eq(sectionsTable.id, sectionId));

        return res.status(200).json({ message: 'Section deleted Successfully', status: 200 });

    } catch (error) {
        return res.status(500).json({ message: 'Internal server error deleting section', error, status: 500 });
    }
};

const softDeleteSchool = async (req: Request, res: Response) => {
    const slug = String(req.params.slug);

    const [existing] = await db
        .select()
        .from(instituteProfileTable)
        .where(eq(instituteProfileTable.slug, slug))
        .limit(1);

    if (!existing) {
        return res.status(404).json({
            success: false,
            status: 404,
            message: "Institute not found"
        });
    }

    let updatedInstitute: any;

    await db.transaction(async (tx) => {
        const [archived] = await tx
            .update(instituteProfileTable)
            .set({ status: "INACTIVE", updatedAt: new Date() })
            .where(eq(instituteProfileTable.id, existing.id))
            .returning();

        updatedInstitute = archived;

        await tx
            .update(instituteSubscriptionsTable)
            .set({ status: "CANCELED", updatedAt: new Date() })
            .where(
                and(
                    eq(instituteSubscriptionsTable.instituteId, existing.id),
                    eq(instituteSubscriptionsTable.status, "ACTIVE")
                )
            );
    });

    return res.status(200).json({
        success: true,
        status: 200,
        message: `${existing.schoolName} has been deactivated (soft deleted).`,
        data: updatedInstitute
    });
};

const hardDeleteSchool = async (req: Request, res: Response) => {
    const slug = String(req.params.slug);

    const [existing] = await db
        .select()
        .from(instituteProfileTable)
        .where(eq(instituteProfileTable.slug, slug))
        .limit(1);

    if (!existing) {
        return res.status(404).json({
            success: false,
            status: 404,
            message: "Institute not found"
        });
    }

    // Safety guard: require soft-delete (INACTIVE) before permanent deletion
    if (existing.status === "ACTIVE") {
        return res.status(400).json({
            success: false,
            status: 400,
            message: "Please soft-delete (deactivate) this institute first before permanently deleting it."
        });
    }

    await db
        .delete(instituteProfileTable)
        .where(eq(instituteProfileTable.id, existing.id));

    return res.status(200).json({
        success: true,
        status: 200,
        message: `${existing.schoolName} and all associated data have been permanently deleted.`
    });
};

/**
 * Step 1: Soft-remove (deactivate) a School Admin.
 * Immediately invalidates active JWT sessions & refresh tokens via userStatusCache.
 */
const deleteSchoolAdmin = async (req: Request, res: Response) => {
    const userId = String(req.params.userId || "").trim();
    const { loggedInUserId } = await getLoggedInUserDetails(req);

    if (!userId) {
        return res.status(400).json({ success: false, status: 400, message: "Admin userId is required" });
    }
    if (loggedInUserId && userId === loggedInUserId) {
        return res.status(400).json({ success: false, status: 400, message: "You cannot deactivate your own account." });
    }

    const [target] = await db
        .select({
            id: usersTable.id,
            firstName: usersTable.firstName,
            lastName: usersTable.lastName,
            email: usersTable.email,
            isActive: usersTable.isActive
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);

    if (!target) {
        return res.status(404).json({ success: false, status: 404, message: "School admin not found" });
    }

    const targetRoles = await db
        .select({ name: rolesTable.name })
        .from(userRoleTable)
        .innerJoin(rolesTable, eq(userRoleTable.roleId, rolesTable.id))
        .where(eq(userRoleTable.userId, userId));

    const roleNames = targetRoles.map((r) => r.name);
    if (roleNames.includes("SUPER_ADMIN")) {
        return res.status(403).json({
            success: false,
            status: 403,
            message: "Cannot remove a SUPER_ADMIN via the school admin endpoint."
        });
    }
    if (!roleNames.includes("SCHOOL_ADMIN")) {
        return res.status(400).json({
            success: false,
            status: 400,
            message: "Selected user does not hold the SCHOOL_ADMIN role."
        });
    }

    await db
        .update(usersTable)
        .set({ isActive: false })
        .where(eq(usersTable.id, userId));

    invalidateUserStatusCache(userId);

    return res.status(200).json({
        success: true,
        status: 200,
        message: `${target.firstName} ${target.lastName} has been deactivated and signed out.`
    });
};

/**
 * Step 2: Permanently delete an already-deactivated School Admin.
 * Removes role mappings and user row inside a transaction; ON DELETE SET NULL FKs preserve audit history.
 */
const hardDeleteSchoolAdmin = async (req: Request, res: Response) => {
    const userId = String(req.params.userId || "").trim();
    const { loggedInUserId } = await getLoggedInUserDetails(req);

    if (!userId) {
        return res.status(400).json({ success: false, status: 400, message: "Admin userId is required" });
    }
    if (loggedInUserId && userId === loggedInUserId) {
        return res.status(400).json({ success: false, status: 400, message: "You cannot delete your own account." });
    }

    const [target] = await db
        .select({
            id: usersTable.id,
            firstName: usersTable.firstName,
            lastName: usersTable.lastName,
            isActive: usersTable.isActive
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);

    if (!target) {
        return res.status(404).json({ success: false, status: 404, message: "School admin not found" });
    }

    const targetRoles = await db
        .select({ name: rolesTable.name })
        .from(userRoleTable)
        .innerJoin(rolesTable, eq(userRoleTable.roleId, rolesTable.id))
        .where(eq(userRoleTable.userId, userId));

    const roleNames = targetRoles.map((r) => r.name);
    if (roleNames.includes("SUPER_ADMIN")) {
        return res.status(403).json({
            success: false,
            status: 403,
            message: "Cannot permanently delete a SUPER_ADMIN via this endpoint."
        });
    }
    if (!roleNames.includes("SCHOOL_ADMIN")) {
        return res.status(400).json({
            success: false,
            status: 400,
            message: "Selected user does not hold the SCHOOL_ADMIN role."
        });
    }

    if (target.isActive) {
        return res.status(409).json({
            success: false,
            status: 409,
            message: "Please deactivate this school admin first before permanently deleting them."
        });
    }

    await db.transaction(async (tx) => {
        await tx.delete(userRoleTable).where(eq(userRoleTable.userId, userId));
        await tx.delete(usersTable).where(eq(usersTable.id, userId));
    });

    invalidateUserStatusCache(userId);

    return res.status(200).json({
        success: true,
        status: 200,
        message: `${target.firstName} ${target.lastName} has been permanently deleted.`
    });
};

export {
    createSchool,
    createSchoolAdmin,
    createSchoolClass,
    updateSchoolClass,
    deleteSchoolClass,
    createClassSection,
    updateClassSection,
    deleteClassSection,
    createSubject,
    createClassSubject,
    allocateTeacherToSubject,
    getAllSchools,
    updateUserStatus,
    deleteSchoolAdmin,
    hardDeleteSchoolAdmin,
    getSchoolDetails,
    updateSchoolDetails,
    updateSchoolStatus,
    softDeleteSchool,
    hardDeleteSchool
};