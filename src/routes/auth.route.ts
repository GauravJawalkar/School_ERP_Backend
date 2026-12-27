import { Router } from "express";
import { forgotPassword, loginUser, refreshToken, resetPassword, signupUser, updateProfile } from "../controllers/auth.controller";
import { uploadImage } from "../middlewares/multer.middleware";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkUserRoles } from "../middlewares/checkRoles.middleware";
import { superAdmin } from "../constants/auth.constants";
import { validate } from "../middlewares/validate.middleware";
import { forgotPasswordSchema, loginSchema, resetPasswordSchema, signupSchema, updateProfileSchema } from "../validators/auth.validator";

const router = Router();

router.route('/signup').post(
    authenticateUser,
    checkUserRoles([superAdmin]),
    uploadImage.fields([
        {
            name: 'profileImage',
            maxCount: 1
        }
    ]),
    validate(signupSchema),
    signupUser
);
router.route('/login').post(validate(loginSchema), loginUser);
router.route('/forgotPassword').post(validate(forgotPasswordSchema), forgotPassword);
router.route('/resetPassword').post(validate(resetPasswordSchema), resetPassword);
router.route('/refreshToken').post(refreshToken);
router.route('/updateProfile').patch(
    authenticateUser,
    checkUserPersmission(['user.update']),
    validate(updateProfileSchema),
    updateProfile
);

export default router;