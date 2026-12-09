import { TUTORIAL_SKIP_ACTIVITY, type PmdRunState } from '../database/database.service';

/**
 * Suspended runs across a cloud restore (Discord report 2026-12-09, user 696:
 * Rest and leave on Sky Tower, the page closed, the cloud-save prompt on
 * return, "Use the cloud save", and the run and its whole bag were gone).
 *
 * A parked run (`pmdRunState`, written by Rest, a floor quicksave or a
 * reload mid-run) lives on this device only: the save blob has no field for
 * it, so no cloud copy ever holds one. The run's bag is IN that row, because
 * entering a dungeon moves the home bag into the run (`carryBagIntoRun`).
 * `SaveService.importBlob` used to clear every row before writing the cloud
 * copy, so a restore of the player's own save threw the run and its bag away
 * without a word.
 *
 * The rule now: a restore of the SAME account's save (`SyncService` decides,
 * the condition known recipes and play time are kept under) keeps this
 * device's plain parked runs. A run the cloud never had is not something the
 * cloud copy can be "newer" than. What is still replaced whole:
 *
 * - another account's save, a guest's, or a restore left pending: nothing of
 *   the old save is carried into a different one;
 * - a run frozen awaiting rescue (`awaiting-rescue`): its settlement receipts
 *   live in the profile and storage the restore replaces, so keeping the run
 *   over another copy of them could settle it twice (765201338);
 * - the tutorial's own recovery row (`tutorialSkipSettlement`).
 *
 * `accepted` is the hook for the server copy (a follow-up: the run state
 * riding the save needs a contract field, because RxDB validates in
 * production and an older client would refuse an unknown key). Until then it
 * is always empty: no run has ever reached the server.
 */

/** A row a same-account restore keeps: a plain parked run, nothing that settles through the profile. */
export function isKeepableSuspendedRun(row: Pick<PmdRunState, 'id' | 'dungeonId' | 'status' | 'tutorialSkipSettlement'>): boolean {
    return (
        row.status === 'active' &&
        !row.tutorialSkipSettlement &&
        row.id !== TUTORIAL_SKIP_ACTIVITY &&
        row.dungeonId !== TUTORIAL_SKIP_ACTIVITY
    );
}

/** One run's identity at one moment: the activity it is parked under and when it was written. */
export function suspendedRunKey(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): string {
    return `${row.dungeonId}@${row.updatedAt}`;
}

/**
 * The parked runs a same-account restore leaves on the device, out of the
 * rows it holds now: every keepable run (`isKeepableSuspendedRun`) except one
 * the server has already been told about (`accepted`, by `suspendedRunKey`),
 * which is the server copy's to keep or end.
 */
export function suspendedRunsToKeep<T extends PmdRunState>(local: readonly T[], accepted: ReadonlySet<string> = new Set()): T[] {
    return local.filter(row => isKeepableSuspendedRun(row) && !accepted.has(suspendedRunKey(row)));
}

/** What the sync prompt says about one parked run (`SaveConflict.suspendedRuns`). */
export interface SuspendedRunNote {
    /** The activity it is parked under: a dungeon id, the Pit's or the raid's. */
    readonly dungeonId: string;
    /** The floor it resumes on. */
    readonly floor: number;
    /** Items in its bag, every stack counted. */
    readonly items: number;
    /**
     * Whether it is still there after "Use the cloud save": true for this
     * account's own save, false when the save on the device is a guest's or
     * another account's and the whole of it is replaced.
     */
    readonly keptOnCloudChoice: boolean;
}

export function suspendedRunNote(row: PmdRunState, keptOnCloudChoice: boolean): SuspendedRunNote {
    return {
        dungeonId: row.dungeonId,
        floor: row.floorNumber,
        items: row.inventory.reduce((sum, stack) => sum + Math.max(0, stack.count), 0),
        keptOnCloudChoice,
    };
}
