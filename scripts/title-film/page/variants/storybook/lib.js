/**
 * Storybook helpers: 2-D noise, the paper grain, canvas sprites, the peel
 * geometry and the notice (the wordmark). Everything is a pure function of
 * its inputs — no Math.random, no clocks.
 */

import { clamp, crispCanvas, el, image, lerp, rng } from '../../engine.js';

export const PAPER = '#f6eedb';
export const PAPER_BACK = '#f1e7cf';
export const INK = '#4a3a2a';
export const INK2 = '#6b5640';

// ---------------------------------------------------------------- noise

function hash2(ix, iy, seed, px = 0, py = 0) {
    if (px) ix = ((ix % px) + px) % px;
    if (py) iy = ((iy % py) + py) % py;
    const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
}

/** Smooth 2-D value noise in [0, 1]. */
export function noise2(x, y, seed = 0, px = 0, py = 0) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, seed, px, py);
    const b = hash2(ix + 1, iy, seed, px, py);
    const c = hash2(ix, iy + 1, seed, px, py);
    const d = hash2(ix + 1, iy + 1, seed, px, py);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

export function fbm2(x, y, seed = 0, oct = 2) {
    let s = 0;
    let a = 1;
    let n = 0;
    for (let i = 0; i < oct; i++) {
        s += noise2(x, y, seed + i * 17) * a;
        n += a;
        x *= 2.03;
        y *= 2.03;
        a *= 0.5;
    }
    return s / n;
}

/** Noise sampled round a circle, so it closes on itself: [-1, 1]. */
export function ringNoise(theta, cells, seed, drift = 0) {
    const r = cells * 0.5;
    return noise2(Math.cos(theta) * r + 40 + drift, Math.sin(theta) * r + 40, seed) * 2 - 1;
}

export const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- paper

/**
 * The paper grain: a 512² tile, seeded, near-white with soft fibres and
 * fine specks. Drawn with `multiply` at a low alpha. One tile, used by every
 * page, the page backs, the notice and the title screen.
 */
let grainTile;
export function grain() {
    if (grainTile) return grainTile;
    const N = 512;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const x = c.getContext('2d');
    const img = x.createImageData(N, N);
    const r = rng(20261001);
    for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
            // Tileable fibres: periodic value noise (24 × 8 cells per tile).
            const f = 0.67 * noise2((i / N) * 24, (j / N) * 8, 5, 24, 8) + 0.33 * noise2((i / N) * 48, (j / N) * 16, 6, 48, 16);
            const speck = r();
            const v = 255 - (1 - f) * 70 - speck * 110;
            const k = (j * N + i) * 4;
            img.data[k] = v;
            img.data[k + 1] = v * 0.985;
            img.data[k + 2] = v * 0.96;
            img.data[k + 3] = 255;
        }
    }
    x.putImageData(img, 0, 0);
    grainTile = c;
    return c;
}

/** Multiply the grain over `ctx` (in its current transform) across a rect. */
export function drawGrain(ctx, alpha, x0, y0, w, h) {
    const pat = ctx.createPattern(grain(), 'repeat');
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pat;
    ctx.fillRect(x0, y0, w, h);
    ctx.restore();
}

// ---------------------------------------------------------------- canvas sprites

/**
 * A PMDCollab sprite drawn straight into a 2-D canvas from a ×k nearest
 * upscale of its sheet, at sub-pixel positions with smooth sampling —
 * crisp, and it glides without its edges re-snapping. Feet at (x, y),
 * using the same anchor as engine.js Sprite (cell 50% / 62%).
 */
export class CanvasSprite {
    constructor(data, k = 4) {
        this.data = data;
        this.k = k;
        this.sheets = {};
    }

    async ready(names) {
        for (const n of names) {
            const a = this.data.anims[n];
            if (a && !this.sheets[n]) this.sheets[n] = await crispCanvas(a.url, this.k);
        }
    }

    anim(name) {
        return this.data.anims[name];
    }

    frame(a, t, once) {
        const total = a.durations.reduce((p, q) => p + q, 0);
        let tick = Math.floor(Math.max(0, t) * 60);
        if (once && tick >= total) return a.durations.length - 1;
        tick %= total;
        for (let i = 0; i < a.durations.length; i++) {
            if (tick < a.durations[i]) return i;
            tick -= a.durations[i];
        }
        return 0;
    }

    draw(ctx, name, dir, t, x, y, scale, { alpha = 1, once = false } = {}) {
        const a = this.data.anims[name];
        const sheet = this.sheets[name];
        if (!a || !sheet || alpha <= 0) return;
        const row = a.dirs[Math.min(a.dirs.length - 1, dir)];
        const [fx, fy, ox, oy, w, h] = row[Math.min(row.length - 1, this.frame(a, t, once))];
        const k = this.k;
        // Ground line: PMDCollab frames are centred in their cells, so the
        // feet sit a fixed 4 px below the cell centre in EVERY animation
        // (a 62 % anchor floats the taller Hop cells by ~25 px).
        const cx = x - (a.fw * scale) / 2;
        const cy = y - (a.fh / 2 + 4) * scale;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sheet, fx * k, fy * k, w * k, h * k, cx + ox * scale, cy + oy * scale, w * scale, h * scale);
        ctx.restore();
    }
}

// ---------------------------------------------------------------- leaves

/** A small painted leaf: an ellipse with a midrib, in the current transform. */
export function leaf(ctx, x, y, len, rot, color, alpha = 1, curl = 1) {
    if (alpha <= 0.002) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(1, curl);
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.quadraticCurveTo(0, -len * 0.38, len / 2, 0);
    ctx.quadraticCurveTo(0, len * 0.38, -len / 2, 0);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,80,30,0.55)';
    ctx.lineWidth = Math.max(1, len * 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-len / 2 - len * 0.12, 0);
    ctx.lineTo(len / 2 - len * 0.08, 0);
    ctx.strokeStyle = 'rgba(50,70,25,0.5)';
    ctx.lineWidth = Math.max(0.8, len * 0.04);
    ctx.stroke();
    ctx.restore();
}

/**
 * The title's falling leaves as a pure function of title time τ (also
 * negative, for the film's last page): one emitted every `every` s, 11 s
 * lifespan, at most 5 alive — what the Phaser emitter does.
 */
export function titleLeaves(tau, every = 2.2, life = 11) {
    const out = [];
    const i1 = Math.floor(tau / every);
    for (let i = i1 - Math.ceil(life / every); i <= i1; i++) {
        const age = tau - i * every;
        if (age < 0 || age > life) continue;
        const r = rng(9000 + i * 7919);
        const x0 = 600 + r() * 1400;
        const vy = 40 + r() * 30;
        const vx = -50 + r() * 30;
        const spin = (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.5);
        // 26–32 px with a lighter fill so they read as leaves, not specks.
        const len = 26 + r() * 6;
        const color = r() < 0.5 ? '#a6d873' : '#86c25c';
        const ph = r() * 6.283;
        const a = smooth(0, 0.9, age) * (1 - smooth(life - 2.2, life, age));
        out.push({
            x: x0 + vx * age + Math.sin(age * 1.3 + ph) * 14,
            y: -40 + vy * age,
            rot: ph + spin * (age / life) * 6.283,
            curl: 0.72 + 0.28 * Math.cos(age * 2.1 + ph), // never edge-on: a sliver reads as a speck
            len,
            color,
            alpha: a,
        });
    }
    return out;
}

// ---------------------------------------------------------------- the notice

/**
 * The wordmark: a paper notice pinned to the job board. 340×250 sheet at 1×
 * design px, centred on (cx, cy) of its parent (the pin sits 109 px above
 * the centre, at sheet (170, 16)). Returns the parts the film animates.
 */
/** The pin sits left of the sheet's centre (sheet px), so it reads as a
 *  second pin and not a copy of the board's own knob straight above it. */
export const PIN_DX = -25;

/** The roll: canvas geometry (sheet px). Band centre at ROLL_Y0 + sag(x). */
export const ROLL_SAG = 4;
const ROLL_PAD = 4;
const ROLL_H = 40;
export const ROLL_Y0 = 12;
const ROLL_HALF = 9;

/** The leading edge's sag at sheet x (0 at the ends, ROLL_SAG mid-sheet). */
export function rollSag(x, SW) {
    const u = clamp(x / SW) * 2 - 1;
    return ROLL_SAG * (1 - u * u);
}

function drawRoll(cv, SW) {
    const k = 2; // supersample: the notice is shown at 1.2×
    cv.width = (SW + 2 * ROLL_PAD) * k;
    cv.height = ROLL_H * k;
    const x = cv.getContext('2d');
    x.scale(k, k);
    x.translate(ROLL_PAD, 0);
    const N = 48;
    const half = sx => ROLL_HALF - 2.5 * (1 - clamp(Math.min(sx, SW - sx) / 34)) ** 2;
    const band = (dy = 0) => {
        x.beginPath();
        for (let i = 0; i <= N; i++) {
            const sx = (i / N) * SW;
            const y = ROLL_Y0 + rollSag(sx, SW) - half(sx) + dy;
            if (i) x.lineTo(sx, y);
            else x.moveTo(sx, y);
        }
        for (let i = N; i >= 0; i--) {
            const sx = (i / N) * SW;
            x.lineTo(sx, ROLL_Y0 + rollSag(sx, SW) + half(sx) + dy);
        }
        x.closePath();
    };
    // Contact shadow on the board just below the roll.
    x.save();
    x.filter = 'blur(3px)';
    x.fillStyle = 'rgba(60,40,20,0.5)';
    band(6);
    x.fill();
    x.restore();
    // The cylinder.
    const g = x.createLinearGradient(0, ROLL_Y0 - ROLL_HALF, 0, ROLL_Y0 + ROLL_HALF + ROLL_SAG);
    g.addColorStop(0, '#e9dcbb');
    g.addColorStop(0.25, '#fffbf2');
    g.addColorStop(0.5, '#efe2c2');
    g.addColorStop(0.78, '#c4ae84');
    g.addColorStop(1, '#947d55');
    x.fillStyle = g;
    band();
    x.fill();
    // Its rim lines: a hairline of ink on the underside.
    x.strokeStyle = 'rgba(90,64,36,0.28)';
    x.lineWidth = 0.8;
    x.stroke();
    // The paper's grain on the roll.
    x.save();
    band();
    x.clip();
    x.globalCompositeOperation = 'multiply';
    x.globalAlpha = 0.08;
    x.drawImage(grain(), 0, 0, SW, ROLL_H, 0, 0, SW, ROLL_H);
    x.restore();
}

export function buildNotice(parent, { pinX, pinY, k = 1 }) {
    const SW = 340;
    const SH = 250;
    const PX = 170 + PIN_DX; // the pin's x on the sheet
    // Anchored at its pin (sheet (PX, 16)) and scaled about it, so the
    // breathing sway (rotation) also pivots on the pin.
    const root = el('div', 'abs sb-notice', parent, {
        left: `${pinX - PX}px`,
        top: `${pinY - 16}px`,
        width: `${SW}px`,
        height: `${SH}px`,
        transformOrigin: `${PX}px 16px`,
        transform: `scale(${k})`,
    });
    // Shadow on a wrapper so it follows the deckle.
    const shadow = el('div', 'abs', root, {
        width: `${SW}px`,
        height: `${SH}px`,
        filter: 'drop-shadow(0 6px 6px rgba(70,45,20,0.28)) drop-shadow(0 1px 0 rgba(70,45,20,0.22))',
    });
    // Deckle: 40 points round the rectangle, jittered ±2.5 px (seed 11).
    const r = rng(11);
    const pts = [];
    const per = [12, 8, 12, 8];
    const side = (i, u) => [[u * SW, 0], [SW, u * SH], [SW - u * SW, SH], [0, SH - u * SH]][i];
    for (let s = 0; s < 4; s++) {
        for (let k = 0; k < per[s]; k++) {
            const [x, y] = side(s, k / per[s]);
            const j = (r() * 2 - 1) * 2.5;
            const nx = s === 1 ? j : s === 3 ? -j : (r() * 2 - 1) * 0.8;
            const ny = s === 0 ? -j : s === 2 ? j : (r() * 2 - 1) * 0.8;
            pts.push([x + nx, y + ny]);
        }
    }
    // The bottom-right corner is folded: cut it off the sheet.
    const C = 26;
    const clip = pts
        .filter(([x, y]) => !(x > SW - C - 2 && y > SH - C - 2 && x + y > SW + SH - C - 2))
        .map(([x, y]) => [x, y]);
    // Insert the fold's diagonal where the corner was removed.
    const idx = clip.findIndex(([x, y]) => y > SH - 3 && x < SW - C);
    clip.splice(idx, 0, [SW + 0.5, SH - C], [SW - C, SH + 0.5]);
    const poly = `polygon(${clip.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`;

    const sheet = el('div', 'abs', shadow, {
        width: `${SW}px`,
        height: `${SH}px`,
        clipPath: poly,
        background: 'radial-gradient(ellipse at 40% 30%, #fffaf0 0%, #fbf5e3 55%, #f1e7cc 100%)',
        overflow: 'hidden',
    });
    const g = el('canvas', 'abs smooth', sheet, { width: `${SW}px`, height: `${SH}px`, mixBlendMode: 'multiply', opacity: '0.07' });
    g.width = SW;
    g.height = SH;
    g.getContext('2d').drawImage(grain(), 0, 0, SW, SH, 0, 0, SW, SH);
    // A faint soft edge darkening, like a sheet that has sat in the sun.
    el('div', 'abs', sheet, {
        width: `${SW}px`,
        height: `${SH}px`,
        boxShadow: 'inset 0 0 18px rgba(150,115,60,0.16)',
    });

    // Corner curl (outside the clipped sheet, under the shadow wrapper).
    const curl = el('div', 'abs', shadow, {
        left: `${SW - C}px`,
        top: `${SH - C}px`,
        width: `${C}px`,
        height: `${C}px`,
        background: 'linear-gradient(135deg, rgba(0,0,0,0) 50%, #e2d6b8 50%, #cbbd99 100%)',
        transform: 'scale(-1,-1)',
        filter: 'drop-shadow(-2px -2px 3px rgba(70,45,20,0.25))',
    });
    void curl;

    // Type: all centred on sheet x 170.
    const text = el('div', 'abs', sheet, { width: `${SW}px`, height: `${SH}px` });
    const line = (txt, baseline, style) => {
        const d = el('div', 'abs', text, { left: '0', width: `${SW}px`, textAlign: 'center', whiteSpace: 'nowrap', ...style });
        d.textContent = txt;
        // Place by baseline: Fraunces ascent ≈ 0.978 em with line-height 1.
        const size = parseFloat(style.fontSize);
        d.style.lineHeight = '1';
        d.style.top = `${baseline - size * 0.93}px`;
        return d;
    };
    const pmdStyle = {
        fontFamily: 'Fraunces',
        fontSize: '112px',
        fontWeight: '900',
        fontVariationSettings: "'opsz' 144, 'SOFT' 100, 'WONK' 0",
        letterSpacing: '-0.01em',
    };
    const pmdInk = line('PMD', 140, { ...pmdStyle, color: 'rgba(90,42,26,0.35)' });
    const pmd = line('PMD', 138, {
        ...pmdStyle,
        backgroundImage: 'linear-gradient(180deg, #e8794a 0%, #c8553a 55%, #a23f2b 100%)',
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
    });
    // Watercolour unevenness: a noise field clipped to the glyphs, multiply.
    const wc = line('PMD', 138, { ...pmdStyle, color: 'transparent', WebkitBackgroundClip: 'text', backgroundClip: 'text', mixBlendMode: 'multiply', opacity: '0.16' });
    wc.style.backgroundImage = `url(${noiseURL()})`;
    wc.style.backgroundSize = `${SW}px ${SH}px`;

    const online = el('div', 'abs', text, { left: '0', width: `${SW}px`, top: `${184 - 30 * 0.93}px`, textAlign: 'center', lineHeight: '1', whiteSpace: 'nowrap' });
    const onlineStyle = {
        fontFamily: 'Fraunces',
        fontSize: '30px',
        fontWeight: '720',
        fontVariationSettings: "'opsz' 24, 'SOFT' 50",
        letterSpacing: '0.32em',
        color: '#3d6b8f',
    };
    const hairL = el('span', '', online, { display: 'inline-block', width: '26px', height: '1.5px', background: 'rgba(61,107,143,0.6)', verticalAlign: '0.42em', marginRight: '12px' });
    const word = el('span', '', online, { ...onlineStyle, paddingLeft: '0.32em', display: 'inline-block' });
    const onlineLetters = [...'ONLINE'].map(ch => {
        const s = el('span', '', word, { display: 'inline-block' });
        s.textContent = ch;
        return s;
    });
    // Tracking leaves 0.32em after the last letter; the left padding mirrors it.
    word.style.marginRight = '-0.32em';
    word.style.paddingRight = '0.32em';
    const hairR = el('span', '', online, { display: 'inline-block', width: '26px', height: '1.5px', background: 'rgba(61,107,143,0.6)', verticalAlign: '0.42em', marginLeft: '12px' });

    const sub = line('The Answered Wish', 225, {
        fontFamily: 'Fraunces',
        fontStyle: 'italic',
        fontSize: '24px',
        fontWeight: '450',
        fontVariationSettings: "'opsz' 24",
        wordSpacing: '0.10em',
        color: INK2,
    });

    // Sheen (title screen): a soft white bar, screen-blended, inside the clip.
    const sheen = el('div', 'abs', sheet, {
        top: '0',
        width: '48px',
        height: `${SH}px`,
        background: 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,1) 50%, rgba(255,255,255,0) 100%)',
        mixBlendMode: 'screen',
        opacity: '0',
    });

    // The pin, outside the clip so it sits over the sheet's top edge.
    const pin = el('div', 'abs', root, {
        left: `${PX - 11}px`,
        top: `${16 - 11}px`,
        width: '22px',
        height: '22px',
        borderRadius: '50%',
        background: 'radial-gradient(circle at 35% 35%, #ffb3a3 0 18%, #d9493a 45%, #8f2a1f 100%)',
        filter: 'drop-shadow(2px 3px 2px rgba(0,0,0,0.30))',
    });

    // The unrolling edge: the rest of the sheet still rolled up, a paper
    // cylinder that travels down as the notice unrolls from its pin. Drawn
    // once: a 16 px band whose leading edge sags ROLL_SAG px in the middle,
    // thinning 2.5 px toward its ends, shaded light on top and dark on its
    // underside, with a 6 px contact shadow on the board below it.
    const roll = el('canvas', 'abs smooth', root, { left: `${-ROLL_PAD}px`, width: `${SW + 2 * ROLL_PAD}px`, height: `${ROLL_H}px`, opacity: '0' });
    drawRoll(roll, SW);
    return { root, shadow, sheet, pmd, pmdInk, wc, online, word, onlineLetters, hairL, hairR, sub, sheen, pin, roll, SW, SH, k, PX };
}

let noiseUrl;
function noiseURL() {
    if (noiseUrl) return noiseUrl;
    const c = document.createElement('canvas');
    c.width = 340;
    c.height = 250;
    const x = c.getContext('2d');
    const img = x.createImageData(340, 250);
    for (let j = 0; j < 250; j++) {
        for (let i = 0; i < 340; i++) {
            const v = 255 * (0.35 + 0.65 * fbm2(i * 0.035, j * 0.035, 3, 2));
            const k = (j * 340 + i) * 4;
            img.data[k] = v;
            img.data[k + 1] = v;
            img.data[k + 2] = v;
            img.data[k + 3] = 255;
        }
    }
    x.putImageData(img, 0, 0);
    noiseUrl = c.toDataURL('image/png');
    return noiseUrl;
}

/** Wait for a data/object URL used as a CSS background to be decoded. */
export function decoded(url) {
    return image(url);
}

export function noticeNoiseURL() {
    return noiseURL();
}

// ---------------------------------------------------------------- title-painting cutouts

/**
 * The title painting (main-menu 3.png, 1280×720) split for depth and life,
 * all in PAGE px and computed once from the painting itself:
 *   base  — the painting with Pelipper painted out (push-pull inpaint), so
 *           Pelipper can bob without leaving a hole;
 *   pel   — Pelipper alone (grain baked in);
 *   psy   — Psyduck's head alone (grain baked in), drawn OVER the notice:
 *           he stands in front of the board;
 *   water — the visible sea (alpha mask) for the shimmer.
 * In Phaser these are four textures exported once (or built the same way
 * with a CanvasTexture at boot).
 */
export function titleCutouts(img, grainA = 0.06) {
    const W0 = 1280;
    const H0 = 720;
    const N = W0 * H0;
    const c = document.createElement('canvas');
    c.width = W0;
    c.height = H0;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const id = x.getImageData(0, 0, W0, H0);
    const d = id.data;
    const lum = new Float32Array(N);
    for (let i = 0; i < N; i++) lum[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const q = new Int32Array(N);

    /** 4-connected flood inside a bbox from seeds over pixels where pass(i). */
    const flood = (seeds, pass, b, out) => {
        let h = 0;
        let tl = 0;
        for (const s of seeds) if (!out[s] && pass(s)) (out[s] = 1), (q[tl++] = s);
        while (h < tl) {
            const i = q[h++];
            const px = i % W0;
            const py = (i - px) / W0;
            const nb = [px > b.x0 ? i - 1 : -1, px < b.x1 ? i + 1 : -1, py > b.y0 ? i - W0 : -1, py < b.y1 ? i + W0 : -1];
            for (const n of nb) if (n >= 0 && !out[n] && pass(n)) (out[n] = 1), (q[tl++] = n);
        }
        return out;
    };
    const border = b => {
        const s = [];
        for (let px = b.x0; px <= b.x1; px++) s.push(b.y0 * W0 + px, b.y1 * W0 + px);
        for (let py = b.y0; py <= b.y1; py++) s.push(py * W0 + b.x0, py * W0 + b.x1);
        return s;
    };
    const dilate = (m, b, r) => {
        let cur = m;
        for (let k = 0; k < r; k++) {
            const nx = cur.slice();
            for (let py = b.y0; py <= b.y1; py++) {
                for (let px = b.x0; px <= b.x1; px++) {
                    const i = py * W0 + px;
                    if (cur[i]) continue;
                    if ((px > b.x0 && cur[i - 1]) || (px < b.x1 && cur[i + 1]) || (py > b.y0 && cur[i - W0]) || (py < b.y1 && cur[i + W0])) nx[i] = 1;
                }
            }
            cur = nx;
        }
        return cur;
    };

    // ---- Psyduck's head: flood the yellow inside his ink outline, then
    // take the outline itself (dark pixels hugging the fill), then the holes
    // (eyes). Bounded by a circle round the head so nothing can leak into
    // the (also yellow) board.
    const pb = { x0: 330, y0: 262, x1: 650, y1: 560 };
    const yellow = i => d[i * 4] > 190 && d[i * 4 + 1] > 150 && d[i * 4 + 2] < 140 && d[i * 4] - d[i * 4 + 2] > 80;
    let seed = -1;
    let best = 1e9;
    const [sx, sy] = [452, 372];
    for (let py = sy - 24; py <= sy + 24; py++) {
        for (let px = sx - 24; px <= sx + 24; px++) {
            const i = py * W0 + px;
            const dd = (px - sx) ** 2 + (py - sy) ** 2;
            if (yellow(i) && dd < best) (best = dd), (seed = i);
        }
    }
    const inCircle = i => {
        const px = i % W0;
        const py = (i - px) / W0;
        return (px - 452) ** 2 + ((py - 450) * 1.05) ** 2 < 170 ** 2;
    };
    // Leak-proof fill: flood the passable area ERODED by 2 px (closes any
    // gap in the ink line up to ~4 px), then grow the fill back by 2 px
    // inside the passable area.
    const pass = new Uint8Array(N);
    for (let py = pb.y0; py <= pb.y1; py++) for (let px = pb.x0; px <= pb.x1; px++) if (lum[py * W0 + px] >= 140 && inCircle(py * W0 + px)) pass[py * W0 + px] = 1;
    const blocked = dilate(pass.map(v => 1 - v), pb, 2);
    let R = flood([seed], i => !blocked[i], pb, new Uint8Array(N));
    for (let k = 0; k < 2; k++) {
        const g = dilate(R, pb, 1);
        for (let i = 0; i < N; i++) if (g[i] && !pass[i]) g[i] = 0;
        R = g;
    }
    // The outline: dark pixels within 5 px of the fill.
    let ring = R;
    const psy = R.slice();
    for (let k = 0; k < 5; k++) {
        ring = dilate(ring, pb, 1);
        for (let i = 0; i < N; i++) if (ring[i] && !psy[i] && lum[i] < 170 && inCircle(i)) psy[i] = 1;
        for (let i = 0; i < N; i++) ring[i] = psy[i];
    }
    let psyM = dilate(psy, pb, 1);
    const outside = flood(border(pb), i => !psyM[i], pb, new Uint8Array(N));
    for (let py = pb.y0; py <= pb.y1; py++) for (let px = pb.x0; px <= pb.x1; px++) if (!outside[py * W0 + px]) psyM[py * W0 + px] = 1;

    // ---- Pelipper: everything in its box the lavender sky cannot reach,
    // keeping the blob that holds his yellow pouch (drops the roof corner
    // and stray sky strokes).
    const qb = { x0: 92, y0: 22, x1: 272, y1: 172 };
    const skyCol = i => {
        const br = d[i * 4 + 2] - d[i * 4];
        return lum[i] > 150 && br > 8 && br < 70;
    };
    // Leak-proof, as for Psyduck: the sky floods only where it is 2 px clear
    // of anything else, then grows back 2 px into sky-coloured pixels.
    const skyOk = new Uint8Array(N);
    for (let py = qb.y0; py <= qb.y1; py++) for (let px = qb.x0; px <= qb.x1; px++) if (skyCol(py * W0 + px)) skyOk[py * W0 + px] = 1;
    const skyBlocked = dilate(skyOk.map(v => 1 - v), qb, 2);
    let sky = flood(border(qb), i => !skyBlocked[i], qb, new Uint8Array(N));
    for (let k = 0; k < 3; k++) {
        const g = dilate(sky, qb, 1);
        for (let i = 0; i < N; i++) if (g[i] && !skyOk[i]) g[i] = 0;
        sky = g;
    }
    const pelRaw = new Uint8Array(N);
    for (let py = qb.y0; py <= qb.y1; py++) for (let px = qb.x0; px <= qb.x1; px++) if (!sky[py * W0 + px]) pelRaw[py * W0 + px] = 1;
    let pseed = -1;
    let pbest = 1e9;
    for (let py = 85; py <= 135; py++) {
        for (let px = 125; px <= 175; px++) {
            const i = py * W0 + px;
            const dd = (px - 150) ** 2 + (py - 109) ** 2;
            if (yellow(i) && pelRaw[i] && dd < pbest) (pbest = dd), (pseed = i);
        }
    }
    const lab = new Int32Array(N);
    const bestL = 1;
    if (pseed >= 0) {
        let h = 0;
        let tl = 0;
        q[tl++] = pseed;
        lab[pseed] = 1;
        while (h < tl) {
            const i = q[h++];
            const ix = i % W0;
            const iy = (i - ix) / W0;
            for (let oy = -1; oy <= 1; oy++) {
                for (let ox = -1; ox <= 1; ox++) {
                    const nx = ix + ox;
                    const ny = iy + oy;
                    if (nx < qb.x0 || nx > qb.x1 || ny < qb.y0 || ny > qb.y1) continue;
                    const n = ny * W0 + nx;
                    if (pelRaw[n] && !lab[n]) (lab[n] = 1), (q[tl++] = n);
                }
            }
        }
    }
    let pelM = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (lab[i] === bestL && bestL) pelM[i] = 1;
    pelM = dilate(pelM, qb, 1);
    // Drop pale sky caught on the mask's outer 2 px (it travels with the
    // bob and reads as speckle), then feather the outermost ring to 50 %.
    {
        const outsideD = dilate(pelM.map(v => 1 - v), qb, 2);
        for (let py = qb.y0; py <= qb.y1; py++) {
            for (let px = qb.x0; px <= qb.x1; px++) {
                const i = py * W0 + px;
                if (pelM[i] && outsideD[i] && (skyCol(i) || lum[i] > 225)) pelM[i] = 0;
            }
        }
    }
    const pelA = pelM.slice();
    {
        const outside1 = dilate(pelM.map(v => 1 - v), qb, 1);
        for (let i = 0; i < N; i++) if (pelM[i] && outside1[i]) pelA[i] = 2;
    }
    const hole = dilate(pelM, { x0: qb.x0 - 10, y0: Math.max(0, qb.y0 - 10), x1: qb.x1 + 10, y1: qb.y1 + 10 }, 7);

    // ---- push-pull inpaint of the hole (box around Pelipper).
    const ib = { x0: qb.x0 - 24, y0: Math.max(0, qb.y0 - 22), x1: qb.x1 + 24, y1: qb.y1 + 24 };
    const bw = ib.x1 - ib.x0 + 1;
    const bh = ib.y1 - ib.y0 + 1;
    const col = new Float32Array(bw * bh * 3);
    const wt = new Float32Array(bw * bh);
    for (let py = 0; py < bh; py++) {
        for (let px = 0; px < bw; px++) {
            const i = (py + ib.y0) * W0 + px + ib.x0;
            const k = py * bw + px;
            wt[k] = hole[i] ? 0 : 1;
            for (let ch = 0; ch < 3; ch++) col[k * 3 + ch] = d[i * 4 + ch];
        }
    }
    pushPull(col, wt, bw, bh);
    const base = document.createElement('canvas');
    base.width = W0;
    base.height = H0;
    const bx = base.getContext('2d');
    const bid = new ImageData(new Uint8ClampedArray(d), W0, H0);
    for (let py = 0; py < bh; py++) {
        for (let px = 0; px < bw; px++) {
            const i = (py + ib.y0) * W0 + px + ib.x0;
            if (!hole[i]) continue;
            const k = py * bw + px;
            for (let ch = 0; ch < 3; ch++) bid.data[i * 4 + ch] = col[k * 3 + ch];
        }
    }
    bx.putImageData(bid, 0, 0);

    // ---- cutouts with the page grain baked in (identical to the page).
    const cut = m => {
        const o = document.createElement('canvas');
        o.width = W0;
        o.height = H0;
        const ox = o.getContext('2d');
        ox.drawImage(img, 0, 0);
        drawGrain(ox, grainA, 0, 0, W0, H0);
        const md = ox.getImageData(0, 0, W0, H0);
        for (let i = 0; i < N; i++) md.data[i * 4 + 3] = m[i] ? (m[i] === 2 ? md.data[i * 4 + 3] >> 1 : md.data[i * 4 + 3]) : 0;
        ox.putImageData(md, 0, 0);
        return o;
    };

    // ---- the sea: pale blue pixels below the horizon, left of Psyduck.
    const water = document.createElement('canvas');
    water.width = W0;
    water.height = H0;
    const wx = water.getContext('2d');
    const wd = wx.createImageData(W0, H0);
    for (let py = 358; py <= 470; py++) {
        for (let px = 0; px <= 372; px++) {
            const i = py * W0 + px;
            const r = d[i * 4];
            const g = d[i * 4 + 1];
            const b = d[i * 4 + 2];
            // grey-blue sea: not warm (fence, sand), not green (grass), light
            if (b - r > -10 && g - r > -10 && b > g - 25 && lum[i] > 140 && !psyM[i]) wd.data[i * 4 + 3] = 255;
        }
    }
    wx.putImageData(wd, 0, 0);

    return { base, pel: cut(pelA), psy: cut(psyM), water, masks: { psy: psyM, pel: pelM } };
}

/** Push-pull hole filling: col (rgb, w·h·3) where wt = 0 gets a smooth fill. */
function pushPull(col, wt, w, h) {
    if (w <= 2 || h <= 2) {
        let s = [0, 0, 0];
        let n = 0;
        for (let k = 0; k < w * h; k++) if (wt[k] > 0) (s = s.map((v, ch) => v + col[k * 3 + ch] * wt[k])), (n += wt[k]);
        for (let k = 0; k < w * h; k++) if (wt[k] < 1) for (let ch = 0; ch < 3; ch++) col[k * 3 + ch] = n ? s[ch] / n : 128;
        return;
    }
    const w2 = Math.ceil(w / 2);
    const h2 = Math.ceil(h / 2);
    const c2 = new Float32Array(w2 * h2 * 3);
    const a2 = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++) {
        for (let x = 0; x < w2; x++) {
            let a = 0;
            const s = [0, 0, 0];
            for (let oy = 0; oy < 2; oy++) {
                for (let ox = 0; ox < 2; ox++) {
                    const fx = Math.min(w - 1, 2 * x + ox);
                    const fy = Math.min(h - 1, 2 * y + oy);
                    const k = fy * w + fx;
                    a += wt[k];
                    for (let ch = 0; ch < 3; ch++) s[ch] += col[k * 3 + ch] * wt[k];
                }
            }
            const k2 = y * w2 + x;
            a2[k2] = Math.min(1, a);
            for (let ch = 0; ch < 3; ch++) c2[k2 * 3 + ch] = a > 0 ? s[ch] / a : 0;
        }
    }
    pushPull(c2, a2, w2, h2);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const k = y * w + x;
            if (wt[k] >= 1) continue;
            // bilinear sample of the coarse level
            const gx = clamp((x - 0.5) / 2, 0, w2 - 1);
            const gy = clamp((y - 0.5) / 2, 0, h2 - 1);
            const x0 = Math.floor(gx);
            const y0 = Math.floor(gy);
            const x1 = Math.min(w2 - 1, x0 + 1);
            const y1 = Math.min(h2 - 1, y0 + 1);
            const fx = gx - x0;
            const fy = gy - y0;
            for (let ch = 0; ch < 3; ch++) {
                const v = lerp(lerp(c2[(y0 * w2 + x0) * 3 + ch], c2[(y0 * w2 + x1) * 3 + ch], fx), lerp(c2[(y1 * w2 + x0) * 3 + ch], c2[(y1 * w2 + x1) * 3 + ch], fx), fy);
                col[k * 3 + ch] = wt[k] * col[k * 3 + ch] + (1 - wt[k]) * v;
            }
        }
    }
}
