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

/** How the floor's weather changes one move's accuracy. */
interface WeatherAccuracyRow {
    /** The skies in which the move cannot miss (no accuracy draw at all). */
    readonly sureIn: readonly WeatherType[];
    /** Accuracy stages added in a sky, on the 0 to 20 scale. */
    readonly stages?: Partial<Record<WeatherType, number>>;
}

/**
 * The moves whose accuracy the weather changes, by move id. Explorers of
 * Sky's `MoveHitCheck` (pret's pmd-sky, `asm/overlay_29_0232393C.s`) checks
 * two move ids against the attacker's apparent weather before the roll:
 * Thunder (64) is a sure hit in rain and loses 2 accuracy stages in sun,
 * and Blizzard (270) is a sure hit in hail. Snow is not hail there, so a
 * Blizzard in snow rolls as usual.
 *
 * Hurricane is not in EoS. The main series gives it Thunder's weather rule
 * move for move, so it takes Thunder's row here (doc 83's rule for a move
 * EoS never had: the nearest EoS sibling's shape).
 */
export const WEATHER_ACCURACY: Readonly<Record<string, WeatherAccuracyRow>> = {
    thunder: { sureIn: ['rain'], stages: { sunny: -2 } },
    hurricane: { sureIn: ['rain'], stages: { sunny: -2 } },
    blizzard: { sureIn: ['hail'] },
};

function weatherAccuracyRow(moveId: string | undefined): WeatherAccuracyRow | undefined {
    return moveId && Object.hasOwn(WEATHER_ACCURACY, moveId) ? WEATHER_ACCURACY[moveId] : undefined;
}

/** Whether `weather` makes the move a sure hit (Thunder in rain, Blizzard in hail). */
export function weatherSureHit(moveId: string | undefined, weather: string | null | undefined): boolean {
    return !!weather && (weatherAccuracyRow(moveId)?.sureIn.includes(weather as WeatherType) ?? false);
}

/** The accuracy stages `weather` adds to the move's user (Thunder in sun: −2), 0 for every other case. */
export function weatherAccuracyStages(moveId: string | undefined, weather: string | null | undefined): number {
    if (!weather) return 0;
    return weatherAccuracyRow(moveId)?.stages?.[weather as WeatherType] ?? 0;
}
