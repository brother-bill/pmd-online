/**
 * The trailer's extra shots (the intro is built from scenes.js alone).
 * Same contract: `{ id, at, dur, build, update }`, film-second inputs.
 */

import {
    Burst, Chip, DIR, Dialog, KText, PAL, Panel, Sky, W, H,
    canvas, clamp, ease, el, glow, lerp, noise, portrait, renderFloor, rng, shadow, sparkle, spring, sprite, tf,
} from './kit.js';
import { image } from './engine.js';

// The quiz's own table (personality-quiz/game-config.ts nature_to_pokemon,
// first of each pair).
const NATURES = [
    ['HARDY', 'Torchic'], ['DOCILE', 'Charmander'], ['BRAVE', 'Pikachu'], ['JOLLY', 'Totodile'],
    ['IMPISH', 'Piplup'], ['NAIVE', 'Chimchar'], ['TIMID', 'Cyndaquil'], ['HASTY', 'Shinx'],
    ['SASSY', 'Riolu'], ['CALM', 'Chikorita'], ['RELAXED', 'Phanpy'], ['LONELY', 'Bulbasaur'],
    ['QUIRKY', 'Squirtle'], ['QUIET', 'Treecko'], ['RASH', 'Mudkip'], ['BOLD', 'Turtwig'],
];

// ================================================================ quiz

/**
 * "Who will you be?" — the personality quiz as a roulette: thirty partner
 * faces orbit, the centre flips through natures and the starter each one
 * gives, one per beat, and lands.
 * T: { at, end, beats: [t…], land, lines: [{text, in, out, gold}] }
 */
export function quiz(M, T) {
    const at = T.at;
    let swirl, ring, centre, nature, lines, glowC, burst;
    const order = [...NATURES];
    return {
        id: 'quiz',
        at,
        dur: T.end - at,
        build(root) {
            root.style.background = '#1a0f4a';
            swirl = el('div', 'abs', root, {
                width: '3000px', height: '3000px', left: `${W / 2 - 1500}px`, top: `${H / 2 - 1500}px`,
                background: 'repeating-conic-gradient(from 0deg, #2a1a7a 0deg 10deg, #3b2496 10deg 20deg)',
                filter: 'blur(2px)',
            });
            el('div', 'layer', root, { background: 'radial-gradient(circle at 50% 50%, rgba(255,214,130,0.35) 0%, rgba(26,15,74,0) 30%, rgba(11,9,32,0.85) 75%)' });
            ({ ctx: glowC } = canvas(root));
            ring = M.partners.map(n => portrait(root, M, n, 'Happy', 112));
            centre = order.map(([, sp]) => sprite(root, M, sp, 10));
            nature = el('div', 'pixel abs', root, { fontSize: '96px', color: PAL.gold, textShadow: '0 6px 0 #0b0920, 6px 0 0 #0b0920, -6px 0 0 #0b0920, 0 -6px 0 #0b0920' });
            lines = T.lines.map(l => ({ l, k: new KText(root, l.text, { size: l.size ?? 140, gold: !!l.gold, y: l.y ?? 140 }) }));
            burst = new Burst(root, { seed: 51, color: PAL.gold });
        },
        update(lt) {
            swirl.style.transform = `rotate(${lt * 18}deg) scale(${1 + 0.05 * Math.sin(lt)})`;
            const beats = T.beats.map(b => b - at);
            let idx = 0;
            for (let i = 0; i < beats.length; i++) if (lt >= beats[i]) idx = i;
            const land = T.land - at;
            if (lt >= land) idx = 2; // BRAVE → Pikachu
            const since = lt - (lt >= land ? land : beats[idx] ?? 0);
            // Orbit: thirty faces on a tilted ellipse, front ones larger.
            const n = ring.length;
            const spin = lt * 0.35;
            const enter = ease.outExpo(clamp(lt / 0.9));
            ring.forEach((f, i) => {
                const a = (i / n) * Math.PI * 2 + spin;
                const z = Math.sin(a);
                const x = W / 2 + Math.cos(a) * 760 * enter;
                const y = H / 2 + 40 + z * 300 * enter;
                const s = lerp(0.55, 1.05, (z + 1) / 2);
                f.style.transform = `translate(${x - 56}px, ${y - 56}px) scale(${s})`;
                f.style.zIndex = String(Math.round(z * 100) + 100);
                f.style.opacity = String(lerp(0.45, 1, (z + 1) / 2) * clamp(lt * 3));
            });
            // Centre starter.
            glowC.clearRect(0, 0, W, H);
            glow(glowC, W / 2, H / 2 + 20, 380, 'rgba(255,220,140,0.55)');
            centre.forEach((sp, i) => {
                const on = i === idx;
                const pop = on ? spring(since, 3, 0.45) : 0;
                sp.box.style.zIndex = '400';
                sp.set(lt >= land && since < 0.6 ? 'Hop' : 'Idle', DIR.S, lt, W / 2, H / 2 + 120 - (lt >= land ? Math.sin(clamp(since / 0.35) * Math.PI) * 40 : 0), { scale: 10 * pop, opacity: on ? 1 : 0 });
            });
            nature.textContent = order[idx][0];
            nature.style.transform = `translate(${W / 2 - nature.offsetWidth / 2}px, ${H / 2 + 200}px) scale(${spring(since, 3, 0.5)})`;
            nature.style.transformOrigin = '50% 50%';
            nature.style.zIndex = '401';
            for (const { l, k } of lines) {
                k.update(lt, { inAt: l.in - at, outAt: l.out - at, style: l.style ?? 'rise', out: 'up' });
                k.wrap.style.zIndex = '500';
            }
            burst.update(lt - land, { x: W / 2, y: H / 2 + 40, R: 1100 });
        },
    };
}

// ================================================================ partner

/**
 * The partner's wish: a painting, slowly pushed in under warm light, and a
 * dialog window typing the line the story is built on.
 * T: { at, end, painting, who, emotion, speaker, text, textIn }
 */
export function partner(M, T) {
    const at = T.at;
    let img, leak, dlg, motes;
    return {
        id: 'partner',
        at,
        dur: T.end - at,
        build(root) {
            img = el('img', 'abs smooth', root, { width: `${W}px`, height: `${H}px`, objectFit: 'cover' });
            img.src = T.painting;
            leak = el('div', 'layer', root, { background: 'radial-gradient(ellipse at 80% 10%, rgba(255,214,140,0.55), rgba(255,214,140,0) 60%)', mixBlendMode: 'screen' });
            ({ ctx: motes } = canvas(root));
            el('div', 'layer', root, { background: 'linear-gradient(0deg, rgba(11,9,32,0.75) 0%, rgba(11,9,32,0) 45%)' });
            dlg = new Dialog(root, M, { name: T.who, emotion: T.emotion ?? 'Teary-Eyed', speaker: T.speaker, text: T.text, w: 1440, y: 900 });
        },
        update(lt) {
            const d = T.end - at;
            const p = lt / d;
            img.style.transform = `scale(${lerp(1.04, 1.16, ease.inOutSine(clamp(p)))}) translate(${lerp(10, -30, p)}px, ${lerp(0, -12, p)}px)`;
            leak.style.opacity = String(0.6 + 0.4 * Math.sin(lt * 1.3));
            motes.clearRect(0, 0, W, H);
            const r = rng(91);
            for (let i = 0; i < 40; i++) {
                const x = (r() * W + lt * (20 + r() * 40)) % W;
                const y = (r() * H - lt * (10 + r() * 30) + H) % H;
                sparkle(motes, x, y, 3 + r() * 5, '#fff7d6', 0.3 + 0.4 * Math.sin(lt * 2 + i));
            }
            dlg.update(lt, { inAt: T.textIn - at, cps: T.cps ?? 22 });
        },
    };
}

// ================================================================ districts

/**
 * The town is bigger than the square: the districts as cards hung in the
 * night, the camera dollying past, each named.
 * T: { at, end, cards: [{ map, name, at }], title:{text,in,out} }
 */
export function districts(M, T) {
    const at = T.at;
    let sky, cards, title;
    return {
        id: 'districts',
        at,
        dur: T.end - at,
        build(root) {
            sky = new Sky(root, { seed: 61, count: 220 });
            cards = T.cards.map((c, i) => {
                const box = el('div', 'abs', root, { width: '720px', height: '500px', transformOrigin: '50% 50%' });
                const frame = el('div', 'panel', box, { width: '720px', height: '440px', left: '0', top: '0' });
                const im = el('img', '', frame, { width: '100%', height: '100%', objectFit: 'cover' });
                im.src = `/cache/cdn/${c.map}`;
                const chip = new Chip(box, c.name, { size: 48 });
                return { c, box, chip, i };
            });
            if (T.title) title = new KText(root, T.title.text, { size: 120, y: 120, gold: true });
        },
        update(lt) {
            sky.update(lt + 20, { speed: 3 });
            const n = cards.length;
            const cam = ease.inOutSine(clamp(lt / (T.end - at))) * (n - 1);
            cards.forEach(k => {
                const rel = k.i - cam;
                const a = lt - (k.c.at - at);
                const pop = ease.outBack(clamp(a / 0.45), 1.3);
                const x = W / 2 + rel * 640;
                const y = H / 2 + 60 + Math.sin(k.i * 1.7 + lt * 0.8) * 18 + (1 - pop) * 400;
                const ry = rel * -22;
                const s = lerp(1.05, 0.72, Math.min(1, Math.abs(rel)));
                k.box.style.transform = `perspective(1600px) translate3d(${x - 360}px, ${y - 250}px, 0) rotateY(${ry}deg) rotate(${(1 - pop) * 12}deg) scale(${s * pop})`;
                k.box.style.opacity = String(clamp(a * 5));
                k.box.style.zIndex = String(100 - Math.round(Math.abs(rel) * 10));
                k.chip.update(a, { inAt: 0.25, x: 360, y: 472 });
            });
            if (title) title.update(lt, { inAt: T.title.in - at, outAt: T.title.out - at, style: 'rise' });
        },
    };
}

// ================================================================ panels

/**
 * Gameplay on three screens: panels swing in in 3-D one after another,
 * each with its caption; the newest takes the centre.
 * T: { at, end, shots: [{ clip, clipIn, at, caption }] }
 */
export function panels(M, T) {
    const at = T.at;
    let bg, shots;
    return {
        id: 'panels',
        at,
        dur: T.end - at,
        build(root, film) {
            root.style.background = 'linear-gradient(160deg, #241a6a 0%, #0b0920 70%)';
            bg = new Sky(root, { seed: 71, count: 140 });
            shots = T.shots.map((s, i) => ({ s, i, p: new Panel(root, film, M, s.clip, { w: 1120, h: 630 }), cap: new KText(root, s.caption, { size: 110 }) }));
        },
        update(lt) {
            bg.update(lt, { speed: 4 });
            const cur = shots.filter(k => lt >= k.s.at - at).length - 1;
            shots.forEach(k => {
                const a = lt - (k.s.at - at);
                const rel = k.i - Math.max(0, cur);
                const sw = ease.outExpo(clamp(a / 0.55));
                // Newest centre; older ones step back to the left.
                const x = W / 2 + (rel < 0 ? rel * 520 - 120 : lerp(1400, 0, sw));
                const y = 520 + (rel < 0 ? 60 : 0);
                const ry = rel < 0 ? 38 : lerp(-60, -6, sw);
                const s = rel < 0 ? 0.62 : lerp(0.8, 1, sw);
                k.p.update({ x, y, ry, s, ct: k.s.clipIn + Math.max(0, a), opacity: a > 0 ? (rel < -1 ? 0 : 1) : 0, persp: 2200 });
                k.p.root.style.zIndex = String(10 + k.i);
                k.cap.update(lt, { inAt: k.s.at - at + 0.15, outAt: k.s.out !== undefined ? k.s.out - at : (shots[k.i + 1]?.s.at ?? 1e9) - at - 0.1, style: 'slam', y: 940, out: 'fade', outDur: 0.15 });
                k.cap.wrap.style.zIndex = '200';
            });
        },
    };
}

// ================================================================ stats

/**
 * The numbers, each over its own swarm: moves over a grid of real move
 * effects, items raining, IQ skills as gummis. Counts come from the
 * manifest (the registries the wiki reads), never typed.
 * T: { at, end, stats: [{ kind, at, value, label }] }
 */
export function stats(M, T) {
    const at = T.at;
    let layers, nums, labels, burst;
    const fx = Object.entries(M.particles);
    return {
        id: 'stats',
        at,
        dur: T.end - at,
        async build(root) {
            root.style.background = '#0b0920';
            layers = T.stats.map(() => canvas(root));
            nums = T.stats.map(() => el('div', 'display gold-text abs', root, { fontSize: '380px', filter: 'drop-shadow(0 14px 0 rgba(8,6,28,0.7))' }));
            labels = T.stats.map(s => new KText(root, s.label, { size: 140, y: 770 }));
            burst = new Burst(root, { seed: 81, color: PAL.gold });
            this.fxImgs = await Promise.all(fx.map(([, p]) => image(p.url)));
            this.items = await Promise.all(M.items.map(u => image(u)));
        },
        update(lt) {
            T.stats.forEach((st, i) => {
                const a = lt - (st.at - at);
                const end = (T.stats[i + 1]?.at ?? T.end) - at;
                const on = lt >= st.at - at && lt < end;
                const { c, ctx } = layers[i];
                c.style.opacity = on ? '1' : '0';
                nums[i].style.opacity = on ? '1' : '0';
                labels[i].wrap.style.opacity = on ? '1' : '0';
                if (!on) return;
                ctx.clearRect(0, 0, W, H);
                if (st.kind === 'moves') {
                    // A wall of move effects, each playing its own frames.
                    const cols = 12;
                    const rows = 7;
                    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
                        const k = (x * 7 + y * 3) % fx.length;
                        const [, p] = fx[k];
                        const img = this.fxImgs[k];
                        const frames = Math.max(1, Math.round(p.w / p.fw)) * Math.max(1, Math.round(p.h / p.fh));
                        const f = Math.floor((a * 20 + x + y * 2)) % Math.max(1, Math.round(p.w / p.fw));
                        void frames;
                        const sz = 150;
                        const delay = (x + y) * 0.02;
                        const s = ease.outBack(clamp((a - delay) / 0.3), 2);
                        ctx.globalAlpha = 0.55 * clamp((a - delay) / 0.2);
                        ctx.drawImage(img, f * p.fw, 0, p.fw, p.fh, x * 160 + 10 + (sz - sz * s) / 2, y * 160 - 20 + (sz - sz * s) / 2, sz * s, sz * s);
                    }
                    ctx.globalAlpha = 1;
                } else if (st.kind === 'items') {
                    const r = rng(5);
                    for (let k = 0; k < 90; k++) {
                        const img = this.items[k % this.items.length];
                        const x = r() * W;
                        const v = 600 + r() * 700;
                        const y = -100 + ((a + r() * 2) * v) % (H + 200);
                        const s = 56 + r() * 40;
                        ctx.save();
                        ctx.translate(x, y);
                        ctx.rotate((a * (r() - 0.5) * 6) % (Math.PI * 2));
                        ctx.globalAlpha = 0.85;
                        ctx.drawImage(img, -s / 2, -s / 2, s, s);
                        ctx.restore();
                    }
                } else if (st.kind === 'iq') {
                    const gummis = this.items.filter((_, j) => /Gummi/.test(M.items[j]));
                    for (let k = 0; k < 40; k++) {
                        const ang = (k / 40) * Math.PI * 2 + a * 0.8;
                        const rad = 420 + 60 * Math.sin(a * 3 + k);
                        const img = gummis[k % Math.max(1, gummis.length)] ?? this.items[0];
                        const s = 70 * ease.outBack(clamp((a - k * 0.008) / 0.3), 2);
                        ctx.drawImage(img, W / 2 + Math.cos(ang) * rad * 1.5 - s / 2, H / 2 - 40 + Math.sin(ang) * rad * 0.9 - s / 2, s, s);
                    }
                }
                // The number counts up fast, lands, then holds.
                const v = Math.round(st.value * ease.outExpo(clamp(a / 0.6)));
                nums[i].textContent = String(v);
                const ns = lerp(1.3, 1, ease.outExpo(clamp(a / 0.4)));
                nums[i].style.transform = `translate(${W / 2 - nums[i].offsetWidth / 2}px, ${170}px) scale(${ns})`;
                nums[i].style.transformOrigin = '50% 50%';
                labels[i].update(a, { inAt: 0.08, style: 'rise', stagger: 0.025 });
            });
            const hits = T.stats.map(s => lt - (s.at - at)).filter(x => x >= 0);
            burst.update(Math.min(...hits, 9), { x: W / 2, y: 400, R: 1100, rings: 1 });
        },
    };
}

// ================================================================ pit

/**
 * The Pit of 104 Trials: an endless descent through dungeon rings, the
 * floor counter falling past, a shiny legend waiting at the bottom.
 * T: { at, end, word, sub, floorTo, shiny }
 */
export function pit(M, T) {
    const at = T.at;
    let tunnel, rings, counter, word, sub, boss, sparkC;
    const RINGS = 9;
    return {
        id: 'pit',
        at,
        dur: T.end - at,
        async build(root) {
            root.style.background = '#000';
            rings = await Promise.all(M.dungeons.slice(0, RINGS * 3).map((d, i) => renderFloor(M, d.tileset, { cols: 16, rows: 9, seed: 3000 + i })));
            ({ ctx: tunnel } = canvas(root));
            boss = sprite(root, M, T.shiny ?? 'Rayquaza', 6);
            ({ ctx: sparkC } = canvas(root));
            counter = el('div', 'pixel abs', root, { fontSize: '96px', color: PAL.cream, textShadow: '0 6px 0 #000, 6px 0 0 #000, -6px 0 0 #000, 0 -6px 0 #000' });
            word = new KText(root, T.word ?? 'PIT OF 104 TRIALS', { size: 170, y: 170, gold: true });
            sub = new KText(root, T.sub ?? 'ENDLESS - A SHINY LEGEND EVERY 50 FLOORS', { size: 48, cls: 'pixel', y: 300, shadow: false });
        },
        update(lt) {
            const ctx = tunnel;
            ctx.clearRect(0, 0, W, H);
            ctx.imageSmoothingEnabled = false;
            const speed = 1.6;
            const depth = lt * speed;
            // Square rings from far to near, each a band of a different
            // floor with a hole in the middle — a shaft you fall down.
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, W, H);
            for (let k = RINGS; k >= 0; k--) {
                const z = k + 1 - (depth % 1);
                const s = 1.6 / z;
                const w = W * s;
                const h = W * s * 0.62;
                // The hole is exactly the next ring's outside, so the walls
                // are continuous.
                const band = 1 - z / (z + 1);
                const f = rings[(k + Math.floor(depth)) % rings.length];
                ctx.save();
                ctx.beginPath();
                ctx.rect(W / 2 - w / 2, H / 2 - h / 2, w, h);
                ctx.rect(W / 2 - (w * (1 - band)) / 2, H / 2 - (h * (1 - band)) / 2, w * (1 - band), h * (1 - band));
                ctx.clip('evenodd');
                ctx.drawImage(f, W / 2 - w / 2, H / 2 - h / 2, w, h);
                // Depth: far rings sink into the dark.
                ctx.fillStyle = `rgba(0,0,0,${clamp((z - 1) / RINGS) * 0.92})`;
                ctx.fillRect(W / 2 - w / 2, H / 2 - h / 2, w, h);
                ctx.restore();
                ctx.strokeStyle = `rgba(255,214,90,${0.5 * (1 - clamp((z - 1) / RINGS))})`;
                ctx.lineWidth = 3;
                ctx.strokeRect(W / 2 - (w * (1 - band)) / 2, H / 2 - (h * (1 - band)) / 2, w * (1 - band), h * (1 - band));
            }
            ctx.globalAlpha = 1;
            const fl = Math.min(T.floorTo ?? 99, Math.floor(1 + depth * 9));
            counter.textContent = `B${fl}F`;
            counter.style.transform = `translate(${W / 2 - counter.offsetWidth / 2}px, 820px)`;
            // The legend at the bottom, glittering.
            const bs = ease.outBack(clamp((lt - 0.6) / 0.5), 1.6);
            boss.set('Idle', DIR.S, lt, W / 2, 660, { scale: 4.5 * bs, filter: 'drop-shadow(0 0 30px rgba(255,240,170,0.9))' });
            sparkC.clearRect(0, 0, W, H);
            const r = rng(13);
            for (let i = 0; i < 16; i++) {
                const ph = (lt * 1.5 + r()) % 1;
                sparkle(sparkC, W / 2 + (r() - 0.5) * 420, 560 + (r() - 0.5) * 360, 22 * Math.sin(ph * Math.PI), '#fff', bs);
            }
            word.update(lt, { inAt: 0.05, style: 'slam', stagger: 0.018 });
            sub.update(lt, { inAt: 0.4, style: 'type', stagger: 0.02 });
        },
    };
}

// ================================================================ end card

/**
 * The call to action under the logo: where to play, and the fan-project
 * line. Layered over the logo scene.
 * T: { at, end, cta, url, legal }
 */
export function endcard(M, T) {
    const at = T.at;
    let cta, url, legal, cast;
    return {
        id: 'endcard',
        at,
        dur: T.end - at,
        layer: 600,
        build(root) {
            cta = new KText(root, T.cta, { size: 84, y: 780 });
            url = new Chip(root, T.url, { size: 64 });
            legal = el('div', 'pixel abs', root, { fontSize: '32px', color: 'rgba(255,245,222,0.7)' });
            legal.textContent = T.legal;
            cast = ['Pikachu', 'Charmander', 'Squirtle', 'Bulbasaur', 'Chikorita', 'Totodile', 'Cyndaquil', 'Treecko', 'Torchic', 'Mudkip', 'Piplup', 'Turtwig'].map(n => sprite(root, M, n, 4));
        },
        update(lt) {
            cta.update(lt, { inAt: 0, style: 'rise', stagger: 0.02 });
            url.update(lt, { inAt: 0.35, x: W / 2, y: 875 });
            legal.style.transform = `translate(${W / 2 - legal.offsetWidth / 2}px, 1036px)`;
            legal.style.opacity = String(clamp((lt - 0.6) * 3));
            // A parade along the bottom edge.
            cast.forEach((sp, i) => {
                const x = ((i * 170 + lt * 140) % (W + 340)) - 170;
                sp.set('Walk', DIR.E, lt + i * 0.1, x, 1010 + (i % 2) * 4, { scale: 2.5, opacity: clamp(lt * 2) * 0.95 });
            });
        },
    };
}

void noise;
void shadow;
void tf;
