import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createCertificateTemplate,
    getIssuedCertificate,
    issueCertificate,
    listCertificateTemplates,
    listIssuedCertificates,
    revokeCertificate,
    updateCertificateTemplate
} from "../controllers/certificates.controller";
import {
    createCertificateTemplateSchema,
    issueCertificateSchema,
    listIssuedCertificatesQuerySchema,
    revokeCertificateSchema,
    updateCertificateTemplateSchema
} from "../validators/operations.validator";
import { optionalInstituteQuerySchema } from "../validators/admin.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "certificate" }));

router
    .route("/templates")
    .get(
        checkUserPersmission(["certificate.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(listCertificateTemplates)
    )
    .post(
        checkUserPersmission(["certificate.generate"]),
        validate(createCertificateTemplateSchema),
        asyncHandler(createCertificateTemplate)
    );

router
    .route("/templates/:id")
    .patch(
        checkUserPersmission(["certificate.generate"]),
        validate(updateCertificateTemplateSchema),
        asyncHandler(updateCertificateTemplate)
    );

router
    .route("/issue")
    .post(
        checkUserPersmission(["certificate.generate"]),
        validate(issueCertificateSchema),
        asyncHandler(issueCertificate)
    );

router
    .route("/issued")
    .get(
        checkUserPersmission(["certificate.view"]),
        validate(listIssuedCertificatesQuerySchema),
        asyncHandler(listIssuedCertificates)
    );

router
    .route("/issued/:id/revoke")
    .patch(
        checkUserPersmission(["certificate.generate"]),
        validate(revokeCertificateSchema),
        asyncHandler(revokeCertificate)
    );

router
    .route("/issued/:id")
    .get(
        checkUserPersmission(["certificate.view"]),
        validate({ params: idParamSchema }),
        asyncHandler(getIssuedCertificate)
    );

export default router;
