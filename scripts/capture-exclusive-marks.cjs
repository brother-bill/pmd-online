/**
 * Whom an exclusive item is for, on its icon (owner 2026-12-22: the 910
 * exclusive items share 98 pictures). The three options and today's look, on
 * the town Bag page and the storage list, at 1920x1080 and on a 390x844
 * phone, and on the dungeon's Items page at 1920x1080. One sheet each, the
 * four looks side by side:
 *
 *   A `portrait`  the species' portrait in the icon's bottom right corner
 *   B `sprite`    the species' idle sprite there
 *   C `beside`    nothing on the icon, the portrait beside the name
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-exclusive-marks.cjs http://localhost:4201 [outDir] [desktop|phone]
 *
 * The marks are a preview only `__pmdTestApi.useExclusiveMarkPreview` turns
 * on. It also prints, per option, what one storage page asked the CDN for
 * and how long until every mark on it was drawn, with the browser's cache
 * off. The two screens run side by side: about a minute in all. No
 * assertions: run it and look.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, enterDungeon, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '..', 'docs', 'design', 'previews', 'exclusive-marks'));

/** Look-alikes side by side (six Gold Torcs, four type families), and two ordinary piles. */
const BAG = [
    ['plant_torc', 1], ['volt_torc', 1], ['volcano_torc', 1], ['blaze_torc', 1], ['marsh_torc', 1], ['meteor_torc', 1],
    ['fiery_gem', 1], ['aqua_gem', 1], ['grass_gem', 1], ['prism_ruff', 1], ['oran_berry', 3], ['reviver_seed', 2],
];
/** Enough different species to fill the largest page. */
const STORED = [
    'plant_torc', 'volt_torc', 'volcano_torc', 'blaze_torc', 'marsh_torc', 'forest_torc', 'friend_torc', 'burning_torc',
    'screw_torc', 'fake_torc', 'meteor_torc', 'pidgeot_torc', 'sandy_torc', 'impact_torc', 'guard_ring', 'comet_ring',
    'cruel_ring', 'current_ring', 'draft_ring', 'faith_ring', 'emit_ring', 'red_armlet', 'water_float', 'heal_pendant',
    'power_bangle', 'life_ring', 'terra_ring', 'searing_ring', 'fiery_gem', 'aqua_gem', 'grass_gem', 'thunder_gem',
];
const STYLES = [
    ['Today', 'off'], ['A: portrait on the icon', 'portrait'], ['B: sprite on the icon', 'sprite'], ['C: portrait by the name', 'beside'],
];
/** The part of the screen a sheet shows, at its own size; the whole screen where there is none. */
const CROPS = {
    'storage-desktop': { x: 40, y: 312, width: 1840, height: 632 },
    'bag-desktop': { x: 656, y: 162, width: 608, height: 756 },
    'dungeon-bag-desktop': { x: 656, y: 162, width: 608, height: 756 },
    'bag-phone': { x: 0, y: 560, width: 390, height: 284 },
};
const SCREENS = [
    { name: 'desktop', viewport: { width: 1920, height: 1080 }, touch: false },
    { name: 'phone', viewport: { width: 390, height: 844 }, touch: true },
];
/** The town menu: over the canvas, or on a phone held upright a sheet in its own overlay pane. */
const HUB = ':is(app-hub-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet)';
const GROUND = 'app-dungeon-ground-menu .ground-menu';
const STORAGE = 'app-storage-dialog';

/** Every picture under `selector` has landed, so no shot catches a half-drawn page. */
async function settle(page, selector) {
    await page
        .waitForFunction(
            sel => {
                const marks = [...document.querySelectorAll(`${sel} app-exclusive-mark`)];
                const pictures = [...document.querySelectorAll(`${sel} img`)];
                return marks.every(mark => mark.children.length > 0 || mark.closest('.item-box, .panel')) && pictures.every(img => img.complete);
            },
            selector,
            { timeout: 15_000 },
        )
        .catch(() => console.warn('[marks] still loading in', selector));
    for (let i = 0; i < 4; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** The shots side by side, each under its title, pixel for pixel: wide ones two by two. Drawn in the page. */
function sheet(page, shots) {
    return page.evaluate(async list => {
        const images = await Promise.all(list.map(async ([title, b64]) => {
            const img = new Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            return { title, img };
        }));
        const { width: w, height: h } = images[0].img;
        const columns = w > h ? 2 : 4;
        const [gap, band] = [16, 44];
        const canvas = document.createElement('canvas');
        canvas.width = columns * (w + gap) + gap;
        canvas.height = Math.ceil(images.length / columns) * (h + band + gap);
        const g = canvas.getContext('2d');
        g.fillStyle = '#10131f';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.fillStyle = '#ffffff';
        g.font = '600 24px sans-serif';
        g.textBaseline = 'middle';
        images.forEach(({ title, img }, i) => {
            const x = gap + (i % columns) * (w + gap);
            const y = Math.floor(i / columns) * (h + band + gap);
            g.fillText(title, x, y + band / 2 + 2);
            g.drawImage(img, x, y + band);
        });
        return canvas.toDataURL('image/png').split(',')[1];
    }, shots);
}

async function run(browser, screen) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: screen.viewport, isMobile: screen.touch, hasTouch: screen.touch,
    });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn(`[${screen.name}]`, error.message));
    const style = value => page.evaluate(v => window.__pmdTestApi.useExclusiveMarkPreview(v), value);
    const shoot = async (surface, selector) => {
        const shots = [];
        for (const [title, value] of STYLES) {
            await style(value);
            await settle(page, selector);
            const clip = CROPS[`${surface}-${screen.name}`];
            shots.push([title, (await page.screenshot(clip ? { clip } : {})).toString('base64')]);
        }
        await style('off');
        const target = path.join(OUT, `${surface}-${screen.name}.png`);
        fs.writeFileSync(target, Buffer.from(await sheet(page, shots), 'base64'));
        console.log(`[${screen.name}] wrote ${path.basename(target)}`);
    };

    await openApp(page);
    await playFromMenu(page, { beats: HUB_ENTRY_BEATS });

    // Storage: the ids go in by the bag, with its own unpack button.
    // Counted once the town has stopped loading: its residents are sprites from the same folders.
    let lastRequest = Date.now();
    page.on('request', request => {
        if (/\/(portraits|sprites)\//.test(request.url())) lastRequest = Date.now();
    });
    const measure = async value => {
        while (Date.now() - lastRequest < 1500) await page.waitForTimeout(100); // COMMAND: until the network is quiet.
        const seen = [];
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        const urls = new Map();
        cdp.on('Network.responseReceived', e => urls.set(e.requestId, e.response.url));
        cdp.on('Network.loadingFinished', e => {
            const url = urls.get(e.requestId) ?? '';
            if (/\/(portraits|sprites)\//.test(url)) seen.push({ url, bytes: e.encodedDataLength });
        });
        const long = page.evaluate(
            () => new Promise(resolve => {
                let worst = 0;
                let last = performance.now();
                window.__stopFrames = () => resolve(Math.round(worst));
                const tick = now => {
                    worst = Math.max(worst, now - last);
                    last = now;
                    requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            }),
        );
        const start = Date.now();
        await style(value);
        if (value === 'off') await page.waitForTimeout(1500); // COMMAND: the page at rest, to read the other rows against.
        await settle(page, `${STORAGE} .grid`);
        const took = Date.now() - start;
        await page.evaluate(() => window.__stopFrames());
        const marks = await page.locator(`${STORAGE} .grid app-exclusive-mark`).count();
        const kb = Math.round(seen.reduce((sum, r) => sum + r.bytes, 0) / 102.4) / 10;
        console.log(`[${screen.name}] ${value}: ${marks} marks on the page, ${seen.length} requests, ${kb} KB, all drawn in ${took} ms, longest frame ${await long} ms`);
        await cdp.detach();
    };
    await page.evaluate(async items => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const id of items) await api.addToBag(id, 1);
        });
        api.openHubStation('storage');
    }, STORED);
    await page.locator(`${STORAGE} .deposit-bag:not([disabled])`).click({ timeout: 20_000 });
    await page.locator('app-pmd-dialog-frame').nth(1).waitFor();
    // The confirmation's Deposit has focus. The writes run with the game loop asleep (`arrange`).
    await page.evaluate(
        n => window.__pmdTestApi.arrange(async () => {
            document.activeElement.click();
            while ((await window.__pmdTestApi.storageContents()).length < n) await new Promise(r => setTimeout(r, 50));
        }),
        STORED.length,
    );
    await page.locator('app-pmd-dialog-frame').nth(1).waitFor({ state: 'detached' });
    await page.locator(`${STORAGE} [role=tab]`).nth(1).click();
    await page.locator(`${STORAGE} .grid.vault button.icon`).first().waitFor({ timeout: 10_000 });
    await page.locator(`${STORAGE} .grid.vault button.icon`).nth(1).focus();
    for (const [, value] of STYLES.slice(0, 3)) await measure(value);
    await shoot('storage', STORAGE);
    console.log(`[${screen.name}] label:`, await (async () => {
        await style('portrait');
        return page.locator(`${STORAGE} .grid.vault button.icon`).first().getAttribute('aria-label');
    })());
    await style('off');
    await page.evaluate(() => window.__pmdTestApi.closeDialogs());

    // The town Bag reads the bag as it opens, so it is filled first.
    await page.evaluate(async items => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const [id, qty] of items) await api.addToBag(id, qty);
        });
    }, BAG);
    // A phone player's way in is the deck's START: a key press would put the deck, and the sheet, away.
    const start = page.locator('app-touch-controls button', { hasText: 'START' });
    // Escape TOGGLES, and a press can go unanswered while a dialog leaves (e2e/helpers/hub-menu.ts).
    for (let press = 0; press < 4 && !(await page.evaluate(() => window.__pmdTestApi.hubMenu().open)); press++) {
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen, null, { timeout: 20_000 });
        if (screen.touch) await start.tap();
        else await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().open, null, { timeout: 2_000 }).catch(() => undefined);
    }
    await page.locator(`${HUB} button.menu-item`, { hasText: /^\s*Bag\s*$/ }).click({ timeout: 8_000 });
    await page.locator(`${HUB} app-bag-row`).first().waitFor({ timeout: 10_000 });
    // The phone's sheet holds one row a page: on to the second, a Torc.
    if (screen.touch) await page.locator(`${HUB} app-pmd-cursor-rail button`).last().tap();
    await shoot('bag', HUB);
    if (screen.touch) return context.close(); // The dungeon's rows are the town's, smaller: desktop shows them.
    for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');

    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForTimeout(3500); // COMMAND: the floor card's fade.
    await page.evaluate(items => {
        for (const [id, qty] of items) window.__pmdTestApi.addToRunInventory(id, qty);
    }, BAG);
    await page.keyboard.press('i');
    await page.locator(`${GROUND} app-bag-row`).first().waitFor({ timeout: 10_000 });
    await shoot('dungeon-bag', GROUND);
    return context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const done = await Promise.allSettled(SCREENS.filter(s => !process.argv[4] || process.argv[4] === s.name).map(screen => run(browser, screen)));
        for (const result of done) if (result.status === 'rejected') console.error(result.reason);
        process.exitCode = done.some(result => result.status === 'rejected') ? 1 : 0;
    } finally {
        await browser.close();
    }
})();
