/**
 * The scale standard's furnished room (part of #4859; the standard is
 * `docs/design/80-3d-scale-standard.md`): one tier-2 room furnished with a
 * piece of each indoor class (a fence, a bed, a table and its chair and
 * stool, a lamp, a bookshelf, a wardrobe, a fridge, a sofa, a plant), shot
 * in 3D at the High video preset with the leader standing in it, so a
 * before and an after compare each piece against the sprite. Evidence only:
 * nothing is asserted.
 *
 * Boots a BUILT app (the e2e configuration: `__pmdTestApi`), gives the save
 * the tier-2 house, places the pieces through the editor's own store on
 * fixed cells, walks into the house, opens the editor's 3D view (the room
 * keeps its live actors in it, the leader too) and screenshots the dialog
 * after its frames have drawn and the models have landed.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online   # or: pnpm run e2e:build
 *   pnpm run e2e:serve &                                  # http://localhost:4201
 *   node scripts/capture-model-scale-room.cjs http://localhost:4201 <out.png>
 *
 * Playwright is a root workspace dependency, required by absolute path; the
 * boot is `@singularity/pmd-capture`'s (run
 * `pnpm exec turbo run build --filter=@singularity/pmd-capture` once).
 */
const path = require('node:path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const { bootToHub } = require(path.resolve(__dirname, '../../../libs/pmd-shared/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || 'room.png');

/** [furniture id, x, y] in the 12 x 8 room: the back wall pieces on row 1, the rest in front. */
const ROOM = [
    ['bookshelf', 1, 1], ['wardrobe_closet', 3, 1], ['kitchen_fridge', 6, 1], ['lamp', 8, 1], ['fence', 10, 1], ['fence', 11, 1],
    ['bed', 0, 4], ['table', 4, 4], ['chair_wood', 3, 4], ['rustic_stool', 6, 4], ['sofa_cozy', 8, 4], ['plant_leafy', 11, 4],
];
const INIT = `try {
    localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high' }));
    localStorage.setItem('pmd:home-renderer', '2d');
} catch {}`;

const log = (...args) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args);

(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1600, height: 900 } });
    await context.addInitScript({ content: INIT });
    const page = await context.newPage();
    page.on('pageerror', error => log('pageerror', error.message));
    await bootToHub(page);
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(2);
    });
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), undefined, { timeout: 90_000 });
    const placed = await page.evaluate(async pieces => {
        const api = window.__pmdTestApi;
        const editor = api.homeEditor;
        const out = [];
        for (const [id, x, y] of pieces) {
            await api.addToBag(id, 1);
            if (!(await editor.open())) return ['editor refused to open'];
            for (let i = 0; i < 4 && editor.state().roomId !== 'main'; i++) editor.room(i);
            editor.select(id);
            editor.cursor(x, y);
            const ok = await editor.place();
            out.push(`${id}@${x},${y} ${ok ? 'placed' : editor.state().announcement}`);
            editor.close();
        }
        return out;
    }, ROOM);
    log('room:', placed.join('; '));
    for (let i = 0; i < 60 && (await page.evaluate(() => window.__pmdTestApi.currentScene())) !== 'HomeRoomScene'; i++) {
        await page.evaluate(() => window.__pmdTestApi.openPlotHouse());
        await page.waitForTimeout(1000); // COMMAND: the door's fade before asking again.
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene' && !!window.__pmdTestApi.playerPos(), undefined, { timeout: 60_000 });
    await page.evaluate(() => window.__pmdTestApi.home3dOverlay.enable());
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    // The editor may open straight into 3D (the overlay then covers its own toggle); else its toggle opens it.
    await page.getByRole('button', { name: '3D view', exact: true }).first().waitFor({ state: 'attached' });
    if (!(await page.evaluate(() => window.__pmdTestApi.home3dOverlay.isOpen()))) await page.getByRole('button', { name: '3D view', exact: true }).first().click();
    await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state().frames ?? 0) > 30, undefined, { timeout: 600_000 });
    // COMMAND: the models' files landing and the residents standing back up (SwiftShader is slow).
    await page.waitForTimeout(20_000);
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    await dialog.screenshot({ path: OUT, timeout: 600_000 });
    log('wrote', OUT);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
