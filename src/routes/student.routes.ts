import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    autoPromoteStudent,
    bulkImportStudents,
    bulkPromoteStudents,
    createStudent,
    exportStudentsCsv,
    getStudentProfile,
    getStudentsByClassOrSection,
    getStuentsForSchool,
    transferStudent,
    updateStudent,
    updateStudentStatus
} from "../controllers/student.controller";
import {
    bulkImportStudentsSchema,
    bulkPromoteSchema,
    createStudentSchema,
    listStudentsQuerySchema,
    promoteStudentSchema,
    studentProfileParamSchema,
    studentsByClassParamSchema,
    studentsBySectionParamSchema,
    transferStudentSchema,
    updateStudentSchema,
    updateStudentStatusSchema
} from "../validators/student.validator";

const router = Router();

router.use(authenticateUser);

// Static routes MUST come before /:studentId/* param routes
router
    .route("/export")
    .get(
        checkUserPersmission(["student.export"]),
        validate(listStudentsQuerySchema),
        asyncHandler(exportStudentsCsv)
    );

router
    .route("/bulk-import")
    .post(
        checkSubscriptionLimits({ limitType: "student", module: "student" }),
        checkUserPersmission(["student.bulk_import"]),
        validate(bulkImportStudentsSchema),
        asyncHandler(bulkImportStudents)
    );

router
    .route("/bulk-promote")
    .post(
        checkUserPersmission(["student.promote"]),
        validate(bulkPromoteSchema),
        asyncHandler(bulkPromoteStudents)
    );

router
    .route("/")
    .get(
        checkUserPersmission(["student.view"]),
        validate(listStudentsQuerySchema),
        asyncHandler(getStuentsForSchool)
    )
    .post(
        checkSubscriptionLimits({ limitType: "student", module: "student" }),
        checkUserPersmission(["student.create"]),
        validate(createStudentSchema),
        asyncHandler(createStudent)
    );

router
    .route("/class/:classId")
    .get(
        checkUserPersmission(["student.view"]),
        validate(studentsByClassParamSchema),
        asyncHandler(getStudentsByClassOrSection)
    );

router
    .route("/section/:sectionId")
    .get(
        checkUserPersmission(["student.view"]),
        validate(studentsBySectionParamSchema),
        asyncHandler(getStudentsByClassOrSection)
    );

router
    .route("/:studentId/getProfile")
    .get(
        checkUserPersmission(["student.view"]),
        validate(studentProfileParamSchema),
        asyncHandler(getStudentProfile)
    );

router
    .route("/:studentId/transfer")
    .post(
        checkUserPersmission(["student.update"]),
        validate(transferStudentSchema),
        asyncHandler(transferStudent)
    );

router
    .route("/:studentId/update")
    .put(
        checkUserPersmission(["student.update"]),
        validate(updateStudentSchema),
        asyncHandler(updateStudent)
    );

router
    .route("/:studentId/status")
    .patch(
        checkUserPersmission(["student.update"]),
        validate(updateStudentStatusSchema),
        asyncHandler(updateStudentStatus)
    );

router
    .route("/:studentId/promote")
    .post(
        checkUserPersmission(["student.promote"]),
        validate(promoteStudentSchema),
        asyncHandler(autoPromoteStudent)
    );

export default router;
