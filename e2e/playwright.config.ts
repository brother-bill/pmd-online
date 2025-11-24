import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E configuration for pmd-online
 *
 * Tests real user workflows including Phaser canvas rendering
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
    testDir: './tests',
    fullyParallel: true,
    forbidOnly: !!process.env['CI'],
    retries: process.env['CI'] ? 2 : 0,
    workers: process.env['CI'] ? 1 : undefined,
    reporter: 'html',

    use: {
        // Base URL for the frontend app
        baseURL: 'http://localhost:4201',
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
    },

    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
        // Uncomment to test on more browsers
        // {
        //     name: 'firefox',
        //     use: {...devices['Desktop Firefox']},
        // },
        // {
        //     name: 'webkit',
        //     use: {...devices['Desktop Safari']},
        // },
    ],

    // Run dev server before starting tests
    webServer: {
        command: 'npm run dev',
        url: 'http://localhost:4201',
        reuseExistingServer: !process.env['CI'],
        timeout: 120 * 1000,
    },
});
