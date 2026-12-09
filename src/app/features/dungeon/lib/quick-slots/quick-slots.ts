import { DUNGEON_ITEM_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { getItemDef, isThrowOnlyItem } from '../../../../shared/config/item-registry';
import type { InventoryItem } from '../turn-system';

/**
 * The player's quick slots (#6105): eight slots the player fills from the
 * bag, one item per slot, nothing filled for them. This is the store's
 * model; `QuickSlotsService` keeps it in the save.
 *
 * One slot per quick-item key, by construction: the count IS the key list's
 * length, so a ninth key cannot exist without a ninth slot.
 */
export const QUICK_SLOT_COUNT = DUNGEON_ITEM_ACTIONS.length;

/**
 * The key in `PmdProfile.settings`, the synced settings bag the Town look and
 * the wardrobe live in. One string, so it needs no schema version and
 * travels with the cloud save.
 */
export const QUICK_SLOTS_SETTING = 'quickSlots';

/**
 * Between two slots in the stored string. Item ids are lowercase snake case
 * (`apple_red`, `oran_berry`, `blast_seed`: letters, digits and `_` only,
 * which `quick-slots.spec.ts` checks over the whole registry), so a comma
 * can never be part of one. The wardrobe's ids are joined the same way. An
 * empty slot is the empty string between two commas, so eight slots are
 * always seven commas.
 */
const SEPARATOR = ',';

/** What one slot holds: an item id, or null for a slot the player left empty. */
export type QuickSlotAssignment = string | null;

/** Eight empty slots. */
export function emptyQuickSlots(): QuickSlotAssignment[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, () => null);
}

/**
 * The stored value read back: always exactly `QUICK_SLOT_COUNT` entries, and
 * it never throws. Anything that is not a string of that many slots (an
 * older or newer format, a hand-edited save) is eight empty slots, since its
 * positions cannot be trusted. Inside a good one, an id the registry does
 * not know becomes an empty slot, and so does an item already in an earlier
 * slot: an item holds one slot at most.
 */
export function parseQuickSlots(value: unknown): QuickSlotAssignment[] {
    if (typeof value !== 'string') return emptyQuickSlots();
    const parts = value.split(SEPARATOR);
    if (parts.length !== QUICK_SLOT_COUNT) return emptyQuickSlots();
    const seen = new Set<string>();
    return parts.map(id => {
        if (id.length === 0 || seen.has(id) || !getItemDef(id)) return null;
        seen.add(id);
        return id;
    });
}

/** The value `parseQuickSlots` reads back as `slots`. */
export function serializeQuickSlots(slots: readonly QuickSlotAssignment[]): string {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => slots[i] ?? '').join(SEPARATOR);
}

function isSlot(slot: number): boolean {
    return Number.isInteger(slot) && slot >= 0 && slot < QUICK_SLOT_COUNT;
}

function copySlots(slots: readonly QuickSlotAssignment[]): QuickSlotAssignment[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => slots[i] ?? null);
}

/**
 * `itemKey` put in `slot`, replacing what was there. An item holds one slot
 * at most, so an item already in another slot moves, leaving that one empty.
 * A slot out of range, or an id the registry does not know, changes nothing.
 */
export function assignQuickSlot(
    slots: readonly QuickSlotAssignment[],
    slot: number,
    itemKey: string,
): QuickSlotAssignment[] {
    const next = copySlots(slots);
    if (!isSlot(slot) || !getItemDef(itemKey)) return next;
    for (let i = 0; i < next.length; i++) {
        if (next[i] === itemKey) next[i] = null;
    }
    next[slot] = itemKey;
    return next;
}

/** `slot` emptied. A slot out of range changes nothing. */
export function clearQuickSlot(slots: readonly QuickSlotAssignment[], slot: number): QuickSlotAssignment[] {
    const next = copySlots(slots);
    if (isSlot(slot)) next[slot] = null;
    return next;
}

/** An assigned slot over the bag as it stands now. */
export interface QuickSlotCell {
    readonly slot: number;
    readonly itemKey: string;
    /**
     * The bag stack (`store.inventory()` index) the slot acts on: the first
     * clean stack with any left. With only sticky stacks left it is the
     * first of those, so the ground menu's sticky refusal still speaks. Null
     * when the bag holds none: the item keeps its slot with none left.
     */
    readonly bagIndex: number | null;
    /** How many the player can use: every clean stack's count added up (a 99-cap item can fill two). */
    readonly count: number;
    /** Throw-only ammunition: activating it opens the Throw page, never Use. */
    readonly throwOnly: boolean;
    /** `bagIndex` names a sticky stack: the item is there, but glued down. */
    readonly sticky: boolean;
}

/** One cell per slot, in slot order: the assigned item over `inventory`, or null for an empty slot. */
export function resolveQuickSlots(
    slots: readonly QuickSlotAssignment[],
    inventory: readonly InventoryItem[],
): (QuickSlotCell | null)[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, slot) => {
        const itemKey = slots[slot] ?? null;
        if (itemKey === null) return null;
        let count = 0;
        let clean: number | null = null;
        let sticky: number | null = null;
        inventory.forEach((stack, index) => {
            if (stack.itemKey !== itemKey || stack.count <= 0) return;
            if (stack.sticky) {
                sticky ??= index;
            } else {
                clean ??= index;
                count += stack.count;
            }
        });
        const def = getItemDef(itemKey);
        return {
            slot,
            itemKey,
            bagIndex: clean ?? sticky,
            count,
            throwOnly: def ? isThrowOnlyItem(def) : false,
            sticky: clean === null && sticky !== null,
        };
    });
}
