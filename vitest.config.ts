import { defineConfig } from 'vitest/config';
import { vitestWorkers } from '../../config/test-workers.mjs';

/**
 * The unit suite's own vitest settings, wired in by `angular.json`'s
 * `runnerConfig` (the builder owns everything else: include, setup files,
 * `isolate: false`). `--runner-config vitest-order-probe.config.ts` replaces
 * this file rather than adding to it, which is what the probe wants.
 *
 * It sits at the app root beside the probe, and like the probe it is listed
 * in `tsconfig.spec.json`'s include: a root file outside every tsconfig is
 * one the typed lint refuses to parse and `tsc` never checks.
 *
 * One setting: the worker count, sized to the CPUs the cgroup grants rather
 * than the cores the host reports. The sizing is shared by every vitest config
 * in the workspace and lives in the superproject's `config/test-workers.mjs`,
 * which says why 23 workers on a 4-CPU quota turned 65ms specs into 5s
 * timeouts. It prints one `[vitest.config]` line per run: a log showing 23
 * workers on a quota-capped box is the regression, and a missing line means
 * this file was not loaded at all (a wrong `runnerConfig` path is accepted in
 * silence).
 */
export default defineConfig({
    test: { maxWorkers: vitestWorkers() },
});
