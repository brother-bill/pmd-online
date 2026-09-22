import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The hand game (doc 21 §4), DOM-only through the test-api hook — the same
 * component `GuildGroundsScene.openStation('rps')` opens (doc 32 §3 moved it
 * onto the Guild Grounds), driven the way hub.spec.ts drives the other
 * stations (no canvas, no CDN).
 *
 * Nothing here names the opponent. The seat is Loudred since 2026-09-20 —
 * it was Munchlax, who also fronted the Play Yard notice and the square's
 * party post — and the station key is what this spec holds stable.
 *
 * What this guards that the unit spec cannot: the real dialog layer in a
 * real browser — the three throws reachable with the keyboard, the result
 * in a live region, and a set that actually settles. The set is opened with
 * no seed, so it is a different set every run; nothing here asserts WHO won,
 * only that the game reaches a decision and says so in words.
 */

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function openHandGame(page: Page) {
    await waitForTestApi(page);
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('rps'));
    const dialog = page.locator('app-rps-dialog');
    await expect(dialog).toBeVisible();
    return dialog;
}

test.describe('the hand game (doc 21 §4)', () => {
    test('opens on a tell and three labelled throws', async ({ page }) => {
        const dialog = await openHandGame(page);

        // The tell names one of the three throws, in words.
        await expect(dialog.locator('.tell')).toContainText(/Rock|Paper|Scissors/);

        for (const name of ['Rock', 'Paper', 'Scissors']) {
            await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
        }
    });

    test('plays a set to a decision and announces it', async ({ page }) => {
        const dialog = await openHandGame(page);
        const announce = dialog.locator('.announce');
        await expect(announce).toHaveAttribute('role', 'status');

        // Throw until the set settles (best-of-3 plus however many draws).
        for (let i = 0; i < 20; i++) {
            const throws = dialog.locator('button.throw');
            if ((await throws.count()) === 0) break;
            await throws.nth(i % 3).click();
        }

        await expect(dialog.locator('button.throw')).toHaveCount(0);
        await expect(announce).toContainText(/take[s]? the set/);
        // Both hands are read as words, not carried by the glyphs.
        await expect(dialog.locator('.hand-text')).toHaveCount(2);
        await expect(dialog.getByRole('button', { name: 'Again' })).toBeVisible();
    });

    test('the keyboard reaches a throw and plays it', async ({ page }) => {
        const dialog = await openHandGame(page);

        // The dialog layer's roving navigation owns the arrows.
        await page.keyboard.press('ArrowDown');
        const focusedClass = await page.evaluate(() => document.activeElement?.className ?? '');
        expect(focusedClass).toContain('pmd-button');

        await page.keyboard.press('Enter');
        await expect(dialog.locator('.hand-text')).toHaveCount(2);
        await expect(dialog.locator('.announce')).not.toHaveText('');
    });
});
