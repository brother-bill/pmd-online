/**
 * A full-screen gameplay shot for the intro (`v-town-v7`): one of
 * title-capture's clips, framed clear of the game's HUD and pushed in slowly
 * while it plays. `from` and `to` are [cx, cy, zoom] on the 1920×1080 capture
 * (the point that sits mid-screen, and how far in). It dissolves in over the
 * shot before it (`fadeIn`, the engine's `pre` handle) and, with `fadeOut`,
 * out onto whatever is underneath. `caption` is a line of the game's pixel
 * type along the foot of the shot (owner 2026-11-27: the party shot should
 * say it is multiplayer), in a moment after the shot opens.
 */

import { clamp, el, lerp } from '../../engine.js';
import { Panel, W, H } from '../../kit.js';

export function shot({ id, at, end, clip, clipIn = 0, rate = 1, from, to = from, fadeIn = 0.22, fadeOut = 0, caption = null }) {
    return M => {
        let S;
        return {
            id,
            at,
            dur: end - at,
            pre: fadeIn,
            fadeIn,
            fadeOut,
            async build(root, film) {
                S = { st: el('div', 'layer', root, { background: '#06040C', overflow: 'hidden' }) };
                S.p = new Panel(S.st, film, M, clip, { w: W, h: H });
                Object.assign(S.p.root.style, { left: '0', top: '0', position: 'absolute' });
                if (caption) {
                    const o = 4;
                    const sh = [];
                    for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, -o], [-o, o], [o, o], [0, o + 4], [-o, o + 4], [o, o + 4]]) sh.push(`${dx}px ${dy}px 0 #2A1A33`);
                    S.cap = el('div', 'pixel abs', S.st, {
                        left: '0',
                        width: `${W}px`,
                        top: `92px`,
                        textAlign: 'center',
                        fontSize: "96px",
                        lineHeight: "96px",
                        wordSpacing: '12px',
                        color: '#FFF4DC',
                        textShadow: sh.join(', '),
                        opacity: '0',
                    });
                    S.cap.textContent = caption;
                }
            },
            update(lt) {
                const run = lt + fadeIn;
                const k = clamp(run / (end - at + fadeIn));
                const cx = lerp(from[0], to[0], k);
                const cy = lerp(from[1], to[1], k);
                const z = lerp(from[2], to[2], k);
                S.p.update({ x: W / 2 - (cx - 0.5) * W * z, y: H / 2 - (cy - 0.5) * H * z, s: z, ct: clipIn + Math.max(0, run) * rate });
                if (S.cap) {
                    const a = clamp((lt - 0.08) / 0.14);
                    S.cap.style.opacity = String(a);
                    S.cap.style.transform = `translateY(${(a - 1) * 16}px)`;
                }
            },
        };
    };
}

function captionStyle(top) {
    const o = 4;
    const sh = [];
    for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, -o], [-o, o], [o, o], [0, o + 4], [-o, o + 4], [o, o + 4]]) sh.push(`${dx}px ${dy}px 0 #2A1A33`);
    return {
        left: '0',
        width: `${W}px`,
        top: `${top}px`,
        textAlign: 'center',
        fontSize: '96px',
        lineHeight: '96px',
        wordSpacing: '12px',
        color: '#FFF4DC',
        textShadow: sh.join(', '),
        opacity: '0',
    };
}

/**
 * A line of the game's pixel type held over several shots (owner 2026-11-27:
 * the legendaries should say every generation is in). Listed after the shots
 * it sits on; it eases in, holds across their cuts, and eases out.
 */
export function caption({ id, at, end, text, top = H - 220 }) {
    return () => {
        let cap;
        return {
            id,
            at,
            dur: end - at,
            async build(root) {
                cap = el('div', 'pixel abs', root, captionStyle(top));
                cap.textContent = text;
            },
            update(lt) {
                const a = Math.min(clamp((lt - 0.1) / 0.14), clamp((end - at - lt) / 0.12));
                cap.style.opacity = String(a);
                cap.style.transform = `translateY(${(1 - clamp((lt - 0.1) / 0.14)) * 16}px)`;
            },
        };
    };
}
