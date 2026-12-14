import { gameCivilMinutes } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The stretches of the game clock an evolution can be tied to (owner,
 * 2026-12-14: Rockruff becomes the Lycanroc of the hour, as in the main
 * series, and the Luminous Spring shows the rule).
 *
 * The clock is the town sky's: New York civil time (`gameCivilMinutes`,
 * #1453), so the sky over the Spring tells a player which form is open.
 * The windows are read off the lighting keyframes
 * (`BALANCE.lighting.keyframes`), never written as hours here, so a change
 * to the sky's day moves them with it:
 *
 *  - `day`: the `dawn` keyframe to the `dusk` one (05:00 to 19:00);
 *  - `dusk`: the `dusk` keyframe to the `night` one (19:00 to 21:00);
 *  - `night`: the `night` keyframe to the next `dawn` (21:00 to 05:00).
 *
 * Each window includes its first minute and excludes its last, so every
 * minute of the day is in exactly one.
 *
 * The main series gives Dusk Form one hour, and only to an Own Tempo
 * Rockruff. Nothing here has a per-Pokémon ability, so Dusk is the dusk
 * window alone, for any Rockruff.
 *
 * Pure: the instant is always an argument.
 */
export type EvolutionHour = 'day' | 'dusk' | 'night';

/** Every window, in the day's order from dawn. */
export const EVOLUTION_HOURS: readonly EvolutionHour[] = ['day', 'dusk', 'night'];

/** The lighting keyframe each window opens on. */
const OPENS_ON: Readonly<Record<EvolutionHour, 'dawn' | 'dusk' | 'night'>> = {
    day: 'dawn',
    dusk: 'dusk',
    night: 'night',
};

const MINUTES_PER_DAY = 24 * 60;

function keyframeMinute(phase: 'dawn' | 'dusk' | 'night'): number {
    const frame = BALANCE.lighting.keyframes.find(row => row.phase === phase);
    if (!frame) throw new Error(`evolution-hours: no '${phase}' lighting keyframe`);
    return frame.minute;
}

/** A window as New York civil minutes of the day: from `start` (in) to `end` (out), wrapping midnight when `end < start`. */
export interface EvolutionHourWindow {
    start: number;
    end: number;
}

/** The civil minutes `hour` covers. */
export function evolutionHourWindow(hour: EvolutionHour): EvolutionHourWindow {
    const index = EVOLUTION_HOURS.indexOf(hour);
    const next = EVOLUTION_HOURS[(index + 1) % EVOLUTION_HOURS.length];
    return { start: keyframeMinute(OPENS_ON[hour]), end: keyframeMinute(OPENS_ON[next]) };
}

/** Is `minute` (New York civil, any number: taken mod a day) inside `window`? */
function inWindow(minute: number, window: EvolutionHourWindow): boolean {
    const local = ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    return window.start <= window.end
        ? local >= window.start && local < window.end
        : local >= window.start || local < window.end;
}

/** The window a New York civil minute falls in. */
export function evolutionHourAtMinute(minute: number): EvolutionHour {
    return EVOLUTION_HOURS.find(hour => inWindow(minute, evolutionHourWindow(hour))) ?? 'day';
}

/** The window the game clock is in at `instant`. */
export function evolutionHourAt(instant: Date): EvolutionHour {
    return evolutionHourAtMinute(gameCivilMinutes(instant));
}

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = MINUTES_PER_DAY * MS_PER_MINUTE;

/**
 * The instant on (about) `near`'s New York civil date whose civil time is
 * `minute`. Two passes: the first lands within a clock change of it, the
 * second puts it right (as `atGameCivilHour` does for the lighting pin).
 */
function instantAtCivilMinute(near: Date, minute: number): Date {
    let at = near.getTime();
    for (let pass = 0; pass < 2; pass++) {
        at -= Math.round((gameCivilMinutes(new Date(at)) - minute) * MS_PER_MINUTE);
    }
    return new Date(at);
}

/** The first instant after `after` at civil `minute`. */
function nextAtCivilMinute(after: Date, minute: number): Date {
    const sameDay = instantAtCivilMinute(after, minute);
    return sameDay.getTime() > after.getTime()
        ? sameDay
        : instantAtCivilMinute(new Date(sameDay.getTime() + MS_PER_DAY), minute);
}

/** The last instant at or before `now` at civil `minute`. */
function lastAtCivilMinute(now: Date, minute: number): Date {
    const sameDay = instantAtCivilMinute(now, minute);
    return sameDay.getTime() <= now.getTime()
        ? sameDay
        : instantAtCivilMinute(new Date(sameDay.getTime() - MS_PER_DAY), minute);
}

/** One stretch of a window as real instants: from `start` (in) to `end` (out). */
export interface EvolutionHourSpan {
    start: Date;
    end: Date;
}

/**
 * The stretch of `hour` a player at `now` is told about: the one open now
 * (it started at or before `now`), else the next one to open. Instants, so
 * the Spring can write them in the player's own time zone while the rule
 * stays on the game clock's.
 */
export function evolutionHourSpan(hour: EvolutionHour, now: Date): EvolutionHourSpan {
    const window = evolutionHourWindow(hour);
    if (evolutionHourAt(now) === hour) {
        return { start: lastAtCivilMinute(now, window.start), end: nextAtCivilMinute(now, window.end) };
    }
    const start = nextAtCivilMinute(now, window.start);
    return { start, end: nextAtCivilMinute(start, window.end) };
}
