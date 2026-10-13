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
 * than the cores the host reports, and to the memory left on the box. The
 * sizing is shared by every vitest config in the workspace and lives in the
 * superproject's `config/test-workers.mjs`, which says why 23 workers on a
 * 4-CPU quota turned 65ms specs into 5s timeouts, and why 23 workers on a box
 * with no quota killed two fleet jobs with exit 134. It prints one
 * `[vitest.config]` line per run, ending in which limit won: a log showing 23
 * workers on a quota-capped box is the regression, and a missing line means
 * this file was not loaded at all (a wrong `runnerConfig` path is accepted in
 * silence). `VITEST_MAX_WORKERS=N` overrides it.
 */

const MiB = 1024 ** 2;

/**
 * What this suite's run costs in memory, for the memory cap.
 *
 * Measured 2026-10-05 on the fleet box (684 spec files, Node 22, vitest
 * 4.1.8 forks) by sampling the RSS of `ng test`'s whole process tree every
 * 250ms, at 3, 6 and 8 workers (`VITEST_MAX_WORKERS`):
 *
 * - main: the `ng test` process peaked at 2462–2545 MiB and its esbuild
 *   service at 1320–1376 MiB, whatever the worker count: 4096 covers both.
 * - per worker: the tree peaked at 5420 / 6318 / 7374 MiB, i.e. at most
 *   441 MiB per worker on top of that main (the 3-worker run); the lightest
 *   single worker of the 8-worker run still peaked at 498 MiB. 512 per worker.
 *   With `isolate: false` a worker's peak grows with the files it runs (835–
 *   1138 MiB each at 3 workers, 498–805 at 8), so fewer workers are heavier
 *   each, and the sum is what this bounds.
 *
 * The helper reads the config inside `ng test`, after the build, and counts
 * what the run already holds (~2.4 GiB then) as the run's, so main is the
 * whole cost here. An idle 32 GB box still gets its 23 CPU workers, and an
 * 8 GiB container 4–5 instead of 23. Re-measure when the suite has grown a lot: run it at
 * a few `VITEST_MAX_WORKERS` values and sum the tree's RSS.
 *
 * Not a cost to chase: the summary's "environment" figure (~350–410 s on a
 * ~65 s run). Under `isolate: false` jsdom is set up once per WORKER, but
 * vitest books that worker's ~0.5 s against every file it runs, so 800-odd
 * files sum to minutes that were really ~1.5 s (timing report PU-5,
 * `guidelines/workflow/test-and-deploy-timing-2026-10.md`).
 */
const SUITE_MEMORY = { mainBytes: 4096 * MiB, workerBytes: 512 * MiB };

export default defineConfig({
    test: { maxWorkers: vitestWorkers({ memory: SUITE_MEMORY }) },
});
