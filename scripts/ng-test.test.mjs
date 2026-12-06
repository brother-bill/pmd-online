/**
 * The unit suite's `ng test` wrapper (scripts/ng-test.mjs): the release it
 * adds, against a fake compilation, and the installed @angular/build's shape
 * it relies on, so a builder bump that moves either fails here rather than
 * quietly putting ~4.5 GiB back under the bundling peak.
 * Run with node --test scripts/ng-test.test.mjs (also `test:ng-test`).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    angularBuildRoot,
    COMPILER_PLUGIN,
    PARALLEL_COMPILATION,
    releaseAfterDiagnostics,
    releasedLine,
} from './ng-test.mjs';

const require = createRequire(import.meta.url);
const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A compilation that records what was asked of it. */
function fakeCompilation({ fail = false } = {}) {
    const calls = [];
    class Compilation {
        async diagnoseFiles(modes) {
            calls.push(`diagnose:${modes}`);
            if (fail) throw new Error('diagnose failed');
            return { errors: [], warnings: [] };
        }
        async close() {
            calls.push('close');
        }
    }
    return { Compilation, calls };
}

test('the compilation is closed once diagnostics have answered, and the result passes through', async () => {
    const { Compilation, calls } = fakeCompilation();
    let released = 0;
    releaseAfterDiagnostics(Compilation, () => released++);
    const compilation = new Compilation();
    assert.deepEqual(await compilation.diagnoseFiles(7), { errors: [], warnings: [] });
    assert.deepEqual(calls, ['diagnose:7', 'close']);
    assert.equal(released, 1);
});

test("the plugin's own close at dispose does not close it twice", async () => {
    const { Compilation, calls } = fakeCompilation();
    releaseAfterDiagnostics(Compilation);
    const compilation = new Compilation();
    await compilation.diagnoseFiles(1);
    await compilation.close();
    assert.deepEqual(calls, ['diagnose:1', 'close']);
});

test('a failed diagnosis still lets the compilation go, and still fails', async () => {
    const { Compilation, calls } = fakeCompilation({ fail: true });
    releaseAfterDiagnostics(Compilation);
    await assert.rejects(new Compilation().diagnoseFiles(1), /diagnose failed/);
    assert.deepEqual(calls, ['diagnose:1', 'close']);
});

test('each compilation is closed on its own', async () => {
    const { Compilation, calls } = fakeCompilation();
    releaseAfterDiagnostics(Compilation);
    await new Compilation().close();
    await new Compilation().close();
    assert.deepEqual(calls, ['close', 'close']);
});

test('the installed builder still has the ParallelCompilation the wrapper patches', () => {
    const { ParallelCompilation } = require(join(angularBuildRoot(APP_ROOT), PARALLEL_COMPILATION));
    assert.equal(typeof ParallelCompilation?.prototype.diagnoseFiles, 'function');
    assert.equal(typeof ParallelCompilation.prototype.close, 'function');
});

test("diagnoseFiles is the plugin's last call on its compilation before close at dispose", () => {
    const source = readFileSync(join(angularBuildRoot(APP_ROOT), COMPILER_PLUGIN), 'utf8');
    const calls = [...source.matchAll(/\bcompilation\.(\w+)\??\.?\(/g)].map(match => match[1]);
    assert.deepEqual(calls.slice(calls.indexOf('diagnoseFiles')), ['diagnoseFiles', 'close']);
    // And the emit it would otherwise cut short comes first.
    assert.ok(calls.indexOf('emitAffectedFiles') < calls.indexOf('diagnoseFiles'), calls.join(', '));
    assert.equal(calls.filter(name => name === 'diagnoseFiles').length, 1);
});

test('the wrapper refuses a run that is not --watch=false', () => {
    const run = spawnSync(process.execPath, ['scripts/ng-test.mjs'], { cwd: APP_ROOT, encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /\[ng-test\] refusing to start: .*--watch=false/);
});

test('the release line carries the seconds since start, to a tenth', () => {
    assert.equal(
        releasedLine(93_449),
        '[ng-test] spec compilation released after diagnostics, before bundling (93.4s after start)',
    );
    assert.match(releasedLine(0), /\(0\.0s after start\)$/);
});
