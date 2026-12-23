/**
 * The Team & Guild Register's Info panel (ticket of 2026-12-23): the whole
 * panel, scrolled a screen at a time, on a 1920x1080 desktop and a 390x844
 * phone held upright, for before / after stills the owner reads before merge.
 *
 * The Pokémon is a nicknamed Gengar with a held item, IQ skills, a vitamin
 * and four moves, so every section has rows. Opened from the main menu
 * through the test API: no town, no dungeon.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-register-info.cjs http://localhost:4201 [outDir] [lang] [uiScale]
 *
 * Writes `desktop-<n>.png` and `phone-<n>.png` to `outDir` (default
 * `records/review/register-info`). For a "before", serve a build of the
 * commit to compare with and give another outDir.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'register-info'));
const LANG = process.argv[4] || 'en';
const UI_SCALE = Number(process.argv[5] || 1);
const VIEWS = {
    desktop: { viewport: { width: 1920, height: 1080 } },
    phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
/** Screens per view: more than the panel has at UI scale 1. */
const MAX_SCREENS = 6;

/** Scroll the panel's scroller `screens` of itself down; false at its end. */
function scrollPanel(screens) {
    let el = document.querySelector('.panel');
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) {
        el = el.parentElement;
    }
    if (!el) return false;
    const from = el.scrollTop;
    el.scrollTop += el.clientHeight * screens;
    return el.scrollTop > from + 2;
}

async function capture(browser, name, view) {
    const context = await browser.newContext({ baseURL: BASE, ...view });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await page.addInitScript(
        settings => localStorage.setItem('pmd:ui-settings', JSON.stringify(settings)),
        { language: LANG, scale: UI_SCALE },
    );
    await openApp(page, {});
    await page.locator('[role=option]').first().waitFor();
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.completeQuiz('Docile', 'Charmander');
        await api.arrange(async () => {
            await api.addToRoster('Gengar', 34, true);
            const gengar = (await api.getRoster()).find(m => m.species === 'Gengar');
            await api.updateRosterEntry(gengar.id, {
                nickname: 'Shade',
                heldItem: 'power_band',
                iq: 160,
                statBoosts: { spAtk: 2 },
                moves: ['Shadow Ball', 'Hypnosis', 'Dream Eater', 'Sludge Bomb'],
            });
        });
        await api.openHubStation('team');
    });
    await page.locator('.icon[aria-label*="Shade"]').click();
    // Info is the menu's first action.
    await page.locator('.cdk-overlay-container [role=menuitem]').first().click();
    await page.locator('.panel [data-move-list]').waitFor();
    // Off the panel: a move row scrolled under a resting mouse opens its card.
    await page.mouse.move(0, 0);
    await page.waitForLoadState('networkidle');
    for (let n = 1; n <= MAX_SCREENS; n++) {
        const file = path.join(OUT, `${name}-${n}.png`);
        await page.screenshot({ path: file });
        console.log('wrote', file);
        if (!(await page.evaluate(scrollPanel, 0.92))) break;
    }
    await context.close();
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const [name, view] of Object.entries(VIEWS)) await capture(browser, name, view);
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
