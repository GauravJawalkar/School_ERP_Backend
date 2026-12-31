import type { Request, Response } from "express";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
    academicYearsTable,
    certificateTemplatesTable,
    classesTable,
    instituteProfileTable,
    issuedCertificatesTable,
    parentsTable,
    sectionsTable,
    studentsTable
} from "../models";
import { getLoggedInUserDetails } from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import {
    buildPaginationMeta,
    buildSafeIlikePattern,
    parsePaginationParams
} from "../helpers/pagination.helper";

const DEFAULT_TEMPLATES = [
    {
        id: -1,
        name: "Bonafide Certificate (Default)",
        certificateType: "BONAFIDE" as const,
        title: "BONAFIDE CERTIFICATE",
        bodyTemplate:
            "This is to certify that {{studentName}}, son/daughter of {{fatherName}}, Admission No. {{admissionNo}}, is a bonafide student of {{schoolName}}, currently studying in Class {{className}}{{sectionText}} during the academic year {{academicYear}}. According to school records, his/her date of birth is {{dob}}. This certificate is issued for {{purpose}}.",
        isActive: true,
        isDefault: true
    },
    {
        id: -2,
        name: "Character Certificate (Default)",
        certificateType: "CHARACTER" as const,
        title: "CHARACTER CERTIFICATE",
        bodyTemplate:
            "This is to certify that {{studentName}}, son/daughter of {{fatherName}}, Admission No. {{admissionNo}}, was a regular student of Class {{className}}{{sectionText}} at {{schoolName}} during the academic session {{academicYear}}. During this period, he/she bore a good moral character and conducted himself/herself satisfactorily.",
        isActive: true,
        isDefault: true
    },
    {
        id: -3,
        name: "Transfer Certificate (Default)",
        certificateType: "TRANSFER" as const,
        title: "TRANSFER CERTIFICATE",
        bodyTemplate:
            "This is to certify that {{studentName}}, son/daughter of {{fatherName}}, Admission No. {{admissionNo}}, Date of Birth {{dob}}, studied in Class {{className}}{{sectionText}} at {{schoolName}} during the academic year {{academicYear}}. All school dues have been cleared. This Transfer Certificate ({{certificateNo}}) is issued on {{issueDate}} for {{purpose}}.",
        isActive: true,
        isDefault: true
    }
];

function mergeTemplate(body: string, data: Record<string, string>) {
    return body.replace(/\{\{(\w+)\}\}/g, (_, key) => data[key] ?? "—");
}

function todayISO(): string {
    return new Date().toISOString().split("T")[0]!;
}

async function resolveScope(req: Request, explicitInstituteId?: number | string | null) {
    const auth = await getLoggedInUserDetails(req);
    const parsedExplicit = explicitInstituteId ? Number(explicitInstituteId) : undefined;
    const targetInstituteId =
        auth.isSuperAdmin && parsedExplicit && !isNaN(parsedExplicit)
            ? parsedExplicit
            : auth.instituteId;
    if (!targetInstituteId || isNaN(targetInstituteId)) {
        throw new ApiError(400, "Institute context is required");
    }
    return { ...auth, targetInstituteId };
}

// ============================================================
// TEMPLATES
// ============================================================

export const listCertificateTemplates = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const { targetInstituteId } = await resolveScope(req, q.instituteId);

    const custom = await db
        .select()
        .from(certificateTemplatesTable)
        .where(eq(certificateTemplatesTable.instituteId, targetInstituteId))
        .orderBy(asc(certificateTemplatesTable.name));

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched certificate templates successfully",
        data: custom.length > 0 ? custom.map((t) => ({ ...t, isDefault: false })) : DEFAULT_TEMPLATES
    });
};

export const createCertificateTemplate = async (req: Request, res: Response) => {
    const { instituteId, name, certificateType, title, bodyTemplate, isActive = true } = req.body;
    const { targetInstituteId } = await resolveScope(req, instituteId);

    const [dup] = await db
        .select({ id: certificateTemplatesTable.id })
        .from(certificateTemplatesTable)
        .where(
            and(
                eq(certificateTemplatesTable.instituteId, targetInstituteId),
                ilike(certificateTemplatesTable.name, name)
            )
        )
        .limit(1);

    if (dup) throw new ApiError(409, "A template with this name already exists");

    const [created] = await db
        .insert(certificateTemplatesTable)
        .values({
            instituteId: targetInstituteId,
            name,
            certificateType,
            title,
            bodyTemplate,
            isActive: Boolean(isActive)
        })
        .returning();

    return res.status(201).json({
        success: true,
        status: 201,
        message: "Certificate template created",
        data: created
    });
};

export const updateCertificateTemplate = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { targetInstituteId, isSuperAdmin } = await resolveScope(req);

    const [existing] = await db
        .select()
        .from(certificateTemplatesTable)
        .where(eq(certificateTemplatesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Template not found");
    if (!isSuperAdmin && existing.instituteId !== targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot edit templates from another institute");
    }

    const payload: Partial<typeof certificateTemplatesTable.$inferInsert> = {
        updatedAt: new Date()
    };
    for (const key of ["name", "certificateType", "title", "bodyTemplate", "isActive"] as const) {
        if (req.body[key] !== undefined) (payload as any)[key] = req.body[key];
    }

    const [updated] = await db
        .update(certificateTemplatesTable)
        .set(payload)
        .where(eq(certificateTemplatesTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Certificate template updated",
        data: updated
    });
};

// ============================================================
// ISSUED CERTIFICATES
// ============================================================

export const listIssuedCertificates = async (req: Request, res: Response) => {
    const q = (res.locals.validatedQuery || req.query) as Record<string, any>;
    const auth = await resolveScope(req, q.instituteId);
    const conditions = [eq(issuedCertificatesTable.instituteId, auth.targetInstituteId)];

    if (auth.roles.includes("STUDENT") && !auth.isSuperAdmin) {
        const [st] = await db
            .select({ id: studentsTable.id })
            .from(studentsTable)
            .where(eq(studentsTable.userId, auth.loggedInUserId))
            .limit(1);
        if (!st) throw new ApiError(404, "Student record not found");
        conditions.push(eq(issuedCertificatesTable.studentId, st.id));
    } else if (q.studentId) {
        conditions.push(eq(issuedCertificatesTable.studentId, Number(q.studentId)));
    }

    if (q.certificateType) {
        conditions.push(eq(issuedCertificatesTable.certificateType, q.certificateType));
    }
    if (q.status) {
        conditions.push(eq(issuedCertificatesTable.status, q.status));
    }
    const { page, limit, offset } = parsePaginationParams(q, { defaultLimit: 15, maxLimit: 100 });
    const certPattern = buildSafeIlikePattern(q.search);
    if (certPattern) {
        conditions.push(
            or(
                ilike(issuedCertificatesTable.certificateNo, certPattern),
                ilike(studentsTable.firstName, certPattern),
                ilike(studentsTable.lastName, certPattern),
                ilike(issuedCertificatesTable.title, certPattern)
            )!
        );
    }

    const whereClause = and(...conditions);

    const [[countRow], rows] = await Promise.all([
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(issuedCertificatesTable)
            .innerJoin(studentsTable, eq(issuedCertificatesTable.studentId, studentsTable.id))
            .where(whereClause),
        db
            .select({
                id: issuedCertificatesTable.id,
                certificateNo: issuedCertificatesTable.certificateNo,
                certificateType: issuedCertificatesTable.certificateType,
                title: issuedCertificatesTable.title,
                purpose: issuedCertificatesTable.purpose,
                status: issuedCertificatesTable.status,
                issuedDate: issuedCertificatesTable.issuedDate,
                revokeReason: issuedCertificatesTable.revokeReason,
                studentId: issuedCertificatesTable.studentId,
                studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
                admissionNo: studentsTable.admissionNo,
                className: classesTable.className,
                sectionName: sectionsTable.name
            })
            .from(issuedCertificatesTable)
            .innerJoin(studentsTable, eq(issuedCertificatesTable.studentId, studentsTable.id))
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .where(whereClause)
            .orderBy(desc(issuedCertificatesTable.id))
            .limit(limit)
            .offset(offset)
    ]);

    const total = Number(countRow?.count || 0);

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched issued certificates successfully",
        data: rows,
        pagination: buildPaginationMeta(total, page, limit)
    });
};

export const issueCertificate = async (req: Request, res: Response) => {
    const {
        instituteId,
        studentId,
        templateId,
        certificateType,
        title,
        customBody,
        purpose,
        remarks
    } = req.body;
    const { targetInstituteId, loggedInUserId } = await resolveScope(req, instituteId);

    const created = await db.transaction(async (tx) => {
        const [student] = await tx
            .select({
                id: studentsTable.id,
                firstName: studentsTable.firstName,
                lastName: studentsTable.lastName,
                DOB: studentsTable.DOB,
                admissionNo: studentsTable.admissionNo,
                className: classesTable.className,
                academicYearName: academicYearsTable.name,
                sectionName: sectionsTable.name,
                fatherName: parentsTable.fatherName,
                schoolName: instituteProfileTable.schoolName
            })
            .from(studentsTable)
            .innerJoin(
                instituteProfileTable,
                eq(studentsTable.instituteId, instituteProfileTable.id)
            )
            .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
            .leftJoin(academicYearsTable, eq(classesTable.academicYearId, academicYearsTable.id))
            .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
            .leftJoin(parentsTable, eq(parentsTable.studentId, studentsTable.id))
            .where(
                and(eq(studentsTable.id, studentId), eq(studentsTable.instituteId, targetInstituteId))
            )
            .limit(1);

        if (!student) throw new ApiError(404, "Student not found in this institute");

        let resolvedTitle = title || "";
        let rawBody = customBody || "";
        let validTemplateId: number | null = null;

        if (templateId && templateId > 0) {
            const [tpl] = await tx
                .select()
                .from(certificateTemplatesTable)
                .where(
                    and(
                        eq(certificateTemplatesTable.id, templateId),
                        eq(certificateTemplatesTable.instituteId, targetInstituteId)
                    )
                )
                .limit(1);
            if (!tpl) throw new ApiError(404, "Selected certificate template not found");
            validTemplateId = tpl.id;
            if (!resolvedTitle) resolvedTitle = tpl.title;
            if (!rawBody) rawBody = tpl.bodyTemplate;
        } else {
            const fallback =
                DEFAULT_TEMPLATES.find((d) => d.certificateType === certificateType) ||
                DEFAULT_TEMPLATES[0]!;
            if (!resolvedTitle) resolvedTitle = fallback.title;
            if (!rawBody) rawBody = fallback.bodyTemplate;
        }

        const year = new Date().getFullYear();
        const [lastCert] = await tx
            .select({ certificateNo: issuedCertificatesTable.certificateNo })
            .from(issuedCertificatesTable)
            .where(eq(issuedCertificatesTable.instituteId, targetInstituteId))
            .orderBy(desc(issuedCertificatesTable.id))
            .limit(1);

        let nextSeq = 1;
        if (lastCert?.certificateNo) {
            const match = lastCert.certificateNo.match(/\d+$/);
            if (match) nextSeq = parseInt(match[0], 10) + 1;
        }
        const certificateNo = `CERT-${targetInstituteId}-${year}-${String(nextSeq).padStart(4, "0")}`;
        const issueDate = todayISO();

        const renderedBody = mergeTemplate(rawBody, {
            studentName: `${student.firstName} ${student.lastName}`,
            fatherName: student.fatherName || "—",
            className: student.className || "—",
            sectionName: student.sectionName || "",
            sectionText: student.sectionName ? `, Section ${student.sectionName}` : "",
            admissionNo: student.admissionNo ? String(student.admissionNo) : "—",
            dob: student.DOB ? String(student.DOB) : "—",
            academicYear: student.academicYearName || String(year),
            schoolName: student.schoolName,
            issueDate,
            certificateNo,
            purpose: purpose || "official record"
        });

        const [row] = await tx
            .insert(issuedCertificatesTable)
            .values({
                instituteId: targetInstituteId,
                studentId,
                templateId: validTemplateId,
                certificateNo,
                certificateType,
                title: resolvedTitle,
                renderedBody,
                purpose: purpose || null,
                remarks: remarks || null,
                status: "ISSUED",
                issuedDate: issueDate,
                issuedBy: loggedInUserId || null
            })
            .returning();

        return row;
    });

    return res.status(201).json({
        success: true,
        status: 201,
        message: `Certificate ${created?.certificateNo} issued successfully`,
        data: created
    });
};

export const getIssuedCertificate = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const auth = await resolveScope(req);

    const [row] = await db
        .select({
            id: issuedCertificatesTable.id,
            instituteId: issuedCertificatesTable.instituteId,
            certificateNo: issuedCertificatesTable.certificateNo,
            certificateType: issuedCertificatesTable.certificateType,
            title: issuedCertificatesTable.title,
            renderedBody: issuedCertificatesTable.renderedBody,
            purpose: issuedCertificatesTable.purpose,
            remarks: issuedCertificatesTable.remarks,
            status: issuedCertificatesTable.status,
            issuedDate: issuedCertificatesTable.issuedDate,
            revokeReason: issuedCertificatesTable.revokeReason,
            studentId: studentsTable.id,
            studentUserId: studentsTable.userId,
            studentName: sql<string>`concat(${studentsTable.firstName}, ' ', ${studentsTable.lastName})`,
            admissionNo: studentsTable.admissionNo,
            className: classesTable.className,
            sectionName: sectionsTable.name,
            schoolName: instituteProfileTable.schoolName,
            schoolAddress: instituteProfileTable.address,
            affiliationNumber: instituteProfileTable.affiliationNumber,
            schoolLogo: instituteProfileTable.logoUrl
        })
        .from(issuedCertificatesTable)
        .innerJoin(studentsTable, eq(issuedCertificatesTable.studentId, studentsTable.id))
        .innerJoin(
            instituteProfileTable,
            eq(issuedCertificatesTable.instituteId, instituteProfileTable.id)
        )
        .leftJoin(classesTable, eq(studentsTable.currentClassId, classesTable.id))
        .leftJoin(sectionsTable, eq(studentsTable.currentSectionId, sectionsTable.id))
        .where(eq(issuedCertificatesTable.id, id))
        .limit(1);

    if (!row) throw new ApiError(404, "Certificate not found");
    if (!auth.isSuperAdmin && row.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden: Cannot view certificates from another institute");
    }
    if (auth.roles.includes("STUDENT") && !auth.isSuperAdmin && row.studentUserId !== auth.loggedInUserId) {
        throw new ApiError(403, "Forbidden: You can only view your own certificates");
    }

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Fetched certificate successfully",
        data: row
    });
};

export const revokeCertificate = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { reason } = req.body;
    const auth = await resolveScope(req, req.body.instituteId);

    const [existing] = await db
        .select()
        .from(issuedCertificatesTable)
        .where(eq(issuedCertificatesTable.id, id))
        .limit(1);

    if (!existing) throw new ApiError(404, "Certificate not found");
    if (!auth.isSuperAdmin && existing.instituteId !== auth.targetInstituteId) {
        throw new ApiError(403, "Forbidden");
    }

    const [updated] = await db
        .update(issuedCertificatesTable)
        .set({ status: "REVOKED", revokedAt: new Date(), revokeReason: reason })
        .where(eq(issuedCertificatesTable.id, id))
        .returning();

    return res.status(200).json({
        success: true,
        status: 200,
        message: "Certificate revoked",
        data: updated
    });
};
