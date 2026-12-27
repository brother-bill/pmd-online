/**
 * Build the lantern wall's crescent sheet: a gilded crescent moon standing on
 * a stone foot, and the paper lanterns that hang from it, pixel by pixel.
 *
 *   node scripts/lantern-wall/build-crescent.cjs
 *
 * The sheet is the frame at its top left (48 px wide) and, from x 50 down,
 * five 9 px cells 13 px apart: the red paper lantern unlit and lit, the
 * blank one unlit and lit, and the ribbon that marks the player's own. The
 * cord is a 1 px column at x 60. Under the frame, from row 66, is the ground
 * it stands on: worn grass and its contact shadow, a piece of its own because
 * it lies under everybody's feet. The numbers here and in
 * `CRESCENT_LOOK` (`landing-lantern-wall-looks.ts`) are the same numbers.
 *
 * It stands on the Landing (`feature/district/south.png`), so it is painted in
 * that map's colors, read off the painting: no black lines (the darkest are
 * the pier's and the rocks' browns, lighter on the side the light falls on),
 * the pier's timber, the rocks' stone, the sand's yellows for the gold, and
 * the olive every stone on that grass throws under itself. The ground's
 * greens are all greener than they are red, so the town's evening fades them
 * with the grass round them (`duskPixels`) rather than turning them brown.
 */
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '../../docs/reference/lantern-wall');
const OUT = path.join(ROOT, 'staging/feature/lantern-wall');

const hex = h => [...[0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)), 255];
/** The pier's darkest browns: the line on the shaded side, and on the side the light falls on. */
const LINE = '5a4229';
const OUTLINE = hex(LINE);
const OUTLINE_LIT = hex('946b39');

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
const wood = { k: LINE, b: '6b5231', g: 'd6a55a' };
const woodLit = { k: '6b4229', b: '946339', g: 'f7c684' };
const CELLS = [
    [UNLIT, { ...wood, d: '8c2929', e: 'ad3931', r: 'c64a31', s: 'de6b42', h: 'f79c6b' }],
    [LIT, { ...woodLit, r: 'd64a31', o: 'ef7b39', y: 'ffbd52', c: 'ffde8c', w: 'fff7de' }],
    [UNLIT, { ...wood, d: 'b5a57b', e: 'cebd94', r: 'e7d6ad', s: 'fff7d6', h: 'ffffff' }],
    [LIT, { ...woodLit, r: 'efd69c', o: 'f7e7bd', y: 'fff7d6', c: 'fff7e7', w: 'ffffff' }],
    [RIBBON, { k: '294263', p: '297bc6', q: '73b5e7' }],
];
const CORD = '5a4229';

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
/** Gilded, dark to light, on from the pier's timber into the sand's yellows. The light comes from the top left. */
const GOLD = ['a56b31', 'd69c42', 'efc65a', 'ffe78c', 'fff7c6'].map(hex);

function moon(d) {
    for (let y = 0; y < d.height; y++) for (let x = 0; x < 48; x++) {
        if (!inMoon(x, y)) {
            // The outline runs round the outside, so a horn stays gold to its last pixel.
            if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => inMoon(x + i, y + j))) {
                const [ox, oy] = [x + 0.5 - MOON.cx, y + 0.5 - MOON.cy];
                const outside = Math.hypot(ox, oy) >= MOON.outer - 0.6;
                put(d, x, y, outside && ox + oy < -8 ? OUTLINE_LIT : OUTLINE);
            }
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
const craters = d => CRATERS.forEach(({ x, y, rows }) => draw(d, rows, { d: 'd69c42', m: 'e7b54a', l: 'ffefad' }, x, y));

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
/** The pier's timber, and the stone of the rocks beside it. */
const FOOT_PALETTE = { k: LINE, b: 'b58c52', c: '946339', h: 'cebd8c', s: '9c946b', d: '6b6b4a' };

/** Grass that has grown up over the stone's lower edge, from the feet line's row up: the tone, and how tall. */
const BLADES = [
    [10, 'c', 2], [11, 'b', 4], [12, 'a', 3], [13, 'b', 1], [17, 'a', 1], [18, 'b', 2], [19, 'a', 1],
    [27, 'a', 1], [28, 'b', 1], [34, 'a', 2], [35, 'b', 3], [36, 'c', 1], [38, 'a', 3], [39, 'b', 2], [40, 'c', 2],
];
const GRASS = { a: '6b9c31', b: '94bd42', c: 'adce5a' };

/**
 * The ground under the foot, `GROUND.w` by `GROUND.h`: grass worn short round
 * the stone, darkening to the olive the map's own stones throw where the foot
 * presses into it. The edge is broken a
 * pixel at a time, the way the painting ends a patch, so there is no oval.
 */
const GROUND = { w: 48, h: 13, cx: 25.5, cy: 7.6, rx: 21, ry: 5.2 };
const WORN = ['84944a', '9cad52', 'a5b55a', 'b5c663'].map(hex);
const noise = (x, y) => {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return n - Math.floor(n);
};
function ground() {
    const d = make(GROUND.w, GROUND.h);
    for (let y = 0; y < GROUND.h; y++) for (let x = 0; x < GROUND.w; x++) {
        const out = Math.hypot((x + 0.5 - GROUND.cx) / GROUND.rx, (y + 0.5 - GROUND.cy) / GROUND.ry);
        // Blades lie sideways, so the edge is broken in short runs along a row.
        const rough = noise(Math.floor(x / 2), y) * 0.24;
        if (out + rough > 1.08) continue;
        // The foot's last row is 8. Its shadow is a row and a broken second one, a little to the right.
        const pressed = x >= 11 && x <= 41 && (y <= 9 || (y === 10 && x > 13 && noise(Math.floor(x / 3), 3) > 0.3));
        const tone = pressed && y >= 6 ? 0 : out + rough > 0.9 ? 3 : out + rough > 0.7 ? 2 : 1;
        put(d, x, y, WORN[tone]);
    }
    return d;
}

const frame = make(48, 54);
draw(frame, FOOT, FOOT_PALETTE, 10, 40);
moon(frame);
craters(frame);
for (const [x, tone, tall] of BLADES) for (let up = 0; up < tall; up++) put(frame, x, 51 - up, hex(GRASS[tone]));

fs.mkdirSync(OUT, { recursive: true });
const sheet = make(62, 66 + GROUND.h);
PNG.bitblt(frame, sheet, 0, 0, frame.width, frame.height, 0, 0);
CELLS.forEach(([rows, palette], i) => draw(sheet, rows, palette, 50, i * 13));
for (let y = 0; y < 24; y++) put(sheet, 60, y, hex(CORD));
PNG.bitblt(ground(), sheet, 0, 0, GROUND.w, GROUND.h, 0, 66);
fs.writeFileSync(path.join(OUT, 'crescent.png'), PNG.sync.write(sheet));
console.log('wrote crescent.png', `${sheet.width}x${sheet.height}`);
module.exports = { frame, sheet };
