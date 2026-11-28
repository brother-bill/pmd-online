import { ACT4_BEATS } from './campaigns/act4.campaign';
import { jirachiDayBeat } from './jirachi-week';

/**
 * The festival's afterglow (owner, R14 point 30: "it would be nice if the
 * lanterns lingered in the pond for the rest of the day or until the user
 * moves onto another plot point. Seeing the lanterns in the sky while
 * fishing would be a very nice detail to add too").
 *
 * A Lantern Festival lingers on the game day it was played, until the beat
 * after it plays: A2-4b (Jirachi's day 4) until day 5, A4-4a until the
 * Long Walk. Both next beats wait for the NEXT game day (a
 * `next-game-day` clock on the festival's beat, which is why the director
 * stamps the day each festival played on, `StoryStateService.clockDays`),
 * so "the rest of the day" and "until the next plot point" are the same
 * span: the afterglow ends at the game day's turn (02:00 New York), or
 * sooner, if a dev tool plays the next beat early.
 *
 * Two places show it: the Landing's pond, where the lanterns still float
 * where they came to rest (`LandingScene`), and the sky over the lake while
 * fishing (`lakeside-sky-lanterns.ts`).
 */

export type FestivalId = 'act2' | 'act4';

/** Each festival's beat and the beat that ends its afterglow, the later festival first. */
export const FESTIVAL_AFTERGLOWS: readonly { festival: FestivalId; beat: string; next: string }[] = [
    { festival: 'act4', beat: ACT4_BEATS.festival, next: ACT4_BEATS.walk },
    { festival: 'act2', beat: jirachiDayBeat(4), next: jirachiDayBeat(5) },
];

export interface AfterglowReading {
    /** The game day each clock-anchor beat played on (`StoryStateService.clockDays`), beat id → `YYYY-MM-DD`. */
    readonly clockDays: Readonly<Record<string, string>>;
    /** Has this save played a beat? */
    readonly played: (beat: string) => boolean;
    /** Today's game day key (`GAME_CLOCK.gameDay()`). */
    readonly today: string;
}

/** Which festival is still in the air today, or null. */
export function festivalAfterglow(reading: AfterglowReading): FestivalId | null {
    for (const row of FESTIVAL_AFTERGLOWS) {
        if (reading.clockDays[row.beat] !== reading.today) continue;
        if (!reading.played(row.beat) || reading.played(row.next)) continue;
        return row.festival;
    }
    return null;
}
