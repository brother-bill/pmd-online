/**
 * Build the lantern wall's crescent sheet: a gilded crescent moon standing on
 * a stone foot, and the paper lanterns that hang from it, pixel by pixel.
 *
 *   node scripts/lantern-wall/build-crescent.cjs
 *
 * The sheet is the frame at its top left (48 px wide) and, from x 50 down,
 * five 9 px cells 13 px apart: the red paper lantern unlit and lit, the
 * blank one unlit and lit, and the ribbon that marks the player's own. The
 * cord is a 1 px column at x 60. The numbers here and in
 * `square-lantern-wall-crescent.ts` are the same numbers.
 */
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '../../docs/reference/lantern-wall');
const OUT = path.join(ROOT, 'staging/feature/lantern-wall');

const hex = h => [...[0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)), 255];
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

// ─── the lanterns: the shipped paper lantern (`Lantern_Paper.None`) at 9×12, one column narrower so a 1 px cord meets its middle ───

const UNLIT = [
    '....k....', '...kgk...', '..kbbbk..', '.kersrek.', 'kerssrrdk', 'kershrrdk',
    'kershrrdk', 'kerssrrdk', 'kderrrddk', '.kderdk..', '..kbbbk..', '...kgk...',
];
UNLIT[9] = '.kderrdk.';
const LIT = [
    '....k....', '...kgk...', '..kbbbk..', '.krooork.', 'krooyoork', 'kroycyork',
    'kroywyork', 'kroywyork', 'krooyoork', '.krooork.', '..kbbbk..', '...kgk...',
];
const RIBBON = ['.kk.k.kk.', 'kpqkpkqpk', 'kppqpqppk', '.kkpkpkk.', '.kpk.kpk.', '..k...k..'];
const wood = { k: '2a1416', b: '5b3420', g: 'c98a3c' };
const woodLit = { k: '2a1416', b: '7a4524', g: 'f0b050' };
const CELLS = [
    [UNLIT, { ...wood, d: '8c1a22', e: 'ae2323', r: 'd13a28', s: 'e65a34', h: 'f58a58' }],
    [LIT, { ...woodLit, r: 'd8402a', o: 'f07832', y: 'fcbc50', c: 'ffe08a', w: 'fff8dc' }],
    [UNLIT, { ...wood, d: 'bfae94', e: 'd6c7a8', r: 'ece0c4', s: 'fff6e0', h: 'ffffff' }],
    [LIT, { ...woodLit, r: 'f0d8a0', o: 'fbeac0', y: 'fff4d4', c: 'fffbea', w: 'ffffff' }],
    [RIBBON, { k: '2a1416', p: '2f86c8', q: '86ccf4' }],
];
const CORD = '4a2a1a';

// ─── the crescent ───

/**
 * One circle with another cut out of it, the cut pushed up and to the right:
 * thickest at its lower left, both horns running out to a point, the lower
 * one up and the upper one outward. `tilt` is where it opens, degrees above
 * the horizontal.
 */
const MOON = { cx: 25, cy: 23, outer: 21.4, inner: 17.6, push: 4.9, tilt: 28 };
const CUT = {
    x: MOON.cx + MOON.push * Math.cos((MOON.tilt * Math.PI) / 180),
    y: MOON.cy - MOON.push * Math.sin((MOON.tilt * Math.PI) / 180),
};
/** Past these the band is a stray pixel, so the horns end here: the upper at its last column, the lower at its first row. */
const TIPS = { upper: 31, lower: 30 };
const pastHorn = (x, y) => (y < 10 && x >= TIPS.upper) || (x > 40 && y < TIPS.lower);
const inMoon = (x, y) => !pastHorn(x, y) && Math.hypot(x + 0.5 - MOON.cx, y + 0.5 - MOON.cy) < MOON.outer
    && Math.hypot(x + 0.5 - CUT.x, y + 0.5 - CUT.y) >= MOON.inner;
/** Gilded, dark to light. The light comes from the top left, as on the street lamps. */
const GOLD = ['a8682a', 'd09a3c', 'f0c454', 'fce484', 'fffac8'].map(hex);

function moon(d) {
    for (let y = 0; y < d.height; y++) for (let x = 0; x < 48; x++) {
        if (!inMoon(x, y)) {
            // The outline runs round the outside, so a horn stays gold to its last pixel.
            if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => inMoon(x + i, y + j))) put(d, x, y, OUTLINE);
            continue;
        }
        const [ox, oy] = [x + 0.5 - MOON.cx, y + 0.5 - MOON.cy];
        const [ix, iy] = [x + 0.5 - CUT.x, y + 0.5 - CUT.y];
        const toOuter = MOON.outer - Math.hypot(ox, oy);
        const toInner = Math.hypot(ix, iy) - MOON.inner;
        // The band is round: its outer side faces out, its inner side faces in.
        const across = (toInner - toOuter) / (toInner + toOuter);
        const r = Math.hypot(ox, oy);
        const light = (across * (-0.6 * ox - 0.8 * oy)) / r;
        put(d, x, y, GOLD[Math.max(0, Math.min(4, Math.round(2.35 + light * 2.4)))]);
    }
}

/** Its craters, on the thick of it: a dark dip under the light, its far rim lit. */
const CRATERS = [
    { x: 8, y: 25, rows: ['.dd.', 'dmml', '.ll.'] },
    { x: 17, y: 37, rows: ['.ddd.', 'dmmml', '.lll.'] },
    { x: 7, y: 17, rows: ['dd', 'ml'] },
    { x: 13, y: 31, rows: ['dd', 'ml'] },
];
const craters = d => CRATERS.forEach(({ x, y, rows }) => draw(d, rows, { d: 'd09a3c', m: 'e4b04a', l: 'fff2b0' }, x, y));

/** The stone foot and the timber cradle that holds the moon: 30 px wide, its feet on the feet line. */
const FOOT = [
    '...kbk..................kbk...',
    '...kbck................kbck...',
    '....kbck..............kbck....',
    '....kbbck............kbbck....',
    '.....kbbckkkkkkkkkkkkbbck.....',
    '...kkkkbbbbbbbbbbbbbbbbkkkk...',
    '..khhhhkkkkkkkkkkkkkkkkhhhsk..',
    '..kssssssssdssssssssdssssssdk.',
    '.kkkkkkkkkkkkkkkkkkkkkkkkkkkkk',
    '.khhhhhhhdhhhhhhhhhdhhhhhhhsdk',
    '.kssssssddssssssssddsssssssddk',
    '.kkkkkkkkkkkkkkkkkkkkkkkkkkkkk',
];
const FOOT_PALETTE = { k: '2a1416', b: 'a96a32', c: '74401f', h: 'b4aca4', s: '8c847e', d: '665f5e' };

const frame = make(48, 54);
draw(frame, FOOT, FOOT_PALETTE, 10, 40);
moon(frame);
craters(frame);
for (let y = 51; y < 54; y++) for (let x = 9; x < 43; x++) {
    if (y === 53 && (x < 11 || x > 40)) continue;
    if (!get(frame, x, y)[3]) put(frame, x, y, SHADOW);
}

fs.mkdirSync(OUT, { recursive: true });
const sheet = make(62, 65);
PNG.bitblt(frame, sheet, 0, 0, frame.width, frame.height, 0, 0);
CELLS.forEach(([rows, palette], i) => draw(sheet, rows, palette, 50, i * 13));
for (let y = 0; y < 24; y++) put(sheet, 60, y, hex(CORD));
fs.writeFileSync(path.join(OUT, 'crescent.png'), PNG.sync.write(sheet));
console.log('wrote crescent.png', `${sheet.width}x${sheet.height}`);
module.exports = { frame, sheet };
