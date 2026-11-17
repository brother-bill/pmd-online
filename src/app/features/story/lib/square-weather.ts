/**
 * "Two weathers" (doc 68 §2.5 A2-3a, §3.2 item 4): while Movement 3 is open
 * and the Clash has not played, the square's weather alternates by game
 * day: driving rain on one, harsh sun on the next. The Clash ends it.
 *
 * Pure: reads a story snapshot (the game day comes from its clock, the
 * server's or the device's own offline, doc 68 §3.7). The square mounts
 * the look; this only says which.
 */
import type { StoryCampaign, StorySnapshot } from './campaign';
import { isCampaignActive } from './campaign';
import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
import { ACT2_M3_OPENS } from './campaigns/act2.campaign';
import { gameDaysBetween } from './jirachi-week';

export type SquareWeather = 'rain' | 'sun';

/** The beat that ends the two weathers. */
export const SQUARE_WEATHER_ENDS = 'act2.clash';

/** Any fixed game day works as the parity origin; this one is a rainy day. */
const PARITY_ORIGIN = '2026-01-01';

/** The square's weather today, or null when the two weathers are not running. */
export function squareWeather(campaign: StoryCampaign, snapshot: StorySnapshot): SquareWeather | null {
    if (!isCampaignActive(campaign, snapshot)) return null;
    if (snapshot.beats.has(SQUARE_WEATHER_ENDS)) return null;
    if (!evaluateGate(ACT2_M3_OPENS, snapshot)) return null;
    const today = snapshot.clock?.today;
    if (!today) return null;
    return weatherOnDay(today);
}

/** Rain on even days from the origin, sun on odd ones (days before it count as rain). */
export function weatherOnDay(dayKey: string): SquareWeather {
    return gameDaysBetween(PARITY_ORIGIN, dayKey) % 2 === 0 ? 'rain' : 'sun';
}
