/**
 * `zone-ambience-mountains-sky.json`, for
 * `features/town/scenes/zone/zone-ambience-mountains-sky.spec.ts`:
 *
 * - `darkness-ridge.cyan`: which pixels are the painted cyan of the crystal
 *   tops (green and blue at least 180, red under 140), as runs. The spec
 *   counts them round the sidecar's crystal lights.
 * - `mt-moonview.moon`: the moon light's place as the sidecar had it, and the
 *   one painted color under it. The spec holds the place to the sidecar's
 *   and the color to the pale yellow disc.
 * - `rainbow-peak.sea`: which pixels are the painted sea (its blue, and the
 *   pale crest band along its edge and in its wisps), as runs. The spec holds
 *   the sidecar's rastered sea to it.
 */
import { readFileSync } from 'node:fs';
import { describe } from 'vitest';
import { parseZoneAmbienceSpec } from '../../app/shared/lib/zone-ambience/zone-ambience-contract';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { APP_ROOT, readRescuePainting } from './zone-art';

type Painting = Awaited<ReturnType<typeof readRescuePainting>>;

/** A mask of `image` under a color rule, as runs. */
function maskOf(image: Painting, rule: (r: number, g: number, b: number) => boolean): { width: number; height: number; runs: number[] } {
    const mask = new Uint8Array(image.width * image.height);
    for (let p = 0; p < mask.length; p++) mask[p] = rule(image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!) ? 1 : 0;
    return { width: image.width, height: image.height, runs: encodeRuns(mask) };
}

async function moon(): Promise<{ x: number; y: number; rgb: number[] }> {
    const image = await readRescuePainting('mt-moonview');
    const input: unknown = JSON.parse(readFileSync(`${APP_ROOT}/public/zone-ambience/mt-moonview.json`, 'utf8'));
    const light = parseZoneAmbienceSpec(input, 'mt-moonview', { width: image.width, height: image.height })?.lights?.find(entry => entry.id === 'moon');
    if (!light) throw new Error('mt-moonview: no moon light in the sidecar');
    const p = (light.y * image.width + light.x) * 4;
    return { x: light.x, y: light.y, rgb: [image.data[p]!, image.data[p + 1]!, image.data[p + 2]!] };
}

describe('zone ambience: mountains and sky', () => {
    deriveFixture('zone-ambience-mountains-sky', async () => {
        const cyan = maskOf(await readRescuePainting('darkness-ridge'), (r, g, b) => g >= 180 && b >= 180 && r < 140);
        const sea = maskOf(await readRescuePainting('rainbow-peak'),
            (r, g, b) => (b >= 200 && b - r >= 30) || (b >= 200 && g >= 230 && r >= 150 && b < 240));
        return {
            'darkness-ridge': { width: cyan.width, height: cyan.height, cyan: cyan.runs },
            'mt-moonview': { moon: await moon() },
            'rainbow-peak': { width: sea.width, height: sea.height, sea: sea.runs },
        };
    });
});
