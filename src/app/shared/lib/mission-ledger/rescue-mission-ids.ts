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
 * The `progress` flag of a board rescue whose completion the server refused
 * with `claim-expired`, and that has not been claimed again since. Written by
 * `RescueConfirmService`. `progress` is an open record of booleans, so it is
 * saved and synced without a schema version.
 */
export const RESCUE_CLAIM_LAPSED = 'claimLapsed';

/** Whether sending this rescue's completion again can only be refused again. */
export function rescueClaimLapsed(doc: { progress?: Record<string, boolean> }): boolean {
    return doc.progress?.[RESCUE_CLAIM_LAPSED] === true;
}

/**
 * Whether a job takes one of the places the board's caps count
 * (`BOARD.maxAcceptedMissions`, `BOARD.maxAcceptedRescues`): one not turned
 * in yet, except a FINISHED player rescue. That one rides no more runs and
 * only waits for the guild to confirm it, which can take a while (no
 * connection, a claim to make again, a day's limit) and which the rescuer
 * can neither hurry nor give up. Four of them used to keep a rescuer from
 * taking any other (reported 2026-12-26). A finished daily job or story
 * quest still counts: the square turns it in on arrival.
 */
export function holdsJobPlace(doc: { id: string; status: string }): boolean {
    if (doc.status === 'claimed') return false;
    return !(doc.status === 'completed' && isPlayerRescueMissionId(doc.id));
}

/**
 * The player rescues among `active` (the jobs that hold a place,
 * `holdsJobPlace`), which `BOARD.maxAcceptedRescues` caps.
 */
export function countActiveRescues(active: readonly { id: string }[]): number {
    return active.filter(doc => isPlayerRescueMissionId(doc.id)).length;
}
