import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { refuseE2eInFleetAgentJob } from '../../../config/fleet-e2e-guard.mjs';

// Fleet agent jobs leave e2e to CI; see the guard's header.
refuseE2eInFleetAgentJob();

/**
 * The camp's phone bench (#3303 step 7, doc 58 §1.7) and nothing else:
 *
 *   cd e2e && npx playwright test --config=camp-3d-bench.config.ts
 *
 * Not in the suite (`playwright.config.ts` reads `tests/`): it asserts no
 * number, it measures them, and it is a cold boot in a browser of its own
 * on the software floor at a phone's size, ten seconds of benching a tier.
 * Its rows are the PR body's table; the spec's header says what each is.
 * Its own timeout for the same reason: one boot on SwiftShader at DPR 3,
 * then four ten-second windows and two quality switches.
 */
export default defineConfig({
    testDir: './probes',
    testMatch: 'camp-3d-bench.spec.ts',
    fullyParallel: false,
    retries: 0,
    workers: 1,
    timeout: 300_000,
    expect: { timeout: 30_000 },
    reporter: [['list']],
    outputDir: './test-results/camp-3d-bench-output',
    use: {
        baseURL: 'http://localhost:4201',
        trace: 'off',
        screenshot: 'off',
        video: 'off',
    },
    webServer: base.webServer,
});
