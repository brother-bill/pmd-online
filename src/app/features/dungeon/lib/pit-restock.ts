import { storageAfter, storageOverfilled, type RestockItem, type RestockMoves } from '../../../core/services/save/pit-restock';
import { isEggItem } from '../../../shared/config/item-registry';
import { addStacked, slotsUsed, spendStacks, type ItemStack } from '../../../shared/lib/items/item-stacking';
import { storageRoomFor, type StorageCaps, type StoragePool } from '../../../shared/lib/items/storage-pools';

/** What Kangaskhan's dialog opens with: the run bag and its slots, and the player's storage and its limits. */
export interface PitRestockSheet {
    readonly bag: readonly ItemStack[];
    readonly slotCap: number;
    /** What of the bag she takes in (`storableItems`). */
    readonly storable: readonly RestockItem[];
    readonly stored: readonly RestockItem[];
    readonly caps: StorageCaps;
}

export const NO_MOVES: RestockMoves = { take: [], store: [] };

/**
 * What of a bag she takes in, by town storage's rules: every loose copy. Stuck
 * ones stay, and so does the Egg, which is never an item in storage. `kept` is
 * the bag as a save of the run would hold it (`dropFloorGains`): an item picked
 * up on this very floor may still be in a teammate's saved run, and banking it
 * would make two.
 */
export function storableItems(kept: readonly ItemStack[]): RestockItem[] {
    const loose = new Map<string, number>();
    for (const { itemKey, count, sticky } of kept) {
        if (!sticky && count > 0 && !isEggItem(itemKey)) loose.set(itemKey, (loose.get(itemKey) ?? 0) + count);
    }
    return [...loose].map(([itemId, qty]) => ({ itemId, qty }));
}

const countOf = (items: readonly RestockItem[], itemId: string): number => items.find(item => item.itemId === itemId)?.qty ?? 0;
const without = (moves: RestockMoves, itemId: string): RestockMoves => ({
    take: moves.take.filter(item => item.itemId !== itemId),
    store: moves.store.filter(item => item.itemId !== itemId),
});

/** The bag and storage once `moves` are done, and what of them does not fit. */
export interface LaidRestock {
    readonly stacks: ItemStack[];
    /** Slots what is taken needs past the bag's. What is stored frees its slots first. */
    readonly slotsOver: number;
    /** The storage limits what is stored would go past. What is taken makes room first. */
    readonly full: readonly StoragePool[];
}

/**
 * Lay `moves` out (doc 104 §6). A full stack opens another, and it is
 * `item-stacking.ts` that says how deep one is. A bag that has more stacks than
 * slots already may still be lightened, so only taking counts as over.
 */
export function layRestock({ bag, slotCap, stored, caps }: PitRestockSheet, moves: RestockMoves): LaidRestock {
    let stacks = bag.map(stack => ({ ...stack }));
    for (const { itemId, qty } of moves.store) stacks = spendStacks(stacks, itemId, qty).stacks;
    for (const { itemId, qty } of moves.take) stacks = addStacked(stacks, itemId, qty, Infinity).stacks;
    return {
        stacks,
        slotsOver: moves.take.length > 0 ? Math.max(0, slotsUsed(stacks) - slotCap) : 0,
        full: storageOverfilled(stored, caps, moves),
    };
}

/** Can all of `moves` be done at once: there to move, each item one way, and with room both ways? */
export function restockFits(sheet: PitRestockSheet, moves: RestockMoves): boolean {
    const there = (items: readonly RestockItem[], held: readonly RestockItem[]) =>
        items.every(({ itemId, qty }) => qty >= 1 && countOf(held, itemId) >= qty);
    if (!there(moves.take, sheet.stored) || !there(moves.store, sheet.storable)) return false;
    if (moves.take.some(({ itemId }) => countOf(moves.store, itemId) > 0)) return false;
    const { slotsOver, full } = layRestock(sheet, moves);
    return slotsOver === 0 && full.length === 0;
}

/** The most of `itemId` the bag takes beside the other moves: what storage has, and the slots left. */
export function takeRoom(sheet: PitRestockSheet, moves: RestockMoves, itemId: string): number {
    const { stacks } = layRestock(sheet, without(moves, itemId));
    return addStacked(stacks, itemId, countOf(sheet.stored, itemId), sheet.slotCap).added;
}

/** The most of `itemId` storage takes beside the other moves: the loose copies, and its limit. */
export function storeRoom(sheet: PitRestockSheet, moves: RestockMoves, itemId: string): number {
    const rows = storageAfter(sheet.stored, without(moves, itemId));
    return Math.min(countOf(sheet.storable, itemId), storageRoomFor(rows, itemId, sheet.caps));
}
