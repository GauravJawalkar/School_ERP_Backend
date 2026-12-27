import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    bulkMarkAttendance,
    deleteAttendanceRecord,
    exportAttendanceCsv,
    getAttendanceMonthlyReport,
    getAttendanceSheet,
    getStudentAttendanceHistory,
    updateAttendanceRecord
} from "../controllers/attendance.controller";
import {
    attendanceReportQuerySchema,
    bulkMarkAttendanceSchema,
    deleteByIdSchema,
    getAttendanceSheetQuerySchema,
    studentAttendanceHistorySchema,
    updateAttendanceRecordSchema
} from "../validators/academics.validator";

const router = Router();

router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "attendance" }));

// Static routes MUST come before /:id
router
    .route("/sheet")
    .get(
        checkUserPersmission(["attendance.view"]),
        validate(getAttendanceSheetQuerySchema),
        asyncHandler(getAttendanceSheet)
    );

router
    .route("/mark")
    .post(
        checkUserPersmission(["attendance.mark"]),
        validate(bulkMarkAttendanceSchema),
        asyncHandler(bulkMarkAttendance)
    );

router
    .route("/report/export")
    .get(
        checkUserPersmission(["attendance.report"]),
        validate(attendanceReportQuerySchema),
        asyncHandler(exportAttendanceCsv)
    );

router
    .route("/report")
    .get(
        checkUserPersmission(["attendance.report"]),
        validate(attendanceReportQuerySchema),
        asyncHandler(getAttendanceMonthlyReport)
    );

router
    .route("/student/:studentId")
    .get(
        checkUserPersmission(["attendance.view"]),
        validate(studentAttendanceHistorySchema),
        asyncHandler(getStudentAttendanceHistory)
    );

router
    .route("/:id")
    .patch(
        checkUserPersmission(["attendance.edit"]),
        validate(updateAttendanceRecordSchema),
        asyncHandler(updateAttendanceRecord)
    )
    .delete(
        checkUserPersmission(["attendance.delete"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteAttendanceRecord)
    );

export default router;
