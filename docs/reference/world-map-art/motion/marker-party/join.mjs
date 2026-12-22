/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// One raw 24x32-or-smaller PixelLab arrow to the 48x32 sheet: stands it in its
// variant's box, paints a highlight in the rim's own color over with the
// arrow's red (next to the rim it reads as a gap) and one-pixel specks too,
// gives it the light rim, and adds frame 2, the same arrow one pixel lower. `pipeline/finish.mjs` snaps
// the result to the palette.
//
//   node motion/marker-party/join.mjs <straight|lean|wedge> <raw.png> <joined.png>
//
// The drawing keeps its size and every other pixel. It is only moved: its left
// edge and its lowest row stand one pixel inside the box (`ink` in
// variants.mjs), which leaves that pixel for the rim.
import { createImage, readPng, writePng } from '../../pipeline/png.mjs';
import { RED, RIM, VARIANTS } from './variants.mjs';

const [W, H] = [24, 32];
const [id, source, target] = process.argv.slice(2);
const variant = VARIANTS.find(v => v.id === id);
if (!variant || !source || !target) {
    console.error(`usage: join.mjs <${VARIANTS.map(v => v.id).join('|')}> <raw.png> <joined.png>`);
    process.exit(1);
}
const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const [red, rim] = [rgb(RED), rgb(RIM)];

const raw = readPng(source);
const inked = [];
for (let y = 0; y < raw.height; y++) {
    for (let x = 0; x < raw.width; x++) {
        const o = (y * raw.width + x) * 4;
        if (raw.data[o + 3] < 128) continue;
        const color = [...raw.data.subarray(o, o + 3)];
        inked.push({ x, y, color: color.every((c, i) => c === rim[i]) ? red : color });
    }
}
const dx = variant.ink[0] + 1 - Math.min(...inked.map(p => p.x));
const dy = variant.ink[3] - 1 - Math.max(...inked.map(p => p.y));
const arrow = createImage(W, H);
for (const { x, y, color } of inked) {
    if (x + dx < 0 || x + dx >= W || y + dy < 0 || y + dy >= H) {
        console.error(`the drawing does not fit the ${W}x${H} frame at ${id}'s box`);
        process.exit(1);
    }
    arrow.data.set([...color, 255], ((y + dy) * W + x + dx) * 4);
}

const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const solid = (x, y) => inside(x, y) && arrow.data[(y * W + x) * 4 + 3] > 0;
const around = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];

// Specks. A pinhole (clear, and shut in by the drawing) would get a rim of its
// own, and a lone dark pixel in the red is noise: both become the red.
const open = new Set();
const queue = [];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!x || !y || x === W - 1 || y === H - 1) queue.push([x, y]);
while (queue.length) {
    const [x, y] = queue.pop();
    if (!inside(x, y) || solid(x, y) || open.has(y * W + x)) continue;
    open.add(y * W + x);
    queue.push(...around(x, y));
}
const isRed = (x, y) => solid(x, y) && red.every((c, i) => c === arrow.data[(y * W + x) * 4 + i]);
const specks = [];
for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
        const pinhole = !solid(x, y) && !open.has(y * W + x);
        if (pinhole || (solid(x, y) && !isRed(x, y) && around(x, y).every(at => isRed(...at)))) specks.push([x, y]);
    }
}
for (const [x, y] of specks) arrow.data.set([...red, 255], (y * W + x) * 4);

const sheet = createImage(W * 2, H);
for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
        const edge = around(x, y).some(at => solid(...at));
        if (!solid(x, y) && !edge) continue;
        const from = (y * W + x) * 4;
        const pixel = solid(x, y) ? [...arrow.data.subarray(from, from + 3), 255] : [...rim, 255];
        sheet.data.set(pixel, (y * W * 2 + x) * 4);
        if (y + 1 < H) sheet.data.set(pixel, ((y + 1) * W * 2 + W + x) * 4);
    }
}
writePng(target, sheet);
