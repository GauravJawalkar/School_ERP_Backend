export interface GradeBand {
    grade: string;
    minPercentage: number;
    maxPercentage: number;
    gradePoint: number;
    remarks: string;
    isPass: boolean;
}

export const DEFAULT_GRADING_SCALE: GradeBand[] = [
    { grade: "A1", minPercentage: 91, maxPercentage: 100, gradePoint: 10, remarks: "Outstanding", isPass: true },
    { grade: "A2", minPercentage: 81, maxPercentage: 90.99, gradePoint: 9, remarks: "Excellent", isPass: true },
    { grade: "B1", minPercentage: 71, maxPercentage: 80.99, gradePoint: 8, remarks: "Very Good", isPass: true },
    { grade: "B2", minPercentage: 61, maxPercentage: 70.99, gradePoint: 7, remarks: "Good", isPass: true },
    { grade: "C1", minPercentage: 51, maxPercentage: 60.99, gradePoint: 6, remarks: "Above Average", isPass: true },
    { grade: "C2", minPercentage: 41, maxPercentage: 50.99, gradePoint: 5, remarks: "Average", isPass: true },
    { grade: "D", minPercentage: 33, maxPercentage: 40.99, gradePoint: 4, remarks: "Pass", isPass: true },
    { grade: "E", minPercentage: 0, maxPercentage: 32.99, gradePoint: 0, remarks: "Needs Improvement", isPass: false }
];

export function round2(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function resolveGrade(
    percentage: number,
    scales: GradeBand[]
): { grade: string; gradePoint: number; remarks: string; isPass: boolean } {
    const activeScales = scales.length > 0 ? scales : DEFAULT_GRADING_SCALE;
    const clamped = Math.max(0, Math.min(100, round2(percentage)));

    const matched = activeScales.find(
        (band) => clamped >= band.minPercentage && clamped <= band.maxPercentage
    );

    if (matched) {
        return {
            grade: matched.grade,
            gradePoint: matched.gradePoint,
            remarks: matched.remarks,
            isPass: matched.isPass
        };
    }

    // Fallback to nearest band by minPercentage descending
    const sorted = [...activeScales].sort((a, b) => b.minPercentage - a.minPercentage);
    const fallback = sorted.find((b) => clamped >= b.minPercentage) || sorted[sorted.length - 1]!;
    return {
        grade: fallback.grade,
        gradePoint: fallback.gradePoint,
        remarks: fallback.remarks,
        isPass: fallback.isPass
    };
}

export interface SubjectResultInput {
    maxMarks: number;
    passingMarks: number;
    marksObtained: number | null;
    entryStatus: "PRESENT" | "ABSENT" | "EXEMPT";
}

export function calculateStudentResult(
    subjects: SubjectResultInput[],
    scales: GradeBand[]
) {
    let totalObtained = 0;
    let totalMax = 0;
    let failedCount = 0;
    let absentCount = 0;
    let gradedCount = 0;
    let gradePointSum = 0;

    for (const s of subjects) {
        if (s.entryStatus === "EXEMPT") continue;
        totalMax += s.maxMarks;

        if (s.entryStatus === "ABSENT") {
            absentCount++;
            failedCount++;
            gradedCount++;
            continue;
        }

        const obtained = s.marksObtained ?? 0;
        totalObtained += obtained;
        if (obtained < s.passingMarks) {
            failedCount++;
        }
        const pct = s.maxMarks > 0 ? (obtained / s.maxMarks) * 100 : 0;
        const g = resolveGrade(pct, scales);
        gradePointSum += g.gradePoint;
        gradedCount++;
    }

    const percentage = totalMax > 0 ? round2((totalObtained / totalMax) * 100) : 0;
    const overall = resolveGrade(percentage, scales);
    const overallGpa = gradedCount > 0 ? round2(gradePointSum / gradedCount) : 0;

    let resultStatus: "PASS" | "FAIL" | "COMPARTMENT" | "PENDING" = "PENDING";
    if (totalMax > 0) {
        if (failedCount === 0 && absentCount === 0) {
            resultStatus = "PASS";
        } else if (failedCount === 1) {
            resultStatus = "COMPARTMENT";
        } else {
            resultStatus = "FAIL";
        }
    }

    return {
        totalObtained: round2(totalObtained),
        totalMax: round2(totalMax),
        percentage,
        overallGrade: overall.grade,
        overallRemarks: overall.remarks,
        overallGpa,
        failedCount,
        absentCount,
        resultStatus
    };
}
