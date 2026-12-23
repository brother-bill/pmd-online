/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The gate for feature/world-map/sky.png:
//
//   node motion/sky/check.mjs [sheet.png]       (default the sheet itself)
//
// Prints one line a check and exits 1 when any of them fails.
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadObjectPalette } from '../../pipeline/finish.mjs';
import { readPng } from '../../pipeline/png.mjs';
import { H, LAYERS, LOOP_SECONDS, ROWS, S, STRIP, W, at, drawBand, pack, readBand, rgbAt, shiftsAt } from './sky.mjs';

const MAX_COLORS = 64;
const MAX_BYTES = 45 * 1024;
/** The fastest a cloud may drift, in source px a second. */
const MAX_SPEED = 4;
/** The share of the band that may change in one step of the drift. */
const MAX_CHANGE = 0.02;

const path = resolve(process.argv[2] ?? STRIP);
if (!existsSync(path)) {
    console.error(`FAIL  no sheet at ${path}: compose.mjs has not run`);
    process.exit(1);
}
const sheet = readPng(path);
const { backdrop, plate, sky, clouds } = readBand();

let failed = 0;
const check = (name, ok, detail) => {
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`);
};
/** A count of pixels that must be none, with the first few named. */
const none = (name, bad) => {
    const first = bad.slice(0, 5).map(([row, x, y]) => `row ${row} (${x}, ${y})`);
    check(name, !bad.length, bad.length ? `${bad.length} px, first ${first.join(', ')}` : 'none');
};

const sized = sheet.width === W && sheet.height === H * ROWS;
check('size', sized, `${sheet.width}x${sheet.height}, expected ${W}x${H * ROWS} (${ROWS} rows of ${W}x${H})`);
if (!sized) process.exit(1);
const bytes = statSync(path).size;
check('bytes', bytes <= MAX_BYTES, `${bytes} of ${MAX_BYTES}`);

// What every row must hold, from the painting: -1 is clear.
const wanted = Array.from({ length: ROWS }, () => new Int32Array(W * H).fill(-1));
for (let i = 0; i < W * H; i++) if (sky[i]) wanted[0][i] = plate[i];
LAYERS.forEach((layer, i) => {
    for (const cloud of clouds.filter(c => layer.clouds.includes(c.id))) {
        for (const [x, y] of cloud.pixels) wanted[i + 1][at(x, y)] = rgbAt(backdrop, x, y);
    }
});

const palette = new Set(loadObjectPalette().map(c => pack(c.rgb)));
const used = new Set();
const bad = { alpha: [], matte: [], palette: [], land: [], sky: [], cloud: [] };
for (let row = 0; row < ROWS; row++) {
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const o = ((row * H + y) * W + x) * 4;
            const alpha = sheet.data[o + 3];
            const rgb = pack(sheet.data.subarray(o, o + 3));
            if (alpha !== 0 && alpha !== 255) bad.alpha.push([row, x, y]);
            if (alpha === 0 && rgb !== 0) bad.matte.push([row, x, y]);
            if (alpha !== 0) {
                used.add(rgb);
                if (!palette.has(rgb)) bad.palette.push([row, x, y]);
                if (!sky[at(x, y)]) bad.land.push([row, x, y]);
            }
            if ((alpha ? rgb : -1) !== wanted[row][at(x, y)]) (row ? bad.cloud : bad.sky).push([row, x, y]);
        }
    }
}
none('alpha other than 0 or 255', bad.alpha);
none('color left under a clear pixel', bad.matte);
none('color outside the Object palette', bad.palette);
check('colors', used.size > 0 && used.size <= MAX_COLORS, `${used.size}, at most ${MAX_COLORS} and not an empty sheet`);
none('paint over the void, the land or the pillars', bad.land);
none('row 0 off the backdrop’s own sky (a seam, or a cloud left behind)', bad.sky);
none('a cloud that is not the painting’s own drawing', bad.cloud);
const homes = clouds.map(c => LAYERS.filter(l => l.clouds.includes(c.id)).length);
check('clouds, each in one layer', homes.every(n => n === 1), `${homes.filter(n => n === 1).length} of ${clouds.length}`);

const speeds = LAYERS.map(l => l.period / LOOP_SECONDS);
check(
    'slow, at different speeds',
    speeds.every(v => v > 0 && v <= MAX_SPEED) && new Set(speeds).size === speeds.length,
    `${LAYERS.map((l, i) => `${l.name} ${speeds[i].toFixed(2)}`).join(', ')} source px a second, at most ${MAX_SPEED}`,
);

// A period shorter than the open sky plus the cloud would show a cloud
// leaving on the right and coming back on the left at once.
const twins = clouds.filter(cloud => {
    const { period } = LAYERS.find(l => l.clouds.includes(cloud.id));
    let left = W;
    for (let y = cloud.box.y; y < cloud.box.y + cloud.box.h; y++) for (let x = 0; x < left; x++) if (sky[at(x, y)]) left = x;
    return period < W - left + cloud.box.w;
});
check('a cloud on both sides at once', !twins.length, twins.map(c => c.id).join(', ') || 'none');

// What the player sees, over one whole loop.
const draw = drawBand(sheet, backdrop);
const rest = draw(shiftsAt(0));
let offPainting = 0;
for (let y = 0; y < H * S; y++) {
    for (let x = 0; x < W * S; x++) if (rest[y * W * S + x] !== rgbAt(backdrop, Math.floor(x / S), Math.floor(y / S))) offPainting++;
}
check('at rest it is the painting', offPainting === 0, `${offPainting} screen px differ`);

const step = LOOP_SECONDS / (Math.max(...LAYERS.map(l => l.period)) * S);
const changedBetween = (a, b) => a.reduce((n, color, i) => n + (color !== b[i] ? 1 : 0), 0) / a.length;
let most = 0;
let overLand = 0;
const TIMES = 48;
for (let k = 0; k < TIMES; k++) {
    // Off the grid of whole seconds, so the samples see every phase.
    const t = (LOOP_SECONDS * (k + 0.37)) / TIMES;
    const now = draw(shiftsAt(t));
    most = Math.max(most, changedBetween(now, draw(shiftsAt(t + step))));
    for (let i = 0; i < now.length; i++) {
        const [x, y] = [Math.floor((i % (W * S)) / S), Math.floor(i / (W * S) / S)];
        if (!sky[at(x, y)] && now[i] !== rgbAt(backdrop, x, y)) overLand++;
    }
}
check('a cloud over the void, the land or the pillars as it drifts', overLand === 0, `${overLand} screen px in ${TIMES} moments of the loop`);
const seam = changedBetween(draw(shiftsAt(LOOP_SECONDS - step / 2)), rest);
const percent = v => `${(v * 100).toFixed(2)}%`;
check('no jump', most > 0 && most <= MAX_CHANGE && seam <= MAX_CHANGE, `a step changes at most ${percent(most)} of the band, the loop's own seam ${percent(seam)}, limit ${percent(MAX_CHANGE)}`);

console.log(failed ? `${failed} check(s) failed` : 'every check passes');
process.exit(failed ? 1 : 0);
