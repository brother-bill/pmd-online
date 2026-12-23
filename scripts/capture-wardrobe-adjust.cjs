/**
 * The wardrobe's Adjust tab (owner, 2026-12-23): a 1920x1080 desktop and a
 * 390x844 phone held upright, for before / after stills the owner reads
 * before merge.
 *
 * The Pokémon is a Pikachu in a straw hat with a hat nudge saved from the
 * dialog itself. Opened from the main menu through the test API: no town, no
 * dungeon.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-wardrobe-adjust.cjs http://localhost:4201 [outDir] [species] [lang] [uiScale]
 *
 * Writes `desktop.png` and `phone.png` to `outDir` (default
 * `records/review/wardrobe-adjust`). For a "before", serve a build of the
 * commit to compare with and give another outDir.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'wardrobe-adjust'));
const SPECIES = process.argv[4] || 'Pikachu';
const LANG = process.argv[5] || 'en';
const UI_SCALE = Number(process.argv[6] || 1);
const VIEWS = {
    desktop: { viewport: { width: 1920, height: 1080 } },
    phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

/** Boot to the main menu with `species` in the roster, and open its wardrobe on Adjust, a hat on. */
async function openAdjust(browser, view, { base = BASE, species = SPECIES, lang = LANG, uiScale = UI_SCALE } = {}) {
    const context = await browser.newContext({ baseURL: base, ...view });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await page.addInitScript(
        settings => localStorage.setItem('pmd:ui-settings', JSON.stringify(settings)),
        { language: lang, scale: uiScale },
    );
    await openApp(page, {});
    await page.locator('[role=option]').first().waitFor();
    await page.evaluate(async name => {
        const api = window.__pmdTestApi;
        await api.completeQuiz('Docile', 'Charmander');
        await api.arrange(async () => {
            await api.addToRoster(name, 20, true);
            const entry = (await api.getRoster()).find(m => m.species === name);
            await api.updateRosterEntry(entry.id, { nickname: 'Sparky' });
        });
        await api.openHubStation('team');
    }, species);
    await page.locator('.icon[aria-label*="Sparky"]').click();
    // The row menu's second action, in every language.
    await page.locator('.cdk-overlay-container [role=menuitem]').nth(1).click();
    const dialog = page.locator('app-wardrobe-dialog');
    await dialog.locator('.choice').nth(1).click();
    await dialog.locator('[role=tab]').nth(1).click();
    await dialog.locator('app-wardrobe-adjust img').or(dialog.locator('app-wardrobe-preview img')).first().waitFor({ state: 'attached' });
    return { context, page, dialog };
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        await Promise.all(Object.entries(VIEWS).map(async ([name, view]) => {
            const { context, page, dialog } = await openAdjust(browser, view);
            // One facing with a nudge of its own, where the build has the picker.
            const facing = dialog.locator('input[value="down-right"]');
            if (await facing.count()) {
                await facing.check();
                await dialog.locator('.arrow').nth(1).click();
                await dialog.locator('.arrow').nth(1).click();
            }
            await page.mouse.move(0, 0);
            await page.waitForLoadState('networkidle');
            const file = path.join(OUT, `${name}.png`);
            await page.screenshot({ path: file });
            console.log('wrote', file);
            await context.close();
        }));
    } finally {
        await browser.close();
    }
}

module.exports = { openAdjust, VIEWS };

if (require.main === module) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}
