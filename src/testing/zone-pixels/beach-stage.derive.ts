/**
 * `beach-stage.json`, for `features/story/scenes/beach-intro/beach-stage.spec.ts`:
 * what the Explorers beach still says about the stage cut out of it.
 *
 * - `floor`: which of the painting's pixels are sand by the spec's floor
 *   rule (below), as runs. The spec walks the cast over it.
 * - `water`: the stage's water window (`extractWaterMask` with
 *   `BEACH_STAGE.water.mask`, recorded beside it) summed: its regions, its
 *   bounds, the range of blue and the lowest hue under it, its most common
 *   color and how many pixels have it, and how many pixels the shimmer moves
 *   between frame 0 and the half loop on `BEACH_STAGE.water.surface`.
 * - `deepBand`: the one sampled color the spec names, the deep band along
 *   the top of the stage, at the point it reads.
 */
import { describe } from 'vitest';
import { extractWaterMask, rgbToHsl } from '../../app/core/scenes/district-kit/district-water-mask';
import { waterShimmerFrame } from '../../app/core/scenes/district-kit/district-water-shimmer';
import { BEACH_PAINTING_URL, BEACH_STAGE } from '../../app/features/story/scenes/beach-intro/beach-stage';
import { BALANCE } from '../../app/shared/config/balance.config';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readZonePainting } from './zone-art';

/**
 * Sand, wet or dry, and the pale trail of the west cliffs: warm (red over
 * green over blue) and light, with green at least 0.7 of red. The beach's
 * rocks are the same warm family but redder (green ≤ 0.64 of red, their
 * highlights included), the sea is blue and the palms and grass are green,
 * so none of them passes.
 */
const isFloor = (r: number, g: number, b: number): boolean => r >= 160 && r > g && g > b && g / r >= 0.7;

describe('beach stage', () => {
    deriveFixture('beach-stage', async () => {
        const painting = await readZonePainting(BEACH_PAINTING_URL);
        const { data, width } = painting;
        const floor = new Uint8Array(painting.width * painting.height);
        for (let p = 0; p < floor.length; p++) floor[p] = isFloor(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!) ? 1 : 0;

        const { mask: spec, surface } = BEACH_STAGE.water;
        const mask = extractWaterMask(painting, spec);
        let minBlue = 255, maxBlue = 0, minHue = 360;
        const counts = new Map<number, number>();
        for (let p = 0; p < mask.data.length; p++) {
            if (!mask.data[p]) continue;
            const r = data[p * 4]!, g = data[p * 4 + 1]!, b = data[p * 4 + 2]!;
            minBlue = Math.min(minBlue, b);
            maxBlue = Math.max(maxBlue, b);
            minHue = Math.min(minHue, rgbToHsl(r, g, b)[0]);
            const key = (r << 16) | (g << 8) | b;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        const [modeKey, modePx] = [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
        const frames = [0, BALANCE.districtWaterShimmerFrames / 2].map(frame => waterShimmerFrame(painting, mask, surface, frame));
        let moving = 0;
        for (let at = 0; at < frames[0]!.length; at++) if (frames[0]![at] !== frames[1]![at]) moving++;

        const deep = { x: BEACH_STAGE.backdrop.crop.x + BEACH_STAGE.width / 2, y: BEACH_STAGE.backdrop.crop.y + 4 };
        const at = (deep.y * width + deep.x) * 4;
        return {
            width: painting.width,
            height: painting.height,
            floor: encodeRuns(floor),
            water: {
                mask: spec,
                surface,
                regions: mask.regions.length,
                largestRegionPx: mask.regions[0]?.px ?? 0,
                px: mask.px,
                bounds: mask.bounds,
                blue: [minBlue, maxBlue],
                minHue,
                modeColor: [(modeKey >> 16) & 0xff, (modeKey >> 8) & 0xff, modeKey & 0xff],
                modePx,
                shimmerMoving: moving,
            },
            deepBand: { ...deep, rgb: [data[at], data[at + 1], data[at + 2]] },
        };
    });
});
