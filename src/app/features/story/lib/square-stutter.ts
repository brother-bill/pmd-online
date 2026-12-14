/**
 * The square's rare repeat stutter (doc 70 §3 A3-0a, §14 item 3): after
 * "The square skips" (A3-0a) has played, the day cycle keeps stuttering,
 * rarely and briefly, at most once a square visit and never during a scene,
 * until A3-2a writes `act3.offer` (the two Keepers stop pulling).
 *
 * Pure: reads a story snapshot of the player's own save (a beat witnessed in
 * someone else's party does not count) and a [0, 1) presentation stream the
 * caller passes in, never the gameplay RNG (`rng.ts`). Nothing about it goes
 * on the wire: each client rolls its own visit. The square arms the timer
 * and mounts the look (`square-stutter-look.ts`); this only says whether,
 * and when.
 */
import type { StoryCampaign, StorySnapshot } from './campaign';
import { isCampaignActive } from './campaign';
import { ACT3_BEATS } from './campaigns/act3.campaign';
import { BALANCE } from '../../../shared/config/balance.config';

/** The beat that starts the repeat stutter: A3-0a itself. */
export const SQUARE_STUTTER_STARTS = ACT3_BEATS.squareSkips;
/** The beat that ends it: A3-2a, "the square's stutter stops from this beat on". */
export const SQUARE_STUTTER_ENDS = ACT3_BEATS.offer;

/** The two numbers a visit's roll reads (`BALANCE.squareStutter`). */
export interface SquareStutterOdds {
    readonly chance: number;
    readonly delayMs: { readonly min: number; readonly max: number };
}

/** This visit's stutter: it fires `delayMs` after the square is entered. */
export interface SquareStutterPlan {
    readonly delayMs: number;
}

/** Is the square stuttering in this story? Act 3 active, A3-0a played, A3-2a not. */
export function squareStutterActive(campaign: StoryCampaign, snapshot: StorySnapshot): boolean {
    if (!isCampaignActive(campaign, snapshot)) return false;
    if (snapshot.beats.has(SQUARE_STUTTER_ENDS)) return false;
    return snapshot.beats.has(SQUARE_STUTTER_STARTS);
}

/**
 * One visit's roll: null (no stutter this visit) or after what delay. Draws
 * one value from `random` for the chance, and one more for the delay when
 * the chance hits.
 */
export function rollSquareStutter(random: () => number, odds: SquareStutterOdds = BALANCE.squareStutter): SquareStutterPlan | null {
    if (!(random() < odds.chance)) return null;
    const { min, max } = odds.delayMs;
    const share = Math.min(Math.max(random(), 0), 1);
    return { delayMs: Math.round(min + (max - min) * share) };
}

/** Whether this square visit gets a stutter, and after what delay: null outside the window or on a miss. */
export function squareStutterForVisit(
    campaign: StoryCampaign,
    snapshot: StorySnapshot,
    random: () => number,
    odds: SquareStutterOdds = BALANCE.squareStutter,
): SquareStutterPlan | null {
    return squareStutterActive(campaign, snapshot) ? rollSquareStutter(random, odds) : null;
}
