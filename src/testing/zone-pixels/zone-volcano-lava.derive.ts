/**
 * `zone-volcano-lava.json`, for `features/town/scenes/zone/zone-volcano-lava.spec.ts`:
 * what the three Volcanoes friend areas' paintings say about their lava.
 *
 * Per zone:
 * - `proposal`: the lava proposal's issues and regions, run over the
 *   painting with the shipped traces (`proposeLava`, `VOLCANO_LAVA_TRACES`).
 *   The spec holds the shipped sidecar to them.
 * - `classes`: each pixel's class against the zone's traced palettes, as
 *   runs: bit 0 set where it is the painted lava (the colors a sidecar's
 *   masks must cover), bit 1 where it is a color a mask may own (the molten
 *   colors and what is painted inside them). The spec rasters the sidecar
 *   over it.
 * - `palettes`: `hashString` of each palette's JSON, so the spec can tell
 *   the classes were drawn with the palettes it names.
 */
import { hashString } from '@singularity/pmd-contracts';
import { describe } from 'vitest';
import { proposeLava, type LavaRgb } from '../../app/features/town/scenes/district/ambience/authoring/lava-proposal';
import {
    CRATER_CORE, CRATER_LAVA_PALETTE, SCORCHED_CAP_HEART, SCORCHED_CAP_RIM, VOLCANIC_PIT_LAVA_PALETTE, VOLCANO_LAVA_TRACES,
} from '../../app/features/town/scenes/district/ambience/authoring/volcano-lava-traces';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

/** Bit 0 of a class: the painted lava. */
const MOLTEN_CLASS = 1;
/** Bit 1 of a class: a color a mask may own. */
const ALLOWED_CLASS = 2;

const ZONES: readonly { slug: 'volcanic-pit' | 'crater' | 'scorched-plains'; molten: readonly LavaRgb[]; allowed: readonly LavaRgb[] }[] = [
    { slug: 'volcanic-pit', molten: VOLCANIC_PIT_LAVA_PALETTE, allowed: VOLCANIC_PIT_LAVA_PALETTE },
    // The rings' red (208,40,0) is walkable ground, so it is neither.
    { slug: 'crater', molten: CRATER_CORE, allowed: CRATER_LAVA_PALETTE },
    // A stump's rim is its own color; inside it, the plain's oranges are molten too.
    { slug: 'scorched-plains', molten: SCORCHED_CAP_RIM.slice(0, 1), allowed: [...SCORCHED_CAP_RIM, ...SCORCHED_CAP_HEART] },
];

const rgbKey = ([r, g, b]: readonly number[]): number => (r! << 16) | (g! << 8) | b!;

describe('volcano lava', () => {
    deriveFixture('zone-volcano-lava', async () => {
        const out: Record<string, unknown> = {};
        for (const zone of ZONES) {
            const image = await readRescuePainting(zone.slug);
            const result = proposeLava(zone.slug, image, VOLCANO_LAVA_TRACES[zone.slug]);
            const molten = new Set(zone.molten.map(rgbKey)), allowed = new Set(zone.allowed.map(rgbKey));
            const classes = new Uint8Array(image.width * image.height);
            for (let p = 0; p < classes.length; p++) {
                const color = rgbKey([image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!]);
                classes[p] = (molten.has(color) ? MOLTEN_CLASS : 0) | (allowed.has(color) ? ALLOWED_CLASS : 0);
            }
            out[zone.slug] = {
                width: image.width,
                height: image.height,
                palettes: { molten: hashString(JSON.stringify(zone.molten)), allowed: hashString(JSON.stringify(zone.allowed)) },
                proposal: { issues: result.issues, lava: result.proposal?.lava ?? null },
                classes: encodeRuns(classes),
            };
        }
        return out;
    });
});
