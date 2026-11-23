/**
 * `zone-night-real-zones.json`, for
 * `features/town/scenes/zone/zone-night-real-zones.spec.ts`: for the three
 * water Friend Areas traced with `water-proposal.ts` (Tadpole Pond, Mystic
 * Lake, Poison Swamp), each pixel's class under the color window its water
 * was traced in and under its land rule, as runs. The spec holds the
 * sidecar's own rastered water to those classes (no land, almost nothing
 * outside the window, most of the painted water), so a sidecar edit is
 * judged live; only the color rules live here.
 */
import { describe } from 'vitest';
import { isWaterPixel, rgbToHsl, type WaterMaskSpec } from '../../app/core/scenes/district-kit/district-water-mask';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

/** Class bits per pixel (the spec names the same two): inside the traced color window, and painted land. */
const IN_WINDOW = 1;
const LAND = 2;

interface TracedRule {
    /** The color window the water was traced in. */
    window: WaterMaskSpec;
    /** Painted ground, banks and props: never animated. */
    land: (r: number, g: number, b: number) => boolean;
}

const TRACED: Readonly<Record<string, TracedRule>> = {
    'tadpole-pond': {
        window: { hue: [155, 175], minSaturation: 0.6, minLightness: 0.35, maxLightness: 0.75, erode: 0, minRegionPx: 1 },
        // Lily pads, grass and the banks are green (the water is teal); the stumps are brown.
        land: (r, g, b) => {
            const [hue, saturation] = rgbToHsl(r, g, b);
            return saturation > 0.3 && hue >= 20 && hue <= 150;
        },
    },
    'mystic-lake': {
        window: { hue: [182, 206], minSaturation: 0.85, minLightness: 0.2, maxLightness: 0.55, erode: 0, minRegionPx: 1 },
        // The coral is yellow-green, the rocks and the weed purple.
        land: (r, g, b) => (r > b && g > b) || (r > g + 30 && b > g),
    },
    'poison-swamp': {
        window: { hue: [272, 300], minSaturation: 0.3, minLightness: 0.35, maxLightness: 0.78, erode: 0, minRegionPx: 1 },
        // The violet swamp floor, the teal stairs and towers.
        land: (r, g, b) => (b > r + 40 && b > g) || g > r,
    },
};

describe('zone night real zones', () => {
    deriveFixture('zone-night-real-zones', async () => {
        const out: Record<string, { width: number; height: number; classes: number[] }> = {};
        for (const [slug, rule] of Object.entries(TRACED)) {
            const image = await readRescuePainting(slug);
            const classes = new Uint8Array(image.width * image.height);
            for (let p = 0; p < classes.length; p++) {
                const r = image.data[p * 4]!, g = image.data[p * 4 + 1]!, b = image.data[p * 4 + 2]!;
                classes[p] = (isWaterPixel(r, g, b, rule.window) ? IN_WINDOW : 0) | (rule.land(r, g, b) ? LAND : 0);
            }
            out[slug] = { width: image.width, height: image.height, classes: encodeRuns(classes) };
        }
        return out;
    });
});
