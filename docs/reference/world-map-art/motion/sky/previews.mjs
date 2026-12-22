/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// What the owner looks at: the strip over the backdrop at x3, as the map
// shows it, down to row 120 so the pillars and the isles are in the picture.
//
//   node motion/sky/previews.mjs [strip.png] [out-dir]
//                (default the strip itself, motion/sky/previews)
//
// still-x3.png is frame 1, the picture reduced motion keeps. sky-x3.gif is
// the loop at the game's 3 fps (ImageMagick's `convert` writes it). The top
// row of before-after-x3.png is the backdrop alone, the bottom row frame 1.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createImage, readPng, writePng } from '../../pipeline/png.mjs';
import { BACKDROP, FPS, FRAMES, H, HERE, STRIP, W } from './sky.mjs';

const S = 3;
const ROWS = 120;
const strip = readPng(resolve(process.argv[2] ?? STRIP));
const out = resolve(process.argv[3] ?? resolve(HERE, 'previews'));
const backdrop = readPng(BACKDROP);
mkdirSync(out, { recursive: true });

/** The top of the map at x3 with a frame of the strip on it; null is none. */
function shot(frame) {
    const image = createImage(W * S, ROWS * S);
    for (let y = 0; y < ROWS * S; y++) {
        for (let x = 0; x < W * S; x++) {
            const sx = Math.floor(x / S);
            const sy = Math.floor(y / S);
            const o = ((frame * H + sy) * W + sx) * 4;
            const over = frame !== null && sy < H && strip.data[o + 3];
            const b = (sy * W + sx) * 4;
            image.data.set(over ? strip.data.subarray(o, o + 4) : backdrop.data.subarray(b, b + 4), (y * W * S + x) * 4);
        }
    }
    return image;
}

const still = shot(0);
writePng(join(out, 'still-x3.png'), still);
const pair = createImage(still.width, still.height * 2);
pair.data.set(shot(null).data, 0);
pair.data.set(still.data, still.data.length);
writePng(join(out, 'before-after-x3.png'), pair);

const tmp = mkdtempSync(join(tmpdir(), 'sky-'));
try {
    const files = Array.from({ length: FRAMES }, (_, f) => join(tmp, `${f}.png`));
    files.forEach((file, f) => writePng(file, shot(f)));
    execFileSync('convert', ['-delay', `1x${FPS}`, '-loop', '0', ...files, '+dither', '-layers', 'optimize', join(out, 'sky-x3.gif')]);
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
console.log(`${out}: still-x3.png, before-after-x3.png, sky-x3.gif`);
