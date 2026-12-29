import { v2 as cloudinary } from "cloudinary";
import fs from "fs";
import path from "path";
import { ApiError } from "../utils/ApiError";
import { MAX_HOMEWORK_FILE_SIZE_BYTES } from "../middlewares/multer.middleware";

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
    api_key: process.env.CLOUDINARY_API_KEY!,
    api_secret: process.env.CLOUDINARY_SECRET!
});

export function cleanupTempFile(filePath?: string | null) {
    try {
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (cleanupErr) {
        console.error("Failed to remove temp upload file:", cleanupErr);
    }
}

interface CloudinaryUploadOptions {
    maxSizeBytes?: number;
}

const MIME_BY_EXT: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

export interface CloudinaryUploadResult {
    secure_url: string;
    url: string;
    public_id: string;
    format?: string;
    bytes?: number;
    resource_type?: string;
}

export const uploadImageToCloudinary = async (
    localFilePath: string,
    folder: string,
    options?: CloudinaryUploadOptions
): Promise<CloudinaryUploadResult | null> => {
    if (!localFilePath) return null;

    const maxSizeBytes = options?.maxSizeBytes ?? MAX_HOMEWORK_FILE_SIZE_BYTES;
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
    const apiSecret = process.env.CLOUDINARY_SECRET?.trim();

    try {
        if (!cloudName || !apiKey || !apiSecret) {
            throw new ApiError(500, "Cloudinary credentials are missing in server environment");
        }

        const stats = fs.statSync(localFilePath);
        if (stats.size === 0) {
            throw new ApiError(400, "Uploaded file is empty");
        }
        if (stats.size > maxSizeBytes) {
            const maxMb = (maxSizeBytes / (1024 * 1024)).toFixed(0);
            throw new ApiError(413, `File exceeds the maximum allowed size of ${maxMb} MB`);
        }

        const ext = path.extname(localFilePath).toLowerCase();
        const mimeType = MIME_BY_EXT[ext] || "application/octet-stream";
        const fileName = path.basename(localFilePath);
        const fileBytes = fs.readFileSync(localFilePath);

        // Use native Web FormData + fetch to avoid Bun/Windows node:https UploadStream 400 errors
        const timestamp = Math.floor(Date.now() / 1000);
        const paramsToSign: Record<string, string | number> = {
            folder,
            timestamp
        };
        const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

        const formData = new FormData();
        formData.append("file", new Blob([fileBytes], { type: mimeType }), fileName);
        formData.append("api_key", apiKey);
        formData.append("timestamp", String(timestamp));
        formData.append("folder", folder);
        formData.append("signature", signature);

        const uploadEndpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`;
        const response = await fetch(uploadEndpoint, {
            method: "POST",
            body: formData
        });

        const data: any = await response.json().catch(() => ({}));

        if (!response.ok || !data?.secure_url) {
            console.error("Cloudinary upload error:", {
                http_code: response.status,
                message: data?.error?.message || data?.message || "Unknown Cloudinary error",
                folder,
                fileName,
                bytes: stats.size
            });
            return null;
        }

        return {
            secure_url: data.secure_url,
            url: data.url || data.secure_url,
            public_id: data.public_id,
            format: data.format,
            bytes: data.bytes,
            resource_type: data.resource_type
        };
    } catch (error) {
        if (error instanceof ApiError) throw error;
        console.error("Cloudinary upload error:", error);
        return null;
    } finally {
        cleanupTempFile(localFilePath);
    }
};
