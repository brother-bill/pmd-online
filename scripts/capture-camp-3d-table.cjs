/**
 * The 3D yard's table height and tabletop seat (owner playtest 2026-11-20:
 * furniture stood too tall next to Pokémon, and a candle on a table drew
 * flat). Boots a BUILT e2e app, gives the save a tier-2 home (a 7×7 yard,
 * with open ground in front of the house), opens the plot (it opens in 3D),
 * places a driftwood table and a candle on it in the yard through the
 * editor's own store, stands the leader beside the table, zooms in and
 * screenshots the camp view at 2560×1440.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-camp-3d-table.cjs http://localhost:4201 /tmp/out [terrain]
 *
 * Writes `<out>/camp-3d-table-<terrain>.png` (`ZOOM` wheel steps in, default
 * 4). Not a spec: nothing is asserted (the
 * heights are `furniture-3d-heights.spec.ts`'s).
 */
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(APP, '../../libs/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '.';
const TERRAIN = process.argv[4] || 'forest';
/** Yard cells: the 2×2 table's top-left, south of the house's front wall, and the candle on its front-right cell. */
const TABLE = { x: 4, y: 5 };

async function place(page, pieces) {
    return page.evaluate(async pieces => {
        const api = window.__pmdTestApi;
        const editor = api.homeEditor;
        const out = [];
        for (const [id, x, y] of pieces) {
            await api.addToBag(id, 1);
            if (!(await editor.open())) return ['editor refused to open'];
            for (let i = 0; i < 4 && editor.state().roomId !== 'yard'; i++) editor.room(i);
            editor.select(id);
            editor.cursor(x, y);
            const placed = await editor.place();
            out.push(`${id}@${x},${y} → ${placed ? 'placed' : editor.state().announcement}`);
            editor.close();
        }
        return out;
    }, pieces);
}

const frames = page => page.evaluate(() => window.__pmdTestApi.camp3d?.state()?.frames ?? 0);
async function drawn(page, count) {
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > n + c, [from, count], { timeout: 300_000 });
}

(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 2560, height: 1440 } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await auto.bootToHub(page);
    await page.evaluate(async terrain => {
        const api = window.__pmdTestApi;
        api.pickTerrain(terrain);
        await api.setHomeTier(2);
        await api.openPlot();
    }, TERRAIN);
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    console.log('yard:', await place(page, [['driftwood_table', TABLE.x, TABLE.y], ['candle', TABLE.x + 1, TABLE.y + 1]]));
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
    const base = await page.evaluate(() => window.__pmdTestApi.plotBase());
    const origin = base?.yard?.origin;
    console.log('yard origin', JSON.stringify(origin));
    if (origin) {
        // The leader two cells east of the table: beside it, and clear of its top.
        const moved = await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [origin.x + (TABLE.x + 4) * 16, origin.y + (TABLE.y + 1.5) * 16]);
        console.log('walker placed', moved, JSON.stringify(await page.evaluate(() => window.__pmdTestApi.playerPos())));
    }
    await drawn(page, 10);
    // Closer in than the follow's default, the table and the leader filling the middle of the frame.
    await page.mouse.move(1280, 720);
    for (let i = 0; i < Number(process.env.ZOOM ?? 4); i++) {
        await page.mouse.wheel(0, -240);
        await drawn(page, 2);
    }
    await drawn(page, 30);
    if (process.env.DEBUG) {
        const state = await page.evaluate(() => window.__pmdTestApi.camp3d.state());
        delete state.graphics;
        console.log('camp3d', JSON.stringify(state).slice(0, 4000));
        console.log('base', JSON.stringify(base).slice(0, 1500));
    }
    const file = path.join(OUT, `camp-3d-table-${TERRAIN}.png`);
    await page.screenshot({ path: file, timeout: 280_000 });
    console.log('wrote', file);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
