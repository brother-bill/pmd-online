import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import type { Reporter, TestModule, Vitest } from 'vitest/node';

/**
 * The unit suite's profile reporter, in two halves.
 *
 * DURATIONS, every run. `vitest.config.ts` (`pnpm run test`) and
 * `vitest.dir.config.ts` (`pnpm run test:dir`) add it beside vitest's
 * `default` reporter, and at the end of a run, after vitest's own summary,
 * it prints one block (ticket #5501 asked where unit-test time goes):
 *
 *   [unit-profile] 1369 spec files, 11913 tests: 412.3s of test time summed; the 15 slowest files:
 *   [unit-profile]    12.34s  src/app/features/dungeon/lib/foo.spec.ts
 *   …
 *
 * A file's seconds are vitest's `diagnostic().duration` for it: every test
 * and hook in it, NOT its import, collection or environment (vitest's summary
 * line carries those). The summed figure adds up every test's own duration,
 * so it can be read beside the summary's `tests` figure. Both are CPU time
 * split across however many workers ran, not wall time. The block is printed
 * only: nothing ever fails a run on a duration, which would be a wall-clock
 * assertion that the box decides. Together with `scripts/ng-test.mjs`'s
 * timed `[ng-test]` line (the seconds the spec compile took) it splits a
 * run's wall time into compile and vitest. No block at all means this
 * reporter never loaded: a `--reporter` on the command line replaces the
 * config's reporters, this one included.
 *
 * HEAP, only with `VITEST_PROFILE=<path>` (`scripts/measure-unit-gate.mjs`
 * sets it): then it also writes one JSON file with every spec file's heap and
 * duration and every test's duration, so a gate-like run can be compared
 * before and after a change, and `vitest.config.ts` turns on `logHeapUsage`
 * (without which vitest records no heap at all).
 *
 * `heap` is the worker's `process.memoryUsage().heapUsed` when the file (or
 * test) finished: live objects AND garbage not yet collected, so it saws up
 * and down between full GCs. Its upper envelope is what grows when a worker
 * keeps every module it loaded.
 */
export interface UnitProfileOptions {
    /** `VITEST_PROFILE`: where to write the JSON profile. Unset writes nothing. */
    readonly file?: string;
    /** How many of the slowest files the block lists. */
    readonly slowest?: number;
    /** Where the block goes; vitest's logger by default (a spec passes its own). */
    readonly print?: (line: string) => void;
    /** What file paths are printed relative to; vitest's root by default. */
    readonly root?: string;
}

/** The slowest files the block lists by default. */
export const SLOWEST_FILES = 15;

/** One spec file's line in the block. */
export interface FileDuration {
    readonly file: string;
    readonly ms: number;
}

/** What the block reports, from the run's test modules. */
export interface DurationSummary {
    readonly files: number;
    readonly tests: number;
    readonly testMs: number;
    /** Slowest first; equal durations by path, so the order is stable. */
    readonly slowest: readonly FileDuration[];
}

export function summarizeDurations(
    testModules: readonly TestModule[],
    { slowest = SLOWEST_FILES, root = '' }: { slowest?: number; root?: string } = {},
): DurationSummary {
    let tests = 0;
    let testMs = 0;
    const files: FileDuration[] = [];
    for (const module of testModules) {
        for (const test of module.children.allTests()) {
            const result = test.diagnostic();
            if (!result) continue;
            tests++;
            testMs += result.duration;
        }
        files.push({
            file: root ? relative(root, module.moduleId) : module.moduleId,
            ms: module.diagnostic().duration,
        });
    }
    files.sort((a, b) => b.ms - a.ms || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
    return { files: files.length, tests, testMs, slowest: files.slice(0, slowest) };
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

/** The block's lines, each starting `[unit-profile]`. */
export function formatDurations(summary: DurationSummary): string[] {
    const head =
        `[unit-profile] ${summary.files} spec files, ${summary.tests} tests: ` +
        `${(summary.testMs / 1000).toFixed(1)}s of test time summed; ` +
        `the ${summary.slowest.length} slowest files:`;
    const width = Math.max(0, ...summary.slowest.map(f => seconds(f.ms).length));
    return [head, ...summary.slowest.map(f => `[unit-profile]  ${seconds(f.ms).padStart(width)}  ${f.file}`)];
}

export class UnitProfileReporter implements Reporter {
    private print: (line: string) => void;
    private root: string;

    constructor(private readonly options: UnitProfileOptions = {}) {
        this.print = options.print ?? (line => console.log(line));
        this.root = options.root ?? '';
    }

    onInit(vitest: Vitest): void {
        if (!this.options.print) this.print = line => vitest.logger.log(line);
        if (this.options.root === undefined) this.root = vitest.config.root;
    }

    onTestRunEnd(testModules: readonly TestModule[]): void {
        const summary = summarizeDurations(testModules, { slowest: this.options.slowest, root: this.root });
        for (const line of formatDurations(summary)) this.print(line);
        if (this.options.file) this.writeProfile(this.options.file, testModules);
    }

    private writeProfile(file: string, testModules: readonly TestModule[]): void {
        const files = [];
        const tests = [];
        for (const module of testModules) {
            const diagnostic = module.diagnostic();
            let startTime = Infinity;
            for (const test of module.children.allTests()) {
                const result = test.diagnostic();
                if (!result) continue;
                startTime = Math.min(startTime, result.startTime);
                tests.push({
                    file: module.moduleId,
                    name: test.fullName,
                    state: test.result().state,
                    duration: result.duration,
                    heap: result.heap ?? null,
                });
            }
            files.push({
                file: module.moduleId,
                startTime: Number.isFinite(startTime) ? startTime : null,
                duration: diagnostic.duration,
                heap: diagnostic.heap ?? null,
            });
        }
        files.sort((a, b) => (a.startTime ?? Infinity) - (b.startTime ?? Infinity));
        writeFileSync(file, JSON.stringify({ files, tests }));
    }
}
