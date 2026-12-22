import type { PmdRunState } from '../../../../core/services/database/database.service';
import { savedBagRows } from '../../scenes/dungeon-load-recovery';

/**
 * A parked run is never dropped in silence (Discord report 2026-12-09: "I got
 * disconnected 3 times in a row and got asked to replay it, but the last time
 * I didn't get asked to replay and lost all my bag"; the third bag loss in a
 * week, #6247 the second).
 *
 * Entering a dungeon MOVES the home bag into the run (`carryBagIntoRun`), and
 * until the run ends that bag lives in one place only: its parked row
 * (`pmdRunState`, written at every floor and by a Rest). So every way a
 * parked row can go is a way the bag can go, and each now has a rule here:
 *
 * - **A row that cannot come back** (`unresumableReason`): a dungeon this
 *   build no longer has, or a story run whose scene has already played. The
 *   expedition board used to clear these with nothing said, bag and Poké
 *   included. Now the bag goes back to the home bag (overspill to storage)
 *   and the Poké to the wallet, and the player is told.
 * - **A new entry while a run is unfinished** (`unfinishedRunBefore`): the
 *   gate resumed a run parked in the SAME dungeon, but set out into any other
 *   one without a word, with the bag still parked elsewhere and an empty
 *   home bag in hand. Now the gate offers the unfinished run first.
 * - **A fresh entry over a saved row** (`entryOverParked`): the scene's
 *   backstop, for a build that reaches the entry save with no resume armed
 *   while a row is saved under its id. That save would overwrite the row, and
 *   the bag in it. The same run (same seed) is resumed instead; another run's
 *   bag is handed back before the overwrite.
 */

/** Why a parked run cannot be resumed. */
export type UnresumableReason = 'unknown-dungeon' | 'story-spent';

/** What the board knows about one parked run, read off the registries and the story. */
export interface ParkedRunFacts {
    /** A story run (R73), parked under its own id. */
    readonly story: boolean;
    /** That story run's beat is already recorded: its scene has played. */
    readonly storySpent: boolean;
    /** The Pit or the raid, which park under ids no registry dungeon has. */
    readonly special: boolean;
    /** The dungeon registry still has this id. */
    readonly knownDungeon: boolean;
}

/** Null when the run can be resumed; otherwise why not. */
export function unresumableReason(facts: ParkedRunFacts): UnresumableReason | null {
    if (facts.story) return facts.storySpent ? 'story-spent' : null;
    if (facts.special || facts.knownDungeon) return null;
    return 'unknown-dungeon';
}

/** Items in a parked run's bag, every stack counted. */
export function parkedItemCount(state: Pick<PmdRunState, 'inventory'>): number {
    return state.inventory.reduce((sum, stack) => sum + Math.max(0, stack.count), 0);
}

/**
 * The unfinished run a new entry into `targetId` offers first: the newest
 * parked run under another id that is not frozen awaiting rescue (an SOS has
 * its own gate, which refuses the entry). `states` come newest first, as
 * `DatabaseService.listRunStates` returns them. A run parked under
 * `targetId` itself is not this: the gate resumes that one as it always has.
 */
export function unfinishedRunBefore(states: readonly PmdRunState[], targetId: string): PmdRunState | null {
    return states.find(state => state.status === 'active' && state.dungeonId !== targetId) ?? null;
}

/**
 * What a fresh entry does about the row already saved under its id, read
 * just before its entry save would overwrite it:
 *
 * - `'none'`: nothing saved there, or a run frozen awaiting rescue (the
 *   gate refuses an entry over one; its receipts are not this code's to
 *   touch).
 * - `'adopt'`: the same run (same seed). Its resume was lost on the way
 *   here, so it is armed again from the row, bag and all.
 * - `'return'`: another run. Its bag and Poké go home before the row is
 *   replaced.
 */
export type EntryOverParked = 'none' | 'adopt' | 'return';

export function entryOverParked(saved: Pick<PmdRunState, 'status' | 'runSeed'> | null, runSeed: number): EntryOverParked {
    if (!saved || saved.status !== 'active') return 'none';
    return saved.runSeed === runSeed ? 'adopt' : 'return';
}

/** The ledger key a handed-back parked bag's overspill grants go under: one per run, so a retry cannot pay twice. */
export function parkedReturnKey(reason: UnresumableReason | 'overwritten', state: Pick<PmdRunState, 'dungeonId' | 'runSeed'>): string {
    return `parked-${reason}:${state.dungeonId}:${state.runSeed}`;
}

/** The three writes that hand a parked run's goods back: `SaveService` and `DatabaseService` answer them. */
export interface ParkedReturnPort {
    /** `SaveService.returnLootToBag`: the home bag first, then storage, then the grant ledger. */
    returnLootToBag(rows: { itemId: string; qty: number; stickyQty: number }[], runKey: string): Promise<unknown>;
    /** `SaveService.creditParkedRunMoney`: the wallet, once per parked row. */
    creditParkedRunMoney(state: PmdRunState): Promise<unknown>;
    clearRunState(dungeonId: string): Promise<void>;
}

/**
 * Hand a parked run's goods back and retire its row: the bag to the home bag
 * (stuck copies freed, as on every way out of a dungeon), its run-locked Poké
 * to the wallet, and only then the row cleared, so a failure in between
 * leaves the run where it was rather than its bag nowhere. The Poké is
 * credited with a receipt, so the retry after a failed clear pays none of it
 * again. What came back, for the message that says so: on a retry too, whose
 * first pass threw before it could say anything.
 */
export async function returnParkedGoods(
    state: PmdRunState,
    reason: UnresumableReason | 'overwritten',
    port: ParkedReturnPort,
): Promise<{ items: number; money: number }> {
    const rows = savedBagRows(state.inventory).map(row => ({ ...row, stickyQty: 0 }));
    const money = Math.max(0, state.money ?? 0);
    if (rows.length > 0) await port.returnLootToBag(rows, parkedReturnKey(reason, state));
    if (money > 0) await port.creditParkedRunMoney(state);
    await port.clearRunState(state.dungeonId);
    return { items: parkedItemCount(state), money };
}
