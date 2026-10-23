/**
 * Holds the v5 title crowd to square v5's ground:
 *
 *   node scripts/title-film/page/variants/town-v5/check-crowd.mjs
 *
 * Reads the contract assets.mjs cached (film-cache/cdn/feature/hub-world/
 * square-v5/square-v5.json). Every standing spot and every ground path
 * (sampled every 2 px inside the view, x 184–824, y 152–512) must keep a
 * 10×5 feet box clear of the contract's `colliders`, stand 16 px clear of
 * every keeper (the stations and the sleeper), and must not be hidden by a
 * y-sorted object: no object whose foot row is in front of the feet may
 * cover the sprite's box (20×24 above the feet) with opaque pixels.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { CACHE_DIR } from '../../../lib.mjs';
import { STANDING, WALKERS } from './crowd-data.js';

const DIR = join(CACHE_DIR, 'cdn', 'feature', 'hub-world', 'square-v5');
const C = JSON.parse(readFileSync(join(DIR, 'square-v5.json'), 'utf-8'));

/** The alpha plane of an 8-bit RGBA/RGB/GA/G non-interlaced PNG. */
function pngAlpha(file) {
    const b = readFileSync(file);
    let p = 8;
    let w = 0, h = 0, type = 0;
    const idat = [];
    while (p < b.length) {
        const len = b.readUInt32BE(p);
        const tag = b.toString('ascii', p + 4, p + 8);
        const data = b.subarray(p + 8, p + 8 + len);
        if (tag === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; if (data[8] !== 8 || data[12]) throw new Error(`${file}: unsupported PNG`); }
        else if (tag === 'IDAT') idat.push(data);
        p += 12 + len;
    }
    const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type];
    if (!ch) throw new Error(`${file}: palette PNG`);
    const raw = inflateSync(Buffer.concat(idat));
    const stride = w * ch;
    const out = new Uint8Array(w * h);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)];
        const line = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
        for (let i = 0; i < stride; i++) {
            const a = i >= ch ? line[i - ch] : 0, up = prev[i], c = i >= ch ? prev[i - ch] : 0;
            const pr = f === 4 ? (() => { const q = a + up - c; const pa = Math.abs(q - a), pb = Math.abs(q - up), pc = Math.abs(q - c); return pa <= pb && pa <= pc ? a : pb <= pc ? up : c; })() : 0;
            line[i] = (line[i] + (f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? pr : 0)) & 255;
        }
        for (let x = 0; x < w; x++) out[y * w + x] = ch === 4 ? line[x * 4 + 3] : ch === 2 ? line[x * 2 + 1] : 255;
        prev = line;
    }
    return { w, h, a: out };
}

const objects = C.objects.map(o => ({ ...o, img: pngAlpha(join(DIR, o.sheet)) }));
const keepers = [...Object.values(C.stations).map(s => [s.x, s.y]), ...(C.sleeper ? [[C.sleeper.x, C.sleeper.y]] : [])];
const hit = (x, y) => C.colliders.some(([rx, ry, rw, rh]) => x - 5 < rx + rw && x + 5 > rx && y - 3 < ry + rh && y + 2 > ry);
const hidden = (x, y) =>
    objects.find(o => {
        if (!(o.footY > y)) return false;
        const { w, h, a } = o.img;
        for (let yy = Math.floor(y - 24); yy < y; yy++) for (let xx = Math.floor(x - 10); xx < x + 10; xx++) {
            const lx = xx - Math.round(o.x), ly = yy - Math.round(o.y);
            if (lx >= 0 && ly >= 0 && lx < w && ly < h && a[ly * w + lx] > 40) return true;
        }
        return false;
    });
const visible = (x, y) => x > 184 && x < 824 && y > 152 && y < 512;

const bad = [];
for (const [name, x, y] of STANDING) {
    if (hit(x, y)) bad.push(`${name} stands in a collider at ${x},${y}`);
    for (const [kx, ky] of keepers) if (Math.hypot(kx - x, ky - y) < 16) bad.push(`${name} stands on a keeper at ${kx},${ky}`);
    const o = hidden(x, y);
    if (o) bad.push(`${name} at ${x},${y} is hidden behind ${o.id}`);
}
for (const w of WALKERS) {
    for (let i = 0; i < w.path.length - 1; i++) {
        const [ax, ay] = w.path[i];
        const [bx, by] = w.path[i + 1];
        const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2);
        for (let k = 0; k <= n; k++) {
            const x = ax + ((bx - ax) * k) / n;
            const y = ay + ((by - ay) * k) / n;
            if (!visible(x, y)) continue;
            if (hit(x, y)) { bad.push(`${w.name} walks through a collider at ${x.toFixed(0)},${y.toFixed(0)}`); break; }
            const o = hidden(x, y);
            if (o) { bad.push(`${w.name} walks behind ${o.id} at ${x.toFixed(0)},${y.toFixed(0)}`); break; }
        }
    }
}
if (bad.length) {
    console.error(bad.join('\n'));
    process.exit(1);
}
console.log(`v5 crowd clear: ${STANDING.length} standing, ${WALKERS.length} walkers`);
