import { Router } from "express";
import {
    approveAddmission,
    createAddmission,
    deleteAddmission,
    getAddmission,
    getAllAddmissions,
    restoreAdmission,
    softDeleteAddmission,
    updateAddmissionStatus
} from "../controllers/admission.controller";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import {
    admissionIdParamSchema,
    admissionSoftIdParamSchema,
    approveAdmissionSchema,
    createAdmissionSchema,
    updateAdmissionStatusSchema,
    yearIdParamSchema
} from "../validators/admission.validator";

const router = Router();

router
    .route('/createAddmission')
    .post(
        authenticateUser,
        checkSubscriptionLimits({ limitType: 'student', module: 'admission' }),
        checkUserPersmission(["admission.create"]),
        validate(createAdmissionSchema),
        createAddmission
    );

router
    .route('/approveAdmission/:id')
    .post(
        authenticateUser,
        checkSubscriptionLimits({ limitType: 'student', module: 'admission' }),
        checkUserPersmission(['admission.update']),
        validate(approveAdmissionSchema),
        approveAddmission
    );

router
    .route('/updateStatus')
    .patch(
        authenticateUser,
        checkUserPersmission(['admission.update']),
        validate(updateAdmissionStatusSchema),
        updateAddmissionStatus
    );

router
    .route('/:yearId')
    .get(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['admission.view']),
        validate(yearIdParamSchema),
        getAllAddmissions
    );

router
    .route('/getAddmission/:addmissionId')
    .get(
        authenticateUser,
        checkUserPersmission(['admission.view']),
        validate(admissionIdParamSchema),
        getAddmission
    );

router
    .route('/:addmissionId')
    .delete(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['admission.delete']),
        validate(admissionIdParamSchema),
        deleteAddmission
    );

router
    .route('/:admissionId/soft')
    .patch(
        authenticateUser,
        checkUserPersmission(['admission.delete']),
        validate(admissionSoftIdParamSchema),
        softDeleteAddmission
    );

router
    .route('/:admissionId/restore')
    .patch(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['admission.create']),
        validate(admissionSoftIdParamSchema),
        restoreAdmission
    );

export default router;
