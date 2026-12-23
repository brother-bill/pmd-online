/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// PixelLab's raw frames -> feature/world-map/sea.png.
//
//   node motion/sea/build.mjs [--raw <dir>] [--out <file>]
//
// `<raw>/pick.json` says what was drawn and which frames to use:
//
//   { "layout": "wide",
//     "frames": [1, 2, 3, 4, 5, 6, 7],
//     "jobs": { "wide": { "tool": "...", "jobId": "...", "seed": 1 } } }
//
// `frames` are the seven raw indexes that become strip frames 2 to 8, read
// from `<raw>/<tile id>/<index>.png` for every tile of the layout. Strip
// frame 1 is the painting's own water, so the still picture has no seam.
//
// This only cleans up. It cuts the frames to open water, reads their colors
// back onto the painting's sea ramp and its dither grid (water.mjs), and
// fades the motion out at the rect's sides. It draws no water of its own:
// with no raw frames it stops.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createImage, encodePng, readPng } from '../../pipeline/png.mjs';
import { clamp } from '../../pipeline/raster.mjs';
import { FADE, FRAMES, HERE, LAYOUTS, RECT, STILL, STRIP_PATH, TILE_H, TILE_Y, readBackdrop, waterMask } from './region.mjs';
import { dithered, rampPosition } from './water.mjs';

const opt = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? resolve(process.argv[i + 1]) : fallback;
};
const RAW = opt('--raw', resolve(HERE, 'raw'));
const OUT = opt('--out', STRIP_PATH);

function stop(message) {
    console.error(message);
    process.exit(1);
}

const pickPath = resolve(RAW, 'pick.json');
if (!existsSync(pickPath)) stop(`no ${pickPath}: the raw frames are not drawn yet (docs/art/orders/2026-12-22-world-map-sea-strip.md)`);
const pick = JSON.parse(readFileSync(pickPath, 'utf8'));
const tiles = LAYOUTS[pick.layout];
if (!tiles) stop(`pick.json: layout "${pick.layout}" is not one of ${Object.keys(LAYOUTS).join(', ')}`);
if (pick.frames?.length !== FRAMES - 1) stop(`pick.json: frames must name ${FRAMES - 1} raw frames (strip frame 1 is the painting)`);

function rawFrame(tile, index) {
    const path = resolve(RAW, tile.id, `${index}.png`);
    if (!existsSync(path)) stop(`missing raw frame ${path}`);
    const image = readPng(path);
    if (image.width !== tile.w || image.height !== TILE_H) {
        stop(`${path} is ${image.width}x${image.height}, not ${tile.w}x${TILE_H}: the frame must line up with the painting pixel for pixel`);
    }
    return image;
}

const backdrop = readBackdrop();
const mask = waterMask(backdrop);

/** 0 in the still columns, rising to 1 over the fade. */
const sideWeight = col => clamp((Math.min(col, RECT.w - 1 - col) - STILL + 1) / FADE, 0, 1);
/** How much of each tile a column shows: neighbors cross over where they overlap. */
const tileWeights = tiles.map((tile, i) =>
    Array.from({ length: RECT.w }, (_, col) => {
        const px = RECT.x + col;
        if (px < tile.x || px >= tile.x + tile.w) return 0;
        const before = tiles[i - 1];
        const after = tiles[i + 1];
        const fromLeft = before && px < before.x + before.w ? (px - tile.x + 0.5) / (before.x + before.w - tile.x) : 1;
        const fromRight = after && px >= after.x ? (tile.x + tile.w - px - 0.5) / (tile.x + tile.w - after.x) : 1;
        return Math.min(fromLeft, fromRight);
    }),
);

const strip = createImage(RECT.w, RECT.h * FRAMES);
for (let frame = 0; frame < FRAMES; frame++) {
    const raws = frame === 0 ? [] : tiles.map(tile => rawFrame(tile, pick.frames[frame - 1]));
    for (let y = 0; y < RECT.h; y++) {
        for (let x = 0; x < RECT.w; x++) {
            if (!mask[y * RECT.w + x]) continue; // clear, and no RGB under it
            const px = RECT.x + x;
            const py = RECT.y + y;
            const still = backdrop.data.subarray((py * backdrop.width + px) * 4, (py * backdrop.width + px) * 4 + 3);
            let rgb = still;
            const side = sideWeight(x);
            if (frame > 0 && side > 0) {
                let position = (1 - side) * rampPosition(still);
                raws.forEach((raw, i) => {
                    const weight = side * tileWeights[i][x];
                    if (!weight) return;
                    const o = ((py - TILE_Y) * raw.width + px - tiles[i].x) * 4;
                    position += weight * rampPosition(raw.data.subarray(o, o + 3));
                });
                rgb = dithered(position, px, py);
            }
            strip.data.set([rgb[0], rgb[1], rgb[2], 255], ((frame * RECT.h + y) * RECT.w + x) * 4);
        }
    }
}

const bytes = encodePng(strip);
writeFileSync(OUT, bytes);
console.log(`${OUT}: ${strip.width}x${strip.height}, ${bytes.length} bytes, frames 2-${FRAMES} from ${pick.layout} ${pick.frames.join(', ')}`);
