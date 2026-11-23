/**
 * Sudowoodo's stall on the base (owner playtest 2026-11-21: "a 3d stand and
 * sudowoodo standing behind"). Boots a BUILT e2e app, opens the west road,
 * stands the camp on `terrain`, puts the leader in front of the counter so
 * the Wares prompt is up, and screenshots the camp in 3D (zoomed in on the
 * stand), then presses J for the 2D camp and screenshots that too. With
 * `square`, it also screenshots the square where the stall used to stand.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-wares-stall.cjs http://localhost:4201 /tmp/out [terrain] [WxH] [square]
 *
 * Writes `<out>/wares-<terrain>-3d-<W>x<H>.png`, `…-2d-…png` and
 * `square-<W>x<H>.png`. With `TOUCH=1` the page is a phone (`isMobile` and
 * `hasTouch`, so `(hover: none) and (pointer: coarse)` holds and the camp
 * draws its compact touch panel), the zoom is the panel's own Zoom in
 * button, tapped, and the files are `…-touch-…png`. Not a spec: nothing is asserted beyond what it
 * waits on (the behavior is `e2e/tests/wares-shelves.spec.ts`'s).
 */
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(APP, '../../libs/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '.';
const TERRAIN = process.argv[4] || 'forest';
const [W, H] = (process.argv[5] || '2560x1440').split('x').map(Number);
const SQUARE = process.argv[6] === 'square';
const TOUCH = process.env.TOUCH === '1';

const frames = page => page.evaluate(() => window.__pmdTestApi.camp3d?.state()?.frames ?? 0);
async function drawn(page, count) {
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > n + c, [from, count], { timeout: 300_000 });
}

(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: W, height: H }, ...(TOUCH ? { isMobile: true, hasTouch: true } : {}) });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await auto.bootToHub(page);
    const size = `${TOUCH ? 'touch-' : ''}${W}x${H}`;
    if (SQUARE) {
        // The east road's south verge, where the stall stood: the leader on the spot it stood on.
        await auto.waitForChatLayer(page);
        await auto.waitForPlayerControl(page);
        await page.evaluate(() => window.__pmdTestApi.placeWalker(856, 470));
        await page.waitForFunction(() => {
            const pos = window.__pmdTestApi.playerPos();
            return pos && Math.abs(pos.x - 856) < 4 && Math.abs(pos.y - 470) < 4;
        }, undefined, { timeout: 30_000 });
        await page.waitForFunction(() => window.__pmdTestApi.hubStations()?.promptReady, undefined, { timeout: 30_000 }).catch(() => undefined);
        console.log('square prompt at the old stall:', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.hubStations()?.prompt ?? null)));
        await page.screenshot({ path: path.join(OUT, `square-${size}.png`), timeout: 280_000 });
    }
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
    await page.waitForFunction(() => {
        const wares = window.__pmdTestApi.plotBase()?.wares;
        return wares && wares.back && wares.counter && wares.keeper;
    }, undefined, { timeout: 90_000 });
    const at = await page.evaluate(() => window.__pmdTestApi.plotBase().wares.at);
    console.log('stall at', JSON.stringify(at));
    // Beside the front, not in it: the lens sees Sudowoodo over his counter, and the prompt is still his.
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [at.x + Number(process.env.SIDE ?? -34), at.y + 30]);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt === 'wares', undefined, { timeout: 30_000 });
    console.log('prompt: wares');

    const open3d = await page.evaluate(() => window.__pmdTestApi.campRendererPreference.state().open);
    if (!open3d) await page.keyboard.press('j');
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.models?.files ?? []).some(file => file.id === 'sudowoodo_stand'), undefined, { timeout: 120_000 })
        .catch(() => console.log('the stand model did not stand'));
    if (!TOUCH) await page.mouse.move(W / 2, H / 2);
    for (let i = 0; i < Number(process.env.ZOOM ?? 3); i++) {
        if (TOUCH) await page.locator('app-camp-3d-view .stage-tools button[data-command="zoomIn"]').tap();
        else await page.mouse.wheel(0, -240);
        await drawn(page, 2);
    }
    if (TOUCH) {
        const panel = await page.evaluate(() => [...document.querySelectorAll('app-camp-3d-view .stage-tools button')].map(button => {
            const r = button.getBoundingClientRect();
            return { command: button.getAttribute('data-command'), name: button.getAttribute('aria-label'), text: button.textContent.trim(), w: r.width, h: r.height, x: r.x, y: r.y };
        }));
        console.log('touch panel', JSON.stringify(panel));
        const dock = await page.evaluate(() => [...document.querySelectorAll('app-hud-dock button')].map(button => button.getAttribute('aria-label') || button.textContent.trim()));
        console.log('dock buttons', JSON.stringify(dock));
    }
    await drawn(page, 30);
    const state = await page.evaluate(() => {
        const s = window.__pmdTestApi.camp3d.state();
        return { stand: (s.models?.files ?? []).find(file => file.id === 'sudowoodo_stand') ?? null, actorsShown: s.counts?.actorsShown };
    });
    console.log('camp3d', JSON.stringify(state));
    await page.screenshot({ path: path.join(OUT, `wares-${TERRAIN}-3d-${size}.png`), timeout: 280_000 });

    // The 2D camp: J again, and wait for the view to go.
    await page.keyboard.press('j');
    await page.waitForFunction(() => !window.__pmdTestApi.campRendererPreference.state().open, undefined, { timeout: 60_000 });
    // Square in front of the counter: the 2D camera centers on the walker, and the stall is plain to see.
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [at.x, at.y + 30]);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt === 'wares', undefined, { timeout: 30_000 }).catch(async () => {
        console.log('2D: no Wares prompt', JSON.stringify(await page.evaluate(() => ({
            stations: window.__pmdTestApi.districtStations(), pos: window.__pmdTestApi.playerPos(), scene: window.__pmdTestApi.currentScene(),
        }))));
    });
    await page.screenshot({ path: path.join(OUT, `wares-${TERRAIN}-2d-${size}.png`), timeout: 280_000 });
    console.log('wrote', OUT);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
