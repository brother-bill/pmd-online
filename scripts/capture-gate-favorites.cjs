/**
 * The dungeon gate's favorite stars, its Favorites tab and the "Kind of
 * place" line (owner 2026-12-24, doc 69 §4), for the owner to look at before
 * merge, on a desktop and on a phone both ways.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-gate-favorites.cjs http://localhost:4201 [outDir]
 *
 * Writes, to `outDir` (default `records/review/gate-favorites`), for each of
 * `1-desktop` (1920×1080), `2-phone-upright` (390×844) and
 * `3-phone-sideways` (844×390): `-list.png`, Free Exploration with two places
 * starred and focus on a star, `-tab.png`, the Favorites tab, and
 * `-detail.png`, a starred place's detail down at its kind and materials.
 *
 * A star under 24 CSS px, or one outside the list, fails the run.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu, openGateMap } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'gate-favorites'));
const STARRED = ['tiny-woods', 'mt-thunder'];
const SHOTS = [
    { width: 1920, height: 1080, name: '1-desktop' },
    { width: 390, height: 844, name: '2-phone-upright' },
    { width: 844, height: 390, name: '3-phone-sideways' },
];

/** Wait until the gate's boxes hold still: a resize reaches it through observers, over several frames. */
const still = page =>
    page.evaluate(async () => {
        const read = () =>
            JSON.stringify(
                [...document.querySelectorAll('app-set-out-dialog, app-set-out-dialog .detail, app-set-out-dialog .place-list li')].map(el => {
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
                for (const id of ['tiny-woods', 'frosty-forest', 'mt-thunder']) await window.__pmdTestApi.markCleared(id);
            }),
        );
        await openGateMap(page);
        const gate = page.locator('app-set-out-dialog');
        await gate.locator('[data-set-out-view="list"]').click();
        await gate.getByRole('tab', { name: /free exploration/i }).click();
        const star = id => gate.locator(`[data-set-out-star="${id}"]`);
        for (const id of STARRED) await star(id).click();

        for (const { width, height, name } of SHOTS) {
            await page.setViewportSize({ width, height });
            await gate.getByRole('tab', { name: /free exploration/i }).click();
            await still(page);
            await star(STARRED[0]).focus();
            const faults = await gate.locator('[data-set-out-star]').evaluateAll(stars =>
                stars.flatMap(el => {
                    const box = el.getBoundingClientRect();
                    const list = el.closest('.place-list').getBoundingClientRect();
                    const out = box.right > list.right + 0.5 || box.bottom > list.bottom + 0.5;
                    const size = `${el.dataset.setOutStar}: ${Math.round(box.width)}x${Math.round(box.height)}`;
                    return [...(box.width < 24 || box.height < 24 ? [`${size} is too small`] : []), ...(out ? [`${size} is outside the list`] : [])];
                }),
            );
            if (faults.length) throw new Error(`${name}: ${faults.join('; ')}`);
            const box = await star(STARRED[0]).boundingBox();
            console.log(name, 'star', Math.round(box.width), 'x', Math.round(box.height));
            await page.screenshot({ path: path.join(OUT, `${name}-list.png`) });

            await gate.getByRole('tab', { name: /favorites/i }).click();
            await still(page);
            await page.screenshot({ path: path.join(OUT, `${name}-tab.png`) });

            await gate.locator('.place-list button.place').nth(1).click();
            await still(page);
            await gate.locator('[data-set-out-place-kind]').scrollIntoViewIfNeeded();
            await page.screenshot({ path: path.join(OUT, `${name}-detail.png`) });
            const back = gate.locator('[data-set-out-page-back]');
            if (await back.isVisible()) await back.click();
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
