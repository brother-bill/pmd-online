import type { BagRow } from '../../../core/services/save/save.service';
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

/** The bag's rank cap — `SaveService.getBagCap` is the one reading of it. */
export interface RunBagSave extends CarrySave {
    getBagCap(): Promise<number>;
}

/** The run store's half of a run's first floor — `DungeonTurnStore` satisfies it. */
export interface RunBagStore extends CarryRunBag {
    setBagCap(cap: number): void;
}

/** One stack of a parked run's bag, as the quicksave wrote it (`RunResume.inventory`). */
export interface ParkedBagRow {
    itemKey: string;
    count: number;
    sticky?: boolean;
}

/**
 * A parked run's bag, back as run stacks: the quicksave's rows exactly, one
 * stack per row in the order they were written. `sticky: false` is dropped
 * rather than kept, because the flag is absent-or-true by contract and a
 * `false` would stop a clean stack merging with the next pickup.
 */
export function restoredRunBag(rows: readonly ParkedBagRow[]): ParkedBagRow[] {
    return rows.map(row => ({
        itemKey: row.itemKey,
        count: row.count,
        ...(row.sticky ? { sticky: true as const } : {}),
    }));
}

/**
 * Stock the run bag on a run's first floor, after a resume has put the
 * parked bag back (`restoredRunBag`) or a fresh run has emptied it. Two
 * steps, in this order:
 *
 * 1. The rank's slot cap goes on the run bag BEFORE anything is carried. The
 *    run store is a root singleton whose cap defaults to Normal's 16, so the
 *    first run after a page load used to carry a higher rank's bag into 16
 *    slots and leave the rest at home.
 * 2. The home bag is carried in (`carryBagIntoRun`), on a resume too. What a
 *    player took out of storage while the run was parked is in the home bag,
 *    and a resume that skipped the carry left it there: the run came back
 *    without it, and a deliver job's item never reached its client (player
 *    report 2026-12-03). The parked stacks are already in the run bag, so
 *    the carry only adds to them, and what it adds leaves the home bag, so
 *    nothing is in two places.
 *
 * A profile that cannot be read leaves the store's cap as it is.
 */
export async function stockRunBag(
    save: RunBagSave,
    runBag: RunBagStore,
    moveOut: boolean,
): Promise<void> {
    try {
        runBag.setBagCap(await save.getBagCap());
    } catch {
        /* fresh profile: the store's cap stands */
    }
    await carryBagIntoRun(save, runBag, moveOut);
}

/** What a dojo bout's bag is made of — `DungeonRunService` answers both. */
export interface DojoBagSource {
    /** The open mat / an own-bag spar: a COPY of the home bag. */
    dojoUsesBag(): boolean;
    /** Otherwise the ruleset's fixed kit (`DOJO_KIT` in a `'kit'` spar). */
    dojoArenaRules(): { kit: readonly { itemId: string; qty: number }[] };
}

/**
 * Stock a dojo bout's run bag. The dojo takes NO bag: its rulesets each
 * declare a fixed kit instead, which is the whole point — a belt has to say
 * something about the fighter, and a pocketful of Reviver Seeds says
 * something about the shop.
 *
 * Either way the home bag is only ever READ. The open mat's bag is a copy,
 * so a Reviver Seed spent there is spent out of a duplicate; a kit is made
 * from nothing and goes back to nothing. Neither path has a way back to
 * `pmdBag`: the run inventory is discarded with the mat (the next
 * `startDungeon` empties it), so "a bout writes nothing" holds in both
 * directions.
 */
export async function stockDojoBag(
    save: Pick<CarrySave, 'getBag'>,
    runBag: CarryRunBag,
    source: DojoBagSource,
): Promise<void> {
    if (!source.dojoUsesBag()) {
        for (const item of source.dojoArenaRules().kit) {
            runBag.addInventoryStack(item.itemId, item.qty);
        }
        return;
    }
    try {
        for (const entry of await save.getBag()) {
            for (const stack of splitIntoStacks(entry.itemId, entry.qty, entry.stickyQty)) {
                runBag.addInventoryStack(stack.itemKey, stack.count, stack.sticky);
            }
        }
    } catch {
        /* no bag yet */
    }
}
