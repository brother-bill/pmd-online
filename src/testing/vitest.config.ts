import { defineConfig } from 'vitest/config';
import { unitTestWorkers } from './test-workers';

/**
 * The unit suite's own vitest settings, wired in by `angular.json`'s
 * `runnerConfig` (the builder owns everything else: include, setup files,
 * `isolate: false`). `--runner-config vitest-order-probe.config.ts` replaces
 * this file rather than adding to it, which is what the probe wants.
 *
 * It lives here rather than at the app root because a root file is in no
 * tsconfig, and the typed lint refuses to parse a file outside every project.
 *
 * One setting: the worker count, sized to the CPUs the cgroup grants rather
 * than the cores the host reports — see `test-workers.ts` for why 23 workers
 * on a 4-CPU quota turned 65ms specs into 5s timeouts.
 */
const { workers, parallelism, quotaCpus } = unitTestWorkers();

// Printed so a run says what it was sized to: a log showing 23 workers on a
// quota-capped box is the regression, and a missing line means this file was
// not loaded at all (a wrong `runnerConfig` path is accepted in silence).
console.error(
    `[vitest.config] ${workers} worker(s): ${parallelism} cores visible, ` +
        `cgroup CPU quota ${quotaCpus === null ? 'none' : quotaCpus}`,
);

export default defineConfig({
    test: { maxWorkers: workers },
});
