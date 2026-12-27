import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { invoicesTable, transactionsTable } from "../models";

export const DEFAULT_LATE_FINE_PER_DAY = 50; // ₹50 / day default

export function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateLateFine({
    dueDate,
    lateFeeStartDate,
    finePerDay,
    maxFine,
    asOfDate = new Date()
}: {
    dueDate?: string | Date | null;
    lateFeeStartDate?: string | Date | null;
    finePerDay?: string | number | null;
    maxFine?: string | number | null;
    asOfDate?: Date;
}): { overdueDays: number; suggestedFine: number; ratePerDay: number } {
    const referenceRaw = lateFeeStartDate || dueDate;
    if (!referenceRaw) {
        return { overdueDays: 0, suggestedFine: 0, ratePerDay: DEFAULT_LATE_FINE_PER_DAY };
    }

    const refDate = new Date(referenceRaw);
    if (isNaN(refDate.getTime())) {
        return { overdueDays: 0, suggestedFine: 0, ratePerDay: DEFAULT_LATE_FINE_PER_DAY };
    }

    const startOfRef = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    const startOfNow = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate());
    const diffMs = startOfNow.getTime() - startOfRef.getTime();
    const overdueDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

    const parsedRate =
        finePerDay !== null && finePerDay !== undefined && finePerDay !== ""
            ? Number(finePerDay)
            : DEFAULT_LATE_FINE_PER_DAY;
    const ratePerDay = !isNaN(parsedRate) && parsedRate >= 0 ? parsedRate : DEFAULT_LATE_FINE_PER_DAY;

    let fine = roundMoney(overdueDays * ratePerDay);

    if (maxFine !== null && maxFine !== undefined && maxFine !== "") {
        const cap = Number(maxFine);
        if (!isNaN(cap) && cap >= 0 && fine > cap) {
            fine = roundMoney(cap);
        }
    }

    return { overdueDays, suggestedFine: fine, ratePerDay };
}

type DbClient = Pick<typeof db, "select">;

// Tenant-safe unique invoice number: INV-{instituteId}-{year}-{seq}
export const generateInvoiceNumber = async (
    instituteId: number,
    client: DbClient = db
): Promise<string> => {
    const year = new Date().getFullYear();
    const prefix = `INV-${instituteId}-${year}`;

    const [lastInvoice] = await client
        .select({ invoiceNo: invoicesTable.invoiceNo })
        .from(invoicesTable)
        .where(eq(invoicesTable.instituteId, instituteId))
        .orderBy(sql`${invoicesTable.id} DESC`)
        .limit(1);

    let nextNumber = 1;
    if (lastInvoice?.invoiceNo) {
        const match = lastInvoice.invoiceNo.match(/\d+$/);
        if (match) {
            nextNumber = parseInt(match[0], 10) + 1;
        }
    }

    return `${prefix}-${String(nextNumber).padStart(4, "0")}`;
};

// Tenant-safe unique receipt number: RCP-{instituteId}-{year}-{seq}
export const generateReceiptNumber = async (
    instituteId: number,
    client: DbClient = db
): Promise<string> => {
    const year = new Date().getFullYear();
    const prefix = `RCP-${instituteId}-${year}`;

    const [lastTx] = await client
        .select({ receiptNo: transactionsTable.receiptNo })
        .from(transactionsTable)
        .innerJoin(invoicesTable, eq(transactionsTable.invoiceId, invoicesTable.id))
        .where(eq(invoicesTable.instituteId, instituteId))
        .orderBy(sql`${transactionsTable.id} DESC`)
        .limit(1);

    let nextNumber = 1;
    if (lastTx?.receiptNo) {
        const match = lastTx.receiptNo.match(/\d+$/);
        if (match) {
            nextNumber = parseInt(match[0], 10) + 1;
        }
    }

    return `${prefix}-${String(nextNumber).padStart(4, "0")}`;
};
