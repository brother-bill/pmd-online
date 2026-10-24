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
 * Re-measured 2026-10-24 (1065 spec files, Node 22, vitest 4.1.8 forks), by
 * sampling the RSS of `pnpm run test`'s whole process tree every second, at
 * 3–7 workers (`VITEST_MAX_WORKERS`, `taskset -c 0-7`). Peak tree RSS:
 *
 *   workers   3     4     5     6     7
 *   GiB      8.2   9.2   8.9  10.4  10.5–11.2
 *
 * The builder side holds ~4 GiB for the whole run (`ng test` ~2.3 GiB, its
 * esbuild service ~1.6 GiB). A worker starts at ~250 MiB and ends at
 * 0.8–1.1 GiB at 7 workers (up to 1.8 GiB at 4): under `isolate: false`
 * vitest never resets a worker's module cache, so each worker keeps every
 * module it has loaded, source text twice (~190 MiB of strings in a heap
 * snapshot at 140 files) plus each module's data. That load is split across
 * workers, so fewer workers are heavier each and the total does not fall in
 * step: `main + n × worker` only fits the table with a larger main. 6 GiB +
 * 832 MiB per worker is at or above every measured peak (3: 8.4, 4: 9.3,
 * 7: 11.7). The previous figures (4 GiB + 512 MiB, measured 2026-10-05 at
 * 684 files) put 7 workers at 7.5 GiB when they took 11.
 *
 * Why it matters: the mc1 gate runner's slice is 12 GiB with no swap, and
 * already holds ~1.4 GiB before the suite starts. Sized by CPU alone the
 * suite got 7 workers and ran into that ceiling in its last 30 seconds;
 * every worker then stalled at once (four unrelated synchronous specs each
 * took ~16.5s and finished in the same second, 40–400× their usual time),
 * and the gate held on 5s timeouts (build-sites run 40062461930). In a
 * container capped the same way (8 CPUs, 12 GiB, no swap, 1.4 GiB held) the
 * 7-worker run peaked at the 12 GiB limit; with 2.2 GiB held it was
 * OOM-killed and a fishing spec failed. With these figures that box gets 4.
 *
 * The helper reads the config inside `ng test`, after the build, and counts
 * what the run already holds (~4 GiB then) as the run's, so main is the
 * whole cost here. An idle 32 GB box still gets its CPU workers. Re-measure
 * when the suite has grown a lot: run it at a few `VITEST_MAX_WORKERS`
 * values and take the peak of the tree's summed RSS.
 *
 * Not a cost to chase: the summary's "environment" figure (~350–410 s on a
 * ~65 s run). Under `isolate: false` jsdom is set up once per WORKER, but
 * vitest books that worker's ~0.5 s against every file it runs, so 800-odd
 * files sum to minutes that were really ~1.5 s (timing report PU-5,
 * `guidelines/workflow/test-and-deploy-timing-2026-10.md`).
 */
const SUITE_MEMORY = { mainBytes: 6144 * MiB, workerBytes: 832 * MiB };

export default defineConfig({
    test: { maxWorkers: vitestWorkers({ memory: SUITE_MEMORY }) },
});
