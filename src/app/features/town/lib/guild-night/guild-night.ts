import { GUILD_NIGHT, type GuildNight } from '@singularity/pmd-contracts';

/**
 * Guild night's clock (doc 102 §4 idea 7), Angular-free. On the wire a night
 * is an instant; here it is an evening in this device's own time zone, both
 * ways. The guild's week goes by New York's clock, which is the server's to
 * work out: nothing here knows it.
 */

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** An evening as the player picks it. */
export interface Evening {
    /** 0 is Sunday, as `Date.getDay`. */
    readonly weekday: number;
    /** Minutes after midnight, a multiple of `GUILD_NIGHT.stepMinutes`. */
    readonly minutes: number;
}

/** The weekdays as the picker lists them, Monday first. */
export const EVENING_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;
/** The times of day a night can start at. */
export const EVENING_MINUTES: readonly number[] =
    Array.from({ length: DAY_MINUTES / GUILD_NIGHT.stepMinutes }, (_, i) => i * GUILD_NIGHT.stepMinutes);
/** What the picker starts on for a guild with no night. */
export const DEFAULT_EVENING: Evening = { weekday: 5, minutes: 20 * 60 };

/** The first `evening` after `now`, in this device's time zone. */
export function nextEvening({ weekday, minutes }: Evening, now: Date): Date {
    const days = (weekday - now.getDay() + 7) % 7;
    // The calendar's day and the clock's time, so a change of the clocks on the way moves neither.
    const at = (ahead: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, Math.floor(minutes / 60), minutes % 60);
    const first = at(days);
    return first.getTime() > now.getTime() ? first : at(days + 7);
}

/** The evening `startsAt` falls on, in this device's time zone. */
export function eveningOf(startsAt: string): Evening {
    const at = new Date(startsAt);
    return { weekday: at.getDay(), minutes: at.getHours() * 60 + at.getMinutes() };
}

/**
 * - `ahead`: it has not started.
 * - `on`: it has, less than `GUILD_NIGHT.hours` ago.
 * - `over`: what was read is old, and the server has a later one.
 */
export type NightPhase = 'ahead' | 'on' | 'over';

export function nightPhase({ startsAt }: Pick<GuildNight, 'startsAt'>, now: Date): NightPhase {
    const since = now.getTime() - Date.parse(startsAt);
    if (since < 0) return 'ahead';
    return since < GUILD_NIGHT.hours * 60 * MINUTE_MS ? 'on' : 'over';
}

/** Calendar days from `now` to `at`, by this device's midnights; a day of 23 or 25 hours is one. */
export function daysUntil(at: Date, now: Date): number {
    const midnight = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return (midnight(at) - midnight(now)) / (DAY_MINUTES * MINUTE_MS);
}

/** A night's day and time as words in `locale`, for `story.guild_roll.night.when` and `.line`. */
export function nightWords(startsAt: string, now: Date, locale: string): { day: string; time: string } {
    const at = new Date(startsAt);
    // The same weekday a week from today needs its date; any nearer one is the only one.
    const day: Intl.DateTimeFormatOptions = daysUntil(at, now) >= 7 ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'long' };
    return { day: new Intl.DateTimeFormat(locale, day).format(at), time: timeWords(at, locale) };
}

/** "8:00 PM", "20:00". */
export function timeWords(at: Date, locale: string): string {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(at);
}
