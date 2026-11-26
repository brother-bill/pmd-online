#!/usr/bin/env node
/**
 * The cast of a gameplay clip, cut out: for every frame of a clip, a
 * transparent PNG holding only the Pokémon the film names, so a shot can draw
 * its own effects BETWEEN the room and the Pokémon standing in it (owner's
 * standing rule: particles go behind the Pokémon they belong to). The boss
 * shots (`page/variants/town-v9/boss.js`) draw rain, rings and embers over
 * the clip and then this layer over those.
 *
 *   node scripts/title-film/cast-matte.mjs [clip ...] [--debug]
 *
 * How: the game draws PMDCollab sprites unfiltered at a whole zoom, so each
 * Pokémon in a captured frame is one frame of one of its animation sheets,
 * texel for texel. Every sheet frame of the species is laid over the clip
 * frame around where the Pokémon stood in the frame before (or `at`, for the
 * first), and the one whose opaque texels differ least from the picture is
 * the one on screen: its silhouette is the matte. The mean difference of a
 * right match is 2–6 levels (JPEG noise); a frame whose best is over
 * `ACCEPT` gets no cut-out for that Pokémon and is listed, so a miss is
 * never a wrong shape, only the effect over that Pokémon for that frame.
 *
 * `film.json`'s `cast` names each clip's Pokémon: `{ sprite, at: [x, y]
 * (0..1 on the capture, roughly), rows: [PMD direction rows to try] }`, and
 * `zoom`, the capture's camera zoom (px per texel).
 *
 * Output: `film-cache/clips/<clip>-cast/00001.png …` and `cast.json` (the
 * match per frame); the manifest's clip entry gains `cast: true`. Run after
 * `assets.mjs` (it reads the cached clip frames and sprite sheets).
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_DIR, CACHE_DIR, FILM, ffmpegBin } from './lib.mjs';

const require = createRequire(join(APP_DIR, 'package.json'));
const { PNG } = require('pngjs');

const W = 1920;
const H = 1080;
/** A match this close (mean level difference over the sprite's texels) is taken without trying other sheet frames. */
const SURE = 7;
/** Over this, the Pokémon is not cut out of the frame. */
const ACCEPT = 16;

const args = process.argv.slice(2);
const debug = args.includes('--debug');
const only = args.filter(a => !a.startsWith('--'));

const manifestFile = join(CACHE_DIR, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf-8'));

/** Every sheet frame of `sprite` in `rows`: its opaque texels and their colors. */
function candidates(sprite, rows) {
    const entry = manifest.sprites[sprite];
    if (!entry) throw new Error(`cast-matte: no sprite "${sprite}" in the manifest (assets.mjs fetches it)`);
    const out = [];
    for (const [anim, a] of Object.entries(entry.anims)) {
        const png = PNG.sync.read(readFileSync(join(CACHE_DIR, a.url.replace(/^\/cache\//, ''))));
        for (const row of rows) {
            (a.dirs[row] ?? []).forEach(([x0, y0, , , w, h], frame) => {
                const xs = [];
                const ys = [];
                const rgb = [];
                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        const i = ((y0 + y) * png.width + x0 + x) * 4;
                        if (png.data[i + 3] < 128) continue;
                        xs.push(x);
                        ys.push(y);
                        rgb.push(png.data[i], png.data[i + 1], png.data[i + 2]);
                    }
                }
                if (xs.length >= 24) out.push({ anim, row, frame, w, h, xs: Int16Array.from(xs), ys: Int16Array.from(ys), rgb: Uint8Array.from(rgb) });
            });
        }
    }
    return out;
}

/**
 * Mean level difference of `c` laid with its frame's top-left at (X0, Y0) at
 * `S` px a texel (whole or not: the game's camera eases its zoom in a roar),
 * sampled at texel centres; `stop` ends a losing sum early.
 */
function score(px, c, X0, Y0, S, stop) {
    const n = c.xs.length;
    const limit = stop * n * 3;
    let sum = 0;
    for (let k = 0; k < n; k++) {
        const x = Math.floor(X0 + (c.xs[k] + 0.5) * S);
        const y = Math.floor(Y0 + (c.ys[k] + 0.5) * S);
        if (x < 0 || y < 0 || x >= W || y >= H) return Infinity;
        const i = (y * W + x) * 3;
        const j = k * 3;
        sum += Math.abs(px[i] - c.rgb[j]) + Math.abs(px[i + 1] - c.rgb[j + 1]) + Math.abs(px[i + 2] - c.rgb[j + 2]);
        if (sum > limit) return Infinity;
    }
    return sum / (n * 3);
}

/** The best lay of any of `cands` at `S` px a texel with the frame cell's centre within `R` px of (cx, cy). */
function search(px, cands, cx, cy, S, R, step, best = { e: ACCEPT * 2 }) {
    for (const c of cands) {
        const bx = cx - (c.w * S) / 2;
        const by = cy - (c.h * S) / 2;
        for (let oy = -R; oy <= R; oy += step) {
            for (let ox = -R; ox <= R; ox += step) {
                const e = score(px, c, bx + ox, by + oy, S, best.e);
                if (e < best.e) best = { e, c, x: bx + ox, y: by + oy, s: S };
            }
        }
    }
    return best;
}

/** Finer: around a coarse hit, every px, and a hundredth of a texel's size either way when the zoom is moving. */
function refine(px, hit, zooming = false) {
    if (!hit.c) return hit;
    let best = hit;
    const cx = hit.x + (hit.c.w * hit.s) / 2;
    const cy = hit.y + (hit.c.h * hit.s) / 2;
    for (const ds of zooming ? [0, -0.02, -0.01, 0.01, 0.02] : [0]) {
        const S = hit.s + ds;
        const bx = cx - (hit.c.w * S) / 2;
        const by = cy - (hit.c.h * S) / 2;
        for (let oy = -2; oy <= 2; oy++) {
            for (let ox = -2; ox <= 2; ox++) {
                const e = score(px, hit.c, bx + ox, by + oy, S, best.e);
                if (e < best.e) best = { e, c: hit.c, x: bx + ox, y: by + oy, s: S };
            }
        }
    }
    return best;
}

/** `cands` at every zoom within `span` of `S` (steps of 0.03), about (cx, cy). */
function sweep(px, cands, cx, cy, S, span, R, best) {
    for (let k = -Math.round(span / 0.03); k <= Math.round(span / 0.03); k++) {
        if (k === 0) continue;
        best = search(px, cands, cx, cy, S + k * 0.03, R, 2, best);
    }
    return best;
}

/** The clip's cached frames, one RGB buffer at a time. */
async function* frames(dir) {
    const ff = spawn(ffmpegBin(), ['-v', 'error', '-framerate', '30', '-i', join(dir, '%05d.jpg'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
    const size = W * H * 3;
    let held = Buffer.alloc(0);
    for await (const chunk of ff.stdout) {
        held = held.length ? Buffer.concat([held, chunk]) : chunk;
        while (held.length >= size) {
            yield held.subarray(0, size);
            held = held.subarray(size);
        }
    }
}

async function matte(name, spec) {
    const info = manifest.clips[name];
    if (!info) throw new Error(`cast-matte: no clip "${name}" in the manifest`);
    const S = spec.zoom ?? 4;
    const src = join(CACHE_DIR, 'clips', name);
    const out = join(CACHE_DIR, 'clips', `${name}-cast`);
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const actors = spec.actors.map(a => ({ ...a, cands: candidates(a.sprite, a.rows ?? [0, 1, 2, 3, 4, 5, 6, 7]), last: null }));
    const log = [];
    let n = 0;
    let missed = 0;
    for await (const px of frames(src)) {
        n++;
        const png = new PNG({ width: W, height: H });
        const row = { frame: n };
        for (const a of actors) {
            let hit = { e: Infinity };
            const centre = h => [h.x + (h.c.w * h.s) / 2, h.y + (h.c.h * h.s) / 2];
            if (a.last) {
                // the same sheet frame a few px from where it was, then any frame near there, then either at a
                // nearby zoom (the camera easing in or out), then any frame at a nearby zoom
                const [cx, cy] = centre(a.last);
                hit = search(px, [a.last.c], cx, cy, a.last.s, 6, 1);
                if (hit.e > SURE) hit = refine(px, search(px, a.cands, cx, cy, a.last.s, 24, 2, hit));
                if (hit.e > SURE) {
                    const tried = hit.c && hit.c !== a.last.c ? [a.last.c, hit.c] : [a.last.c];
                    hit = refine(px, sweep(px, tried, cx, cy, a.last.s, 0.3, 16, hit), true);
                    if (hit.e > ACCEPT) hit = refine(px, sweep(px, a.cands, cx, cy, a.last.s, 0.24, 10, hit), true);
                }
            }
            // Lost (or the first frame): anywhere within reach of `at`, at the capture's zoom. The costly search, so a
            // lost Pokémon (the game's own wipe over the room, say) is looked for again every eighth frame only.
            if (hit.e > ACCEPT && (!a.lost || n % 8 === 0)) hit = refine(px, search(px, a.cands, a.at[0] * W, a.at[1] * H, S, a.reach ?? 140, 2, hit.c ? hit : undefined));
            // Still lost with a track behind it: the camera moved on while a shake or a flash hid the Pokémon. Any
            // frame at any zoom from the capture's down to 0.6 of it, about where it last stood.
            if (hit.e > ACCEPT && a.last && (!a.lost || n % 8 === 0)) {
                const [cx, cy] = centre(a.last);
                for (let z = S; z >= S * 0.6; z -= 0.04) hit = search(px, a.cands, cx, cy, z, 40, 2, hit.c ? hit : undefined);
                hit = refine(px, refine(px, hit, true), true);
            }
            a.lost = !(hit.c && hit.e <= ACCEPT);
            if (hit.c && hit.e <= ACCEPT) {
                a.last = hit;
                const { c } = hit;
                const Z = hit.s;
                for (let k = 0; k < c.xs.length; k++) {
                    const y1 = Math.min(H, Math.ceil(hit.y + (c.ys[k] + 1) * Z));
                    const x1 = Math.min(W, Math.ceil(hit.x + (c.xs[k] + 1) * Z));
                    for (let y = Math.max(0, Math.floor(hit.y + c.ys[k] * Z)); y < y1; y++) {
                        for (let x = Math.max(0, Math.floor(hit.x + c.xs[k] * Z)); x < x1; x++) {
                            const i = (y * W + x) * 3;
                            const o = (y * W + x) * 4;
                            png.data[o] = px[i];
                            png.data[o + 1] = px[i + 1];
                            png.data[o + 2] = px[i + 2];
                            png.data[o + 3] = 255;
                        }
                    }
                }
                row[a.sprite] = { anim: c.anim, row: c.row, frame: c.frame, x: Math.round(hit.x), y: Math.round(hit.y), zoom: +hit.s.toFixed(2), cx: +((hit.x + (c.w * hit.s) / 2) / W).toFixed(4), cy: +((hit.y + (c.h * hit.s) / 2) / H).toFixed(4), e: +hit.e.toFixed(2) };
            } else {
                missed++;
                row[a.sprite] = { missed: true, e: Number.isFinite(hit.e) ? +hit.e.toFixed(2) : null };
            }
        }
        writeFileSync(join(out, `${String(n).padStart(5, '0')}.png`), PNG.sync.write(png, { colorType: 6 }));
        log.push(row);
        if (debug || n === 1) console.log(`  ${name} ${n}: ${JSON.stringify(row)}`);
    }
    // the capture these were cut from: `assets.mjs` drops the layer when the clip is filmed again
    const stamp = join(src, '.source');
    if (existsSync(stamp)) writeFileSync(join(out, '.source'), readFileSync(stamp, 'utf-8'));
    writeFileSync(join(out, 'cast.json'), JSON.stringify({ clip: name, zoom: S, frames: n, missed, log }, null, 1));
    info.cast = true;
    const worst = Math.max(...log.flatMap(r => Object.values(r).map(v => v?.e ?? 0)));
    console.log(`  ${name}: ${n} frames, ${missed} missed cut-outs, worst match ${worst}`);
    if (n !== info.frames) console.warn(`  ${name}: the manifest says ${info.frames} frames`);
}

const cast = FILM.cast ?? {};
const names = only.length ? only : Object.keys(cast).filter(k => !k.startsWith('$'));
if (!existsSync(manifestFile)) throw new Error('cast-matte: run assets.mjs first');
for (const name of names) {
    if (!cast[name]) throw new Error(`cast-matte: film.json has no cast for "${name}"`);
    await matte(name, cast[name]);
}
writeFileSync(manifestFile, JSON.stringify(manifest));
