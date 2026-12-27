import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { uploadHomeworkAttachment } from "../middlewares/multer.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createHomework,
    deleteHomework,
    listHomework,
    updateHomework
} from "../controllers/homework.controller";
import {
    createHomeworkSchema,
    listHomeworkQuerySchema,
    updateHomeworkSchema
} from "../validators/operations.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "homework" }));

router
    .route("/")
    .get(
        checkUserPersmission(["homework.view"]),
        validate(listHomeworkQuerySchema),
        asyncHandler(listHomework)
    )
    .post(
        checkUserPersmission(["homework.create"]),
        uploadHomeworkAttachment.single("attachment"),
        validate(createHomeworkSchema),
        asyncHandler(createHomework)
    );

router
    .route("/:id")
    .patch(
        checkUserPersmission(["homework.update"]),
        validate(updateHomeworkSchema),
        asyncHandler(updateHomework)
    )
    .delete(
        checkUserPersmission(["homework.delete"]),
        validate({ params: idParamSchema }),
        asyncHandler(deleteHomework)
    );

export default router;
