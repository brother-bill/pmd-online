/**
 * Menu chrome captures (owner playtest 2026-11-22: the dungeon's Action menu
 * "menu items don't align with the header title", and the green pixel border
 * goes from it and from the main menu). Scene-level, not a spec: boots a
 * BUILT app, shoots the main menu, then enters Tiny Woods and shoots the
 * Tab menu's pages (Actions, Moves, Items, Party), each as the whole page
 * and as the menu element alone. No assertions: run it on a build of each
 * layout and look.
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi
 *   pnpm run e2e:serve &                     # GET and HEAD only, on 4201
 *   node scripts/capture-menu-chrome.cjs http://localhost:4201 docs/review/menu-chrome after
 *
 * The third argument is the file prefix (`before`, `after`). Sizes:
 * 2560x1440, and a 390x844 portrait phone with touch (where the main menu is
 * a sheet in the band under the canvas). Playwright is a root workspace dep,
 * required by absolute path per the `verify` skill; the boot is
 * `@singularity/pmd-capture`'s. Fleet jobs may run this; they may not run
 * `playwright test`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { openApp, playFromMenu, enterDungeon } = require(
    path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation'),
);

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || 'docs/review/menu-chrome';
const PREFIX = process.argv[4] || 'current';

const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

const VIEWS = [
    { name: 'wide', viewport: { width: 2560, height: 1440 } },
    { name: 'phone', viewport: { width: 390, height: 844 }, extra: { hasTouch: true, isMobile: true } },
];

/** A few rendered frames, so a signal change has reached the screen. */
async function settle(page) {
    for (let i = 0; i < 6; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function shoot(page, name, selector) {
    await settle(page);
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    console.log('wrote', file);
    const element = page.locator(selector).first();
    if (await element.isVisible()) {
        const crop = path.join(OUT, `${PREFIX}-${name}-menu.png`);
        await element.screenshot({ path: crop });
        console.log('wrote', crop);
    }
}

/** The title/inset geometry of the open Tab menu: where each left edge starts. */
async function edges(page, name) {
    const report = await page.evaluate(() => {
        const panel = document.querySelector('.ground-menu');
        if (!panel) return null;
        const left = panel.getBoundingClientRect().left;
        const textLeft = el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const rect = [...range.getClientRects()].find(r => r.width > 0);
            return rect ? Math.round(rect.left - left) : null;
        };
        const title = panel.querySelector('.menu-title');
        const labels = [...panel.querySelectorAll('.item-name')].map(textLeft);
        const heights = [...panel.querySelectorAll('.lib-game-menu-item, .menu-item')].map(r =>
            Math.round(r.getBoundingClientRect().height),
        );
        const style = getComputedStyle(panel);
        return {
            title: title ? textLeft(title) : null,
            labels,
            heights,
            border: `${style.borderLeftWidth} ${style.borderLeftStyle} ${style.borderLeftColor}`,
            borderImage: style.borderImageSource,
        };
    });
    console.log(`[edges] ${name}`, JSON.stringify(report));
}

async function captureView(browser, view) {
    const context = await browser.newContext({ baseURL: BASE, viewport: view.viewport, ...(view.extra ?? {}) });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForTimeout(2500); // COMMAND: the title's fade-in and the cursor sprite.
    await shoot(page, `${view.name}-main-menu`, 'app-menu-overlay lib-game-menu');

    await playFromMenu(page, { beats: BEATS });
    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForTimeout(3500); // COMMAND: the floor card's fade.
    // A few stacks, so the Items page opens and its rows have names to align.
    await page.evaluate(() => {
        const api = window.__pmdTestApi;
        for (const [key, count] of [['oran_berry', 3], ['apple_red', 1], ['pecha_berry', 2]]) {
            api.addToRunInventory(key, count);
        }
    });

    const open = async () => {
        await page.keyboard.press('Tab');
        await page.locator('.ground-menu').waitFor({ state: 'visible', timeout: 10_000 });
    };
    const back = async () => page.keyboard.press('Backspace');
    const pick = async label => {
        await page.locator('.ground-menu [role="option"]', { hasText: label }).first().click();
        await settle(page);
    };

    await open();
    await shoot(page, `${view.name}-actions`, '.ground-menu');
    await edges(page, `${view.name} actions`);
    for (const [label, slug] of [
        ['Moves', 'moves'],
        ['Items', 'items'],
        ['Party', 'party'],
    ]) {
        await pick(label);
        await shoot(page, `${view.name}-${slug}`, '.ground-menu');
        await edges(page, `${view.name} ${slug}`);
        await back();
        await settle(page);
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    for (const view of VIEWS) {
        await captureView(browser, view).catch(error => console.warn(`[${view.name}]`, error.message));
    }
    await browser.close();
})();
