import Router from 'express';
import {
    allocateTeacherToSubject,
    createClassSection,
    updateClassSection,
    deleteClassSection,
    createClassSubject,
    createSchool,
    createSchoolAdmin,
    createSchoolClass,
    updateSchoolClass,
    deleteSchoolClass,
    createSubject,
    getAllSchools,
    getSchoolDetails,
    updateSchoolDetails,
    updateSchoolStatus,
    updateUserStatus,
    softDeleteSchool,
    hardDeleteSchool
} from '../controllers/institute.controller';
import { asyncHandler } from '../utils/asyncHandler';
import { upload } from '../middlewares/multer.middleware';
import { authenticateUser } from '../middlewares/authenticate.middleware';
import { checkUserPersmission } from '../middlewares/checkPermission.middleware';
import { checkUserRoles } from '../middlewares/checkRoles.middleware';
import { validate } from '../middlewares/validate.middleware';
import { schoolAdmin, superAdmin } from '../constants/auth.constants';
import {
    createClassSchema,
    createSchoolAdminSchema,
    createSectionSchema,
    createSubjectSchema,
    schoolSlugParamSchema,
    updateClassSchema,
    updateSchoolStatusSchema,
    updateSectionSchema,
    updateUserStatusSchema
} from '../validators/institute.validator';
import { idParamSchema } from '../validators/common.validator';

const router = Router();

router
    .route('/createInstitute')
    .post(
        authenticateUser,
        checkUserPersmission(['saas.institute.create']),
        checkUserRoles([superAdmin]),
        upload.fields([{ name: 'instituteLogo', maxCount: 1 }]),
        createSchool
    );

router
    .route('/createSchoolAdmin')
    .post(
        authenticateUser,
        checkUserRoles([superAdmin, schoolAdmin]),
        checkUserPersmission(['user.assign_role', 'user.create']),
        validate(createSchoolAdminSchema),
        createSchoolAdmin
    );

router
    .route('/createClass')
    .post(
        authenticateUser,
        checkUserPersmission(['class.create']),
        validate(createClassSchema),
        createSchoolClass
    );

router
    .route('/class/:id')
    .patch(
        authenticateUser,
        checkUserPersmission(['class.update']),
        validate(updateClassSchema),
        updateSchoolClass
    )
    .delete(
        authenticateUser,
        checkUserPersmission(['class.delete']),
        validate({ params: idParamSchema }),
        deleteSchoolClass
    );

router
    .route('/createSection')
    .post(
        authenticateUser,
        checkUserPersmission(['class.create']),
        validate(createSectionSchema),
        createClassSection
    );

router
    .route('/section/:id')
    .patch(
        authenticateUser,
        checkUserPersmission(['class.update']),
        validate(updateSectionSchema),
        updateClassSection
    )
    .delete(
        authenticateUser,
        checkUserPersmission(['class.delete']),
        validate({ params: idParamSchema }),
        deleteClassSection
    );

router
    .route('/createSubject')
    .post(
        authenticateUser,
        checkUserPersmission(['subject.create']),
        validate(createSubjectSchema),
        createSubject
    );

router
    .route('/createClassSubject')
    .post(
        authenticateUser,
        checkUserPersmission(['subject.create']),
        createClassSubject
    );

router
    .route('/allocateTeacherToSubject')
    .post(
        authenticateUser,
        checkUserPersmission(['user.assign_role']),
        allocateTeacherToSubject
    );

router
    .route('/allSchools')
    .get(
        authenticateUser,
        checkUserRoles([superAdmin]),
        getAllSchools
    );

router
    .route('/updateUserStatus')
    .patch(
        authenticateUser,
        checkUserPersmission(['user.update']),
        checkUserRoles([superAdmin, schoolAdmin]),
        validate(updateUserStatusSchema),
        updateUserStatus
    );

router
    .route('/:slug')
    .get(
        authenticateUser,
        checkUserPersmission(['saas.institute.create', 'institute.view']),
        validate(schoolSlugParamSchema),
        getSchoolDetails
    );

router
    .route('/update/:slug')
    .patch(
        authenticateUser,
        checkUserPersmission(['saas.subscription.manage', 'institute.update']),
        validate(schoolSlugParamSchema),
        upload.fields([{ name: 'instituteLogo', maxCount: 1 }]),
        updateSchoolDetails
    );

router
    .route('/:slug/status')
    .patch(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['saas.subscription.manage', 'institute.update']),
        validate(updateSchoolStatusSchema),
        updateSchoolStatus
    );

router
    .route('/:slug/hard')
    .delete(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['saas.institute.delete']),
        validate(schoolSlugParamSchema),
        asyncHandler(hardDeleteSchool)
    );

router
    .route('/:slug')
    .delete(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['saas.institute.delete']),
        validate(schoolSlugParamSchema),
        asyncHandler(softDeleteSchool)
    );

export default router;
