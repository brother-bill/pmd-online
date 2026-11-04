import { getItemDef, isThrowOnlyItem, type ItemCategoryId } from '../../../config/item-registry';
import type { InventoryItem } from '../../../lib/dungeon/turn-system';

/** How many quick slots the bar has (doc 69 §3 [I]: 2x4). */
export const QUICK_SLOT_COUNT = 8;

/** One filled quick slot: which bag slot it points at, and what to do with it. */
export interface QuickSlot {
    /** Index into the bag (`store.inventory()`), which the ground menu acts on. */
    readonly bagIndex: number;
    readonly itemKey: string;
    readonly count: number;
    /** Throw-only ammunition: activating it opens the Throw page, never Use. */
    readonly throwOnly: boolean;
}

/** The categories the slots take first, in this order; the rest follow. */
const FIRST_CATEGORIES: readonly ItemCategoryId[] = ['berry', 'seed', 'orb'];

function categoryRank(category: ItemCategoryId | undefined): number {
    const at = category ? FIRST_CATEGORIES.indexOf(category) : -1;
    return at === -1 ? FIRST_CATEGORIES.length : at;
}

/**
 * The auto-filled quick slots (doc 69 §3 [I], v1: no new save data).
 *
 * The bag's own stacks, berries first, then seeds, then orbs, then
 * everything else, each group in the bag's order (a stable sort), and the
 * first eight of those. A sticky stack is left out: it can be neither used
 * nor thrown (doc 30 §1.4), so a slot for it would only ever refuse. An id
 * the registry does not know is left out too. Pinning a slot is v2.
 */
export function quickItemSlots(inventory: readonly InventoryItem[], count = QUICK_SLOT_COUNT): QuickSlot[] {
    const candidates: (QuickSlot & { rank: number })[] = [];
    inventory.forEach((stack, bagIndex) => {
        if (stack.sticky || stack.count <= 0) return;
        const def = getItemDef(stack.itemKey);
        if (!def) return;
        candidates.push({
            bagIndex,
            itemKey: stack.itemKey,
            count: stack.count,
            throwOnly: isThrowOnlyItem(def),
            rank: categoryRank(def.category),
        });
    });
    return candidates
        .sort((a, b) => a.rank - b.rank || a.bagIndex - b.bagIndex)
        .slice(0, count)
        .map(({ bagIndex, itemKey, count: stackCount, throwOnly }) => ({ bagIndex, itemKey, count: stackCount, throwOnly }));
}
