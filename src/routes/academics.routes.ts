import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createAllocation,
    createClassSubject,
    createSubject,
    createTimetableSlot,
    deleteAllocation,
    deleteClassSubject,
    deleteSubject,
    deleteTimetableSlot,
    getTimetable,
    listAllocations,
    listClassSubjects,
    listSubjects,
    updateClassSubject,
    updateSubject,
    updateTimetableSlot
} from "../controllers/academics.controller";
import {
    createAllocationSchema,
    createClassSubjectSchema,
    createSubjectBodySchema,
    createTimetableSlotSchema,
    deleteByIdSchema,
    listAllocationsQuerySchema,
    listClassSubjectsQuerySchema,
    listSubjectsQuerySchema,
    listTimetableQuerySchema,
    updateClassSubjectSchema,
    updateSubjectSchema,
    updateTimetableSlotSchema
} from "../validators/academics.validator";

const router = Router();

router.use(authenticateUser);

// --- Subjects ---
router
    .route("/subjects")
    .get(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.view"]),
        validate(listSubjectsQuerySchema),
        asyncHandler(listSubjects)
    )
    .post(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.create"]),
        validate(createSubjectBodySchema),
        asyncHandler(createSubject)
    );

router
    .route("/subjects/:id")
    .patch(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.update"]),
        validate(updateSubjectSchema),
        asyncHandler(updateSubject)
    )
    .delete(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.delete"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteSubject)
    );

// --- Class Subjects ---
router
    .route("/class-subjects")
    .get(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.view"]),
        validate(listClassSubjectsQuerySchema),
        asyncHandler(listClassSubjects)
    )
    .post(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.create"]),
        validate(createClassSubjectSchema),
        asyncHandler(createClassSubject)
    );

router
    .route("/class-subjects/:id")
    .patch(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.update"]),
        validate(updateClassSubjectSchema),
        asyncHandler(updateClassSubject)
    )
    .delete(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.delete"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteClassSubject)
    );

// --- Teacher Allocations ---
router
    .route("/allocations")
    .get(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.view"]),
        validate(listAllocationsQuerySchema),
        asyncHandler(listAllocations)
    )
    .post(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.update"]),
        validate(createAllocationSchema),
        asyncHandler(createAllocation)
    );

router
    .route("/allocations/:id")
    .delete(
        checkSubscriptionLimits({ module: "subject" }),
        checkUserPersmission(["subject.delete"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteAllocation)
    );

// --- Timetable ---
router
    .route("/timetable")
    .get(
        checkSubscriptionLimits({ module: "timetable" }),
        checkUserPersmission(["timetable.view"]),
        validate(listTimetableQuerySchema),
        asyncHandler(getTimetable)
    )
    .post(
        checkSubscriptionLimits({ module: "timetable" }),
        checkUserPersmission(["timetable.create"]),
        validate(createTimetableSlotSchema),
        asyncHandler(createTimetableSlot)
    );

router
    .route("/timetable/:id")
    .patch(
        checkSubscriptionLimits({ module: "timetable" }),
        checkUserPersmission(["timetable.update"]),
        validate(updateTimetableSlotSchema),
        asyncHandler(updateTimetableSlot)
    )
    .delete(
        checkSubscriptionLimits({ module: "timetable" }),
        checkUserPersmission(["timetable.update"]),
        validate(deleteByIdSchema),
        asyncHandler(deleteTimetableSlot)
    );

export default router;
