import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    getAcademicReport,
    getAttendanceReport,
    getFinancialReport,
    getStudentReport,
    runCustomReport
} from "../controllers/reports.controller";
import {
    customReportSchema,
    reportFilterQuerySchema
} from "../validators/reports.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "report" }));

router.get(
    "/academic",
    checkUserPersmission(["report.academic"]),
    validate(reportFilterQuerySchema),
    asyncHandler(getAcademicReport)
);

router.get(
    "/financial",
    checkUserPersmission(["report.financial"]),
    validate(reportFilterQuerySchema),
    asyncHandler(getFinancialReport)
);

router.get(
    "/student",
    checkUserPersmission(["report.student"]),
    validate(reportFilterQuerySchema),
    asyncHandler(getStudentReport)
);

router.get(
    "/attendance",
    checkUserPersmission(["report.attendance"]),
    validate(reportFilterQuerySchema),
    asyncHandler(getAttendanceReport)
);

router.post(
    "/custom",
    checkUserPersmission(["report.custom"]),
    validate(customReportSchema),
    asyncHandler(runCustomReport)
);

export default router;
