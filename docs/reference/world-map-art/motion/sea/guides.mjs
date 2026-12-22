/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The pictures PixelLab animates: crops of the committed painting.
//
//   node motion/sea/guides.mjs [--out <dir>]
//
// For each tile in `LAYOUTS`: `<id>-painted.png` is the painting as it is,
// and `<id>-smooth.png` has the sea's 4x4 dither averaged out, for a model
// that turns the dither into shimmer. Also writes `water-mask.png`, white
// where the strip may draw, to look at: build.mjs and check.mjs read the
// mask off the painting, not off this file.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createImage, writePng } from '../../pipeline/png.mjs';
import { HERE, LAYOUTS, RECT, SEA, TILE_H, TILE_Y, hexAt, readBackdrop, waterMask } from './region.mjs';
import { blended } from './water.mjs';

const outArg = process.argv.indexOf('--out');
const out = outArg >= 0 ? resolve(process.argv[outArg + 1]) : resolve(HERE, 'guide');
mkdirSync(out, { recursive: true });

const backdrop = readBackdrop();
const mask = waterMask(backdrop);
const inRect = (x, y) => x >= RECT.x && y >= RECT.y && x < RECT.x + RECT.w && y < RECT.y + RECT.h;
const isWater = (x, y) => inRect(x, y) && mask[(y - RECT.y) * RECT.w + x - RECT.x] === 1;
/** Foam and glints keep their edge: only the four body colors are averaged. */
const bodyStep = (x, y) => {
    if (!isWater(x, y)) return -1;
    const step = SEA.indexOf(hexAt(backdrop, x, y));
    return step <= 3 ? step : -1;
};

/** The mean ramp step over the dither's own 4x4 period, or null off the sea's body. */
function smoothStep(x, y) {
    if (bodyStep(x, y) < 0) return null;
    let sum = 0;
    let n = 0;
    for (let dy = -1; dy <= 2; dy++) {
        for (let dx = -1; dx <= 2; dx++) {
            const step = bodyStep(x + dx, y + dy);
            if (step < 0) continue;
            sum += step;
            n++;
        }
    }
    return sum / n;
}

for (const { id, x: tx, w } of Object.values(LAYOUTS).flat()) {
    const painted = createImage(w, TILE_H);
    const smooth = createImage(w, TILE_H);
    for (let y = 0; y < TILE_H; y++) {
        for (let x = 0; x < w; x++) {
            const from = ((TILE_Y + y) * backdrop.width + tx + x) * 4;
            const to = (y * w + x) * 4;
            const pixel = backdrop.data.subarray(from, from + 4);
            painted.data.set(pixel, to);
            const step = smoothStep(tx + x, TILE_Y + y);
            smooth.data.set(step === null ? pixel : [...blended(step), 255], to);
        }
    }
    writePng(resolve(out, `${id}-painted.png`), painted);
    writePng(resolve(out, `${id}-smooth.png`), smooth);
}

const maskImage = createImage(RECT.w, RECT.h);
mask.forEach((on, i) => {
    if (on) maskImage.data.set([255, 255, 255, 255], i * 4);
});
writePng(resolve(out, 'water-mask.png'), maskImage);
console.log(`guides in ${out}; ${mask.reduce((a, v) => a + v, 0)} of ${mask.length} rect pixels are open water`);
