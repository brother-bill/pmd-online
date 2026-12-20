/**
 * The mission-doc id prefixes of a player rescue (doc 05 §4, doc 16).
 * Here rather than in `rescue.service.ts`, which re-exports them, because
 * the save's ledger pruning (`claimed-history.ts`) reads them too, and the
 * platform does not import a feature.
 */

/** A rescue claimed off the Rescue Post: `player-rescue-<job id>`. */
export const RESCUE_MISSION_PREFIX = 'player-rescue-';

/**
 * A rescue taken off an SOS CODE (doc 16 tier 3): `player-rescue-code-<code>`.
 * It shares the board prefix, so test for this one first.
 */
export const RESCUE_CODE_MISSION_PREFIX = 'player-rescue-code-';

/**
 * A player rescue's mission id: an SOS off the Rescue Post or typed in as a
 * code (the code prefix shares the board's). A daily notice of type
 * `rescue` is an NPC client's job, not a player's, and is not one.
 */
export function isPlayerRescueMissionId(id: string): boolean {
    return id.startsWith(RESCUE_MISSION_PREFIX);
}

/**
 * The player rescues among `active` (the jobs not yet claimed), which
 * `BOARD.maxAcceptedRescues` caps.
 */
export function countActiveRescues(active: readonly { id: string }[]): number {
    return active.filter(doc => isPlayerRescueMissionId(doc.id)).length;
}
