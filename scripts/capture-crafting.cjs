/**
 * The crafting window at the four sizes it is reviewed at, and at the largest
 * text size: pictures, and what overflows. Every scroll region of the window
 * is measured (`scrollHeight` against `clientHeight`), every control is
 * checked against the frame's box, and `--drive` scrolls both sides with a
 * mouse wheel, a finger, the keyboard and a controller.
 *
 * Boots a BUILT e2e app as a guest, places a Crafting Table in the plot's
 * house, seeds the recipes, table level, stock and unlocked dungeons through
 * the save, walks up and presses E. From apps/pmd-online:
 *
 *   pnpm --filter @singularity/pmd-capture run build
 *   pnpm run e2e:build
 *   node scripts/capture-crafting.cjs --out /tmp/crafting [--drive] [--verbose]
 *
 * Options: --root <dir> (default dist/apps/pmd-online-e2e/browser), --prefix <word>,
 * --only <size,...>, --lang <en|es|ja>. Reads the live CDN. Not a spec, but it
 * exits 1 when it finds a fault.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const { bootToHub } = require('@singularity/pmd-capture/automation');

const APP = path.resolve(__dirname, '..');
const option = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
};
const ROOT = path.resolve(APP, option('root', 'dist/apps/pmd-online-e2e/browser'));
const OUT = path.resolve(APP, option('out', '/tmp/crafting'));
const PREFIX = option('prefix', 'after');
const ONLY = option('only', '').split(',').filter(Boolean);
const LANG = option('lang', 'en');
const T0 = Date.now();
/** `--verbose`: how long each part took, and every box's size. */
const mark = what => { if (VERBOSE) console.log(`  [${((Date.now() - T0) / 1000).toFixed(1)}s] ${what}`); };
const VERBOSE = process.argv.includes('--verbose');
const TEXT_TABS = process.argv.includes('--every-tab-large');
const DRIVE = process.argv.includes('--drive');

const SIZES = [
    { tag: '1920x1080', viewport: { width: 1920, height: 1080 } },
    { tag: '1366x768', viewport: { width: 1366, height: 768 } },
    { tag: '844x390', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
    { tag: '390x844', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { tag: '1920x1080-text200', viewport: { width: 1920, height: 1080 }, text: 2 },
    { tag: '1366x768-text200', viewport: { width: 1366, height: 768 }, text: 2 },
    { tag: '844x390-text200', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, text: 2 },
    { tag: '390x844-text200', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, text: 2 },
].filter(size => !ONLY.length || ONLY.includes(size.tag));

const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
/** A new table: the starters, a handful of wood, the first dungeon cleared. */
const LEVEL_1 = { level: 1, known: [], cleared: 1, stock: [['wood', 1]] };
/** Most scrolls learned (a few of each trade are not), next to no stock, eight dungeons cleared. */
const LEVEL_3 = {
    level: 3, cleared: 8, stock: [['wood', 9], ['saw', 1], ['twigs', 2]],
    known: [
        'well', 'treasure_chest_deluxe', 'clock', 'wreath_flower', 'explorer_campfire_set', 'watering_can_copper', 'berry_basket_blue', 'pelipper_post_box',
        'iron_ingot', 'iron_fence', 'lantern', 'string', 'yarn', 'cloth', 'rug_red', 'glass', 'paper', 'dye',
    ],
};
/** An item's name in the language of the run. */
function itemName(id, english) {
    return JSON.parse(fs.readFileSync(path.join(APP, `public/i18n/${LANG}.json`), 'utf8')).item_names?.id?.[id] ?? english;
}
/** Rows of the Woodwork tab, by the words on them. */
const SHOWN = [
    ['many-materials', itemName('well', 'Well')],
    ['long-name', itemName('treasure_chest_deluxe', 'Deluxe Treasure Chest')],
    ['locked', page => page.locator('app-crafting-dialog .recipe.locked')],
    ['ready', itemName('plank', 'Plank')],
];
const TABS = ['Woodwork', 'Metal', 'Yarn', 'Weaving', 'Sewing', 'Clay and glass'];

/** Recipes known, the table's level, dungeons cleared and stock, straight into the save. */
async function seed(page, { level, known, cleared, stock }) {
    await page.evaluate(async want => {
        const api = window.__pmdTestApi;
        const blob = await api.exportSave();
        const records = blob.townRecords ?? blob.collections?.townRecords;
        if (!records) throw new Error(`no townRecords in the save: ${Object.keys(blob)}`);
        const row = Array.isArray(records) ? records[0] : records;
        const upgrades = [2, 3].filter(n => n <= want.level).map(n => `crafting_table_level_${n}`);
        row.crafting = { ...(row.crafting ?? {}), known: [...want.known, ...upgrades] };
        await api.importSave(blob);
        await api.clearDungeonsThrough(want.cleared);
        for (const [id, qty] of want.stock) await api.addToBag(id, qty);
    }, { level, known, cleared, stock });
}

async function standAtTable(page) {
    // The flat room: a 3D one, drawn in software behind the window, is most of the run.
    await page.evaluate(() => { const api = window.__pmdTestApi; api.homeRendererPreference.pin2d(); api.campRendererPreference.pin2d(); });
    await page.evaluate(() => window.__pmdTestApi.setHomeTier(1));
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), undefined, { timeout: 60_000 });
    const placed = await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.addToBag('crafting_table', 1);
        const editor = api.homeEditor;
        if (!(await editor.open())) return 'the editor refused to open';
        for (let i = 0; i < 4; i++) { editor.room(i); if (editor.state().roomId === 'main') break; }
        editor.select('crafting_table');
        editor.cursor(3, 3);
        const ok = await editor.place();
        const said = editor.state().announcement;
        editor.close();
        return ok ? null : said;
    });
    if (placed) throw new Error(placed);
    for (let i = 0; i < 60 && !(await page.evaluate(() => window.__pmdTestApi.openPlotHouse())); i++) await page.waitForTimeout(500);
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction(() => window.__pmdTestApi.homeInteract()?.furnitureId === 'crafting_table', undefined, { timeout: 30_000 });
    await page.keyboard.up('ArrowUp');
}

async function openWindow(page) {
    const dialog = page.locator('app-crafting-dialog');
    for (let i = 0; i < 20 && !(await dialog.count()); i++) {
        await page.keyboard.press('e');
        await dialog.waitFor({ state: 'visible', timeout: 1500 }).catch(() => undefined);
    }
    await settle(page);
}

/** The window's height has stopped moving and its pictures are in. */
async function settle(page) {
    await page.waitForFunction(() => !document.querySelector('app-pmd-dialog-frame')?.hasAttribute('data-settling'));
    await page.waitForFunction(() => [...document.querySelectorAll('app-crafting-dialog img')].every(img => img.complete), undefined, { timeout: 1_500 }).catch(async () => {
        if (VERBOSE) console.log(`  pictures still out: ${await page.evaluate(() => [...document.querySelectorAll('app-crafting-dialog img')].filter(img => !img.complete).map(img => img.src).slice(0, 3).join(' '))}`);
    });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
}

function measure(page) {
    return page.evaluate(() => {
        const root = document.querySelector('app-crafting-dialog');
        const pick = {
            frame: root.querySelector('app-pmd-dialog-frame'), column: root.querySelector('.frame-column'), head: root.querySelector('.frame-head'), body: root.querySelector('.frame-body'),
            panel: root.querySelector('.tab-panel'), filters: root.querySelector('.filters'), layout: root.querySelector('.layout'),
            recipeScroll: root.querySelector('.recipe-scroll'), recipes: root.querySelector('.recipes'), detail: root.querySelector('.detail'), about: root.querySelector('.about-body'), actions: root.querySelector('.actions'),
        };
        const sizes = {};
        for (const [name, el] of Object.entries(pick)) if (el) sizes[name] = `${el.clientWidth}x${el.clientHeight} holds ${el.scrollWidth}x${el.scrollHeight}, overflow-y ${getComputedStyle(el).overflowY}`;
        const faults = [];
        const scrolls = el => ['auto', 'scroll'].includes(getComputedStyle(el).overflowY);
        const seen = el => el.checkVisibility?.({ visibilityProperty: true }) ?? true;
        // Everything a player reads or presses is inside each box that clips it, or in a box they can scroll.
        for (const el of root.querySelectorAll('button, label, p, h2, h3, h4, li, .recipe-name, .need-name')) {
            const box = el.getBoundingClientRect();
            if (!seen(el) || box.width < 1 || box.height < 1 || el.closest('.sr-only, .pmd-cursor-placeholder')) continue;
            const words = (el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ').slice(0, 34);
            let reachable = false;
            for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
                const style = getComputedStyle(up);
                if (style.display === 'contents' || (style.overflowY === 'visible' && style.overflowX === 'visible')) continue;
                const clip = up.getBoundingClientRect();
                if (scrolls(up)) reachable = true;
                if (!reachable && (box.bottom > clip.bottom + 1.5 || box.top < clip.top - 1.5)) { faults.push(`"${words}" (${el.className || el.tagName}) is cut by .${up.className.split(' ')[0]} by ${Math.round(Math.max(box.bottom - clip.bottom, clip.top - box.top))}px`); break; }
            }
            if (el.matches('.recipe-name, .need-name, .output-name, .craft, .step') && el.scrollWidth > el.clientWidth + 1) faults.push(`"${words}" is cut sideways`);
        }
        const actions = pick.actions?.getBoundingClientRect();
        if (actions && (actions.bottom > innerHeight + 1 || actions.top < 0)) faults.push(`the amount and Craft are off the screen (${Math.round(actions.top)} to ${Math.round(actions.bottom)} of ${innerHeight})`);
        const buttons = [...root.querySelectorAll('.actions button')].map(el => { const b = el.getBoundingClientRect(); return `${(el.getAttribute('aria-label') || el.textContent).trim()} ${Math.round(b.width)}x${Math.round(b.height)}`; });
        const bars = [...root.querySelectorAll('.pmd-scrollbar')].map(el => el.getAttribute('aria-controls'));
        // Material rows shown whole, and the two controls of one height.
        const about = pick.about.getBoundingClientRect();
        const whole = [...root.querySelectorAll('.need')].map(el => el.getBoundingClientRect()).filter(box => box.top >= about.top - 1 && box.bottom <= about.bottom + 1).length;
        const craft = root.querySelector('.craft')?.getBoundingClientRect();
        const step = root.querySelector('.stepper button')?.getBoundingClientRect();
        if (craft && step && Math.abs(craft.height - step.height) > 1) faults.push(`Craft is ${craft.height.toFixed(1)}px tall beside a ${step.height.toFixed(1)}px stepper`);
        if (matchMedia('(pointer: coarse)').matches) for (const box of [craft, step]) if (box && Math.min(box.width, box.height) < 43.5) faults.push(`a ${box.width.toFixed(0)}x${box.height.toFixed(0)}px target under a finger`);
        return { whole, zoom: getComputedStyle(root.closest('.pmd-dialog-pane')).zoom, sizes, faults: [...new Set(faults)], buttons, bars: bars.length, rows: root.querySelectorAll('.recipe').length };
    });
}

/** A controller the page believes in: `press(button)` holds it for a few frames. */
const FAKE_PAD = () => {
    const pad = { id: 'Capture pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], timestamp: 0, buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    let on = false;
    navigator.getGamepads = () => (on ? [pad, null, null, null] : [null, null, null, null]);
    const frames = n => new Promise(done => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : done()); step(); });
    window.__pad = {
        connect: async () => { on = true; window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad })); await frames(4); },
        press: async button => {
            for (const down of [true, false]) { pad.buttons[button] = { pressed: down, touched: down, value: down ? 1 : 0 }; pad.timestamp = performance.now(); await frames(4); }
        },
    };
};
const PAD = { A: 0, B: 1, RT: 7, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

/** Where both sides stand: the first recipe in view, and how far the right side has scrolled. */
const stand = page => page.evaluate(() => {
    const root = document.querySelector('app-crafting-dialog');
    const about = root.querySelector('.about-body');
    const list = root.querySelector('.recipe-scroll') ?? root.querySelector('.recipes');
    const box = list.getBoundingClientRect();
    const first = [...root.querySelectorAll('.recipe')].find(el => el.getBoundingClientRect().top >= box.top - 2);
    const focus = document.activeElement;
    const at = focus.getBoundingClientRect();
    const seen = focus.closest('.recipes') ? at.top >= box.top - 2 && at.bottom <= box.bottom + 2 : at.top >= 0 && at.bottom <= innerHeight;
    const bar = [...root.querySelectorAll('.detail .pmd-scrollbar')][0]?.getBoundingClientRect();
    const frame = root.querySelector('.frame-body').getBoundingClientRect();
    return {
        first: first?.querySelector('.recipe-name').textContent.trim(), list: Math.round(list.scrollTop), about: Math.round(about.scrollTop), room: about.scrollHeight - about.clientHeight,
        picked: root.querySelector('.output-name')?.textContent.trim(), focus: (focus.getAttribute('aria-label') || focus.textContent).trim().replace(/\s+/g, ' ').slice(0, 40), role: focus.getAttribute('role'), onCraft: focus.matches('.craft'), onRow: focus.matches('.recipe'), seen,
        barSeen: bar ? bar.right <= frame.right + 1 : null,
    };
});

/** Scroll and craft with a wheel, a finger, the keyboard and a controller; the faults, in words. */
async function drive(page) {
    const wrong = [];
    await driveInto(page, wrong).catch(error => wrong.push(`the drive stopped: ${error.message.slice(0, VERBOSE ? 900 : 120)}`));
    return wrong;
}

async function driveInto(page, wrong) {
    const expect = (ok, words) => { if (!ok) wrong.push(words); };
    const middle = async selector => { const box = await page.locator(selector).first().boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    const still = () => page.evaluate(() => new Promise(done => setTimeout(() => requestAnimationFrame(done), 250))); // COMMAND: a smooth scroll and its momentum.
    const list = (await page.locator('app-crafting-dialog .recipe-scroll').count()) ? '.recipe-scroll' : '.recipes';
    const reset = async () => {
        await page.evaluate(() => { for (const el of document.querySelectorAll('app-crafting-dialog .recipe-scroll, app-crafting-dialog .about-body')) el.scrollTop = 0; });
        const row = page.locator('app-crafting-dialog .recipe', { hasText: 'Well' }).first();
        if (!(await row.count())) { await page.locator('app-crafting-dialog .recipe').first().focus(); await page.keyboard.press('Home'); await still(); for (let i = 0; i < 20 && !(await row.count()); i++) { await page.keyboard.press('PageDown'); await still(); } }
        await row.click();
        await still();
    };

    await reset();
    let was = await stand(page);
    expect(was.room > 1, 'the right side has nothing to scroll: pick a recipe with more materials');
    expect(was.barSeen, `the right side holds ${was.room}px more than it shows, and its scrollbar is not on screen`);
    // Wheel.
    await page.mouse.move(...(await middle(`app-crafting-dialog ${list}`)));
    await page.mouse.wheel(0, 240); await still();
    let now = await stand(page);
    expect(now.first !== was.first, 'wheel over the list: it did not move');
    expect(now.picked === was.picked, `wheel over the list: the chosen recipe changed from ${was.picked} to ${now.picked}`);
    await reset(); was = await stand(page);
    await page.mouse.move(...(await middle('app-crafting-dialog .about-body')));
    await page.mouse.wheel(0, 120); await still();
    expect((await stand(page)).about > was.about, 'wheel over the right side: it did not move');
    // The pointer goes from the chosen row to Craft, over the rows between.
    await reset(); was = await stand(page);
    await page.mouse.move(...(await middle('app-crafting-dialog .recipes .pmd-cursor-active')));
    await page.mouse.move(...(await middle('app-crafting-dialog .craft')), { steps: 25 }); await still();
    now = await stand(page);
    expect(now.picked === was.picked, `the mouse on its way to Craft changed the recipe from ${was.picked} to ${now.picked}`);
    // Finger.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    for (const [what, selector, moved] of [['list', list, (a, b) => a.first !== b.first], ['right side', '.about-body', (a, b) => b.about > a.about]]) {
        await reset(); was = await stand(page);
        const [x, y] = await middle(`app-crafting-dialog ${selector}`);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 9 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await still();
        now = await stand(page);
        expect(moved(was, now), `a finger's drag over the ${what}: it did not move`);
        expect(now.picked === was.picked, `a finger's drag over the ${what} chose ${now.picked}`);
    }
    if (!page.viewportSize() || page.viewportSize().width > 500) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    // Keyboard, then the same with a controller.
    for (const [who, key] of [['keyboard', { down: () => page.keyboard.press('ArrowDown'), up: () => page.keyboard.press('ArrowUp'), page: () => page.keyboard.press('PageDown'), ok: () => page.keyboard.press('Enter') }],
        ['controller', { down: () => page.evaluate(b => window.__pad.press(b), PAD.DOWN), up: () => page.evaluate(b => window.__pad.press(b), PAD.UP), page: () => page.evaluate(b => window.__pad.press(b), PAD.RT), ok: () => page.evaluate(b => window.__pad.press(b), PAD.A) }]]) {
        if (who === 'controller') await page.evaluate(() => window.__pad.connect());
        await reset();
        await page.locator('app-crafting-dialog .pmd-cursor-active .recipe').focus();
        for (let i = 0; i < 9; i++) { await key.down(); now = await stand(page); if (!now.onRow || !now.seen) { wrong.push(`${who}: after ${i + 1} presses down, focus is on "${now.focus}"${now.seen ? '' : ', out of sight'}`); break; } }
        was = now; await key.page(); await still(); now = await stand(page);
        expect((now.first !== was.first || now.list > was.list) && now.onRow && now.seen, `${who}: a page down left the list at ${now.first}, focus "${now.focus}" ${now.seen ? '' : 'out of sight'}`);
        await reset();
        await page.locator('app-crafting-dialog .pmd-cursor-active .recipe').focus();
        await key.ok(); now = await stand(page);
        expect(now.onCraft, `${who}: a pressed recipe left focus on "${now.focus}"`);
        // Up from Craft to the right side, which has to scroll to its end by one means or another.
        let reached = 0; const path = [];
        for (let i = 0; i < 40; i++) { await key.up(); now = await stand(page); path.push(now.focus); reached = Math.max(reached, now.about); if (now.onRow || now.role === 'scrollbar') break; if (!now.seen) { wrong.push(`${who}: "${now.focus}" has focus out of sight`); break; } }
        if (now.role === 'scrollbar') for (let i = 0; i < 12; i++) { await key.down(); reached = Math.max(reached, (await stand(page)).about); }
        expect(reached >= now.room - 2, `${who}: the right side got to ${reached} of ${now.room} (${path.join(' < ')})`);
    }
    await page.locator('app-crafting-dialog .craft').focus();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('app-crafting-dialog'), undefined, { timeout: 5_000 }).catch(() => wrong.push('Escape did not close the window'));
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const { createE2eServer } = await import('./e2e-serve.mjs');
    const { CDN_ORIGIN } = await import('./lib/asset-proxy.mjs');
    const port = Number(process.env.PORT || 4300 + (process.pid % 500));
    const server = createE2eServer({ root: ROOT, port, assetUpstream: CDN_ORIGIN });
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const browser = await chromium.launch();
    let faulty = false;

    /** One device: one boot, then every size of it by resizing the page and setting the text size in place. */
    const run = async (sizes, options) => {
        const context = await browser.newContext({ baseURL: `http://localhost:${port}`, viewport: sizes[0].viewport, ...options });
        // Another language's words in the English pack, all but the menus the boot
        // helper reads: the game takes a language only at start.
        if (LANG !== 'en') await context.route('**/i18n/en.json*', route => {
            const [en, other] = ['en', LANG].map(pack => JSON.parse(fs.readFileSync(path.join(APP, `public/i18n/${pack}.json`), 'utf8')));
            en.story.crafting = other.story.crafting;
            for (const part of ['item_names', 'dungeon']) if (other[part]) en[part] = other[part];
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(en) });
        });
        await context.addInitScript(FAKE_PAD);
        const page = await context.newPage();
        page.setDefaultTimeout(8_000);
        page.on('pageerror', error => console.warn('[pageerror]', error.message));
        await bootToHub(page, { beats: BEATS });
        mark('in the square');
        const tab = async name => { await page.locator('app-crafting-dialog [role="tab"]').nth(TABS.indexOf(name)).click(); await settle(page); };
        const at = async size => {
            await page.setViewportSize(size.viewport);
            mark('  resized');
            await page.evaluate(text => window.__pmdTestApi.uiScale(text), size.text ?? 1);
            await page.evaluate(() => new Promise(done => setTimeout(done, 400))); // COMMAND: the window's own 180ms ease, then its held shrink.
            await settle(page);
        };
        const check = async (size, name, picture = true) => {
            await settle(page);
            mark('  settled');
            const found = await measure(page);
            mark('  measured');
            const file = `${PREFIX}-${size.tag}-${name}`;
            if (picture) await page.screenshot({ path: path.join(OUT, `${file}.png`) });
            const lines = [`${file}: zoom ${found.zoom}, ${found.rows} rows, ${found.bars} bars, ${found.whole} whole material and tool rows, ${found.buttons.join(' | ')}`];
            if (VERBOSE) for (const [what, line] of Object.entries(found.sizes)) lines.push(`    ${what.padEnd(12)} ${line}`);
            if (size.tag === '844x390' && name === 'many-materials' && found.whole < 2) found.faults.push('fewer than two material rows show whole');
            for (const fault of found.faults) lines.push(`    FAULT ${fault}`);
            if (found.faults.length) faulty = true;
            console.log(lines.join('\n'));
        };

        // The game behind the window is still while it is measured: a software-drawn frame of it costs more than everything here.
        const hold = () => page.evaluate(() => { void window.__pmdTestApi.arrange(() => new Promise(done => { window.__wake = done; })); });
        const wake = () => page.evaluate(() => window.__wake?.());

        await seed(page, LEVEL_1);
        mark('seeded');
        await standAtTable(page);
        mark('at the table');
        await openWindow(page);
        await hold();
        for (const size of sizes) { await at(size); await check(size, 'level1-upgrade'); }
        await wake();
        await page.keyboard.press('Escape');
        await seed(page, LEVEL_3);
        await at(sizes[0]);
        await openWindow(page);
        await hold();
        mark('level 3 window');
        for (const size of sizes) {
            await at(size);
            for (const name of size.text && !TEXT_TABS ? [] : TABS) {
                await tab(name);
                await check(size, `level3-${name.toLowerCase().replaceAll(' ', '-')}`, false);
            }
            for (const [name, find] of SHOWN) {
                await tab('Metal');
                await tab('Woodwork');
                const row = (typeof find === 'function' ? find(page) : page.locator('app-crafting-dialog .recipe', { hasText: find })).first();
                // The old window pages its list; the new one holds every row.
                for (let i = 0; i < 40 && !(await row.count()); i++) { await page.keyboard.press('PageDown'); await settle(page); }
                await row.click();
                await page.mouse.move(2, 2);
                await check(size, name);
            }
            mark(size.tag);
        }
        // Two sizes, one a device: the drive is about the inputs, not the layout.
        mark('every shown recipe');
        const driven = DRIVE ? sizes.filter(({ tag }) => ['1366x768', '390x844'].includes(tag)) : [];
        for (const size of driven) {
            await at(size);
            const wrong = await drive(page);
            mark('driven');
            console.log(`${size.tag} driven: ${wrong.length ? `\n    FAULT ${wrong.join('\n    FAULT ')}` : 'clear'}`);
            if (wrong.length) faulty = true;
        }
        await context.close();
    };
    const devices = [
        [SIZES.filter(size => !size.isMobile), {}],
        [SIZES.filter(size => size.isMobile), { isMobile: true, hasTouch: true }],
    ].filter(([sizes]) => sizes.length);
    await Promise.all(devices.map(([sizes, options]) => run(sizes, options).catch(error => { faulty = true; console.error(error); })));
    await browser.close();
    server.close();
    process.exit(faulty ? 1 : 0);
}

void main().catch(error => { console.error(error); process.exit(1); });
