/**
 * The title screen's crowd: the Square at night, busy (owner reviews
 * 2026-10-02). The cast lives in crowd-data.js, held to the square's
 * colliders by check-crowd.mjs; this file draws it.
 *
 * The title is a seamless loop of exactly PERIOD seconds (the title song's
 * own length, which the game loops it at), so everything here is a pure
 * function of loop time that returns to its first frame at PERIOD:
 * walkers and fliers wrap off screen, every animation goes through
 * Actor.draw's loop remap, and every bubble, emote and apparition starts and
 * ends inside the loop.
 */

import { DIR, clamp, ease, el, image, rng, walkTime } from '../../engine.js';
import { W, H } from '../../kit.js';
import * as SQUARE_CAST from './crowd-data.js';

const { PERIOD } = SQUARE_CAST;

export { PERIOD };
const K = 3;
const INK = '#2A1A33';
const CREAM = '#FFF4DC';
const SPINDA_NOTES = 8;
/** The settled wordmark's screen box (x0, y0, x1, y1), which no bubble may cover. */
const MARK_BOX_DEFAULT = [770, 80, 1150, 380];

/**
 * A crowd from a cast table (crowd-data.js's shape: STANDING, WALKERS,
 * FLYERS, APPARITIONS, KEEPERS_EXTRA, LINES, EMOTES, PERIOD). The shipped
 * square's cast is CROWD; square v5 has its own (town-v5/crowd-data.js).
 */
export function makeCrowd(cast) {
    const names = [...new Set([...cast.STANDING.map(s => s[0]), ...cast.WALKERS.map(w => w.name), ...cast.FLYERS.map(f => f.name), ...cast.APPARITIONS.map(a => a.name), ...cast.KEEPERS_EXTRA.map(k => k[0])])];
    return {
        period: cast.PERIOD,
        names,
        preload(M) {
            const out = [];
            for (const n of names) for (const k of ['Idle', 'Walk']) if (M.sprites[n]?.anims?.[k]) out.push(M.sprites[n].anims[k].url);
            return out;
        },
        async build(town, root) {
            const crowd = new Crowd(town, root, cast);
            await crowd.sheetsReady;
            return crowd;
        },
    };
}

export const CROWD = makeCrowd(SQUARE_CAST);

const pathLen = path => path.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - path[i][0], p[1] - path[i][1]), 0);
function along(path, d) {
    let rest = d;
    for (let i = 0; i < path.length - 1; i++) {
        const [ax, ay] = path[i];
        const [bx, by] = path[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (rest <= len || i === path.length - 2) {
            const f = clamp(rest / len);
            return { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, dx: bx - ax, dy: by - ay };
        }
        rest -= len;
    }
    const [x, y] = path[path.length - 1];
    return { x, y, dx: 0, dy: 0 };
}
/** Eight-way facing from a heading (screen y down). */
function dir8(dx, dy) {
    const a = Math.atan2(dy, dx); // 0 = E, clockwise
    const i = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
    return [DIR.E, DIR.SE, DIR.S, DIR.SW, DIR.W, DIR.NW, DIR.N, DIR.NE][i];
}
/**
 * Distance along a pass at loop time t, or null while it is off its path.
 * `roll` (map px, a film whose camera roams — the v5 intro): the pass runs on
 * `roll` px beyond each end, off the frame, instead of starting and stopping
 * at the end itself, which the title's resting frame keeps off screen but a
 * moving camera can see. An end the title deliberately places inside its own
 * view (`keepStart` / `keepEnd`) keeps its edge.
 */
function passDist(w, t, len, roll = 0, keepStart = false, keepEnd = false) {
    const tau = ((((t / w.period + w.phase) % 1) + 1) % 1) * w.period;
    const lo = keepStart ? 0 : -roll;
    const hi = keepEnd ? len : len + roll;
    for (const d of [tau * w.speed - (w.behind ?? 0), (tau - w.period) * w.speed - (w.behind ?? 0)]) if (d >= lo && d <= hi) return d;
    return null;
}
/** `along`, carried on in a straight line past either end (for `roll`). */
function alongOn(path, d, len) {
    if (d >= 0 && d <= len) return along(path, d);
    const [a, b] = d < 0 ? [path[0], path[1]] : [path[path.length - 2], path[path.length - 1]];
    const sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ox, oy] = d < 0 ? a : b;
    const k = d < 0 ? d : d - len;
    return { x: ox + ((b[0] - a[0]) / sl) * k, y: oy + ((b[1] - a[1]) / sl) * k, dx: b[0] - a[0], dy: b[1] - a[1] };
}

/**
 * Where a glyph's ink sits relative to its draw point (textAlign centre,
 * alphabetic baseline): the centre of its inked pixels, found by drawing it
 * on a scratch canvas and scanning the alpha, not from font metrics (which
 * describe the line, not the glyph, and say nothing true of a fallback or
 * emoji face).
 */
function glyphInk(sym, font) {
    const N = 128;
    const O = N / 2;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#000';
    g.fillText(sym, O, O);
    const d = g.getImageData(0, 0, N, N).data;
    let x0 = N, y0 = N, x1 = -1, y1 = -1;
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            if (d[(y * N + x) * 4 + 3] > 24) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }
    }
    if (x1 < 0) return { cx: 0, cy: 0, w: 0, h: 0 };
    return { cx: (x0 + x1 + 1) / 2 - O, cy: (y0 + y1 + 1) / 2 - O, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

class Crowd {
    constructor(town, root, cast) {
        this.town = town;
        this.cast = cast;
        const { LINES, EMOTES, PERIOD } = cast;
        this.layer = el('div', 'abs', town.sprites, { width: '0', height: '0', zIndex: '100000' });
        // particles (mist, sparkles, trails): one screen canvas over the sprites
        this.fx = document.createElement('canvas');
        this.fx.width = W;
        this.fx.height = H;
        Object.assign(this.fx.style, { position: 'absolute', left: '0', top: '0' });
        root.insertBefore(this.fx, town.rim);
        this.fctx = this.fx.getContext('2d');
        // An apparition's particles (Mew's sparkles, Darkrai's mist) get a
        // canvas of their own: they belong to someone who stands IN the town,
        // so whatever stands in front of that someone (a house Mew drifts
        // behind) is cut out of them too (owner 2026-11-23). Fliers' trails
        // stay on `fx`: they are in the air, over every roof.
        this.afx = document.createElement('canvas');
        this.afx.width = W;
        this.afx.height = H;
        Object.assign(this.afx.style, { position: 'absolute', left: '0', top: '0' });
        root.insertBefore(this.afx, this.fx);
        this.actx = this.afx.getContext('2d');
        /**
         * Sheet url → its decoded image, for `cutOut`. Asked for here, at
         * build, and `build` waits for them (`sheetsReady`): a still is one
         * frame on a fresh page, and a cut that waited for its first
         * `update` missed it.
         */
        this.sheets = new Map();
        const loads = [];
        for (const [anim, list] of [['Walk', cast.FLYERS.filter(f => f.trail)], ['Idle', cast.APPARITIONS]]) {
            for (const { name } of list) {
                const url = town.actors[name]?.sprite.anim(anim)?.url;
                if (url && !this.sheets.has(url)) {
                    this.sheets.set(url, null);
                    loads.push(image(url).then(img => this.sheets.set(url, img), () => undefined));
                }
            }
        }
        /** Resolved once every sheet `cutOut` reads is decoded; `build` awaits it. */
        this.sheetsReady = Promise.all(loads);
        this.bubbles = LINES.map(([who, at, dur, text]) => ({ who, at, dur, box: this.bubble(text) }));
        this.emotes = EMOTES.map(([who, at, dur, sym]) => ({ who, at, dur, box: this.emote(sym) }));
        for (let i = 0; i < SPINDA_NOTES; i++) this.emotes.push({ who: 'Spinda', at: (i + 0.3) * (PERIOD / SPINDA_NOTES), dur: 1.3, box: this.emote('♪') });
        // Where along their run the chasers' emotes pop (a cast may move it clear of a bubble).
        this.chaseFrom = cast.CHASE_FROM ?? 0.3;
        this.chaseFor = cast.CHASE_FOR ?? 2.4;
        this.chase = { shinx: this.emote('!'), skitty: this.emote('♥'), phanpy: this.emote('♪') };
        this.pos = {};
        const r = rng(1729);
        this.seeds = Array.from({ length: 28 }, () => ({ a: r() * Math.PI * 2, r: 6 + r() * 16, s: 0.6 + r() * 0.8, ph: r() }));
    }

    bubble(text) {
        const box = el('div', 'abs', this.layer, { opacity: '0' });
        const body = el('div', 'pixel', box, {
            position: 'relative', background: CREAM, color: INK, border: `3px solid ${INK}`, borderRadius: '12px',
            padding: '8px 16px 9px', fontSize: '32px', lineHeight: '32px', whiteSpace: 'nowrap', boxShadow: '0 4px 0 rgba(42,26,51,0.55)',
        });
        body.textContent = text;
        box.tails = [
            el('div', 'abs', box, { top: 'auto', left: '50%', bottom: '-14px', marginLeft: '-11px', width: '0', height: '0', borderLeft: '11px solid transparent', borderRight: '11px solid transparent', borderTop: `15px solid ${INK}` }),
            // The fill's triangle starts at the TOP of the body's 3 px border (13 px
            // tall from 9 px below the box), on the same slope as before, so it
            // paints over the border across the tail's mouth: bubble and tail
            // read as one outline (owner 2026-11-21: "the arrow edge connected
            // to the bubble has an outline instead of feeling like one piece").
            el('div', 'abs', box, { top: 'auto', left: '50%', bottom: '-9px', marginLeft: '-9.1px', width: '0', height: '0', borderLeft: '9.1px solid transparent', borderRight: '9.1px solid transparent', borderTop: `13px solid ${CREAM}` }),
        ];
        return box;
    }

    /**
     * A head emote: the glyph in a round cream bubble, centred by its INKED
     * bounds (2026-10-25: as text on a 44 px line, '♪', '!' and '…' sat a few
     * px below the bubble's middle — a line box centres the font's ascent and
     * descent, not the glyph). The glyph is drawn once on a scratch canvas,
     * its ink box found from the pixels, and drawn again so that box's centre
     * is the bubble's centre.
     */
    emote(sym) {
        const SIZE = 44; // outer, border included (border-box)
        const BORDER = 3;
        const inner = SIZE - 2 * BORDER;
        const box = el('div', 'abs', this.layer, {
            width: `${SIZE}px`, height: `${SIZE}px`, borderRadius: '50%', background: CREAM, border: `${BORDER}px solid ${INK}`, boxShadow: '0 3px 0 rgba(42,26,51,0.55)', opacity: '0',
        });
        const font = '800 30px Display';
        const colour = sym === '♥' ? '#D9405A' : INK;
        const ink = glyphInk(sym, font);
        const c = document.createElement('canvas');
        c.width = inner;
        c.height = inner;
        c.className = 'smooth';
        Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: `${inner}px`, height: `${inner}px` });
        const g = c.getContext('2d');
        g.font = font;
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        g.fillStyle = colour;
        g.fillText(sym, inner / 2 - ink.cx, inner / 2 - ink.cy);
        box.appendChild(c);
        box.ink = ink;
        return box;
    }

    head(name, x, y, lift = 0) {
        const a = this.town.actors[name]?.sprite.anim('Idle');
        const h = a ? a.fh * 0.5 : 20;
        return [x * K, (y - lift - h - 2) * K];
    }

    shadow(name, x, y, op = 1, sc = 1) {
        const s = this.town.shadows[name];
        if (!s) return;
        const w = parseFloat(s.style.width);
        const h = parseFloat(s.style.height);
        s.style.transform = `translate(${Math.round(x * K - w / 2)}px, ${Math.round(y * K - h / 2)}px) scale(${sc.toFixed(3)})`;
        s.style.opacity = String(op);
    }

    /**
     * Erase actor `name`'s drawn frame (animation `anim`) from the particle
     * canvas, so its particles show round it and never over it. The frame is
     * read back from what `Sprite.set` just laid out: the inner box's screen
     * rect, and its background offset into the sheet (crisp sheets are the
     * original ×`sprite.k`). The sheet's image is the engine's cached one,
     * asked for at build (`sheets`).
     */
    cutOut(anim, name, fx = this.fctx) {
        const sprite = this.town.actors[name]?.sprite;
        const opacity = Number(sprite?.box.style.opacity || 1);
        const url = sprite?.anim(anim)?.url;
        if (!sprite || !url || !(opacity > 0)) return;
        const img = this.sheets.get(url);
        const inner = sprite.inner.style;
        const k = inner.backgroundImage.includes('blob:') ? sprite.k : 1;
        const [bx, by] = inner.backgroundPosition.split(' ').map(v => -parseFloat(v) / k);
        const sw = parseFloat(inner.width) / k;
        const sh = parseFloat(inner.height) / k;
        if (!img || !(sw > 0 && sh > 0) || Number.isNaN(bx) || Number.isNaN(by)) return;
        const at = sprite.inner.getBoundingClientRect();
        const canvas = this.fx.getBoundingClientRect();
        if (!(canvas.width > 0 && at.width > 0)) return;
        const scale = W / canvas.width;
        fx.save();
        fx.globalCompositeOperation = 'destination-out';
        fx.globalAlpha = Math.min(1, opacity);
        fx.imageSmoothingEnabled = false;
        fx.drawImage(img, bx, by, sw, sh, (at.left - canvas.left) * scale, (at.top - canvas.top) * scale, at.width * scale, at.height * scale);
        fx.restore();
    }

    /**
     * Erase from `fx` every town object drawn in front of actor `name` (a
     * higher z-index among the town's y-sorted objects), so particles that
     * belong to the actor pass behind a house the actor passes behind.
     */
    cutOutInFront(name, fx) {
        const sprite = this.town.actors[name]?.sprite;
        if (!sprite || !(Number(sprite.box.style.opacity || 1) > 0)) return;
        const z = Number(sprite.box.style.zIndex);
        const canvas = this.afx.getBoundingClientRect();
        if (!(canvas.width > 0) || Number.isNaN(z)) return;
        const scale = W / canvas.width;
        fx.save();
        fx.globalCompositeOperation = 'destination-out';
        fx.imageSmoothingEnabled = false;
        for (const node of this.town.sprites.children) {
            if (node.dataset?.order == null || !(Number(node.style.zIndex) > z)) continue;
            const at = node.getBoundingClientRect();
            if (!(at.width > 0) || at.right < canvas.left || at.left > canvas.right || at.bottom < canvas.top || at.top > canvas.bottom) continue;
            fx.drawImage(node, (at.left - canvas.left) * scale, (at.top - canvas.top) * scale, at.width * scale, at.height * scale);
        }
        fx.restore();
    }

    hide(name) {
        const a = this.town.actors[name];
        if (a) a.sprite.box.style.opacity = '0';
        this.shadow(name, 0, 0, 0);
        delete this.pos[name];
    }

    /** Map point → screen, at the camera now (a roaming film's `town.cam`; else the resting one). */
    scr(x, y) {
        const c = this.town.cam ?? this.town.restCam;
        return [x * K + c.tx, y * K + c.ty];
    }

    /**
     * Loop time `lt`. `roll` and `since` are for a film that runs the loop
     * under a roaming camera (the v5 intro): walkers and fliers run `roll` px
     * past their ends (passDist), and one whose path ENDS inside the title's
     * resting view is shown only for passes that start after `since`
     * (unwrapped loop time, when that camera comes to rest).
     */
    update(lt, { roll = 0, since = null } = {}) {
        const { APPARITIONS, FLYERS, KEEPERS_EXTRA, PERIOD, STANDING, WALKERS } = this.cast;
        const MARK_BOX = this.cast.MARK_BOX ?? MARK_BOX_DEFAULT;
        const A = this.town.actors;
        const t = ((lt % PERIOD) + PERIOD) % PERIOD;
        const rc = this.town.restCam;
        const inRest = ([x, y]) => x > -rc.tx / K && x < (W - rc.tx) / K && y > -rc.ty / K && y < (H - rc.ty) / K;
        const passOf = (m, len) => {
            if (!roll) return passDist(m, t, len);
            const ks = inRest(m.path[0]);
            const ke = inRest(m.path[m.path.length - 1]);
            const d = passDist(m, t, len, roll, ks, ke);
            // an end the title hides in its own view: only passes begun since the camera rested
            if (d != null && (ks || ke) && (since == null || lt - (d + (m.behind ?? 0)) / m.speed < since)) return null;
            return d;
        };
        const fx = this.fctx;
        fx.setTransform(1, 0, 0, 1, 0, 0);
        fx.clearRect(0, 0, W, H);
        const afx = this.actx;
        afx.setTransform(1, 0, 0, 1, 0, 0);
        afx.clearRect(0, 0, W, H);

        for (const [name, x, y] of KEEPERS_EXTRA) {
            A[name].draw('Idle', DIR.S, 16.5 + t + 0.9, x, y);
            this.shadow(name, x, y);
        }
        for (const [name, x, y, dir] of STANDING) {
            const ph = (name.length * 0.37) % 1.7;
            A[name].draw('Idle', dir, 16.5 + t + ph, x, y);
            this.pos[name] = [x, y, 0];
            this.shadow(name, x, y);
        }

        const where = {};
        for (const w of WALKERS) {
            const len = pathLen(w.path);
            const d = passOf(w, len);
            if (d == null) {
                this.hide(w.name);
                continue;
            }
            const p = alongOn(w.path, d, len);
            // a whole number of strides (24 and 40 px) on, so a pre-roll's step is the pass's
            const wt = walkTime(A[w.name].sprite.anim('Walk'), d < 0 ? d + 2400 : d, 1, w.run ? 40 : 24);
            A[w.name].draw('Walk', dir8(p.dx, p.dy), wt, p.x, p.y, { snap: false, free: true });
            this.shadow(w.name, p.x, p.y);
            this.pos[w.name] = [p.x, p.y, 0];
            where[w.name] = [d, len];
        }

        // fliers: high over the town, a bob, a soft ground shadow, a trail
        for (const f of FLYERS) {
            const len = pathLen(f.path);
            const d = passOf(f, len);
            if (d == null) {
                this.hide(f.name);
                continue;
            }
            const p = alongOn(f.path, d, len);
            const bp = PERIOD / Math.max(1, Math.round(PERIOD / f.wave[1]));
            const lift = f.lift + Math.sin((t / bp) * Math.PI * 2) * f.wave[0];
            A[f.name].draw('Walk', dir8(p.dx, p.dy), 16.5 + t, p.x, p.y, { lift, snap: false });
            A[f.name].sprite.box.style.zIndex = '90000'; // in the air: over every roof and hedge
            this.shadow(f.name, p.x, p.y, clamp(0.55 - lift / 220), clamp(1.1 - lift / 200, 0.45, 1));
            this.pos[f.name] = [p.x, p.y, lift];
            if (f.trail) {
                for (let k = 1; k <= 14; k++) {
                    const dd = d - k * f.speed * 0.035;
                    if (dd < (roll ? -roll : 0)) break;
                    const q = alongOn(f.path, dd, len);
                    const [sx, sy] = this.scr(q.x, q.y - lift - 10);
                    fx.globalAlpha = 0.55 * (1 - k / 15);
                    fx.fillStyle = f.trail;
                    const sz = Math.max(3, 9 - k * 0.45);
                    fx.fillRect(Math.round(sx - sz / 2), Math.round(sy - sz / 2), Math.round(sz), Math.round(sz));
                }
                fx.globalAlpha = 1;
            }
        }

        // apparitions: Darkrai out of a mist and back into it; Mew in sparkles
        for (const ap of APPARITIONS) {
            const u = t - ap.at;
            const a = u < 0 || u > ap.dur ? 0 : ease.inOutSine(clamp(u / 0.6)) * (1 - ease.inOutSine(clamp((u - ap.dur + 0.6) / 0.6)));
            let x = ap.x;
            let y = ap.y;
            let dir = ap.dir;
            const lift = ap.lift ?? 0;
            if (ap.path) {
                const p = along(ap.path, clamp(u / ap.dur) * pathLen(ap.path));
                x = p.x;
                y = p.y;
                dir = dir8(p.dx, p.dy);
            }
            if (a <= 0.001) this.hide(ap.name);
            else {
                A[ap.name].draw('Idle', dir, 16.5 + t, x, y, { lift: lift + (ap.path ? Math.sin(u * 3) * 3 : 0), snap: !ap.path, opacity: a });
                this.shadow(ap.name, x, y, a * (lift ? 0.4 : 0.8), lift ? 0.7 : 1);
                this.pos[ap.name] = [x, y, lift];
            }
            const burst = (k0, strength) => {
                for (const s of this.seeds) {
                    const k = clamp(k0 + s.ph * 0.25);
                    if (k <= 0 || k >= 1) continue;
                    const rr = (s.r + 26 * k) * s.s;
                    const [sx, sy] = this.scr(x + Math.cos(s.a) * rr, y - 14 - lift + Math.sin(s.a) * rr * 0.6 - k * 10);
                    const alpha = strength * Math.sin(k * Math.PI);
                    if (ap.kind === 'mist') {
                        const g = afx.createRadialGradient(sx, sy, 0, sx, sy, 22 * s.s * (1 + k));
                        g.addColorStop(0, `rgba(36,20,58,${(0.75 * alpha).toFixed(3)})`);
                        g.addColorStop(1, 'rgba(36,20,58,0)');
                        afx.fillStyle = g;
                        afx.fillRect(sx - 60, sy - 60, 120, 120);
                    } else {
                        afx.globalAlpha = alpha;
                        afx.fillStyle = '#FFC3E6';
                        const z = Math.round(6 * s.s);
                        afx.fillRect(Math.round(sx - z / 2), Math.round(sy - 1), z, 3);
                        afx.fillRect(Math.round(sx - 1), Math.round(sy - z / 2), 3, z);
                        afx.globalAlpha = 1;
                    }
                }
            };
            burst(u / 0.9, 1);
            burst((u - ap.dur + 0.9) / 0.9, 1);
            if (ap.kind === 'sparkle' && u > 0 && u < ap.dur) burst((u * 0.8) % 1, 0.5);
        }

        // Particles go BEHIND the Pokémon they belong to (owner 2026-11-22:
        // "its odd when they appear infront of the pokemon sprite"). The
        // particle canvas stays over the town and its light map, so a trail
        // or sparkle is still unlit and passes over roofs; each owner's own
        // frame is cut out of it instead, at the sprite's opacity.
        for (const f of FLYERS) if (f.trail) this.cutOut('Walk', f.name);
        for (const ap of APPARITIONS) {
            this.cutOut('Idle', ap.name, afx);
            this.cutOutInFront(ap.name, afx);
        }

        // bubbles: pop in, hold, fade
        for (const b of this.bubbles) {
            const u = t - b.at;
            const p = this.pos[b.who];
            if (!(u >= 0 && u < b.dur) || !p) {
                b.box.style.opacity = '0';
                continue;
            }
            const inP = ease.outBack(clamp(u / 0.2), 1.6);
            const outP = 1 - ease.inOutSine(clamp((u - b.dur + 0.25) / 0.25));
            const [hx, hy] = this.head(b.who, p[0], p[1], p[2]);
            const w = b.box.offsetWidth || 300;
            const h = b.box.offsetHeight || 50;
            const cam = this.town.cam ?? this.town.restCam;
            // under a roaming camera a speaker can be off screen: rather than
            // clamp an orphan bubble to the edge, fade it with the speaker's
            // head across the frame's outer 60 px
            let seen = 1;
            if (roll) {
                const sx = hx + cam.tx;
                const sy = hy + cam.ty;
                seen = clamp(Math.min(sx - 40, W - 40 - sx, sy - 60, H - 20 - sy) / 60);
            }
            let left = clamp(hx - w / 2, -cam.tx + 16, -cam.tx + W - w - 16);
            // never over the wordmark: step sideways out of its box, away
            // from the middle, and let the tail reach back to the speaker
            const top = hy - h - 18;
            const [lx0, ly0, lx1, ly1] = MARK_BOX.map((v, i) => v - (i % 2 ? cam.ty : cam.tx));
            if (left < lx1 && left + w > lx0 && top < ly1 && top + h > ly0) left = hx + cam.tx > W / 2 ? lx1 + 10 : lx0 - w - 10;
            const tail = clamp(hx - left, 18, w - 18);
            for (const tl of b.box.tails) tl.style.left = `${tail.toFixed(0)}px`;
            b.box.style.transformOrigin = `${tail}px ${h + 14}px`;
            b.box.style.transform = `translate(${Math.round(left)}px, ${Math.round(hy - h - 18)}px) scale(${(0.6 + 0.4 * inP).toFixed(3)})`;
            b.box.style.opacity = String(clamp(inP) * outP * seen);
        }

        const showEmote = (box, who, u, dur) => {
            const p = this.pos[who];
            if (!(u >= 0 && u < dur) || !p) {
                box.style.opacity = '0';
                return;
            }
            const [hx, hy] = this.head(who, p[0], p[1], p[2]);
            const pop = ease.outBack(clamp(u / 0.18), 2);
            const out = 1 - clamp((u - dur + 0.2) / 0.2);
            const bob = Math.sin(u * Math.PI * 2 * 1.2) * 3;
            box.style.transform = `translate(${Math.round(hx - 22)}px, ${Math.round(hy - 58 + bob)}px) scale(${(0.5 + 0.5 * pop).toFixed(3)})`;
            box.style.opacity = String(clamp(pop) * out);
        };
        for (const e of this.emotes) showEmote(e.box, e.who, t - e.at, e.dur);
        const pass = (name, box) => {
            const w = where[name];
            if (!w) return showEmote(box, name, -1, 1);
            showEmote(box, name, (w[0] / w[1] - this.chaseFrom) * 6, this.chaseFor);
        };
        pass('Shinx', this.chase.shinx);
        pass('Skitty', this.chase.skitty);
        pass('Phanpy', this.chase.phanpy);
    }
}
