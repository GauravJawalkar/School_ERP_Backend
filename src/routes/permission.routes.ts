import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import {
    addSpecificPermissionsToRole,
    assignCustomRole,
    removeSpecificPermissionsFromRole,
    updateRoleName
} from "../controllers/permissions.controller";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { validate } from "../middlewares/validate.middleware";
import {
    assignCustomRoleSchema,
    modifyRolePermissionsSchema,
    updateRoleNameSchema
} from "../validators/permissions.validator";

const router = Router();

router
    .route('/assign')
    .post(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['user.assign_role']),
        validate(assignCustomRoleSchema),
        assignCustomRole
    );

router
    .route('/add')
    .put(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['role.update', 'role.create']),
        validate(modifyRolePermissionsSchema),
        addSpecificPermissionsToRole
    );

router
    .route('/edit')
    .patch(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['role.update']),
        validate(updateRoleNameSchema),
        updateRoleName
    );

router
    .route('/remove')
    .put(
        authenticateUser,
        checkUserRoles(['SUPER_ADMIN', 'SCHOOL_ADMIN']),
        checkUserPersmission(['user.assign_role', 'role.update', 'role.create']),
        validate(modifyRolePermissionsSchema),
        removeSpecificPermissionsFromRole
    );

export default router;
