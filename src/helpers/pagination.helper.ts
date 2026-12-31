export interface PaginationMeta {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
}

export interface ParsedPagination {
    page: number;
    limit: number;
    offset: number;
    isPaginated: boolean;
}

export const DEFAULT_PAGE_LIMIT = 15;
export const MAX_PAGE_LIMIT = 100;
export const MAX_LOOKUP_LIMIT = 500;

/**
 * Escapes SQL LIKE / ILIKE wildcards (`\`, `%`, `_`) so user search input
 * is always matched literally and cannot trigger unintended wildcard scans.
 */
export function escapeLikePattern(raw: string): string {
    return raw.replace(/[\\%_]/g, "\\$&");
}

/**
 * Normalizes a raw search query string and returns a safe `%escaped%` ILIKE pattern,
 * or `null` when empty/whitespace.
 */
export function buildSafeIlikePattern(raw: unknown): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    return `%${escapeLikePattern(trimmed)}%`;
}

/**
 * Parses `page` and `limit` query params with safe bounds.
 * Defaults to `page=1`, `limit=defaultLimit`, clamped to `[1, maxLimit]`.
 *
 * When `allowAll` is true and `query.all === "true"`, returns `isPaginated: false`
 * with a safety cap of `MAX_LOOKUP_LIMIT` so dropdown/lookup callers remain bounded.
 */
export function parsePaginationParams(
    query: Record<string, any>,
    options: {
        defaultLimit?: number;
        maxLimit?: number;
        allowAll?: boolean;
    } = {}
): ParsedPagination {
    const defaultLimit = options.defaultLimit ?? DEFAULT_PAGE_LIMIT;
    const maxLimit = options.maxLimit ?? MAX_PAGE_LIMIT;

    if (options.allowAll && String(query.all).toLowerCase() === "true") {
        return {
            page: 1,
            limit: MAX_LOOKUP_LIMIT,
            offset: 0,
            isPaginated: false
        };
    }

    const parsedPage = Number(query.page);
    const parsedLimit = Number(query.limit);

    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.floor(parsedPage) : 1;
    const limit =
        Number.isFinite(parsedLimit) && parsedLimit >= 1
            ? Math.min(maxLimit, Math.floor(parsedLimit))
            : defaultLimit;

    return {
        page,
        limit,
        offset: (page - 1) * limit,
        isPaginated: true
    };
}

export function buildPaginationMeta(
    total: number,
    page: number,
    limit: number
): PaginationMeta {
    const safeTotal = Math.max(0, Number(total) || 0);
    const safeLimit = Math.max(1, Number(limit) || DEFAULT_PAGE_LIMIT);
    return {
        total: safeTotal,
        page: Math.max(1, Number(page) || 1),
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(safeTotal / safeLimit))
    };
}
