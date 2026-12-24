/**
 * Spinda's Café on every size of screen, with its menus open (owner,
 * 2026-12-24: "Make sure I can preview how this looks on all types of
 * devices/sizes with various menus open"): the title card, a day being
 * served in each layout (the clock, the day's ribbon and the counters under
 * them), the pause menu, and the Recipes page from both.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-cafe-menus.cjs http://localhost:4201 [outDir] [lang] [size,...] [layout,...]
 *
 * One browser, one size after another: about a minute a size. Writes `<size>-<what>.png` to `outDir` (default
 * `records/review/cafe-menus`). For a "before", serve a build of the commit
 * to compare with and give another outDir: a page that build has not got is
 * skipped and said.
 *
 * Beside the ribbon it MEASURES: the top bar's lowest edge in game px,
 * against `HUD_BANDS.top`, what the room keeps clear for it. Printed as
 * `ribbon`, one line per size and layout.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { bootToHub, enterNorth, requirePlayerPos, waitForHub, waitForPlayerControl } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'cafe-menus'));
const LANG = process.argv[4] || 'en';
const SIZES = {
    '1920x1080': { viewport: { width: 1920, height: 1080 } },
    '1366x768': { viewport: { width: 1366, height: 768 } },
    '844x390': { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
    '390x844': { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const ONLY = process.argv[5] ? process.argv[5].split(',') : Object.keys(SIZES);
const LAYOUTS = process.argv[6] ? process.argv[6].split(',') : ['open', 'diner', 'split', 'terrace'];
/** Any one step of the walk, at most: a step that takes longer is stuck. */
const WAIT_MS = 20_000;
/** Screens of the Recipes page at most: more than thirteen dishes fill. */
const MAX_SCREENS = 12;

const state = page => page.evaluate(() => window.__pmdTestApi.restaurantState());
const phase = async (page, wanted) => {
    await page.waitForFunction(want => want.includes(window.__pmdTestApi.restaurantState()?.phase), wanted, { timeout: WAIT_MS });
};

/** Every picture on the page has arrived (or failed), and two frames have been drawn. */
async function settle(page) {
    // The café's music and presence keep a connection busy now and then: a bound, not a must.
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
    await page.evaluate(async () => {
        await Promise.all([...document.images].map(img => img.complete || new Promise(r => { img.onload = img.onerror = r; })));
        for (let i = 0; i < 2; i++) await new Promise(r => requestAnimationFrame(r));
    });
}

/** The top dialog's scroller, one screen on; false at its end. */
const scrollOn = () => {
    const el = [...document.querySelectorAll('.cdk-overlay-container [data-pmd-scroll-region]')].pop();
    if (!el) return false;
    const from = el.scrollTop;
    el.scrollTop += el.clientHeight * 0.88;
    return el.scrollTop > from + 2;
};

/** The top bar in game px: its lowest edge, and what sits lowest. */
const ribbonEdge = () => {
    const canvas = document.querySelector('canvas').getBoundingClientRect();
    const perPx = 1080 / canvas.height;
    const edge = selector => {
        const el = document.querySelector(`app-restaurant-hud ${selector}`);
        return el ? Math.round((el.getBoundingClientRect().bottom - canvas.top) * perPx) : null;
    };
    return { clock: edge('.clock'), ribbon: edge('.ribbon'), badge: edge('.day-badge') };
};

async function shot(page, name) {
    await settle(page);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file });
    console.log('wrote', file);
}

/** The Recipes page from the menu that is open, a screen at a time, then closed. */
async function recipes(page, menu, name) {
    const row = page.locator(`${menu} .menu button[data-choice=recipes]`);
    if (!(await row.count())) {
        console.log(`${name}: no Recipes row in this build`);
        return;
    }
    await row.click();
    await page.locator('app-restaurant-recipes').waitFor();
    await page.mouse.move(0, 0);
    for (let n = 1; n <= MAX_SCREENS; n++) {
        await shot(page, `${name}-${n}`);
        if (!(await page.evaluate(scrollOn))) break;
    }
    await page.keyboard.press('Escape');
    await page.locator('app-restaurant-recipes').waitFor({ state: 'detached' });
    await page.locator(menu).waitFor();
}

/** The café, in `layout`, with its title card up. */
async function openRoom(page, layout) {
    const title = page.locator('app-restaurant-title');
    // The card of the room being left must be gone before the new room's is looked for.
    const old = await title.elementHandle();
    await page.evaluate(id => window.__pmdTestApi.restaurantRoom(id), layout);
    await page.waitForFunction(el => !el.isConnected, old, { timeout: WAIT_MS });
    await title.waitFor({ timeout: WAIT_MS });
}

async function capture(browser, size, view) {
    const context = await browser.newContext({ baseURL: BASE, ...view });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await bootToHub(page, {});
    // The kitchen's own lesson is worked: every row of the title card is there.
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const beat of ['act1.awakening', 'square.restaurant']) await api.markStoryBeat(beat);
            const blob = await api.exportSave();
            const townRecords = {
                id: 'main', pendingRegistrations: [], pendingAcquisitions: [], pendingReleases: [], pendingRunReports: [],
                pendingPrizes: [], collectedIds: [], attestation: null, updatedAt: new Date().toISOString(),
                ...blob.townRecords?.[0],
            };
            townRecords.restaurant = { v: 1, xp: 0, dishes: [], blueprints: [], best: {}, paidServices: [], ...townRecords.restaurant, tutorialDone: true };
            await api.importSave({ ...blob, townRecords: [townRecords] });
        });
    });
    if (LANG !== 'en') {
        // The boot presses Play by its English name, so the language changes over the save it made.
        await page.evaluate(language => {
            const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}');
            localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
        }, LANG);
        await page.reload();
        await page.getByRole('option').first().waitFor({ timeout: 60_000 });
        await page.keyboard.press('Enter');
        await waitForHub(page);
    }
    await enterNorth(page);
    await requirePlayerPos(page, 'the Guild Grounds');
    await waitForPlayerControl(page, WAIT_MS);
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'RestaurantScene', undefined, { timeout: WAIT_MS });
    await page.locator('app-restaurant-title').waitFor({ timeout: WAIT_MS });
    const title = page.locator('app-restaurant-title');
    await shot(page, `${size}-title`);
    await recipes(page, 'app-restaurant-title', `${size}-recipes-title`);

    const phone = view.isMobile === true;
    for (const layout of phone ? LAYOUTS.slice(0, 1) : LAYOUTS) {
        if (layout !== 'open') await openRoom(page, layout);
        await title.locator('.menu button.lead').click();
        await page.waitForFunction(() => window.__pmdTestApi.restaurantState()?.run, undefined, { timeout: WAIT_MS });
        const card = page.locator('app-restaurant-day-card .card');
        for (let i = 0; i < 20 && (await card.count()); i++) {
            await page.keyboard.press('Space');
            await page.evaluate(() => new Promise(r => requestAnimationFrame(r)));
            await card.waitFor({ state: 'detached', timeout: 1500 }).catch(() => undefined);
        }
        await phase(page, ['service']);
        await page.waitForFunction(() => window.__pmdTestApi.restaurantState().tick > 420, undefined, { timeout: WAIT_MS });
        await shot(page, `${size}-day-${layout}`);
        if (!phone) console.log('ribbon', size, layout, JSON.stringify(await page.evaluate(ribbonEdge)));
        const pause = page.locator('app-restaurant-pause');
        for (let i = 0; i < 10 && !(await pause.count()); i++) {
            await page.keyboard.down('Escape');
            await pause.waitFor({ timeout: 1500 }).catch(() => undefined);
            await page.keyboard.up('Escape');
        }
        if (layout === LAYOUTS[0]) {
            await shot(page, `${size}-pause`);
            await recipes(page, 'app-restaurant-pause', `${size}-recipes-pause`);
        }
        console.log('phase', size, layout, (await state(page)).phase);
        // Out to the grounds and in again: a run given up leaves the room as it was.
        await pause.locator('.menu button').last().click();
        await page.locator('.cdk-overlay-container [role=alertdialog] button').filter({ hasText: /./ }).last().waitFor();
        await page.evaluate(() => {
            const ask = document.querySelector('.cdk-overlay-container [role=alertdialog]');
            const yes = [...ask.querySelectorAll('button')].find(b => /^(Leave|Salir|でる)$/.test(b.textContent.trim()));
            yes.click();
        });
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', undefined, { timeout: WAIT_MS });
        await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
        await title.waitFor({ timeout: WAIT_MS });
    }
    await context.close();
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const size of ONLY) await capture(browser, size, SIZES[size]);
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
