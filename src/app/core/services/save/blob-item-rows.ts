import type { PmdSaveBlob } from '@singularity/pmd-contracts';

/**
 * A restored blob's bag and storage with one row per item id (Sentry
 * PMD-ONLINE-8G, 2026-12-18).
 *
 * `pmdBag` and `pmdStorage` are keyed by `itemId`, but the contract's
 * `bag` and `storage` are plain arrays, so a blob can carry two rows of one
 * item (a hand-built or server-edited save: the client's own `buildSaveBlob`
 * reads them from the keyed collections and cannot). `importBlob` wipes the
 * save before it inserts, and the import is not rollback-atomic, so the
 * second `big_apple` row threw RxDB's CONFLICT with storage and progress
 * already gone, and every retry did the same.
 *
 * Duplicates are merged, never dropped: a row is "how many of this item you
 * own" (doc 30 §1.4, a multiset), so the copies of both rows are the
 * player's. Nothing is clamped either. A bag row has no per-row limit (the
 * 99-copy stacks and the slots they cost are derived from it), and storage
 * over a limit is rebalanced into its locked bin at the end of the import
 * (`normalizeStorageOverflowOwned`), as any restored snapshot is.
 *
 * Each merged row keeps the position of the item's first row. The blob is
 * returned as it was when it held no duplicate.
 */
export function withUniqueItemRows(blob: PmdSaveBlob): { blob: PmdSaveBlob; merged: string[] } {
    const bag = mergeRows(blob.bag, mergeBagRow);
    const storage = mergeRows(blob.storage ?? [], mergeStorageRow);
    const merged = [...bag.merged, ...storage.merged];
    if (merged.length === 0) return { blob, merged };
    return {
        blob: {
            ...blob,
            ...(bag.merged.length ? { bag: bag.rows } : {}),
            ...(storage.merged.length ? { storage: storage.rows } : {}),
        },
        merged,
    };
}

type BagRow = PmdSaveBlob['bag'][number];
type StorageRow = NonNullable<PmdSaveBlob['storage']>[number];

function mergeRows<T extends { readonly itemId: string }>(
    rows: readonly T[],
    merge: (into: T, row: T) => T,
): { rows: T[]; merged: string[] } {
    const byId = new Map<string, T>();
    const merged = new Set<string>();
    for (const row of rows) {
        const seen = byId.get(row.itemId);
        if (seen) merged.add(row.itemId);
        byId.set(row.itemId, seen ? merge(seen, row) : row);
    }
    return { rows: [...byId.values()], merged: [...merged] };
}

function sum(a: number | undefined, b: number | undefined): number {
    return Math.min((a ?? 0) + (b ?? 0), Number.MAX_SAFE_INTEGER);
}

function mergeBagRow(into: BagRow, row: BagRow): BagRow {
    const qty = sum(into.qty, row.qty);
    // The contract's bag row carries no sticky count today, but a row that
    // does keeps both rows' stuck copies, never more than the row holds.
    const sticky = (into as { stickyQty?: number }).stickyQty;
    const otherSticky = (row as { stickyQty?: number }).stickyQty;
    return sticky === undefined && otherSticky === undefined
        ? { ...into, qty }
        : { ...into, qty, stickyQty: Math.min(sum(sticky, otherSticky), qty) } as BagRow;
}

function mergeStorageRow(into: StorageRow, row: StorageRow): StorageRow {
    const next: StorageRow = { ...into, qty: sum(into.qty, row.qty) };
    if (into.lockedQty !== undefined || row.lockedQty !== undefined) {
        next.lockedQty = sum(into.lockedQty, row.lockedQty);
    }
    if (into.collapseReceipts || row.collapseReceipts) {
        next.collapseReceipts = { ...into.collapseReceipts, ...row.collapseReceipts };
    }
    return next;
}
