// What the sky strip's scripts share: the band's size, the sky without its
// clouds, which pixels of the shipped backdrop are sky, and where its ten
// painted clouds stand. All of it is read from the shipped backdrop, so a
// re-cut backdrop is measured again and never assumed.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../pipeline/png.mjs';
import { RAMPS } from '../../pipeline/ramps.mjs';
import { bayer, clamp, hex } from '../../pipeline/raster.mjs';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const PKG = resolve(HERE, '../..');
export const BACKDROP = resolve(PKG, 'feature/world-map/backdrop.png');
export const STRIP = resolve(PKG, 'feature/world-map/sky.png');

/** `WORLD_MAP_STRIPS.sky` in world-map.config.ts: the rect is at (0, 0). */
export const W = 640;
export const H = 84;
export const FRAMES = 4;
export const FPS = 3;
/** A guide tile's side. Each cloud gets one, 1:1, on transparency. */
export const TILE = 64;
/** How many clouds `dress-backdrop.mjs` paints in the band. */
export const CLOUDS = 10;

export const at = (x, y) => y * W + x;
export const pack = ([r, g, b]) => (r << 16) | (g << 8) | b;
export const unpack = v => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
/** The pixel at (x, y) as one number; the alpha is read apart. */
export const rgbAt = (image, x, y) => pack(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

export const CLOUD_RAMP = RAMPS.cloud.map(h => pack(hex(h)));
const SKY_RAMP = RAMPS.sky.map(h => pack(hex(h)));
/** The cloud ramp's light lavender is also the sky's color at the horizon. */
export const SKY_ONLY = SKY_RAMP.filter(c => !CLOUD_RAMP.includes(c));

/** The sky with no cloud on it: `paint-backdrop.mjs`'s own gradient and dither. */
export function skyPlate() {
    const plate = new Int32Array(W * H);
    for (let y = 0; y < H; y++) {
        const t = y / (H - 1);
        for (let x = 0; x < W; x++) {
            const v = 0.3 + t * t * 2.9 + (bayer(x, y) - 0.5) * 0.85;
            plate[at(x, y)] = SKY_RAMP[Math.round(clamp(v, 0, SKY_RAMP.length - 1))];
        }
    }
    return plate;
}

/**
 * Reads the backdrop's band: `sky` is 1 where the pixel is sky or cloud (the
 * only place the strip may paint), and `clouds` are the painted clouds from
 * left to right, each with its pixels and the corner of its guide tile.
 */
export function readBand(backdrop = readPng(BACKDROP)) {
    const plate = skyPlate();
    const isPlate = (x, y) => rgbAt(backdrop, x, y) === plate[at(x, y)];
    const isCloud = (x, y) => !isPlate(x, y) && CLOUD_RAMP.includes(rgbAt(backdrop, x, y));

    // Flooded from the top right corner, so a scrap of painted sky adrift in
    // the void, or a gray on a pillar, is not taken for sky.
    const sky = new Uint8Array(W * H);
    const stack = [[W - 1, 0]];
    while (stack.length) {
        const [x, y] = stack.pop();
        if (x < 0 || y < 0 || x >= W || y >= H || sky[at(x, y)] || !(isPlate(x, y) || isCloud(x, y))) continue;
        sky[at(x, y)] = 1;
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }

    const clouds = [];
    const seen = new Uint8Array(W * H);
    for (let x0 = 0; x0 < W; x0++) {
        for (let y0 = 0; y0 < H; y0++) {
            if (seen[at(x0, y0)] || !sky[at(x0, y0)] || !isCloud(x0, y0)) continue;
            const pixels = [];
            const open = [[x0, y0]];
            seen[at(x0, y0)] = 1;
            while (open.length) {
                const [x, y] = open.pop();
                pixels.push([x, y]);
                // Two pixels of reach: a lobe can stand one pixel off its cloud.
                for (let ny = Math.max(0, y - 2); ny <= Math.min(H - 1, y + 2); ny++) {
                    for (let nx = Math.max(0, x - 2); nx <= Math.min(W - 1, x + 2); nx++) {
                        if (seen[at(nx, ny)] || !sky[at(nx, ny)] || !isCloud(nx, ny)) continue;
                        seen[at(nx, ny)] = 1;
                        open.push([nx, ny]);
                    }
                }
            }
            clouds.push(pixels);
        }
    }
    if (clouds.length !== CLOUDS) throw new Error(`${clouds.length} painted clouds in the band, expected ${CLOUDS}`);

    return {
        backdrop,
        plate,
        sky,
        clouds: clouds.map((pixels, i) => {
            const xs = pixels.map(p => p[0]);
            const ys = pixels.map(p => p[1]);
            const box = { x: Math.min(...xs), y: Math.min(...ys) };
            box.w = Math.max(...xs) - box.x + 1;
            box.h = Math.max(...ys) - box.y + 1;
            // Near the horizon a cloud's lavender can be the sky's own color at
            // that pixel. Between two pixels of the cloud it belongs to the cloud.
            const own = new Set(pixels.map(([x, y]) => at(x, y)));
            for (let y = box.y; y < box.y + box.h; y++) {
                for (let x = box.x + 1; x < box.x + box.w - 1; x++) {
                    if (own.has(at(x, y)) || !CLOUD_RAMP.includes(plate[at(x, y)])) continue;
                    if (own.has(at(x - 1, y)) && own.has(at(x + 1, y))) pixels.push([x, y]);
                }
            }
            return {
                id: `cloud-${String(i + 1).padStart(2, '0')}`,
                box,
                pixels,
                tileX: box.x - Math.floor((TILE - box.w) / 2),
                tileY: box.y - Math.floor((TILE - box.h) / 2),
            };
        }),
    };
}
