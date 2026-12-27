import type { Request, Response, NextFunction, RequestHandler } from "express";
import type { ZodTypeAny } from "zod";

export interface ValidationSchemas {
    body?: ZodTypeAny;
    params?: ZodTypeAny;
    query?: ZodTypeAny;
}

interface FieldIssue {
    field: string;
    message: string;
}

function formatIssues(source: string, issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): FieldIssue[] {
    return issues.map((issue) => {
        const pathStr = issue.path.map(String).join(".");
        return {
            field: pathStr ? `${source}.${pathStr}` : source,
            message: issue.message
        };
    });
}

export const validate = (schemas: ValidationSchemas): RequestHandler => {
    return (req: Request, res: Response, next: NextFunction) => {
        const allErrors: FieldIssue[] = [];

        if (schemas.body) {
            const parsed = schemas.body.safeParse(req.body ?? {});
            if (!parsed.success) {
                allErrors.push(...formatIssues("body", parsed.error.issues));
            } else {
                req.body = parsed.data;
            }
        }

        if (schemas.params) {
            const parsed = schemas.params.safeParse(req.params ?? {});
            if (!parsed.success) {
                allErrors.push(...formatIssues("params", parsed.error.issues));
            } else if (parsed.data && typeof parsed.data === "object") {
                try {
                    Object.assign(req.params, parsed.data);
                } catch {
                    // Express 5 read-only params getter; validated shape already confirmed
                }
            }
        }

        if (schemas.query) {
            const parsed = schemas.query.safeParse(req.query ?? {});
            if (!parsed.success) {
                allErrors.push(...formatIssues("query", parsed.error.issues));
            } else if (parsed.data && typeof parsed.data === "object") {
                // Express 5 exposes req.query as a getter; store validated data on res.locals
                res.locals.validatedQuery = parsed.data;
            }
        }

        if (allErrors.length > 0) {
            return res.status(400).json({
                success: false,
                status: 400,
                message: allErrors[0]?.message || "Validation failed",
                errors: allErrors
            });
        }

        return next();
    };
};
