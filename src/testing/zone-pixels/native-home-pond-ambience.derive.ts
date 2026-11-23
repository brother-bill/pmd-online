/**
 * `native-home-pond-ambience.json`, for
 * `features/town/scenes/zone/native-home-pond-ambience.spec.ts`, per pond
 * painting (Peanut Swamp, Turtleshell Pond):
 *
 * - `water`, as runs: the opaque pixels the zone's reviewed water rule
 *   (`isWaterPixel` over the rule below) calls native water.
 * - `reflection` (Turtleshell Pond only), as runs: the four painted
 *   reflection colors the spec's component check follows.
 * - `shimmer`: the shipped `bakeWaterFrame` run over the real painting with
 *   the shipped sidecar. Per region, whether frames 0 and 4 differ; over
 *   every frame of every region, how many composited pixels darken,
 *   recolor or pass the translucent lift (`outside`), and the largest lift
 *   any channel gets (`worst`).
 */
import { describe } from 'vitest';
import PEANUT from '../../../public/zone-ambience/peanut-swamp.json';
import TURTLE from '../../../public/zone-ambience/turtleshell-pond.json';
import { bakeWaterFrame } from '../../app/core/scenes/district-kit/ambience/water/water-frame';
import { rasterWaterRegions } from '../../app/core/scenes/district-kit/ambience/water/water-regions';
import { isWaterPixel, type PixelBuffer, type WaterMaskSpec } from '../../app/core/scenes/district-kit/district-water-mask';
import { BALANCE } from '../../app/shared/config/balance.config';
import { parseZoneAmbienceSpec } from '../../app/shared/lib/zone-ambience/zone-ambience-contract';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

const ZONES: readonly { slug: string; sidecar: unknown; water: WaterMaskSpec; reflection?: readonly string[] }[] = [
    { slug: 'peanut-swamp', sidecar: PEANUT,
        water: { hue: [180, 230], minSaturation: 0.2, minLightness: 0.12, maxLightness: 0.5, erode: 0, minRegionPx: 1 } },
    { slug: 'turtleshell-pond', sidecar: TURTLE,
        water: { hue: [155, 215], minSaturation: 0.2, minLightness: 0.6, maxLightness: 1, erode: 0, minRegionPx: 1 },
        reflection: ['208,232,240', '184,232,240', '176,248,224', '224,248,224'] },
];

/** The spec's lift bound, over the composited overlay of every frame of every region. */
function shimmer(image: PixelBuffer, regions: ReturnType<typeof rasterWaterRegions>): { regions: { id: string; changes: boolean }[]; outside: number; worst: number } {
    let worst = 0, outside = 0;
    const changes: { id: string; changes: boolean }[] = [];
    for (const raster of regions) {
        const first = bakeWaterFrame(image, raster, 0), next = bakeWaterFrame(image, raster, 4);
        changes.push({ id: raster.region.id, changes: first.length !== next.length || first.some((value, i) => value !== next[i]) });
        const { x, y, w, h } = raster.mask.bounds!;
        const alpha = BALANCE.zoneAmbience.water.opacity * (raster.region.kind === 'still' ? raster.region.opacity ?? 1 : 1);
        for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount; frame++) {
            const out = bakeWaterFrame(image, raster, frame);
            for (let row = 0; row < h; row++) for (let column = 0; column < w; column++) {
                const source = ((y + row) * image.width + x + column) * 4, target = (row * w + column) * 4;
                if (!out[target + 3]) continue;
                if (Math.abs(out[target + 3]! - image.data[source + 3]! * alpha) > 1) outside++;
                for (let c = 0; c < 3; c++) {
                    const native = image.data[source + c]!;
                    const lift = (out[target + c]! - native) * out[target + 3]! / 255;
                    if (lift < 0 || lift > (255 - native) * alpha + 0.5) outside++;
                    worst = Math.max(worst, lift);
                }
            }
        }
    }
    return { regions: changes, outside, worst };
}

describe('pond paintings', () => {
    deriveFixture('native-home-pond-ambience', async () => {
        const out: Record<string, unknown> = {};
        for (const zone of ZONES) {
            const image = await readRescuePainting(zone.slug);
            const spec = parseZoneAmbienceSpec(zone.sidecar, zone.slug, image);
            if (!spec) throw new Error(`${zone.slug} sidecar does not parse against its painting`);
            const water = new Uint8Array(image.width * image.height);
            for (let p = 0; p < water.length; p++) {
                const i = p * 4;
                water[p] = image.data[i + 3] === 255 && isWaterPixel(image.data[i]!, image.data[i + 1]!, image.data[i + 2]!, zone.water) ? 1 : 0;
            }
            const row: Record<string, unknown> = { width: image.width, height: image.height, water: encodeRuns(water) };
            if (zone.reflection) {
                const colours = new Set(zone.reflection);
                const reflection = new Uint8Array(water.length);
                for (let p = 0; p < reflection.length; p++) reflection[p] = colours.has(Array.from(image.data.subarray(p * 4, p * 4 + 3)).join(',')) ? 1 : 0;
                row['reflection'] = encodeRuns(reflection);
            }
            row['shimmer'] = shimmer(image, rasterWaterRegions(spec));
            out[zone.slug] = row;
        }
        return out;
    });
});
