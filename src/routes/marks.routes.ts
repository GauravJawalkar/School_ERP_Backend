import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    bulkSaveMarks,
    getMarksAnalytics,
    getMarksSheet,
    togglePublishMarks
} from "../controllers/marks.controller";
import {
    bulkSaveMarksSchema,
    getMarksSheetQuerySchema,
    marksAnalyticsQuerySchema,
    publishMarksSchema
} from "../validators/exams.validator";

const router = Router();

router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "marks" }));

router
    .route("/sheet")
    .get(
        checkUserPersmission(["marks.view"]),
        validate(getMarksSheetQuerySchema),
        asyncHandler(getMarksSheet)
    );

router
    .route("/bulk")
    .post(
        checkUserPersmission(["marks.entry"]),
        validate(bulkSaveMarksSchema),
        asyncHandler(bulkSaveMarks)
    );

router
    .route("/schedule/:id/publish")
    .patch(
        checkUserPersmission(["marks.publish"]),
        validate(publishMarksSchema),
        asyncHandler(togglePublishMarks)
    );

router
    .route("/analytics")
    .get(
        checkUserPersmission(["marks.report"]),
        validate(marksAnalyticsQuerySchema),
        asyncHandler(getMarksAnalytics)
    );

export default router;
