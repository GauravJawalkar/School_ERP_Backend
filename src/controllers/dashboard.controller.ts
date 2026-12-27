import type { Request, Response } from "express";
import nodemailer from "nodemailer";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "../db";
import {
    instituteProfileTable,
    instituteSubscriptionsTable,
    platformSettingsTable,
    staffTable,
    studentsTable,
    subscriptionPaymentsTable,
    subscriptionPlansTable,
    subscriptionPricesTable,
    teacherProfileTable,
    usersTable
} from "../models";
import { getBillingAlertTemplate } from "../helpers/billingEmailTemplate";
import type { ContactInfo } from "../interface";

const SECRET_MASK = "••••••••";

const MONTH_LABELS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
];

function calcPercentChange(current: number, previous: number): number {
    if (previous <= 0) {
        return current > 0 ? 100 : 0;
    }
    return Number((((current - previous) / previous) * 100).toFixed(1));
}

function formatINR(value: number): string {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0
    }).format(Math.round(value));
}

export const getDashboardStats = async (_req: Request, res: Response) => {
    const now = new Date();
    const startOfCurrentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);

    const [
        [instTotals],
        [instCurrentMonth],
        [instPrevMonth],
        [studentTotals],
        [studentPrevMonth],
        [teacherTotals],
        [staffTotals],
        [userSignupsCurrent],
        [userSignupsPrev],
        [activeToday],
        [activeYesterday],
        [revenueTotals],
        [revenueCurrentMonth],
        [revenuePrevMonth],
        [subTrials],
        [subExpiringMonth]
    ] = await Promise.all([
        db
            .select({
                total: sql<number>`COUNT(*)::int`,
                active: sql<number>`COUNT(*) FILTER (WHERE ${instituteProfileTable.status} = 'ACTIVE')::int`
            })
            .from(instituteProfileTable),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(instituteProfileTable)
            .where(gte(instituteProfileTable.createdAt, startOfCurrentMonth)),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(instituteProfileTable)
            .where(
                and(
                    gte(instituteProfileTable.createdAt, startOfPrevMonth),
                    lt(instituteProfileTable.createdAt, startOfCurrentMonth)
                )
            ),
        db.select({ count: sql<number>`COUNT(*)::int` }).from(studentsTable),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(studentsTable)
            .innerJoin(usersTable, eq(studentsTable.userId, usersTable.id))
            .where(lt(usersTable.createdAt, startOfCurrentMonth)),
        db.select({ count: sql<number>`COUNT(*)::int` }).from(teacherProfileTable),
        db.select({ count: sql<number>`COUNT(*)::int` }).from(staffTable),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(usersTable)
            .where(gte(usersTable.createdAt, startOfCurrentMonth)),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(usersTable)
            .where(
                and(
                    gte(usersTable.createdAt, startOfPrevMonth),
                    lt(usersTable.createdAt, startOfCurrentMonth)
                )
            ),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(usersTable)
            .where(gte(usersTable.lastLogin, startOfToday)),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(usersTable)
            .where(
                and(
                    gte(usersTable.lastLogin, startOfYesterday),
                    lt(usersTable.lastLogin, startOfToday)
                )
            ),
        db
            .select({
                total: sql<number>`COALESCE(SUM(${subscriptionPaymentsTable.amount}::numeric), 0)::float`
            })
            .from(subscriptionPaymentsTable)
            .where(eq(subscriptionPaymentsTable.status, "SUCCESS")),
        db
            .select({
                total: sql<number>`COALESCE(SUM(${subscriptionPaymentsTable.amount}::numeric), 0)::float`
            })
            .from(subscriptionPaymentsTable)
            .where(
                and(
                    eq(subscriptionPaymentsTable.status, "SUCCESS"),
                    gte(subscriptionPaymentsTable.createdAt, startOfCurrentMonth)
                )
            ),
        db
            .select({
                total: sql<number>`COALESCE(SUM(${subscriptionPaymentsTable.amount}::numeric), 0)::float`
            })
            .from(subscriptionPaymentsTable)
            .where(
                and(
                    eq(subscriptionPaymentsTable.status, "SUCCESS"),
                    gte(subscriptionPaymentsTable.createdAt, startOfPrevMonth),
                    lt(subscriptionPaymentsTable.createdAt, startOfCurrentMonth)
                )
            ),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(instituteSubscriptionsTable)
            .where(eq(instituteSubscriptionsTable.status, "TRIALING")),
        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(instituteSubscriptionsTable)
            .where(
                and(
                    eq(instituteSubscriptionsTable.status, "ACTIVE"),
                    gte(instituteSubscriptionsTable.endDate, now),
                    lt(instituteSubscriptionsTable.endDate, endOfCurrentMonth)
                )
            )
    ]);

    const totalInstitutes = Number(instTotals?.total || 0);
    const activeInstitutes = Number(instTotals?.active || 0);
    const totalStudents = Number(studentTotals?.count || 0);
    const totalTeachers = Number(teacherTotals?.count || 0);
    const totalStaff = Number(staffTotals?.count || 0);
    const nonTeachingStaff = Math.max(0, totalStaff - totalTeachers);
    const totalRevenue = Number(revenueTotals?.total || 0);
    const avgRevenue = totalInstitutes > 0 ? totalRevenue / totalInstitutes : 0;

    const instChange = calcPercentChange(
        Number(instCurrentMonth?.count || 0),
        Number(instPrevMonth?.count || 0)
    );
    const studentChange = calcPercentChange(
        totalStudents,
        Number(studentPrevMonth?.count || 0)
    );
    const revenueChange = calcPercentChange(
        Number(revenueCurrentMonth?.total || 0),
        Number(revenuePrevMonth?.total || 0)
    );
    const signupChange = calcPercentChange(
        Number(userSignupsCurrent?.count || 0),
        Number(userSignupsPrev?.count || 0)
    );
    const activeUsersChange = calcPercentChange(
        Number(activeToday?.count || 0),
        Number(activeYesterday?.count || 0)
    );

    return res.status(200).json({
        success: true,
        status: 200,
        data: {
            superAdminStats: [
                {
                    id: 1,
                    title: "Total Institutes",
                    subtitle: "All registered institutes",
                    value: totalInstitutes,
                    change: instChange,
                    period: "vs last month"
                },
                {
                    id: 2,
                    title: "Active Institutes",
                    subtitle: "Currently active institutes",
                    value: activeInstitutes,
                    change: instChange,
                    period: "vs last month"
                },
                {
                    id: 3,
                    title: "Total Students",
                    subtitle: "All enrolled students",
                    value: totalStudents.toLocaleString("en-IN"),
                    change: studentChange,
                    period: "vs last month"
                },
                {
                    id: 4,
                    title: "Platform Revenue",
                    subtitle: "Total settled payments",
                    value: formatINR(totalRevenue),
                    change: revenueChange,
                    period: "vs last month"
                },
                {
                    id: 5,
                    title: "Total Teachers",
                    subtitle: "Registered teachers",
                    value: totalTeachers,
                    change: 0,
                    period: "current total"
                },
                {
                    id: 6,
                    title: "Non-Teaching Staff",
                    subtitle: "Admin & support staff",
                    value: nonTeachingStaff,
                    change: 0,
                    period: "current total"
                },
                {
                    id: 7,
                    title: "New Signups This Month",
                    subtitle: "Users joined this month",
                    value: Number(userSignupsCurrent?.count || 0),
                    change: signupChange,
                    period: "vs last month"
                },
                {
                    id: 8,
                    title: "Active Users Today",
                    subtitle: "Logged in today",
                    value: Number(activeToday?.count || 0).toLocaleString("en-IN"),
                    change: activeUsersChange,
                    period: "vs yesterday"
                }
            ],
            schoolStats: [
                {
                    id: 1,
                    title: "Total Schools",
                    subtitle: "All registered schools",
                    value: totalInstitutes,
                    change: instChange,
                    period: "vs last month"
                },
                {
                    id: 2,
                    title: "Active Schools",
                    subtitle: "Currently active schools",
                    value: activeInstitutes,
                    change: instChange,
                    period: "vs last month"
                },
                {
                    id: 3,
                    title: "Trial Schools",
                    subtitle: "Free trial subscriptions",
                    value: Number(subTrials?.count || 0),
                    change: 0,
                    period: "active trials"
                },
                {
                    id: 4,
                    title: "Expiring This Month",
                    subtitle: "Active plans renewing soon",
                    value: Number(subExpiringMonth?.count || 0),
                    change: 0,
                    period: "this month"
                },
                {
                    id: 5,
                    title: "Average Revenue",
                    subtitle: "Average earnings per school",
                    value: formatINR(avgRevenue),
                    change: revenueChange,
                    period: "vs last month"
                },
                {
                    id: 6,
                    title: "Total Revenue",
                    subtitle: "Total revenue from schools",
                    value: formatINR(totalRevenue),
                    change: revenueChange,
                    period: "vs last month"
                }
            ]
        }
    });
};

export const getDashboardCharts = async (_req: Request, res: Response) => {
    const queryYear = Number(res.locals.validatedQuery?.year);
    const year = !isNaN(queryYear) && queryYear >= 2020 ? queryYear : new Date().getFullYear();

    const startOfYear = new Date(year, 0, 1);
    const endOfYear = new Date(year + 1, 0, 1);
    const now = new Date();
    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [
        monthlyRows,
        planRows,
        topRows,
        subRows,
        availableYearRows
    ] = await Promise.all([
        db
            .select({
                month: sql<number>`EXTRACT(MONTH FROM ${subscriptionPaymentsTable.createdAt})::int`,
                revenue: sql<number>`COALESCE(SUM(${subscriptionPaymentsTable.amount}::numeric), 0)::float`
            })
            .from(subscriptionPaymentsTable)
            .where(
                and(
                    eq(subscriptionPaymentsTable.status, "SUCCESS"),
                    gte(subscriptionPaymentsTable.createdAt, startOfYear),
                    lt(subscriptionPaymentsTable.createdAt, endOfYear)
                )
            )
            .groupBy(sql`EXTRACT(MONTH FROM ${subscriptionPaymentsTable.createdAt})`),
        db
            .select({
                name: subscriptionPlansTable.name,
                value: sql<number>`COALESCE(SUM(${subscriptionPaymentsTable.amount}::numeric), 0)::float`
            })
            .from(subscriptionPaymentsTable)
            .innerJoin(
                instituteSubscriptionsTable,
                eq(subscriptionPaymentsTable.instituteSubscriptionId, instituteSubscriptionsTable.id)
            )
            .innerJoin(
                subscriptionPlansTable,
                eq(instituteSubscriptionsTable.planId, subscriptionPlansTable.id)
            )
            .where(eq(subscriptionPaymentsTable.status, "SUCCESS"))
            .groupBy(subscriptionPlansTable.name),
        db
            .select({
                name: instituteProfileTable.schoolName,
                revenue: sql<number>`COALESCE(SUM(${subscriptionPaymentsTable.amount}::numeric), 0)::float`
            })
            .from(subscriptionPaymentsTable)
            .innerJoin(
                instituteProfileTable,
                eq(subscriptionPaymentsTable.instituteId, instituteProfileTable.id)
            )
            .where(eq(subscriptionPaymentsTable.status, "SUCCESS"))
            .groupBy(instituteProfileTable.id, instituteProfileTable.schoolName)
            .orderBy(sql`SUM(${subscriptionPaymentsTable.amount}::numeric) DESC`)
            .limit(5),
        db
            .select({
                total: sql<number>`COUNT(*)::int`,
                active: sql<number>`COUNT(*) FILTER (WHERE ${instituteSubscriptionsTable.status} = 'ACTIVE')::int`,
                expired: sql<number>`COUNT(*) FILTER (WHERE ${instituteSubscriptionsTable.status} = 'EXPIRED')::int`,
                trialing: sql<number>`COUNT(*) FILTER (WHERE ${instituteSubscriptionsTable.status} = 'TRIALING')::int`,
                expiring7: sql<number>`COUNT(*) FILTER (WHERE ${instituteSubscriptionsTable.status} = 'ACTIVE' AND ${instituteSubscriptionsTable.endDate} >= ${now} AND ${instituteSubscriptionsTable.endDate} <= ${in7Days})::int`,
                expiring30: sql<number>`COUNT(*) FILTER (WHERE ${instituteSubscriptionsTable.status} = 'ACTIVE' AND ${instituteSubscriptionsTable.endDate} >= ${now} AND ${instituteSubscriptionsTable.endDate} <= ${in30Days})::int`
            })
            .from(instituteSubscriptionsTable),
        db
            .select({
                year: sql<number>`EXTRACT(YEAR FROM ${subscriptionPaymentsTable.createdAt})::int`.as("year")
            })
            .from(subscriptionPaymentsTable)
            .groupBy(sql`EXTRACT(YEAR FROM ${subscriptionPaymentsTable.createdAt})::int`)
            .orderBy(sql`1 DESC`)
    ]);

    const revenueMap = new Map<number, number>();
    monthlyRows.forEach((r) => revenueMap.set(Number(r.month), Number(r.revenue)));

    const monthlyRevenue = MONTH_LABELS.map((label, idx) => ({
        month: label,
        revenue: Math.round(revenueMap.get(idx + 1) || 0)
    }));

    let cumulative = 0;
    const revenueTrend = monthlyRevenue.map((item) => {
        cumulative += item.revenue;
        return { month: item.month, revenue: cumulative };
    });

    const sub = subRows[0];
    const totalSubs = Number(sub?.total || 0);
    const pct = (count: number) => (totalSubs > 0 ? Math.round((count / totalSubs) * 100) : 0);

    const subscriptionHealth = [
        {
            label: "Active Subscriptions",
            value: Number(sub?.active || 0),
            percentage: pct(Number(sub?.active || 0)),
            type: "active"
        },
        {
            label: "Expired Subscriptions",
            value: Number(sub?.expired || 0),
            percentage: pct(Number(sub?.expired || 0)),
            type: "expired"
        },
        {
            label: "Expiring in 7 Days",
            value: Number(sub?.expiring7 || 0),
            percentage: pct(Number(sub?.expiring7 || 0)),
            type: "expiring"
        },
        {
            label: "Free Trial Institutes",
            value: Number(sub?.trialing || 0),
            percentage: pct(Number(sub?.trialing || 0)),
            type: "free"
        },
        {
            label: "Expiring in 30 Days",
            value: Number(sub?.expiring30 || 0),
            percentage: pct(Number(sub?.expiring30 || 0)),
            type: "expiring"
        }
    ];

    const yearsSet = new Set<number>([new Date().getFullYear(), year]);
    availableYearRows.forEach((r) => {
        if (r.year) yearsSet.add(Number(r.year));
    });

    return res.status(200).json({
        success: true,
        status: 200,
        data: {
            year,
            availableYears: Array.from(yearsSet).sort((a, b) => b - a),
            monthlyRevenue,
            revenueTrend,
            revenueByPlan: planRows.map((p) => ({
                name: p.name,
                value: Math.round(Number(p.value || 0))
            })),
            subscriptionHealth,
            topRevenueInstitutes: topRows.map((row) => ({
                name: row.name,
                revenue: Math.round(Number(row.revenue || 0))
            }))
        }
    });
};

function maskSecret(value?: string | null): string {
    return value && value.length > 0 ? SECRET_MASK : "";
}

export const getPlatformSettings = async (_req: Request, res: Response) => {
    let [settings] = await db
        .select()
        .from(platformSettingsTable)
        .where(eq(platformSettingsTable.id, 1))
        .limit(1);

    if (!settings) {
        const [inserted] = await db
            .insert(platformSettingsTable)
            .values({ id: 1 })
            .onConflictDoNothing()
            .returning();
        if (inserted) {
            settings = inserted;
        } else {
            const [refetched] = await db
                .select()
                .from(platformSettingsTable)
                .where(eq(platformSettingsTable.id, 1))
                .limit(1);
            settings = refetched;
        }
    }

    if (!settings) {
        return res.status(500).json({
            success: false,
            status: 500,
            message: "Unable to initialize platform settings"
        });
    }

    return res.status(200).json({
        success: true,
        status: 200,
        data: {
            ...settings,
            stripeSecretKey: maskSecret(settings.stripeSecretKey),
            razorpayKeySecret: maskSecret(settings.razorpayKeySecret),
            smtpPassword: maskSecret(settings.smtpPassword)
        }
    });
};

export const updatePlatformSettings = async (req: Request, res: Response) => {
    const body = req.body;

    const [existing] = await db
        .select()
        .from(platformSettingsTable)
        .where(eq(platformSettingsTable.id, 1))
        .limit(1);

    const resolveSecret = (incoming: string | undefined, current?: string | null): string => {
        if (!incoming || incoming === SECRET_MASK) {
            return current || "";
        }
        return incoming;
    };

    const nextValues = {
        platformName: body.platformName,
        supportEmail: body.supportEmail,
        baseDomain: body.baseDomain,
        trialPeriodDays: body.trialPeriodDays,
        allowRegistration: body.allowRegistration,
        stripePublicKey: body.stripePublicKey ?? "",
        stripeSecretKey: resolveSecret(body.stripeSecretKey, existing?.stripeSecretKey),
        razorpayKeyId: body.razorpayKeyId ?? "",
        razorpayKeySecret: resolveSecret(body.razorpayKeySecret, existing?.razorpayKeySecret),
        sandboxMode: body.sandboxMode,
        defaultStudentLimit: body.defaultStudentLimit,
        defaultStaffLimit: body.defaultStaffLimit,
        maxUploadSizeMb: body.maxUploadSizeMb,
        backupInterval: body.backupInterval,
        maintenanceMode: body.maintenanceMode,
        smtpHost: body.smtpHost ?? "",
        smtpPort: body.smtpPort,
        smtpSender: body.smtpSender ?? "",
        smtpUsername: body.smtpUsername ?? "",
        smtpPassword: resolveSecret(body.smtpPassword, existing?.smtpPassword),
        updatedAt: new Date()
    };

    const [saved] = existing
        ? await db
              .update(platformSettingsTable)
              .set(nextValues)
              .where(eq(platformSettingsTable.id, 1))
              .returning()
        : await db
              .insert(platformSettingsTable)
              .values({ id: 1, ...nextValues })
              .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Global SaaS settings saved successfully",
        data: {
            ...saved,
            stripeSecretKey: maskSecret(saved?.stripeSecretKey),
            razorpayKeySecret: maskSecret(saved?.razorpayKeySecret),
            smtpPassword: maskSecret(saved?.smtpPassword)
        }
    });
};

export const remindSubscription = async (req: Request, res: Response) => {
    const instituteId = Number(req.body.instituteId);

    const [row] = await db
        .select({
            schoolName: instituteProfileTable.schoolName,
            contactInfo: instituteProfileTable.contactInfo,
            planName: subscriptionPlansTable.name,
            amount: subscriptionPricesTable.amount,
            endDate: instituteSubscriptionsTable.endDate,
            subId: instituteSubscriptionsTable.id
        })
        .from(instituteProfileTable)
        .leftJoin(instituteSubscriptionsTable, eq(instituteSubscriptionsTable.instituteId, instituteProfileTable.id))
        .leftJoin(subscriptionPlansTable, eq(instituteSubscriptionsTable.planId, subscriptionPlansTable.id))
        .leftJoin(subscriptionPricesTable, eq(instituteSubscriptionsTable.priceId, subscriptionPricesTable.id))
        .where(eq(instituteProfileTable.id, instituteId))
        .orderBy(desc(instituteSubscriptionsTable.id))
        .limit(1);

    if (!row) {
        return res.status(404).json({
            success: false,
            status: 404,
            message: "Institute not found"
        });
    }

    const contactInfo = (row.contactInfo || {}) as ContactInfo;
    const targetEmail = contactInfo?.emails?.primary;

    if (!targetEmail) {
        return res.status(400).json({
            success: false,
            status: 400,
            message: `No primary email address configured for ${row.schoolName}.`
        });
    }

    const platformBankDetails = {
        bankName: process.env.PLATFORM_BANK_NAME || "SaaS Platform Bank",
        accHolderName: process.env.PLATFORM_BANK_ACC_HOLDER || "LayerN Looms SaaS Pvt Ltd",
        accNo: process.env.PLATFORM_BANK_ACC_NO || "1234567890",
        ifsc: process.env.PLATFORM_BANK_IFSC || "IFSC0001234",
        upiId: process.env.PLATFORM_BANK_UPI || "layernlooms@upi"
    };

    try {
        const transporter = nodemailer.createTransport({
            host: process.env.MAIL_HOST!,
            port: parseInt(process.env.MAIL_PORT || "587"),
            secure: false,
            auth: {
                user: process.env.MAIL_USER!,
                pass: process.env.MAIL_USER_PASSWORD!
            },
            tls: {
                rejectUnauthorized: false
            }
        });

        await transporter.sendMail({
            from: {
                name: "SaaS Billing Hub",
                address: process.env.MAIL_USER!
            },
            to: targetEmail,
            subject: `Subscription Renewal Reminder - ${row.schoolName}`,
            html: getBillingAlertTemplate({
                invoiceId: row.subId ? `SUB-${row.subId}` : `INST-${instituteId}`,
                schoolName: row.schoolName,
                amount: row.amount ? parseFloat(String(row.amount)) : 0,
                dueDate: row.endDate ? new Date(row.endDate).toLocaleDateString("en-IN") : "N/A",
                paymentGateway: "MANUAL",
                loginUrl: process.env.FRONTEND_URL || "https://layernlooms.com",
                platformBankDetails
            })
        });
    } catch (err) {
        console.error("Failed to dispatch renewal email:", err);
        return res.status(502).json({
            success: false,
            status: 502,
            message: "Mail server failed to send renewal reminder. Please check SMTP configuration."
        });
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: `Renewal reminder email sent to ${row.schoolName} (${targetEmail}).`
    });
};
