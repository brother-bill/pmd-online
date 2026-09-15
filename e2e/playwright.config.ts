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
        /*
         * Under CI, render the way CI renders (fleet/job-608).
         *
         * A GitHub runner has no GPU, so Chromium falls back to SwiftShader
         * and this game — a 1920×1080 canvas at zoom 3 — runs at 5–7fps there
         * against ~20 locally. That gap is not cosmetic: it is the profile in
         * which the two Landing walk specs failed while every other shard
         * passed, and without the flag it cannot be reproduced on a developer
         * box at all. `CI=1 npx playwright test <spec>` now means the same
         * thing here as it does there — software rendering, one worker, two
         * retries.
         */
        launchOptions: process.env['CI'] ? { args: ['--disable-gpu'] } : {},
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
