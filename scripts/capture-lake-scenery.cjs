/**
 * Whiscash Pond's near scenery as 3D models (doc 44 §13): one screenshot of
 * the lake at rest per video preset, Low and High by default, each taken
 * once every model the dressing asked for has answered
 * (`__pmdTestApi.lakeside.modelsSettled()`), with what stood printed beside
 * it (`lakeside.graphics().drawn`: the pieces drawn, the slots whose model
 * is in, and the model files at their tier).
 *
 * Boots a BUILT e2e app with Settings → Video pinned to the preset
 * (`pmd:graphics` in localStorage, written before the app reads it). Not a
 * spec: nothing is asserted. It launches Chromium, so it cannot run in a
 * automated agent job (config/fleet-e2e-guard.mjs's reason holds for any
 * browser); run it from the operator's shell:
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-lake-scenery.cjs http://localhost:4201 /tmp/lake-scenery
 *
 * writes /tmp/lake-scenery-low.png and /tmp/lake-scenery-high.png
 * (`PRESETS=low,medium,high,ultra` for others; W, H and DPR as in
 * capture-lake-chrome.cjs).
 */
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '../..');
const { chromium } = require(path.resolve(ROOT, 'node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(ROOT, 'libs/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '/tmp/lake-scenery';
const W = Number(process.env.W || 1280);
const H = Number(process.env.H || 720);
const PRESETS = (process.env.PRESETS || 'low,high').split(',').map(p => p.trim()).filter(Boolean);
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

(async () => {
    const browser = await chromium.launch({ args: ['--renderer-process-limit=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        for (const preset of PRESETS) {
            const context = await browser.newContext({ baseURL: BASE, viewport: { width: W, height: H }, deviceScaleFactor: Number(process.env.DPR || 1) });
            // The store's own shape (`GraphicsSettingsService`, version 1): the preset pinned, never Auto.
            await context.addInitScript(mode => {
                localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode, limits: { devicePixelRatioCap: 2, fpsCap: 0 } }));
            }, preset);
            const page = await context.newPage();
            page.on('pageerror', e => console.log('pageerror', e.message));
            page.on('crash', () => console.log('renderer crashed'));
            await auto.bootToHub(page, { beats: BEATS });
            await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
            await page.waitForSelector('app-lakeside-view canvas', { timeout: 60_000 });
            await page.waitForFunction(() => Boolean(window.__pmdTestApi.lakeside), null, { timeout: 60_000 });
            await page.evaluate(() => window.__pmdTestApi.lakeside.modelsSettled());
            // Two frames: the instances written after the last model landed are drawn.
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const file = `${OUT}-${preset}.png`;
            await page.screenshot({ path: file });
            const state = await page.evaluate(() => window.__pmdTestApi.lakeside.graphics());
            const drawn = state.drawn;
            console.log(`${preset}: ${file}`);
            console.log(`  preset ${state.preset}, tier ${drawn?.models.tier}, scenery ${drawn?.scenery} pieces`, JSON.stringify(drawn?.dressing));
            console.log(`  files: ${(drawn?.models.files ?? []).map(f => `${f.id}@${f.tier}`).join(', ')}`);
            await context.close();
        }
    } finally {
        await browser.close();
    }
})();
