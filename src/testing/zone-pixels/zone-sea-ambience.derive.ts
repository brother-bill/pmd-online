/**
 * `zone-sea-ambience.json`, for
 * `features/town/scenes/zone/zone-sea-ambience.spec.ts`, per sea painting:
 *
 * - `glowFloor`: the 97th-percentile luma over the opaque pixels (the
 *   brightest 3% is where a painting paints glow), and `glow`, as runs,
 *   every pixel whose luma reaches it. A light sits on painted glow when its
 *   disk holds a `glow` pixel.
 * - `openWater` (Treasure Sea only): the open-water palette, as runs.
 */
import { describe } from 'vitest';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

const SLUGS = ['treasure-sea', 'bountiful-sea', 'serene-sea', 'deep-sea-floor', 'deep-sea-current', 'seafloor-cave'] as const;
/** Treasure Sea's open water round the wreck. */
const OPEN_WATER = (r: number, g: number, b: number): boolean => b >= 240 && r <= 100 && g >= 150;

interface Image { width: number; height: number; data: Uint8ClampedArray }
const luma = (image: Image, p: number): number =>
    0.2126 * image.data[p * 4]! + 0.7152 * image.data[p * 4 + 1]! + 0.0722 * image.data[p * 4 + 2]!;

function glowFloor(image: Image): number {
    const values: number[] = [];
    for (let p = 0; p < image.width * image.height; p++) if (image.data[p * 4 + 3]! > 0) values.push(luma(image, p));
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length * 0.97)]!;
}

describe('sea paintings', () => {
    deriveFixture('zone-sea-ambience', async () => {
        const out: Record<string, { width: number; height: number; glowFloor: number; glow: number[]; openWater?: number[] }> = {};
        for (const slug of SLUGS) {
            const image = await readRescuePainting(slug);
            const floor = glowFloor(image);
            const glow = new Uint8Array(image.width * image.height);
            for (let p = 0; p < glow.length; p++) glow[p] = luma(image, p) >= floor ? 1 : 0;
            const row: (typeof out)[string] = { width: image.width, height: image.height, glowFloor: floor, glow: encodeRuns(glow) };
            if (slug === 'treasure-sea') {
                const open = new Uint8Array(glow.length);
                for (let p = 0; p < open.length; p++) open[p] = OPEN_WATER(image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!) ? 1 : 0;
                row.openWater = encodeRuns(open);
            }
            out[slug] = row;
        }
        return out;
    });
});
