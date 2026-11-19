import { gameCivilMinutes } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../../shared/config/balance.config';
import { lightingSpanAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingProfile } from '../../../../shared/lib/lighting/lighting.types';
import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeTimeOfDay } from '../../config/camp-biome.config';

/**
 * The camp's time of day as a BLEND of its three rows (`CAMP_3D.look.times`),
 * read off the town's clock (`CAMP_3D.timeCurve`). Free of three.js: the
 * view reads it every `timeCheckMs`, and the look, the water, the fire and
 * the light columns each mix their own per-row values by it.
 */

export type CampTimeOfDay = CampBiomeTimeOfDay;

export const CAMP_TIMES: readonly CampTimeOfDay[] = ['day', 'golden', 'night'];

/** How much of each row the light is: non-negative, summing to 1. */
export type CampTimeBlend = Readonly<Record<CampTimeOfDay, number>>;

/** One row, whole. */
export function campTimeBlend(time: CampTimeOfDay): CampTimeBlend {
    return { day: time === 'day' ? 1 : 0, golden: time === 'golden' ? 1 : 0, night: time === 'night' ? 1 : 0 };
}

/** A row's name or a blend, as a blend. */
export function asCampTimeBlend(time: CampTimeOfDay | CampTimeBlend): CampTimeBlend {
    return typeof time === 'string' ? campTimeBlend(time) : time;
}

/** The row with the most of the blend; a tie goes to the earlier of day, golden, night. */
export function nearestCampTime(blend: CampTimeBlend): CampTimeOfDay {
    let best: CampTimeOfDay = CAMP_TIMES[0];
    for (const time of CAMP_TIMES) if (blend[time] > blend[best]) best = time;
    return best;
}

/** `Σ table[row] × blend[row]`: a per-row number at this blend. */
export function mixByTime(table: Readonly<Record<CampTimeOfDay, number>>, blend: CampTimeBlend): number {
    return table.day * blend.day + table.golden * blend.golden + table.night * blend.night;
}

/** The largest change of any row's share between two blends. */
export function campTimeDistance(a: CampTimeBlend, b: CampTimeBlend): number {
    return Math.max(Math.abs(a.day - b.day), Math.abs(a.golden - b.golden), Math.abs(a.night - b.night));
}

/**
 * The camp's blend at `minute` (fractional New York civil minutes): the
 * keyframe blends either side of it (`CAMP_3D.timeCurve`), eased on the
 * town's own curve. A profile that is always daytime is the day row, as
 * the town's frame is; reduced motion changes nothing (light, not motion).
 */
export function campTimeAtMinute(minute: number, profile: LightingProfile = {}): CampTimeBlend {
    if (profile.alwaysDaytime || !Number.isFinite(minute)) return campTimeBlend('day');
    const span = lightingSpanAtMinute(minute);
    const frames = BALANCE.lighting.keyframes;
    const from = CAMP_3D.timeCurve[frames[span.from].phase];
    const to = CAMP_3D.timeCurve[frames[span.to].phase];
    const mix = (time: CampTimeOfDay) => from[time] + (to[time] - from[time]) * span.mix;
    const day = mix('day');
    const golden = mix('golden');
    const night = mix('night');
    const sum = day + golden + night;
    return { day: day / sum, golden: golden / sum, night: night / sum };
}

/** `campTimeAtMinute` at an instant's New York civil time, as `lightingAtTime` reads it. */
export function campTimeAtTime(time: Date, profile: LightingProfile = {}): CampTimeBlend {
    return campTimeAtMinute(gameCivilMinutes(time), profile);
}
