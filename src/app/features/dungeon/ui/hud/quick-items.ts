import { QUICK_SLOT_COUNT, type ResolvedQuickSlot } from '../../lib/quick-slots/quick-slots';
import { getItemDef } from '../../../../shared/config/item-registry';
import { DUNGEON_ITEM_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import type { InputBindingsService } from '../../../../core/services/input/input-bindings.service';

/** Slots in one row of the bar's grid (doc 69 §3 [I]: 2x4): ArrowUp / ArrowDown move by this many. */
export const QUICK_SLOT_COLUMNS = 4;

/**
 * What a cell of the strip is (#6105, doc 69 D13):
 * - `filled`: an item the player put there, with some in the bag (or only
 *   stuck stacks, which the ground menu refuses with the bag's reason);
 * - `spent`: an item the player put there, none left: shown dimmed with 0,
 *   and pressing it says so and opens nothing. The slot keeps the item;
 * - `empty`: nothing put there yet: pressing it opens the bag to choose one.
 */
export type QuickCellKind = 'filled' | 'spent' | 'empty';

/** One of the strip's eight cells: always the same slot, whatever it holds. */
export interface QuickCell {
    /** 0-based; slot n is `DUNGEON_ITEM_ACTIONS[n]`. */
    readonly slot: number;
    readonly kind: QuickCellKind;
    /** The assigned item read against the bag; null for an empty slot. */
    readonly item: ResolvedQuickSlot | null;
}

/** The strip's cells from `resolveQuickSlots`' answer: exactly `QUICK_SLOT_COUNT`, in slot order. */
export function quickCells(resolved: readonly (ResolvedQuickSlot | null)[]): QuickCell[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, slot) => {
        const item = resolved[slot] ?? null;
        const kind: QuickCellKind = item === null ? 'empty' : item.bagIndex === null ? 'spent' : 'filled';
        return { slot, kind, item };
    });
}

/**
 * The strip's Up / Down (doc 86 §3): a row of the 4x2 grid, which the
 * roving toolbar does not answer (its arrows are Left / Right, Home and
 * End, wrapping round all eight). Returns the cell to land on, `'stay'` for
 * Up on the top row or Down on the bottom one (the key is still ours), or
 * null for any other key, which is the toolbar's.
 */
export function quickGridMove(
    key: string,
    slot: number,
    count = QUICK_SLOT_COUNT,
    columns = QUICK_SLOT_COLUMNS,
): number | 'stay' | null {
    switch (key) {
        case 'ArrowUp':
            return slot >= columns ? slot - columns : 'stay';
        case 'ArrowDown':
            return slot + columns < count ? slot + columns : 'stay';
        default:
            return null;
    }
}

/** Which row of four a phone's bar shows (doc 69 §7): 0 is slots 1-4, 1 is slots 5-8. */
export type PhoneQuickRow = 0 | 1;

/** A phone's row of the strip: the four cells of `row`, in slot order. */
export function phoneRowCells(cells: readonly QuickCell[], row: PhoneQuickRow, columns = QUICK_SLOT_COLUMNS): QuickCell[] {
    const start = row * columns;
    return cells.slice(start, start + columns);
}

/** The 1-based slots a phone's `row` holds, for its words: `{ from: 5, to: 8 }`. */
export function phoneRowRange(row: PhoneQuickRow, columns = QUICK_SLOT_COLUMNS): { from: number; to: number } {
    return { from: row * columns + 1, to: (row + 1) * columns };
}

type Translate = (key: string, params?: object) => string;

/** An item's name as the bag shows it, or its key when the registry has none. */
export function quickItemName(itemKey: string): string {
    return getItemDef(itemKey)?.name ?? itemKey;
}

/** The key bound to quick slot `slot` (0-based) as text ("Shift + 1"), or null when it is unbound. */
export function quickSlotKey(bindings: Pick<InputBindingsService, 'keysFor'>, slot: number, t: Translate): string | null {
    const action = DUNGEON_ITEM_ACTIONS[slot];
    const token = action ? bindings.keysFor(action)[0] : undefined;
    return token ? keyName(token, t) : null;
}

/**
 * What a cell is called (doc 69 §6.1), with the key that presses it:
 * "Oran Berry, 3, Shift + 1", "Oran Berry, Stuck, Shift + 1", "Oran
 * Berry, none left, Shift + 1", or "Quick slot 3, empty, Shift + 3.
 * Choose an item". A slot whose key was unbound (`key` null) leaves the
 * key out. The bar's cell and the item wheel's spoke are both named by it,
 * so the two can never call one slot two things.
 */
export function quickCellLabel(cell: QuickCell, t: Translate, key: string | null): string {
    const withKey = (label: string) => (key ? t('dungeon.hud.items.slot_key', { label, key }) : label);
    const item = cell.item;
    if (!item) {
        return t('dungeon.hud.items.slot_choose', { label: withKey(t('dungeon.hud.items.slot_empty', { slot: cell.slot + 1 })) });
    }
    const name = quickItemName(item.itemKey);
    if (cell.kind === 'spent') return withKey(t('dungeon.hud.items.slot_none_left', { item: name }));
    if (item.sticky) return withKey(t('dungeon.hud.items.slot_stuck', { item: name, marker: t('story.bag.sticky.marker') }));
    return withKey(t('dungeon.hud.items.slot_count', { item: name, count: item.count }));
}
