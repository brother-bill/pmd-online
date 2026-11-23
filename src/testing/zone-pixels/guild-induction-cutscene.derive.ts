/**
 * `guild-induction-cutscene.json`, for
 * `features/town/scenes/hub-world/guild-induction-cutscene.spec.ts`: what
 * the Explorers guild hall still says about the room the induction stages.
 *
 * - `corner`: the color at (0, 0), the surround the room sits in.
 * - `room`: the box of every pixel that is not that color.
 * - `floor`: which pixels are the hall floor's palette (below), as runs. The
 *   spec stands the cast's footprints on it.
 */
import { describe } from 'vitest';
import { ZONE_REGISTRY } from '../../app/shared/config/zones/zone-registry';
import { GUILD_INTERIOR_ZONE } from '../../app/features/town/scenes/hub-world/guild-induction-cutscene';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readZonePainting } from './zone-art';

/**
 * The hall floor's palette: the grass (three greens) and the cobbled ring
 * in its middle (faces and joints). Walls, boards, the ladder, plants,
 * flowers and the sandy rim under the walls use none of them.
 */
const FLOOR = new Set([
    0xb7c71f, 0xc7d72f, 0xa7b71f, // grass
    0xe7e757, 0xf7e75f, 0xe7df57, 0x9f9737, 0xb7af3f, 0xa7a71f, 0xc7c72f, 0x977737, // cobbles
]);

describe('guild induction interior', () => {
    deriveFixture('guild-induction-cutscene', async () => {
        const image = await readZonePainting(ZONE_REGISTRY.find(row => row.slug === GUILD_INTERIOR_ZONE)!.image);
        const rgb = (p: number): number => (image.data[p * 4]! << 16) | (image.data[p * 4 + 1]! << 8) | image.data[p * 4 + 2]!;
        const corner = rgb(0);
        const floor = new Uint8Array(image.width * image.height);
        let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
        for (let y = 0; y < image.height; y++) {
            for (let x = 0; x < image.width; x++) {
                const p = y * image.width + x;
                floor[p] = FLOOR.has(rgb(p)) ? 1 : 0;
                if (rgb(p) === corner) continue;
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
        }
        return {
            width: image.width,
            height: image.height,
            corner,
            room: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
            floor: encodeRuns(floor),
        };
    });
});
