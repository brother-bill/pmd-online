/**
 * Bag row captures (doc 85 BM-4, owner 2026-12-20: "keep the list; add each
 * item's sprite to its row", and see it before approving). Scene-level, not a
 * spec: boots a BUILT app on the High graphics preset, fills the town bag and
 * shoots the town menu's Bag page, then enters Tiny Woods, fills the run bag
 * and shoots the dungeon ground menu's Items page. Each shot is the whole
 * page and the menu element alone. No assertions: run it on a build of each
 * layout and look.
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi
 *   pnpm run e2e:serve &                     # GET and HEAD only, on 4201
 *   node scripts/capture-bag-rows.cjs http://localhost:4201 "$(node scripts/lib/records-dir.cjs review/bag-rows)" after
 *
 * The third argument is the file prefix (`before`, `after`). One size,
 * 1920x1080, where the design box is 1:1 with the screen. Playwright is
 * pmd-online's own devDependency; the boot is `@singularity/pmd-capture`'s.
 * Fleet jobs may run this; they may not run `playwright test`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { openApp, playFromMenu, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'bag-rows');
const PREFIX = process.argv[4] || 'current';

const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

/** A bag with a berry, seeds, an orb, food, a throwable and a TM: each kind of sprite. */
const ITEMS = [
    ['oran_berry', 3],
    ['pecha_berry', 2],
    ['apple_red', 1],
    ['big_apple', 1],
    ['blast_seed', 2],
    ['sleep_seed', 1],
    ['reviver_seed', 1],
    ['escape_orb', 1],
    ['wonder_orb', 1],
    ['iron_thorn', 9],
    ['gravelerock', 6],
    ['max_elixir', 1],
    ['tm_thunderbolt', 1],
];

/** A few rendered frames, so a signal change (and a sprite's load) has reached the screen. */
async function settle(page) {
    for (let i = 0; i < 6; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** Every sprite in the open menu has loaded or given up, so a shot never catches a half-drawn row. */
async function spritesSettled(page, selector) {
    await page.waitForFunction(
        sel => [...document.querySelectorAll(`${sel} img`)].every(img => img.complete),
        selector,
        { timeout: 20_000 },
    );
}

async function shoot(page, name, selector) {
    await spritesSettled(page, selector).catch(() => console.warn('[sprites] still loading at', name));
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

/** The Bag rows' heights, for the row-height note (doc 85 §9 Q2). */
async function rowHeights(page, name, selector) {
    const rows = await page.evaluate(sel => {
        const items = [...document.querySelectorAll(`${sel} .menu-scroll .menu-item`)];
        const name = document.querySelector(`${sel} .menu-scroll .item-name`);
        const art = document.querySelector(`${sel} .menu-scroll app-bag-row .art`);
        return {
            count: items.length,
            heights: [...new Set(items.map(r => Math.round(r.getBoundingClientRect().height)))],
            rowFont: items[0] ? getComputedStyle(items[0]).fontSize : null,
            nameFont: name ? getComputedStyle(name).fontSize : null,
            art: art ? Math.round(art.getBoundingClientRect().height) : null,
        };
    }, selector);
    console.log(`[rows] ${name}: ${JSON.stringify(rows)}`);
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 } });
    // The High preset (GraphicsSettingsService's stored shape, `pmd:graphics`).
    await context.addInitScript(() => localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high' })));
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    try {
        await openApp(page);
        await playFromMenu(page, { beats: BEATS });

        // The town Bag: the menu reads the bag on open, so fill it first.
        await page.evaluate(async items => {
            const api = window.__pmdTestApi;
            for (const [id, qty] of items) await api.addToBag(id, qty);
        }, ITEMS);
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen, null, { timeout: 30_000 });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().open, null, { timeout: 10_000 });
        const hub = 'app-hub-menu .ground-menu';
        await page.locator(`${hub} button.menu-item`, { hasText: /^\s*Bag\s*$/ }).click();
        await page.locator(`${hub} .menu-scroll`).waitFor({ state: 'visible', timeout: 10_000 });
        await shoot(page, 'town-bag', hub);
        await rowHeights(page, 'town bag', hub);
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');

        // The dungeon Items page.
        await enterDungeon(page, 'tiny-woods', { seed: 2211 });
        await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
        await page.waitForTimeout(3500); // COMMAND: the floor card's fade.
        await page.evaluate(items => {
            const api = window.__pmdTestApi;
            for (const [id, qty] of items) api.addToRunInventory(id, qty);
        }, ITEMS);
        // The bag key (I or B) opens the Items page straight from the floor.
        await page.keyboard.press('i');
        const ground = 'app-dungeon-ground-menu .ground-menu';
        await page.locator(`${ground} .menu-scroll`).waitFor({ state: 'visible', timeout: 10_000 });
        await shoot(page, 'dungeon-items', ground);
        await rowHeights(page, 'dungeon items', ground);
    } finally {
        await context.close();
        await browser.close();
    }
})();
