import { isEggItem } from '../../config/item-registry';
import { bagSlotDepth, type SlotRow } from '../items/item-stacking';
import { bagRoomFor } from '../items/storage-quantity';
import type { StorageRow } from '../items/storage-pools';

/** What one press of "Refill quick slots" or "Refill starred items" moves, and what it leaves short. */
export interface BagRefill {
    /** Items to keep full: quick slots that hold one, or stars. None: there is nothing to refill for. */
    readonly wanted: number;
    /** Copies that go from storage to the bag, in the order asked. */
    readonly filled: readonly { readonly itemId: string; readonly qty: number }[];
    /** Items still under a stack because storage has no more of them. */
    readonly noStorage: readonly string[];
    /** Items still under a stack because the bag has no free slot. */
    readonly noRoom: readonly string[];
}

/**
 * Plan Kangaskhan's refill (owner 2026-12-27) of the quick slots' items, or
 * the starred ones (owner 2026-12-29): for each in order, the copies that
 * bring the bag up to one stack of that item (`bagSlotDepth`, one copy for an
 * item that does not stack). An empty quick slot is a null.
 *
 * - That is what a new run sets out with (`setOutExtras`), and it is counted
 *   the same way: loose copies in the bag count, stuck ones do not.
 * - Waiting (locked) copies count as storage's, since the counter lets the
 *   player withdraw them too.
 * - Only the item itself counts. A Reviser Seed never stands in for a
 *   Reviver Seed.
 * - An earlier item takes the bag's free slots first, and a bag over its
 *   slots takes nothing, as for any withdrawal (`bagRoomFor`).
 * - The Egg is skipped: it has a tab and a move of its own.
 */
export function planBagRefill(
    wanted: Iterable<string | null>,
    bag: readonly SlotRow[],
    stored: readonly StorageRow[],
    bagCap: number,
): BagRefill {
    const items = [...wanted].filter((itemId): itemId is string => itemId !== null && !isEggItem(itemId));
    const rows = bag.map(row => ({ ...row }));
    const filled: { itemId: string; qty: number }[] = [];
    const noStorage: string[] = [];
    const noRoom: string[] = [];
    for (const itemId of items) {
        const row = rows.find(held => held.itemId === itemId);
        const loose = row ? row.qty - (row.stickyQty ?? 0) : 0;
        const missing = bagSlotDepth(itemId) - loose;
        if (missing <= 0) continue;
        const kept = stored.find(entry => entry.itemId === itemId);
        const there = kept ? kept.qty + (kept.lockedQty ?? 0) : 0;
        const qty = Math.min(missing, there, bagRoomFor(rows, itemId, bagCap));
        if (qty > 0) {
            filled.push({ itemId, qty });
            if (row) row.qty += qty;
            else rows.push({ itemId, qty });
        }
        if (qty < missing) (qty === there ? noStorage : noRoom).push(itemId);
    }
    return { wanted: items.length, filled, noStorage, noRoom };
}
