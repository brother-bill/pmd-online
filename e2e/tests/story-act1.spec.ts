import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Act 1 story systems (doc 15): the awakening cold open plays on the first
 * hub entry once quiz + partner pick exist, records its tone choice in the
 * structured story record, and never replays. The F3 debug menu resets
 * story/progression/levels on demand.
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

test.describe('act 1 awakening scene', () => {
    test('plays on first hub entry, records the Anthony answer, marks the beat', async ({
        page,
    }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: quiz + partner pick done (the awakening trigger state)
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));

        // Enter the hub — the cold open owns the screen
        await page.getByRole('option', { name: /^play$/i }).click();

        const dialog = page.locator('app-story-text-dialog');
        await expect(dialog).toBeVisible({ timeout: 90_000 });

        // Advance until the Anthony choice renders, pick the first option,
        // then keep advancing until the dialog is gone for good
        await expect(async () => {
            const option = page.locator('.choice-option').first();
            if (await option.isVisible()) {
                await option.click();
                await page.waitForTimeout(250);
            } else if (await dialog.isVisible()) {
                await page.keyboard.press('Enter');
                await page.waitForTimeout(250);
            }
            await expect(dialog).toBeHidden({ timeout: 2500 });
        }).toPass({ timeout: 120_000 });

        // The structured record has the beat, the mirror flag, and a choice
        await page.waitForFunction(
            async () => {
                const api = (window as any).__pmdTestApi;
                const [record, flags] = await Promise.all([
                    api.getStoryRecord(),
                    api.getStoryFlags(),
                ]);
                return (
                    record?.beats?.['spine.act1.awakening'] === true &&
                    flags?.['act1-awakening'] === true &&
                    typeof record?.choices?.['spine.awakening-anthony'] === 'string'
                );
            },
            { timeout: 30_000 },
        );
    });
});

test.describe('f3 debug menu', () => {
    test('toggles with F3 and resets story + progression', async ({ page }) => {
        await waitForTestApi(page);

        // Arrange some state to reset
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.markStoryBeat('act1.awakening');
            await api.markCleared('tiny-woods');
        });

        await page.keyboard.press('F3');
        const panel = page.locator('.debug-panel');
        await expect(panel).toBeVisible();

        await page.getByRole('button', { name: /reset story — everything/i }).click();
        await expect(panel.locator('.debug-status')).toContainText('✔');
        await page.getByRole('button', { name: /reset dungeon progression/i }).click();

        await page.waitForFunction(
            async () => {
                const api = (window as any).__pmdTestApi;
                const [record, flags] = await Promise.all([
                    api.getStoryRecord(),
                    api.getStoryFlags(),
                ]);
                const beatsGone = !record || Object.keys(record.beats ?? {}).length === 0;
                const flagsGone = Object.keys(flags ?? {}).length === 0;
                return beatsGone && flagsGone && api.highestUnlockedIndex() === 1;
            },
            { timeout: 15_000 },
        );

        // F3 closes it again
        await page.keyboard.press('F3');
        await expect(panel).toBeHidden();
    });
});
