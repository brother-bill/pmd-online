/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The gate for the "you are here" arrow (doc 41 §4.3): a 48x32 sheet of two
// 24x32 frames, the second one the first a pixel lower.
//
//   node motion/marker-party/check.mjs <straight|lean|wedge> [sheet.png]
//   (from docs/reference/world-map-art; with no path, that variant's drawing;
//   after the owner's pick, pass feature/world-map/marker-party.png)
//
// Exits 1 when a check fails or the file is missing. `pipeline/verify.mjs` is
// not the gate for this file: it reads the emblems and the node frames only.
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadObjectPalette } from '../../pipeline/finish.mjs';
import { readPng } from '../../pipeline/png.mjs';
import { RIM, VARIANTS } from './variants.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const variant = VARIANTS.find(v => v.id === process.argv[2]);
if (!variant) {
    console.error(`usage: check.mjs <${VARIANTS.map(v => v.id).join('|')}> [sheet.png]`);
    process.exit(1);
}
const file = resolve(process.argv[3] ?? resolve(here, 'variants', `${variant.id}.png`));

const W = 24;
const H = 32;
const MAX_COLORS = 32;
/** "About 1 KB" (doc 41 §4.6), with room to spare. */
const MAX_BYTES = 2048;

if (!existsSync(file)) {
    console.error(`FAIL no file at ${file}`);
    process.exit(1);
}

const img = readPng(file);
let failed = 0;
let total = 0;
const check = (ok, what) => {
    total++;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

check(img.width === W * 2 && img.height === H, `size ${W * 2}x${H} (is ${img.width}x${img.height})`);
if (failed) process.exit(1); // Every check below reads two 24x32 frames.

// ─── The whole sheet ───

const hexAt = o => `#${[0, 1, 2].map(c => img.data[o + c].toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const palette = new Set(loadObjectPalette().map(c => c.hex.toUpperCase()));
const colors = new Set();
let partial = 0;
let dirty = 0;
for (let o = 0; o < img.data.length; o += 4) {
    const a = img.data[o + 3];
    if (a === 255) colors.add(hexAt(o));
    else if (a !== 0) partial++;
    else if (img.data[o] || img.data[o + 1] || img.data[o + 2]) dirty++;
}
const strays = [...colors].filter(c => !palette.has(c));
const bytes = statSync(file).size;
check(partial === 0, `alpha is 0 or 255 only (${partial} partial)`);
check(dirty === 0, `clear pixels carry no RGB (${dirty} do)`);
check(colors.size <= MAX_COLORS, `at most ${MAX_COLORS} colors (${colors.size})`);
check(strays.length === 0, `every color is in object-palette.json${strays.length ? ` (not: ${strays.join(' ')})` : ''}`);
check(bytes <= MAX_BYTES, `at most ${MAX_BYTES} bytes (${bytes})`);

// ─── Each frame, read on its own: a frame's edge is an edge of the picture ───

/** One frame as 768 cells, row by row: a hex color, or null where clear. */
const frame = f =>
    Array.from({ length: W * H }, (_, i) => {
        const o = (Math.floor(i / W) * img.width + f * W + (i % W)) * 4;
        return img.data[o + 3] ? hexAt(o) : null;
    });
const at = (cells, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : cells[y * W + x]);
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** The pixels the drawing stands on: the opaque ones in its lowest row. */
function footOf(cells) {
    for (let y = H - 1; y >= 0; y--) {
        const xs = [];
        for (let x = 0; x < W; x++) if (at(cells, x, y)) xs.push(x);
        if (xs.length) return `row ${y}, columns ${xs.join(',')}`;
    }
    return 'nothing drawn';
}

/** How many separate pieces the drawing is in; diagonal neighbors touch. */
function piecesOf(cells) {
    const seen = new Set();
    let pieces = 0;
    for (let i = 0; i < cells.length; i++) {
        if (!cells[i] || seen.has(i)) continue;
        pieces++;
        const queue = [i];
        seen.add(i);
        while (queue.length) {
            const p = queue.pop();
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const x = (p % W) + dx;
                    const y = Math.floor(p / W) + dy;
                    if (!at(cells, x, y) || seen.has(y * W + x)) continue;
                    seen.add(y * W + x);
                    queue.push(y * W + x);
                }
            }
        }
    }
    return pieces;
}

const frames = [frame(0), frame(1)];
frames.forEach((cells, f) => {
    const bare = [];
    cells.forEach((color, i) => {
        const x = i % W;
        const y = Math.floor(i / W);
        if (color && color !== RIM && NEAR.some(([dx, dy]) => !at(cells, x + dx, y + dy))) bare.push(`${x},${y}`);
    });
    const pieces = piecesOf(cells);
    check(pieces === 1, `frame ${f + 1}: one piece, no stray pixels (${pieces})`);
    check(
        pieces > 0 && bare.length === 0,
        `frame ${f + 1}: every edge pixel is the ${RIM} rim${bare.length ? ` (not at ${bare.slice(0, 8).join(' ')}${bare.length > 8 ? ' …' : ''})` : ''}`,
    );
});

// ─── The arrow itself: where the map expects it, and red ───

const cellsOf = cells => cells.flatMap((color, i) => (color ? [{ color, x: i % W, y: Math.floor(i / W) }] : []));
const drawn = cellsOf(frames[0]);
const [left, top, right, bottom] = variant.ink;
const outside = drawn.filter(({ x, y }) => x < left || x > right || y < top || y > bottom);
check(outside.length === 0, `frame 1: inside columns ${left}-${right}, rows ${top}-${bottom} (${outside.length} pixels outside)`);

const lowest = Math.max(...drawn.map(({ y }) => y));
const tip = drawn.filter(({ y }) => y === lowest).map(({ x }) => x);
check(
    lowest === variant.tip[1] && tip.length <= 3 && tip.some(x => Math.abs(x - variant.tip[0]) <= 1),
    `frame 1: the tip is at ${variant.tip.join(',')} (${footOf(frames[0])})`,
);

const body = drawn.filter(({ color }) => color !== RIM);
const red = body.filter(({ color }) => {
    const [r, g, b] = [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));
    return r >= 150 && r > g * 2 && r > b * 2;
});
check(body.length > 0 && red.length >= body.length * 0.7, `the arrow is red (${red.length} of ${body.length} pixels inside the rim)`);

// "More straight and not curve as much" (owner, 2026-12-22): the middle of
// every row of the drawing stays within this many columns of the tip.
const MAX_LEAN = 4;
const leans = [...new Set(drawn.map(({ y }) => y))].map(row => {
    const xs = drawn.filter(({ y }) => y === row).map(({ x }) => x);
    return Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - variant.tip[0]);
});
check(Math.max(...leans) <= MAX_LEAN, `mostly straight: no row's middle is over ${MAX_LEAN} columns from the tip (${Math.max(...leans)})`);

const nodded = frames[1].every((color, i) => color === at(frames[0], i % W, Math.floor(i / W) - 1));
check(nodded, 'frame 2 is frame 1 exactly one pixel lower');

console.log(`${total - failed} of ${total} checks pass`);
process.exit(failed ? 1 : 0);
