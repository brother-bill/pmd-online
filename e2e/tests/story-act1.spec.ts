import { test, expect } from '@playwright/test';
import { assetsReachable, openApp } from '../helpers/boot';
import type { Locator, Page } from '@playwright/test';

/**
 * Act 1 story systems (doc 15): the awakening cold open plays on the first
 * hub entry once quiz + partner pick exist, records its tone choice in the
 * structured story record, and never replays. The F3 debug menu resets
 * story/progression/levels on demand.
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): the cold
 * open plays on the FIRST hub entry, which is the thing being asserted.
 */



/**
 * Advance a story box by a line, and wait for the LINE rather than the clock.
 *
 * Each press either finishes the typing or moves on, so the state that says
 * the press landed is the box's own text — or the box going away. This
 * replaced `waitForTimeout(250)` between presses, which on a loaded box was
 * short enough to press into a line that had not started yet (the press is
 * then swallowed and the loop spends another round) and on an idle one was
 * pure waiting.
 */
async function advanceLine(page: Page, box: Locator, press: () => Promise<void>): Promise<void> {
    const line = await box.textContent().catch(() => null);
    await press();
    await expect
        .poll(
            async () =>
                !(await box.isVisible().catch(() => false)) ||
                (await box.textContent().catch(() => null)) !== line,
            { timeout: 5_000 },
        )
        .toBeTruthy();
}

test.describe('act 1 awakening scene', () => {
    test('plays on first hub entry, records the Anthony answer, marks the beat', async ({
        page,
    }) => {
        await openApp(page);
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
                await advanceLine(page, dialog, () => option.click());
            } else if (await dialog.isVisible()) {
                await advanceLine(page, dialog, () => page.keyboard.press('Enter'));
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
        await openApp(page);

        // Arrange some state to reset
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.markStoryBeat('act1.awakening');
            await api.markCleared('tiny-woods');
        });

        // The test API installs before the scene overlay mounts its document
        // key listener. Wait for that listener's component before sending F3.
        await expect(page.locator('app-debug-menu')).toBeAttached();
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
