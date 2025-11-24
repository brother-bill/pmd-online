import { test, expect } from '@playwright/test';

/**
 * Basic E2E smoke tests for pmd-online
 * These tests verify the app loads and basic functionality works
 */
test.describe('pmd-online application', () => {
    test('should load the application', async ({ page }) => {
        await page.goto('/');

        // Wait for Angular to bootstrap
        await page.waitForSelector('app-root');

        // Check that the page loaded
        await expect(page).toHaveTitle('pmd-online');
    });

    test('should show game or landing page', async ({ page }) => {
        await page.goto('/');

        // Application should show either game UI or landing page
        const hasCanvas = await page.locator('canvas').count();
        const hasAuth = await page.locator('button', { hasText: /sign in|log in/i }).count();
        const hasLanding = await page.locator('h1, h2').count();

        expect(hasCanvas + hasAuth + hasLanding).toBeGreaterThan(0);
    });
});
