import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { extractWaterMask } from './district-water-mask';
import { waterShimmerFrame } from './district-water-shimmer';

const surface = [0, 192, 248] as const;
const pixels = {
    width: 3, height: 1,
    data: new Uint8ClampedArray([64, 232, 248, 255, ...surface, 255, 232, 184, 88, 255]),
};
const mask = extractWaterMask(pixels, {
    hue: [175, 215], minSaturation: 0.55, minLightness: 0.35,
    maxLightness: 0.95, erode: 0, minRegionPx: 1,
});

describe('painted water shimmer', () => {
    it('fades the original glint in place, leaving flat water unchanged', () => {
        const bright = waterShimmerFrame(pixels, mask, surface, 0);
        const dim = waterShimmerFrame(pixels, mask, surface, BALANCE.districtWaterShimmerFrames / 2);
        expect(bright.slice(0, 4)).toEqual(pixels.data.slice(0, 4));
        expect(dim[0]).toBeLessThan(bright[0]);
        expect(dim[0]).toBeGreaterThan(surface[0]);
        expect(dim.slice(4, 8)).toEqual(bright.slice(4, 8));
        expect(bright.slice(4, 8)).toEqual(pixels.data.slice(4, 8));
    });

    it('keeps excluded banks transparent in every frame, including holes in the bounds', () => {
        const boundedMask = { ...mask, bounds: { x: 0, y: 0, w: 3, h: 1 } };
        for (let frame = 0; frame < BALANCE.districtWaterShimmerFrames; frame++) {
            const out = waterShimmerFrame(pixels, boundedMask, surface, frame);
            expect(out.slice(8)).toEqual(new Uint8ClampedArray(4));
            expect(out[3]).toBe(255);
            expect(out[7]).toBe(255);
        }
    });

    it('loops without drifting any pixels', () => {
        expect(waterShimmerFrame(pixels, mask, surface, BALANCE.districtWaterShimmerFrames))
            .toEqual(waterShimmerFrame(pixels, mask, surface, 0));
    });
});
