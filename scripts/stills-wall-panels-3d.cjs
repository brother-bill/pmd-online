/**
 * The wall panels' review stills (#4720, the wall rows): a tier-2 home's
 * main room in the 3D editor with `painting_large` (framed) and
 * `wall_mirror` (framed) on the back wall and `rug_round` on the floor,
 * placed through the editor's own store, at the room's own framing and
 * zoomed in on the wall.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online   (or pnpm run e2e:build)
 *   pnpm run e2e:serve &
 *   node scripts/stills-wall-panels-3d.cjs http://localhost:4201 docs/review/wall-panels-3d [label]
 *
 * Writes `<label>-room.png` and `<label>-room-close.png` at High
 * (`STILLS_PRESET` picks another) under SwiftShader. Not a spec: nothing is
 * asserted (the rules are `home-3d-panel.spec.ts`'s).
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '.';
const LABEL = process.argv[4] || 'after';
const PRESET = process.env.STILLS_PRESET || 'high';
const VIEWPORT = { width: 1600, height: 900 };
const ROOM = [['painting_large', 2, 0], ['wall_mirror', 5, 0], ['rug_round', 3, 3]];

async function drawn(page, count) {
    await page.waitForFunction(() => !!window.__pmdTestApi.home3d, undefined, { timeout: 120_000 });
    const from = await page.evaluate(() => window.__pmdTestApi.home3d.state().frames);
    await page.waitForFunction(([n, c]) => window.__pmdTestApi.home3d.state().frames > n + c, [from, count], { timeout: 300_000 });
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: VIEWPORT });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await auto.bootToHub(page);
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.setHomeTier(2);
        await api.openPlot();
    });
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    for (let i = 0; i < 90; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await page.waitForTimeout(1000); // a command: ask again in a second, the plot may still be arriving
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 180_000 });
    await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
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
            out.push(`${id}@${x},${y} → ${ok ? 'placed' : editor.state().announcement}`);
        }
        return out;
    }, ROOM);
    console.log('room:', placed);
    await page.waitForFunction(() => window.__pmdTestApi.home3dOverlay.isOpen(), undefined, { timeout: 120_000 });
    // The cursor off every piece, so its fill and outline are not drawn over them.
    await page.evaluate(() => window.__pmdTestApi.homeEditor.cursor(9, 6));
    await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
    await page.evaluate(p => window.__pmdTestApi.home3d.setPreset(p), PRESET);
    await drawn(page, 12);
    console.log('state:', JSON.stringify(await page.evaluate(() => {
        const s = window.__pmdTestApi.home3d.state();
        return { furniture: s.furniture, cards: s.cards, boxes: s.boxes, floorDecals: s.floorDecals, wallDecals: s.wallDecals, graphics: s.graphics };
    })));
    fs.writeFileSync(path.join(OUT, `${LABEL}-room.png`), await page.screenshot({ timeout: 280_000 }));
    // Zoomed in on the wall between the two pieces.
    const at = await page.evaluate(() => window.__pmdTestApi.home3d.cellToClient(4, 0));
    if (at) await page.mouse.move(at.x, at.y);
    for (let i = 0; i < 4; i++) {
        await page.mouse.wheel(0, -240);
        await drawn(page, 3);
    }
    await drawn(page, 12);
    fs.writeFileSync(path.join(OUT, `${LABEL}-room-close.png`), await page.screenshot({ timeout: 280_000 }));
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
