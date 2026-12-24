/**
 * The unit suite's `ng test` wrapper (scripts/ng-test.mjs): the release it
 * adds, against a fake compilation, and the installed @angular/build's shape
 * it relies on, so a builder bump that moves either fails here rather than
 * quietly putting ~4.5 GiB back under the bundling peak.
 * Run with node --test scripts/ng-test.test.mjs (also `test:ng-test`).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createOneShotAotCompilation, rotatingPrograms } from './ng-test-compilation.mjs';
import {
    angularBuildRoot,
    AOT_COMPILATION,
    COMPILE_YOUNG_GENERATION_MB,
    COMPILER_PLUGIN,
    PARALLEL_COMPILATION,
    PARALLEL_WORKER,
    redirectParallelWorker,
    releaseAfterDiagnostics,
    releasedLine,
    WORKER_POOL,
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

test("the builder's worker is swapped for this app's, and no other pool is", () => {
    class WorkerPool {
        constructor(options) {
            this.options = options;
        }
    }
    const pool = { WorkerPool };
    redirectParallelWorker(pool, '/builder/parallel-worker.js', '/app/ng-test-worker.mjs');
    const swapped = new pool.WorkerPool({ filename: '/builder/parallel-worker.js', maxThreads: 1 });
    assert.deepEqual(swapped.options, {
        filename: '/app/ng-test-worker.mjs',
        maxThreads: 1,
        resourceLimits: { maxYoungGenerationSizeMb: COMPILE_YOUNG_GENERATION_MB },
    });
    assert.deepEqual(new pool.WorkerPool({ filename: '/builder/sass.js' }).options, { filename: '/builder/sass.js' });
});

test('the installed builder starts its compile the way the swap expects', () => {
    const root = angularBuildRoot(APP_ROOT);
    const parallel = readFileSync(join(root, PARALLEL_COMPILATION), 'utf8');
    assert.match(parallel, /new worker_pool_1\.WorkerPool\(/);
    assert.match(parallel, /localRequire\.resolve\('\.\/parallel-worker'\)/);
    assert.equal(typeof require(join(root, WORKER_POOL)).WorkerPool, 'function');
    const worker = readFileSync(join(root, PARALLEL_WORKER), 'utf8');
    assert.match(worker, /new aot_compilation_1\.AotCompilation\(request\.browserOnlyBuild\)/);
    // What the worker asks of a compilation is what the swapped one has.
    const calls = [...worker.matchAll(/\bcompilation\.(\w+)\(/g)].map(match => match[1]);
    assert.deepEqual(calls, ['initialize', 'diagnoseFiles', 'emitAffectedFiles']);
});

/**
 * A small project with one of each thing the spec program relies on: a
 * component with a template, a type only a template sees, a global
 * declaration, a type-only import to elide, and errors when `broken`.
 */
function project(t, { broken }) {
    const dir = mkdtempSync(join(tmpdir(), 'ng-test-compilation-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    symlinkSync(join(APP_ROOT, 'node_modules'), join(dir, 'node_modules'));
    const files = {
        'tsconfig.json': JSON.stringify({
            compilerOptions: {
                target: 'es2022',
                module: 'esnext',
                moduleResolution: 'bundler',
                lib: ['es2022', 'dom'],
                strict: true,
                skipLibCheck: true,
                isolatedModules: true,
                types: [],
            },
            angularCompilerOptions: { strictTemplates: true },
            include: ['src/**/*.ts'],
        }),
        'src/shape.ts': 'export interface Shape { sides: number }\nexport const square: Shape = { sides: 4 };\n',
        'src/global.ts': 'declare global { interface Window { pmd: number } }\nexport const seen = window.pmd;\n',
        'src/shape.component.ts': `
            import { Component, input } from '@angular/core';
            import type { Shape } from './shape';
            @Component({ selector: 'app-shape', template: '{{ shape().${broken ? 'corners' : 'sides'} }}' })
            export class ShapeComponent { readonly shape = input.required<Shape>(); }
        `,
        'src/shape.component.spec.ts': `
            import { Component } from '@angular/core';
            import { square } from './shape';
            import { ShapeComponent } from './shape.component';
            @Component({ imports: [ShapeComponent], template: '<app-shape [shape]="${broken ? '7' : 'shape'}" />' })
            export class HostComponent { readonly shape = square; }
        `,
        'src/plain.spec.ts': `
            import { square } from './shape';
            export const sides: ${broken ? 'string' : 'number'} = square.sides + window.pmd;
        `,
        'src/other.spec.ts': `
            import { square } from './shape';
            export const missing = ${broken ? 'square.angles' : 'square.sides'};
        `,
    };
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(join(dir, name, '..'), { recursive: true });
        writeFileSync(join(dir, name), text);
    }
    return dir;
}

/** Builds `dir` with `Compilation`, as the builder's worker does. */
async function build(Compilation, dir) {
    const compilation = new Compilation(true);
    await compilation.initialize(
        join(dir, 'tsconfig.json'),
        { transformStylesheet: async data => data, processWebWorker: file => file },
        options => ({ ...options, noEmitOnError: false, inlineSourceMap: true, inlineSources: true, supportTestBed: true, supportJitMode: true }),
    );
    const emitted = [...compilation.emitAffectedFiles()].map(({ filename, contents }) => [filename, contents]);
    return { emitted: new Map(emitted), diagnostics: await compilation.diagnoseFiles() };
}

for (const broken of [false, true]) {
    const title = broken ? 'the same errors' : 'the same output and no error';
    test(`a checker per file gives ${title} as the builder's one checker`, async t => {
        const root = angularBuildRoot(APP_ROOT);
        const dir = project(t, { broken });
        const checkers = [];
        const OneShot = createOneShotAotCompilation(root, { limit: 1, onChecked: count => checkers.push(count) });
        const ours = await build(OneShot, dir);
        const theirs = await build(require(join(root, AOT_COMPILATION)).AotCompilation, dir);

        assert.equal(theirs.emitted.size, 6);
        assert.deepEqual(ours, theirs);
        // One checker, retired after each file that made it resolve anything.
        assert.ok(checkers.length === 1 && checkers[0] >= 6, `${checkers} checkers`);
        const codes = (ours.diagnostics.errors ?? []).map(({ text }) => /(TS|NG)-?\d+/.exec(text)?.[0]).sort();
        // Two from the plain specs, and one from each of the two templates.
        assert.deepEqual(codes, broken ? ['TS2322', 'TS2322', 'TS2339', 'TS2339'] : []);
    });
}

test('a checker is kept until it has resolved the limit, and let go at the end', () => {
    const ts = require('typescript');
    let resolved = 0;
    const base = {
        getSourceFiles: () => [],
        getRootFileNames: () => [],
        getCompilerOptions: () => ({}),
    };
    const made = [];
    const fakeTs = {
        ...ts,
        createProgram: ({ oldProgram }) => {
            assert.equal(oldProgram, base);
            resolved = 0;
            // 100: the binder's symbols, which are no checker's doing.
            const program = { getSourceFiles: () => [], getSymbolCount: () => 100 + resolved, getTypeCount: () => 0 };
            made.push(program);
            return program;
        },
    };
    const retired = [];
    const programs = rotatingPrograms(fakeTs, base, {}, { limit: 10, onRetire: program => retired.push(program) });
    const first = programs.current();
    resolved = 9;
    assert.equal(programs.current(), first);
    resolved = 10;
    const second = programs.current();
    assert.notEqual(second, first);
    assert.deepEqual(retired, [first]);
    programs.finish();
    programs.finish();
    assert.deepEqual(retired, made);
    assert.equal(programs.count, 2);
});
