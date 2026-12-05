import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestModule } from 'vitest/node';
import {
    formatDurations,
    SLOWEST_FILES,
    summarizeDurations,
    UnitProfileReporter,
} from '../../vitest-profile-reporter';

/**
 * The unit suite's profile reporter (`vitest-profile-reporter.ts`), fed fake
 * test modules shaped as vitest's reporter API hands them over: the ordering
 * of the slowest files, the printed `[unit-profile]` block, and the JSON
 * profile that only `VITEST_PROFILE` writes.
 */

const ROOT = '/app';

interface FakeTest {
    readonly name: string;
    /** Undefined is a test that never ran (skipped, or a file that failed to load). */
    readonly ms?: number;
}

function fakeModule(file: string, ms: number, tests: readonly FakeTest[] = []): TestModule {
    const cases = tests.map((test, i) => ({
        fullName: test.name,
        result: () => ({ state: test.ms === undefined ? 'skipped' : 'passed' }),
        diagnostic: () =>
            test.ms === undefined ? undefined : { duration: test.ms, startTime: 1000 + i, heap: undefined },
    }));
    return {
        moduleId: `${ROOT}/${file}`,
        diagnostic: () => ({ duration: ms, heap: undefined }),
        children: { allTests: () => cases.values() },
    } as unknown as TestModule;
}

/** Twenty files whose durations (0 to 1.9s) are not in path order. */
function twentyFiles(): TestModule[] {
    return Array.from({ length: 20 }, (_, i) =>
        fakeModule(`src/f${String(i).padStart(2, '0')}.spec.ts`, ((i * 7) % 20) * 100, [
            { name: `t${i}`, ms: 10 },
        ]),
    );
}

describe('UnitProfileReporter', () => {
    it('lists the 15 slowest files, slowest first, ties by path', () => {
        const modules = [
            fakeModule('src/b.spec.ts', 1550),
            fakeModule('src/a.spec.ts', 1550),
            fakeModule('src/c.spec.ts', 2500),
            ...twentyFiles(),
        ];
        const summary = summarizeDurations(modules, { root: ROOT });
        expect(summary.files).toBe(23);
        expect(summary.slowest).toHaveLength(SLOWEST_FILES);
        expect(summary.slowest[0]).toEqual({ file: 'src/c.spec.ts', ms: 2500 });
        const ms = summary.slowest.map(f => f.ms);
        expect(ms).toEqual([...ms].sort((a, b) => b - a));
        // Equal durations keep a stable order: by path.
        const tied = summary.slowest.filter(f => f.ms === 1550).map(f => f.file);
        expect(tied).toEqual([...tied].sort());
        expect(tied).toEqual(['src/a.spec.ts', 'src/b.spec.ts']);
    });

    it('sums every test that ran and skips the ones that did not', () => {
        const summary = summarizeDurations([
            fakeModule('src/one.spec.ts', 900, [
                { name: 'quick', ms: 12.5 },
                { name: 'slow', ms: 800 },
                { name: 'skipped' },
            ]),
            fakeModule('src/two.spec.ts', 40, [{ name: 'only', ms: 37.5 }]),
        ]);
        expect(summary.tests).toBe(3);
        expect(summary.testMs).toBe(850);
    });

    it('prints one block after the run: the counts, the summed seconds and the slowest files', () => {
        const lines: string[] = [];
        const reporter = new UnitProfileReporter({ print: line => lines.push(line), root: ROOT, slowest: 3 });
        reporter.onTestRunEnd([
            fakeModule('src/app/fast.spec.ts', 40, [{ name: 'a', ms: 35 }]),
            fakeModule('src/app/slow.spec.ts', 12_346, [
                { name: 'b', ms: 12_000 },
                { name: 'c', ms: 300 },
            ]),
            fakeModule('src/app/middle.spec.ts', 2_100, [{ name: 'd', ms: 2_050 }]),
            fakeModule('src/app/tiny.spec.ts', 5, [{ name: 'e', ms: 4 }]),
        ]);
        expect(lines).toEqual([
            '[unit-profile] 4 spec files, 5 tests: 14.4s of test time summed; the 3 slowest files:',
            '[unit-profile]  12.35s  src/app/slow.spec.ts',
            '[unit-profile]   2.10s  src/app/middle.spec.ts',
            '[unit-profile]   0.04s  src/app/fast.spec.ts',
        ]);
    });

    it('prints a block for an empty run rather than failing it', () => {
        expect(formatDurations(summarizeDurations([]))).toEqual([
            '[unit-profile] 0 spec files, 0 tests: 0.0s of test time summed; the 0 slowest files:',
        ]);
    });

    it('writes the JSON profile only when given a file', () => {
        const modules = [fakeModule('src/a.spec.ts', 30, [{ name: 'a', ms: 25 }])];
        const quiet = () => undefined;
        // Without a file it prints and writes nothing (nothing to assert on
        // disk, so it must simply not throw).
        new UnitProfileReporter({ print: quiet }).onTestRunEnd(modules);

        const file = join(mkdtempSync(join(tmpdir(), 'unit-profile-')), 'profile.json');
        new UnitProfileReporter({ file, print: quiet }).onTestRunEnd(modules);
        const written = JSON.parse(readFileSync(file, 'utf8')) as { files: unknown[]; tests: unknown[] };
        expect(written.files).toEqual([{ file: `${ROOT}/src/a.spec.ts`, startTime: 1000, duration: 30, heap: null }]);
        expect(written.tests).toEqual([
            { file: `${ROOT}/src/a.spec.ts`, name: 'a', state: 'passed', duration: 25, heap: null },
        ]);
    });
});
