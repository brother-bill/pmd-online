import { DUNGEON_ITEM_ACTIONS } from '../../config/input-bindings.config';
import { getItemDef, isThrowOnlyItem } from '../../config/item-registry';
import type { ItemStack } from '../items/item-stacking';

/**
 * The player's quick slots (#6105): eight slots the player fills from the
 * bag, one item each, never auto-filled. This file is the model; the store
 * is `QuickSlotsService` (`features/dungeon/services/quick-slots/`). In `shared/`
 * because Kangaskhan's refill reads the slots too (`quick-slot-refill.ts`).
 *
 * One slot per item key, so the slot count IS the key count: deriving it
 * from `DUNGEON_ITEM_ACTIONS` means a ninth key cannot ship without a ninth
 * slot, or the other way round.
 */
export const QUICK_SLOT_COUNT = DUNGEON_ITEM_ACTIONS.length;

/**
 * Where the assignment lives: one string in the profile's synced settings
 * bag (`PmdProfile.settings`), beside the Town look and the wardrobe. It
 * needs no schema version and travels with the cloud save.
 */
export const QUICK_SLOTS_SETTING = 'quickSlots';

/**
 * Between two slots in the stored string. Item ids are snake_case registry
 * keys (`[a-z0-9_]`, `quick-slots.spec.ts` holds every registry id to it),
 * so a comma can never be part of one, and an empty slot is simply nothing
 * between two commas: `oran_berry,,,,,,,max_elixir`.
 */
const SEPARATOR = ',';

/** One entry per slot: the item key it holds, or null for an empty slot. */
export type QuickSlotAssignment = readonly (string | null)[];

/** Every slot empty: what a save that never assigned one reads as. */
export function emptyQuickSlots(): (string | null)[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, () => null);
}

/**
 * The stored value read back, always exactly `QUICK_SLOT_COUNT` entries,
 * and never a throw. Anything but a string of that many slots (absent,
 * garbage, a different length) is every slot empty. Inside a good string,
 * an id the registry does not know is an empty slot, and so is the second
 * slot naming an item another slot already holds (the earlier one keeps it).
 */
export function parseQuickSlots(value: unknown): (string | null)[] {
    const slots = emptyQuickSlots();
    if (typeof value !== 'string') return slots;
    const parts = value.split(SEPARATOR);
    if (parts.length !== QUICK_SLOT_COUNT) return slots;
    const seen = new Set<string>();
    parts.forEach((id, slot) => {
        if (id === '' || seen.has(id) || !getItemDef(id)) return;
        seen.add(id);
        slots[slot] = id;
    });
    return slots;
}

/** The inverse of `parseQuickSlots`: the string `QUICK_SLOTS_SETTING` stores. */
export function serializeQuickSlots(slots: QuickSlotAssignment): string {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, slot) => slots[slot] ?? '').join(SEPARATOR);
}

function isSlot(slot: number): boolean {
    return Number.isInteger(slot) && slot >= 0 && slot < QUICK_SLOT_COUNT;
}

/** `slots` copied to exactly `QUICK_SLOT_COUNT` entries. */
function copyOf(slots: QuickSlotAssignment): (string | null)[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, slot) => slots[slot] ?? null);
}

/**
 * `itemKey` put in `slot`. An item holds one slot at most, so assigning it
 * where it is not MOVES it: the slot it held empties. Whatever `slot` held
 * before is replaced. A slot out of range or an id the registry does not
 * know changes nothing. Pure: always a new array.
 */
export function assignQuickSlot(slots: QuickSlotAssignment, slot: number, itemKey: string): (string | null)[] {
    const next = copyOf(slots);
    if (!isSlot(slot) || !getItemDef(itemKey)) return next;
    return next.map((held, at) => (at === slot ? itemKey : held === itemKey ? null : held));
}

/** `slot` emptied (a slot out of range changes nothing). Pure: always a new array. */
export function clearQuickSlot(slots: QuickSlotAssignment, slot: number): (string | null)[] {
    const next = copyOf(slots);
    if (isSlot(slot)) next[slot] = null;
    return next;
}

/** One assigned slot, read against the bag as it is now. */
export interface ResolvedQuickSlot {
    readonly slot: number;
    readonly itemKey: string;
    /**
     * The bag slot the ground menu acts on: the first clean stack with any
     * left, else the first sticky one (so pressing it gets the ground menu's
     * sticky refusal), else null: assigned, but none are in the bag.
     */
    readonly bagIndex: number | null;
    /** How many the player can use: every clean stack's count (a 99-cap item can fill two). */
    readonly count: number;
    /** Throw-only ammunition: activating it opens the Throw page, never Use. */
    readonly throwOnly: boolean;
    /** True when `bagIndex` names a sticky stack: the only ones left are glued down. */
    readonly sticky: boolean;
}

/**
 * Each slot read against the bag: a cell for every assigned slot, null for
 * an empty one, always `QUICK_SLOT_COUNT` entries. An item with none left
 * keeps its slot (count 0, no bag index), so the bar can show it grayed out.
 */
export function resolveQuickSlots(
    slots: QuickSlotAssignment,
    inventory: readonly ItemStack[],
): (ResolvedQuickSlot | null)[] {
    return copyOf(slots).map((itemKey, slot) => {
        if (itemKey === null) return null;
        let count = 0;
        let clean: number | null = null;
        let sticky: number | null = null;
        for (const [bagIndex, stack] of inventory.entries()) {
            if (stack.itemKey !== itemKey || stack.count <= 0) continue;
            if (stack.sticky) {
                sticky ??= bagIndex;
                continue;
            }
            clean ??= bagIndex;
            count += stack.count;
        }
        const def = getItemDef(itemKey);
        const bagIndex = clean ?? sticky;
        return {
            slot,
            itemKey,
            bagIndex,
            count,
            throwOnly: def ? isThrowOnlyItem(def) : false,
            sticky: clean === null && sticky !== null,
        };
    });
}
