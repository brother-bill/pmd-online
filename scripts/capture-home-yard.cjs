/**
 * Home yard captures (owner playtest 2026-10-07: "is the yard supposed to have
 * the same tiling as the room? Shouldn't it have greenery or dirt or look like
 * it's outside?"). Scene-level, not a spec: boots a BUILT app, gives the save a
 * cabin (tier 1), puts a pot, a sign and a hedge in the yard and a chair in the
 * cabin, walks into the house, opens the editor and switches it to the YARD —
 * the pane the owner was looking at — then shoots it in 2D at noon and at
 * night, the cabin beside it for comparison, and the same yard in the 3D view.
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi + __pmdLighting
 *   npx http-server ../../dist/apps/pmd-online-e2e/browser -p 4374 --silent \
 *       --proxy 'http://localhost:4374?' &
 *   node scripts/capture-home-yard.cjs http://localhost:4374 docs/handoffs/<prefix> [terrain]
 *
 * Writes `<prefix>-2d-yard-noon.png`, `<prefix>-2d-yard-night.png`,
 * `<prefix>-2d-cabin.png` and `<prefix>-3d-yard.png`. `terrain` (default
 * forest) is the camp the base stands on. No assertions: run it before and
 * after and look. Playwright is a root workspace dep, required by absolute
 * path per the `verify` skill; the boot is `@singularity/pmd-capture`'s (run
 * `pnpm run build` in `libs/pmd-capture` once in a fresh checkout).
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { bootToHub } = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation'));

const BASE = process.argv[2] || 'http://localhost:4374';
const PREFIX = process.argv[3] || 'home-yard';
const TERRAIN = process.argv[4] || 'forest';

const YARD = [['pot', 1, 1], ['sign', 3, 1], ['hedge', 1, 3]];
const CABIN = [['chair_wood', 2, 2]];

/** Rendered frames: the lighting tick runs in postupdate. */
async function settle(page) {
    for (let i = 0; i < 8; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function scene(page) {
    return page.evaluate(() => window.__pmdTestApi.currentScene());
}

async function waitForScene(page, key) {
    await page.waitForFunction(
        k => window.__pmdTestApi.currentScene() === k && !!window.__pmdTestApi.playerPos(),
        key,
        { timeout: 60_000 },
    );
}

/** Place pieces in one room, through the editor's own store. */
async function place(page, roomId, pieces) {
    return page.evaluate(async ({ roomId, pieces }) => {
        const api = window.__pmdTestApi;
        const editor = api.homeEditor;
        const out = [];
        for (const [id, x, y] of pieces) {
            await api.addToBag(id, 1);
            if (!(await editor.open())) return ['editor refused to open'];
            for (let i = 0; i < 4 && editor.state().roomId !== roomId; i++) editor.room(i);
            editor.select(id);
            editor.cursor(x, y);
            const placed = await editor.place();
            out.push(`${id}@${x},${y} → ${placed ? 'placed' : editor.state().announcement}`);
            editor.close();
        }
        return out;
    }, { roomId, pieces });
}

/** Switch the open editor to a room by id. */
async function showRoom(page, roomId) {
    await page.evaluate(id => {
        const editor = window.__pmdTestApi.homeEditor;
        for (let i = 0; i < 4 && editor.state().roomId !== id; i++) editor.room(i);
    }, roomId);
}

const HIDE_DOM = 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }';

async function shoot(page, file) {
    await settle(page);
    const style = await page.addStyleTag({ content: HIDE_DOM });
    await settle(page);
    await page.screenshot({ path: file });
    await style.evaluate(node => node.remove());
    console.log('wrote', file);
}

(async () => {
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 960 } });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    await bootToHub(page);

    await page.evaluate(async terrain => {
        const api = window.__pmdTestApi;
        await api.setHomeTier(1);
        await api.pickTerrain(terrain);
    }, TERRAIN);
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await waitForScene(page, 'PlotScene');
    console.log('yard:', await place(page, 'yard', YARD));
    console.log('cabin:', await place(page, 'main', CABIN));

    for (let i = 0; i < 30 && (await scene(page)) !== 'HomeRoomScene'; i++) {
        await page.evaluate(() => window.__pmdTestApi.openPlotHouse());
        await page.waitForTimeout(1000); // COMMAND: the door's fade before asking again.
    }
    await waitForScene(page, 'HomeRoomScene');
    await page.waitForTimeout(2000); // COMMAND: the room's fade-in and its swatch atlases.

    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await page.evaluate(() => window.__pmdLighting.setHour(12));
    await showRoom(page, 'main');
    await page.waitForTimeout(1500); // COMMAND: a restage, and the residents standing back up.
    await shoot(page, `${PREFIX}-2d-cabin.png`);

    await showRoom(page, 'yard');
    await page.waitForTimeout(1500); // COMMAND: a restage onto the yard's grid.
    await shoot(page, `${PREFIX}-2d-yard-noon.png`);
    await page.evaluate(() => window.__pmdLighting.setHour(22));
    await shoot(page, `${PREFIX}-2d-yard-night.png`);
    await page.evaluate(() => window.__pmdLighting.setHour(12));

    // The same yard in 3D, through the editor's own toggle.
    await page.evaluate(() => window.__pmdTestApi.home3dOverlay.enable());
    await page.getByRole('button', { name: '3D view', exact: true }).click();
    await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state().frames ?? 0) > 30, undefined, { timeout: 60_000 });
    await page.waitForTimeout(2000); // COMMAND: the CDN pictures landing on their planes.
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    await dialog.screenshot({ path: `${PREFIX}-3d-yard.png` });
    console.log('wrote', `${PREFIX}-3d-yard.png`);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
