import { Router } from "express";
import {
    createAcademicYear,
    createStaff,
    getAcademicYears,
    getAllSchoolAdmins,
    getSchoolAdmins,
    getStaffByInstitute,
    getUnifiedSchoolDirectory,
    updateAcademicYearStatus,
    updateStaff,
    deleteStaff
} from "../controllers/admin.controller";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { accountant, schoolAdmin, superAdmin } from "../constants/auth.constants";
import {
    createAcademicYearSchema,
    createStaffSchema,
    deleteStaffSchema,
    optionalInstituteQuerySchema,
    updateAcademicYearStatusSchema,
    updateStaffSchema
} from "../validators/admin.validator";
import { slugParamSchema } from "../validators/common.validator";

const router = Router();

// Create academic year for school (Super Admin Only)
router
    .route('/createAcademicYear')
    .post(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['academic_year.create']),
        validate(createAcademicYearSchema),
        createAcademicYear
    );

// Update status of academic year (Super Admin Only)
router
    .route('/updateAcademicYearStatus')
    .put(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['academic_year.update']),
        validate(updateAcademicYearStatusSchema),
        updateAcademicYearStatus
    );

// Create or add a staff for school
router
    .route('/createStaff')
    .post(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin]),
        checkSubscriptionLimits({ limitType: 'staff', module: 'staff' }),
        checkUserPersmission(["staff.create"]),
        validate(createStaffSchema),
        createStaff
    );

router
    .route('/directory')
    .get(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin, accountant]),
        validate(optionalInstituteQuerySchema),
        getUnifiedSchoolDirectory
    );

router
    .route('/staff')
    .get(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin, accountant]),
        checkUserPersmission(['staff.view']),
        validate(optionalInstituteQuerySchema),
        getStaffByInstitute
    );

router
    .route('/staff/:id')
    .put(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin]),
        checkUserPersmission(['staff.update']),
        validate(updateStaffSchema),
        updateStaff
    )
    .delete(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin]),
        checkUserPersmission(['staff.delete']),
        validate(deleteStaffSchema),
        deleteStaff
    );

router
    .route('/academicYears')
    .get(
        authenticateUser,
        checkUserPersmission(['academic_year.view']),
        validate(optionalInstituteQuerySchema),
        getAcademicYears
    );

router
    .route('/allAdmins')
    .get(
        authenticateUser,
        checkUserRoles([superAdmin]),
        getAllSchoolAdmins
    );

router
    .route('/:slug')
    .get(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin]),
        validate({ params: slugParamSchema }),
        getSchoolAdmins
    );

export default router;
