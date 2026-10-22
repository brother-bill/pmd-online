import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

// COLD BOOT (takes Playwright's own `{ page }`, not the shared `{ game }`):
// the subject is the public /wiki reader, which boots no game, so a page
// standing in the square has nothing to offer it.

async function reader(page: Page, fragment = ''): Promise<void> {
    // Public reader only: no account, game save or auth/provider hooks.
    // Optional discussion/health reads may report unavailable locally.
    await page.route('**/api/**', route => route.request().method() === 'GET'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Unavailable in local reader acceptance"}' })
        : route.abort('blockedbyclient'));
    await page.goto('/wiki' + fragment, { waitUntil: 'load' });
    await expect(page.locator('app-wiki')).toBeVisible();
}
async function viewportOwned(page: Page): Promise<void> {
    await expect.poll(() => page.evaluate(() => {
        const host = document.querySelector('app-wiki');
        if (!host) return null;
        const rect = host.getBoundingClientRect();
        return { top: rect.top, height: rect.height, width: rect.width,
            viewportHeight: innerHeight, viewportWidth: innerWidth,
            documentScroll: document.scrollingElement?.scrollTop };
    })).toEqual({
        top: 0, height: page.viewportSize()?.height, width: page.viewportSize()?.width,
        viewportHeight: page.viewportSize()?.height, viewportWidth: page.viewportSize()?.width,
        documentScroll: 0,
    });
}
async function noStaticRing(page: Page, id: string): Promise<void> {
    await expect(page.locator('#' + id)).toBeFocused();
    expect(await page.locator('#' + id).evaluate(node => getComputedStyle(node).outlineStyle)).toBe('none');
}

test('direct patch notes and resize keep the full public reader on screen', { tag: '@smoke' }, async ({ page }) => {
    await reader(page, '#patch-notes');
    const tab = page.getByRole('tab', { name: 'Patch notes', exact: true });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab).toBeInViewport();
    await viewportOwned(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await viewportOwned(page);
    await expect(tab).toBeInViewport();
    await expect(tab).toBeFocused();
    await page.getByRole('link', { name: 'Back to top', exact: true }).last().click();
    await expect(page).toHaveURL(/#wiki-top$/);
    await viewportOwned(page);
    await expect(page.getByRole('heading', { name: 'How PMD Online works', exact: true })).toBeInViewport();
    await noStaticRing(page, 'wiki-top');
    await test.info().attach('public wiki full phone viewport after hash and resize', {
        body: await page.screenshot(), contentType: 'image/png',
    });
});

test('real keyboard fragment links, history and table focus remain accessible', async ({ page }) => {
    await reader(page);
    await noStaticRing(page, 'wiki-title');
    const link = page.locator('nav a[href="/wiki#battle"]');
    // Real keyboard focus/activation: programmatic focus enters the existing
    // link, then Enter follows its actual href and the production handler.
    await link.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(link).toBeFocused();
    expect(await link.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
    await link.press('Enter');
    await expect(page).toHaveURL(/#battle$/);
    await viewportOwned(page);
    await noStaticRing(page, 'battle');
    const back = page.locator('a.back-link').first();
    await back.focus(); await back.press('Enter');
    await expect(page).toHaveURL(/#wiki-top$/);
    await page.goBack();
    await expect(page).toHaveURL(/#battle$/);
    await viewportOwned(page);
    await expect(page.locator('#battle')).toBeInViewport();
    await page.goForward();
    await expect(page).toHaveURL(/#wiki-top$/);
    await viewportOwned(page);
    await noStaticRing(page, 'wiki-top');
    const table = page.locator('app-wiki .table-scroll[role="region"][tabindex="0"]')
        .filter({ has: page.locator('table') }).first();
    await expect(table).toHaveAttribute('aria-label', /.+/);
    await table.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(table).toBeFocused();
    expect(await table.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
});
