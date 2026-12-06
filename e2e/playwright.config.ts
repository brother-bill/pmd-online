import { defineConfig, devices } from '@playwright/test';
import { refuseE2eInFleetAgentJob } from '../config/fleet-e2e-guard.mjs';
import { CI_GLOBAL_TIMEOUT_MINUTES } from './reporters/suite-budget-core';
import { E2E_CSP_ENFORCE, E2E_CSP_ENV } from '../scripts/e2e-csp.mjs';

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

/**
 * `PMD_E2E_CSP=enforce` (`pnpm run test:e2e:smoke:csp`): the e2e server sends
 * the site's Content-Security-Policy enforced (scripts/e2e-serve.mjs), and
 * the run fails on any violation it reported (helpers/csp-enforced-run.ts).
 * deploy/pages/README.md, "Before enforcing" step 3.
 */
const ENFORCE_CSP = process.env[E2E_CSP_ENV] === E2E_CSP_ENFORCE;

/**
 * `@quarantine`: a test that keeps the nightly red for a reason not yet
 * fixed is tagged `{ tag: '@quarantine' }`, with a one-line comment above it
 * naming the run that failed and the follow-up ticket (epic #82). Every run
 * leaves it out, the nightly and the deploy tiers included, so the rest of the
 * suite can go green again. It is never deleted: `PMD_E2E_QUARANTINE=1` runs
 * it, which is how its ticket is worked
 * (`PMD_E2E_QUARANTINE=1 npx playwright test --grep @quarantine`), and the
 * fix takes the tag off.
 */
const RUN_QUARANTINED = !!process.env['PMD_E2E_QUARANTINE'];

export default defineConfig({
    testDir: './tests',
    grepInvert: RUN_QUARANTINED ? undefined : /@quarantine/,
    globalSetup: ENFORCE_CSP ? './helpers/csp-enforced-run.ts' : undefined,
    fullyParallel: true,
    forbidOnly: CI,
    // Failures stay red, including diagnostic runs that override retries.
    retries: 0,
    failOnFlakyTests: CI,
    // Keep attempt-zero evidence even when a diagnostic retry passes.
    preserveOutput: 'always',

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

    /*
     * The whole run, under CI only: 45 minutes, so Playwright stops before
     * build-sites-site.yml's 60-minute job limit does. A job cancelled at the
     * limit (run 39024848147) never reaches a reporter's `onEnd` and skips the
     * upload, which is gated on `!cancelled()`; a run that stops here runs
     * every `onEnd`, exits non-zero, and the failed step's report, traces and
     * timings still upload. The e2e build is a step before Playwright, so it
     * is not on this clock (the webServer below only serves). The
     * arithmetic is `CI_GLOBAL_TIMEOUT_MINUTES` in reporters/suite-budget-core.ts.
     * Locally 0: no limit.
     */
    globalTimeout: CI ? CI_GLOBAL_TIMEOUT_MINUTES * 60_000 : 0,

    // `list` so a CI log says which test is running when a shard is killed;
    // the HTML report is what the failure artifact carries. The budget
    // reporter warns live once the run passes its budget (20 min) and writes
    // e2e-timings.json into the HTML report, so it goes AFTER `html`, whose
    // onEnd empties that folder first (see reporters/suite-budget.ts).
    reporter: CI
        ? [['list'], ['html', { open: 'never' }], ['./reporters/suite-budget.ts']]
        : [['html'], ['./reporters/suite-budget.ts']],

    use: {
        // Base URL for the frontend app
        baseURL: 'http://localhost:4201',
        /*
         * `sources: false` drops the copy of every spec file Playwright
         * otherwise packs into each trace. The viewer keeps its filmstrip,
         * actions and console — the parts anyone opens a trace for.
         *
         * `snapshots: false` (2026-12-05, nightly run 47494281938's "the
         * floor never went live" in `secondary-terrain`). Snapshots are DOM
         * snapshots plus the network recorder, and the recorder asks the
         * RENDERER for every response body (`Network.getResponseBody`),
         * through the page's main thread. That is the thread the game runs
         * on. One dungeon entry is about 1,450 responses, among them a
         * 5 MB floor theme and 3 MB chunks, and this mode records EVERY test
         * so it can keep the first failure's trace. With the CPU short (four
         * times slower under CDP throttling, cold assets), the body requests
         * queued up behind the game: single 17–30 s main-thread stalls, and
         * Tiny Woods' first floor went live after 12, 26, 36, 46, 48, 73 and
         * 119 s, three of them past the 90 s floor wait. With snapshots off,
         * the same floor went live in 4.6–6.1 s, five runs out of five.
         * The cost is the trace's network tab and DOM snapshots, which show
         * a blank canvas anyway. The asset mirror's summary and the console
         * still report failed loads.
         */
        trace: { mode: 'retain-on-first-failure', sources: false, snapshots: false },
        screenshot: 'only-on-failure',
        // Explicit, because video is the one artifact that would dwarf the
        // traces: 90s of 1920×1080 canvas per failing test.
        video: 'off',
        /*
         * Under CI, render the way CI renders.
         *
         * A GitHub runner has no GPU, so Chromium falls back to SwiftShader
         * and this game — a 1920×1080 canvas at zoom 3 — runs at 5–7fps there
         * against ~20 locally. That gap is not cosmetic: it is the profile in
         * which the two Landing walk specs failed while every other shard
         * passed, and without the flag it cannot be reproduced on a developer
         * box at all. `CI=1 npx playwright test <spec>` now means the same
         * thing here as it does there — software rendering, one worker, zero
         * retries.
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
     * A BUILT app, served statically — not `ng serve`, and not built here.
     *
     * The suite used to boot the development configuration (`optimization:
     * false`, `sourceMap: true`), so all ~120 page loads in a run re-parsed
     * an unminified Phaser bundle. The `e2e` configuration is production
     * optimisation plus `environment.debugHooks`, so `__pmdTestApi` still
     * installs (see `src/environments/environment.e2e.ts`); the F3 Dev tools
     * hub wants `?dev`, which the specs about it add. It
     * builds into `dist/apps/pmd-online-e2e`, deliberately NOT the production
     * output the deploy workflow publishes.
     *
     * The build is its own step, BEFORE Playwright: `pnpm run e2e:build`
     * (scripts/e2e-build.mjs). Until 2026-11-03 this command was
     * `ng build && http-server`, and when ng build finished but never exited
     * (a leaked esbuild service, #3563) http-server never started and the
     * nightly died on "Timed out waiting 300000ms from config.webServer",
     * saying nothing about the build. The build step now kills a build that
     * printed its output location and has not exited a minute later, and
     * judges it by what it printed. `e2e:serve` only serves, and fails at
     * once, naming the command, when there is no build on disk.
     *
     * `reuseExistingServer` outside CI is what keeps `ng serve --port 4201`
     * working for anyone debugging a spec against a live-reloading app: if
     * something already answers on 4201, Playwright uses it and serves
     * nothing.
     *
     * http-server listens in about a second; the timeout is for a loaded
     * runner, and is no longer a build's allowance.
     */
    webServer: {
        command: 'npm run e2e:serve',
        url: 'http://localhost:4201',
        reuseExistingServer: !CI,
        timeout: 60 * 1000,
        stdout: 'pipe',
        stderr: 'pipe',
    },
});
