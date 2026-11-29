import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';
import { easeOutSine } from './white-flash-curve';

/**
 * The one camera rumble's curve (owner playtest 2026-11-29, numbers in
 * `BALANCE.cameraRumble`). Framework-free: `camera-rumble.ts` binds it to
 * a Phaser camera, and the specs read it frame by frame.
 *
 * A rumble is a sway that rises, eased, to a small peak and dies away,
 * eased, on two sines (the vertical one a little faster), so it is the same
 * rumble every time and costs no random draw.
 */

/** The named strengths a scene may ask for. Nothing else exists. */
export type CameraRumbleStrength = keyof typeof BALANCE.cameraRumble.strengths;

/** Every strength, weakest first. */
export const CAMERA_RUMBLE_STRENGTHS = Object.keys(BALANCE.cameraRumble.strengths) as CameraRumbleStrength[];

/** What one rumble draws. */
export interface CameraRumbleShape {
    readonly strength: CameraRumbleStrength;
    /** The widest it ever swings across, canvas px (vertically `yShare` of it). */
    readonly amplitudePx: number;
    readonly riseMs: number;
    /** How long it is on screen, rise included. */
    readonly totalMs: number;
}

/** The rumble a strength names. */
export function cameraRumbleShape(strength: CameraRumbleStrength): CameraRumbleShape {
    const tuning = BALANCE.cameraRumble;
    const { amplitudePx, ms } = tuning.strengths[strength];
    return { strength, amplitudePx, riseMs: Math.min(tuning.riseMs, ms), totalMs: ms };
}

/**
 * How much of the peak the rumble swings at, 0..1, `elapsedMs` in. A rumble
 * that takes over a weaker one starts its rise from `fromLevel` (where the
 * weaker one was, as a share of this one's peak) rather than from still.
 */
export function cameraRumbleEnvelope(shape: CameraRumbleShape, elapsedMs: number, fromLevel = 0): number {
    if (!(elapsedMs >= 0) || elapsedMs >= shape.totalMs) return 0;
    const from = clamp01(fromLevel);
    if (elapsedMs < shape.riseMs) return from + (1 - from) * easeOutSine(elapsedMs / shape.riseMs);
    // Quick to fall from the peak, soft to arrive at rest.
    const fall = 1 - (elapsedMs - shape.riseMs) / Math.max(1, shape.totalMs - shape.riseMs);
    return fall * fall;
}

/** Where the rumble holds the picture `elapsedMs` in, canvas px (`+y` down). */
export function cameraRumbleOffset(shape: CameraRumbleShape, elapsedMs: number, fromLevel = 0): { x: number; y: number } {
    const level = cameraRumbleEnvelope(shape, elapsedMs, fromLevel);
    if (level === 0) return { x: 0, y: 0 };
    const tuning = BALANCE.cameraRumble;
    const turns = (tuning.hz * elapsedMs) / 1000;
    const amplitude = shape.amplitudePx * level;
    return {
        x: amplitude * Math.sin(2 * Math.PI * turns),
        y: amplitude * tuning.yShare * Math.sin(2 * Math.PI * turns * tuning.yHzRatio + 1),
    };
}
