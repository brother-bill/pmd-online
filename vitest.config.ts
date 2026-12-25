import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { ForksPoolWorker, type PoolOptions } from 'vitest/node';
import { vitestWorkers } from './config/test-workers.mjs';
import { UnitProfileReporter } from './vitest-profile-reporter';
import { recyclingForks, workerHeapLimitBytes } from './vitest-recycling-pool';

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
 * Two settings. The pool, which retires a worker whose heap has grown past
 * `WORKER_HEAP_LIMIT_BYTES` (`vitest-recycling-pool.ts` says why and what it
 * measured), and the worker count, sized to the CPUs the cgroup grants rather
 * than the cores the host reports, and to the memory left on the box. The
 * sizing is shared by every vitest config in the workspace and lives in
 * `config/test-workers.mjs`, this app's byte-for-byte copy of the
 * superproject's (its `scripts/config-copies/check-copies.mjs` compares
 * them), which says why 23 workers on a
 * 4-CPU quota turned 65ms specs into 5s timeouts, and why 23 workers on a box
 * with no quota killed two automated agent jobs with exit 134. It prints one
 * `[vitest.config]` line per run, ending in which limit won: a log showing 23
 * workers on a quota-capped box is the regression, and a missing line means
 * this file was not loaded at all (a wrong `runnerConfig` path is accepted in
 * silence). `VITEST_MAX_WORKERS=N` overrides it.
 *
 * Two more lines say where a run's time went (ticket #5501), and like that
 * one they are printed, never asserted: a duration is the box's to decide.
 * `scripts/ng-test.mjs` prints `[ng-test] spec compilation released after
 * diagnostics, before bundling (N.Ns after start)` when the spec program's
 * compile is done, which is the compile's share of the wall time (bundling
 * and vitest come after it). And `UnitProfileReporter`
 * (`vitest-profile-reporter.ts`), beside vitest's `default` reporter on every
 * run, ends the run with a `[unit-profile]` block: the file count, the test
 * count and the summed test seconds, then the 15 slowest spec files with
 * their seconds. No block means a `--reporter` flag replaced the config's
 * reporters; no timed `[ng-test]` line means the run bypassed the wrapper.
 */

const MiB = 1024 ** 2;

/**
 * What this suite's run costs in memory, for the memory cap and for the
 * refusal below it.
 *
 * Re-measured 2026-11-03 (1065 spec files, Node 22, vitest 4.1.12 forks, the
 * Angular toolchain held at 21.2.13 / esbuild 0.27.3 by #1324) with
 * `node scripts/measure-suite-memory.mjs 1 2 3 4`: one full `pnpm run test`
 * per `VITEST_MAX_WORKERS`, sampling every second the PSS (+ SwapPss) of each
 * process under it. PSS, not RSS: summed RSS counts every page the forks
 * share once per process, and is what made the 2026-10-24 table read high for
 * workers and low for the builder. In GiB, two passes where there are two
 * numbers, in a 4-CPU, 8 GiB cgroup with swap:
 *
 *   workers                1           2      3           4
 *   tree peak              6.71 6.75   8.56   9.55 9.41   9.89
 *   build, no worker yet   6.75               6.39        7.11
 *   main while testing     3.44               4.00        4.07
 *   heaviest worker        3.06 3.14   2.58   2.42 1.90   1.73
 *
 * Two phases, and the first is the one a bare `main + worker` misses. The
 * build (`ng test` compiling the spec program, ~4.5 GiB, beside its esbuild
 * service) peaks at 6.4–7.1 GiB before vitest forks anything. Then `ng test`
 * lets most of that go, main holds ~3.5–4 GiB, and the workers share the
 * suite's modules: under `isolate: false` each keeps every module it loaded,
 * so one worker carries ~3 GiB and four carry ~1.5 each. The total grows by
 * less with each worker (+2.1, +0.9, +0.4 GiB).
 *
 * So `mainBytes` is not the main process at any one moment. It is set so
 * that main + ONE worker covers the build's peak (7.75 ≥ 7.11), which is the
 * smallest run there is, and `workerBytes` so that main + n × worker is at or
 * above every measured tree peak (8.75 ≥ 8.56, 9.75 ≥ 9.55, 10.75 ≥ 9.89).
 * The line is conservative past 4 workers, where each worker costs less.
 *
 * The previous figures (6 GiB + 832 MiB, 2026-10-24, RSS) gave a self-hosted
 * runner's 12 GiB slice 4 workers. These give it 2 (peak 8.6 GiB with the runner's own
 * ~1.4 GiB beside it). Under #1241's toolchain (esbuild 0.28) the same suite
 * peaked at 13.8 GiB with 4 workers and the slice thrashed until the runner
 * dropped. Re-measure after any Angular or esbuild bump, or when the suite
 * has grown a lot, and keep both rules above true.
 *
 * Below `mainBytes + workerBytes` no worker count fits, and a run there
 * swaps for a quarter of an hour and then fails as if a test had. So when the
 * cgroup's memory LIMIT is under it, `vitestWorkers` exits 10 with
 * `[vitest.config] refusing to start: …` (the need and the limit) instead.
 * A CI runner with a 5 GiB unit is that case. `VITEST_IGNORE_MEMORY_LIMIT=1`
 * runs it anyway. The bump gate's `scripts/unit-memory-fit.mjs` reads these
 * two numbers from this file to refuse the same box before it typechecks.
 *
 * Re-measured 2026-11-09 with the recycling pool (1369 spec files, same
 * method and box), and left as it is:
 *
 *   workers                1      2
 *   tree peak              8.42   8.51   (the build: no worker yet)
 *   main while testing     3.90   4.16
 *   heaviest worker        1.83   1.87
 *
 * The pool bounds a worker at ~1.9 GiB, against ~3.1 for one worker before.
 * So while tests run, main + n × 1 GiB still covers what was measured (7.9 GiB
 * at 2 workers, under 8.75), and above two workers the pool only shrinks what
 * each one held. What moved is the BUILD. It had grown with the suite (+28%
 * spec files since 2026-11-03) to ~8.5 GiB, past the "main + one worker
 * covers the build" rule (7.75), and the 8 GiB development containers passed only
 * by swapping.
 *
 * Most of that was not the build's work. @angular/build keeps the spec
 * program's TypeScript compilation (~4.5 GiB) until the build is disposed,
 * so esbuild's ~2.6 GiB bundling peak landed on top of it, though a one-shot
 * build never reads it again after diagnostics. `pnpm run test` therefore
 * runs `ng test` through `scripts/ng-test.mjs`, which closes the compilation
 * there. The same day, same box and method, with that:
 *
 *   workers                1      2
 *   tree peak              6.18   7.23
 *   build, no worker yet   5.65   5.62   (the TS emit; bundling ~3.6)
 *   main while testing     4.28   4.14
 *   heaviest worker        2.07   1.88
 *
 * Both rules hold again with the numbers below unchanged (7.75 ≥ 6.18,
 * 8.75 ≥ 7.23). A run that bypasses the wrapper (a bare `ng test`) builds at
 * ~8.5 GiB again, and so does one where it prints no `[ng-test]` line.
 *
 * Re-measured 2026-12-24 (2952 spec files, the same box and method), after
 * the build ran out of a 7168 MB heap on 2026-12-23. Where the compile's
 * live heap went, in GiB, each read after a full GC:
 *
 *   syntax trees and binding (8614 files)    2.9
 *   Angular's analysis                       +0.1
 *   the semantic check of every file         +2.8
 *   the emit (0.26 of it the output)         +0.9
 *   the template type-check program          +0.5
 *
 * No few types carry the check: 2952 specs share 3.7M symbols, and the 50
 * heaviest hold 14% of them. What does is that one type checker keeps
 * everything it resolved until the last file. So `scripts/ng-test-compilation.mjs`
 * replaces the checker each time it has resolved `CHECKER_LIMIT` symbols and
 * types (8 checkers a run, ~3 CPU seconds each), over the same syntax trees.
 * All 6197 emitted files are byte for byte the builder's own, and so are the
 * diagnostics. Halving the specs instead would have parsed and checked the
 * app twice. Live, the compile now peaks at ~4.9 GiB, against 7.2.
 *
 * Bundling was the next peak, and it is esbuild's (5.9 of 7.4 GiB), so
 * `ng-test.mjs` has its collector run sooner (`ESBUILD_GOGC`). PSS, one worker:
 *
 *                          before       after
 *   heap limit             8192 MB      6144 MB
 *   compile                8.11-8.71    6.38-6.57
 *   bundling               7.41         4.83
 *   main while testing     -            3.03
 *   heaviest worker        -            3.32
 *   tree peak              8.71+        6.51
 *   compile, wall          325 s        331 s   (run back to back)
 *
 * A dash is not measured: the "before" runs were stopped when vitest forked.
 *
 * Both rules hold with the numbers below unchanged (7.75 ≥ 6.57). What still
 * grows with every spec is the trees, ~0.5 MiB a spec.
 *
 * Re-split 2026-12-25, the sum unchanged. The nightly's standalone job ran
 * this suite in a 12 GiB cgroup with no swap, and both nights it was red
 * (2026-12-23 and -24) the line read `3 worker(s): … 11.6 GiB memory (4 GiB
 * free in the cgroup + 7.6 GiB this run's)`. The memory the build still held
 * counted as room for workers, at 1 GiB each. In the first two minutes, while
 * main held it and the three workers ran the suite's heaviest files, a test
 * that takes 0.1 s alone took 10-33 s, in all three workers at once, a
 * different few each night: eight ran out of time, and two more failed on
 * what a timed-out neighbor was still doing. The rest of the
 * suite ran at its usual pace. What a worker really holds, PSS every 2 s over
 * a full run of 3040 files at 2 workers in an 8 GiB cgroup: 0.9 GiB the median
 * sample, 1.8 the 90th percentile, 2.2 within the first minute, 3.7 the most
 * (one file, at the end). Main held 3.2 while testing, the build 6.4, the tree
 * 8.0 at its peak.
 *
 * So a worker is charged 2.5 GiB and main 5.25. The smallest run is 7.75 GiB
 * as before, so nothing is refused that was not, and one worker still covers
 * the build (7.75 ≥ 6.57). Two are 10.25 (≥ 7.97), and a 12 GiB cgroup gets
 * two, where it got three.
 *
 * Not a cost to chase: the summary's "environment" figure (~350–410 s on a
 * ~65 s run). Under `isolate: false` jsdom is set up once per WORKER, but
 * vitest books that worker's ~0.5 s against every file it runs, so 800-odd
 * files sum to minutes that were really ~1.5 s (timing report PU-5,
 * `guidelines/workflow/test-and-deploy-timing-2026-10.md`).
 */
const SUITE_MEMORY = { mainBytes: 5376 * MiB, workerBytes: 2560 * MiB };

/**
 * `VITEST_PROFILE=<file>`: also record every file's heap and every test's
 * duration into `<file>` (`scripts/measure-unit-gate.mjs` sets it). The
 * reporter's duration block is printed with or without it.
 */
const profile = process.env['VITEST_PROFILE'];

export default defineConfig({
    // A bare `phaser` is the shared test double here too, as in
    // `vitest.dir.config.ts`: at a spec file's start no `vi.mock` is registered
    // yet, and a previous file's leftover `import()` could load real Phaser,
    // whose canvas probe throws under jsdom (`src/testing/phaser.stand-in.ts`).
    // It failed `replicated-escort-spawn.spec.ts` on the 2026-12-22 full run.
    resolve: {
        alias: [{ find: /^phaser$/, replacement: fileURLToPath(new URL('src/testing/phaser.stand-in.ts', import.meta.url)) }],
    },
    test: {
        maxWorkers: vitestWorkers({ memory: SUITE_MEMORY }),
        pool: recyclingForks({
            heapLimitBytes: workerHeapLimitBytes(),
            createInner: (options: PoolOptions) => new ForksPoolWorker(options),
        }),
        reporters: ['default', new UnitProfileReporter({ file: profile })],
        // 20 s, not vitest's 5 s: on a loaded CI runner (the bump gate shares
        // it with other jobs) tests that drive real RxDB or Angular dialogs
        // timed out at random in the 12-18 deploy (build-sites runs
        // 50201270791 and 50204424557), each passing locally in under a second.
        testTimeout: 20_000,
        ...(profile ? { logHeapUsage: true } : {}),
    },
});
