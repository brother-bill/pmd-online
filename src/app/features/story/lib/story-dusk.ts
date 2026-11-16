/**
 * The story's evening (doc 70 §15.3: "The Long Walk plays at the next
 * dusk"): which evening an instant belongs to, as a `YYYY-MM-DD` key.
 *
 * An evening starts at the lighting cycle's `dusk` keyframe
 * (`BALANCE.lighting.keyframes`, 19:00) on the New York wall clock, the
 * same clock the sky is drawn on (`lightingAtTime`, owner #1453), and runs
 * until the next one. Its key is the civil date that dusk fell on, so:
 *
 * - noon on the 3rd is still the evening of the 2nd (`2026-11-02`), and the
 *   next dusk, 19:00 on the 3rd, starts `2026-11-03`;
 * - 21:00 on the 3rd and 01:30 on the 4th are both the evening of the 3rd.
 *
 * A `next-dusk` story clock (`campaign.ts`) is due once the current evening's
 * key is later than the one its anchor played in, which is exactly "the
 * first dusk after it played". Built from `gameDayKey` and
 * `gameCivilMinutes`, never from a fixed UTC offset, so it is exact across
 * New York's clock changes. Pure: the instant is always an argument.
 */
import { GAME_DAY_RULE, gameCivilMinutes, gameDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { previousGameDay } from './jirachi-week';

/** The minute of the New York day at which dusk begins (the lighting keyframe). */
export const STORY_DUSK_MINUTE: number =
    BALANCE.lighting.keyframes.find(frame => frame.phase === 'dusk')?.minute ?? 19 * 60;

/** The evening `instant` belongs to: the civil date of the last dusk at or before it. */
export function duskKey(instant: Date): string {
    const minute = gameCivilMinutes(instant);
    const day = gameDayKey(instant);
    // From dusk to midnight the civil date is the evening's; from midnight to
    // the game day's 02:00 start, `gameDayKey` already answers the date
    // before, which is that same evening.
    if (minute >= STORY_DUSK_MINUTE || minute < GAME_DAY_RULE.startHour * 60) return day;
    // Daytime: still the evening before.
    return previousGameDay(day);
}

/** Is it evening now (dusk or later, before the next morning's 05:00 dawn)? For staging only. */
export function isEveningAt(instant: Date): boolean {
    const minute = gameCivilMinutes(instant);
    const dawn = BALANCE.lighting.keyframes.find(frame => frame.phase === 'dawn')?.minute ?? 5 * 60;
    return minute >= STORY_DUSK_MINUTE || minute < dawn;
}

/** Is it night (the `night` keyframe, 21:00, until the 05:00 dawn)? Noctowl's rule (doc 70 A3-2b). */
export function isNightAt(instant: Date): boolean {
    const minute = gameCivilMinutes(instant);
    const night = BALANCE.lighting.keyframes.find(frame => frame.phase === 'night')?.minute ?? 21 * 60;
    const dawn = BALANCE.lighting.keyframes.find(frame => frame.phase === 'dawn')?.minute ?? 5 * 60;
    return minute >= night || minute < dawn;
}
