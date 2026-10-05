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
/** Pure: fractional civil minutes (New York, via `lightingAtTime`), cyclic even for negative/overflow input. */
export function lightingAtMinute(minute: number, profile: LightingProfile = {}, timeMs = 0): LightingFrame {
    if (profile.alwaysDaytime || !Number.isFinite(minute)) {
        return { tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0,
            shadow: { x: 0, y: 0 }, lightModulation: 1 };
    }
    const day = 24 * 60;
    const local = ((minute % day) + day) % day;
    const frames = tuning.keyframes;
    let index = frames.findIndex(frame => frame.minute > local) - 1;
    if (index < 0) index = frames.length - 1;
    const from = frames[index];
    const to = frames[(index + 1) % frames.length];
    const duration = (to.minute - from.minute + day) % day;
    const elapsed = (local - from.minute + day) % day;
    const mix = lightingEase(elapsed / duration);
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
