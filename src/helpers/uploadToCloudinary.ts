import { v2 as cloudinary } from "cloudinary";
import fs from "fs";
import { ApiError } from "../utils/ApiError";
import { MAX_HOMEWORK_FILE_SIZE_BYTES } from "../middlewares/multer.middleware";

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
    api_key: process.env.CLOUDINARY_API_KEY!,
    api_secret: process.env.CLOUDINARY_SECRET!
});

function cleanupTempFile(filePath: string) {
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

export const uploadImageToCloudinary = async (
    localFilePath: string,
    folder: string,
    options?: CloudinaryUploadOptions
) => {
    if (!localFilePath) return null;

    const maxSizeBytes = options?.maxSizeBytes ?? MAX_HOMEWORK_FILE_SIZE_BYTES;

    try {
        const stats = fs.statSync(localFilePath);
        if (stats.size > maxSizeBytes) {
            const maxMb = (maxSizeBytes / (1024 * 1024)).toFixed(0);
            throw new ApiError(413, `File exceeds the maximum allowed size of ${maxMb} MB`);
        }

        const response = await cloudinary.uploader.upload(localFilePath, {
            resource_type: "auto",
            folder
        });

        return response;
    } catch (error) {
        if (error instanceof ApiError) throw error;
        console.error("Cloudinary upload error:", error);
        return null;
    } finally {
        cleanupTempFile(localFilePath);
    }
};
