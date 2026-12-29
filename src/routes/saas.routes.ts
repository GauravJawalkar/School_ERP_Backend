import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { validate } from "../middlewares/validate.middleware";
import { superAdmin } from "../constants/auth.constants";
import {
    createPlan,
    updatePlan,
    createPrice,
    updatePrice,
    assignSubscription,
    getInstituteSubscriptionStatus,
    getAllSubscriptions,
    getPlans,
    deletePlan,
    getAllTransactions,
    reconcileTransaction,
    resendAlert,
    issueInvoice
} from "../controllers/saas.controller";
import {
    assignSubscriptionSchema,
    createPlanSchema,
    createPriceSchema,
    dashboardChartsQuerySchema,
    instituteStatusParamSchema,
    issueInvoiceSchema,
    reconcileInvoiceParamSchema,
    remindSubscriptionSchema,
    resendAlertSchema,
    updatePlanSchema,
    updatePlatformSettingsSchema,
    updatePriceSchema
} from "../validators/saas.validator";
import {
    getDashboardCharts,
    getDashboardStats,
    getPlatformSettings,
    remindSubscription,
    updatePlatformSettings
} from "../controllers/dashboard.controller";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createSuperAdminAccount,
    listSuperAdmins,
    updateSuperAdminStatus
} from "../controllers/platformAdmins.controller";
import {
    createSuperAdminSchema,
    updateSuperAdminStatusSchema
} from "../validators/onboarding.validator";
import { idParamSchema } from "../validators/common.validator";
import { getLoggedInUserDetails } from "../services/auth.service";
import type { Request, Response, NextFunction } from "express";

const router = Router();

// Middleware to verify that a user is checking their own institute status or is a Super Admin
const checkInstituteStatusAccess = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { isSuperAdmin, instituteId } = await getLoggedInUserDetails(req);
        const paramInstituteId = Number(req.params.instituteId);

        if (isSuperAdmin || instituteId === paramInstituteId) {
            return next();
        }

        return res.status(403).json({
            status: 403,
            success: false,
            message: "Access Denied: You do not have permission to view this institute's status"
        });
    } catch (error) {
        return res.status(500).json({
            status: 500,
            success: false,
            message: "Internal Server Error during access validation"
        });
    }
};

// --- SUPER ADMIN ONLY ENDPOINTS ---
router.use(authenticateUser);

router.get(
    "/plans",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    getPlans
);

router.post(
    "/plans",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(createPlanSchema),
    createPlan
);

router.put(
    "/plans/:id",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(updatePlanSchema),
    updatePlan
);

router.delete(
    "/plans/:id",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate({ params: idParamSchema }),
    deletePlan
);

router.post(
    "/prices",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(createPriceSchema),
    createPrice
);

router.put(
    "/prices/:id",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(updatePriceSchema),
    updatePrice
);

router.post(
    "/subscriptions/assign",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(assignSubscriptionSchema),
    assignSubscription
);

router.get(
    "/subscriptions",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.billing.view"]),
    getAllSubscriptions
);

// --- SAAS BILLING LEDGER ENDPOINTS ---
router.get(
    "/billing/allTransactions",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.billing.view"]),
    getAllTransactions
);

router.patch(
    "/billing/reconcile/:invoiceId",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(reconcileInvoiceParamSchema),
    reconcileTransaction
);

router.post(
    "/billing/resendAlert",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(resendAlertSchema),
    resendAlert
);

router.post(
    "/billing/issue",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(issueInvoiceSchema),
    issueInvoice
);

// --- SUPER ADMIN DASHBOARD & ANALYTICS ---
router.get(
    "/dashboard/stats",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.institute.view_all"]),
    asyncHandler(getDashboardStats)
);

router.get(
    "/dashboard/charts",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.billing.view"]),
    validate(dashboardChartsQuerySchema),
    asyncHandler(getDashboardCharts)
);

// --- PLATFORM SETTINGS ---
router.get(
    "/settings/config",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.settings"]),
    asyncHandler(getPlatformSettings)
);

router.put(
    "/settings/config",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.settings"]),
    validate(updatePlatformSettingsSchema),
    asyncHandler(updatePlatformSettings)
);

// --- PLATFORM SUPER ADMINS ---
router.get(
    "/admins",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.settings"]),
    asyncHandler(listSuperAdmins)
);

router.post(
    "/admins",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.settings"]),
    validate(createSuperAdminSchema),
    asyncHandler(createSuperAdminAccount)
);

router.patch(
    "/admins/:id/status",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.settings"]),
    validate(updateSuperAdminStatusSchema),
    asyncHandler(updateSuperAdminStatus)
);

// --- RENEWAL REMINDER ---
router.post(
    "/subscriptions/remind",
    checkUserRoles([superAdmin]),
    checkUserPersmission(["saas.subscription.manage"]),
    validate(remindSubscriptionSchema),
    asyncHandler(remindSubscription)
);

// --- TENANT LEVEL ENDPOINTS (School Admins / Staff check their own status) ---
router.get(
    "/institute/:instituteId/status",
    validate(instituteStatusParamSchema),
    checkInstituteStatusAccess,
    getInstituteSubscriptionStatus
);

export default router;
