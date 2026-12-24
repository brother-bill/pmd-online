import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { refuseE2eInFleetAgentJob } from '../config/fleet-e2e-guard.mjs';

// Fleet agent jobs leave e2e to CI; see the guard's header.
refuseE2eInFleetAgentJob();

/**
 * The WebRTC network matrix (`network/webrtc-matrix.spec.ts`, tag
 * `@network`) and nothing else:
 *
 *   pnpm run e2e:build   # from apps/pmd-online/; the webServer only serves
 *   cd e2e && npx playwright test --config=network.config.ts
 *
 * Not in the ordinary suite (`playwright.config.ts` reads `tests/`) and not
 * at deploy: each row builds a namespace topology and boots two browsers in
 * it, and the runner must allow unprivileged user namespaces (and netem for
 * the degraded rows). The nightly workflow runs it as its own job. Rows
 * that cannot build their topology fail with the reason; none skip, but for
 * the coturn rows of a local run without the relay's chart (network/README.md).
 *
 * Each row launches its own two browsers inside the topology, so a worker
 * holds two clients at once.
 */
const CI = !!process.env['CI'];

export default defineConfig({
    testDir: './network',
    testMatch: ['webrtc-matrix.spec.ts', 'ice-restart-browsers.spec.ts', 'coturn-limits.spec.ts'],
    fullyParallel: true,
    retries: 0,
    failOnFlakyTests: CI,
    // One row at a time under CI: a GitHub-hosted VM has 4 vCPUs and no GPU,
    // and with two rows side by side (four software-rendered browsers) a
    // click waited 15 s on its page there (run 39889110828). Locally, two.
    workers: Number(process.env['PMD_NETWORK_WORKERS'] ?? (CI ? 1 : 2)),
    timeout: 180_000,
    expect: { timeout: 15_000 },
    reporter: CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
    outputDir: './test-results/network-output',
    use: {
        baseURL: base.use?.baseURL ?? 'http://localhost:4201',
        trace: 'retain-on-failure',
        // A click that cannot happen fails with its log, not the row's timeout.
        actionTimeout: 15_000,
        screenshot: 'only-on-failure',
        video: 'off',
    },
    // The main config's: http-server over the e2e build, which a step before
    // Playwright made (e2e-network-nightly.yml's "Build pmd-online for e2e").
    webServer: base.webServer,
});
