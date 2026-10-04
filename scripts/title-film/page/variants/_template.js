/**
 * A round-2 variation: one file, three exports (see main.js `loadVariant`).
 *
 *   intro(M, cut)  → { scenes, impacts, preload }   the 19.0 s film (cut `v-<key>`)
 *   title(M, cut)  → { scenes, impacts, preload }   the title screen idling (cut `v-<key>-title`)
 *   wordmark(stage, M)                               the logo, settled, for `render.mjs intro --logo <key>`
 *
 * `M` is film-cache/manifest.json (sprites, portraits, maps, tilesets,
 * particles, clips, numbers, dungeons). A scene is
 * `{ id, at, dur, pre?, post?, fadeIn?, fadeOut?, layer?, build(root, film), update(lt, film) }`
 * — see engine.js `Film`. Everything in `update` must be a pure function of
 * `lt` (local seconds): no Math.random, no Date, no accumulated state.
 *
 * Copy this file to `<key>.js`; do not edit shared files (engine.js,
 * kit.js, scenes*.js, cuts.js, main.js, index.html) — put helpers in this
 * file or in `variants/<key>/`.
 */

import { Sprite, DIR, clamp, crisp, crispCanvas, ease, el, image, lerp, noise, rng, spring, tf } from '../engine.js';
import { KText, PAL, W, H, canvas, portrait, renderFloor } from '../kit.js';

export function intro(M) {
    const scenes = [
        {
            id: 'example',
            at: 0,
            dur: 19,
            async build(root) {
                root.style.background = PAL.night;
                this.paint = await crispCanvas(M.maps['feature/main-menu/6.png'], 2);
                root.appendChild(this.paint);
                Object.assign(this.paint.style, { position: 'absolute', left: '0', top: '0', width: `${W}px`, height: `${H}px` });
            },
            update(lt) {
                const s = lerp(1.0, 1.06, ease.inOutSine(clamp(lt / 19)));
                tf(this.paint, { s });
            },
        },
    ];
    return { scenes, impacts: [], preload: [] };
}

export function title(M, cut) {
    return intro(M, cut);
}

export async function wordmark(stage) {
    const t = el('div', 'display abs', stage, { left: '0', top: '330px', width: '1400px', textAlign: 'center', fontSize: '120px', color: '#fff' });
    t.textContent = 'PMD Online';
}

void Sprite; void DIR; void crisp; void image; void noise; void rng; void spring; void KText; void canvas; void portrait; void renderFloor;
