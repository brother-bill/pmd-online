/**
 * What a Save & leave keeps of the floor it leaves from (owner ruling
 * 2026-12-09/10, Discord sync, epic #84).
 *
 * A parked run's resume rerolls the floor's items (`floor-contents.ts`; its
 * shiny coats stay since 2026-12-19): new items on the tiles nobody looted
 * yet, new wares on Kecleon's carpet.
 * A player could buy a shop empty, Save & leave, resume and buy it empty
 * again, or loot what the reroll laid and park again. So the rule:
 *
 * - Items the team GAINED on the floor it leaves from (picked up, bought,
 *   stolen, dug out, handed over) are not parked. The run resumes with the
 *   bag as the team arrived on that floor, less what it used up there.
 * - To keep them, take the stairs first: the next floor's arrival is a new
 *   baseline, and every floor already left is kept.
 * - A run that ENDS keeps everything (an Escape Orb, a finished rescue, the
 *   clear). Nothing here runs on those exits.
 *
 * A gain is counted per item, net: the bag and every held slot together,
 * against the same count on arrival. Using an item and picking up another of
 * the same kind is no gain, and an item given to a teammate to hold is still
 * counted, so handing a found item over cannot carry it out. Money is not an
 * item here: Poké found stays found, and Poké spent stays spent (a bought
 * item left behind is not refunded; the Save & leave prompt says so first).
 *
 * Free of Phaser and of Angular.
 */

/** One stack of the run bag (`InventoryItem`, the parked row's layout). */
export interface GainBagStack {
    readonly itemKey: string;
    readonly count: number;
    readonly sticky?: boolean;
}

/** A team member as far as its held slot goes. */
export interface ItemHolder {
    /** The roster id a dropped held item is written off under. */
    readonly rosterId: string;
    readonly heldItem?: string | null;
}

/** Item id → how many the team carried (bag and held slots). */
export type CarriedItemCounts = Readonly<Record<string, number>>;

/** Every item the team carries, bag and held slots together, counted by id. */
export function carriedItemCounts(
    bag: readonly GainBagStack[],
    holders: readonly ItemHolder[],
): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const stack of bag) {
        if (stack.count > 0) counts[stack.itemKey] = (counts[stack.itemKey] ?? 0) + stack.count;
    }
    for (const holder of holders) {
        if (holder.heldItem) counts[holder.heldItem] = (counts[holder.heldItem] ?? 0) + 1;
    }
    return counts;
}

/** What `dropFloorGains` leaves the parked run, and what it leaves behind. */
export interface FloorGainsDrop<S extends GainBagStack> {
    /** The bag to park: the gains taken out, stack order kept. */
    readonly inventory: S[];
    /** Members whose held item is a gain: their slot is emptied. */
    readonly emptyHeldOf: string[];
    /** What stays on the floor, per item id, in the order first met. */
    readonly leftBehind: { itemKey: string; count: number }[];
}

/**
 * Take this floor's net gains out of what the team carries. Null `arrival`
 * (no floor has started, a carry-in still settling) drops nothing.
 *
 * A gain comes out of the bag first, newest stack first (a pickup lands at
 * the end of the bag), and only what the bag cannot cover comes out of a
 * held slot.
 */
export function dropFloorGains<S extends GainBagStack>(
    arrival: CarriedItemCounts | null,
    bag: readonly S[],
    holders: readonly ItemHolder[],
): FloorGainsDrop<S> {
    const inventory = bag.map(stack => ({ ...stack }));
    if (!arrival) return { inventory, emptyHeldOf: [], leftBehind: [] };
    const now = carriedItemCounts(bag, holders);
    const emptyHeldOf: string[] = [];
    const leftBehind: { itemKey: string; count: number }[] = [];
    for (const [itemKey, count] of Object.entries(now)) {
        const gain = count - Math.max(0, arrival[itemKey] ?? 0);
        if (gain <= 0) continue;
        let owed = gain;
        for (let i = inventory.length - 1; i >= 0 && owed > 0; i--) {
            const stack = inventory[i];
            if (stack.itemKey !== itemKey || stack.count <= 0) continue;
            const take = Math.min(stack.count, owed);
            inventory[i] = { ...stack, count: stack.count - take };
            owed -= take;
        }
        for (const holder of holders) {
            if (owed <= 0) break;
            if (holder.heldItem !== itemKey || emptyHeldOf.includes(holder.rosterId)) continue;
            emptyHeldOf.push(holder.rosterId);
            owed--;
        }
        leftBehind.push({ itemKey, count: gain - owed });
    }
    return {
        inventory: inventory.filter(stack => stack.count > 0),
        emptyHeldOf,
        leftBehind: leftBehind.filter(entry => entry.count > 0),
    };
}
