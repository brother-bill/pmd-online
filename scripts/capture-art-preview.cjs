/**
 * The art reset's preview capture (2026-12-20): one furnished tier-2 room,
 * shot in 3D (the editor's 3D view) and in 2D (the room scene), with the
 * shipped art or with a CANDIDATE set served in its place. Evidence only:
 * nothing is asserted, nothing is uploaded.
 *
 * A candidate is a folder: `models/<furniture id>.glb` replaces every tier of
 * that id's model, and `sprites/<baseTexture>.png` replaces that sheet. Both
 * are served through `page.route`, so the game code under test is the
 * shipped code plus the dev-only `art-preview` switch, which the capture
 * sets for every candidate model (no per-model fixes, no grade, file
 * samplers kept: the file is judged as authored).
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-art-preview.cjs <out-dir> [candidate-dir] [--preset high|low] [--layout room|room2]
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { bootToHub } = require('@singularity/pmd-capture/automation');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args.splice(at, 2)[1] : fallback;
};
const PRESET = flag('preset', 'high');
const BASE = flag('base', 'http://localhost:4201');
const LAYOUT = flag('layout', 'room');
const OUT = path.resolve(args[0] || 'art-preview');
const CANDIDATE = args[1] ? path.resolve(args[1]) : null;

/** [furniture id, x, y] in the 12 x 8 main room. */
const LAYOUTS = {
    room: [
        ['bookshelf', 1, 1], ['wardrobe_closet', 3, 1], ['dresser', 6, 1], ['lamp', 9, 1], ['plant_leafy', 11, 1],
        ['bed', 0, 4], ['chair_wood', 3, 4], ['table', 4, 4], ['rustic_stool', 6, 4], ['sofa_cozy', 8, 5], ['plant_leafy', 11, 6],
    ],
};
const ROOM = LAYOUTS[LAYOUT];

const log = (...parts) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...parts);

function candidateFiles(dir) {
    const models = new Map();
    const sprites = new Map();
    if (!dir) return { models, sprites, art: {} };
    const m = path.join(dir, 'models');
    if (fs.existsSync(m)) for (const f of fs.readdirSync(m)) if (f.endsWith('.glb')) models.set(f.slice(0, -4), path.join(m, f));
    const s = path.join(dir, 'sprites');
    if (fs.existsSync(s)) for (const f of fs.readdirSync(s)) if (f.endsWith('.png')) sprites.set(f.slice(0, -4), path.join(s, f));
    const boxes = path.join(dir, 'sprites', 'art-boxes.json');
    const art = fs.existsSync(boxes) ? JSON.parse(fs.readFileSync(boxes, 'utf8')) : {};
    return { models, sprites, art };
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const { models, sprites, art } = candidateFiles(CANDIDATE);
    const init = `try {
        localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: '${PRESET}' }));
        localStorage.setItem('pmd:home-renderer', '2d');
        localStorage.setItem('pmd:art-preview', ${JSON.stringify(JSON.stringify({ ids: [...models.keys()], art }))});
    } catch {}`;
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1600, height: 900 } });
    await context.addInitScript({ content: init });
    if (models.size) {
        await context.route(/\/models\/([a-z0-9_]+)\.(phone|desktop|high)\.glb(\?.*)?$/, async route => {
            const id = /\/models\/([a-z0-9_]+)\./.exec(route.request().url())[1];
            const file = models.get(id);
            if (!file) return route.fallback();
            return route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: fs.readFileSync(file) });
        });
    }
    if (sprites.size) {
        await context.route(/\/objects\/([^/?]+)\.png(\?.*)?$/, async route => {
            const key = decodeURIComponent(/\/objects\/([^/?]+)\.png/.exec(route.request().url())[1]);
            const file = sprites.get(key);
            if (!file) return route.fallback();
            return route.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(file) });
        });
    }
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
    // COMMAND: the room's sheets landing (SwiftShader is slow).
    await page.waitForTimeout(8_000);
    const layers = () => page.evaluate(() => window.__pmdTestApi.view3dLayers());
    if ((await layers()).walk) {
        await page.screenshot({ path: path.join(OUT, `3d-walk-${PRESET}.png`) });
        log(`wrote 3d-walk-${PRESET}.png`);
        await page.keyboard.press('j'); // the room's own 2D switch, as a player presses it
        await page.waitForFunction(() => window.__pmdTestApi.view3dLayers().layer === '2d', undefined, { timeout: 60_000 });
        await page.waitForTimeout(4_000); // COMMAND: the 2D room's sheets settling.
    }
    await page.screenshot({ path: path.join(OUT, '2d-room.png') });
    log('wrote 2d-room.png');
    await page.evaluate(() => window.__pmdTestApi.home3dOverlay.enable());
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await page.getByRole('button', { name: '3D view', exact: true }).first().waitFor({ state: 'attached' });
    if (!(await page.evaluate(() => window.__pmdTestApi.home3dOverlay.isOpen()))) await page.getByRole('button', { name: '3D view', exact: true }).first().click();
    await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state().frames ?? 0) > 30, undefined, { timeout: 600_000 });
    // COMMAND: the models' files landing and the residents standing back up.
    await page.waitForTimeout(20_000);
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    await dialog.screenshot({ path: path.join(OUT, `3d-room-${PRESET}.png`), timeout: 600_000 });
    log(`wrote 3d-room-${PRESET}.png`);
    await browser.close();
})().catch(error => {
    console.error(error);
    process.exit(1);
});
