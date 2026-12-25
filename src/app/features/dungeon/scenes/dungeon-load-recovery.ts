import type { PmdRunState } from '../../../core/services/database/database.service';
import { runLootKey } from '../../../core/services/save/run-loot-round';
import type { DungeonLoadRecoveryActions } from '../../../core/services/scene/dungeon-floor-entry.service';
import { PIT_ID } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';

/**
 * The id a run is saved under: `DungeonScene.quicksaveRun` writes it, and a
 * failed entry's Return to town clears it. Pit saves park under the PIT id,
 * not the current segment skin; raids likewise park under RAID_ID rather
 * than the dungeon whose skin they borrowed — otherwise a parked raid and a
 * parked expedition in that same dungeon would collide on one doc id.
 */
export function savedRunIdFor(run: { isPit(): boolean; raidWeekKey(): string | null }, def: { id: string }): string {
    return run.isPit() ? PIT_ID : run.raidWeekKey() ? RAID_ID : def.id;
}

/**
 * How a run's entry build came about, decided at the run's first visit and
 * kept across Try again (#6007):
 *
 * - `'fresh'`: the run starts here. The home bag was carried in and saved
 *   with the run straight after (the entry save, `CarriedBag`), so giving up
 *   puts that bag back home and the saved run goes: as if the player never
 *   left.
 * - `'resumed'`: a saved run came back (the board's Resume, a reload, a
 *   party's own rejoin). Giving up leaves it saved, where the expedition
 *   board offers it again; its bag is never merged.
 * - `'follower'`: a teammate's run, followed. Giving up is the Rest door
 *   (`DungeonScene.leaveSceneToTown`): the run stays saved, and this session
 *   is never pulled back into it (`DungeonRunService.leftThisSession`). No
 *   Try again: the party is on its own floor by then, and a rebuild from
 *   this client's save would land on another (the split doc 10 §2 warns of).
 */
export type DungeonEntryKind = 'fresh' | 'resumed' | 'follower';

/** The run, as the entry kind reads it: `DungeonRunService` satisfies it. */
export interface DungeonEntryRun {
    isFollowingParty?(): boolean;
    hasResume?(): boolean;
}

/** Read before the build consumes the resume (`consumeResume`), so in `onPreload`. */
export function dungeonEntryKind(run: DungeonEntryRun): DungeonEntryKind {
    if (run.isFollowingParty?.()) return 'follower';
    return run.hasResume?.() ? 'resumed' : 'fresh';
}

/** One home-bag row, as `SaveService.returnLootToBag` takes it. */
export interface RecoveredBagRow {
    itemId: string;
    qty: number;
    stickyQty: number;
}

/**
 * A saved run's bag stacks, back as home-bag rows: one row per item, stuck
 * copies counted, in the order the items first appear. The bag goes home as
 * it left, stuck copies still stuck: the player never entered.
 */
export function savedBagRows(stacks: readonly { itemKey: string; count: number; sticky?: boolean }[]): RecoveredBagRow[] {
    const rows = new Map<string, RecoveredBagRow>();
    for (const stack of stacks) {
        if (stack.count <= 0) continue;
        const row = rows.get(stack.itemKey) ?? { itemId: stack.itemKey, qty: 0, stickyQty: 0 };
        row.qty += stack.count;
        if (stack.sticky) row.stickyQty += stack.count;
        rows.set(stack.itemKey, row);
    }
    return [...rows.values()];
}

/** What the recovery reads and writes through: the dungeon scene's services. */
export interface DungeonLoadRecoveryHost {
    /** The id the run is saved under, the same one `quicksaveRun` writes; null with no run. */
    savedRunId(): string | null;
    runSeed(): number;
    getRunState(id: string): Promise<PmdRunState | null>;
    clearRunState(id: string): Promise<void>;
    /** `SaveService.returnLootToBag`: bag first, overspill to storage, as a walk-out. */
    returnLootToBag(rows: RecoveredBagRow[], runKey: string): Promise<unknown>;
    /** Which of this save's runs on its seed the saved run is (`SaveService.runLootRound`). */
    lootRound(saved: PmdRunState): Promise<number>;
    /** A carry no saved run holds goes home now, awaited (`CarriedBag.returnUnsaved`). */
    settleCarry(): Promise<void>;
    /** Arm the run's resume from its saved state (`DungeonRunService.resumeSaved`). */
    resumeSaved(state: PmdRunState): void;
    /** Build the dungeon again: this scene restarted, with `kind` kept for the next visit. */
    restart(kind: DungeonEntryKind): void;
    /** Put the card's buttons back: Try again could not start. */
    stallAgain(): void;
    endRun(): void;
    /** To the square (`DungeonScene.changeScene`). */
    toTown(): void;
    report(where: string, error: unknown): void;
}

/**
 * The way out of a run's entry build that throws or hangs (#6007): what the
 * dungeon's own card offers as Try again and Return to town
 * (`DungeonFloorEntryService.begin`). Dojo bouts and the tutorial keep the
 * handoff's card (Main menu): they never save a run to come back to.
 *
 * Both answers start from the run the entry saved, when there is one, read
 * when the button is pressed rather than remembered: the entry save may land
 * after the build has already thrown.
 */
export class DungeonLoadRecovery {
    constructor(
        private readonly kind: DungeonEntryKind,
        private readonly host: DungeonLoadRecoveryHost,
    ) {}

    /** The card's two buttons. A follower gets Return to town only. */
    actions(): DungeonLoadRecoveryActions {
        const exit = (): void => void this.exit();
        if (this.kind === 'follower') return { exit };
        return { retry: () => void this.retry(), exit };
    }

    /**
     * Try again: the dungeon scene again, on the run as it was saved at
     * entry (same seed, the bag already in it), through the run's resume.
     * The next entry carries only what is in the home bag then, so nothing
     * is in two places. With no saved run (the build failed before the
     * carry, or the entry save failed and the carry went home) it is a
     * fresh entry again. A save that cannot be READ starts nothing: a fresh
     * entry over a run that holds the bag would save an empty one over it.
     */
    async retry(): Promise<void> {
        let saved: PmdRunState | null;
        try {
            // A held carry (an entry save that wrote nothing) goes home
            // before the next entry reads the home bag, rather than racing
            // the shutdown's.
            await this.host.settleCarry();
            saved = await this.savedRun();
        } catch (error) {
            this.host.report('dungeon/load-retry', error);
            this.host.stallAgain();
            return;
        }
        if (saved) this.host.resumeSaved(saved);
        this.host.restart(this.kind);
    }

    /**
     * Return to town. On a fresh entry the saved run's bag goes back into
     * the home bag (overspill to storage, as a walk-out) and that saved run
     * is cleared. A resumed or followed run stays saved. Either way the run
     * ends and the player stands in the square; a write that fails is
     * reported and never keeps them in the dungeon. The scene's shutdown on
     * the way sends home any carry no saved run holds.
     */
    async exit(): Promise<void> {
        if (this.kind === 'fresh') {
            try {
                await this.unpackFreshEntry();
            } catch (error) {
                this.host.report('dungeon/load-exit', error);
            }
        }
        this.host.endRun();
        this.host.toTown();
    }

    /**
     * The bag goes home BEFORE the saved run is cleared: a failure between
     * the two leaves a run on the board, never a bag in neither place.
     */
    private async unpackFreshEntry(): Promise<void> {
        const saved = await this.savedRun();
        const id = this.host.savedRunId();
        if (!saved || !id) return;
        const runKey = runLootKey(`load:${id}`, saved.runSeed, await this.host.lootRound(saved));
        await this.host.returnLootToBag(savedBagRows(saved.inventory), runKey);
        await this.host.clearRunState(id);
    }

    /** This run's saved state: under its id AND on its seed, never another run parked there. */
    private async savedRun(): Promise<PmdRunState | null> {
        const id = this.host.savedRunId();
        if (!id) return null;
        const state = await this.host.getRunState(id);
        return state && state.runSeed === this.host.runSeed() ? state : null;
    }
}
