import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import {
    autoPromoteStudent,
    getStudentProfile,
    getStudentsByClassOrSection,
    getStuentsForSchool,
    transferStudent,
    updateStudent
} from "../controllers/student.controller";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { validate } from "../middlewares/validate.middleware";
import {
    promoteStudentSchema,
    studentProfileParamSchema,
    studentsByClassParamSchema,
    studentsBySectionParamSchema,
    transferStudentSchema,
    updateStudentSchema
} from "../validators/student.validator";

const router = Router();

router
    .route('/:studentId/getProfile')
    .get(
        authenticateUser,
        checkUserPersmission(['student.view']),
        validate(studentProfileParamSchema),
        getStudentProfile
    );

router
    .route('/')
    .get(
        authenticateUser,
        checkUserPersmission(['student.view']),
        getStuentsForSchool
    );

router
    .route('/class/:classId')
    .get(
        authenticateUser,
        checkUserPersmission(['student.view']),
        validate(studentsByClassParamSchema),
        getStudentsByClassOrSection
    );

router
    .route('/section/:sectionId')
    .get(
        authenticateUser,
        checkUserPersmission(['student.view']),
        validate(studentsBySectionParamSchema),
        getStudentsByClassOrSection
    );

router
    .route('/:studentId/transfer')
    .post(
        authenticateUser,
        checkUserPersmission(['student.update']),
        validate(transferStudentSchema),
        transferStudent
    );

router
    .route('/:studentId/update')
    .put(
        authenticateUser,
        checkUserPersmission(['student.update']),
        validate(updateStudentSchema),
        updateStudent
    );

router
    .route('/:studentId/promote')
    .post(
        authenticateUser,
        checkUserPersmission(['student.update']),
        validate(promoteStudentSchema),
        autoPromoteStudent
    );

export default router;
