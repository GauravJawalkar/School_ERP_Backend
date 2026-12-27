import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    assignFees,
    bulkGenerateInvoices,
    createFeeHead,
    createFeeInstallment,
    createFeeStructure,
    deleteFeeStructure,
    generateInvoice,
    getFeeHeads,
    getFeeStructures,
    getInstallments,
    updateFeeStructure,
    updateInstallment
} from "../controllers/finance.controller";
import {
    applyWaiver,
    collectFeePayment,
    exportFinanceReportCsv,
    getDefaulters,
    getFinanceReports,
    getInvoiceById,
    getReceipt,
    getStudentFeesOverview,
    listInvoices,
    refundTransaction
} from "../controllers/feePayments.controller";
import {
    applyWaiverSchema,
    assignFeesSchema,
    bulkGenerateInvoicesSchema,
    collectPaymentSchema,
    createFeeHeadSchema,
    createFeeStructureSchema,
    createInstallmentSchema,
    defaultersQuerySchema,
    deleteFeeStructureSchema,
    financeReportsQuerySchema,
    generateInvoiceSchema,
    listFeeStructuresQuerySchema,
    listInstallmentsQuerySchema,
    listInvoicesQuerySchema,
    receiptParamSchema,
    refundPaymentSchema,
    studentFeesParamSchema,
    updateFeeStructureSchema,
    updateInstallmentSchema
} from "../validators/finance.validator";
import { optionalInstituteQuerySchema } from "../validators/admin.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();

// All finance routes require auth + active 'fees' module subscription (Super Admin bypassed inside guard)
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "fees" }));

const STAFF_ROLES = ["SCHOOL_ADMIN", "SUPER_ADMIN", "ACCOUNTANT"];

// --- Fee Heads ---
router
    .route("/createFeeHead")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.create"]),
        validate(createFeeHeadSchema),
        asyncHandler(createFeeHead)
    );

router
    .route("/feeHeads")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(getFeeHeads)
    );

// --- Fee Structures ---
router
    .route("/createFeeStructure")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.create"]),
        validate(createFeeStructureSchema),
        asyncHandler(createFeeStructure)
    );

router
    .route("/feeStructures")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.view"]),
        validate(listFeeStructuresQuerySchema),
        asyncHandler(getFeeStructures)
    );

// --- Installments (static before param routes) ---
router
    .route("/createFeeInstallment")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.create"]),
        validate(createInstallmentSchema),
        asyncHandler(createFeeInstallment)
    );

router
    .route("/installments")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.view"]),
        validate(listInstallmentsQuerySchema),
        asyncHandler(getInstallments)
    );

// --- Invoices (static before /:id) ---
router
    .route("/generateInvoice")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.create"]),
        validate(generateInvoiceSchema),
        asyncHandler(generateInvoice)
    );

router
    .route("/invoices/bulk-generate")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.create"]),
        validate(bulkGenerateInvoicesSchema),
        asyncHandler(bulkGenerateInvoices)
    );

router
    .route("/invoices")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.view"]),
        validate(listInvoicesQuerySchema),
        asyncHandler(listInvoices)
    );

// --- Collection, Waiver, Refund, Reports, Defaulters ---
router
    .route("/collect")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.collect"]),
        validate(collectPaymentSchema),
        asyncHandler(collectFeePayment)
    );

router
    .route("/waiver")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.waiver"]),
        validate(applyWaiverSchema),
        asyncHandler(applyWaiver)
    );

router
    .route("/refund")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.refund"]),
        validate(refundPaymentSchema),
        asyncHandler(refundTransaction)
    );

router
    .route("/defaulters")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.defaulter_list"]),
        validate(defaultersQuerySchema),
        asyncHandler(getDefaulters)
    );

router
    .route("/reports/export")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.report"]),
        validate(financeReportsQuerySchema),
        asyncHandler(exportFinanceReportCsv)
    );

router
    .route("/reports")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.report"]),
        validate(financeReportsQuerySchema),
        asyncHandler(getFinanceReports)
    );

router
    .route("/receipt/:receiptNo")
    .get(
        checkUserRoles([...STAFF_ROLES, "STUDENT"]),
        checkUserPersmission(["fees.receipt"]),
        validate(receiptParamSchema),
        asyncHandler(getReceipt)
    );

router
    .route("/student/:studentId/fees")
    .get(
        checkUserRoles([...STAFF_ROLES, "STUDENT"]),
        checkUserPersmission(["fees.view"]),
        validate(studentFeesParamSchema),
        asyncHandler(getStudentFeesOverview)
    );

// --- Parameterized routes ---
router
    .route("/feeStructure/:id")
    .patch(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.update"]),
        validate(updateFeeStructureSchema),
        asyncHandler(updateFeeStructure)
    )
    .delete(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.update"]),
        validate(deleteFeeStructureSchema),
        asyncHandler(deleteFeeStructure)
    );

router
    .route("/installments/:id")
    .patch(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.update"]),
        validate(updateInstallmentSchema),
        asyncHandler(updateInstallment)
    );

router
    .route("/invoices/:id")
    .get(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.view"]),
        validate({ params: idParamSchema }),
        asyncHandler(getInvoiceById)
    );

router
    .route("/assignFees/:id")
    .post(
        checkUserRoles(STAFF_ROLES),
        checkUserPersmission(["fees.create"]),
        validate(assignFeesSchema),
        asyncHandler(assignFees)
    );

export default router;
