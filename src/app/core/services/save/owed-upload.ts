import { hashString } from '@singularity/pmd-contracts';
import type { PmdPendingGrant } from '../database/database.service';

/**
 * Items with no room at home, in a copy of the save that leaves this device
 * (the cloud's, a kept one, a save file). Here they are on the grant ledger,
 * which no copy carries. So the copy counts them in storage's locked bin, the
 * withdraw-only copies a collapse also leaves, and says so with one story flag
 * an item. The device's own rows are never changed.
 *
 * The flag is the proof: a save that has it grew from one that counted the
 * item, whoever stored it last and whether this device heard the answer or
 * not. A restore of it here settles the ledger's row
 * (`PendingGrantStore.settleCounted`). A save without the flag never heard of
 * the item, and the row stays owed.
 */

const OWED_PREFIX = 'owed.';

/**
 * How many flags of earlier items a copy carries on. They are for a device
 * that has not looked at the cloud since it uploaded, so a full bag's worth
 * (56) and a little more, the newest first. What the copy counts itself is
 * never left out.
 */
export const OWED_FLAGS_KEPT = 64;

/** One owed item as a copy counts it: `qty` is what has not landed, none when a closed tab only left the row open. */
export type OwedCopies = Pick<PmdPendingGrant, 'id' | 'itemId' | 'qty' | 'createdAt'>;

/**
 * The flag of one ledger row. By its id and when it was owed, never its
 * quantity: part of it can land later, and the row is the same debt.
 * At most 21 characters.
 */
export function owedFlag({ id, createdAt }: Pick<PmdPendingGrant, 'id' | 'createdAt'>): string {
    const at = Math.max(0, Date.parse(createdAt) || 0).toString(36).padStart(8, '0');
    return `${OWED_PREFIX}${at}.${hashString(`${id}@${createdAt}`).toString(36)}`;
}

interface StorageCopy {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

/** Storage and the story flags of a copy that counts `owed`. */
export function withOwedCounted<T extends StorageCopy>(
    storage: readonly T[],
    flags: Readonly<Record<string, boolean>>,
    owed: readonly OwedCopies[],
): { storage: (T | StorageCopy)[]; storyFlags: Record<string, boolean> } {
    const copies = new Map<string, number>();
    for (const { itemId, qty } of owed) if (qty > 0) copies.set(itemId, (copies.get(itemId) ?? 0) + qty);
    const rows: (T | StorageCopy)[] = storage.map(row => {
        const more = copies.get(row.itemId);
        copies.delete(row.itemId);
        return more ? { ...row, lockedQty: (row.lockedQty ?? 0) + more } : row;
    });
    if (copies.size > 0) {
        for (const [itemId, lockedQty] of copies) rows.push({ itemId, qty: 0, lockedQty });
        // In the collection's own order, so a device that restores it builds the same list
        rows.sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
    }
    const earlier = Object.keys(flags).filter(flag => flag.startsWith(OWED_PREFIX)).sort().reverse();
    const storyFlags = { ...flags };
    for (const flag of earlier.slice(OWED_FLAGS_KEPT)) delete storyFlags[flag];
    for (const row of owed) storyFlags[owedFlag(row)] = true;
    return { storage: rows, storyFlags };
}
