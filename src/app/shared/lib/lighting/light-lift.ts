import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';
import { rgbOf, type Rgb } from './light-map';
import type { LightingFrame } from './lighting.types';

/**
 * Lamplight on a map whose night is baked into its art.
 *
 * The square's night is a light map (`light-map.ts`): one MULTIPLY texture
 * over the day art, so a lamp there simply leaves the art brighter. A map
 * lit by `TownLighting` (the Landing) has no such texture: its painting is
 * swapped for a dusk bake and every body is tinted, so the frame is already
 * dark when a lamp's light would land, and nothing can be un-darkened by a
 * multiply that only takes light away.
 *
 * This is the light map's answer divided by the night: where the light map
 * would hold `M` over an ambient `A`, what is on screen (art × A) is
 * multiplied by `M / A`, which is art × M, the picture the light map draws.
 * It is a multiply that can also brighten (`liftBlendFunc`), so it lights the
 * ground, the water, the props and whoever stands there alike, in their own
 * colors, and it is exactly 1, no change at all, past a light's radius.
 *
 * This file is the maths; `light-lift-layer.ts` draws it.
 */

/** The most one lift multiplies a channel by: two draws of a twice-over multiply. */
export const LIFT_MAX = 4;

/**
 * The layer's rest state: mid gray, tinted by `LIFT_TINT` when drawn, is
 * exactly one half in the shader, and a twice-over multiply by one half is
 * the picture unchanged, to the bit.
 */
export const LIFT_NEUTRAL = 0x808080;
export const LIFT_TINT = 0xfefefe;
const UNIT = 0x80;

/** The night `TownLighting` has already laid over a painted map: the hour's tint, and the dusk bake's violet. */
export function bakedAmbient(frame: Pick<LightingFrame, 'tint' | 'duskMix'>): Rgb {
    const dusk = clamp01(Number.isFinite(frame.duskMix) ? frame.duskMix : 0);
    const tint = rgbOf(frame.tint);
    const [r, g, b] = BALANCE.lighting.grade.violetMultiply;
    const shade = (channel: number, violet: number) => channel * (1 + (violet - 1) * dusk);
    return { r: shade(tint.r, r), g: shade(tint.g, g), b: shade(tint.b, b) };
}

/** What a light of `colour` multiplies the picture by at its middle, over a night of `ambient`. */
export function liftGain(colour: number, ambient: Rgb): Rgb {
    const light = rgbOf(colour);
    const over = (channel: number, dark: number) => Math.min(LIFT_MAX, channel / Math.max(dark, 0.01));
    return { r: over(light.r, ambient.r), g: over(light.g, ambient.g), b: over(light.b, ambient.b) };
}

/**
 * A gain as the layer's texture holds it. The texture is drawn twice, each
 * draw multiplying by twice what it holds, so it holds half the gain's root.
 */
export function encodeLift(gain: Rgb): number {
    const byte = (channel: number) => Math.min(255, Math.max(0, Math.round(UNIT * Math.sqrt(channel))));
    return (byte(gain.r) << 16) | (byte(gain.g) << 8) | byte(gain.b);
}

/** The gain a texel stands for: `encodeLift` back. */
export function decodeLift(texel: number): Rgb {
    const channel = (shift: number) => (((texel >> shift) & 255) / UNIT) ** 2;
    return { r: channel(16), g: channel(8), b: channel(0) };
}
