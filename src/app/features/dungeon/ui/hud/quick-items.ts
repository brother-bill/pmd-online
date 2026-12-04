import { getItemDef, isThrowOnlyItem, type ItemCategoryId } from '../../../../shared/config/item-registry';
import type { InventoryItem } from '../../lib/turn-system';

/** How many quick slots the bar shows at once, one page (doc 69 §3 [I]: 2x4). */
export const QUICK_SLOT_COUNT = 8;

/** Slots in one row of the bar's grid: ArrowUp / ArrowDown move by this many. */
export const QUICK_SLOT_COLUMNS = 4;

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
 * first `count` of those (every one by default: the bar pages through them,
 * `quickItemPage`). A sticky stack is left out: it can be neither used
 * nor thrown (doc 30 §1.4), so a slot for it would only ever refuse. An id
 * the registry does not know is left out too. Pinning a slot is v2.
 */
export function quickItemSlots(inventory: readonly InventoryItem[], count = Number.POSITIVE_INFINITY): QuickSlot[] {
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

/** How many pages `total` slots fill, `perPage` to a page; never fewer than one. */
export function quickPageCount(total: number, perPage = QUICK_SLOT_COUNT): number {
    return Math.max(1, Math.ceil(total / perPage));
}

/**
 * Page `page` (0-based, clamped into range) of `slots`: exactly `perPage`
 * cells, a slot or null for an empty one after the last stack. Pages snap,
 * so cell `i` is always what Shift + `i + 1` presses.
 */
export function quickItemPage(slots: readonly QuickSlot[], page: number, perPage = QUICK_SLOT_COUNT): (QuickSlot | null)[] {
    const at = clampPage(page, quickPageCount(slots.length, perPage));
    return Array.from({ length: perPage }, (_, i) => slots[at * perPage + i] ?? null);
}

/** `page` held to 0..count-1 (a bag that shrank pulls the bar back). */
export function clampPage(page: number, count: number): number {
    return Math.min(Math.max(0, Math.trunc(page)), Math.max(0, count - 1));
}

/** Where a key inside the strip goes: a page and a cell on it (both 0-based). */
export interface QuickStripMove {
    readonly page: number;
    readonly slot: number;
}

/**
 * The strip's keys that the roving toolbar does not already answer the
 * right way (doc 86 §3): an arrow off either end of a page continues on the
 * next or previous one, Home and End reach the first and last item of the
 * WHOLE strip, and Up / Down move a row of the grid. Off the very ends the
 * arrows wrap round the strip, as the toolbar wraps round one page.
 *
 * `filled` is how many cells of each page hold a slot (`counts[page]`);
 * `forward` / `backward` are the arrow keys after RTL. Returns null where
 * the toolbar's own move is already right (inside a page, or one page in
 * all), `'stay'` for a key that is ours but goes nowhere (Up on the top
 * row), or the cell to land on.
 */
export function quickStripMove(
    key: string,
    at: QuickStripMove,
    counts: readonly number[],
    arrows: { forward: string; backward: string },
    columns = QUICK_SLOT_COLUMNS,
): QuickStripMove | 'stay' | null {
    const pages = counts.length;
    const here = counts[at.page] ?? 0;
    const last = pages - 1;
    const lastSlot = (page: number) => Math.max(0, (counts[page] ?? 1) - 1);
    switch (key) {
        case arrows.forward:
            if (at.slot < here - 1 || pages <= 1) return null;
            return at.page < last ? { page: at.page + 1, slot: 0 } : { page: 0, slot: 0 };
        case arrows.backward:
            if (at.slot > 0 || pages <= 1) return null;
            return at.page > 0 ? { page: at.page - 1, slot: lastSlot(at.page - 1) } : { page: last, slot: lastSlot(last) };
        case 'Home':
            return pages <= 1 ? null : { page: 0, slot: 0 };
        case 'End':
            return pages <= 1 ? null : { page: last, slot: lastSlot(last) };
        case 'ArrowUp':
            return at.slot >= columns ? { page: at.page, slot: at.slot - columns } : 'stay';
        case 'ArrowDown':
            return at.slot + columns < here ? { page: at.page, slot: at.slot + columns } : 'stay';
        default:
            return null;
    }
}
