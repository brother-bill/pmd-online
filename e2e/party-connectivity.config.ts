import { defineConfig } from '@playwright/test';
import type { PairOption } from './helpers/party-pair';
import base from './playwright.config';
import { refuseE2eInFleetAgentJob } from '../../../config/fleet-e2e-guard.mjs';

// Fleet agent jobs leave e2e to CI; see the guard's header.
refuseE2eInFleetAgentJob();

/**
 * The party-connectivity probe (#1406) and nothing else:
 *
 *   cd e2e && npx playwright test --config=party-connectivity.config.ts --workers=2
 *
 * It is not in the ordinary suite (`playwright.config.ts` reads `tests/`),
 * because it depends on the PUBLIC Nostr signalling relays on purpose, and
 * the ordinary suite must not. See the spec's header for the steps and
 * `docs/audit/1406-ios-party.md` for what the runs found.
 *
 * One project per engine pair. Each launches its own two browsers (the spec
 * does not use Playwright's `browser` fixture), so the projects differ only
 * in `pair`. WebKit on a box without its host libraries:
 * `PMD_WEBKIT_EXECUTABLE=<launcher>` (see `helpers/party-pair.ts`).
 *
 * One PAIR at a time, whatever `--workers` says (two is the ceiling): the
 * projects run in a chain through `dependencies`, so at most two clients
 * exist at once. Measured 2026-10-04 on the development box: one client standing in
 * the square is ~100 tasks (threads count), and the container's pids cgroup
 * allows 512. Two pairs side by side ran out of threads (`failed to create
 * thread: Resource temporarily unavailable`) and WebKit's page died in boot.
 * A broken Chromium baseline stops the chain, which is right: then it is the
 * probe that is broken, and the WebKit rows would mean nothing.
 */
const CI = !!process.env['CI'];

export default defineConfig<object, { pair: PairOption }>({
    testDir: './probes',
    testMatch: 'party-connectivity.spec.ts',
    fullyParallel: false,
    retries: 0,
    // This config inherits only the web server, so it needs its own CI guard.
    failOnFlakyTests: CI,
    workers: 2,
    timeout: 90_000,
    expect: { timeout: 10_000 },
    reporter: [['list']],
    outputDir: './test-results/party-connectivity-output',
    use: {
        baseURL: 'http://localhost:4201',
        trace: 'off',
        screenshot: 'off',
        video: 'off',
    },
    projects: [
        { name: 'chromium-chromium', use: { pair: { a: 'chromium', b: 'chromium', expect: 'required' } } },
        {
            name: 'webkit-webkit',
            dependencies: ['chromium-chromium'],
            use: { pair: { a: 'webkit', b: 'webkit', expect: 'record' } },
        },
        {
            name: 'chromium-webkit',
            dependencies: ['webkit-webkit'],
            use: { pair: { a: 'chromium', b: 'webkit', expect: 'record' } },
        },
    ],
    webServer: base.webServer,
});
