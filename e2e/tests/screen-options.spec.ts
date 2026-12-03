import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp, playFromMenu } from '../helpers/boot';
import { openHubMenu } from '../helpers/hub-menu';
import { waitForSceneRevealed } from '../helpers/scene-reveal';

/**
 * Settings → Interface's two screen options, in a browser, because both are
 * browser wiring a unit spec cannot reach:
 *
 * - "On-screen controls" unmounts the touch deck (`app-touch-controls`) at
 *   once, and the choice is saved. Only a touch screen gets the row.
 * - "Full screen" asks the browser's Fullscreen API, and the box follows what
 *   the browser reports (`fullscreenchange`), not what was pressed. A refused
 *   request (a controller's press is not a gesture the browser accepts) and
 *   its message are the dialog's unit spec: Playwright's own steps keep
 *   the page user-activated, so a browser test cannot make one honestly.
 *
 * The manifest's `display_override` is a unit fact (`home-screen-app.spec.ts`).
 *
 * COLD BOOT: the tests take Playwright's own `{ page }`. The phone needs
 * `isMobile` / `hasTouch`, context options the shared desktop page cannot
 * change. The desktop test drives the browser's full screen, which a test
 * that fails halfway would leave on for the next test on a shared page.
 */

async function atMainMenu(page: Page): Promise<void> {
    await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 60_000 });
}

async function openSettings(page: Page): Promise<Locator> {
    await page.getByRole('option', { name: /^settings$/i }).click();
    const settings = page.locator('app-audio-settings-dialog');
    await expect(settings).toBeVisible();
    return settings;
}

/** The ngx-ui choice row wrapping a checkbox: the row is what a player taps. */
function choiceRow(checkbox: Locator): Locator {
    return checkbox.locator('xpath=ancestor::label[1]');
}

test.describe('screen options, landscape phone 844x390', () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

    test('turning off on-screen controls removes the touch deck at once, and the choice is saved', async ({ page }, testInfo) => {
        await openApp(page);
        await atMainMenu(page);
        await playFromMenu(page);
        const deck = page.locator('app-touch-controls');
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible({ timeout: 30_000 });
        await waitForSceneRevealed(page, 'the square, controls on');
        await testInfo.attach('1-phone-square-deck-on', { body: await page.screenshot(), contentType: 'image/png' });

        // Settings from the town menu, the way a player gets there mid-game.
        const menu = await openHubMenu(page);
        await menu.getByRole('button', { name: /^settings$/i }).click();
        const settings = page.locator('app-audio-settings-dialog');
        await expect(settings).toBeVisible();
        const controls = settings.getByRole('checkbox', { name: /on-screen controls/i });
        await expect(controls).toBeChecked();
        await controls.scrollIntoViewIfNeeded();
        await testInfo.attach('2-phone-settings-controls-on', { body: await page.screenshot(), contentType: 'image/png' });
        await choiceRow(controls).click();
        await expect(controls).not.toBeChecked();
        await testInfo.attach('3-phone-settings-controls-off', { body: await page.screenshot(), contentType: 'image/png' });

        // The deck is gone at once, with no reload, and the choice is saved
        // (UiSettingsService restores it on the next boot; its unit spec).
        await expect(deck).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('pmd:ui-settings'))).toContain('"onScreenControls":false');

        // Closing Settings back to the town does not bring it back.
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);
        await expect(deck).toHaveCount(0);
        await testInfo.attach('4-phone-square-deck-off', { body: await page.screenshot(), contentType: 'image/png' });
    });
});

test.describe('screen options, desktop', () => {
    test('the full screen row enters and leaves browser full screen; no on-screen controls row without touch', async ({ page }, testInfo) => {
        await openApp(page);
        await atMainMenu(page);
        const settings = await openSettings(page);

        await expect(settings.getByRole('checkbox', { name: /on-screen controls/i })).toHaveCount(0);

        const full = settings.getByRole('checkbox', { name: /full screen/i });
        await expect(full).not.toBeChecked();
        await full.scrollIntoViewIfNeeded();
        await testInfo.attach('5-desktop-settings-full-screen-off', { body: await page.screenshot(), contentType: 'image/png' });

        await choiceRow(full).click();
        await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
        await expect(full).toBeChecked();
        // Granted, so no refusal is shown (that path is the dialog's unit spec).
        await expect(settings.locator('.full-screen-refused')).toBeEmpty();
        await testInfo.attach('6-desktop-full-screen-on', { body: await page.screenshot(), contentType: 'image/png' });

        // Leaving through the browser, not the row, still updates the row.
        await page.evaluate(() => document.exitFullscreen());
        await page.waitForFunction(() => document.fullscreenElement === null);
        await expect(full).not.toBeChecked();

        // And the row leaves it too.
        await choiceRow(full).click();
        await page.waitForFunction(() => document.fullscreenElement !== null);
        await choiceRow(full).click();
        await page.waitForFunction(() => document.fullscreenElement === null);
        await expect(full).not.toBeChecked();
    });
});
