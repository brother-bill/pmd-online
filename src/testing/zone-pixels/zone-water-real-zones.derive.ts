/**
 * `zone-water-real-zones.json`, for
 * `features/town/scenes/zone/zone-water-real-zones.spec.ts`: Waterfall Lake's
 * and Rub-a-Dub River's pixel classes by the spec's color rules, each as
 * runs:
 *
 * - `wet`: painted water in both palettes, saturated blue or the near-white
 *   foam and sparkle family.
 * - `land`: grass, sand, rock, timber and the wheel, which all carry more
 *   red or green than blue.
 * - `foam`: the falls' pure painted foam white (248, 248, 248).
 * - `wheel` (the river only): the water wheel's red timber.
 */
import { describe } from 'vitest';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

type Rule = (r: number, g: number, b: number) => boolean;
const wet: Rule = (r, g, b) => (b >= 150 && b - r >= 100) || (r >= 144 && g >= 200 && b >= 240);
const land: Rule = (r, g, b) => g > b + 8 || r > b + 8;
const foam: Rule = (r, g, b) => r === 248 && g === 248 && b === 248;
const wheel: Rule = (r, g, b) => r > 100 && r > g + 40 && r > b + 40;

const CLASSES: Readonly<Record<string, Readonly<Record<string, Rule>>>> = {
    'waterfall-lake': { wet, land, foam },
    'rub-a-dub-river': { wet, land, foam, wheel },
};

describe('lake and river paintings', () => {
    deriveFixture('zone-water-real-zones', async () => {
        const out: Record<string, Record<string, number | number[]>> = {};
        for (const [slug, rules] of Object.entries(CLASSES)) {
            const image = await readRescuePainting(slug);
            const row: Record<string, number | number[]> = { width: image.width, height: image.height };
            for (const [name, rule] of Object.entries(rules)) {
                const mask = new Uint8Array(image.width * image.height);
                for (let p = 0; p < mask.length; p++) mask[p] = rule(image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!) ? 1 : 0;
                row[name] = encodeRuns(mask);
            }
            out[slug] = row;
        }
        return out;
    });
});
