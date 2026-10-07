/**
 * Scene-level capture of the home editor (owner playtest 2026-10-07, the
 * declutter): boots a BUILT app, stands in the tier-2 house with two pieces
 * placed, opens the editor as a player who never chose a view, and
 * screenshots the whole game — canvas and UI — in 2D and in 3D, at a
 * desktop and a landscape-phone size. With LABEL "after" it also shoots the
 * first visit (the one-line tip) and the Controls dialog opened by "?" from
 * each view, and prints where focus landed.
 *
 *   pnpm exec ng build --configuration e2e --output-path /tmp/pmd-e2e
 *   (cd /tmp/pmd-e2e/browser && python3 -m http.server 4374 --bind 127.0.0.1 &)
 *   node scripts/capture-home-editor.cjs http://127.0.0.1:4374 <outDir> <before|after>
 *
 * The e2e configuration because the production build has the password gate
 * and no `__pmdTestApi`. Boots through `@singularity/pmd-capture`'s
 * automation (run `pnpm run build` in libs/pmd-capture once). Not a spec.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const auto = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation/index.js'));
const BASE = process.argv[2];
const OUT = process.argv[3];
const LABEL = process.argv[4];
const STOCK = ['chair_wood', 'stump_chair', 'table', 'bed', 'bookshelf', 'lamp', 'rug_round', 'crate', 'pot', 'chest'];
const VIEWPORTS = [
    { tag: 'desktop', width: 1600, height: 900 },
    { tag: 'phone', width: 844, height: 390 },
];
(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (const vp of VIEWPORTS) {
        const page = await browser.newPage({ baseURL: BASE, viewport: { width: vp.width, height: vp.height } });
        page.on('pageerror', e => console.log('pageerror', e.message));
        await auto.bootToHub(page);
        await page.evaluate(async ids => {
            await window.__pmdTestApi.setHomeTier(2);
            for (const id of ids) await window.__pmdTestApi.addToBag(id, 2);
        }, STOCK);
        await auto.enterPlot(page);
        for (let i = 0; i < 60; i++) {
            if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
            await page.waitForTimeout(1000);
        }
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60000 });
        await page.waitForTimeout(1500);
        if (LABEL === 'after') {
            // The first visit on this device: the one-line tip, then '?'.
            await page.evaluate(() => localStorage.removeItem('pmd:home-renderer'));
            await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
            await page.waitForSelector('.controls-hint', { timeout: 15000 });
            await page.waitForTimeout(4000);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-first-visit.png`) });
            await page.keyboard.press('Shift+Slash');
            await page.waitForSelector('app-controls-dialog', { timeout: 15000 });
            await page.waitForTimeout(1200);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-controls-3d.png`) });
            console.log(vp.tag, 'focused:', await page.evaluate(() => document.activeElement?.getAttribute('aria-label')));
            await page.keyboard.press('Escape');
            await page.waitForTimeout(800);
            await page.evaluate(() => window.__pmdTestApi.home3dOverlay.close());
            await page.waitForTimeout(1500);
            await page.keyboard.press('Shift+Slash');
            await page.waitForSelector('app-controls-dialog', { timeout: 15000 });
            await page.waitForTimeout(1200);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-controls-2d.png`) });
            console.log(vp.tag, 'focused:', await page.evaluate(() => document.activeElement?.getAttribute('aria-label')));
            await page.keyboard.press('Escape');
            await page.waitForTimeout(800);
            console.log(vp.tag, 'focus back on:', await page.evaluate(() => document.activeElement?.className));
            await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
            await page.waitForTimeout(800);
        }
        // Place two pieces so the room is not empty.
        await page.evaluate(async () => {
            const e = window.__pmdTestApi.homeEditor;
            await e.open(); e.room(0);
            e.select('table'); e.cursor(3, 3); await e.place();
            e.select('chair_wood'); e.cursor(1, 3); await e.place();
            e.close();
        });
        await page.waitForTimeout(500);
        // A player who has never chosen.
        await page.evaluate(() => localStorage.removeItem('pmd:home-renderer'));
        await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
        await page.waitForSelector('.palette-frame', { timeout: 15000 });
        await page.waitForTimeout(4000);
        const open3d = await page.evaluate(() => window.__pmdTestApi.home3dOverlay.isOpen());
        console.log(vp.tag, 'opened in', open3d ? '3D' : '2D');
        if (open3d) {
            await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state().frames ?? 0) > 5, undefined, { timeout: 30000 }).catch(() => console.log('no 3d frames'));
            await page.waitForTimeout(2500);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-3d.png`) });
            await page.evaluate(() => window.__pmdTestApi.home3dOverlay.close());
            await page.waitForTimeout(2500);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-2d.png`) });
        } else {
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-2d.png`) });
            await page.click('.view-3d');
            await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state().frames ?? 0) > 5, undefined, { timeout: 30000 }).catch(() => console.log('no 3d frames'));
            await page.waitForTimeout(2500);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${vp.tag}-3d.png`) });
        }
        await page.close();
    }
    await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
