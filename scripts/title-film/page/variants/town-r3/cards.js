/**
 * The Job Board insert (round 3): the town's own Job Board fills the frame,
 * and eight notices pin onto it one per beat, each a window onto one thing
 * the game does — the "flipping cards" of round 1's trailer, moved off the
 * night sky the owner rejected and onto the board Pelipper just delivered to.
 *
 *   makeCards({ at, end, beats, exit })  →  an insert factory for makeIntro
 *
 * `at`..`at + 0.55` the board grows out of the Job Board's place in the
 * town (a match cut: same object, same spot); `beats[i]` notice i flips in
 * (rotateY, a pin pops in, settles on a spring); from `exit` a gust takes
 * the notices off to the right one after another and the board shrinks back
 * into the town, which has moved on to dusk underneath. With `exit: null`
 * the insert ends on whatever follows it (the full cut dips to black).
 *
 * Gameplay is title-capture's footage (`M.clips`), drawn by the engine's
 * Panel; COOK has no capture and uses round 1's drawn card.
 */

import { clamp, ease, el, lerp, rng, spring } from '../../engine.js';
import { Panel, W, H } from '../../kit.js';
import { cardArt } from '../../art.js';
import { boardScreenRect } from './core.js';

const INK = '#2A1A33';
const PAPER = '#FBF1D8';
const CW = 404;
const CH = 336;
const WIN = { w: 364, h: 205 };

/**
 * `crop`: [cx, cy, zoom] — the point of the 1920×1080 capture (0..1) that
 * sits in the middle of the notice's window, and how far in. The captures
 * carry the game's letterboxing and fog of war; the crop keeps the action.
 */
export const NOTICES = [
    { word: '104 DUNGEONS', clip: 'dungeon-stormy-sea', clipIn: 0.6, crop: [0.5, 0.5, 1.15] },
    { word: 'PARTY UP', clip: 'mp-dungeon', clipIn: 2.4, crop: [0.43, 0.3, 1.9] },
    { word: 'FISH', clip: 'fishing', clipIn: 0.8, crop: [0.4, 0.55, 1.3] },
    { word: 'DANCE', clip: 'stadium', clipIn: 6.4, crop: [0.5, 0.5, 1.1] },
    { word: 'BUILD', clip: 'home', clipIn: 0.4, crop: [0.4, 0.52, 1.35] },
    { word: 'COOK', art: 'cook' },
    { word: 'SPAR', clip: 'dojo', clipIn: 1.2, crop: [0.5, 0.45, 1.25] },
    { word: 'TRADE', clip: 'post', clipIn: 0.2, crop: [0.5, 0.5, 1.1] },
];

/** Slot centres: two rows of four. */
function slot(i) {
    const col = i % 4;
    const row = (i / 4) | 0;
    return [W / 2 + (col - 1.5) * (CW + 30), row === 0 ? 318 : 744];
}

/** Cork: a warm tan with seeded speckle, drawn once. */
function corkCanvas() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(W / 2, H * 0.45, 100, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, '#D7A970');
    bg.addColorStop(1, '#A9743F');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const r = rng(9031);
    for (let i = 0; i < 9000; i++) {
        const x = r() * W;
        const y = r() * H;
        const s = 2 + r() * 4;
        g.fillStyle = r() < 0.5 ? `rgba(120,72,34,${0.18 + r() * 0.25})` : `rgba(240,200,140,${0.12 + r() * 0.2})`;
        g.fillRect(Math.round(x), Math.round(y), Math.round(s), Math.round(s));
    }
    // the wooden frame: the Job Board prop's own warm brown, an ink edge
    const F = 44;
    g.fillStyle = '#7A4A2A';
    g.fillRect(0, 0, W, F);
    g.fillRect(0, H - F, W, F);
    g.fillRect(0, 0, F, H);
    g.fillRect(W - F, 0, F, H);
    g.fillStyle = '#9C6438';
    g.fillRect(F - 10, F - 10, W - 2 * F + 20, 10);
    g.fillRect(F - 10, F - 10, 10, H - 2 * F + 20);
    g.strokeStyle = INK;
    g.lineWidth = 6;
    g.strokeRect(F - 10, F - 10, W - 2 * F + 20, H - 2 * F + 20);
    g.strokeRect(3, 3, W - 6, H - 6);
    // inner shadow under the frame
    const sh = g.createLinearGradient(0, F, 0, F + 40);
    sh.addColorStop(0, 'rgba(42,26,51,0.35)');
    sh.addColorStop(1, 'rgba(42,26,51,0)');
    g.fillStyle = sh;
    g.fillRect(F, F, W - 2 * F, 40);
    return c;
}

/**
 * `notices` (default NOTICES): `make(box, M)` builds a drawn panel at the
 * film's 760×428 panel size, shown scaled into the notice window.
 * `settle`: the round-3-final landing (a drop onto the pin, no flip) and the
 * exit back INTO the Job Board at `exit` (no gust).
 */
export function makeCards({ at, end, beats, exit = null, notices = NOTICES, settle = false }) {
    return (M, town) => {
        let board;
        let cards;
        return {
            id: 'job-board',
            at,
            dur: end - at,
            preload: [],
            async build(root, film) {
                board = el('div', 'abs', root, { width: `${W}px`, height: `${H}px`, transformOrigin: '0 0' });
                const cork = corkCanvas();
                Object.assign(cork.style, { position: 'absolute', left: '0', top: '0' });
                board.appendChild(cork);
                const r = rng(5150);
                cards = [];
                for (const [i, n] of notices.entries()) {
                    const box = el('div', 'abs', board, { width: `${CW}px`, height: `${CH}px`, transformOrigin: '50% 8%', opacity: '0' });
                    // paper, ink rim, a hard drop like the wordmark's sticker
                    el('div', 'abs', box, { width: `${CW}px`, height: `${CH}px`, background: PAPER, border: `5px solid ${INK}`, borderRadius: '6px', boxSizing: 'border-box', boxShadow: `0 10px 0 rgba(42,26,51,0.45), 0 22px 30px rgba(42,26,51,0.35)` });
                    const win = el('div', 'abs', box, { left: `${(CW - WIN.w) / 2}px`, top: '22px', width: `${WIN.w}px`, height: `${WIN.h}px`, overflow: 'hidden', border: `4px solid ${INK}`, boxSizing: 'content-box', marginLeft: '-4px', background: '#1a1426' });
                    let p = null;
                    let art = null;
                    if (n.clip) {
                        p = new Panel(win, film, M, n.clip, { w: WIN.w, h: WIN.h });
                        Object.assign(p.root.style, { left: '0', top: '0', position: 'absolute' });
                    } else if (n.art) art = cardArt[n.art](win, M, WIN.w, WIN.h);
                    else if (n.make) {
                        const inner = el('div', 'abs', win, { width: '760px', height: '428px', transformOrigin: '0 0', transform: `scale(${(WIN.w / 760).toFixed(4)})`, overflow: 'hidden' });
                        art = await n.make(inner, M);
                    }
                    const label = el('div', 'display abs', box, {
                        left: '0',
                        top: `${WIN.h + 36}px`,
                        width: `${CW}px`,
                        textAlign: 'center',
                        fontSize: n.word.length > 8 ? '50px' : '60px',
                        lineHeight: '64px',
                        fontWeight: '800',
                        fontStretch: '80%',
                        color: INK,
                        letterSpacing: '0.01em',
                    });
                    label.textContent = n.word;
                    // the pin
                    el('div', 'abs', box, { left: `${CW / 2 - 13}px`, top: '-12px', width: '26px', height: '26px', borderRadius: '50%', background: 'radial-gradient(circle at 38% 35%, #FF8A7A 0 20%, #D9353A 55%, #8A1A24 100%)', border: `3px solid ${INK}`, boxShadow: '0 4px 0 rgba(42,26,51,0.5)' });
                    cards.push({ n, box, p, art, at: beats[i], tilt: (r() - 0.5) * 6, gust: r() });
                }
            },
            update(lt) {
                const t = at + lt;
                // the board: out of the Job Board's own rect in the town (at
                // the camera's position right now), back into it on exit
                const [bx, by, bw] = town.boardScreenRect ? town.boardScreenRect(t) : boardScreenRect(town, t);
                const grow = ease.inOutCubic(clamp(lt / 0.55));
                const shrink = exit == null ? 0 : ease.inOutCubic(clamp((t - exit - (settle ? 0 : 0.35)) / 0.5));
                const k = grow * (1 - shrink);
                const s = lerp(bw / W, 1, k);
                const x = lerp(bx, 0, k);
                const y = lerp(by + bw * 0.06, 0, k);
                board.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${s.toFixed(5)}, ${lerp((bw * 0.62) / H, 1, k).toFixed(5)})`;
                board.style.opacity = String(clamp(lt / 0.2) * (exit == null ? 1 : 1 - clamp((t - exit - (settle ? 0.4 : 0.7)) / 0.15)));
                for (const [i, c] of cards.entries()) {
                    const a = t - c.at;
                    if (a < 0) {
                        c.box.style.opacity = '0';
                        continue;
                    }
                    const [cx, cy] = slot(i);
                    if (settle) {
                        // dropped onto its pin: down 36 px with the shadow
                        // closing in, the tilt settling — no flip
                        const p = ease.outCubic(clamp(a / 0.38));
                        const rot = lerp(c.tilt * 2.4, c.tilt, ease.outBack(clamp(a / 0.5), 1.2));
                        const y = cy - CH / 2 - (1 - p) * 36;
                        c.box.style.transform = `translate(${(cx - CW / 2).toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${lerp(1.06, 1, p).toFixed(4)})`;
                        c.box.style.opacity = String(clamp(a / 0.12));
                        const [ccx, ccy, z] = c.n.crop ?? [0.5, 0.5, 1];
                        c.p?.update({ x: WIN.w / 2 - (ccx - 0.5) * WIN.w * z, y: WIN.h / 2 - (ccy - 0.5) * WIN.h * z, s: z, ct: (c.n.clipIn ?? 0) + a });
                        c.art?.(a);
                        continue;
                    }
                    // flip in on rotateY with a little overshoot, lift and drop onto the pin
                    const flip = (1 - ease.outBack(clamp(a / 0.34), 1.3)) * 88;
                    const sp = spring(a, 2.6, 0.55);
                    const lift = (1 - clamp(sp)) * 26;
                    const sc = lerp(1.18, 1, ease.outCubic(clamp(a / 0.3)));
                    let gx = 0;
                    let gy = 0;
                    let rot = c.tilt * clamp(sp);
                    let op = clamp(a / 0.08);
                    if (exit != null) {
                        // the gust: left to right, the right-hand notices first to go
                        const g = t - exit - (3 - (i % 4)) * 0.05 - (i < 4 ? 0 : 0.04) - c.gust * 0.05;
                        if (g > 0) {
                            const q = ease.inCubic(clamp(g / 0.5));
                            gx = q * 1500;
                            gy = -q * (160 + c.gust * 220);
                            rot += q * (40 + c.gust * 50);
                            op *= 1 - clamp((g - 0.3) / 0.2);
                        }
                    }
                    c.box.style.transform = `perspective(1400px) translate(${(cx - CW / 2 + gx).toFixed(1)}px, ${(cy - CH / 2 - lift + gy).toFixed(1)}px) rotateY(${flip.toFixed(2)}deg) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
                    c.box.style.opacity = String(op);
                    const [ccx, ccy, z] = c.n.crop ?? [0.5, 0.5, 1];
                    c.p?.update({ x: WIN.w / 2 - (ccx - 0.5) * WIN.w * z, y: WIN.h / 2 - (ccy - 0.5) * WIN.h * z, s: z, ct: (c.n.clipIn ?? 0) + a });
                    c.art?.(a);
                }
            },
        };
    };
}
