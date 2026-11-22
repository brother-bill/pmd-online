/**
 * The final intro's middle (owner review 2026-10-02, on v-town-r3-full):
 *
 *   hundred()   "100+ DUNGEONS": the numerals filled with real dungeon rooms
 *               (variant-editorial's idea; "100+" so it stays true as
 *               dungeons are added). The 1 opens out into Tiny Woods.
 *   bidoof()    that same room: dungeon #1's boss, his line in the game's own
 *               dialogue box — "You have come here to destroy me!"
 *   rayquaza()  a whip up into the sky: Sky Tower's summit, clouds tearing
 *               past, a lightning strike on the beat.
 *   (Groudon is magma.js.)
 *   features()  the seven things to do, one per beat, on a carousel that
 *               only ever slides (no flips): Party Up, Fish, Dance, Build,
 *               Cook, Spar, Trade; the last slot is a window onto the town,
 *               which grows to fill the frame as evening falls.
 *
 * Pixel art is drawn at integer scale (×3), pre-upscaled nearest. Every
 * update is a pure function of film time.
 */

import { DIR, Sprite, clamp, ease, el, image, lerp, noise, rng } from '../../engine.js';
import { Panel, W, H, renderFloor } from '../../kit.js';
import { cardArt } from '../../art.js';

const INK = '#1a1733';
const PAPER = '#f6eedb';
const K = 3;

const grid = (cols, rows, v = 1) => Array.from({ length: rows }, () => Array(cols).fill(v));
const fill = (g, c0, c1, r0, r1, v) => {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (g[r]?.[c] !== undefined) g[r][c] = v;
};
async function crispFloor(M, tileset, g, k = K) {
    const src = await renderFloor(M, tileset, { grid: g });
    const c = document.createElement('canvas');
    c.width = src.width * k;
    c.height = src.height * k;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(src, 0, 0, c.width, c.height);
    return c;
}
/** Wrap the scene's content: the engine owns the root's transform and opacity. */
const stage = root => el('div', 'abs', root, { width: `${W}px`, height: `${H}px` });

// ================================================================ 100+

/** Tiny Woods, the boss room: big enough to fill the frame at ×3 once the 1 opens. */
function tinyWoodsRoom() {
    const g = grid(28, 16, 1);
    fill(g, 0, 27, 0, 1, 0);
    fill(g, 0, 1, 0, 15, 0);
    fill(g, 26, 27, 0, 15, 0);
    fill(g, 0, 27, 15, 15, 0);
    fill(g, 2, 4, 2, 3, 0);
    fill(g, 23, 25, 2, 3, 0);
    fill(g, 4, 6, 11, 13, 2); // a pond, lower left
    fill(g, 21, 23, 4, 5, 2);
    return g;
}
const ROOM_SMALL = {
    FrostyForest: ['1111111111', '1101111111', '1101111111', '1101112221', '1111112221', '1111111111', '1110011111', '1110011111', '1111111111', '1111111111'],
    MagmaCavern2: ['1111111111', '1222111111', '1222111111', '1111111001', '1111111001', '1111111111', '1110022211', '1110022211', '1111111111', '1111111111'],
    SkyTower: ['1111111111', '1111111111', '1100111111', '1100111111', '1111111111', '1111112211', '1111112211', '1111111111', '1111110011', '1111111111'],
};
/** Where the Tiny Woods room sits on screen — shared by the 1's fill and the Bidoof shot, so the cut between them is the same picture. */
const TW_AT = { x: -48, y: -36 };
/** The Bidoof clip starts here (clip seconds) and plays this much faster, so the line is typed out in the shot. */
const BOSS_IN = 0.1;
const BOSS_RATE = 1.45;
const BOSS_FRAME0 = Math.floor(BOSS_IN * 30) + 1;

export function hundred({ at, glyphsAt, zoomAt, end }) {
    return M => {
        let S;
        return {
            id: 'hundred',
            at,
            dur: end - at,
            fadeIn: 0.5,
            async build(root) {
                S = { st: stage(root) };
                S.st.style.background = INK;
                S.c = el('canvas', 'layer', S.st);
                S.c.width = W;
                S.c.height = H;
                S.g = S.c.getContext('2d');
                // The 1 is filled with the first frame of the real Tiny Woods
                // boss scene (title-capture `bosses`, boss-tiny-woods), held
                // screen-fixed: when the 1 has opened, the frame IS the shot.
                const bc = M.clips['boss-tiny-woods'];
                S.tw = bc ? await image(`${bc.dir}/${String(BOSS_FRAME0).padStart(5, '0')}.jpg`) : await crispFloor(M, 'TinyWoods', tinyWoodsRoom());
                S.small = [];
                for (const [ts, rows] of Object.entries(ROOM_SMALL)) S.small.push(await crispFloor(M, ts, rows.map(r => [...r].map(Number))));
                const g = S.g;
                g.font = '800 600px Display';
                g.fontStretch = 'condensed';
                S.glyphs = [];
                const chars = ['1', '0', '0', '+'];
                const ws = chars.map(ch => g.measureText(ch).width);
                const gap = 18;
                let x = W / 2 - (ws.reduce((a, b) => a + b, 0) + gap * 3) / 2;
                for (const [i, ch] of chars.entries()) {
                    const m = g.measureText(ch);
                    S.glyphs.push({ ch, x, w: ws[i], top: 700 - m.actualBoundingBoxAscent });
                    x += ws[i] + gap;
                }
                // the 1 opens about a point inside its stem
                const one = S.glyphs[0];
                S.anchor = [one.x + one.w * 0.56, 520];
                S.pats = [S.tw, ...S.small].map(c => g.createPattern(c, 'repeat'));
            },
            update(lt) {
                const t = at + lt;
                const g = S.g;
                g.setTransform(1, 0, 0, 1, 0, 0);
                g.clearRect(0, 0, W, H);
                g.font = '800 600px Display';
                g.fontStretch = 'condensed';
                const zt = clamp((t - zoomAt) / 0.5);
                const z = Math.exp(Math.log(46) * ease.inQuart(zt));
                const others = 1 - ease.inOutSine(clamp((t - zoomAt) / 0.22));
                for (const [i, gl] of S.glyphs.entries()) {
                    const p = ease.outCubic(clamp((t - (glyphsAt + i * 0.12)) / 0.8));
                    const a = p * (i === 0 ? 1 : others);
                    if (a <= 0) continue;
                    const lift = Math.round((1 - p) * 28);
                    g.save();
                    g.globalAlpha = a;
                    const A = new DOMMatrix();
                    if (i === 0 && z > 1) A.translateSelf(S.anchor[0], S.anchor[1]).scaleSelf(z, z).translateSelf(-S.anchor[0], -S.anchor[1]);
                    A.translateSelf(0, lift);
                    g.setTransform(A);
                    if (z < 2) {
                        g.lineJoin = 'round';
                        g.lineWidth = 12;
                        g.strokeStyle = PAPER;
                        g.globalAlpha = a * (1 - clamp((z - 1) / 1));
                        g.strokeText(gl.ch, gl.x, 700);
                        g.globalAlpha = a;
                    }
                    // rooms drift behind the numerals; the 1's room is the
                    // Tiny Woods floor, held screen-fixed while the 1 opens
                    const drift = (Math.min(t, zoomAt) - (glyphsAt + 0.8)) * 10 * (i % 2 ? 1 : -1);
                    const screenAt = i === 0 ? new DOMMatrix([1, 0, 0, 1, 0, 0]) : new DOMMatrix([1, 0, 0, 1, gl.x + gl.w / 2 - 360, 330 + drift]);
                    const pat = S.pats[i];
                    pat.setTransform(A.inverse().multiply(screenAt));
                    g.fillStyle = pat;
                    g.fillText(gl.ch, gl.x, 700);
                    g.restore();
                }
                // DUNGEONS, tracked, under the numerals
                const la = ease.outCubic(clamp((t - (glyphsAt + 0.49)) / 0.6)) * others;
                if (la > 0) {
                    g.setTransform(1, 0, 0, 1, 0, 0);
                    g.font = '300 56px Display';
                    g.fontStretch = 'normal';
                    g.letterSpacing = `${56 * 0.36}px`;
                    const w = g.measureText('DUNGEONS').width;
                    g.globalAlpha = la;
                    g.fillStyle = PAPER;
                    g.fillText('DUNGEONS', Math.round(W / 2 - w / 2 + 10), 812 + Math.round((1 - la) * 10));
                    g.letterSpacing = '0px';
                    g.globalAlpha = 1;
                }
            },
        };
    };
}

// ================================================================ Bidoof

export function bidoof({ at, end, whip }) {
    return M => {
        let S;
        return {
            id: 'bidoof',
            at,
            dur: end - at,
            async build(root, film) {
                S = { st: stage(root) };
                // The game's own boss scene: Tiny Woods' arena, Bidoof's angry
                // portrait and the story box exactly as they are in play
                // (owner 2026-10-03: the composed room and box did not match).
                S.p = new Panel(S.st, film, M, 'boss-tiny-woods', { w: W, h: H });
                Object.assign(S.p.root.style, { left: '0', top: '0', position: 'absolute' });
            },
            update(lt) {
                const t = at + lt;
                S.p.update({ x: W / 2, y: H / 2, ct: BOSS_IN + lt * BOSS_RATE });
                // the whip up into the sky
                const u = ease.inCubic(clamp((t - whip) / (end - whip)));
                S.st.style.transform = `translate(0px, ${Math.round(u * H)}px)`;
                S.st.style.filter = u > 0.01 ? `blur(${(u * 18).toFixed(1)}px)` : '';
            },
        };
    };
}

// ================================================================ Rayquaza

export function rayquaza({ at, end, strike, dark = null }) {
    return M => {
        let S;
        return {
            id: 'rayquaza',
            at,
            dur: end - at,
            preload: Object.values(M.sprites.Rayquaza?.anims ?? {}).map(a => a.url),
            async build(root) {
                S = { st: stage(root) };
                // Above the clouds at Sky Tower's summit: a storm sky, no floor
                // (the tower's pale tiles read as a white sheet at this size).
                S.st.style.background = 'radial-gradient(ellipse 1400px 900px at 50% 40%, #2c5a8a 0%, #17305a 45%, #0a1430 100%)';
                S.sky = el('canvas', 'layer', S.st);
                S.sky.width = W;
                S.sky.height = H;
                S.sg = S.sky.getContext('2d');
                // The bolt is drawn BEHIND him (owner 2026-11-22: "the lightning
                // strike ... appears infront of the sprite instead of behind"):
                // it comes down the sky past him, and he is lit by it.
                S.fx = el('canvas', 'layer', S.st, { mixBlendMode: 'plus-lighter' });
                S.fx.width = W;
                S.fx.height = H;
                S.fg = S.fx.getContext('2d');
                S.ray = new Sprite(S.st, M.sprites.Rayquaza, { scale: 4, crisp: 4 });
                await S.ray.ready();
                S.flash = el('div', 'layer', S.st, { background: '#E8F4FF', opacity: '0' });
                // `dark`: the shot goes down to black from then to its end, so
                // a next shot that opens out of black (Groudon's) is one move.
                S.black = el('div', 'layer', S.st, { background: '#06040C', opacity: '0' });
                const r = rng(4096);
                S.clouds = Array.from({ length: 18 }, () => ({ x: r() * W, y: r() * H, rx: 220 + r() * 320, ry: 70 + r() * 90, v: 1700 + r() * 900, a: 0.12 + r() * 0.2 }));
                S.streaks = Array.from({ length: 40 }, () => ({ x: r() * W * 1.4, y: r() * H, l: 120 + r() * 240, v: 2600 + r() * 1400 }));
                const br = rng(77);
                S.bolt = [[W / 2 - 120, -20]];
                for (let i = 1; i <= 9; i++) S.bolt.push([W / 2 - 120 + (br() - 0.5) * 120 + i * 14, i * 46]);
            },
            update(lt) {
                const t = at + lt;
                // in from above: the other half of Bidoof's whip
                const enter = 1 - ease.outCubic(clamp(lt / 0.24));
                S.st.style.transform = `translate(0px, ${Math.round(-enter * H)}px)`;
                S.st.style.filter = enter > 0.02 ? `blur(${(enter * 18).toFixed(1)}px)` : '';
                // clouds and wind tearing past (down-left), soft white
                const g = S.sg;
                g.setTransform(1, 0, 0, 1, 0, 0);
                g.clearRect(0, 0, W, H);
                for (const c of S.clouds) {
                    const x = ((c.x - lt * c.v * 0.55) % (W + 1000) + W + 1000) % (W + 1000) - 500;
                    const y = ((c.y + lt * c.v * 0.3) % (H + 400) + H + 400) % (H + 400) - 200;
                    const gr = g.createRadialGradient(x, y, 0, x, y, c.rx);
                    gr.addColorStop(0, `rgba(235,244,255,${c.a})`);
                    gr.addColorStop(1, 'rgba(235,244,255,0)');
                    g.save();
                    g.translate(x, y);
                    g.scale(1, c.ry / c.rx);
                    g.translate(-x, -y);
                    g.fillStyle = gr;
                    g.fillRect(x - c.rx, y - c.rx, c.rx * 2, c.rx * 2);
                    g.restore();
                }
                g.strokeStyle = 'rgba(230,242,255,0.5)';
                g.lineWidth = 3;
                for (const s of S.streaks) {
                    const x = ((s.x - lt * s.v) % (W * 1.4) + W * 1.4) % (W * 1.4);
                    const y = (s.y + lt * s.v * 0.35) % H;
                    g.beginPath();
                    g.moveTo(x, y);
                    g.lineTo(x + s.l, y - s.l * 0.35);
                    g.stroke();
                }
                // Rayquaza: rears on the strike, lit by it
                const su = t - strike;
                const lit = su < 0 ? 0 : Math.exp(-su * 6);
                const filter = `brightness(${(0.85 + 0.6 * lit).toFixed(3)}) drop-shadow(0 0 ${Math.round(8 + 20 * lit)}px rgba(200,240,255,${(0.35 + 0.5 * lit).toFixed(3)}))`;
                // he dives in from the top, then rears on the strike
                const ry = lerp(380, 640, ease.outCubic(clamp(lt / 0.45)));
                if (su >= 0) S.ray.set('Shoot', DIR.S, su / 1.4, W / 2, ry, { once: true, filter });
                else S.ray.set('Walk', DIR.S, lt, W / 2, ry, { filter });
                // the strike: a flash and one jagged bolt down past him
                S.flash.style.opacity = String(su < 0 ? 0 : 0.55 * Math.exp(-su * 14));
                S.black.style.opacity = String(dark == null ? 0 : ease.inOutSine(clamp((t - dark) / Math.max(0.01, end - dark))));
                const f = S.fg;
                f.setTransform(1, 0, 0, 1, 0, 0);
                f.clearRect(0, 0, W, H);
                if (su >= 0 && su < 0.35) {
                    const a = 1 - su / 0.35;
                    for (const [w, col] of [[22, `rgba(120,190,255,${0.35 * a})`], [8, `rgba(235,248,255,${a})`]]) {
                        f.lineWidth = w;
                        f.strokeStyle = col;
                        f.lineJoin = 'miter';
                        f.beginPath();
                        S.bolt.forEach(([x, y], i) => (i ? f.lineTo(x, y) : f.moveTo(x, y)));
                        f.stroke();
                    }
                }
            },
        };
    };
}

// ================================================================ features

const PW = 760;
const PH = 428;
const SPACING = 880;

/** A grained paper page, drawn once. */
function paperCanvas() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, H);
    const r = rng(1202);
    for (let i = 0; i < 26000; i++) {
        g.fillStyle = r() < 0.5 ? `rgba(120,96,60,${0.04 + r() * 0.06})` : `rgba(255,255,255,${0.1 + r() * 0.15})`;
        g.fillRect(Math.round(r() * W), Math.round(r() * H), 2, 2);
    }
    // two faint ink rules, the editorial page's
    g.fillStyle = 'rgba(26,23,51,0.18)';
    g.fillRect(120, 168, W - 240, 2);
    g.fillRect(120, 900, W - 240, 2);
    return c;
}

/** Party Up: four players' partners come together in a dungeon room, name tags up, a ring of gold links. */
export async function partyPanel(box, M) {
    const g = grid(16, 9, 1);
    fill(g, 0, 15, 0, 0, 0);
    fill(g, 0, 0, 0, 8, 0);
    fill(g, 15, 15, 0, 8, 0);
    fill(g, 0, 15, 8, 8, 0);
    fill(g, 6, 9, 0, 0, 1); // corridor N
    fill(g, 0, 0, 3, 5, 1); // corridor W
    fill(g, 15, 15, 3, 5, 1); // corridor E
    fill(g, 6, 9, 8, 8, 1); // corridor S
    const floor = await crispFloor(M, 'MtThunder', g, 3);
    Object.assign(floor.style, { position: 'absolute', left: `${(PW - floor.width) / 2}px`, top: `${(PH - floor.height) / 2}px` });
    box.appendChild(floor);
    const fx = el('canvas', 'abs', box);
    fx.width = PW;
    fx.height = PH;
    const fg = fx.getContext('2d');
    const cast = [
        { n: 'Pikachu', tag: 'Mira', from: [PW / 2 - 40, -40], to: [PW / 2 - 60, PH / 2 - 30], dir: DIR.S },
        { n: 'Charmander', tag: 'Kenji', from: [-40, PH / 2], to: [PW / 2 - 70, PH / 2 + 60], dir: DIR.E },
        { n: 'Squirtle', tag: 'Ash', from: [PW + 40, PH / 2], to: [PW / 2 + 70, PH / 2 + 60], dir: DIR.W },
        { n: 'Bulbasaur', tag: 'Lu', from: [PW / 2 + 40, PH + 60], to: [PW / 2 + 60, PH / 2 - 30], dir: DIR.N },
    ];
    for (const c of cast) {
        c.s = new Sprite(box, M.sprites[c.n], { scale: 3, crisp: 3 });
        c.plate = el('div', 'pixel abs', box, { fontSize: '32px', lineHeight: '32px', color: PAPER, padding: '3px 10px 6px', borderRadius: '8px', background: 'rgba(26,23,51,0.86)', boxShadow: '0 0 0 2px rgba(246,238,219,0.9)', opacity: '0', zIndex: '50' });
        c.plate.textContent = c.tag;
    }
    await Promise.all(cast.map(c => c.s.ready()));
    const chip = el('div', 'display abs', box, { left: '18px', top: '16px', padding: '6px 14px', background: '#e9b23b', color: INK, fontSize: '30px', fontWeight: '800', borderRadius: '8px', boxShadow: `0 4px 0 ${INK}`, opacity: '0', zIndex: '60' });
    chip.textContent = 'PARTY 4/4';
    return a => {
        const pts = [];
        for (const [i, c] of cast.entries()) {
            const p = ease.outCubic(clamp((a - i * 0.12) / 0.75));
            const x = lerp(c.from[0], c.to[0], p);
            const y = lerp(c.from[1], c.to[1], p);
            const moving = p < 0.999;
            c.s.set(moving ? 'Walk' : 'Idle', moving ? c.dir : DIR.S, a, x, y);
            c.s.box.style.zIndex = String(Math.round(y));
            const pa = ease.outBack(clamp((a - 0.75 - i * 0.08) / 0.25), 1.8);
            c.plate.style.opacity = String(clamp(pa));
            c.plate.style.transform = `translate(${Math.round(x - (c.plate.offsetWidth || 70) / 2)}px, ${Math.round(y - 100)}px) scale(${(0.6 + 0.4 * pa).toFixed(3)})`;
            pts.push([x, y - 14]);
        }
        // the links: a gold ring drawn round the party once they have met
        fg.clearRect(0, 0, PW, PH);
        const lk = clamp((a - 0.9) / 0.4);
        if (lk > 0) {
            const order = [0, 2, 3, 1];
            fg.lineWidth = 5;
            fg.setLineDash([12, 8]);
            fg.lineDashOffset = -a * 40;
            fg.strokeStyle = `rgba(233,178,59,${0.9 * lk})`;
            fg.beginPath();
            order.forEach((k, i) => (i ? fg.lineTo(...pts[k]) : fg.moveTo(...pts[k])));
            fg.closePath();
            fg.stroke();
            fg.setLineDash([]);
        }
        chip.style.opacity = String(clamp((a - 1.0) / 0.25));
    };
}

/** Spar: Riolu's Aura Sphere across a dark dojo floor into Machop, lit by its own glow. */
export async function sparPanel(box, M) {
    const g = grid(16, 9, 1);
    fill(g, 0, 15, 0, 1, 0);
    fill(g, 0, 15, 8, 8, 0);
    fill(g, 0, 0, 0, 8, 0);
    fill(g, 15, 15, 0, 8, 0);
    const floor = await crispFloor(M, 'MtSteel1', g, 3);
    Object.assign(floor.style, { position: 'absolute', left: `${(PW - floor.width) / 2}px`, top: `${(PH - floor.height) / 2}px` });
    box.appendChild(floor);
    const shade = el('canvas', 'abs', box, { mixBlendMode: 'multiply' });
    shade.width = PW;
    shade.height = PH;
    const sg = shade.getContext('2d');
    const riolu = new Sprite(box, M.sprites.Riolu, { scale: 3, crisp: 3 });
    const machop = new Sprite(box, M.sprites.Machop, { scale: 3, crisp: 3 });
    await Promise.all([riolu.ready(), machop.ready()]);
    const light = el('canvas', 'abs', box, { mixBlendMode: 'plus-lighter', zIndex: '400' });
    light.width = PW;
    light.height = PH;
    const lg = light.getContext('2d');
    const P = M.particles.Aura_Sphere;
    const S2 = M.particles.Sparkle;
    const sphere = await image(P.url);
    const spark = await image(S2.url);
    const R = [230, 250];
    const T = [540, 250];
    return a => {
        // 0–0.5 charge, 0.5–0.85 the sphere flies, 0.85 impact
        const charge = a < 0.5;
        if (a < 0.85) riolu.set(charge ? 'Charge' : 'Strike', DIR.E, charge ? a : a - 0.5, R[0], R[1], { once: !charge });
        else riolu.set('Idle', DIR.E, a, R[0], R[1]);
        const hurt = a >= 0.85 && a < 1.35;
        machop.set(hurt ? 'Hurt' : 'Idle', DIR.W, hurt ? a - 0.85 : a, T[0] + (hurt ? Math.round(Math.sin((a - 0.85) * 40) * 4) : 0), T[1]);
        riolu.box.style.zIndex = '200';
        machop.box.style.zIndex = '201';
        const fly = clamp((a - 0.5) / 0.35);
        const sx = lerp(R[0] + 40, T[0] - 20, ease.inQuad(fly));
        const sy = T[1] - 40;
        // the room in the dark, lit by the sphere
        sg.globalCompositeOperation = 'source-over';
        sg.fillStyle = 'rgb(54,48,82)';
        sg.fillRect(0, 0, PW, PH);
        sg.globalCompositeOperation = 'lighter';
        const glowAt = (x, y, r, k) => {
            const gr = sg.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, `rgba(200,210,255,${k})`);
            gr.addColorStop(1, 'rgba(200,210,255,0)');
            sg.fillStyle = gr;
            sg.fillRect(x - r, y - r, r * 2, r * 2);
        };
        glowAt(PW / 2, PH / 2, 420, 0.45);
        const ga = a < 0.5 ? 0.3 + a : a < 0.85 ? 0.8 : Math.max(0, 0.8 - (a - 0.85) * 1.6);
        glowAt(a < 0.5 ? R[0] + 30 : sx, sy, 220, ga);
        // the sphere and the impact, additively
        lg.clearRect(0, 0, PW, PH);
        lg.imageSmoothingEnabled = false;
        const frame = (img, p, f, x, y, s) => {
            const fw = p.fw, fh = p.fh;
            lg.drawImage(img, (f % p.perRow) * fw, 0, fw, fh, Math.round(x - (fw * s) / 2), Math.round(y - (fh * s) / 2), fw * s, fh * s);
        };
        if (a < 0.85) {
            const n = P.perRow;
            const f = Math.floor(a * 18) % n;
            frame(sphere, P, f, a < 0.5 ? R[0] + 36 : sx, a < 0.5 ? R[1] - 40 : sy, a < 0.5 ? 2 + a * 2 : 3);
        } else if (a < 1.25) {
            frame(spark, S2, Math.min(S2.perRow - 1, Math.floor((a - 0.85) * 14)), T[0], T[1] - 40, 4);
            lg.globalAlpha = Math.max(0, 1 - (a - 0.85) / 0.2);
            lg.fillStyle = 'rgba(220,230,255,0.6)';
            lg.fillRect(0, 0, PW, PH);
            lg.globalAlpha = 1;
        }
    };
}

export const FEATURES = [
    { word: 'PARTY UP', make: partyPanel },
    { word: 'FISH', clip: 'fishing', clipIn: 0.6, crop: [0.5, 0.5, 1.0] },
    { word: 'DANCE', clip: 'stadium', clipIn: 6.4, crop: [0.5, 0.5, 1.1] },
    { word: 'BUILD', clip: 'home', clipIn: 0.6, crop: [0.4, 0.46, 1.32] },
    { word: 'COOK', art: 'cook' },
    { word: 'SPAR', make: sparPanel },
    { word: 'TRADE', clip: 'post', clipIn: 0.2, crop: [0.5, 0.5, 1.1] },
];

/**
 * The carousel. `beats[i]` is when panel i is centred (it slides in over the
 * 0.34 s before); `windowAt` the slide onto the last slot, a window onto the
 * town (drawn by the town scene under this one); from `openAt` that window
 * grows to the whole frame.
 */
export function features({ at, beats, windowAt, openAt, end }) {
    return (M) => {
        let S;
        const slotAt = [...beats, windowAt + 0.34];
        return {
            id: 'features',
            at,
            dur: end - at,
            async build(root, film) {
                S = { st: stage(root) };
                S.paper = el('canvas', 'layer', S.st);
                S.paper.width = W;
                S.paper.height = H;
                S.pg = S.paper.getContext('2d');
                S.paperImg = paperCanvas();
                S.panels = [];
                for (const f of FEATURES) {
                    const box = el('div', 'abs', S.st, { width: `${PW}px`, height: `${PH + 120}px`, transformOrigin: `${PW / 2}px ${PH / 2}px` });
                    const win = el('div', 'abs', box, { width: `${PW}px`, height: `${PH}px`, overflow: 'hidden', borderRadius: '10px', background: '#1a1426', boxShadow: `0 0 0 6px ${INK}, 0 18px 0 rgba(26,23,51,0.25), 0 30px 50px rgba(26,23,51,0.3)` });
                    let p = null;
                    let upd = null;
                    if (f.clip) {
                        p = new Panel(win, film, M, f.clip, { w: PW, h: PH });
                        Object.assign(p.root.style, { left: '0', top: '0', position: 'absolute' });
                    } else if (f.art) upd = cardArt[f.art](win, M, PW, PH);
                    else upd = await f.make(win, M);
                    const label = el('div', 'display abs', box, { left: '0', top: `${PH + 30}px`, width: `${PW}px`, textAlign: 'center', fontSize: '76px', lineHeight: '80px', fontWeight: '800', fontStretch: '80%', color: INK, letterSpacing: '0.02em' });
                    label.textContent = f.word;
                    S.panels.push({ f, box, p, upd });
                }
                // the window's own ink frame (the town shows through the hole in the paper)
                S.frame = el('div', 'abs', S.st, { width: `${PW}px`, height: `${PH}px`, borderRadius: '10px', boxShadow: `0 0 0 6px ${INK}` });
            },
            update(lt) {
                const t = at + lt;
                // carousel position: slides between slots, landing on each beat
                let pos = 0;
                for (let i = 1; i < slotAt.length; i++) pos += ease.inOutCubic(clamp((t - (slotAt[i] - 0.34)) / 0.34));
                const open = ease.inOutCubic(clamp((t - openAt) / (end - openAt)));
                // the window slot: centred at pos = 7, then grows to full bleed
                const wx = W / 2 + (7 - pos) * SPACING;
                const ww = lerp(PW, W + 40, open);
                const wh = lerp(PH, H + 40, open);
                const wy = lerp(H / 2 - 60, H / 2, open);
                const g = S.pg;
                g.globalCompositeOperation = 'source-over';
                g.drawImage(S.paperImg, 0, 0);
                g.globalCompositeOperation = 'destination-out';
                g.beginPath();
                g.roundRect(wx - ww / 2, wy - wh / 2, ww, wh, lerp(10, 0, open));
                g.fill();
                g.globalCompositeOperation = 'source-over';
                S.paper.style.opacity = String(1 - clamp((open - 0.85) / 0.15));
                S.frame.style.transform = `translate(${(wx - ww / 2).toFixed(1)}px, ${(wy - wh / 2).toFixed(1)}px)`;
                S.frame.style.width = `${ww.toFixed(1)}px`;
                S.frame.style.height = `${wh.toFixed(1)}px`;
                S.frame.style.opacity = String(pos > 5.5 ? 1 - open : 0);
                for (const [i, pn] of S.panels.entries()) {
                    const off = i - pos;
                    const x = W / 2 + off * SPACING;
                    const near = 1 - clamp(Math.abs(off));
                    const s = lerp(0.82, 1, near) * (1 + open * 0.15 * Math.sign(off || 1));
                    const op = lerp(0.55, 1, near) * (1 - open);
                    pn.box.style.transform = `translate(${(x - PW / 2).toFixed(1)}px, ${(H / 2 - 60 - PH / 2).toFixed(1)}px) scale(${s.toFixed(4)})`;
                    pn.box.style.opacity = String(op);
                    pn.box.style.visibility = Math.abs(off) > 1.6 ? 'hidden' : 'visible';
                    const a = t - (slotAt[i] - 0.6);
                    const [cx, cy, z] = pn.f.crop ?? [0.5, 0.5, 1];
                    pn.p?.update({ x: PW / 2 - (cx - 0.5) * PW * z, y: PH / 2 - (cy - 0.5) * PH * z, s: z, ct: (pn.f.clipIn ?? 0) + Math.max(0, a) });
                    if (pn.upd && Math.abs(off) <= 1.6) pn.upd(Math.max(0, a));
                }
            },
        };
    };
}

void noise;
