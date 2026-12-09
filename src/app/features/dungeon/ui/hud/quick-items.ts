import { QUICK_SLOT_COUNT, type ResolvedQuickSlot } from '../../lib/quick-slots/quick-slots';

/** Slots in one row of the bar's grid (doc 69 §3 [I]: 2x4): ArrowUp / ArrowDown move by this many. */
export const QUICK_SLOT_COLUMNS = 4;

/**
 * What one of the strip's eight cells is (#6105):
 *
 * - `filled`: an assigned item the bag holds, so pressing it opens that
 *   stack's action list. Only sticky stacks left still counts (pressing it
 *   gets the ground menu's sticky refusal, as the bag does).
 * - `spent`: an assigned item with none left. It keeps its slot, drawn
 *   dimmed with 0, and pressing it only says so.
 * - `empty`: nothing assigned. Pressing it opens the bag to choose an item
 *   for it.
 */
export type QuickCellKind = 'filled' | 'spent' | 'empty';

/** One cell of the strip: its slot (0-based), what it is, and the resolved slot when one is assigned. */
export interface QuickCell {
    readonly slot: number;
    readonly kind: QuickCellKind;
    readonly resolved: ResolvedQuickSlot | null;
}

/**
 * The strip's eight cells, always `QUICK_SLOT_COUNT` of them in slot order,
 * from `resolveQuickSlots`' answer. Slot n is always cell n, whatever the
 * bag holds, so Shift + n always presses the same cell.
 */
export function quickCells(resolved: readonly (ResolvedQuickSlot | null)[]): QuickCell[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, slot) => {
        const cell = resolved[slot] ?? null;
        const kind: QuickCellKind = cell === null ? 'empty' : cell.bagIndex === null ? 'spent' : 'filled';
        return { slot, kind, resolved: cell };
    });
}

/**
 * Up and Down in the strip's 4x2 grid (doc 86 §3), the keys the roving
 * toolbar does not answer: a row up or down, onto the cell there when it
 * can take focus. Off the grid's edge, or onto a cell that cannot take
 * focus (a spent one: the toolbar skips it too), the key is still the
 * strip's and goes nowhere (`'stay'`). Every other key is the toolbar's
 * (null): Left / Right / Home / End over the cells that take focus.
 *
 * `focusable[n]` says whether cell n takes focus.
 */
export function quickStripRowMove(
    key: string,
    slot: number,
    focusable: readonly boolean[],
    columns = QUICK_SLOT_COLUMNS,
): number | 'stay' | null {
    let target: number;
    switch (key) {
        case 'ArrowUp':
            target = slot - columns;
            break;
        case 'ArrowDown':
            target = slot + columns;
            break;
        default:
            return null;
    }
    return target >= 0 && target < focusable.length && focusable[target] ? target : 'stay';
}
