import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    exportPayrollCsv,
    generatePayrollRun,
    getPayrollRunDetails,
    getPayslip,
    listPayrollRuns,
    listSalaryStructures,
    markPayslipPaid,
    markRunAllPaid,
    updatePayslip,
    upsertSalaryStructure
} from "../controllers/payroll.controller";
import {
    generatePayrollRunSchema,
    markPayslipPaidSchema,
    markRunPaidSchema,
    updatePayslipSchema,
    upsertSalaryStructureSchema
} from "../validators/operations.validator";
import { optionalInstituteQuerySchema } from "../validators/admin.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "staff" }));

router
    .route("/structures")
    .get(
        checkUserPersmission(["staff.salary.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(listSalaryStructures)
    );

router
    .route("/structures/:staffId")
    .put(
        checkUserPersmission(["staff.salary.process"]),
        validate(upsertSalaryStructureSchema),
        asyncHandler(upsertSalaryStructure)
    );

router
    .route("/runs/generate")
    .post(
        checkUserPersmission(["staff.salary.process"]),
        validate(generatePayrollRunSchema),
        asyncHandler(generatePayrollRun)
    );

router
    .route("/runs")
    .get(
        checkUserPersmission(["staff.salary.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(listPayrollRuns)
    );

router
    .route("/runs/:id/export")
    .get(
        checkUserPersmission(["staff.salary.view"]),
        validate({ params: idParamSchema }),
        asyncHandler(exportPayrollCsv)
    );

router
    .route("/runs/:id/pay-all")
    .patch(
        checkUserPersmission(["staff.salary.process"]),
        validate(markRunPaidSchema),
        asyncHandler(markRunAllPaid)
    );

router
    .route("/runs/:id")
    .get(
        checkUserPersmission(["staff.salary.view"]),
        validate({ params: idParamSchema }),
        asyncHandler(getPayrollRunDetails)
    );

router
    .route("/payslips/:id/pay")
    .patch(
        checkUserPersmission(["staff.salary.process"]),
        validate(markPayslipPaidSchema),
        asyncHandler(markPayslipPaid)
    );

router
    .route("/payslips/:id")
    .get(
        checkUserPersmission(["staff.salary.view"]),
        validate({ params: idParamSchema }),
        asyncHandler(getPayslip)
    )
    .patch(
        checkUserPersmission(["staff.salary.process"]),
        validate(updatePayslipSchema),
        asyncHandler(updatePayslip)
    );

export default router;
