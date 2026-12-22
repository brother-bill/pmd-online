/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// What the owner looks at: the strip on the painting, at the size the map
// shows it (x3, nearest neighbor).
//
//   node motion/sea/previews.mjs [--strip <png>] [--out <dir>]
//
// - `still-x3.png`: the whole map with frame 1, as reduced motion shows it.
// - `sea-x3.gif`: the rect and the still painting around it, looping at the
//   strip's own rate. Every color survives: the crop has far under 256.
// - `frames-x3.png`: the eight frames of that crop, top to bottom.
//
// Node composes the pixels; ImageMagick (`convert`) only packs the GIF, as
// it only writes the text in pipeline/previews.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createImage, readPng, writePng } from '../../pipeline/png.mjs';
import { FPS, FRAMES, HERE, RECT, SCALE, STRIP_PATH, readBackdrop } from './region.mjs';

const opt = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? resolve(process.argv[i + 1]) : fallback;
};
const stripPath = opt('--strip', STRIP_PATH);
const out = opt('--out', resolve(HERE, 'previews'));
if (!existsSync(stripPath)) {
    console.error(`no strip at ${stripPath}: it is not drawn yet`);
    process.exit(1);
}
mkdirSync(out, { recursive: true });

const backdrop = readBackdrop();
const strip = readPng(stripPath);

/** The painting with one frame laid over it, whole map, source px. */
function composite(frame) {
    const image = { width: backdrop.width, height: backdrop.height, data: new Uint8Array(backdrop.data) };
    for (let y = 0; y < RECT.h; y++) {
        for (let x = 0; x < RECT.w; x++) {
            const from = ((frame * RECT.h + y) * strip.width + x) * 4;
            if (strip.data[from + 3] !== 255) continue;
            image.data.set(strip.data.subarray(from, from + 4), ((RECT.y + y) * image.width + RECT.x + x) * 4);
        }
    }
    return image;
}

/** Copies a rect of `source`, scaled, into `target` with its top at `top`. */
function enlarge(source, rect, target, top = 0) {
    for (let y = 0; y < rect.h * SCALE; y++) {
        for (let x = 0; x < rect.w * SCALE; x++) {
            const from = ((rect.y + Math.floor(y / SCALE)) * source.width + rect.x + Math.floor(x / SCALE)) * 4;
            target.data.set(source.data.subarray(from, from + 4), ((top + y) * target.width + x) * 4);
        }
    }
    return target;
}

const whole = { x: 0, y: 0, w: backdrop.width, h: backdrop.height };
const crop = { x: RECT.x - 36, y: RECT.y - 30, w: RECT.w + 72, h: RECT.h + 30 };
const composites = Array.from({ length: FRAMES }, (_, f) => composite(f));

writePng(join(out, 'still-x3.png'), enlarge(composites[0], whole, createImage(whole.w * SCALE, whole.h * SCALE)));

const gap = 6;
const rowH = crop.h * SCALE + gap;
const sheet = createImage(crop.w * SCALE, rowH * FRAMES - gap);
composites.forEach((image, f) => enlarge(image, crop, sheet, f * rowH));
writePng(join(out, 'frames-x3.png'), sheet);

const work = mkdtempSync(join(tmpdir(), 'sea-strip-'));
try {
    // A GIF counts in hundredths of a second, so the frames round to 12 or 13 and the loop still lasts one second.
    const args = composites.flatMap((image, f) => {
        const path = join(work, `${f}.png`);
        writePng(path, enlarge(image, crop, createImage(crop.w * SCALE, crop.h * SCALE)));
        const ends = k => Math.round((k * 100) / FPS);
        return ['-delay', String(ends(f + 1) - ends(f)), path];
    });
    execFileSync('convert', ['-dispose', 'none', ...args, '-loop', '0', '-layers', 'optimize-frame', join(out, 'sea-x3.gif')]);
} finally {
    rmSync(work, { recursive: true, force: true });
}
console.log(`previews in ${out}`);
