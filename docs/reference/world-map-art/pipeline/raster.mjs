// Shared raster helpers for the world-map art pipeline: seeded noise, hex
// colours, and a small RGBA canvas with the primitives the painter and the
// sprite sheets draw with. Deterministic: the same seed gives the same bytes.
import { createImage } from './png.mjs';

/** Mulberry32 — the same stream shape as `@singularity/pmd-contracts`. */
export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hash2(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function noise2(x, y, seed = 0) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, seed);
    const b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed);
    const d = hash2(ix + 1, iy + 1, seed);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal value noise in roughly [0, 1). */
export function fbm(x, y, octaves = 4, seed = 0) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o++) {
        sum += amp * noise2(x * f, y * f, seed + o * 31);
        norm += amp;
        amp *= 0.5;
        f *= 2;
    }
    return sum / norm;
}

/** Per-pixel white noise in [0, 1), stable for (x, y, seed). */
export function cellRandom(x, y, seed = 0) {
    return hash2(x, y, seed);
}

/** 4x4 Bayer threshold in (0, 1). */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function bayer(x, y) {
    return (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

export function hex(h) {
    const v = h.replace('#', '');
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

export function toHex([r, g, b]) {
    return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};

/** An RGBA canvas with integer-pixel primitives. Colours are '#RRGGBB'. */
export class Canvas {
    constructor(width, height) {
        this.image = createImage(width, height);
        this.width = width;
        this.height = height;
    }

    get data() {
        return this.image.data;
    }

    inside(x, y) {
        return x >= 0 && y >= 0 && x < this.width && y < this.height;
    }

    alpha(x, y) {
        return this.inside(x, y) ? this.data[(y * this.width + x) * 4 + 3] : 0;
    }

    get(x, y) {
        const o = (y * this.width + x) * 4;
        return [this.data[o], this.data[o + 1], this.data[o + 2], this.data[o + 3]];
    }

    getHex(x, y) {
        return toHex(this.get(x, y));
    }

    set(x, y, colour, alpha = 255) {
        x = Math.round(x);
        y = Math.round(y);
        if (!this.inside(x, y)) return;
        const [r, g, b] = typeof colour === 'string' ? hex(colour) : colour;
        const o = (y * this.width + x) * 4;
        this.data[o] = r;
        this.data[o + 1] = g;
        this.data[o + 2] = b;
        this.data[o + 3] = alpha;
    }

    clear(x, y) {
        this.set(x, y, [0, 0, 0], 0);
    }

    /** Source-over blend of a colour at `t` opacity (0..1) — only the painter's
     *  soft passes use this; the finish step snaps the result to the palette. */
    blend(x, y, colour, t) {
        x = Math.round(x);
        y = Math.round(y);
        if (!this.inside(x, y) || t <= 0) return;
        const [r, g, b] = typeof colour === 'string' ? hex(colour) : colour;
        const o = (y * this.width + x) * 4;
        this.data[o] = Math.round(lerp(this.data[o], r, t));
        this.data[o + 1] = Math.round(lerp(this.data[o + 1], g, t));
        this.data[o + 2] = Math.round(lerp(this.data[o + 2], b, t));
        this.data[o + 3] = Math.max(this.data[o + 3], 255);
    }

    rect(x0, y0, w, h, colour) {
        for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, colour);
    }

    /** Filled ellipse centred on (cx, cy); `fn(x, y, nx, ny)` may pick the colour. */
    ellipse(cx, cy, rx, ry, colour) {
        for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
            for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
                const nx = (x - cx) / rx;
                const ny = (y - cy) / ry;
                if (nx * nx + ny * ny <= 1) {
                    const c = typeof colour === 'function' ? colour(x, y, nx, ny) : colour;
                    if (c) this.set(x, y, c);
                }
            }
        }
    }

    /** Filled polygon (even-odd, pixel centres). */
    poly(points, colour) {
        const ys = points.map(p => p[1]);
        const minY = Math.floor(Math.min(...ys));
        const maxY = Math.ceil(Math.max(...ys));
        for (let y = minY; y <= maxY; y++) {
            const cy = y + 0.5;
            const xs = [];
            for (let i = 0; i < points.length; i++) {
                const [x1, y1] = points[i];
                const [x2, y2] = points[(i + 1) % points.length];
                if ((y1 <= cy && y2 > cy) || (y2 <= cy && y1 > cy)) {
                    xs.push(x1 + ((cy - y1) / (y2 - y1)) * (x2 - x1));
                }
            }
            xs.sort((a, b) => a - b);
            for (let i = 0; i + 1 < xs.length; i += 2) {
                for (let x = Math.ceil(xs[i] - 0.5); x <= Math.floor(xs[i + 1] - 0.5); x++) {
                    const c = typeof colour === 'function' ? colour(x, y) : colour;
                    if (c) this.set(x, y, c);
                }
            }
        }
    }

    line(x0, y0, x1, y1, colour) {
        x0 = Math.round(x0);
        y0 = Math.round(y0);
        x1 = Math.round(x1);
        y1 = Math.round(y1);
        const dx = Math.abs(x1 - x0);
        const dy = -Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
            this.set(x0, y0, colour);
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= dy) {
                err += dy;
                x0 += sx;
            }
            if (e2 <= dx) {
                err += dx;
                y0 += sy;
            }
        }
    }

    /** Draw a pixel-map: rows of chars, `key` maps char → colour ('.' = skip). */
    pattern(x0, y0, rows, key) {
        rows.forEach((row, dy) => {
            [...row].forEach((ch, dx) => {
                const c = key[ch];
                if (c) this.set(x0 + dx, y0 + dy, c);
            });
        });
    }

    /** 1 px outline on every transparent pixel 4-adjacent to an opaque one. */
    outline(colour, { diagonal = false } = {}) {
        const marks = [];
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                if (this.alpha(x, y)) continue;
                const n = [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                ];
                if (diagonal) n.push([1, 1], [-1, 1], [1, -1], [-1, -1]);
                if (n.some(([dx, dy]) => this.alpha(x + dx, y + dy))) marks.push([x, y]);
            }
        }
        for (const [x, y] of marks) this.set(x, y, colour);
    }

    /** Copy another canvas onto this one at (dx, dy), opaque pixels only. */
    draw(src, dx, dy) {
        for (let y = 0; y < src.height; y++) {
            for (let x = 0; x < src.width; x++) {
                const o = (y * src.width + x) * 4;
                if (src.data[o + 3] >= 128) this.set(dx + x, dy + y, [src.data[o], src.data[o + 1], src.data[o + 2]]);
            }
        }
    }
}
