import { clamp01 } from '../../../shared/lib/util/clamp';

/**
 * The festival lanterns' palette and their candles' flicker: one module
 * with no renderer in it, so the pond's lanterns (`story-lanterns.ts`,
 * Phaser) and the sky lanterns over the lake (`lakeside-sky-lanterns.ts`,
 * three.js, a lazy chunk) burn alike without either importing the other.
 */

/**
 * Warm paper; the white paper of a blank lantern; the paper before its
 * candle is lit (and the frame's dark); the ink of a name written on it;
 * the light it gives.
 */
export const LANTERN_PALETTE = {
    color: 0xffc46b,
    blank: 0xfff4dc,
    dark: 0x2b2118,
    ink: 0x6a3b1a,
    glow: 0xffe2a8,
} as const;

/**
 * The candle's flicker at `timeMs` for a lantern `seed`, 0..1: three
 * sines on incommensurate beats, so it never visibly repeats and no two
 * seeds move in step. Pure: a spec reads it, and every screen sees the
 * same flame for the same clock.
 */
export function lanternFlicker(timeMs: number, seed: number): number {
    const t = timeMs / 1000;
    const s = seed * 1.7;
    return clamp01(0.5 + 0.22 * Math.sin(t * 5.3 + s) + 0.16 * Math.sin(t * 11.7 + s * 2.3) + 0.12 * Math.sin(t * 23.1 + s * 3.9));
}
