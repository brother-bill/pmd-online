/**
 * `home-zones-lakes-shores.witness.json`, for
 * `features/home/scenes/home-zones-lakes-shores.witness.spec.ts`: which of
 * each lake and shore painting's pixels are painted water by that zone's own
 * color rule (`isWaterPixel` over the spec below), as runs. The spec probes
 * its witness points (water, scenery, ground) in that mask.
 */
import { describe } from 'vitest';
import { isWaterPixel, type WaterMaskSpec } from '../../app/core/scenes/district-kit/district-water-mask';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

/** What painted water looks like on each painting. */
const PAINTED_WATER: Readonly<Record<string, WaterMaskSpec>> = {
    // The surf's first pale band through the open sea; the sand is hue 60.
    'shallow-beach': { hue: [125, 170], minSaturation: 0.4, minLightness: 0.55, maxLightness: 0.9, erode: 0, minRegionPx: 1 },
    // The open sea between the floes; the ice is the same hue but pale and grey.
    'ice-floe-beach': { hue: [195, 220], minSaturation: 0.6, minLightness: 0.2, maxLightness: 0.5, erode: 0, minRegionPx: 1 },
};

describe('lake and shore witnesses', () => {
    deriveFixture('home-zones-lakes-shores.witness', async () => {
        const out: Record<string, { width: number; height: number; water: number[] }> = {};
        for (const [slug, rule] of Object.entries(PAINTED_WATER)) {
            const image = await readRescuePainting(slug);
            const mask = new Uint8Array(image.width * image.height);
            for (let p = 0; p < mask.length; p++) mask[p] = isWaterPixel(image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!, rule) ? 1 : 0;
            out[slug] = { width: image.width, height: image.height, water: encodeRuns(mask) };
        }
        return out;
    });
});
