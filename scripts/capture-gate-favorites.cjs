/**
 * The dungeon gate's favorite star, its ✓ for cleared, the Favorites tab and
 * the "Kind of place" line (owner 2026-12-24, doc 69 §4), for the owner to
 * look at before merge, in every language the game ships.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-gate-favorites.cjs http://localhost:4201 [outDir] [desktop|phone]
 *
 * Writes, to `outDir` (default `docs/design/previews/gate-favorites`), for
 * `desktop` (1280×720) and `phone` (390×844, touch) in en, es and ja:
 * - `list-<size>-<lang>.png`: Free Exploration with Tiny Woods starred and
 *   Frosty Forest's ✓ under it, the first two rows (all that fit in Japanese
 *   at 1280×720). Tiny Woods is cleared too, since it opens the others, but
 *   its two badges are taken, so its row says that in words only;
 * - `empty-<size>-<lang>.png`: the Favorites tab after its last star is off;
 * - `kind-<size>-<lang>.png`: Tiny Woods' detail at its kind and materials.
 *
 * A star under 24 CSS px, a star outside the list, a missing mark, or a raw
 * key on screen fails the run.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, openGateMap, waitForHub } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '..', 'docs/design/previews/gate-favorites'));
const ONLY = process.argv[4];
const CLEARED = 'frosty-forest';
const FAVORITE = 'tiny-woods';
const SIZES = [
    { name: 'desktop', viewport: { width: 1280, height: 720 }, touch: false },
    { name: 'phone', viewport: { width: 390, height: 844 }, touch: true },
].filter(size => !ONLY || size.name === ONLY);

/** Wait until the gate's boxes hold still: its layout follows observers, over several frames. */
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

async function shoot(page, size, lang) {
    await openGateMap(page);
    const gate = page.locator('app-set-out-dialog');
    // By id, never by name: the names are what changes with the language.
    const tab = key => gate.locator(`[role="tab"][id$="-tab-${key}"]`);
    const star = id => gate.locator(`[data-set-out-star="${id}"]`);
    const save = async kind => {
        await still(page);
        const raw = await gate.evaluate(el => /\b(set_out|story)\.[a-z_]+\./.exec(el.innerText)?.[0]);
        if (raw) throw new Error(`${size.name} ${lang}: a raw key on screen, ${raw}`);
        await page.screenshot({ path: path.join(OUT, `${kind}-${size.name}-${lang}.png`) });
    };
    await gate.locator('[data-set-out-view="list"]').click();
    await tab('free').click();
    await star(FAVORITE).click();
    await gate.locator(`[data-set-out-star="${FAVORITE}"][aria-pressed="true"]`).waitFor();
    const mark = gate.locator('li', { has: page.locator(`[data-set-out-star="${CLEARED}"]`) }).locator('[data-set-out-badge="cleared"]');
    if (!(await mark.textContent()).startsWith('✓')) throw new Error(`${size.name} ${lang}: no ✓ on ${CLEARED}`);
    await still(page);
    const faults = await gate.locator('[data-set-out-star]').evaluateAll(stars =>
        stars.flatMap(el => {
            const box = el.getBoundingClientRect();
            const list = el.closest('.place-list').getBoundingClientRect();
            const what = `${el.dataset.setOutStar} (${Math.round(box.width)}x${Math.round(box.height)})`;
            return [
                ...(box.width < 24 || box.height < 24 ? [`${what} is too small`] : []),
                ...(box.right > list.right + 0.5 || box.bottom > list.bottom + 0.5 ? [`${what} is outside the list`] : []),
            ];
        }),
    );
    // The first star brings the tab in and changes the list's height: focus stays on the star.
    if (!(await star(FAVORITE).evaluate(el => el === document.activeElement))) faults.push('focus left the star');
    // A Favorites tab past the rail's edge has the rail's ▾ to say so.
    const hidden = await tab('favorites').evaluate(el => {
        const list = el.closest('[role="tablist"]').getBoundingClientRect();
        return el.getBoundingClientRect().bottom > list.bottom + 1 && !document.querySelector('app-set-out-dialog .rail-more.below');
    });
    if (hidden) faults.push('the Favorites tab is out of sight with no cue');
    if (faults.length) throw new Error(`${size.name} ${lang}: ${faults.join('; ')}`);
    await save('list');

    await tab('favorites').click();
    await gate.locator('.place-list button.place').first().click();
    await gate.locator('[data-set-out-place-kind]').waitFor();
    await still(page);
    await gate.locator('[data-set-out-section="materials"]').scrollIntoViewIfNeeded();
    await gate.locator('[data-set-out-place-kind]').scrollIntoViewIfNeeded();
    await save('kind');
    const back = gate.locator('[data-set-out-page-back]');
    if (await back.isVisible()) await back.click();

    await star(FAVORITE).click();
    const empty = gate.locator('.places .empty');
    await empty.waitFor();
    await save('empty');
    console.log(size.name, lang, '|', (await tab('favorites').innerText()).replace(/\s+/g, ' '), '|', await empty.innerText());
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const size of SIZES) {
            const context = await browser.newContext({ baseURL: BASE, viewport: size.viewport, hasTouch: size.touch, isMobile: size.touch });
            const page = await context.newPage();
            await openApp(page, {});
            await playFromMenu(page);
            await page.evaluate(
                ids =>
                    window.__pmdTestApi.arrange(async () => {
                        await window.__pmdTestApi.setStoryFlag('team-alakazam-intro');
                        for (const id of ids) await window.__pmdTestApi.markCleared(id);
                    }),
                [FAVORITE, CLEARED],
            );
            await shoot(page, size, 'en');
            for (const lang of ['es', 'ja']) {
                // The boot presses Play by its English name, so the language changes over the save it made.
                await page.evaluate(language => {
                    const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}');
                    localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
                }, lang);
                await page.reload();
                await page.getByRole('option').first().waitFor({ timeout: 60_000 });
                // A finger on the phone: a key press would draw the keyboard's Q and E caps there.
                if (size.touch) await page.getByRole('option').first().tap();
                else await page.keyboard.press('Enter');
                await waitForHub(page);
                await shoot(page, size, lang);
            }
            await context.close();
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
