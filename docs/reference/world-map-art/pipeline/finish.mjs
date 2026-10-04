/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The finishing pass — this package's stand-in for the host's
// `~/pokemon-assets/scripts/sheet/pixelize.py --palette <Object-only>`,
// which was not present on the box that made these files (README §Provenance).
//
//   node pipeline/finish.mjs <in.png> <out.png> [--max 64] [--opaque]
//
// What it does, in pixelize's order minus the resize (every source here is
// authored at its final size, so there is nothing to area-average):
//   1. hard alpha: alpha >= 128 is opaque, anything else is fully clear and
//      its RGB zeroed, so no matte colour can survive under a clear pixel;
//   2. palette: every opaque pixel snaps to its nearest colour in the PMDO
//      Object palette (`object-palette.json`, CIE76 in Lab);
//   3. colour cap: while more than --max colours are used, the least-used one
//      is dropped and its pixels re-snap to the nearest colour still in use.
// It prints the colour count and writes nothing it was not asked to.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function srgbToLinear(c) {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function toLab([r, g, b]) {
    const R = srgbToLinear(r);
    const G = srgbToLinear(g);
    const B = srgbToLinear(b);
    const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
    const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const parseHex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export function loadObjectPalette() {
    const json = JSON.parse(readFileSync(resolve(here, 'object-palette.json'), 'utf8'));
    return json.colors.map(([h]) => {
        const rgb = parseHex(h);
        return { hex: h, rgb, lab: toLab(rgb) };
    });
}

function nearest(lab, candidates) {
    let best = null;
    let bestD = Infinity;
    for (const c of candidates) {
        const d = (lab[0] - c.lab[0]) ** 2 + (lab[1] - c.lab[1]) ** 2 + (lab[2] - c.lab[2]) ** 2;
        if (d < bestD) {
            bestD = d;
            best = c;
        }
    }
    return best;
}

export function finish(image, { max = 64, opaque = false } = {}) {
    const palette = loadObjectPalette();
    const { data } = image;
    const n = image.width * image.height;
    // 1. Hard alpha.
    for (let i = 0; i < n; i++) {
        const o = i * 4;
        if (data[o + 3] >= 128) data[o + 3] = 255;
        else data.fill(0, o, o + 4);
    }
    if (opaque) {
        for (let i = 0; i < n; i++) {
            if (data[i * 4 + 3] !== 255) throw new Error(`--opaque: pixel ${i % image.width},${Math.floor(i / image.width)} is clear`);
        }
    }
    // 2. Snap every distinct source colour once.
    const snapped = new Map();
    const pixelKey = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
        const o = i * 4;
        if (!data[o + 3]) continue;
        const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
        if (!snapped.has(key)) snapped.set(key, nearest(toLab([data[o], data[o + 1], data[o + 2]]), palette));
        pixelKey[i] = key;
    }
    // 3. Colour cap.
    const usage = () => {
        const count = new Map();
        for (let i = 0; i < n; i++) if (pixelKey[i] !== null) count.set(snapped.get(pixelKey[i]), (count.get(snapped.get(pixelKey[i])) ?? 0) + 1);
        return count;
    };
    let count = usage();
    let dropped = 0;
    while (count.size > max) {
        const [victim] = [...count.entries()].sort((a, b) => a[1] - b[1])[0];
        const keep = [...count.keys()].filter(c => c !== victim);
        for (const [key, colour] of snapped) if (colour === victim) snapped.set(key, nearest(toLab(parseHex(victim.hex)), keep));
        dropped++;
        count = usage();
    }
    for (let i = 0; i < n; i++) {
        if (pixelKey[i] === null) continue;
        const [r, g, b] = snapped.get(pixelKey[i]).rgb;
        data.set([r, g, b], i * 4);
    }
    return { colours: [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c, k]) => [c.hex, k]), dropped };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const [input, output] = args.filter(a => !a.startsWith('--') && !/^\d+$/.test(a));
    const maxIdx = args.indexOf('--max');
    const max = maxIdx >= 0 ? Number(args[maxIdx + 1]) : 64;
    const image = readPng(input);
    const report = finish(image, { max, opaque: args.includes('--opaque') });
    writePng(output, image);
    console.log(`${output}: ${image.width}x${image.height}, ${report.colours.length} colours (cap ${max}, ${report.dropped} dropped)`);
}
