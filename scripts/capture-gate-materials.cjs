/**
 * The dungeon gate's Materials section (owner 2026-12-23, doc 69 §4 [P]),
 * for the owner to look at before merge: Western Cave, which has a material
 * in each of the three bands, on a desktop and on a phone both ways.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-gate-materials.cjs http://localhost:4201 [outDir]
 *
 * Writes, to `outDir` (default `records/review/gate-materials`):
 * - `1-desktop-closed.png`, `2-desktop-open.png` (1920×1080);
 * - `3-phone-upright-open.png` (390×844);
 * - `4-phone-sideways-open.png` (844×390).
 *
 * The header is focused and opened by keyboard, so its ring is in every
 * picture. A chip outside the detail, or a detail that scrolls sideways,
 * fails the run.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu, openGateMap } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'gate-materials'));
const PLACE = 'Western Cave';
const SHOTS = [
    { width: 1920, height: 1080, closed: '1-desktop-closed', open: '2-desktop-open' },
    { width: 390, height: 844, open: '3-phone-upright-open' },
    { width: 844, height: 390, open: '4-phone-sideways-open' },
];

/** Wait until the gate's boxes hold still: a resize reaches it through observers, over several frames. */
const still = page =>
    page.evaluate(async () => {
        const read = () =>
            JSON.stringify(
                [...document.querySelectorAll('app-set-out-dialog, app-set-out-dialog .detail, [data-set-out-section="materials"]')].map(el => {
                    const { x, y, width, height } = el.getBoundingClientRect();
                    return [x, y, width, height];
                }),
            );
        let last = read();
        for (let quiet = 0, n = 0; quiet < 20 && n < 600; n++) {
            await new Promise(r => requestAnimationFrame(() => r(null)));
            const now = read();
            quiet = now === last ? quiet + 1 : 0;
            last = now;
        }
    });

/** Put the detail on `PLACE`, turning the list's pages until its row is there. */
async function pick(page, gate) {
    const row = gate.locator('.place-list button.place[data-kind="dungeon"]').filter({ hasText: PLACE });
    for (let i = 0; i < 8 && !(await row.count()); i++) {
        await page.keyboard.press('PageDown');
        await still(page);
    }
    await row.first().click({ timeout: 10_000 });
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1920, height: 1080 } });
        await openApp(page, {});
        await playFromMenu(page);
        await page.evaluate(() =>
            window.__pmdTestApi.arrange(async () => {
                await window.__pmdTestApi.setStoryFlag('team-alakazam-intro');
                await window.__pmdTestApi.markCleared('tiny-woods');
            }),
        );
        await openGateMap(page);
        const gate = page.locator('app-set-out-dialog');
        await gate.locator('[data-set-out-view="list"]').click();
        await gate.getByRole('tab', { name: /free exploration/i }).click();
        const section = gate.locator('[data-set-out-section="materials"]');
        const header = section.locator('button.lib-expansion-panel__header');

        for (const { width, height, closed, open } of SHOTS) {
            await page.setViewportSize({ width, height });
            await still(page);
            const there = await gate.locator('.banner-title').filter({ hasText: PLACE }).isVisible();
            if (!there) await pick(page, gate);
            if ((await header.getAttribute('aria-expanded')) === 'true') await header.click();
            await header.focus();
            await still(page);
            if (closed) await page.screenshot({ path: path.join(OUT, `${closed}.png`) });
            await page.keyboard.press('Enter');
            await section.locator('.chip').first().waitFor();
            await section.scrollIntoViewIfNeeded();
            await page.waitForFunction(() =>
                [...document.querySelectorAll('app-set-out-materials img')].every(img => img.complete && img.naturalWidth > 0),
            );
            await still(page);
            const faults = await section.evaluate(el => {
                const pane = el.closest('.detail');
                const box = pane.getBoundingClientRect();
                const out = [...el.querySelectorAll('.chip')].filter(chip => {
                    const r = chip.getBoundingClientRect();
                    return r.left < box.left || r.right > box.right;
                });
                return [
                    ...out.map(chip => `${chip.textContent.trim()} is outside the detail`),
                    ...(pane.scrollWidth > pane.clientWidth ? ['the detail scrolls sideways'] : []),
                ];
            });
            if (faults.length) throw new Error(`${width}x${height}: ${faults.join('; ')}`);
            await page.screenshot({ path: path.join(OUT, `${open}.png`) });
            console.log('wrote', open);
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
