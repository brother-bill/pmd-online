/**
 * The receipts one delivery leaves on the item rows it lands in
 * (`tutorialSkipReceipts` on `pmdBag` and `pmdStorage`, the field the tutorial
 * skip brought in). Each is written in the same document write as the copies it
 * speaks for, so a delivery that stopped part way can be read back exactly.
 *
 * A delivery can land in two places (doc 104 §7), so a receipt says how many
 * copies are here:
 *
 * - `<receipt>`: all of them. What every receipt was before deliveries split,
 *   and still is for one that lands whole.
 * - `<receipt>#<n>`: `n` of them. A later pass that adds more replaces it, so a
 *   row holds one per delivery.
 *
 * The count is in the key because the schema's values are booleans, and a new
 * field would be a migration for a note that lives for one delivery.
 */
export type ReceiptBook = Readonly<Record<string, boolean>> | undefined;

/** The count of a part receipt's key, or null when the key is not one of this delivery's. */
function partOf(key: string, receipt: string): number | null {
    if (!key.startsWith(`${receipt}#`)) return null;
    const count = Number(key.slice(receipt.length + 1));
    return Number.isInteger(count) && count > 0 ? count : null;
}

/** How many of a delivery's `total` copies this row already holds. */
export function copiesReceived(book: ReceiptBook, receipt: string, total: number): number {
    if (book?.[receipt]) return total;
    return Object.keys(book ?? {}).reduce((sum, key) => sum + (partOf(key, receipt) ?? 0), 0);
}

/** The row's receipts with `copies` of this delivery's `total` on them. */
export function withCopiesReceived(
    book: ReceiptBook,
    receipt: string,
    copies: number,
    total: number,
): Record<string, boolean> {
    return { ...withoutReceipt(book, receipt), [copies >= total ? receipt : `${receipt}#${copies}`]: true };
}

/** Does this row carry any receipt of the delivery? */
export function hasReceipt(book: ReceiptBook, receipt: string): boolean {
    return Object.keys(book ?? {}).some(key => key === receipt || partOf(key, receipt) !== null);
}

/** The row's receipts without this delivery's. */
export function withoutReceipt(book: ReceiptBook, receipt: string): Record<string, boolean> {
    return Object.fromEntries(
        Object.entries(book ?? {}).filter(([key]) => key !== receipt && partOf(key, receipt) === null),
    );
}
