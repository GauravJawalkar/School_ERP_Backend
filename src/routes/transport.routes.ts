import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    assignStudentTransport,
    createRoute,
    createVehicle,
    deleteRoute,
    deleteVehicle,
    getTransportReport,
    listAssignments,
    listRoutes,
    listVehicles,
    removeTransportAssignment,
    updateRoute,
    updateVehicle
} from "../controllers/transport.controller";
import {
    assignStudentTransportSchema,
    createRouteSchema,
    createVehicleSchema,
    listAssignmentsQuerySchema,
    transportReportQuerySchema,
    updateRouteSchema,
    updateVehicleSchema
} from "../validators/transport.validator";
import { optionalInstituteQuerySchema } from "../validators/admin.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "transport" }));

router
    .route("/vehicles")
    .get(
        checkUserPersmission(["transport.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(listVehicles)
    )
    .post(
        checkUserPersmission(["transport.vehicle.manage"]),
        validate(createVehicleSchema),
        asyncHandler(createVehicle)
    );

router
    .route("/vehicles/:id")
    .patch(
        checkUserPersmission(["transport.vehicle.manage"]),
        validate(updateVehicleSchema),
        asyncHandler(updateVehicle)
    )
    .delete(
        checkUserPersmission(["transport.vehicle.manage"]),
        validate({ params: idParamSchema }),
        asyncHandler(deleteVehicle)
    );

router
    .route("/routes")
    .get(
        checkUserPersmission(["transport.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(listRoutes)
    )
    .post(
        checkUserPersmission(["transport.route.create"]),
        validate(createRouteSchema),
        asyncHandler(createRoute)
    );

router
    .route("/routes/:id")
    .patch(
        checkUserPersmission(["transport.route.update"]),
        validate(updateRouteSchema),
        asyncHandler(updateRoute)
    )
    .delete(
        checkUserPersmission(["transport.route.delete"]),
        validate({ params: idParamSchema }),
        asyncHandler(deleteRoute)
    );

router
    .route("/assignments")
    .get(
        checkUserPersmission(["transport.view"]),
        validate(listAssignmentsQuerySchema),
        asyncHandler(listAssignments)
    )
    .post(
        checkUserPersmission(["transport.student.assign"]),
        validate(assignStudentTransportSchema),
        asyncHandler(assignStudentTransport)
    );

router
    .route("/assignments/:id")
    .delete(
        checkUserPersmission(["transport.student.assign"]),
        validate({ params: idParamSchema }),
        asyncHandler(removeTransportAssignment)
    );

router
    .route("/reports")
    .get(
        checkUserPersmission(["transport.report"]),
        validate(transportReportQuerySchema),
        asyncHandler(getTransportReport)
    );

export default router;
