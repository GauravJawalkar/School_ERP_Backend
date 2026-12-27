import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createThread,
    getThreadDetail,
    listRecipients,
    listThreads,
    replyToThread
} from "../controllers/messages.controller";
import {
    createThreadSchema,
    listRecipientsQuerySchema,
    listThreadsQuerySchema,
    replyMessageSchema
} from "../validators/campusOps.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "message" }));

router.get(
    "/recipients",
    checkUserPersmission(["message.send"]),
    validate(listRecipientsQuerySchema),
    asyncHandler(listRecipients)
);

router
    .route("/threads")
    .get(
        checkUserPersmission(["message.view"]),
        validate(listThreadsQuerySchema),
        asyncHandler(listThreads)
    )
    .post(
        checkUserPersmission(["message.send"]),
        validate(createThreadSchema),
        asyncHandler(createThread)
    );

router.get(
    "/threads/:id",
    checkUserPersmission(["message.view"]),
    validate({ params: idParamSchema }),
    asyncHandler(getThreadDetail)
);

router.post(
    "/threads/:id/reply",
    checkUserPersmission(["message.send"]),
    validate(replyMessageSchema),
    asyncHandler(replyToThread)
);

export default router;
