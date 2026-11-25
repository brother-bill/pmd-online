/**
 * Review stills for #4720 fault 2 (floor and rug rows stand their model, or
 * nothing). Boots a BUILT e2e app under SwiftShader, gives the save a
 * tier-2 home on the forest plot, lays `picnic_blanket`, two `weeds` and a
 * `fiber_mat` in the yard through the editor's own store, and shoots the
 * camp at day:
 *
 *  1. `models-camp-pending.png`: the blanket's slot is a placeholder, so
 *     nothing stands for it (no flat picture of a basket); the weeds stand
 *     as the shipped grass clump; the mat is its picture, stretched to its
 *     footprint.
 *  2. `models-camp-shipped.png`: the same yard after a reload with the
 *     blanket's slot "shipped" through the camp's model preview
 *     (`localStorage['pmd:model-preview']`, the placeholder path the e2e
 *     build's `debugHooks` opens) and its file answered by a TEST model
 *     built here (a checkered cloth, a basket and a plate), fitted to the
 *     2x2 footprint under the row's height cap.
 *
 * Then the room: `rug_round` on the floor beside a `cushion` (a placeholder,
 * so nothing), `models-room.png`.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online && pnpm run e2e:serve &
 *   node scripts/stills-flat-models-3d.mjs http://localhost:4201 docs/review/flat-pieces-3d
 *
 * Not a spec: nothing is asserted (the rules are the unit specs',
 * `flat-pieces-3d.spec.ts`). `PROBE_PRESET` picks the preset (default high).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(APP, 'package.json'));
const { chromium } = require(resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(resolve(APP, '../../libs/pmd-shared/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '.';
const PRESET = process.env.PROBE_PRESET || 'high';
const VIEWPORT = { width: 1600, height: 900 };
const YARD = [['picnic_blanket', 1, 4], ['weeds', 4, 4], ['weeds', 5, 5], ['fiber_mat', 4, 6]];
const ROOM = [['rug_round', 3, 4], ['cushion', 6, 4]];

/** The test model: three's exporter wants a FileReader, which Node lacks. */
async function testBlanket() {
    globalThis.FileReader ??= class {
        readAsArrayBuffer(blob) {
            void blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); this.onload?.({ target: this }); });
        }
    };
    const THREE = await import(require.resolve('three'));
    const { GLTFExporter } = await import(require.resolve('three/examples/jsm/exporters/GLTFExporter.js'));
    const root = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0xc8343a, roughness: 0.9 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf2ece0, roughness: 0.9 });
    const n = 6;
    const step = 2 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const tile = new THREE.Mesh(new THREE.BoxGeometry(step, 0.03, step), (i + j) % 2 ? red : cream);
        tile.position.set(-1 + step * (i + 0.5), 0.015, -1 + step * (j + 0.5));
        root.add(tile);
    }
    const wicker = new THREE.MeshStandardMaterial({ color: 0xa0703a, roughness: 1 });
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.55), wicker);
    basket.position.set(-0.35, 0.28, -0.45);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.04, 6, 16, Math.PI), wicker);
    handle.position.set(-0.35, 0.53, -0.45);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.04, 20), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    plate.position.set(0.45, 0.05, 0.3);
    const food = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshStandardMaterial({ color: 0xe0a030 }));
    food.position.set(0.45, 0.13, 0.3);
    root.add(basket, handle, plate, food);
    return Buffer.from(await new GLTFExporter().parseAsync(root, { binary: true }));
}

async function frames(page, view) {
    return page.evaluate(v => window.__pmdTestApi[v]?.state()?.frames ?? 0, view);
}

async function drawn(page, view, count) {
    await page.waitForFunction(v => !!window.__pmdTestApi[v], view, { timeout: 120_000 });
    const from = await frames(page, view);
    await page.waitForFunction(([v, n, c]) => (window.__pmdTestApi[v]?.state()?.frames ?? 0) > n + c, [view, from, count], { timeout: 300_000 });
}

async function place(page, pieces, room) {
    return page.evaluate(async ([pieces, room]) => {
        const api = window.__pmdTestApi;
        const editor = api.homeEditor;
        const out = [];
        for (const [id, x, y] of pieces) {
            await api.addToBag(id, 1);
            if (!(await editor.open())) return ['editor refused to open'];
            for (let i = 0; i < 4 && editor.state().roomId !== room; i++) editor.room(i);
            editor.select(id);
            editor.cursor(x, y);
            const placed = await editor.place();
            out.push(`${id}@${x},${y} → ${placed ? 'placed' : editor.state().announcement}`);
        }
        return out;
    }, [pieces, room]);
}

/** The plot in 3D on the forest at tier 2, the camp drawing at `PRESET` by day, the leader south of the yard, zoomed in. */
async function openCamp(page) {
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(2);
        await api.openPlot();
    });
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
}

async function frameCamp(page) {
    const base = await page.evaluate(() => window.__pmdTestApi.plotBase());
    const origin = base?.yard?.origin;
    if (!origin) throw new Error('no yard origin');
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [origin.x + 3 * 16, origin.y + 8.2 * 16]);
    // The view's hooks are installed again as the editor closes.
    await page.waitForFunction(() => !!window.__pmdTestApi.camp3d, undefined, { timeout: 120_000 });
    await page.evaluate(p => window.__pmdTestApi.camp3d.setPreset(p), PRESET);
    await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay('day'));
    await drawn(page, 'camp3d', 10);
    await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
    for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, -240);
        await drawn(page, 'camp3d', 2);
    }
    await drawn(page, 'camp3d', 12);
}

async function shoot(page, name) {
    const file = join(OUT, name);
    writeFileSync(file, await page.screenshot({ timeout: 280_000 }));
    console.log('wrote', file);
}

mkdirSync(OUT, { recursive: true });
const blanket = await testBlanket();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
try {
    const page = await browser.newPage({ baseURL: BASE, viewport: VIEWPORT });
    // SwiftShader is slow to load the build a second time on a busy box.
    page.setDefaultNavigationTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    let asked = 0;
    // The blanket's file, for the shipped still only: answered with the test model.
    await page.route('**/models/picnic_blanket.glb', route => {
        asked++;
        return route.fulfill({ status: 200, body: blanket, headers: { 'content-type': 'model/gltf-binary', 'access-control-allow-origin': '*' } });
    });

    await auto.bootToHub(page);
    await openCamp(page);
    console.log('yard:', await place(page, YARD, 'yard'));
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    await frameCamp(page);
    console.log('pending:', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.camp3d.state()?.counts ?? null)));
    await shoot(page, 'models-camp-pending.png');

    // The placeholder path: the camp's model preview treats the blanket's slot as shipped.
    await page.evaluate(() => localStorage.setItem('pmd:model-preview', 'picnic_blanket'));
    await auto.bootToHub(page);
    await openCamp(page);
    await frameCamp(page);
    console.log('shipped:', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.camp3d.state()?.counts ?? null)), 'file asked', asked);
    await shoot(page, 'models-camp-shipped.png');
    await page.evaluate(() => localStorage.removeItem('pmd:model-preview'));

    // The room: the round rug stretched to its footprint, the cushion (a placeholder) drawn as nothing.
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await page.waitForTimeout(1000); // a command: ask again in a second, the plot may still be arriving
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 90_000 });
    await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
    console.log('room:', await place(page, ROOM, 'main'));
    await page.waitForFunction(() => window.__pmdTestApi.home3dOverlay.isOpen(), undefined, { timeout: 60_000 });
    await page.evaluate(() => window.__pmdTestApi.homeEditor.cursor(10, 7));
    await page.waitForFunction(() => !!window.__pmdTestApi.home3d, undefined, { timeout: 120_000 });
    await page.evaluate(p => window.__pmdTestApi.home3d.setPreset(p), PRESET);
    await drawn(page, 'home3d', 12);
    await shoot(page, 'models-room.png');
} finally {
    await browser.close();
}
