import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { refuseE2eInFleetAgentJob } from '../config/fleet-e2e-guard.mjs';

// Fleet agent jobs leave e2e to CI; see the guard's header.
refuseE2eInFleetAgentJob();

/**
 * The client performance probes (`perf/`) and nothing else: the Zosma crowd
 * probe (#5460 step 1, doc 50 §5.3), one real client in the Square while the
 * relay's own load harness fills it with N walkers, and the first run's
 * memory on an iPhone's screen (`first-run-memory.spec.ts`).
 *
 *   pnpm run e2e:build   # from apps/pmd-online/; the webServer only serves
 *   cd e2e && npx playwright test --config=perf.config.ts perf/zosma-crowd.spec.ts
 *
 * (`pnpm run test:e2e:perf` from the app root runs every probe here.)
 *
 * Not in the suite (`playwright.config.ts` reads `tests/`) and not at deploy:
 * a probe asserts no wall-clock number, it prints a table, and on a box with
 * software GL its numbers are relative to its own empty row, never absolute.
 * Its own timeout for the same reason: one boot, then a sweep of four crowd
 * sizes whose length the relay's harness sets (about 40 s each).
 */
export default defineConfig({
    testDir: './perf',
    testMatch: '*.spec.ts',
    fullyParallel: false,
    retries: 0,
    workers: 1,
    timeout: 420_000,
    expect: { timeout: 30_000 },
    reporter: [['list']],
    outputDir: './test-results/perf-output',
    use: {
        baseURL: base.use?.baseURL ?? 'http://localhost:4201',
        trace: 'off',
        screenshot: 'off',
        video: 'off',
    },
    // The main config's: http-server over the e2e build.
    webServer: base.webServer,
});
