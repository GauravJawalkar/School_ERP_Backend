import Router from 'express';
import {
    createClassSection,
    updateClassSection,
    deleteClassSection,
    createSchool,
    createSchoolAdmin,
    createSchoolClass,
    updateSchoolClass,
    deleteSchoolClass,
    getAllSchools,
    getSchoolDetails,
    updateSchoolDetails,
    updateSchoolStatus,
    updateUserStatus,
    deleteSchoolAdmin,
    hardDeleteSchoolAdmin,
    softDeleteSchool,
    hardDeleteSchool
} from '../controllers/institute.controller';
import {
    createAllocation,
    createClassSubject as createHardenedClassSubject,
    createSubject as createHardenedSubject
} from '../controllers/academics.controller';
import {
    createAllocationSchema,
    createClassSubjectSchema,
    createSubjectBodySchema
} from '../validators/academics.validator';
import { checkSubscriptionLimits } from '../middlewares/checkSubscriptionLimits.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { uploadImage } from '../middlewares/multer.middleware';
import { authenticateUser } from '../middlewares/authenticate.middleware';
import { checkUserPersmission } from '../middlewares/checkPermission.middleware';
import { checkUserRoles } from '../middlewares/checkRoles.middleware';
import { validate } from '../middlewares/validate.middleware';
import { schoolAdmin, superAdmin } from '../constants/auth.constants';
import {
    createClassSchema,
    createSchoolAdminSchema,
    createSectionSchema,
    schoolSlugParamSchema,
    updateClassSchema,
    updateSchoolStatusSchema,
    updateSectionSchema,
    updateUserStatusSchema
} from '../validators/institute.validator';
import { z } from 'zod';
import { idParamSchema } from '../validators/common.validator';
import { onboardSchool } from '../controllers/onboard.controller';
import { onboardSchoolSchema } from '../validators/onboarding.validator';

const router = Router();

router
    .route('/onboard')
    .post(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['saas.institute.create']),
        uploadImage.fields([{ name: 'instituteLogo', maxCount: 1 }]),
        validate(onboardSchoolSchema),
        asyncHandler(onboardSchool)
    );

router
    .route('/createInstitute')
    .post(
        authenticateUser,
        checkUserPersmission(['saas.institute.create']),
        checkUserRoles([superAdmin]),
        uploadImage.fields([{ name: 'instituteLogo', maxCount: 1 }]),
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
        checkSubscriptionLimits({ module: 'class' }),
        checkUserPersmission(['class.create']),
        validate(createClassSchema),
        createSchoolClass
    );

router
    .route('/class/:id')
    .patch(
        authenticateUser,
        checkSubscriptionLimits({ module: 'class' }),
        checkUserPersmission(['class.update']),
        validate(updateClassSchema),
        updateSchoolClass
    )
    .delete(
        authenticateUser,
        checkSubscriptionLimits({ module: 'class' }),
        checkUserPersmission(['class.delete']),
        validate({ params: idParamSchema }),
        deleteSchoolClass
    );

router
    .route('/createSection')
    .post(
        authenticateUser,
        checkSubscriptionLimits({ module: 'class' }),
        checkUserPersmission(['class.create']),
        validate(createSectionSchema),
        createClassSection
    );

router
    .route('/section/:id')
    .patch(
        authenticateUser,
        checkSubscriptionLimits({ module: 'class' }),
        checkUserPersmission(['class.update']),
        validate(updateSectionSchema),
        updateClassSection
    )
    .delete(
        authenticateUser,
        checkSubscriptionLimits({ module: 'class' }),
        checkUserPersmission(['class.delete']),
        validate({ params: idParamSchema }),
        deleteClassSection
    );

router
    .route('/createSubject')
    .post(
        authenticateUser,
        checkSubscriptionLimits({ module: 'subject' }),
        checkUserPersmission(['subject.create']),
        validate(createSubjectBodySchema),
        asyncHandler(createHardenedSubject)
    );

router
    .route('/createClassSubject')
    .post(
        authenticateUser,
        checkSubscriptionLimits({ module: 'subject' }),
        checkUserPersmission(['subject.create']),
        validate(createClassSubjectSchema),
        asyncHandler(createHardenedClassSubject)
    );

router
    .route('/allocateTeacherToSubject')
    .post(
        authenticateUser,
        checkSubscriptionLimits({ module: 'subject' }),
        checkUserPersmission(['subject.update']),
        validate(createAllocationSchema),
        asyncHandler(createAllocation)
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
    .route('/school-admin/:userId')
    .delete(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['user.delete']),
        validate({ params: z.object({ userId: z.string().uuid('Invalid admin user ID') }) }),
        asyncHandler(deleteSchoolAdmin)
    );

router
    .route('/school-admin/:userId/hard')
    .delete(
        authenticateUser,
        checkUserRoles([superAdmin]),
        checkUserPersmission(['user.delete']),
        validate({ params: z.object({ userId: z.string().uuid('Invalid admin user ID') }) }),
        asyncHandler(hardDeleteSchoolAdmin)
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
        uploadImage.fields([{ name: 'instituteLogo', maxCount: 1 }]),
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
