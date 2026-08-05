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
    /*
     * Local parallelism is capped, not left to Playwright's default of
     * cores/2 — which is 12 here.
     *
     * These are not DOM unit tests: nearly every one boots Phaser, pulls
     * sprite sheets and tilesets from the asset CDN, and then asserts on
     * real-time gameplay or layout. Twelve of those at once against a single
     * `ng serve` starve each other, and the tests that lose the race are the
     * timing-sensitive ones (turn pacing, move wheel, mobile HUD) — they pass
     * individually and fail in different combinations on every run, which
     * reads as flaky code when it is really contention. Four keeps the suite
     * quick without the thrash. CI stays at 1.
     */
    workers: process.env['CI'] ? 1 : 4,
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
