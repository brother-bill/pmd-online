import { parseDayKey } from '@singularity/pmd-contracts';

/**
 * Calendar arithmetic on a `YYYY-MM-DD` day key — the label, not an instant.
 *
 * Which day it IS comes from `ServerClock.gameDay()` (the game day, 02:00
 * America/New_York — `game-day.ts` in pmd-contracts). Once a caller holds a
 * key, everything else here is pure date-label maths: `parseDayKey` reads it
 * at UTC midnight, which is only a convenient zone-free origin, and
 * `formatDayKey` writes one back. No clock, no device zone.
 */

const DAY_MS = 86_400_000;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** The `YYYY-MM-DD` label of a UTC-midnight date, the inverse of `parseDayKey`. */
export function formatDayKey(date: Date): string {
    return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * "December 14", in `locale`: the date a day key names, with its year when
 * that is not the year of `thisDayKey`. A key that is no date comes back as it is.
 */
export function dayKeyText(key: string, thisDayKey: string, locale: string): string {
    const date = parseDayKey(key);
    if (!date) return key;
    const sameYear = date.getUTCFullYear() === parseDayKey(thisDayKey)?.getUTCFullYear();
    return new Intl.DateTimeFormat(locale, {
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
        ...(sameYear ? {} : { year: 'numeric' }),
    }).format(date);
}

/**
 * The weekday a day key names, 0 = Sunday … 6 = Saturday, or null when the
 * key is malformed. Counted from the epoch (1970-01-01 was a Thursday), so a
 * key is its calendar date's weekday whatever zone the device is in.
 */
export function dayKeyWeekday(key: string): number | null {
    const date = parseDayKey(key);
    if (!date) return null;
    const days = Math.round(date.getTime() / DAY_MS);
    return (((days + 4) % 7) + 7) % 7;
}
