import { BALANCE } from '../../config/balance.config';
import type { LightingFrame, Point } from './lighting.types';

const tuning = BALANCE.lighting.shadows;

/**
 * The cast vector for a footprint of `height`, in whole world pixels.
 *
 * The clock's vector is capped at `maxLength` before the height multiplies
 * it, so the late-afternoon sun (34px at 16:00) lays a short shadow instead
 * of a slab across the ground. Rounded because the bake is redone only when
 * this changes, and a pixel-art shadow moves in whole pixels anyway.
 */
export function castShadowVector(shadow: Point, height: number, maxLength: number = tuning.maxLength): Point {
    const length = Math.hypot(shadow.x, shadow.y);
    if (!length || !(height > 0)) return { x: 0, y: 0 };
    const scale = Math.min(1, maxLength / length) * height;
    return { x: Math.round(shadow.x * scale) || 0, y: Math.round(shadow.y * scale) || 0 };
}

/**
 * How much of the sun is left to cast with: full in daylight, fading with the
 * dusk grade and gone by night. A scene lit by its windows has no sun shadow.
 * The square root keeps the shadow readable through the first half of dusk,
 * when the grade has already darkened the ground under it.
 */
export function sunShadowStrength(frame: Pick<LightingFrame, 'duskMix' | 'nightStrength' | 'shadow'>): number {
    if (!frame.shadow.x && !frame.shadow.y) return 0;
    const clamp = (value: number): number => Math.max(0, Math.min(1, value));
    return Math.sqrt(clamp(1 - frame.duskMix)) * clamp(1 - frame.nightStrength);
}

/** How far any bake for this footprint can reach: the canvas is sized for it once. */
export function softShadowMargin(height: number, maxLength: number = tuning.maxLength, penumbra: number = tuning.penumbraPx): number {
    return Math.ceil(maxLength * Math.max(0, height)) + 2 * penumbra + 1;
}

function inside(points: readonly Point[], x: number, y: number): boolean {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i], b = points[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
}

function boxBlur(field: Float32Array<ArrayBufferLike>, width: number, height: number, radius: number): Float32Array<ArrayBufferLike> {
    if (radius <= 0) return field;
    const pass = (source: Float32Array<ArrayBufferLike>, horizontal: boolean): Float32Array<ArrayBufferLike> => {
        const out = new Float32Array(source.length);
        const span = radius * 2 + 1;
        for (let line = 0; line < (horizontal ? height : width); line++) {
            const length = horizontal ? width : height;
            const at = (i: number): number => {
                const c = Math.max(0, Math.min(length - 1, i));
                return horizontal ? source[line * width + c] : source[c * width + line];
            };
            let sum = 0;
            for (let i = -radius; i <= radius; i++) sum += at(i);
            for (let i = 0; i < length; i++) {
                out[horizontal ? line * width + i : i * width + line] = sum / span;
                sum += at(i + radius + 1) - at(i - radius);
            }
        }
        return out;
    };
    return pass(pass(field, true), false);
}

export interface SoftShadowOptions {
    readonly colour?: number;
    readonly opacity?: number;
    readonly penumbra?: number;
    readonly falloffPower?: number;
    /**
     * Leave the footprint itself clear. A building is part of the painting the
     * shadow is laid over, so darkening its footprint would grey its own wall
     * (the bug this replaced). An actor's shadow is drawn BELOW its sprite and
     * keeps it.
     */
    readonly cutFootprint?: boolean;
}

/**
 * RGBA pixels for one cast shadow, in canvas space.
 *
 * Each pixel is lit by how far back along the vector it has to step to reach
 * the footprint: at the wall it is `opacity`, at the tip nothing, eased by
 * `falloffPower`. Two box blurs of `penumbra` then soften the outline into a
 * penumbra. The contact line stays crisp because the footprint is cut AFTER
 * the blur, so the wall's foot never reads as floating.
 */
export function softShadowPixels(
    width: number, height: number, footprint: readonly Point[], vector: Point, options: SoftShadowOptions = {},
): Uint8ClampedArray {
    const pixels = new Uint8ClampedArray(width * height * 4);
    if (footprint.length < 3 || width <= 0 || height <= 0) return pixels;
    const colour = options.colour ?? tuning.colour;
    const opacity = options.opacity ?? tuning.opacity;
    const power = options.falloffPower ?? tuning.falloffPower;
    const mask = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (inside(footprint, x + 0.5, y + 0.5)) mask[y * width + x] = 1;
    }
    const steps = Math.max(Math.abs(vector.x), Math.abs(vector.y));
    const raw = new Float32Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        for (let k = 0; k <= steps; k++) {
            const t = steps ? k / steps : 0;
            const sx = Math.round(x - vector.x * t), sy = Math.round(y - vector.y * t);
            if (sx < 0 || sy < 0 || sx >= width || sy >= height || !mask[sy * width + sx]) continue;
            raw[y * width + x] = steps ? (1 - t) ** power : 1;
            break;
        }
    }
    const field = boxBlur(raw, width, height, Math.max(0, Math.round(options.penumbra ?? tuning.penumbraPx)));
    const [r, g, b] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
    for (let i = 0; i < field.length; i++) {
        if (options.cutFootprint && mask[i]) continue;
        const alpha = Math.round(Math.min(1, field[i]) * opacity * 255);
        if (alpha) pixels.set([r, g, b, alpha], i * 4);
    }
    return pixels;
}
