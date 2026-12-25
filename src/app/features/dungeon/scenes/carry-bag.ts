import type { BagRow } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { bagLimitRoom, gatherPiles, splitIntoStacks, type ItemStack } from '../../../shared/lib/items/item-stacking';
import { mintId } from '../../../shared/lib/util/mint-id';

/** The two save calls the carry makes — `SaveService` satisfies it. */
export interface CarrySave {
    getBag(): Promise<BagRow[]>;
    removeFromBag(itemId: string, qty: number, opts: { includeSticky?: boolean }): Promise<boolean>;
}

/** The run bag as the carry uses it — `DungeonTurnStore` satisfies it. */
export interface CarryRunBag {
    inventory(): readonly ParkedBagRow[];
    addInventoryStack(itemKey: string, count: number, sticky?: boolean): boolean;
}

/**
 * One home-bag row the carry took out, as it left: `stickyQty` of the `qty`
 * were stuck (the carry takes stuck copies first, `splitIntoStacks`). The
 * shape `SaveService.returnLootToBag` takes back.
 */
export interface CarriedRow {
    itemId: string;
    qty: number;
    stickyQty: number;
}

/**
 * The stacks of a row that may go into the run bag: all of it, or with bag
 * limits on (doc 103) as much as the item's limit still admits beside what the
 * run bag holds. `addInventoryStack` takes a stack whole or not at all, so
 * without this a home pile over its limit would stay home to the last copy.
 */
function stacksToCarry(runBag: CarryRunBag, itemId: string, qty: number, stickyQty: number): ItemStack[] {
    return splitIntoStacks(itemId, Math.min(qty, bagLimitRoom(runBag.inventory(), itemId)), stickyQty);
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
 * Each row that did leave home is pushed onto `moved` the moment its removal
 * lands, so a caller still knows what left when a later removal throws
 * (`CarriedBag`).
 *
 * Out of `DungeonScene.initTurnSystem` so a unit spec can drive the real
 * thing (`loot-return.spec.ts`) rather than a copy of it.
 */
export async function carryBagIntoRun(
    save: CarrySave,
    runBag: CarryRunBag,
    moveOut: boolean,
    moved: CarriedRow[] = [],
): Promise<CarriedRow[]> {
    const carried: CarriedRow[] = [];
    for (const entry of await save.getBag()) {
        let taken = 0;
        let stuck = 0;
        for (const stack of stacksToCarry(runBag, entry.itemId, entry.qty, entry.stickyQty)) {
            if (!runBag.addInventoryStack(stack.itemKey, stack.count, stack.sticky)) break;
            taken += stack.count;
            if (stack.sticky) stuck += stack.count;
        }
        if (taken > 0) carried.push({ itemId: entry.itemId, qty: taken, stickyQty: stuck });
    }
    if (!moveOut) return moved;
    for (const entry of carried) {
        // includeSticky: the stuck pile MOVES into the run with the rest of
        // the bag — it is stuck to the bag, not to the hub
        if (await save.removeFromBag(entry.itemId, entry.qty, { includeSticky: true })) moved.push(entry);
    }
    return moved;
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
 *
 * With bag limits on, a limited item's rows come back as one pile
 * (`gatherPiles`): every copy, over the limit or not (doc 103 §7).
 */
export function restoredRunBag(rows: readonly ParkedBagRow[]): ParkedBagRow[] {
    return gatherPiles(rows.map(row => ({
        itemKey: row.itemKey,
        count: row.count,
        ...(row.sticky ? { sticky: true as const } : {}),
    })));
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
    moved: CarriedRow[] = [],
): Promise<CarriedRow[]> {
    await setRankCap(save, runBag);
    return carryBagIntoRun(save, runBag, moveOut, moved);
}

/** The rank's slot cap on the run bag; a profile that cannot be read leaves the cap as it is. */
async function setRankCap(save: RunBagSave, runBag: RunBagStore): Promise<void> {
    try {
        runBag.setBagCap(await save.getBagCap());
    } catch {
        /* fresh profile: the store's cap stands */
    }
}

/**
 * Who answers for the bag a run carried in until that run settles (#6007):
 *
 * - `'save'`: an expedition, a raid, a story run or the Pit, the runs that
 *   save at every floor. The run is saved the moment the bag is in it (the
 *   entry save), so the bag is in the home bag or in a saved run at every
 *   step. The Pit held its carry in memory until 2026-12-10, because it
 *   never saved at a floor, and a reload mid-Pit (an update's Reload now)
 *   lost the whole bag: nothing held it but the page.
 * - `'untracked'`: the tutorial, whose way home carries its own recovery
 *   record (`tutorialSkipSettlement`). The bag moves as it always has.
 * - `'copy'`: no live run to hand the bag back, so it is copied in and
 *   nothing leaves home (`carryBagIntoRun`'s `moveOut: false`).
 * - `'stays'`: a RESUMED Pit run with bag limits on (doc 104 §6). The town bag
 *   is not read: Save & leave, a full bag in town and Resume would be a free
 *   restock on any floor. The Pit has no jobs, which is what a resume carries
 *   the bag in for elsewhere. A first entry carries it as every run does.
 *
 * A dojo bout never carries (`stockDojoBag`), so it is not asked.
 */
export type CarryCustody = 'save' | 'untracked' | 'copy' | 'stays';

/** The run, as the custody rule reads it — `DungeonRunService` satisfies it. */
export interface CarryRun {
    isActive(): boolean;
    isTutorial?(): boolean;
    isPit?(): boolean;
}

export function carryCustodyFor(run: CarryRun, resumed = false): CarryCustody {
    if (!run.isActive()) return 'copy';
    if (run.isTutorial?.()) return 'untracked';
    if (resumed && BALANCE.bagLimits.enabled && run.isPit?.()) return 'stays';
    return 'save';
}

/** The run store as the entry save needs it — `DungeonTurnStore` satisfies it. */
export interface EntryRunBag extends RunBagStore {
    /** Put the run bag back to `stacks` (a carry the save could not hold). */
    restoreInventory(stacks: ParkedBagRow[]): void;
}

/** What `CarriedBag` writes and reports through — the scene's save service and crash reporter. */
export interface CarriedBagHooks {
    /**
     * Put rows back in the home bag (`SaveService.returnLootToBag`). A row
     * whose write failed is asked for again under the same `returnId`, so a
     * part of it that did land is not added twice.
     */
    giveBack(rows: CarriedRow[], returnId: string): Promise<unknown>;
    /** A write that failed: reported, never thrown at the floor build. */
    report(where: string, error: unknown): void;
}

/**
 * How a carry ended: `'saved'` (a saved run holds it), `'returned'` (the save
 * failed and the carry went home), `'held'` (a save that wrote nothing), `'untracked'` (custody `'untracked'`) or `'nothing'` (no
 * row left home, custody `'copy'` and `'stays'` included).
 */
export type CarryOutcome = 'saved' | 'returned' | 'held' | 'untracked' | 'nothing';

/**
 * The bag a run carried in, from the moment it leaves the home bag until a
 * saved run or the run's own settlement holds it (#6007: players lost the
 * whole bag when a floor failed to build after the carry, and the only
 * save was the fire-and-forget quicksave at the END of the build).
 *
 * The invariant: a carried item is in the home bag or in a saved run. For a
 * floor-saving run (`'save'`) the carry and the entry save are two writes
 * back to back, the save awaited. If the save fails the run bag goes back to
 * what it held before the carry and the carried rows go home, so the run
 * goes on without them and nothing is in two places. What is still held when
 * the scene shuts down (a carry whose entry save had not landed, or wrote
 * nothing) goes home then (`returnUnsaved`).
 *
 * No Phaser here, so the ordering is unit-tested (`carry-bag.spec.ts`).
 */
export class CarriedBag {
    /** Rows out of the home bag that no saved run or settlement holds yet. */
    private unsaved: CarriedRow[] = [];
    /** The entry save in flight, with its give-back: what a shutdown waits for. */
    private settling: Promise<unknown> = Promise.resolve();
    /** Each row's `returnId`, minted at its first try. */
    private readonly returnIds = new WeakMap<CarriedRow, string>();

    constructor(private readonly hooks: CarriedBagHooks) {}

    /** What left the home bag that nothing but this holds. */
    outstanding(): readonly CarriedRow[] {
        return this.unsaved;
    }

    /**
     * Stock the run bag (`stockRunBag`) and, for a floor-saving run, save the
     * run before anything else is awaited. `saveRun` resolves true once a
     * saved run holds the bag, false when it wrote nothing (then the carry is
     * held until a settlement or the shutdown). A carry that throws part-way still answers for
     * the rows that did leave.
     */
    async carryIn(
        save: RunBagSave,
        runBag: EntryRunBag,
        custody: CarryCustody,
        saveRun: () => Promise<boolean>,
    ): Promise<CarryOutcome> {
        // A carry nobody settled (a fresh entry over a run that never did)
        // goes home first: the run bag it was in is about to be replaced.
        await this.returnUnsaved();
        if (custody === 'stays') {
            await setRankCap(save, runBag);
            return 'nothing';
        }
        const before = runBag.inventory().map(stack => ({ ...stack }));
        const moved: CarriedRow[] = [];
        try {
            await stockRunBag(save, runBag, custody !== 'copy', moved);
        } catch {
            /* no bag yet; what did leave is in `moved` */
        }
        if (moved.length === 0) return 'nothing';
        if (custody === 'untracked') return 'untracked';
        this.unsaved.push(...moved);
        const entry = this.saveOrReturn(runBag, before, saveRun);
        this.settling = entry.catch(() => undefined);
        return entry;
    }

    private async saveOrReturn(
        runBag: EntryRunBag,
        before: ParkedBagRow[],
        saveRun: () => Promise<boolean>,
    ): Promise<CarryOutcome> {
        try {
            if (!(await saveRun())) return 'held';
            this.release();
            return 'saved';
        } catch (error) {
            this.hooks.report('dungeon/entry-save', error);
        }
        runBag.restoreInventory(before);
        await this.giveBackUnsaved();
        return 'returned';
    }

    /**
     * Something else answers for the carry now: a saved run holds it (a
     * quicksave landed), or the run's own settlement took the run bag over.
     */
    release(): void {
        this.unsaved = [];
    }

    /**
     * The scene is going: whatever no saved run holds goes home. Waits for
     * an entry save in flight first, so a carry is never both saved and
     * given back.
     */
    async returnUnsaved(): Promise<void> {
        await this.settling;
        await this.giveBackUnsaved();
    }

    /**
     * Row by row, each taken out of `unsaved` before its write, so two
     * callers never give the same row back twice and a row whose write
     * failed is the only one kept (for the next try).
     */
    private async giveBackUnsaved(): Promise<void> {
        const rows = this.unsaved;
        this.unsaved = [];
        for (const row of rows) {
            try {
                const returnId = this.returnIds.get(row) ?? mintId();
                this.returnIds.set(row, returnId);
                await this.hooks.giveBack([row], returnId);
            } catch (error) {
                this.unsaved.push(row);
                this.hooks.report('dungeon/carry-give-back', error);
            }
        }
    }
}

/**
 * Stock a seeded run's bag (doc 87 §4.1): the fixed kit and nothing else
 * (`DungeonRunService.seededKit`). The home bag is not even read: it stays
 * in town, so nothing can leave it and nothing can come back to it, and the
 * run bag is thrown away with the run (the next `startDungeon` empties it).
 * Stacked as a saved row would be (`splitIntoStacks`), so a kit row over a
 * stack's size takes the slots it needs.
 */
export function stockSeededKit(runBag: CarryRunBag, kit: readonly { itemId: string; qty: number }[]): void {
    for (const item of kit) {
        for (const stack of stacksToCarry(runBag, item.itemId, item.qty, 0)) {
            if (!runBag.addInventoryStack(stack.itemKey, stack.count, stack.sticky)) return;
        }
    }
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
            for (const stack of stacksToCarry(runBag, entry.itemId, entry.qty, entry.stickyQty)) {
                runBag.addInventoryStack(stack.itemKey, stack.count, stack.sticky);
            }
        }
    } catch {
        /* no bag yet */
    }
}
