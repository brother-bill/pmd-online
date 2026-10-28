/**
 * The Colosseum crowd's frame-time probe (owner 2026-10-27: "it's lagging or
 * they aren't animated that well (very choppy)"). Boots a BUILT app, walks
 * into the arena, and measures:
 *
 * - the opener's bowl at rest (rAF intervals, 6 s);
 * - the Finale (bout 8, card seed 7, 30v30) as an exhibition at 1x with the
 *   presenter's tier pinned `high`, so the crowd stays live: rAF intervals
 *   8 s in, then the presenter's own frame report for the whole bout;
 * - the same bout in the 3D view (rAF, 8 s);
 * - the Finale bowl at rest after the bout, 2D then 3D (2 x 10 s each).
 *
 * Screenshots each stage as `<outDir>/<label>-*.jpg` and prints one JSON
 * line. `docs/art/evidence/colosseum-crowd-oct28/README.md` holds the
 * before/after numbers it took.
 *
 *   pnpm exec ng build --configuration e2e --output-path /tmp/pmd-e2e
 *   (cd /tmp/pmd-e2e/browser && python3 -m http.server 4381 --bind 127.0.0.1 &)
 *   node scripts/probe-colosseum-crowd.cjs http://127.0.0.1:4381 <outDir> <label> [width height]
 *
 * The e2e configuration because the production build has no
 * `__pmdTestApi`. Not a spec: the waits are commands to let the stands and
 * the fighters land, and nothing is asserted.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);

const BASE = process.argv[2];
const OUT = process.argv[3];
const LABEL = process.argv[4] ?? 'crowd';
const W = Number(process.argv[5] ?? 2560);
const H = Number(process.argv[6] ?? 1440);
const T = 180_000;

(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    page.on('pageerror', e => console.error('pageerror', e.message));
    const shot = name => page.screenshot({ path: path.join(OUT, `${LABEL}-${name}.jpg`), type: 'jpeg', quality: 72 });
    const scene = key => page.waitForFunction(k => window.__pmdTestApi.currentScene() === k, key, { timeout: T });
    const control = () =>
        page.waitForFunction(
            () => {
                const i = window.__pmdTestApi.walkerInput();
                return !!i && !i.inputLocked && !i.cutsceneActive && !i.uiOpen;
            },
            undefined,
            { timeout: T },
        );
    const frames = ms =>
        page.evaluate(
            ms =>
                new Promise(resolve => {
                    const d = [];
                    let last = performance.now();
                    const end = last + ms;
                    const step = t => {
                        d.push(t - last);
                        last = t;
                        if (t < end) return requestAnimationFrame(step);
                        d.sort((a, b) => a - b);
                        const q = p => d[Math.min(d.length - 1, Math.floor(p * d.length))];
                        resolve({ frames: d.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), mean: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(1) });
                    };
                    requestAnimationFrame(step);
                }),
            ms,
        );
    const crowd = () =>
        page.evaluate(() => {
            const s = window.__pmdTestApi.colosseumState();
            return { crowd: s.crowd, cast: s.crowdCast ?? null, pit: s.pit, zoom: s.zoom, tier: s.tier };
        });

    await page.goto(`${BASE}/?title=0`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__pmdTestApi, undefined, { timeout: T });
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.completeQuiz('Docile', 'Charmander');
        for (const beat of ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro', 'act1.lugia', 'square.dojo']) await api.markStoryBeat(beat);
        api.colosseumGate(true);
    });
    await page.getByRole('option', { name: /^play$/i }).click();
    await scene('HubWorldScene');
    await control();
    await page.evaluate(() => window.__pmdTestApi.openRoad('north'));
    await scene('DistrictNorthScene');
    await control();
    await page.evaluate(() => {
        void window.__pmdTestApi.openDistrictStation('colosseum');
    });
    await scene('ColosseumScene');
    await page.waitForFunction(() => (window.__pmdTestApi.colosseumState()?.crowd ?? 0) > 0, undefined, { timeout: T });
    await page.waitForTimeout(3000); // command: let the stands settle

    const result = { label: LABEL, viewport: `${W}x${H}` };
    result.opener = await crowd();
    result.openerRest = await frames(6000);
    await shot('2d-opener');

    await page.evaluate(() => {
        window.__pmdTestApi.colosseumForceTier('high');
        window.__pmdTestApi.colosseumSpeed(1);
    });
    const bout = page.evaluate(() => window.__pmdTestApi.colosseumExhibition(8, 7));
    await page.waitForFunction(() => window.__pmdTestApi.colosseumState()?.boutRunning, undefined, { timeout: T });
    await page.waitForTimeout(4000); // command: into the bout
    result.finale = await crowd();
    result.finaleBout2d = await frames(8000);
    await page.keyboard.press('j');
    if (await page.getByTestId('colosseum-3d-canvas').waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false)) {
        await page.waitForTimeout(4000); // command: the 3D stands load
        result.finaleBout3d = await frames(8000);
        await page.keyboard.press('j');
    }
    await page.waitForTimeout(15000); // command: the fighters out and fighting
    await shot('2d-finale-bout');
    result.presenter = await bout;

    await page.waitForTimeout(3000); // command: settle
    result.finaleRest2d = [await frames(10000), await frames(10000)];
    await shot('2d-finale-rest');
    await page.keyboard.press('j');
    await page.getByTestId('colosseum-3d-canvas').waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(5000); // command: the 3D stands load
    result.finaleRest3d = [await frames(10000), await frames(10000)];
    await shot('3d-finale-rest');
    console.log(JSON.stringify(result));
    await browser.close();
})().catch(error => {
    console.error('probe failed', error);
    process.exit(1);
});
