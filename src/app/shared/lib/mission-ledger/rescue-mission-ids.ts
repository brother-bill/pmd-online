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
