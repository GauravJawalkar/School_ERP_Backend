import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import {
    getTeachers,
    createTeacher,
    updateTeacher,
    toggleTeacherStatus
} from "../controllers/teacher.controller";
import {
    createTeacherSchema,
    toggleTeacherStatusSchema,
    updateTeacherSchema
} from "../validators/teacher.validator";

const router = Router();

router
    .route("/")
    .get(
        authenticateUser,
        checkUserPersmission(["teacher.view"]),
        getTeachers
    )
    .post(
        authenticateUser,
        checkSubscriptionLimits({ limitType: 'staff', module: 'teacher' }),
        checkUserPersmission(["teacher.create"]),
        validate(createTeacherSchema),
        createTeacher
    );

router
    .route("/allTeachers")
    .get(
        authenticateUser,
        checkUserPersmission(["teacher.view"]),
        getTeachers
    );

router
    .route("/createTeacher")
    .post(
        authenticateUser,
        checkSubscriptionLimits({ limitType: 'staff', module: 'teacher' }),
        checkUserPersmission(["teacher.create"]),
        validate(createTeacherSchema),
        createTeacher
    );

router
    .route("/updateTeacher/:userId")
    .put(
        authenticateUser,
        checkUserPersmission(["teacher.update"]),
        validate(updateTeacherSchema),
        updateTeacher
    );

router
    .route("/toggleStatus/:userId")
    .patch(
        authenticateUser,
        checkUserPersmission(["teacher.update"]),
        validate(toggleTeacherStatusSchema),
        toggleTeacherStatus
    );

router
    .route("/:userId")
    .put(
        authenticateUser,
        checkUserPersmission(["teacher.update"]),
        validate(updateTeacherSchema),
        updateTeacher
    )
    .patch(
        authenticateUser,
        checkUserPersmission(["teacher.update"]),
        validate(toggleTeacherStatusSchema),
        toggleTeacherStatus
    );

export default router;
