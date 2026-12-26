/**
 * When a story clock lets its beat in, as an instant: what the Dungeon
 * Gate's banner and the Team Log's Story page tell the player in their own
 * time (Discord 2026-12-25: a player waited for the Long Walk at the wrong
 * hour, because "at sunset" named no time they could read).
 *
 * This states `clockAllows` (`campaign.ts`) as a time and never replaces it:
 * the first instant whose game day (or evening, `duskKey`) is later than the
 * one the anchor played on. It is built from the stored day and New York's
 * own zone rules (`game-day.ts` in pmd-contracts), so it reads no clock at
 * all, and it is exact across a clock change. Pure.
 */
import { gameCivilMinutes, gameDayStart, nextGameDayRollover } from '@singularity/pmd-contracts';
import type { StoryClockGate } from './campaign';
import { STORY_DUSK_MINUTE } from './story-dusk';

/** The first instant `clock` opens for an anchor that played on `playedOn`, or null when that is not a real day. */
export function clockOpensAt(clock: StoryClockGate, playedOn: string): Date | null {
    const played = gameDayStart(playedOn);
    if (!played) return null;
    const nextDay = nextGameDayRollover(played);
    if (clock.kind !== 'next-dusk') return nextDay;
    // New York changes its clocks at 02:00, the moment a game day starts, so
    // the wall clock runs evenly from there to that day's dusk.
    return new Date(nextDay.getTime() + (STORY_DUSK_MINUTE - gameCivilMinutes(nextDay)) * 60_000);
}
