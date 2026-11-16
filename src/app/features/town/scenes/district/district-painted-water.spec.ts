import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { WATER_STRIP_GUTTER_PX, packWaterStrip } from './district-painted-water';
import { extractWaterMask } from './district-water-mask';
import { waterShimmerFrame } from './district-water-shimmer';

/**
 * The shimmer strip's frame layout (owner 2026-10-13: "this blue vertical
 * line that appears above the green kecleon shop, it sort of blinks every few
 * seconds"). See `WATER_STRIP_GUTTER_PX` for the measurement.
 *
 * The square's case in small: water in a frame's FIRST column on the rows
 * where its LAST column is bank. Packed edge to edge, one texel of overshoot
 * past frame N's right edge drew frame N+1's water there.
 */
const surface = [0, 192, 248] as const;
const WATER = [0, 192, 248, 255];
const BANK = [232, 184, 88, 255];
const W = 4;
const H = 2;
// Row 0: water, bank, bank, bank. Row 1: bank, bank, bank, water.
const pixels = {
    width: W, height: H,
    data: new Uint8ClampedArray([
        ...WATER, ...BANK, ...BANK, ...BANK,
        ...BANK, ...BANK, ...BANK, ...WATER,
    ]),
};
const mask = extractWaterMask(pixels, {
    hue: [175, 215], minSaturation: 0.55, minLightness: 0.35,
    maxLightness: 0.95, erode: 0, minRegionPx: 1,
});
const frames = Array.from({ length: BALANCE.districtWaterShimmerFrames }, (_, frame) =>
    waterShimmerFrame(pixels, mask, surface, frame));

const strip = packWaterStrip(frames, W, H);
/** Alpha of the strip texel at (x, y); off the canvas is clamp-to-edge's own frame. */
const alphaAt = (x: number, y: number): number | null =>
    x < 0 || x >= strip.width ? null : strip.data[(y * strip.width + x) * 4 + 3];

describe('painted water strip', () => {
    it('is the square case: water on a first column where the last column is bank', () => {
        expect(mask.bounds).toEqual({ x: 0, y: 0, w: W, h: H });
        expect(frames[1][3]).toBe(255);
        expect(frames[0][(W - 1) * 4 + 3]).toBe(0);
    });

    it('leaves every texel an overshoot can reach past a frame transparent or off the canvas', () => {
        // One texel of overshoot is what the renderer was measured to draw;
        // the rest of the gutter is the float-error margin.
        for (const rect of strip.frames) {
            for (let step = 1; step <= Math.max(1, WATER_STRIP_GUTTER_PX); step++) {
                for (let y = 0; y < H; y++) {
                    expect([0, null]).toContain(alphaAt(rect.x - step, y));
                    expect([0, null]).toContain(alphaAt(rect.x + rect.w - 1 + step, y));
                }
            }
        }
    });

    it('keeps each frame whole, in order, at its own rect', () => {
        expect(strip.frames).toHaveLength(frames.length);
        expect(strip.height).toBe(H);
        for (const [index, rect] of strip.frames.entries()) {
            expect(rect).toEqual({ x: index * (W + WATER_STRIP_GUTTER_PX), y: 0, w: W, h: H });
            expect(rect.x + rect.w).toBeLessThanOrEqual(strip.width);
            for (let y = 0; y < H; y++) {
                const start = (y * strip.width + rect.x) * 4;
                expect(strip.data.slice(start, start + W * 4))
                    .toEqual(frames[index].slice(y * W * 4, (y + 1) * W * 4));
            }
        }
        // No gutter after the last frame: nothing follows it to bleed in.
        expect(strip.width).toBe(frames.length * (W + WATER_STRIP_GUTTER_PX) - WATER_STRIP_GUTTER_PX);
    });
});
