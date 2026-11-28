/**
 * A 256-color PNG of a truecolor one, so the link preview stays near the
 * size a crawler will fetch (README.md in this folder): the night square has
 * ~25,000 colors, nearly all of them the lamps' light falling off, and as
 * truecolor the card is ~600 KB.
 *
 * Median cut over the image's colors (weighted by how many pixels each
 * covers), a few rounds of k-means to settle the palette, then Floyd-Steinberg
 * error diffusion, serpentine. Without the dither the lamp pools band into
 * rings; with it they read as they do in the game. A pixel whose color is in
 * the palette carries no error, so where an image has 256 colors or fewer
 * every pixel is kept exactly.
 *
 * Decoding is pngjs (a devDependency already); the encoder is the PNG spec's
 * four chunks over node's zlib.
 */
import { crc32, deflateSync } from 'node:zlib';
import { PNG } from 'pngjs';

const MAX_COLORS = 256;

/** Every distinct RGB in `data` (RGBA bytes) with how many pixels have it. */
function histogram(data) {
    const counts = new Map();
    for (let i = 0; i < data.length; i += 4) {
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].map(([key, count]) => ({ r: key >> 16, g: (key >> 8) & 255, b: key & 255, count }));
}

function boxStats(colors) {
    let min = [255, 255, 255];
    let max = [0, 0, 0];
    let weight = 0;
    for (const c of colors) {
        const v = [c.r, c.g, c.b];
        min = min.map((m, i) => Math.min(m, v[i]));
        max = max.map((m, i) => Math.max(m, v[i]));
        weight += c.count;
    }
    const ranges = max.map((m, i) => m - min[i]);
    const channel = ranges.indexOf(Math.max(...ranges));
    return { channel, range: ranges[channel], weight };
}

/** Median cut: split the box with the most (pixels x spread) at its weighted median until there are `n`. */
function medianCut(colors, n) {
    const boxes = [{ colors, ...boxStats(colors) }];
    while (boxes.length < n) {
        let pick = -1;
        let score = 0;
        boxes.forEach((box, i) => {
            const s = box.colors.length > 1 ? box.range * Math.sqrt(box.weight) : 0;
            if (s > score) {
                score = s;
                pick = i;
            }
        });
        if (pick < 0) break;
        const box = boxes[pick];
        const key = ['r', 'g', 'b'][box.channel];
        const sorted = [...box.colors].sort((a, b) => a[key] - b[key]);
        let half = 0;
        let cut = 1;
        for (; cut < sorted.length - 1; cut++) {
            half += sorted[cut - 1].count;
            if (half >= box.weight / 2) break;
        }
        const low = sorted.slice(0, cut);
        const high = sorted.slice(cut);
        boxes.splice(pick, 1, { colors: low, ...boxStats(low) }, { colors: high, ...boxStats(high) });
    }
    return boxes.map(box => mean(box.colors));
}

function mean(colors) {
    let r = 0;
    let g = 0;
    let b = 0;
    let w = 0;
    for (const c of colors) {
        r += c.r * c.count;
        g += c.g * c.count;
        b += c.b * c.count;
        w += c.count;
    }
    return { r: r / w, g: g / w, b: b / w };
}

function nearest(palette, r, g, b) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
        const p = palette[i];
        const d = (p.r - r) ** 2 + (p.g - g) ** 2 + (p.b - b) ** 2;
        if (d < bestD) {
            bestD = d;
            best = i;
        }
    }
    return best;
}

/** Lloyd's k-means over the histogram, from the median cut's palette. */
function refine(colors, palette, rounds = 4) {
    let current = palette;
    for (let round = 0; round < rounds; round++) {
        const groups = current.map(() => []);
        for (const c of colors) groups[nearest(current, c.r, c.g, c.b)].push(c);
        current = groups.map((group, i) => (group.length > 0 ? mean(group) : current[i]));
    }
    return current.map(p => ({ r: Math.round(p.r), g: Math.round(p.g), b: Math.round(p.b) }));
}

/** The palette for `data`: its own colors when they fit, else 256 chosen ones. */
export function choosePalette(data) {
    const colors = histogram(data);
    if (colors.length <= MAX_COLORS) return { palette: colors.map(({ r, g, b }) => ({ r, g, b })), exact: true };
    return { palette: refine(colors, medianCut(colors, MAX_COLORS)), exact: false };
}

/** Palette indices for every pixel, Floyd-Steinberg dithered (serpentine) unless the palette is exact. */
export function mapPixels(data, width, height, palette, { dither }) {
    const indices = new Uint8Array(width * height);
    const work = Float32Array.from({ length: width * height * 3 }, (_, i) => data[Math.floor(i / 3) * 4 + (i % 3)]);
    const cache = new Map();
    const lookup = (r, g, b) => {
        const key = (r << 16) | (g << 8) | b;
        let index = cache.get(key);
        if (index === undefined) {
            index = nearest(palette, r, g, b);
            cache.set(key, index);
        }
        return index;
    };
    const spread = (x, y, er, eg, eb, f) => {
        if (x < 0 || x >= width || y >= height) return;
        const o = (y * width + x) * 3;
        work[o] += er * f;
        work[o + 1] += eg * f;
        work[o + 2] += eb * f;
    };
    for (let y = 0; y < height; y++) {
        const ltr = y % 2 === 0;
        for (let step = 0; step < width; step++) {
            const x = ltr ? step : width - 1 - step;
            const o = (y * width + x) * 3;
            const clampByte = v => Math.max(0, Math.min(255, Math.round(v)));
            const r = clampByte(work[o]);
            const g = clampByte(work[o + 1]);
            const b = clampByte(work[o + 2]);
            const index = lookup(r, g, b);
            indices[y * width + x] = index;
            if (!dither) continue;
            const p = palette[index];
            const er = work[o] - p.r;
            const eg = work[o + 1] - p.g;
            const eb = work[o + 2] - p.b;
            const ahead = ltr ? 1 : -1;
            spread(x + ahead, y, er, eg, eb, 7 / 16);
            spread(x - ahead, y + 1, er, eg, eb, 3 / 16);
            spread(x, y + 1, er, eg, eb, 5 / 16);
            spread(x + ahead, y + 1, er, eg, eb, 1 / 16);
        }
    }
    return indices;
}

function chunk(type, body) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
    return Buffer.concat([head, body, crc]);
}

/** An 8-bit indexed PNG (color type 3), every row unfiltered, as the spec advises for a palette. */
export function encodeIndexed(indices, width, height, palette) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 3;
    const plte = Buffer.from(palette.flatMap(p => [p.r, p.g, p.b]));
    const raw = Buffer.alloc((width + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width + 1)] = 0;
        raw.set(indices.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('PLTE', plte),
        chunk('IDAT', deflateSync(raw, { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** `png` (any PNG, opaque) as an indexed PNG of at most 256 colors. */
export function toPalettePng(png) {
    const image = PNG.sync.read(png);
    const { palette, exact } = choosePalette(image.data);
    const indices = mapPixels(image.data, image.width, image.height, palette, { dither: !exact });
    return encodeIndexed(indices, image.width, image.height, palette);
}
