import crypto from "crypto";
import fs from "fs";
import path from "path";
import multer from "multer";
import { ApiError } from "../utils/ApiError";

const TEMP_DIR = path.join(process.cwd(), "public", "temp");

export const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_HOMEWORK_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIMES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif"
]);

export const ALLOWED_HOMEWORK_MIMES = new Set([
    ...ALLOWED_IMAGE_MIMES,
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

const storage = multer.diskStorage({
    destination: function (_req, _file, cb) {
        try {
            fs.mkdirSync(TEMP_DIR, { recursive: true });
            cb(null, TEMP_DIR);
        } catch (err) {
            cb(err as Error, TEMP_DIR);
        }
    },
    filename: function (_req, file, cb) {
        const rawExt = path.extname(file.originalname || "").toLowerCase();
        const safeExt = /^[.a-z0-9]{1,10}$/.test(rawExt) ? rawExt : "";
        cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
    }
});

interface UploadOptions {
    maxSizeBytes: number;
    allowedMimes: Set<string>;
    allowedLabel: string;
    maxFiles?: number;
}

export function createUploadMiddleware({
    maxSizeBytes,
    allowedMimes,
    allowedLabel,
    maxFiles = 1
}: UploadOptions) {
    return multer({
        storage,
        limits: {
            fileSize: maxSizeBytes,
            files: maxFiles
        },
        fileFilter: (_req, file, cb) => {
            if (!allowedMimes.has(file.mimetype)) {
                return cb(
                    new ApiError(
                        400,
                        `Unsupported file type (${file.mimetype || "unknown"}). Allowed: ${allowedLabel}`
                    )
                );
            }
            cb(null, true);
        }
    });
}

export const uploadImage = createUploadMiddleware({
    maxSizeBytes: MAX_IMAGE_SIZE_BYTES,
    allowedMimes: ALLOWED_IMAGE_MIMES,
    allowedLabel: "JPEG, PNG, WebP, GIF (max 2 MB)",
    maxFiles: 1
});

export const uploadHomeworkAttachment = createUploadMiddleware({
    maxSizeBytes: MAX_HOMEWORK_FILE_SIZE_BYTES,
    allowedMimes: ALLOWED_HOMEWORK_MIMES,
    allowedLabel: "JPEG, PNG, WebP, GIF, PDF, DOC, DOCX (max 5 MB)",
    maxFiles: 1
});

// Default export kept for backward compatibility (strictly image-limited)
export const upload = uploadImage;
