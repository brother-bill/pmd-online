/**
 * Kyogre, out in a storm sea (`v-town-v7`, owner 2026-11-22: "we should
 * also have a kyogre ... with the rayquaza groudon"). The third of the
 * weather trio, on the song's next long note after Groudon's roar: it
 * dissolves in over the heat Groudon leaves, and on `surge` Kyogre rears
 * and the sea heaves up behind it. Everything is a pure function of time.
 */

import { DIR, Sprite, clamp, ease, el, lerp, rng } from '../../engine.js';
import { W, H } from '../../kit.js';

export function kyogre({ at, end, surge, fadeIn = 0.25 }) {
    return M => {
        let S;
        return {
            id: 'kyogre',
            at,
            dur: end - at,
            pre: fadeIn,
            fadeIn,
            preload: Object.values(M.sprites.Kyogre?.anims ?? {}).map(a => a.url),
            async build(root) {
                S = { st: el('div', 'layer', root, { overflow: 'hidden' }) };
                S.st.style.background = 'linear-gradient(180deg, #050b1e 0%, #0b2146 38%, #0d3a66 62%, #0a2a52 100%)';
                // back: the far swell and the wave that rises on the surge
                S.back = el('canvas', 'layer', S.st);
                S.back.width = W;
                S.back.height = H;
                S.bg = S.back.getContext('2d');
                S.glow = el('div', 'layer', S.st, { background: 'radial-gradient(ellipse 620px 300px at 50% 60%, rgba(120,210,255,0.55) 0%, rgba(60,150,255,0.18) 45%, rgba(60,150,255,0) 100%)', mixBlendMode: 'plus-lighter', opacity: '0' });
                S.ky = new Sprite(S.st, M.sprites.Kyogre, { scale: 5, crisp: 5 });
                await S.ky.ready();
                // front: the near swell over its belly, the rain, the spray
                S.front = el('canvas', 'layer', S.st);
                S.front.width = W;
                S.front.height = H;
                S.fg = S.front.getContext('2d');
                S.flash = el('div', 'layer', S.st, { background: '#CFEBFF', opacity: '0' });
                const r = rng(382);
                S.rain = Array.from({ length: 150 }, () => ({ x: r() * (W + 500), y: r() * H, l: 40 + r() * 70, v: 2300 + r() * 1300, a: 0.18 + r() * 0.3 }));
                S.spray = Array.from({ length: 90 }, () => ({ a: -Math.PI * (0.08 + r() * 0.84), v: 520 + r() * 900, s: 5 + Math.floor(r() * 3) * 5, d: r() * 0.12 }));
            },
            update(lt) {
                const t = at + lt;
                const run = lt + fadeIn;
                const u = t - surge;
                const up = u < 0 ? 0 : ease.outCubic(clamp(u / 0.45));
                const settle = u < 0 ? 0 : 1 - Math.exp(-u * 3);
                // a swell: a band of water whose top edge is two sines, in 5 px steps
                const swell = (g, base, amp, speed, phase, top, bottom) => {
                    const gr = g.createLinearGradient(0, base - amp, 0, H);
                    gr.addColorStop(0, top);
                    gr.addColorStop(1, bottom);
                    g.fillStyle = gr;
                    g.beginPath();
                    g.moveTo(0, H);
                    for (let x = 0; x <= W; x += 10) {
                        const y = base + Math.sin(x / 210 + run * speed + phase) * amp + Math.sin(x / 83 - run * speed * 1.7 + phase * 2) * amp * 0.35;
                        g.lineTo(x, Math.round(y / 5) * 5);
                    }
                    g.lineTo(W, H);
                    g.closePath();
                    g.fill();
                };
                const b = S.bg;
                b.setTransform(1, 0, 0, 1, 0, 0);
                b.clearRect(0, 0, W, H);
                swell(b, 470, 16, 1.6, 0, '#12406f', '#0b2a55');
                // the wave behind it: heaves up on the surge, hangs, sinks a little
                const wave = up * (1 - 0.25 * settle);
                if (wave > 0.001) {
                    const crest = lerp(560, 150, wave);
                    const gr = b.createLinearGradient(0, crest, 0, 640);
                    gr.addColorStop(0, '#bfe9ff');
                    gr.addColorStop(0.06, '#4fa8e8');
                    gr.addColorStop(0.45, '#17569a');
                    gr.addColorStop(1, '#0d3a66');
                    b.fillStyle = gr;
                    b.beginPath();
                    b.moveTo(0, H);
                    for (let x = 0; x <= W; x += 10) {
                        const dx = (x - W / 2) / (W / 2);
                        const y = crest + dx * dx * 260 + Math.sin(x / 120 + run * 5) * 12;
                        b.lineTo(x, Math.round(y / 5) * 5);
                    }
                    b.lineTo(W, H);
                    b.closePath();
                    b.fill();
                }
                swell(b, 560, 20, 2.1, 1.3, '#17569a', '#0d3a66');

                // Kyogre: riding the swell, rears on the surge, lit from under
                const bob = Math.sin(run * 2.6) * 10;
                const ky = lerp(690, 600, up) + bob * (1 - 0.6 * up);
                const lit = u < 0 ? 0 : Math.exp(-u * 4);
                const filter = `brightness(${(0.82 + 0.5 * lit).toFixed(3)}) drop-shadow(0 0 ${Math.round(10 + 22 * lit)}px rgba(120,210,255,${(0.4 + 0.5 * lit).toFixed(3)}))`;
                if (u >= 0 && u < 0.5) S.ky.set('Shoot', DIR.S, u * 0.85, W / 2, ky, { once: true, filter });
                else S.ky.set('Idle', DIR.S, run, W / 2, ky, { filter });
                S.glow.style.opacity = String(0.35 + 0.65 * lit);

                const f = S.fg;
                f.setTransform(1, 0, 0, 1, 0, 0);
                f.clearRect(0, 0, W, H);
                swell(f, 735, 22, 2.6, 2.4, '#1d66ad', '#0b2a55');
                swell(f, 860, 26, 3.1, 4.1, '#17569a', '#081d3d');
                // spray thrown up from the water line on the surge
                if (u >= 0 && u < 1.1) {
                    for (const s of S.spray) {
                        const v = u - s.d;
                        if (v <= 0) continue;
                        const x = W / 2 + Math.cos(s.a) * s.v * v * 0.9;
                        const y = 720 + Math.sin(s.a) * s.v * v + 900 * v * v;
                        if (y > 760) continue;
                        f.fillStyle = `rgba(215,242,255,${(0.9 * clamp(1 - v / 1.0)).toFixed(3)})`;
                        f.fillRect(Math.round(x / 5) * 5, Math.round(y / 5) * 5, s.s, s.s);
                    }
                }
                // rain, driven down-left
                f.lineWidth = 3;
                for (const d of S.rain) {
                    const x = (((d.x - run * d.v * 0.32) % (W + 500)) + W + 500) % (W + 500) - 250;
                    const y = (d.y + run * d.v) % H;
                    f.strokeStyle = `rgba(190,225,255,${d.a})`;
                    f.beginPath();
                    f.moveTo(x, y);
                    f.lineTo(x - d.l * 0.32, y + d.l);
                    f.stroke();
                }
                S.flash.style.opacity = String(u < 0 ? 0 : 0.45 * Math.exp(-u * 12));
            },
        };
    };
}
