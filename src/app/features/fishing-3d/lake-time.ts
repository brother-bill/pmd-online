import { FISHING_3D, type LakeTimeMode } from '../../shared/config/fishing-3d.config';

/**
 * What time it is at the lake (doc 44 §1.3, D3): the device's clock, unless
 * the player has pinned day or night. Presentation only — night changes
 * nothing about what bites (D3 says "no gameplay effect"), so nothing here
 * is seeded and nothing here is saved to the profile.
 *
 * Three-free on purpose: the pond dialog's copy and the spec read it
 * without pulling in the renderer.
 */

export type LakePhase = 'day' | 'dusk' | 'night' | 'dawn';

/** The part of the day `date`'s local time falls in. */
export function lakePhaseAt(date: Date): LakePhase {
    const { duskStartHour, nightStartHour, dawnStartHour, dayStartHour } = FISHING_3D.clock;
    const h = date.getHours();
    if (h >= dayStartHour && h < duskStartHour) return 'day';
    if (h >= duskStartHour && h < nightStartHour) return 'dusk';
    if (h >= dawnStartHour && h < dayStartHour) return 'dawn';
    return 'night';
}

/**
 * How far towards the night palette the lake is at `date`, 0 (day) to 1
 * (night). Dusk and dawn ramp linearly across their hours — the day/night
 * pair in one lerp until F3D-6 adds palettes of their own.
 */
export function clockNightWeight(date: Date): number {
    const { duskStartHour, nightStartHour, dawnStartHour, dayStartHour } = FISHING_3D.clock;
    const hours = date.getHours() + date.getMinutes() / 60;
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

/** The blend the lake should head towards for a mode at `date`. */
export function lakeNightTarget(mode: LakeTimeMode, date: Date): number {
    if (mode === 'day') return 0;
    if (mode === 'night') return 1;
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

/** Which of the scene descriptions fits a blend: the canvas's accessible name. */
export function lakeLightingPhase(night: number): 'day' | 'twilight' | 'night' {
    if (night < 0.25) return 'day';
    if (night > 0.75) return 'night';
    return 'twilight';
}
