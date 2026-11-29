import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { readSeoFacts, seoProblems, STATIC_BLOCK_ID } from '../../scripts/seo-head.mjs';

/**
 * The served page's real text (index.html's `#pmd-about`, owner 2026-11-28:
 * SEO for crawlers and AI assistants) never reaches a player's screen, and is
 * the whole page when scripts are off.
 *
 * It sits before app-root, so Angular's bootstrap (which empties app-root)
 * leaves it in the page, ahead of every overlay, and each overlay drawn while
 * the game boots carries data-nosnippet (owner 2026-11-29: Google quoted the
 * slow-boot notice as the site's snippet, the only text left mid-boot).
 *
 * What only a browser shows: the splash covering the block from the first
 * paint (layout, stacking and the head's styles, sampled with
 * `elementFromPoint`), the block surviving the bootstrap and tucked away once
 * the splash retires, and the head's noscript style. The head's tags and the block's words are held by
 * `scripts/seo-head.test.mjs` on the source and by `check-seo-head.mjs` on
 * every production build; the first test runs the same rules on the BUILT
 * page this server serves.
 *
 * Two contexts of its own, neither a COLD BOOT: no script of the app runs
 * in either (`.js` requests are aborted, or JavaScript is off), so neither
 * loads the game and neither reads the asset CDN (no `mirrorAssets`). The
 * booted check is the shared page, standing in the square.
 */

/** Points across the viewport, a 7x5 grid inset from the edges. */
const GRID = Array.from({ length: 7 * 5 }, (_, i) => ({ x: ((i % 7) + 0.5) / 7, y: (Math.floor(i / 7) + 0.5) / 5 }));

/** The served page as the browser lays it out before any of the app's scripts run. */
async function servedPage(browser: Browser, baseURL: string | undefined, options: { javaScriptEnabled: boolean }): Promise<Page> {
    const context = await browser.newContext({ baseURL, ...options });
    const page = await context.newPage();
    // The bundle never runs, so the page stays as served: the moment
    // before Angular is up, held still.
    if (options.javaScriptEnabled) await page.route('**/*.js', route => route.abort('blockedbyclient'));
    await page.goto('/', { waitUntil: 'load' });
    return page;
}

/** Which of the grid's points the static block is the topmost thing at. */
function blockOnTop(page: Page) {
    return page.evaluate(
        ({ grid, id }) => {
            const block = document.getElementById(id);
            return grid.filter(({ x, y }) => {
                const top = document.elementFromPoint(x * innerWidth, y * innerHeight);
                return !!block && !!top && block.contains(top);
            }).length;
        },
        { grid: GRID, id: STATIC_BLOCK_ID },
    );
}

test.describe.configure({ mode: 'serial' });

test('the served page carries the head and text, under the splash before boot', async ({ browser, baseURL }) => {
    const page = await servedPage(browser, baseURL, { javaScriptEnabled: true });
    try {
        // The built index.html, by the same rules as the production build's check.
        const facts = await page.evaluate(`(${readSeoFacts.toString()})(document)`);
        expect(seoProblems(facts as Parameters<typeof seoProblems>[0])).toEqual([]);

        await expect(page.locator(`body > #${STATIC_BLOCK_ID} h1`)).toHaveCount(1);
        await expect(page.locator('#pmd-boot-splash')).toBeVisible();
        expect(await blockOnTop(page), 'the static block shows through the splash').toBe(0);
        // Nor does it make the page scroll: no scrollbar beside the splash.
        expect(
            await page.evaluate(() => ({
                html: getComputedStyle(document.documentElement).overflowY,
                body: getComputedStyle(document.body).overflowY,
                scrollbar: innerWidth - document.documentElement.clientWidth,
            })),
        ).toEqual({ html: 'hidden', body: 'hidden', scrollbar: 0 });
    } finally {
        await page.context().close();
    }
});

test('with scripts off, the static text is the page', async ({ browser, baseURL }) => {
    const page = await servedPage(browser, baseURL, { javaScriptEnabled: false });
    try {
        await expect(page.locator('#pmd-boot-splash')).toBeHidden();
        await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
        expect(await blockOnTop(page)).toBeGreaterThan(0);
        // Playwright's text engine skips <noscript>, so the line is found by CSS.
        const notice = page.locator(`#${STATIC_BLOCK_ID} noscript p`);
        await expect(notice).toBeVisible();
        expect(await notice.evaluate(p => p.textContent)).toBe('PMD Online needs JavaScript turned on to play.');
    } finally {
        await page.context().close();
    }
});

test('the booted game keeps the static block for crawlers, and shows nothing of it', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    // app-root holds the app now, and the splash is retired.
    await expect(page.locator('app-root > *').first()).toBeAttached();
    await expect(page.locator('#pmd-boot-splash')).toHaveCount(0);
    // The block survived the bootstrap: still the first thing in body, words and all.
    const block = page.locator(`body > #${STATIC_BLOCK_ID}`);
    await expect(block).toHaveCount(1);
    expect(await block.textContent()).toMatch(/not affiliated with, endorsed or sponsored by/);
    expect(await page.evaluate(() => document.body.firstElementChild?.id)).toBe(STATIC_BLOCK_ID);
    // Tucked away: inert (no focus, no screen reader), clipped to nothing, on top nowhere.
    await expect(block).toHaveAttribute('inert', '');
    await expect(block).toHaveClass(/\btucked\b/);
    const box = await block.boundingBox();
    expect(box && box.width * box.height).toBeLessThanOrEqual(1);
    expect(await blockOnTop(page)).toBe(0);
    // Out of Chromium's accessibility tree, which a screen reader reads.
    // (Playwright's getByRole does not model inert, so it is asked directly.)
    const cdp = await page.context().newCDPSession(page);
    try {
        const { nodes } = await cdp.send('Accessibility.getFullAXTree');
        const exposed = nodes.filter(node => !node.ignored && /fan game in your browser|not affiliated with/.test(String(node.name?.value ?? '')));
        expect(exposed.map(node => node.role?.value)).toEqual([]);
    } finally {
        await cdp.detach();
    }
});
