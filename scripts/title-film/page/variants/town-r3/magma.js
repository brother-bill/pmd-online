/**
 * The Magma Cavern insert (round 3): the descent variant's best beat, fast.
 * Out of the song's one silence (7.9–8.0) into Groudon's chamber; he roars
 * on the 8.11 downbeat, the lava flares, the two from the town (Chikorita
 * and Totodile) jump back, and the heat washes out into the town at dusk.
 *
 *   makeMagma({ at, roar, out, end })  →  an insert factory for makeIntro
 *
 * The lava is the dungeon's own: the floor is rendered through the game's
 * autotile rules and then every tile that has a DTEF animation in the
 * Magma Cavern atlas (`tileset_<v>_frame<n>_<seq>.<ticks>_<section>_<i>`,
 * dungeon-tileset.ts) is redrawn each frame from its sequence, at the
 * game's own rate (60 / ticks fps). Round 2's descent painted the static
 * first frame and slid a sheen over it; this is the in-game animation.
 */

import { DIR, Sprite, clamp, ease, el, image, lerp, noise, rng } from '../../engine.js';
import { W, H } from '../../kit.js';

const K = 4;
const T = 24;
const TS = 'MagmaCavern2';

/**
 * What makes the chamber Magma Cavern. `look` on makeMagma overrides any of
 * it, so the same chamber, camera and animated dungeon tiles serve another
 * boss room (town-v8's Stormy Sea for Kyogre: the dungeon's own water).
 * Colours are 'r,g,b' strings.
 */
const MAGMA_LOOK = {
    id: 'magma-cavern',
    tileset: TS,
    boss: 'Groudon',
    bossAnim: 'Charge',
    shade: [[40, 22, 34], [70, 36, 40]],
    pool: ['255,214,170', '255,170,110', '255,150,90'],
    glow: ['255,150,60', '255,90,30'],
    rim: ['255,170,80', '255,90,30'],
    walkers: 'brightness(0.9) sepia(0.25) saturate(1.2) drop-shadow(0 -3px 6px rgba(255,140,60,0.6))',
    ember: [255, 150, 80, 90],
    wash: '#FFB868',
    /** Opens out of black (the song's silence). False: it dissolves in over the shot before it (`fadeIn`). */
    fromBlack: true,
    fadeIn: 0,
};
const COLS = 20;
const ROWS = 13;

// The kit's 47-rule autotile reduction (kit.js tileIndex — not exported, and
// the shared files stay untouched in a variant), copied verbatim.
const NB = { S: 0x01, SE: 0x02, E: 0x04, NE: 0x08, N: 0x10, NW: 0x20, W: 0x40, SW: 0x80 };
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
function tileIndex(mask) {
    let m = mask;
    if (!(m & NB.N && m & NB.E)) m &= ~NB.NE;
    if (!(m & NB.N && m & NB.W)) m &= ~NB.NW;
    if (!(m & NB.S && m & NB.E)) m &= ~NB.SE;
    if (!(m & NB.S && m & NB.W)) m &= ~NB.SW;
    const i = REMAP.indexOf(m);
    return i < 0 ? 10 : i;
}

/** The chamber: 0 wall · 1 floor · 2 lava. A pool behind Groudon, a channel down each side. */
function chamber() {
    const g = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
    const fill = (c0, c1, r0, r1, v) => {
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) g[r][c] = v;
    };
    fill(2, 17, 1, 11, 1);
    fill(3, 16, 0, 2, 2); // the pool
    fill(2, 3, 3, 12, 2); // west channel
    fill(16, 17, 3, 12, 2); // east channel
    fill(8, 11, 11, 12, 1); // the way in, south
    return g;
}

const SECTION = ['wall', 'floor', 'secondary'];

export function makeMagma({ at, roar, out, end, look = {} }) {
    const LK = { ...MAGMA_LOOK, ...look };
    return (M) => {
        let S;
        return {
            id: LK.id,
            pre: LK.fadeIn,
            fadeIn: LK.fadeIn,
            at,
            dur: end - at,
            // the insert dissolves into the town once the heat wash peaks
            fadeOut: end - out - 0.3,
            preload: [LK.boss, 'Chikorita', 'Totodile'].flatMap(n => Object.values(M.sprites[n]?.anims ?? {}).map(a => a.url)),
            async build(root) {
                S = {};
                root.style.background = '#06040C';
                const atlasUrl = `/cache/cdn/tilesets/${LK.tileset}/dungeon-atlas.png`;
                const [atlas, json] = await Promise.all([image(atlasUrl), fetch(`/cache/cdn/tilesets/${LK.tileset}/dungeon-atlas.json`).then(r => r.json())]);
                const frames = json.frames;
                const rect = name => {
                    const f = frames[name]?.frame;
                    return f ? [f.x, f.y] : null;
                };
                // animations: `${variant}_${section}_${index}` → { rects, ticks }
                const anims = new Map();
                for (const name of Object.keys(frames)) {
                    const m = /^tileset_([a-zA-Z0-9]+)_frame\d+_(\d+)\.(\d+)_(\w+?)_(\d+)$/.exec(name);
                    if (!m) continue;
                    const key = `${m[1]}_${m[4]}_${m[5]}`;
                    const a = anims.get(key) ?? { seq: [], ticks: Number(m[3]) };
                    a.seq.push([Number(m[2]), rect(name)]);
                    anims.set(key, a);
                }
                for (const a of anims.values()) a.seq.sort((p, q) => p[0] - q[0]);

                const g = chamber();
                const typeAt = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS ? 0 : g[y][x]);
                const cells = [];
                for (let y = 0; y < ROWS; y++)
                    for (let x = 0; x < COLS; x++) {
                        const t = typeAt(x, y);
                        let m = 0;
                        const same = (dx, dy) => typeAt(x + dx, y + dy) === t;
                        if (same(0, 1)) m |= NB.S;
                        if (same(1, 1)) m |= NB.SE;
                        if (same(1, 0)) m |= NB.E;
                        if (same(1, -1)) m |= NB.NE;
                        if (same(0, -1)) m |= NB.N;
                        if (same(-1, -1)) m |= NB.NW;
                        if (same(-1, 0)) m |= NB.W;
                        if (same(-1, 1)) m |= NB.SW;
                        const i = tileIndex(m);
                        const sec = SECTION[t];
                        cells.push({ x, y, t, base: rect(`tileset_0_${sec}_${i}`) ?? rect(`tileset_0_${sec}_7`), anim: anims.get(`0_${sec}_${i}`) ?? null, under: t === 2 ? rect('tileset_0_floor_7') : null });
                    }
                S.cells = cells;
                S.atlas = atlas;
                // native-size floor, redrawn each frame (only animated cells change)
                S.nat = document.createElement('canvas');
                S.nat.width = COLS * T;
                S.nat.height = ROWS * T;
                S.nctx = S.nat.getContext('2d');
                S.nctx.imageSmoothingEnabled = false;
                for (const c of cells) {
                    if (c.under) S.nctx.drawImage(atlas, c.under[0], c.under[1], T, T, c.x * T, c.y * T, T, T);
                    if (c.base) S.nctx.drawImage(atlas, c.base[0], c.base[1], T, T, c.x * T, c.y * T, T, T);
                }
                S.static = document.createElement('canvas');
                S.static.width = S.nat.width;
                S.static.height = S.nat.height;
                S.static.getContext('2d').drawImage(S.nat, 0, 0);
                S.animCells = cells.filter(c => c.anim);

                const screen = (cls = '', style = {}) => {
                    const c = el('canvas', `layer ${cls}`, root, style);
                    c.width = W;
                    c.height = H;
                    return c;
                };
                S.floor = screen();
                S.fctx = S.floor.getContext('2d');
                S.fctx.imageSmoothingEnabled = false;
                // shade (multiply) and heat (add)
                S.shade = screen('', { mixBlendMode: 'multiply' });
                S.sctx = S.shade.getContext('2d');
                S.heat = screen('', { mixBlendMode: 'plus-lighter' });
                S.hctx = S.heat.getContext('2d');

                // sprites
                S.sprites = el('div', 'layer', root);
                S.groudon = new Sprite(S.sprites, M.sprites[LK.boss], { scale: K, crisp: K });
                S.chiko = new Sprite(S.sprites, M.sprites.Chikorita, { scale: K, crisp: K });
                S.toto = new Sprite(S.sprites, M.sprites.Totodile, { scale: K, crisp: K });
                await Promise.all([S.groudon.ready(), S.chiko.ready(), S.toto.ready()]);
                S.embers = screen('', { mixBlendMode: 'plus-lighter' });
                S.ectx = S.embers.getContext('2d');
                const r = rng(808);
                S.emberSeeds = Array.from({ length: 70 }, () => ({ x: r(), y0: r(), v: 40 + r() * 90, ph: r() * 6, s: 2 + Math.round(r() * 2) }));

                S.caption = el('div', 'display abs', root, { left: '0', top: '992px', width: `${W}px`, textAlign: 'center', fontSize: '40px', fontWeight: '600', letterSpacing: '0.42em', color: '#FFE6C2', textShadow: '0 2px 12px rgba(20,8,4,0.9)', opacity: '0' });
                // no caption: the owner cut "MAGMA CAVERN" (2026-10-03)
                S.caption.style.display = 'none';
                S.wash = el('div', 'layer', root, { background: LK.wash, opacity: '0' });
                S.black = el('div', 'layer', root, { background: '#06040C', opacity: '1' });
            },
            update(lt) {
                const t = at + lt;
                // ---- camera: a slow drift down the chamber, translate only, whole pixels
                const span = ROWS * T * K - H;
                const oy = -Math.round(span * ease.inOutSine(clamp((t - at) / (end - at))) * 0.85);

                // ---- lava frames at the game's own rate
                const n = S.nctx;
                for (const c of S.animCells) {
                    const { seq, ticks } = c.anim;
                    const k = Math.floor((t * 60) / ticks) % seq.length;
                    const r = seq[k][1];
                    if (!r) continue;
                    n.drawImage(S.static, c.x * T, c.y * T, T, T, c.x * T, c.y * T, T, T);
                    n.drawImage(S.atlas, r[0], r[1], T, T, c.x * T, c.y * T, T, T);
                }
                const f = S.fctx;
                f.setTransform(1, 0, 0, 1, 0, 0);
                f.clearRect(0, 0, W, H);
                f.imageSmoothingEnabled = false;
                f.drawImage(S.nat, 0, oy, COLS * T * K, ROWS * T * K);

                // ---- the roar: the pool flares ×1.5 and settles
                const u = t - roar;
                const surge = u < 0 ? 0 : u < 0.35 ? ease.outCubic(u / 0.35) : 1 - ease.inOutSine(clamp((u - 0.35) / 1.1));
                const lavaIn = ease.inOutSine(clamp((t - at) / (roar - at + 0.25)));

                // shade: dark rock, light pooled round the lava (multiply)
                const sg = S.sctx;
                sg.setTransform(1, 0, 0, 1, 0, 0);
                sg.globalCompositeOperation = 'source-over';
                sg.fillStyle = `rgb(${LK.shade[0].map((v, i) => Math.round(lerp(v, LK.shade[1][i], surge))).join(',')})`;
                sg.fillRect(0, 0, W, H);
                sg.globalCompositeOperation = 'lighter';
                const pool = (x, y, rx, ry, a) => {
                    const gr = sg.createRadialGradient(x, y, 0, x, y, rx);
                    gr.addColorStop(0, `rgba(${LK.pool[0]},${a})`);
                    gr.addColorStop(0.5, `rgba(${LK.pool[1]},${a * 0.55})`);
                    gr.addColorStop(1, `rgba(${LK.pool[2]},0)`);
                    sg.save();
                    sg.translate(x, y);
                    sg.scale(1, ry / rx);
                    sg.translate(-x, -y);
                    sg.fillStyle = gr;
                    sg.fillRect(x - rx, y - rx, rx * 2, rx * 2);
                    sg.restore();
                };
                const L = (0.7 + 0.3 * lavaIn) * (1 + 0.35 * surge);
                pool(W / 2, 1.5 * T * K + oy, 1100, 420, 0.85 * L);
                for (const cx of [3 * T * K, 17 * T * K]) for (let ry = 4; ry <= 12; ry += 2.5) pool(cx, ry * T * K + oy, 380, 300, 0.55 * L * (0.9 + 0.1 * noise(ry + t * 1.3, cx)));
                pool(W / 2, 8.5 * T * K + oy, 760, 420, 0.42 * L);
                pool(W / 2, 5.0 * T * K + oy, 620, 300, 0.3 * L);

                // heat: warm additive glow over the lava, flickering slowly
                const h = S.hctx;
                h.setTransform(1, 0, 0, 1, 0, 0);
                h.clearRect(0, 0, W, H);
                h.globalCompositeOperation = 'lighter';
                const glow = (x, y, r, a) => {
                    const gr = h.createRadialGradient(x, y, 0, x, y, r);
                    gr.addColorStop(0, `rgba(${LK.glow[0]},${a})`);
                    gr.addColorStop(1, `rgba(${LK.glow[1]},0)`);
                    h.fillStyle = gr;
                    h.fillRect(x - r, y - r, r * 2, r * 2);
                };
                const fl = 0.85 + 0.15 * noise(t * 2.2, 3);
                glow(W / 2, 1.2 * T * K + oy, 900, 0.22 * L * fl);
                for (const cx of [3 * T * K, 17 * T * K]) glow(cx, 8 * T * K + oy, 420, 0.14 * L * fl);

                // ---- Groudon: lit by his pool from behind, a hot rim; roars on the downbeat
                const gx = W / 2;
                const gy = 4.6 * T * K + oy;
                const rim = 0.9 - 0.4 * surge;
                const filter = `brightness(${(0.62 + 0.38 * surge).toFixed(3)}) drop-shadow(0 -4px 10px rgba(${LK.rim[0]},${(0.75 * rim).toFixed(3)})) drop-shadow(0 0 18px rgba(${LK.rim[1]},${(0.55 * rim).toFixed(3)}))`;
                if (u >= 0 && u < 1.9) S.groudon.set(LK.bossAnim, DIR.S, u / 2.2, gx, gy, { filter, once: true });
                else S.groudon.set('Idle', DIR.S, u < 0 ? t : u - 1.9, gx, gy, { filter });

                // ---- the two from the town: in from the south, jump back on the roar
                const walkIn = ease.outSine(clamp((t - at) / 0.9));
                const py = lerp(12.6, 9.3, walkIn) * T * K + oy;
                const startle = u >= 0.05 && u < 0.55;
                const back = u > 0.05 ? ease.outCubic(clamp((u - 0.05) / 0.4)) * 18 : 0;
                const warm = LK.walkers;
                const cf = startle ? 'Hop' : t < at + 0.9 ? 'Walk' : 'Idle';
                const ct = startle ? u - 0.05 : t;
                S.chiko.set(cf, DIR.N, ct, gx - 70, py + back, { filter: warm, once: startle });
                S.toto.set(cf, DIR.N, ct + 0.13, gx + 70, py + back + 6, { filter: warm, once: startle });

                // ---- embers: rising, swaying, pure functions of t
                const e = S.ectx;
                e.setTransform(1, 0, 0, 1, 0, 0);
                e.clearRect(0, 0, W, H);
                for (const s of S.emberSeeds) {
                    const yy = ((s.y0 * H - (t - at) * s.v * (1 + 0.8 * surge)) % H + H) % H;
                    const xx = s.x * W + Math.sin(t * 1.4 + s.ph) * 14;
                    const a = 0.5 + 0.5 * Math.sin(t * 5 + s.ph);
                    e.fillStyle = `rgba(${LK.ember[0]},${Math.round(LK.ember[1] + LK.ember[2] * a)},${LK.ember[3]},${(0.35 + 0.5 * a) * lavaIn})`;
                    e.fillRect(Math.round(xx / K) * K, Math.round(yy / K) * K, s.s * 2, s.s * 2);
                }

                // ---- caption, the black it opens out of, the heat wash it leaves in
                S.caption.style.opacity = String(ease.inOutSine(clamp((t - roar - 0.35) / 0.4)) * (1 - ease.inOutSine(clamp((t - out + 0.5) / 0.4))));
                S.black.style.opacity = String(LK.fromBlack ? 1 - ease.outQuart(clamp((t - roar + 0.15) / 0.5)) * 0.9 - 0.1 * clamp((t - at) / 0.1) : 0);
                const w = ease.inOutSine(clamp((t - out) / 0.3)) * (1 - ease.inOutSine(clamp((t - out - 0.3) / (end - out - 0.3))));
                S.wash.style.opacity = String(0.85 * w);
            },
        };
    };
}
