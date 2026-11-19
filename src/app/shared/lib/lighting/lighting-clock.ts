import { gameCivilMinutes } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import type { LightingFrame, LightingProfile } from './lighting.types';

const tuning = BALANCE.lighting;
export function lightingEase(value: number): number {
    const x = Math.max(0, Math.min(1, value));
    const a = x ** tuning.easePower;
    const b = (1 - x) ** tuning.easePower;
    return a / (a + b);
}
export function mixTint(a: number, b: number, mix: number): number {
    let result = 0;
    for (const shift of [16, 8, 0]) {
        const start = (a >> shift) & 255;
        result |= Math.round(start + (((b >> shift) & 255) - start) * mix) << shift;
    }
    return result;
}
export function emissionForDusk(mix: number): number {
    return lightingEase((mix - tuning.emissionThreshold) / (1 - tuning.emissionThreshold));
}
/** A named stretch of the day, one per lighting keyframe (`BALANCE.lighting.keyframes[].phase`). */
export type LightingPhase = (typeof BALANCE.lighting.keyframes)[number]['phase'];

/** Every phase, in the day's order from dawn. */
export const LIGHTING_PHASES: readonly LightingPhase[] = tuning.keyframes.map(frame => frame.phase);

/** The keyframe whose stretch `minute` falls in (the one `lightingAtMinute` eases FROM). */
function keyframeIndexAt(local: number): number {
    const index = tuning.keyframes.findIndex(frame => frame.minute > local) - 1;
    return index < 0 ? tuning.keyframes.length - 1 : index;
}

const cyclicMinute = (minute: number): number => {
    const day = 24 * 60;
    return ((minute % day) + day) % day;
};

/**
 * Which phase the sky is in at `minute`: the keyframe stretch
 * `lightingAtMinute` is easing through, so the hub clock's word and the
 * lighting on screen come from one row. A profile that is always daytime
 * (the player's setting, or a map's) is `day`, as its frame is.
 */
export function lightingPhaseAtMinute(minute: number, profile: LightingProfile = {}): LightingPhase {
    if (profile.alwaysDaytime || !Number.isFinite(minute)) return 'day';
    return tuning.keyframes[keyframeIndexAt(cyclicMinute(minute))].phase;
}

/** `lightingPhaseAtMinute` at an instant's New York civil time, as `lightingAtTime` reads it. */
export function lightingPhaseAtTime(time: Date, profile: LightingProfile = {}): LightingPhase {
    return lightingPhaseAtMinute(gameCivilMinutes(time), profile);
}

/** Where in the day `lightingAtMinute` is: the keyframe it eases from, the next one, and the eased share between them. */
export interface LightingSpan {
    readonly from: number;
    readonly to: number;
    readonly mix: number;
}

/**
 * The span `lightingAtMinute` reads at `minute` (fractional civil minutes,
 * cyclic): indices into `BALANCE.lighting.keyframes` and the eased mix
 * (`lightingEase`). A view with keyframes of its own (the camp's 3D look)
 * eases on this same curve, so it can never run ahead of the town's sky.
 */
export function lightingSpanAtMinute(minute: number): LightingSpan {
    const day = 24 * 60;
    const local = cyclicMinute(Number.isFinite(minute) ? minute : 0);
    const frames = tuning.keyframes;
    const from = keyframeIndexAt(local);
    const to = (from + 1) % frames.length;
    const duration = (frames[to].minute - frames[from].minute + day) % day;
    const elapsed = (local - frames[from].minute + day) % day;
    return { from, to, mix: lightingEase(elapsed / duration) };
}

/** Pure: fractional civil minutes (New York, via `lightingAtTime`), cyclic even for negative/overflow input. */
export function lightingAtMinute(minute: number, profile: LightingProfile = {}, timeMs = 0): LightingFrame {
    if (profile.alwaysDaytime || !Number.isFinite(minute)) {
        return { tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0,
            shadow: { x: 0, y: 0 }, lightModulation: 1 };
    }
    const { from: fromIndex, to: toIndex, mix } = lightingSpanAtMinute(minute);
    const from = tuning.keyframes[fromIndex];
    const to = tuning.keyframes[toIndex];
    const lerp = (a: number, b: number): number => a + (b - a) * mix;
    const duskMix = lerp(from.dusk, to.dusk);
    const glow = tuning.glow;
    const modulation = profile.reducedMotion ? 1 : 1
        + Math.sin(timeMs / glow.pulsePeriodMs * Math.PI * 2) * glow.pulseAmount
        + Math.sin(timeMs / glow.flickerPeriodMs * Math.PI * 2) * glow.flickerAmount;
    return {
        tint: mixTint(from.tint, to.tint, mix), duskMix,
        nightStrength: lerp(from.night, to.night), emissiveStrength: emissionForDusk(duskMix),
        shadow: { x: lerp(from.shadowX, to.shadowX), y: lerp(from.shadowY, to.shadowY) },
        lightModulation: modulation,
    };
}
/**
 * The frame for an instant, read at its New York civil time (owner decision,
 * #1453): every player sees the same sky whatever this device's zone. Read
 * the injected instant anew on every call (sleep, focus and clock jumps).
 */
export function lightingAtTime(time: Date, profile: LightingProfile = {}): LightingFrame {
    return lightingAtMinute(gameCivilMinutes(time), profile, time.getTime());
}
