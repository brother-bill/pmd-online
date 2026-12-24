/**
 * What the team is holding, in the bag lists (owner 2026-12-24), for the
 * owner's look before it ships: the town Bag before and after a take, and the
 * dungeon's Items page and a held item's own page, at 1920x1080 and on a
 * 390x844 phone held upright (`only` names one).
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-bag-held.cjs http://localhost:4201 [outDir] [en|es|ja] [desktop|phone]
 *
 * It prints each bag row's height, how much of a holder's words is cut off,
 * and whether a face loaded. No assertions: run it, read it and look. About a
 * minute.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, waitForHub, enterDungeon, HUB_ENTRY_BEATS, DEFAULT_STARTER } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || '/tmp/bag-held');
const LANG = process.argv[4] || 'en';
const PACK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n', `${LANG}.json`), 'utf8'));
const SCREENS = [
    { name: 'desktop', viewport: { width: 1920, height: 1080 }, touch: false },
    { name: 'phone', viewport: { width: 390, height: 844 }, touch: true },
].filter(screen => !process.argv[5] || screen.name === process.argv[5]);

const BAG = [['oran_berry', 3], ['grass_gummi', 2], ['reviver_seed', 1]];
const HUB = ':is(app-hub-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet)';
const GROUND = ':is(app-dungeon-ground-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet)';

/** Every picture under `selector` has landed, then a few drawn frames. */
async function settle(page, selector) {
    await page
        .waitForFunction(
            sel => [...document.querySelectorAll(`${sel} img`)].every(img => img.complete)
                && [...document.querySelectorAll(`${sel} app-bag-holder .face`)].every(face => face.querySelector('img')),
            selector,
            { timeout: 15_000 },
        )
        .catch(() => console.warn('still loading in', selector));
    await page.evaluate(async () => {
        for (let i = 0; i < 6; i++) await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    });
}

const rows = (page, selector) =>
    page.evaluate(sel => [...document.querySelectorAll(`${sel} app-bag-row`)].map(row => {
        const words = row.querySelector('app-bag-holder .words');
        return {
            label: row.closest('button').getAttribute('aria-label'),
            height: Math.round(row.closest('button').getBoundingClientRect().height * 10) / 10,
            ...(words ? { cut: words.scrollWidth - words.clientWidth, face: !!row.querySelector('app-bag-holder img') } : {}),
        };
    }), selector);

async function run(browser, screen) {
    const context = await browser.newContext({ baseURL: BASE, viewport: screen.viewport, isMobile: screen.touch, hasTouch: screen.touch });
    await context.addInitScript(language => {
        const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{"v":1,"scale":1}');
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
    }, LANG);
    const page = await context.newPage();
    const where = `[${LANG} ${screen.name}]`;
    page.on('pageerror', error => console.warn(where, error.message));
    const shoot = async (surface, selector) => {
        await settle(page, selector);
        await page.screenshot({ path: path.join(OUT, `${surface}-${screen.name}${LANG === 'en' ? '' : `-${LANG}`}.png`) });
        console.log(where, surface, JSON.stringify(await rows(page, selector)));
    };

    await openApp(page);
    await page.evaluate(([starter, beats]) => {
        const api = window.__pmdTestApi;
        return beats.reduce((done, beat) => done.then(() => api.markStoryBeat(beat)), Promise.resolve(api.completeQuiz(starter.nature, starter.species)));
    }, [DEFAULT_STARTER, HUB_ENTRY_BEATS]);
    // The partner and the two held items, before the square stages.
    await page.evaluate(async items => {
        const api = window.__pmdTestApi;
        await api.recruitPartner('Pikachu');
        const roster = await api.getRoster();
        const held = ['power_band', 'pecha_scarf'];
        for (const [i, entry] of roster.filter(e => e.partySlot >= 0).slice(0, 2).entries()) await api.updateRosterEntry(entry.id, { heldItem: held[i] });
        for (const [id, qty] of items) await api.addToBag(id, qty);
    }, BAG);
    await page.locator('[role=option]', { hasText: new RegExp(`^\\s*${PACK.common_play}\\s*$`, 'i') }).click();
    await waitForHub(page);
    // The starting save's own notices, off the pictures.
    const notice = page.locator('[data-screen-notice] button');
    for (let i = 0; i < 6; i++) await notice.first().click({ timeout: 1_500 }).catch(() => undefined);

    const start = page.locator('app-touch-controls button', { hasText: 'START' });
    const menuOpen = () => page.evaluate(() => window.__pmdTestApi.hubMenu().open);
    for (let press = 0; press < 4 && !(await menuOpen()); press++) {
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen, null, { timeout: 20_000 });
        if (screen.touch) await start.tap();
        else await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().open, null, { timeout: 2_000 }).catch(() => undefined);
    }
    await page.locator(`${HUB} button.menu-item`, { hasText: new RegExp(`^\\s*${PACK.story.hub_menu.bag}\\s*$`) }).click({ timeout: 8_000 });
    const held = page.locator(`${HUB} button:has(app-bag-holder)`);
    // Hover shows its description; a tap would take it.
    await held.last().hover();
    if (screen.touch) {
        await held.last().dispatchEvent('pointerenter', { pointerType: 'mouse' });
    }
    await shoot('town-bag', HUB);
    await held.last().click();
    const pressed = Date.now();
    await page.locator(`${HUB} app-item-box .notice`).waitFor({ timeout: 15_000 });
    console.log(where, `taken after ${Date.now() - pressed} ms`);
    await shoot('town-bag-taken', HUB);
    for (let press = 0; press < 4 && (await menuOpen()); press++) {
        if (screen.touch) await start.tap();
        else await page.keyboard.press('Escape');
    }

    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForFunction(() => window.__pmdTestApi.dungeonState()?.phase === 'player', null, { timeout: 30_000 }).catch(() => undefined);
    for (let press = 0; press < 5 && !(await page.locator(`${GROUND} app-bag-row`).count()); press++) {
        if (screen.touch) {
            if (!(await page.locator(GROUND).count())) await start.tap();
            await page.locator(`${GROUND} button`, { hasText: new RegExp(`^\\s*${PACK.dungeon.hud.menu.items}`) }).first().click({ timeout: 3_000 }).catch(() => undefined);
        } else await page.keyboard.press('i');
        await page.locator(`${GROUND} app-bag-row`).first().waitFor({ timeout: 2_000 }).catch(() => undefined);
    }
    await shoot('dungeon-bag', GROUND);
    await page.locator(`${GROUND} button:has(app-bag-holder)`).first().click();
    await page.locator(`${GROUND} app-item-box .notice`).waitFor({ timeout: 10_000 });
    await shoot('dungeon-take', GROUND);
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const done = await Promise.allSettled(SCREENS.map(screen => run(browser, screen)));
        for (const result of done) if (result.status === 'rejected') console.error(result.reason);
        process.exitCode = done.some(result => result.status === 'rejected') ? 1 : 0;
    } finally {
        await browser.close();
    }
})();
