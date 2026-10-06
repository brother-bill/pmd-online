import { defineConfig, devices } from '@playwright/test';
import { refuseE2eInFleetAgentJob } from '../../../config/fleet-e2e-guard.mjs';

// Fleet agent jobs leave e2e to CI; see the guard's header.
refuseE2eInFleetAgentJob();

/**
 * Playwright E2E configuration for pmd-online
 *
 * Tests real user workflows including Phaser canvas rendering
 * @see https://playwright.dev/docs/test-configuration
 */

const CI = !!process.env['CI'];

/**
 * CI parallelism, overridable without editing this file.
 *
 * One worker is the safe number on a 2-core hosted runner: a shard renders a
 * 1920×1080 Phaser canvas through SwiftShader at 5–7fps with the box to
 * itself, and the specs that lose a fight for CPU are the timing-sensitive
 * ones (turn pacing, move wheel, mobile HUD) — they pass alone and fail in
 * different combinations together, which reads as flaky code when it is
 * contention. Throughput comes from the shard matrix instead (8 shards for
 * pmd-online in pr-checks.yml), which buys the same wall-clock with no
 * contention at all.
 *
 * `PMD_E2E_WORKERS=2` is how you try the other trade without a code change —
 * the 2-worker measurement this repo has never actually taken.
 */
const CI_WORKERS = Number(process.env['PMD_E2E_WORKERS'] ?? '1') || 1;

export default defineConfig({
    testDir: './tests',
    fullyParallel: true,
    forbidOnly: CI,
    /*
     * One retry, not two.
     *
     * The third attempt almost never turned a red shard green — what it
     * reliably did was run a doomed 4-minute test one more time and keep one
     * more full-size failure screenshot. (It did NOT keep a second trace:
     * `on-first-retry` records on attempt 2 and never again.) Report
     * artifacts were 240–480 MB a shard on 2026-09-22, 1.3 GB a run, and a
     * trace measured here is 1.5 MB of snapshot PNG plus ~30 KB per second
     * of filmstrip — so the 90s cap below is the bigger half of that back.
     */
    retries: CI ? 1 : 0,

    /*
     * Local parallelism is capped, not left to Playwright's default of
     * cores/2 — which is 12 here.
     *
     * These are not DOM unit tests: nearly every one boots Phaser, pulls
     * sprite sheets and tilesets from the asset CDN, and then asserts on
     * real-time gameplay or layout. Twelve of those at once against one
     * server starve each other, exactly as described above. Four keeps the
     * suite quick without the thrash.
     */
    workers: CI ? CI_WORKERS : 4,

    /*
     * One budget for every test, in one place.
     *
     * There used to be 66 `test.setTimeout()` calls across 46 files — 211
     * minutes of declared budget against a suite whose average test took
     * 63s — and each one was a number somebody raised the day their spec
     * went red. A per-test ceiling is a bug detector, so it lives here: a
     * spec that cannot finish in 90s against a production build is telling
     * you something, and the thing to do with it is read it, not raise it.
     * `test.slow()` (×3) is the single documented escape hatch.
     */
    timeout: 90_000,
    expect: { timeout: 10_000 },

    // `list` so a CI log says which test is running when a shard is killed;
    // the HTML report is what the failure artifact carries.
    reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'html',

    use: {
        // Base URL for the frontend app
        baseURL: 'http://localhost:4201',
        /*
         * `sources: false` drops the copy of every spec file Playwright
         * otherwise packs into each trace. The viewer keeps its filmstrip,
         * actions, console and network — the parts anyone opens a trace for.
         */
        trace: { mode: 'on-first-retry', sources: false },
        screenshot: 'only-on-failure',
        // Explicit, because video is the one artifact that would dwarf the
        // traces: 90s of 1920×1080 canvas per failing test.
        video: 'off',
        /*
         * Under CI, render the way CI renders (fleet/job-608).
         *
         * A GitHub runner has no GPU, so Chromium falls back to SwiftShader
         * and this game — a 1920×1080 canvas at zoom 3 — runs at 5–7fps there
         * against ~20 locally. That gap is not cosmetic: it is the profile in
         * which the two Landing walk specs failed while every other shard
         * passed, and without the flag it cannot be reproduced on a developer
         * box at all. `CI=1 npx playwright test <spec>` now means the same
         * thing here as it does there — software rendering, one worker, one
         * retry.
         */
        launchOptions: CI ? { args: ['--disable-gpu'] } : {},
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

    /*
     * A BUILT app, served statically — not `ng serve`.
     *
     * The suite used to boot the development configuration (`optimization:
     * false`, `sourceMap: true`), so all ~120 page loads in a run re-parsed
     * an unminified Phaser bundle. `e2e:serve` builds once (the `e2e`
     * configuration: production optimisation, `environment.debugHooks` so
     * `__pmdTestApi` and the F3 menu still install — see
     * `src/environments/environment.e2e.ts`) and then serves `dist/` on the
     * same port, with http-server's self-proxy as the SPA fallback.
     *
     * It builds into `dist/apps/pmd-online-e2e`, deliberately NOT the
     * production output the deploy workflow publishes.
     *
     * `reuseExistingServer` outside CI is what keeps `ng serve --port 4201`
     * working for anyone debugging a spec against a live-reloading app: if
     * something already answers on 4201, Playwright uses it and never builds.
     *
     * The timeout has to cover the BUILD, not just the listen: 27s cold
     * (empty `.angular/cache`) on a 24-core developer box, so leave room for
     * a 2-core runner doing the same work.
     */
    webServer: {
        command: 'npm run e2e:serve',
        url: 'http://localhost:4201',
        reuseExistingServer: !CI,
        timeout: 300 * 1000,
        stdout: 'pipe',
        stderr: 'pipe',
    },
});
