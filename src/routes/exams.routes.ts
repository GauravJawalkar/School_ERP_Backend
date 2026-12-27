import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createExam,
    createSchedule,
    deleteExam,
    deleteSchedule,
    getGradingScale,
    listExams,
    listSchedules,
    saveGradingScale,
    updateExam,
    updateSchedule
} from "../controllers/exams.controller";
import {
    createExamSchema,
    createScheduleSchema,
    deleteByIdSchema,
    gradingScaleQuerySchema,
    listExamsQuerySchema,
    listSchedulesQuerySchema,
    saveGradingScaleSchema,
    updateExamSchema,
    updateScheduleSchema
} from "../validators/exams.validator";

const router = Router();

router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "exam" }));

// Static routes MUST come before /:id
router
    .route("/grading-scale")
    .get(
        checkUserPersmission(["exam.view"]),
        validate(gradingScaleQuerySchema),
        asyncHandler(getGradingScale)
    )
    .put(
        checkUserPersmission(["exam.update"]),
        validate(saveGradingScaleSchema),
        asyncHandler(saveGradingScale)
    );

router
    .route("/schedules")
    .get(
        checkUserPersmission(["exam.view"]),
        validate(listSchedulesQuerySchema),
        asyncHandler(listSchedules)
    )
    .post(
        checkUserPersmission(["exam.create"]),
        validate(createScheduleSchema),
        asyncHandler(createSchedule)
    );

router
    .route("/schedules/:id")
    .patch(
        checkUserPersmission(["exam.update"]),
        validate(updateScheduleSchema),
        asyncHandler(updateSchedule)
    )
    .delete(
        checkUserPersmission(["exam.delete"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteSchedule)
    );

router
    .route("/")
    .get(
        checkUserPersmission(["exam.view"]),
        validate(listExamsQuerySchema),
        asyncHandler(listExams)
    )
    .post(
        checkUserPersmission(["exam.create"]),
        validate(createExamSchema),
        asyncHandler(createExam)
    );

router
    .route("/:id")
    .patch(
        checkUserPersmission(["exam.update"]),
        validate(updateExamSchema),
        asyncHandler(updateExam)
    )
    .delete(
        checkUserPersmission(["exam.delete"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteExam)
    );

export default router;
