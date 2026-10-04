/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The node marker art (doc 41 §4.3): `node-frame.png` and the twelve emblems.
//
//   node pipeline/paint-markers.mjs [--out source]
//
// Frame strip, 240x40: locked-a, locked-b, open-a, open-b, cleared-a,
// cleared-b. The overlay draws the 32x32 emblem centred on the 40x40 frame
// (frame px 4..35), so every emblem keeps its subject inside a ~24 px circle
// and the frame's silhouette — cairn / ring / ring + star — shows around it.
// Paired idle frames share every silhouette pixel; only interior glints move.
// A locked node draws its emblem through `brightness(0) invert(0.45)`, i.e.
// as a flat #737373 shape on the cairn, so the cairn's face is kept lighter
// than that grey and its seams darker.
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from './png.mjs';
import { Canvas, cellRandom, clamp } from './raster.mjs';
import { CREAM, OUTLINE, RAMPS as R } from './ramps.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT = resolve(here, '..', outIdx >= 0 ? args[outIdx + 1] : 'source');

const BRASS = ['#885820', '#B08030', '#D8A028', '#F0C858'];
const GOLD = ['#D07818', '#F8D840', '#FFF75A', CREAM];

// ─── Frames ───

function cairn(frame) {
    const c = new Canvas(40, 40);
    // A squat stacked-stone mound: flat base, sloped shoulders, a padlock
    // notch (shackle-shaped) cut into the crown.
    const body = [
        [3, 38], [36, 38], [37, 33], [35, 24], [32, 14], [28, 7], [24, 4], [15, 4], [11, 7], [7, 14], [4, 24],
        [2, 33],
    ];
    c.poly(body, (x, y) => {
        // Courses of stone: seams every ~8 rows, joints staggered.
        const course = y < 13 ? 0 : y < 22 ? 1 : y < 30 ? 2 : 3;
        const seamRow = y === 13 || y === 22 || y === 30;
        const joints = [[19], [12, 27], [8, 20, 31], [14, 26]][course];
        if (seamRow || joints.includes(x)) return OUTLINE;
        // Each stone lit on its top-left.
        const top = [4, 14, 23, 31][course];
        const left = [0, ...joints].filter(j => j < x).pop() ?? 0;
        if (y === top || x === left + 1) return R.shingle[3];
        const shade = (x - 20) / 18 + (y - top) / 12;
        return shade > 0.9 ? R.shingle[1] : R.shingle[2];
    });
    // The notch: a U cut 8 wide, 7 deep, its inner wall in shadow.
    for (let y = 3; y <= 10; y++) {
        for (let x = 16; x <= 23; x++) {
            const r = y >= 8 ? Math.hypot(x - 19.5, y - 7.5) : 0;
            if (r <= 4) c.clear(x, y);
        }
    }
    c.outline(OUTLINE);
    // Deepen the notch's back wall so it reads as a cut, not a gap.
    for (let y = 4; y <= 12; y++) {
        for (let x = 14; x <= 25; x++) {
            if (c.alpha(x, y) && !c.alpha(x, y - 1) && c.getHex(x, y) !== OUTLINE && y > 4) c.set(x, y, R.shingle[1]);
        }
    }
    // Idle: a glint travels from the notch's left lip to its right.
    if (frame === 0) {
        c.set(14, 6, '#FFFFFF');
        c.set(13, 7, R.shingle[3]);
    } else {
        c.set(25, 6, '#FFFFFF');
        c.set(26, 7, R.shingle[3]);
    }
    return c;
}

function ring(frame, star) {
    const c = new Canvas(40, 40);
    // Centred 1.5 px low and 1 px smaller than the frame allows, so the
    // cleared star can stand ABOVE the ring's top arc — a silhouette change,
    // not just a colour one.
    const cx = 19.5;
    const cy = 21;
    // Two little feet: the ring STANDS (a signpost), it does not float.
    for (const fx of [11, 26]) {
        c.rect(fx, 35, 3, 4, R.wood[1]);
        c.set(fx, 35, R.wood[2]);
        c.set(fx, 36, R.wood[2]);
    }
    for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 40; x++) {
            const d = Math.hypot(x - cx, y - cy);
            if (d > 17.2) continue;
            if (d > 12.4) {
                // Brass band, lit along its top-left arc.
                const l = (-(x - cx) - (y - cy)) / d;
                const band = d > 16.2 || d < 13.4;
                c.set(x, y, band ? (l > 0.3 ? BRASS[1] : BRASS[0]) : l > 0.55 ? BRASS[3] : l > -0.2 ? BRASS[2] : BRASS[1]);
            } else {
                // Wooden backing the emblem sits on: planks, darker low.
                const plank = (x + 1) % 7 === 0;
                c.set(x, y, plank ? R.wood[0] : y < cy - 6 ? R.wood[2] : R.wood[1]);
            }
        }
    }
    // Rivets at the four quarters.
    for (const [x, y] of [[19, 5], [3, 21], [36, 21], [19, 37]]) {
        c.set(x, y, CREAM);
        c.set(x + 1, y, BRASS[0]);
    }
    if (star) {
        // A five-point star set into the top arc, standing proud of it.
        const pts = [];
        for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + (i * Math.PI) / 5;
            const r = i % 2 ? 2.6 : 6.4;
            pts.push([19.5 + Math.cos(a) * r, 7.3 + Math.sin(a) * r]);
        }
        c.poly(pts, (x, y) => (x <= 19 && y <= 6 ? GOLD[3] : x <= 20 ? GOLD[2] : GOLD[1]));
    }
    c.outline(OUTLINE);
    // Idle: the brass catches the light in two places, alternately.
    const glints = frame === 0 ? [[9, 10], [10, 9]] : [[5, 16], [5, 15]];
    for (const [x, y] of glints) c.set(x, y, CREAM);
    if (star) {
        // …and the star twinkles — inside its own outline, so the pair stays
        // aligned: the glint jumps from its upper-left to its right arm.
        if (frame === 1) {
            c.set(22, 6, '#FFFFFF');
            c.set(23, 6, CREAM);
            c.set(19, 4, GOLD[2]);
        } else c.set(18, 4, '#FFFFFF');
    }
    return c;
}

function frameStrip() {
    const strip = new Canvas(240, 40);
    const frames = [cairn(0), cairn(1), ring(0, false), ring(1, false), ring(0, true), ring(1, true)];
    frames.forEach((f, i) => strip.draw(f, i * 40, 0));
    return strip;
}

// ─── Emblems (32x32, subject inside a ~24 px circle centred at 15.5) ───

function emblem(draw) {
    const c = new Canvas(32, 32);
    draw(c);
    c.outline(OUTLINE);
    return c;
}

function pineAt(c, x, top, h) {
    for (let r = 0; r < h; r++) {
        const tier = r < h * 0.4 ? r : r - Math.floor(h * 0.3);
        const hw = clamp(Math.round(tier * 0.55 + (r >= h * 0.4 ? 1 : 0)), 0, 5);
        for (let dx = -hw; dx <= hw; dx++) c.set(x + dx, top + r, dx < 0 ? R.forest[3] : dx === 0 ? R.forest[2] : R.forest[1]);
    }
    c.set(x, top, R.forest[4]);
    c.rect(x, top + h, 1, 2, R.wood[1]);
}

const EMBLEMS = {
    'the-hometown-wilds': c => {
        // Two pines over a crag.
        c.poly([[5, 27], [9, 19], [14, 17], [20, 18], [25, 21], [27, 27]], (x, y) =>
            y < 20 || x < 10 ? R.rock[3] : x > 21 ? R.rock[1] : R.rock[2]);
        c.line(13, 22, 17, 26, R.rock[1]);
        pineAt(c, 11, 5, 13);
        pineAt(c, 20, 8, 11);
    },
    'the-sealed-coast': c => {
        // A sealed stone door, half-buried in shingle.
        c.poly([[9, 26], [9, 11], [12, 7], [19, 7], [22, 11], [22, 26]], R.rock[2]);
        c.poly([[11, 26], [11, 12], [13, 9], [18, 9], [20, 12], [20, 26]], x => (x < 15 ? R.cliffGrey[2] : R.cliffGrey[1]));
        c.line(15, 10, 15, 25, R.cliffGrey[0]);
        c.line(10, 8, 12, 7, R.rock[3]);
        // The seal: a round gold boss across the seam.
        c.ellipse(15.5, 16, 2.6, 2.6, (x, y) => (x < 15 && y < 16 ? GOLD[3] : GOLD[1]));
        c.set(15, 16, GOLD[0]);
        // Shingle drifted over its foot.
        c.poly([[4, 28], [7, 23], [12, 21], [19, 22], [24, 21], [28, 24], [28, 28]], (x, y) =>
            cellRandom(x, y, 3) > 0.6 ? R.shingle[3] : cellRandom(x, y, 4) > 0.5 ? R.shingle[2] : R.shingle[1]);
    },
    'the-spine-of-the-sky': c => {
        // A peak with a cloud band below its summit.
        c.poly([[3, 27], [15, 4], [17, 4], [29, 27]], (x, y) => {
            const lit = x < 16 + (y - 4) * 0.1;
            if (y < 11) return lit ? R.snow[4] : R.snow[1];
            return lit ? (y > 22 ? R.rock[2] : R.rock[3]) : R.rock[1];
        });
        c.line(16, 6, 12, 14, R.snow[2]);
        // The weather beneath the summit.
        c.ellipse(9, 16, 6, 2.2, (x, y) => (y < 16 ? R.cloud[3] : R.cloud[2]));
        c.ellipse(20, 15, 7, 2.6, (x, y) => (y < 15 ? R.cloud[3] : R.cloud[2]));
        c.rect(5, 17, 22, 1, R.cloud[1]);
    },
    'the-riven-hours': c => {
        // A cracked clock face, the halves offset.
        const face = (x, y, dx, dy) => {
            const d = Math.hypot(x - 15.5 - dx, y - 15.5 - dy);
            if (d > 11.5) return null;
            if (d > 9.8) return R.plateau[1];
            return x - dx < 14 && y - dy < 13 ? CREAM : R.paper[1];
        };
        // Left half in place, right half dropped 2 px along a zigzag crack.
        const crackX = y => 15 + ((y >> 2) % 2 ? 1 : -1);
        for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
                const right = x > crackX(y);
                const col = right ? face(x, y, 1, 2) : face(x, y, 0, 0);
                if (col) c.set(x, y, col);
            }
        }
        // Hour marks and hands (the hands broken across the crack).
        for (const [x, y] of [[15, 6], [6, 15], [26, 19], [16, 26]]) c.set(x, y, R.strata[0]);
        for (const d of [0, 1]) {
            c.line(14 + d, 15, 10 + d, 10, R.strata[0]);
            c.line(18, 17 + d, 23, 20 + d, R.strata[0]);
        }
        // The crack itself: an open gap the width of a pixel, dark inside.
        for (let y = 3; y < 30; y++) {
            c.clear(crackX(y) + 1, y);
            if (c.alpha(crackX(y) + 2, y)) c.set(crackX(y) + 2, y, R.cliffGrey[0]);
        }
    },
    'the-northern-reach': c => {
        // A snow-capped boulder, shifted aside — its old seat and furrow left.
        c.ellipse(9, 24, 5, 1.6, R.snow[1]);
        c.line(10, 22, 15, 21, R.snow[0]);
        c.line(10, 26, 15, 25, R.snow[0]);
        c.ellipse(20, 17, 9, 8.5, (x, y, nx, ny) => {
            const l = -nx * 0.6 - ny * 0.8;
            if (ny < -0.25 + Math.sin(x * 1.3) * 0.12) return l > 0.2 ? R.snow[4] : R.snow[2];
            return l > 0.3 ? R.rock[3] : l > -0.3 ? R.rock[2] : R.rock[1];
        });
        c.set(14, 18, R.rock[1]);
        c.set(25, 20, R.rock[1]);
    },
    'the-lantern-marches': c => {
        // A lit lantern over reeds.
        for (const [x, top] of [[6, 18], [9, 15], [23, 16], [26, 19], [12, 20], [20, 21]]) {
            for (let y = top; y < 28; y++) c.set(x, y, y === top ? R.reed[2] : R.reed[1]);
        }
        c.rect(5, 27, 23, 1, R.sea[2]);
        c.rect(15, 14, 2, 13, R.wood[1]);
        c.rect(12, 4, 8, 1, R.wood[0]);
        c.rect(13, 5, 6, 8, GOLD[1]);
        c.rect(14, 6, 4, 6, CREAM);
        c.rect(15, 7, 2, 4, '#FFFFFF');
        c.rect(13, 12, 6, 1, R.wood[0]);
        // Glow pixels around the lamp.
        for (const [x, y] of [[10, 7], [22, 8], [11, 11], [21, 12], [16, 2]]) c.set(x, y, GOLD[2]);
    },
    'the-riftfall-isles': c => {
        // A small island with nothing under it.
        c.poly([[4, 12], [27, 12], [22, 18], [17, 25], [15, 25], [10, 18]], (x, y) =>
            x < 15 ? (y < 17 ? R.earth[3] : R.earth[2]) : y < 17 ? R.earth[2] : R.earth[1]);
        c.ellipse(15.5, 11, 12, 3.5, (x, y, nx, ny) => (-nx - ny > 0.5 ? R.grass[4] : y < 11 ? R.grass[3] : R.grass[2]));
        pineAt(c, 11, 2, 7);
        c.ellipse(20, 7, 2.5, 2.2, x => (x < 20 ? R.grass[3] : R.grass[1]));
        c.set(20, 10, R.wood[1]);
        // Two wisps of falling water — and below them, nothing.
        c.line(18, 21, 18, 27, R.sea[4]);
        c.set(18, 29, R.sea[4]);
    },
    'the-sunless-span': c => {
        // A sun behind flat, unbroken cloud.
        c.ellipse(15.5, 13, 8, 8, (x, y) => (x < 14 && y < 11 ? GOLD[3] : y < 15 ? GOLD[2] : GOLD[1]));
        for (const [x, y] of [[15, 2], [4, 9], [27, 9], [7, 4], [24, 4]]) c.set(x, y, GOLD[1]);
        c.rect(2, 15, 28, 9, R.storm[1]);
        c.rect(2, 15, 28, 2, R.storm[2]);
        c.rect(3, 14, 26, 1, R.storm[3]);
        c.rect(2, 22, 28, 2, R.storm[0]);
    },
    'the-hollow-crown': c => {
        // Five pillars in a ring, seen from above: each a round top with its
        // shadow falling down-right, around an empty centre.
        c.ellipse(15.5, 15.5, 11.5, 11.5, (x, y) => (Math.hypot(x - 15.5, y - 15.5) > 9.5 ? R.grass[2] : null));
        for (let i = 0; i < 5; i++) {
            const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
            const x = 15.5 + Math.cos(a) * 9;
            const y = 15.5 + Math.sin(a) * 9;
            c.ellipse(x + 1.5, y + 1.5, 3, 3, R.grass[0]);
            c.ellipse(x, y, 3, 3, (px, py) => (px < x && py < y ? R.shingle[4] : px < x + 1 ? R.rock[3] : R.rock[2]));
        }
        c.set(15, 15, R.grass[1]);
        c.set(16, 16, R.grass[1]);
    },
    'the-worlds-edge': c => {
        // A torn parchment edge: the sheet, and the dark where it stops.
        c.poly([[4, 4], [20, 4], [18, 8], [21, 11], [17, 15], [20, 19], [16, 23], [19, 27], [4, 27]], (x, y) =>
            x < 7 || y < 7 ? CREAM : R.paper[1]);
        // Painted marks still on the sheet.
        c.line(7, 11, 13, 11, R.grass[2]);
        c.line(7, 17, 11, 17, R.sea[3]);
        c.line(7, 22, 14, 22, R.grass[2]);
        c.poly([[22, 5], [28, 5], [28, 27], [21, 27], [24, 22], [21, 17], [24, 12], [22, 9]], R.void[0]);
        c.set(25, 10, R.void[1]);
        c.set(26, 20, R.void[1]);
    },
    pit: c => {
        // A dark shaft mouth with a descending stair.
        c.ellipse(15.5, 15.5, 12, 10, (x, y, nx, ny) => (-nx - ny > 0.4 ? R.rock[3] : R.rock[2]));
        c.ellipse(15.5, 16.5, 9, 7, R.void[0]);
        for (let k = 0; k < 4; k++) {
            const y = 11 + k * 3;
            const w = 9 - k * 2;
            c.rect(10 + k, y, w, 1, k ? R.rock[1] : R.rock[2]);
            c.rect(10 + k, y + 1, w, 1, R.void[1]);
        }
    },
    raid: c => {
        // A four-point star with a tail.
        for (let k = 0; k < 13; k++) {
            const x = 4 + k;
            const y = 27 - k;
            c.set(x, y, k < 5 ? R.sea[4] : GOLD[1]);
            if (k > 3) c.set(x + 1, y, k < 8 ? R.sea[5] : GOLD[2]);
        }
        c.poly([[20, 2], [22, 9], [29, 11], [22, 13], [20, 20], [18, 13], [11, 11], [18, 9]], (x, y) =>
            x <= 20 && y <= 11 ? CREAM : x <= 21 ? GOLD[2] : GOLD[1]);
        c.set(20, 11, '#FFFFFF');
    },
};

/** The twelve stems, in `WORLD_MAP_EMBLEM_KEYS` order. */
export const EMBLEM_KEYS = Object.keys(EMBLEMS);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    mkdirSync(resolve(OUT, 'emblem'), { recursive: true });
    writePng(resolve(OUT, 'node-frame-source.png'), frameStrip().image);
    for (const [key, draw] of Object.entries(EMBLEMS)) writePng(resolve(OUT, 'emblem', `${key}-source.png`), emblem(draw).image);
    console.log(`painted node-frame + ${EMBLEM_KEYS.length} emblems into ${OUT}`);
}
