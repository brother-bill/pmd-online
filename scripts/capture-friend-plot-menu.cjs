/**
 * The camp's road sign and its Friend plots menu (owner 2026-11-24: one
 * signpost on a camp, not four). Boots a BUILT e2e app with the High video
 * preset (`pmd:graphics`) and the camp renderer in 3D, opens the plot on
 * `terrain`, stands the leader just below the road sign, and screenshots the
 * camp. Then it presses the walk-up key on the sign and, where the menu
 * offers "Friend plots", picks it and screenshots the slot list (a build
 * from before the fold has no such row, and the script says so).
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-friend-plot-menu.cjs http://localhost:4201 <outDir> <label> [terrain] [WxH]
 *
 * Writes `<outDir>/<label>-<terrain>-camp.png` and, with the row,
 * `<outDir>/<label>-<terrain>-plots-menu.png`. Evidence only: nothing is
 * asserted beyond what it waits on.
 */
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(APP, '../../libs/pmd-shared/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || '.');
const LABEL = process.argv[4] || 'shot';
const TERRAIN = process.argv[5] || 'forest';
const [W, H] = (process.argv[6] || '1600x900').split('x').map(Number);
const LONG = Number(process.env.CAPTURE_WAIT_MS) > 0 ? Number(process.env.CAPTURE_WAIT_MS) : 600_000;

const INIT = `try {
    localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high' }));
    localStorage.setItem('pmd:camp-renderer-v2', '3d');
    localStorage.setItem('pmd:home-renderer', '2d');
} catch {}`;

const frames = page => page.evaluate(() => window.__pmdTestApi.camp3d?.state()?.frames ?? 0);
async function drawn(page, count) {
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > n + c, [from, count], { timeout: LONG });
}

(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: W, height: H } });
    await page.addInitScript(INIT);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await auto.bootToHub(page);
    await page.evaluate(async terrain => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
            await api.setHomeTier(1);
        });
        api.pickTerrain(terrain);
        await api.openPlot();
    }, TERRAIN);
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    await page.waitForFunction(() => !!window.__pmdTestApi.plotBase()?.anchors?.sign, undefined, { timeout: 120_000 });
    await auto.waitForPlayerControl(page);
    const anchors = await page.evaluate(() => window.__pmdTestApi.plotBase().anchors);
    console.log('walk-up anchors', JSON.stringify(Object.keys(anchors)));
    const sign = anchors.sign;
    console.log('road sign at', JSON.stringify(sign), 'leader at', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.playerPos())));
    await page.waitForFunction(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [sign.x, sign.y + 20], { timeout: 60_000 });
    await page.waitForFunction(([x, y]) => {
        const pos = window.__pmdTestApi.playerPos();
        return pos && Math.abs(pos.x - x) < 16 && Math.abs(pos.y - y) < 16;
    }, [sign.x, sign.y + 20], { timeout: 60_000 }).catch(async () => {
        console.log('leader did not land; at', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.playerPos())));
    });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: LONG });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.models?.files ?? []).some(file => file.id === 'sign_crossroads'), undefined, { timeout: 180_000 })
        .catch(() => console.log('the signpost model did not stand'));
    // Out far enough to see every signpost around the road sign, and the connection banner off the picture.
    await page.addStyleTag({ content: 'app-connection-banner, lib-connection-health-banner { visibility: hidden !important; }' });
    await page.mouse.move(W / 2, H / 2);
    for (let i = 0; i < Number(process.env.ZOOM_OUT ?? 3); i++) {
        await page.mouse.wheel(0, 240);
        await drawn(page, 2);
    }
    await drawn(page, 20);
    const counts = await page.evaluate(() => window.__pmdTestApi.camp3d.state()?.counts ?? null);
    console.log('camp3d counts', JSON.stringify(counts));
    await page.screenshot({ path: path.join(OUT, `${LABEL}-${TERRAIN}-camp.png`), timeout: LONG });

    // The road sign's menu, by the plot's own walk-up handler.
    console.log('prompt', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.districtStations()?.prompt ?? null)));
    await page.evaluate(() => window.__pmdTestApi.openDistrictStation('sign'));
    const box = page.locator('.choice-list');
    await box.waitFor({ timeout: 60_000 });
    const rows = await box.locator('.choice-option').allTextContents();
    console.log('road sign menu', JSON.stringify(rows.map(r => r.trim())));
    const plots = box.getByRole('button', { name: 'Friend plots' });
    if (!(await plots.count())) {
        console.log('no Friend plots row in this build');
    } else {
        await plots.focus();
        await page.keyboard.press('Enter');
        await page.locator('.choice-option', { hasText: /plot|Team/ }).first().waitFor({ timeout: 60_000 });
        await page.waitForFunction(() => document.activeElement?.classList.contains('choice-option'), undefined, { timeout: 30_000 });
        const list = await page.locator('.choice-list .choice-option').allTextContents();
        console.log('friend plots list', JSON.stringify(list.map(r => r.trim())));
        await drawn(page, 4);
        await page.screenshot({ path: path.join(OUT, `${LABEL}-${TERRAIN}-plots-menu.png`), timeout: LONG });
        // One slot's sign dialog from the list, so its actions are on record too.
        await page.keyboard.press('Enter');
        const dialog = page.locator('app-friend-plot-sign-dialog');
        await dialog.waitFor({ timeout: 60_000 }).then(async () => {
            const buttons = await dialog.locator('button').allTextContents();
            console.log('sign dialog buttons', JSON.stringify(buttons.map(b => b.trim()).filter(Boolean)));
            await drawn(page, 4);
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${TERRAIN}-plot-sign.png`), timeout: LONG });
        }).catch(() => console.log('no sign dialog opened'));
    }
    console.log('wrote', OUT);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
