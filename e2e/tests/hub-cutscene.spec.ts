import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Team Alakazam story beat (doc 13): once tiny-woods is cleared, entering
 * the hub plays a one-shot cutscene — three actors appear, deliver quick
 * mysterious lines through the portrait dialog, and vanish. Driven through
 * the real hub scene; asserts the story flag persists so it never replays.
 */

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

test.describe('team alakazam hub cutscene', () => {
    test('plays once after the first clear and sets its story flag', async ({ page }) => {
        test.setTimeout(180_000); // three actor sprite loads + portrait warm
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: quiz done, tiny-woods already cleared
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        await page.evaluate(() => (window as any).__pmdTestApi.markCleared('tiny-woods'));

        // Enter the hub — the story gate should fire on its own
        await page.getByRole('option', { name: /^play$/i }).click();

        // The first dialogue line arrives once the actors are staged.
        // Normal path opens on Chansey's "That's Team Alakazam!"; if the
        // actor sprite fails to load (CI CDN flake) the scene plays its
        // dialog-only fallback, which opens on the "forest had gone
        // silent" line instead — accept either.
        const dialog = page.locator('app-story-text-dialog');
        await expect(dialog).toBeVisible({ timeout: 90_000 });
        await expect(page.getByText(/Alakazam|forest/i).first()).toBeVisible({
            timeout: 30_000,
        });

        // Advance through every line (two say-blocks with walks between);
        // keep pressing Enter until the dialog stays gone
        await expect(async () => {
            if (await dialog.isVisible()) {
                await page.keyboard.press('Enter');
                await page.waitForTimeout(250);
            }
            await expect(dialog).toBeHidden({ timeout: 1500 });
        }).toPass({ timeout: 60_000 });

        // The one-shot gate is persisted
        await page.waitForFunction(
            async () => {
                const profile = await (window as any).__pmdTestApi.getProfile();
                return profile.storyFlags?.['team-alakazam-intro'] === true;
            },
            { timeout: 30_000 },
        );
    });
});
