/**
 * The Egg's art (doc 91 §4, §9, ticket EG-8): the 16 px item icon, the
 * Eggs tab's 24 px Egg and the hatch dialog's 32 px strip (wobble, crack and
 * the reduced-motion still), drawn from one shape so all three are one Egg.
 *
 *   node scripts/egg-art/draw-eggs.mjs            writes docs/art/eggs/cdn/…
 *   node scripts/egg-art/draw-eggs.mjs --check    fails when a committed PNG differs
 *
 * The shape is the silhouette PixelLab drew (job 449eea48, candidate 0,
 * `docs/art/eggs/README.md`), as an egg curve: an ellipse whose half-width
 * grows toward the bottom. Every frame is drawn in the Egg's own frame and
 * rotated about the middle of its base, so a wobble tilts the spots and the
 * cracks with the shell while the light stays where it is (top left).
 *
 * The look (owner's art bar, 2026-12-15): the game's item sprites, so a 1 px
 * black outline, cream shell and green spots in hard bands of a fixed
 * palette, unlit. No gradient, no dither, no glow: a crack is a dark line,
 * and the split shell shows a dark inside, never light.
 *
 * Hand clean-up is data, not a later edit of the PNG: `PATCHES` sets single
 * pixels after the drawing (a stair step evened, a lone pixel in a band
 * filled), so a redraw keeps them and `--check` holds the files to this.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';

const { PNG } = pngjs;

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(APP, 'docs', 'art', 'eggs', 'cdn');

/** The palette: every pixel of every file is one of these, or transparent. */
export const PALETTE = {
    ink: '#000000', // outline and crack lines
    hi: '#fffbea', // the shell's lit band (upper left)
    shell: '#f4e7b4',
    shade: '#d7bf7d', // the shell's shaded band (right and below)
    deep: '#b39a5c', // the rim of the shade, along the lower right
    spotHi: '#9ad86a',
    spot: '#58ad3e',
    spotShade: '#2f7a2c',
    inside: '#5c4526', // the inside of a split shell, in its own shadow
};

/** Which spot color sits on which shell band. */
const SPOT_ON = { hi: 'spotHi', shell: 'spot', shade: 'spotShade', deep: 'spotShade' };

/**
 * One size of the Egg. `a` is the half-width at the middle, `b` the
 * half-height, `k` how much wider the bottom is than the top, all in
 * pixels; `cx`, `cy` its middle on the canvas. Spots are in the Egg's own
 * frame, as fractions of `a` and `b`.
 */
const SIZES = {
    32: {
        size: 32,
        height: 40,
        a: 9.6,
        b: 12.6,
        k: 0.17,
        cx: 15.5,
        cy: 23.6,
        spots: [
            { x: 0.06, y: 0.12, r: 3.4 },
            { x: -0.55, y: -0.42, r: 2.1 },
            { x: 0.58, y: -0.5, r: 1.6 },
            { x: -0.68, y: 0.52, r: 1.9 },
            { x: 0.72, y: 0.55, r: 1.5 },
        ],
    },
    24: {
        size: 24,
        a: 7.2,
        b: 9.6,
        k: 0.17,
        cx: 11.5,
        cy: 11.6,
        spots: [
            { x: 0.05, y: 0.14, r: 2.6 },
            { x: -0.55, y: -0.42, r: 1.6 },
            { x: 0.6, y: -0.45, r: 1.2 },
            { x: -0.7, y: 0.55, r: 1.3 },
        ],
    },
    16: {
        size: 16,
        a: 5.4,
        b: 6.6,
        k: 0.16,
        cx: 7.5,
        cy: 7.8,
        spots: [
            { x: 0.08, y: 0.18, r: 1.8 },
            { x: -0.55, y: -0.4, r: 1.1 },
            { x: 0.62, y: -0.42, r: 0.8 },
        ],
    },
};

/** Inside the egg curve, in the Egg's own frame (y down, 0 at its middle). */
function insideEgg(s, x, y) {
    const half = s.a * (1 + (s.k * y) / s.b);
    return (x / half) ** 2 + (y / s.b) ** 2 <= 1;
}

/** The shell band at a point of the Egg's own frame, lit from the top left. */
function band(s, x, y, tilt) {
    // The shell read as a rounded body: a normal from the position on the
    // egg curve, with depth from how far in it is. The light stays put while
    // the Egg tilts, so the normal is turned back into the canvas's frame
    // before it is lit.
    const half = s.a * (1 + (s.k * y) / s.b);
    const ex = x / half;
    const ey = y / s.b;
    const nz = Math.sqrt(Math.max(0, 1 - ex * ex - ey * ey));
    const nx = ex * Math.cos(tilt) - ey * Math.sin(tilt);
    const ny = ex * Math.sin(tilt) + ey * Math.cos(tilt);
    const light = -0.5 * nx - 0.62 * ny + 0.6 * nz; // from the top left, toward the viewer
    if (light < -0.22) return 'deep';
    if (light < 0.18) return 'shade';
    if (light > 0.86) return 'hi';
    return 'shell';
}

/**
 * The crack, in the Egg's own frame: a zigzag round the upper third, as
 * points in fractions of `a` (x) and `b` (y). `reach` is how much of it is
 * drawn, 0 to 1, from its middle outward.
 */
const CRACK = [
    [-1.05, -0.16],
    [-0.78, -0.36],
    [-0.56, -0.1],
    [-0.3, -0.38],
    [-0.06, -0.1],
    [0.2, -0.38],
    [0.44, -0.1],
    [0.7, -0.36],
    [1.05, -0.14],
];

function crackPixels(s, reach) {
    const pts = CRACK.map(([x, y]) => [x * s.a, y * s.b]);
    const cells = new Set();
    for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
        for (let t = 0; t <= steps; t++) {
            const x = x0 + ((x1 - x0) * t) / steps;
            const y = y0 + ((y1 - y0) * t) / steps;
            if (Math.abs(x) / (s.a * 1.05) <= reach) cells.add(`${Math.round(x)},${Math.round(y)}`);
        }
    }
    return cells;
}

/** Whether a point of the Egg's own frame lies above the crack line. */
function aboveCrack(s, x, y) {
    const pts = CRACK.map(([px, py]) => [px * s.a, py * s.b]);
    for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        if (x >= x0 && x <= x1) return y < y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return false;
}

/**
 * One frame: `tilt` in radians about the middle of the base (positive leans
 * right), `crack` 0 (none) to 1 (all the way round), `split` how many pixels
 * the top of the shell is lifted off.
 *
 * A split Egg is two pieces, each outlined on its own: the base, whose
 * jagged rim stands against the back of the shell's inside (dark, in its own
 * shadow, never lit from within), and the cap, drawn `split` px higher on
 * top of it.
 */
function drawFrame(s, { tilt = 0, crack = 0, split = 0 } = {}) {
    if (split > 0) {
        const base = drawPiece(s, tilt, 'base');
        const cap = drawPiece(s, tilt, 'cap');
        for (let y = 0; y < base.length; y++) {
            for (let x = 0; x < s.size; x++) {
                const above = cap[y + split]?.[x];
                if (above) base[y][x] = above;
            }
        }
        return base;
    }
    const grid = drawPiece(s, tilt, 'all', crack > 0 ? crackPixels(s, crack) : new Set());
    return grid;
}

/** The pixel at canvas (`px`, `py`) in the Egg's own frame. */
function toEgg(s, tilt, px, py) {
    // `cx`, `cy` are pixel indices of the middle, so no half-pixel offset.
    const dx = px - s.cx;
    const dy = py - (s.cy + s.b);
    return {
        x: dx * Math.cos(-tilt) - dy * Math.sin(-tilt),
        y: dx * Math.sin(-tilt) + dy * Math.cos(-tilt) + s.b,
    };
}

/** The top of the crack's teeth, in the Egg's own frame. */
function crackTop(s) {
    return Math.min(...CRACK.map(([, y]) => y * s.b));
}

function drawPiece(s, tilt, part, cracks = new Set()) {
    const w = s.size;
    const h = s.height ?? s.size;
    const grid = Array.from({ length: h }, () => Array(w).fill(null));
    for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
            const { x, y } = toEgg(s, tilt, px, py);
            if (!insideEgg(s, x, y)) continue;
            const above = aboveCrack(s, x, y);
            if (part === 'cap' && !above) continue;
            if (part === 'base' && above) {
                // Between the rim's teeth, up to their tips: the inside.
                if (y >= crackTop(s) - 0.5) grid[py][px] = 'inside';
                continue;
            }
            let colour = band(s, x, y, tilt);
            for (const spot of s.spots) {
                if (Math.hypot(x - spot.x * s.a, y - spot.y * s.b) <= spot.r) colour = SPOT_ON[colour];
            }
            if (cracks.has(`${Math.round(x)},${Math.round(y)}`)) colour = 'ink';
            grid[py][px] = colour;
        }
    }
    outline(grid);
    return grid;
}

/** A 1 px outline: every empty pixel beside a filled one, 4-neighbors only. */
function outline(grid) {
    const marks = [];
    for (let y = 0; y < grid.length; y++) {
        for (let x = 0; x < grid[y].length; x++) {
            if (grid[y][x]) continue;
            const near = [
                [x - 1, y],
                [x + 1, y],
                [x, y - 1],
                [x, y + 1],
            ].some(([nx, ny]) => grid[ny]?.[nx] && grid[ny][nx] !== 'ink');
            if (near) marks.push([x, y]);
        }
    }
    for (const [x, y] of marks) grid[y][x] = 'ink';
}

/**
 * The hand clean-up, per file and frame: `[x, y, colour]`, `null` for
 * transparent. Coordinates are the frame's own.
 */
const PATCHES = {
    // The top-right spot drew as one pixel, which reads as dirt at 16 px:
    // two, one above the other.
    icon: [[11, 6, 'spot']],
    tab: [],
    hatch: {
        // The cap's middle tooth ended in one green pixel: shell, as its tip.
        split: [[16, 16, 'shell']],
    },
};

function applyPatches(grid, patches = []) {
    for (const [x, y, colour] of patches) grid[y][x] = colour;
}

function toPng(frames) {
    const h = frames[0].length;
    const w = frames[0][0].length;
    const png = new PNG({ width: w * frames.length, height: h });
    png.data.fill(0);
    frames.forEach((grid, f) => {
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const name = grid[y][x];
                if (!name) continue;
                const hex = PALETTE[name];
                const i = (y * png.width + f * w + x) * 4;
                png.data[i] = parseInt(hex.slice(1, 3), 16);
                png.data[i + 1] = parseInt(hex.slice(3, 5), 16);
                png.data[i + 2] = parseInt(hex.slice(5, 7), 16);
                png.data[i + 3] = 255;
            }
        }
    });
    return PNG.sync.write(png, { colorType: 6 });
}

/** The hatch strip's frames, in order (`EGG_HATCH_FRAMES` in egg-art.config.ts). */
const TILT = (8 * Math.PI) / 180;
export const HATCH_FRAMES = [
    { name: 'rest', tilt: 0 },
    { name: 'lean-left', tilt: -TILT },
    { name: 'rest-2', tilt: 0 },
    { name: 'lean-right', tilt: TILT },
    { name: 'crack-1', tilt: 0, crack: 0.35 },
    { name: 'crack-2', tilt: 0, crack: 1 },
    { name: 'split', tilt: 0, crack: 1, split: 6 },
    { name: 'still', tilt: 0, crack: 1 },
];

export function drawAll() {
    const icon = drawFrame(SIZES[16]);
    applyPatches(icon, PATCHES.icon);
    const tab = drawFrame(SIZES[24]);
    applyPatches(tab, PATCHES.tab);
    const hatch = HATCH_FRAMES.map(frame => {
        const grid = drawFrame(SIZES[32], frame);
        applyPatches(grid, PATCHES.hatch[frame.name]);
        return grid;
    });
    return {
        'item/Egg_Spotted.None.png': toPng([icon]),
        'feature/eggs/v1/egg.png': toPng([tab]),
        'feature/eggs/v1/hatch.png': toPng(hatch),
    };
}

function main() {
    const check = process.argv.includes('--check');
    let stale = 0;
    for (const [key, bytes] of Object.entries(drawAll())) {
        const file = join(OUT, key);
        if (check) {
            let committed = null;
            try {
                committed = readFileSync(file);
            } catch {
                /* missing: stale */
            }
            if (!committed || !committed.equals(bytes)) {
                console.error(`stale: ${key} (run node scripts/egg-art/draw-eggs.mjs)`);
                stale++;
            }
            continue;
        }
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, bytes);
        console.log(`wrote ${key} (${bytes.length} bytes)`);
    }
    if (stale) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
