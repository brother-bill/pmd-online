import { test, expect } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Basic E2E smoke tests for pmd-online
 * These tests verify the app loads and basic functionality works
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): what
 * this file asserts IS the load, so it has to do one.
 */
test.describe('pmd-online application', () => {
    test('should load the application', async ({ page }) => {
        await page.goto(APP_URL);

        // Wait for Angular to bootstrap
        await page.waitForSelector('app-root');

        // Check that the page loaded
        await expect(page).toHaveTitle('pmd-online');
    });

    test('should show game or landing page', async ({ page }) => {
        await page.goto(APP_URL);

        // Application should show either game UI or landing page — bootstrap
        // awaits the i18n load, so let Playwright wait rather than counting
        // synchronously right after goto
        await expect(page.locator('canvas, h1, h2').first()).toBeVisible({ timeout: 30_000 });
    });
});
