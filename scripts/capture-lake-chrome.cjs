/**
 * Whiscash Pond's lake chrome in the HUD look (owner 2026-11-20): one
 * screenshot per state of the controls drawn over the lake.
 *
 * - `rest`: the pond just opened, the Cast button and the camera strip.
 * - `reel`: a fish on, the reel panel (column, band, meter, state line) and
 *   the action button HELD, which is ngx-ui's aria-pressed look.
 * - `landed`: the result card and the log lines after a landing.
 *
 * Boots a BUILT e2e app and drives the lake through `__pmdTestApi`
 * (`castFishing`, `fishingPress`, `fishingHold`, `fishingAutoReel`,
 * `fishingState`), waiting on the session's phase rather than a clock. Not a
 * spec: nothing is asserted. It launches Chromium, so it cannot run in a
 * automated agent job (config/fleet-e2e-guard.mjs's reason holds for any
 * browser); run it from the operator's shell:
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   W=1280 H=720 DPR=1 node scripts/capture-lake-chrome.cjs http://localhost:4201 /tmp/lake
 *
 * writes /tmp/lake-rest.png, /tmp/lake-reel.png and /tmp/lake-landed.png.
 */
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '../..');
const { chromium } = require(path.resolve(ROOT, 'node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(ROOT, 'libs/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '/tmp/lake';
const W = Number(process.env.W || 1280);
const H = Number(process.env.H || 720);
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

(async () => {
    const browser = await chromium.launch({ args: ['--renderer-process-limit=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        const context = await browser.newContext({
            baseURL: BASE,
            viewport: { width: W, height: H },
            deviceScaleFactor: Number(process.env.DPR || 1),
        });
        const page = await context.newPage();
        page.on('pageerror', e => console.log('pageerror', e.message));
        page.on('crash', () => console.log('renderer crashed'));
        await auto.bootToHub(page, { beats: BEATS });
        await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
        await page.waitForSelector('app-lakeside-view canvas', { timeout: 60_000 });
        const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const phase = name =>
            page.waitForFunction(p => window.__pmdTestApi.fishingState().phase === p, name, { timeout: 60_000 });
        const shot = async state => {
            await frame();
            const file = `${OUT}-${state}.png`;
            await page.screenshot({ path: file });
            console.log(`${state}: ${file}`);
        };
        await page.waitForTimeout(2000); // a command: let the lake draw (and Auto bench) before the first shot
        await shot('rest');

        await page.evaluate(() => window.__pmdTestApi.castFishing());
        await phase('bite');
        await page.evaluate(() => window.__pmdTestApi.fishingPress());
        await phase('reel');
        await page.evaluate(() => window.__pmdTestApi.fishingHold(true));
        await page.waitForSelector('button.lake-action[aria-pressed="true"]', { timeout: 10_000 });
        await shot('reel');

        await page.evaluate(() => {
            window.__pmdTestApi.fishingHold(false);
            window.__pmdTestApi.fishingAutoReel(true);
        });
        await page.waitForSelector('app-lakeside-view .result[data-phase="landed"] .result-name', { timeout: 90_000 });
        await page.evaluate(() => window.__pmdTestApi.fishingAutoReel(false));
        await shot('landed');
    } finally {
        await browser.close();
    }
})();
