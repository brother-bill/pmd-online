/**
 * The title intro on Pokémon Square v5 (2026-10-24): cut `v-town-v5`.
 *
 * The shipped intro's edit (variants/town-final.js — the song, its beats and
 * every insert: 100+ DUNGEONS, Bidoof, Rayquaza, Groudon, the Job Board)
 * with every shot of the town re-shot on v5, the way the title loop
 * (`v-town-v5-title`) draws it: the contract's objects y-sorted, the
 * plants, the water, the sleeper, and the game's light map as the light.
 * One day goes by, forward only (owner 2026-10-24), graded through the
 * game's lighting tints (balance.config.ts `lighting.keyframes`): clear day
 * at the open, golden evening when the town comes back on the build, dusk
 * as the lamps light, and the title's night, bit for bit, by 16.3 (`DAY`).
 *
 *   0.00– 3.40  clear day over the west of the square: Pelipper flies the day's
 *               letter in over the bridge, Chikorita and Totodile walk in
 *               over it (the camera drifts east with them)
 *   3.30–12.01  the inserts cover the town (town-final.js); the evening goes
 *               on underneath, the letter is pinned, the two reach the board
 *  12.01–12.51  the board shrinks back into v5's own Job Board (east, by the gate)
 *  12.55–14.30  golden evening turning to dusk; the camera pans west to the
 *               title's resting frame while the lamps light one by one on
 *               the build (12.94 →), each a soft ease-in with one small
 *               warm-up flutter (core.js `LAMP_IGNITION`), spreading out
 *               from the plaza
 *  14.39        the wordmark; the lamp-dot on the chord (15.84); then the
 *               windows, building by building; full night by 16.3
 *  17.25–19.00  white
 *
 * The title's crowd is in the square the whole film, on the loop's clock: a
 * roaming camera would see walkers start and stop at their path ends (which
 * the title's resting frame keeps off screen), so here they walk on past
 * both ends, out of frame (crowd.js `roll`); Butterfree, whose path ends
 * behind the wordmark on purpose, flies only once the camera rests.
 *
 * The handover: the town runs on the title loop's own clock, `t − 19`, so
 * the film's last frame is the loop's last (frame 2068) and the title's first
 * frame (loop frame 0) follows it — the same camera, square, light map,
 * keepers, sleeper, crowd, water, plants and lamp flames exactly where the
 * loop has them. What the film has that the loop does not (Pelipper's
 * delivery, Chikorita and Totodile at the board) is out of frame by then.
 */

import { DIR, clamp, ease, el, lerp, spring, turnDir, walkTime } from '../../engine.js';
import { W, H } from '../../kit.js';
import { REST_CAM, TownV5, K, ACTOR_TINT, LAMP_IGNITION, VIOLET_MULTIPLY, crispOf, hashString, lampIgnition, mulberry32, nightAmbient, zRow } from './core.js';
import { makeCrowd } from '../town-r3/crowd.js';
import * as V5_CAST from './crowd-data.js';

/** The film's length; the town's clock is the title loop's, `t − FILM_END`. */
const FILM_END = 19;
/** Song grid (s), as town-r3/core.js has it. */
const B = { build: [12.94, 13.42, 13.91, 14.39, 14.87, 15.36], chord: 15.84 };
const HALF_BEAT = 0.4875 / 2;

// ---------------------------------------------------------------- one day (owner 2026-10-24)

/** balance.config.ts `lighting.keyframes`' tints (2026-10-24) the day is graded through. */
const GOLDEN_TINT = 0xffdbab; // minute 960, the evening's gold (no dusk grade)
const DUSK_TINT = 0xc7a7d9; // minute 1140, dusk (full dusk grade)

/** light-map.ts `lightMapAmbient` for a keyframe tint at a dusk weight: tint × (1 + (actor × violet − 1) × dusk), 0..255. */
function gradeOf(tint, dusk) {
    return [16, 8, 0].map((sh, c) => {
        const actor = ((ACTOR_TINT >> sh) & 255) / 255;
        return clamp((((tint >> sh) & 255) / 255) * (1 + (actor * VIOLET_MULTIPLY[c] - 1) * dusk)) * 255;
    });
}
const mixRgb = (a, b, f) => a.map((v, i) => lerp(v, b[i], f));

/**
 * The town's grade (the light map's ambient, 0..255 a channel) at film time
 * t, through one day and forward only: each key is darker and later than
 * the last, and each channel is joined by a monotone cubic, so the light
 * never steps back and has no kinks. The town is seen 0–3.4 and from 12.0
 * (the inserts cover the rest), so each return is later in the day.
 *   0.0   clear day: white, the art as painted
 *   3.4   still day, the faintest warmth as the inserts take over
 *  12.0   sunset when the Job Board hands back: a light warm multiply here,
 *         the hue from the SUNSET grade below (amber highlights, lifted
 *         reds, cooler shadows, the grass ochre rather than yellow-green)
 *  12.94  the build: already early dusk (most of the way to the 1140 grade),
 *         so the first lamps are seen to come on
 *  14.4   dusk (the game's 1140), the lamps coming on across the square
 *  16.3   the title's night (nightAmbient), held to the end, bit for bit
 */
const WHITE = [255, 255, 255];
const GOLDEN = gradeOf(GOLDEN_TINT, 0);
const DUSK = gradeOf(DUSK_TINT, 1);
const NIGHT_AT = 16.3;
/** The sunset key's multiply: only a little warmth and light off; SUNSET does the colour. */
const SUNSET_AMBIENT = [255, 238, 220];
const DAY = [
    [0, WHITE],
    [3.4, mixRgb(WHITE, GOLDEN, 0.15)],
    [12.0, SUNSET_AMBIENT],
    [12.94, mixRgb(SUNSET_AMBIENT, DUSK, 0.72)],
    [14.4, DUSK],
    [NIGHT_AT, nightAmbient()],
];

function ambientAt(t) {
    if (t >= NIGHT_AT) return nightAmbient(); // the title's, bit for bit
    return [0, 1, 2].map(c => Math.round(clamp(monotone(DAY.map(([x, rgb]) => [x, rgb[c]]), t) / 255) * 255));
}

/**
 * THE SUNSET GRADE (owner 2026-10-24: the evening at 12.6 read as plain day,
 * yellow-green grass). A colour matrix over the whole town (feColorMatrix,
 * rows R, G, B, A; the last column an offset), blended in from the identity
 * by `sunsetAt`: green feeds red so the grass turns ochre and the reds lift,
 * green and blue drop so the highlights go amber, and a negative red /
 * positive blue offset keeps the darks cool against the warm light. Film
 * only; the multiply light map (the lamps included) sits under it.
 */
const SUNSET = [
    [1.0, 0.32, 0.0, 0, -0.03],
    [0.14, 0.64, 0.0, 0, 0.0],
    [0.0, 0.05, 0.5, 0, 0.06],
    [0, 0, 0, 1, 0],
];
const IDENTITY = [
    [1, 0, 0, 0, 0],
    [0, 1, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, 1, 0],
];
/** How much of SUNSET the evening takes at its height (the rest is the art's own colour). */
const SUNSET_PEAK = 0.85;
/** How much of SUNSET at film time t: none in the first town shot, all of it at the hand-back to 12.7, gone into dusk by 14.6. */
function sunsetAt(t) {
    const s = (a, b) => {
        const u = clamp((t - a) / (b - a));
        return u * u * (3 - 2 * u);
    };
    return SUNSET_PEAK * s(3.4, 12.0) * (1 - s(12.7, 14.6));
}

/** How far into the night the town is at film time t, 0 (day) .. 1 (the title's night), by the grade's luma. */
function nightAt(t) {
    const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return clamp((255 - luma(ambientAt(t))) / (255 - luma(nightAmbient())));
}

/** Fritsch–Carlson monotone cubic through `keys` [[x, y]…], held flat past the ends. */
function monotone(keys, x) {
    const n = keys.length;
    if (x <= keys[0][0]) return keys[0][1];
    if (x >= keys[n - 1][0]) return keys[n - 1][1];
    const d = [];
    for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
    const m = [d[0]];
    for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
    m.push(d[n - 2]);
    for (let i = 0; i < n - 1; i++) {
        if (d[i] === 0) {
            m[i] = m[i + 1] = 0;
            continue;
        }
        const a = m[i] / d[i];
        const b = m[i + 1] / d[i];
        const h = Math.hypot(a, b);
        if (h > 3) {
            m[i] = (3 * a * d[i]) / h;
            m[i + 1] = (3 * b * d[i]) / h;
        }
    }
    let i = 0;
    while (x > keys[i + 1][0]) i++;
    const [x0, y0] = keys[i];
    const [x1, y1] = keys[i + 1];
    const hgt = x1 - x0;
    const u = (x - x0) / hgt;
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
    const h10 = u ** 3 - 2 * u ** 2 + u;
    const h01 = -2 * u ** 3 + 3 * u ** 2;
    const h11 = u ** 3 - u ** 2;
    return h00 * y0 + h10 * hgt * m[i] + h01 * y1 + h11 * hgt * m[i + 1];
}

/** A window coming up (s): a plain soft ease-in, no flutter. */
const WINDOW_IGNITE_SECONDS = 0.4;

// ---------------------------------------------------------------- the camera

/** Map px. The title's resting centre is (504, 332); the Job Board is at x 839–889. */
const CAM = { y: 332, open: 330, openSpeed: 30, openRamp: 1.5, board: 600, panFrom: 12.55, panTo: 14.3, rest: 504 };

/**
 * A cut's own pan to the resting frame (`makeIntroV5`'s `pan`: { from, ease }),
 * or null for the one above. v9 starts it as the town comes back, already
 * moving (owner 2026-11-27: the camera sat still for a moment first).
 */
let PAN = null;

function camX(t) {
    if (t < 9) {
        // from rest, a sine ramp up to a steady drift east (only 0–3.4 is seen)
        const { openSpeed: v, openRamp: r } = CAM;
        const s = t < r ? v * (t / 2 - (r / (2 * Math.PI)) * Math.sin((Math.PI * t) / r)) : v * (r / 2) + v * (t - r);
        return CAM.open + s;
    }
    const from = PAN?.from ?? CAM.panFrom;
    if (t < from) return CAM.board;
    return lerp(CAM.board, CAM.rest, (PAN?.ease ?? ease.inOutSine)(clamp((t - from) / (CAM.panTo - from))));
}

/**
 * The world translate at film time t, on whole screen px (town-r3 core.js
 * `camera` explains why), and held for the whole of an output frame
 * (2026-10-25): the render's motion blur averages 10 sub-frames, and the
 * opening drift moves ~1.5 screen px a frame, so a camera rounded per
 * sub-frame averaged two whole-pixel positions into every frame, doubling
 * every art edge (on-grid edge energy 0.43–0.46 mid-move, against 0.6–0.7 in
 * the 10-03 film). Snapped to the frame, the town is one crisp image a frame
 * and steps whole pixels between frames, the way the game scrolls; only what
 * moves in the world (the crowd, Pelipper, the letter) is blurred.
 */
const FRAME = 1 / 60;
function camAt(t) {
    if (t >= CAM.panTo) return { tx: REST_CAM.tx, ty: REST_CAM.ty };
    const tf = Math.round(t / FRAME) * FRAME;
    return { tx: Math.round(W / 2 - camX(tf) * K), ty: REST_CAM.ty };
}

// ---------------------------------------------------------------- the story's props

/** v5's Job Board: the object, its cork face (map px), and where the letter is pinned on it. */
const BOARD_FACE = { x: 850, y: 259, w: 28, h: 17 };
const PINNED = { x: 865, y: 268 };
const BOARD_FOOT = 279;

/** Pelipper brings the letter in from the west: (x, y, height) map px; arrives 7.6, drops it on the 8.11 downbeat. */
const PELI_PATH = [[-40, 300, 40], [180, 306, 38], [420, 300, 36], [650, 288, 34], [PINNED.x, PINNED.y + 18, 28]];
const PELI_ARRIVE = 7.6;
const DROP = 8.11;

/** Chikorita and Totodile: over the bridge at the start, at the board (reading the letter) when the town comes back. */
const WALKERS = [
    { name: 'Chikorita', from: [6, 309], speed: 30, at: [850, 298], face: DIR.N },
    { name: 'Totodile', from: [-14, 321], speed: 30, at: [875, 300], face: DIR.N },
];

function catmull(pts) {
    const P = [pts[0], ...pts, pts[pts.length - 1]];
    const seg = (i, u) => {
        const [a, b, c, d] = [P[i], P[i + 1], P[i + 2], P[i + 3]];
        return a.map((_, k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * u * u * u));
    };
    const samples = [];
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < 80; j++) samples.push(seg(i, j / 80));
    samples.push(pts[pts.length - 1]);
    const len = [0];
    for (let i = 1; i < samples.length; i++) len.push(len[i - 1] + Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]));
    const total = len[len.length - 1];
    return p => {
        const s = clamp(p) * total;
        let i = 1;
        while (i < len.length - 1 && len[i] < s) i++;
        const f = (s - len[i - 1]) / (len[i] - len[i - 1] || 1);
        return samples[i - 1].map((v, k) => lerp(v, samples[i][k], f));
    };
}
const PELI = catmull(PELI_PATH);

/** The letter (town-r3's, at native px): a 1 px ink edge, a fold, a red wax seal, a drop shadow. */
function letterCanvas() {
    const LW = 10;
    const LH = 7;
    const c = document.createElement('canvas');
    c.width = LW + 1;
    c.height = LH + 1;
    const g = c.getContext('2d');
    const px = (x, y, w, h, col) => {
        g.fillStyle = col;
        g.fillRect(x, y, w, h);
    };
    px(1, 1, LW, LH, 'rgba(34,22,20,0.45)');
    px(0, 0, LW, LH, '#3B2A22');
    px(1, 1, LW - 2, LH - 2, '#FBF1D8');
    px(1, LH - 3, LW - 2, 2, '#EAD3A6');
    for (const [x, y] of [[1, 1], [2, 2], [3, 3], [4, 3], [5, 3], [6, 3], [7, 2], [8, 1]]) px(x, y, 1, 1, '#B9936A');
    px(4, 3, 2, 2, '#C8302C');
    px(4, 3, 1, 1, '#E8584A');
    return { canvas: crispOf(c), w: LW, h: LH };
}

// ---------------------------------------------------------------- the town, through the evening

export class TownV5Intro extends TownV5 {
    async build(root) {
        await super.build(root);
        const C = this.C;
        const world = this.sprites;
        if (this.dotAt != null) this.mark.dotAt = this.dotAt;

        // the lamps light on the build, half a beat apart, outward from the plaza
        const from = [504, 300];
        const order = C.lamps.map((l, i) => ({ i, d: Math.hypot(l.light[0] - from[0], l.light[1] - from[1]) })).sort((a, b) => a.d - b.d);
        const slots = 12; // 12.94 … 15.60, the last half-beat before the chord
        this.lampAt = [];
        order.forEach(({ i }, rank) => (this.lampAt[i] = B.build[0] + Math.min(slots - 1, Math.floor((rank * slots) / order.length)) * HALF_BEAT));
        // each lamp's own ignition time, LAMP_IGNITION.seconds ± jitter
        this.lampDur = C.lamps.map(l => {
            const r = mulberry32((hashString(`lamp:${l.id}`) ^ 0x5bd1e995) >>> 0);
            return LAMP_IGNITION.seconds * (1 - LAMP_IGNITION.jitter + 2 * LAMP_IGNITION.jitter * r());
        });

        // the windows after the chord, building by building, nearest the plaza first
        const byBuilding = new Map();
        for (const [i, w] of C.windows.entries()) {
            const k = w.building ?? w.id;
            if (!byBuilding.has(k)) byBuilding.set(k, []);
            byBuilding.get(k).push(i);
        }
        const buildings = [...byBuilding.values()].map(ix => {
            const [sx, sy] = ix.reduce(([a, b], i) => [a + C.windows[i].light[0], b + C.windows[i].light[1]], [0, 0]);
            return { ix, d: Math.hypot(sx / ix.length - from[0], sy / ix.length - from[1]) };
        }).sort((a, b) => a.d - b.d);
        const times = [15.84, 16.08, 16.2, 16.32, 16.45, 16.57, 16.69, 16.81];
        this.windowAt = [];
        buildings.forEach((b, k) => b.ix.forEach((i, j) => (this.windowAt[i] = times[Math.min(k, times.length - 1)] + j * 0.06)));

        // the sunset grade: a colour matrix filter over the world (sized to the
        // map, so the filter's region covers it all)
        const [mw, mh] = C.size;
        Object.assign(world.style, { width: `${mw * K}px`, height: `${mh * K}px` });
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.style.position = 'absolute';
        const filter = document.createElementNS(NS, 'filter');
        filter.id = 'v5-sunset';
        filter.setAttribute('color-interpolation-filters', 'sRGB');
        filter.setAttribute('x', '0');
        filter.setAttribute('y', '0');
        filter.setAttribute('width', '1');
        filter.setAttribute('height', '1');
        this.sunsetMatrix = document.createElementNS(NS, 'feColorMatrix');
        this.sunsetMatrix.setAttribute('type', 'matrix');
        filter.appendChild(this.sunsetMatrix);
        svg.appendChild(filter);
        root.appendChild(svg);

        // the letter
        this.letter = letterCanvas();
        Object.assign(this.letter.canvas.style, { position: 'absolute', left: '0', top: '0', transformOrigin: `${(this.letter.w / 2) * K}px 0px` });
        world.appendChild(this.letter.canvas);

        // the boot screen's night blue on frame 0, gone in half a second
        const full = (style = {}) => el('div', 'abs', root, { width: `${W}px`, height: `${H}px`, ...style });
        this.veil = full({ background: '#0b0d1c', opacity: '0' });
        // the chord's lamplight swell round the lamp-dot (town-r3's)
        this.swell = el('div', 'abs', root, {
            width: '2400px',
            height: '1700px',
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, rgba(255,196,110,0.9) 0%, rgba(255,176,90,0.45) 40%, rgba(255,160,80,0.12) 75%, rgba(255,150,70,0) 100%)',
            mixBlendMode: 'plus-lighter',
            opacity: '0',
        });
        const dp = this.mark.dotPos;
        this.swell.style.left = `${dp.x - 1200}px`;
        this.swell.style.top = `${dp.y - 850}px`;
        root.insertBefore(this.veil, this.wash);
        root.insertBefore(this.swell, this.mark.halo);
    }

    lampOn(i) {
        return lampIgnition(this.filmT - this.lampAt[i], this.lampDur[i]);
    }

    windowOn(i) {
        const u = clamp((this.filmT - this.windowAt[i]) / WINDOW_IGNITE_SECONDS);
        return u * u * (3 - 2 * u);
    }

    /** Film time t: the town on the title loop's clock, `t − 19`. */
    update(lt, { loop, film }) {
        this.filmT = film;
        this.ambient = ambientAt(film);
        const sun = sunsetAt(film);
        if (sun > 0.001) {
            this.sunsetMatrix.setAttribute('values', IDENTITY.flatMap((row, r) => row.map((v, c) => (v + (SUNSET[r][c] - v) * sun).toFixed(4))).join(' '));
            this.sprites.style.filter = 'url(#v5-sunset)';
        } else {
            this.sprites.style.filter = 'none';
        }
        // the title's night vignettes, light by day and full by night
        const night = nightAt(film);
        const vig = String((0.3 + 0.7 * night * night * (3 - 2 * night)).toFixed(4));
        for (const v of [this.vigL, this.vigR, this.vigB]) v.style.opacity = vig;
        const cam = camAt(film);
        this.cam = cam;
        this.sprites.style.transform = `translate(${cam.tx}px, ${cam.ty}px)`;
        super.update(lt, { loop });
    }

    /** The cards' match cut (town-r3/cards.js): v5's Job Board face on screen at film time t. */
    boardScreenRect(t) {
        const cam = camAt(t);
        const bw = BOARD_FACE.w * K;
        return [BOARD_FACE.x * K + cam.tx, BOARD_FACE.y * K + cam.ty - bw * 0.06, bw];
    }

    finish(lt, T) {
        void T;
        const t = this.filmT;
        this.drawDelivery(t);
        for (const w of WALKERS) this.drawWalker(w, t);

        // the wordmark rises on the build and the lamp-dot lights on the chord;
        // it breathes on the loop's clock, so the breath runs on through the cut
        const L = this.loop;
        this.mark.update(t, false, (((lt % L) + L) % L) + L);
        const cu = t - (this.dotAt ?? B.chord);
        this.wash.style.opacity = String(0.18 * clamp(spring(cu, 1.4, 0.9)));
        const sw = cu <= 0 ? 0 : ease.outQuart(clamp(cu / 0.36)) * (1 - ease.inOutSine(clamp((cu - 0.36) / 0.55)));
        this.swell.style.opacity = String(0.2 * sw);
        this.swell.style.transform = `scale(${(0.55 + 0.45 * ease.outQuart(clamp(cu / 0.9))).toFixed(4)})`;
        this.veil.style.opacity = String(0.7 * (1 - ease.outSine(clamp(t / 0.51))));
    }

    /** Pelipper and the letter: carried in, dropped onto the board on 8.11 (under the inserts), pinned there after. */
    drawDelivery(t) {
        const P = this.actors.Pelipper;
        const L = this.letter;
        const hold = tt => {
            const [x, y, h] = PELI(ease.outSine(clamp(tt / PELI_ARRIVE)));
            const bob = Math.sin(((tt - PELI_ARRIVE) * Math.PI * 2) / 0.976) * 0.8 * clamp((tt - PELI_ARRIVE + 1.2) / 1.2);
            return [x, y, h + bob];
        };
        if (t < DROP) {
            const [x, y, h] = hold(t);
            const dir = t > 6.2 ? turnDir(DIR.E, DIR.S, t, 6.4, 0.12) : DIR.E;
            P.draw('Walk', dir, t * (44 / 60 / 0.976), x, y, { lift: h, snap: false, free: true });
            P.sprite.box.style.zIndex = '90000'; // in the air
            this.castShadow('Pelipper', x, y, 0.6, 1.15);
            // the letter hangs from the bill tip and swings on two beats
            const off = dir === DIR.S ? [0, 2] : dir === DIR.SE ? [6, 1] : [9, 0];
            const swing = Math.sin((2 * Math.PI * (t - 0.02)) / 0.976) * 8;
            L.canvas.style.transform = `translate(${Math.round((x + off[0] - L.w / 2) * K)}px, ${Math.round((y - h + off[1]) * K)}px) rotate(${swing.toFixed(2)}deg)`;
            L.canvas.style.zIndex = '90001';
        } else {
            P.sprite.box.style.opacity = '0';
            this.shadows.Pelipper.style.opacity = '0';
            const u = ease.inQuad(clamp((t - DROP) / 0.35));
            const [hx, hy, hh] = hold(DROP);
            const lx = lerp(hx + 9, PINNED.x, u);
            const ly = lerp(hy - hh, PINNED.y - L.h / 2, u);
            L.canvas.style.transform = `translate(${Math.round((lx - L.w / 2) * K)}px, ${Math.round(ly * K)}px)`;
            // pinned, it belongs to the board's face: over the board, under whoever stands in front
            L.canvas.style.zIndex = String(u >= 1 ? zRow(BOARD_FOOT) + 1 : 90001);
        }
    }

    /** Over the bridge until the inserts cover the town; at the board, reading the letter, when it comes back. */
    drawWalker(w, t) {
        const A = this.actors[w.name];
        const x0 = w.from[0];
        const y0 = w.from[1];
        if (t < 6) {
            const d = w.speed * t;
            A.draw('Walk', DIR.E, walkTime(A.sprite.anim('Walk'), d, 1, 24), x0 + d, y0, { snap: false, free: true });
            this.castShadow(w.name, x0 + d, y0);
            return;
        }
        const [x, y] = w.at;
        if (w.name === 'Totodile') {
            // his native Idle is a big squash-and-twist dance; reading the
            // board he keeps to his upright first frame (town-r3's hold)
            const P = this.q ? this.q(2.6) : 2.6;
            const k = (((t - 0.9) % P) + P) % P;
            A.draw('Idle', w.face, k < P - 0.1 ? 0.1 : 31 / 60, x, y, { free: true });
        } else A.draw('Idle', w.face, t + 0.2, x, y);
        this.castShadow(w.name, x, y);
    }
}

/**
 * The 19 s film: the v5 town under town-final.js's inserts. `inserts` are
 * scene factories `(M, town) => scene`, as town-r3's makeIntro takes them.
 */
export function makeIntroV5(M, { inserts = [], pan = null, dotAt = null } = {}) {
    PAN = pan;
    const crowd = makeCrowd(V5_CAST);
    const L = crowd.period;
    const town = new TownV5Intro(M);
    // When the lamp-dot lights, if not on the chord (v9: the song's last note).
    town.dotAt = dotAt;
    const since = CAM.panTo - FILM_END; // when the camera rests, on the loop's clock
    const roll = 240; // map px: past the widest view (x 10–920, y 152–512) beyond every path end
    let people;
    const scenes = [
        {
            id: 'square-v5-intro',
            at: 0,
            dur: FILM_END,
            layer: 1,
            async build(root) {
                town.extraActors = [...crowd.names, ...WALKERS.map(w => w.name)];
                await town.build(root);
                people = await crowd.build(town, root);
                const shadowOf = people.shadow.bind(people);
                people.shadow = (name, x, y, op = 1, sc = 1) => {
                    shadowOf(name, x, y, op, sc);
                    const s = town.shadows[name];
                    if (s) s.style.zIndex = String(zRow(y) + 2);
                };
            },
            update(t) {
                town.update(t - FILM_END, { loop: L, film: t });
                people?.update(t - FILM_END, { roll, since });
            },
        },
    ];
    const extra = [];
    for (const make of inserts) {
        const sc = make(M, town);
        scenes.push({ layer: 10 + scenes.length, ...sc });
        extra.push(...(sc.preload ?? []));
    }
    const v5 = M.squareV5;
    const files = v5 ? [v5.contract.layers.base, ...v5.contract.objects.map(o => o.sheet), ...v5.contract.windows.map(w => w.sheet)].map(f => `${v5.base}${f}`) : [];
    const names = ['Kecleon', 'Kecleon@0001', 'Chimecho', 'Persian', 'Chansey', 'Kangaskhan', 'Xatu', 'Ampharos', 'Snorlax', 'Pelipper', ...WALKERS.map(w => w.name)];
    const sprites = names.flatMap(n => Object.values(M.sprites[n]?.anims ?? {}).map(a => a.url));
    return { scenes, impacts: [], preload: [...files, ...sprites, ...crowd.preload(M), ...extra], vignette: false };
}
