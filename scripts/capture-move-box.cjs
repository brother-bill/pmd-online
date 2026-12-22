/**
 * Move box captures (doc 85 §3, BM-2): the compact move box under the hub
 * Tab menu's Moves page and the dungeon ground menu's Moves page, on a BUILT
 * app at 1920x1080. For each page it steps the cursor down every move row
 * with the arrow keys, shoots the menu at each step and prints the box's
 * height and whether any line of it overflows, so "one fixed height for
 * every row" (the rows past the moves keep the info line at the box's
 * height) is seen in a real layout (jsdom has none). No assertions: run
 * it and look.
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi
 *   pnpm run e2e:serve &                     # GET and HEAD only, on 4201
 *   node scripts/capture-move-box.cjs http://localhost:4201 "$(node scripts/lib/records-dir.cjs review/move-box)"
 *
 * Playwright is pmd-online's own devDependency; the boot is
 * `@singularity/pmd-capture`'s. Fleet jobs may run this; they may not run
 * `playwright test`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { openApp, playFromMenu, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'move-box');

const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

/** A few rendered frames, so a signal change has reached the screen. */
async function settle(page) {
    for (let i = 0; i < 6; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** The box under `menu`: its move, its height, and any part whose content runs past its own box. */
async function measure(page, menu) {
    return page.evaluate(sel => {
        const box = document.querySelector(`${sel} app-move-box`);
        if (!box) {
            // A row past the moves (Link moves, Reorder moves): the info line, at the box's height.
            const info = document.querySelector(`${sel} div.menu-info`);
            return info ? { info: info.textContent.trim().slice(0, 40), height: Math.round(info.getBoundingClientRect().height) } : null;
        }
        const over = [...box.querySelectorAll('.line, .text, .stat.range')]
            .filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            .map(el => el.className);
        const focused = document.activeElement;
        return {
            move: box.getAttribute('data-move'),
            height: Math.round(box.getBoundingClientRect().height),
            clipped: box.scrollHeight > box.clientHeight + 1,
            over,
            describes: focused?.getAttribute('aria-describedby') === box.id,
        };
    }, menu);
}

async function walk(page, name, menu, steps) {
    for (let i = 0; i < steps; i++) {
        await settle(page);
        const facts = await measure(page, menu);
        console.log(`[box] ${name} #${i}: ${JSON.stringify(facts)}`);
        if (facts?.move) {
            const file = path.join(OUT, `${name}-${i}.png`);
            await page.locator(menu).first().screenshot({ path: file });
            console.log('wrote', file);
        }
        await page.keyboard.press('ArrowDown');
    }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    try {
        await openApp(page);
        await playFromMenu(page, { beats: BEATS });

        // The hub Tab menu: Team, then Moves. The row is enabled only where
        // the scene takes a move's use and the team's moves have loaded; a
        // boot that has neither skips this half and says so.
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen, null, { timeout: 30_000 });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().open, null, { timeout: 10_000 });
        const hub = 'app-hub-menu .ground-menu';
        await page.locator(`${hub} button`, { hasText: /^\s*Team\s*$/ }).first().click();
        const movesReady = await page
            .waitForFunction(() => document.querySelector('[data-testid="hub-menu-moves"]')?.disabled === false, null, {
                timeout: 15_000,
            })
            .then(() => true, () => false);
        if (movesReady) {
            await page.locator('[data-testid="hub-menu-moves"]').click();
            await page.locator(`${hub} app-move-box`).waitFor({ state: 'visible', timeout: 10_000 });
            await walk(page, 'hub-moves', hub, 4);
        } else {
            console.warn('[box] the hub Moves row stayed disabled on this boot; hub half skipped');
        }
        for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');

        // The dungeon ground menu: Moves.
        await enterDungeon(page, 'tiny-woods', { seed: 2211 });
        await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
        await page.waitForTimeout(3500); // COMMAND: the floor card's fade.
        await page.keyboard.press('Escape');
        const ground = 'app-dungeon-ground-menu .ground-menu';
        await page.locator(`${ground} .lib-game-menu-item`, { hasText: /^\s*Moves\s*$/ }).first().click();
        await page.locator(`${ground} app-move-box`).waitFor({ state: 'visible', timeout: 10_000 });
        await walk(page, 'dungeon-moves', ground, 5);
    } finally {
        await context.close();
        await browser.close();
    }
})();
