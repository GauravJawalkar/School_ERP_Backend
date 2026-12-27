import { db } from "../db";
import type { PromoteStudentParams } from "../interface";
import { studentsTable, studentEnrollmentTable, sectionsTable, classesTable } from "../models";
import { eq, and } from "drizzle-orm";
import { ApiError } from "../utils/ApiError";

export type PromotionType = "PROMOTED" | "DETAINED" | "REPEATED";

interface ExtendedPromoteParams extends PromoteStudentParams {
    instituteId?: number;
    isSuperAdmin?: boolean;
}

export const promoteSingleStudent = async ({
    studentId,
    targetAcademicYearId,
    targetClassId,
    targetSectionId,
    promotionType = "PROMOTED",
    instituteId,
    isSuperAdmin = false
}: ExtendedPromoteParams) => {
    return await db.transaction(async (tx) => {
        // 1. Get student's current state
        const [student] = await tx
            .select()
            .from(studentsTable)
            .where(eq(studentsTable.id, studentId))
            .limit(1);

        if (!student) {
            throw new ApiError(404, `Student ${studentId} not found`);
        }

        if (!isSuperAdmin && instituteId && student.instituteId !== instituteId) {
            throw new ApiError(403, "Access denied. Student belongs to another institute.");
        }

        if (student.status !== "ACTIVE") {
            throw new ApiError(400, `Student ${studentId} is not active (status: ${student.status})`);
        }

        // 2. Get current active enrollment
        const [currentEnrollment] = await tx
            .select()
            .from(studentEnrollmentTable)
            .where(
                and(
                    eq(studentEnrollmentTable.studentId, studentId),
                    eq(studentEnrollmentTable.status, "ACTIVE")
                )
            )
            .limit(1);

        if (!currentEnrollment) {
            throw new ApiError(400, `No active enrollment found for student ${studentId}`);
        }

        // 3. Validate target class & tenant ownership
        const [targetClass] = await tx
            .select()
            .from(classesTable)
            .where(eq(classesTable.id, targetClassId))
            .limit(1);

        if (!targetClass) {
            throw new ApiError(404, `Target class ${targetClassId} not found`);
        }

        if (targetClass.instituteId !== student.instituteId) {
            throw new ApiError(403, "Target class belongs to a different institute");
        }

        if (targetClass.academicYearId !== targetAcademicYearId) {
            throw new ApiError(400, "Target class does not belong to target academic year");
        }

        if (
            currentEnrollment.academicYearId === targetAcademicYearId &&
            currentEnrollment.classId === targetClassId &&
            promotionType === "PROMOTED"
        ) {
            throw new ApiError(400, "Student is already enrolled in the target class for this academic year");
        }

        // 4. Determine target section
        let finalSectionId: number | null = targetSectionId ?? null;

        if (!finalSectionId) {
            const [firstSection] = await tx
                .select({ id: sectionsTable.id })
                .from(sectionsTable)
                .where(eq(sectionsTable.classId, targetClassId))
                .limit(1);

            finalSectionId = firstSection?.id ?? null;
        }

        if (finalSectionId) {
            const [section] = await tx
                .select()
                .from(sectionsTable)
                .where(eq(sectionsTable.id, finalSectionId))
                .limit(1);

            if (!section || section.classId !== targetClassId) {
                throw new ApiError(400, "Section does not belong to target class");
            }
        }

        // 5. Close current enrollment
        const exitReasonMap: Record<PromotionType, string> = {
            PROMOTED: `Promoted to ${targetClass.className}`,
            DETAINED: `Detained in ${targetClass.className}`,
            REPEATED: `Repeated ${targetClass.className}`
        };

        const todayStr = new Date().toISOString().split("T")[0]!;

        await tx
            .update(studentEnrollmentTable)
            .set({
                status: "COMPLETED",
                exitDate: todayStr,
                exitReason: exitReasonMap[promotionType],
                updatedAt: new Date()
            })
            .where(eq(studentEnrollmentTable.id, currentEnrollment.id));

        // 6. Create new active enrollment
        const [newEnrollment] = await tx
            .insert(studentEnrollmentTable)
            .values({
                studentId,
                classId: targetClassId,
                sectionId: finalSectionId,
                academicYearId: targetAcademicYearId,
                enrollmentDate: todayStr,
                status: "ACTIVE"
            })
            .returning();

        // 7. Update student record
        await tx
            .update(studentsTable)
            .set({
                currentClassId: targetClassId,
                currentSectionId: finalSectionId,
                rollNo: null
            })
            .where(eq(studentsTable.id, studentId));

        return {
            success: true,
            studentId,
            studentName: `${student.firstName} ${student.lastName}`,
            oldEnrollmentId: currentEnrollment.id,
            newEnrollmentId: newEnrollment?.id,
            fromClassId: currentEnrollment.classId,
            toClassId: targetClassId,
            toSectionId: finalSectionId,
            promotionType
        };
    });
};
