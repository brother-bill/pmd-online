/**
 * The seasons the whole game goes by, a week each and all four in 28 days
 * (owner, 2026-12-24): what the camps wear and how the garden breeds. With no
 * import, so the garden's pure rules can read it.
 */
export const CAMP_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type CampSeason = (typeof CAMP_SEASONS)[number];

/** A Monday a spring began on, as a day of the epoch: 2025-12-29. */
const FIRST_SPRING = Date.UTC(2025, 11, 29) / 86_400_000;

/**
 * The season of a game day (`YYYY-MM-DD`, the server's). It changes with the
 * raid, as the game day turns to Monday. Weeks are counted from one Monday
 * on, never by their number in the year: a year of 53 would skip or repeat
 * one.
 */
export function seasonOfDay(day: string): CampSeason {
    const week = Math.floor((Date.parse(`${day}T00:00:00Z`) / 86_400_000 - FIRST_SPRING) / 7);
    return CAMP_SEASONS[((week % 4) + 4) % 4] ?? 'spring';
}
