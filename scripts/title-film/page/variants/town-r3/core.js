/**
 * Round 3 — "town-r3": the town-diorama, fixed and extended (owner review
 * 2026-10-02). Shared by the cuts built on it (town-final.js, town-v5/),
 * which differ in their PLAN (what interrupts the day, and when). Changes
 * from round 2's town-diorama.js (deleted with the other round-2 variants;
 * git history has it):
 *
 *   - Dusk falls earlier (PLAN.dusk) and Ampharos lights only once it has
 *     (PLAN.amph): his lamp used to come on in broad daylight.
 *   - Lit windows spill onto the dark rim around each opening instead of
 *     leaving a ring of black pixels (windowBlobs threshold, litCanvas rim).
 *   - Inserts (variants/town-r3/cards.js, magma.js) cover the town while
 *     its own clock keeps running underneath, so the day passes behind them.
 *   - The title is a seamless loop over the whole title song with a busy
 *     square (variants/town-r3/crowd.js).
 *
 * Original header follows.
 *
 * Round-2 variation "town-diorama" — Lamplight Square.
 *
 * One unbroken camera glide over the real Pokémon Square map (×3, nearest
 * pre-upscaled, pure translation: no zoom, no tilt) carries the town from
 * morning to dusk. Pelipper brings the day's letter to the Job Board while
 * Chikorita and Totodile walk in over the river bridge; on the song's build
 * the town's own painted windows light up one after another, spreading out
 * from Ampharos (the Lampkeeper) at the crossroads; the last light is the
 * lamp dot on the ı of "Online". The camera comes to rest at 16.0 on the
 * title pose, and from there the film IS the title screen (minus the
 * prompt and the footer, which only the title screen draws).
 *
 *   makeIntro(M) the 19.0 s film
 *   makeTitle(M) the title screen idling
 *   wordmark()   the settled logo for render.mjs --logo <variant>
 *
 * Both cuts draw through the same `Town` compose code. The title is the
 * film's state at film time 16.5 + t, plus Pelipper's periodic pass, the
 * prompt and the footer — so the white wash hides a cut onto the very same
 * frame.
 */

import { DIR, Sprite, clamp, crispCanvas, ease, el, image, lerp, rng, spring, turnDir, walkTime } from '../../engine.js';
import { W, H } from '../../kit.js';

// ---------------------------------------------------------------- constants

const MAP = 'feature/hub-world/5327.png';
const K = 3; // map px → screen px, fixed for the whole film
/**
 * Sprite sheets and the lit-window masks are pre-upscaled ×KS (nearest) and
 * shown at K/KS; at whole-pixel positions that is exactly the crisp ×K art.
 */
const KS = 6;
const PAPER_INK = '#2A1A33';
const CREAM = '#FFF4DC';

/**
 * The dusk grade, baked per pixel into a second copy of the map (and the
 * board) at build and cross-faded in — the title screen bakes the very same
 * image. Greens are desaturated and pushed toward a teal shadow, warm hues
 * keep their colour, everything goes through one violet multiply, and the
 * deepest shadows are lifted a touch toward blue so nothing crushes.
 */
const DUSK = {
    mul: [0x5a, 0x4a, 0x8c], a: 0.77,
    /** highlights compress harder than shadows: the pale road must not out-shine the windows */
    hiComp: 0.26,
    green: [0x3e, 0x3a, 0x6a], greenA: 0.35,
    desat: 0.86, warmSat: 1.12, greenSat: 0.62,
    lift: [5, 5, 14],
};
/** What the dusk bake does to an average sprite colour (per-sprite colour matrix). */
const DUSK_SPRITE = { mul: DUSK.mul, a: 0.62, sat: 0.9 };

/**
 * The camera: centre in map px along one quadratic Bézier. It comes to rest
 * at 12.4, before the lights; its last pixels are taken at a steady
 * `vEnd` (screen px/s, one whole-pixel step every ~2.5 frames) rather than
 * creeping, so the town is perfectly still for the whole lights-on sequence.
 */
const CAM = { p0: [344, 376], c: [440, 376], p2: [512, 340], t1: 1.97, tEnd: 12.4, vEnd: 24 };

/** Song grid (s). */
const B = { drop: 8.11, back: 9.08, amph: 12.46, build: [12.94, 13.42, 13.91, 14.39, 14.87, 15.36], chord: 15.84 };

/** Shopkeepers at their real stations (square-stations.ts), Idle facing S. */
const KEEPERS = [
    { name: 'Kecleon', x: 280, y: 237, seed: 11 },
    // his purple brother at the TM counter (square-stations.ts `tmshop`)
    { name: 'Kecleon@0001', x: 304, y: 237, seed: 18 },
    { name: 'Chimecho', x: 388, y: 264, seed: 12 },
    { name: 'Persian', x: 653, y: 259, seed: 13 },
    { name: 'Chansey', x: 773, y: 260, seed: 14 },
    { name: 'Kangaskhan', x: 324, y: 484, seed: 15 },
    { name: 'Xatu', x: 653, y: 476, seed: 16 },
    { name: 'Ampharos', x: 476, y: 340, seed: 17 },
];

/** The Job Board prop (hub-world.scene.ts: feet anchor 54/72). */
const BOARD = { x: 520, y: 390, feet: 54, native: 72, px: 48 };
/** Where the letter ends up, pinned on the board face (map px, centre). */
const PINNED = { x: 522, y: 371 };

/**
 * The buildings that light, in order of distance from Ampharos (476,340).
 * `seeds` are points inside the painting's own dark window/door openings
 * (flood-filled at build, darkest pixels only, inside `rect`); `pool` is the
 * warm light spilled on the ground in front of the door.
 */
const BUILDINGS = [
    { id: 'teal', at: B.build[0], rect: [338, 178, 438, 250], seeds: [[361, 217], [416, 217], [388, 238]], pool: [388, 254, 24] },
    { id: 'storage', at: B.build[1], rect: [292, 380, 358, 494], seeds: [[320, 395], [330, 395], [320, 402], [330, 402], [325, 462]], cap: 1400, pool: [324, 496, 26] },
    { id: 'dome', at: B.build[2], rect: [612, 372, 702, 446], seeds: [[632, 388], [640, 391], [652, 391], [664, 391], [676, 391], [652, 432]], pool: [652, 452, 24] },
    { id: 'green', at: B.build[2] + 0.12, rect: [604, 178, 702, 236], seeds: [[625, 200], [680, 200], [652, 222]], pool: [652, 242, 22] },
    { id: 'kecleon', at: B.build[3], rect: null, seeds: [], pool: [293, 232, 26] },
    { id: 'orangeSE', at: B.build[4], rect: [702, 398, 804, 466], seeds: [[721, 408], [781, 408], [748, 455]], pool: [748, 470, 22] },
    { id: 'orangeNE', at: B.build[5], rect: [756, 172, 856, 246], seeds: [[778, 192], [832, 192], [805, 238]], pool: [805, 254, 22] },
];
const IGNITE = 1.4;

/**
 * The town's own clock, per cut. `dusk` [from, to] is when the dusk grade
 * crosses (it used to be 11.5 → 15.4, which left Ampharos lit in daylight);
 * `amph` is when his lamp comes on; `build` is when each BUILDINGS entry
 * lights, in that table's order (all on beats or half-beats of the song).
 */
export const DEFAULT_PLAN = {
    dusk: [10.6, 14.4],
    /** night [from, to]: a deeper blue settling AFTER the dusk grade (null: none). */
    night: null,
    /** sunset [from, full]: an orange evening before the dusk grade turns it violet (null: none). */
    sunset: null,
    /** gold [from, full]: the golden-afternoon grade (default NOON.goldAt → goldFull). */
    gold: null,
    amph: 12.94,
    build: [13.42, 13.66, 13.91, 14.15, 14.39, 14.87, 15.36],
};

/** Bloom margin around a building's lit openings (map px). */
const BLOOM_PAD = 8;

/**
 * Grade strengths (tuned with signalstats on the 16.5 frame). `bloom`,
 * `glow` and `pool` are additive (one ADD layer: the light canvas).
 */
const GRADE = { duskLow: 0.3, rose: 0.34, haze: 0.08, pool: 0.4, glow: 0.36, bloom: 0.38, plaza: 0.2, amph: 0.42, night: 0.42, sunset: 0.4 };
/** The night multiply: a cool blue that takes the last warmth out of the dusk. */
const NIGHT = [0x46, 0x4c, 0x8c];

/** The afternoon: a golden multiply plus long shadows, from the 8.11 downbeat, visible by 10.5. */
const NOON = { goldAt: B.drop, goldFull: 10.5, gold: 0.34, warm: 0.3, shadow: 0.24 };

/** The final chord: the lamp-dot halo and the wave of light it sends out. */
const CHORD = { haloPeak: 420, haloRest: 260, alphaPeak: 0.55, alphaRest: 0.35, wave: 0.9, gain: 0.35, rise: 0.35, fall: 0.55 };

// ---------------------------------------------------------------- small maths

const smooth01 = (t, a, b, e = ease.inOutSine) => e(clamp((t - a) / (b - a)));

function quadBez(u) {
    const { p0, c, p2 } = CAM;
    const v = 1 - u;
    return [v * v * p0[0] + 2 * u * v * c[0] + u * u * p2[0], v * v * p0[1] + 2 * u * v * c[1] + u * u * p2[1]];
}

/** Arc-length table for the camera Bézier. */
const ARC = (() => {
    const n = 600;
    const len = [0];
    let prev = quadBez(0);
    for (let i = 1; i <= n; i++) {
        const p = quadBez(i / n);
        len.push(len[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
        prev = p;
    }
    return { n, len, total: len[n] };
})();

function bezAtArc(s) {
    const { n, len } = ARC;
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (len[m] < s) lo = m;
        else hi = m;
    }
    const f = len[hi] === len[lo] ? 0 : (s - len[lo]) / (len[hi] - len[lo]);
    return quadBez((lo + f) / n);
}

/**
 * Speed profile: a sine ramp from rest to vmax over 0–t1, then
 * vEnd + (vmax − vEnd)·(1 − 3s² + 2s³) down to vEnd at tEnd, then rest.
 * The last few pixels go by at a steady one-step-per-few-frames instead of
 * a decaying crawl of lone 1 px hops. Returns { p (0..1 of the arc), v (map px/s) }.
 */
function camProgress(t) {
    const { t1, tEnd } = CAM;
    const t2 = tEnd - t1;
    const ve = CAM.vEnd / K;
    const vmax = (ARC.total - (ve * t2) / 2) / ((t1 + t2) / 2);
    let S;
    let v;
    if (t <= 0) {
        S = 0;
        v = 0;
    } else if (t < t1) {
        S = vmax * (t / 2 - (t1 / (2 * Math.PI)) * Math.sin((Math.PI * t) / t1));
        v = (vmax * (1 - Math.cos((Math.PI * t) / t1))) / 2;
    } else if (t < tEnd) {
        const s = (t - t1) / t2;
        S = (vmax * t1) / 2 + t2 * (ve * s + (vmax - ve) * (s - s ** 3 + s ** 4 / 2));
        v = ve + (vmax - ve) * (1 - 3 * s * s + 2 * s ** 3);
    } else {
        S = ARC.total;
        v = 0;
    }
    return { p: Math.min(1, S / ARC.total), v };
}

/** The world translate (screen px) for film time t. */
function camera(t) {
    const { p, v } = camProgress(t);
    const [cx, cy] = bezAtArc(p * ARC.total);
    let tx = W / 2 - cx * K;
    let ty = H / 2 - cy * K;
    // The camera ALWAYS lands on whole screen pixels. Any sub-pixel offset
    // of ×3 pixel art — bilinear, sharp-bilinear or exact box coverage alike
    // — turns every edge into one half-tone pixel at half offsets and back
    // to crisp at whole ones: a ~5 Hz pulse in sharpness while the camera
    // creeps at under a pixel per frame (measured ±25 % Laplacian swing).
    // Whole-pixel steps keep the texture constant, the way a pixel-art game
    // scrolls; the film's 4× motion blur blends each step across its frame.
    tx = Math.round(tx);
    ty = Math.round(ty);
    return { tx, ty, cx, cy, v: v * K };
}

/** Catmull-Rom through points (uniform), sampled by arc length. */
function catmullPath(pts) {
    const P = [pts[0], ...pts, pts[pts.length - 1]];
    const seg = (i, u) => {
        const [a, b, c, d] = [P[i], P[i + 1], P[i + 2], P[i + 3]];
        const u2 = u * u;
        const u3 = u2 * u;
        return a.map((_, k) =>
            0.5 * (2 * b[k] + (-a[k] + c[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * u3),
        );
    };
    const samples = [];
    const per = 80;
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < per; j++) samples.push(seg(i, j / per));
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

// Pelipper's delivery: (x, y, height) in map px.
const PELI_PATH = catmullPath([
    [200, 300, 36],
    [330, 330, 34],
    [440, 360, 32],
    [521, 376, 30],
]);
const PELI_ARRIVE = 7.6;
/** Where the carried letter hangs (top-centre), relative to Pelipper's lifted feet, per facing. */
const LETTER_OFF = { e: [9, 0], se: [6, 1], s: [0, 2] };

function hexRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, p) {
    const A = hexRgb(a);
    const Bc = hexRgb(b);
    return `rgb(${A.map((v, i) => Math.round(lerp(v, Bc[i], p))).join(',')})`;
}

// ---------------------------------------------------------------- the dusk bake

/** Grade one RGBA buffer in place to dusk (see DUSK). */
function duskPixels(d) {
    const { mul, a, green, greenA, desat, warmSat, greenSat, lift, hiComp } = DUSK;
    const M = mul.map(c => 1 - a + (a * c) / 255);
    const G = green.map(c => c / 255);
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        let r = d[i];
        let g = d[i + 1];
        let b = d[i + 2];
        const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const gm = clamp((g - Math.max(r, b)) / 36); // green-dominant
        const warm = clamp((r - b) / 90) * clamp((r - g + 40) / 60) * (1 - gm); // reds, oranges, wood
        const sat = lerp(lerp(desat, warmSat, warm), greenSat, gm);
        r = L + (r - L) * sat;
        g = L + (g - L) * sat;
        b = L + (b - L) * sat;
        const ga = greenA * gm;
        r *= 1 - ga + ga * G[0];
        g *= 1 - ga + ga * G[1];
        b *= 1 - ga + ga * G[2];
        const sh = 1 - L / 255;
        const hc = 1 - hiComp * (L / 255) ** 2;
        d[i] = clamp(r * M[0] * hc + lift[0] * sh, 0, 255);
        d[i + 1] = clamp(g * M[1] * hc + lift[1] * sh, 0, 255);
        d[i + 2] = clamp(b * M[2] * hc + lift[2] * sh, 0, 255);
    }
}

/** A nearest ×k copy of `src` (an image or canvas), optionally graded at native size first. */
function gradedCrisp(src, k, grade) {
    const w = src.naturalWidth ?? src.width;
    const h = src.naturalHeight ?? src.height;
    const n = document.createElement('canvas');
    n.width = w;
    n.height = h;
    const nx = n.getContext('2d', { willReadFrequently: true });
    nx.drawImage(src, 0, 0);
    if (grade) {
        const id = nx.getImageData(0, 0, w, h);
        grade(id.data);
        nx.putImageData(id, 0, 0);
    }
    const c = document.createElement('canvas');
    c.width = w * k;
    c.height = h * k;
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = false;
    cx.drawImage(n, 0, 0, w * k, h * k);
    return c;
}

/** A soft radial light, pre-drawn once and stamped (additively) at any size. */
function glowStamp({ core = '#FFF3CF', mid = '#FFC766' } = {}) {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    rg.addColorStop(0, core);
    rg.addColorStop(0.38, mid);
    rg.addColorStop(0.66, 'rgba(255,170,80,0.35)');
    rg.addColorStop(1, 'rgba(255,158,69,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, S, S);
    return c;
}

/**
 * The bloom of a building's lit openings: the opening shapes blurred 1.5 and
 * 4 map px and tinted #FFC766, so a window glows past its own edges.
 */
function bloomCanvas(lit, pad) {
    const c = document.createElement('canvas');
    c.width = lit.width + pad * 2;
    c.height = lit.height + pad * 2;
    const g = c.getContext('2d');
    for (const [blur, alpha] of [[2, 1], [5, 0.75]]) {
        const t = document.createElement('canvas');
        t.width = c.width;
        t.height = c.height;
        const tg = t.getContext('2d');
        tg.filter = `blur(${blur * KS}px)`;
        tg.drawImage(lit, pad, pad);
        tg.filter = 'none';
        tg.globalCompositeOperation = 'source-in';
        tg.fillStyle = '#FFC766';
        tg.fillRect(0, 0, t.width, t.height);
        g.globalAlpha = alpha;
        g.globalCompositeOperation = 'lighter';
        g.drawImage(t, 0, 0);
    }
    return c;
}

// ---------------------------------------------------------------- sprites

/**
 * A sprite anchored the PMDCollab way: on the cell centre plus one
 * per-species constant (feet below centre, measured once from Idle facing
 * S). Every animation shares that anchor, so Idle → Walk → Hop never jumps.
 * Standing positions snap to the map's 3 px pixel grid.
 */
export class Actor {
    /** `only`: the animations this actor will use — each one is pre-upscaled ×KS, so a crowd must not take all nine. */
    constructor(parent, M, name, only = null) {
        this.name = name;
        const data = M.sprites[name];
        const anims = only ? Object.fromEntries(Object.entries(data?.anims ?? {}).filter(([k]) => only.includes(k))) : data?.anims;
        this.sprite = new Sprite(parent, { ...data, anims }, { scale: K, crisp: KS });
        this.sprite.box.style.willChange = 'auto';
        this.gain = null;
        this.feet = 4;
    }

    async ready() {
        await this.sprite.ready();
        const a = this.sprite.anim('Idle');
        const img = await image(a.url);
        const [fx, fy, , , w, h] = a.dirs[0][0];
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, fx, fy, w, h, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h).data;
        let bottom = h;
        for (let y = h - 1; y >= 0; y--) {
            let any = false;
            for (let xx = 0; xx < w; xx++) if (d[(y * w + xx) * 4 + 3] > 40) any = true;
            if (any) {
                bottom = y + 1;
                break;
            }
        }
        // Feet a pixel above the lowest opaque row (the shadow sits there).
        this.feet = bottom - 1 - a.fh / 2;
    }

    /** Draw with feet at map point (mx, my), lifted `lift` map px (flying). */
    draw(anim, dir, t, mx, my, { lift = 0, once = false, snap = true, opacity = 1, free = false } = {}) {
        const a = this.sprite.anim(anim);
        // A looping title plays every animation at a rate that fits a whole
        // number of its cycles into the loop (film time 16.5 is loop time 0),
        // so no sprite pops a frame where the loop joins. `free`: the caller
        // already passes a loop-safe time (a walk timed by distance).
        const L = this.town?.loop;
        if (L && a && !once && !free) {
            const cyc = a.durations.reduce((p, c) => p + c, 0) / 60;
            const n = Math.max(1, Math.round(L / cyc));
            t = (t - 16.5) * ((n * cyc) / L);
            t = ((t % (n * cyc)) + n * cyc) % (n * cyc);
        }
        const filter = this.town ? this.town.setGrade(this, (my - lift - 12) * K + this.town.gradeNow.ty, this.gain) : '';
        if (!a) return;
        const cx = mx * K;
        const cy = (my - lift - this.feet) * K;
        let left = cx - (a.fw * K) / 2;
        let top = cy - (a.fh * K) / 2;
        if (snap) {
            left = Math.round(left / K) * K;
            top = Math.round(top / K) * K;
        } else {
            left = Math.round(left);
            top = Math.round(top);
        }
        this.sprite.set(anim, dir, t, left + (a.fw * K) / 2, top + a.fh * K * 0.62, { scale: K, once, opacity, filter });
        // keep the sprite in the page's own paint (see Town.update): no 3D layer
        const b = this.sprite.box.style;
        b.transform = b.transform.replace(/translate3d\(([^,]+),([^,]+),[^)]*\)/, 'translate($1,$2)');
        // depth by feet, so a crowd overlaps the right way round (a town
        // with y-sorted props of its own — square v5 — gives the scale)
        b.zIndex = String(this.town?.zFor ? this.town.zFor(my) : 10 + Math.round(my));
    }
}

// ---------------------------------------------------------------- lit windows

/** Flood-fill the painting's darkest pixels from each seed inside `rect`: one blob per seed. */
function windowBlobs(data, mw, rect, seeds, cap = 600) {
    const [x0, y0, x1, y1] = rect;
    const lum = (x, y) => {
        const i = (y * mw + x) * 4;
        return (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    };
    const dark = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1 && lum(x, y) < 0.2;
    // the opening's dark rim: shadowed frame pixels the light spills onto
    const dim = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1 && lum(x, y) < 0.42;
    const taken = new Set();
    const blobs = [];
    for (const [sx, sy] of seeds) {
        let best = null;
        for (let r = 0; r <= 4 && !best; r++)
            for (let dy = -r; dy <= r && !best; dy++)
                for (let dx = -r; dx <= r && !best; dx++) if (dark(sx + dx, sy + dy)) best = [sx + dx, sy + dy];
        if (!best || taken.has(best[1] * mw + best[0])) continue;
        const stack = [best];
        const blob = new Set();
        while (stack.length && blob.size < cap) {
            const [x, y] = stack.pop();
            const key = y * mw + x;
            if (blob.has(key) || !dark(x, y)) continue;
            blob.add(key);
            stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }
        for (const k of blob) taken.add(k);
        let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1, ax = 0, ay = 0;
        for (const k of blob) {
            const x = k % mw;
            const y = (k / mw) | 0;
            bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y);
            ax += x; ay += y;
        }
        // Two rings outside the opening: dark rim pixels next to it catch the
        // light (ring 1 strongly, ring 2 faintly). Without them a lit window
        // sat inside a jagged ring of black pixels at dusk.
        const rim1 = new Set();
        const rim2 = new Set();
        const near = (set, out, test) => {
            for (const k of set) {
                const x = k % mw;
                const y = (k / mw) | 0;
                for (let dy = -1; dy <= 1; dy++)
                    for (let dx = -1; dx <= 1; dx++) {
                        const q = (y + dy) * mw + x + dx;
                        if (!blob.has(q) && !rim1.has(q) && !taken.has(q) && test(x + dx, y + dy)) out.add(q);
                    }
            }
        };
        near(blob, rim1, dim);
        near(rim1, rim2, (x, y) => dim(x, y) && lum(x, y) < 0.3);
        blobs.push({ set: blob, rim1, rim2, box: [bx0, by0, bx1, by1], c: [ax / blob.size + 0.5, ay / blob.size + 0.5], n: blob.size });
    }
    return blobs;
}

const LIT_RAMP = ['#E8913E', '#FFB955', '#FFD58A', '#FFE6A8'];
function rampAt(p) {
    const n = LIT_RAMP.length - 1;
    const i = Math.min(n - 1, Math.floor(p * n));
    return mixHex(LIT_RAMP[i], LIT_RAMP[i + 1], p * n - i);
}

/**
 * The lit openings of one building, as a ×3 canvas covering its rect: each
 * opening is warm amber under its lintel and brightest at its sill, so it
 * reads as lamplight inside, not a flat sticker.
 */
function litCanvas(blobs, mw, rect) {
    const [x0, y0, x1, y1] = rect;
    const c = document.createElement('canvas');
    c.width = (x1 - x0) * KS;
    c.height = (y1 - y0) * KS;
    const g = c.getContext('2d');
    for (const b of blobs) {
        const has = (x, y) => b.set.has(y * mw + x);
        const [, by0, , by1] = b.box;
        const hgt = Math.max(1, by1 - by0);
        for (const k of b.set) {
            const x = k % mw;
            const y = (k / mw) | 0;
            let p = (y - by0) / hgt;
            p = 0.3 + 0.7 * Math.sqrt(p);
            if (!has(x, y - 1)) p = Math.min(p, 0.2);
            else if (!has(x - 1, y) || !has(x + 1, y)) p *= 0.85;
            g.fillStyle = rampAt(clamp(p));
            g.fillRect((x - x0) * KS, (y - y0) * KS, KS, KS);
        }
        for (const [set, col, a] of [[b.rim1, '#D9853C', 0.78], [b.rim2, '#B8642A', 0.4]]) {
            g.globalAlpha = a;
            g.fillStyle = col;
            for (const k of set ?? []) {
                const x = k % mw;
                const y = (k / mw) | 0;
                g.fillRect((x - x0) * KS, (y - y0) * KS, KS, KS);
            }
            g.globalAlpha = 1;
        }
    }
    return c;
}

// ---------------------------------------------------------------- glow sprites

function radialDiv(parent, { r, core = '#FFF3CF', mid = '#FFC766', edge = 'rgba(255,158,69,0)', sy = 1 }) {
    const d = el('div', 'abs', parent, {
        width: `${r * 2}px`,
        height: `${r * 2}px`,
        borderRadius: '50%',
        background: `radial-gradient(closest-side, ${core} 0%, ${mid} 38%, rgba(255,170,80,0.35) 66%, ${edge} 100%)`,
        mixBlendMode: 'plus-lighter',
        opacity: '0',
        transform: sy !== 1 ? `scaleY(${sy})` : '',
    });
    return d;
}

// ---------------------------------------------------------------- the square's own animation

/**
 * The river and the flower beds, animated the way the game animates them
 * (owner 2026-10-02: "the water and flowers aren't being animated like they
 * are in the original hub world").
 *
 * - The river: district-water-mask.ts + district-water-shimmer.ts, ported.
 *   The lit cyan of the painting (SQUARE_RIVER's colour window) is kept,
 *   eroded 1 px off the shoreline, and 12 stationary frames fade its glints
 *   toward the flat surface colour at 6 fps, phase-scattered in 16 px cells.
 * - The beds: HUB_AMBIENT_PROPS (hub-ambient-props.ts) — the same strips at
 *   the same spots and rates (animated-objects.config.ts), centred on their
 *   point, each a frame out of phase with the last.
 *
 * Both are baked twice, day and dusk (duskPixels), and drawn into the ground
 * canvas, so the grade treats them exactly like the painting under them.
 */
const RIVER = { hue: [175, 215], minSat: 0.55, minL: 0.35, maxL: 0.95, minRegion: 64, surface: [0, 192, 248], fps: 6, frames: 12, min: 0.25, cell: 16 };
const BEDS = [
    ['Flowers_Town_1.Flip', 294, 272, 6], ['Flowers_Town_2.Flip', 333, 267, 6], ['Flowers_Town_3.Flip', 240, 245, 4],
    ['Flowers_Town_5.Flip', 245, 208, 4], ['Flowers_Town_4.Flip', 554, 368, 4], ['Flowers_Town_5.Flip', 506, 356, 4],
    ['Flowers_Town_1.Flip', 611, 305, 6], ['Flowers_Town_2.Flip', 683, 289, 6], ['Flowers_Town_4.Flip', 354, 484, 4],
    ['Flowers_Town_3.Flip', 815, 260, 4], ['Flowers_Town_1.Flip', 120, 368, 6], ['Assembly.Flip', 388, 300, 4],
];

function hsl(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const c = max - min;
    if (c === 0) return [0, 0, l];
    const s = l > 0.5 ? c / (2 - max - min) : c / (max + min);
    let h;
    if (max === rn) h = (gn - bn) / c + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / c + 2;
    else h = (rn - gn) / c + 4;
    return [h * 60, s, l];
}

/** The river mask (1 = animate), bounds and frames, baked ×K day and dusk. */
function bakeRiver(data, w, h) {
    let m = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const [hu, sa, li] = hsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
        if (hu >= RIVER.hue[0] && hu <= RIVER.hue[1] && sa >= RIVER.minSat && li >= RIVER.minL && li <= RIVER.maxL) m[i] = 1;
    }
    const er = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (m[p] && m[p - 1] && m[p + 1] && m[p - w] && m[p + w]) er[p] = 1;
    }
    m = er;
    // drop specks (regions under minRegion px)
    const seen = new Uint8Array(w * h);
    let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
    for (let s0 = 0; s0 < m.length; s0++) {
        if (!m[s0] || seen[s0]) continue;
        const st = [s0];
        seen[s0] = 1;
        const mem = [];
        while (st.length) {
            const p = st.pop();
            mem.push(p);
            const x = p % w;
            for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < m.length && m[q] && !seen[q]) { seen[q] = 1; st.push(q); }
        }
        if (mem.length < RIVER.minRegion) { for (const p of mem) m[p] = 0; continue; }
        for (const p of mem) { const x = p % w, y = (p / w) | 0; bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
    }
    if (bx1 < 0) return null;
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const day = [], dusk = [];
    for (let f = 0; f < RIVER.frames; f++) {
        const n = document.createElement('canvas');
        n.width = bw;
        n.height = bh;
        const nx = n.getContext('2d');
        const id = nx.createImageData(bw, bh);
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
            const px = bx0 + x, py = by0 + y, src = py * w + px;
            if (!m[src]) continue;
            const phase = Math.floor(px / RIVER.cell) * 7 + Math.floor(py / RIVER.cell) * 11;
            const wave = (1 + Math.cos(((f + phase) * 2 * Math.PI) / RIVER.frames)) / 2;
            const gain = RIVER.min + (1 - RIVER.min) * wave;
            const t = (y * bw + x) * 4;
            for (let c = 0; c < 3; c++) id.data[t + c] = RIVER.surface[c] + (data[src * 4 + c] - RIVER.surface[c]) * gain;
            id.data[t + 3] = 255;
        }
        nx.putImageData(id, 0, 0);
        day.push(gradedCrisp(n, K));
        dusk.push(gradedCrisp(n, K, duskPixels));
    }
    return { x: bx0, y: by0, w: bw, h: bh, day, dusk };
}

/** Frame `i` of `n` at `fps`, fitted to whole cycles when the title loops. */
function frameAt(t, fps, n, loop, phase = 0) {
    let f = fps;
    if (loop) {
        const cyc = n / fps;
        f = (Math.max(1, Math.round(loop / cyc)) * n) / loop;
    }
    return ((Math.floor(t * f) + phase) % n + n) % n;
}

// ---------------------------------------------------------------- the town

export class Town {
    constructor(M, plan = DEFAULT_PLAN) {
        this.M = M;
        this.plan = { ...DEFAULT_PLAN, ...plan };
    }

    async build(root) {
        const M = this.M;
        root.style.background = '#26402b';
        this.root = root;

        // --- ground world: map, board rim light, board (the pinned letter
        // rides in the sprite world), drawn into ONE screen-sized canvas each
        // frame at the camera's whole-pixel offset — the same single image
        // the title screen bakes.
        this.ground = el('div', 'abs', root, { width: `${W}px`, height: `${H}px` });
        const mapUrl = M.maps[MAP];
        this.mapK = await crispCanvas(mapUrl, K);
        const img = await image(mapUrl);
        const mw = img.naturalWidth;
        // the same map at dusk, graded per pixel (the title screen's image)
        this.mapDusk = gradedCrisp(img, K, duskPixels);
        this.groundCanvas = document.createElement('canvas');
        this.groundCanvas.width = W;
        this.groundCanvas.height = H;
        this.groundCanvas.className = 'smooth';
        Object.assign(this.groundCanvas.style, { position: 'absolute', left: '0', top: '0' });
        this.ground.appendChild(this.groundCanvas);
        this.gctx = this.groundCanvas.getContext('2d');

        const scratch = document.createElement('canvas');
        scratch.width = mw;
        scratch.height = img.naturalHeight;
        const sx = scratch.getContext('2d', { willReadFrequently: true });
        sx.drawImage(img, 0, 0);
        const data = sx.getImageData(0, 0, mw, img.naturalHeight).data;

        this.river = bakeRiver(data, mw, img.naturalHeight);
        this.beds = [];
        for (const [i, [key, bx, by, fps]] of BEDS.entries()) {
            const o = M.objects[key];
            if (!o) continue;
            const sheet = await image(o.url);
            this.beds.push({ o, x: bx, y: by, fps, n: o.perRow * (o.rows ?? 1), phase: i, day: gradedCrisp(sheet, K), dusk: gradedCrisp(sheet, K, duskPixels) });
        }

        this.lit = [];
        for (const b of BUILDINGS) {
            const entry = { b, canvas: null, glows: [], pool: null };
            if (b.rect) {
                const blobs = windowBlobs(data, mw, b.rect, b.seeds, b.cap);
                entry.canvas = litCanvas(blobs, mw, b.rect);
                entry.bloom = bloomCanvas(entry.canvas, BLOOM_PAD * KS);
                entry.centres = blobs.map(bl => [bl.c[0], bl.c[1], Math.sqrt(bl.n)]);
            } else entry.centres = [];
            this.lit.push(entry);
        }

        // Board (×4 nearest copy of the 72 px prop, shown at ×2: sharp-bilinear).
        const boardUrl = M.objects['Mission_Board.None'].url;
        const boardImg = await image(boardUrl);
        this.board = gradedCrisp(boardImg, 4);
        this.boardDusk = gradedCrisp(boardImg, 4, duskPixels);
        const bs = BOARD.px / BOARD.native; // map px per native px
        this.boardRect = [(BOARD.x - (BOARD.native / 2) * bs) * K, (BOARD.y - BOARD.feet * bs) * K, BOARD.native * bs * K];

        // --- sprite world: shadows, sprites, Pelipper, the letter
        this.sprites = el('div', 'abs', root, { width: '0', height: '0' });
        this.shadowLayer = el('div', 'abs', this.sprites);
        const shadow = (w = 14, h = 5) =>
            el('div', 'abs', this.shadowLayer, {
                width: `${w * K}px`,
                height: `${h * K}px`,
                borderRadius: '50%',
                background: 'radial-gradient(closest-side, rgba(22,34,26,0.5), rgba(22,34,26,0.4) 55%, rgba(22,34,26,0) 100%)',
            });
        // the afternoon's long shadows: the same ellipse, stretched 1.6×
        // away from the low sun (top-left), anchored at the feet
        const longShadow = (w, h) =>
            el('div', 'abs', this.shadowLayer, {
                width: `${w * K * 1.6}px`,
                height: `${h * K}px`,
                borderRadius: '50%',
                background: 'radial-gradient(closest-side, rgba(40,30,44,1), rgba(40,30,44,0.8) 55%, rgba(40,30,44,0) 100%)',
                transformOrigin: `${(w * K * 0.3).toFixed(1)}px 50%`,
                opacity: '0',
            });
        this.actors = {};
        this.shadows = {};
        this.longShadows = {};
        const add = (name, only = null) => {
            const big = name === 'Kangaskhan' || name === 'Ampharos';
            this.longShadows[name] = longShadow(big ? 20 : 16, 6);
            this.shadows[name] = shadow(big ? 20 : 16, 6);
            this.actors[name] = new Actor(this.sprites, M, name, only);
            this.actors[name].town = this;
        };
        for (const k of KEEPERS) add(k.name);
        for (const n of ['Psyduck', 'Eevee', 'Totodile', 'Chikorita']) add(n);
        for (const n of this.extraActors ?? []) if (!this.actors[n]) add(n, ['Idle', 'Walk']);
        this.shadows.Pelipper = shadow(18, 7);
        this.actors.Pelipper = new Actor(this.sprites, M, 'Pelipper');
        this.actors.Pelipper.town = this;
        await Promise.all(Object.values(this.actors).map(a => a.ready()));

        // The letter: 10×7 map px, a 1 px ink edge, a fold, a red wax seal
        // and a 1 px drop shadow, so it reads against Pelipper's white and
        // the cream board. Drawn at ×KS, shown at ×K (sharp-bilinear).
        const LW = 10;
        const LH = 7;
        this.letter = document.createElement('canvas');
        this.letter.width = (LW + 1) * KS;
        this.letter.height = (LH + 1) * KS;
        this.letter.className = 'smooth';
        const lg = this.letter.getContext('2d');
        const px = (x, y, w, h, c) => {
            lg.fillStyle = c;
            lg.fillRect(x * KS, y * KS, w * KS, h * KS);
        };
        px(1, 1, LW, LH, 'rgba(34,22,20,0.45)'); // drop shadow
        px(0, 0, LW, LH, '#3B2A22'); // ink edge
        px(1, 1, LW - 2, LH - 2, '#FBF1D8'); // paper
        px(1, LH - 3, LW - 2, 2, '#EAD3A6'); // lower half, a shade warmer
        // the envelope flap: a shallow V of ink-brown pixels
        for (const [x, y] of [[1, 1], [2, 2], [3, 3], [4, 3], [5, 3], [6, 3], [7, 2], [8, 1]]) px(x, y, 1, 1, '#B9936A');
        px(4, 3, 2, 2, '#C8302C'); // wax seal
        px(4, 3, 1, 1, '#E8584A');
        Object.assign(this.letter.style, {
            position: 'absolute',
            left: '0',
            top: '0',
            width: `${(LW + 1) * K}px`,
            height: `${(LH + 1) * K}px`,
            transformOrigin: `${(LW / 2) * K}px 0px`,
        });
        this.letterSize = [LW, LH];
        this.sprites.appendChild(this.letter);

        // --- grade (screen space, over the ground only). Dusk itself is the
        // baked map (drawGround); these are the light layers over it.
        const full = (style = {}) => el('div', 'abs', root, { width: `${W}px`, height: `${H}px`, ...style });
        // morning: a faint cool, fresh tint, so the afternoon's gold reads as a change
        this.gMorning = full({ background: '#EAF0FF', mixBlendMode: 'multiply' });
        this.gGold = full({ background: '#FFD39A', mixBlendMode: 'multiply' });
        // and the gold's glow in the highlights
        this.gWarm = full({ background: 'radial-gradient(ellipse 1500px 1100px at 15% 0%, #FFB45A 0%, rgba(255,180,90,0.6) 55%, rgba(255,180,90,0.25) 100%)', mixBlendMode: 'soft-light' });
        // dusk settles from the ground up: the lower town darkens a little
        // more, the top stays warmer for the wordmark
        this.gDuskLow = full({ background: 'linear-gradient(180deg, rgba(74,52,110,0) 0%, rgba(74,52,110,0) 30%, rgba(74,52,110,1) 100%)', mixBlendMode: 'multiply' });
        // the low western sun: a warm soft-light rim from the top-left
        this.gRose = full({ background: 'radial-gradient(circle 1200px at 0% 0%, #FF9A5A 0%, rgba(255,154,90,0.55) 45%, rgba(255,154,90,0) 100%)', mixBlendMode: 'soft-light' });
        // sunset: the low sun turns the whole town orange before dusk cools it
        this.gSunset = full({ background: 'linear-gradient(180deg, #FFB060 0%, #FF8A40 60%, #F06A3A 100%)', mixBlendMode: 'multiply', opacity: '0' });
        this.gSunGlow = full({ background: 'radial-gradient(ellipse 1700px 1100px at 8% 0%, #FFB04A 0%, rgba(255,140,60,0.7) 45%, rgba(255,120,60,0.2) 100%)', mixBlendMode: 'soft-light', opacity: '0' });
        this.gNight = full({ background: `rgb(${NIGHT.join(',')})`, mixBlendMode: 'multiply', opacity: '0' });

        // --- emissive world: the lit openings (over the grade, so dusk never
        // dulls them), then ONE additive light canvas — window bloom, window
        // glows, door pools, the plaza pool and Ampharos's back-glow — all
        // UNDER the sprites (a light never covers anyone). In Phaser this is
        // one ADD render texture.
        const screenCanvas = parent => {
            const c = document.createElement('canvas');
            c.width = W;
            c.height = H;
            c.className = 'smooth';
            Object.assign(c.style, { position: 'absolute', left: '0', top: '0' });
            parent.appendChild(c);
            return c;
        };
        this.litWorld = el('div', 'abs', root, { width: `${W}px`, height: `${H}px` });
        this.litCanvas = screenCanvas(this.litWorld);
        this.lctx = this.litCanvas.getContext('2d');
        this.lightCanvas = screenCanvas(root);
        this.lightCanvas.style.mixBlendMode = 'plus-lighter';
        this.lightCtx = this.lightCanvas.getContext('2d');
        this.stamps = {
            pool: glowStamp({ core: 'rgba(255,220,150,1)', mid: 'rgba(255,190,100,0.6)' }),
            window: glowStamp({ core: 'rgba(255,230,168,0.8)', mid: 'rgba(255,190,100,0.35)' }),
            plaza: glowStamp({ core: 'rgba(255,205,120,0.8)', mid: 'rgba(255,180,90,0.45)' }),
            amph: glowStamp({}),
        };
        for (const e of this.lit) {
            const [px0, py0, pr] = e.b.pool;
            e.pool = { x: px0, y: py0, r: pr, sy: 0.62 };
            // wider than round 2's (5–9 px): the soft glow is what lifts the
            // dark painted surround of a door or window out of pure black
            e.glows = e.centres.map(([cx, cy, sz]) => ({ x: cx, y: cy, r: Math.max(7, Math.min(16, sz * 1.3 + 4)) }));
        }
        const amph = KEEPERS.find(k => k.name === 'Ampharos');
        this.plazaPool = { x: amph.x + 10, y: amph.y - 14, r: 60, sy: 0.58 };
        this.amphGlow = { x: amph.x, y: amph.y - 16, r: 30 };
        // where each light sits on the resting screen, for the chord's wave
        const rest = camera(99);
        this.restCam = rest;
        for (const e of this.lit) e.screen = [e.pool.x * K + rest.tx, (e.pool.y - 12) * K + rest.ty];
        this.amphScreen = [amph.x * K + rest.tx, (amph.y - 16) * K + rest.ty];

        // --- over the sprites: only a faint rim of Ampharos's own light
        this.rim = el('div', 'abs', root, { width: '0', height: '0' });
        this.amphRim = radialDiv(this.rim, { r: 14 * K, core: 'rgba(255,240,200,1)', mid: 'rgba(255,200,110,0.5)' });
        this.amphRim.style.left = `${(amph.x - 14) * K}px`;
        this.amphRim.style.top = `${(amph.y - 18 - 14) * K}px`;

        this.haze = full({ height: '300px' });
        this.vigL = full({ width: '200px' });
        this.vigR = full({ width: '200px', left: `${W - 200}px` });
        this.vigB = full({ height: '160px', top: `${H - 160}px` });
        // a soft vignette that travels with the action through the day
        this.focus = full({});

        // breathing seeds (same in film hold and title)
        const r = rng(4242);
        this.breath = this.lit.map(() => ({ period: 2.2 + r() * 1.2, phase: r() }));

        // --- the gate-colour veil (frame 0 only)
        this.veil = full({ background: '#0b0d1c', opacity: '0' });

        // --- wordmark, with a faint warm wash under it once the lamp is lit
        this.wash = el('div', 'abs', root, {
            left: `${960 - 560}px`,
            top: `${250 - 230}px`,
            width: '1120px',
            height: '460px',
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, rgba(255,200,120,1) 0%, rgba(255,184,110,0.5) 50%, rgba(255,170,90,0) 100%)',
            mixBlendMode: 'screen',
            opacity: '0',
        });
        // the chord's lamplight swell: one soft warm ADD light round the
        // lamp dot that blooms out with the wave and is gone by ~17 s (film only)
        this.swell = el('div', 'abs', root, {
            width: '2400px',
            height: '1700px',
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, rgba(255,196,110,0.9) 0%, rgba(255,176,90,0.45) 40%, rgba(255,160,80,0.12) 75%, rgba(255,150,70,0) 100%)',
            mixBlendMode: 'plus-lighter',
            opacity: '0',
        });
        this.mark = new Wordmark(root);
        await this.mark.build();
        // the lamp's halo blends additively with the town, so it lives in
        // the scene root (the wordmark's own box would isolate the blend);
        // it sits under the letters, the dot on top of it
        const dp = this.mark.dotPos;
        this.swell.style.left = `${dp.x - 1200}px`;
        this.swell.style.top = `${dp.y - 850}px`;

        // Paint order, back to front. The grade multiplies only the ground;
        // the lit openings and the ground light sit over it (dusk never dulls
        // a lamp) and under the sprites (a light never covers anyone). The
        // sprites carry the same grade as a per-sprite colour matrix (below).
        for (const n of [this.ground, this.gMorning, this.gGold, this.gWarm, this.gDuskLow, this.gRose, this.gSunset, this.gSunGlow, this.gNight, this.litWorld, this.lightCanvas, this.swell,
            this.sprites, this.rim, this.haze, this.vigL, this.vigR, this.vigB, this.focus, this.veil, this.wash, this.mark.halo, this.mark.root]) root.appendChild(n);

        // One feColorMatrix per actor: the ground's multiply grade, evaluated
        // at that sprite's screen height, as a per-channel scale, then the
        // same saturation lift the ground gets.
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.style.position = 'absolute';
        root.appendChild(svg);
        const defs = document.createElementNS(NS, 'defs');
        svg.appendChild(defs);
        let fid = 0;
        this.gradeFor = obj => {
            const f = document.createElementNS(NS, 'filter');
            const id = `td-grade-${fid++}`;
            f.setAttribute('id', id);
            f.setAttribute('color-interpolation-filters', 'sRGB');
            f.setAttribute('x', '0');
            f.setAttribute('y', '0');
            f.setAttribute('width', '1');
            f.setAttribute('height', '1');
            const m = document.createElementNS(NS, 'feColorMatrix');
            m.setAttribute('type', 'matrix');
            f.appendChild(m);
            defs.appendChild(f);
            obj.gradeId = id;
            obj.gradeMatrix = m;
            obj.gradeKey = '';
        };
        for (const a of Object.values(this.actors)) this.gradeFor(a);
        this.gradeFor(this.letterGrade = {});
        this.letter.style.filter = `url(#${this.letterGrade.gradeId})`;
    }

    /** The ground grade's per-channel factor at screen height `sy` (sprites). */
    gradeFactor(sy) {
        const g = this.gradeNow;
        const f = [1, 1, 1];
        const mul = (col, a) => {
            if (a <= 0) return;
            for (let i = 0; i < 3; i++) f[i] *= 1 - a + a * (col[i] / 255);
        };
        mul([234, 240, 255], g.morning);
        mul([255, 211, 154], g.gold);
        mul(DUSK_SPRITE.mul, DUSK_SPRITE.a * g.dusk);
        mul([74, 52, 110], g.duskLow * clamp((sy / H - 0.3) / 0.7));
        mul(NIGHT, GRADE.night * (g.night ?? 0));
        mul([255, 160, 80], GRADE.sunset * (g.sun ?? 0));
        return f;
    }

    setGrade(obj, sy, gain = null) {
        const f = this.gradeFactor(sy);
        if (gain) for (let i = 0; i < 3; i++) f[i] *= gain[i];
        // saturate(s) ∘ diag(f), as in the SVG spec's saturate matrix
        const s = this.gradeNow.sat;
        const S = [
            [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
            [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
            [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
        ];
        const rows = S.map(row => `${(row[0] * f[0]).toFixed(3)} ${(row[1] * f[1]).toFixed(3)} ${(row[2] * f[2]).toFixed(3)} 0 0`);
        const key = rows.join(' ');
        if (key !== obj.gradeKey) {
            obj.gradeMatrix.setAttribute('values', `${key}  0 0 0 1 0`);
            obj.gradeKey = key;
        }
        return `url(#${obj.gradeId})`;
    }

    /**
     * The chord's light wave: a ring leaving the lamp dot at 15.84 and
     * crossing the town in CHORD.wave s (inOutSine). Each light it reaches
     * gains up to +35 % (rise CHORD.rise s outQuart, then settles).
     */
    waveGain(t, sx, sy) {
        const cu = t - B.chord;
        if (cu <= 0) return 1;
        const dp = this.mark.dotPos;
        const d = Math.hypot(sx - dp.x, sy - dp.y);
        const R = this.waveR ?? (this.waveR = 1500);
        // when the front (r = R·inOutSine(u)) reaches d
        const p = clamp(d / R);
        const reach = (Math.acos(1 - 2 * p) / Math.PI) * CHORD.wave;
        const u = cu - reach;
        if (u <= 0) return 1;
        const up = ease.outQuart(clamp(u / CHORD.rise));
        const down = 1 - ease.inOutSine(clamp((u - CHORD.rise) / CHORD.fall));
        return 1 + CHORD.gain * up * down;
    }

    /** Film time `t` (the title passes 16.5 + its own time). */
    update(t, { title = false, titleT = 0, loop = null } = {}) {
        // In a looping title every periodic motion is snapped to a whole
        // number of cycles per loop, so the last frame runs into the first.
        const q = p => (loop ? loop / Math.max(1, Math.round(loop / p)) : p);
        this.q = q;
        this.tNow = t;
        this.loop = loop;
        this.mark.q = q;
        // ---- camera
        const cam = camera(t);
        const tr = `translate(${cam.tx}px, ${cam.ty}px)`;
        for (const n of [this.sprites, this.rim]) n.style.transform = tr;

        // ---- grade: cool morning → golden afternoon (8.11, visible by
        // 10.5) → dusk (11.5 → 15.4, settled before the chord)
        const aft = smooth01(t, this.plan.gold?.[0] ?? NOON.goldAt, this.plan.gold?.[1] ?? NOON.goldFull);
        const dusk = smooth01(t, this.plan.dusk[0], this.plan.dusk[1]);
        const morning = 0.1 * (1 - aft);
        const goldNow = NOON.gold * aft * (1 - dusk) + 0.06 * dusk;
        this.gMorning.style.opacity = String(morning);
        this.gGold.style.opacity = String(goldNow);
        this.gWarm.style.opacity = String(NOON.warm * aft * (1 - dusk));
        this.gDuskLow.style.opacity = String(GRADE.duskLow * dusk);
        this.dusk = dusk;
        // sunset: up to full by plan.sunset[1], then handed to the dusk grade
        const sun = this.plan.sunset ? smooth01(t, this.plan.sunset[0], this.plan.sunset[1]) * (1 - smooth01(dusk, 0.35, 1)) : 0;
        this.gSunset.style.opacity = String(GRADE.sunset * sun);
        this.gSunGlow.style.opacity = String(0.85 * sun);
        this.sun = sun;
        const night = this.plan.night ? smooth01(t, this.plan.night[0], this.plan.night[1]) : 0;
        this.night = night;
        this.gNight.style.opacity = String(GRADE.night * night);
        this.gradeNow = { morning, gold: goldNow, dusk, night, sun, duskLow: GRADE.duskLow * dusk, sat: lerp(1, DUSK_SPRITE.sat, dusk) * (1 - 0.12 * night), ty: cam.ty };
        this.gRose.style.opacity = String(GRADE.rose * dusk);
        this.noonShadow = NOON.shadow * aft * (1 - smooth01(t, this.plan.dusk[0], this.plan.dusk[0] + 2));
        const hazeCol = dusk > 0 ? mixHex('#F6C28E', '#F6B48A', dusk) : mixHex('#FFF1D6', '#F6C28E', aft);
        const hazeA = dusk > 0 ? lerp(0.32, GRADE.haze, dusk) : lerp(0.3, 0.32, aft);
        const hazeH = lerp(260, 140, dusk);
        this.haze.style.height = `${hazeH}px`;
        this.haze.style.background = `linear-gradient(180deg, ${hazeCol} 0%, ${hazeCol} 20%, rgba(0,0,0,0) 100%)`;
        this.haze.style.opacity = String(hazeA);
        const vig = lerp(0.18, 0.34, dusk);
        this.vigL.style.background = `linear-gradient(90deg, rgba(42,26,51,${vig}) 0%, rgba(42,26,51,0) 100%)`;
        this.vigR.style.background = `linear-gradient(270deg, rgba(42,26,51,${vig}) 0%, rgba(42,26,51,0) 100%)`;
        this.vigB.style.background = `linear-gradient(0deg, rgba(42,26,51,${vig * 0.55}) 0%, rgba(42,26,51,0) 100%)`;
        this.updateFocus(t, cam);

        // ---- veil
        this.veil.style.opacity = String(0.7 * (1 - ease.outSine(clamp(t / 0.51))));

        // ---- the letter pins: a soft warm rim behind the board
        const pinAt = B.drop + 0.35;
        const rimUp = ease.outQuart(clamp((t - pinAt) / 0.6));
        const rimDown = 1 - ease.inOutSine(clamp((t - pinAt - 0.6) / 1.8));
        this.drawGround(cam, 0.25 * rimUp * rimDown, dusk);

        // ---- lights
        const hold = t - 16.5; // breathing starts here, in film and title alike
        const cu = t - B.chord;
        this.lit.forEach((e, i) => {
            const on = ease.outQuart(clamp((t - (this.plan.build[i] ?? e.b.at)) / IGNITE));
            const br = this.breath[i];
            const breathe = hold > 0 ? 0.925 + 0.075 * Math.cos((2 * Math.PI * hold) / q(br.period)) : 1;
            e.on = on;
            e.a = on * breathe;
            e.gain = title ? 1 : this.waveGain(t, e.screen[0], e.screen[1]);
        });
        this.drawLit(cam);
        const amphOn = ease.outQuart(clamp((t - this.plan.amph) / 1.0));
        const amphBreath = hold > 0 ? 0.88 + 0.12 * Math.cos((2 * Math.PI * hold) / q(2.4)) : 1;
        const amphGain = title ? 1 : this.waveGain(t, this.amphScreen[0], this.amphScreen[1]);
        this.amphA = amphOn * amphBreath * amphGain;
        this.drawLight(cam);
        this.amphRim.style.opacity = String(0.15 * amphOn);
        // Ampharos is lit by his own lamp: a gain, no offset, so his ink
        // outline stays black.
        const ag = 1 + 0.12 * amphOn;
        this.actors.Ampharos.gain = [ag, ag, 1 + 0.03 * amphOn];

        // ---- the chord's lamplight swell (film only): blooms out with the
        // wave, peaks ~16.2, gone by ~17
        const sw = title || cu <= 0 ? 0 : ease.outQuart(clamp(cu / 0.36)) * (1 - ease.inOutSine(clamp((cu - 0.36) / 0.55)));
        this.swell.style.opacity = String(0.2 * sw);
        this.swell.style.transform = `scale(${(0.55 + 0.45 * ease.outQuart(clamp(cu / 0.9))).toFixed(4)})`;

        // ---- sprites
        this.drawActors(t, cam);
        // Pelipper's title-screen pass replaces the film's delivery.
        if (title) this.drawTitlePelipper(titleT);

        // ---- wordmark
        const lit = spring(cu, 1.4, 0.9);
        this.wash.style.opacity = String(0.18 * clamp(lit));
        this.mark.update(t, title);
    }

    /** Map, rim light and board at the camera's whole-pixel offset. */
    drawGround(cam, rim, dusk) {
        const g = this.gctx;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'low';
        g.globalAlpha = 1;
        g.setTransform(1, 0, 0, 1, cam.tx, cam.ty);
        if (dusk < 0.999) g.drawImage(this.mapK, 0, 0);
        if (dusk > 0.001) {
            g.globalAlpha = dusk;
            g.drawImage(this.mapDusk, 0, 0);
            g.globalAlpha = 1;
        }
        this.drawAmbient(g, dusk);
        if (rim > 0.001) {
            const cx = BOARD.x * K;
            const cy = (BOARD.y - 22) * K;
            const rg = g.createRadialGradient(cx, cy, 0, cx, cy, 44 * K);
            rg.addColorStop(0, 'rgba(255,226,160,0.9)');
            rg.addColorStop(0.38, 'rgba(255,196,110,0.5)');
            rg.addColorStop(0.66, 'rgba(255,170,80,0.18)');
            rg.addColorStop(1, 'rgba(255,158,69,0)');
            g.save();
            g.globalAlpha = rim;
            g.globalCompositeOperation = 'lighter';
            g.translate(cx, cy);
            g.scale(1, 0.8);
            g.translate(-cx, -cy);
            g.fillStyle = rg;
            g.fillRect(cx - 44 * K, cy - 44 * K, 88 * K, 88 * K);
            g.restore();
        }
        const [bx, by, bw] = this.boardRect;
        if (dusk < 0.999) g.drawImage(this.board, bx, by, bw, bw);
        if (dusk > 0.001) {
            g.globalAlpha = dusk;
            g.drawImage(this.boardDusk, bx, by, bw, bw);
            g.globalAlpha = 1;
        }
    }

    /** The river's shimmer and the flower beds, day and dusk crossfaded like the map. */
    drawAmbient(g, dusk) {
        const t = this.tNow ?? 0;
        const L = this.loop;
        const lt = L ? t - 16.5 : t;
        const both = (dayImg, duskImg, sx, sy, sw, sh, dx, dy, dw, dh) => {
            if (dusk < 0.999) g.drawImage(dayImg, sx, sy, sw, sh, dx, dy, dw, dh);
            if (dusk > 0.001) {
                g.globalAlpha = dusk;
                g.drawImage(duskImg, sx, sy, sw, sh, dx, dy, dw, dh);
                g.globalAlpha = 1;
            }
        };
        g.imageSmoothingEnabled = false;
        if (this.river) {
            const r = this.river;
            const f = frameAt(lt, RIVER.fps, RIVER.frames, L);
            const d = r.day[f];
            both(d, r.dusk[f], 0, 0, d.width, d.height, r.x * K, r.y * K, d.width, d.height);
        }
        for (const b of this.beds) {
            const f = frameAt(lt, b.fps, b.n, L, b.phase);
            const col = f % b.o.perRow;
            const row = Math.floor(f / b.o.perRow);
            const fw = b.o.fw * K;
            const fh = b.o.fh * K;
            both(b.day, b.dusk, col * fw, row * fh, fw, fh, Math.round((b.x - b.o.fw / 2) * K), Math.round((b.y - b.o.fh / 2) * K), fw, fh);
        }
        g.imageSmoothingEnabled = true;
    }

    /** The lit openings, the same way (over the grade, under the sprites). */
    drawLit(cam) {
        const g = this.lctx;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, W, H);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'low';
        g.setTransform(1, 0, 0, 1, cam.tx, cam.ty);
        for (const e of this.lit) {
            if (!e.canvas || !(e.on > 0.001)) continue;
            const [x0, y0, x1, y1] = e.b.rect;
            g.globalAlpha = e.on;
            g.drawImage(e.canvas, x0 * K, y0 * K, (x1 - x0) * K, (y1 - y0) * K);
        }
        g.globalAlpha = 1;
    }

    /** The additive light layer: bloom, window glows, door pools, the plaza and Ampharos. */
    drawLight(cam) {
        const g = this.lightCtx;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, W, H);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'medium';
        g.setTransform(1, 0, 0, 1, cam.tx, cam.ty);
        g.globalCompositeOperation = 'lighter';
        const stamp = (img, { x, y, r, sy = 1 }, a, grow = 1) => {
            if (!(a > 0.002)) return;
            g.globalAlpha = clamp(a);
            const rx = r * K * grow;
            const ry = rx * sy;
            g.drawImage(img, x * K - rx, y * K - ry, rx * 2, ry * 2);
        };
        for (const e of this.lit) {
            const a = e.a * e.gain;
            if (!(e.on > 0.001)) continue;
            stamp(this.stamps.pool, e.pool, GRADE.pool * a, 1 + 0.1 * (e.gain - 1));
            for (const w of e.glows) stamp(this.stamps.window, w, GRADE.glow * a);
            if (e.bloom) {
                const [x0, y0, x1, y1] = e.b.rect;
                g.globalAlpha = clamp(GRADE.bloom * a * (1 + 1.5 * (e.gain - 1)));
                g.drawImage(e.bloom, (x0 - BLOOM_PAD) * K, (y0 - BLOOM_PAD) * K, (x1 - x0 + 2 * BLOOM_PAD) * K, (y1 - y0 + 2 * BLOOM_PAD) * K);
            }
        }
        stamp(this.stamps.plaza, this.plazaPool, GRADE.plaza * this.amphA);
        stamp(this.stamps.amph, this.amphGlow, GRADE.amph * this.amphA);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
    }

    /**
     * A soft 12 % vignette that travels with the day's action — the
     * walkers, then Pelipper over the board, then the walkers arriving —
     * and hands over to the dusk vignettes as the lights come up.
     */
    updateFocus(t, cam) {
        const fade = 1 - smooth01(t, 11.0, 13.4);
        if (fade <= 0) {
            this.focus.style.opacity = '0';
            return;
        }
        const walkers = [lerp(120, 420, clamp(t / 12.36)), 320];
        const board = [512, 372];
        const w = smooth01(t, 2.5, 6.5) * (1 - smooth01(t, 8.6, 11.2));
        const mx = lerp(walkers[0], board[0], w);
        const my = lerp(walkers[1], board[1], w);
        const x = clamp(mx * K + cam.tx, 420, W - 420);
        const y = clamp(my * K + cam.ty, 300, H - 300);
        this.focus.style.opacity = String(fade);
        this.focus.style.background = `radial-gradient(ellipse 1050px 720px at ${x.toFixed(1)}px ${y.toFixed(1)}px, rgba(42,26,51,0) 0%, rgba(42,26,51,0) 35%, rgba(42,26,51,0.12) 100%)`;
    }

    drawActors(t, cam) {
        void cam;
        const A = this.actors;
        const S = this.shadows;
        const putShadow = (name, mx, my, sc = 1, op = 1) => {
            const s = S[name];
            const w = parseFloat(s.style.width);
            const h = parseFloat(s.style.height);
            s.style.transform = `translate(${Math.round(mx * K - w / 2)}px, ${Math.round(my * K - h / 2)}px) scale(${sc})`;
            s.style.opacity = String(op);
            this.putLongShadow(name, mx, my);
        };
        // keepers: native Idle with seeded phases
        for (const k of KEEPERS) {
            const ph = rng(k.seed)() * 3;
            A[k.name].draw('Idle', DIR.S, t + ph, k.x, k.y);
            putShadow(k.name, k.x, k.y);
        }

        // Psyduck and Eevee at the board's flanks
        const ps = { x: 494, y: 389 };
        const ev = { x: 547, y: 389 };
        const lookUp = 4.9;
        const pd = t < B.back ? turnDir(DIR.E, DIR.N, t, lookUp) : turnDir(DIR.N, DIR.E, t, B.back);
        const ed = t < B.back ? turnDir(DIR.W, DIR.N, t, lookUp) : turnDir(DIR.N, DIR.W, t, B.back);
        const hop = t >= B.drop && t < B.drop + 0.4;
        A.Psyduck.draw(hop ? 'Hop' : 'Idle', pd, hop ? t - B.drop : t + 0.37, ps.x, ps.y, { once: hop });
        A.Eevee.draw(hop ? 'Hop' : 'Idle', ed, hop ? t - B.drop : t + 0.11, ev.x, ev.y, { once: hop });
        putShadow('Psyduck', ps.x, ps.y);
        putShadow('Eevee', ev.x, ev.y);

        // Chikorita and Totodile walk in over the bridge
        this.drawWalker('Chikorita', t, 128, 432, 318, 0.0);
        this.drawWalker('Totodile', t, 101, 404, 323, 0.0);

        // Pelipper's delivery
        this.drawPelipper(t);
    }

    /** The afternoon long shadow from the feet toward the lower right. */
    putLongShadow(name, mx, my) {
        const s = this.longShadows[name];
        if (!s) return;
        const a = this.noonShadow ?? 0;
        if (a <= 0.002) {
            s.style.opacity = '0';
            return;
        }
        const w = parseFloat(s.style.width);
        const h = parseFloat(s.style.height);
        s.style.transform = `translate(${Math.round(mx * K - (w * 0.3) / 1.6)}px, ${Math.round(my * K - h / 2)}px) rotate(24deg)`;
        s.style.opacity = String(a);
    }

    drawWalker(name, t, x0, x1, y, lag) {
        const A = this.actors[name];
        const stopAt = 12.36;
        const dec = 0.9;
        const dist = x1 - x0;
        const v = dist / (stopAt - dec / 2); // constant speed, then a linear stop
        const tt = t - lag;
        let d;
        if (tt < stopAt - dec) d = v * Math.max(0, tt);
        else if (tt < stopAt) {
            const u = tt - (stopAt - dec);
            d = v * (stopAt - dec) + v * u - (v / (2 * dec)) * u * u;
        } else d = dist;
        const x = x0 + d;
        const walking = tt < stopAt;
        if (walking) {
            const wt = walkTime(A.sprite.anim('Walk'), d, 1, 24);
            A.draw('Walk', DIR.E, wt, x, y, { snap: false });
        } else if (name === 'Chikorita') {
            A.draw('Idle', turnDir(DIR.E, DIR.S, t, B.build[5]), t - stopAt + 0.2, x, y);
        } else {
            // Totodile's native Idle is a big squash-and-twist dance; on the
            // calm hold he turns SE (toward the camera and Ampharos) and keeps
            // to his upright first frame, with a small crouch-breath every 2.6 s.
            const dir = turnDir(DIR.E, DIR.SE, t, stopAt + 0.15);
            const P = this.q ? this.q(2.6) : 2.6;
            const k = (((t - stopAt - 0.9) % P) + P) % P;
            A.draw('Idle', dir, k < P - 0.1 ? 0.1 : 31 / 60, x, y, { free: true });
        }
        const s = this.shadows[name];
        const w = parseFloat(s.style.width);
        const h = parseFloat(s.style.height);
        s.style.transform = `translate(${Math.round(x * K - w / 2)}px, ${Math.round(y * K - h / 2)}px)`;
        this.putLongShadow(name, x, y);
    }

    drawPelipper(t) {
        const P = this.actors.Pelipper;
        const s = this.shadows.Pelipper;
        const flapT = t * (44 / 60 / 0.976); // 2-beat flap
        let gx;
        let gy;
        let hgt;
        let dir = DIR.E;
        let visible = true;
        if (t < B.drop) {
            const p = ease.outSine(clamp(t / PELI_ARRIVE));
            [gx, gy, hgt] = PELI_PATH(p);
            // a gentle hover bob once it has arrived
            const hov = clamp((t - PELI_ARRIVE + 1.2) / 1.2);
            hgt += Math.sin((t - PELI_ARRIVE) * Math.PI * 2 / 0.976) * 0.8 * hov;
            if (t > 6.2) dir = turnDir(DIR.E, DIR.S, t, 6.4, 0.12);
        } else {
            const u = t - B.drop;
            const climb = ease.outSine(clamp(u / 1.7));
            const go = ease.inOutSine(clamp((u - 0.25) / 3.1));
            [gx, gy] = [lerp(521, 790, go), lerp(376, 168, go)];
            hgt = lerp(30, 64, climb);
            // S → SE → E → NE, each pose held ~10 frames
            dir = turnDir(DIR.S, DIR.NE, t, B.drop + 0.3, 0.17);
            if (u > 3.6) visible = false;
        }
        if (!visible) {
            this.actors.Pelipper.sprite.box.style.opacity = '0';
            s.style.opacity = '0';
        } else {
            P.draw('Walk', dir, flapT, gx, gy, { lift: hgt, snap: false });
            const w = parseFloat(s.style.width);
            const h = parseFloat(s.style.height);
            // softer and smaller with altitude, gone by ~50 map px up (before
            // Pelipper leaves the frame)
            const sc = 1 - 0.35 * clamp((hgt - 34) / 20);
            s.style.transform = `translate(${Math.round(gx * K - w / 2)}px, ${Math.round(gy * K - h / 2)}px) scale(${sc.toFixed(3)})`;
            s.style.opacity = String(0.78 * (1 - smooth01(hgt, 37, 50)));
        }

        // The letter: under the bill until the drop, then falls onto the board.
        const L = this.letter;
        const hold = tt => {
            const [px, py, ph] = PELI_PATH(ease.outSine(clamp(tt / PELI_ARRIVE)));
            const bob = Math.sin(((tt - PELI_ARRIVE) * Math.PI * 2) / 0.976) * 0.8 * clamp((tt - PELI_ARRIVE + 1.2) / 1.2);
            const d = tt > 6.2 ? turnDir(DIR.E, DIR.S, tt, 6.4, 0.12) : DIR.E;
            // hangs from the bill tip, below the white body
            const off = { [DIR.E]: [LETTER_OFF.e[0], LETTER_OFF.e[1]], [DIR.SE]: [LETTER_OFF.se[0], LETTER_OFF.se[1]], [DIR.S]: [LETTER_OFF.s[0], LETTER_OFF.s[1]] }[d] ?? LETTER_OFF.e;
            return [px + off[0], py - ph - bob + off[1]];
        };
        const [LW, LH] = this.letterSize;
        let lx;
        let ly;
        // a slight swing while it is carried (±8° on two beats), so the eye
        // finds it early; it settles as it falls
        let swing = Math.sin((2 * Math.PI * (t - 0.02)) / 0.976) * 8;
        if (t < B.drop) [lx, ly] = hold(t);
        else {
            const [hx, hy] = hold(B.drop - 1e-3);
            const u = ease.inQuad(clamp((t - B.drop) / 0.35));
            lx = lerp(hx, PINNED.x, u);
            ly = lerp(hy, PINNED.y - LH / 2, u);
            const sw0 = Math.sin((2 * Math.PI * (B.drop - 0.02)) / 0.976) * 8;
            swing = sw0 * (1 - ease.outQuad(clamp((t - B.drop) / 0.35)));
        }
        L.style.transform = `translate(${Math.round((lx - LW / 2) * K)}px, ${Math.round(ly * K)}px) rotate(${swing.toFixed(2)}deg)`;
        this.setGrade(this.letterGrade, ly * K + this.gradeNow.ty);
        // Once pinned it belongs to the board (drawn under the sprites).
        L.style.zIndex = t >= B.drop + 0.35 ? '0' : '5';
    }

    drawTitlePelipper(T) {
        // One pass every 30 s, the first shortly after the title appears.
        const P = this.actors.Pelipper;
        const s = this.shadows.Pelipper;
        const first = 0.5;
        const cyc = T - first;
        const L = this.loop ?? 30;
        const k = (((cyc % L) + L) % L);
        const dur = 14;
        if (k < 0 || k > dur) {
            P.sprite.box.style.opacity = '0';
            s.style.opacity = '0';
            return;
        }
        // screen (2020,600) → (−100,560); its shadow on the ground 108 px
        // below, graded with the town like every other actor
        const sx = lerp(2020, -100, k / dur);
        const sy = lerp(600, 560, k / dur);
        const cam = camera(99);
        const lift = 36;
        const gx = (sx - cam.tx) / K;
        const gy = (sy + lift * K - cam.ty) / K;
        P.draw('Walk', DIR.W, T + 0.3, gx, gy, { lift, snap: false });
        const w = parseFloat(s.style.width);
        const h = parseFloat(s.style.height);
        s.style.transform = `translate(${Math.round(gx * K - w / 2)}px, ${Math.round(gy * K - h / 2)}px) scale(1.15)`;
        s.style.opacity = '0.6';
    }
}

// ---------------------------------------------------------------- wordmark

/**
 * 'PMD Online, with a lamp for a dot.' Bricolage Grotesque, cream with an
 * ink contour and a hard sticker drop (layered copies, so the contour never
 * eats the fill). Laid out in 1920×1080 design space, centred on x = 960.
 */
const WM = {
    cx: 960,
    pmd: { size: 228, base: 256, weight: 800, stretch: 75, track: -0.01, stroke: 16, drop: 7 },
    online: { size: 80, base: 356, weight: 650, stretch: 100, track: 0.14, stroke: 11, drop: 5 },
    by: { size: 28, base: 404, weight: 500, stretch: 90, track: 0.08, stroke: 4, drop: 2 },
    dot: 22,
};

function fontAscent(spec) {
    const c = document.createElement('canvas').getContext('2d');
    c.font = `${spec.weight} ${spec.size}px Display`;
    const m = c.measureText('PMDOnlby');
    return { asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent };
}

export class Wordmark {
    constructor(parent, { dx = 0, dy = 0 } = {}) {
        // no transform unless one is needed: a transformed box would isolate
        // the halo's additive blend from the town under it
        this.root = el('div', 'abs', parent, { width: `${W}px`, height: `${H}px`, ...(dx || dy ? { transform: `translate(${dx}px, ${dy}px)` } : {}) });
    }

    line(text, spec, { perLetter = false } = {}) {
        const { asc, desc } = fontAscent(spec);
        const lh = asc + desc;
        const wrap = el('div', 'abs', this.root, {
            left: '0',
            width: `${W}px`,
            top: `${spec.base - asc}px`,
            height: `${lh}px`,
            textAlign: 'center',
            whiteSpace: 'nowrap',
        });
        const base = {
            fontFamily: 'Display',
            fontSize: `${spec.size}px`,
            fontWeight: String(spec.weight),
            fontStretch: `${spec.stretch}%`,
            letterSpacing: `${spec.track}em`,
            lineHeight: `${lh}px`,
            fontKerning: 'normal',
        };
        const units = perLetter ? [...text] : [text];
        const spans = units.map(u => {
            const cell = el('span', '', wrap, { position: 'relative', display: 'inline-block', ...base });
            const mk = (style, txt = u) => {
                const s = el('span', '', cell, { position: 'absolute', left: '0', top: '0', ...base, ...style });
                s.textContent = txt;
                return s;
            };
            if (spec.drop) mk({ color: PAPER_INK, WebkitTextStroke: `${spec.stroke}px ${PAPER_INK}`, transform: `translateY(${spec.drop}px)` });
            mk({ color: PAPER_INK, WebkitTextStroke: `${spec.stroke}px ${PAPER_INK}` });
            const front = el('span', '', cell, { position: 'relative', ...base, color: spec.color ?? CREAM });
            front.textContent = u;
            cell.front = front;
            cell.mk = mk;
            return cell;
        });
        return { wrap, spans };
    }

    async build() {
        await document.fonts.load(`800 200px Display`);
        this.pmd = this.line('PMD', WM.pmd, { perLetter: true });
        this.online = this.line('Onlıne', WM.online, { perLetter: true });
        // No byline: the title screen places "by brotherbill" itself, in code
        // (owner 2026-10-02), so the film and the logo carry only the mark.
        // the lamp dot over the ı stem
        const iCell = this.online.spans[3];
        const r = iCell.getBoundingClientRect();
        const rootR = this.root.getBoundingClientRect();
        const cx = r.left - rootR.left + r.width / 2 - (WM.online.track * WM.online.size) / 2;
        const cy = WM.online.base - WM.online.size * 0.7;
        const d = WM.dot;
        this.dotPos = { x: cx, y: cy };
        // the lamp's warm light spilling onto the facing edges of the letters
        // nearest it (the underside of PMD, the top of Online): a second fill
        // over the cream, clipped to the glyphs, a radial falloff from the dot
        this.spill = [];
        for (const cell of [...this.pmd.spans, ...this.online.spans]) {
            const cr = cell.getBoundingClientRect();
            const rx = cx - (cr.left - rootR.left);
            const ry = cy - (cr.top - rootR.top);
            if (Math.hypot(Math.max(0, Math.abs(rx - cr.width / 2) - cr.width / 2), Math.max(0, Math.abs(ry - cr.height / 2) - cr.height / 2)) > 120) continue;
            const sp = cell.mk({
                color: 'transparent',
                background: `radial-gradient(circle 150px at ${rx.toFixed(1)}px ${ry.toFixed(1)}px, rgba(255,186,84,0.95) 0%, rgba(255,196,100,0.6) 30%, rgba(255,214,140,0.22) 62%, rgba(255,220,150,0) 100%)`,
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                opacity: '0',
            });
            this.spill.push(sp);
        }
        // the lamp's halo (an ADD light): springs to ~420 px on the chord,
        // settles to ~260 px on the title
        const HR = CHORD.haloPeak / 2;
        this.halo = el('div', 'abs', this.root, {
            left: `${cx - HR}px`,
            top: `${cy - HR}px`,
            width: `${HR * 2}px`,
            height: `${HR * 2}px`,
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, rgba(255,236,170,1) 0%, rgba(255,204,110,0.78) 18%, rgba(255,176,84,0.4) 45%, rgba(255,150,60,0.12) 75%, rgba(255,150,60,0) 100%)',
            mixBlendMode: 'plus-lighter',
            opacity: '0',
        });
        this.dotRing = el('div', 'abs', this.root, {
            left: `${cx - d / 2 - 3}px`,
            top: `${cy - d / 2 - 3}px`,
            width: `${d + 6}px`,
            height: `${d + 6}px`,
            borderRadius: '50%',
            background: PAPER_INK,
            boxShadow: `0 ${WM.online.drop}px 0 ${PAPER_INK}`,
        });
        this.dotUnlit = el('div', 'abs', this.root, {
            left: `${cx - d / 2}px`,
            top: `${cy - d / 2}px`,
            width: `${d}px`,
            height: `${d}px`,
            borderRadius: '50%',
            background: '#6B4E3A',
        });
        this.dotLit = el('div', 'abs', this.root, {
            left: `${cx - d / 2}px`,
            top: `${cy - d / 2}px`,
            width: `${d}px`,
            height: `${d}px`,
            borderRadius: '50%',
            background: 'radial-gradient(circle at 45% 40%, #FFFDF2 0 30%, #FFD36E 58%, #F49A3A 100%)',
            opacity: '0',
        });
    }

    /**
     * Film time t (settled from ~17.2 on). `hold` is the clock the lamp-dot
     * breathes on (default: from 16.5); a film that hands over to a looping
     * title passes the title's own loop time, so the breath runs on through
     * the cut.
     */
    update(t, title = false, hold = t - 16.5) {
        const P0 = 14.39;
        this.pmd.spans.forEach((c, i) => {
            const p = ease.outQuart(clamp((t - P0 - i * 0.1) / 1.0));
            c.style.opacity = String(p);
            c.style.transform = `translateY(${(1 - p) * 12}px)`;
        });
        const on = ease.inOutSine(clamp((t - 14.87) / 0.73));
        this.online.wrap.style.opacity = String(on);
        const dotSettle = on;
        this.dotRing.style.opacity = String(dotSettle);
        this.dotUnlit.style.opacity = String(dotSettle);
        // `dotAt`: a cut that lights the dot on another note than the chord sets it (town-v5/intro.js).
        const chord = this.dotAt ?? B.chord;
        const lit = ease.outQuart(clamp((t - chord) / 0.6));
        const q = this.q ?? (p => p);
        const breathe = hold > 0 ? 0.95 + 0.05 * Math.cos((2 * Math.PI * hold) / q(2.4)) : 1;
        this.dotLit.style.opacity = String(lit * breathe);
        for (const s of this.spill) s.style.opacity = String(lit * breathe);
        // the halo springs out with the chord (f 1.2, z 0.9) and settles to
        // its title size and strength; the title holds the settled value
        const cu = t - chord;
        const sp = title ? 1 : spring(cu, 1.2, 0.9);
        const settle = title ? 1 : ease.inOutSine(clamp((cu - 0.4) / 1.0));
        const size = sp * lerp(CHORD.haloPeak, CHORD.haloRest, settle);
        const hb = hold > 0 ? 0.9 + 0.1 * Math.cos((2 * Math.PI * hold) / q(2.4)) : 1;
        const alpha = clamp(sp) * lerp(CHORD.alphaPeak, CHORD.alphaRest, settle) * hb;
        this.halo.style.opacity = String(alpha);
        this.halo.style.transform = `scale(${(Math.max(0, size) / CHORD.haloPeak).toFixed(4)})`;
    }
}

// ---------------------------------------------------------------- title-only UI

function titleUI(root, loop = null) {
    const q = p => (loop ? loop / Math.max(1, Math.round(loop / p)) : p);
    // Two layers: an ink outline + a hard 4 px drop (like the wordmark's
    // sticker drop) that holds steady at 0.9, and the cream fill that
    // breathes 0.35 ↔ 1 over 1.6 s — so at its faintest the prompt still
    // reads as dark-edged letters over the canopy, never as a smudge.
    const o = 4;
    const sh = [];
    for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, -o], [-o, o], [o, o], [0, o + 4], [-o, o + 4], [o, o + 4]]) sh.push(`${dx}px ${dy}px 0 ${PAPER_INK}`);
    const style = {
        left: '0',
        width: `${W}px`,
        top: `${760 - 24}px`,
        textAlign: 'center',
        fontSize: '48px',
        lineHeight: '48px',
        wordSpacing: '8px',
    };
    const outline = el('div', 'pixel abs', root, { ...style, color: PAPER_INK, textShadow: sh.join(', '), opacity: '0.9' });
    outline.textContent = 'Press Enter';
    const prompt = el('div', 'pixel abs', root, { ...style, color: CREAM });
    prompt.textContent = 'Press Enter';
    const footer = el('div', 'abs', root, {
        left: '0',
        width: `${W}px`,
        top: `${1040 - 12}px`,
        textAlign: 'center',
        fontFamily: 'Display',
        fontWeight: '420',
        fontStretch: '95%',
        fontSize: '20px',
        lineHeight: '24px',
        letterSpacing: '0.02em',
        color: 'rgba(255,244,220,0.8)',
        textShadow: `0 1px 2px rgba(42,26,51,0.8), 0 0 8px rgba(42,26,51,0.6)`,
    });
    footer.textContent = 'Fan project · Pokémon © Nintendo / Creatures / GAME FREAK';
    return {
        update(t) {
            // gentle breathing 0.35 ↔ 1 over 1.6 s (the fill only)
            const a = 0.675 + 0.325 * Math.cos((2 * Math.PI * t) / q(1.6));
            prompt.style.opacity = String(a);
        },
    };
}

// ---------------------------------------------------------------- exports

function preloadUrls(M) {
    const names = [...KEEPERS.map(k => k.name), 'Psyduck', 'Eevee', 'Totodile', 'Chikorita', 'Pelipper'];
    const out = [M.maps[MAP], M.objects['Mission_Board.None'].url];
    for (const n of names) for (const a of Object.values(M.sprites[n]?.anims ?? {})) out.push(a.url);
    return out;
}

/**
 * The 19 s film. `inserts` are scene factories `(M, town) => scene` that
 * cover the town for a while; the town keeps its own clock underneath, so
 * the day goes on behind them and the cut back lands later in the day.
 */
export function makeIntro(M, { plan = DEFAULT_PLAN, inserts = [] } = {}) {
    const town = new Town(M, plan);
    const scenes = [
        {
            id: 'lamplight-square',
            at: 0,
            dur: 19,
            layer: 1,
            async build(root) {
                await town.build(root);
            },
            update(lt) {
                town.update(lt);
            },
        },
    ];
    const extra = [];
    for (const make of inserts) {
        const sc = make(M, town);
        scenes.push({ layer: 10 + scenes.length, ...sc });
        extra.push(...(sc.preload ?? []));
    }
    return { scenes, impacts: [], preload: [...preloadUrls(M), ...extra], vignette: false };
}

/** The title screen idling (the town at rest, film time 16.5 + t). `withCrowd` swaps in the round-3 loop. */
/** The title holds the night, every light on: whatever the intro's plan, it has settled by then. */
export const TITLE_PLAN = { dusk: [0, 0.01], night: [0, 0.01], amph: 0, build: [0, 0, 0, 0, 0, 0, 0] };

export function makeTitle(M, { plan = TITLE_PLAN, crowd = null } = {}) {
    void plan;
    const town = new Town(M, TITLE_PLAN);
    let ui;
    let people;
    const scenes = [
        {
            id: 'lamplight-title',
            at: 0,
            dur: 1e6,
            async build(root) {
                if (crowd) town.extraActors = crowd.names;
                await town.build(root);
                if (crowd) people = await crowd.build(town, root);
                // No prompt and no footer: "Press Enter" depends on the
                // player's input (keyboard, pad or touch), so the title
                // screen draws its own text in code (owner 2026-10-02).
                void titleUI;
                void ui;
            },
            update(lt) {
                town.update(16.5 + lt, { title: true, titleT: lt, loop: crowd?.period });
                people?.update(lt);
            },
        },
    ];
    return { scenes, impacts: [], preload: [...preloadUrls(M), ...(crowd?.preload(M) ?? [])], vignette: false };
}

/**
 * The settled wordmark, centred in the 1400×760 page: the mark's design
 * centre (960, 250) lands on the page centre (700, 380).
 */
export async function wordmark(stage) {
    const mk = new Wordmark(stage, { dx: 700 - 960, dy: 380 - 250 });
    await mk.build();
    mk.update(16.5);
    // The still carries the lit dot; its halo is the title screen's own
    // breathing glow (an ADD image over the scene), not baked in.
    mk.halo.remove();
}

/** The Job Board prop's screen rect [x, y, size] at film time t (for the board insert's match cut). */
export function boardScreenRect(town, t) {
    const cam = camera(t);
    const [bx, by, bw] = town.boardRect;
    return [bx + cam.tx, by + cam.ty, bw];
}
