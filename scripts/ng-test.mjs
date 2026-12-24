// The unit suite's one-shot `ng test` (`pnpm run test`), run in this process
// with the spec program's TypeScript compilation let go before esbuild
// bundles.
//
// @angular/build's compiler plugin (src/tools/esbuild/angular/compiler-plugin.js)
// does all of its TypeScript work in esbuild's `onStart`: it emits every file
// into a cache, diagnoses, and returns. Every `onLoad` after that reads the
// emitted cache and never the compilation. It still keeps the compilation
// (the program, the template type-check program and their checker, in the
// `ParallelCompilation` worker thread) until the build is DISPOSED, so a watch
// build can reuse it, and a one-shot build never does. With 1369 spec files
// that is ~4.5 GiB of `ng test` held under esbuild's own ~2.6 GiB bundling
// peak. Measured 2026-11-09 (4-CPU, 8 GiB cgroup), the build phase's PSS
// peaked at 8.2-8.5 GiB, past SUITE_MEMORY's main + one worker (7.75 GiB,
// vitest.config.ts). With the compilation closed once its diagnostics are in,
// the peak was 5.7 GiB, the emit itself, and bundling 3.6 GiB.
//
// So `ParallelCompilation.diagnoseFiles` closes the compilation once it has
// answered, and the plugin's own `close` at dispose becomes a no-op. That is
// only right for a build that runs once, so the wrapper refuses to start
// without `--watch=false`. It prints one `[ng-test]` line when it lets the
// compilation go, ending in the seconds since this process started, e.g.
// `[ng-test] spec compilation released after diagnostics, before bundling
// (93.4s after start)`: the type-check and emit of the spec program, which is
// the compile's share of a run's wall time (bundling and vitest follow; the
// `[unit-profile]` block at the end, vitest-profile-reporter.ts, splits the
// vitest part by file). Printed only, never a limit. No line means the
// patch never ran (an @angular/build bump that moved the class, or
// NG_BUILD_PARALLEL_TS=0, whose in-process compilation this does not
// touch), and the build then costs what it did before. scripts/ng-test.test.mjs pins the plugin's shape this relies on.
//
// The compilation itself is not the builder's `AotCompilation` either. The
// worker thread is started from scripts/ng-test-worker.mjs, which hands the
// builder's `parallel-worker.js` the class in scripts/ng-test-compilation.mjs:
// the same program, emitted and checked by several type checkers one after the
// other, so the types resolved for one spec do not stay in memory for all the
// others (its header; the figures are in vitest.config.ts at `SUITE_MEMORY`).
// It prints `[ng-test] spec program emitted and type-checked, N type
// checker(s) one after the other`. No such line means the builder's own
// one-checker compile ran, which needs a heap of about 8 GiB.
//
// Usage (from apps/pmd-online/): node scripts/ng-test.mjs --watch=false [ng test args]
// Tests: node --test scripts/ng-test.test.mjs (also `test:ng-test`)

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

/** Where the builder keeps the files this patches, under @angular/build. */
export const PARALLEL_COMPILATION = 'src/tools/angular/compilation/parallel-compilation.js';
export const PARALLEL_WORKER = 'src/tools/angular/compilation/parallel-worker.js';
export const AOT_COMPILATION = 'src/tools/angular/compilation/aot-compilation.js';
export const WORKER_POOL = 'src/utils/worker-pool.js';
export const COMPILER_PLUGIN = 'src/tools/esbuild/angular/compiler-plugin.js';

/** The installed @angular/build's directory, resolved the way `ng` resolves the builder. */
export function angularBuildRoot(from = process.cwd()) {
    return dirname(require.resolve('@angular/build/package.json', { paths: [from] }));
}

/**
 * Makes `diagnoseFiles`, the last call the plugin makes on its compilation in
 * a build, close the compilation once it has settled, and makes `close` run
 * once per compilation. `onReleased` hears each release.
 */
export function releaseAfterDiagnostics(Compilation, onReleased = () => {}) {
    const { diagnoseFiles, close } = Compilation.prototype;
    const closed = new WeakSet();
    Compilation.prototype.close = function () {
        if (closed.has(this)) return Promise.resolve();
        closed.add(this);
        return close.call(this);
    };
    Compilation.prototype.diagnoseFiles = async function (...args) {
        try {
            return await diagnoseFiles.apply(this, args);
        } finally {
            await this.close();
            onReleased();
        }
    };
}

/**
 * The compile thread's young generation, in MB: three semi-spaces of 64. At
 * V8's 16 MB each the spec compile scavenged 4874 times, 77 s of its 316 s
 * (2026-12-24). Set on this one thread, so the vitest workers keep theirs.
 */
export const COMPILE_YOUNG_GENERATION_MB = 192;

/**
 * How far esbuild's heap may grow past what is live before it collects, in
 * percent (Go's `GOGC`; its default is 100). Bundling comes after the compile
 * and is the build's other peak: esbuild held 5.9 GiB of it. Bundling every
 * spec from source, 2026-12-24: 5.14 GiB in 14 s at the default, 3.84 GiB in
 * 15 s at 50, 2.57 GiB in 18 s at 25.
 */
export const ESBUILD_GOGC = '25';

/**
 * Makes the builder's worker pool start `worker` where it would start its own
 * `parallel-worker.js`. The pool class is read off its module each time a
 * compilation is made, so the module's export is what is replaced.
 */
export function redirectParallelWorker(workerPoolModule, builderWorker, worker) {
    const { WorkerPool } = workerPoolModule;
    workerPoolModule.WorkerPool = class extends WorkerPool {
        constructor(options) {
            super(
                options?.filename === builderWorker
                    ? {
                          ...options,
                          filename: worker,
                          resourceLimits: { maxYoungGenerationSizeMb: COMPILE_YOUNG_GENERATION_MB },
                      }
                    : options,
            );
        }
    };
}

/** The line printed when the spec program is checked and emitted. */
export function checkedLine(checkers) {
    return `[ng-test] spec program emitted and type-checked, ${checkers} type checker(s) one after the other`;
}

/**
 * The line printed when the compilation is let go, with the seconds since the
 * process started (`performance.now()` counts from Node's time origin).
 */
export function releasedLine(elapsedMs) {
    return `[ng-test] spec compilation released after diagnostics, before bundling (${(elapsedMs / 1000).toFixed(1)}s after start)`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    if (!args.includes('--watch=false')) {
        console.error('[ng-test] refusing to start: the compilation is released after one build, so pass --watch=false');
        process.exit(2);
    }
    const root = angularBuildRoot();
    // esbuild's service inherits it when the builder starts one.
    process.env.GOGC ??= ESBUILD_GOGC;
    redirectParallelWorker(
        require(join(root, WORKER_POOL)),
        join(root, PARALLEL_WORKER),
        fileURLToPath(new URL('ng-test-worker.mjs', import.meta.url)),
    );
    const { ParallelCompilation } = require(join(root, PARALLEL_COMPILATION));
    releaseAfterDiagnostics(ParallelCompilation, () => console.error(releasedLine(performance.now())));
    // `ng` reads its command line from argv[2] on.
    process.argv.splice(2, 0, 'test');
    require(join(dirname(require.resolve('@angular/cli/package.json', { paths: [process.cwd()] })), 'bin/ng.js'));
}
