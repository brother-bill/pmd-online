import type { BagRow } from '../../services/save/save.service';
import { splitIntoStacks } from '../../../shared/lib/items/item-stacking';

/** The two save calls the carry makes — `SaveService` satisfies it. */
export interface CarrySave {
    getBag(): Promise<BagRow[]>;
    removeFromBag(itemId: string, qty: number, opts: { includeSticky?: boolean }): Promise<boolean>;
}

/** The one run-bag call the carry makes — `DungeonTurnStore` satisfies it. */
export interface CarryRunBag {
    addInventoryStack(itemKey: string, count: number, sticky?: boolean): boolean;
}

/**
 * Carry the persisted bag into the run (doc 08 §3/§4). The items MOVE with
 * the team: with multiple parked runs, a home copy would duplicate on every
 * exit-merge — so what was carried leaves the home bag until the run ends.
 *
 * Stack by stack (doc 30 §1.4): a saved row can be several slots, and the run
 * bag may run out of room part-way through one — what LANDED is what leaves
 * the home bag, so nothing is duplicated or lost. `moveOut: false` (no live
 * run to hand it back) fills the run bag and leaves home untouched.
 *
 * Out of `DungeonScene.initTurnSystem` so a unit spec can drive the real
 * thing (`loot-return.spec.ts`) rather than a copy of it.
 */
export async function carryBagIntoRun(
    save: CarrySave,
    runBag: CarryRunBag,
    moveOut: boolean,
): Promise<void> {
    const carried: { itemId: string; qty: number }[] = [];
    for (const entry of await save.getBag()) {
        let taken = 0;
        for (const stack of splitIntoStacks(entry.itemId, entry.qty, entry.stickyQty)) {
            if (!runBag.addInventoryStack(stack.itemKey, stack.count, stack.sticky)) break;
            taken += stack.count;
        }
        if (taken > 0) carried.push({ itemId: entry.itemId, qty: taken });
    }
    if (!moveOut) return;
    for (const entry of carried) {
        // includeSticky: the stuck pile MOVES into the run with the rest of
        // the bag — it is stuck to the bag, not to the hub
        await save.removeFromBag(entry.itemId, entry.qty, { includeSticky: true });
    }
}
