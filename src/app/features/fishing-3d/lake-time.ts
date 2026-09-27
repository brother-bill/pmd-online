import { FISHING_3D } from '../../shared/config/fishing-3d.config';

/**
 * What time it is at the lake: the UTC clock resolved once by
 * `DailyCycleService`, with its local-clock fallback. Presentation only —
 * day and night do not change what bites.
 *
 * Three-free on purpose: the pond overlay's copy and the spec read it
 * without pulling in the renderer.
 */

export type LakePhase = 'day' | 'dusk' | 'night' | 'dawn';

/** The part of the day `date`'s UTC time falls in. */
export function lakePhaseAt(date: Date): LakePhase {
    const { duskStartHour, nightStartHour, dawnStartHour, dayStartHour } = FISHING_3D.clock;
    const h = date.getUTCHours();
    if (h >= dayStartHour && h < duskStartHour) return 'day';
    if (h >= duskStartHour && h < nightStartHour) return 'dusk';
    if (h >= dawnStartHour && h < dayStartHour) return 'dawn';
    return 'night';
}

/**
 * How far towards the night palette the lake is at `date`, 0 (day) to 1
 * (night). Dusk and dawn ramp linearly across their hours, so the twilight
 * palette peaks at their midpoint (`lakePaletteLeg`).
 */
export function clockNightWeight(date: Date): number {
    const { duskStartHour, nightStartHour, dawnStartHour, dayStartHour } = FISHING_3D.clock;
    const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
    switch (lakePhaseAt(date)) {
        case 'day':
            return 0;
        case 'night':
            return 1;
        case 'dusk':
            return (hours - duskStartHour) / (nightStartHour - duskStartHour);
        case 'dawn':
            return 1 - (hours - dawnStartHour) / (dayStartHour - dawnStartHour);
    }
}

/** The blend the lake follows for the resolved UTC time. */
export function lakeNightTarget(date: Date): number {
    return clockNightWeight(date);
}

/**
 * One frame of the cross-fade: `current` moves towards `target` by
 * `dtMs / blendMs`, never past it. Reduced motion cuts (§3.1).
 */
export function stepNightBlend(
    current: number,
    target: number,
    dtMs: number,
    blendMs: number,
    reducedMotion: boolean,
): number {
    if (reducedMotion || blendMs <= 0) return target;
    const step = dtMs / blendMs;
    return target > current ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** The twilight between day and night: dawn in the morning, dusk after noon. */
export type LakeTwilight = 'dawn' | 'dusk';

/**
 * Which twilight a day/night blend passes through at `date`. The clock's own
 * dawn and dusk are the morning and evening halves of the day, and a pinned
 * sky changed mid-afternoon fades through a sunset rather than a sunrise.
 */
export function lakeTwilightAt(date: Date): LakeTwilight {
    return date.getUTCHours() < 12 ? 'dawn' : 'dusk';
}

/** The four stops of the sky lerp (doc 44 §7), as `FISHING_3D.palettes` names them. */
export type LakePaletteStop = 'day' | LakeTwilight | 'night';

/**
 * The two palettes a blend sits between, and how far along: day at 0, the
 * twilight at 0.5, night at 1. So dusk and dawn are the third and fourth
 * stops of the SAME lerp — one scalar still drives the fade, the canvas
 * description and the clock.
 */
export function lakePaletteLeg(
    night: number,
    twilight: LakeTwilight,
): { readonly from: LakePaletteStop; readonly to: LakePaletteStop; readonly t: number } {
    const n = Math.min(1, Math.max(0, night));
    return n <= 0.5 ? { from: 'day', to: twilight, t: n * 2 } : { from: twilight, to: 'night', t: n * 2 - 1 };
}

/** Which of the scene descriptions fits a blend: the canvas's accessible name. */
export function lakeLightingPhase(night: number, twilight: LakeTwilight): 'day' | LakeTwilight | 'night' {
    if (night < 0.25) return 'day';
    if (night > 0.75) return 'night';
    return twilight;
}

/**
 * How much of the star field shows: none until the blend is past the
 * twilight stop, then fading in to full night.
 */
export function lakeStarWeight(night: number): number {
    const t = Math.min(1, Math.max(0, (night - 0.5) * 2));
    return t * t * (3 - 2 * t);
}
