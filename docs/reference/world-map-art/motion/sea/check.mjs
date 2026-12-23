/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The sea strip's gate: every rule the order sets that a script can read.
//
//   node motion/sea/check.mjs [<strip.png>]
//
// It reads the finished PNG and the committed painting and nothing else, so
// it holds whatever drew the strip. Prints every line, then exits 1 if any
// failed.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadObjectPalette } from '../../pipeline/finish.mjs';
import { decodePng } from '../../pipeline/png.mjs';
import { FPS, FRAMES, RECT, STILL, STRIP_PATH, hexAt, readBackdrop, waterMask } from './region.mjs';

const MAX_COLORS = 64;
/** The order asks for about 60 KB. */
const MAX_BYTES = 80 * 1024;
/** WCAG 2.3.1's general flash: a pair of opposing luminance changes of 0.1 or more, over three a second. */
const FLASH_STEP = 0.1;
const FLASHES_PER_SECOND = 3;
/** Far under the criterion's own area (a quarter of a 341x256 block): some glints may twinkle, the sea may not. */
const MAX_FLASHING_SHARE = 0.02;
/** The whole sea may not brighten and darken together. */
const MAX_PULSE = 0.03;
/** A step into or out of frame 1 against the middle step between the others. */
const MAX_LOOP_JUMP = 1.6;

const path = process.argv[2] ? resolve(process.argv[2]) : STRIP_PATH;
if (!existsSync(path)) {
    console.error(`FAIL  no strip at ${path}: it is not drawn yet`);
    process.exit(1);
}
const bytes = readFileSync(path);
const strip = decodePng(bytes);

let failed = 0;
const check = (name, ok, detail) => {
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`);
};

const wantedH = RECT.h * FRAMES;
check('size', strip.width === RECT.w && strip.height === wantedH, `${strip.width}x${strip.height}, want ${RECT.w}x${wantedH} (${FRAMES} frames of ${RECT.w}x${RECT.h})`);
if (failed) process.exit(1); // nothing below can be read off another size
check('bytes', bytes.length <= MAX_BYTES, `${bytes.length}, cap ${MAX_BYTES}`);

const backdrop = readBackdrop();
const mask = waterMask(backdrop);
const { w, h } = RECT;
const at = (frame, i) => (frame * w * h + i) * 4;
const alpha = (frame, i) => strip.data[at(frame, i) + 3];
const color = (frame, i) => hexAt(strip, i % w, frame * h + Math.floor(i / w));
const painted = i => hexAt(backdrop, RECT.x + (i % w), RECT.y + Math.floor(i / w));
const frames = Array.from({ length: FRAMES }, (_, f) => f);
const pixels = Array.from({ length: w * h }, (_, i) => i);
const water = pixels.filter(i => mask[i]);

let partial = 0;
let dirty = 0;
for (let o = 0; o < strip.data.length; o += 4) {
    const a = strip.data[o + 3];
    if (a !== 0 && a !== 255) partial++;
    if (a === 0 && (strip.data[o] || strip.data[o + 1] || strip.data[o + 2])) dirty++;
}
check('alpha', partial === 0, `${partial} pixels neither 0 nor 255`);
check('clear pixels', dirty === 0, `${dirty} clear pixels carry RGB`);

const overLand = frames.map(f => pixels.filter(i => !mask[i] && alpha(f, i)).length);
check('no pixel over land', overLand.every(n => n === 0), `opaque land pixels per frame ${overLand.join(' ')}`);
const holes = frames.map(f => water.filter(i => !alpha(f, i)).length);
check('no hole in the water', holes.every(n => n === 0), `clear water pixels per frame ${holes.join(' ')}`);

const colors = new Set(frames.flatMap(f => pixels.filter(i => alpha(f, i)).map(i => color(f, i))));
const palette = new Set(loadObjectPalette().map(c => c.hex.toUpperCase()));
const off = [...colors].filter(c => !palette.has(c));
check('colors', colors.size > 0 && colors.size <= MAX_COLORS, `${colors.size}, cap ${MAX_COLORS}`);
check('palette', off.length === 0, off.length ? `not in object-palette.json: ${off.slice(0, 8).join(' ')}` : 'all in object-palette.json');

const seam = water.filter(i => color(0, i) !== painted(i)).length;
check('frame 1 is the painting', seam === 0, `${seam} pixels differ`);
const sides = water.filter(i => i % w < STILL || i % w >= w - STILL);
const moved = frames.map(f => sides.filter(i => color(f, i) !== painted(i)).length);
check('still sides', moved.every(n => n === 0), `pixels off the painting in the ${STILL} columns at each side, per frame ${moved.join(' ')}`);

const steps = frames.map(f => water.filter(i => color(f, i) !== color((f + 1) % FRAMES, i)).length / water.length);
const percent = v => `${(v * 100).toFixed(1)}%`;
check('every frame moves', steps.every(s => s >= 0.005), `water changed per step ${steps.map(percent).join(' ')}`);
const inner = steps.slice(1, -1).sort((a, b) => a - b);
const middle = (inner[Math.floor((inner.length - 1) / 2)] + inner[Math.ceil((inner.length - 1) / 2)]) / 2;
const jump = Math.max(steps[0], steps[FRAMES - 1]);
check('loop', jump <= middle * MAX_LOOP_JUMP, `into and out of frame 1 ${percent(steps[FRAMES - 1])} and ${percent(steps[0])}, against ${percent(middle)} between the others`);

const luminance = c => {
    const [r, g, b] = [1, 3, 5].map(k => {
        const v = parseInt(c.slice(k, k + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Turning points of 0.1 or more in one pixel's loop. Two make one flash. */
function turns(values) {
    let count = 0;
    let direction = 0;
    let extreme = values[0];
    // Twice around, counting only the second lap, so the wrap is a step like any other.
    [...values, ...values].forEach((v, k) => {
        if (Math.sign(v - extreme) === direction) extreme = v;
        else if (Math.abs(v - extreme) >= FLASH_STEP) {
            if (k >= values.length) count++;
            direction = Math.sign(v - extreme);
            extreme = v;
        }
    });
    return count;
}
const loops = FPS / FRAMES;
const light = water.map(i => frames.map(f => luminance(color(f, i))));
const flashing = light.filter(values => (turns(values) / 2) * loops > FLASHES_PER_SECOND).length / water.length;
check('no flashing', flashing <= MAX_FLASHING_SHARE, `${percent(flashing)} of the water flashes over ${FLASHES_PER_SECOND} times a second, cap ${percent(MAX_FLASHING_SHARE)}`);
const mean = frames.map(f => light.reduce((sum, values) => sum + values[f], 0) / light.length);
const pulse = Math.max(...mean) - Math.min(...mean);
check('no pulsing', pulse <= MAX_PULSE, `mean luminance moves ${pulse.toFixed(4)} over the loop, cap ${MAX_PULSE}`);

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
