import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    exportReportCardsCsv,
    getStudentReportCard,
    listClassReportCards
} from "../controllers/reportCards.controller";
import {
    listReportCardsQuerySchema,
    studentReportCardParamSchema
} from "../validators/exams.validator";

const router = Router();

router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "report_card" }));

router
    .route("/export")
    .get(
        checkUserPersmission(["report_card.generate"]),
        validate(listReportCardsQuerySchema),
        asyncHandler(exportReportCardsCsv)
    );

router
    .route("/:examId/student/:studentId")
    .get(
        checkUserPersmission(["report_card.view"]),
        validate(studentReportCardParamSchema),
        asyncHandler(getStudentReportCard)
    );

router
    .route("/")
    .get(
        checkUserPersmission(["report_card.view"]),
        validate(listReportCardsQuerySchema),
        asyncHandler(listClassReportCards)
    );

export default router;
