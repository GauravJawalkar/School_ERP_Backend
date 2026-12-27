import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { sql } from "drizzle-orm";
import { db, verifyDatabaseConnection } from "./db";
import { startSubscriptionExpiryJob } from "./jobs/subscriptionExpiry.job";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware";

const app = express();
const PORT = process.env.PORT || 8000;

const envOrigins = process.env.ALLOWED_ORIGINS
    ?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
const allowedOrigins = envOrigins && envOrigins.length > 0
    ? envOrigins
    : ["http://localhost:3000"];

// Security & Core Middlewares
app.use(helmet());
app.use(
    cors({
        origin: allowedOrigins,
        credentials: true,
        optionsSuccessStatus: 200
    })
);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

// Rate limit auth/OTP endpoints against brute force
const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        status: 429,
        message: "Too many authentication requests. Please try again shortly."
    }
});

// Health Check Endpoint
app.get("/health", async (_req, res) => {
    try {
        await db.execute(sql`SELECT 1`);
        return res.status(200).json({ status: "ok", db: "connected" });
    } catch {
        return res.status(503).json({ status: "error", db: "disconnected" });
    }
});

// Route Imports
import userRouter from "./routes/auth.route";
import schoolRouter from "./routes/institute.route";
import adminRouter from "./routes/admin.routes";
import enrollRouter from "./routes/addmission.routes";
import financeRouter from "./routes/finance.routes";
import studentRouter from "./routes/student.routes";
import permissionRouter from "./routes/permission.routes";
import rolesRouter from "./routes/roles.routes";
import teacherRouter from "./routes/teacher.routes";
import saasRouter from "./routes/saas.routes";
import academicsRouter from "./routes/academics.routes";
import attendanceRouter from "./routes/attendance.routes";
import examsRouter from "./routes/exams.routes";
import marksRouter from "./routes/marks.routes";
import reportCardsRouter from "./routes/reportCards.routes";
import payrollRouter from "./routes/payroll.routes";
import noticesRouter from "./routes/notices.routes";
import homeworkRouter from "./routes/homework.routes";
import certificatesRouter from "./routes/certificates.routes";
import libraryRouter from "./routes/library.routes";
import transportRouter from "./routes/transport.routes";
import visitorsRouter from "./routes/visitors.routes";
import messagesRouter from "./routes/messages.routes";
import reportsRouter from "./routes/reports.routes";

// Routes
app.use("/api/v1/auth/login", authRateLimiter);
app.use("/api/v1/auth/forgotPassword", authRateLimiter);
app.use("/api/v1/auth/resetPassword", authRateLimiter);
app.use("/api/v1/auth/signup", authRateLimiter);
app.use("/api/v1/auth", userRouter);
app.use("/api/v1/institute", schoolRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/addmission", enrollRouter);
app.use("/api/v1/admissions", enrollRouter); // Clean alias alongside legacy typo path
app.use("/api/v1/finance", financeRouter);
app.use("/api/v1/student", studentRouter);
app.use("/api/v1/permission", permissionRouter);
app.use("/api/v1/roles", rolesRouter);
app.use("/api/v1/teacher", teacherRouter);
app.use("/api/v1/saas", saasRouter);
app.use("/api/v1/academics", academicsRouter);
app.use("/api/v1/attendance", attendanceRouter);
app.use("/api/v1/exams", examsRouter);
app.use("/api/v1/marks", marksRouter);
app.use("/api/v1/report-cards", reportCardsRouter);
app.use("/api/v1/payroll", payrollRouter);
app.use("/api/v1/notices", noticesRouter);
app.use("/api/v1/homework", homeworkRouter);
app.use("/api/v1/certificates", certificatesRouter);
app.use("/api/v1/library", libraryRouter);
app.use("/api/v1/transport", transportRouter);
app.use("/api/v1/visitors", visitorsRouter);
app.use("/api/v1/messages", messagesRouter);
app.use("/api/v1/reports", reportsRouter);

// 404 & Global Error Handler
app.use(notFoundHandler);
app.use(errorHandler);

app.listen(PORT, async () => {
    console.log(`Server running on http://localhost:${PORT}`);
    const dbReady = await verifyDatabaseConnection();
    if (dbReady) {
        startSubscriptionExpiryJob();
    } else {
        console.warn("Skipping subscription expiry cron start until PostgreSQL is reachable.");
    }
});
