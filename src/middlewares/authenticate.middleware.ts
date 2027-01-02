import type { NextFunction, Request, Response } from "express";
import jwt, { JsonWebTokenError, TokenExpiredError, type JwtPayload } from "jsonwebtoken";
import type { TokenUser } from "../interface";
import { generateAccessToken } from "../helpers/tokenGenerator";
import { getDatabaseErrorSummary, isDatabaseConnectionError } from "../db";
import {
    getUserAccountStatus,
    rejectInactiveAccount
} from "../helpers/userStatusCache";

declare global {
    namespace Express {
        interface Request {
            user?: JwtPayload | string;
        }
    }
}

const authenticateUser = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const tokenHeader = req.headers.authorization;

        if (!tokenHeader) {
            return res.status(401).json({
                message: "Unauthorized: Please Login",
                status: 401
            });
        }

        if (!tokenHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Invalid token format. Token must start with 'Bearer '",
                status: 401
            });
        }

        const token = tokenHeader.split(" ")[1]?.trim();

        if (!token) {
            return res.status(401).json({
                message: "Token is missing",
                status: 401
            });
        }

        if (!process.env.ACCESS_TOKEN_SECRET) {
            return res.status(500).json({
                message: "ACCESS_TOKEN_SECRET is not configured",
                status: 500
            });
        }

        if (!process.env.REFRESH_TOKEN_SECRET) {
            return res.status(500).json({
                message: "REFRESH_TOKEN_SECRET is not configured",
                status: 500
            });
        }

        try {
            const decodedUser = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET) as TokenUser;

            // Cached 30s status check (invalidated immediately on deactivate/delete)
            const accountStatus = await getUserAccountStatus(decodedUser.id);
            if (accountStatus !== "ACTIVE") {
                return rejectInactiveAccount(res, accountStatus);
            }

            req.user = decodedUser;
            return next();
        } catch (error) {
            if (error instanceof TokenExpiredError) {
                const refreshToken = req.cookies?.refreshToken;

                if (!refreshToken) {
                    return res.status(401).json({
                        message: "Refresh token not found. Please login again.",
                        status: 401
                    });
                }

                try {
                    const user = jwt.verify(
                        refreshToken,
                        process.env.REFRESH_TOKEN_SECRET!
                    ) as TokenUser;

                    // Always hit DB directly when refreshing a session
                    const accountStatus = await getUserAccountStatus(user.id, {
                        bypassCache: true
                    });
                    if (accountStatus !== "ACTIVE") {
                        return rejectInactiveAccount(res, accountStatus);
                    }

                    const payload: TokenUser = {
                        id: user.id,
                        firstName: user.firstName,
                        lastName: user.lastName,
                        email: user.email,
                        gender: user.gender,
                        instituteId: user.instituteId,
                        phone: user.phone,
                        profileImage: user.profileImage || "",
                        permissions: user.permissions,
                        roles: user.roles
                    };

                    const newAccessToken = generateAccessToken(payload);
                    res.setHeader("Authorization", `Bearer ${newAccessToken}`);
                    req.user = user;

                    return next();
                } catch (refreshError) {
                    if (refreshError instanceof TokenExpiredError) {
                        return res.status(401).json({
                            message: "Refresh token expired. Please login again.",
                            status: 401
                        });
                    }
                    if (refreshError instanceof JsonWebTokenError) {
                        return res.status(401).json({
                            message: "Invalid refresh token. Please login again.",
                            status: 401
                        });
                    }
                    if (isDatabaseConnectionError(refreshError)) {
                        console.error("Transient DB error during token refresh:", getDatabaseErrorSummary(refreshError));
                        return res.status(503).json({
                            success: false,
                            code: "DB_UNAVAILABLE",
                            message: "Database is temporarily unavailable. Please try again in a moment.",
                            status: 503
                        });
                    }
                    console.error("Refresh token verification error:", refreshError);
                    return res.status(401).json({
                        message: "Authentication failed. Please login again.",
                        status: 401
                    });
                }
            }

            if (error instanceof JsonWebTokenError) {
                return res.status(401).json({
                    message: "Invalid access token",
                    status: 401
                });
            }

            throw error;
        }
    } catch (error) {
        if (isDatabaseConnectionError(error)) {
            console.error("Transient DB error during authentication:", getDatabaseErrorSummary(error));
            return res.status(503).json({
                success: false,
                code: "DB_UNAVAILABLE",
                message: "Database is temporarily unavailable. Please try again in a moment.",
                status: 503
            });
        }
        console.error("Authentication Middleware Error:", error);
        return res.status(500).json({
            message: "Internal Server Error",
            status: 500
        });
    }
};

export { authenticateUser };
