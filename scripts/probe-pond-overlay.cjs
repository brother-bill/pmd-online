/**
 * Whiscash Pond: is anything painted over the lake? (Owner report
 * 2026-11-20: "a faint transparent rectangle covers the left half of the
 * screen at full height" with the pond open.)
 *
 * Boots a BUILT e2e app, opens the pond (through the Landing's own door with
 * DOOR=landing, else `openHubStation('pond')`), and for each state asked for
 * (open, log, log-closed, cast) writes a screenshot and prints:
 *
 * - every element AND pseudo-element at least a quarter of the viewport wide
 *   and half of it tall that is rendered (not `display: none`), with what it
 *   paints. `document.elementsFromPoint` is not enough for this: it skips
 *   `pointer-events: none`, which is exactly what a see-through layer over a
 *   game usually carries.
 * - the strongest straight vertical edges in the frame below the bar: the
 *   fraction of rows where column x+1 is lighter (+) or darker (-) than x.
 *   A translucent rectangle's side scores near +-1 at one x; the sun's glow
 *   and the waves stay under ~0.45.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   W=1920 H=1080 DPR=1 DOOR=landing STATES=open,log,log-closed,cast \
 *     HOURS=+12 PRESET=low BENCH_MS=5000 TOUCH=mobile \
 *     node scripts/probe-pond-overlay.cjs http://localhost:4201 /tmp/pond
 *
 * HOURS shifts the page's clock (the lake's sky follows New York time);
 * TOUCH is `1` (a touchscreen laptop) or `mobile`. Not a spec: nothing is
 * asserted.
 *
 * PRESET is the Settings → Video choice the lake opens at: `auto`, `low`,
 * `medium`, `high` or `ultra`. It is written to `localStorage['pmd:graphics']`
 * as `{ v: 1, mode }` before every page load, so `GraphicsSettingsService`
 * restores it at boot (the caps stay at their defaults). It replaces the old
 * QUALITY, which pressed the lake's own Full/Light buttons; those are gone,
 * and the lake reads the Settings → Video store now (`lakeGraphics`).
 *
 * BENCH_MS, once the lake has drawn, prints `__pmdTestApi.lakeside.bench(ms)`
 * (frames, fps, p50/p95/worst frame ms, buffer, draw calls, triangles) and
 * `lakeside.graphics()` (the mode, the preset, and what the scene draws).
 * A Low/High comparison is two runs, `PRESET=low` then `PRESET=high`, with
 * `STATES=open` if the shots are not wanted. Run it on a real GPU, outside an
 * automated agent job: on SwiftShader every preset measures the software rasterizer.
 *
 * What it found on 2026-11-20 (job 6476), headless Chromium on SwiftShader:
 * nothing over the lake in any of those states, at 1280x720, 1280x800 touch,
 * 844x390 DPR 3 mobile, 1920x1080 and 1280x720 DPR 2, by day, dusk and
 * night, Full and Light. The two hidden side panels compute `display: none`.
 *
 * What the "rectangle" was (job 6537, the same day): the lake's own fog.
 * Every camera stop leans left of straight out, and the far bank was a
 * straight strip, so the frame's left half met it nearly twice as far off
 * as its right half and the fog took it to the horizon's near-white. The
 * bank is an arc round the leader now (`FISHING_3D.art.farShoreRadius`,
 * `lakeside-far-bank.spec.ts`). This probe looks for DOM layers and hard
 * edges, so it could not see that; compare the two halves' brightness.
 */
const path = require('node:path');
const fs = require('node:fs');
const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '../..');
const { chromium } = require(path.resolve(ROOT, 'node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const { PNG } = require(path.resolve(ROOT, 'node_modules/.pnpm/pngjs@7.0.0/node_modules/pngjs'));
const auto = require(path.resolve(ROOT, 'libs/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '/tmp/pond';
const W = Number(process.env.W || 1280);
const H = Number(process.env.H || 720);
const STATES = (process.env.STATES || 'open,log,log-closed,cast').split(',');
const PRESETS = ['auto', 'low', 'medium', 'high', 'ultra'];
const PRESET = process.env.PRESET;
const BENCH_MS = process.env.BENCH_MS ? Number(process.env.BENCH_MS) : null;
if (process.env.QUALITY) throw new Error('QUALITY is gone (the lake has no Full/Light buttons now); use PRESET=low|high');
if (PRESET && !PRESETS.includes(PRESET)) throw new Error(`PRESET must be one of ${PRESETS.join(', ')}; got ${PRESET}`);
if (BENCH_MS !== null && !(BENCH_MS > 0)) throw new Error(`BENCH_MS must be a positive number of ms; got ${process.env.BENCH_MS}`);
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

/** Runs in the page: what is rendered over a big share of the viewport. */
function sweep([w, h]) {
    const out = [];
    const name = el => el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].join('.') : '');
    const paints = cs =>
        [cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && `bg=${cs.backgroundColor}`,
         cs.backgroundImage !== 'none' && `bgi=${cs.backgroundImage.slice(0, 50)}`,
         cs.boxShadow !== 'none' && `shadow=${cs.boxShadow.slice(0, 50)}`,
         cs.backdropFilter !== 'none' && `backdrop=${cs.backdropFilter}`,
         cs.outlineStyle !== 'none' && `outline=${cs.outlineStyle}`].filter(Boolean).join(' ');
    for (const el of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width >= w * 0.25 && r.height >= h * 0.5) {
            const trail = [];
            for (let n = el; n && n !== document.body && trail.length < 3; n = n.parentElement) trail.unshift(name(n));
            out.push(`${trail.join(' > ')} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} z=${cs.zIndex} pe=${cs.pointerEvents} op=${cs.opacity} ${paints(cs) || el.tagName === 'CANVAS' && 'canvas' || '(paints nothing)'}`);
        }
        for (const pseudo of ['::before', '::after']) {
            const ps = getComputedStyle(el, pseudo);
            if (ps.content === 'none' || ps.content === 'normal' || ps.display === 'none') continue;
            const pw = parseFloat(ps.width), ph = parseFloat(ps.height);
            const big = (pw >= w * 0.25 && ph >= h * 0.5) || ps.position === 'fixed' || (ps.position === 'absolute' && ps.top !== 'auto' && ps.bottom !== 'auto');
            if (big && paints(ps)) out.push(`${name(el)}${pseudo} pos=${ps.position} ${ps.width}x${ps.height} ${paints(ps)}`);
        }
    }
    return out;
}

/** Strongest straight vertical edges below the bar (see the header). */
function edges(file, barPx) {
    const { width: w, height: h, data } = PNG.sync.read(fs.readFileSync(file));
    const lum = (x, y) => { const i = (y * w + x) * 4; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
    const top = Math.min(h - 1, barPx + 4);
    const scores = [];
    for (let x = 0; x < w - 1; x++) {
        let s = 0;
        for (let y = top; y < h; y++) { const d = lum(x + 1, y) - lum(x, y); s += d > 0.5 ? 1 : d < -0.5 ? -1 : 0; }
        scores.push([x, s / (h - top)]);
    }
    return scores.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 5).map(([x, v]) => `x=${x}:${v.toFixed(2)}`).join(' ');
}

(async () => {
    const browser = await chromium.launch({ args: ['--renderer-process-limit=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        const touch = process.env.TOUCH;
        const context = await browser.newContext({
            baseURL: BASE,
            viewport: { width: W, height: H },
            deviceScaleFactor: Number(process.env.DPR || 1),
            hasTouch: !!touch,
            isMobile: touch === 'mobile',
        });
        const page = await context.newPage();
        page.on('pageerror', e => console.log('pageerror', e.message));
        page.on('crash', () => console.log('renderer crashed'));
        if (process.env.HOURS) {
            await page.addInitScript(offsetMs => {
                const Real = Date;
                globalThis.Date = class extends Real {
                    constructor(...a) { super(...(a.length ? a : [Real.now() + offsetMs])); }
                    static now() { return Real.now() + offsetMs; }
                };
            }, Number(process.env.HOURS) * 3_600_000);
        }
        if (PRESET) {
            await page.addInitScript(mode => {
                localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode }));
            }, PRESET);
        }
        await auto.bootToHub(page, { beats: BEATS });
        if (process.env.DOOR === 'landing') {
            await auto.enterSouth(page);
            // The Landing's arrival (the pond's unlock beat) runs first; the
            // door is answered once the walker is the player's again.
            await auto.waitForPlayerControl(page);
            // Ask ONCE. A save whose pond door is still shut gets Whiscash's
            // "the pond is closed" line in the story box instead, and asking
            // again stacked the pond under that box (and its backdrop).
            await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('pond'));
            const opened = await page.waitForSelector('app-pond-overlay', { timeout: 10_000 }).catch(() => null);
            if (!opened) throw new Error("the Landing's pond door is shut for this save (Whiscash's closed line); use the default door");
        } else {
            await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
        }
        await page.waitForSelector('app-lakeside-view canvas, .lake-unavailable', { timeout: 60_000 });
        const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        await page.waitForTimeout(2000); // a command: let the lake draw (and Auto bench) before the first shot
        if (BENCH_MS !== null) {
            const result = await page.evaluate(async ms => {
                const lake = window.__pmdTestApi.lakeside;
                if (!lake) return null;
                return { graphics: lake.graphics(), bench: await lake.bench(ms) };
            }, BENCH_MS);
            if (!result) throw new Error('no __pmdTestApi.lakeside: the lake is not up (see .lake-unavailable)');
            console.log(`\n== bench ${BENCH_MS}ms (PRESET=${PRESET ?? 'unset'})`);
            console.log('graphics:', JSON.stringify(result.graphics));
            console.log('bench:', JSON.stringify(result.bench));
        }
        const barPx = await page.evaluate(() => Math.round(document.querySelector('app-pond-overlay .bar').getBoundingClientRect().bottom));
        for (const state of STATES) {
            if (state === 'log') await page.getByRole('button', { name: /^log$/i }).click();
            if (state === 'log-closed') await page.getByRole('button', { name: /^close$/i }).first().click();
            if (state === 'cast') {
                await page.getByRole('button', { name: /^cast$/i }).click();
                await page.waitForTimeout(3000); // a command: the line out and settled
            }
            await frame();
            const file = `${OUT}-${state}.png`;
            await page.screenshot({ path: file });
            console.log(`\n== ${state} (${file})`);
            console.log((await page.evaluate(sweep, [W, H])).join('\n'));
            console.log('edges:', edges(file, barPx * Number(process.env.DPR || 1)));
        }
    } finally {
        await browser.close();
    }
})();
