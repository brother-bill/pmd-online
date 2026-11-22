/**
 * A full-screen gameplay shot for the intro (`v-town-v7`): one of
 * title-capture's clips, framed clear of the game's HUD and pushed in slowly
 * while it plays. `from` and `to` are [cx, cy, zoom] on the 1920×1080 capture
 * (the point that sits mid-screen, and how far in). It dissolves in over the
 * shot before it (`fadeIn`, the engine's `pre` handle) and, with `fadeOut`,
 * out onto whatever is underneath.
 */

import { clamp, el, lerp } from '../../engine.js';
import { Panel, W, H } from '../../kit.js';

export function shot({ id, at, end, clip, clipIn = 0, rate = 1, from, to = from, fadeIn = 0.22, fadeOut = 0 }) {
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
            },
            update(lt) {
                const run = lt + fadeIn;
                const k = clamp(run / (end - at + fadeIn));
                const cx = lerp(from[0], to[0], k);
                const cy = lerp(from[1], to[1], k);
                const z = lerp(from[2], to[2], k);
                S.p.update({ x: W / 2 - (cx - 0.5) * W * z, y: H / 2 - (cy - 0.5) * H * z, s: z, ct: clipIn + Math.max(0, run) * rate });
            },
        };
    };
}
