import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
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
 * Real progress is any one of:
 *
 * - a story beat past the tutorial (`TUTORIAL_BEATS` are the two a skip
 *   marks, and the full tutorial marks too);
 * - a dungeon cleared other than the tutorial floor;
 * - a roster above the starting grant (the quiz starter and the partner);
 * - Poké (on hand plus banked) or rank points above what the tutorial pays.
 *
 * The thresholds are `SAVE_SYNC.freshSave`. Erring towards "progress" is the
 * safe side: two saves with progress are put to the player, never pushed
 * over each other by a clock.
 *
 * TODO(api-time): api-time's ticket refusing a fresh-over-mature PUT defines
 * the same rule in `@singularity/pmd-contracts`. When it lands, this file
 * re-exports that helper rather than keep its own copy: a rule the client and
 * the server each hold is one that will eventually disagree with itself
 * (`save-content.ts` says the same about `canonicalJson`).
 */

/** The beats the tutorial marks, played or skipped (`TutorialSkipService`): not progress. */
export const TUTORIAL_BEATS: ReadonlySet<string> = new Set(['spine.act1.awakening', 'spine.act1.tutorial']);

/** The tutorial floor's dungeon id (`TUTORIAL_DUNGEON_ID`, pinned equal by `tutorial.config.spec.ts`). */
export const TUTORIAL_DUNGEON_IDS: ReadonlySet<string> = new Set(['tiny-woods-tutorial']);

/** A save's progress, counted: what `hasRealProgress` weighs, and what a spec can read. */
export interface SaveProgress {
    /** Story beats set, other than the tutorial's. */
    readonly beatsPastTutorial: number;
    /** Dungeons cleared, other than the tutorial floor. */
    readonly dungeonsCleared: number;
    /** Pokémon on the roster. */
    readonly roster: number;
    /** Poké on hand plus banked. */
    readonly poke: number;
    readonly rankPoints: number;
}

/** Count `blob`'s progress. Read defensively: the story record is loose on the wire. */
export function saveProgress(blob: PmdSaveBlob): SaveProgress {
    const beats = isRecord(blob.profile.story) && isRecord(blob.profile.story.beats) ? blob.profile.story.beats : {};
    return {
        beatsPastTutorial: Object.entries(beats).filter(([beat, set]) => set === true && !TUTORIAL_BEATS.has(beat)).length,
        dungeonsCleared: new Set(blob.progress.clearedIds.filter(id => !TUTORIAL_DUNGEON_IDS.has(id))).size,
        roster: blob.roster.length,
        poke: blob.profile.money + (blob.profile.bankMoney ?? 0),
        rankPoints: blob.profile.rankPoints,
    };
}

/** True when `blob` holds anything a new game does not: see the file's doc. */
export function hasRealProgress(blob: PmdSaveBlob): boolean {
    const progress = saveProgress(blob);
    const fresh = SAVE_SYNC.freshSave;
    return (
        progress.beatsPastTutorial > 0 ||
        progress.dungeonsCleared > 0 ||
        progress.roster > fresh.rosterMax ||
        progress.poke > fresh.pokeMax ||
        progress.rankPoints > fresh.rankPointsMax
    );
}

/**
 * Would pushing (or keeping) `local` silently throw `other` away? True when
 * `other` has real progress and `local` has none: a fresh save, whatever its
 * clock says, never replaces a save with progress without the player's say.
 */
export function freshOverMature(local: PmdSaveBlob, other: PmdSaveBlob): boolean {
    return hasRealProgress(other) && !hasRealProgress(local);
}
