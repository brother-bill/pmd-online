import { writeFileSync } from 'node:fs';
import type { Reporter, TestModule } from 'vitest/node';

/**
 * A vitest reporter for `scripts/measure-unit-gate.mjs`: at the end of the
 * run it writes one JSON file with every spec file's heap and duration and
 * every test's duration, so a gate-like run can be compared before and after
 * a change. `vitest.config.ts` adds it, beside the default reporter, when
 * `VITEST_PROFILE=<path>` is set, together with `logHeapUsage` (without which
 * vitest records no heap at all).
 *
 * `heap` is the worker's `process.memoryUsage().heapUsed` when the file (or
 * test) finished: live objects AND garbage not yet collected, so it saws up
 * and down between full GCs. Its upper envelope is what grows when a worker
 * keeps every module it loaded.
 */
export class UnitProfileReporter implements Reporter {
    constructor(private readonly file: string) {}

    onTestRunEnd(testModules: readonly TestModule[]): void {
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
        writeFileSync(this.file, JSON.stringify({ files, tests }));
    }
}
