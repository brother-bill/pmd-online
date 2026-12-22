/**
 * The dungeon's bottom bar on a phone on its side, in the two layouts the
 * owner chooses between (doc 69 §7, 2026-12-22):
 *   - a: the move cards, More, Bag and Menu on top, the quick slots under them;
 *   - b: the quick slots on top, the move cards, More, Bag and Menu under them.
 * Each at 844x390 and 640x360 with the touch deck pinned on screen, one PNG
 * apiece: `landscape-bar-<layout>-<width>x<height>.png`.
 *
 *   pnpm run e2e:build
 *   pnpm run e2e:serve &          # 4201, the assets proxied from the CDN
 *   node scripts/capture-landscape-bar.cjs http://localhost:4201 docs/design/previews
 *
 * Layout B is `data-landscape-bar="items-first"` on <html>, which only this
 * script sets (dungeon-hud-overlay.component.ts). Beside each picture it
 * measures the bar and every button on it against every touch control, and
 * exits 1 when one overlaps, is under 44 CSS px or leaves the screen.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'landscape-bar');

/** The e2e suite's entry beats (`e2e/helpers/boot.ts`). */
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const SIZES = [{ width: 844, height: 390 }, { width: 640, height: 360 }];
const LAYOUTS = { a: null, b: 'items-first' };
/** What quick slots 1-4 hold. */
const ITEMS = [['oran_berry', 3], ['pecha_berry', 2], ['max_elixir', 1], ['reviver_seed', 2]];

/** Settings → Controls → On-screen controls: Always (`e2e/helpers/touch-deck.ts`). */
const PIN_DECK = () => localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, onScreenControls: 'always' }));

async function settle(page) {
    for (let i = 0; i < 10; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** Put `ITEMS` in quick slots 1-4 the player's way: tap the empty slot, tap the item. */
async function fillSlots(page) {
    for (const [key, qty] of ITEMS) await page.evaluate(([k, n]) => window.__pmdTestApi.grantRunItems(k, n), [key, qty]);
    const order = await page.evaluate(() => window.__pmdTestApi.runBagStacks().map(s => s.itemKey));
    for (const [slot, [key]] of ITEMS.entries()) {
        await page.locator(`app-dungeon-quick-items button[data-quick-slot="${slot + 1}"]`).tap();
        const rows = page.locator('app-dungeon-ground-menu .item-entry');
        await rows.nth(order.indexOf(key)).tap();
        await rows.first().waitFor({ state: 'hidden', timeout: 10_000 });
    }
}

/** The bar's boxes, and what is wrong with them against the touch deck. */
function measure(page) {
    return page.evaluate(() => {
        const box = el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
        };
        const all = (sel, name) => Array.from(document.querySelectorAll(sel))
            .map(el => ({ name: `${name} ${el.getAttribute('aria-label') || el.textContent.trim()}`.replace(/\s+/g, ' ').slice(0, 60), ...box(el) }))
            .filter(b => b.w > 0 && b.h > 0);
        const controls = all('app-touch-controls button, app-touch-controls .stick-base:not(.planted)', 'deck');
        const bar = all('app-dungeon-hud-overlay .bottom-bar', 'bar').map(b => ({ ...b, name: 'bar' }));
        const targets = all('app-dungeon-move-cards button, app-dungeon-quick-items button', 'target');
        const faults = [];
        if (controls.length < 8) faults.push(`only ${controls.length} touch controls drawn`);
        if (bar.length !== 1) faults.push('no bar drawn');
        if (document.querySelectorAll('app-dungeon-quick-items button[data-quick-slot]').length !== 4) faults.push('not four quick slots');
        if (document.querySelector('app-dungeon-quick-items button.empty[data-quick-slot]')) faults.push('a quick slot is empty');
        for (const p of [...bar, ...targets]) {
            for (const c of controls) {
                if (Math.min(c.right, p.right) - Math.max(c.left, p.left) > 0.5 && Math.min(c.bottom, p.bottom) - Math.max(c.top, p.top) > 0.5) {
                    faults.push(`${p.name} overlaps ${c.name}`);
                }
            }
            if (p.left < 0 || p.top < 0 || p.right > innerWidth || p.bottom > innerHeight) faults.push(`${p.name} leaves the screen`);
        }
        for (const t of targets) if (t.w < 43.5 || t.h < 43.5) faults.push(`${t.name} is ${t.w.toFixed(1)}x${t.h.toFixed(1)}`);
        const round = b => `${b.name}: x ${b.left.toFixed(0)}-${b.right.toFixed(0)}, y ${b.top.toFixed(0)}-${b.bottom.toFixed(0)}`;
        return { faults, boxes: [...bar, ...targets, ...controls].map(round) };
    });
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    let failed = false;
    try {
        // deviceScaleFactor stays 1: the emulated one moves devicePixelRatio
        // and not the canvas's device box (CLAUDE.md), so the floor would blur.
        const context = await browser.newContext({ baseURL: BASE, viewport: SIZES[0], isMobile: true, hasTouch: true });
        await context.addInitScript(PIN_DECK);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        page.on('pageerror', error => console.warn('[pageerror]', error.message));
        await bootToHub(page, { beats: BEATS });
        await enterDungeon(page, 'tiny-woods', { seed: 3114 });
        await page.locator('app-dungeon-quick-items button[data-quick-slot="1"]').waitFor({ state: 'visible', timeout: 30_000 });
        await page.waitForTimeout(3500); // COMMAND: the floor card's fade, sprites and atlases arriving.
        await fillSlots(page).catch(async error => {
            await page.screenshot({ path: path.join(OUT, 'fault.png') });
            throw error;
        });
        for (const viewport of SIZES) {
            await page.setViewportSize(viewport);
            for (const [layout, attribute] of Object.entries(LAYOUTS)) {
                await page.evaluate(value => {
                    if (value) document.documentElement.setAttribute('data-landscape-bar', value);
                    else document.documentElement.removeAttribute('data-landscape-bar');
                }, attribute);
                await page.waitForTimeout(1000); // COMMAND: the canvas's resize and the camera's ease.
                await settle(page);
                const name = `landscape-bar-${layout}-${viewport.width}x${viewport.height}`;
                const { faults, boxes } = await measure(page);
                console.log(`${name}\n  ${boxes.join('\n  ')}\n  ${faults.length ? `FAULTS: ${faults.join('; ')}` : 'clear'}`);
                if (faults.length > 0) failed = true;
                await page.screenshot({ path: path.join(OUT, `${name}.png`), type: 'png' });
            }
        }
    } finally {
        await browser.close();
    }
    if (failed) process.exitCode = 1;
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
