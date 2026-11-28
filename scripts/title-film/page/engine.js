/**
 * The film's runtime: a timeline of scenes, each a pure function of time.
 *
 * Nothing in here animates on its own. There are no CSS transitions, no CSS
 * animations, no requestAnimationFrame loops: `seek(t)` sets every style the
 * frame needs from `t` alone, waits for the images that frame shows to be
 * decoded, and resolves. That is what lets the renderer split the film
 * across several browsers and get the same pixels as one browser would, and
 * what lets a single frame be rendered for review without playing up to it.
 */

// ---------------------------------------------------------------- maths

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, p) => a + (b - a) * p;
/** 0..1 progress of `t` through [a, b], clamped. */
export const prog = (t, a, b) => (b === a ? (t >= b ? 1 : 0) : clamp((t - a) / (b - a)));
/** Remap `t` from [a, b] to [c, d], clamped and eased. */
export const map = (t, a, b, c, d, e = ease.linear) => lerp(c, d, e(prog(t, a, b)));

export const ease = {
    linear: p => p,
    inQuad: p => p * p,
    outQuad: p => 1 - (1 - p) * (1 - p),
    inOutQuad: p => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
    inCubic: p => p ** 3,
    outCubic: p => 1 - (1 - p) ** 3,
    inOutCubic: p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
    outQuart: p => 1 - (1 - p) ** 4,
    inQuart: p => p ** 4,
    inOutQuart: p => (p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2),
    outQuint: p => 1 - (1 - p) ** 5,
    inQuint: p => p ** 5,
    inOutQuint: p => (p < 0.5 ? 16 * p ** 5 : 1 - (-2 * p + 2) ** 5 / 2),
    outExpo: p => (p >= 1 ? 1 : 1 - 2 ** (-10 * p)),
    inExpo: p => (p <= 0 ? 0 : 2 ** (10 * p - 10)),
    inOutExpo: p =>
        p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 2 ** (20 * p - 10) / 2 : (2 - 2 ** (-20 * p + 10)) / 2,
    outBack: (p, s = 1.70158) => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2,
    inBack: (p, s = 1.70158) => (s + 1) * p ** 3 - s * p ** 2,
    outCirc: p => Math.sqrt(1 - (p - 1) ** 2),
    inOutSine: p => -(Math.cos(Math.PI * p) - 1) / 2,
    outSine: p => Math.sin((p * Math.PI) / 2),
    outElastic: p =>
        p <= 0 ? 0 : p >= 1 ? 1 : 2 ** (-10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1,
};

/**
 * A damped spring from 0 to 1, `s` seconds after release. `f` is the
 * frequency in Hz, `z` the damping ratio (<1 overshoots). Analytic, so it is
 * a pure function of time like everything else here.
 */
export function spring(s, f = 2.2, z = 0.45) {
    if (s <= 0) return 0;
    const w = 2 * Math.PI * f;
    if (z >= 1) return 1 - (1 + w * s) * Math.exp(-w * s);
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
}

/** Deterministic PRNG, so a "random" scatter is the same in every worker. */
export function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Smooth 1-D value noise in [-1, 1], for handheld drift and flicker. */
export function noise(x, seed = 0) {
    const h = n => {
        const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
        return s - Math.floor(s);
    };
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return lerp(h(i), h(i + 1), u) * 2 - 1;
}

// ---------------------------------------------------------------- DOM

export function el(tag, cls, parent, style) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (style) Object.assign(e.style, style);
    if (parent) parent.appendChild(e);
    return e;
}

/** Set a transform from parts; every number in px / deg / unitless scale. */
export function tf(e, { x = 0, y = 0, s = 1, sx = 1, sy = 1, r = 0, rx = 0, ry = 0, z = 0, skx = 0 } = {}) {
    const parts = [`translate3d(${x}px, ${y}px, ${z}px)`];
    if (rx) parts.push(`rotateX(${rx}deg)`);
    if (ry) parts.push(`rotateY(${ry}deg)`);
    if (r) parts.push(`rotate(${r}deg)`);
    if (skx) parts.push(`skewX(${skx}deg)`);
    if (s !== 1 || sx !== 1 || sy !== 1) parts.push(`scale(${s * sx}, ${s * sy})`);
    e.style.transform = parts.join(' ');
}

export function show(e, on) {
    e.style.visibility = on ? 'visible' : 'hidden';
}

// ---------------------------------------------------------------- images

const imageCache = new Map();

/** Load (once) and decode an image; resolves to the HTMLImageElement. */
export function image(url) {
    let p = imageCache.get(url);
    if (!p) {
        p = new Promise((ok, fail) => {
            const img = new Image();
            img.decoding = 'sync';
            img.onload = () => img.decode().then(() => ok(img), () => ok(img));
            img.onerror = () => fail(new Error(`image failed: ${url}`));
            img.src = url;
        });
        imageCache.set(url, p);
    }
    return p;
}

/** Drop decoded images nobody will ask for again (clip frames, mostly). */
export function forget(prefix) {
    for (const key of imageCache.keys()) if (key.startsWith(prefix)) imageCache.delete(key);
}

// ---------------------------------------------------------------- crisp pixel art

/**
 * Pixel art that has to MOVE slowly — a pan over a map, a drifting
 * painting, a sprite gliding across the frame — shimmers under
 * nearest-neighbour sampling: every sub-pixel step re-snaps every edge.
 * Upscaled ONCE at an integer factor with nearest-neighbour, then drawn with
 * smooth sampling, it stays crisp and moves without shimmer. `crisp()`
 * returns an object URL of the upscaled image; `crispCanvas()` a canvas.
 */
const crispCache = new Map();
const crispDone = new Map();

export function crisp(url, k = 4) {
    const key = `${url}@${k}`;
    let p = crispCache.get(key);
    if (!p) {
        p = image(url).then(
            img =>
                new Promise(ok => {
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth * k;
                    c.height = img.naturalHeight * k;
                    const x = c.getContext('2d');
                    x.imageSmoothingEnabled = false;
                    x.drawImage(img, 0, 0, c.width, c.height);
                    c.toBlob(b => {
                        const u = URL.createObjectURL(b);
                        crispDone.set(key, u);
                        ok(u);
                    }, 'image/png');
                }),
        );
        crispCache.set(key, p);
    }
    return p;
}

/** The upscaled URL if `crisp(url, k)` has already resolved, else undefined. */
export function crispReady(url, k = 4) {
    return crispDone.get(`${url}@${k}`);
}

export async function crispCanvas(url, k = 4) {
    const img = await image(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth * k;
    c.height = img.naturalHeight * k;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(img, 0, 0, c.width, c.height);
    c.className = 'smooth';
    return c;
}

// ---------------------------------------------------------------- timeline

/**
 * A scene: `{ id, at, dur, build(root, film), update(lt, film), layer }`.
 * `lt` is local time (seconds since `at`), possibly negative or past `dur`
 * by the scene's `pre`/`post` handles, which let a scene start drawing
 * before its slot (an incoming wipe) or keep drawing after it (an outgoing
 * one). The scene's root is hidden whenever `t` is outside the handles.
 */
const inOutSine = p => -(Math.cos(Math.PI * p) - 1) / 2;

export class Film {
    constructor(stage, { duration, fps }) {
        this.stage = stage;
        this.duration = duration;
        this.fps = fps;
        this.scenes = [];
        /** Promises the current frame must wait for (image decodes). */
        this.pending = [];
    }

    add(scene) {
        const root = el('div', `scene scene-${scene.id}`, this.stage);
        root.style.zIndex = String(scene.layer ?? this.scenes.length + 1);
        this.scenes.push({ pre: 0, post: 0, ...scene, root, built: false });
        return this;
    }

    /** Ask the frame being drawn to wait for this before it is shot. */
    wait(promise) {
        this.pending.push(promise);
        return promise;
    }

    async preload(urls) {
        await Promise.all(urls.map(u => image(u)));
    }

    /**
     * Scene-edge camera moves: `punchIn` (a scale the shot lands FROM,
     * over its first 0.4 s, with a motion blur) and `punchOut` (a scale it
     * rushes TO over its last 0.22 s). Cheap, and it turns a cut into a
     * move.
     */
    punch(sc, lt) {
        let s = 1;
        let blur = 0;
        let r = 0;
        if (sc.punchIn) {
            const k = clamp(lt / (sc.punchInDur ?? 0.4));
            const e = 1 - (1 - k) ** 4;
            s *= sc.punchIn + (1 - sc.punchIn) * e;
            blur += (1 - e) * 14;
            r += (1 - e) * (sc.punchSpin ?? 0);
        }
        if (sc.punchOut) {
            const d = sc.punchOutDur ?? 0.22;
            const k = clamp((lt - (sc.dur - d)) / d);
            const e = k ** 3;
            s *= 1 + (sc.punchOut - 1) * e;
            blur += e * 16;
        }
        sc.root.style.transform = s !== 1 || r ? `scale(${s}) rotate(${r}deg)` : '';
        sc.root.style.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : '';
        // Dissolves: `fadeIn` ramps the scene in over its first seconds
        // (counted from the start of its `pre` handle, so pre = fadeIn
        // overlaps the shot before it — a true cross-dissolve, because later
        // scenes stack on top); `fadeOut` ramps it out over its last.
        let o = 1;
        if (sc.fadeIn) o *= inOutSine(clamp((lt + sc.pre) / sc.fadeIn));
        if (sc.fadeOut) o *= 1 - inOutSine(clamp((lt - (sc.dur + sc.post - sc.fadeOut)) / sc.fadeOut));
        sc.root.style.opacity = o < 1 ? String(o) : '';
    }

    async seek(t) {
        this.t = t;
        this.pending = [];
        for (const sc of this.scenes) {
            const lt = t - sc.at;
            const on = lt >= -sc.pre && lt < sc.dur + sc.post;
            if (on && !sc.built) {
                await sc.build?.(sc.root, this, sc);
                sc.built = true;
            }
            show(sc.root, on);
            if (on) {
                sc.update?.(lt, this, sc);
                this.punch(sc, lt);
            }
        }
        if (this.pending.length) await Promise.all(this.pending);
    }
}

// ---------------------------------------------------------------- sprites

/**
 * One PMDCollab animation: a sheet whose rows are the 8 directions (S, SE,
 * E, NE, N, NW, W, SW — row 0 is facing the camera) and whose columns are
 * frames of `fw`×`fh`, each held for `durations[i]` game ticks (1/60 s).
 * Drawn as a background-position into a div scaled with nearest-neighbour.
 */
export const DIR = { S: 0, SE: 1, E: 2, NE: 3, N: 4, NW: 5, W: 6, SW: 7 };

export function spriteFrame(anim, t) {
    const total = anim.durations.reduce((a, b) => a + b, 0);
    let tick = Math.floor(t * 60) % total;
    if (tick < 0) tick += total;
    for (let i = 0; i < anim.durations.length; i++) {
        if (tick < anim.durations[i]) return i;
        tick -= anim.durations[i];
    }
    return 0;
}

/**
 * Feet that never skate: the time to feed `Sprite.set` for a WALK, derived
 * from the distance walked rather than the clock. `stride` is how far one
 * full Walk cycle carries a sprite at scale 1 (PMD moves one 24 px tile
 * per cycle by default); `anim` is the sprite's Walk animation.
 */
export function walkTime(anim, distancePx, scale, stride = 24) {
    if (!anim) return 0;
    const cycle = anim.durations.reduce((a, b) => a + b, 0) / 60;
    return (distancePx / (stride * scale)) * cycle;
}

/**
 * A turn that steps through the in-between directions (PMD sprites have
 * eight), `stepS` seconds per step, from `from` to `to` starting at `t0`.
 * Returns the DIR to draw at time `t`. Turns the short way round.
 */
export function turnDir(from, to, t, t0, stepS = 0.08) {
    if (t <= t0) return from;
    let d = (((to - from) % 8) + 8) % 8;
    const sign = d > 4 ? -1 : 1;
    if (d > 4) d = 8 - d;
    const steps = Math.min(d, Math.floor((t - t0) / stepS));
    return (((from + sign * steps) % 8) + 8) % 8;
}

export class Sprite {
    /**
     * `data`: one species from the manifest — `{ anims: { Walk: { url, fw,
     * fh, durations, dirs: [[ [x, y, ox, oy, w, h], … ] per direction ] } } }`
     * (the CDN repacks PMDCollab sheets as atlases, so every frame carries
     * its own rect and its offset inside the fw×fh cell).
     */
    constructor(parent, data, { scale = 4, crisp: k = 0 } = {}) {
        this.data = data;
        this.scale = scale;
        // `crisp`: an integer pre-upscale (see crisp()) so the sprite can
        // glide at sub-pixel speeds without its edges re-snapping. Call
        // `await sprite.ready()` before the first frame.
        this.k = k;
        this.box = el('div', 'sprite', parent);
        this.inner = el('div', `sprite-inner${k ? ' smooth' : ''}`, this.box);
        if (k) this.inner.style.imageRendering = 'auto';
    }

    /** Resolve the upscaled sheets a crisp sprite draws from. */
    ready() {
        if (!this.k) return Promise.resolve();
        return Promise.all(Object.values(this.data?.anims ?? {}).map(a => crisp(a.url, this.k)));
    }

    anim(name) {
        const a = this.data?.anims ?? {};
        return a[name] ?? a.Idle ?? a.Walk;
    }

    /**
     * Draw animation `name` facing `dir` (DIR.*) at time `t` with its feet
     * at (x, y). `once` holds the last frame instead of looping.
     */
    set(name, dir, t, x, y, { scale = this.scale, flip = false, opacity = 1, once = false, filter = '' } = {}) {
        const a = this.anim(name);
        if (!a) return;
        const row = a.dirs[Math.min(a.dirs.length - 1, dir ?? 0)];
        let frame = spriteFrame(a, Math.max(0, t));
        if (once && t * 60 >= a.durations.reduce((p, c) => p + c, 0)) frame = a.durations.length - 1;
        const [fx, fy, ox, oy, w, h] = row[Math.min(row.length - 1, frame)];
        const k = this.k && crispReady(a.url, this.k) ? this.k : 1;
        const s = this.inner.style;
        s.width = `${w * k}px`;
        s.height = `${h * k}px`;
        s.backgroundImage = `url("${k > 1 ? crispReady(a.url, k) : a.url}")`;
        s.backgroundPosition = `${-fx * k}px ${-fy * k}px`;
        s.left = `${ox * k}px`;
        s.top = `${oy * k}px`;
        // Feet: PMDCollab cells put the body's ground contact a little
        // below centre; anchor there so every animation stands on one line.
        const b = this.box.style;
        b.width = `${a.fw * k}px`;
        b.height = `${a.fh * k}px`;
        b.transformOrigin = '50% 62%';
        const sc = scale / k;
        b.transform = `translate3d(${x - (a.fw * k) / 2}px, ${y - a.fh * k * 0.62}px, 0) scale(${flip ? -sc : sc}, ${sc})`;
        b.opacity = String(opacity);
        b.filter = filter;
    }
}

// ---------------------------------------------------------------- clips

/**
 * A captured gameplay clip, extracted to numbered JPEGs at the clip's own
 * frame rate. Drawn into a canvas so a frame swap is one drawImage.
 */
export class Clip {
    constructor(parent, film, { dir, fps = 30, frames, w = 1920, h = 1080, cls = 'clip', ext = 'jpg' }) {
        this.film = film;
        this.dir = dir;
        /** `png` for a cut-out layer (`cast-matte.mjs`): frames with transparency, so each is drawn on a cleared canvas. */
        this.ext = ext;
        this.fps = fps;
        this.frames = frames;
        this.canvas = el('canvas', cls, parent);
        this.canvas.width = w;
        this.canvas.height = h;
        this.ctx = this.canvas.getContext('2d');
        this.last = -1;
    }

    /** Show the frame at clip time `ct` (seconds), clamped into the clip. */
    at(ct) {
        const i = clamp(Math.floor(ct * this.fps), 0, this.frames - 1);
        if (i === this.last) return;
        this.last = i;
        const url = `${this.dir}/${String(i + 1).padStart(5, '0')}.${this.ext}`;
        // Uncached: a decoded 1080p frame is ~8 MB, it is drawn once (the
        // canvas keeps it while the frame repeats), and a cache of them
        // grew a worker by gigabytes over a long cut.
        this.film.wait(
            new Promise((ok, fail) => {
                const img = new Image();
                img.onload = () =>
                    img.decode().catch(() => {}).then(() => {
                        if (this.ext !== 'jpg') this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
                        this.ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height);
                        this.onframe?.(img);
                        img.src = '';
                        ok();
                    });
                img.onerror = () => fail(new Error(`clip frame failed: ${url}`));
                img.src = url;
            }),
        );
    }
}

// ---------------------------------------------------------------- type

/** Split text into per-letter spans for kinetic type. */
export function letters(parent, text, cls = 'ch') {
    const out = [];
    for (const c of text) {
        const s = el('span', cls, parent);
        s.textContent = c === ' ' ? ' ' : c;
        out.push(s);
    }
    return out;
}

/** Split text into per-word spans. */
export function words(parent, text, cls = 'wd') {
    return text.split(' ').map((w, i, all) => {
        const s = el('span', cls, parent);
        s.textContent = w + (i < all.length - 1 ? ' ' : '');
        return s;
    });
}
