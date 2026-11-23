/**
 * `zone-coast-real-zones.json`, for
 * `features/town/scenes/zone/zone-coast-real-zones.spec.ts`: the beach and
 * isle paintings' painted water (and Legendary Island's painted lava) by each
 * painting's own palette, as runs of a three-valued mask: 2 painted, 1 a
 * speck painted ON it (a sparkle, a glint) that painted pixels ring, 0 dry
 * ground. The spec holds the sidecars' traced regions, foam and lamps to it.
 */
import { describe } from 'vitest';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { readRescuePainting } from './zone-art';

type Rgb = readonly [number, number, number];
type Painted = (colour: Rgb, x: number, y: number) => boolean;
interface Speck { maxPx: number; colour: (colour: Rgb) => boolean }
interface Palette { wet: Painted; speck?: Speck; lava?: { painted: Painted; speck: Speck } }

const PALETTES: Readonly<Record<string, Palette>> = {
    // Sand, dark rock and palms; the sea runs from deep turquoise to the pale mint surf.
    'shallow-beach': { wet: ([r, g, b]) => g >= 128 && g >= r + 30 && b >= 100 && b >= r - 20 },
    // Deep blue sea between pale ice floes; a few white glints on the water.
    'ice-floe-beach': {
        wet: ([r, , b]) => b - r >= 60 && r <= 64,
        speck: { maxPx: 20, colour: ([r]) => r >= 240 },
    },
    // The sky and the sea below the bridge share one blue: the cove is read by place, under the bridge.
    'legendary-island': {
        wet: ([r, g, b], _x, y) => (r <= 100 && g >= 180 && b >= 220 && b <= 240) || (y >= 200 && r <= 40 && g >= 90 && b >= 200),
        speck: { maxPx: 30, colour: ([r]) => r >= 150 },
        lava: {
            painted: ([r, g, b]) => r >= 180 && r - g >= 80 && r - b >= 80,
            speck: { maxPx: 12, colour: ([r]) => r >= 200 },
        },
    },
    // Deep sea, a ring of shallows round the island and sand; white glints on the sea.
    'southern-island': {
        wet: ([r, g, b]) => g >= 220 && b >= 170 && r <= 180 && g - r >= 60,
        speck: { maxPx: 40, colour: ([, g, b]) => g >= 200 && b >= 190 },
    },
    // A floating island over a transparent void: no painted water at all.
    'final-island': { wet: () => false },
    // Open sea, the whirlpool's froth ring and its dark depths round the basalt island.
    'enclosed-island': {
        wet: ([r, g, b]) => (r <= 16 && b >= 56) || (r <= 32 && g >= 100 && b >= 140) || (g >= 160 && b >= 184 && b - r >= 60),
        speck: { maxPx: 30, colour: ([, g, b]) => g >= 150 && b >= 170 },
    },
};

interface Image { width: number; height: number; data: Uint8ClampedArray }
const rgbAt = (image: Image, p: number): Rgb => [image.data[p * 4]!, image.data[p * 4 + 1]!, image.data[p * 4 + 2]!];
const opaque = (image: Image, p: number): boolean => image.data[p * 4 + 3]! > 0;

/** 2 where painted, 1 on a speck the painted pixels ring (8-connected, off the edge), else 0. */
function paintedMask(image: Image, painted: Painted, speck?: Speck): Uint8Array {
    const { width, height } = image;
    const mask = new Uint8Array(width * height);
    for (let p = 0; p < mask.length; p++) if (opaque(image, p) && painted(rgbAt(image, p), p % width, Math.floor(p / width))) mask[p] = 2;
    if (!speck) return mask;
    const seen = new Uint8Array(mask.length);
    for (let start = 0; start < mask.length; start++) {
        if (mask[start] || seen[start]) continue;
        const group = [start];
        seen[start] = 1;
        let edge = false;
        for (let i = 0; i < group.length; i++) {
            const x = group[i]! % width, y = Math.floor(group[i]! / width);
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx, ny = y + dy, q = ny * width + nx;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height || mask[q] || seen[q]) continue;
                seen[q] = 1;
                group.push(q);
            }
        }
        if (!edge && group.length <= speck.maxPx && group.every(p => opaque(image, p) && speck.colour(rgbAt(image, p)))) {
            for (const p of group) mask[p] = 1;
        }
    }
    return mask;
}

describe('coast paintings', () => {
    deriveFixture('zone-coast-real-zones', async () => {
        const out: Record<string, { width: number; height: number; water: number[]; lava?: number[] }> = {};
        for (const [slug, palette] of Object.entries(PALETTES)) {
            const image = await readRescuePainting(slug);
            out[slug] = {
                width: image.width, height: image.height,
                water: encodeRuns(paintedMask(image, palette.wet, palette.speck)),
                ...(palette.lava ? { lava: encodeRuns(paintedMask(image, palette.lava.painted, palette.lava.speck)) } : {}),
            };
        }
        return out;
    });
});
