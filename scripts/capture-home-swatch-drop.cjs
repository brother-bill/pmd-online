/**
 * The nine 2D home walls and floors whose sheet is not on the CDN (doc 31
 * §7, #7148 item 5), as a player sees them, on one contact sheet.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-home-swatch-drop.cjs http://localhost:4201 <outDir> before
 *   (change the code, rebuild, serve again)
 *   node scripts/capture-home-swatch-drop.cjs http://localhost:4201 <outDir> after
 *
 * Three pages, each its own save:
 *  - the dome (tier 2) and the hut (tier 3), bare, so each room wears its
 *    structure's default wall and floor: the four `Wall_Home_*` /
 *    `Floor_Home_*` keys, which no picker lists;
 *  - the plain house (tier 2), owning the five swatches named for a strip
 *    that never came (owner 2026-12-21: the two walls retire, the three
 *    floors stay as still tiles) and two
 *    that are on the CDN (tidepool, signal) for contrast. `before` shoots
 *    the Bag's "Wall & floor" list, then the room with each of the five
 *    applied in turn (walls over the house's own floor, then floors under
 *    the last wall), and leaves the save wearing Steam Cave Vents over
 *    Waterfall Pond Shallows. That save lives in a browser profile under
 *    `<outDir>/profile`, and `after` opens THAT save with the new build:
 *    what a player who owns and wears them sees, and the list without them.
 *
 * Writes `<outDir>/<label>.png` (the sheet) and the raw shots under
 * `<outDir>/raw/<label>/`. The 2D room only (`pmd:home-renderer` is `2d`).
 * Not a spec: it waits on the clock for art to arrive, which a spec never may.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const auto = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2];
const OUT = path.resolve(process.argv[3]);
const LABEL = process.argv[4];
if (!BASE || !process.argv[3] || !['before', 'after'].includes(LABEL)) {
    console.error('usage: capture-home-swatch-drop.cjs <baseUrl> <outDir> <before|after>');
    process.exit(2);
}
const RAW = path.join(OUT, 'raw', LABEL);
const PROFILE = path.join(OUT, 'profile');
fs.mkdirSync(RAW, { recursive: true });

const DROPPED = [
    { id: 'swatch_wall_crystalglow', name: 'Crystal Cave Glow', sheet: 'Wall_CrystalCave1' },
    { id: 'swatch_wall_steam', name: 'Steam Cave Vents', sheet: 'Wall_SteamCave' },
    { id: 'swatch_floor_lavaflow', name: 'Magma Cavern Lavaflow', sheet: 'Floor_MagmaCavern2' },
    { id: 'swatch_floor_tide', name: 'Miracle Sea Tide', sheet: 'Floor_MiracleSea' },
    { id: 'swatch_floor_shallows', name: 'Waterfall Pond Shallows', sheet: 'Floor_WaterfallPond' },
];
const KEPT = ['swatch_floor_tidepool', 'swatch_floor_signal'];
const VIEWPORT = { width: 1280, height: 720 };
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** Atlases and sheets arrive after the scene does: let the room redraw. */
const settle = page => page.waitForTimeout(3500);

/**
 * The 2D room. A device that never chose gets 3D by default (and the init
 * script's stored choice does not survive the boot), so a 3D view that came
 * up is closed, which is what the 2D toggle does.
 */
async function force2d(page) {
    for (let i = 0; i < 20; i++) {
        if (!(await page.evaluate(() => window.__pmdTestApi.home3dOverlay.isOpen()))) return;
        await page.evaluate(() => window.__pmdTestApi.home3dOverlay.close());
        await page.waitForTimeout(500);
    }
    throw new Error('the 3D view would not close');
}

async function intoRoom(page) {
    await auto.enterPlot(page);
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await page.waitForTimeout(1000);
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60000 });
    await settle(page);
    await force2d(page);
    await settle(page);
}

/** The room's middle, where the 2D room stands: the canvas less the HUD. */
async function shootRoom(page, name) {
    const file = path.join(RAW, `${name}.png`);
    await page.screenshot({ path: file, clip: { x: 240, y: 60, width: 800, height: 600 } });
    return file;
}

/** The Bag drawer on its "Wall & floor" tab: the 2D picker. */
async function shootPicker(page) {
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await page.waitForFunction(() => window.__pmdTestApi.homeEditor.state().open, undefined, { timeout: 15000 });
    await page.waitForTimeout(1500);
    await force2d(page);
    await page.locator('button.action.bag').first().waitFor({ state: 'visible', timeout: 15000 });
    if (!(await page.evaluate(() => window.__pmdTestApi.homeEditor.state().bag))) {
        await page.locator('button.action.bag').first().click();
    }
    const tab = page.locator('[role="tab"][id*="swatches"]').first();
    await tab.click();
    await page.waitForTimeout(800);
    const pane = page.locator('[role="tabpanel"][id*="swatches"]').first();
    const file = path.join(RAW, 'picker.png');
    const box = await pane.boundingBox();
    // The pane and the tab strip above it, so the tab's name is in the shot.
    const strip = await tab.boundingBox();
    const top = Math.max(0, Math.min(strip.y, box.y) - 8);
    await page.screenshot({
        path: file,
        clip: { x: Math.max(0, box.x - 8), y: top, width: box.width + 16, height: box.y + box.height - top + 8 },
    });
    const rows = await pane.locator('.row-name').allInnerTexts();
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    await page.waitForTimeout(800);
    return { file, rows };
}

async function bareStyle(browser, style) {
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
    await context.addInitScript(() => localStorage.setItem('pmd:home-renderer', '2d'));
    const page = await context.newPage();
    page.on('pageerror', e => console.log('pageerror', e.message));
    await auto.bootToHub(page);
    await page.evaluate(async ({ tier, house }) => {
        await window.__pmdTestApi.setHomeTier(tier);
        await window.__pmdTestApi.setHomeHouse(house);
    }, style);
    await intoRoom(page);
    const file = await shootRoom(page, style.house);
    await context.close();
    return file;
}

async function houseRoom() {
    if (LABEL === 'before') fs.rmSync(PROFILE, { recursive: true, force: true });
    else if (!fs.existsSync(PROFILE)) throw new Error(`no ${PROFILE}: run "before" first, on the old build`);
    const context = await chromium.launchPersistentContext(PROFILE, { baseURL: BASE, viewport: VIEWPORT, args: GL });
    await context.addInitScript(() => localStorage.setItem('pmd:home-renderer', '2d'));
    const page = context.pages()[0] ?? (await context.newPage());
    page.on('pageerror', e => console.log('pageerror', e.message));
    const shots = { rooms: [] };
    if (LABEL === 'before') {
        await auto.bootToHub(page);
        await page.evaluate(async ids => {
            await window.__pmdTestApi.setHomeTier(2);
            for (const id of ids) await window.__pmdTestApi.addToBag(id, 1);
        }, [...DROPPED.map(d => d.id), ...KEPT]);
        await intoRoom(page);
        shots.picker = await shootPicker(page);
        for (const swatch of DROPPED) {
            const applied = await page.evaluate(async id => {
                await window.__pmdTestApi.homeEditor.open();
                const ok = await window.__pmdTestApi.homeEditor.swatch(id);
                window.__pmdTestApi.homeEditor.close();
                return ok;
            }, swatch.id);
            if (!applied) throw new Error(`the editor refused ${swatch.id}`);
            await settle(page);
            await force2d(page);
            shots.rooms.push({ swatch, file: await shootRoom(page, swatch.id) });
        }
    } else {
        // The profile's HTTP cache still holds the OLD build's index.html
        // (e2e:serve sends max-age=3600), so drop it and keep IndexedDB.
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.clearBrowserCache');
        await cdp.detach();
        // The save the old build left: Play, no quiz, no beats stamped.
        await auto.openApp(page);
        await auto.playFromMenu(page, { starter: null, beats: [] });
        await intoRoom(page);
        shots.worn = await shootRoom(page, 'worn');
        shots.picker = await shootPicker(page);
        shots.bag = await page.evaluate(async ids => {
            const rows = (await window.__pmdTestApi.bagContents()) ?? [];
            return ids.map(id => [id, rows.filter(r => JSON.stringify(r).includes(`"${id}"`)).length]);
        }, DROPPED.map(d => d.id));
        shots.surfaces = await page.evaluate(async () => {
            await window.__pmdTestApi.homeEditor.open();
            const s = window.__pmdTestApi.homeEditor.state();
            window.__pmdTestApi.homeEditor.close();
            return { wallpaper: s.wallpaper, floor: s.floor };
        });
    }
    await context.close();
    return shots;
}

const dataUrl = file => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function cell(file, title, note) {
    return `<figure><img src="${dataUrl(file)}"><figcaption><b>${esc(title)}</b><br>${esc(note)}</figcaption></figure>`;
}

async function sheet(browser, title, intro, pickerHtml, cellsHtml) {
    const html = `<!doctype html><html><head><style>
        body { margin: 0; padding: 20px; background: #1b1d24; color: #eee; font: 15px/1.35 system-ui, sans-serif; width: 1640px; }
        h1 { font-size: 24px; margin: 0 0 4px; } p.intro { margin: 0 0 14px; color: #ccd; }
        .wrap { display: flex; gap: 16px; align-items: flex-start; }
        .picker { width: 300px; flex: none; } .picker img { width: 300px; border: 1px solid #555; }
        .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
        figure { margin: 0; background: #262a33; padding: 6px; border-radius: 6px; }
        figure img { width: 100%; display: block; image-rendering: pixelated; }
        figcaption { padding: 6px 2px 2px; font-size: 14px; }
    </style></head><body><h1>${esc(title)}</h1><p class="intro">${esc(intro)}</p>
    <div class="wrap"><div class="picker">${pickerHtml}</div><div class="grid">${cellsHtml}</div></div></body></html>`;
    const page = await browser.newPage({ viewport: { width: 1680, height: 900 } });
    await page.setContent(html);
    const file = path.join(OUT, `${LABEL}.png`);
    await page.screenshot({ path: file, fullPage: true });
    await page.close();
    return file;
}

(async () => {
    const browser = await chromium.launch({ args: GL });
    const dome = await bareStyle(browser, { house: 'dome', tier: 2 });
    const hut = await bareStyle(browser, { house: 'hut', tier: 3 });
    const house = await houseRoom();
    console.log(JSON.stringify({ picker: house.picker.rows, bag: house.bag, surfaces: house.surfaces }, null, 1));

    const styleCells = LABEL === 'before'
        ? cell(dome, 'Dome room, bare (no picker entry)', 'Wall_Home_Dome + Floor_Home_Dome absent: draws Buried Relic Vault brick over Mt. Steel Depths cobbles') +
          cell(hut, 'Hut room, bare (no picker entry)', 'Wall_Home_Hut + Floor_Home_Hut absent: draws Pitfall Valley log ends over Mt. Steel packed earth')
        : cell(dome, 'Dome room, bare', 'No sheet key any more: Buried Relic Vault brick over Mt. Steel Depths cobbles is its art, unchanged') +
          cell(hut, 'Hut room, bare', 'No sheet key any more: Pitfall Valley log ends over Mt. Steel packed earth is its art, unchanged');
    let out;
    if (LABEL === 'before') {
        const pickerHtml = cell(house.picker.file, 'Bag → Wall & floor (2D picker)', `Rows: ${house.picker.rows.join(' · ')}`);
        const roomCells = house.rooms
            .map(({ swatch, file }) => cell(file, `${swatch.name} (applied)`, `${swatch.sheet}.None absent: draws its dungeon's still atlas tile`))
            .join('');
        out = await sheet(
            browser,
            'BEFORE: the nine 2D walls and floors with no art',
            'Each animated swatch names an objects/ sheet the CDN does not carry, so the room draws the still tile of the dungeon it came from. Walls were applied over the house floor; floors under the last wall (Steam Cave Vents).',
            pickerHtml,
            roomCells + styleCells,
        );
    } else {
        const pickerHtml = cell(house.picker.file, 'Bag → Wall & floor (2D picker)', `Rows: ${house.picker.rows.join(' · ') || '(none)'}`);
        const worn = cell(
            house.worn,
            'The same save, after: still wearing them',
            'Steam Cave Vents over Waterfall Pond Shallows, saved before the change: drawn exactly as before',
        );
        out = await sheet(
            browser,
            'AFTER: the two animated walls leave the picker and the Wares shelf; the floors stay',
            'Crystal Cave Glow and Steam Cave Vents are no longer offered. A room that already wears one keeps drawing it; owned copies stay in the bag and sell back. The three floors stay offered, drawn with their dungeon still tile. The dome and the hut draw the same tiles as before, now as their art rather than as a stand-in.',
            pickerHtml,
            worn + styleCells,
        );
    }
    console.log('wrote', out);
    await browser.close();
})().catch(e => {
    console.error(e);
    process.exit(1);
});
