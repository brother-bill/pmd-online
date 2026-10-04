/**
 * Round 2 — "Storybook: The Last Page".
 *
 * A picture book of the Rescue Team's world, read slowly, on cream paper.
 *   0.00–4.90  page 1, the mailbox: a watercolour bloom is already open on
 *              the first note and spreads until the page is painted.
 *   4.05–5.75  soak: page 1 recedes to its ink lines (4.05–4.80) and page 2
 *              wicks up from the bottom as a soft front (4.55–5.75) to
 *   4.90–8.11  page 2, forest light: "Please. Somebody. / Remember with me."
 *   8.11–9.56  warm-light dissolve: page 2 pales into the light, page 3 opens
 *              out of it from the centre (8.50–9.56) to
 *   8.11–12.46 page 3, the meadow: a party of four walks in single file into
 *              the clearing and greets the painted pair on 11.97.
 *  12.46–15.36 the page peels away (flat 2-D peel) to the last page,
 *  15.36–16.51 the job board, where a new notice unrolls from its pin and
 *              inks in on the final chord (15.84): the wordmark.
 *
 * ONE camera path for the whole film (cam()). From 9.56 the zoom is locked
 * at 1.00 so the pixel sprites are never scaled; the last 35 px of drift
 * land at zero velocity on 15.84, exactly on the title framing (3.png at
 * 1.6×, origin (−11, −64)). Everything is one canvas (`Book`) plus two DOM
 * overlays (the caption and the notice) — all pure functions of time.
 */

import { DIR, clamp, ease, el, image, lerp, rng, turnDir, walkTime } from '../engine.js';
import { W, H } from '../kit.js';
import { CanvasSprite, INK, PAPER, PAPER_BACK, PIN_DX, ROLL_Y0, buildNotice, drawGrain, leaf, noise2, noticeNoiseURL, ringNoise, rollSag, smooth, titleCutouts, titleLeaves } from './storybook/lib.js';

// ---------------------------------------------------------------- timing (the song's grid)

const T = {
    bloomEnd: 4.4,
    soak0: 4.05, // page 1 starts to recede to its ink lines
    recede1: 4.8, // ... and is back to pencil by here
    soak2: 4.55, // page 2 starts to wick up from the bottom
    soak1: 5.75,
    cap1: 5.39,
    cap2: 5.87,
    leavesOut0: 7.34,
    leavesOut1: 7.9,
    rest: 7.9,
    down: 8.11,
    xf0: 8.11, // page 2 pales into the light
    xf2: 8.5, // page 3 opens out of the light
    glowPeak: 8.8,
    xf1: 9.56,
    lock: 9.56,
    stop: 11.97,
    greet: 11.97,
    turn0: 12.46,
    turn1: 15.36,
    glint: 15.36,
    card: 15.36,
    fg: 15.0,
    chord: 15.84,
    settled: 16.51,
};

/** The film's τ: title-screen time. The title screen's t = 0 is film t = 19. */
const TAU0 = 19;

/**
 * The notice (wordmark) on the board: 1.2× the 340×250 sheet = 408×300,
 * pinned at (960, 235), just inside the board panel's top frame line
 * (panel x 775–1150, y 225–540). Its lower-left corner tucks BEHIND
 * Psyduck's head (his head is a cutout drawn over it), which is the depth
 * the painting implies: Psyduck stands in front of the board.
 */
const NOTICE = { pinX: 960 + PIN_DX * 1.2, pinY: 235, k: 1.2 };

/** The notice's rectangle on screen (leaves never cross it). */
const NOTICE_RECT = { x0: 750, x1: 1170, y0: 215, y1: 520, f: 24 };
function inNotice(x, y) {
    const R = NOTICE_RECT;
    return smooth(R.x0 - R.f, R.x0, x) * (1 - smooth(R.x1, R.x1 + R.f, x)) * smooth(R.y0 - R.f, R.y0, y) * (1 - smooth(R.y1, R.y1 + R.f, y));
}

// ---------------------------------------------------------------- pages (world = page slot 1920×1080)

const PAGES = {
    p1: { key: 'feature/main-menu/1.png', S: 1.5, ox: 0, oy: 0 },
    p2: { key: 'feature/main-menu/2.png', S: 1.5, ox: 0, oy: 0 },
    p3: { key: 'feature/main-menu/4.png', S: 1.56, ox: -38, oy: -22 },
    pj: { key: 'feature/main-menu/3.png', S: 1.6, ox: -11, oy: -64 },
};

/** Dissolve shape: alpha = smoothstep(−0.8, 0.8, a·prog − a/2 + ramp + n·(fbm − 0.5)),
 *  ramp ∈ ±ramp/2. a − ramp − n ≥ 1.6, so every cell is out at prog 0 and in at 1. */
const XF = { a: 5.2, ramp: 3.2, n: 0.35 };

/** Dissolve field: world space in 8 px cells. */
const FC = 8;
const FW = W / FC;
const FH = H / FC;

/** The cloud shadow over the last page (title + film end): multiply, drifting
 *  right across the meadow in front of the board (not over the paper margin). */
const CLOUD = { w: 1150, h: 560, cy: 700, a: 0.22, v: 18, x0: 720 };

/** The sea shimmer: screen region (620×240 from x, y) and its strips
 *  [y, length, x phase, alpha, pulse phase]. */
const SHIM = {
    x: 0,
    y: 470,
    alpha: 0.6,
    count: 4,
    // the open water: right of the fence, and left of it (behind the posts
    // and Psyduck's tuft the mask hides the strokes)
    boxes: [
        { x0: 386, x1: 560, y0: 520, y1: 588, len: [70, 120] },
        { x0: 10, x1: 170, y0: 528, y1: 650, len: [70, 120] },
    ],
};

// ---------------------------------------------------------------- the camera: one analytic path

const sine = ease.inOutSine;
function cam(t) {
    if (t < T.rest) {
        const e = sine(clamp(t / T.rest));
        return { z: Math.exp(lerp(Math.log(1.16), Math.log(1.07), e)), cx: lerp(830, 975, e), cy: lerp(480, 540, e) };
    }
    if (t < T.down) return { z: 1.07, cx: 975, cy: 540 };
    if (t < T.lock) {
        const e = sine(clamp((t - T.down) / (T.lock - T.down)));
        return { z: Math.exp(lerp(Math.log(1.07), 0, e)), cx: lerp(975, 995, e), cy: 540 };
    }
    const e = sine(clamp((t - T.lock) / (T.chord - T.lock)));
    return { z: 1, cx: lerp(995, 960, e), cy: 540 };
}

/** Canvas transform for a page under the camera. */
function pageTf(ctx, page, c) {
    const a = page.S * c.z;
    ctx.setTransform(a, 0, 0, a, (page.ox - c.cx) * c.z + W / 2, (page.oy - c.cy) * c.z + H / 2);
}
function worldTf(ctx, c) {
    ctx.setTransform(c.z, 0, 0, c.z, -c.cx * c.z + W / 2, -c.cy * c.z + H / 2);
}

// ---------------------------------------------------------------- the party (page 3)

// Feet targets (world px): the open clearing below Bulbasaur, right of
// Charmander and in front of the grass tuft — the middle of the page.
const PARTY = [
    { name: 'Cyndaquil', x: 855, y: 930 },
    { name: 'Riolu', x: 1015, y: 954 },
    { name: 'Mudkip', x: 1175, y: 968 },
    { name: 'Skitty', x: 1335, y: 948 },
];
const SPR_SCALE = 6;
const WALK_V = 330; // px/s at scale 6
const DECEL = 0.3; // s ease-out into the stop

/** Distance still to walk at time t (constant speed, linear decel over DECEL into T.stop). */
function remaining(t) {
    const dt = T.stop - t;
    if (dt <= 0) return 0;
    if (dt <= DECEL) return (WALK_V * dt * dt) / (2 * DECEL);
    return WALK_V * dt - (WALK_V * DECEL) / 2;
}

/** A 4-point star with real arms (outer radius r, waist w). */
function star(ctx, x, y, r, w, color, alpha) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const rr = i % 2 ? w : r;
        const px = x + Math.cos(a) * rr;
        const py = y + Math.sin(a) * rr;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

// ---------------------------------------------------------------- the book: one canvas

class Book {
    constructor(root, M) {
        this.M = M;
        this.canvas = el('canvas', 'layer smooth', root);
        this.canvas.width = W;
        this.canvas.height = H;
        this.ctx = this.canvas.getContext('2d');
        this.off = this.mk(W, H); // a page layer
        this.off2 = this.mk(W, H); // page 3 layer (L3)
        this.mask = this.mk(W / 2, H / 2); // bloom mask, half res
        this.rim = this.mk(W / 2, H / 2); // pigment pooling, half res
        this.soak = this.mk(FW, FH); // dissolve mask in world space (8 px cells)
        this.shim = this.mk(620, 240); // sea shimmer (screen space)
    }

    /** The layers that sit OVER the notice: Psyduck's head, the leaves,
     *  the glint (fg canvas) and the cloud shadow (a multiply div). */
    overlays(root) {
        this.fg = el('canvas', 'layer smooth', root);
        this.fg.width = W;
        this.fg.height = H;
        this.fgx = this.fg.getContext('2d');
        this.shade = el('div', 'abs', root, {
            left: '0',
            top: '0',
            width: `${CLOUD.w}px`,
            height: `${CLOUD.h}px`,
            background: `radial-gradient(closest-side, rgba(106,90,64,${CLOUD.a}) 0%, rgba(106,90,64,${(CLOUD.a * 0.88).toFixed(3)}) 55%, rgba(106,90,64,0) 100%)`,
            mixBlendMode: 'multiply',
            opacity: '0',
            pointerEvents: 'none',
        });
    }

    mk(w, h) {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return { c, x: c.getContext('2d') };
    }

    async load({ film = true } = {}) {
        const M = this.M;
        this.img = {};
        const keys = film ? ['p1', 'p2', 'p3', 'pj'] : ['pj'];
        for (const k of keys) this.img[k] = await image(M.maps[PAGES[k].key]);
        // The title painting split for depth and life (see titleCutouts).
        this.cut = titleCutouts(this.img.pj);
        this.pjBase = this.cut.base;
        // The sea mask in screen space at the title framing (shimmer clip).
        const wm = this.mk(620, 240);
        wm.x.setTransform(PAGES.pj.S, 0, 0, PAGES.pj.S, PAGES.pj.ox - SHIM.x, PAGES.pj.oy - SHIM.y);
        wm.x.imageSmoothingEnabled = true;
        wm.x.filter = 'blur(1.5px)';
        wm.x.drawImage(this.cut.water, 0, 0);
        this.waterMask = wm.c;
        if (film) {
            // Page 1's underdrawing: the painting as ink linework.
            const u = this.mk(1280, 720);
            u.x.filter = 'grayscale(1) contrast(2.2) brightness(1.5)';
            u.x.drawImage(this.img.p1, 0, 0);
            u.x.filter = 'none';
            // Clamp to pencil: large dark fills (the hut's roof and wheel)
            // lift to lum 110 so they read as line work, not a smudge.
            {
                const ud = u.x.getImageData(0, 0, 1280, 720);
                for (let i = 0; i < ud.data.length; i += 4) {
                    const v = Math.max(110, ud.data[i]);
                    ud.data[i] = ud.data[i + 1] = ud.data[i + 2] = v;
                }
                u.x.putImageData(ud, 0, 0);
            }
            this.under = u.c;
            // The dissolve field (world space, 8 px cells): broad noise at
            // 1/900 px plus a quarter-weight octave, and the two ramps that
            // give each dissolve its direction (soak rises from the bottom
            // of the page; the light opens from the frame centre).
            const n = FW * FH;
            this.field = new Float32Array(n);
            this.rampSoak = new Float32Array(n);
            this.rampLight = new Float32Array(n);
            for (let j = 0; j < FH; j++) {
                for (let i = 0; i < FW; i++) {
                    const x = (i + 0.5) * FC;
                    const y = (j + 0.5) * FC;
                    const k = j * FW + i;
                    this.field[k] = (noise2(x / 900, y / 900, 31) + 0.25 * noise2(x / 450, y / 450, 48)) / 1.25;
                    // Ramps dominate the noise: each dissolve is a visible soft
                    // front, with about half the frame mixed at any instant.
                    this.rampSoak[k] = XF.ramp * (y / 1080 - 0.5);
                    this.rampLight[k] = XF.ramp * (0.5 - Math.hypot(x - 985, (y - 540) * 1.4) / 1241);
                }
            }
            this.soakImg = this.soak.x.createImageData(FW, FH);
            // Party sprites, ×6 nearest upscale.
            this.party = [];
            for (const p of PARTY) {
                const s = new CanvasSprite(M.sprites[p.name], SPR_SCALE);
                await s.ready(['Walk', 'Idle', 'Hop']);
                this.party.push({ ...p, s });
            }
        }
    }

    // ---- page painters (into ctx, under the camera)

    paper(ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.fillStyle = PAPER;
        ctx.fillRect(0, 0, W, H);
    }

    painting(ctx, k, c, grainA = 0.06) {
        const p = PAGES[k];
        pageTf(ctx, p, c);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(k === 'pj' && this.pjBase ? this.pjBase : this.img[k], 0, 0);
        if (grainA) drawGrain(ctx, grainA, 0, 0, 1280, 720);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    /** The bloom's outline in world px (page 1). */
    bloomPath(ctx, cx, cy, R, t, seed) {
        ctx.beginPath();
        const N = 72;
        for (let i = 0; i <= N; i++) {
            const th = (i / N) * Math.PI * 2;
            const r = R * (1 + 0.15 * ringNoise(th, 3, seed, 0.05 * t) + 0.07 * ringNoise(th, 7, seed + 4, 0.03 * t) + 0.03 * ringNoise(th, 17, seed + 9));
            const x = cx + Math.cos(th) * r;
            const y = cy + Math.sin(th) * r;
            if (i) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
        }
        ctx.closePath();
    }

    bloomR(t) {
        // One continuous wash from zero velocity, slow at first so the
        // page is still being painted on the 3.43/3.92 accents, plus one
        // permanent swell on the 1.00 accent that paints Totodile in.
        return 470 + 1080 * sine(clamp(t / T.bloomEnd)) ** 1.35 + 90 * sine(clamp((t - 1.0) / 0.6));
    }
    lobeR() {
        // The separate Pelipper lobe was cut: the main wash reaches him
        // first, and the lobe only drew a stray rim inside painted sky.
        return 0;
    }

    /** Page 1: paper, underdrawing, the painted bloom, its pigment rim. */
    page1(ctx, t, c) {
        this.paper(ctx);
        pageTf(ctx, PAGES.p1, c);
        drawGrain(ctx, 0.06, 0, 0, 1280, 720);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = 0.3;
        ctx.drawImage(this.under, 0, 0);
        ctx.restore();
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        const R = this.bloomR(t);
        const LR = this.lobeR(t);
        const full = t >= T.bloomEnd + 0.05;
        // From 4.05 page 1 recedes to its ink lines (the opening bloom in
        // reverse), so its colour is gone before page 2's arrives.
        const keep = 1 - smooth(T.soak0, T.recede1, t);
        if (keep <= 0) return;
        if (full) {
            ctx.globalAlpha = keep;
            this.painting(ctx, 'p1', c);
            ctx.globalAlpha = 1;
            return;
        }
        // Mask at half resolution, in world space (rides the camera).
        const m = this.mask.x;
        m.setTransform(1, 0, 0, 1, 0, 0);
        m.clearRect(0, 0, W / 2, H / 2);
        m.setTransform(c.z / 2, 0, 0, c.z / 2, (-c.cx * c.z + W / 2) / 2, (-c.cy * c.z + H / 2) / 2);
        m.filter = `blur(${(12 * c.z).toFixed(1)}px)`;
        // A pale bleed ahead of the wash, then the wash itself.
        m.fillStyle = 'rgba(255,255,255,0.42)';
        this.bloomPath(m, 520, 520, R * 1.07 + 18, t, 3);
        m.fill();
        if (LR > 1) {
            this.bloomPath(m, 1305, 225, LR * 1.1 + 12, t, 7);
            m.fill();
        }
        m.fillStyle = '#fff';
        this.bloomPath(m, 520, 520, R, t, 3);
        m.fill();
        if (LR > 1) {
            this.bloomPath(m, 1305, 225, LR, t, 7);
            m.fill();
        }
        m.filter = 'none';
        // The painted layer, cut by the mask.
        const o = this.off.x;
        o.setTransform(1, 0, 0, 1, 0, 0);
        o.globalCompositeOperation = 'source-over';
        o.clearRect(0, 0, W, H);
        this.painting(o, 'p1', c);
        // Pigment pooling: a faint darker edge where the wash is drying, in
        // broken stretches (about a third of the perimeter), drawn INTO the
        // paint before the mask so it never darkens bare paper.
        const rm = this.rim.x;
        rm.setTransform(1, 0, 0, 1, 0, 0);
        rm.clearRect(0, 0, W / 2, H / 2);
        rm.setTransform(c.z / 2, 0, 0, c.z / 2, (-c.cx * c.z + W / 2) / 2, (-c.cy * c.z + H / 2) / 2);
        rm.strokeStyle = 'rgb(150,110,60)';
        rm.lineWidth = 12;
        rm.lineCap = 'round';
        const Rr = R * 0.97 - 8;
        const NS = 144;
        let prev = null;
        for (let i = 0; i <= NS; i++) {
            const th = (i / NS) * Math.PI * 2;
            const r = Rr * (1 + 0.15 * ringNoise(th, 3, 3, 0.05 * t) + 0.07 * ringNoise(th, 7, 7, 0.03 * t) + 0.03 * ringNoise(th, 17, 12));
            const p = [520 + Math.cos(th) * r, 520 + Math.sin(th) * r];
            if (prev) {
                const a = smooth(0.12, 0.5, ringNoise(th, 7, 21, 0.02 * t));
                if (a > 0.01) {
                    rm.globalAlpha = a;
                    rm.beginPath();
                    rm.moveTo(prev[0], prev[1]);
                    rm.lineTo(p[0], p[1]);
                    rm.stroke();
                }
            }
            prev = p;
        }
        rm.globalAlpha = 1;
        o.save();
        o.globalCompositeOperation = 'multiply';
        o.globalAlpha = 0.1;
        o.filter = `blur(${(3 * c.z).toFixed(1)}px)`; // ×2 on upscale ≈ 6 px
        o.imageSmoothingEnabled = true;
        o.drawImage(this.rim.c, 0, 0, W, H);
        o.restore();
        o.globalCompositeOperation = 'destination-in';
        o.imageSmoothingEnabled = true;
        o.drawImage(this.mask.c, 0, 0, W, H);
        o.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = keep;
        ctx.drawImage(this.off.c, 0, 0);
        ctx.globalAlpha = 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    /** Page 2's own life: dapple and wind-blown leaves (screen space). */
    page2Life(ctx, t, c, alpha) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // Dappled light: soft blobs drifting left, soft-light.
        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        for (let i = 0; i < 5; i++) {
            const r = rng(300 + i);
            const x0 = r() * 2300;
            const y0 = 120 + r() * 760;
            const x = ((((x0 - 12 * t) % 2300) + 2300) % 2300) - 190 + Math.sin(t * 0.7 + i) * 20;
            const y = y0 + Math.cos(t * 0.5 + i * 2) * 20;
            const g = ctx.createRadialGradient(x, y, 0, x, y, 260);
            g.addColorStop(0, 'rgba(255,240,200,0.5)');
            g.addColorStop(1, 'rgba(255,240,200,0)');
            ctx.globalAlpha = 0.44 * alpha;
            ctx.fillStyle = g;
            ctx.fillRect(x - 260, y - 260, 520, 520);
        }
        ctx.restore();
        // Leaves blown right → left with the painted wind.
        const la = alpha * (1 - smooth(T.leavesOut0, T.leavesOut1, t));
        if (la <= 0) return;
        for (let i = 0; i < 8; i++) {
            const r = rng(700 + i * 13);
            const x0 = r() * 2240;
            const y0 = 140 + r() * 700;
            const v = 105 + r() * 30;
            const len = 14 + r() * 8;
            const ph = r() * 6.28;
            const x = ((((x0 - v * t) % 2240) + 2240) % 2240) - 160;
            const y = y0 + Math.sin(t * 2.1 + ph) * 18 + (t - 5) * 6;
            const rot = Math.sin(t * 1.7 + ph) * 0.44 + ph * 0.3;
            // Fade near the frame edges so nothing pops on the wrap.
            const ea = smooth(-140, -40, x) * (1 - smooth(1960, 2060, x));
            leaf(ctx, x, y, len, rot, i % 2 ? '#8cc65a' : '#5fa043', la * ea, 0.6 + 0.4 * Math.cos(t * 2.6 + ph));
        }
    }

    page2(ctx, t, c) {
        this.paper(ctx);
        this.painting(ctx, 'p2', c);
        this.page2Life(ctx, t, c, 1);
        // The breath before the downbeat: brightness 1 → 0.94 → 1.
        const dip = 0.06 * (sine(clamp((t - T.leavesOut0) / (T.rest - T.leavesOut0))) - sine(clamp((t - T.down) / (8.84 - T.down))));
        if (dip > 0.0005) {
            ctx.save();
            ctx.globalCompositeOperation = 'multiply';
            const v = Math.round(255 * (1 - dip));
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(0, 0, W, H);
            ctx.restore();
        }
    }

    /**
     * A dissolve mask: a soft FRONT that the ramp drives and broad noise only
     * roughens (see XF). prog is LINEAR in time; the smoothstep is the ease.
     * Each point changes over ~30 % of the dissolve, and about half the
     * frame is mixed at any instant, so the direction (bottom-up for the
     * soak, centre-out for the light) is visible.
     */
    xfadeMask(prog, ramp) {
        const d = this.soakImg.data;
        const f = this.field;
        const base = XF.a * (prog - 0.5);
        for (let i = 0; i < f.length; i++) d[i * 4 + 3] = smooth(-0.8, 0.8, base + XF.n * (f[i] - 0.5) + ramp[i]) * 255;
        this.soak.x.putImageData(this.soakImg, 0, 0);
    }

    /** Draw layer `src` over ctx through the dissolve mask (world space). */
    throughMask(ctx, src, c) {
        const o = this.off.x;
        o.setTransform(1, 0, 0, 1, 0, 0);
        o.globalCompositeOperation = 'source-over';
        o.clearRect(0, 0, W, H);
        o.drawImage(src, 0, 0);
        o.globalCompositeOperation = 'destination-in';
        o.imageSmoothingEnabled = true;
        o.imageSmoothingQuality = 'high';
        o.setTransform(FC * c.z, 0, 0, FC * c.z, -c.cx * c.z + W / 2, -c.cy * c.z + H / 2);
        o.drawImage(this.soak.c, 0, 0);
        o.setTransform(1, 0, 0, 1, 0, 0);
        o.globalCompositeOperation = 'source-over';
        ctx.drawImage(this.off.c, 0, 0);
    }

    /** Page 3, the meadow, with the party, into off2 (L3). */
    page3(t, c) {
        const ctx = this.off2.x;
        this.paper(ctx);
        this.painting(ctx, 'p3', c);
        worldTf(ctx, c);
        // Three slow leaves drifting down across the grass.
        for (let i = 0; i < 3; i++) {
            const r = rng(820 + i * 5);
            const x0 = 300 + r() * 1400;
            const y = -60 + ((((t - 8) * 40 + r() * 1200) % 1300) + 1300) % 1300;
            const ph = r() * 6.28;
            const ea = smooth(-60, 40, y) * (1 - smooth(1040, 1120, y));
            leaf(ctx, x0 + Math.sin(t * 0.8 + ph) * 40, y, 20, ph + t * 0.5, i % 2 ? '#8cc65a' : '#5fa043', 0.85 * ea, 0.6 + 0.4 * Math.cos(t * 1.9 + ph));
        }
        // The party.
        const rem = remaining(t);
        const total = remaining(8.3);
        const right = c.cx + W / 2 / c.z; // world x of the frame's right edge
        for (let i = 0; i < this.party.length; i++) {
            const p = this.party[i];
            const x = p.x + rem;
            const y = p.y;
            const walkA = p.s.anim('Walk');
            const vis = 1 - smooth(right - 30, right + 50, x);
            const show = t >= 8.3 ? vis : 0;
            if (show <= 0) continue;
            // Contact shadow.
            ctx.save();
            ctx.globalCompositeOperation = 'multiply';
            ctx.globalAlpha = show;
            ctx.fillStyle = 'rgba(40,60,20,0.30)';
            ctx.beginPath();
            ctx.ellipse(x, y + 2, 36, 11, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            // The sprite in SCREEN space at exactly ×6, feet snapped to 1/6
            // px, so the camera's last 1.07 → 1.00 ease never resamples it.
            const fx = Math.round(((x - c.cx) * c.z + W / 2) * SPR_SCALE) / SPR_SCALE;
            const fy = Math.round(((y - c.cy) * c.z + H / 2) * SPR_SCALE) / SPR_SCALE;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            if (rem > 0.01) {
                const wt = walkTime(walkA, total - rem, SPR_SCALE, 30);
                p.s.draw(ctx, 'Walk', DIR.W, wt, fx, fy, SPR_SCALE, { alpha: show });
            } else {
                // On the stop (11.97) they turn toward the viewer and the
                // painted pair (W → SW; the leader keeps W, facing
                // Charmander) and give one small greeting hop, all done by
                // ~12.5, before the page starts to turn.
                const g0 = T.greet + 0.04 * i;
                const dir = i === 0 ? DIR.W : turnDir(DIR.W, DIR.SW, t, g0);
                // PMD's Hop sheet jumps ~25 sprite px, far too high here:
                // Idle lifted 8 sprite px on a sine arc.
                const hp = clamp((t - (T.greet + 0.03 + 0.06 * i)) / 0.32);
                const hy = Math.sin(Math.PI * hp) * 8 * SPR_SCALE;
                p.s.draw(ctx, 'Idle', dir, t - T.stop + i * 0.37, fx, fy - hy, SPR_SCALE, { alpha: show });
            }
            worldTf(ctx, c);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return this.off2.c;
    }

    /**
     * The last page (the title painting) at title time τ, in the main
     * canvas: paper, the painting with Pelipper painted out, Pelipper
     * bobbing (±6 px, 4 s), the sea shimmer. The leaves go to the overlay
     * canvas once it is live (`overlay`), else here.
     */
    pageJ(ctx, c, tau, { overlay = false } = {}) {
        this.paper(ctx);
        this.painting(ctx, 'pj', c);
        const sx = W / 2 - c.cx; // camera shift (z = 1 here)
        // Pelipper, lifted out of the painting.
        const P = PAGES.pj;
        const bob = 6 * Math.sin((2 * Math.PI * tau) / 4);
        ctx.save();
        ctx.setTransform(P.S * c.z, 0, 0, P.S * c.z, (P.ox - c.cx) * c.z + W / 2, (P.oy - c.cy) * c.z + H / 2 + bob);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(this.cut.pel, 0, 0);
        ctx.restore();
        this.shimmer(ctx, tau, sx);
        // Leaves: all of them here until the overlay is live; after that only
        // the ones crossing the notice's rectangle, which pass BEHIND it.
        for (const l of titleLeaves(tau)) {
            const x = l.x + sx;
            const a = overlay ? l.alpha * inNotice(x, l.y) : l.alpha;
            leaf(ctx, x, l.y, l.len, l.rot, l.color, a, l.curl);
        }
    }

    /** Sea shimmer: thin highlight strips drifting +6 px/s, clipped to the water. */
    shimmer(ctx, tau, sx) {
        const s = this.shim.x;
        s.setTransform(1, 0, 0, 1, 0, 0);
        s.globalCompositeOperation = 'source-over';
        s.globalAlpha = 1;
        s.clearRect(0, 0, 620, 240);
        // Each glint-line lives 8 s: it fades in, drifts +6 px/s, fades out,
        // and comes back somewhere else on the water (seeded per cycle).
        for (let k = 0; k < SHIM.count; k++) {
            const life = 8;
            const u = tau / life + k / SHIM.count;
            const cyc = Math.floor(u);
            const age = (u - cyc) * life;
            const r = rng(5100 + k * 131 + cyc * 7);
            const box = SHIM.boxes[k % 2];
            const len = lerp(box.len[0], box.len[1], r());
            const x = lerp(box.x0, box.x1 - len - 48, r()) + 6 * age;
            const y = lerp(box.y0, box.y1, r());
            // A soft blue-grey wave stroke with a highlight just above it.
            const env = Math.sin((Math.PI * age) / life) ** 2;
            for (const [dy, hgt, rgb, a] of [
                [2, 3, '96,128,156', 0.8],
                [-2.5, 2.5, '255,255,255', 1],
            ]) {
                const g = s.createLinearGradient(x, 0, x + len, 0);
                g.addColorStop(0, `rgba(${rgb},0)`);
                g.addColorStop(0.5, `rgba(${rgb},1)`);
                g.addColorStop(1, `rgba(${rgb},0)`);
                s.fillStyle = g;
                s.globalAlpha = env * a;
                s.fillRect(x, y - SHIM.y + dy - hgt / 2, len, hgt);
            }
        }
        s.globalAlpha = 1;
        s.globalCompositeOperation = 'destination-in';
        s.drawImage(this.waterMask, 0, 0);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = SHIM.alpha;
        ctx.drawImage(this.shim.c, SHIM.x + sx, SHIM.y);
        ctx.restore();
    }

    /**
     * The overlay canvas, OVER the notice: Psyduck's head (he stands in
     * front of the board, so the notice's corner tucks behind him), the
     * falling leaves, and in the film the one glint.
     */
    overlay(c, tau, glint = 0) {
        const f = this.fgx;
        f.setTransform(1, 0, 0, 1, 0, 0);
        f.globalCompositeOperation = 'source-over';
        f.globalAlpha = 1;
        f.clearRect(0, 0, W, H);
        pageTf(f, PAGES.pj, c);
        f.imageSmoothingEnabled = true;
        f.imageSmoothingQuality = 'high';
        f.drawImage(this.cut.psy, 0, 0);
        f.setTransform(1, 0, 0, 1, 0, 0);
        const sx = W / 2 - c.cx;
        for (const l of titleLeaves(tau)) {
            const x = l.x + sx;
            leaf(f, x, l.y, l.len, l.rot, l.color, l.alpha * (1 - inNotice(x, l.y)), l.curl);
        }
        if (glint > 0) {
            // One glint on the pin's spot (the notice is pinned in screen
            // space, so no camera shift), the cue for where it lands: a 60 px
            // soft halo and a 4-point star.
            const gx = NOTICE.pinX;
            const gy = NOTICE.pinY;
            const gg = f.createRadialGradient(gx, gy, 0, gx, gy, 60);
            // (#ffe39a with a whiter core: pure #ffe39a barely lifts the
            // board's own yellow under screen.)
            gg.addColorStop(0, 'rgba(255,250,228,1)');
            gg.addColorStop(0.3, 'rgba(255,236,178,0.75)');
            gg.addColorStop(0.65, 'rgba(255,227,154,0.3)');
            gg.addColorStop(1, 'rgba(255,227,154,0)');
            f.save();
            // screen at 0.8 is lost on the pale yellow board; a second,
            // additive pass gives it a visible bloom.
            f.globalCompositeOperation = 'screen';
            f.globalAlpha = 0.8 * glint;
            f.fillStyle = gg;
            f.fillRect(gx - 60, gy - 60, 120, 120);
            f.globalCompositeOperation = 'lighter';
            f.globalAlpha = 0.45 * glint;
            f.fillRect(gx - 60, gy - 60, 120, 120);
            f.restore();
            star(f, gx, gy, 22 * (0.7 + 0.3 * glint), 4.5, '#ffe39a', 0.9 * glint);
            star(f, gx, gy, 13 * (0.7 + 0.3 * glint), 2.6, '#fffdf6', glint);
        }
    }

    clearOverlay() {
        if (this.fgClear) return;
        this.fgx.setTransform(1, 0, 0, 1, 0, 0);
        this.fgx.clearRect(0, 0, W, H);
        this.fgClear = true;
    }

    /** The drifting cloud shadow (a multiply div over everything, the notice too). */
    cloud(tau, opacity, sx = 0) {
        const span = 4300;
        const cx = ((((CLOUD.x0 + CLOUD.v * tau + 1200) % span) + span) % span) - 1200 + sx;
        this.shade.style.transform = `translate(${(cx - CLOUD.w / 2).toFixed(2)}px, ${(CLOUD.cy - CLOUD.h / 2).toFixed(2)}px)`;
        this.shade.style.opacity = String(opacity);
    }

    // ---- the peel (12.46 → 15.36)

    peel(ctx, t, c, L3, overlay = false) {
        const e = sine(clamp((t - T.turn0) / (T.turn1 - T.turn0)));
        const sx = W / 2 - c.cx;
        // Page 3's rect in screen space.
        const P = PAGES.p3;
        const rx0 = P.ox + sx;
        const ry0 = P.oy;
        const rx1 = P.ox + 1280 * P.S + sx;
        const ry1 = P.oy + 720 * P.S;
        const bx = lerp(2000, -38, e) + sx;
        const by = 1094;
        const th = ((40 * Math.PI) / 180) * (1 - e);
        const nx = Math.cos(th);
        const ny = Math.sin(th);
        const dx = Math.sin(th);
        const dy = -Math.cos(th);
        const s = (x, y) => (x - bx) * nx + (y - by) * ny;
        const BIG = 4000;
        // Half-plane polygons (left = page 3 stays, right = page J shows).
        const halfLeft = cx => {
            cx.beginPath();
            cx.moveTo(bx - dx * BIG, by - dy * BIG);
            cx.lineTo(bx + dx * BIG, by + dy * BIG);
            cx.lineTo(bx + dx * BIG - nx * BIG, by + dy * BIG - ny * BIG);
            cx.lineTo(bx - dx * BIG - nx * BIG, by - dy * BIG - ny * BIG);
            cx.closePath();
        };
        const halfRight = cx => {
            cx.beginPath();
            cx.moveTo(bx - dx * BIG, by - dy * BIG);
            cx.lineTo(bx + dx * BIG, by + dy * BIG);
            cx.lineTo(bx + dx * BIG + nx * BIG, by + dy * BIG + ny * BIG);
            cx.lineTo(bx - dx * BIG + nx * BIG, by - dy * BIG + ny * BIG);
            cx.closePath();
        };
        // 1. The last page underneath.
        this.pageJ(ctx, c, t - TAU0, { overlay });
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // 2. Curvature shadow on page J beside the fold.
        ctx.save();
        halfRight(ctx);
        ctx.clip();
        const g = ctx.createLinearGradient(bx, by, bx + nx * 130, by + ny * 130);
        g.addColorStop(0, 'rgba(70,50,30,0.24)');
        g.addColorStop(1, 'rgba(70,50,30,0)');
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        // 3. Page 3 where it still lies flat.
        ctx.save();
        halfLeft(ctx);
        ctx.clip();
        ctx.drawImage(L3, 0, 0);
        // The flap: page 3 right of the fold, reflected across it and
        // foreshortened ×0.55 (lifted), showing the page's back.
        const k = 1.55;
        // p' = p − k·s(p)·n  →  linear part A = I − k n nᵀ, offset k (b·n) n
        const a11 = 1 - k * nx * nx;
        const a12 = -k * nx * ny;
        const a22 = 1 - k * ny * ny;
        const bn = bx * nx + by * ny;
        const ex = k * bn * nx;
        const ey = k * bn * ny;
        const flapPoly = cx => {
            // page rect ∩ right half-plane, in source coords
            const pts = [
                [rx0, ry0],
                [rx1, ry0],
                [rx1, ry1],
                [rx0, ry1],
            ];
            const out = [];
            for (let i = 0; i < 4; i++) {
                const A = pts[i];
                const B = pts[(i + 1) % 4];
                const sa = s(A[0], A[1]);
                const sb = s(B[0], B[1]);
                if (sa >= 0) out.push(A);
                if (sa >= 0 !== sb >= 0) {
                    const u = sa / (sa - sb);
                    out.push([lerp(A[0], B[0], u), lerp(A[1], B[1], u)]);
                }
            }
            cx.beginPath();
            out.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
            cx.closePath();
            return out.length >= 3;
        };
        ctx.setTransform(a11, a12, a12, a22, ex, ey);
        const has = flapPoly(ctx);
        if (has) {
            // Its shadow on page 3, from the free edge.
            ctx.save();
            ctx.shadowColor = 'rgba(60,40,20,0.42)';
            ctx.shadowBlur = 56;
            ctx.shadowOffsetX = -14 * nx;
            ctx.shadowOffsetY = -14 * ny;
            ctx.fillStyle = PAPER_BACK;
            ctx.fill();
            ctx.restore();
            // The back of the page: paper, grain, a 7 % mirrored show-through.
            ctx.save();
            flapPoly(ctx);
            ctx.clip();
            ctx.fillStyle = PAPER_BACK;
            ctx.fill();
            ctx.globalAlpha = 0.11;
            ctx.drawImage(L3, 0, 0);
            ctx.globalAlpha = 1;
            drawGrain(ctx, 0.07, -BIG, -BIG, 2 * BIG, 2 * BIG);
            // The curl, across the flap perpendicular to the fold: shadowed
            // where the paper bends at the fold, catching the light toward
            // its free edge. (Gradients in SOURCE coords: the flap is the
            // page right of the fold, reflected.)
            const cg = ctx.createLinearGradient(bx, by, bx + nx * 420, by + ny * 420);
            cg.addColorStop(0, 'rgba(110,78,42,1)');
            cg.addColorStop(0.25, 'rgba(110,78,42,0.55)');
            cg.addColorStop(1, 'rgba(110,78,42,0)');
            ctx.globalCompositeOperation = 'multiply';
            ctx.globalAlpha = 0.12;
            ctx.fillStyle = cg;
            ctx.fillRect(-BIG, -BIG, 2 * BIG, 2 * BIG);
            const lg = ctx.createLinearGradient(bx + nx * 260, by + ny * 260, bx + nx * 1300, by + ny * 1300);
            lg.addColorStop(0, 'rgba(255,250,236,0)');
            lg.addColorStop(1, 'rgba(255,250,236,1)');
            ctx.globalCompositeOperation = 'screen';
            ctx.globalAlpha = 0.1;
            ctx.fillStyle = lg;
            ctx.fillRect(-BIG, -BIG, 2 * BIG, 2 * BIG);
            ctx.restore();
        }
        ctx.restore();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    // ---- the film frame

    film(t) {
        const ctx = this.ctx;
        const c = cam(t);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        const live = t >= T.fg; // overlay canvas (over the notice) in use
        if (t < T.soak1) {
            this.page1(ctx, t, c);
            if (t > T.soak2) {
                // The soak: page 2 wicks up into the receding page 1 from the
                // bottom of the page, a soft front roughened by broad noise.
                const p = clamp((t - T.soak2) / (T.soak1 - T.soak2));
                this.xfadeMask(p, this.rampSoak);
                const o2 = this.off2.x;
                o2.setTransform(1, 0, 0, 1, 0, 0);
                o2.globalCompositeOperation = 'source-over';
                o2.clearRect(0, 0, W, H);
                this.painting(o2, 'p2', c);
                this.page2Life(o2, t, c, sine(p));
                this.throughMask(ctx, this.off2.c, c);
            }
        } else if (t < T.xf1) {
            this.page2(ctx, t, c);
            if (t > T.xf0) {
                // Page 2 pales into the paper as the light comes up ...
                ctx.save();
                ctx.globalAlpha = 0.85 * sine(clamp((t - T.xf0) / 0.65));
                ctx.fillStyle = PAPER;
                ctx.fillRect(0, 0, W, H);
                ctx.restore();
            }
            if (t > T.xf2) {
                // ... and page 3 opens out of it from the frame centre.
                const L3 = this.page3(t, c);
                this.xfadeMask(clamp((t - T.xf2) / (T.xf1 - T.xf2)), this.rampLight);
                this.throughMask(ctx, L3, c);
            }
        } else if (t < T.turn0) {
            ctx.drawImage(this.page3(t, c), 0, 0);
        } else if (t < T.turn1) {
            this.peel(ctx, t, c, this.page3(t, c), live);
        } else {
            this.pageJ(ctx, c, t - TAU0, { overlay: true });
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // The warm-light dissolve: a screen glow of #fff4d6, peak 0.40 at
        // 8.80, radially weighted to the dissolve's centre so it covers the
        // mixed band as page 3 opens out of it.
        const glowA = 0.4 * (sine(clamp((t - T.down) / (T.glowPeak - T.down))) - sine(clamp((t - T.glowPeak) / (T.xf1 - T.glowPeak))));
        if (glowA > 0.001) {
            const gcx = (985 - c.cx) * c.z + W / 2;
            const gcy = (540 - c.cy) * c.z + H / 2;
            const gl = ctx.createRadialGradient(gcx, gcy, 0, gcx, gcy, 1150 * c.z);
            gl.addColorStop(0, 'rgba(255,244,214,1)');
            gl.addColorStop(0.55, 'rgba(255,244,214,0.85)');
            gl.addColorStop(1, 'rgba(255,244,214,0.45)');
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.globalAlpha = glowA;
            ctx.fillStyle = gl;
            ctx.fillRect(0, 0, W, H);
            ctx.restore();
        }
        // Over the notice: Psyduck's head, the leaves, the glint (peak 15.36).
        if (live) {
            this.fgClear = false;
            // The glint: up over 15.06–15.29, held to 15.44, gone by 15.76.
            const gl = sine(clamp((t - (T.glint - 0.3)) / 0.23)) * (1 - sine(clamp((t - (T.glint + 0.08)) / 0.32)));
            this.overlay(c, t - TAU0, gl);
        } else this.clearOverlay();
        // The cloud shadow drifts in once the fold has cleared its area, so
        // it never darkens page 3 or the flap.
        this.cloud(t - TAU0, smooth(14.9, 15.6, t), W / 2 - c.cx);
    }

    title(tau) {
        const ctx = this.ctx;
        const c = { z: 1, cx: 960, cy: 540 };
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        this.pageJ(ctx, c, tau, { overlay: true });
        this.overlay(c, tau);
        this.cloud(tau, 1);
    }
}

// ---------------------------------------------------------------- the caption

class Caption {
    constructor(root) {
        this.band = el('div', 'abs', root, {
            top: `${H - 280}px`,
            width: `${W}px`,
            height: '280px',
            background: 'linear-gradient(to top, rgba(246,238,219,0.92) 0%, rgba(246,238,219,0.66) 45%, rgba(246,238,219,0) 100%)',
        });
        const size = 66;
        this.line = el('div', 'abs', root, {
            width: `${W}px`,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            fontFamily: 'Fraunces',
            fontStyle: 'italic',
            fontWeight: '420',
            fontSize: `${size}px`,
            lineHeight: '1',
            fontVariationSettings: "'opsz' 72, 'SOFT' 100",
            wordSpacing: '0.06em',
            color: INK,
            top: `${968 - size * 0.93}px`,
        });
        this.groups = ['Please. Somebody.', 'Remember with me.'].map((txt, gi) => {
            const g = el('span', '', this.line, { display: 'inline-block', marginLeft: gi ? '0.42em' : '0' });
            return [...txt].map(ch => {
                const s = el('span', '', g, { display: 'inline-block', whiteSpace: 'pre' });
                s.textContent = ch;
                return s;
            });
        });
    }

    update(t) {
        // Held through the silence; it fades inside the warm light (8.30–8.80).
        const out = 1 - sine(clamp((t - 8.3) / 0.5));
        const starts = [T.cap1, T.cap2];
        this.groups.forEach((g, gi) => {
            g.forEach((s, i) => {
                const a = clamp((t - starts[gi] - i * 0.025) / 0.4);
                const p = ease.outCubic(a);
                s.style.opacity = String(p * out);
                s.style.transform = `translateY(${(1 - p) * 6}px)`;
            });
        });
        this.band.style.opacity = String(sine(clamp((t - (T.cap1 - 0.3)) / 0.6)) * out);
    }
}

// ---------------------------------------------------------------- the notice reveal

/**
 * t: seconds since the final chord (15.84). The sheet unrolls from its pin
 * over 15.36–16.16 (inOutSine): a paper cylinder travels down its sagging
 * leading edge. PMD inks in left → right over 15.84–16.40; ONLINE letter by
 * letter from 16.04 (0.05 s apart, 0.22 s each); the hairlines 16.02 and
 * 16.29; the subtitle 16.20–16.50. Settled by 16.51.
 */
function noticeReveal(n, t) {
    const root = n.root;
    const u0 = T.card - T.chord;
    const e = sine(clamp((t - u0) / 0.8));
    if (t < u0) {
        root.style.opacity = '0';
    } else {
        root.style.opacity = '1';
        const H1 = n.SH + 16; // the sheet plus its drop shadow
        const h = H1 * e;
        if (e >= 1) {
            root.style.clipPath = '';
        } else {
            // The unrolled part: everything above the leading edge, which
            // sags a few px mid-sheet (never a ruler line).
            const pts = ['-60px -60px', `${n.SW + 60}px -60px`, `${n.SW + 60}px ${h.toFixed(2)}px`];
            for (let i = 24; i >= 0; i--) {
                const x = (i / 24) * n.SW;
                pts.push(`${x.toFixed(1)}px ${(h + rollSag(x, n.SW)).toFixed(2)}px`);
            }
            pts.push(`-60px ${h.toFixed(2)}px`);
            root.style.clipPath = `polygon(${pts.join(', ')})`;
        }
        // The roll's band centre sits 3 px above the edge, so it covers it.
        n.roll.style.top = `${(Math.min(h, n.SH + 2) - 3 - ROLL_Y0).toFixed(2)}px`;
        n.roll.style.opacity = String(e >= 1 ? 0 : smooth(0, 0.04, e) * (1 - smooth(0.9, 1, e)));
    }
    // PMD inks in left → right (24 px feather).
    const ip = ease.outCubic(clamp(t / 0.56));
    const ix = lerp(-24, n.SW + 24, ip);
    const im = ip >= 1 ? '' : `linear-gradient(90deg, #000 ${(ix - 24).toFixed(1)}px, rgba(0,0,0,0) ${ix.toFixed(1)}px)`;
    for (const x of [n.pmd, n.pmdInk, n.wc]) x.style.webkitMaskImage = x.style.maskImage = im;
    // ONLINE letter by letter.
    n.onlineLetters.forEach((s, i) => (s.style.opacity = String(sine(clamp((t - 0.2 - i * 0.05) / 0.22)))));
    n.hairL.style.opacity = String(sine(clamp((t - 0.18) / 0.22)));
    n.hairR.style.opacity = String(sine(clamp((t - 0.45) / 0.22)));
    n.sub.style.opacity = String(sine(clamp((t - 0.36) / 0.3)));
}

/** The notice breathes on its pin: ±0.4°, 6 s. */
function noticeSway(n, tau) {
    const r = 0.4 * Math.sin((2 * Math.PI * tau) / 6);
    n.root.style.transform = `rotate(${r.toFixed(4)}deg) scale(${n.k})`;
}

function noticeSheen(n, tau) {
    // 2.2 s across the notice every 9 s, from τ = 3.
    const k = (((tau - 3) % 9) + 9) % 9;
    if (k > 2.2) {
        n.sheen.style.opacity = '0';
        return;
    }
    const x = lerp(-60, n.SW + 12, sine(k / 2.2));
    n.sheen.style.opacity = '0.18';
    n.sheen.style.transform = `translateX(${x.toFixed(1)}px)`;
}

/** The title screen's light band (a screen-blend div): sweeps τ ∈ [4, 11] every 16 s. */
function lightBand(root) {
    const b = el('div', 'abs', root, {
        left: '0',
        top: '0',
        width: '768px',
        height: '1536px',
        background: 'linear-gradient(90deg, rgba(255,244,214,0) 0%, rgba(255,244,214,1) 50%, rgba(255,244,214,0) 100%)',
        mixBlendMode: 'screen',
        opacity: '0',
        pointerEvents: 'none',
    });
    return tau => {
        const k = (((tau - 4) % 16) + 16) % 16;
        if (k > 7) {
            b.style.opacity = '0';
            return;
        }
        const x = lerp(-900, 2800, sine(k / 7));
        b.style.opacity = '0.14';
        b.style.transform = `translate(${(x - 384).toFixed(1)}px, ${540 - 768}px) rotate(18deg)`;
    };
}

// ---------------------------------------------------------------- exports

const FOOTER = 'Fan project · Pokémon © Nintendo / Creatures / GAME FREAK';

/** The prompt line: centred at y 800 (see title()). */
const PROMPT_Y = 800;

export function intro(M) {
    const scenes = [
        {
            id: 'sb-book',
            at: 0,
            dur: 19,
            async build(root) {
                root.style.background = PAPER;
                this.book = new Book(root, M);
                await this.book.load({ film: true });
                this.caption = new Caption(root);
                this.notice = buildNotice(root, NOTICE);
                this.book.overlays(root);
                await image(noticeNoiseURL());
            },
            update(t) {
                this.book.film(t);
                this.caption.update(t);
                noticeReveal(this.notice, t - T.chord);
                noticeSway(this.notice, t - TAU0);
                noticeSheen(this.notice, t - TAU0);
            },
        },
    ];
    return { scenes, impacts: [], preload: [], vignette: false };
}

export function title(M) {
    const scenes = [
        {
            id: 'sb-title',
            at: 0,
            dur: 12,
            async build(root) {
                root.style.background = PAPER;
                this.book = new Book(root, M);
                await this.book.load({ film: false });
                this.notice = buildNotice(root, NOTICE);
                this.book.overlays(root);
                this.band = lightBand(root);
                await image(noticeNoiseURL());
                noticeReveal(this.notice, 10);
                // The prompt: the game's pixel face at 48 px (a crisp size),
                // centred, y 800 (at 760 it sits on Psyduck's raised hand,
                // x 870–940, y 690–790). No plate: a glyph-only cream halo, so
                // nothing paints over Psyduck. Left is snapped to a whole px
                // once the font is in (see below).
                this.prompt = el('div', 'abs pixel', root, {
                    top: `${PROMPT_Y - 24}px`,
                    left: '0',
                    whiteSpace: 'nowrap',
                    fontSize: '48px',
                    lineHeight: '48px',
                    color: INK,
                    textShadow: '0 0 3px #fbf5e3, 0 0 8px rgba(251,245,227,0.95), 0 0 16px rgba(251,245,227,0.6)',
                });
                this.prompt.textContent = 'Press Enter';
                await document.fonts.ready;
                this.prompt.style.left = `${Math.round(W / 2 - this.prompt.offsetWidth / 2)}px`;
                this.footer = el('div', 'abs', root, {
                    width: `${W}px`,
                    top: `${1042 - 11}px`,
                    textAlign: 'center',
                    fontFamily: 'Display',
                    fontWeight: '500',
                    fontStretch: '100%',
                    fontSize: '20px',
                    lineHeight: '22px',
                    letterSpacing: '0.02em',
                    color: '#5a4632',
                });
                this.footer.textContent = FOOTER;
            },
            update(tau) {
                this.book.title(tau);
                noticeSway(this.notice, tau);
                noticeSheen(this.notice, tau);
                this.band(tau);
                // The prompt fades in 0.4 → 1.0 s, then breathes 1 ↔ 0.45,
                // one full cycle every 1.6 s.
                const fin = sine(clamp((tau - 0.4) / 0.6));
                const br = tau < 1.0 ? 1 : lerp(1, 0.45, (1 - Math.cos((2 * Math.PI * (tau - 1.0)) / 1.6)) / 2);
                this.prompt.style.opacity = String(fin * br);
                this.footer.style.opacity = String(fin);
            },
        },
    ];
    return { scenes, impacts: [], preload: [], vignette: false };
}

export async function wordmark(stage) {
    // The settled notice, centred in the 1400×760 page at its title size
    // (1.2×, 408×300) — the same DOM the film's last page and the title
    // screen draw. Pin = centre − (150 − 19.2) px.
    // The pin sits PIN_DX left of the sheet's centre.
    const n = buildNotice(stage, { pinX: 700 + PIN_DX * NOTICE.k, pinY: 380 - (125 - 16) * NOTICE.k, k: NOTICE.k });
    await image(noticeNoiseURL());
    noticeReveal(n, 10);
}
