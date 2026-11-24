/**
 * The title screen on Pokémon Square v5 (owner 2026-10-23): the same
 * looping night as v-town-final-title — the wordmark, a crowd going about
 * its evening, Pelipper's pass — on the square the game now draws.
 *
 * v5 is not one painting. It is a contract (`feature/hub-world/square-v5/
 * square-v5.json`, fetched by assets.mjs) of a ground image, objects cut out
 * and y-sorted by their foot row, plants that sway one by one, lit windows,
 * moving water, a sleeper under a tree, and lamps — and its night is a
 * LIGHT MAP: one multiply over the whole world, the hour's ambient with each
 * lamp's and window's falloff laid over it, so the street under a lamp and
 * whoever stands there are lit. The falloff here is a smooth radial gradient
 * (2026-10-24, owner: the game's banded steps read as rings), composed in
 * floats and dithered to 8 bits, and the lantern heads are smooth too. This file builds the square the way
 * the game does (hub-world.scene.ts `createSquareV5Objects` /
 * `createSquareV5Extras`, square-v5-night.ts, light-map(-layer).ts,
 * lamp-light-layer.ts, plant-sway(-layer).ts, square-sleeper.ts), with the
 * game's own numbers (copied below from balance.config.ts), so the film is
 * the game's square at night, not a repaint of it.
 *
 * The town-r3 film machinery it reuses: `Actor` (PMDCollab sprites anchored
 * by their feet, every animation remapped to whole cycles per loop) and
 * `Wordmark`; town-r3/crowd.js draws the crowd from town-v5/crowd-data.js.
 *
 * Loop safety (the title is a seamless loop of exactly 2069 frames, the DX
 * title song's length; 1859, Blue Rescue Team's, until 2026-10-27): every
 * periodic thing here — lamp flames, window breath, plant sway and the gust,
 * the water frames, the sleeper's Z's — is snapped to a whole number of
 * cycles per loop (`q`, `LAMP_FLICKER`).
 */

import { DIR, clamp, el, image, lerp } from '../../engine.js';
import { W, H } from '../../kit.js';
import { Actor, Wordmark } from '../town-r3/core.js';
import { PERIOD } from './crowd-data.js';

// ---------------------------------------------------------------- framing

export const K = 3; // map px → screen px (the game's hub zoom, and the old film's)
/**
 * The resting camera's centre, map px: the plaza's N–S road under the
 * wordmark, the houses' row above the E–W road, the storage, the dome and
 * the Ampharos-eared house below it. The view is x 184–824, y 152–512:
 * high enough on the map that the two lamps behind the wordmark stay
 * wholly behind it (at y 158 their finials peeked over the P and the D).
 */
const CAM = { cx: 504, cy: 332 };
export const REST_CAM = { tx: Math.round(W / 2 - CAM.cx * K), ty: Math.round(H / 2 - CAM.cy * K) };
const VIEW = { x0: -REST_CAM.tx / K, y0: -REST_CAM.ty / K, x1: (W - REST_CAM.tx) / K, y1: (H - REST_CAM.ty) / K };

const PAPER_INK = '#2A1A33';
/** The title loop's length (s, 2069 frames at 60 fps): the flicker's period when no loop is given. */
const FLICKER_LOOP = PERIOD;
/** A lamp fully lit. */
const LIT = { level: 1, radius: 1 };

// ---------------------------------------------------------------- the game's numbers (balance.config.ts, 2026-10-23)

/** `lighting.keyframes` at night (minute 1260 → 300) and `lighting.grade`: the light map's ambient. */
const NIGHT_TINT = 0x8588b8;
export const ACTOR_TINT = 0xb0bec9;
export const VIOLET_MULTIPLY = [0.82, 0.72, 0.94];
/** `lightMap` (its `bands` / `falloffPower` are not used: the film's falloff is smooth, `lightFalloff` below). */
const LIGHT_MAP = { lampStrength: 0.92, windowStrength: 0.7, levelStep: 1 / 48 };
/** The lantern's flame colour and its own glow (`lampLights`). */
const LAMP = { colour: 0xffd27f, head: { radius: 10, alpha: 0.7 } };

/**
 * THE FILM'S LAMP FLICKER, in one place (owner 2026-10-24: the old flicker,
 * two 1.3–2.9 Hz wavers and random 35% dips, read as jumpy). Now a slow,
 * smooth, low-amplitude noise: a sum of `harmonics` sines, each a whole
 * number of cycles per title loop (so the loop stays seamless), each lamp
 * with its own cycle counts and phases. The same noise moves the light's
 * intensity by ±`intensity` and its radius by ±`radius` (the pool breathes),
 * the radius lagging by `radiusLag` of a cycle so the two do not move as
 * one. The intro (town-v5/intro.js) uses the same numbers: one flicker.
 *
 * Per harmonic, `cycles` is the [low, high] range of whole cycles per loop
 * (34.483 s), so 5–9 cycles ≈ 0.15–0.26 Hz, 11–17 ≈ 0.32–0.49 Hz and
 * 23–31 ≈ 0.67–0.90 Hz; `weight` is its share (the weights sum to 1, so the
 * noise stays within ±1).
 */
export const LAMP_FLICKER = {
    intensity: 0.035,
    radius: 0.03,
    radiusLag: 0.15,
    harmonics: [
        { cycles: [5, 9], weight: 0.55 },
        { cycles: [11, 17], weight: 0.3 },
        { cycles: [23, 31], weight: 0.15 },
    ],
};

/**
 * A lamp lighting (the intro's; the title's are lit throughout): a soft
 * ease-in of intensity and radius over `seconds` (each lamp's own, jittered
 * by ±`jitter`), with one small warm-up flutter, a dip of `flutter.depth` at
 * `flutter.at` of the way in, `flutter.width` wide. The pool grows from
 * `radiusFrom` of its size as it comes up.
 */
export const LAMP_IGNITION = { seconds: 0.45, jitter: 0.25, radiusFrom: 0.6, flutter: { at: 0.5, depth: 0.12, width: 0.22 } };
/** `windowLights`: lit, and only the faintest slow breath; in the intro they come up over `igniteSeconds`. */
const WINDOW = { flickerAmount: 0.015, flickerHz: { low: 0.12, high: 0.35 }, igniteSeconds: 0.4 };
/** `plantSway`. */
const SWAY = {
    flower: { period: [1.7, 3.1], amp: [0.6, 1.4] },
    tuft: { period: [1.3, 2.3], amp: [0.5, 1.1] },
    bush: { period: [2.6, 4.2], amp: [0.3, 0.8] },
    heightPower: 1.4,
    maxShift: 2,
    gust: { every: 9, speed: 160, width: 120, extra: 1.2 },
};
/** square-sleeper.ts: three letters drifting up from the sleeper's head, one loop each 2.4 s. */
const SLEEPER_LETTERS = [{ text: 'z', size: 6 }, { text: 'z', size: 7 }, { text: 'Z', size: 9 }];
const SLEEPER_LOOP = 2.4;

/**
 * The keepers at v5's stations (square-stations.ts species; the contract's
 * `stations` points, feet), Idle facing S with seeded phases. Sudowoodo's
 * stall and the gate are off the right edge of the frame.
 */
const KEEPERS = [
    { name: 'Kecleon', at: 'shop', seed: 11 },
    { name: 'Kecleon@0001', at: 'tmshop', seed: 18 },
    { name: 'Chimecho', at: 'party', seed: 12 },
    { name: 'Persian', at: 'bank', seed: 13 },
    { name: 'Chansey', at: 'team', seed: 14 },
    { name: 'Kangaskhan', at: 'storage', seed: 15 },
    { name: 'Xatu', at: 'appraisal', seed: 16 },
    { name: 'Ampharos', at: 'guild', seed: 17 },
];

/**
 * What the game changes about the contract as it reads it (2026-11-22/23,
 * square-v5-contract.ts `SQUARE_V5_RETIRED`, square-v5-layout.ts
 * `SQUARE_V5_STATION_NUDGES`): Sudowoodo's stall left for the player's base,
 * and the Kecleon brothers stand a pixel right of the export's points. Each
 * holds only while the contract still says what it said.
 */
const RETIRED_OBJECTS = ['stall-back', 'stall-counter'];
const STATION_NUDGES = [
    { key: 'shop', at: [283, 237], to: [284, 237] },
    { key: 'tmshop', at: [299, 237], to: [300, 237] },
];

/**
 * The station lights (square-v5-station-lights.ts, owner playtest
 * 2026-11-22: "The kecleon shop is not lit up in any way"): lanterns cut off
 * the square's own lamp post and hung on the art, the warm spill each lit
 * stall or doorway throws on the ground in front of it, the four street
 * lamps whose pools reach further than the contract gives them, and
 * Ampharos's tail. The game's numbers, copied (`BALANCE.lightMap`).
 */
const LANTERN_SHEET = 'objects/lamp-w-hedge-s-208-393.png';
const LANTERN_CUTS = {
    bracket: { x: 12, y: 11, w: 10, h: 16, flame: [5.5, 11.5] },
    sconce: { x: 14, y: 15, w: 8, h: 12, flame: [3.5, 7.5] },
};
const STATION_LIGHT = { lanternColour: 0xffc070, lanternStrength: 0.92, spillColour: 0xf8b860, spillStrength: 0.62, guildGlow: { radius: 76, colour: 0xffe6a8, strength: 0.78 } };
const KECLEON_YARD = { id: 'yard-256-248', x: 255, y: 247, footY: 260 };
const BOARD = { id: 'board', x: 839, y: 244, footY: 279 };
const DOME_COUNTER = { id: 'dome-counter', x: 604, y: 471, footY: 524 };
const DOME = { id: 'dome-body', x: 597, y: 362, footY: 472 };
const COUNTER_DOORS = [
    { name: 'chansey', object: { id: 'house-orange-784-256', x: 739, y: 119, footY: 256 }, centerX: 783.5 },
    { name: 'persian', object: { id: 'house-green', x: 595, y: 143, footY: 256 }, centerX: 639.5 },
    { name: 'party', object: { id: 'house-teal', x: 347, y: 143, footY: 256 }, centerX: 391.5 },
];
const doorLanterns = d => [
    { id: `${d.name}-door-w`, object: d.object, cut: 'sconce', flip: false, x: d.centerX - 18.5, y: 237, radius: 34 },
    { id: `${d.name}-door-e`, object: d.object, cut: 'sconce', flip: true, x: d.centerX + 11.5, y: 237, radius: 34 },
];
const LANTERNS = [
    { id: 'kecleon-w', object: KECLEON_YARD, cut: 'bracket', flip: false, x: 264, y: 233, radius: 44 },
    { id: 'kecleon-e', object: KECLEON_YARD, cut: 'bracket', flip: true, x: 310, y: 233, radius: 44 },
    ...COUNTER_DOORS.flatMap(doorLanterns),
    { id: 'board-e', object: BOARD, cut: 'bracket', flip: false, x: 884, y: 258, radius: 52 },
    { id: 'xatu-w', object: DOME_COUNTER, cut: 'bracket', flip: false, x: 621, y: 496, radius: 44 },
    { id: 'xatu-e', object: DOME_COUNTER, cut: 'bracket', flip: true, x: 666, y: 496, radius: 44 },
    { id: 'dome-painted', object: DOME, cut: 'painted', flip: false, x: 603.5, y: 450, radius: 40 },
];
const SPILLS = [
    { id: 'kecleon-front', object: KECLEON_YARD, x: 292, y: 266, radius: 46, lanterns: ['kecleon-w', 'kecleon-e'] },
    ...COUNTER_DOORS.map(d => ({ id: `${d.name}-step`, object: d.object, x: d.centerX, y: 262, radius: 38, lanterns: [`${d.name}-door-w`, `${d.name}-door-e`] })),
    { id: 'xatu-front', object: DOME_COUNTER, x: 648, y: 530, radius: 40, lanterns: ['xatu-w', 'xatu-e'] },
];
/** `SQUARE_V5_LAMP_REACH`: a contract lamp at this light reaches this far. */
const LAMP_REACH = [
    { id: 'n-plaza-w', light: [472.5, 208], radius: 80 },
    { id: 'n-plaza-e', light: [534.5, 208], radius: 80 },
    { id: 'gate-n', light: [929.5, 254], radius: 80 },
    { id: 'gate-s', light: [929.5, 361], radius: 80 },
];
const lampRadius = l => LAMP_REACH.find(r => r.id === l.id && r.light[0] === l.light[0] && r.light[1] === l.light[1])?.radius ?? l.radius;
/** A lantern's flame, map px: the cut's, mirrored with it (a painted one's is its own point). */
function lanternFlame(l) {
    if (l.cut === 'painted') return [l.x, l.y];
    const cut = LANTERN_CUTS[l.cut];
    return [l.x + (l.flip ? cut.w - cut.flame[0] : cut.flame[0]), l.y + cut.flame[1]];
}

/**
 * The contract as the game reads it: the retired stall dropped, the nudged
 * stations moved, the reaching lamps' radii, and the lanterns and spills
 * whose object is still where their row expects it.
 */
export function squareAsTheGameReadsIt(raw) {
    const objects = raw.objects.filter(o => !RETIRED_OBJECTS.includes(o.id));
    const stations = { ...raw.stations };
    delete stations.wareshop;
    for (const { key, at, to } of STATION_NUDGES) {
        const p = stations[key];
        if (p && p.x === at[0] && p.y === at[1]) stations[key] = { ...p, x: to[0], y: to[1] };
    }
    const anchored = a => objects.some(o => o.id === a.id && o.x === a.x && o.y === a.y && o.footY === a.footY);
    const sheet = objects.some(o => o.sheet === LANTERN_SHEET);
    const lanterns = LANTERNS.filter(l => (sheet || l.cut === 'painted') && anchored(l.object));
    const hung = new Set(lanterns.map(l => l.id));
    const spills = SPILLS.filter(sp => anchored(sp.object) && sp.lanterns.some(id => hung.has(id)));
    return { ...raw, objects, stations, lamps: raw.lamps.map(l => ({ ...l, radius: lampRadius(l) })), lanterns, spills };
}

// ---------------------------------------------------------------- small helpers

export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export function hashString(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return h >>> 0;
}
const hexNum = h => parseInt(String(h).replace('#', ''), 16);
const rgbOf = n => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

/** A nearest ×k copy of an image or canvas. */
export function crispOf(src, k = K) {
    const w = src.naturalWidth ?? src.width;
    const h = src.naturalHeight ?? src.height;
    const c = document.createElement('canvas');
    c.width = w * k;
    c.height = h * k;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, w * k, h * k);
    return c;
}

/** Place a canvas in the world at map (x, y), sized ×K. */
function place(c, parent, x, y, z) {
    Object.assign(c.style, { position: 'absolute', left: `${Math.round(x * K)}px`, top: `${Math.round(y * K)}px`, zIndex: String(z) });
    parent.appendChild(c);
    return c;
}

/**
 * A light's falloff, 0..1: 1 at the light, 0 at its radius, as a SMOOTH
 * radial gradient (owner 2026-10-24: the game's banded steps read as rings
 * round every lamp). 1 − smoothstep(x^1.3): flat at the centre, the wide
 * even pool `falloffPower` < 1 was after, and zero slope where it meets the
 * dark, so there is no edge and no ring anywhere in it.
 */
export function lightFalloff(d, r) {
    if (!(r > 0) || !(d < r)) return 0;
    const u = (Math.max(0, d) / r) ** 1.3;
    return 1 - u * u * (3 - 2 * u);
}

/**
 * One light's cover over its square of the map (native px, falloff ×
 * strength, taken at each texel's centre) — the light-map stamp, as floats
 * so the map is composed without 8-bit steps.
 */
function lightFootprint(radius, colour, strength) {
    const r = Math.max(1, Math.round(radius));
    const size = r * 2;
    const cover = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) cover[y * size + x] = Math.min(1, lightFalloff(Math.hypot(x + 0.5 - r, y + 0.5 - r), r) * strength);
    return { r, size, cover, rgb: rgbOf(colour).map(c => c / 255) };
}

/** A smoothstep, 0..1. */
const smooth01 = x => {
    const u = clamp(x);
    return u * u * (3 - 2 * u);
};

/**
 * A lamp's flicker noise at loop time t, −1..1: `LAMP_FLICKER`'s harmonics,
 * each a whole number of cycles per loop `L`, with this lamp's own cycle
 * counts and phases (`noise`, from `flickerVoice`).
 */
export function flickerNoise(noise, t, L, lag = 0) {
    let v = 0;
    for (const h of noise) v += h.weight * Math.sin(2 * Math.PI * (h.cycles * (t / L) - lag) + h.phase);
    return v;
}

/** One lamp's draw of `LAMP_FLICKER`'s harmonics: its cycle counts and phases. */
export function flickerVoice(seed) {
    const r = mulberry32((seed ^ 0x27d4eb2d) >>> 0);
    return LAMP_FLICKER.harmonics.map(h => ({
        weight: h.weight,
        cycles: h.cycles[0] + Math.floor(r() * (h.cycles[1] - h.cycles[0] + 1)),
        phase: r() * Math.PI * 2,
    }));
}

/**
 * A lamp's ignition `sec` seconds after it lights (`LAMP_IGNITION`):
 * `{ level, radius }`, both 0..1 multipliers; `dur` is the lamp's own time.
 */
export function lampIgnition(sec, dur = LAMP_IGNITION.seconds) {
    if (!(sec > 0)) return { level: 0, radius: LAMP_IGNITION.radiusFrom };
    if (sec >= dur) return { level: 1, radius: 1 };
    const u = sec / dur;
    // ease-in-out of the light, and one soft dip while it warms
    const rise = smooth01(u) ** 1.25;
    const { at, depth, width } = LAMP_IGNITION.flutter;
    const d = Math.abs(u - at) / (width / 2);
    const dip = d >= 1 ? 0 : depth * (0.5 + 0.5 * Math.cos(Math.PI * d));
    return { level: rise * (1 - dip), radius: lerp(LAMP_IGNITION.radiusFrom, 1, smooth01(u)) };
}

/**
 * A static dither, one value in [0, 1) a texel: the light map is quantised
 * to 8 bits with it, so a slow gradient in the dark never steps into bands.
 * Seeded, and the same every frame, so it neither crawls nor breaks a loop.
 */
function ditherField(n, seed = 0x5eed1e55) {
    const r = mulberry32(seed);
    const out = new Float32Array(n);
    // triangular (the sum of two uniforms) around 0.5: no visible pattern, no bias
    for (let i = 0; i < n; i++) out[i] = (r() + r()) / 2;
    return out;
}

/**
 * The lantern's own glow (lamp-light-layer.ts `lampGlowTexture`), drawn at
 * SCREEN resolution as a smooth radial falloff with a dithered alpha — the
 * game's five bands were a ring round every lantern.
 */
function lampGlow(radius) {
    const R = radius * K;
    const c = document.createElement('canvas');
    c.width = R * 2;
    c.height = R * 2;
    const g = c.getContext('2d');
    const img = g.createImageData(c.width, c.height);
    const [r, gg, b] = rgbOf(LAMP.colour);
    const dz = ditherField(c.width * c.height, 0x1a4b3c2d);
    for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
            const d = Math.hypot(x + 0.5 - R, y + 0.5 - R) / R;
            const u = Math.min(1, d);
            const a = d >= 1 ? 0 : (1 - u * u * (3 - 2 * u)) ** 1.6;
            img.data.set([r, gg, b, Math.min(255, Math.floor(a * 255 + dz[y * c.width + x]))], (y * c.width + x) * 4);
        }
    }
    g.putImageData(img, 0, 0);
    return c;
}

/** light-map.ts `lightMapAmbient` for a frame of full night (tint × actor grade × violet multiply). */
export function nightAmbient() {
    const tint = rgbOf(NIGHT_TINT);
    const actor = rgbOf(ACTOR_TINT);
    return tint.map((t, i) => Math.round(clamp((t / 255) * (actor[i] / 255) * VIOLET_MULTIPLY[i]) * 255));
}

/** plant-sway.ts `bakeShearFrames`: frame i has its tip at i − max px, each row moved whole by its height over the pivot. */
function shearFrames(src, pivotY) {
    const w = src.naturalWidth;
    const h = src.naturalHeight;
    const max = SWAY.maxShift;
    const s = document.createElement('canvas');
    s.width = w;
    s.height = h;
    const sg = s.getContext('2d', { willReadFrequently: true });
    sg.drawImage(src, 0, 0);
    const px = sg.getImageData(0, 0, w, h);
    const frames = [];
    for (let f = 0; f < max * 2 + 1; f++) {
        const tip = f - max;
        const c = document.createElement('canvas');
        c.width = w + max * 2;
        c.height = h;
        const g = c.getContext('2d');
        const out = g.createImageData(c.width, h);
        for (let y = 0; y < h; y++) {
            const weight = pivotY > 0 && y < pivotY ? clamp((pivotY - y) / pivotY) ** SWAY.heightPower : 0;
            const dx = Math.round(tip * weight) || 0;
            out.data.set(px.data.subarray(y * w * 4, (y + 1) * w * 4), (y * c.width + max + dx) * 4);
        }
        g.putImageData(out, 0, 0);
        frames.push(crispOf(c));
    }
    return frames;
}

// ---------------------------------------------------------------- the square

/**
 * Depth, as integers for z-index: four slots a map row. On a row an object
 * sorts first, then a plant, then a shadow, then the one standing there
 * (square-v5-layout.ts: objects before plants on a tie, a walker on the
 * row in front of both).
 */
const Z0 = 1000;
export const zRow = y => Z0 + Math.round(y) * 4;
const Z_LAMP_GLOW = 99000;
const Z_LIGHT_MAP = 99990;
const Z_UNLIT = 100100; // over the light map: the sleeper's letters (and the crowd's bubbles, at 100000+)

export class TownV5 {
    constructor(M) {
        this.M = M;
        this.v5 = M.squareV5;
        if (!this.v5) throw new Error('square v5 is not in the manifest — run assets.mjs');
        this.C = squareAsTheGameReadsIt(this.v5.contract);
        this.restCam = REST_CAM;
        this.gradeNow = { ty: REST_CAM.ty };
        this.loop = null;
    }

    url(path) {
        return `${this.v5.base}${path}`;
    }

    /** Actor.draw's depth: in front of the objects and plants on its own row. */
    zFor(my) {
        return zRow(my) + 3;
    }

    /** No grade on a sprite: the light map is the only night (light-map.ts). */
    setGrade() {
        return '';
    }

    async build(root) {
        const M = this.M;
        const C = this.C;
        root.style.background = '#151726';
        this.root = root;

        // --- the world: everything lit by the light map, in one transformed box
        this.sprites = el('div', 'abs', root, { width: '0', height: '0', transform: `translate(${REST_CAM.tx}px, ${REST_CAM.ty}px)` });
        const world = this.sprites;

        // ground
        const base = await image(this.url(C.layers.base));
        place(crispOf(base), world, 0, 0, 0);

        // water (anims: a sheet of frames side by side over its rect)
        this.anims = [];
        for (const a of C.anims ?? []) {
            const sheet = await image(this.url(a.sheet));
            const [ax, ay, aw, ah] = a.rect;
            const frames = [];
            for (let f = 0; f < a.frames; f++) {
                const c = document.createElement('canvas');
                c.width = aw;
                c.height = ah;
                c.getContext('2d').drawImage(sheet, f * aw, 0, aw, ah, 0, 0, aw, ah);
                frames.push(crispOf(c));
            }
            const view = document.createElement('canvas');
            view.width = aw * K;
            view.height = ah * K;
            place(view, world, ax, ay, 1);
            this.anims.push({ a, frames, view, ctx: view.getContext('2d'), shown: -1 });
        }

        // objects, y-sorted by their foot row
        const sizes = new Map();
        let order = 0;
        for (const o of C.objects) {
            const img = await image(this.url(o.sheet));
            sizes.set(o.id, [img.naturalWidth, img.naturalHeight]);
            place(crispOf(img), world, Math.round(o.x), Math.round(o.y), zRow(o.footY)).dataset.order = String(order++);
        }

        // the hung lanterns: cut off the lamp-post sheet, on the post or wall
        // they hang from (a hair over their object, as the game sorts them)
        if (C.lanterns.some(l => l.cut !== 'painted')) {
            const post = await image(this.url(LANTERN_SHEET));
            for (const l of C.lanterns) {
                if (l.cut === 'painted') continue;
                const cut = LANTERN_CUTS[l.cut];
                const c = document.createElement('canvas');
                c.width = cut.w;
                c.height = cut.h;
                const g = c.getContext('2d');
                if (l.flip) {
                    g.translate(cut.w, 0);
                    g.scale(-1, 1);
                }
                g.drawImage(post, cut.x, cut.y, cut.w, cut.h, 0, 0, cut.w, cut.h);
                // placed on half-pixels in the game (a sconce's x ends in .5): the film's ×3 keeps them
                const view = crispOf(c);
                Object.assign(view.style, { position: 'absolute', left: `${Math.round(l.x * K)}px`, top: `${Math.round(l.y * K)}px`, zIndex: String(zRow(l.object.footY)) });
                world.appendChild(view);
                view.dataset.order = String(order++);
            }
        }

        // lit windows, on the facade they are cut from (their own footY, else their building's)
        this.windows = [];
        for (const [i, wdef] of C.windows.entries()) {
            const img = await image(this.url(wdef.sheet));
            const owner = C.objects.find(o => o.id === wdef.building);
            const foot = wdef.footY ?? owner?.footY ?? wdef.light[1];
            const c = place(crispOf(img), world, Math.round(wdef.x), Math.round(wdef.y), zRow(foot));
            const r = mulberry32(hashString(`window:${wdef.id}`));
            const { low, high } = WINDOW.flickerHz;
            this.windows.push({ def: wdef, el: c, slow: low + (high - low) * 0.25 * r(), fast: high - (high - low) * 0.25 * r(), phase: r() * Math.PI * 2, level: 1, i });
        }

        // plants: their own shear frames, swaying one by one
        this.plants = [];
        for (const p of C.plants) {
            const img = await image(this.url(p.sheet));
            const [pvx, pvy] = p.pivot;
            const frames = shearFrames(img, pvy);
            const view = document.createElement('canvas');
            view.width = frames[0].width;
            view.height = frames[0].height;
            place(view, world, Math.round(p.x) - SWAY.maxShift, Math.round(p.y), zRow(p.footY ?? p.y + pvy) + 1);
            const r = mulberry32((p.seed ^ 0x6a09e667) >>> 0);
            const rg = SWAY[p.kind] ?? SWAY.tuft;
            const period = rg.period[0] + (rg.period[1] - rg.period[0]) * r();
            const amp = rg.amp[0] + (rg.amp[1] - rg.amp[0]) * r();
            this.plants.push({ p, frames, view, ctx: view.getContext('2d'), period, amp, phase: r() * Math.PI * 2, col: p.x + pvx, shown: -99 });
        }

        // lamps: each lantern's own glow (ADD, under the light map), and its flame
        const glow = lampGlow(LAMP.head.radius);
        this.lamps = C.lamps.map(l => {
            const seed = hashString(`lamp:${l.id}`);
            const c = document.createElement('canvas');
            c.width = glow.width;
            c.height = glow.height;
            c.getContext('2d').drawImage(glow, 0, 0);
            c.style.mixBlendMode = 'plus-lighter';
            place(c, world, Math.round(l.light[0]) - LAMP.head.radius, Math.round(l.light[1]) - LAMP.head.radius, Z_LAMP_GLOW);
            return { def: l, el: c, seed, noise: flickerVoice(seed), level: 1, radius: 1 };
        });
        // the lanterns light as lamps do: a flame's glow each, its own flicker,
        // and (in the intro) lit with the street lamp nearest it
        this.lanterns = C.lanterns.map(l => {
            const seed = hashString(`lamp:lantern:${l.id}`);
            const flame = lanternFlame(l);
            const c = document.createElement('canvas');
            c.width = glow.width;
            c.height = glow.height;
            c.getContext('2d').drawImage(glow, 0, 0);
            c.style.mixBlendMode = 'plus-lighter';
            Object.assign(c.style, { position: 'absolute', left: `${Math.round((flame[0] - LAMP.head.radius) * K)}px`, top: `${Math.round((flame[1] - LAMP.head.radius) * K)}px`, zIndex: String(Z_LAMP_GLOW) });
            world.appendChild(c);
            let near = 0;
            C.lamps.forEach((s, i) => {
                if (Math.hypot(s.light[0] - flame[0], s.light[1] - flame[1]) < Math.hypot(C.lamps[near].light[0] - flame[0], C.lamps[near].light[1] - flame[1])) near = i;
            });
            return { def: l, flame, el: c, seed, noise: flickerVoice(seed), level: 1, radius: 1, near };
        });

        // the light map: native map px, MULTIPLY over the world. Composed in
        // floats (ambient, then each light laid over it by its cover, each
        // channel held at 1, as light-map.ts does), written with a static
        // dither, and shown ×K with bilinear filtering: a smooth gradient
        // stays smooth on screen instead of stepping every 3 px.
        this.ambient = nightAmbient();
        const [mw, mh] = C.size;
        this.lightMap = document.createElement('canvas');
        this.lightMap.width = mw;
        this.lightMap.height = mh;
        this.lightMap.className = 'smooth';
        Object.assign(this.lightMap.style, { width: `${mw * K}px`, height: `${mh * K}px`, mixBlendMode: 'multiply' });
        place(this.lightMap, world, 0, 0, Z_LIGHT_MAP);
        this.lctx = this.lightMap.getContext('2d');
        this.lmFloat = new Float32Array(mw * mh * 3);
        this.lmImage = this.lctx.createImageData(mw, mh);
        this.lmDither = ditherField(mw * mh);
        const prints = new Map();
        const printFor = (radius, colour, strength) => {
            const key = `${radius}:${colour}:${strength}`;
            if (!prints.has(key)) prints.set(key, lightFootprint(radius, colour, strength));
            return prints.get(key);
        };
        this.lights = [
            ...C.lamps.map((l, i) => ({
                x: l.light[0],
                y: l.light[1],
                print: printFor(l.radius, hexNum(l.color), LIGHT_MAP.lampStrength),
                radius: l.radius,
                strength: LIGHT_MAP.lampStrength,
                scale: () => this.lamps[i].radius,
                level: () => this.lamps[i].level,
            })),
            ...C.windows.map((w, i) => ({ x: w.light[0], y: w.light[1], print: printFor(w.radius, hexNum(w.color), LIGHT_MAP.windowStrength), level: () => this.windows[i].level })),
            ...this.lanterns.map(l => ({
                x: l.flame[0],
                y: l.flame[1],
                print: printFor(l.def.radius, STATION_LIGHT.lanternColour, STATION_LIGHT.lanternStrength),
                radius: l.def.radius,
                strength: STATION_LIGHT.lanternStrength,
                scale: () => l.radius,
                level: () => l.level,
            })),
            // a spill is as lit as the brightest of its lanterns
            ...C.spills.map(sp => {
                const mine = this.lanterns.filter(l => sp.lanterns.includes(l.def.id));
                return { x: sp.x, y: sp.y, print: printFor(sp.radius, STATION_LIGHT.spillColour, STATION_LIGHT.spillStrength), level: () => Math.max(0, ...mine.map(l => l.level)) };
            }),
            // Ampharos's tail, wherever he keeps the guild's desk (lit with the lamp nearest him)
            ...(C.stations.guild
                ? [(() => {
                      const g = C.stations.guild;
                      let near = 0;
                      C.lamps.forEach((s, i) => {
                          if (Math.hypot(s.light[0] - g.x, s.light[1] - g.y) < Math.hypot(C.lamps[near].light[0] - g.x, C.lamps[near].light[1] - g.y)) near = i;
                      });
                      const { radius, colour, strength } = STATION_LIGHT.guildGlow;
                      return { x: g.x, y: g.y, print: printFor(radius, colour, strength), level: () => Math.min(1, this.lampOn(near).level) };
                  })()]
                : []),
        ];

        // --- the cast: keepers, the sleeper, Pelipper's pass, the crowd's actors
        this.actors = {};
        this.shadows = {};
        const shadow = (w = 16, h = 6) =>
            el('div', 'abs', world, {
                width: `${w * K}px`,
                height: `${h * K}px`,
                borderRadius: '50%',
                background: 'radial-gradient(closest-side, rgba(22,26,34,0.5), rgba(22,26,34,0.4) 55%, rgba(22,26,34,0) 100%)',
            });
        const add = (name, only = null) => {
            if (this.actors[name]) return;
            const big = name === 'Kangaskhan' || name === 'Ampharos' || name === 'Snorlax';
            this.shadows[name] = shadow(big ? 20 : 16, 6);
            this.actors[name] = new Actor(world, M, name, only);
            this.actors[name].town = this;
        };
        this.keepers = KEEPERS.filter(k => C.stations[k.at]).map(k => ({ ...k, x: C.stations[k.at].x, y: C.stations[k.at].y }));
        for (const k of this.keepers) add(k.name, ['Idle']);
        this.sleeper = C.sleeper ? { ...C.sleeper, name: 'Snorlax' } : null;
        if (this.sleeper) add('Snorlax', ['Sleep', 'Idle']);
        add('Pelipper', ['Walk', 'Idle']);
        for (const n of this.extraActors ?? []) add(n, ['Idle', 'Walk']);
        await Promise.all(Object.values(this.actors).map(a => a.ready()));
        // a shadow sorts just behind the one who casts it
        this.castShadow = (name, x, y, op = 1, sc = 1) => {
            const s = this.shadows[name];
            const w = parseFloat(s.style.width);
            const h = parseFloat(s.style.height);
            s.style.transform = `translate(${Math.round(x * K - w / 2)}px, ${Math.round(y * K - h / 2)}px) scale(${sc})`;
            s.style.opacity = String(op);
            s.style.zIndex = String(zRow(y) + 2);
        };

        // the sleeper's letters: unlit, over the light map (square-sleeper.ts letterDepth on v5)
        this.zs = SLEEPER_LETTERS.map(l =>
            el('div', 'pixel abs', world, {
                fontSize: `${l.size * K}px`,
                lineHeight: `${l.size * K}px`,
                color: '#e8ecff',
                textShadow: [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, -2], [-2, 2], [2, 2]].map(([dx, dy]) => `${dx}px ${dy}px 0 #1d1f3e`).join(', '),
                zIndex: String(Z_UNLIT),
                opacity: '0',
            }),
        );
        this.zs.forEach((z, i) => (z.textContent = SLEEPER_LETTERS[i].text));

        // the rim the crowd's particles sit under (crowd.js inserts its canvas before it)
        this.rim = el('div', 'abs', root, { width: '0', height: '0' });

        // --- the film's finish, as the shipped title has it at night: the
        // warm haze along the top, the side and bottom vignettes, the wash
        // under the wordmark, the wordmark and its lamp-dot halo
        const full = (style = {}) => el('div', 'abs', root, { width: `${W}px`, height: `${H}px`, ...style });
        this.haze = full({ height: '140px', background: 'linear-gradient(180deg, #F6B48A 0%, #F6B48A 20%, rgba(0,0,0,0) 100%)', opacity: '0.08' });
        const vig = 0.34;
        this.vigL = full({ width: '200px', background: `linear-gradient(90deg, rgba(42,26,51,${vig}) 0%, rgba(42,26,51,0) 100%)` });
        this.vigR = full({ width: '200px', left: `${W - 200}px`, background: `linear-gradient(270deg, rgba(42,26,51,${vig}) 0%, rgba(42,26,51,0) 100%)` });
        this.vigB = full({ height: '160px', top: `${H - 160}px`, background: `linear-gradient(0deg, rgba(42,26,51,${vig * 0.55}) 0%, rgba(42,26,51,0) 100%)` });
        this.wash = el('div', 'abs', root, {
            left: `${960 - 560}px`,
            top: `${250 - 230}px`,
            width: '1120px',
            height: '460px',
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, rgba(255,200,120,1) 0%, rgba(255,184,110,0.5) 50%, rgba(255,170,90,0) 100%)',
            mixBlendMode: 'screen',
            opacity: '0.18',
        });
        this.mark = new Wordmark(root);
        await this.mark.build();
        for (const n of [this.sprites, this.rim, this.haze, this.vigL, this.vigR, this.vigB, this.wash, this.mark.halo, this.mark.root]) root.appendChild(n);
    }

    /** Loop time `lt` (0 … loop). */
    update(lt, { loop = null } = {}) {
        const L = loop;
        this.loop = L;
        const q = p => (L ? L / Math.max(1, Math.round(L / p)) : p);
        const hz = f => (L ? Math.max(1, Math.round(f * L)) / L : f);
        this.q = q;
        this.mark.q = q;
        const t = lt;
        const T = 16.5 + lt; // Actor's film clock (its loop remap counts from 16.5)

        // ---- water frames (frameMs per frame, whole cycles per loop)
        for (const w of this.anims) {
            const n = w.a.frames;
            const cyc = q((n * w.a.frameMs) / 1000);
            const f = Math.floor((((t % cyc) + cyc) % cyc) / (cyc / n)) % n;
            if (f !== w.shown) {
                w.ctx.clearRect(0, 0, w.view.width, w.view.height);
                w.ctx.drawImage(w.frames[f], 0, 0);
                w.shown = f;
            }
        }

        // ---- plants: own sway + the gust front, whole px, ±maxShift
        const G = q(SWAY.gust.every);
        const into = ((t % G) + G) % G;
        const front = into * SWAY.gust.speed - SWAY.gust.width;
        for (const r of this.plants) {
            const own = r.amp * Math.sin((2 * Math.PI * t) / q(r.period) + r.phase);
            const d = Math.abs(r.col - front) / SWAY.gust.width;
            const gust = SWAY.gust.extra * (d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d));
            const shift = Math.max(-SWAY.maxShift, Math.min(SWAY.maxShift, Math.round(own + gust))) || 0;
            if (shift !== r.shown) {
                r.ctx.clearRect(0, 0, r.view.width, r.view.height);
                r.ctx.drawImage(r.frames[shift + SWAY.maxShift], 0, 0);
                r.shown = shift;
            }
        }

        // ---- lamps: the lit flame breathing (LAMP_FLICKER), times how far each is lit
        const FL = L ?? FLICKER_LOOP;
        for (const [i, l] of this.lamps.entries()) {
            const on = this.lampOn(i);
            const n = flickerNoise(l.noise, t, FL);
            const nr = flickerNoise(l.noise, t, FL, LAMP_FLICKER.radiusLag);
            l.level = (1 + LAMP_FLICKER.intensity * n) * on.level;
            l.radius = (1 + LAMP_FLICKER.radius * nr) * on.radius;
            l.el.style.opacity = String(Math.min(1, LAMP.head.alpha * l.level));
            l.el.style.transform = `scale(${l.radius.toFixed(4)})`;
        }
        for (const l of this.lanterns) {
            const on = this.lanternOn(l);
            const n = flickerNoise(l.noise, t, FL);
            const nr = flickerNoise(l.noise, t, FL, LAMP_FLICKER.radiusLag);
            l.level = (1 + LAMP_FLICKER.intensity * n) * on.level;
            l.radius = (1 + LAMP_FLICKER.radius * nr) * on.radius;
            l.el.style.opacity = String(Math.min(1, LAMP.head.alpha * l.level));
            l.el.style.transform = `scale(${l.radius.toFixed(4)})`;
        }
        // ---- windows: lit, breathing faintly
        for (const [i, w] of this.windows.entries()) {
            const wave = 0.6 * Math.sin(2 * Math.PI * hz(w.slow) * t + w.phase) + 0.4 * Math.sin(2 * Math.PI * hz(w.fast) * t + w.phase * 1.7);
            w.level = (1 + WINDOW.flickerAmount * wave) * this.windowOn(i);
            w.el.style.opacity = String(Math.min(1, w.level));
        }

        // ---- the light map: ambient, then each light laid over it at its quantised level
        this.drawLightMap();

        // ---- keepers
        for (const k of this.keepers) {
            const ph = mulberry32(k.seed)() * 3;
            this.actors[k.name].draw('Idle', DIR.S, T + ph, k.x, k.y);
            this.castShadow(k.name, k.x, k.y);
        }

        // ---- the sleeper: its Sleep pose, frame centre on the contract's point; the Z's drift up
        if (this.sleeper) {
            const s = this.sleeper;
            const A = this.actors.Snorlax;
            const anim = A.sprite.anim(s.anim ?? 'Sleep');
            const feetY = s.y + A.feet;
            A.draw(s.anim ?? 'Sleep', DIR[String(s.facing ?? 'down').toUpperCase()] ?? DIR.S, T, s.x, feetY);
            this.castShadow('Snorlax', s.x, s.y + Math.round(anim.fh / 2) - 3, 0.9, 1.2);
            const head = Math.round(s.y - Math.max(16, anim.fh * 0.5));
            const Lz = q(SLEEPER_LOOP);
            this.zs.forEach((z, i) => {
                const u = ((((t / Lz + i / SLEEPER_LETTERS.length) % 1) + 1) % 1);
                const a = u < 0.2 ? u / 0.2 : u > 0.75 ? Math.max(0, (1 - u) / 0.25) : 1;
                const dx = Math.round(u * 8 + Math.sin(u * Math.PI * 2) * 2);
                const dy = -Math.round(u * 14);
                const size = SLEEPER_LETTERS[i].size;
                // origin (0.5, 1): centred on x, standing on y
                z.style.transform = `translate(${Math.round((s.x + 6 + dx) * K - (size * K) / 4)}px, ${Math.round((head + dy - size) * K)}px)`;
                z.style.opacity = String(a);
            });
        }

        this.finish(lt, T);
    }

    /**
     * How far lamp `i` is lit, `{ level, radius }` multipliers (`lampIgnition`);
     * window `i`, 0..1. The title's night has every light on; the intro's
     * evening lights them.
     */
    lampOn() {
        return LIT;
    }

    windowOn() {
        return 1;
    }

    /** A hung lantern lights with the street lamp nearest it. */
    lanternOn(lantern) {
        return this.lampOn(lantern.near);
    }

    /** The frame's last layers: Pelipper's pass, once a loop (the shipped title's), and the wordmark, settled. */
    finish(lt, T) {
        this.drawPelipper(lt);
        this.mark.update(T, true);
    }

    /**
     * The light map for this frame: `this.ambient` (0..255 per channel),
     * then each light by its cover × its level (quantised to `levelStep`,
     * capped at 1), `map = map × (1 − a) + colour × a`; then 8 bits through
     * the static dither.
     */
    drawLightMap() {
        const [mw, mh] = this.C.size;
        const F = this.lmFloat;
        const [ar, ag, ab] = this.ambient.map(v => v / 255);
        for (let i = 0; i < F.length; i += 3) {
            F[i] = ar;
            F[i + 1] = ag;
            F[i + 2] = ab;
        }
        for (const li of this.lights) {
            const lv = Math.min(1, Math.round(li.level() / LIGHT_MAP.levelStep) * LIGHT_MAP.levelStep);
            if (!(lv > 0)) continue;
            if (li.scale) {
                this.laySized(F, li, lv, li.radius * li.scale(), mw, mh);
                continue;
            }
            const { r, size, cover, rgb } = li.print;
            const x0 = Math.round(li.x) - r;
            const y0 = Math.round(li.y) - r;
            for (let y = 0; y < size; y++) {
                const my = y0 + y;
                if (my < 0 || my >= mh) continue;
                for (let x = 0; x < size; x++) {
                    const mx = x0 + x;
                    if (mx < 0 || mx >= mw) continue;
                    const a = cover[y * size + x] * lv;
                    if (!(a > 0)) continue;
                    const o = (my * mw + mx) * 3;
                    F[o] = F[o] * (1 - a) + rgb[0] * a;
                    F[o + 1] = F[o + 1] * (1 - a) + rgb[1] * a;
                    F[o + 2] = F[o + 2] * (1 - a) + rgb[2] * a;
                }
            }
        }
        const D = this.lmImage.data;
        // (8 bits through the static dither)
        const dz = this.lmDither;
        for (let i = 0, j = 0, k = 0; k < dz.length; i += 3, j += 4, k++) {
            const d = dz[k];
            D[j] = Math.min(255, Math.floor(Math.min(1, F[i]) * 255 + d));
            D[j + 1] = Math.min(255, Math.floor(Math.min(1, F[i + 1]) * 255 + d));
            D[j + 2] = Math.min(255, Math.floor(Math.min(1, F[i + 2]) * 255 + d));
            D[j + 3] = 255;
        }
        this.lctx.putImageData(this.lmImage, 0, 0);
    }

    /** One light laid over the float map at radius `rr` (map px, fractional: the pool breathes), centred on the light. */
    laySized(F, li, lv, rr, mw, mh) {
        const rgb = li.print.rgb;
        const cx = Math.round(li.x);
        const cy = Math.round(li.y);
        const n = Math.ceil(rr);
        for (let y = -n; y < n; y++) {
            const my = cy + y;
            if (my < 0 || my >= mh) continue;
            for (let x = -n; x < n; x++) {
                const mx = cx + x;
                if (mx < 0 || mx >= mw) continue;
                const a = Math.min(1, lightFalloff(Math.hypot(x + 0.5, y + 0.5), rr) * li.strength) * lv;
                if (!(a > 0)) continue;
                const o = (my * mw + mx) * 3;
                F[o] = F[o] * (1 - a) + rgb[0] * a;
                F[o + 1] = F[o + 1] * (1 - a) + rgb[1] * a;
                F[o + 2] = F[o + 2] * (1 - a) + rgb[2] * a;
            }
        }
    }

    drawPelipper(T) {
        const P = this.actors.Pelipper;
        const first = 0.5;
        const L = this.loop ?? 30;
        const k = ((((T - first) % L) + L) % L);
        const dur = 14;
        if (k > dur) {
            P.sprite.box.style.opacity = '0';
            this.shadows.Pelipper.style.opacity = '0';
            return;
        }
        const sx = lerp(2020, -100, k / dur);
        const sy = lerp(600, 560, k / dur);
        const lift = 36;
        const gx = (sx - REST_CAM.tx) / K;
        const gy = (sy + lift * K - REST_CAM.ty) / K;
        P.draw('Walk', DIR.W, 16.5 + T + 0.3, gx, gy, { lift, snap: false });
        P.sprite.box.style.zIndex = '90000'; // in the air
        this.castShadow('Pelipper', gx, gy, 0.6, 1.15);
    }
}

export const TITLE_VIEW = VIEW;

/**
 * The title screen idling on v5: the square at night, every light on, the
 * crowd (a makeCrowd() cast) over it. Loop time is the scene's local time.
 */
export function makeTitleV5(M, { crowd }) {
    const town = new TownV5(M);
    let people;
    const scenes = [
        {
            id: 'square-v5-title',
            at: 0,
            dur: 1e6,
            async build(root) {
                town.extraActors = crowd.names;
                await town.build(root);
                // crowd.js casts shadows through town.shadows; v5 sorts them by row
                people = await crowd.build(town, root);
                const shadowOf = people.shadow.bind(people);
                people.shadow = (name, x, y, op = 1, sc = 1) => {
                    shadowOf(name, x, y, op, sc);
                    const s = town.shadows[name];
                    if (s) s.style.zIndex = String(zRow(y) + 2);
                };
            },
            update(lt) {
                town.update(lt, { loop: crowd.period });
                people?.update(lt);
            },
        },
    ];
    const v5 = M.squareV5;
    const files = v5 ? [v5.contract.layers.base, ...v5.contract.objects.map(o => o.sheet), ...v5.contract.windows.map(w => w.sheet)].map(f => `${v5.base}${f}`) : [];
    const names = [...KEEPERS.map(k => k.name), 'Snorlax', 'Pelipper'];
    const sprites = names.flatMap(n => Object.values(M.sprites[n]?.anims ?? {}).map(a => a.url));
    return { scenes, impacts: [], preload: [...files, ...sprites, ...crowd.preload(M)], vignette: false, town };
}

/** Clear of the wordmark's settled box, in screen px (crowd.js keeps bubbles out of it). */
export const MARK_BOX = [770, 80, 1150, 380];
void PAPER_INK;
