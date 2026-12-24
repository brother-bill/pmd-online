/**
 * Spinda's Café on every size of screen, with its menus open (owner,
 * 2026-12-24: "Make sure I can preview how this looks on all types of
 * devices/sizes with various menus open"): the title card, two days being
 * served with the day's panel closed and open, the pause menu, and the
 * Recipes page from both.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-cafe-menus.cjs http://localhost:4201 [outDir] [lang] [size,...] [layout,...] [recipe screens]
 *
 * One browser, one size after another: about a minute a size. Writes
 * `<size>-<what>.png` to `outDir` (default `records/review/cafe-menus`). For a "before", serve a build of the commit
 * to compare with and give another outDir: a page that build has not got is
 * skipped and said.
 *
 * It MEASURES the top bar's lowest edge in game px against
 * `HUD_BANDS.top`, what the room keeps clear for it (`ribbon`), and whether
 * the open day panel leaves the screen, cuts its text or crosses another part
 * of the HUD, as it is and with the longest text a day can have (`panel`), and
 * whether a mouse can walk from the badge into the panel (`hover`). A
 * phone's compact bar has no day badge, and the run says so.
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
    '1280x720': { viewport: { width: 1280, height: 720 } },
    '1024x768': { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true },
    '844x390': { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
    '390x844': { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const ONLY = process.argv[5] ? process.argv[5].split(',') : Object.keys(SIZES);
/** Layouts to serve a day in beside the default room's two, `diner`, `split` or `terrace`. */
const LAYOUTS = process.argv[6] ? process.argv[6].split(',') : [];
/** Any one step of the walk, at most: a step that takes longer is stuck. */
const WAIT_MS = 20_000;
/** Screens of the Recipes page at most: more than thirteen dishes fill. */
const MAX_SCREENS = Number(process.argv[7] || 12);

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

/** The open day panel in CSS px: what it runs past or lies under, as it is and with the longest text a day can have. */
const panelFit = () => {
    const el = document.querySelector('#restaurant-day-rule');
    const look = () => {
        const r = el.getBoundingClientRect();
        const faults = [];
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) faults.push('off the screen');
        if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) faults.push('text cut off');
        for (const other of ['app-restaurant-hud .rail', 'app-restaurant-hud .menu', 'app-chat-widget .log-head', 'app-hud-dock']) {
            for (const box of document.querySelectorAll(other)) {
                const b = box.getBoundingClientRect();
                if (b.width && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) faults.push(`crosses ${other}`);
            }
        }
        for (const [x, y] of [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]) {
            if (!el.contains(document.elementFromPoint(x, y))) faults.push(`covered at ${Math.round(x)},${Math.round(y)}`);
        }
        return { box: [r.left, r.top, r.right, r.bottom].map(Math.round), faults };
    };
    const now = look();
    // Day 1 has the longest rule, a later day up to four dishes under its own.
    const extra = document.createElement('span');
    extra.className = 'note';
    extra.textContent = 'On order today: Blaze Fritter, Leppa Smoothie, Lum Cure-All Soup and Wonder Parfait. '.repeat(2);
    for (const a of el.attributes) if (a.name.startsWith('_ngcontent')) extra.setAttribute(a.name, '');
    el.append(extra);
    const longest = look();
    extra.remove();
    return { now, longest };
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

/** The doors open: past the day's card, into the service, and its pictures: the room, then the day's panel open. */
async function serve(page, name) {
    await page.waitForFunction(() => window.__pmdTestApi.restaurantState()?.run, undefined, { timeout: WAIT_MS });
    const card = page.locator('app-restaurant-day-card .card');
    await card.waitFor({ timeout: 5000 }).catch(() => undefined);
    for (let i = 0; i < 20 && (await card.count()); i++) {
        await page.keyboard.press('Space');
        await card.waitFor({ state: 'detached', timeout: 1500 }).catch(() => undefined);
    }
    await phase(page, ['service']);
    await page.waitForFunction(() => window.__pmdTestApi.restaurantState().tick > 140, undefined, { timeout: WAIT_MS });
    await shot(page, name);
    const badge = page.locator('app-restaurant-day-badge button');
    if (!(await badge.count())) {
        // A phone's compact bar has the day's number and no badge.
        console.log(`${name}: no day badge on this screen`);
        return;
    }
    console.log('ribbon', name, JSON.stringify(await page.evaluate(ribbonEdge)));
    await badge.click();
    await shot(page, `${name}-panel`);
    console.log('panel', name, JSON.stringify(await page.evaluate(panelFit)));
    await badge.click();
    await badge.blur();
    // By hover alone, down from the badge into the panel: it must still be there.
    const from = await badge.boundingBox();
    const rule = page.locator('#restaurant-day-rule');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    const to = await rule.boundingBox();
    if (to) await page.mouse.move(from.x + from.width / 2, to.y + 20, { steps: 30 });
    console.log('hover', name, to && (await rule.isVisible()) ? 'stays open into the panel' : 'CLOSED on the way');
    await page.mouse.move(0, 0);
}

/** The solo pause, by a real Escape held until the scene has read it. */
async function openPause(page) {
    const pause = page.locator('app-restaurant-pause');
    for (let i = 0; i < 10 && !(await pause.count()); i++) {
        await page.keyboard.down('Escape');
        await pause.waitFor({ timeout: 1500 }).catch(() => undefined);
        await page.keyboard.up('Escape');
    }
    await pause.waitFor({ timeout: WAIT_MS });
}

/** Out to the grounds by the pause's last row, and in again: the title card is up. */
async function leave(page) {
    await page.locator('app-restaurant-pause .menu button').last().click();
    const ask = page.locator('.cdk-overlay-container [role=alertdialog]');
    await ask.getByRole('button', { name: /^(Leave|Salir|でる)$/ }).click();
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', undefined, { timeout: WAIT_MS });
    await requirePlayerPos(page, 'the Guild Grounds');
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
    await page.locator('app-restaurant-title').waitFor({ timeout: WAIT_MS });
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
    const title = page.locator('app-restaurant-title');
    await title.waitFor({ timeout: WAIT_MS });

    // Day 1, and a won day planted from it: the title card then has a run to
    // continue, and its Recipes page leads with that run's own menu.
    await title.locator('.menu button[data-choice=new], .menu button.lead').first().click();
    await serve(page, `${size}-day-1`);
    const planted = await page.evaluate(() => window.__pmdTestApi.restaurantPlantRun());
    if (!planted) throw new Error(`${size}: no run was planted`);
    await openPause(page);
    await leave(page);
    await shot(page, `${size}-title`);
    await recipes(page, 'app-restaurant-title', `${size}-recipes-title`);

    // Day 2 of it, with its real menu.
    await title.locator('.menu button.lead').click();
    await page.locator('app-restaurant-planning button.primary').click({ timeout: WAIT_MS });
    await serve(page, `${size}-day-2`);
    await openPause(page);
    await shot(page, `${size}-pause`);
    await recipes(page, 'app-restaurant-pause', `${size}-recipes-pause`);
    await leave(page);

    for (const layout of LAYOUTS) {
        await openRoom(page, layout);
        await title.locator('.menu button[data-choice=new]').click();
        await serve(page, `${size}-day-${layout}`);
        await openPause(page);
        await leave(page);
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
