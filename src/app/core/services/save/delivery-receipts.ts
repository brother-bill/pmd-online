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

/**
 * The receipt of an owed grant's delivery. It names the row's present debt
 * (`qty`), so once the row says less is owed, a receipt a dead tab left behind
 * speaks for nothing.
 */
export function grantReceipt({ id, createdAt, qty }: { id: string; createdAt: string; qty: number }): string {
    return `grant:${id}:${createdAt}:${qty}`;
}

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

/**
 * The mark a move out of a full town bag leaves on the bag row it took copies out of
 * (doc 104 §7), in the write that took them: `<receipt>#<n>`, the same key the
 * storage row gets with those copies. While the bag row has one, `n` copies
 * are in neither place unless the storage row has it too.
 */
const LEFT_BAG = 'bag-limit:';

/** A fresh receipt for one such move. */
export function leftBagReceipt(id: string): string {
    return `${LEFT_BAG}${id}`;
}

/** The moves this row still has a mark of. */
export function leftBagMoves(book: ReceiptBook): MarkedMove[] {
    return movesMarked(book, LEFT_BAG);
}

/**
 * The same mark the other way round, for "Refill quick slots" and "Refill starred items": on the STORAGE
 * row the copies left, and on the bag row with them.
 */
const REFILL = 'quick-refill:';

/** A fresh receipt for one refill. */
export function refillReceipt(id: string): string {
    return `${REFILL}${id}`;
}

/** The refills this row still has a mark of. */
export function refillMoves(book: ReceiptBook): MarkedMove[] {
    return movesMarked(book, REFILL);
}

/**
 * The mark a permanent boost brought down to its limit leaves on the storage
 * row its items went to: whose boost, and what it stood at. The copies are in
 * the write that adds it, so a boost that a closed tab left up is brought down
 * later without its items coming twice. It stays until the player is told.
 */
const BOOST_RETURN = 'boost-return:';

export function boostReturnReceipt(rosterId: string, stat: string, from: number): string {
    return `${BOOST_RETURN}${rosterId}:${stat}:${from}`;
}

/** A boost's return this row has a mark of. */
export interface MarkedBoostReturn extends MarkedMove {
    rosterId: string;
    stat: string;
    from: number;
}

/** The boost returns this row still has a mark of. */
export function boostReturnsMarked(book: ReceiptBook): MarkedBoostReturn[] {
    return movesMarked(book, BOOST_RETURN).map(mark => {
        const [from, stat, ...id] = mark.receipt.slice(BOOST_RETURN.length).split(':').reverse();
        return { ...mark, rosterId: id.reverse().join(':'), stat, from: Number(from) };
    });
}

/** One move's mark on a row, and the copies it counts. */
interface MarkedMove {
    receipt: string;
    copies: number;
}

function movesMarked(book: ReceiptBook, prefix: string): MarkedMove[] {
    return Object.keys(book ?? {}).flatMap(key => {
        if (!key.startsWith(prefix)) return [];
        const receipt = key.slice(0, key.lastIndexOf('#'));
        const copies = partOf(key, receipt);
        return copies === null ? [] : [{ receipt, copies }];
    });
}
