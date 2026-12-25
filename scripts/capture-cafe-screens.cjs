/**
 * Every screen of Spinda's Café in one walk (owner, 2026-12-24: "improve the
 * UI in spinda's cafe as a whole"): the title card, the chef's table (four
 * tabs), the records board, the juice bar, a day's card, the service with its
 * HUD and prompts, the day's results, planning (six tabs and the layout
 * editor) and the run's summary.
 *
 *   pnpm --filter @singularity/pmd-capture run build
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-cafe-screens.cjs [--base http://localhost:4201] [--out dir]
 *       [--size 1920x1080,844x390,390x844] [--lang en] [--only title,lobby,…] [--fast] [--title | --busy] [--text 1]
 *
 * Writes `<size>-<screen>.png` to `--out` (default
 * `records/review/cafe-screens`). A dialog that scrolls is taken a screen at a
 * time (`-2`, `-3`). For a "before", serve a build of the commit to compare
 * with.
 *
 * The day is cooked by the crew bot with the page's clock running fast (the
 * runner drops what it cannot keep up with, so it is the same service). `--only`
 * names what to photograph; what comes before it is still walked, and `--fast`
 * skips the cooked day (no results). `--title` takes the title card alone:
 * without a run (`title-new`), then with one. `--busy` takes a service with
 * several orders waiting, one order opened on a phone, and the order slips
 * folded and moved by their handle. `--text 2` is the largest text size.
 *
 * It also MEASURES each screen, one JSON line each (`fit`): text under 12 CSS
 * px, words cut off, controls under 24 px (44 on a touch screen), text whose
 * contrast against the color behind it is under 4.5:1 (3:1 when large), and
 * controls outside the window. Text over a picture is not judged; it is
 * counted as `unjudged`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { WAIT_MS, bootToCafe, leave, openDoors, openPause, patchCafe, phase, scrollOn, settle, walkIn } = require('./lib/cafe-walk.cjs');

const option = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
};
const BASE = option('base', 'http://localhost:4201');
const OUT = path.resolve(option('out', recordsDir('review', 'cafe-screens')));
const LANG = option('lang', 'en');
/** Stop once the title card is taken: with nothing to continue, then with a run. */
const TITLE_ONLY = process.argv.includes('--title');
/** Stop once a busy service is taken: a later day with nobody cooking, so its orders pile up. */
const BUSY_ONLY = process.argv.includes('--busy');
const ONLY = BUSY_ONLY ? ['busy'] : TITLE_ONLY ? ['title'] : option('only', '').split(',').filter(Boolean);
/** `--sign <name>`: the café's own name, to see a long one. */
const SIGN = option('sign', '');
/** `--text <0.75 to 2>`: the player's own text and UI size. */
const TEXT = Number(option('text', '1'));
const FAST = TITLE_ONLY || BUSY_ONLY || process.argv.includes('--fast');
const phone = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true });
const SIZES = {
    '1920x1080': { viewport: { width: 1920, height: 1080 } },
    '844x390': phone(844, 390),
    '390x844': phone(390, 844),
    '360x640': phone(360, 640),
};
const RUN = option('size', '1920x1080,844x390,390x844').split(',');
/** The most screens taken of one dialog. */
const MAX_SCREENS = 6;
/** The page's clock while the bot cooks, times real. */
const CLOCK = 12;
/** A whole day and its last tables, on a slow box. */
const DAY_MS = 420_000;

const wants = what => !ONLY.length || ONLY.includes(what);

/** What a player who has cooked a while has on the board. */
const VETERAN = {
    xp: 14,
    best: { diner: { score: 412, stars: 3 }, open: { score: 288, stars: 2 } },
    bestRun: { days: 6, takings: 1840, at: '2026-12-20T00:00:00.000Z' },
    runsCompleted: 1,
    milestones: ['first_run', 'first_three_star', 'survive_5'],
};
/** The six days the planted run has behind it: a strip with every star count on it. */
const LEDGER = [
    { day: 1, takings: 214, served: 9, lost: 0, limit: 4, stars: 3, mods: [] },
    { day: 2, takings: 262, served: 11, lost: 1, limit: 4, stars: 2, mods: [] },
    { day: 3, takings: 198, served: 8, lost: 3, limit: 4, stars: 1, mods: [] },
    { day: 4, takings: 371, served: 12, lost: 0, limit: 4, stars: 3, mods: [] },
    { day: 5, takings: 344, served: 13, lost: 2, limit: 4, stars: 2, mods: [] },
    { day: 6, takings: 402, served: 15, lost: 1, limit: 4, stars: 3, mods: [] },
];

/** What is wrong with the top dialog, or with the HUD when none is up. */
const fit = () => {
    const panes = [...document.querySelectorAll('.cdk-overlay-container app-pmd-dialog-frame')];
    const roots = panes.length ? [panes.pop()] : [...document.querySelectorAll('app-restaurant-hud, app-restaurant-compact-hud')];
    const channel = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const parse = color => {
        const m = color.match(/^rgba?\(([^)]+)\)/);
        if (!m) return null;
        const [r, g, b, a = 1] = m[1].split(/[,/ ]+/).filter(Boolean).map(Number);
        return { r, g, b, a };
    };
    const over = (top, under) => ({
        r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1,
    });
    const light = c => 0.2126 * channel(c.r / 255) + 0.7152 * channel(c.g / 255) + 0.0722 * channel(c.b / 255);
    const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    const faults = new Set();
    let unjudged = 0;
    const coarse = matchMedia('(pointer: coarse)').matches;
    for (const root of roots) {
        for (const el of root.querySelectorAll('*')) {
            const style = getComputedStyle(el);
            if (style.visibility === 'hidden' || el.closest('.sr-only, [hidden]')) continue;
            const box = el.getBoundingClientRect();
            if (!box.width || !box.height) continue;
            const say = (what, more) => faults.add(`${what}: ${el.className?.toString?.().split(' ').slice(0, 3).join('.') || el.localName} ${more}`);
            if (el.matches('button, [role=radio], [role=tab], input')) {
                const least = coarse ? 44 : 24;
                if (Math.min(box.width, box.height) < least - 0.6) say('small target', `${Math.round(box.width)}x${Math.round(box.height)}`);
                if (box.left < -1 || box.right > innerWidth + 1) say('off the side', `${Math.round(box.left)}..${Math.round(box.right)}`);
            }
            const words = [...el.childNodes].filter(n => n.nodeType === 3 && n.data.trim()).map(n => n.data.trim()).join(' ');
            if (!words) continue;
            // The size drawn: the box's scale over the layout's.
            const range = document.createRange();
            range.selectNodeContents(el);
            const drawn = parseFloat(style.fontSize) * (el.offsetWidth ? box.width / el.offsetWidth : 1) * 1;
            if (drawn < 11.9) say('small text', `${drawn.toFixed(1)}px "${words.slice(0, 24)}"`);
            if (el.offsetWidth && el.scrollWidth > el.clientWidth + 2 && style.overflowX !== 'visible' && style.display !== 'inline') say('cut off', `"${words.slice(0, 24)}"`);
            // Behind the words: flat colors, and every stop of a gradient (the
            // worst one counts). A frame drawn as a picture lies over its own
            // flat stand-in of the same color, which is what is read.
            let opacity = 1;
            const layers = [];
            let solid = false;
            for (let at = el; at && !solid; at = at.parentElement) {
                const s = getComputedStyle(at);
                if (s.backgroundImage.includes('url(')) break;
                const stops = (s.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []).map(parse);
                if (stops.length) layers.push(stops);
                const flat = parse(s.backgroundColor);
                if (flat?.a) layers.push([flat]);
                solid = flat?.a === 1 || (stops.length > 0 && stops.every(c => c.a > 0.9));
            }
            for (let at = el; at && at !== root; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
            const ink = parse(style.color);
            if (!ink || !solid) { unjudged++; continue; }
            let behind = [{ r: 0, g: 0, b: 0, a: 1 }];
            for (const stops of layers.reverse()) behind = behind.flatMap(under => stops.map(top => over(top, under)));
            const got = Math.min(...behind.map(under => ratio(over({ ...ink, a: ink.a * opacity }, under), under)));
            const need = drawn >= 24 ? 3 : 4.5;
            const off = el.closest('[aria-disabled=true], :disabled');
            if (got < need && !off) say('contrast', `${got.toFixed(2)}:1 "${words.slice(0, 24)}"`);
        }
    }
    return { unjudged, faults: [...faults] };
};

async function shot(page, name) {
    await settle(page);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file });
    console.log('wrote', file);
    console.log('fit', path.basename(name), JSON.stringify(await page.evaluate(fit)));
}

/** The dialog on top, a screen at a time. */
async function screens(page, name) {
    await page.mouse.move(0, 0);
    await shot(page, name);
    for (let n = 2; n <= MAX_SCREENS && (await page.evaluate(scrollOn)); n++) await shot(page, `${name}-${n}`);
}

/** Every tab of the dialog on top. */
async function tabs(page, name, names) {
    const strip = page.locator('.cdk-overlay-container [role=tab]');
    for (let i = 0; i < names.length; i++) {
        await strip.nth(i).click();
        await screens(page, `${name}-${names[i]}`);
    }
}

/** Whether the room can be used while it is rearranged: a press on a counter picks it up, and its picture. */
async function tapRoom(page, name, planning) {
    const counters = await page.evaluate(() => {
        const api = window.__pmdTestApi;
        const { w, cellPx, stations } = api.restaurantGrid();
        return stations.filter(s => s.kind === 'counter').map(s => {
            const at = api.worldClientPoint(((s.c % w) + 0.5) * cellPx, (Math.floor(s.c / w) + 0.5) * cellPx);
            // Null, or off the canvas: the close camera of a phone looks elsewhere.
            return at?.onCanvas ? { x: at.x, y: at.y, open: document.elementFromPoint(at.x, at.y)?.localName === 'canvas' } : { open: false };
        });
    });
    const free = counters.find(c => c.open);
    if (!free) {
        console.log('editor', name, 'NO part of the room can be pressed');
        return;
    }
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(free.x, free.y);
    else await page.mouse.click(free.x, free.y);
    const held = await planning.locator('.cursor-pane .held').textContent();
    console.log('editor', name, `${counters.filter(c => c.open).length} of ${counters.length} counters in reach; after a press: ${held.trim()}`);
    await shot(page, `${name}-held`);
}

async function closeDialog(page, selector) {
    const dialog = page.locator(selector);
    for (let i = 0; i < 5 && (await dialog.count()); i++) {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 1500 }).catch(() => undefined);
    }
}

/** A full kitchen: the crew bot takes orders and cooks until three wait at once; on a phone, one of them opened too. */
async function busy(page, name, planning) {
    await planning.locator('.actions button.primary').click();
    await openDoors(page);
    await page.evaluate(rate => { window.__pmdTestApi.restaurantBot(true); window.__clock = rate; }, 6);
    await page.waitForFunction(least => {
        const waiting = window.__pmdTestApi.restaurantState().orders.filter(o => !o.served).length;
        window.__most = Math.max(window.__most ?? 0, waiting);
        if (waiting < least) return false;
        window.__clock = 0.02;
        return true;
    }, 3, { timeout: 45_000 }).catch(async error => { throw new Error(`${error.message}; the most at once: ${await page.evaluate(() => window.__most)}`); });
    await shot(page, name('busy'));
    const chip = page.locator('app-restaurant-compact-hud button.order').first();
    if (await chip.count()) {
        await chip.tap();
        // The finger brings the touch deck up, which gives the canvas another shape: let the room be drawn in it.
        await page.evaluate(() => { window.__clock = 1; });
        await page.waitForFunction(() => {
            const { width, height } = document.querySelector('canvas').getBoundingClientRect();
            const now = `${width}x${height}`;
            const same = window.__box === now ? (window.__rest ?? 0) + 1 : 0;
            window.__box = now;
            window.__rest = same;
            return same > 20;
        }, undefined, { timeout: WAIT_MS });
        await shot(page, name('busy-order'));
    }
    await foldAndMove(page, name);
}

/** The slips put somewhere else by their Move handle, then folded to one line: what a player does with them (owner, 2026-12-25). */
async function foldAndMove(page, name) {
    const phone = (await page.locator('#cafe-compact-ticket').count()) > 0;
    const slips = page.locator(phone ? '#cafe-compact-ticket' : '.orders-column');
    const handle = await slips.locator('.handle.move').boundingBox();
    const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
    const was = await slips.boundingBox();
    await page.mouse.move(x, y);
    await page.mouse.down();
    const { width, height } = page.viewportSize();
    // A computer's column goes to the right of the room; a phone's slip up a little and across.
    const [dx, dy] = phone ? [width * 0.12, -height * 0.12] : [width * 0.62, height * 0.08];
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
    const at = await slips.boundingBox();
    console.log('slips', name('busy-moved'), JSON.stringify({ was, at }));
    await shot(page, name('busy-moved'));
    await slips.locator(phone ? '.ticket-fold' : '.slip-fold').click();
    await page.mouse.move(0, 0);
    await shot(page, name('busy-folded'));
    if (process.env.DBG) console.log(await page.evaluate(() => [...document.querySelectorAll('.ticket-fold, .ticket-fold *, .ticket-fold ~ *')].map(e => { const b = e.getBoundingClientRect(); return `${e.localName}.${e.className} ${b.left.toFixed(1)} ${b.width.toFixed(1)} sw${e.scrollWidth}`; }).join('\n')));
}

async function capture(browser, size) {
    const context = await browser.newContext({ baseURL: BASE, ...SIZES[size] });
    // The clock the kitchen's runner reads, made to run `__clock` times as fast.
    await context.addInitScript(() => {
        const real = performance.now.bind(performance);
        let rate = 1;
        let from = 0;
        let at = 0;
        performance.now = () => at + (real() - from) * rate;
        Object.defineProperty(window, '__clock', { set(next) { at = performance.now(); from = real(); rate = next; } });
    });
    if (TEXT !== 1) {
        await context.addInitScript(scale => {
            if (!localStorage.getItem('pmd:ui-settings')) localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, scale }));
        }, TEXT);
    }
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await bootToCafe(page, { lang: LANG, cafe: VETERAN });
    const title = page.locator('app-restaurant-title');
    const name = what => `${size}-${what}`;

    // The juice bar has something on its shelf, and somebody to drink it.
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        for (const [item, qty] of [['protein', 3], ['life_seed', 1], ['joy_seed', 2], ['blue_gummi', 4], ['cheri_berry', 6], ['pecha_berry', 5]]) {
            await api.grantItem(`cafe-screens:${item}`, item, qty, false);
        }
        for (const species of ['Pikachu', 'Eevee', 'Machop']) await api.recruit(species, 12);
    });

    if (wants('title')) await screens(page, name('title-new'));
    if (wants('records')) {
        await title.locator('button[data-choice=records]').click();
        await page.locator('app-restaurant-records-board').waitFor();
        await screens(page, name('records'));
        await closeDialog(page, 'app-restaurant-records-board');
        await title.waitFor();
    }
    if (wants('juice')) {
        await title.locator('button[data-choice=juiceBar]').click();
        const bar = page.locator('app-juice-bar-dialog');
        await bar.locator('button.tile.item').first().waitFor();
        await shot(page, name('juice-items'));
        await bar.locator('button.tile.item').last().click();
        await bar.locator('button.tile.member').first().waitFor();
        await shot(page, name('juice-members'));
        await closeDialog(page, 'app-juice-bar-dialog');
        await title.waitFor();
    }
    if (wants('lobby')) {
        await title.locator('.actions button').last().click();
        await title.waitFor({ state: 'detached' });
        await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('chef-table'));
        await page.locator('app-restaurant-lobby-dialog').waitFor();
        await tabs(page, name('lobby'), ['blueprint', 'menu', 'chefs', 'continue']);
        await closeDialog(page, 'app-restaurant-lobby-dialog');
        await page.evaluate(() => void window.__pmdTestApi.restaurantRoom('diner'));
        await title.waitFor({ timeout: WAIT_MS });
    }

    // Day 1, for real.
    await title.locator('button[data-choice=new]').click();
    await page.locator('app-restaurant-day-card .card').waitFor({ timeout: WAIT_MS });
    if (wants('day-card')) await screens(page, name('day-card'));
    await openDoors(page);
    if (wants('service')) {
        await page.evaluate(() => window.__pmdTestApi.restaurantBot(true));
        // The first pan on a stove: its dial, its chip and the prompt are up.
        for (const [n, tick] of [[1, 260], [2, 420], [3, 640]]) {
            await page.waitForFunction(at => window.__pmdTestApi.restaurantState().tick > at, tick, { timeout: 60_000 });
            await shot(page, name(`service-${n}`));
        }
    }
    if (!FAST && wants('results')) {
        await page.evaluate(rate => { window.__pmdTestApi.restaurantBot(true); window.__clock = rate; }, CLOCK);
        await phase(page, ['ended'], DAY_MS);
        await page.evaluate(() => { window.__clock = 1; window.__pmdTestApi.restaurantBot(false); });
        await page.locator('app-restaurant-results').waitFor({ timeout: WAIT_MS });
        await screens(page, name('results'));
        await page.locator('app-restaurant-results .actions button').last().click();
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', undefined, { timeout: WAIT_MS });
        await walkIn(page);
    } else {
        await page.evaluate(() => window.__pmdTestApi.restaurantBot(false));
    }

    // A run with six days behind it, planted from the day just cooked.
    if (FAST || !wants('results')) {
        if (!(await page.evaluate(() => window.__pmdTestApi.restaurantPlantRun()))) throw new Error(`${size}: no run was planted`);
        await openPause(page);
        await leave(page);
    }
    await page.evaluate(() => { document.querySelector('app-restaurant-title .actions button').click(); });
    await title.waitFor({ state: 'detached' });
    const run = await page.evaluate(async () => (await window.__pmdTestApi.exportSave()).townRecords[0].restaurant.runs?.[0] ?? null);
    if (!run) throw new Error(`${size}: day 1 left no run to continue`);
    await patchCafe(page, {
        // The last day has the most customers at once.
        runs: [BUSY_ONLY ? { ...run, day: 10, till: 320, ledger: [...LEDGER, ...LEDGER.slice(0, 3).map((day, i) => ({ ...day, day: 7 + i }))] } : { ...run, day: 7, till: 320, ledger: LEDGER }],
        runPay: [{ runId: run.runId, earned: LEDGER.reduce((sum, day) => sum + day.takings, 0) }],
        ...(SIGN ? { cafeName: SIGN } : {}),
    });
    await page.evaluate(() => void window.__pmdTestApi.restaurantRoom('open'));
    await title.waitFor({ timeout: WAIT_MS });
    if (wants('title')) await screens(page, name('title'));
    if (TITLE_ONLY) {
        await context.close();
        return;
    }

    await title.locator('button[data-choice=continue]').click();
    const planning = page.locator('app-restaurant-planning');
    await planning.waitFor({ timeout: WAIT_MS });
    if (BUSY_ONLY) {
        await busy(page, name, planning);
        await context.close();
        return;
    }
    if (wants('planning')) {
        await tabs(page, name('planning'), ['ledger', 'tomorrow', 'upgrades', 'layout', 'menu', 'radio']);
        await page.locator('app-restaurant-planning [role=tab]').nth(3).click();
        // By finger on a phone: the strip's own Pick up, Rotate and Put back are for one.
        const edit = planning.locator('.tab-panel .row-actions button').first();
        await (SIZES[size].hasTouch ? edit.tap() : edit.click());
        await planning.locator('.cursor-pane').waitFor();
        await shot(page, name('planning-editor'));
        await tapRoom(page, name('planning-editor'), planning);
        await planning.locator('.toggle').click();
        await screens(page, name('planning-editor-open'));
        await planning.locator('.discard').click();
    }
    if (wants('summary')) {
        // The second button until 2026-12-24, the last one since.
        const retire = planning.locator('.actions button.retire');
        await ((await retire.count()) ? retire : planning.locator('.actions button').nth(1)).click();
        await page.locator('.cdk-overlay-container [role=alertdialog] button').filter({ hasText: /Close for good|Cerrar|とじる|しめる/ }).first().click();
        await page.locator('app-restaurant-summary').waitFor({ timeout: WAIT_MS });
        await screens(page, name('summary'));
    }
    await context.close();
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    let failed = false;
    try {
        for (const size of RUN) {
            await capture(browser, size).catch(error => {
                failed = true;
                console.error(`${size}:`, error);
            });
        }
    } finally {
        await browser.close();
    }
    if (failed) process.exitCode = 1;
}

void main();
