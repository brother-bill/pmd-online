/**
 * Drawn card art for features with no capture — sprites and item icons
 * composed in a little set. Each `(box, M, w, h)` builds into `box` and
 * returns an updater `(lt) => void`.
 */

import { DIR, PAL, canvas, el, glow, sparkle, sprite, shadow } from './kit.js';
import { clamp, ease, image, rng } from './engine.js';

/** Spinda's Café: Spinda at the stove, ingredients arcing into the pot. */
function cook(box, M, w, h) {
    const set = el('div', 'abs', box, {
        width: `${w}px`, height: `${h}px`, overflow: 'hidden', borderRadius: '6px',
        background: 'radial-gradient(ellipse at 50% 70%, #ffcf7a 0%, #e0823a 55%, #7a3415 100%)',
        boxShadow: '0 40px 80px rgba(0,0,0,0.55), 0 0 0 6px rgba(255,245,222,0.92), 0 0 0 12px rgba(11,9,32,0.85)',
    });
    const { ctx } = canvas(set, w, h, 'abs');
    const chef = sprite(set, M, 'Spinda', 4);
    const helper = sprite(set, M, 'Munchlax', 4);
    const icons = M.items.filter(u => /Apple|Seed|Gummi|Medicine|Herb/.test(u)).slice(0, 6);
    const imgs = [];
    for (const u of icons) image(u).then(i => imgs.push(i));
    const r = rng(77);
    const arcs = Array.from({ length: 10 }, (_, i) => ({ t0: i * 0.22, x0: r() < 0.5 ? -20 : w + 20, k: Math.floor(r() * 6) }));
    return lt => {
        ctx.clearRect(0, 0, w, h);
        // Counter and pot.
        ctx.fillStyle = '#5a2b12';
        ctx.fillRect(0, h * 0.72, w, h * 0.28);
        ctx.fillStyle = '#7d4019';
        ctx.fillRect(0, h * 0.72, w, 10);
        const px = w * 0.5;
        const py = h * 0.7;
        ctx.fillStyle = '#2b2b3a';
        ctx.beginPath();
        ctx.ellipse(px, py, 70, 26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3d3d52';
        ctx.fillRect(px - 70, py - 10, 140, 40);
        glow(ctx, px, py - 20, 90, 'rgba(255,240,180,0.6)');
        for (let i = 0; i < 6; i++) {
            const a = lt * 1.4 + i;
            sparkle(ctx, px + Math.sin(a * 2.3) * 50, py - 30 - ((a * 60) % 120), 6, '#fff', 0.7);
        }
        for (const ar of arcs) {
            const a = ((lt - ar.t0) % 2.2 + 2.2) % 2.2;
            const q = clamp(a / 0.8);
            if (q >= 1 || !imgs[ar.k % Math.max(1, imgs.length)]) continue;
            const x = ar.x0 + (px - ar.x0) * q;
            const y = py - 40 - Math.sin(q * Math.PI) * 160;
            ctx.drawImage(imgs[ar.k % imgs.length], x - 24, y - 24, 48, 48);
        }
        shadow(ctx, w * 0.25, h * 0.71, 30);
        shadow(ctx, w * 0.78, h * 0.71, 34);
        chef.set('Idle', DIR.E, lt, w * 0.25, h * 0.7, { scale: 4 });
        helper.set('Idle', DIR.W, lt + 0.3, w * 0.78, h * 0.7, { scale: 4 });
    };
}

export const cardArt = { cook };
void PAL;
void ease;
