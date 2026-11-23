/**
 * `friend-area-sidecars-plains.json`, for
 * `features/town/scenes/zone/friend-area-sidecars-plains.spec.ts`: Beau
 * Plains' distant lake as the painting has it.
 *
 * - `seed`: the point the lake is read from (its open water, below the
 *   rainbow's reflection), and whether that pixel is one of the lake's inks.
 * - `lake`: the lake, as runs: the 4-connected component of the lake's inks
 *   (below) the seed sits in. The spec reads its rows' spans from it and
 *   holds the sidecar's water region to them.
 */
import { describe } from 'vitest';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

/**
 * The lake's own inks: its blues, the pale band along its far shore and the
 * rainbow's reflected stripes. The rainbow's green stripe is the bank's ink
 * (#40c8a0), so it is not here.
 */
const LAKE = new Set([0x28a8f8, 0x58c8f8, 0xa0d8f8, 0x4888d8, 0x9888f0, 0xc890b0, 0x98a078, 0xb0d0a0, 0x88d8f8]);
const SEED = { x: 300, y: 85 };

describe('plains friend area sidecars', () => {
    deriveFixture('friend-area-sidecars-plains', async () => {
        const image = await readRescuePainting('beau-plains');
        const rgb = (x: number, y: number): number => {
            const p = (y * image.width + x) * 4;
            return (image.data[p]! << 16) | (image.data[p + 1]! << 8) | image.data[p + 2]!;
        };
        const lake = new Uint8Array(image.width * image.height);
        const queue = [SEED.y * image.width + SEED.x];
        lake[queue[0]!] = 1;
        for (let head = 0; head < queue.length; head++) {
            const p = queue[head]!, x = p % image.width, y = (p - x) / image.width;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
                const nx = x + dx, ny = y + dy, next = ny * image.width + nx;
                if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height || lake[next] || !LAKE.has(rgb(nx, ny))) continue;
                lake[next] = 1;
                queue.push(next);
            }
        }
        return {
            'beau-plains': {
                width: image.width,
                height: image.height,
                seed: { ...SEED, onLakeInk: LAKE.has(rgb(SEED.x, SEED.y)) },
                lakePx: queue.length,
                lake: encodeRuns(lake),
            },
        };
    });
});
