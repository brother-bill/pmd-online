import { QUICK_SLOT_COUNT, type ResolvedQuickSlot } from '../../lib/quick-slots/quick-slots';
import { getItemDef, type ItemCategoryId } from '../../../../shared/config/item-registry';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import type { InventoryItem } from '../../lib/turn-system';
import { DUNGEON_ITEM_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { UI_TARGET_MIN_PX } from '../../../../shared/config/ui-scale.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import type { InputBindingsService } from '../../../../core/services/input/input-bindings.service';

/** Cells in one row of the bar's grid (doc 69 §3 [I]: 2x4), and on an upright phone a page (one row). */
export const QUICK_SLOT_COLUMNS = 4;

/** A page of four: an upright phone's one row, and a bar short of room's two rows of `HALF_COLUMNS`. */
export const HALF_PAGE = 4;
export const HALF_COLUMNS = 2;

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

/** A stack of the bag on one of the strip's later pages (not in any quick slot). */
export interface BagCell {
    /** Index into the bag (`store.inventory()`), which the ground menu acts on. */
    readonly bagIndex: number;
    readonly itemKey: string;
    readonly count: number;
}

/** The categories the later pages take first, in this order; the rest follow. */
const FIRST_CATEGORIES: readonly ItemCategoryId[] = ['berry', 'seed', 'orb'];

function categoryRank(category: ItemCategoryId | undefined): number {
    const at = category ? FIRST_CATEGORIES.indexOf(category) : -1;
    return at === -1 ? FIRST_CATEGORIES.length : at;
}

/**
 * The rest of the usable bag, for the strip's pages after the quick slots
 * (owner playtest 2026-12-10). Every stack the bag could use or throw, in
 * the order the strip had before #6105 (berries, then seeds, then orbs,
 * then everything else, the bag's order inside each), leaving out:
 * - every stack of an item that is in a quick slot (`slotted`): page 1
 *   already has it, and a second cell for it would be a second name for one
 *   press;
 * - a stuck stack (doc 30 §1.4: it can be neither used nor thrown, so its
 *   cell would only ever refuse), an empty one, and an id the registry does
 *   not know.
 */
export function restOfBag(inventory: readonly InventoryItem[], slotted: ReadonlySet<string>): BagCell[] {
    const candidates: (BagCell & { rank: number })[] = [];
    inventory.forEach((stack, bagIndex) => {
        if (stack.sticky || stack.count <= 0 || slotted.has(stack.itemKey)) return;
        const def = getItemDef(stack.itemKey);
        if (!def) return;
        candidates.push({ bagIndex, itemKey: stack.itemKey, count: stack.count, rank: categoryRank(def.category) });
    });
    return candidates
        .sort((a, b) => a.rank - b.rank || a.bagIndex - b.bagIndex)
        .map(({ bagIndex, itemKey, count }) => ({ bagIndex, itemKey, count }));
}

/** One position of a page: a quick slot, a stack of the rest of the bag, or nothing (after the last stack). */
export type StripCell =
    | { readonly kind: 'quick'; readonly cell: QuickCell }
    | { readonly kind: 'bag'; readonly stack: BagCell }
    | null;

/** One page of the strip. */
export interface StripPage {
    /** `quick`: quick slots (the first page, or an upright phone's first two); `bag`: the rest of the bag. */
    readonly kind: 'quick' | 'bag';
    /** Exactly `perPage` positions; a bag page ends in nulls after its last stack. */
    readonly cells: readonly StripCell[];
}

/**
 * The strip's pages (owner playtest 2026-12-10, doc 69 §3 [I]): the quick
 * slots first, as one page of eight (`perPage` 8, the desktop's 4x2) or as
 * two of four (`perPage` 4, an upright phone's one row: slots 1-4, then
 * 5-8), then the rest of the bag `perPage` to a page. Pages snap, so a
 * position is always the same cell of its page.
 */
export function stripPages(quick: readonly QuickCell[], rest: readonly BagCell[], perPage: number): StripPage[] {
    const pages: StripPage[] = [];
    for (let at = 0; at < quick.length; at += perPage) {
        pages.push({ kind: 'quick', cells: quick.slice(at, at + perPage).map(cell => ({ kind: 'quick', cell })) });
    }
    for (let at = 0; at < rest.length; at += perPage) {
        pages.push({
            kind: 'bag',
            cells: Array.from({ length: perPage }, (_, i): StripCell => {
                const stack = rest[at + i];
                return stack ? { kind: 'bag', stack } : null;
            }),
        });
    }
    return pages;
}

/** `page` held to 0..count-1 (a bag that shrank pulls the strip back). */
export function clampPage(page: number, count: number): number {
    return Math.min(Math.max(0, Math.trunc(page)), Math.max(0, count - 1));
}

/**
 * The positions of `page` that take focus, in order: every bag stack and
 * every quick slot but a spent one (`aria-disabled`, which the roving
 * toolbar steps over too).
 */
export function focusablePositions(page: StripPage | undefined): number[] {
    const out: number[] = [];
    page?.cells.forEach((cell, at) => {
        if (cell && !(cell.kind === 'quick' && cell.cell.kind === 'spent')) out.push(at);
    });
    return out;
}

/** Where a key inside the strip goes: a page and a position on it (both 0-based). */
export interface StripSpot {
    readonly page: number;
    readonly at: number;
}

/**
 * The strip's keys that the roving toolbar does not already answer the
 * strip's way (doc 86 §3): an arrow off either end of a page continues on
 * the next or previous one, Home and End reach the first and last cell of
 * the WHOLE strip, and Up / Down move a row of the grid (`columns` to a
 * row; an upright phone's one row has none above or below). Off the very
 * ends the arrows wrap round the strip, as the toolbar wraps round a page.
 *
 * `focusable` is `focusablePositions` of each page; `forward` / `backward`
 * are the arrow keys after RTL. Returns null where the toolbar's own move is
 * already right (inside a page, or one page in all), `'stay'` for a key
 * that is ours but goes nowhere (Up on the top row, Down onto a spent cell),
 * or the spot to land on.
 */
export function stripMove(
    key: string,
    from: StripSpot,
    focusable: readonly (readonly number[])[],
    arrows: { forward: string; backward: string },
    columns = QUICK_SLOT_COLUMNS,
): StripSpot | 'stay' | null {
    const here = focusable[from.page] ?? [];
    const withCells = focusable.map((spots, page) => (spots.length > 0 ? page : -1)).filter(page => page >= 0);
    const many = withCells.length > 1;
    const first = (page: number): StripSpot => ({ page, at: focusable[page]![0]! });
    const last = (page: number): StripSpot => ({ page, at: focusable[page]![focusable[page]!.length - 1]! });
    const after = (page: number) => withCells.find(p => p > page) ?? withCells[0]!;
    const before = (page: number) => [...withCells].reverse().find(p => p < page) ?? withCells[withCells.length - 1]!;
    switch (key) {
        case arrows.forward:
            if (!many || from.at !== here[here.length - 1]) return null;
            return first(after(from.page));
        case arrows.backward:
            if (!many || from.at !== here[0]) return null;
            return last(before(from.page));
        case 'Home':
            return many ? first(withCells[0]!) : null;
        case 'End':
            return many ? last(withCells[withCells.length - 1]!) : null;
        case 'ArrowUp':
        case 'ArrowDown': {
            const to = from.at + (key === 'ArrowUp' ? -columns : columns);
            return here.includes(to) ? { page: from.page, at: to } : 'stay';
        }
        default:
            return null;
    }
}

type Translate = (key: string, params?: object) => string;

/** An item's name as the bag shows it, in `t`'s language, or its key when the registry has none. */
export function quickItemName(itemKey: string, t: Translate): string {
    return itemNameText(itemKey, t);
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
    const name = quickItemName(item.itemKey, t);
    if (cell.kind === 'spent') return withKey(t('dungeon.hud.items.slot_none_left', { item: name }));
    if (item.sticky) return withKey(t('dungeon.hud.items.slot_stuck', { item: name, marker: t('story.bag.sticky.marker') }));
    return withKey(t('dungeon.hud.items.slot_count', { item: name, count: item.count }));
}

/** A control of a phone's bar, design px (`$phone-control` in the HUD's chrome): the HUD size scales it. */
export const PHONE_BAR_CONTROL = 76;

/** The same on its side (`$slim-control`). */
export const SLIM_BAR_CONTROL = 96;

/** That control on screen, CSS px, for a HUD drawn at `scale` CSS px to a design px. */
export function phoneBarControlPx(scale: number): number {
    return Math.max(UI_TARGET_MIN_PX, PHONE_BAR_CONTROL * scale);
}

/** The slim row's height on screen, CSS px. */
export function slimBarControlPx(scale: number): number {
    return Math.max(UI_TARGET_MIN_PX, SLIM_BAR_CONTROL * scale);
}

/** The slim row is too low for a move's name on two lines over its type and PP. */
export function slimRowShort(controlPx: number): boolean {
    return controlPx < 40;
}

/**
 * An upright phone's one row, design px: how many quick slots stand between
 * the two arrows, with Bag and Menu beside them, in a bar `room` wide where
 * one CSS px is `realPx` design px. As many of the eight as fit.
 */
export function phoneRowSlots(room: number, realPx: number): number {
    const control = Math.max(PHONE_BAR_CONTROL, UI_TARGET_MIN_PX * realPx);
    const arrow = Math.max(PHONE_ROW.arrow, UI_TARGET_MIN_PX * realPx);
    const taken = 2 * (arrow + PHONE_ROW.arrowGap) + 2 * (control + PHONE_ROW.gap) + PHONE_ROW.pads;
    if (!(room > 0)) return QUICK_SLOT_COLUMNS;
    return Math.max(1, Math.min(QUICK_SLOT_COUNT, Math.floor((room - taken + PHONE_ROW.gap) / (control + PHONE_ROW.gap))));
}

const PHONE_ROW = { arrow: 50, arrowGap: 4, gap: 6, pads: 24 } as const;

/**
 * The slim row's numbers in CSS px (doc 69 §7): four moves, each wide enough
 * for its name at the text floor, the gap, and the slots it may have.
 */
const SLIM_ROW = { move: 64, oneLineMove: 78, moves: 4, gap: 3, maxSlots: 4 } as const;

/**
 * How many quick slots stand beside four moves in a row `widthPx` CSS px
 * wide: the column the touch deck leaves, 318 at 640x360 and 522 at 844x390.
 * `slotPx` is a slot's side there (`slimBarControlPx`), which the HUD size sets.
 * The moves come first: a slot is left out before a name is squeezed (R has
 * all eight). Always counted for four moves, so learning one moves no slot.
 */
export function slimSlotCount(widthPx: number, slotPx: number): number {
    const moves = SLIM_ROW.moves * Math.max(slimRowShort(slotPx) ? SLIM_ROW.oneLineMove : SLIM_ROW.move, 1.5 * slotPx) + (SLIM_ROW.moves - 1) * SLIM_ROW.gap;
    const room = Math.floor((widthPx - moves) / (slotPx + SLIM_ROW.gap));
    return Math.max(0, Math.min(SLIM_ROW.maxSlots, room));
}
