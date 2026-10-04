/**
 * Round 2, variation "editorial" — ONE WINDOW.
 *
 * A still paper page (#f6eedb, seeded grain, a faint watercolour deckle).
 * One window on it changes shape on the beat and never stops being the same
 * window: it opens on Pokémon Square with Squirtle and Pikachu walking,
 * glides to hang as the rescue-letter painting beside "The Answered Wish",
 * grows into dusk to hold "104 dungeons" cut from real dungeon rooms,
 * contracts onto three players walking the Square, and closes into the
 * letters P-M-D — where the town, and its walkers, keep going on the title
 * screen.
 *
 *   0.00– 3.43  the Square through the window (breath, widen, Pelipper);
 *               Pikachu walks in across the window's edge on the 0.51 beat
 *   3.43– 4.47  HANG & GLIDE to the painting slot; the painting develops
 *               from the centre out (radial soft mask; the map clears ahead
 *               of the paint, so the two never sit at half strength together)
 *   3.92– 8.11  the painting + "The Answered Wish" (Fraunces Italic), gone
 *               by 8.38
 *   8.11– 9.56  DUSK TAKEOVER: the window grows to full bleed with a soft
 *               ink edge, the print dissolves evenly to ink (8.11–9.05)
 *   9.08–11.49  "104" (three glyphs filled with dungeon rooms) + "dungeons"
 *  11.49–11.97  the type fades out on pure ink
 *  11.97–12.94  WINDOW CONTRACTION onto the road while the ink lifts; the
 *               players' nameplates come up once the town is lit (12.5);
 *               the camera follows them east onto the registration
 *  14.39–15.84  THE PAPER CLOSES: the window holds still and the page grows
 *               in around the letters (P-M-D dilated by r, r eased in log
 *               space, ≈60 px by 15.05 so the counters open over ~0.8 s)
 *  15.84–19.00  the title composition (ONLINE, rules, glint), walkers keep
 *               crossing the letters — settled 16.5
 *  17.25–19.00  the engine's white wash
 *
 * Pixel art is only ever drawn at integer scale (map, sprites 4×, dungeon
 * rooms 3×), pre-upscaled nearest; map and sprite positions are whole
 * pixels; nothing flashes, shakes or scales a sprite.
 */

import { Sprite, DIR, clamp, crispCanvas, ease, el, image, lerp, tf, walkTime } from '../engine.js';
import { W, H, renderFloor } from '../kit.js';

// ---------------------------------------------------------------- palette

const PAPER = '#f6eedb';
const PAPER_RGB = [246, 238, 219];
const INK = '#1a1733';
const INK_RGB = [26, 23, 51];
const GOLD = '#e9b23b';
const CORAL = '#e8573f';

const MAP_URL = M => M.maps['feature/hub-world/5327.png'];
const PAINT_URL = M => M.maps['feature/main-menu/6.png'];
const K = 4; // the Square's pixel density on screen (the game's own zoom)

// ---------------------------------------------------------------- timeline

const T = {
    glideA: 3.43, glideB: 4.41, developB: 4.47,
    duskA: 8.11, typeOut: 8.38, duskInk: 9.05, duskB: 9.56,
    exitA: 11.49, liftA: 11.97, liftB: 12.94,
    contrA: 11.97, contrB: 12.94,
    platesA: 12.5,
    closeA: 14.39, nameB: 15.84,
    settled: 16.5,
};
/** Seconds of title drift at the film's last frame (19.0 − 15.84). */
const TITLE_PHASE = 19.0 - T.nameB;

const R = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const lerpRect = (a, b, p) => R(lerp(a.x0, b.x0, p), lerp(a.y0, b.y0, p), lerp(a.x1, b.x1, p), lerp(a.y1, b.y1, p));
const rc = r => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });

const WIN0 = R(540, 110, 1380, 970); // 840×860 portrait: the plaza fills the first frame
const WIN1 = R(520, 100, 1400, 980); // the breath, 880×880
const WIN2 = R(240, 160, 1680, 920); // landscape, 1440×760
const SLOT = R(72, 190, 1320, 889); // the painting's slot: columns 1–8 plus the print's soft margin
// Overshoots the frame so the eased edges leave it instead of creeping up
// on it (Window.rect clamps the inset at 0, i.e. snaps the last pixels).
const FULL = R(-8, -8, W + 8, H + 8);
// The road, with the houses above. Its top is the letter box's padded top,
// so the window already contains the letters when the paper closes and
// never has to move again.
const WIN4 = R(120, 172, 1800, 980);

// ---------------------------------------------------------------- the poster's geometry

/** The P-M-D ink box (fitted in the DOM, see fitLetters). */
const LETTER_BOX = R(360, 196, 1560, 600);
/** The window's final rect: the letter box plus the keyline's reach. */
const LETTER_BOX_PAD = R(LETTER_BOX.x0 - 24, LETTER_BOX.y0 - 24, LETTER_BOX.x1 + 24, LETTER_BOX.y1 + 24);
/**
 * Where the registered map sits: map px (MAP_X0, MAP_Y0) is screen (0, 0).
 * The road (map y 298–328) runs through the bottom third of the letters,
 * the two leaf houses' doors and stalls fill the rest.
 */
const MAP_X0 = 498;
const MAP_Y0 = 185;
const ONLINE_BASE = 678;
const RULE_Y = 657;

/**
 * The town's offset from the registration at drift time `tt` (0 = the final
 * chord). Before the chord: the camera follows the players east and tilts
 * up onto the letters, easing to rest exactly at the chord. After it: a slow
 * Lissajous drift (≤4.2 px/s). Always whole pixels.
 */
export function drift(tt) {
    if (tt <= 0) {
        const e = 1 - ease.inOutSine(clamp((tt + 3.87) / 3.87));
        return { x: Math.round(200 * e), y: Math.round(170 * e) };
    }
    return {
        x: Math.round(32 * Math.sin((2 * Math.PI * tt) / 48)),
        y: Math.round(20 * Math.sin((2 * Math.PI * tt) / 36)),
    };
}

/**
 * The paper's reach during the close: the letters dilated by CLOSE_R0
 * contain all of WIN4 (its farthest point, the bottom-right corner, is
 * ≈500 px from the D's lower bowl).
 */
const CLOSE_R0 = 560;
function closeRadius(t) {
    const p = clamp((t - T.closeA) / (T.nameB - T.closeA));
    return Math.max(0, Math.exp(Math.log(CLOSE_R0 + 1) * (1 - p ** 1.3)) - 1);
}

// ---------------------------------------------------------------- the walkers (film tail + title screen)

/**
 * Two groups cross the road inside the letters: the three players heading
 * east to the Dungeon Gate, and Squirtle + Pikachu heading west. A pure
 * function of drift time, so the film's last seconds and the title screen
 * are the same picture. Map px; 44 map px/s. x0/x1 sit outside the letters
 * (map 588–888 at the registration) so nobody pops in or out inside them.
 */
const WALK = { v: 44, x0: 560, x1: 930, period: 10.6, L0: -6.0, reach: 68 };
const GROUPS = [
    {
        id: 'trio', dir: 1, offset: 0, members: [
            { name: 'Charmander', tag: 'Ember', dx: 0, y: 314 },
            { name: 'Bulbasaur', tag: 'Bloom', dx: -34, y: 318 },
            { name: 'Mudkip', tag: 'Tide', dx: -68, y: 314 },
        ],
    },
    {
        id: 'pair', dir: -1, offset: 6.2, members: [
            { name: 'Squirtle', dx: 0, y: 326 },
            { name: 'Pikachu', dx: 30, y: 323 },
        ],
    },
];
const WALK_DUR = (WALK.x1 - WALK.x0 + WALK.reach) / WALK.v; // 9.95 s < period: one instance per group at a time

/** Member positions at drift time `tt`: `[{ g, m, x, y, dist, dir }]`, map px. */
function walkersAt(tt) {
    const out = [];
    for (const g of GROUPS) {
        const L0 = WALK.L0 + g.offset;
        const k = Math.floor((tt - L0) / WALK.period);
        if (k < 0) continue; // nobody launched before the film's trio
        const a = tt - (L0 + k * WALK.period);
        if (a > WALK_DUR) continue;
        const lead = g.dir > 0 ? WALK.x0 + WALK.v * a : WALK.x1 - WALK.v * a;
        for (const m of g.members) out.push({ g, m, x: lead + m.dx, y: m.y, dist: WALK.v * a * K, dir: g.dir > 0 ? DIR.E : DIR.W });
    }
    return out;
}

// ---------------------------------------------------------------- paper

function hash2(x, y, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

function vnoise(x, y, s) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi, s);
    const b = hash2(xi + 1, yi, s);
    const c = hash2(xi, yi + 1, s);
    const d = hash2(xi + 1, yi + 1, s);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

function fbm(x, y, s) {
    return 0.55 * vnoise(x, y, s) + 0.3 * vnoise(x * 2.1, y * 2.1, s + 7) + 0.15 * vnoise(x * 4.3, y * 4.3, s + 13);
}

let paperCache;
/**
 * The page: flat paper, a seeded static grain (±3/255, no animation), and a
 * watercolour deckle along the edges — noise-modulated pigment that pools
 * slightly darker at its inner edge, like the paintings' own borders. A
 * pure function of the pixel, so the plate drawn from it is seamless.
 */
export function paperCanvas() {
    if (paperCache) return paperCache;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H);
    const d = img.data;
    const DECK = [228, 211, 170];
    const BAND = 96;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            let r = PAPER_RGB[0];
            let g = PAPER_RGB[1];
            let b = PAPER_RGB[2];
            const e = Math.min(x, y, W - 1 - x, H - 1 - y);
            if (e < BAND) {
                const n = fbm(x / 70, y / 70, 3);
                // The deckle's reach wanders with the noise; inside it the
                // pigment thins, and it pools a little at its boundary.
                const reach = BAND * (0.45 + 0.55 * n);
                const q = clamp(1 - e / reach);
                const pool = Math.exp(-(((e - reach * 0.92) / 9) ** 2)) * 0.07;
                const k = clamp(q * q * (0.35 + 0.3 * fbm(x / 23, y / 23, 9)) + (e < reach ? pool : 0));
                r = lerp(r, DECK[0], k);
                g = lerp(g, DECK[1], k);
                b = lerp(b, DECK[2], k);
            }
            const gr = (hash2(x, y, 41) - 0.5) * 6 + (vnoise(x / 2.5, y / 2.5, 5) - 0.5) * 3;
            const i = (y * W + x) * 4;
            d[i] = r + gr;
            d[i + 1] = g + gr;
            d[i + 2] = b + gr * 0.9;
            d[i + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    paperCache = c;
    return c;
}

function placeCanvas(parent, c, cls = 'abs') {
    parent.appendChild(c);
    c.className = cls;
    Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: `${c.width}px`, height: `${c.height}px` });
    return c;
}

function copyCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
}

// ---------------------------------------------------------------- the letters

let geomCache;
/**
 * Fit "PMD" (Bricolage Grotesque 800, width 100) so its ink box is exactly
 * LETTER_BOX, then freeze the numbers. Canvas text, so the plate, the logo
 * and the film all draw the same outlines.
 */
export function fitLetters() {
    if (geomCache) return geomCache;
    const ctx = document.createElement('canvas').getContext('2d');
    const box = LETTER_BOX;
    ctx.font = '800 100px Display';
    ctx.letterSpacing = '0px';
    const m0 = ctx.measureText('PMD');
    const size = ((box.y1 - box.y0) / m0.actualBoundingBoxAscent) * 100;
    ctx.font = `800 ${size}px Display`;
    const m1 = ctx.measureText('PMD');
    const ink1 = m1.actualBoundingBoxLeft + m1.actualBoundingBoxRight;
    const spacing = (box.x1 - box.x0 - ink1) / 2;
    ctx.letterSpacing = `${spacing}px`;
    const m2 = ctx.measureText('PMD');
    const x = box.x0 + m2.actualBoundingBoxLeft;
    // The D: its own ink box, for the glint on its shoulder.
    const pm = ctx.measureText('PM').width;
    const md = ctx.measureText('D');
    const dLeft = x + pm - md.actualBoundingBoxLeft;
    const dRight = x + pm + md.actualBoundingBoxRight;
    geomCache = { size, spacing, x, base: box.y1, dLeft, dRight, cap: box.y1 - box.y0 };
    return geomCache;
}

function lettersPath(ctx, G, dx = 0, dy = 0) {
    ctx.font = `800 ${G.size}px Display`;
    ctx.letterSpacing = `${G.spacing}px`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    return [G.x + dx, G.base + dy];
}

/**
 * Inside the holes, the paper's cut edge throws a soft shadow down and to
 * the right onto the town — the letters read as cut out of the page.
 * Returns a canvas (same size as `w×h`) holding only that shadow.
 */
function holeShadow(G, w, h, dx, dy, r = 0) {
    const outside = document.createElement('canvas');
    outside.width = w;
    outside.height = h;
    const o = outside.getContext('2d');
    o.fillStyle = '#000';
    o.fillRect(0, 0, w, h);
    o.globalCompositeOperation = 'destination-out';
    letterShape(o, G, r, dx, dy);

    const s = document.createElement('canvas');
    s.width = w;
    s.height = h;
    const sc = s.getContext('2d');
    sc.save();
    sc.shadowColor = `rgba(${INK_RGB.join(',')},0.42)`;
    sc.shadowBlur = 14;
    sc.shadowOffsetX = 5;
    sc.shadowOffsetY = 8;
    // Draw the caster far off-canvas so only its shadow lands here.
    sc.shadowOffsetX += 10000;
    sc.drawImage(outside, -10000, 0);
    sc.restore();
    sc.globalCompositeOperation = 'destination-in';
    letterShape(sc, G, r, dx, dy);
    return s;
}

/**
 * Fill the letters dilated by `r` px (fill + a round-joined stroke of width
 * 2r is the Minkowski sum with a disc): the paper's edge while it closes.
 */
function letterShape(ctx, G, r = 0, dx = 0, dy = 0, style = '#000') {
    const [lx, ly] = lettersPath(ctx, G, dx, dy);
    ctx.fillStyle = style;
    ctx.fillText('PMD', lx, ly);
    if (r > 0.25) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.lineWidth = 2 * r;
        ctx.strokeStyle = style;
        ctx.strokeText('PMD', lx, ly);
    }
}

/**
 * The ink keyline: the letters dilated by `r` minus the letters, so it sits
 * just outside every hole. (strokeText would also trace the variable
 * font's overlapping contours inside the glyphs.)
 */
function keyline(ctx, G, dx = 0, dy = 0, r = 4.5) {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const k = c.getContext('2d');
    const [lx, ly] = lettersPath(k, G, dx, dy);
    k.fillStyle = INK;
    for (const rr of [r, r * 0.66, r * 0.33]) {
        for (let i = 0; i < 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            k.fillText('PMD', lx + Math.cos(a) * rr, ly + Math.sin(a) * rr);
        }
    }
    k.globalCompositeOperation = 'destination-out';
    k.fillText('PMD', lx, ly);
    ctx.drawImage(c, 0, 0);
}

let plateCache;
/**
 * The plate: the page itself (same paper, same grain, same deckle), with
 * P-M-D cut out as holes, a hole shadow and an ink keyline. Opaque paper
 * everywhere else, so on top of the map it IS the title screen.
 */
export function plateCanvas() {
    if (plateCache) return plateCache;
    const G = fitLetters();
    const c = copyCanvas(paperCanvas());
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const [lx, ly] = lettersPath(ctx, G);
    ctx.fillText('PMD', lx, ly);
    ctx.restore();
    ctx.drawImage(holeShadow(G, W, H, 0, 0), 0, 0);
    // The keyline is its own layer (the film traces it before the paper
    // closes in); the title screen draws both at full opacity.
    const line = document.createElement('canvas');
    line.width = W;
    line.height = H;
    keyline(line.getContext('2d'), G);
    plateCache = { body: c, line };
    return plateCache;
}

// ---------------------------------------------------------------- type helpers

/** Canvas text with tracking; `align` centre is measured on the ink of the letters, not the trailing space. */
function trackedWidth(ctx, text, track) {
    ctx.letterSpacing = `${track}px`;
    return ctx.measureText(text).width - track;
}

/**
 * "ONLINE" per letter: fade + 14 px rise, staggered. `k(i)` gives each
 * letter's 0..1 progress. Returns the word's [left, right] ink extent.
 */
function drawOnline(ctx, k, dx = 0, dy = 0) {
    ctx.save();
    ctx.font = '600 58px Display';
    ctx.fillStyle = INK;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const track = 58 * 0.62;
    const word = 'ONLINE';
    const wTot = trackedWidth(ctx, word, track);
    let x = 960 - wTot / 2;
    const left = x;
    for (let i = 0; i < word.length; i++) {
        ctx.letterSpacing = '0px';
        const cw = ctx.measureText(word[i]).width;
        const p = k(i);
        if (p > 0) {
            ctx.globalAlpha = ease.outCubic(p);
            ctx.fillText(word[i], Math.round(x + dx), Math.round(ONLINE_BASE + dy + (1 - ease.outCubic(p)) * 14));
        }
        x += cw + track;
    }
    ctx.restore();
    return [left, left + wTot];
}

function drawRules(ctx, [wl, wr], p, dx = 0, dy = 0) {
    if (p <= 0) return;
    const e = ease.outCubic(clamp(p));
    const gap = 36;
    ctx.save();
    ctx.fillStyle = INK;
    const lIn = wl - gap;
    const rIn = wr + gap;
    const lLen = (lIn - LETTER_BOX.x0) * e;
    const rLen = (LETTER_BOX.x1 - rIn) * e;
    ctx.fillRect(Math.round(lIn - lLen + dx), RULE_Y - 1 + dy, Math.round(lLen), 2);
    ctx.fillRect(Math.round(rIn + dx), RULE_Y - 1 + dy, Math.round(rLen), 2);
    ctx.restore();
}

/** A 4-point wish glint in gold with an ink keyline and a paper heart. */
function drawGlint(ctx, x, y, s, alpha = 1) {
    if (s <= 0.001) return;
    const star = (r, waist) => {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4 - Math.PI / 2;
            const rr = i % 2 === 0 ? r : r * waist;
            const px = x + Math.cos(a) * rr;
            const py = y + Math.sin(a) * rr;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
    };
    ctx.save();
    ctx.globalAlpha = alpha;
    // A soft gold bloom, normal blending, capped well below a flash.
    const g = ctx.createRadialGradient(x, y, 0, x, y, 92 * s);
    g.addColorStop(0, 'rgba(233,178,59,0.30)');
    g.addColorStop(1, 'rgba(233,178,59,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 100 * s, y - 100 * s, 200 * s, 200 * s);
    star(46 * s, 0.24);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.stroke();
    star(16 * s, 0.3);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.restore();
}

/** The glint's place: on the D's top-right shoulder, straddling the keyline. */
function glintPos() {
    const G = fitLetters();
    return { x: Math.round(G.dRight - (G.dRight - G.dLeft) * 0.2), y: LETTER_BOX.y0 + 22 };
}

/** The glint's scale at drift time `tt` (0 = the final chord). */
function glintScale(tt) {
    const grow = tt + (T.nameB - 15.6); // starts 0.24 s before the chord
    if (grow <= 0) return 0;
    if (grow < 0.9) return ease.outBack(grow / 0.9, 1.3);
    return 0.96 + 0.04 * Math.cos((2 * Math.PI * (grow - 0.9)) / 3.9);
}

// ---------------------------------------------------------------- sprites

/** Feet at whole pixels: the engine anchors at 62 % of the cell, so pre-add its fraction. */
function feetY(sprite, animName, y) {
    const a = sprite.anim(animName);
    const off = a ? (a.fh * K * 0.62) % 1 : 0;
    return Math.round(y) + off;
}

/** A pixel-art shadow ellipse (drawn small, shown at 4× nearest). */
function pixelShadow(parent, wPx, alpha) {
    const w = wPx;
    const h = Math.max(3, Math.round(w * 0.36));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    const img = x.createImageData(w, h);
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            const u = (i + 0.5 - w / 2) / (w / 2);
            const v = (j + 0.5 - h / 2) / (h / 2);
            if (u * u + v * v <= 1) {
                const o = (j * w + i) * 4;
                img.data[o] = 16;
                img.data[o + 1] = 20;
                img.data[o + 2] = 40;
                img.data[o + 3] = Math.round(255 * alpha);
            }
        }
    }
    x.putImageData(img, 0, 0);
    parent.appendChild(c);
    Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: `${w * K}px`, height: `${h * K}px`, imageRendering: 'pixelated' });
    c.dataset.w = String(w * K);
    c.dataset.h = String(h * K);
    return c;
}

function placeShadow(c, x, y, opacity = 1) {
    const w = Number(c.dataset.w);
    const h = Number(c.dataset.h);
    c.style.transform = `translate3d(${Math.round(x - w / 2)}px, ${Math.round(y - h / 2)}px, 0)`;
    c.style.opacity = String(opacity);
}

// ---------------------------------------------------------------- the window

/**
 * The window: a full-screen layer whose content is screen-anchored and
 * clipped by `clip-path: inset()`. Only its rect changes. Holds the map
 * (4× nearest, 3776×2816) with its sprites, the painting and the ink. The
 * map sits in its own full-screen layer so a soft mask can be laid on it in
 * screen coordinates.
 */
class Window {
    constructor(parent) {
        this.root = el('div', 'layer', parent);
        this.mapLayer = el('div', 'layer', this.root);
        this.mapWrap = el('div', 'abs', this.mapLayer, { transformOrigin: '0 0' });
        this.sprites = el('div', 'abs', this.mapWrap);
    }

    async build(M) {
        this.map = await crispCanvas(MAP_URL(M), K);
        this.mapWrap.insertBefore(this.map, this.sprites);
        Object.assign(this.map.style, { position: 'absolute', left: '0', top: '0', width: `${this.map.width}px`, height: `${this.map.height}px` });
    }

    rect(r) {
        const i = v => Math.max(0, v).toFixed(2);
        this.root.style.clipPath = `inset(${i(r.y0)}px ${i(W - r.x1)}px ${i(H - r.y1)}px ${i(r.x0)}px)`;
    }

    /** Put map px (0,0) at screen (tx, ty). */
    mapAt(tx, ty, on = true) {
        this.mapWrap.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
        this.mapLayer.style.visibility = on ? 'visible' : 'hidden';
    }
}

/** The registered map position (S4 → title) at drift time `tt`. */
function registeredMap(tt) {
    const d = drift(tt);
    return { tx: -MAP_X0 * K + d.x, ty: -MAP_Y0 * K + d.y };
}

/**
 * A radial mask layer: alpha `a0` at radius `r0`, `a1` at `r1` (r0 < r1),
 * held flat beyond. Stops behind the centre are folded onto it.
 */
function radialMask(cx, cy, a0, r0, a1, r1) {
    if (r1 <= 0) return `linear-gradient(rgba(0,0,0,${a1}), rgba(0,0,0,${a1}))`;
    let s0 = r0;
    let b0 = a0;
    if (r0 < 0) {
        b0 = lerp(a0, a1, -r0 / (r1 - r0));
        s0 = 0;
    }
    return `radial-gradient(circle at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, rgba(0,0,0,${b0.toFixed(3)}) ${s0.toFixed(1)}px, rgba(0,0,0,${a1.toFixed(3)}) ${r1.toFixed(1)}px)`;
}

/** A soft-edged rect as two intersected linear masks (feather `f` px inside each edge). */
function featherMasks(r, f) {
    if (f < 0.5) return [];
    const h = `linear-gradient(90deg, transparent ${r.x0.toFixed(1)}px, #000 ${(r.x0 + f).toFixed(1)}px, #000 ${(r.x1 - f).toFixed(1)}px, transparent ${r.x1.toFixed(1)}px)`;
    const v = `linear-gradient(180deg, transparent ${r.y0.toFixed(1)}px, #000 ${(r.y0 + f).toFixed(1)}px, #000 ${(r.y1 - f).toFixed(1)}px, transparent ${r.y1.toFixed(1)}px)`;
    return [h, v];
}

function setMask(e, layers) {
    if (!layers.length) {
        if (e.style.maskImage) {
            e.style.maskImage = '';
            e.style.maskComposite = '';
        }
        return;
    }
    e.style.maskImage = layers.join(', ');
    e.style.maskRepeat = 'no-repeat';
    e.style.maskComposite = 'intersect';
}

// ---------------------------------------------------------------- the painting

let paintCache;
/**
 * Painting 6, printed on the page: its colours multiplied by the paper (so
 * its white vignette becomes paper) and its outer 30 px feathered to
 * nothing. Baked once — no blend mode at run time.
 */
async function paintedPrint(M) {
    if (paintCache) return paintCache;
    const img = await image(PAINT_URL(M));
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 675;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'destination-in';
    const F = 30;
    const mask = document.createElement('canvas');
    mask.width = c.width;
    mask.height = c.height;
    const m = mask.getContext('2d');
    const gx = m.createLinearGradient(0, 0, c.width, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0)');
    gx.addColorStop(F / c.width, 'rgba(0,0,0,1)');
    gx.addColorStop(1 - F / c.width, 'rgba(0,0,0,1)');
    gx.addColorStop(1, 'rgba(0,0,0,0)');
    m.fillStyle = gx;
    m.fillRect(0, 0, c.width, c.height);
    m.globalCompositeOperation = 'destination-in';
    const gy = m.createLinearGradient(0, 0, 0, c.height);
    gy.addColorStop(0, 'rgba(0,0,0,0)');
    gy.addColorStop(F / c.height, 'rgba(0,0,0,1)');
    gy.addColorStop(1 - F / c.height, 'rgba(0,0,0,1)');
    gy.addColorStop(1, 'rgba(0,0,0,0)');
    m.fillStyle = gy;
    m.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(mask, 0, 0);
    paintCache = c;
    return c;
}

// ---------------------------------------------------------------- the 104

/**
 * Hand-authored rooms (0 wall / 1 floor / 2 water), 8×10 tiles at 3× (72 px).
 * Rows 2–8 show inside the glyphs. Each is laid out so a wall/floor edge and
 * a pond cross the glyph's strokes. Walls are kept one or two tiles thick:
 * a wall's solid interior renders as a flat fill (pure white in Frosty
 * Forest), which reads as glare inside a numeral.
 */
const ROOMS = [
    {
        tileset: 'TinyWoods', // dungeon #1: the '1' stem is cols 3.5–5
        grid: ['00000111', '00000111', '00001111', '00001111', '00011111', '11111111', '11112211', '11122211', '11111111', '11111111'],
    },
    {
        tileset: 'FrostyForest', // dungeon #2: the '0' bowl is cols 2–5, counter at 3/4
        grid: ['11111111', '11111111', '11011111', '11011111', '11011111', '11011222', '11011222', '11111222', '11111111', '11111111'],
    },
    {
        tileset: 'SilentChasm', // dungeon #104
        grid: ['11111111', '11111111', '11222111', '11222111', '11111111', '11110011', '11110011', '11111111', '11111111', '11111111'],
    },
];

async function roomCanvas(M, room) {
    const grid = room.grid.map(r => [...r].map(Number));
    const src = await renderFloor(M, room.tileset, { grid });
    const k = 3;
    const c = document.createElement('canvas');
    c.width = src.width * k;
    c.height = src.height * k;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(src, 0, 0, c.width, c.height);
    return c;
}

// ---------------------------------------------------------------- the walkers, as sprites

/** One sprite + pixel shadow per walker member, inside a map wrap. */
async function buildWalkers(parent, M, { plates = false } = {}) {
    const shadows = el('div', 'abs', parent);
    const cast = el('div', 'abs', parent);
    const list = [];
    for (const g of GROUPS) {
        for (const m of g.members) {
            const w = { g, m, sh: pixelShadow(shadows, 14, 0.28), s: new Sprite(cast, M.sprites[m.name], { scale: K, crisp: K }) };
            if (plates && m.tag) {
                // A dark plate with paper type: legible on pale road and
                // bright grass alike (the game's own nameplates are plated).
                w.plate = el('div', 'pixel abs', cast, {
                    fontSize: '32px', lineHeight: '32px', color: PAPER, zIndex: '2000',
                    padding: '4px 12px 8px', borderRadius: '8px', whiteSpace: 'nowrap',
                    background: 'rgba(26,23,51,0.86)', boxShadow: '0 0 0 2px rgba(246,238,219,0.9)',
                });
                w.plate.textContent = m.tag;
            }
            list.push(w);
        }
    }
    await Promise.all(list.map(w => w.s.ready()));
    for (const w of list) if (w.plate) w.plateW = w.plate.offsetWidth;
    return { shadows, cast, list };
}

/** Pose every walker at drift time `tt`; nameplates at `plateAlpha`. */
function poseWalkers(W8, tt, plateAlpha = 0) {
    const live = new Map(walkersAt(tt).map(p => [p.m, p]));
    for (const w of W8.list) {
        const p = live.get(w.m);
        const on = !!p;
        w.s.box.style.visibility = on ? 'visible' : 'hidden';
        w.sh.style.visibility = on ? 'visible' : 'hidden';
        if (w.plate) w.plate.style.visibility = on && plateAlpha > 0 ? 'visible' : 'hidden';
        if (!on) continue;
        const x = Math.round(p.x * K);
        const y = p.y * K;
        w.s.box.style.zIndex = String(Math.round(y));
        placeShadow(w.sh, x, y + 2);
        w.s.set('Walk', p.dir, walkTime(w.s.anim('Walk'), p.dist, K, 24), x, feetY(w.s, 'Walk', y));
        if (w.plate && plateAlpha > 0) {
            w.plate.style.opacity = String(plateAlpha);
            w.plate.style.transform = `translate3d(${Math.round(x - w.plateW / 2)}px, ${Math.round(y - 150)}px, 0)`;
        }
    }
}

// ---------------------------------------------------------------- the film

export function intro(M) {
    const S1 = {
        squirtle: { from: 434, to: 463, t0: -0.2, t1: 1.05, y: 322 },
        // Starts wholly outside WIN0 (screen x ≥ 1520) and walks in on the 0.51 beat.
        pikachu: { from: 650, to: 563, t0: 0.51, t1: 2.46, y: 322 },
    };

    const scene = {
        id: 'editorial',
        at: 0,
        dur: 19,
        async build(root) {
            root.style.background = PAPER;
            placeCanvas(root, copyCanvas(paperCanvas()));

            // ---- the window
            const win = (this.win = new Window(root));
            await win.build(M);
            // A copy of the page inside the window: what the feathered map
            // and print melt into (identical pixels to the page beneath).
            this.winPaper = placeCanvas(win.root, copyCanvas(paperCanvas()));
            win.root.insertBefore(this.winPaper, win.mapLayer);
            this.printLayer = el('div', 'layer', win.root);
            this.print = placeCanvas(this.printLayer, await paintedPrint(M));
            this.print.classList.add('smooth');
            // Dusk: a flat ink that rises over the whole window.
            this.ink = el('div', 'layer', win.root, { background: INK, opacity: '0' });

            // S1 cast (content coords: map px × 4, inside the map wrap)
            this.shadowsS1 = el('div', 'abs', win.sprites);
            this.castS1 = el('div', 'abs', win.sprites);
            this.sh = {
                squirtle: pixelShadow(this.shadowsS1, 14, 0.28),
                pikachu: pixelShadow(this.shadowsS1, 14, 0.28),
                persian: pixelShadow(this.shadowsS1, 16, 0.28),
                pelipper: pixelShadow(this.shadowsS1, 16, 0.22),
            };
            const spS1 = name => new Sprite(this.castS1, M.sprites[name], { scale: K, crisp: K });
            this.chimecho = spS1('Chimecho');
            this.persian = spS1('Persian');
            this.squirtle = spS1('Squirtle');
            this.pikachu = spS1('Pikachu');
            this.pelipper = spS1('Pelipper');
            await Promise.all([this.chimecho, this.persian, this.squirtle, this.pikachu, this.pelipper].map(s => s.ready()));

            // S4 → title: the walkers (the players carry nameplates in the film)
            this.walkers = await buildWalkers(win.sprites, M, { plates: true });

            // ---- S2 type: "The / Answered / Wish"
            this.s2 = el('div', 'layer', root);
            this.rule = el('div', 'abs', this.s2, { left: '1392px', top: `${392 - 1}px`, width: '120px', height: '2px', background: CORAL, transformOrigin: '0 50%' });
            this.lines = ['The', 'Answered', 'Wish'].map((word, i) => {
                const base = 478 + i * 94;
                const box = el('div', 'abs', this.s2, { left: '1380px', top: `${base - 112}px`, width: '520px', height: '140px', overflow: 'hidden' });
                const inner = el('div', 'abs', box, {
                    left: '12px', top: '0', fontFamily: 'Fraunces', fontStyle: 'italic', fontWeight: '300',
                    fontSize: '96px', lineHeight: '140px', color: INK, whiteSpace: 'nowrap',
                    fontVariationSettings: '"opsz" 144, "SOFT" 50, "WONK" 0',
                });
                inner.textContent = word;
                return { box, inner, base };
            });
            // Align each line's baseline: measure where the browser put it.
            for (const L of this.lines) {
                const probe = el('span', '', L.inner, { display: 'inline-block', width: '1px', height: '0', verticalAlign: 'baseline' });
                const off = probe.offsetTop;
                probe.remove();
                L.box.style.top = `${L.base - off}px`;
            }

            // ---- S3: the 104 (canvas: room patterns inside the glyphs)
            const glyphLayer = el('div', 'layer', root);
            this.g = document.createElement('canvas');
            this.g.width = W;
            this.g.height = H;
            placeCanvas(glyphLayer, this.g, 'smooth');
            this.gctx = this.g.getContext('2d');
            this.rooms = await Promise.all(ROOMS.map(r => roomCanvas(M, r)));
            this.roomPat = this.rooms.map(c => this.gctx.createPattern(c, 'repeat'));
            {
                const ctx = this.gctx;
                ctx.font = '800 640px Display';
                ctx.fontStretch = 'condensed';
                ctx.letterSpacing = '0px';
                const chars = ['1', '0', '4'];
                const gap = 10;
                const widths = chars.map(ch => ctx.measureText(ch).width);
                const total = widths.reduce((a, b) => a + b, 0) + gap * 2;
                let x = 960 - total / 2;
                this.glyphs = chars.map((ch, i) => {
                    const m = ctx.measureText(ch);
                    const gl = { ch, x, w: widths[i], top: 700 - m.actualBoundingBoxAscent, inkL: x - m.actualBoundingBoxLeft, inkR: x + m.actualBoundingBoxRight };
                    x += widths[i] + gap;
                    return gl;
                });
            }

            // ---- the paper closing in (drawn per frame during the close)
            this.closer = document.createElement('canvas');
            this.closer.width = W;
            this.closer.height = H;
            placeCanvas(root, this.closer, 'smooth');
            this.cctx = this.closer.getContext('2d');
            this.closer.style.visibility = 'hidden';

            // ---- the poster (plate + ONLINE + rules + glint)
            this.plate = placeCanvas(root, copyCanvas(plateCanvas().body));
            this.plateLine = placeCanvas(root, copyCanvas(plateCanvas().line));
            this.plate.style.visibility = 'hidden';
            this.plateLine.style.visibility = 'hidden';
            this.over = document.createElement('canvas');
            this.over.width = W;
            this.over.height = H;
            placeCanvas(root, this.over, 'smooth');
            this.octx = this.over.getContext('2d');
        },

        update(t) {
            const win = this.win;
            // ------------------------------------------------ window rect
            const RECTS = [
                [0.02, 1.0, WIN0, WIN1, ease.outCubic],
                [1.0, 2.46, WIN1, WIN2, ease.inOutSine],
                [T.glideA, T.glideB, WIN2, SLOT, ease.inOutSine],
                [T.duskA, T.duskB, SLOT, FULL, ease.inOutSine],
                [T.contrA, T.contrB, FULL, WIN4, ease.inOutSine],
                // 14.39–15.84 the window holds at WIN4 (which contains the
                // letters); only the paper moves. At the chord it becomes the
                // title's rect, hidden under the plate.
                [T.nameB - 0.001, T.nameB, WIN4, LETTER_BOX_PAD, x => x],
            ];
            const rectAt = tt => {
                let r = WIN0;
                for (const [a, b, from, to, e] of RECTS) {
                    if (tt >= b) r = to;
                    else if (tt > a) return lerpRect(from, to, e((tt - a) / (b - a)));
                    else return r;
                }
                return r;
            };
            const rect = rectAt(t);
            win.rect(rect);

            // ------------------------------------------------ S1/S2: map + painting, anchored to the window centre until it hangs
            const anchor = rc(rectAt(Math.min(t, T.glideB)));
            const dev = clamp((t - T.glideA) / (T.developB - T.glideA)); // the develop, 0..1
            if (t < T.developB) {
                const pan = tt => {
                    const p = ease.inOutSine(clamp(tt / T.glideA));
                    return { cx: lerp(510, 503, p), cy: lerp(300, 289, p) };
                };
                const at = tt => {
                    const a = rc(rectAt(Math.min(tt, T.glideB)));
                    const c = pan(tt);
                    return { x: a.x - c.cx * K, y: a.y - c.cy * K };
                };
                const p = at(t);
                const q1 = at(t + 0.02);
                const q0 = at(t - 0.02);
                const v = Math.hypot(q1.x - q0.x, q1.y - q0.y) / 0.04;
                // Slow drift on whole pixels (no edge pulse); fast moves sub-pixel.
                const tx = v < 6 ? Math.round(p.x) : p.x;
                const ty = v < 6 ? Math.round(p.y) : p.y;
                win.mapAt(tx, ty, true);
                // The cast leaves first, so only scenery crosses into paint.
                const castA = 1 - ease.inOutSine(clamp((t - T.glideA) / 0.37));
                this.castS1.style.opacity = this.shadowsS1.style.opacity = String(castA);
                this.castS1.style.display = this.shadowsS1.style.display = castA > 0 ? '' : 'none';
                this.walkers.cast.style.display = this.walkers.shadows.style.display = 'none';
                this.poseS1(t);
                // From the hang: the window edge softens to the print's own
                // feather, and the map gives way from the centre out.
                if (t > T.glideA) {
                    const f = 80 * ease.inOutSine(clamp((t - T.glideA) / 0.37));
                    const c = rc(rect);
                    const F = 700;
                    // outCubic: the centre clears in ~0.2 s, the wide feather
                    // carries the soft edge outwards. The map clears over the
                    // band's outer 54 %, so wherever the paint is past ~0.35
                    // the map is below 0.35 — a paper-coloured wet edge
                    // instead of a double exposure.
                    const r = 1700 * ease.outCubic(dev);
                    setMask(win.mapLayer, [radialMask(c.x, c.y, 0, r - 0.54 * F, 1, r), ...featherMasks(rect, f)]);
                    setMask(this.printLayer, [radialMask(c.x, c.y, 1, r - F, 0, r)]);
                } else {
                    setMask(win.mapLayer, []);
                }
            } else if (t >= T.duskB) {
                setMask(win.mapLayer, []);
                const tt = t - T.nameB;
                const m = registeredMap(tt);
                const on = t > T.liftA;
                win.mapAt(m.tx, m.ty, on);
                this.castS1.style.display = this.shadowsS1.style.display = 'none';
                this.walkers.cast.style.display = this.walkers.shadows.style.display = on ? '' : 'none';
                // Nameplates only once the town is lit (ink below ~0.3).
                const plates = ease.inOutSine(clamp((t - T.platesA) / 0.45)) * (1 - ease.inOutSine(clamp((t - 14.6) / 0.5)));
                if (on) poseWalkers(this.walkers, tt, plates);
            } else {
                win.mapAt(0, 0, false);
            }

            // Painting: printed on the page, drifting inside the window, still from 7.82.
            const po = t <= T.glideA ? 0 : 1;
            if (po > 0 && t < T.duskInk + 0.05) {
                const dr = lerp(-12, 12, ease.inOutSine(clamp((t - 3.92) / (7.82 - 3.92))));
                tf(this.print, { x: anchor.x - 600 - dr, y: anchor.y - 337.5 });
                this.printLayer.style.visibility = 'visible';
                if (t >= T.developB) setMask(this.printLayer, []);
            } else {
                this.printLayer.style.visibility = 'hidden';
            }
            this.winPaper.style.visibility = t > T.glideA && t < T.duskInk + 0.05 ? 'visible' : 'hidden';

            // ------------------------------------------------ dusk and its lift
            // One even 0.94 s inOutSine dissolve to ink (8.11–9.05) over the
            // whole window. While the ink is light its outer edge is
            // feathered (60 px, gone by 9.45), so the growing window never
            // shows as a grey box on the page. Lifts with the contraction
            // (11.97–12.94), after the type has gone on pure ink.
            const dk = ease.inOutSine(clamp((t - T.duskA) / (T.duskInk - T.duskA)));
            const lift = ease.inOutSine(clamp((t - T.liftA) / (T.liftB - T.liftA)));
            const inkA = dk * (1 - lift);
            this.ink.style.opacity = String(inkA);
            this.ink.style.visibility = inkA > 0 ? 'visible' : 'hidden';
            const feather = t < T.duskB ? 60 * (1 - ease.inOutSine(clamp((t - 8.6) / (9.45 - 8.6)))) : 0;
            setMask(this.ink, inkA > 0 ? featherMasks(rect, feather) : []);

            // ------------------------------------------------ S2 type
            const s2on = t > 4.3 && t < T.typeOut + 0.02;
            this.s2.style.visibility = s2on ? 'visible' : 'hidden';
            if (s2on) {
                // Gone before the growing window's edge reaches the type (x 1392).
                const out = 1 - ease.inOutSine(clamp((t - T.duskA) / (T.typeOut - T.duskA)));
                this.s2.style.opacity = String(out);
                this.rule.style.transform = `scaleX(${ease.outCubic(clamp((t - 4.41) / 0.6))})`;
                this.lines.forEach((L, i) => {
                    const p = ease.outCubic(clamp((t - (4.9 + i * 0.16)) / 0.9));
                    L.inner.style.transform = `translateY(${((1 - p) * 140).toFixed(2)}px)`;
                });
            }

            // ------------------------------------------------ S3: 104 + dungeons
            this.drawGlyphs(t);

            // ------------------------------------------------ S4 → S5: the paper closes in, then the poster
            this.drawCloser(t);
            const done = t >= T.nameB;
            this.plate.style.visibility = done ? 'visible' : 'hidden';
            this.plateLine.style.visibility = done ? 'visible' : 'hidden';
            this.drawPoster(t - T.nameB);
        },

        poseS1(t) {
            const k = K;
            const walkPos = (w, tt) => {
                const p = clamp((tt - w.t0) / (w.t1 - w.t0));
                // Constant pace, easing only over the last 30 %.
                const e = p < 0.7 ? p / 0.85 : 0.7 / 0.85 + (1 - 0.7 / 0.85) * ease.outSine((p - 0.7) / 0.3);
                return lerp(w.from, w.to, e);
            };
            const walker = (spr, w, dirWalk, sh) => {
                const x = walkPos(w, t);
                const moving = t < w.t1 - 0.02;
                const dist = Math.abs(x - w.from) * k;
                const sx = Math.round(x * k);
                const sy = w.y * k;
                placeShadow(sh, sx, sy + 2);
                if (moving) {
                    spr.set('Walk', dirWalk, walkTime(spr.anim('Walk'), dist, k, 24), sx, feetY(spr, 'Walk', sy));
                } else {
                    spr.set('Idle', dirWalk, t - w.t1, sx, feetY(spr, 'Idle', sy));
                }
            };
            walker(this.squirtle, S1.squirtle, DIR.E, this.sh.squirtle);
            walker(this.pikachu, S1.pikachu, DIR.W, this.sh.pikachu);
            // Townsfolk at their stations.
            this.chimecho.set('Idle', DIR.S, t + 0.3, 388 * k, feetY(this.chimecho, 'Idle', 264 * k));
            this.persian.set('Idle', DIR.S, t, 653 * k, feetY(this.persian, 'Idle', 259 * k));
            placeShadow(this.sh.persian, 653 * k, 259 * k + 2);
            // Pelipper: in from behind the window's left edge, easing out, a
            // gentle bob, flying well above its shadow (altitude reads).
            const fp = ease.outSine(clamp((t - 1.48) / (4.41 - 1.48)));
            const pxMap = lerp(368, 508, fp);
            const pyMap = 222 + Math.sin(((t - 1.48) * 2 * Math.PI) / 0.98) * 2;
            const show = t > 1.4;
            this.pelipper.box.style.visibility = show ? 'visible' : 'hidden';
            this.sh.pelipper.style.visibility = show ? 'visible' : 'hidden';
            if (show) {
                this.pelipper.set('Walk', DIR.E, t, Math.round(pxMap * k), feetY(this.pelipper, 'Walk', Math.round(pyMap * k)));
                placeShadow(this.sh.pelipper, Math.round(pxMap * k), Math.round(236 * k + 64));
            }
        },

        drawGlyphs(t) {
            const ctx = this.gctx;
            ctx.clearRect(0, 0, W, H);
            // The type leaves on pure ink (11.49–11.97), before the ink lifts.
            const groupOut = 1 - ease.inOutSine(clamp((t - T.exitA) / (T.liftA - T.exitA)));
            if (t < 9.0 || groupOut <= 0) {
                this.g.style.visibility = 'hidden';
                return;
            }
            this.g.style.visibility = 'visible';
            ctx.save();
            ctx.font = '800 640px Display';
            ctx.fontStretch = 'condensed';
            ctx.letterSpacing = '0px';
            ctx.textBaseline = 'alphabetic';
            ctx.imageSmoothingEnabled = true;
            this.glyphs.forEach((gl, i) => {
                // Each glyph arrives whole: a fade with a 28 px rise, staggered,
                // from the 9.08 beat — after the print has fully dissolved.
                const p = ease.outCubic(clamp((t - (9.08 + i * 0.12)) / 0.9));
                const a = p * groupOut;
                if (a <= 0) return;
                const lift = Math.round((1 - p) * 28);
                ctx.save();
                ctx.globalAlpha = a;
                ctx.translate(0, lift);
                // Keyline: a paper stroke behind the fill (6 px outside the glyph).
                ctx.lineJoin = 'round';
                ctx.lineWidth = 12;
                ctx.strokeStyle = PAPER;
                ctx.strokeText(gl.ch, gl.x, 700);
                // The room, drifting behind the numeral at 12 px/s.
                const dir = i === 1 ? 1 : -1;
                const dy = (t - 10.4) * 12 * dir;
                const room = this.rooms[i];
                const ox = (gl.inkL + gl.inkR) / 2 - room.width / 2;
                const oy = (gl.top + 700) / 2 - room.height / 2 + dy - lift;
                const pat = this.roomPat[i];
                pat.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
                ctx.fillStyle = pat;
                ctx.fillText(gl.ch, gl.x, 700);
                ctx.restore();
            });
            // "dungeons": fades in rising 10 px, leaves with the numerals.
            const cin = ease.outCubic(clamp((t - 9.56) / 0.7));
            const ca = cin * groupOut;
            if (ca > 0) {
                ctx.font = '300 52px Display';
                ctx.fontStretch = 'normal';
                const track = 52 * 0.36;
                const w = trackedWidth(ctx, 'DUNGEONS', track);
                ctx.letterSpacing = `${track}px`;
                ctx.globalAlpha = ca;
                ctx.fillStyle = PAPER;
                ctx.fillText('DUNGEONS', Math.round(960 - w / 2), Math.round(812 + (1 - cin) * 10));
            }
            ctx.restore();
        },

        /**
         * THE PAPER CLOSES (14.39–15.84): the page itself, opaque, with the
         * letters dilated by r cut out of it. The window holds still at
         * WIN4, and r starts at CLOSE_R0, where the dilated letters already
         * contain the whole window — so the picture is one shape,
         * WIN4 ∩ dilate(letters, r), from the first frame of the close to
         * the last, and nothing else moves. r eases in log space
         * (u = ln(r+1) falls as p^1.3): ≈60 px by 15.05, ≈20 px by 15.26,
         * ≈4 px by 15.55, 0 on the chord — the counters and letter gaps
         * open over the last ~0.8 s instead of the last few frames.
         * The cut's shadow and its ink edge are drawn on the same shape
         * (clipped to the window), and fade in as the cut nears the letters,
         * so the outline always sits on the picture's edge.
         */
        drawCloser(t) {
            const on = t > T.closeA && t < T.nameB;
            this.closer.style.visibility = on ? 'visible' : 'hidden';
            if (!on) return;
            const r = closeRadius(t);
            const G = fitLetters();
            const ctx = this.cctx;
            ctx.save();
            ctx.globalCompositeOperation = 'copy';
            ctx.drawImage(paperCanvas(), 0, 0);
            ctx.globalCompositeOperation = 'destination-out';
            letterShape(ctx, G, r);
            ctx.restore();
            const sa = clamp(1 - r / 120);
            const ka = clamp(1 - r / 48);
            if (sa <= 0 && ka <= 0) return;
            ctx.save();
            ctx.beginPath();
            ctx.rect(WIN4.x0, WIN4.y0, WIN4.x1 - WIN4.x0, WIN4.y1 - WIN4.y0);
            ctx.clip();
            // The cut's shadow on the town, as on the plate.
            if (sa > 0) {
                ctx.globalAlpha = sa;
                ctx.drawImage(holeShadow(G, W, H, 0, 0, r), 0, 0);
            }
            // The ink edge: dilate(r + 4.5) minus dilate(r).
            if (ka > 0) {
                if (!this.edge) {
                    this.edge = document.createElement('canvas');
                    this.edge.width = W;
                    this.edge.height = H;
                }
                const e = this.edge.getContext('2d');
                e.clearRect(0, 0, W, H);
                if (r < 0.75) {
                    e.drawImage(plateCanvas().line, 0, 0);
                } else {
                    letterShape(e, G, r + 4.5, 0, 0, INK);
                    e.globalCompositeOperation = 'destination-out';
                    letterShape(e, G, r);
                    e.globalCompositeOperation = 'source-over';
                }
                ctx.globalAlpha = ka;
                ctx.drawImage(this.edge, 0, 0);
            }
            ctx.restore();
        },

        drawPoster(tt) {
            const ctx = this.octx;
            ctx.clearRect(0, 0, W, H);
            const g = glintScale(tt);
            if (tt < -0.3) {
                this.over.style.visibility = 'hidden';
                return;
            }
            this.over.style.visibility = 'visible';
            drawPosterLayer(ctx, tt, g);
        },
    };

    return {
        scenes: [scene],
        impacts: [],
        vignette: false,
        preload: [MAP_URL(M), PAINT_URL(M), ...ROOMS.map(r => M.tilesets[r.tileset]?.url).filter(Boolean)],
    };
}

/**
 * ONLINE, the rules and the glint at drift time `tt` (0 = the final chord).
 * Shared by the film and the title screen, so they cannot disagree.
 */
function drawPosterLayer(ctx, tt, g, dx = 0, dy = 0) {
    const ext = drawOnline(ctx, i => clamp((tt - i * 0.03) / 0.5), dx, dy);
    drawRules(ctx, ext, clamp((tt - 0.06) / 0.55), dx, dy);
    const gp = glintPos();
    const breathe = tt > 0.66 ? 0.925 + 0.075 * Math.cos((2 * Math.PI * (tt - 0.66)) / 3.9) : 1;
    drawGlint(ctx, gp.x + dx, gp.y + dy, g, breathe);
}

// ---------------------------------------------------------------- the title screen

/**
 * Pelipper flies over the town INSIDE the letters, at map altitude, on drift
 * time: first at tt 6.0 (title +2.8 s), then every 16 s; 10 s from map x 540
 * (behind the paper left of the P) to 940 (right of the D), so it is only
 * ever seen through P-M-D. Map px, in the same wrap as the walkers, with its
 * shadow on the road ~26 map px below. A pure function, so the Phaser scene
 * reproduces it with one tween inside the masked map container.
 */
const FLY = { first: 6.0, every: 16, dur: 10, x0: 540, x1: 940, y: 280, shadowY: 306 };
function flyAt(tt) {
    if (tt < FLY.first) return null;
    const f = (tt - FLY.first) % FLY.every;
    if (f > FLY.dur) return null;
    const bob = Math.sin((2 * Math.PI * f) / 2.4); // ±1, a slow sine bob
    return { f, x: Math.round((FLY.x0 + (f / FLY.dur) * (FLY.x1 - FLY.x0)) * K), y: Math.round((FLY.y + 2 * bob) * K), bob };
}

export function title(M) {
    const scene = {
        id: 'editorial-title',
        at: 0,
        dur: 12,
        async build(root) {
            root.style.background = PAPER;
            placeCanvas(root, copyCanvas(paperCanvas()));
            const win = (this.win = new Window(root));
            await win.build(M);
            win.rect(LETTER_BOX_PAD);
            this.walkers = await buildWalkers(win.sprites, M);
            // Pelipper over the town, inside the letters: its shadow on the
            // map with the walkers' shadows, the bird above everyone.
            this.flyShadow = pixelShadow(this.walkers.shadows, 16, 0.22);
            this.pelipper = new Sprite(this.walkers.cast, M.sprites.Pelipper, { scale: K, crisp: K });
            await this.pelipper.ready();
            this.pelipper.box.style.zIndex = '9000';
            this.plate = placeCanvas(root, copyCanvas(plateCanvas().body));
            this.plateLine = placeCanvas(root, copyCanvas(plateCanvas().line));
            this.over = document.createElement('canvas');
            this.over.width = W;
            this.over.height = H;
            placeCanvas(root, this.over, 'smooth');
            this.octx = this.over.getContext('2d');
        },
        update(t) {
            const tt = t + TITLE_PHASE;
            const m = registeredMap(tt);
            this.win.mapAt(m.tx, m.ty, true);
            poseWalkers(this.walkers, tt);
            const fly = flyAt(tt);
            this.pelipper.box.style.visibility = this.flyShadow.style.visibility = fly ? 'visible' : 'hidden';
            if (fly) {
                this.pelipper.set('Walk', DIR.E, fly.f, fly.x, feetY(this.pelipper, 'Walk', fly.y));
                // Lower in the bob (larger y) → a stronger shadow.
                placeShadow(this.flyShadow, fly.x, FLY.shadowY * K, 0.85 + 0.15 * fly.bob);
            }
            const ctx = this.octx;
            ctx.clearRect(0, 0, W, H);
            drawPosterLayer(ctx, tt, glintScale(tt));
            drawTitleText(ctx, t);
        },
    };
    return { scenes: [scene], impacts: [], vignette: false, preload: [MAP_URL(M)] };
}

/** Prompt, footer and byline — title screen only (live i18n text in the game). */
function drawTitleText(ctx, t) {
    const fade = ease.inOutSine(clamp(t / 0.8));
    const breathe = t < 0.8 ? 1 : 0.675 + 0.325 * Math.cos((2 * Math.PI * (t - 0.8)) / 3.2);
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.font = '48px Pixel';
    ctx.letterSpacing = '0px';
    ctx.fillStyle = INK;
    ctx.globalAlpha = fade * breathe;
    const pw = ctx.measureText('Press Enter').width;
    ctx.fillText('Press Enter', Math.round(960 - pw / 2), 776);
    ctx.font = '400 19px Display';
    ctx.globalAlpha = fade * 0.62;
    const foot = 'Fan project · Pokémon © Nintendo / Creatures / GAME FREAK';
    const fw = ctx.measureText(foot).width;
    ctx.fillText(foot, Math.round(960 - fw / 2), 1046);
    ctx.font = '500 19px Display';
    const by = 'by brotherbill';
    const bw = ctx.measureText(by).width;
    ctx.fillText(by, Math.round(1824 - bw), 1046);
    ctx.restore();
}

// ---------------------------------------------------------------- the wordmark

/**
 * The logo, settled: P-M-D with the town inside (keyline + cut shadow),
 * ONLINE between its rules, the glint — transparent everywhere else.
 * Centred in the 1400×760 page: screen (260, 68) is page (0, 0).
 */
export async function wordmark(stage, M) {
    const DX = -260;
    const DY = -68;
    const G = fitLetters();
    const c = document.createElement('canvas');
    c.width = 1400;
    c.height = 760;
    placeCanvas(stage, c, 'smooth');
    const ctx = c.getContext('2d');
    const map = await crispCanvas(MAP_URL(M), K);
    const m = registeredMap(TITLE_PHASE);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(map, m.tx + DX, m.ty + DY);
    ctx.globalCompositeOperation = 'destination-in';
    const [lx, ly] = lettersPath(ctx, G, DX, DY);
    ctx.fillText('PMD', lx, ly);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(holeShadow(G, 1400, 760, DX, DY), 0, 0);
    keyline(ctx, G, DX, DY);
    // A paper label behind ONLINE and its rules, so the ink word survives a
    // dark placement (social card, store art). On the title's own paper it
    // is the same colour as the page and disappears.
    ctx.save();
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.roundRect(LETTER_BOX.x0 - 12 + DX, RULE_Y - 46 + DY, LETTER_BOX.x1 - LETTER_BOX.x0 + 24, 82, 10);
    ctx.fill();
    ctx.restore();
    drawPosterLayer(ctx, 99, 1, DX, DY);
}
