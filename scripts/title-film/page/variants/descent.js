/**
 * Round 2 — "The Descent": one party, down the stairs, into the light.
 *
 * One unbroken top-down camera that only ever TRANSLATES (no zoom, no
 * rotation, no shake), over the game's own pixel art at an integer ×4.
 * Charmander and Pikachu walk east out of Pokémon Square, through the tree
 * line into Tiny Woods, and stop on the stairs. The floor fades out from
 * under them until only the tail flame is lit, and comes back as Magma
 * Cavern. They walk north between lava channels to Groudon, who is lit by
 * his lava, not slammed in, and roars. The two turn to each other, then to
 * you; daylight soaks down the frame, Groudon melts into the light, the rock
 * becomes a sunlit Tiny Woods clearing and the empty tile between them
 * becomes the stairs. That clearing is the title screen: the threshold — a
 * pool of sunlight under the canopy, the stairs at its brightest point.
 *
 *   intro(M)   the 19.0 s film            (cut v-descent)
 *   title(M)   the title screen idling    (cut v-descent-title)
 *   wordmark() the settled logo           (render.mjs intro --logo descent)
 *
 * Everything in update() is a pure function of time. The camera is a
 * critically damped spring follow, integrated ONCE at build time into a
 * table (fixed step), so it is still a pure function of t.
 */

import { Sprite, DIR, clamp, crispCanvas, ease, el, image, lerp, noise, rng, tf, turnDir, walkTime } from '../engine.js';
import { W, H, renderFloor } from '../kit.js';

// ================================================================ constants

/** Every pixel-art layer is drawn at this integer scale. */
const K = 4;
const TILE = 24 * K; // 96

/** Grading tokens. */
const C = {
    ink: '#140F2A',
    deep: '#06040C',
    umber: [42, 26, 20], // #2A1A14
    cream: '#FFF5DE',
    amber: '#F6A43A',
    vermilion: '#D9532A',
    rust: '#7A2614',
};

/**
 * Tiny Woods' native greens are a saturated lime (hue ≈ 75°) next to the
 * square's soft pastel grass (hue ≈ 90°, half the saturation). Both Tiny
 * Woods floors (F1 and the title clearing) are baked through this grade so
 * the dungeon reads as the same world as the town. It touches GREENS ONLY —
 * a CSS hue-rotate/saturate turned the sand olive. Applied once to the native
 * floor before the ×4 upscale (the exported title-floor.png carries it).
 */
const TW_GRADE = { hueShift: 14, sat: 0.5, light: 1.08, sand: { to: 43, sat: 0.92, light: 1.1 } };
/**
 * Also grades the SAND (hue ≈ 52°, a lemon yellow next to the square's cream
 * road) toward a warm sunlit gold (#E8C878 territory), so the clearing reads
 * as sun on sand rather than mustard under the title's light pool.
 */
function gradeGreens(canvas, { hueShift, sat, light, sand }) {
    const x = canvas.getContext('2d');
    const img = x.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255;
        const g = d[i + 1] / 255;
        const b = d[i + 2] / 255;
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const l = (mx + mn) / 2;
        const c = mx - mn;
        if (c < 0.05) continue;
        let h = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
        h = (h * 60 + 360) % 360;
        const sv = c / (1 - Math.abs(2 * l - 1));
        const w = smooth(clamp((h - 60) / 12)) * smooth(clamp((160 - h) / 20)) * smooth(clamp((sv - 0.2) / 0.15));
        const ws = sand ? smooth(clamp((h - 36) / 6)) * smooth(clamp((62 - h) / 4)) * smooth(clamp((sv - 0.3) / 0.15)) : 0;
        if (w <= 0 && ws <= 0) continue;
        const H2 = ws > 0 ? h + (sand.to - h) * ws : (h + hueShift * w) % 360;
        const S2 = ws > 0 ? sv * lerp(1, sand.sat, ws) : sv * lerp(1, sat, w);
        const L2 = clamp(ws > 0 ? l * lerp(1, sand.light, ws) : l * lerp(1, light, w));
        const C2 = (1 - Math.abs(2 * L2 - 1)) * S2;
        const X2 = C2 * (1 - Math.abs(((H2 / 60) % 2) - 1));
        const m = L2 - C2 / 2;
        const [r2, g2, b2] = H2 < 60 ? [C2, X2, 0] : H2 < 120 ? [X2, C2, 0] : H2 < 180 ? [0, C2, X2] : H2 < 240 ? [0, X2, C2] : H2 < 300 ? [X2, 0, C2] : [C2, 0, X2];
        d[i] = Math.round((r2 + m) * 255);
        d[i + 1] = Math.round((g2 + m) * 255);
        d[i + 2] = Math.round((b2 + m) * 255);
    }
    x.putImageData(img, 0, 0);
}

/**
 * The title screen's light: a pool of sun on the clearing, everything outside
 * it shaded warm. An OPAQUE multiply layer whose colour is
 * lerp(white, #2A1A14, alpha) — so the Phaser title draws exactly this as one
 * generated texture with BlendModes.MULTIPLY. Ellipse centre/radii in design px;
 * stops are [u (0 centre … 1 rim), alpha]; past the rim it holds the last stop.
 */
export const TITLE_LIGHT = {
    centre: [960, 560],
    radii: [960, 600],
    tint: [96, 58, 30], // a warm sienna shade, never a grey/umber (that turned the sand olive)
    stops: [[0, 0], [0.38, 0], [0.5, 0.05], [0.6, 0.13], [0.7, 0.23], [0.8, 0.33], [0.9, 0.42], [1, 0.5]],
};

/** Title composition (1920×1080 design space) — identical in film and title scene. */
export const TITLE = {
    floorOrigin: [-48, -84], // title-floor.png top-left at ×4
    stairs: [960, 636],
    pikachu: [864, 636],
    charmander: [1056, 636],
    logo: [960, 268],
    prompt: 760,
    footer: 1040,
};

// ---------------------------------------------------------------- grids
// 0 wall · 1 floor · 2 secondary (water / lava). Out of bounds is wall.

function grid(cols, rows) {
    return Array.from({ length: rows }, () => new Array(cols).fill(0));
}
function fill(g, c0, c1, r0, r1, v) {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (g[r] && c >= 0 && c < g[0].length) g[r][c] = v;
}

/** Tiny Woods F1, world origin (3584, 260): the entry corridor, the room, a pool, the stairs at (4,7). */
const F1_ORIGIN = [3584, 260];
const F1_STAIRS = [4, 7];
function f1Grid() {
    const g = grid(17, 16);
    fill(g, 0, 2, 10, 10, 1); // corridor from the square's road
    fill(g, 3, 12, 4, 12, 1); // the room
    for (const [c, r] of [[3, 4], [12, 4], [3, 12], [12, 12]]) g[r][c] = 0;
    fill(g, 9, 11, 5, 6, 2); // a little pool
    return g;
}
/** Things lying on F1's floor (baked into the floor canvas): the game's own item icons and a stump. */
const F1_PROPS = [
    { item: 'Apple_Red', c: 7, r: 10 },
    { item: 'Money_Yellow', c: 10, r: 9 },
    { item: 'Seed_Brown', c: 6, r: 5 },
    { obj: 'Trunk_Large.None', c: 11, r: 11 },
];

/** Magma Cavern F2: arrival chamber, corridor, the boss room flanked by lava. */
const F2_ORIGIN = [3008, -604]; // F2 (10,16) sits exactly on F1's stairs
// Symmetric about col 11 — the empty tile between the partners, Groudon's
// column and the camera's axis (screen x 960) — so the lava light is too.
function f2Grid() {
    const g = grid(24, 24);
    fill(g, 7, 15, 14, 20, 1); // arrival chamber
    for (const [c, r] of [[7, 20], [15, 20], [7, 14], [15, 14]]) g[r][c] = 0;
    fill(g, 8, 14, 12, 13, 1); // corridor
    fill(g, 6, 16, 7, 12, 1); // boss room
    fill(g, 4, 18, 5, 6, 2); // the pool behind Groudon
    fill(g, 4, 5, 6, 21, 2); // channels
    fill(g, 17, 18, 6, 21, 2);
    return g;
}
const LAVA = { channels: [4.5, 17.5], chRows: [6, 22], pool: { c0: 4, c1: 19, r0: 5, r1: 7 } };

/** The title floor: a sunlit Tiny Woods clearing, 21×13, the stairs at (10,7). */
const T_STAIRS = [10, 7];
function tGrid() {
    const g = grid(21, 13);
    fill(g, 2, 18, 1, 10, 1); // the clearing
    for (const [c, r] of [[2, 1], [18, 1], [2, 10], [18, 10]]) g[r][c] = 0;
    fill(g, 10, 10, 0, 0, 1); // corridor N, behind the logo
    fill(g, 9, 11, 11, 12, 1); // corridor S, down into the shade
    return g;
}
/** Things lying in the clearing's lower thirds (x 760–1160 stays clear for the prompt). */
const T_PROPS = [
    { obj: 'Trunk_Small.None', c: 4, r: 9 },
    { obj: 'Logs_Small.Flip', c: 3, r: 8 },
    { item: 'Apple_Red', c: 6, r: 9 },
    { item: 'Money_Yellow', c: 14, r: 9 },
    { item: 'Seed_Brown', c: 16, r: 8 },
];

/** A floor canvas at ×K, graded, with the stairs and props baked in (nearest-neighbour). */
async function floorCanvas(M, tileset, g, { stairs = null, props = [], grade = null } = {}) {
    const src = await renderFloor(M, tileset, { grid: g });
    // renderFloor caches its canvas: grade a copy, never the cached one.
    const base = document.createElement('canvas');
    base.width = src.width;
    base.height = src.height;
    base.getContext('2d').drawImage(src, 0, 0);
    if (grade) gradeGreens(base, grade);
    const c = document.createElement('canvas');
    c.width = base.width * K;
    c.height = base.height * K;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(base, 0, 0, c.width, c.height);
    for (const p of props) {
        const url = p.item ? `/cache/cdn/item/${p.item}.None.png` : M.objects[p.obj].url;
        const im = await image(url);
        const w = im.naturalWidth * K;
        const h = im.naturalHeight * K;
        // Centred on the tile, standing on its lower edge for tall objects.
        x.drawImage(im, p.c * TILE + (TILE - w) / 2, p.r * TILE + Math.min(TILE - h, (TILE - h) / 2), w, h);
    }
    if (stairs) {
        const st = await image(M.objects['Stairs_Down.None'].url);
        x.drawImage(st, stairs[0] * TILE, stairs[1] * TILE, TILE, TILE);
    }
    c.className = 'smooth';
    c.native = base;
    return c;
}

/**
 * The square's map, prepared for the tree line (in native px, then ×K):
 *  - the town trees and the sign that sat on the join are painted out with the
 *    map's plain base grass (a tiled cell repeated its motif as a visible grid), so the planted tree line never doubles a canopy or
 *    cuts a sign in half;
 *  - the road's last ~50 map px are tinted toward Tiny Woods' graded sand, so
 *    the road becomes the corridor in colour before the (narrow) feather.
 */
const MAP_ERASE = [
    [862, 127, 944, 214], // the round tree NE of the road (+ shadow)
    [896, 258, 924, 294], // the sign by the road
    [862, 354, 944, 446], // the round tree SE of the road (+ shadow)
];
const MAP_GRASS = 'rgb(176,240,120)'; // the map's base grass (its single most common colour)
const ROAD = { y0: 294, y1: 336, x0: 882, x1: 934 };
async function squareCanvas(M, sandRgb) {
    const im = await image(M.maps['feature/hub-world/5327.png']);
    const n = document.createElement('canvas');
    n.width = im.naturalWidth;
    n.height = im.naturalHeight;
    const x = n.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(im, 0, 0);
    x.fillStyle = MAP_GRASS;
    for (const [x0, y0, x1, y1] of MAP_ERASE) x.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Road → sand: every non-green pixel of the road band, weighted along x.
    const img = x.getImageData(ROAD.x0, ROAD.y0, n.width - ROAD.x0, ROAD.y1 - ROAD.y0);
    const d = img.data;
    const ratio = [sandRgb[0] / 248, sandRgb[1] / 248, sandRgb[2] / 192];
    for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
        const o = (j * img.width + i) * 4;
        const [r, g, b] = [d[o], d[o + 1], d[o + 2]];
        if (g > r + 24 && g > b + 24) continue; // grass
        const w = smoother(clamp(i / (ROAD.x1 - ROAD.x0)));
        d[o] = Math.round(r * lerp(1, ratio[0], w));
        d[o + 1] = Math.round(g * lerp(1, ratio[1], w));
        d[o + 2] = Math.round(b * lerp(1, ratio[2], w));
    }
    x.putImageData(img, ROAD.x0, ROAD.y0);
    const c = document.createElement('canvas');
    c.width = n.width * K;
    c.height = n.height * K;
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = false;
    cx.drawImage(n, 0, 0, c.width, c.height);
    c.className = 'smooth';
    return c;
}

/** The modal colour of a native-px rect (the floor's plain sand, without its pebbles). */
function modeColour(canvas, x0, y0, w, h) {
    const d = canvas.getContext('2d').getImageData(x0, y0, w, h).data;
    const m = new Map();
    for (let i = 0; i < d.length; i += 4) {
        const k = `${d[i]},${d[i + 1]},${d[i + 2]}`;
        m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
}

/** One object/item sprite pre-upscaled ×K, as a positioned canvas. */
async function propCanvas(url, parent, x, y) {
    const im = await image(url);
    const c = el('canvas', 'abs smooth', parent, { left: `${x}px`, top: `${y}px` });
    c.width = im.naturalWidth * K;
    c.height = im.naturalHeight * K;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(im, 0, 0, c.width, c.height);
    return c;
}

// ---------------------------------------------------------------- small maths

const smooth = p => p * p * (3 - 2 * p);
const smoother = p => p * p * p * (p * (p * 6 - 15) + 10);
/** ∫₀ᵘ smootherstep. */
const smootherInt = u => u ** 6 - 3 * u ** 5 + 2.5 * u ** 4;
const pr = (t, a, b) => clamp((t - a) / (b - a));

/**
 * A speed profile → arc length s(t): rest until `a0`, smootherstep up to `v`
 * over `ta`, constant, then smootherstep down to rest over `td` ending at `d1`.
 * `ta = 0` means already moving at t = -∞.
 */
function profile({ a0 = -1e9, ta = 0, d0, td, v }) {
    const sa = (v * ta) / 2;
    return t => {
        if (ta > 0 && t < a0) return 0;
        if (ta > 0 && t < a0 + ta) return v * ta * smootherInt((t - a0) / ta);
        const start = ta > 0 ? a0 + ta : 0;
        const base = ta > 0 ? sa : 0;
        if (t < d0) return base + v * (t - start);
        const u = clamp((t - d0) / td);
        return base + v * (d0 - start) + v * td * (u - smootherInt(u));
    };
}

/** A polyline with arc-length lookup; returns {x, y, dir} at arc length s. */
function polyline(pts) {
    const seg = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        const len = Math.hypot(x1 - x0, y1 - y0);
        seg.push({ x0, y0, x1, y1, len, s0: total, dir: dirOf(x1 - x0, y1 - y0) });
        total += len;
    }
    const at = s => {
        const S = clamp(s, 0, total);
        let g = seg[seg.length - 1];
        for (const q of seg) if (S <= q.s0 + q.len) { g = q; break; }
        const p = g.len ? (S - g.s0) / g.len : 0;
        return { x: lerp(g.x0, g.x1, p), y: lerp(g.y0, g.y1, p), dir: g.dir };
    };
    return { at, total };
}

function dirOf(dx, dy) {
    const a = Math.atan2(dy, dx); // screen: +y is south
    const oct = Math.round(a / (Math.PI / 4));
    return { 0: DIR.E, 1: DIR.SE, 2: DIR.S, 3: DIR.SW, 4: DIR.W, '-4': DIR.W, '-1': DIR.NE, '-2': DIR.N, '-3': DIR.NW }[oct];
}

/** 2-D value noise in [0, 1]. */
function vnoise(x, y, seed = 0) {
    const h = (i, j) => {
        const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
        return s - Math.floor(s);
    };
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
}

/** A soft radial falloff as many gradient stops (no Mach rings at the stops). */
function softStops(g, rgb, a0, inner = 0.15, n = 18) {
    for (let i = 0; i <= n; i++) {
        const u = i / n;
        const a = a0 * (1 - smoother(clamp((u - inner) / (1 - inner))));
        g.addColorStop(u, `rgba(${rgb},${a.toFixed(4)})`);
    }
}

/** A static, seeded dither tile: warm-white specks of alpha 0..3/255 (masks 8-bit banding in the dark; black specks on near-black do nothing). */
function ditherTile() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const x = c.getContext('2d');
    const img = x.createImageData(256, 256);
    const r = rng(4242);
    for (let i = 0; i < 256 * 256; i++) {
        img.data[i * 4] = 255;
        img.data[i * 4 + 1] = 244;
        img.data[i * 4 + 2] = 230;
        img.data[i * 4 + 3] = Math.floor(r() * 4);
    }
    x.putImageData(img, 0, 0);
    return c;
}

// ================================================================ the party
// The same two sprites, shadows and flame from the first frame to the title.

const SHADOW_W = { Charmander: 40, Pikachu: 42 };

/**
 * Pikachu's Idle is a standing frame (40 ticks) and a quick little bounce
 * (frames 1–5, 13 ticks): looped as is he bounces every 0.88 s, which is
 * busy for a calm title. Here the stand is held to 221 ticks, so the loop is
 * 3.9 s (eight beats at 123 bpm) with ONE bounce at its end. The Phaser
 * title should play the same durations.
 */
export const PIKACHU_IDLE_DURATIONS = [221, 2, 3, 3, 3, 2];
const PK_BOUNCE_AT = 221 / 60; // 3.683 s into the loop
function calmPikachu(M) {
    const src = M.sprites.Pikachu;
    const calm = { ...src.anims.Idle, durations: PIKACHU_IDLE_DURATIONS };
    return { ...src, anims: { ...src.anims, Idle: calm } };
}

class Party {
    async build(root, M) {
        this.shadowCv = el('canvas', 'layer', root);
        this.shadowCv.width = W;
        this.shadowCv.height = H;
        this.sctx = this.shadowCv.getContext('2d');
        // The tail flame's light falls on the GROUND: it sits under the sprites,
        // so it never bleaches Charmander himself.
        this.flame = el('div', 'abs', root, {
            width: '220px', height: '220px', borderRadius: '50%', mixBlendMode: 'plus-lighter',
            background: 'radial-gradient(circle, rgba(255,180,90,1) 0%, rgba(255,150,60,0.45) 35%, rgba(255,120,40,0) 70%)',
        });
        const box = el('div', 'layer', root);
        this.ch = new Sprite(box, M.sprites.Charmander, { scale: K, crisp: K });
        this.pk = new Sprite(box, calmPikachu(M), { scale: K, crisp: K });
        await Promise.all([this.ch.ready(), this.pk.ready()]);
    }

    /** Where the tail flame burns for Charmander standing at (x, y) facing `dir`. */
    static tail(x, y, dir) {
        const off = {
            [DIR.S]: [-30, -64], [DIR.SE]: [-40, -58], [DIR.E]: [-40, -48], [DIR.NE]: [-34, -34],
            [DIR.N]: [-16, -28], [DIR.NW]: [34, -34], [DIR.W]: [40, -48], [DIR.SW]: [40, -58],
        }[dir] ?? [0, -40];
        return [x + off[0], y + off[1]];
    }

    /**
     * a, b: { anim, dir, t, x, y } for Charmander and Pikachu (screen px).
     * `ground`: shadow opacity (0 while the floor is gone); `flame`: glow alpha.
     */
    draw(a, b, { ground = 1, flame = 0.3, flameT = 0 } = {}) {
        const s = this.sctx;
        s.clearRect(0, 0, W, H);
        if (ground > 0.001) {
            s.save();
            s.globalAlpha = 0.28 * ground;
            s.fillStyle = '#1a0f08';
            for (const [p, w] of [[a, SHADOW_W.Charmander], [b, SHADOW_W.Pikachu]]) {
                s.beginPath();
                s.ellipse(p.x, p.y + 2, w, w * 0.34, 0, 0, Math.PI * 2);
                s.fill();
            }
            s.restore();
        }
        this.ch.set(a.anim, a.dir, a.t, a.x, a.y, { once: a.once });
        this.pk.set(b.anim, b.dir, b.t, b.x, b.y, { once: b.once });
        const [fx, fy] = Party.tail(a.x, a.y, a.dir);
        const fl = flame * (1 + 0.08 * noise(flameT * 3.1, 7) + 0.04 * noise(flameT * 9.7, 3));
        this.flame.style.opacity = String(clamp(fl, 0, 0.45));
        tf(this.flame, { x: fx - 110, y: fy - 110 });
        return [fx, fy];
    }
}

// ================================================================ the wordmark
//
// Cream letters standing on a short flight of stairs that descends under
// them — amber (daylight) → vermilion → rust (magma) → ink — over a pixel
// 'ONLINE' plank, the doorstep under the stairs.

const MARK = { size: 328, tread: 10, stroke: 17 };

function buildMark(parent) {
    const root = el('div', 'abs', parent, { width: '0', height: '0' });
    const box = el('div', 'abs', root, { left: '0', top: '0', transform: 'translate(-50%, -50%)', display: 'flex', flexDirection: 'column', alignItems: 'stretch' });
    const word = el('div', '', box, { position: 'relative', display: 'flex', justifyContent: 'center', filter: 'drop-shadow(0 16px 22px rgba(20,12,8,0.45))' });
    const letters = [];
    const face = { fontFamily: 'Display', fontSize: `${MARK.size}px`, lineHeight: '0.86', fontVariationSettings: "'wght' 800, 'wdth' 100", fontWeight: '800', fontStretch: '100%', whiteSpace: 'nowrap' };
    const layer = (parent2, ch, style) => el('div', '', parent2, { position: 'absolute', left: '0', top: '0', ...face, ...style }).appendChild(document.createTextNode(ch));
    for (const ch of 'PMD') {
        const L = el('div', '', word, { position: 'relative', margin: `0 ${-MARK.size * 0.004}px` });
        const sizer = el('div', '', L, { ...face, visibility: 'hidden', padding: `0 ${MARK.stroke / 2}px` });
        sizer.textContent = ch;
        const st = MARK.stroke;
        const T = MARK.tread;
        const pad = { left: `${st / 2}px` };
        const stack = [
            { color: C.ink, WebkitTextStroke: `${st}px ${C.ink}`, transform: `translateY(${T * 4}px)` },
            { color: C.rust, WebkitTextStroke: `${st}px ${C.rust}`, transform: `translateY(${T * 3}px)` },
            { color: C.vermilion, WebkitTextStroke: `${st}px ${C.vermilion}`, transform: `translateY(${T * 2}px)` },
            { color: C.amber, WebkitTextStroke: `${st}px ${C.amber}`, transform: `translateY(${T}px)` },
            { color: C.ink, WebkitTextStroke: `${st}px ${C.ink}` },
            { color: 'transparent', backgroundImage: 'linear-gradient(180deg, #FFFFFF 0%, #FFF5DE 55%, #F1DDB4 100%)', WebkitBackgroundClip: 'text', backgroundClip: 'text' },
        ];
        for (const s of stack) layer(L, ch, { ...pad, ...s });
        letters.push(L);
    }
    const cap = el('div', 'pixel', box, {
        position: 'relative', marginTop: `${MARK.tread * 4 + 14}px`, textAlign: 'center',
        background: C.ink, border: '4px solid rgba(255,245,222,0.92)', borderRadius: '12px',
        padding: '14px 0 14px 0.62em', color: C.cream, fontSize: '64px', lineHeight: '64px', letterSpacing: '0.62em',
        boxShadow: '0 10px 24px rgba(8,5,20,0.45)',
    });
    cap.textContent = 'ONLINE';
    return { root, letters, cap };
}

/** Pose the mark: `lt` relative to its entrance; `settled` skips the entrance. */
function poseMark(m, lt, settled = false) {
    m.letters.forEach((L, i) => {
        const p = settled ? 1 : ease.outCubic(pr(lt - i * 0.07, 0, 0.75));
        L.style.opacity = String(p);
        L.style.transform = `translateY(${(1 - p) * 28}px)`;
    });
    const q = settled ? 1 : ease.outQuart(pr(lt - 0.48, 0, 0.6));
    m.cap.style.opacity = String(q);
    m.cap.style.transform = `translateY(${(1 - q) * 18}px)`;
}

// ================================================================ the threshold (title screen)
//
// A sunlit gap in Tiny Woods: the clearing, the stairs at its brightest point,
// the canopy's real trees leaning in from the top corners. The layers the
// Phaser title scene draws, in its order (everything up to 7 is ONE ground
// pass here, so the film's daylight soak can mask it as a whole):
//   1 title-floor.png (graded; stairs, stump and items baked)   image
//   2 leaf shadows: small sharp clusters, multiply 0.10, 6 px/s,    tileSprite, MULTIPLY, with a
//     only under the canopy (outside the light pool)             BitmapMask from the pool texture
//   3 Pelipper's soft shadow crossing the clearing every 7.8 s   image + tween (one at a time)
//   4 corner trees' soft shadows (0.35)                          image, sways with them
//   5 corner trees: 3 Tree_Town ×4 per top corner                images, yoyo ≤3 px, 9.75 s inOutSine
//   6 the light pool (TITLE_LIGHT, warm sienna)                   image, MULTIPLY
//   7 sun warmth: rgba(255,214,150,0.18) soft-light               image, SCREEN at low alpha in Phaser
//   8 stairs ring glow (breathing)                               image, ADD
//   9 the party + their shadows + the tail-flame glow            sprites
//  10 motes                                                      a few particles
//  11 the wordmark                                               image
// Under prefers-reduced-motion the Phaser scene simply starts no tweens.

const DAPPLE = 512;
const SWAY = 9.75; // s, the corner trees' yoyo (twenty beats)
const PEL = { period: 7.8, cross: 7.0, from: [-260, 1010], to: [2180, 300] };

/**
 * Leaf shadows: clusters (40–120 px across) of many small, crisp leaf-sized
 * spots, so they read as foliage overhead rather than as stains on the sand.
 */
function dappleTile() {
    const c = document.createElement('canvas');
    c.width = DAPPLE;
    c.height = DAPPLE;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, DAPPLE, DAPPLE);
    x.fillStyle = 'rgb(52,40,26)';
    const r = rng(31);
    for (let i = 0; i < 12; i++) {
        const cx = r() * DAPPLE;
        const cy = r() * DAPPLE;
        const size = 20 + r() * 34; // cluster radius
        const leaves = 30 + Math.floor(r() * 16);
        for (let k = 0; k < leaves; k++) {
            const a = r() * Math.PI * 2;
            const d = Math.sqrt(r()) * size;
            const lx = cx + Math.cos(a) * d;
            const ly = cy + Math.sin(a) * d * 0.8;
            const rx = 5 + r() * 9;
            const ry = rx * (0.55 + r() * 0.3);
            const rot = r() * Math.PI;
            for (const ox of [-DAPPLE, 0, DAPPLE]) for (const oy of [-DAPPLE, 0, DAPPLE]) {
                x.beginPath();
                x.ellipse(lx + ox, ly + oy, rx, ry, rot, 0, Math.PI * 2);
                x.fill();
            }
        }
    }
    return c;
}

/** The light pool as one opaque multiply texture: lerp(white, tint, alpha(u)). */
function lightPoolCanvas() {
    const L = TITLE_LIGHT;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const x = c.getContext('2d');
    const col = a => `rgb(${L.tint.map(v => Math.round(lerp(255, v, a))).join(',')})`;
    const alphaAt = u => {
        const s = L.stops;
        if (u >= 1) return s[s.length - 1][1];
        for (let i = 1; i < s.length; i++) if (u <= s[i][0]) {
            const p = (u - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
            return lerp(s[i - 1][1], s[i][1], smooth(p));
        }
        return s[s.length - 1][1];
    };
    x.save();
    x.translate(L.centre[0], L.centre[1]);
    x.scale(1, L.radii[1] / L.radii[0]);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, L.radii[0]);
    for (let i = 0; i <= 40; i++) g.addColorStop(i / 40, col(alphaAt(i / 40)));
    x.fillStyle = g;
    x.fillRect(-W * 2, -H * 4, W * 4, H * 8);
    x.restore();
    return c;
}

/** Corner trees: top-left of each ×4 Tree_Town (320×320); the right corner is mirrored. */
const CORNER_TREES = [
    { x: -96, y: -150, ph: 0.0 },
    { x: 150, y: -222, ph: 1.7 },
    { x: -160, y: 76, ph: 3.1 },
];
const cornerTrees = () => [
    ...CORNER_TREES.map(t => ({ ...t, flip: false })),
    ...CORNER_TREES.map(t => ({ x: W - t.x - 320, y: t.y + 8, ph: t.ph + 0.9, flip: true })),
].sort((a, b) => a.y - b.y);
const swayAt = (a, ph) => [3 * Math.sin((a / SWAY) * Math.PI * 2 + ph), 1.2 * Math.sin((a / SWAY) * Math.PI * 2 + ph + 1.3)];

/** The trees' soft shadows on the sand (0.35), one blurred canvas per tree. */
function treeShadowCanvas() {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 400;
    const x = c.getContext('2d');
    x.filter = 'blur(22px)';
    x.fillStyle = 'rgba(40,24,12,0.35)';
    x.beginPath();
    x.ellipse(240, 200, 170, 112, 0, 0, Math.PI * 2);
    x.fill();
    return c;
}

/** Pelipper's shadow from high up: soft, wide, faint. */
function birdShadowCanvas() {
    const c = document.createElement('canvas');
    c.width = 260;
    c.height = 120;
    const x = c.getContext('2d');
    x.filter = 'blur(9px)';
    x.fillStyle = 'rgba(36,22,10,0.22)';
    x.beginPath();
    x.ellipse(130, 60, 86, 24, -0.25, 0, Math.PI * 2);
    x.fill();
    return c;
}

/**
 * The daylight soak: arrival order = mostly top-down, broken into a few big
 * soft lobes by low-frequency noise, so it reads as light spreading, not a
 * wipe and not blotchy islands. A cream bleach runs `lead` ahead of a narrow
 * `band`, so the cave turns to light BEFORE any sand shows through it.
 */
const MASK_W = 192;
const MASK_H = 108;
const SOAK = { band: 0.2, lead: 0.16, bleach: 0.82 };
function soakField() {
    const f = new Float32Array(MASK_W * MASK_H);
    const n = new Float32Array(MASK_W * MASK_H);
    let nlo = 1e9;
    let nhi = -1e9;
    for (let y = 0; y < MASK_H; y++) for (let x = 0; x < MASK_W; x++) {
        const v = vnoise(x / 52, y / 40, 5) * 0.75 + vnoise(x / 26, y / 20, 9) * 0.25;
        n[y * MASK_W + x] = v;
        nlo = Math.min(nlo, v);
        nhi = Math.max(nhi, v);
    }
    let lo = 1e9;
    let hi = -1e9;
    for (let y = 0; y < MASK_H; y++) for (let x = 0; x < MASK_W; x++) {
        const i = y * MASK_W + x;
        const d = 0.66 * (y / MASK_H) + 0.34 * ((n[i] - nlo) / (nhi - nlo));
        f[i] = d;
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
    }
    for (let i = 0; i < f.length; i++) f[i] = (f[i] - lo) / (hi - lo);
    return f;
}
/** reveal 0..1 → the soak threshold (nothing touched at 0, everything lit at 1). */
const soakThr = reveal => lerp(-SOAK.band - SOAK.lead, 1, reveal);
const soakLit = (f, reveal) => (reveal >= 1 ? 1 : smooth(clamp((soakThr(reveal) + SOAK.band - f) / SOAK.band)));

class Threshold {
    async build(root, M, { party }) {
        this.floor = await floorCanvas(M, 'TinyWoods', tGrid(), { stairs: T_STAIRS, props: T_PROPS, grade: TW_GRADE });
        this.dapple = dappleTile();
        this.pool = lightPoolCanvas();
        // Leaf shadows belong under the canopy, not in the sunlit middle: the
        // dapple is masked by the pool's own falloff (Phaser: a BitmapMask).
        this.dmask = document.createElement('canvas');
        this.dmask.width = W;
        this.dmask.height = H;
        {
            const L = TITLE_LIGHT;
            const x = this.dmask.getContext('2d');
            x.translate(L.centre[0], L.centre[1]);
            x.scale(1, L.radii[1] / L.radii[0]);
            const g = x.createRadialGradient(0, 0, 0, 0, 0, L.radii[0]);
            for (let i = 0; i <= 20; i++) g.addColorStop(i / 20, `rgba(0,0,0,${smooth(clamp((i / 20 - 0.42) / 0.45)).toFixed(4)})`);
            x.fillStyle = g;
            x.fillRect(-W * 2, -H * 4, W * 4, H * 8);
        }
        this.dlayer = document.createElement('canvas');
        this.dlayer.width = W;
        this.dlayer.height = H;
        this.dlctx = this.dlayer.getContext('2d');
        this.treeImg = await crispCanvas(M.objects['Tree_Town.Flip'].url, K);
        this.treeShadow = treeShadowCanvas();
        this.birdShadow = birdShadowCanvas();
        this.trees = cornerTrees();
        // Film only: the old frame bleaches toward warm cream just ahead of the
        // daylight, so the rock turns to light instead of double-exposing.
        this.front = el('canvas', 'layer smooth', root, { width: `${W}px`, height: `${H}px`, display: 'none' });
        this.front.width = MASK_W;
        this.front.height = MASK_H;
        this.fctx = this.front.getContext('2d');
        this.frontImg = this.fctx.createImageData(MASK_W, MASK_H);
        this.ground = el('canvas', 'layer smooth', root);
        this.ground.width = W;
        this.ground.height = H;
        this.gctx = this.ground.getContext('2d');
        // Stairs glow: a RING around the tile (zero at its centre), so the dark
        // treads keep their contrast and the ground around them glows.
        this.glow = el('div', 'abs', root, {
            width: '360px', height: '360px', borderRadius: '50%', mixBlendMode: 'plus-lighter',
            background: 'radial-gradient(circle, rgba(255,213,79,0) 0%, rgba(255,213,79,0) 22%, rgba(255,214,120,0.26) 30%, rgba(255,210,120,0.42) 37%, rgba(255,205,120,0.32) 46%, rgba(255,200,120,0.17) 57%, rgba(255,196,120,0.07) 70%, rgba(255,196,120,0.02) 85%, rgba(255,196,120,0) 100%)',
        });
        tf(this.glow, { x: TITLE.stairs[0] - 180, y: TITLE.stairs[1] - 180 });
        this.partyLayer = el('div', 'layer', root);
        await party.build(this.partyLayer, M);
        this.motes = el('canvas', 'layer', root);
        this.motes.width = W;
        this.motes.height = H;
        this.mctx = this.motes.getContext('2d');
        this.markBox = el('div', 'layer', root);
        this.mark = buildMark(this.markBox);
        tf(this.mark.root, { x: TITLE.logo[0], y: TITLE.logo[1] });
        this.field = soakField();
        this.maskCv = document.createElement('canvas');
        this.maskCv.width = MASK_W;
        this.maskCv.height = MASK_H;
        this.maskCtx = this.maskCv.getContext('2d');
        this.maskImg = this.maskCtx.createImageData(MASK_W, MASK_H);
    }

    /** Ambient time `a` drives the loops; `reveal` 0..1 (1 = fully daylight, no mask). */
    drawGround(a, reveal = 1) {
        const g = this.gctx;
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.clearRect(0, 0, W, H);
        g.imageSmoothingEnabled = false;
        g.drawImage(this.floor, TITLE.floorOrigin[0], TITLE.floorOrigin[1]);
        g.imageSmoothingEnabled = true;
        // 2 leaf shadows under the canopy, drifting at 6 px/s.
        {
            const dl = this.dlctx;
            dl.globalCompositeOperation = 'source-over';
            dl.clearRect(0, 0, W, H);
            const dx = (((a * 5.4) % DAPPLE) + DAPPLE) % DAPPLE;
            const dy = (((a * 2.6) % DAPPLE) + DAPPLE) % DAPPLE;
            for (let x = -DAPPLE + dx; x < W; x += DAPPLE) for (let y = -DAPPLE + dy; y < H; y += DAPPLE) dl.drawImage(this.dapple, x, y);
            dl.globalCompositeOperation = 'destination-in';
            dl.drawImage(this.dmask, 0, 0);
            g.globalCompositeOperation = 'multiply';
            g.globalAlpha = 0.1;
            g.drawImage(this.dlayer, 0, 0);
            g.globalAlpha = 1;
        }
        g.globalCompositeOperation = 'source-over';
        // 3 Pelipper's shadow, one crossing per period, south-west → north-east.
        {
            const P = PEL.period;
            const u = ((((a % P) + P) % P) / PEL.cross);
            if (u < 1) {
                const x = lerp(PEL.from[0], PEL.to[0], u);
                const y = lerp(PEL.from[1], PEL.to[1], u) + 10 * Math.sin(u * Math.PI * 2);
                g.drawImage(this.birdShadow, x - 130, y - 60);
            }
        }
        // 4–5 the corner trees and their shadows, swaying a few px (translate only).
        for (const t of this.trees) {
            const [sx, sy] = swayAt(a, t.ph);
            g.drawImage(this.treeShadow, t.x + 160 - 240 + 26 + sx * 0.6, t.y + 150 - 200 + 52 + sy * 0.6);
        }
        for (const t of this.trees) {
            const [sx, sy] = swayAt(a, t.ph);
            if (t.flip) {
                g.save();
                g.translate(t.x + sx + 320, t.y + sy);
                g.scale(-1, 1);
                g.drawImage(this.treeImg, 0, 0);
                g.restore();
            } else g.drawImage(this.treeImg, t.x + sx, t.y + sy);
        }
        // 6 the light pool, 7 the sun's warmth.
        g.globalCompositeOperation = 'multiply';
        g.drawImage(this.pool, 0, 0);
        g.globalCompositeOperation = 'soft-light';
        g.fillStyle = 'rgba(255,214,150,0.18)';
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'source-over';
        this.front.style.display = reveal > 0 && reveal < 1 ? '' : 'none';
        if (reveal < 1) {
            const d = this.maskImg.data;
            const f = this.frontImg.data;
            const thr = soakThr(reveal);
            const { band, lead, bleach } = SOAK;
            for (let i = 0; i < this.field.length; i++) {
                const v = smooth(clamp((thr + band - this.field[i]) / band));
                d[i * 4 + 3] = Math.round(v * 255);
                const l = smooth(clamp((thr + band + lead - this.field[i]) / lead));
                f[i * 4] = 255;
                f[i * 4 + 1] = 238;
                f[i * 4 + 2] = 204;
                f[i * 4 + 3] = Math.round(l * bleach * 255);
            }
            this.maskCtx.putImageData(this.maskImg, 0, 0);
            this.fctx.putImageData(this.frontImg, 0, 0);
            g.globalCompositeOperation = 'destination-in';
            g.drawImage(this.maskCv, 0, 0, W, H);
        }
        g.globalCompositeOperation = 'source-over';
    }

    /** How lit (0..1) the soak has made screen point (x, y). */
    litAt(x, y, reveal) {
        const i = clamp(Math.floor((y / H) * MASK_H), 0, MASK_H - 1) * MASK_W + clamp(Math.floor((x / W) * MASK_W), 0, MASK_W - 1);
        return soakLit(this.field[i], reveal);
    }

    drawAmbient(a, { glow = 1, motes = 1 } = {}) {
        // Stairs ring: 0.45 ↔ 0.55 on four beats (1.95 s).
        const br = 0.5 + 0.05 * Math.sin((a / 1.95) * Math.PI * 2);
        this.glow.style.opacity = String(br * glow);
        // Motes: cream specks rising slowly off the stairs and the clearing.
        const m = this.mctx;
        m.clearRect(0, 0, W, H);
        if (motes <= 0) return;
        const r = rng(77);
        for (let i = 0; i < 16; i++) {
            const life = 6 + r() * 3;
            const per = life + 1.2;
            const off = r() * per;
            const nearStairs = i % 3 === 0;
            const ph = (a + off) / per;
            const k = Math.floor(ph);
            const lt = (ph - k) * per;
            if (lt > life) {
                r(); r(); r(); r();
                continue;
            }
            const rr = rng(1000 + i * 97 + k * 13);
            const x0 = nearStairs ? TITLE.stairs[0] + (rr() - 0.5) * 120 : 560 + rr() * 800;
            const y0 = nearStairs ? TITLE.stairs[1] + (rr() - 0.5) * 40 : 520 + rr() * 260;
            const vy = 8 + rr() * 10;
            const vx = (rr() - 0.5) * 8;
            const p = lt / life;
            const al = (p < 0.2 ? p / 0.2 : p > 0.7 ? (1 - p) / 0.3 : 1) * 0.8 * motes;
            const x = x0 + vx * lt + noise(lt * 0.4, i) * 6;
            const y = y0 - vy * lt;
            m.globalAlpha = al;
            m.fillStyle = C.cream;
            m.fillRect(Math.round(x), Math.round(y), 4, 4);
            r(); r(); r(); r();
        }
        m.globalAlpha = 1;
    }
}

// ================================================================ the film

/**
 * The lamp dip: the darkness rises and the lamp closes steadily onto the tail
 * flame (R 1500 → 110 px), so by the time the floor fades (7.55–7.95) it is
 * only visible inside a small, steep disc. A wide, shallow falloff over a
 * floor fading to black is exactly what 8-bit output bands into rings.
 */
function dipLamp(t) {
    const p = ease.inOutSine(pr(t, 6.85, 7.92));
    return [ease.inOutSine(pr(t, 6.85, 7.7)), lerp(1500, 110, p)];
}

const PAL_SPRITES = ['Charmander', 'Pikachu', 'Chansey', 'Pelipper', 'Groudon'];
function spriteUrls(M) {
    const out = [];
    for (const n of PAL_SPRITES) for (const a of Object.values(M.sprites[n]?.anims ?? {})) out.push(a.url);
    return out;
}

/**
 * The tree line: F1's west edge, feathered along a wandering line that lies
 * entirely UNDER the planted tree line (TREES), so no part of the feather is
 * ever seen — the town ends under canopy. The noise is normalised to its real
 * range (two octaves, 100–165 px from F1's west edge, a 40 px feather). At the
 * road's rows the edge is held at 150 px with a 48 px feather, and the road
 * itself has already been tinted to the corridor's sand (squareCanvas), so the
 * road becomes the corridor without a visible band. World-anchored.
 */
function treeLineMask(w, h) {
    const sx = 4; // mask px per canvas px
    const c = document.createElement('canvas');
    c.width = Math.ceil(w / sx);
    c.height = Math.ceil(h / sx);
    const x = c.getContext('2d');
    const img = x.createImageData(c.width, c.height);
    const raw = [];
    for (let j = 0; j < c.height; j++) raw.push(vnoise(0.5, (j * sx) / 170, 11) * 0.7 + vnoise(3.5, (j * sx) / 60, 13) * 0.3);
    const lo = Math.min(...raw);
    const hi = Math.max(...raw);
    // The road's rows in F1-local px (world 1192–1328 → 932–1068).
    const roadY0 = 1192 - F1_ORIGIN[1];
    const roadY1 = 1328 - F1_ORIGIN[1];
    for (let j = 0; j < c.height; j++) {
        const y = j * sx;
        const onRoad = smooth(clamp((y - (roadY0 - 70)) / 60)) * smooth(clamp((roadY1 + 70 - y) / 60));
        const edge = lerp(100 + ((raw[j] - lo) / (hi - lo)) * 65, 150, onRoad);
        const half = lerp(20, 24, onRoad);
        for (let i = 0; i < c.width; i++) {
            const a = smooth(clamp((i * sx - (edge - half)) / (2 * half)));
            img.data[(j * c.width + i) * 4 + 3] = Math.round(a * 255);
        }
    }
    x.putImageData(img, 0, 0);
    return c.toDataURL();
}

/**
 * The planted tree line (world px, top-left of the ×4 Tree_Town, 320×320):
 * a continuous hedge of canopy over the whole join, north and south of the
 * road, east of the square's own trees (no doubled canopies) and drawn top to
 * bottom so each crown covers the trunk above it.
 */
const TREES = [
    [3590, 170, 1], [3632, 300, 0], [3584, 430, 1], [3626, 560, 0], [3592, 690, 1], [3630, 820, 0], [3596, 930, 1],
    [3620, 1310, 0], [3588, 1440, 1], [3628, 1570, 0], [3596, 1700, 1],
];

/** Path + timing of the whole walk, in world px (one world: the square, F1 and F2 overlap by construction). */
function choreography() {
    const tileF1 = (c, r) => [F1_ORIGIN[0] + 48 + c * TILE, F1_ORIGIN[1] + 48 + r * TILE];
    const tileF2 = (c, r) => [F2_ORIGIN[0] + 48 + c * TILE, F2_ORIGIN[1] + 48 + r * TILE];
    const V = 168;
    // F1: east along the road, one diagonal step NE, north onto the stairs.
    // Pikachu follows one tile behind on the same path and stops on the tile
    // directly S of the stairs (clear of the room's west foliage).
    const s1 = tileF1(3, 10); // (3920, 1268)
    const pre = s1[0] - 4000;
    const p1 = polyline([[pre, s1[1]], s1, tileF1(4, 9), tileF1(F1_STAIRS[0], F1_STAIRS[1])]);
    const p1p = polyline([[pre, s1[1]], s1, tileF1(4, 9), tileF1(F1_STAIRS[0], F1_STAIRS[1] + 1)]);
    const PK_GAP = p1.total - p1p.total; // 96: one tile
    const t0x = s1[0] - 4.29 * V; // Charmander's x at t = 0 (3200)
    const d1 = 1.14;
    const end1 = p1.total;
    const dStart1 = (end1 - (V * d1) / 2 - (t0x - pre)) / V; // when the deceleration starts
    const f1 = profile({ d0: dStart1, td: d1, v: V });
    const ch1 = t => (t0x - pre) + f1(t);
    // F2: Pikachu (S of Charmander) walks straight north up col 10;
    // Charmander takes two diagonal steps NE to col 12 and walks north beside
    // him, one empty tile between them: Pikachu left, Charmander right.
    const p2c = polyline([tileF2(10, 16), tileF2(11, 15), tileF2(12, 14), tileF2(12, 11)]);
    const p2p = polyline([tileF2(10, 17), tileF2(10, 11)]);
    const f2 = profile({ a0: 8.59, ta: 0.57, d0: 11.16, td: 1.14, v: V });
    const f2len = f2(99);
    return { p1, p1p, PK_GAP, ch1, p2c, p2p, f2, f2len, V, tileF1, tileF2, end1, stop1: dStart1 + d1 };
}

/**
 * The camera: a critically damped spring (ω = 4/s) following a look-ahead
 * target. A critically damped follow of a path that never reverses never
 * overshoots, and its speed is a weighted average of the path's — so it never
 * passes 168 px/s, rounds the corners as curves, and settles into each rest
 * without coming back.
 */
function cameraTable(targetAt, { from = 0, to = 19, dt = 1 / 480, omega = 4 } = {}) {
    const n = Math.ceil((to - from) / dt) + 1;
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    const [tx, ty] = targetAt(from);
    const [tx2, ty2] = targetAt(from + 0.01);
    const vx0 = (tx2 - tx) / 0.01;
    const vy0 = (ty2 - ty) / 0.01;
    let x = tx - (2 / omega) * vx0;
    let y = ty - (2 / omega) * vy0;
    let vx = vx0;
    let vy = vy0;
    for (let i = 0; i < n; i++) {
        xs[i] = x;
        ys[i] = y;
        const [gx, gy] = targetAt(from + i * dt);
        vx += (omega * omega * (gx - x) - 2 * omega * vx) * dt;
        vy += (omega * omega * (gy - y) - 2 * omega * vy) * dt;
        x += vx * dt;
        y += vy * dt;
    }
    return t => {
        const f = clamp((t - from) / dt, 0, n - 1);
        const i = Math.floor(f);
        const j = Math.min(n - 1, i + 1);
        const p = f - i;
        return [lerp(xs[i], xs[j], p), lerp(ys[i], ys[j], p)];
    };
}

export function intro(M) {
    const film = {
        id: 'descent',
        at: 0,
        dur: 19,
        async build(root) {
            root.style.background = C.deep;
            // An explicit deep backdrop: wherever the floor is gone, the lamp's
            // hole and the darkness are the SAME colour, so no rings can form.
            el('div', 'layer', root, { background: C.deep });
            const Ch = choreography();
            this.Ch = Ch;
            // ---- world A: the square + Tiny Woods F1
            this.worldA = el('div', 'abs', root, { width: '0', height: '0' });
            this.f1 = await floorCanvas(M, 'TinyWoods', f1Grid(), { props: F1_PROPS, grade: TW_GRADE });
            // The square, its road tinted to the corridor's own (graded) sand.
            this.map = await squareCanvas(M, modeColour(this.f1.native, 0, 240, 72, 24));
            Object.assign(this.map.style, { position: 'absolute', left: '0', top: '0' });
            this.worldA.appendChild(this.map);
            const treeLine = treeLineMask(this.f1.width, this.f1.height);
            Object.assign(this.f1.style, {
                position: 'absolute', left: `${F1_ORIGIN[0]}px`, top: `${F1_ORIGIN[1]}px`,
                WebkitMaskImage: `url(${treeLine})`, maskImage: `url(${treeLine})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%',
            });
            this.worldA.appendChild(this.f1);
            // The stairs are on the floor from frame 0: a fade-in on a moving
            // shot read as an object materialising.
            const [stx, sty] = Ch.tileF1(F1_STAIRS[0], F1_STAIRS[1]);
            this.stairsA = await propCanvas(M.objects['Stairs_Down.None'].url, this.worldA, stx - 48, sty - 48);
            this.shadowA = el('canvas', 'abs', this.worldA);
            this.shadowA.width = 2400;
            this.shadowA.height = 1400;
            this.sActx = this.shadowA.getContext('2d');
            this.chansey = new Sprite(this.worldA, M.sprites.Chansey, { scale: K, crisp: K });
            await this.chansey.ready();
            for (const [i, [x, y, flip]] of TREES.entries()) {
                const tr = await propCanvas(M.objects['Tree_Town.Flip'].url, this.worldA, x, y);
                // Mirrored on alternate trees and a touch of tonal variety, so the
                // line reads as woodland rather than one stamp repeated.
                tr.style.filter = `saturate(${0.8 + 0.08 * (i % 3)}) brightness(${0.94 + 0.03 * ((i * 2) % 3)})`;
                if (flip) tr.style.transform = 'scaleX(-1)';
            }
            this.dappleA = el('div', 'layer', root, { mixBlendMode: 'multiply', opacity: '0.08' });
            const dt = dappleTile();
            this.dappleA.style.backgroundImage = `url(${dt.toDataURL()})`;
            this.dayA = el('div', 'layer', root, { background: 'radial-gradient(ellipse 110% 90% at 10% 0%, rgba(255,224,160,0.32), rgba(255,224,160,0) 75%)', mixBlendMode: 'soft-light' });
            // ---- world B: Magma Cavern F2 + Groudon
            this.worldB = el('div', 'abs', root, { width: '0', height: '0' });
            this.f2 = await floorCanvas(M, 'MagmaCavern2', f2Grid());
            Object.assign(this.f2.style, { position: 'absolute', left: `${F2_ORIGIN[0]}px`, top: `${F2_ORIGIN[1]}px` });
            this.worldB.appendChild(this.f2);
            this.groudon = new Sprite(this.worldB, M.sprites.Groudon, { scale: K, crisp: K });
            await this.groudon.ready();
            this.warmB = el('div', 'layer', root, { background: 'rgb(255,120,40)', mixBlendMode: 'soft-light', opacity: '0' });
            // The cavern's darkness: a MULTIPLY in a saturated warm dark, so the
            // grey-green rock goes deep rust (an alpha black over it went olive).
            // Symmetric about the room's axis; see drawShade().
            this.shade = el('canvas', 'layer smooth', root, { width: `${W}px`, height: `${H}px`, mixBlendMode: 'multiply' });
            this.shade.width = W;
            this.shade.height = H;
            this.shctx = this.shade.getContext('2d');
            // ---- light: one darkness canvas with light cut OUT of it (lamp, lava)
            this.dark = el('canvas', 'layer smooth', root, { width: `${W}px`, height: `${H}px` });
            this.dark.width = W;
            this.dark.height = H;
            this.dctx = this.dark.getContext('2d');
            this.dither = ditherTile();
            this.cool = el('div', 'layer', root, { background: '#1A2350', mixBlendMode: 'multiply', opacity: '0' });
            // A static seeded grain over the whole frame while it is dark: the
            // lamp's falloff over near-black is ±1 level per ring in 8 bits
            // (premultiplied rounding), and only dithering hides that.
            this.grain = el('div', 'layer', root, { backgroundImage: `url(${this.dither.toDataURL()})`, opacity: '0' });
            // Lava light ABOVE the darkness: halos on the floor, a moving sheen on the lava.
            this.lavaLight = el('canvas', 'layer', root, { mixBlendMode: 'plus-lighter' });
            this.lavaLight.width = W;
            this.lavaLight.height = H;
            this.lctx = this.lavaLight.getContext('2d');
            this.embers = el('canvas', 'layer', root);
            this.embers.width = W;
            this.embers.height = H;
            this.ectx = this.embers.getContext('2d');
            // The cavern brightens BEFORE the daylight arrives: a warm cream wash
            // over the whole F2 group as its darkness lifts (14.0–14.5).
            this.creamWash = el('div', 'layer', root, { background: 'rgb(255,236,190)', opacity: '0' });
            // ---- caption, on a soft ink ground
            this.capGround = el('div', 'abs', root, {
                left: `${W / 2 - 520}px`, top: '0', width: '1040px', height: '180px', opacity: '0',
                background: 'radial-gradient(ellipse 50% 50% at 50% 50%, rgba(20,15,42,0.5) 0%, rgba(20,15,42,0.3) 45%, rgba(20,15,42,0) 100%)',
            });
            this.caption = el('div', 'abs', root, {
                left: '0', top: '0', width: `${W}px`, textAlign: 'center', fontFamily: 'Display', fontSize: '50px', lineHeight: '1',
                fontVariationSettings: "'wght' 600, 'wdth' 85", fontWeight: '600', fontStretch: '85%', letterSpacing: '0.3em',
                paddingLeft: '0.3em', color: C.cream, textShadow: '0 2px 12px rgba(20,15,42,0.75), 0 0 3px rgba(6,4,12,0.6)', opacity: '0',
            });
            this.caption.textContent = 'MAGMA CAVERN';
            // ---- the threshold (title) above, the party inside it
            this.party = new Party();
            this.th = new Threshold();
            this.thBox = el('div', 'layer', root);
            await this.th.build(this.thBox, M, { party: this.party });
            // Pelipper flies above everything on the ground.
            this.pelBox = el('div', 'layer', root);
            this.pel = new Sprite(this.pelBox, M.sprites.Pelipper, { scale: K, crisp: K });
            await this.pel.ready();
            // The film's vignette, inside the film's own root so its MULTIPLY
            // reaches the picture: it can never LIFT the corners of a black
            // frame (a normal-blend umber made the dip's corners brighter than
            // its centre). The title's light pool takes over from it.
            this.vig = el('div', 'layer', root, { background: 'radial-gradient(farthest-corner at 50% 46%, rgb(255,255,255) 55%, rgb(196,180,170) 100%)', mixBlendMode: 'multiply' });
            // Camera: F1 follows Charmander + (96, −96); on F2 it holds x on the
            // empty tile's column (= F1's rest x) and rises straight north.
            const LEAD = 0.9;
            this.camTarget = t => {
                if (t < 8.0) {
                    const [x, y] = this.chPos(Math.min(t, 7.9));
                    return [x + 96, y - 96];
                }
                const [, y] = this.chPos(t);
                return [this.Ch.tileF2(11, 11)[0], y - 96];
            };
            this.cam = cameraTable(t => this.camTarget(t + LEAD));
        },

        /** Charmander's world position, direction, distance walked. */
        chPos(t) {
            const Ch = this.Ch;
            if (t < 7.95) {
                const s = Ch.ch1(t);
                const p = Ch.p1.at(s);
                return [p.x, p.y, p.dir, s];
            }
            const s = (Ch.f2(t) / Ch.f2len) * Ch.p2c.total;
            const p = Ch.p2c.at(s);
            return [p.x, p.y, p.dir, s];
        },
        pkPos(t) {
            const Ch = this.Ch;
            if (t < 7.95) {
                const s = Ch.ch1(t) - Ch.PK_GAP;
                const p = Ch.p1p.at(s);
                return [p.x, p.y, p.dir, s];
            }
            const s = (Ch.f2(t) / Ch.f2len) * Ch.p2p.total;
            const p = Ch.p2p.at(s);
            return [p.x, p.y, p.dir, s];
        },

        update(t) {
            const Ch = this.Ch;
            // ---------------- camera (world px at screen centre)
            let [cx, cy] = this.cam(t);
            const REST = [Ch.tileF2(11, 11)[0], Ch.tileF2(11, 11)[1] - 96];
            const settle = smooth(pr(t, 12.9, 13.42));
            cx = lerp(cx, REST[0], settle);
            cy = lerp(cy, REST[1], settle);
            const ox = W / 2 - cx;
            const oy = H / 2 - cy;
            const toScreen = (x, y) => [x + ox, y + oy];
            tf(this.worldA, { x: ox, y: oy });
            tf(this.worldB, { x: ox, y: oy });

            // ---------------- phases
            const inA = t < 7.95;
            const groundA = 1 - ease.inOutSine(pr(t, 7.55, 7.95));
            const groundB = t < 7.95 ? 0 : ease.outCubic(pr(t, 8.11, 8.79));
            // Daylight, in two moves. First the cave LIFTS (14.0–14.5): its
            // darkness goes and a warm cream wash brightens the whole F2 group.
            // Then the soak (14.45–15.55, mostly linear so the front moves
            // steadily): sand everywhere by 15.55, a beat before the chord.
            const lift = ease.inOutSine(pr(t, 14.0, 14.5));
            const sp = pr(t, 14.45, 15.55);
            const reveal = 0.6 * sp + 0.4 * ease.inOutSine(sp);
            const day = t >= 14.45;
            const bVisible = t >= 7.95 && reveal < 1;
            this.worldA.style.display = inA ? '' : 'none';
            this.worldA.style.opacity = String(groundA);
            this.dappleA.style.display = inA ? '' : 'none';
            this.dappleA.style.opacity = String(0.08 * groundA);
            this.dappleA.style.backgroundPosition = `${(ox * 1.08).toFixed(2)}px ${(oy * 1.08).toFixed(2)}px`;
            this.dayA.style.opacity = String(groundA * (1 - pr(t, 6.85, 7.82)));
            this.worldB.style.display = bVisible ? '' : 'none';
            this.worldB.style.opacity = String(groundB);
            this.embers.style.display = bVisible ? '' : 'none';
            this.lavaLight.style.display = bVisible ? '' : 'none';
            this.dark.style.display = t >= 6.8 && reveal < 1 ? '' : 'none';
            const dip = ease.inOutSine(pr(t, 6.85, 7.82)) * (1 - ease.outCubic(pr(t, 8.11, 9.0)));
            this.cool.style.opacity = String(0.22 * dip);
            this.grain.style.opacity = String(dip);
            this.grain.style.display = dip > 0.001 ? '' : 'none';
            this.warmB.style.display = bVisible ? '' : 'none';
            this.warmB.style.opacity = String(0.5 * pr(t, 8.11, 9.56) * (1 - lift));
            this.shade.style.display = bVisible && lift < 1 ? '' : 'none';
            this.creamWash.style.display = bVisible && lift > 0 ? '' : 'none';
            this.creamWash.style.opacity = String(0.35 * lift);

            this.vig.style.opacity = String(1 - ease.inOutSine(pr(t, 14.0, 15.5)));

            // ---------------- party (screen px)
            const [chx, chy, chDir0, chS] = this.chPos(t);
            const [pkx, pky, pkDir0, pkS] = this.pkPos(t);
            const chMoving = t < 7.95 ? t < Ch.stop1 - 0.02 : t > 8.59 && t < 12.28;
            const pkMoving = chMoving;
            let chDir = chDir0;
            let pkDir = pkDir0;
            if (t >= 7.95) {
                chDir = t < 8.59 ? DIR.N : chDir0;
                pkDir = t < 8.59 ? DIR.N : pkDir0;
            }
            // Turns: to each other once the roar has settled (13.42), holding
            // the look a full second, then to us on 14.39.
            const T_FACE = 13.42;
            const T_US = 14.39;
            if (t >= T_FACE) {
                chDir = t < T_US ? turnDir(DIR.N, DIR.W, t, T_FACE, 0.12) : turnDir(DIR.W, DIR.S, t, T_US, 0.12);
                pkDir = t < T_US ? turnDir(DIR.N, DIR.E, t, T_FACE, 0.12) : turnDir(DIR.E, DIR.S, t, T_US, 0.12);
            }
            const chAnim = this.party.ch.anim('Walk');
            const pkAnim = this.party.pk.anim('Walk');
            const [sx, sy] = toScreen(chx, chy);
            const [px, py] = toScreen(pkx, pky);
            const chState = chMoving
                ? { anim: 'Walk', dir: chDir, t: walkTime(chAnim, chS + (t >= 7.95 ? 10000 : 0), K), x: sx, y: sy }
                : { anim: 'Idle', dir: chDir, t: t - (t < 8.59 ? Ch.stop1 : 12.28), x: sx, y: sy };
            const pkState = pkMoving
                ? { anim: 'Walk', dir: pkDir, t: walkTime(pkAnim, pkS + (t >= 7.95 ? 10000 : 0), K, 30), x: px, y: py }
                : { anim: 'Idle', dir: pkDir, t: t < 8.59 ? PK_BOUNCE_AT - (7.34 - t) : PK_BOUNCE_AT - (15.84 - t), x: px, y: py };
            const shadowGround = t < 7.95 ? groundA : t < 8.11 ? 0 : groundB;
            const flameA = t < 6.85 ? 0.12 : t < 14.15 ? lerp(0.12, 0.34, pr(t, 6.85, 7.82)) : lerp(0.34, 0.24, pr(t, 14.15, 15.84));
            const [fx, fy] = this.party.draw(chState, pkState, { ground: shadowGround, flame: flameA, flameT: t });

            // ---------------- world A details: Chansey, Pelipper + shadows
            if (inA) {
                const chDirC = turnDir(DIR.S, DIR.E, t, 1.48, 0.49);
                this.chansey.set('Idle', chDirC, t, 3092, 1040);
                // Pelipper: over the grass between the houses at t = 0, its
                // soft shadow on the road 390 px below it, climbing NE.
                const shX = 2965 + 208 * t;
                const shY = 1262 - 90 * t;
                const sh = this.sActx;
                sh.clearRect(0, 0, 2400, 1400);
                const sl = Math.round(cx - 1200);
                const st = Math.round(cy - 700);
                this.shadowA.style.left = `${sl}px`;
                this.shadowA.style.top = `${st}px`;
                const shK = lerp(1, 0.6, pr(t, 3.4, 4.4));
                const shA = 0.2 * (1 - pr(t, 3.4, 4.4));
                if (shA > 0) {
                    sh.save();
                    sh.filter = 'blur(6px)';
                    sh.globalAlpha = shA;
                    sh.fillStyle = '#10200a';
                    sh.beginPath();
                    sh.ellipse(shX - sl, shY - st, 60 * shK, 16 * shK, 0, 0, Math.PI * 2);
                    sh.fill();
                    sh.restore();
                }
                const bob = 6 * Math.sin(t * Math.PI * 2 * 1.2);
                const [bx, by] = toScreen(shX, shY - 390 + bob);
                this.pel.set('Walk', DIR.NE, t, bx, by);
                this.pelBox.style.display = by > -200 ? '' : 'none';
            } else {
                this.pelBox.style.display = 'none';
            }

            // ---------------- world B: Groudon, lava light, embers
            if (bVisible) {
                const [gx, gy] = Ch.tileF2(11, 8);
                const lit = ease.outCubic(pr(t, 12.46, 13.42));
                const poolGlow = lerp(0.6, 1, ease.inOutSine(pr(t, 11.49, 12.94)));
                const roar = t >= 12.94 && t < 12.94 + 1.0;
                // The roar's accent: the pool flares ×1.4 (0.4 s up), then settles by 13.9.
                const surge = 1 + 0.4 * (t < 13.34 ? ease.outCubic(pr(t, 12.94, 13.34)) : 1 - ease.inOutSine(pr(t, 13.34, 13.91)));
                // Daylight: Groudon melts into the light on his own ramp, before the front reaches him.
                const melt = ease.inOutSine(pr(t, 14.3, 14.75));
                const bright = lerp(0.36, 0.95, lit) * lerp(1, 1.6, melt);
                const rimA = 1 - lit * 0.8;
                // A wide warm rim, strongest on his top edge (the pool is behind
                // him), so horn and shoulders read against the lava well before the light-up.
                const filter = `brightness(${bright.toFixed(3)}) saturate(${lerp(1, 1.1, lit).toFixed(3)}) drop-shadow(0 0 6px rgba(255,120,40,${(0.9 * rimA).toFixed(3)})) drop-shadow(0 -4px 10px rgba(255,170,80,${(0.6 * rimA).toFixed(3)})) drop-shadow(0 0 20px rgba(255,90,30,${(0.5 * rimA).toFixed(3)}))`;
                // He materialises out of the heat while only his feet are in
                // frame, so he is never a clipped black cut-out or a half ghost.
                const gop = ease.inOutSine(pr(t, 9.3, 10.2)) * (1 - melt);
                if (roar) this.groudon.set('Charge', DIR.S, (t - 12.94) / 3, gx, gy, { filter, once: true, opacity: gop });
                else this.groudon.set('Idle', DIR.S, t < 12.94 ? t : t - 13.94, gx, gy, { filter, opacity: gop });

                // The veil (the dip's black) lifts off the cave as the lamp
                // opens and slides from the tail flame to the room's axis.
                let A;
                let R;
                let lx = fx;
                if (t < 8.11) {
                    [A, R] = dipLamp(t);
                } else {
                    const u = ease.outQuart(pr(t, 8.11, 9.56));
                    A = 1 - u;
                    R = lerp(110, 620, u);
                    lx = lerp(fx, W / 2, ease.inOutSine(pr(t, 8.11, 9.3)));
                }
                const lava = t >= 8.11 ? { poolGlow: poolGlow * surge, lavaIn: ease.inOutSine(pr(t, 8.11, 9.08)), ox, oy, t } : null;
                this.drawDark(A, R, lx, fy, lava, ease.inOutSine(pr(t, 8.11, 9.56)));
                this.drawShade(ease.inOutSine(pr(t, 8.11, 9.3)) * (1 - lift), fy, lava, ease.outCubic(pr(t, 12.46, 13.2)));
                this.drawLavaLight(lava, surge, [gx + ox, gy + oy]);
                this.drawEmbers(t, ox, oy, groundB * (1 - 0.6 * lift), [gx + ox, gy + oy]);
            } else if (t >= 6.8 && t < 7.95) {
                const [A, R] = dipLamp(t);
                this.drawDark(A, R, fx, fy, null);
            }

            // ---------------- caption
            {
                const a = ease.outCubic(pr(t, 8.59, 9.19)) * (1 - ease.inOutSine(pr(t, 10.9, 11.4)));
                this.caption.style.opacity = String(a);
                this.capGround.style.opacity = String(a);
                const y = 880 + (1 - ease.outCubic(pr(t, 8.59, 9.19))) * 14;
                tf(this.caption, { x: 0, y });
                tf(this.capGround, { x: 0, y: y + 25 - 90 });
            }

            // ---------------- the threshold: daylight soaks down over a still frame
            const a = t - 16.3; // ambient clock (the title scene continues it)
            if (day) {
                this.th.ground.style.display = '';
                this.th.drawGround(a, reveal);
                const litStairs = this.th.litAt(TITLE.stairs[0], TITLE.stairs[1], reveal);
                this.th.drawAmbient(a, { glow: litStairs * ease.inOutSine(pr(t, 15.3, 16.1)), motes: ease.inOutSine(pr(t, 15.84, 16.46)) });
                this.th.markBox.style.display = '';
                poseMark(this.th.mark, t - 15.36);
            } else {
                this.th.ground.style.display = 'none';
                this.th.front.style.display = 'none';
                this.th.glow.style.opacity = '0';
                this.th.mctx.clearRect(0, 0, W, H);
                this.th.markBox.style.display = 'none';
            }
        },

        /** The world→screen rects of the lava (channels and pool), at the current camera. */
        lavaRects(ox, oy) {
            const X = c => F2_ORIGIN[0] + c * TILE + ox;
            const Y = r => F2_ORIGIN[1] + r * TILE + oy;
            const chans = LAVA.channels.map(c => {
                const cx = X(c) + 48; // the seam between the channel's two columns
                return { x0: cx - TILE, x1: cx + TILE, y0: Y(LAVA.chRows[0]), y1: Y(LAVA.chRows[1]) };
            });
            const P = LAVA.pool;
            return { chans, pool: { x0: X(P.c0), x1: X(P.c1), y0: Y(P.r0), y1: Y(P.r1) } };
        },

        /**
         * A rectangle of colour with a soft (smootherstep) falloff of fx / fy px
         * on every side, drawn onto `target` — so lava light never ends in a
         * hard edge, along the channel or across it.
         */
        softRect(target, { x0, y0, x1, y1 }, fx, fy, rgb, a) {
            if (a <= 0.001) return;
            if (!this.tmp) {
                this.tmp = document.createElement('canvas');
                this.tmp.width = W;
                this.tmp.height = H;
                this.tctx = this.tmp.getContext('2d');
            }
            const t = this.tctx;
            const L = Math.max(-fx, x0 - fx);
            const R = Math.min(W + fx, x1 + fx);
            const T = Math.max(-fy, y0 - fy);
            const B = Math.min(H + fy, y1 + fy);
            if (R <= 0 || L >= W || B <= 0 || T >= H) return;
            t.globalCompositeOperation = 'source-over';
            t.clearRect(0, 0, W, H);
            const ramp = (g, lo, hi, f, total) => {
                const e = f / total;
                for (let i = 0; i <= 8; i++) {
                    const u = i / 8;
                    const al = smoother(u);
                    g.addColorStop(clamp(u * e), `rgba(${rgb},${(a * al).toFixed(4)})`);
                    g.addColorStop(clamp(1 - u * e), `rgba(${rgb},${(a * al).toFixed(4)})`);
                }
            };
            const gx = t.createLinearGradient(x0 - fx, 0, x1 + fx, 0);
            ramp(gx, x0 - fx, x1 + fx, fx, x1 - x0 + 2 * fx);
            t.fillStyle = gx;
            t.fillRect(L, T, R - L, B - T);
            t.globalCompositeOperation = 'destination-in';
            const gy = t.createLinearGradient(0, y0 - fy, 0, y1 + fy);
            const e = fy / (y1 - y0 + 2 * fy);
            for (let i = 0; i <= 8; i++) {
                const u = i / 8;
                gy.addColorStop(clamp(u * e), `rgba(0,0,0,${smoother(u).toFixed(4)})`);
                gy.addColorStop(clamp(1 - u * e), `rgba(0,0,0,${smoother(u).toFixed(4)})`);
            }
            t.fillStyle = gy;
            t.fillRect(L, T, R - L, B - T);
            target.drawImage(this.tmp, 0, 0);
        },

        drawDark(A, R, fx, fy, lava, warm = 0) {
            const d = this.dctx;
            d.globalCompositeOperation = 'source-over';
            d.clearRect(0, 0, W, H);
            if (A <= 0.001) return;
            // Near-black in the dip; a warm umber-black in the cavern, so its
            // shadows read as heat-dim rock, not a grey smudge.
            const col = [lerp(6, 26, warm), lerp(4, 11, warm), lerp(12, 8, warm)].map(Math.round).join(',');
            d.fillStyle = `rgba(${col},${A.toFixed(4)})`;
            d.fillRect(0, 0, W, H);
            d.globalCompositeOperation = 'destination-out';
            {
                // The lamp: a smootherstep falloff over many stops (no Mach rings).
                const g = d.createRadialGradient(fx, fy, 0, fx, fy, R);
                softStops(g, '0,0,0', 1, 0.12, 20);
                d.fillStyle = g;
                d.fillRect(fx - R, fy - R, R * 2, R * 2);
            }
            if (lava) {
                // The lava lights its surroundings: each channel cuts a soft band
                // out of the dark that falls off over 210 px into the floor, the
                // pool likewise. Bands, not per-tile holes, so the light is even
                // along a channel and the room's centre stays dim.
                const { chans, pool } = this.lavaRects(lava.ox, lava.oy);
                const pulse = 0.9 + 0.1 * noise(lava.t * 0.6, 3);
                const a = clamp(0.92 * lava.lavaIn * pulse);
                for (const q of chans) this.softRect(d, q, 210, 140, '0,0,0', a);
                this.softRect(d, pool, 160, 230, '0,0,0', clamp(a * lava.poolGlow));
            }
            d.globalCompositeOperation = 'source-over';
        },

        /**
         * The cavern's darkness, as a MULTIPLY of #3A1A0C at up to `S` × alpha(x):
         * a horizontal profile that is symmetric about the room's axis (screen
         * x 960) — brightest on the lava and the ~210 px beside it, falling off
         * inward to 0.55 at the room's centre and OUTWARD to ~0.75 at the frame
         * edges (the rock beyond the channels is not lit from outside). The pool
         * lights the room's top, and a soft lamp sits on the axis at the party.
         * No noise drives any of it.
         */
        drawShade(S, lampY, lava, lampGrow = 0) {
            const d = this.shctx;
            d.globalCompositeOperation = 'source-over';
            d.clearRect(0, 0, W, H);
            if (S <= 0.001 || !lava) return;
            const { chans, pool } = this.lavaRects(lava.ox, lava.oy);
            const [L, R] = chans;
            const IN = 0.55;
            const alphaAt = x => {
                if (x >= L.x1 && x <= R.x0) {
                    const dd = Math.min(x - L.x1, R.x0 - x);
                    return 0.05 + (IN - 0.05) * smooth(clamp((dd - 40) / 320));
                }
                if ((x > L.x0 && x < L.x1) || (x > R.x0 && x < R.x1)) return 0;
                const dd = x <= L.x0 ? L.x0 - x : x - R.x1;
                return 0.08 + (IN - 0.08) * smooth(clamp(dd / 90)) + 0.22 * smooth(clamp((dd - 80) / 140));
            };
            const g = d.createLinearGradient(0, 0, W, 0);
            for (let x = 0; x <= W; x += 12) g.addColorStop(x / W, `rgba(58,26,12,${(S * alphaAt(x)).toFixed(4)})`);
            d.fillStyle = g;
            d.fillRect(0, 0, W, H);
            d.globalCompositeOperation = 'destination-out';
            // The pool lights the top of the room (it spans the full width).
            this.softRect(d, pool, 160, 260, '0,0,0', clamp(0.85 * lava.lavaIn * lava.poolGlow));
            // A soft lamp on the axis: the tail flame's light, centred between the two.
            const r = 330 + 60 * lampGrow;
            const lg = d.createRadialGradient(W / 2, lampY, 0, W / 2, lampY, r);
            softStops(lg, '0,0,0', 0.42, 0.1, 16);
            d.fillStyle = lg;
            d.fillRect(W / 2 - r, lampY - r, r * 2, r * 2);
            // Behind it all, a warm multiply base: the grey-green rock reads
            // rust (hue ≈ 25°), lit or not.
            d.globalCompositeOperation = 'destination-over';
            d.fillStyle = `rgb(255,${Math.round(lerp(255, 218, S))},${Math.round(lerp(255, 196, S))})`;
            d.fillRect(0, 0, W, H);
            d.globalCompositeOperation = 'source-over';
        },

        /** Additive lava light: warm halos on the floor beside the lava, and a slow sheen moving along it. */
        drawLavaLight(lava, surge, [gsx, gsy] = [0, 0]) {
            const l = this.lctx;
            l.globalCompositeOperation = 'source-over';
            l.clearRect(0, 0, W, H);
            if (!lava) return;
            const { chans, pool } = this.lavaRects(lava.ox, lava.oy);
            const k = lava.lavaIn;
            for (const q of chans) {
                // Halo: warm light spilling onto the floor beside the channel.
                this.softRect(l, q, 200, 120, '255,116,42', 0.15 * k);
                // Sheen: soft bright bands drifting south along the channel at 16 px/s.
                l.save();
                l.beginPath();
                l.rect(q.x0, q.y0, q.x1 - q.x0, q.y1 - q.y0);
                l.clip();
                const P = 300;
                const off = (lava.t * 16) % P;
                for (let y = q.y0 - P + off; y < q.y1 + P; y += P) {
                    const g = l.createLinearGradient(0, y, 0, y + 170);
                    g.addColorStop(0, 'rgba(255,200,120,0)');
                    g.addColorStop(0.5, `rgba(255,214,140,${(0.19 * k).toFixed(3)})`);
                    g.addColorStop(1, 'rgba(255,200,120,0)');
                    l.fillStyle = g;
                    l.fillRect(q.x0, y, q.x1 - q.x0, 170);
                }
                l.restore();
            }
            // The pool: halo, a sheen drifting east, and the roar's flare.
            this.softRect(l, pool, 160, 200, '255,116,42', 0.15 * k * lava.poolGlow);
            l.save();
            l.beginPath();
            l.rect(pool.x0, pool.y0, pool.x1 - pool.x0, pool.y1 - pool.y0);
            l.clip();
            const P = 340;
            const off = (lava.t * 14) % P;
            for (let x = pool.x0 - P + off; x < pool.x1 + P; x += P) {
                const h = l.createLinearGradient(x, 0, x + 200, 0);
                h.addColorStop(0, 'rgba(255,200,120,0)');
                h.addColorStop(0.5, `rgba(255,214,140,${(0.17 * k).toFixed(3)})`);
                h.addColorStop(1, 'rgba(255,200,120,0)');
                l.fillStyle = h;
                l.fillRect(x, pool.y0, 200, pool.y1 - pool.y0);
            }
            l.restore();
            // The roar's flare: a soft radial swell from his feet (≈300 px), not a band.
            if (surge > 1.001) {
                const fa = (0.34 * (surge - 1)) / 0.4;
                const fg = l.createRadialGradient(gsx, gsy - 20, 0, gsx, gsy - 20, 300);
                softStops(fg, '255,140,60', fa, 0.05, 16);
                l.fillStyle = fg;
                l.fillRect(gsx - 300, gsy - 320, 600, 600);
            }
        },

        drawEmbers(t, ox, oy, k, [gsx, gsy]) {
            const e = this.ectx;
            e.clearRect(0, 0, W, H);
            if (k <= 0) return;
            if (!this.emberSprites) {
                // Round embers with a warm radial fill and a 2-px glow, drawn
                // additively: no squares, no backing boxes.
                const make = (rad, core, rim) => {
                    const c = document.createElement('canvas');
                    const R = rad + 3;
                    c.width = c.height = R * 2;
                    const x = c.getContext('2d');
                    const g = x.createRadialGradient(R, R, 0, R, R, R);
                    g.addColorStop(0, core);
                    g.addColorStop(rad / R * 0.55, core);
                    g.addColorStop(rad / R, rim);
                    g.addColorStop(1, 'rgba(255,90,31,0)');
                    x.fillStyle = g;
                    x.fillRect(0, 0, R * 2, R * 2);
                    return c;
                };
                this.emberSprites = [
                    make(3, 'rgba(255,240,190,1)', 'rgba(255,120,40,0.8)'),
                    make(3.5, 'rgba(255,214,130,1)', 'rgba(255,90,31,0.75)'),
                    make(4.5, 'rgba(255,228,160,1)', 'rgba(255,100,35,0.75)'),
                ];
            }
            const dot = (i, x, y, a) => {
                const sp = this.emberSprites[i % 3];
                e.globalAlpha = clamp(a);
                e.drawImage(sp, x - sp.width / 2, y - sp.height / 2);
            };
            e.globalCompositeOperation = 'lighter';
            const { chans, pool } = this.lavaRects(ox, oy);
            // Ambient: drifting up off the channels and the pool.
            const r = rng(24);
            for (let i = 0; i < 30; i++) {
                const src = i % 5 === 4 ? pool : chans[i % 2];
                const fx0 = r();
                const fy0 = r();
                const life = 2.2 + r() * 1.6;
                const off = r() * life;
                const vy = 20 + r() * 20;
                r();
                const ph = (t + off) / life;
                const n = Math.floor(ph);
                const lt = (ph - n) * life;
                const rr = rng(i * 31 + n);
                const x = lerp(src.x0, src.x1, (fx0 + rr()) % 1) + noise(lt * 0.8, i) * 10;
                const y = lerp(src.y0, src.y1, (fy0 + rr()) % 1) - vy * lt;
                dot(i, x, y, k * Math.sin(Math.PI * (lt / life)) * 0.8);
            }
            // The roar: ~24 embers thrown out from his shoulders and down over
            // the floor, each fading over 0.6–1.0 s.
            if (t > 12.94) {
                const r2 = rng(36);
                for (let i = 0; i < 24; i++) {
                    const side = i % 2 ? 1 : -1;
                    const x0 = gsx + side * (70 + r2() * 60);
                    const y0 = gsy - 90 - r2() * 70;
                    const ang = (-0.3 + r2() * 1.0) * Math.PI * 0.5; // from slightly up to well down
                    const sp = 170 + r2() * 150;
                    const life = 0.6 + r2() * 0.4;
                    const delay = r2() * 0.3;
                    const lt = t - 12.94 - delay;
                    if (lt < 0 || lt > life) continue;
                    const p = lt / life;
                    const d = sp * life * 0.7 * (1 - (1 - p) ** 2); // decelerating
                    dot(i, x0 + side * Math.cos(ang) * d, y0 + Math.sin(ang) * d - 14 * lt, k * (1 - p * p) * clamp(lt / 0.08));
                }
            }
            e.globalAlpha = 1;
            e.globalCompositeOperation = 'source-over';
        },
    };
    return { scenes: [film], impacts: [], preload: spriteUrls(M), vignette: false };
}

// ================================================================ the title screen (idle)

export function title(M) {
    const scene = {
        id: 'descent-title',
        at: 0,
        dur: 12,
        async build(root) {
            root.style.background = C.deep;
            this.party = new Party();
            this.th = new Threshold();
            await this.th.build(root, M, { party: this.party });
            poseMark(this.th.mark, 0, true);
            const o = 2;
            const ring = [];
            for (let dx = -o; dx <= o; dx++) for (let dy = -o; dy <= o; dy++) if (dx || dy) ring.push(`${dx}px ${dy}px 0 ${C.ink}`);
            this.prompt = el('div', 'pixel abs', root, {
                left: '0', top: '0', width: `${W}px`, textAlign: 'center', fontSize: '48px', lineHeight: '48px', color: C.cream,
                textShadow: [...ring, `0 5px 0 rgba(20,15,42,0.55)`].join(', '),
            });
            this.prompt.textContent = 'Press Enter';
            tf(this.prompt, { x: 0, y: TITLE.prompt - 24 });
            this.footer = el('div', 'abs', root, {
                left: '0', top: '0', width: `${W}px`, textAlign: 'center', fontFamily: 'Display', fontSize: '22px', lineHeight: '22px',
                fontVariationSettings: "'wght' 500, 'wdth' 100", fontWeight: '500', letterSpacing: '0.04em', color: 'rgba(255,245,222,0.88)',
                textShadow: '0 1px 2px rgba(20,15,42,0.9), 0 0 8px rgba(20,15,42,0.6)',
            });
            this.footer.textContent = 'Fan project · Pokémon © Nintendo / Creatures / GAME FREAK';
            tf(this.footer, { x: 0, y: TITLE.footer - 11 });
        },
        update(lt) {
            const a = lt + 0.95; // continue the film's ambient clock through the white
            this.th.drawGround(a, 1);
            this.th.drawAmbient(a);
            const ch = { anim: 'Idle', dir: DIR.S, t: a + 4, x: TITLE.charmander[0], y: TITLE.charmander[1] };
            const pk = { anim: 'Idle', dir: DIR.S, t: PK_BOUNCE_AT - (2.2 - lt), x: TITLE.pikachu[0], y: TITLE.pikachu[1] };
            this.party.draw(ch, pk, { ground: 1, flame: 0.24, flameT: a + 16.3 });
            // Prompt: alpha 0.35 ↔ 1 over 1.6 s.
            this.prompt.style.opacity = String(0.675 + 0.325 * Math.cos((lt / 1.6) * Math.PI * 2));
        },
    };
    return { scenes: [scene], impacts: [], preload: spriteUrls(M), vignette: false };
}

// ================================================================ the wordmark alone

export async function wordmark(stage) {
    const m = buildMark(stage);
    tf(m.root, { x: 700, y: 380 });
    poseMark(m, 0, true);
}
