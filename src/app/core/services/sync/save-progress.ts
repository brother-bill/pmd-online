import {
    SAVE_ERRORS,
    SAVE_TUTORIAL_STORY_BEATS,
    SaveFreshOverProgressResponseSchema,
    hasRealSaveProgress,
    type PmdSaveBlob,
    type SaveFreshOverProgressResponse,
} from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * "Has this save made real progress?", the one answer every save decision
 * asks (Discord report, user 842, 2026-12-04).
 *
 * The player cleared the site's data, started a new game as a guest with the
 * tutorial skipped, and signed in: that guest save was adopted by the account
 * and pushed over a cloud save with 33 Pokémon, because a game started after
 * the last cloud push looks newer to a clock. Clocks say which save was
 * touched last, not which one holds the player's game. This says the second.
 *
 * The rule is `hasRealSaveProgress` in `@singularity/pmd-contracts`, the one
 * api-time refuses a fresh-over-progress PUT with (409
 * `save.freshOverProgress`, api-time #773). The client keeps no copy and no
 * thresholds of its own: a rule the client and the server each hold is one
 * that will eventually disagree with itself, and a disagreement here is a
 * push the client thinks is fine and the server refuses (`isFreshOverProgress`
 * is how the sync service recognizes that refusal when it comes anyway).
 *
 * In short (the contract's docblock is the definition): a story beat past the
 * tutorial in a campaign behind the first dungeon, any dungeon cleared, a
 * roster above the starting grant's two, or Poké on hand plus banked above
 * the tutorial's 300.
 */

/** The beats the tutorial marks, played or skipped (`TutorialSkipService`): not progress. */
export const TUTORIAL_BEATS: ReadonlySet<string> = new Set(SAVE_TUTORIAL_STORY_BEATS);

/** True when `blob` holds anything a new game does not: see the file's doc. */
export function hasRealProgress(blob: PmdSaveBlob): boolean {
    return hasRealSaveProgress(blob);
}

/**
 * Would pushing (or keeping) `local` silently throw `other` away? True when
 * `other` has real progress and `local` has none: a fresh save, whatever its
 * clock says, never replaces a save with progress without the player's say.
 * The client's side of api-time's 409 `save.freshOverProgress`.
 */
export function freshOverMature(local: PmdSaveBlob, other: PmdSaveBlob): boolean {
    return hasRealProgress(other) && !hasRealProgress(local);
}

/** Is a 409's body api-time's `save.freshOverProgress` refusal, whether or not the rest of it reads? */
export function isFreshOverProgress(body: unknown): boolean {
    return isRecord(body) && (body['code'] === SAVE_ERRORS.freshOverProgress || body['message'] === SAVE_ERRORS.freshOverProgress);
}

/** The refusal's body, read whole (the stored save, its revision, both summaries), or null. */
export function readFreshOverProgress(body: unknown): SaveFreshOverProgressResponse | null {
    const parsed = SaveFreshOverProgressResponseSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}
