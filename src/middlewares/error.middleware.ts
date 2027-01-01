import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError";
import { isDatabaseConnectionError } from "../db";

export const errorHandler = (
    err: any,
    _req: Request,
    res: Response,
    _next: NextFunction
) => {
    // 1. Explicit ApiError
    if (err instanceof ApiError) {
        return res.status(err.status).json({
            success: false,
            status: err.status,
            message: err.message,
            ...(err.errors?.length ? { errors: err.errors } : {})
        });
    }

    // 2. Zod validation error
    if (err instanceof ZodError) {
        const errors = err.issues.map((issue) => ({
            field: issue.path.join(".") || "root",
            message: issue.message
        }));
        return res.status(400).json({
            success: false,
            status: 400,
            message: errors[0]?.message || "Validation failed",
            errors
        });
    }

    // 3. Invalid JSON body
    if (err?.type === "entity.parse.failed") {
        return res.status(400).json({
            success: false,
            status: 400,
            message: "Invalid JSON payload"
        });
    }

    // 4. Multer upload errors
    if (err?.name === "MulterError") {
        if (err.code === "LIMIT_FILE_SIZE") {
            return res.status(413).json({
                success: false,
                status: 413,
                message: "File is too large. Please upload a smaller file."
            });
        }
        if (err.code === "LIMIT_FILE_COUNT") {
            return res.status(400).json({
                success: false,
                status: 400,
                message: "Too many files uploaded."
            });
        }
        return res.status(400).json({
            success: false,
            status: 400,
            message: err.message || "File upload error"
        });
    }

    // 5. Common PostgreSQL / connection errors (Drizzle wraps pg error on .cause)
    const pgCode = err?.code || err?.cause?.code;
    if (isDatabaseConnectionError(err)) {
        return res.status(503).json({
            success: false,
            status: 503,
            code: "DB_UNAVAILABLE",
            message: "Database service is temporarily unreachable. Please ensure PostgreSQL is running and try again."
        });
    }
    if (pgCode === "23505") {
        return res.status(409).json({
            success: false,
            status: 409,
            message: "A record with this value already exists"
        });
    }
    if (pgCode === "23503") {
        return res.status(400).json({
            success: false,
            status: 400,
            message: "Referenced record does not exist or is in use"
        });
    }
    if (pgCode === "22P02") {
        return res.status(400).json({
            success: false,
            status: 400,
            message: "Invalid input identifier or format"
        });
    }

    // 6. Fallback internal error
    console.error("Unhandled error:", err);
    const isProd = process.env.NODE_ENV === "production";
    return res.status(err?.status || 500).json({
        success: false,
        status: err?.status || 500,
        message: isProd ? "Internal Server Error" : err?.message || "Internal Server Error"
    });
};

export const notFoundHandler = (req: Request, res: Response) => {
    return res.status(404).json({
        success: false,
        status: 404,
        message: `Route not found: ${req.method} ${req.originalUrl}`
    });
};
