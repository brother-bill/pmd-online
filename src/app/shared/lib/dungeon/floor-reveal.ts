/**
 * Does the player know how deep a dungeon is? (Owner, playtest 2026-11-03,
 * doc 69 §4 [P] 2 and §3 [B].)
 *
 * "The number of floors + boss floor shouldn't be revealed until after the
 * first completion of the dungeon." The ONE rule every surface that states a
 * dungeon's depth reads: the gate's Floors tile (`gate-info.ts`) and the
 * in-dungeon floor pill's "Floor 1/X" denominator. A run that has no fixed
 * depth to hide (the Pit, a raid, a dojo bout) never asks.
 *
 * The local player's own clear decides, as the wildlife reveal does
 * (§4.1): in a party nobody learns a depth from a teammate's record, and no
 * peer data is needed.
 */
export interface FloorRevealReads {
    /** `ProgressService.isCleared`: the local save's first clear. */
    isCleared(dungeonId: string): boolean;
}

/** True once the player has cleared this dungeon at least once. */
export function floorCountKnown(dungeonId: string, reads: FloorRevealReads): boolean {
    return reads.isCleared(dungeonId);
}

/**
 * The same rule for a caller that already holds the cleared flag (a gate
 * row carries `cleared`): one name, so a search for the rule finds both.
 */
export function revealsFloorCount(cleared: boolean): boolean {
    return cleared;
}

/** What `revealedFloorTotal` needs about the run. */
export interface FloorRevealRun {
    /** The local save has cleared this run's dungeon. */
    readonly cleared: boolean;
    /** The tutorial's two floors are the whole of it and hide nothing. */
    readonly tutorial: boolean;
}

/**
 * A run's floor total (boss floor included) as the HUD pill may state it:
 * the total once the dungeon is cleared (or in the tutorial), else null, so
 * the pill reads "Floor 2" rather than "Floor 2/5". Null stays null (a run
 * with no fixed depth).
 */
export function revealedFloorTotal(total: number | null, run: FloorRevealRun): number | null {
    if (total === null) return null;
    return run.tutorial || revealsFloorCount(run.cleared) ? total : null;
}

/**
 * A story descent's length beside the dungeon's full depth (doc 69 D16,
 * doc 71 §15 items 3 and 4): "Story: 20 of 57 floors". The descent's own
 * length is what the story run walks, so it always shows; the full depth
 * (`def.floors + 1`, the boss floor counted) is the dungeon's, and stays
 * hidden by the rule above until the first clear (`total: null`).
 */
export function revealedStoryDepth(
    storyFloors: number,
    fullDepth: number,
    cleared: boolean,
): { readonly story: number; readonly total: number | null } {
    return { story: storyFloors, total: revealsFloorCount(cleared) ? fullDepth : null };
}
