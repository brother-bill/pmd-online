/**
 * The camp's 3D view at chosen walker points (West-road grey-square report,
 * owner playtest 2026-11-15). Boots a BUILT e2e app, picks a camp, opens the
 * plot (it opens in 3D), warps the walker with `placeWalker` and screenshots
 * each point at each camera stop asked for.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   GFX=low STOPS=x,camp3d.camera-turn-left node scripts/probe-camp-3d-points.cjs \
 *       http://localhost:4201 /tmp/out forest '[[378,304],[370,410]]'
 *
 * GFX is a preset name or a whole stored `pmd:graphics` JSON (mode custom).
 * STOPS is a comma list of input bindings pressed before each shot ('x' is
 * none). Not a spec: nothing is asserted.
 */
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(APP, '../../libs/pmd-capture/dist/automation/index.js'));
const BASE = process.argv[2]; const OUT = process.argv[3]; const TERRAIN = process.argv[4] || 'forest';
const POINTS = JSON.parse(process.argv[5] || '[[350,304],[383,312]]');
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 640, height: 360 } });
  const MODE = process.env.GFX || 'high';
  await page.addInitScript(m => { try { localStorage.setItem('pmd:graphics', JSON.stringify(m.startsWith('{') ? JSON.parse(m) : { v: 1, mode: m })); } catch {} }, MODE);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.on('pageerror', e => console.log('pageerror', e.message));
  await auto.bootToHub(page);
  await page.evaluate(async (t) => { const api = window.__pmdTestApi; api.pickTerrain(t); await api.setHomeTier(1); await api.openPlot(); }, TERRAIN);
  await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90000 });
  await page.waitForTimeout(3000);
  const key = await page.evaluate(() => window.__pmdTestApi.inputBindings()['home.view-3d'].keys[0]);
  console.log('key', key, JSON.stringify(await page.evaluate(() => window.__pmdTestApi.campRendererPreference.state())));
  

  await page.waitForTimeout(5000);
  console.log('after', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.campRendererPreference.state())), JSON.stringify(await page.evaluate(() => window.__pmdTestApi.camp3d?.state() ?? null)));
  
  await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300000 });
  console.log(JSON.stringify(await page.evaluate(() => window.__pmdTestApi.plotBase().exits)));
  let i = 0;
  for (const [x, y] of POINTS) {
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [x, y]);
    const f = await page.evaluate(() => window.__pmdTestApi.camp3d.state().frames);
    await page.waitForFunction(n => window.__pmdTestApi.camp3d.state().frames > n + 4, f, { timeout: 300000 });
    for (const stopKey of (process.env.STOPS || 'x').split(',')) {
      if (stopKey !== 'x') {
        const k = await page.evaluate(n => window.__pmdTestApi.inputBindings()[n].keys[0], stopKey);
        await page.keyboard.press(k);
        const f2 = await page.evaluate(() => window.__pmdTestApi.camp3d.state().frames);
        await page.waitForFunction(n => window.__pmdTestApi.camp3d.state().frames > n + 4, f2, { timeout: 300000 });
      }
      const st = await page.evaluate(() => window.__pmdTestApi.camp3d.state());
      await page.screenshot({ timeout: 280000, path: `${OUT}/${TERRAIN}-${i++}-${x}-${y}-s${st.stop}.png` });
    }
    console.log('shot', x, y, JSON.stringify(await page.evaluate(() => window.__pmdTestApi.camp3d.state())).slice(0, 400));
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
