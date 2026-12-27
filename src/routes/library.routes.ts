import { Router } from "express";
import { authenticateUser } from "../middlewares/authenticate.middleware";
import { checkUserPersmission } from "../middlewares/checkPermission.middleware";
import { checkSubscriptionLimits } from "../middlewares/checkSubscriptionLimits.middleware";
import { validate } from "../middlewares/validate.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import {
    createBook,
    deleteBook,
    getLibraryReport,
    getLibrarySettings,
    issueBook,
    listBooks,
    listIssues,
    returnBook,
    updateBook,
    updateLibraryFine,
    updateLibrarySettings
} from "../controllers/library.controller";
import {
    createBookSchema,
    issueBookSchema,
    libraryReportQuerySchema,
    listBooksQuerySchema,
    listIssuesQuerySchema,
    returnBookSchema,
    updateBookSchema,
    updateLibraryFineSchema,
    updateLibrarySettingsSchema
} from "../validators/library.validator";
import { optionalInstituteQuerySchema } from "../validators/admin.validator";
import { idParamSchema } from "../validators/common.validator";

const router = Router();
router.use(authenticateUser);
router.use(checkSubscriptionLimits({ module: "library" }));

router
    .route("/settings")
    .get(
        checkUserPersmission(["library.view"]),
        validate(optionalInstituteQuerySchema),
        asyncHandler(getLibrarySettings)
    )
    .put(
        checkUserPersmission(["library.fine"]),
        validate(updateLibrarySettingsSchema),
        asyncHandler(updateLibrarySettings)
    );

router
    .route("/books")
    .get(
        checkUserPersmission(["library.view"]),
        validate(listBooksQuerySchema),
        asyncHandler(listBooks)
    )
    .post(
        checkUserPersmission(["library.book.add"]),
        validate(createBookSchema),
        asyncHandler(createBook)
    );

router
    .route("/books/:id")
    .patch(
        checkUserPersmission(["library.book.update"]),
        validate(updateBookSchema),
        asyncHandler(updateBook)
    )
    .delete(
        checkUserPersmission(["library.book.delete"]),
        validate({ params: idParamSchema }),
        asyncHandler(deleteBook)
    );

router
    .route("/issues")
    .get(
        checkUserPersmission(["library.view"]),
        validate(listIssuesQuerySchema),
        asyncHandler(listIssues)
    )
    .post(
        checkUserPersmission(["library.book.issue"]),
        validate(issueBookSchema),
        asyncHandler(issueBook)
    );

router
    .route("/issues/:id/return")
    .patch(
        checkUserPersmission(["library.book.return"]),
        validate(returnBookSchema),
        asyncHandler(returnBook)
    );

router
    .route("/issues/:id/fine")
    .patch(
        checkUserPersmission(["library.fine"]),
        validate(updateLibraryFineSchema),
        asyncHandler(updateLibraryFine)
    );

router
    .route("/reports")
    .get(
        checkUserPersmission(["library.report"]),
        validate(libraryReportQuerySchema),
        asyncHandler(getLibraryReport)
    );

export default router;
