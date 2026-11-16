import { BALANCE } from '../../../../shared/config/balance.config';
import type { WeatherType } from './dungeon-turn.store';

/**
 * The floor-weather rules every system shares (doc 17).
 *
 * The engine used to spell "sandstorm or hail, unless Rock/Ground/Steel or
 * Ice" out by hand in three places (the chip tick, the regen pause, the
 * scene's duration pick) and they drifted the moment a sixth weather
 * arrived. One table, three callers.
 *
 * ## Snow is not Hail
 *
 * The ticket asked whether EoS treats them as the same weather. It does
 * not: Hail is the one that chips non-Ice types each turn, and Snow is the
 * one that cuts how far you can see. They are separate entries in the
 * game's own weather table and can be told apart in play. They are kept
 * separate here for that reason — Snow ships with Hail's chip (Ice immune)
 * as specified, which makes it Hail's twin *mechanically* for now; the
 * visibility half of EoS Snow would land on the same seam fog's sight cut
 * uses (`weatherSightRange`) if it is ever wanted.
 */

/** Weathers that chip HP on the damaging-weather cadence. */
export const DAMAGING_WEATHER: readonly WeatherType[] = ['sandstorm', 'hail', 'snow'];

/** Types each damaging weather refuses to hurt. */
const CHIP_IMMUNE_TYPES: Partial<Record<WeatherType, readonly string[]>> = {
    sandstorm: ['Rock', 'Ground', 'Steel'],
    hail: ['Ice'],
    snow: ['Ice'],
};

export function isDamagingWeather(weather: string | null | undefined): boolean {
    return DAMAGING_WEATHER.includes(weather as WeatherType);
}

/** Does this type line shrug off `weather`'s chip damage? */
export function weatherChipImmune(
    types: readonly string[] | undefined,
    weather: string | null | undefined,
): boolean {
    const immune = CHIP_IMMUNE_TYPES[weather as WeatherType];
    if (!immune) return true; // not a chipping weather — nothing to be hurt by
    return (types ?? []).some(t => immune.includes(t));
}

/**
 * Sight radius after the weather has had its say. Fog halves what the MOBS
 * can see (doc 17) — allies keep their full range, so a foggy floor is a
 * stealth floor rather than a blind one. Never drops below 1: a zero here
 * would make an enemy unable to notice the player standing next to it.
 */
export function weatherSightRange(
    baseRange: number,
    weather: string | null | undefined,
    isHostile: boolean,
): number {
    if (weather !== 'fog' || !isHostile) return baseRange;
    return Math.max(1, Math.round(baseRange * BALANCE.fogSightScalar));
}
