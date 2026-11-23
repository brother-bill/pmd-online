/**
 * `lava-renderer.json`, for `core/.../ambience/lava/lava-renderer.spec.ts`:
 * what Volcanic Pit's painting says about the lava regions that spec
 * authors for itself.
 *
 * - `molten`: which pixels are the painting's lava palette (hot orange to
 *   yellow, below), as runs. The spec holds each of its regions to it.
 * - `regions`: each region's id, raster bounds and pixel count, so the spec
 *   can tell its own regions are the ones derived here.
 * - `changed`: per region, the share of its pixels whose color the bake
 *   (`bakeLavaFrame`, the renderer's own) moves between frame 0 and a
 *   quarter loop, on the painting's own colors.
 *
 * The regions are the spec's, restated: a spec cannot be imported here (its
 * tests would run), and the `regions` row is what holds the two together.
 */
import { describe } from 'vitest';
import { bakeLavaFrame } from '../../app/core/scenes/district-kit/ambience/lava/lava-frame';
import { rasterLavaRegions } from '../../app/core/scenes/district-kit/ambience/lava/lava-regions';
import { BALANCE } from '../../app/shared/config/balance.config';
import { parseZoneAmbienceSpec } from '../../app/shared/lib/zone-ambience/zone-ambience-contract';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

const SLUG = 'volcanic-pit';

/** The spec's regions, traced on the painting's six lava falls. */
const cascade = (x: number) => ({
    id: x < 240 ? 'west-cascade' : 'east-cascade', kind: 'falling' as const, height: 136,
    outline: [{ x, y: 0 }, { x: x + 30, y: 0 }, { x: x + 30, y: 136 }, { x: x + 38, y: 144 },
        { x: x + 38, y: 168 }, { x: x - 8, y: 168 }, { x: x - 8, y: 144 }, { x, y: 136 }],
    footBand: [{ x: x - 8, y: 144 }, { x: x + 38, y: 144 }, { x: x + 38, y: 168 }, { x: x - 8, y: 168 }],
});
const SIDECAR = {
    version: 1, slug: SLUG, painting: { width: 480, height: 312 }, water: [],
    lava: [
        cascade(65), cascade(385),
        { id: 'north-runnel', kind: 'flowing', direction: { x: 0, y: 1 }, speed: 8,
            outline: [{ x: 193, y: 0 }, { x: 207, y: 0 }, { x: 207, y: 40 }, { x: 193, y: 40 }] },
        { id: 'west-basin', kind: 'pool', pulse: 2, glow: 0.6,
            outline: [{ x: 19, y: 97 }, { x: 45, y: 97 }, { x: 45, y: 109 }, { x: 19, y: 109 }] },
    ],
};

/** The painting's lava palette: hot orange to yellow. */
const molten = (r: number, g: number, b: number): boolean => r >= 0xd0 && g >= 0x78 && b < 0x60;

describe('lava renderer', () => {
    deriveFixture('lava-renderer', async () => {
        const painting = await readRescuePainting(SLUG);
        const spec = parseZoneAmbienceSpec(SIDECAR, SLUG, painting)!;
        const mask = new Uint8Array(painting.width * painting.height);
        for (let p = 0; p < mask.length; p++) mask[p] = molten(painting.data[p * 4]!, painting.data[p * 4 + 1]!, painting.data[p * 4 + 2]!) ? 1 : 0;
        const frames = BALANCE.zoneAmbience.lava.frameCount;
        const rasters = rasterLavaRegions(spec);
        const changed: Record<string, number> = {};
        for (const raster of rasters) {
            const first = bakeLavaFrame(painting, raster, 0, frames);
            const middle = bakeLavaFrame(painting, raster, frames / 4, frames);
            let moved = 0;
            for (let q = 0; q < first.length; q += 4) {
                if (middle[q] !== first[q] || middle[q + 1] !== first[q + 1] || middle[q + 2] !== first[q + 2]) moved++;
            }
            changed[raster.region.id] = moved / raster.px;
        }
        return {
            width: painting.width,
            height: painting.height,
            molten: encodeRuns(mask),
            regions: rasters.map(raster => ({ id: raster.region.id, bounds: raster.bounds, px: raster.px })),
            frameCount: frames,
            changed,
        };
    });
});
