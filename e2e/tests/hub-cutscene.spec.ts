import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
import type { Locator, Page } from '@playwright/test';

/**
 * Team Alakazam story beat (doc 13): once tiny-woods is cleared, entering
 * the hub plays a one-shot cutscene — three actors appear, deliver quick
 * mysterious lines through the portrait dialog, and vanish. Driven through
 * the real hub scene; asserts the story flag persists so it never replays.
 *
 * ONE RELOAD of the shared page: the beat fires on hub ENTRY, so the entry
 * has to be the one under test, and a reload followed by Play is that entry.
 * The clear is recorded on the main menu AFTER the reload, never on the
 * square the fixture left standing — `markCleared` on a live square fires
 * the beat right there (see `pit-mode.spec.ts`), before the entry this
 * spec is about.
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

test.describe('team alakazam hub cutscene', () => {
    test('plays once after the first clear and sets its story flag', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Back to the main menu with a fresh install's save. Wiped BEFORE
        // the reload, so nothing the fixture's square holds survives into it.
        await page.evaluate(() => (window as any).__pmdTestApi.resetSave());
        await openApp(page);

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
                await advanceLine(page, dialog, () => page.keyboard.press('Enter'));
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
