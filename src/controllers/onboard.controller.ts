import type { Request, Response } from "express";
import { and, eq, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    instituteProfileTable,
    instituteSubscriptionsTable,
    subscriptionPlansTable,
    subscriptionPricesTable
} from "../models";
import { cleanupTempFile, uploadImageToCloudinary } from "../helpers/uploadToCloudinary";
import { MAX_IMAGE_SIZE_BYTES } from "../middlewares/multer.middleware";
import { slugify } from "../helpers/slugifyDeslugify";
import { schoolAdmin } from "../constants/auth.constants";
import type { TokenUser } from "../interface";
import { ApiError } from "../utils/ApiError";
import {
    createUserAccountInTx,
    sendWelcomeEmailSafely
} from "../services/onboarding.service";

function normalizeArrayField(value: unknown): string[] {
    if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
    if (typeof value === "string" && value.trim()) return [value.trim()];
    return [];
}

/**
 * Atomic School Onboarding Endpoint (SUPER_ADMIN only):
 * Creates Institute Profile + Subscription (selected plan or 14-day trial)
 * + Primary SCHOOL_ADMIN inside ONE database transaction so zero orphan
 * schools are ever left behind if admin creation fails.
 */
export const onboardSchool = async (req: Request, res: Response) => {
    const body = req.body;
    const assignedBy =
        req.user && typeof req.user !== "string" && "id" in req.user
            ? (req.user as TokenUser).id
            : null;

    const schoolName = String(body.schoolName).trim();
    const primaryEmail = String(body.primaryEmail).trim().toLowerCase();
    const affiliationNumber = String(body.affiliationNumber).trim();
    const adminEmail = String(body.adminEmail).trim().toLowerCase();
    const slug = slugify(schoolName);

    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const logoLocalPath = files?.instituteLogo?.[0]?.path;

    try {
    // 1. Pre-check duplicate school before uploading logo to Cloudinary
    const [existingInstitute] = await db
        .select({ id: instituteProfileTable.id })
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
        throw new ApiError(409, "A school with this name, affiliation number, or primary email already exists");
    }

    // 2. Resolve subscription plan & price BEFORE opening the transaction
    let selectedPlanId = body.planId ? Number(body.planId) : null;
    let selectedPriceId: number | null = null;
    const selectedPeriod = body.billingPeriod || "MONTHLY";
    let subStatus: "ACTIVE" | "TRIALING" = "ACTIVE";
    let endDate = new Date();
    let trialEndDate: Date | null = null;

    if (selectedPlanId) {
        const [plan] = await db
            .select({ id: subscriptionPlansTable.id })
            .from(subscriptionPlansTable)
            .where(eq(subscriptionPlansTable.id, selectedPlanId))
            .limit(1);
        if (!plan) throw new ApiError(400, "Selected subscription plan does not exist");

        const [price] = await db
            .select({ id: subscriptionPricesTable.id })
            .from(subscriptionPricesTable)
            .where(
                and(
                    eq(subscriptionPricesTable.planId, selectedPlanId),
                    eq(subscriptionPricesTable.billingPeriod, selectedPeriod)
                )
            )
            .limit(1);
        if (!price) {
            throw new ApiError(
                400,
                `No price record configured for the selected plan (${selectedPeriod})`
            );
        }
        selectedPriceId = price.id;

        if (selectedPeriod === "MONTHLY") endDate.setMonth(endDate.getMonth() + 1);
        else if (selectedPeriod === "HALF_YEARLY") endDate.setMonth(endDate.getMonth() + 6);
        else endDate.setFullYear(endDate.getFullYear() + 1);
    } else {
        const [basicPlan] = await db
            .select({ id: subscriptionPlansTable.id })
            .from(subscriptionPlansTable)
            .where(eq(subscriptionPlansTable.slug, "basic"))
            .limit(1);

        if (basicPlan) {
            selectedPlanId = basicPlan.id;
        } else {
            const [anyPlan] = await db
                .select({ id: subscriptionPlansTable.id })
                .from(subscriptionPlansTable)
                .limit(1);
            if (anyPlan) selectedPlanId = anyPlan.id;
        }

        if (!selectedPlanId) {
            throw new ApiError(
                400,
                "No subscription plans exist yet. Please create a plan before onboarding schools."
            );
        }

        const [firstPrice] = await db
            .select({ id: subscriptionPricesTable.id })
            .from(subscriptionPricesTable)
            .where(eq(subscriptionPricesTable.planId, selectedPlanId))
            .limit(1);
        if (!firstPrice) {
            throw new ApiError(400, "No price configured for the default trial plan");
        }
        selectedPriceId = firstPrice.id;
        subStatus = "TRIALING";
        trialEndDate = new Date();
        trialEndDate.setDate(trialEndDate.getDate() + 14);
        endDate = trialEndDate;
    }

    // 3. Upload optional logo (max 2 MB enforced by uploadImage middleware + helper)
    let logoUrl: string | null = null;
    if (logoLocalPath) {
        const uploaded = await uploadImageToCloudinary(logoLocalPath, "School_Erp_Logos", {
            maxSizeBytes: MAX_IMAGE_SIZE_BYTES
        });
        if (!uploaded) throw new ApiError(500, "Failed to upload school logo");
        logoUrl = uploaded.secure_url;
    }

    const contactInfo = {
        main_phone: body.main_phone,
        emails: { primary: primaryEmail },
        office_hours: {
            monday_to_friday: body.office_hours_Mon_Fri || "9:00 AM - 4:00 PM",
            saturday: body.office_hours_Sat || "9:00 AM - 1:00 PM",
            sunday: "Off"
        },
        website: body.website || "",
        address_details: {
            landmark: body.landmark || "",
            area: "",
            city: body.city,
            state: body.state,
            pincode: body.pincode
        }
    };

    const additionalInfo = {
        establishedYear: body.establishedYear || "",
        founderName: body.founderName || "",
        missionStatement: body.missionStatement || "",
        visionStatement: body.visionStatement || "",
        coreValues: normalizeArrayField(body.coreValues ?? body["coreValues[]"]),
        notableAlumni: normalizeArrayField(body.notableAlumni ?? body["notableAlumni[]"]),
        tags: normalizeArrayField(body.tags ?? body["tags[]"]),
        boardsAffiliated: normalizeArrayField(body.boardsAffiliated ?? body["boardsAffiliated[]"])
    };

    // 4. Atomic DB transaction: Institute + Subscription + Primary School Admin
    const result = await db.transaction(async (tx) => {
        const [insertedInst] = await tx
            .insert(instituteProfileTable)
            .values({
                schoolName,
                affiliationNumber,
                slug,
                status: "ACTIVE",
                address: body.address,
                logoUrl,
                medium: body.medium || null,
                contactInfo,
                additionalInfo
            })
            .returning();

        if (!insertedInst) {
            throw new ApiError(500, "Failed to create school profile");
        }

        const [subscription] = await tx
            .insert(instituteSubscriptionsTable)
            .values({
                instituteId: insertedInst.id,
                planId: selectedPlanId!,
                priceId: selectedPriceId!,
                status: subStatus,
                startDate: new Date(),
                endDate,
                trialEndDate,
                cancelAtPeriodEnd: false
            })
            .returning();

        const admin = await createUserAccountInTx(tx, {
            firstName: body.adminFirstName,
            lastName: body.adminLastName,
            email: adminEmail,
            phone: body.adminPhone,
            gender: body.adminGender,
            password: body.adminPassword,
            instituteId: insertedInst.id,
            roleName: schoolAdmin,
            assignedBy,
            isActive: true
        });

        return { institute: insertedInst, subscription, admin };
    });

    // 5. Non-blocking welcome email after successful commit
    const shouldEmail = body.sendWelcomeEmail !== false;
    const emailSent = shouldEmail
        ? await sendWelcomeEmailSafely({
              email: result.admin.email,
              fullName: `${result.admin.firstName} ${result.admin.lastName}`.trim(),
              temporaryPassword: body.adminPassword,
              roleName: schoolAdmin,
              schoolName: result.institute.schoolName
          })
        : false;

    return res.status(201).json({
        success: true,
        status: 201,
        message: "School and primary administrator onboarded successfully",
        data: {
            ...result,
            emailSent
        }
    });
    } finally {
        // Guarantee temp logo cleanup even if duplicate/plan validation exits early
        cleanupTempFile(logoLocalPath);
    }
};
