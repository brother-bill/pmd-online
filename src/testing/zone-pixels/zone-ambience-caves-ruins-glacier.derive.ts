/**
 * `zone-ambience-caves-ruins-glacier.json`, for
 * `features/town/scenes/zone/zone-ambience-caves-ruins-glacier.spec.ts`:
 *
 * - `lights`: for every painted light in the ten sidecars, the light as it
 *   was read (id, place, radius, color) and the nearest painted color to the
 *   one it casts within half its radius (RGB distance). The spec holds the
 *   recorded light to the sidecar's and the distance to its bound, so moving
 *   or recoloring a light fails until this is regenerated and judged again.
 * - `echo-cave.pools`: each pixel's class under Echo Cave's two pool teals:
 *   0 another color, 1 a teal speck (a 4-connected component under 100 px),
 *   2 a teal pool pixel. The spec holds its rastered water to it.
 * - `frigid-cavern.classes`: bits per pixel, 1 the inlaid snowflake's color,
 *   2 the disc's rim colors, 4 pale (blue at least 150 and the largest
 *   channel). The spec holds its rastered ice to it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe } from 'vitest';
import { parseZoneAmbienceSpec } from '../../app/shared/lib/zone-ambience/zone-ambience-contract';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { APP_ROOT, readRescuePainting } from './zone-art';

const SLUGS = ['echo-cave', 'dragon-cave', 'boulder-cave', 'cryptic-cave', 'decrepit-lab', 'power-plant',
    'ancient-ruins', 'aged-chamber-an', 'aged-chamber-o', 'frigid-cavern'];

interface DerivedLight { id: string; x: number; y: number; radius: number; color: string; nearest: number }

const hexRgb = (hex: string): number[] => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));

/** The two teal colors Echo Cave paints its pools in. */
const pool = (r: number, g: number, b: number): boolean => (r === 8 && g === 120 && b === 112) || (r === 24 && g === 88 && b === 72);
/** Frigid Cavern's disc rim, which the ice stops short of. */
const rim = (r: number, g: number, b: number): boolean => (r === 184 && g === 208 && b === 224) || (r === 176 && g === 192 && b === 216);
/** The snowflake inlaid in the ice. */
const flake = (r: number, g: number, b: number): boolean => r === 176 && g === 184 && b === 224;

async function lightsOf(slug: string): Promise<DerivedLight[]> {
    const image = await readRescuePainting(slug);
    const input: unknown = JSON.parse(readFileSync(`${APP_ROOT}/public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    if (!spec) throw new Error(`${slug} sidecar does not parse against its painting`);
    return (spec.lights ?? []).map(light => {
        const target = hexRgb(light.color);
        const window = Math.max(4, Math.round(light.radius / 2));
        let nearest = Infinity;
        for (let y = Math.max(0, light.y - window); y <= Math.min(image.height - 1, light.y + window); y++) {
            for (let x = Math.max(0, light.x - window); x <= Math.min(image.width - 1, light.x + window); x++) {
                if (Math.hypot(x - light.x, y - light.y) > window) continue;
                const p = (y * image.width + x) * 4;
                nearest = Math.min(nearest, Math.hypot(image.data[p]! - target[0]!, image.data[p + 1]! - target[1]!, image.data[p + 2]! - target[2]!));
            }
        }
        return { id: light.id, x: light.x, y: light.y, radius: light.radius, color: light.color, nearest };
    });
}

async function echoPools(): Promise<{ width: number; height: number; pools: number[] }> {
    const image = await readRescuePainting('echo-cave');
    const { width, height } = image;
    const classes = new Uint8Array(width * height);
    for (let p = 0; p < classes.length; p++) if (pool(image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!)) classes[p] = 1;
    // The pools are the teal components of 100 px or more; a speck of the same teal in the rock is not one.
    const seen = new Uint8Array(width * height);
    for (let start = 0; start < classes.length; start++) {
        if (!classes[start] || seen[start]) continue;
        const members = [start];
        seen[start] = 1;
        for (let head = 0; head < members.length; head++) {
            const c = members[head]!, x = c % width, y = (c - x) / width;
            for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
                const n = ny * width + nx;
                if (nx >= 0 && ny >= 0 && nx < width && ny < height && classes[n] && !seen[n]) { seen[n] = 1; members.push(n); }
            }
        }
        if (members.length >= 100) for (const c of members) classes[c] = 2;
    }
    return { width, height, pools: encodeRuns(classes) };
}

async function frigidClasses(): Promise<{ width: number; height: number; classes: number[] }> {
    const image = await readRescuePainting('frigid-cavern');
    const classes = new Uint8Array(image.width * image.height);
    for (let p = 0; p < classes.length; p++) {
        const r = image.data[p * 4]!, g = image.data[p * 4 + 1]!, b = image.data[p * 4 + 2]!;
        classes[p] = (flake(r, g, b) ? 1 : 0) | (rim(r, g, b) ? 2 : 0) | (b >= 150 && b >= r && b >= g ? 4 : 0);
    }
    return { width: image.width, height: image.height, classes: encodeRuns(classes) };
}

describe('zone ambience: caves, ruins and glacier', () => {
    deriveFixture('zone-ambience-caves-ruins-glacier', async () => {
        const shipped = new Set(readdirSync(`${APP_ROOT}/public/zone-ambience`));
        const lights: Record<string, DerivedLight[]> = {};
        for (const slug of SLUGS) {
            if (!shipped.has(`${slug}.json`)) throw new Error(`${slug} has no shipped sidecar`);
            lights[slug] = await lightsOf(slug);
        }
        return { lights, 'echo-cave': await echoPools(), 'frigid-cavern': await frigidClasses() };
    });
});
