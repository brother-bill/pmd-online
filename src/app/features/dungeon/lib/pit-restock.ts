import type { RestockItem } from '../../../core/services/save/pit-restock';
import { addStacked, type ItemStack } from '../../../shared/lib/items/item-stacking';

/** The run bag after a restock, and what of the picks went into it. */
export interface PackedRestock {
    readonly stacks: ItemStack[];
    readonly items: RestockItem[];
}

/**
 * Lay picked items into the run bag (doc 104 §6), in the order picked: of each
 * as many as were asked for, as `stored` holds and as the slots have room for.
 * The rest is simply not taken.
 *
 * A limit is a stack's, not the bag's (owner 2026-12-25): a full stack opens
 * another while a slot is free. How deep a stack is and what it costs is
 * `item-stacking.ts`'s to say (`bagSlotDepth`, `slotsForQty`); `pastLimit`
 * says only that no count for the whole bag stops a copy here.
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
        const landed = addStacked(stacks, itemId, Math.min(qty, held), slotCap, { pastLimit: true });
        stacks = landed.stacks;
        if (landed.added > 0) items.push({ itemId, qty: landed.added });
    }
    return { stacks, items };
}

/** What Kangaskhan's dialog opens with: the run bag, its slots and what storage holds. */
export interface PitRestockSheet {
    readonly bag: readonly ItemStack[];
    readonly slotCap: number;
    readonly stored: readonly RestockItem[];
}

/** The most of `itemId` that fits beside the other `picks`: what storage has and the slots left. */
export function restockRoom({ bag, slotCap, stored }: PitRestockSheet, picks: readonly RestockItem[], itemId: string): number {
    const others = packRestock(bag, slotCap, stored, picks.filter(pick => pick.itemId !== itemId));
    return packRestock(others.stacks, slotCap, stored, [{ itemId, qty: Infinity }]).items[0]?.qty ?? 0;
}
