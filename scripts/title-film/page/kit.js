/**
 * The film's building blocks. Each is built once (DOM / canvas) and then
 * re-posed every frame from local time alone — see engine.js for why.
 */

import { Clip, DIR, Sprite, clamp, ease, el, image, lerp, letters, map, noise, prog, rng, spring, tf } from './engine.js';

export const W = 1920;
export const H = 1080;
export const PAL = {
    ink: '#0b0920',
    night: '#15103d',
    violet: '#3a2a8c',
    gold: '#ffd54f',
    amber: '#f59e2a',
    cream: '#fff5de',
    coral: '#ff5f57',
    teal: '#2fd6c6',
    sky: '#8fd3ff',
    rose: '#ff8fc8',
};

// ---------------------------------------------------------------- canvas

export function canvas(parent, w = W, h = H, cls = 'layer') {
    const c = el('canvas', cls, parent);
    c.width = w;
    c.height = h;
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return { c, ctx };
}

/** A 4-point sparkle, the PMD "shiny" glint. */
export function sparkle(ctx, x, y, r, color = '#fff', alpha = 1) {
    if (r <= 0 || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
    ctx.restore();
}

export function glow(ctx, x, y, r, color, alpha = 1) {
    if (r <= 0 || alpha <= 0) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
}

// ---------------------------------------------------------------- sky

/**
 * The night the wish is made under: a deep gradient, two drifting nebula
 * clouds, three parallax layers of pixel stars that twinkle, and the odd
 * sparkle.
 */
export class Sky {
    constructor(parent, { seed = 7, count = 320, top = '#1a1150', bottom = '#07061a', horizon = 'rgba(255,140,90,0.0)' } = {}) {
        this.root = el('div', 'layer', parent, { background: `linear-gradient(180deg, ${top} 0%, ${bottom} 100%)` });
        this.neb = [
            el('div', 'abs', this.root, { width: '1400px', height: '1000px', borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(120,70,255,0.28), rgba(120,70,255,0))' }),
            el('div', 'abs', this.root, { width: '1200px', height: '900px', borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(40,210,200,0.16), rgba(40,210,200,0))' }),
            el('div', 'abs', this.root, { width: '1600px', height: '700px', borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(255,120,190,0.12), rgba(255,120,190,0))' }),
        ];
        this.horizon = el('div', 'layer', this.root, { background: `linear-gradient(0deg, ${horizon} 0%, rgba(0,0,0,0) 45%)` });
        const { c, ctx } = canvas(this.root);
        this.c = c;
        this.ctx = ctx;
        const r = rng(seed);
        this.stars = Array.from({ length: count }, () => ({
            x: r() * W,
            y: r() * H,
            layer: r() < 0.6 ? 0 : r() < 0.75 ? 1 : 2,
            ph: r() * Math.PI * 2,
            f: 0.6 + r() * 2.4,
            warm: r() < 0.18,
        }));
    }

    update(t, { speed = 1, alpha = 1, rise = 0 } = {}) {
        const n = this.neb;
        tf(n[0], { x: -200 + noise(t * 0.08, 1) * 160, y: -300 + noise(t * 0.07, 2) * 100 - rise * 0.3 });
        tf(n[1], { x: 900 + noise(t * 0.06, 3) * 200, y: 300 + noise(t * 0.09, 4) * 120 - rise * 0.5 });
        tf(n[2], { x: 200 + noise(t * 0.05, 5) * 220, y: 600 + noise(t * 0.05, 6) * 80 - rise * 0.6 });
        const ctx = this.ctx;
        ctx.clearRect(0, 0, W, H);
        for (const s of this.stars) {
            const par = [6, 14, 30][s.layer] * speed;
            const x = (((s.x - t * par) % W) + W) % W;
            const y = (((s.y - rise * (0.3 + s.layer * 0.4)) % H) + H) % H;
            const tw = 0.55 + 0.45 * Math.sin(t * s.f + s.ph);
            const size = [2, 3, 4][s.layer];
            ctx.globalAlpha = tw * alpha * (s.layer === 0 ? 0.7 : 1);
            ctx.fillStyle = s.warm ? '#ffe9a8' : '#e8ecff';
            ctx.fillRect(Math.round(x), Math.round(y), size, size);
            if (s.layer === 2 && tw > 0.9) sparkle(ctx, x + 2, y + 2, 9 * (tw - 0.9) * 10, '#fff', alpha * 0.8);
        }
        ctx.globalAlpha = 1;
    }
}

// ---------------------------------------------------------------- wish star

/**
 * The wish: a gold star on a curve, with a glowing head, a tapering trail
 * sampled from its own past positions, and sparks it sheds that fall away.
 * `path(u)` maps 0..1 to {x, y}; `at`/`dur` place the flight in local time.
 */
export class WishStar {
    constructor(parent, { seed = 3, color = '#ffd54f' } = {}) {
        const { c, ctx } = canvas(parent);
        this.c = c;
        this.ctx = ctx;
        this.color = color;
        const r = rng(seed);
        this.sparks = Array.from({ length: 90 }, (_, i) => ({ u: i / 90, vx: (r() - 0.5) * 220, vy: -40 - r() * 160, life: 0.5 + r() * 0.8, s: 2 + r() * 4 }));
    }

    /** Draw the flight at local time `t`; returns the head position. */
    update(t, { path, at = 0, dur = 1, e = ease.inOutCubic, trail = 0.35, head = 1, clear = true, fade = 1 }) {
        const ctx = this.ctx;
        if (clear) ctx.clearRect(0, 0, W, H);
        const u = e(clamp((t - at) / dur));
        if (t < at) return path(0);
        // Sparks shed along the way.
        for (const s of this.sparks) {
            const born = at + s.u * dur;
            const age = t - born;
            if (age < 0 || age > s.life || s.u > u) continue;
            const p = path(e(s.u));
            const k = age / s.life;
            const x = p.x + s.vx * age;
            const y = p.y + s.vy * age + 260 * age * age;
            sparkle(ctx, x, y, s.s * (1 - k) * 2, '#fff3c4', (1 - k) * fade);
        }
        // Trail: the head's own recent positions, thinning to nothing.
        const N = 40;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = N; i >= 1; i--) {
            const uu = e(clamp((t - at - (i / N) * trail) / dur));
            if (uu <= 0 && i > 1) continue;
            const p = path(uu);
            const k = 1 - i / N;
            ctx.globalAlpha = k * k * 0.9 * fade;
            ctx.fillStyle = i < N * 0.3 ? '#fff6d0' : this.color;
            const r = 2 + 16 * k * head;
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        const p = path(u);
        glow(ctx, p.x, p.y, 140 * head, 'rgba(255,214,90,0.9)', fade);
        glow(ctx, p.x, p.y, 50 * head, 'rgba(255,255,240,1)', fade);
        sparkle(ctx, p.x, p.y, 46 * head * (0.85 + 0.15 * Math.sin(t * 30)), '#fff', fade);
        return p;
    }
}

/** A cubic bezier through four points. */
export const bez = (p0, p1, p2, p3) => u => {
    const v = 1 - u;
    return {
        x: v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
        y: v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
    };
};

// ---------------------------------------------------------------- type

/**
 * A line of display type, letter by letter. `inAt`/`outAt` in local
 * seconds; `style` picks the entrance.
 */
export class KText {
    constructor(parent, text, { size = 160, cls = 'display', color = PAL.cream, x = W / 2, y = H / 2, align = 'center', gold = false, stroke = false, weight, stretch, tracking, shadow = true } = {}) {
        this.wrap = el('div', 'abs', parent);
        this.line = el('div', `${cls}${gold ? ' gold-text' : ''}${stroke ? ' outline-text' : ''}`, this.wrap, {
            fontSize: `${size}px`,
            color: gold || stroke ? undefined : color,
            ...(weight ? { fontWeight: String(weight) } : {}),
            ...(stretch ? { fontStretch: stretch } : {}),
            ...(tracking !== undefined ? { letterSpacing: tracking } : {}),
        });
        if (shadow && !stroke) this.line.style.filter = 'drop-shadow(0 10px 0 rgba(8,6,28,0.55))';
        this.chars = letters(this.line, text);
        if (gold) for (const c of this.chars) c.classList.add('gold-text');
        this.x = x;
        this.y = y;
        this.align = align;
        this.size = size;
        this.measure();
    }

    measure() {
        this.w = this.line.offsetWidth;
        this.h = this.line.offsetHeight;
    }

    update(lt, { inAt = 0, outAt = 1e9, stagger = 0.03, style = 'rise', out = 'up', dur = 0.55, outDur = 0.35, x = this.x, y = this.y, s = 1, r = 0, opacity = 1 } = {}) {
        const ox = this.align === 'center' ? -this.w / 2 : this.align === 'right' ? -this.w : 0;
        tf(this.wrap, { x: x + ox * s, y: y - (this.h / 2) * s, s, r });
        this.wrap.style.transformOrigin = '0 0';
        this.wrap.style.opacity = String(opacity);
        const n = this.chars.length;
        this.chars.forEach((c, i) => {
            const a = lt - inAt - i * stagger;
            const b = lt - outAt - i * stagger * 0.5;
            let ty = 0;
            let sc = 1;
            let rx = 0;
            let rz = 0;
            let op = 1;
            let blur = 0;
            if (style === 'rise') {
                const p = ease.outBack(clamp(a / dur), 1.4);
                ty = (1 - p) * this.size * 0.7;
                rx = (1 - clamp(a / dur)) * -80;
                op = clamp(a / (dur * 0.4));
            } else if (style === 'slam') {
                const p = clamp(a / dur);
                sc = lerp(2.6, 1, ease.outExpo(p));
                blur = (1 - ease.outCubic(p)) * 14;
                op = clamp(a / 0.06);
            } else if (style === 'pop') {
                sc = spring(a, 2.6, 0.42);
                op = a > 0 ? 1 : 0;
            } else if (style === 'drop') {
                const p = ease.outBounce ? ease.outBounce(clamp(a / dur)) : ease.outBack(clamp(a / dur), 2);
                ty = (p - 1) * this.size * 1.2;
                op = clamp(a / 0.08);
            } else if (style === 'type') {
                op = a >= 0 ? 1 : 0;
            } else if (style === 'spin') {
                const p = clamp(a / dur);
                rz = (1 - ease.outBack(p, 1.8)) * (i % 2 ? 40 : -40);
                sc = ease.outBack(p, 1.6);
                op = clamp(a / 0.1);
            }
            if (b > 0) {
                const q = clamp(b / outDur);
                if (out === 'up') {
                    ty += -ease.inCubic(q) * this.size * 0.6;
                    op *= 1 - q;
                    blur += q * 8;
                } else if (out === 'down') {
                    ty += ease.inBack(q) * this.size * 0.9;
                    op *= 1 - q;
                } else if (out === 'fade') {
                    op *= 1 - q;
                } else if (out === 'zoom') {
                    sc *= 1 + ease.inExpo(q) * 3;
                    op *= 1 - ease.inQuad(q);
                    blur += q * 10;
                } else if (out === 'squash') {
                    sc *= 1 - ease.inBack(q, 2);
                }
            }
            c.style.transform = `translateY(${ty}px) rotateX(${rx}deg) rotate(${rz}deg) scale(${Math.max(0, sc)})`;
            c.style.opacity = String(clamp(op));
            c.style.filter = blur > 0.2 ? `blur(${blur}px)` : '';
        });
        void n;
    }
}

/** A PMD-framed pixel-font label that pops open like an in-game window. */
export class Chip {
    constructor(parent, text, { size = 48, color = PAL.cream, x = 0, y = 0, origin = '50% 50%' } = {}) {
        this.root = el('div', 'chip pixel', parent, { fontSize: `${size}px`, lineHeight: `${size}px`, color });
        this.root.textContent = text;
        this.root.style.transformOrigin = origin;
        this.x = x;
        this.y = y;
        this.w = this.root.offsetWidth;
        this.h = this.root.offsetHeight;
    }

    update(lt, { inAt = 0, outAt = 1e9, x = this.x, y = this.y, anchor = 'center', s = 1 } = {}) {
        const a = lt - inAt;
        const b = lt - outAt;
        const sy = b > 0 ? 1 - ease.inBack(clamp(b / 0.22), 2) : ease.outBack(clamp(a / 0.28), 2.2);
        const sx = b > 0 ? 1 : lerp(0.6, 1, ease.outCubic(clamp(a / 0.28)));
        const ox = anchor === 'center' ? -this.w / 2 : anchor === 'right' ? -this.w : 0;
        tf(this.root, { x: x + ox, y: y - this.h / 2, sx: sx * s, sy: Math.max(0, sy) * s });
        this.root.style.opacity = a < 0 ? '0' : '1';
    }
}

// ---------------------------------------------------------------- panels

/** A gameplay clip in a framed panel, posed in 3-D. */
export class Panel {
    constructor(parent, film, M, clipName, { w = 960, h = 540, cls = 'panel' } = {}) {
        this.root = el('div', cls, parent, { width: `${w}px`, height: `${h}px` });
        const info = M.clips[clipName];
        this.clip = info ? new Clip(this.root, film, { ...info, w: 1920, h: 1080 }) : null;
        if (this.clip) {
            this.clip.canvas.style.width = '100%';
            this.clip.canvas.style.height = '100%';
            this.clip.canvas.classList.add('smooth');
        }
        this.w = w;
        this.h = h;
    }

    update({ x = W / 2, y = H / 2, s = 1, rx = 0, ry = 0, r = 0, z = 0, ct = 0, opacity = 1, persp = 1800 }) {
        this.root.style.transform = `perspective(${persp}px) translate3d(${x - this.w / 2}px, ${y - this.h / 2}px, ${z}px) rotateX(${rx}deg) rotateY(${ry}deg) rotate(${r}deg) scale(${s})`;
        this.root.style.transformOrigin = '50% 50%';
        this.root.style.opacity = String(opacity);
        this.clip?.at(ct);
    }
}

// ---------------------------------------------------------------- wipes

/**
 * The dungeon-grid wipe: the screen tiles over in squares on a diagonal
 * wave (`cover` 0..1), then tiles back off (`reveal` 0..1) to show what is
 * underneath. Colours alternate like a checker floor.
 */
export class TileWipe {
    constructor(parent, { cell = 120, colors = [PAL.ink, '#1d1650'], dir = 1 } = {}) {
        const { c, ctx } = canvas(parent);
        this.c = c;
        this.ctx = ctx;
        this.cell = cell;
        this.colors = colors;
        this.dir = dir;
    }

    update(cover, reveal = 0) {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, W, H);
        const cols = Math.ceil(W / this.cell);
        const rows = Math.ceil(H / this.cell);
        const span = cols + rows;
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                const d = (this.dir > 0 ? x + y : cols - x + y) / span;
                const pin = ease.outCubic(clamp(cover * 1.8 - d * 0.8));
                const pout = ease.inCubic(clamp(reveal * 1.8 - d * 0.8));
                const k = pin * (1 - pout);
                if (k <= 0) continue;
                const s = this.cell * k;
                ctx.fillStyle = this.colors[(x + y) % this.colors.length];
                ctx.fillRect(x * this.cell + (this.cell - s) / 2, y * this.cell + (this.cell - s) / 2, Math.ceil(s), Math.ceil(s));
            }
        }
    }
}

// ---------------------------------------------------------------- impacts

/** Shockwave rings and radial speed lines from a point. */
export class Burst {
    constructor(parent, { seed = 11, color = '#fff5de' } = {}) {
        const { c, ctx } = canvas(parent);
        this.ctx = ctx;
        this.color = color;
        const r = rng(seed);
        this.lines = Array.from({ length: 36 }, () => ({ a: r() * Math.PI * 2, len: 0.4 + r() * 0.6, w: 2 + r() * 6, d: r() * 0.08 }));
    }

    update(t, { x = W / 2, y = H / 2, R = 1100, rings = 2, lines = true, clear = true, color = this.color } = {}) {
        const ctx = this.ctx;
        if (clear) ctx.clearRect(0, 0, W, H);
        if (t < 0 || t > 1.4) return;
        for (let i = 0; i < rings; i++) {
            const tt = t - i * 0.09;
            if (tt <= 0) continue;
            const p = ease.outQuart(clamp(tt / 0.9));
            ctx.save();
            ctx.globalAlpha = (1 - p) * 0.9;
            ctx.strokeStyle = color;
            ctx.lineWidth = 60 * (1 - p) + 2;
            ctx.beginPath();
            ctx.arc(x, y, R * p, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
        if (!lines) return;
        ctx.save();
        ctx.strokeStyle = color;
        for (const l of this.lines) {
            const p = ease.outCubic(clamp((t - l.d) / 0.45));
            if (p <= 0 || p >= 1) continue;
            const r0 = 140 + p * 900;
            const r1 = r0 + l.len * 420 * (1 - p);
            ctx.globalAlpha = 1 - p;
            ctx.lineWidth = l.w * (1 - p);
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(l.a) * r0, y + Math.sin(l.a) * r0);
            ctx.lineTo(x + Math.cos(l.a) * r1, y + Math.sin(l.a) * r1);
            ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------------------------------------------------------------- dungeons

const NB = { S: 0x01, SE: 0x02, E: 0x04, NE: 0x08, N: 0x10, NW: 0x20, W: 0x40, SW: 0x80 };
// The game's 47-rule table (dungeon-tile-selector.ts REMAP_RULES), in order.
// prettier-ignore
const REMAP = [
    NB.E|NB.S|NB.SE, NB.W|NB.E|NB.SW|NB.S|NB.SE, NB.W|NB.SW|NB.S, NB.E|NB.S, NB.W|NB.E, NB.W|NB.S,
    NB.N|NB.NE|NB.E|NB.S|NB.SE, 255, NB.NW|NB.N|NB.W|NB.SW|NB.S, NB.N|NB.S, 0, NB.N|NB.W,
    NB.N|NB.NE|NB.E, NB.NW|NB.N|NB.NE|NB.W|NB.E, NB.NW|NB.N|NB.W, NB.N|NB.E, NB.S, -1,
    NB.NW|NB.N|NB.W|NB.E|NB.SW|NB.S, NB.N|NB.NE|NB.W|NB.E|NB.S|NB.SE, NB.W|NB.E|NB.S, NB.E, NB.N|NB.W|NB.E|NB.S, NB.W,
    NB.N|NB.W|NB.E|NB.SW|NB.S|NB.SE, NB.NW|NB.N|NB.NE|NB.W|NB.E|NB.S, NB.N|NB.W|NB.E, NB.N|NB.E|NB.S, NB.N, NB.N|NB.W|NB.S,
    NB.NW|NB.N|NB.NE|NB.W|NB.E|NB.SW|NB.S, NB.NW|NB.N|NB.NE|NB.W|NB.E|NB.S|NB.SE, NB.N|NB.NE|NB.E|NB.S, NB.NW|NB.N|NB.W|NB.S, NB.W|NB.E|NB.SW|NB.S, NB.W|NB.E|NB.S|NB.SE,
    NB.NW|NB.N|NB.W|NB.E|NB.SW|NB.S|NB.SE, NB.N|NB.NE|NB.W|NB.E|NB.SW|NB.S|NB.SE, NB.N|NB.E|NB.S|NB.SE, NB.N|NB.W|NB.SW|NB.S, NB.NW|NB.N|NB.W|NB.E, NB.N|NB.NE|NB.W|NB.E,
    NB.N|NB.W|NB.E|NB.S|NB.SE, NB.N|NB.W|NB.E|NB.SW|NB.S, NB.N|NB.NE|NB.W|NB.E|NB.S, NB.NW|NB.N|NB.W|NB.E|NB.S, NB.N|NB.NE|NB.W|NB.E|NB.SW|NB.S, NB.NW|NB.N|NB.W|NB.E|NB.S|NB.SE,
];

/** A corner only counts when both edges beside it do — the 256→47 reduction. */
function tileIndex(mask) {
    let m = mask;
    if (!(m & NB.N && m & NB.E)) m &= ~NB.NE;
    if (!(m & NB.N && m & NB.W)) m &= ~NB.NW;
    if (!(m & NB.S && m & NB.E)) m &= ~NB.SE;
    if (!(m & NB.S && m & NB.W)) m &= ~NB.SW;
    const i = REMAP.indexOf(m);
    return i < 0 ? 10 : i;
}

/** A small mystery-dungeon floor: rooms joined by corridors, maybe a pool. */
export function genFloor(cols, rows, seed, { rooms = 4, water = true } = {}) {
    const r = rng(seed);
    const g = Array.from({ length: rows }, () => new Array(cols).fill(0)); // 0 wall, 1 floor, 2 secondary
    const centres = [];
    for (let k = 0; k < rooms; k++) {
        const w = 4 + Math.floor(r() * Math.max(2, cols / 3));
        const h = 3 + Math.floor(r() * Math.max(2, rows / 3));
        const x0 = 1 + Math.floor(r() * Math.max(1, cols - w - 2));
        const y0 = 1 + Math.floor(r() * Math.max(1, rows - h - 2));
        for (let y = y0; y < Math.min(rows - 1, y0 + h); y++) for (let x = x0; x < Math.min(cols - 1, x0 + w); x++) g[y][x] = 1;
        centres.push([Math.floor(x0 + w / 2), Math.floor(y0 + h / 2)]);
    }
    for (let k = 1; k < centres.length; k++) {
        let [x, y] = centres[k - 1];
        const [tx, ty] = centres[k];
        while (x !== tx) {
            g[y][x] = 1;
            x += Math.sign(tx - x);
        }
        while (y !== ty) {
            g[y][x] = 1;
            y += Math.sign(ty - y);
        }
    }
    if (water) {
        const wx = Math.floor(r() * cols);
        const wy = Math.floor(r() * rows);
        const rad = 1.5 + r() * 2.5;
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (g[y][x] === 0 && Math.hypot(x - wx, y - wy) < rad) g[y][x] = 2;
    }
    return g;
}

const floorCache = new Map();

/**
 * Render a generated floor in a dungeon's real tileset (24px tiles,
 * autotiled with the game's own 47-rule table) to an offscreen canvas.
 */
export async function renderFloor(M, tileset, { cols = 12, rows = 8, seed = 1, rooms, water, grid } = {}) {
    if (grid) {
        rows = grid.length;
        cols = grid[0].length;
    }
    const key = grid ? `${tileset}:grid:${JSON.stringify(grid)}` : `${tileset}:${cols}x${rows}:${seed}`;
    if (floorCache.has(key)) return floorCache.get(key);
    const ts = M.tilesets[tileset];
    const cv = document.createElement('canvas');
    cv.width = cols * 24;
    cv.height = rows * 24;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (!ts) {
        ctx.fillStyle = '#222';
        ctx.fillRect(0, 0, cv.width, cv.height);
        floorCache.set(key, cv);
        return cv;
    }
    const img = await image(ts.url);
    // `grid` (rows of 0 wall / 1 floor / 2 secondary) hand-authors the room;
    // otherwise one is generated. Out of bounds is always wall.
    const g = grid ?? genFloor(cols, rows, seed, { rooms: rooms ?? Math.max(2, Math.round((cols * rows) / 40)), water });
    const kind = ['wall', 'secondary', 'floor'];
    const typeAt = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : g[y][x] === 1 ? 2 : g[y][x] === 2 ? 1 : 0);
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const t = typeAt(x, y);
            const same = (dx, dy) => typeAt(x + dx, y + dy) === t;
            let m = 0;
            if (same(0, 1)) m |= NB.S;
            if (same(1, 1)) m |= NB.SE;
            if (same(1, 0)) m |= NB.E;
            if (same(1, -1)) m |= NB.NE;
            if (same(0, -1)) m |= NB.N;
            if (same(-1, -1)) m |= NB.NW;
            if (same(-1, 0)) m |= NB.W;
            if (same(-1, 1)) m |= NB.SW;
            // Secondary terrain sits on floor: paint floor under it first.
            if (t === 1) {
                const f = ts.frames['floor_7'];
                if (f) ctx.drawImage(img, f[0], f[1], 24, 24, x * 24, y * 24, 24, 24);
            }
            const fr = ts.frames[`${kind[t]}_${tileIndex(m)}`] ?? ts.frames[`${kind[t]}_7`];
            if (fr) ctx.drawImage(img, fr[0], fr[1], 24, 24, x * 24, y * 24, 24, 24);
        }
    }
    floorCache.set(key, cv);
    return cv;
}

// ---------------------------------------------------------------- portraits

/** A PMD portrait (40×40) in a cream frame. Missing → a "?" silhouette. */
export function portrait(parent, M, name, emotion = 'Normal', size = 160) {
    const p = M.portraits[name];
    const url = p?.[emotion] ?? p?.Normal;
    const box = el('div', 'portrait', parent, { width: `${size}px`, height: `${size}px` });
    if (url) {
        const img = el('img', '', box, { width: '100%', height: '100%', display: 'block' });
        img.src = url;
    } else {
        box.style.background = 'linear-gradient(160deg, #2a2070, #120d38)';
        const q = el('div', 'pixel', box, { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center', color: '#8f86d9', fontSize: `${Math.round(size * 0.6 / 16) * 16}px` });
        q.textContent = '?';
    }
    return box;
}

export function portraitUrls(M, names, emotion = 'Normal') {
    return names.map(n => M.portraits[n]?.[emotion] ?? M.portraits[n]?.Normal).filter(Boolean);
}

// ---------------------------------------------------------------- dialog

/** The game's dialog window: portrait on the left, typed pixel text. */
export class Dialog {
    constructor(parent, M, { name, emotion = 'Normal', speaker = '', text = '', w = 1500, x = W / 2, y = 860 } = {}) {
        this.root = el('div', 'abs', parent);
        this.box = el('div', 'pmd-frame abs', this.root, { width: `${w}px`, height: '220px', left: `${180}px`, top: '0' });
        this.face = portrait(this.root, M, name, emotion, 200);
        Object.assign(this.face.style, { left: '0', top: '10px' });
        this.who = el('div', 'pixel abs', this.box, { color: PAL.gold, fontSize: '32px', left: '8px', top: '-6px' });
        this.who.textContent = speaker;
        this.txt = el('div', 'pixel abs', this.box, { color: PAL.cream, fontSize: '48px', left: '8px', top: '44px', whiteSpace: 'pre' });
        this.text = text;
        this.x = x;
        this.y = y;
        this.w = w + 180;
    }

    update(lt, { inAt = 0, cps = 26, outAt = 1e9 } = {}) {
        const a = lt - inAt;
        const b = lt - outAt;
        const sy = b > 0 ? 1 - ease.inBack(clamp(b / 0.25)) : ease.outBack(clamp(a / 0.3), 1.6);
        tf(this.root, { x: this.x - this.w / 2, y: this.y - 110, sy: Math.max(0, sy) });
        this.root.style.transformOrigin = '50% 50%';
        this.root.style.opacity = a < 0 ? '0' : '1';
        const n = clamp(Math.floor((a - 0.25) * cps), 0, this.text.length);
        this.txt.textContent = this.text.slice(0, n);
    }
}

// ---------------------------------------------------------------- logo

/**
 * The wordmark: "PMD" in the game's own pixel face, gold, extruded deep and
 * outlined like the title screen's; "ONLINE" in tracked display caps on a
 * ribbon beneath; a wish-star dotting the composition. Built from DOM so
 * the film can animate it letter by letter; its resting pose is the PNG
 * the title screen draws (render.mjs --logo).
 */
export class Logo {
    constructor(parent) {
        // 1200×560 box; (600, 280) is the mark's optical centre.
        this.root = el('div', 'abs', parent, { width: '1200px', height: '560px' });
        this.root.style.transformOrigin = '600px 280px';
        const SIZE = 460;
        const row = el('div', 'abs', this.root, { left: '0', top: '-46px', width: '1200px', height: '420px', display: 'flex', justifyContent: 'center', gap: '10px' });
        // The extrusion: one stacked text-shadow per pixel of depth, dark
        // amber into near-black, then the outline. The face sits on top.
        const depth = [];
        for (let d = 1; d <= 26; d++) depth.push(`${d * 0.6}px ${d * 1.1}px 0 ${d < 19 ? '#8a4d12' : '#4a2808'}`);
        depth.push('8px 30px 18px rgba(0,0,0,0.45)');
        this.glyphs = ['P', 'M', 'D'].map(ch => {
            const g = el('div', '', row, { position: 'relative', display: 'inline-block' });
            g.style.transformOrigin = '50% 85%';
            const body = el('div', 'pixel', g, { fontSize: `${SIZE}px`, lineHeight: '1', color: '#8a4d12', WebkitTextStroke: '14px #2a1808', textShadow: depth.join(', ') });
            body.textContent = ch;
            const face = el('div', 'pixel gold-text', g, { position: 'absolute', left: '0', top: '0', fontSize: `${SIZE}px`, lineHeight: '1' });
            face.textContent = ch;
            const hi = el('div', 'pixel', g, {
                position: 'absolute', left: '0', top: '0', fontSize: `${SIZE}px`, lineHeight: '1',
                background: 'linear-gradient(180deg, rgba(255,255,255,0.7) 0%, rgba(255,255,255,0) 30%)',
                WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            });
            hi.textContent = ch;
            const shine = el('div', 'pixel', g, {
                position: 'absolute', left: '0', top: '0', fontSize: `${SIZE}px`, lineHeight: '1',
                background: 'linear-gradient(110deg, rgba(255,255,255,0) 42%, rgba(255,255,255,1) 50%, rgba(255,255,255,0) 58%)',
                backgroundSize: '320% 100%', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
            });
            shine.textContent = ch;
            return { g, shine };
        });
        // The ribbon: a coral band with folded tails, "ONLINE" tracked wide.
        this.ribbon = el('div', 'abs', this.root, { left: '190px', top: '384px', width: '820px', height: '130px' });
        this.ribbon.style.transformOrigin = '410px 65px';
        for (const side of [-1, 1]) {
            // The tail's outline: a dark copy 7 px larger behind it
            // (clip-path clips box-shadow, so it cannot carry one).
            el('div', 'abs', this.ribbon, {
                left: side < 0 ? '-80px' : '723px', top: '27px', width: '174px', height: '110px',
                background: '#2a1808',
                clipPath: side < 0 ? 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 30% 50%)' : 'polygon(0 0, 100% 0, 70% 50%, 100% 100%, 0 100%)',
            });
            el('div', 'abs', this.ribbon, {
                left: side < 0 ? '-70px' : '730px', top: '34px', width: '160px', height: '96px',
                background: '#a02a25', boxShadow: '0 0 0 6px #2a1808',
                clipPath: side < 0 ? 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 30% 50%)' : 'polygon(0 0, 100% 0, 70% 50%, 100% 100%, 0 100%)',
            });
        }
        el('div', 'abs', this.ribbon, { left: '0', top: '0', width: '820px', height: '112px', background: 'linear-gradient(180deg, #ff8a78 0%, #ee4b40 55%, #c2342e 100%)', borderRadius: '10px', boxShadow: 'inset 0 6px 0 rgba(255,255,255,0.35), inset 0 -8px 0 rgba(0,0,0,0.18), 0 0 0 7px #2a1808, 0 18px 0 #2a1808' });
        this.word = el('div', 'display abs', this.ribbon, { left: '0', top: '10px', width: '820px', textAlign: 'center', fontSize: '100px', color: '#fff5de', letterSpacing: '0.34em', textIndent: '0.34em', fontStretch: '100%', textShadow: '0 6px 0 #7a1d19' });
        this.wordChars = letters(this.word, 'ONLINE');
        // The wish-star that crowns the "D".
        this.star = el('div', 'abs', this.root, { left: '880px', top: '-70px', width: '160px', height: '160px' });
        this.starC = canvas(this.star, 160, 160, 'abs');
    }

    /** `t0` is when the build starts; everything else follows local time. */
    update(lt, { x = W / 2, y = H / 2, s = 1, t0 = 0, shineAt = 1.0, idle = true, opacity = 1, settled = false } = {}) {
        const a = settled ? 99 : lt - t0;
        const bob = idle && !settled ? Math.sin((a - 1.4) * 1.5) * 6 * clamp(a - 1.4) : 0;
        tf(this.root, { x: x - 600, y: y - 280 + bob, s });
        this.root.style.opacity = String(opacity);
        this.glyphs.forEach((G, i) => {
            const at = a - i * 0.08;
            const k = clamp(at / 0.45);
            const sc = lerp(3.2, 1, ease.outExpo(k));
            const drop = at > 0 ? (1 - spring(at, 2.2, 0.42)) * -40 : 0;
            G.g.style.transform = `translateY(${drop}px) scale(${sc})`;
            G.g.style.opacity = String(clamp(at / 0.06));
            G.g.style.filter = k < 1 ? `blur(${(1 - ease.outCubic(k)) * 18}px)` : '';
            const sh = settled ? -1 : (((a - shineAt - i * 0.08) % 3.4) + 3.4) % 3.4 / 0.8;
            G.shine.style.backgroundPosition = `${lerp(100, -20, clamp(sh))}% 0`;
            G.shine.style.opacity = sh > 0 && sh < 1 ? '1' : '0';
        });
        const rb = clamp((a - 0.3) / 0.45);
        this.ribbon.style.transform = `scaleX(${ease.outBack(rb, 1.4)}) scaleY(${ease.outCubic(rb)})`;
        this.ribbon.style.opacity = String(clamp(rb * 4));
        this.wordChars.forEach((c, i) => {
            const k = clamp((a - 0.48 - i * 0.045) / 0.35);
            c.style.transform = `translateY(${(1 - ease.outBack(k, 2.2)) * 60}px)`;
            c.style.opacity = String(k);
        });
        const sk = clamp((a - 0.8) / 0.45);
        const { ctx } = this.starC;
        ctx.clearRect(0, 0, 160, 160);
        if (sk > 0) {
            const pulse = settled ? 1 : 0.88 + 0.12 * Math.sin(lt * 5);
            const e = ease.outBack(sk, 2.4);
            glow(ctx, 80, 80, 78 * e, 'rgba(255,214,90,0.85)');
            sparkle(ctx, 80, 80, 66 * e * pulse, '#fff');
            sparkle(ctx, 80, 80, 34 * e * pulse, '#ffe38a');
        }
    }
}

// ---------------------------------------------------------------- sprites

/** A sprite that can be dropped into a scene by species name. */
export function sprite(parent, M, name, scale = 4) {
    return new Sprite(parent, M.sprites[name], { scale });
}

export { DIR };

/** Every image a list of species needs, for preloading. */
export function spriteUrls(M, names) {
    const out = [];
    for (const n of names) for (const a of Object.values(M.sprites[n]?.anims ?? {})) out.push(a.url);
    return out;
}

/** Drop shadow ellipse under a sprite, drawn into a canvas. */
export function shadow(ctx, x, y, w, alpha = 0.35) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x, y, w, w * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

export { map, prog, lerp, clamp, ease, spring, noise, rng, tf, el };
