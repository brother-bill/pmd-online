/**
 * `forest-zone-ambience.json`, for
 * `features/town/scenes/zone/forest-zone-ambience.spec.ts`: for each forest
 * whose painting holds water, which pixels fall in the color window its pools
 * were traced in, as runs. The spec holds each rastered pool of the sidecar
 * to that mask (owned nearly only painted water, and most of its pool).
 */
import { describe } from 'vitest';
import { isWaterPixel, type WaterMaskSpec } from '../../app/core/scenes/district-kit/district-water-mask';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

/** The painted water's color window, per forest with water (the other six paint none). */
const WINDOWS: Readonly<Record<string, Omit<WaterMaskSpec, 'erode' | 'minRegionPx'>>> = {
    'healing-forest': { hue: [185, 200], minSaturation: 0.8, minLightness: 0.1, maxLightness: 0.3 },
    'jungle': { hue: [183, 212], minSaturation: 0.9, minLightness: 0.28, maxLightness: 0.45 },
    'mist-rise-forest': { hue: [168, 205], minSaturation: 0.8, minLightness: 0.38, maxLightness: 0.7 },
};

describe('forest zone ambience', () => {
    deriveFixture('forest-zone-ambience', async () => {
        const out: Record<string, { width: number; height: number; water: number[] }> = {};
        for (const [slug, colors] of Object.entries(WINDOWS)) {
            const image = await readRescuePainting(slug);
            const window: WaterMaskSpec = { ...colors, erode: 0, minRegionPx: 1 };
            const mask = new Uint8Array(image.width * image.height);
            for (let p = 0; p < mask.length; p++) mask[p] = isWaterPixel(image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!, window) ? 1 : 0;
            out[slug] = { width: image.width, height: image.height, water: encodeRuns(mask) };
        }
        return out;
    });
});
