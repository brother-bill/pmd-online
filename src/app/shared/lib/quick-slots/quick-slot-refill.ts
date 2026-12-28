import { isEggItem } from '../../config/item-registry';
import { bagSlotDepth, type SlotRow } from '../items/item-stacking';
import { bagRoomFor } from '../items/storage-quantity';
import type { StorageRow } from '../items/storage-pools';
import type { QuickSlotAssignment } from './quick-slots';

/** What one press of "Refill quick slots" moves, and what it leaves short. */
export interface QuickSlotRefill {
    /** Quick slots that hold an item. None: there is nothing to refill for. */
    readonly slotted: number;
    /** Copies that go from storage to the bag, in quick-slot order. */
    readonly filled: readonly { readonly itemId: string; readonly qty: number }[];
    /** Items still under a stack because storage has no more of them. */
    readonly noStorage: readonly string[];
    /** Items still under a stack because the bag has no free slot. */
    readonly noRoom: readonly string[];
}

/**
 * Plan Kangaskhan's refill (owner 2026-12-27): for each quick slot in order,
 * the copies that bring the bag up to one stack of that item (`bagSlotDepth`,
 * one copy for an item that does not stack).
 *
 * - That is what a new run sets out with (`setOutExtras`), and it is counted
 *   the same way: loose copies in the bag count, stuck ones do not.
 * - Waiting (locked) copies count as storage's, since the counter lets the
 *   player withdraw them too.
 * - Only the slot's own item counts. A Reviser Seed never stands in for a
 *   Reviver Seed.
 * - An earlier slot takes the bag's free slots first, and a bag over its
 *   slots takes nothing, as for any withdrawal (`bagRoomFor`).
 * - The Egg is skipped: it has a tab and a move of its own.
 */
export function planQuickSlotRefill(
    slots: QuickSlotAssignment,
    bag: readonly SlotRow[],
    stored: readonly StorageRow[],
    bagCap: number,
): QuickSlotRefill {
    const items = slots.filter((itemId): itemId is string => itemId !== null && !isEggItem(itemId));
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
    return { slotted: items.length, filled, noStorage, noRoom };
}
