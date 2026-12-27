import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createNotice,
    deleteNotice,
    listNotices,
    updateNotice
} from "../controllers/notices.controller";
import {
    createNoticeSchema,
    listNoticesQuerySchema,
    updateNoticeSchema
} from "../validators/operations.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "notice" }));

router
    .route("/")
    .get(
        checkUserPersmission(["notice.view"]),
        validate(listNoticesQuerySchema),
        asyncHandler(listNotices)
    )
    .post(
        checkUserPersmission(["notice.create"]),
        validate(createNoticeSchema),
        asyncHandler(createNotice)
    );

router
    .route("/:id")
    .patch(
        checkUserPersmission(["notice.update"]),
        validate(updateNoticeSchema),
        asyncHandler(updateNotice)
    )
    .delete(
        checkUserPersmission(["notice.delete"]),
        validate({ params: idParamSchema }),
        asyncHandler(deleteNotice)
    );

export default router;
