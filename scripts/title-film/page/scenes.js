/**
 * Scene factories. Each returns `{ id, at, dur, pre, post, build, update }`
 * for engine.js's Film; the cuts (cuts.js) call them with their own
 * timings, so the intro and the trailer share every shot's design.
 *
 * Times passed in are FILM seconds; inside `update` everything is local.
 */

import {
    Burst, Chip, DIR, Dialog, KText, Logo, PAL, Panel, Sky, TileWipe, W, H, WishStar,
    bez, canvas, clamp, ease, el, glow, lerp, map, noise, portrait, prog, renderFloor, rng, shadow,
    sparkle, spring, sprite, tf,
} from './kit.js';
import { Clip, image } from './engine.js';

/**
 * The title screen's horizon (src/app/shell/scenes/title/title-sky.ts,
 * TITLE_SKY.hills) — the film's last shot draws the same three ridges so
 * the wash to white hides the cut. title-sky.spec.ts compares the copies.
 */
export const TITLE_GROUND = [
    { base: 840, waves: [[34, 0.0023, 0.4], [14, 0.0071, 2.1]], color: '#1b1550', rim: 0 },
    { base: 892, waves: [[26, 0.0031, 1.3], [10, 0.0093, 0.2]], color: '#130f3c', rim: 0 },
    { base: 950, waves: [[12, 0.0042, 0.6], [5, 0.011, 1.9]], color: '#0b0a26', rim: 0.22 },
];
export const ridgeY = (x, layer) => TITLE_GROUND[layer].waves.reduce((y, [a, f, p]) => y + a * Math.sin(x * f + p), TITLE_GROUND[layer].base);
const PARADE = ['Pikachu', 'Charmander', 'Squirtle', 'Bulbasaur', 'Chikorita', 'Totodile'];

const rel = (T, at) => Object.fromEntries(Object.entries(T).map(([k, v]) => [k, typeof v === 'number' ? v - at : v]));

// ================================================================ wish

/**
 * Night. A wish streaks across the sky and lands; the lines of the premise
 * rise out of the flash.
 * T: { at, end, land, lines: [{ text, in, out, gold, style, y, size }] }
 */
export function wish(M, T) {
    const at = T.at;
    const L = rel(T, at);
    let sky, star, burst, texts, sub;
    return {
        id: 'wish',
        at,
        dur: T.end - at,
        post: T.post ?? 0,
        build(root) {
            sky = new Sky(root, { seed: 21 });
            star = new WishStar(root, { seed: 5 });
            burst = new Burst(root, { seed: 3, color: '#ffe9a8' });
            texts = T.lines.map(l => ({
                l: rel(l, at),
                k: new KText(root, l.text, { size: l.size ?? 170, gold: !!l.gold, y: l.y ?? H / 2, cls: l.pixel ? 'pixel' : 'display', shadow: !l.pixel }),
            }));
            if (T.sub) {
                sub = new KText(root, T.sub.text, { size: 48, cls: 'pixel', color: PAL.sky, y: T.sub.y ?? 760, shadow: false });
            }
        },
        update(lt) {
            sky.update(lt + 3, { speed: 1.2, rise: lt * 30 });
            const path = bez([W + 60, -60], [W * 0.78, 140], [W * 0.36, 180], [W * 0.5, H * 0.5]);
            const flightDur = L.land;
            const p = star.update(lt, { path, at: 0, dur: flightDur, e: ease.inQuad, trail: 0.4, head: lt < L.land ? 1 : Math.max(0, 1 - (lt - L.land) * 6), fade: lt < L.land ? 1 : Math.max(0, 1 - (lt - L.land) * 4) });
            void p;
            burst.update(lt - L.land, { x: W / 2, y: H / 2, R: 1300, rings: 3 });
            for (const { l, k } of texts) {
                k.update(lt, { inAt: l.in, outAt: l.out, style: l.style ?? 'rise', out: l.outStyle ?? 'up', stagger: l.stagger ?? 0.028, s: 1 + (lt - l.in) * 0.02 });
            }
            sub?.update(lt, { inAt: T.sub.in - at, outAt: T.sub.out - at, style: 'type', stagger: 0.03, out: 'fade' });
        },
    };
}

// ================================================================ wipe

/** The dungeon-grid wipe as its own layer: covers by `mid`, clears by `end`. */
export function wipe(T) {
    let w;
    return {
        id: `wipe-${T.at}`,
        at: T.at,
        dur: T.end - T.at,
        layer: T.layer ?? 500,
        build(root) {
            w = new TileWipe(root, { cell: T.cell ?? 120, colors: T.colors ?? [PAL.ink, '#1f1858'], dir: T.dir ?? 1 });
        },
        update(lt) {
            const mid = T.mid - T.at;
            w.update(ease.linear(clamp(lt / mid)), clamp((lt - mid) / (T.end - T.mid)));
        },
    };
}

// ================================================================ town

const SQUARE = { url: '/cache/cdn/feature/hub-world/5327.png', w: 944, h: 704 };
const STATIONS = {
    shop: { x: 280, y: 237, who: 'Kecleon', label: 'KECLEON SHOP' },
    bank: { x: 653, y: 259, who: 'Persian', label: 'PERSIAN BANK' },
    storage: { x: 324, y: 484, who: 'Kangaskhan', label: 'STORAGE' },
    guild: { x: 476, y: 340, who: 'Ampharos', label: "LAMPKEEPERS' GUILD" },
    gate: { x: 881, y: 318, who: 'Xatu', label: 'DUNGEON GATE' },
    party: { x: 388, y: 264, who: 'Chimecho', label: 'PLAY TOGETHER' },
    team: { x: 773, y: 260, who: 'Chansey', label: 'GUILD REGISTER' },
    board: { x: 520, y: 390, who: 'Pelipper', label: 'JOB BOARD' },
};

/**
 * Pokémon Square from above, the camera drifting over it; the town's
 * regulars stand at their stations, and callouts pin them one per beat.
 * T: { at, end, scale, from:[mx,my], to:[mx,my], callouts:[{key, at}], title:{text,in,out} }
 */
export function town(M, T) {
    const at = T.at;
    let map0, world, npcs, callouts, title, duo, kicker;
    const S = T.scale ?? 2.6;
    return {
        id: 'town',
        at,
        dur: T.end - at,
        pre: T.pre ?? 0,
        post: T.post ?? 0,
        build(root) {
            root.style.background = '#2e5d2a';
            world = el('div', 'abs', root, { width: `${SQUARE.w}px`, height: `${SQUARE.h}px`, transformOrigin: '0 0' });
            map0 = el('img', 'abs', world, { width: `${SQUARE.w}px`, height: `${SQUARE.h}px` });
            map0.src = SQUARE.url;
            npcs = Object.entries(STATIONS).map(([key, st]) => ({ key, st, sp: sprite(world, M, st.who, 1) }));
            duo = [sprite(world, M, 'Pikachu', 1), sprite(world, M, 'Squirtle', 1)];
            callouts = (T.callouts ?? []).map(c => {
                const st = STATIONS[c.key];
                const box = el('div', 'abs', root);
                const ring = canvas(box, W, H, 'abs');
                const face = portrait(box, M, st.who, 'Happy', 120);
                const chip = new Chip(box, st.label, { size: 48 });
                return { c, st, box, ring, face, chip };
            });
            if (T.title) {
                title = new KText(root, T.title.text, { size: 150, y: 150, gold: false });
                kicker = new Chip(root, T.title.kicker ?? 'THE TOWN', { size: 48 });
            }
            if (T.place) T._place = new Chip(root, T.place.text, { size: 64 });
        },
        update(lt) {
            const p = ease.inOutSine(clamp((lt + (T.pre ?? 0)) / (T.end - at + (T.pre ?? 0) + (T.post ?? 0))));
            const cx = lerp(T.from[0], T.to[0], p);
            const cy = lerp(T.from[1], T.to[1], p);
            const s = S * lerp(1, T.push ?? 1.08, p);
            const ox = W / 2 - cx * s;
            const oy = H / 2 - cy * s;
            world.style.transform = `translate(${ox}px, ${oy}px) scale(${s})`;
            for (const { key, st, sp } of npcs) {
                const face = key === 'gate' ? DIR.W : DIR.S;
                sp.set('Idle', face, lt + st.x * 0.01, st.x, st.y + 6, { scale: 1 });
            }
            // The duo walks the main road, east.
            const wx = lerp(370, 470, clamp((lt + 0.5) / 4));
            duo[0].set('Walk', DIR.E, lt, wx, 410, { scale: 1 });
            duo[1].set('Walk', DIR.E, lt + 0.13, wx - 26, 412, { scale: 1 });
            for (const co of callouts) {
                const a = lt - (co.c.at - at);
                const X = ox + co.st.x * s;
                const Y = oy + co.st.y * s;
                const ctx = co.ring.ctx;
                ctx.clearRect(0, 0, W, H);
                const out = co.c.out !== undefined ? lt - (co.c.out - at) : -1;
                const vis = a >= 0 && out < 0.3;
                co.box.style.opacity = vis ? String(out > 0 ? 1 - out / 0.3 : 1) : '0';
                if (!vis) continue;
                // Pulse ring on the spot, then a leader line up to the label.
                const rp = ease.outCubic(clamp(a / 0.5));
                ctx.strokeStyle = PAL.gold;
                ctx.lineWidth = 6;
                ctx.globalAlpha = 1;
                ctx.beginPath();
                ctx.arc(X, Y, 18 + 26 * rp, 0, Math.PI * 2);
                ctx.stroke();
                ctx.globalAlpha = 1 - clamp(a / 0.9);
                ctx.beginPath();
                ctx.arc(X, Y, 18 + 140 * ease.outCubic(clamp(a / 0.9)), 0, Math.PI * 2);
                ctx.stroke();
                ctx.globalAlpha = 1;
                const up = co.c.dy ?? -200;
                const side = co.c.dx ?? 0;
                const lp = ease.outCubic(clamp((a - 0.05) / 0.25));
                const LX = X + side * lp;
                const LY = clamp(Y + up * lp, 110, H - 110);
                ctx.lineWidth = 4;
                ctx.strokeStyle = PAL.cream;
                ctx.beginPath();
                ctx.moveTo(X, Y - 18);
                ctx.lineTo(LX, LY);
                ctx.stroke();
                co.chip.update(a, { inAt: 0.2, x: LX + 84, y: LY, anchor: 'left' });
                const fs = spring(a - 0.15, 2.6, 0.45);
                co.face.style.transform = `translate(${LX - 60}px, ${LY - 60}px) scale(${fs})`;
            }
            T._place?.update(lt, { inAt: T.place.in - at, outAt: T.place.out - at, x: 80, y: H - 110, anchor: 'left' });
            if (title) {
                title.update(lt, { inAt: T.title.in - at, outAt: T.title.out - at, style: 'rise', stagger: 0.03 });
                kicker.update(lt, { inAt: T.title.in - at - 0.1, outAt: T.title.out - at, x: W / 2, y: 52 });
            }
        },
    };
}

// ================================================================ dungeons

/**
 * "104 dungeons": a counter races from 1 to 104 over each dungeon's own
 * floor (every tileset the game ships, autotiled with the game's rules),
 * lands with a slam, then the frame pulls back into all 104 floors at once.
 * T: { at, end, countFrom, countTo, slam, mosaic, inhale }
 */
export function dungeons(M, T) {
    const at = T.at;
    const D = M.dungeons;
    let bg, bgc, dark, counter, label, word, mosaic, tiles, burst, chip, floors;
    const COLS = 13;
    const ROWS = 8;
    const TW = 140;
    const TH = 120;
    const GAP = 6;
    return {
        id: 'dungeons',
        at,
        dur: T.end - at,
        pre: T.pre ?? 0,
        async build(root) {
            root.style.background = '#000';
            floors = await Promise.all(D.map((d, i) => renderFloor(M, d.tileset, { cols: 28, rows: 16, seed: 1000 + i })));
            const small = await Promise.all(D.map((d, i) => renderFloor(M, d.tileset, { cols: 10, rows: 8, seed: 2000 + i })));
            ({ c: bg, ctx: bgc } = canvas(root));
            dark = el('div', 'layer', root, { background: 'radial-gradient(ellipse at 50% 50%, rgba(8,6,28,0.25) 0%, rgba(8,6,28,0.82) 100%)' });
            mosaic = el('div', 'abs', root, { width: `${COLS * (TW + GAP)}px`, height: `${ROWS * (TH + GAP)}px`, transformOrigin: '0 0' });
            tiles = small.map((cv, i) => {
                const t = el('canvas', 'tile', mosaic, { width: `${TW}px`, height: `${TH}px`, left: `${(i % COLS) * (TW + GAP)}px`, top: `${Math.floor(i / COLS) * (TH + GAP)}px`, boxShadow: '0 0 0 3px rgba(255,245,222,0.9)' });
                t.width = TW;
                t.height = TH;
                const c = t.getContext('2d');
                c.imageSmoothingEnabled = false;
                c.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, TW, TH);
                return t;
            });
            counter = el('div', 'display gold-text abs', root, { fontSize: '440px', letterSpacing: '-0.02em', filter: 'drop-shadow(0 14px 0 rgba(8,6,28,0.6))' });
            label = el('div', 'pixel abs', root, { fontSize: '64px', color: PAL.cream, textShadow: '0 5px 0 #0b0920, 5px 0 0 #0b0920, -5px 0 0 #0b0920, 0 -5px 0 #0b0920' });
            word = new KText(root, T.word ?? 'DUNGEONS', { size: 190, y: 800 });
            chip = new Chip(root, T.chip ?? 'EVERY ONE A NEW FLOOR, EVERY TIME', { size: 48 });
            burst = new Burst(root, { seed: 9, color: PAL.gold });
        },
        update(lt) {
            const tCount0 = T.countFrom - at;
            const tCount1 = T.countTo - at;
            const tSlam = T.slam - at;
            const tMos = T.mosaic - at;
            const tIn = T.inhale - at;
            const cp = clamp((lt - tCount0) / (tCount1 - tCount0));
            const n = Math.max(1, Math.min(104, Math.round(1 + 103 * ease.inOutQuart(cp))));
            const i = n - 1;
            // Full-screen floor of the dungeon on the counter, drifting.
            bgc.clearRect(0, 0, W, H);
            const f = floors[i];
            const sc = 3.2;
            const dx = (W - f.width * sc) / 2 + noise(lt * 0.3, 2) * 30 - lt * 20;
            const dy = (H - f.height * sc) / 2 + noise(lt * 0.3, 5) * 20;
            bgc.drawImage(f, dx, dy, f.width * sc, f.height * sc);
            const mos = clamp((lt - tMos) / 0.55);
            bg.style.opacity = String(1 - ease.outCubic(mos));
            dark.style.opacity = String(1 - mos * 0.6);
            // Counter.
            const slam = lt - tSlam;
            const cs = slam > 0 ? lerp(1.5, 1, ease.outExpo(clamp(slam / 0.35))) : 1;
            counter.textContent = String(n).padStart(3, '0');
            const cw = counter.offsetWidth;
            const cy = slam > 0 ? lerp(380, 330, ease.outExpo(clamp(slam / 0.4))) : 380;
            counter.style.transform = `translate(${W / 2 - cw / 2}px, ${cy - 220}px) scale(${cs * (1 - ease.inCubic(mos))})`;
            counter.style.transformOrigin = '50% 50%';
            counter.style.opacity = String(clamp(lt - tCount0 + 0.05) * (1 - mos));
            const d = D[i];
            label.textContent = slam > 0 ? '' : `${d.name.toUpperCase()}`;
            label.style.transform = `translate(${W / 2 - label.offsetWidth / 2}px, 630px)`;
            label.style.opacity = String(clamp((lt - tCount0) * 4));
            word.update(lt, { inAt: tSlam, style: 'slam', stagger: 0.02, outAt: tMos, out: 'fade', outDur: 0.2 });
            chip.update(lt, { inAt: tSlam + 0.2, outAt: tMos, x: W / 2, y: 960 });
            burst.update(slam, { x: W / 2, y: 380, R: 1200 });
            // Mosaic: zoomed onto the last floor, pulling back to all 104.
            const last = 103;
            const lx = (last % COLS) * (TW + GAP) + TW / 2;
            const ly = Math.floor(last / COLS) * (TH + GAP) + TH / 2;
            const mw = COLS * (TW + GAP);
            const mh = ROWS * (TH + GAP);
            const zoom = lerp(13, 1, ease.outExpo(mos));
            const fx = lerp(lx, mw / 2, ease.outExpo(mos));
            const fy = lerp(ly, mh / 2, ease.outExpo(mos));
            const inh = clamp((lt - tIn) / (T.end - T.inhale));
            const s2 = zoom * lerp(0.98, 0.86, ease.inCubic(inh)) * (1 + (lt - tMos) * 0.03);
            mosaic.style.transform = `translate(${W / 2 - fx * s2}px, ${H / 2 - fy * s2}px) scale(${s2})`;
            mosaic.style.opacity = String(mos > 0 ? 1 - ease.inQuad(inh) : 0);
            tiles.forEach((t, k) => {
                const delay = (Math.abs((k % COLS) - 6) + Math.abs(Math.floor(k / COLS) - 3.5)) * 0.018;
                const q = clamp((lt - tMos - delay) / 0.25);
                t.style.opacity = String(k === last ? 1 : q);
            });
        },
    };
}

// ================================================================ bosses

/**
 * A guardian's roar: the captured fight full-frame and graded, cinema bars,
 * the boss's shouting portrait slammed in, its name across the frame.
 * T: { at, end, clip, clipIn, boss, place, slam }
 */
export function roar(M, T) {
    const at = T.at;
    let clip, grade, barT, barB, face, name, nameOut, chip, burst, streak;
    return {
        id: `roar-${T.boss}`,
        at,
        dur: T.end - at,
        build(root, film) {
            root.style.background = '#000';
            const info = M.clips[T.clip];
            clip = new Clip(root, film, { ...info, w: 1920, h: 1080, cls: 'layer smooth' });
            // The capture carries the game's own dialog box and portrait at
            // the bottom and right; push in from the top so they fall off
            // frame and this shot's portrait is the only one.
            clip.canvas.style.transformOrigin = `${T.cropX ?? 960}px 0px`;
            clip.canvas.style.transform = `scale(${T.crop ?? 1.45})`;
            grade = el('div', 'layer', root, { background: `linear-gradient(120deg, ${T.tint ?? 'rgba(40,10,90,0.55)'} 0%, rgba(0,0,0,0) 55%), radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.7) 100%)` });
            streak = canvas(root);
            nameOut = new KText(root, T.boss.toUpperCase(), { size: 330, stroke: true, y: 820, x: W / 2 });
            name = new KText(root, T.boss.toUpperCase(), { size: 230, y: 820, x: W / 2, gold: true });
            barT = el('div', 'abs', root, { width: `${W}px`, height: '140px', background: '#000' });
            barB = el('div', 'abs', root, { width: `${W}px`, height: '140px', background: '#000' });
            face = portrait(root, M, T.boss, 'Shouting', 340);
            chip = new Chip(root, T.place, { size: 48 });
            burst = new Burst(root, { seed: 17, color: '#fff' });
        },
        update(lt) {
            clip.at(T.clipIn + lt * (T.speed ?? 1));
            const s = lt - (T.slam - at);
            const bar = ease.outExpo(clamp((lt + 0.05) / 0.35));
            tf(barT, { y: -140 + 140 * bar * 0.85 });
            tf(barB, { y: H - 140 * bar * 0.85 });
            const fs = s > 0 ? spring(s, 2.2, 0.4) : 0;
            face.style.transform = `translate(${1380}px, ${200}px) rotate(${lerp(-18, 4, fs)}deg) scale(${fs})`;
            const drift = lt * 40;
            nameOut.update(lt, { inAt: T.slam - at + 0.04, style: 'slam', stagger: 0.015, x: W / 2 - 60 + drift, opacity: 0.6 });
            name.update(lt, { inAt: T.slam - at, style: 'slam', stagger: 0.02, x: W / 2 - drift * 0.5 });
            chip.update(lt, { inAt: T.slam - at + 0.25, x: 1550, y: 600 });
            burst.update(s, { x: 1550, y: 370, R: 1300, rings: 2 });
            // Speed streaks while it roars.
            const ctx = streak.ctx;
            ctx.clearRect(0, 0, W, H);
            if (s > 0) {
                const r = rng(Math.floor(lt * 30));
                ctx.strokeStyle = 'rgba(255,245,222,0.35)';
                for (let k = 0; k < 14; k++) {
                    const y = r() * H;
                    ctx.lineWidth = 1 + r() * 3;
                    ctx.beginPath();
                    ctx.moveTo(0, y);
                    ctx.lineTo(W * r(), y);
                    ctx.stroke();
                }
            }
        },
    };
}

/**
 * All 104 guardians at once, in National Dex order, the wall assembling
 * from the centre out; a band names them.
 * T: { at, end, slam, word }
 */
export function legends(M, T) {
    const at = T.at;
    const COLS = 13;
    const SZ = 112;
    const G = 12;
    let wall, faces, band, word, sub, burst;
    return {
        id: 'legends',
        at,
        dur: T.end - at,
        build(root) {
            root.style.background = 'radial-gradient(ellipse at 50% 50%, #2a1d74 0%, #0b0920 75%)';
            wall = el('div', 'abs', root, { width: `${COLS * (SZ + G)}px`, height: `${8 * (SZ + G)}px`, transformOrigin: '50% 50%' });
            faces = M.dungeons.map((d, i) => {
                const f = portrait(wall, M, d.boss, 'Normal', SZ);
                Object.assign(f.style, { left: `${(i % COLS) * (SZ + G)}px`, top: `${Math.floor(i / COLS) * (SZ + G)}px` });
                return f;
            });
            band = el('div', 'abs', root, { width: `${W}px`, height: '300px', background: 'linear-gradient(180deg, rgba(11,9,32,0) 0%, rgba(11,9,32,0.92) 22%, rgba(11,9,32,0.92) 78%, rgba(11,9,32,0) 100%)' });
            word = new KText(root, T.word ?? '104 LEGENDS', { size: 220, y: H / 2 - 10, gold: true });
            sub = new KText(root, T.sub ?? 'EVERY DUNGEON ENDS IN ONE', { size: 48, cls: 'pixel', y: H / 2 + 120, shadow: false, color: PAL.cream });
            burst = new Burst(root, { seed: 23, color: PAL.gold });
        },
        update(lt) {
            const z = lerp(1.25, 1.02, ease.outCubic(clamp(lt / (T.end - at))));
            tf(wall, { x: (W - COLS * (SZ + G)) / 2 + G / 2, y: (H - 8 * (SZ + G)) / 2 + G / 2, s: z, r: lerp(-3, 0, ease.outCubic(clamp(lt / 1.2))) });
            faces.forEach((f, i) => {
                const cx = (i % COLS) - 6;
                const cy = Math.floor(i / COLS) - 3.5;
                const d = Math.hypot(cx, cy) * (T.spread ?? 0.022);
                const k = clamp((lt - d) / 0.22);
                f.style.transform = `scale(${ease.outBack(k, 2)}) rotate(${(1 - k) * 25}deg)`;
                f.style.opacity = String(k);
            });
            const s = lt - (T.slam - at);
            band.style.transform = `translateY(${H / 2 - 150}px) scaleY(${ease.outExpo(clamp(s / 0.3))})`;
            word.update(lt, { inAt: T.slam - at, style: 'slam', stagger: 0.02 });
            sub.update(lt, { inAt: T.slam - at + 0.2, style: 'type', stagger: 0.02 });
            burst.update(s, { x: W / 2, y: H / 2, R: 1300 });
        },
    };
}

// ================================================================ together

/**
 * Four players run in from the corners and meet in the middle, their names
 * over their heads as the game draws them; "MULTIPLAYER" lands; their floor
 * plays behind them.
 * T: { at, end, players:[{name, species, color}], meet, word, panel:{clip, in, clipIn}, chip }
 */
export function together(M, T) {
    const at = T.at;
    let bg, sp, tags, word, chip, panel, burst, ground;
    const spots = [[-300, 40], [-100, -30], [100, -30], [300, 40]];
    const starts = [[-1100, 500], [-900, -700], [900, -700], [1100, 500]];
    return {
        id: 'together',
        at,
        dur: T.end - at,
        pre: T.pre ?? 0,
        async build(root, film) {
            root.style.background = '#0b0920';
            if (T.floor) {
                // The four meet on a real floor: a dungeon's own tileset,
                // big and crisp, lit from the middle.
                const f = await renderFloor(M, T.floor, { cols: 22, rows: 13, seed: T.floorSeed ?? 5, rooms: 3 });
                bg = el('canvas', 'abs', root, { width: `${f.width * 4}px`, height: `${f.height * 4}px` });
                bg.width = f.width;
                bg.height = f.height;
                bg.getContext('2d').drawImage(f, 0, 0);
                el('div', 'layer', root, { background: 'radial-gradient(ellipse at 50% 60%, rgba(11,9,32,0.1) 0%, rgba(11,9,32,0.55) 55%, rgba(11,9,32,0.92) 100%)' });
            } else {
                bg = el('img', 'layer smooth', root, { width: `${W}px`, height: `${H}px`, objectFit: 'cover', filter: 'blur(6px) saturate(1.1) brightness(0.55)' });
                bg.src = T.bg ?? '/cache/cdn/feature/main-menu/2.png';
            }
            panel = T.panel ? new Panel(root, film, M, T.panel.clip, { w: 1280, h: 720 }) : null;
            ground = canvas(root);
            sp = T.players.map(p => sprite(root, M, p.species, T.spriteScale ?? 8));
            tags = T.players.map(p => {
                const t = el('div', 'pixel abs', root, { fontSize: '48px', color: p.color, textShadow: '0 3px 0 #0b0920, 3px 0 0 #0b0920, -3px 0 0 #0b0920, 0 -3px 0 #0b0920' });
                t.textContent = p.name;
                return t;
            });
            word = new KText(root, T.word ?? 'MULTIPLAYER', { size: 250, y: 220, gold: true });
            chip = new Chip(root, T.chip ?? 'UP TO 8 PLAYERS, ONE FLOOR', { size: 48 });
            burst = new Burst(root, { seed: 31, color: PAL.cream });
        },
        update(lt) {
            const meet = T.meet - at;
            if (T.floor) {
                const s = 1 + lt * 0.012;
                bg.style.transformOrigin = '50% 50%';
                bg.style.transform = `translate(${(W - bg.offsetWidth) / 2 - lt * 14}px, ${(H - bg.offsetHeight) / 2 + 40}px) scale(${s})`;
            } else bg.style.transform = `scale(${1.08 + lt * 0.015})`;
            const pin = T.panel ? lt - (T.panel.in - at) : -1;
            if (panel) {
                const k = ease.outExpo(clamp(pin / 0.6));
                panel.update({ x: W / 2, y: lerp(H + 500, 600, k), s: lerp(0.8, 1, k), rx: lerp(30, 8, k), ct: T.panel.clipIn + Math.max(0, pin), opacity: pin > 0 ? 1 : 0 });
            }
            const ctx = ground.ctx;
            ctx.clearRect(0, 0, W, H);
            const lift = panel && pin > 0 ? ease.outExpo(clamp(pin / 0.6)) : 0;
            T.players.forEach((p, i) => {
                const k = ease.outCubic(clamp((lt + 0.15 * i - 0.1) / meet));
                const [sx, sy] = starts[i];
                const [ex, ey] = spots[i];
                const x = W / 2 + lerp(sx, ex, k) * lerp(1, 1.6, lift);
                const y = 640 + lerp(sy, ey, k) - lift * 300 + (lift > 0 ? 0 : 0);
                const moving = k < 0.98;
                const dir = moving ? (sx < 0 ? (sy < 0 ? DIR.SE : DIR.E) : sy < 0 ? DIR.SW : DIR.W) : DIR.S;
                const after = lt - meet;
                const anim = moving ? 'Walk' : after < 0.6 ? 'Hop' : 'Idle';
                const hop = !moving && after < 0.6 ? Math.sin(clamp(after / 0.35) * Math.PI) * 30 : 0;
                const scale = (T.spriteScale ?? 8) * lerp(1, 0.75, lift);
                shadow(ctx, x, y + 6, 4.4 * scale, 0.45);
                sp[i].set(anim, dir, lt * (moving ? 1.6 : 1) + i * 0.2, x, y - hop, { scale });
                const tag = tags[i];
                tag.style.transform = `translate(${x - tag.offsetWidth / 2}px, ${y - 30 * scale - hop}px)`;
                tag.style.opacity = String(clamp((lt - meet + 0.4) * 4));
            });
            const w = lt - (T.wordAt - at);
            word.update(lt, { inAt: T.wordAt - at, style: 'slam', stagger: 0.025, s: 1 + Math.max(0, w) * 0.04 });
            chip.update(lt, { inAt: T.wordAt - at + 0.3, x: W / 2, y: 400 });
            burst.update(w, { x: W / 2, y: 220, R: 1400 });
        },
    };
}

// ================================================================ features

/**
 * One feature per beat: a card flips in with a clip (or a drawn scene) and
 * a word, the deck re-flowing as each lands; at `scatter` they blow away.
 * T: { at, end, cards: [{ word, clip, clipIn, at, art }], scatter }
 */
export function features(M, T) {
    const at = T.at;
    const CW = 560;
    const CH = 380;
    let cards, bg;
    const layout = n => {
        // 4 on top, 3 under, centred.
        const out = [];
        const rowA = Math.min(4, n);
        const rowB = Math.max(0, n - 4);
        for (let i = 0; i < n; i++) {
            const row = i < 4 ? 0 : 1;
            const cnt = row === 0 ? rowA : rowB;
            const idx = row === 0 ? i : i - 4;
            const gap = 22;
            const cw = CW * 0.8;
            const total = cnt * cw + (cnt - 1) * gap;
            out.push([W / 2 - total / 2 + cw / 2 + idx * (cw + gap), row === 0 ? 300 : 770]);
        }
        return out;
    };
    return {
        id: 'features',
        at,
        dur: T.end - at,
        build(root, film) {
            root.style.background = 'radial-gradient(ellipse at 50% 40%, #2b1f78 0%, #0b0920 80%)';
            bg = new Sky(root, { seed: 44, count: 160 });
            cards = T.cards.map((c, i) => {
                const box = el('div', 'abs', root, { width: `${CW}px`, height: `${CH}px`, transformOrigin: '50% 50%' });
                const p = c.clip ? new Panel(box, film, M, c.clip, { w: CW, h: CH - 80 }) : null;
                if (p) Object.assign(p.root.style, { left: '0', top: '0' });
                let art = null;
                if (!c.clip && c.art) art = c.art(box, M, CW, CH - 80);
                const label = el('div', 'display abs', box, { fontSize: '96px', color: c.color ?? PAL.cream, left: '0', top: `${CH - 92}px`, width: `${CW}px`, textAlign: 'center', filter: 'drop-shadow(0 6px 0 rgba(8,6,28,0.8))' });
                label.textContent = c.word;
                return { c: { ...c, at: c.at - at }, box, p, art, i };
            });
        },
        update(lt) {
            bg.update(lt, { speed: 2 });
            const shown = cards.filter(k => lt >= k.c.at).length;
            const lay = layout(Math.max(1, shown));
            const sc = T.scatter - at;
            cards.forEach((k, i) => {
                const a = lt - k.c.at;
                if (a < 0) {
                    k.box.style.opacity = '0';
                    return;
                }
                const [tx, ty] = lay[Math.min(i, lay.length - 1)];
                // Ease into the current layout slot; the newest card slams.
                const fresh = i === shown - 1;
                const sp = spring(a, 2.4, 0.5);
                const flip = (1 - ease.outBack(clamp(a / 0.35), 1.4)) * 90;
                const s = fresh ? lerp(1.7, 0.8, ease.outExpo(clamp(a / 0.35))) : 0.8;
                const prevLay = layout(Math.max(1, shown - 1))[Math.min(i, shown - 2)] ?? [tx, ty];
                const lastIn = cards[shown - 1].c.at;
                const reflow = ease.outExpo(clamp((lt - lastIn) / 0.4));
                let x = fresh ? lerp(W / 2, tx, ease.outExpo(clamp(a / 0.4))) : lerp(prevLay[0], tx, reflow);
                let y = fresh ? lerp(H / 2, ty, ease.outExpo(clamp(a / 0.4))) : lerp(prevLay[1], ty, reflow);
                let r = fresh ? (1 - sp) * (i % 2 ? 8 : -8) : 0;
                let op = 1;
                let blur = 0;
                const out = lt - sc;
                if (out > 0) {
                    const q = ease.inExpo(clamp(out / 0.45));
                    const ang = Math.atan2(y - H / 2, x - W / 2);
                    x += Math.cos(ang) * 1400 * q;
                    y += Math.sin(ang) * 1400 * q;
                    r += q * (i % 2 ? 30 : -30);
                    op = 1 - q;
                    blur = q * 12;
                }
                k.box.style.transform = `perspective(1600px) translate3d(${x - CW / 2}px, ${y - CH / 2}px, 0) rotateY(${flip}deg) rotate(${r}deg) scale(${s})`;
                k.box.style.opacity = String(op);
                k.box.style.filter = blur > 0.3 ? `blur(${blur}px)` : '';
                k.p?.update({ x: CW / 2, y: (CH - 80) / 2, ct: (k.c.clipIn ?? 0) + a });
                k.art?.(a);
            });
        },
    };
}

// ================================================================ logo

/**
 * The wordmark builds out of a flash; the tagline types under it.
 * T: { at, end, build, tagline:{text, in}, x, y, s, bg }
 */
export function logo(M, T) {
    const at = T.at;
    let sky, L, tag, burst, star, rays, walkers;
    return {
        id: 'logo',
        at,
        dur: T.end - at,
        layer: T.layer,
        build(root) {
            sky = new Sky(root, { seed: 99, top: '#1d1458', bottom: '#0a0820' });
            rays = canvas(root);
            star = new WishStar(root, { seed: 12 });
            if (T.ground) {
                const { ctx } = canvas(root);
                TITLE_GROUND.forEach((h, layer) => {
                    ctx.fillStyle = h.color;
                    ctx.beginPath();
                    ctx.moveTo(0, H);
                    for (let x = 0; x <= W; x += 12) ctx.lineTo(x, ridgeY(x, layer));
                    ctx.lineTo(W, H);
                    ctx.fill();
                    if (h.rim) {
                        ctx.strokeStyle = `rgba(255,213,79,${h.rim})`;
                        ctx.lineWidth = 3;
                        ctx.beginPath();
                        for (let x = 0; x <= W; x += 12) ctx[x ? 'lineTo' : 'moveTo'](x, ridgeY(x, layer));
                        ctx.stroke();
                    }
                });
                walkers = PARADE.map(n => sprite(root, M, n, 3));
            }
            L = new Logo(root);
            if (T.tagline) tag = new KText(root, T.tagline.text, { size: 48, cls: 'pixel', color: PAL.cream, y: (T.y ?? 420) + 330 * (T.s ?? 1), shadow: false });
            burst = new Burst(root, { seed: 41, color: PAL.gold });
        },
        update(lt) {
            const b = T.build - at;
            sky.update(lt + 10, { speed: 0.6 });
            // Slow god-rays behind the mark.
            const ctx = rays.ctx;
            ctx.clearRect(0, 0, W, H);
            const k = clamp((lt - b) / 0.6);
            if (k > 0) {
                ctx.save();
                ctx.translate(T.x ?? W / 2, T.y ?? 420);
                // The title's rays turn once in 140 s (BALANCE.titleSequence.raysTurnMs).
                ctx.rotate(lt * ((Math.PI * 2) / 140));
                ctx.globalCompositeOperation = 'lighter';
                for (let i = 0; i < 18; i++) {
                    ctx.rotate((Math.PI * 2) / 18);
                    const g = ctx.createLinearGradient(0, 0, 1200, 0);
                    g.addColorStop(0, `rgba(255,214,90,${0.25 * k})`);
                    g.addColorStop(1, 'rgba(255,214,90,0)');
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.lineTo(1200, -60);
                    ctx.lineTo(1200, 60);
                    ctx.fill();
                }
                ctx.restore();
            }
            // The wish arrives and becomes the star on the mark.
            const path = bez([-200, H + 100], [W * 0.2, H * 0.3], [W * 0.6, 0], [(T.x ?? W / 2) + 220 * (T.s ?? 1), (T.y ?? 420) - 220 * (T.s ?? 1)]);
            star.update(lt, { path, at: b - 0.6, dur: 0.6, e: ease.inQuad, trail: 0.3, head: lt < b ? 0.8 : 0, fade: lt < b + 0.1 ? 1 : 0 });
            L.update(lt, { x: T.x ?? W / 2, y: T.y ?? 420, s: (T.s ?? 1) * (1 + Math.max(0, lt - b - 1.2) * 0.01), t0: b });
            L.root.style.opacity = lt >= b ? '1' : '0';
            burst.update(lt - b, { x: T.x ?? W / 2, y: T.y ?? 420, R: 1500, rings: 3 });
            tag?.update(lt, { inAt: T.tagline.in - at, style: 'type', stagger: T.tagline.stagger ?? 0.035 });
            // The rescue team on the ridge, as on the title screen (64 px/s, 96 px apart).
            walkers?.forEach((sp, i) => {
                const x = 160 + lt * 64 - i * 96 + 200;
                sp.set('Walk', DIR.E, lt + i * 0.13, x, ridgeY(x, 2) - 6, { scale: 3, opacity: clamp((lt - b) * 3) });
            });
        },
    };
}

export { glow, sparkle, map, prog, image };
