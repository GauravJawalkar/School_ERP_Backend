export function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
    return [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join(
        "\n"
    );
}
