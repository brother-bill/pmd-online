import { test, expect } from '../helpers/fixtures';
import { playerPos, waitForPlayerControl } from '../helpers/walk';

test('Journal chapters and Close retain the live game route and restore player control', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await waitForPlayerControl(page);
    const originalUrl = page.url();
    const position = await playerPos(page);
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const journal = page.locator('app-journal-dialog');
    await expect(journal).toBeVisible();
    await journal.locator('nav a[href="/wiki#multiplayer"]').click();
    await expect(journal.locator('#multiplayer')).toBeVisible();
    await expect(journal.getByRole('heading', { name: 'Co-op turns', exact: true })).toBeAttached();
    expect(page.url()).toBe(originalUrl);
    expect(await playerPos(page)).toEqual(position);
    await page.keyboard.press('Escape');
    await expect(journal).toBeHidden();
    await waitForPlayerControl(page);
    expect(page.url()).toBe(originalUrl);
    // Reopen at a phone width: the close stays outside the scrolling handbook.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    await expect(journal).toBeVisible();
    const close = journal.getByRole('button', { name: 'Close Journal', exact: true });
    await expect(close).toBeInViewport();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(close).toBeInViewport();
    const ownership = await journal.evaluate(element => {
        const regions = [...element.querySelectorAll<HTMLElement>('[data-pmd-scroll-region]')];
        const wiki = element.querySelector<HTMLElement>('app-wiki')!;
        return { regions: regions.length, wikiOwnsScroll: getComputedStyle(wiki).overflowY === 'auto', wikiLang: wiki.lang };
    });
    expect(ownership).toEqual({ regions: 1, wikiOwnsScroll: false, wikiLang: 'en' });
    await close.click();
    await expect(journal).toBeHidden();
    await waitForPlayerControl(page);
    expect(page.url()).toBe(originalUrl);
});
