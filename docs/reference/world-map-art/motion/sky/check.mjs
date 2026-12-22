/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The gate for feature/world-map/sky.png:
//
//   node motion/sky/check.mjs [strip.png]       (default the strip itself)
//
// Prints one line a check and exits 1 when any of them fails.
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadObjectPalette } from '../../pipeline/finish.mjs';
import { readPng } from '../../pipeline/png.mjs';
import { FRAMES, H, SKY_ONLY, STRIP, W, at, pack, readBand, unpack } from './sky.mjs';

const MAX_COLORS = 64;
const MAX_BYTES = 45 * 1024;
/** How far a cloud may move from where frame 1 has it, in source px. */
const MAX_DRIFT = 2;
/** The share of the band that may change from one frame to the next. */
const MAX_CHANGE = 0.1;

const path = resolve(process.argv[2] ?? STRIP);
if (!existsSync(path)) {
    console.error(`FAIL  no strip at ${path}: the raw frames are not drawn, or compose.mjs has not run`);
    process.exit(1);
}
const strip = readPng(path);
const { plate, sky, clouds, backdrop } = readBand();

let failed = 0;
const check = (name, ok, detail) => {
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`);
};
/** A count of pixels that must be none, with the first few named. */
const none = (name, bad) => {
    const first = bad.slice(0, 5).map(([f, x, y]) => `frame ${f + 1} (${x}, ${y})`);
    check(name, !bad.length, bad.length ? `${bad.length} px, first ${first.join(', ')}` : 'none');
};

const sized = strip.width === W && strip.height === H * FRAMES;
check('size', sized, `${strip.width}x${strip.height}, expected ${W}x${H * FRAMES} (${FRAMES} frames of ${W}x${H})`);
if (!sized) process.exit(1);
const bytes = statSync(path).size;
check('bytes', bytes <= MAX_BYTES, `${bytes} of ${MAX_BYTES}`);

const palette = new Set(loadObjectPalette().map(c => pack(c.rgb)));
const used = new Set();
const bad = { alpha: [], matte: [], palette: [], land: [], dither: [] };
/** Per frame and band pixel: the strip's color, or -1 where it is clear. */
const frames = Array.from({ length: FRAMES }, () => new Int32Array(W * H).fill(-1));
for (let f = 0; f < FRAMES; f++) {
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const o = ((f * H + y) * W + x) * 4;
            const alpha = strip.data[o + 3];
            const rgb = pack(strip.data.subarray(o, o + 3));
            if (alpha !== 0 && alpha !== 255) bad.alpha.push([f, x, y]);
            if (alpha === 0) {
                if (rgb !== 0) bad.matte.push([f, x, y]);
                continue;
            }
            frames[f][at(x, y)] = rgb;
            used.add(rgb);
            if (!palette.has(rgb)) bad.palette.push([f, x, y]);
            if (!sky[at(x, y)]) bad.land.push([f, x, y]);
            if (SKY_ONLY.includes(rgb) && rgb !== plate[at(x, y)]) bad.dither.push([f, x, y]);
        }
    }
}
none('alpha other than 0 or 255', bad.alpha);
none('color left under a clear pixel', bad.matte);
none('color outside the Object palette', bad.palette);
check('colors', used.size > 0 && used.size <= MAX_COLORS, `${used.size}, at most ${MAX_COLORS} and not an empty strip`);
none('paint over the void, the land or the pillars', bad.land);
none('repainted sky off the backdrop’s gradient (a seam)', bad.dither);

// A painted cloud is replaced whole in every frame, or left alone in all of
// them. Anything between shows part of it beside its moving copy.
const doubled = clouds.filter(({ pixels, box }) => {
    if (frames.every(frame => pixels.every(([x, y]) => frame[at(x, y)] >= 0))) return false;
    return frames.some(frame => {
        for (let y = Math.max(0, box.y - MAX_DRIFT); y < Math.min(H, box.y + box.h + MAX_DRIFT); y++) {
            for (let x = Math.max(0, box.x - MAX_DRIFT); x < Math.min(W, box.x + box.w + MAX_DRIFT); x++) {
                if (frame[at(x, y)] >= 0) return true;
            }
        }
        return false;
    });
});
check('painted clouds shown twice', !doubled.length, doubled.map(c => c.id).join(', ') || 'none');

const isCloud = (f, x, y) => frames[f][at(x, y)] >= 0 && frames[f][at(x, y)] !== plate[at(x, y)];
const near = (f, x, y) => {
    for (let ny = Math.max(0, y - MAX_DRIFT); ny <= Math.min(H - 1, y + MAX_DRIFT); ny++) {
        for (let nx = Math.max(0, x - MAX_DRIFT); nx <= Math.min(W - 1, x + MAX_DRIFT); nx++) if (isCloud(f, nx, ny)) return true;
    }
    return false;
};
const strayed = [];
for (let f = 1; f < FRAMES; f++) {
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if ((isCloud(f, x, y) && !near(0, x, y)) || (isCloud(0, x, y) && !near(f, x, y))) strayed.push([f, x, y]);
        }
    }
}
none(`cloud more than ${MAX_DRIFT} px from where frame 1 has it`, strayed);

// What the player sees: the strip over the backdrop, frame to frame, with
// the loop's own step from the last frame back to the first.
const shown = (f, x, y) => (frames[f][at(x, y)] >= 0 ? frames[f][at(x, y)] : pack(backdrop.data.subarray(at(x, y) * 4, at(x, y) * 4 + 3)));
const light = rgb => {
    const [r, g, b] = unpack(rgb).map(c => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const steps = frames.map((_, f) => {
    const next = (f + 1) % FRAMES;
    let changed = 0;
    let shift = 0;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const [a, b] = [shown(f, x, y), shown(next, x, y)];
            if (a !== b) changed++;
            shift += light(b) - light(a);
        }
    }
    return { name: `${f + 1}→${next + 1}`, changed: changed / (W * H), shift: shift / (W * H) };
});
const percent = v => `${(v * 100).toFixed(2)}%`;
check(
    'motion',
    steps.some(s => s.changed > 0),
    steps.map(s => `${s.name} ${percent(s.changed)} of the band`).join(', '),
);
check(
    'no flashing',
    steps.every(s => s.changed <= MAX_CHANGE && Math.abs(s.shift) <= 0.01),
    `at most ${percent(MAX_CHANGE)} of the band a step, mean light ${steps.map(s => percent(s.shift)).join(', ')}`,
);

console.log(failed ? `${failed} check(s) failed` : 'every check passes');
process.exit(failed ? 1 : 0);
