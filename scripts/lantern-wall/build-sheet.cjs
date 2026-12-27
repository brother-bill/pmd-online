/**
 * Build the moon ring's sheet (turned down on 2026-12-22; the wall's own is
 * `build-crescent.cjs`): the ring, its star and feet, and the paper
 * lanterns, pixel by pixel.
 *
 *   node scripts/lantern-wall/build-sheet.cjs
 *
 * The sheet is the frame at its top left (48 px wide) and, from x 50 down,
 * five 10 px cells 13 px apart: the red paper lantern unlit and lit, the
 * blank one unlit and lit, and the ribbon that marks the player's own. No
 * code draws it now.
 */
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '../../docs/reference/lantern-wall');
const OUT = path.join(ROOT, 'staging/feature/lantern-wall');

const rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = h => [...rgb(h), 255];
const OUTLINE = hex('2a1416');
const SHADOW = [58, 38, 40, 96];

const make = (w, h) => new PNG({ width: w, height: h, fill: true });
const at = (p, x, y) => (y * p.width + x) * 4;
const get = (p, x, y) => (x < 0 || y < 0 || x >= p.width || y >= p.height ? [0, 0, 0, 0] : [...p.data.subarray(at(p, x, y), at(p, x, y) + 4)]);
const put = (p, x, y, c) => {
    if (x >= 0 && y >= 0 && x < p.width && y < p.height) p.data.set(c, at(p, x, y));
};
const draw = (d, rows, palette, dx, dy) => rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '.') put(d, dx + x, dy + y, hex(palette[c]));
}));
/** A contact shadow under a foot, on the frame's last two rows and only where nothing stands. */
const shadow = (d, x0, x1) => {
    for (let y = d.height - 3; y < d.height; y++) for (let x = x0; x <= x1; x++) {
        if (y === d.height - 1 && (x === x0 || x === x1)) continue;
        if (!get(d, x, y)[3]) put(d, x, y, SHADOW);
    }
};

// ─── the lanterns: the shipped paper lantern's shape (`Lantern_Paper.None`), 10×12 ───

const UNLIT = [
    '....kk....', '...kggk...', '..kbbbbk..', '.kerrsrek.', 'kesrrsrsek', 'kesrhsrsek',
    'kerrhsrrek', 'kerrssrrek', 'kderssredk', '.kderredk.', '..kbbbbk..', '...kggk...',
];
const LIT = [
    '....kk....', '...kggk...', '..kbbbbk..', '.krroorrk.', 'krooyyoork', 'kroyccyork',
    'kroywwyork', 'kroywwyork', 'krooccoork', '.kroyyork.', '..kbbbbk..', '...kggk...',
];
const RIBBON = ['.kk.kk.kk.', 'kpqkppkqpk', 'kpppqqpppk', '.kkpkkpkk.', '.kpk..kpk.', '..k....k..'];
const wood = { k: '2a1416', b: '5b3420', g: 'c98a3c' };
const woodLit = { k: '2a1416', b: '7a4524', g: 'f0b050' };
const CELLS = [
    [UNLIT, { ...wood, d: '8c1a22', e: 'ae2323', r: 'd13a28', s: 'e65a34', h: 'f58a58' }],
    [LIT, { ...woodLit, r: 'd8402a', o: 'f07832', y: 'fcbc50', c: 'ffe08a', w: 'fff8dc' }],
    [UNLIT, { ...wood, d: 'bfae94', e: 'd6c7a8', r: 'ece0c4', s: 'fff6e0', h: 'ffffff' }],
    [LIT, { ...woodLit, r: 'f0d8a0', o: 'fbeac0', y: 'fff4d4', c: 'fffbea', w: 'ffffff' }],
    [RIBBON, { k: '2a1416', p: '2f86c8', q: '86ccf4' }],
];

// ─── the moon ring ───

/**
 * A true circle: every pixel whose center lies between the two radii. It is
 * 44 px across on the 48 px canvas, its center a pixel right of the canvas's,
 * so it stands clear of the grass edge on its left (owner, 2026-12-22: the
 * first ring ran off the canvas and "abruptly flattens" at the sides).
 */
const RING = { cx: 25, cy: 27, outer: 21.8, inner: 17 };
const inRing = (x, y) => {
    const d = Math.hypot(x + 0.5 - RING.cx, y + 0.5 - RING.cy);
    return d < RING.outer && d >= RING.inner;
};
/** Bent timber, dark to light; the light comes from the top left, as on the street lamps. */
const WOOD = ['5a301c', '74401f', '8f5426', 'a96a32', 'c78a48'].map(hex);

function ring(d) {
    for (let y = 0; y < d.height; y++) for (let x = 0; x < 48; x++) {
        if (!inRing(x, y)) continue;
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => !inRing(x + i, y + j));
        if (edge) {
            put(d, x, y, OUTLINE);
            continue;
        }
        const dx = x + 0.5 - RING.cx;
        const dy = y + 0.5 - RING.cy;
        const r = Math.hypot(dx, dy);
        // The band is round: its outer side faces out from the center, its inner side faces in.
        const across = (r - (RING.outer + RING.inner) / 2) / ((RING.outer - RING.inner) / 2);
        const light = (across * (-0.5 * dx - 0.87 * dy)) / r;
        const turn = Math.atan2(dy, dx) / (Math.PI * 2) + 0.5;
        // The grain: long streaks along the bend, never a speckle.
        const grain = [0, 0.35, 0, -0.3, 0, 0.25, -0.25][Math.floor(turn * 34 + (across > 0 ? 0.5 : 0)) % 7];
        put(d, x, y, WOOD[Math.max(0, Math.min(4, Math.round(2 + light * 3.2 + grain * 1.4)))]);
    }
}

/** How far the ring's outer edge runs straight at its left, right, top and bottom, px. */
function flatRuns() {
    const runs = { left: 0, right: 0, top: 0, bottom: 0 };
    const [x0, x1] = [RING.cx - 22, RING.cx + 21];
    const [y0, y1] = [RING.cy - 22, RING.cy + 21];
    for (let i = 0; i < 64; i++) {
        runs.left += inRing(x0, i) ? 1 : 0;
        runs.right += inRing(x1, i) ? 1 : 0;
        runs.top += inRing(i, y0) ? 1 : 0;
        runs.bottom += inRing(i, y1) ? 1 : 0;
    }
    return runs;
}

const FOOT = [
    '.kbck..', '.kbck..', '.kbck..', '.kbck..', '.kbck..', '.kbck..', '.kbck..', '.kbck..',
    'kkkkkkk', 'khsssdk', 'kssdddk', 'kkkkkkk',
];
const FOOT_PALETTE = { k: '2a1416', b: 'a96a32', c: '74401f', h: 'b4aca4', s: '8c847e', d: '665f5e' };
const STAR = ['...kk...', '..kwyk..', 'kkkwykkk', 'kwwyyyok', '.kwyyok.', '.kyyook.', 'kyykkook', 'kkk..kkk'];
const STAR_PALETTE = { k: '4a2a14', y: 'f8c840', w: 'fff0a0', o: 'd8902c' };

function moon() {
    const d = make(48, 58);
    // The feet first: they stand behind the ring.
    draw(d, FOOT, FOOT_PALETTE, 8, 44);
    draw(d, FOOT, FOOT_PALETTE, 35, 44);
    ring(d);
    // The rail the lower three hang from; the upper two hang from the ring itself.
    for (let y = 23; y <= 25; y++) for (let x = 5; x < 45; x++) {
        if (inRing(x, y) || Math.hypot(x + 0.5 - RING.cx, y + 0.5 - RING.cy) >= RING.inner) continue;
        put(d, x, y, y === 24 ? WOOD[x % 9 === 4 ? 1 : 3] : OUTLINE);
    }
    draw(d, STAR, STAR_PALETTE, 21, 0);
    shadow(d, 7, 16);
    shadow(d, 34, 43);
    return d;
}

const runs = flatRuns();
if (new Set(Object.values(runs)).size !== 1 || runs.left === 0 || runs.left > 10) {
    throw new Error(`the ring is not a full circle: ${JSON.stringify(runs)}`);
}
fs.mkdirSync(OUT, { recursive: true });
const frame = moon();
const sheet = make(60, 65);
PNG.bitblt(frame, sheet, 0, 0, frame.width, frame.height, 0, 0);
CELLS.forEach(([rows, palette], i) => draw(sheet, rows, palette, 50, i * 13));
fs.writeFileSync(path.join(OUT, 'moon.png'), PNG.sync.write(sheet));
console.log('wrote moon.png', `${sheet.width}x${sheet.height}`, 'edge runs', JSON.stringify(runs));
