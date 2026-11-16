/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// Checks every runtime PNG against doc 41 §4 and the brief's acceptance list,
// and writes the result to `pipeline/verify-report.json`. Exits non-zero on
// any failure. Run with the same flags as previews.mjs (it imports the live
// `world-map.config.ts` for the emblem stems).
import { readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from './png.mjs';
import { loadObjectPalette } from './finish.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const app = resolve(pkg, '../../..');
const runtime = resolve(pkg, 'feature/world-map');
const { WORLD_MAP_EMBLEM_KEYS } = await import(resolve(app, 'src/app/features/town/config/world-map.config.ts'));

const objectHexes = new Set(loadObjectPalette().map(c => c.hex));
const failures = [];
const report = { files: [], checks: [] };
const check = (ok, what) => {
    report.checks.push({ ok, what });
    if (!ok) failures.push(what);
};
const hexOf = (d, o) => `#${[d[o], d[o + 1], d[o + 2]].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

function inspect(rel, { w, h, maxColours, opaque }) {
    const img = readPng(resolve(runtime, rel));
    const colours = new Set();
    let clear = 0;
    let partial = 0;
    let dirtyClear = 0;
    let offPalette = 0;
    for (let i = 0; i < img.data.length; i += 4) {
        const a = img.data[i + 3];
        if (a === 0) {
            clear++;
            if (img.data[i] || img.data[i + 1] || img.data[i + 2]) dirtyClear++;
        } else if (a !== 255) partial++;
        else {
            const hx = hexOf(img.data, i);
            colours.add(hx);
            if (!objectHexes.has(hx)) offPalette++;
        }
    }
    // Matte fringe: an opaque pixel touching a clear one must be the outline
    // or a colour the sprite also uses inside (never a background colour).
    const edge = new Map();
    for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
            const o = (y * img.width + x) * 4;
            if (img.data[o + 3] !== 255) continue;
            const touches = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
                const nx = x + dx;
                const ny = y + dy;
                return nx < 0 || ny < 0 || nx >= img.width || ny >= img.height || img.data[(ny * img.width + nx) * 4 + 3] === 0;
            });
            if (touches) edge.set(hexOf(img.data, o), (edge.get(hexOf(img.data, o)) ?? 0) + 1);
        }
    }
    const edgeTotal = [...edge.values()].reduce((a, b) => a + b, 0);
    const outlineShare = edgeTotal ? (edge.get('#635A63') ?? 0) / edgeTotal : 1;
    const entry = {
        file: `feature/world-map/${rel}`,
        size: `${img.width}x${img.height}`,
        colours: colours.size,
        clearPx: clear,
        partialAlphaPx: partial,
        clearWithRgbPx: dirtyClear,
        offObjectPalettePx: offPalette,
        edgeOutlineShare: Number(outlineShare.toFixed(3)),
    };
    report.files.push(entry);
    check(img.width === w && img.height === h, `${rel}: ${w}x${h}`);
    check(colours.size <= maxColours, `${rel}: <= ${maxColours} colours (${colours.size})`);
    check(partial === 0, `${rel}: binary alpha`);
    check(dirtyClear === 0, `${rel}: clear pixels carry no RGB (no matte)`);
    check(offPalette === 0, `${rel}: every colour is an Object-palette colour`);
    if (opaque) check(clear === 0, `${rel}: fully opaque`);
    else check(outlineShare >= 0.9, `${rel}: silhouette edge is the #635A63 outline (${(outlineShare * 100).toFixed(1)}%)`);
    return img;
}

inspect('backdrop.png', { w: 640, h: 360, maxColours: 64, opaque: true });
const frames = inspect('node-frame.png', { w: 240, h: 40, maxColours: 32, opaque: false });
for (const key of WORLD_MAP_EMBLEM_KEYS) inspect(`emblem/${key}.png`, { w: 32, h: 32, maxColours: 32, opaque: false });

// Emblem stems are exactly WORLD_MAP_EMBLEM_KEYS — nothing missing, nothing extra.
const stems = readdirSync(resolve(runtime, 'emblem')).map(f => f.replace(/\.png$/, '')).sort();
check(JSON.stringify(stems) === JSON.stringify([...WORLD_MAP_EMBLEM_KEYS].sort()), 'emblem stems == WORLD_MAP_EMBLEM_KEYS');

// Frame order and alignment: each idle pair shares its silhouette exactly;
// the three states have different silhouettes.
const mask = f => {
    let m = '';
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) m += frames.data[(y * 240 + f * 40 + x) * 4 + 3] ? '1' : '0';
    return m;
};
const masks = [0, 1, 2, 3, 4, 5].map(mask);
const names = ['locked', 'open', 'cleared'];
for (let s = 0; s < 3; s++) check(masks[s * 2] === masks[s * 2 + 1], `node-frame: ${names[s]}-a and ${names[s]}-b share one silhouette`);
check(masks[0] !== masks[2] && masks[2] !== masks[4] && masks[0] !== masks[4], 'node-frame: locked / open / cleared silhouettes all differ');
for (let s = 0; s < 3; s++) check(masks[s * 2] !== '0'.repeat(1600) && frames.data.length > 0, `node-frame: ${names[s]} frames are not empty`);

writeFileSync(resolve(here, 'verify-report.json'), `${JSON.stringify(report, null, 2)}\n`);
for (const c of report.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.what}`);
if (failures.length) {
    console.error(`${failures.length} check(s) failed`);
    process.exit(1);
}
console.log(`all ${report.checks.length} checks passed`);
