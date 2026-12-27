import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { validate } from "../middlewares/validate.middleware";
import {
    assignFees,
    createFeeHead,
    createFeeStructure,
    createFeeInstallment,
    generateInvoice,
    getFeeHeads,
    updateFeeStructure,
    deleteFeeStructure
} from "../controllers/finance.controller";
import {
    assignFeesSchema,
    createFeeHeadSchema,
    createFeeStructureSchema,
    deleteFeeStructureSchema,
    updateFeeStructureSchema
} from "../validators/finance.validator";
import { optionalInstituteQuerySchema } from "../validators/admin.validator";

const router = Router();

router
    .route('/createFeeHead')
    .post(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.create']),
        validate(createFeeHeadSchema),
        createFeeHead
    );

router
    .route('/feeHeads')
    .get(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.view']),
        validate(optionalInstituteQuerySchema),
        getFeeHeads
    );

router
    .route('/createFeeStructure')
    .post(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.create']),
        validate(createFeeStructureSchema),
        createFeeStructure
    );

router
    .route('/feeStructure/:id')
    .patch(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.update']),
        validate(updateFeeStructureSchema),
        updateFeeStructure
    )
    .delete(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.update']),
        validate(deleteFeeStructureSchema),
        deleteFeeStructure
    );

router
    .route('/assignFees/:id')
    .post(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.create']),
        validate(assignFeesSchema),
        assignFees
    );

router
    .route('/createFeeInstallment')
    .post(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.create']),
        createFeeInstallment
    );

router
    .route('/generateInvoice')
    .post(
        authenticateUser,
        checkUserRoles(['SCHOOL_ADMIN', 'SUPER_ADMIN', 'ACCOUNTANT']),
        checkUserPersmission(['fees.create']),
        generateInvoice
    );

export default router;
