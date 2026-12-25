import type { RestockItem } from '../../../core/services/save/pit-restock';
import { addStacked, type ItemStack } from '../../../shared/lib/items/item-stacking';

/** The run bag after a restock, and what of the picks went into it. */
export interface PackedRestock {
    readonly stacks: ItemStack[];
    readonly items: RestockItem[];
}

/**
 * Lay picked items into the run bag (doc 104 §6), in the order picked: of each
 * as many as were asked for, as `stored` holds, as the item's limit admits and
 * as the slots have room for. The rest is simply not taken.
 */
export function packRestock(
    bag: readonly ItemStack[],
    slotCap: number,
    stored: readonly RestockItem[],
    picks: readonly RestockItem[],
): PackedRestock {
    const wanted = new Map<string, number>();
    for (const { itemId, qty } of picks) {
        if (qty >= 1) wanted.set(itemId, (wanted.get(itemId) ?? 0) + Math.floor(qty));
    }
    let stacks = bag.map(stack => ({ ...stack }));
    const items: RestockItem[] = [];
    for (const [itemId, qty] of wanted) {
        const held = stored.find(row => row.itemId === itemId)?.qty ?? 0;
        const landed = addStacked(stacks, itemId, Math.min(qty, held), slotCap);
        stacks = landed.stacks;
        if (landed.added > 0) items.push({ itemId, qty: landed.added });
    }
    return { stacks, items };
}
