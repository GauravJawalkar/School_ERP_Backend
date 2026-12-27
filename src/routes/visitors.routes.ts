import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    checkInVisitor,
    checkOutVisitor,
    deleteVisitor,
    listVisitors
} from "../controllers/visitors.controller";
import {
    checkoutVisitorSchema,
    createVisitorSchema,
    listVisitorsQuerySchema
} from "../validators/campusOps.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "visitor" }));

router
    .route("/")
    .get(
        checkUserPersmission(["visitor.view"]),
        validate(listVisitorsQuerySchema),
        asyncHandler(listVisitors)
    )
    .post(
        checkUserPersmission(["visitor.log"]),
        validate(createVisitorSchema),
        asyncHandler(checkInVisitor)
    );

router
    .route("/:id/checkout")
    .patch(
        checkUserPersmission(["visitor.log"]),
        validate(checkoutVisitorSchema),
        asyncHandler(checkOutVisitor)
    );

router
    .route("/:id")
    .delete(
        checkUserPersmission(["visitor.delete"]),
        validate({ params: idParamSchema }),
        asyncHandler(deleteVisitor)
    );

export default router;
