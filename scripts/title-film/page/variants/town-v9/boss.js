/**
 * A legendary in its own boss room, with weather (`v-town-v9`, owner
 * 2026-11-23): title-capture's clip of the game's arena, framed INSIDE the
 * drawn room so none of the tile fill around it shows, a soft dark edge in
 * the room's own color, and the storm the old drawn scenes had, drawn over
 * the room and BEHIND the Pokémon (the clip's cast cut out again on top,
 * `cast-matte.mjs`): lightning down the sky behind Rayquaza, Groudon's roar (shake,
 * heat glow, embers, the lava brightening), Kyogre's rain and surge rings.
 *
 * `from`/`to` are [cx, cy, zoom] on the capture, as in `town-v7/shot.js`.
 * `boss` is the guardian's place on the capture [x, y] (0..1) and `hit` the
 * film second its moment lands on (a long note).
 */

import { Clip, clamp, el, lerp, rng } from '../../engine.js';
import { Panel, W, H } from '../../kit.js';

const TAU = Math.PI * 2;

/** Jagged bolt from the top of the frame to (x, y). */
function boltPath(r, x, y, top = -30) {
    const n = 9;
    const pts = [[x + (r() - 0.5) * 420, top]];
    for (let i = 1; i < n; i++) {
        const k = i / n;
        pts.push([lerp(pts[0][0], x, k) + (r() - 0.5) * 150 * (1 - k * 0.5), lerp(top, y, k)]);
    }
    pts.push([x, y]);
    return pts;
}

function stroke(g, pts, w, col) {
    g.lineWidth = w;
    g.strokeStyle = col;
    g.lineJoin = 'miter';
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
}

const LOOKS = {
    storm: { edge: '8,16,44', tint: 'rgba(20,40,110,0.22)' },
    magma: { edge: '40,8,0', tint: 'rgba(255,90,0,0.10)' },
    sea: { edge: '4,10,60', tint: 'rgba(20,60,160,0.16)' },
};

export function bossShot({ id, at, end, clip, clipIn = 0, rate = 1, from, to = from, fadeIn = 0.16, fx, boss, hit }) {
    return M => {
        let S;
        const look = LOOKS[fx];
        return {
            id,
            at,
            dur: end - at,
            pre: fadeIn,
            fadeIn,
            async build(root, film) {
                S = { st: el('div', 'layer', root, { background: '#06040C', overflow: 'hidden' }) };
                S.p = new Panel(S.st, film, M, clip, { w: W, h: H });
                Object.assign(S.p.root.style, { left: '0', top: '0', position: 'absolute' });
                S.tint = el('div', 'layer', S.st, { background: look.tint, mixBlendMode: 'multiply' });
                // Sky Tower's room stops at a band of cloud tiles: storm cloud over it, behind Rayquaza.
                if (fx === 'storm') {
                    el('div', 'layer', S.st, {
                        background: `linear-gradient(180deg, rgba(${look.edge},0.96) 0%, rgba(${look.edge},0.9) 9%, rgba(${look.edge},0) 22%)`,
                    });
                }
                S.fx = el('canvas', 'layer', S.st, { mixBlendMode: 'plus-lighter' });
                S.fx.width = W;
                S.fx.height = H;
                S.g = S.fx.getContext('2d');
                // The Pokémon again, over the weather (owner's standing rule: particles go BEHIND the Pokémon they
                // belong to): `cast-matte.mjs`'s cut-outs of this clip, frame for frame, under the room's own tint.
                const info = M.clips[clip];
                if (info?.cast) {
                    S.castBox = el('div', 'layer', S.st, { width: `${W}px`, height: `${H}px` });
                    S.cast = new Clip(S.castBox, film, { ...info, dir: `${info.dir}-cast`, ext: 'png', w: 1920, h: 1080 });
                    Object.assign(S.cast.canvas.style, { width: '100%', height: '100%', display: 'block' });
                    S.cast.canvas.classList.add('smooth');
                    S.cast.onframe = img => {
                        const c = S.cast.ctx;
                        c.globalCompositeOperation = 'multiply';
                        c.fillStyle = look.tint;
                        c.fillRect(0, 0, 1920, 1080);
                        c.globalCompositeOperation = 'destination-in';
                        c.drawImage(img, 0, 0, 1920, 1080);
                        c.globalCompositeOperation = 'source-over';
                    };
                }
                // The soft edge: the room's own dark, never a tile.
                S.edge = el('div', 'layer', S.st, {
                    background: `radial-gradient(ellipse 62% 66% at 50% 50%, rgba(${look.edge},0) 62%, rgba(${look.edge},0.55) 88%, rgba(${look.edge},0.9) 100%)`,
                });
                S.flash = el('div', 'layer', S.st, { background: '#EAF4FF', opacity: '0' });
                const r = rng(id.length * 977 + 13);
                S.bolts = [0, 1, 2].map(() => r);
                S.seedBolts = [boltSeed(r), boltSeed(r), boltSeed(r)];
                S.motes = Array.from({ length: 70 }, () => ({ x: r(), y: r(), v: 0.25 + r() * 0.6, s: 3 + r() * 7, p: r() * TAU, w: 0.02 + r() * 0.05 }));
                S.rain = Array.from({ length: 150 }, () => ({ x: r() * 1.3, y: r(), v: 1.6 + r() * 1.2, l: 40 + r() * 70 }));
            },
            update(lt) {
                const run = lt + fadeIn;
                const t = at + lt;
                const u = t - hit; // seconds since the moment
                const k = clamp(run / (end - at + fadeIn));
                const cx = lerp(from[0], to[0], k);
                const cy = lerp(from[1], to[1], k);
                // the moment pushes the camera in a touch, and shakes it
                const punch = u < 0 ? 0 : Math.exp(-u * 5);
                const z = lerp(from[2], to[2], k) * (1 + 0.035 * punch);
                const amp = fx === 'magma' ? 16 : fx === 'sea' ? 7 : 9;
                const sx = u < 0 ? 0 : Math.sin(u * 61) * amp * Math.exp(-u * 4.5);
                const sy = u < 0 ? 0 : Math.cos(u * 47) * amp * 0.7 * Math.exp(-u * 4.5);
                const px = W / 2 - (cx - 0.5) * W * z + sx;
                const py = H / 2 - (cy - 0.5) * H * z + sy;
                S.p.update({ x: px, y: py, s: z, ct: clipIn + Math.max(0, run) * rate });
                if (S.cast) {
                    S.castBox.style.transform = S.p.root.style.transform;
                    S.castBox.style.transformOrigin = '50% 50%';
                    S.cast.at(clipIn + Math.max(0, run) * rate);
                }
                // the guardian on screen
                const bx = W / 2 + (boss[0] - cx) * W * z + sx;
                const by = H / 2 + (boss[1] - cy) * H * z + sy;
                const g = S.g;
                g.setTransform(1, 0, 0, 1, 0, 0);
                g.clearRect(0, 0, W, H);
                let flash = 0;
                if (fx === 'storm') {
                    // wind streaks across the sky all through
                    g.strokeStyle = 'rgba(210,232,255,0.20)';
                    g.lineWidth = 3;
                    for (const s of S.rain.slice(0, 46)) {
                        const x = ((s.x * W * 1.3 - lt * s.v * 1500) % (W * 1.3) + W * 1.3) % (W * 1.3) - 100;
                        const y = ((s.y * H + lt * s.v * 420) % H + H) % H;
                        g.beginPath();
                        g.moveTo(x, y);
                        g.lineTo(x + s.l * 2.4, y - s.l * 0.7);
                        g.stroke();
                    }
                    // three bolts down the sky behind him: the main one on the note
                    const strikes = [[0, -230, 30], [0.16, 250, -10], [0.34, -60, -70]];
                    strikes.forEach(([d, dx, dy], i) => {
                        const su = u - d;
                        if (su < 0 || su > 0.3) return;
                        const a = 1 - su / 0.3;
                        const pts = boltPath(rng(S.seedBolts[i]), bx + dx, by + dy + 150);
                        stroke(g, pts, 26, `rgba(110,180,255,${0.4 * a})`);
                        stroke(g, pts, 9, `rgba(238,248,255,${a})`);
                        flash = Math.max(flash, (i ? 0.25 : 0.6) * Math.exp(-su * 13));
                    });
                } else if (fx === 'magma') {
                    // the lava breathing in the walls, brighter on the roar
                    const breathe = 0.16 + 0.08 * Math.sin(t * 5.2) + 0.5 * punch;
                    const wall = g.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, W * 0.62);
                    wall.addColorStop(0, 'rgba(255,120,20,0)');
                    wall.addColorStop(1, `rgba(255,96,10,${breathe.toFixed(3)})`);
                    g.fillStyle = wall;
                    g.fillRect(0, 0, W, H);
                    // the roar: rings of heat off him
                    if (u >= 0) {
                        for (const d of [0, 0.12, 0.24]) {
                            const ru = u - d;
                            if (ru < 0 || ru > 0.7) continue;
                            const a = (1 - ru / 0.7) * 0.55;
                            g.strokeStyle = `rgba(255,190,90,${a.toFixed(3)})`;
                            g.lineWidth = 22 * (1 - ru / 0.7) + 4;
                            g.beginPath();
                            g.ellipse(bx, by + 20, 90 + ru * 1500, 60 + ru * 1050, 0, 0, TAU);
                            g.stroke();
                        }
                        const hot = g.createRadialGradient(bx, by, 0, bx, by, 420);
                        hot.addColorStop(0, `rgba(255,170,60,${(0.55 * punch).toFixed(3)})`);
                        hot.addColorStop(1, 'rgba(255,120,20,0)');
                        g.fillStyle = hot;
                        g.fillRect(bx - 420, by - 420, 840, 840);
                    }
                    // embers rising, faster after the roar
                    for (const m of S.motes) {
                        const sp = m.v * (1 + 2.2 * punch);
                        const y = ((m.y - lt * sp * 0.55) % 1 + 1) % 1;
                        const x = m.x + Math.sin(lt * 3 + m.p) * m.w;
                        const a = Math.sin(y * Math.PI) * 0.8;
                        g.fillStyle = `rgba(255,${150 + Math.round(80 * m.v)},60,${a.toFixed(3)})`;
                        g.fillRect(Math.round(x * W), Math.round(y * H), m.s, m.s);
                    }
                    flash = 0.18 * punch;
                } else {
                    // rain slanting down all through
                    g.strokeStyle = 'rgba(190,225,255,0.34)';
                    g.lineWidth = 3;
                    for (const s of S.rain) {
                        const y = ((s.y * H + lt * s.v * 1500) % (H + 200) + H + 200) % (H + 200) - 100;
                        const x = ((s.x * W - lt * s.v * 420) % (W * 1.3) + W * 1.3) % (W * 1.3) - 100;
                        g.beginPath();
                        g.moveTo(x, y);
                        g.lineTo(x - s.l * 0.28, y + s.l);
                        g.stroke();
                    }
                    // the surge: rings across the floor from him, and the water lit
                    if (u >= 0) {
                        for (const d of [0, 0.14, 0.28, 0.42]) {
                            const ru = u - d;
                            if (ru < 0 || ru > 0.9) continue;
                            const a = (1 - ru / 0.9) * 0.6;
                            g.strokeStyle = `rgba(150,220,255,${a.toFixed(3)})`;
                            g.lineWidth = 16 * (1 - ru / 0.9) + 3;
                            g.beginPath();
                            g.ellipse(bx, by + 40, 70 + ru * 1300, 44 + ru * 820, 0, 0, TAU);
                            g.stroke();
                        }
                        const lit = g.createRadialGradient(bx, by, 0, bx, by, 520);
                        lit.addColorStop(0, `rgba(120,200,255,${(0.5 * punch).toFixed(3)})`);
                        lit.addColorStop(1, 'rgba(60,140,255,0)');
                        g.fillStyle = lit;
                        g.fillRect(bx - 520, by - 520, 1040, 1040);
                    }
                    flash = 0.3 * punch * (u < 0.12 ? 1 : 0.4);
                }
                S.flash.style.opacity = String(clamp(flash).toFixed(3));
            },
        };
    };
}

function boltSeed(r) {
    return 1 + Math.floor(r() * 1e6);
}
