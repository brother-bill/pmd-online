/**
 * `water-glints.json`, for `core/.../ambience/water/water-glints.spec.ts`:
 * which of Waterfall Lake's pixels are painted water, by the spec's color
 * rule (deep blue, or the pale foam and ripple highlights), as runs. The
 * spec holds every glint's plus to that mask; its alpha-only claims stand on
 * `standInPainting`.
 */
import { describe } from 'vitest';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

/** Deep blue water, or its pale foam and ripple highlights. */
const wet = (r: number, g: number, b: number): boolean => (b >= 150 && b - r >= 100) || (r >= 144 && g >= 200 && b >= 240);

describe('water glints', () => {
    deriveFixture('water-glints', async () => {
        const lake = await readRescuePainting('waterfall-lake');
        const mask = new Uint8Array(lake.width * lake.height);
        for (let p = 0; p < mask.length; p++) mask[p] = wet(lake.data[p * 4]!, lake.data[p * 4 + 1]!, lake.data[p * 4 + 2]!) ? 1 : 0;
        return { 'waterfall-lake': { width: lake.width, height: lake.height, wet: encodeRuns(mask) } };
    });
});
