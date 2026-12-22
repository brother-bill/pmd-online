/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The clean-up: PixelLab's raw cloud frames to the strip the game loads.
//
//   node motion/sky/compose.mjs [raw-dir] [out.png]
//                (default motion/sky/raw, feature/world-map/sky.png)
//
// Reads <raw-dir>/cloud-NN/frame-1.png … frame-4.png, 64x64 each, as they
// came back. Per frame, every raw pixel at alpha >= 128 snaps to the nearest
// of the backdrop's four cloud colors and lands where its guide tile was cut
// from. Where the painted cloud stood and the new one does not, the strip
// repaints the backdrop's own sky, dither and all. Everything else stays
// clear, so there is no edge to see and no cloud is shown twice.
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { toLab } from '../../pipeline/finish.mjs';
import { createImage, readPng, writePng } from '../../pipeline/png.mjs';
import { CLOUD_RAMP, FRAMES, H, HERE, STRIP, TILE, W, at, readBand, unpack } from './sky.mjs';

const raw = resolve(process.argv[2] ?? resolve(HERE, 'raw'));
const out = resolve(process.argv[3] ?? STRIP);
const { plate, sky, clouds } = readBand();

const wanted = clouds.flatMap(c => Array.from({ length: FRAMES }, (_, f) => resolve(raw, c.id, `frame-${f + 1}.png`)));
const missing = wanted.filter(path => !existsSync(path));
if (missing.length) {
    console.error(`${missing.length} of ${wanted.length} raw frames are missing from ${raw}, nothing written: ${missing.map(path => relative(raw, path)).join(', ')}`);
    process.exit(1);
}

const ramp = CLOUD_RAMP.map(rgb => ({ rgb: unpack(rgb), lab: toLab(unpack(rgb)) }));
const nearest = rgb => {
    const lab = toLab(rgb);
    const distance = c => (lab[0] - c.lab[0]) ** 2 + (lab[1] - c.lab[1]) ** 2 + (lab[2] - c.lab[2]) ** 2;
    return ramp.reduce((best, c) => (distance(c) < distance(best) ? c : best)).rgb;
};

const strip = createImage(W, H * FRAMES);
let cut = 0;
for (let f = 0; f < FRAMES; f++) {
    const set = (x, y, rgb) => strip.data.set([...rgb, 255], ((f * H + y) * W + x) * 4);
    for (const cloud of clouds) for (const [x, y] of cloud.pixels) set(x, y, unpack(plate[at(x, y)]));
    for (const cloud of clouds) {
        const tile = readPng(resolve(raw, cloud.id, `frame-${f + 1}.png`));
        if (tile.width !== TILE || tile.height !== TILE) {
            throw new Error(`${cloud.id}/frame-${f + 1}.png is ${tile.width}x${tile.height}, expected ${TILE}x${TILE}`);
        }
        for (let ty = 0; ty < TILE; ty++) {
            for (let tx = 0; tx < TILE; tx++) {
                const o = (ty * TILE + tx) * 4;
                if (tile.data[o + 3] < 128) continue;
                const x = cloud.tileX + tx;
                const y = cloud.tileY + ty;
                if (x < 0 || y < 0 || x >= W || y >= H || !sky[at(x, y)]) cut++;
                else set(x, y, nearest([...tile.data.subarray(o, o + 3)]));
            }
        }
    }
}
writePng(out, strip);
console.log(`${out}: ${W}x${H * FRAMES}, ${FRAMES} frames${cut ? `, ${cut} raw pixels cut off outside the sky` : ''}`);
