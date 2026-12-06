/**
 * pmd-online's turbo root (turbo.json): `lint`, `typecheck`, `test` and
 * `validate:content` keep their names and meaning and run through turbo, so a
 * caller (singularity's bump gate and standalone smoke, an agent) gets the
 * cache without changing anything. These tests hold that wiring, and the task
 * inputs a cache hit is only as good as:
 *
 *   - each of the four scripts is scripts/turbo-run.mjs over its tasks, and
 *     each task is a root task (`//#…`) whose own script never starts turbo;
 *   - the cached tasks share one input list, with the sources, the nested
 *     libraries' sources, angular.json and the lockfile in it, docs/ prose
 *     out, and every docs file a spec or script reads in;
 *   - the content validators that request the CDN are never cached, and the
 *     two halves still run every validator `validate:content` ran;
 *   - the callers' settings pass through turbo's strict env mode;
 *   - a Corepack-only clone gets a `pnpm` turbo can start.
 *
 * Tests: node --test scripts/turbo-tasks.test.mjs (`test:turbo-tasks`, part
 * of `pnpm run test`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { chainedScripts } from './run-scripts.mjs';
import { FORWARDED_SIGNALS, pnpmShim, turboEntry } from './turbo-run.mjs';

const APP = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(APP, path), 'utf8');
const { scripts } = JSON.parse(read('package.json'));

/** turbo.json is JSONC: its comments are whole lines (a key holds `//#`). */
const turbo = JSON.parse(read('turbo.json').replace(/^\s*\/\/.*$/gm, ''));

/** Each script, the turbo tasks it runs, and whether it hands its arguments on. */
const WRAPPERS = {
    lint: { tasks: ['lint:code', 'lint:spelling'] },
    typecheck: { tasks: ['typecheck:tsc'] },
    // One task at a time: the Angular test build needs the memory to itself
    // (the bump gate ran out of heap with 9 at once, #2420).
    test: { tasks: ['test:full'], passArgs: true, flags: '--concurrency=1' },
    'validate:content': { tasks: ['validate:content:offline', 'validate:content:cdn'] },
};
const CACHED = ['lint:code', 'typecheck:tsc', 'test:full', 'validate:content:offline'];
const UNCACHED = ['lint:spelling', 'validate:content:cdn'];

/** The validators `validate:content` ran before the split, each once. */
const VALIDATORS = [
    'scripts/validate-dungeon-registry.ts',
    'scripts/audit-item-assets.ts',
    'scripts/validate-story-keys.ts',
    'scripts/i18n-state.ts --check',
    'scripts/generate-market-items.ts --check',
    'scripts/generate-evolution-edges.ts --check',
    'scripts/validate-boot-assets.ts',
    'scripts/audit-asset-refs.ts',
    'scripts/build-cafe-art.ts --check',
    'scripts/emit-owned-art-list.ts --check',
];
/** The ones that request assets.tahatime.com. */
const CDN_SCRIPTS = ['scripts/audit-item-assets.ts', 'scripts/validate-boot-assets.ts', 'scripts/audit-asset-refs.ts'];

/** Turbo's env wildcard match. */
const passes = (patterns, name) =>
    patterns.some(pattern => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(name));

for (const [script, { tasks, passArgs, flags }] of Object.entries(WRAPPERS)) {
    test(`${script} is turbo over ${tasks.join(' and ')}`, () => {
        assert.equal(scripts[script], `node scripts/turbo-run.mjs ${tasks.join(' ')}${flags ? ` ${flags}` : ''}${passArgs ? ' --' : ''}`);
        for (const task of tasks) {
            assert.ok(turbo.tasks[`//#${task}`], `turbo.json has //#${task}`);
            assert.equal(typeof scripts[task], 'string', `package.json has ${task}`);
            // A task that started turbo again would recurse (or wait on itself).
            assert.doesNotMatch(scripts[task], /turbo-run\.mjs|(?:^|[\s;&|])turbo\s/, `${task} runs its command, not turbo`);
        }
    });
}

test('every root task in turbo.json is one of the wrapped tasks', () => {
    const roots = Object.keys(turbo.tasks).filter(key => key.startsWith('//#')).map(key => key.slice(3)).sort();
    assert.deepEqual(roots, [...CACHED, ...UNCACHED].sort());
});

test('the cached tasks share one input list and write nothing', () => {
    const [first, ...rest] = CACHED.map(task => turbo.tasks[`//#${task}`]);
    for (const [i, definition] of rest.entries()) {
        assert.deepEqual(definition.inputs, first.inputs, `${CACHED[i + 1]} inputs`);
    }
    for (const task of CACHED) {
        assert.notEqual(turbo.tasks[`//#${task}`].cache, false, task);
        assert.deepEqual(turbo.tasks[`//#${task}`].outputs, [], task);
    }
    for (const task of UNCACHED) assert.equal(turbo.tasks[`//#${task}`].cache, false, task);
});

test('test:full is the whole run: the script specs, then ng test --watch=false', () => {
    assert.ok(chainedScripts(scripts['test:full']).includes('test:turbo-tasks'));
    assert.match(scripts['test:full'], /&& NODE_OPTIONS="[^"]*" node scripts\/ng-test\.mjs --watch=false$/);
    // UPDATE_GOLDENS rewrites goldens: a run with it is never a replay.
    assert.deepEqual(turbo.tasks['//#test:full'].env, ['UPDATE_GOLDENS']);
});

test('validate:content runs every validator once, and only the uncached half requests the CDN', () => {
    const steps = script => scripts[script].split(' && ').map(step => step.replace(/^.*?(scripts\/\S+\.ts(?: --\S+)?)$/, '$1'));
    const offline = steps('validate:content:offline');
    const cdn = steps('validate:content:cdn');
    assert.ok(offline.includes('scripts/validate-dungeon-registry.ts --offline'));
    assert.ok(cdn.includes('scripts/validate-dungeon-registry.ts --cdn-only'));
    for (const script of CDN_SCRIPTS) {
        assert.ok(cdn.includes(script), `${script} is in the CDN half`);
        assert.ok(!offline.includes(script), `${script} is not in the cached half`);
    }
    const both = [...offline, ...cdn].map(step => step.replace(/ --(?:offline|cdn-only)$/, ''));
    assert.deepEqual([...new Set(both)].sort(), [...VALIDATORS].sort());
    assert.equal(both.length, VALIDATORS.length + 1, 'only the registry runs in both halves');
});

test("the callers' settings pass through turbo's strict env mode", () => {
    const patterns = turbo.globalPassThroughEnv;
    assert.equal(turbo.envMode ?? 'strict', 'strict');
    for (const name of [
        'NODE_OPTIONS', 'CI', 'VITEST_MAX_WORKERS', 'VITEST_IGNORE_MEMORY_LIMIT', 'VITEST_PROFILE', 'VITEST_RECYCLE_HEAP_MB',
        'FLEET_AGENT_JOB', 'FLEET_E2E_STATE_DIR', 'FLEET_E2E_SUPERVISED', 'PNPM_CONFIG_STORE_DIR', 'PNPM_CONFIG_VIRTUAL_STORE_DIR',
        'ASSET_BASE_URL', 'SKIP_CDN',
    ]) {
        assert.ok(passes(patterns, name), name);
    }
});

test('the nested libraries build through turbo, dependencies first, into their dist', () => {
    assert.deepEqual(turbo.tasks.build.dependsOn, ['^build']);
    assert.deepEqual(turbo.tasks.build.outputs, ['dist/**']);
    for (const name of ['ngx-utils', 'ngx-auth', 'ngx-ui']) {
        const ngPackage = JSON.parse(read(`libs/kit/${name}/ng-package.json`));
        assert.deepEqual(turbo.tasks[`@singularity/${name}#build`].outputs, [`${ngPackage.dest}/**`], name);
    }
    // The app's own build is the deploy's (`pnpm run build`), never a library build here.
    const dry = dryRun(['build']);
    assert.ok(dry.tasks.every(task => task.package !== '//'), dry.tasks.map(task => task.taskId).join(', '));
});

test('a Corepack-only environment gets a pnpm shim that starts the running package manager', () => {
    assert.equal(pnpmShim({ hasOnPath: () => true }), null);
    assert.equal(
        pnpmShim({ env: { npm_execpath: '/opt/pnpm/bin/pnpm.cjs' }, execPath: '/usr/bin/node', hasOnPath: () => false }),
        `#!/bin/sh\nexec '/usr/bin/node' '/opt/pnpm/bin/pnpm.cjs' "$@"\n`,
    );
    assert.equal(pnpmShim({ env: {}, hasOnPath: () => false }), `#!/bin/sh\nexec 'corepack' 'pnpm' "$@"\n`);
    assert.equal(
        pnpmShim({ env: { npm_execpath: "/it's/pnpm" }, hasOnPath: () => false }),
        `#!/bin/sh\nexec '/it'\\''s/pnpm' "$@"\n`,
    );
});

test('a stop signal to the wrapper reaches turbo, so no suite outlives a watchdog', () => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.ok(FORWARDED_SIGNALS.includes(signal), signal);
});

/** `turbo run <tasks> --dry=json`, parsed. */
function dryRun(tasks) {
    const result = spawnSync(process.execPath, [turboEntry(), 'run', ...tasks, '--dry=json'], {
        cwd: APP,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' },
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
}

/** The docs Markdown files a spec reads, which turbo.json names one by one. */
const DOC_LITERALS = turbo.tasks['//#test:full'].inputs.filter(glob => /^docs\/[^*!]*\.md$/.test(glob));

test('turbo sees the app once, as the root, so its hash is the same run after run', () => {
    const runs = [1, 2, 3, 4].map(() => dryRun(['typecheck:tsc']));
    assert.ok(runs[0].packages.includes('//'));
    // Listed again as a package, the root's lockfile hash came from either entry at random.
    assert.ok(!runs[0].packages.includes('@singularity/pmd-online'), runs[0].packages.join(', '));
    assert.deepEqual(new Set(runs.map(run => run.tasks[0].hash)).size, 1);
});

test('the cached tasks hash the sources, the nested libraries, angular.json and the lockfile, and no docs prose', t => {
    const dry = dryRun(CACHED);
    assert.equal(dry.tasks.length, CACHED.length);
    for (const task of dry.tasks) {
        const inputs = Object.keys(task.inputs);
        for (const file of [
            'src/app/app.config.ts',
            'libs/kit/ngx-ui/src/index.ts',
            'libs/pmd-shared/pmd-contracts/src/index.ts',
            'angular.json',
            'pnpm-lock.yaml',
            'tsconfig.spec.json',
            'e2e/playwright.config.ts',
            'scripts/ng-test.mjs',
        ]) {
            assert.ok(inputs.includes(file), `${task.taskId} hashes ${file}`);
        }
        for (const file of inputs) {
            assert.doesNotMatch(file, /(?:^|\/)node_modules\/|^dist\/|^\.angular\/|^\.turbo\//, `${task.taskId}: ${file}`);
            if (file.startsWith('docs/') && file.endsWith('.md')) {
                assert.ok(file.startsWith('docs/patch-notes/') || DOC_LITERALS.includes(file), `${task.taskId} hashes docs prose ${file}`);
            }
        }
        for (const prose of ['docs/README.md', 'docs/debug-tools.md', 'docs/design/README.md', 'CLAUDE.md', 'README.md']) {
            assert.ok(!inputs.includes(prose), `${task.taskId} does not hash ${prose}`);
        }
    }
    t.diagnostic(`${dry.tasks[0].taskId}: ${Object.keys(dry.tasks[0].inputs).length} inputs`);
});

/** Every file under `path` (a file or a folder), relative to the app. */
function filesUnder(path) {
    const absolute = join(APP, path);
    if (!existsSync(absolute)) return [];
    if (!statSync(absolute).isDirectory()) return [path];
    return readdirSync(absolute, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(APP, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

const SPEC = /\.(?:spec|test)\.[cm]?[jt]s$/;

/** The script specs test:full's chain runs (each chained script's spec arguments, globs expanded). */
function chainedScriptSpecs() {
    const out = new Set();
    for (const name of chainedScripts(scripts['test:full'])) {
        for (const word of scripts[name].split(/\s+/).map(token => token.replace(/^['"]|['"]$/g, ''))) {
            if (!/^(?:scripts|eslint-rules|config)\//.test(word) || !(SPEC.test(word) || word.includes('*'))) continue;
            for (const file of globSync(word, { cwd: APP })) out.add(file.split(sep).join('/'));
        }
    }
    return [...out];
}

/**
 * The files whose code may name a docs path the unit run reads: every spec
 * under src/, src/testing's helpers, the script specs test:full runs, and each
 * module those script specs import (the patch-notes page reads
 * docs/patch-notes/ for its spec).
 */
function readers() {
    const out = new Set();
    const walk = dir => {
        for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
            const path = `${dir}/${entry.name}`;
            if (entry.isDirectory()) {
                if (entry.name !== 'node_modules') walk(path);
            } else if (SPEC.test(entry.name) || (path.startsWith('src/testing/') && /\.[cm]?[jt]s$/.test(entry.name))) {
                out.add(path);
            }
        }
    };
    walk('src');
    for (const spec of chainedScriptSpecs()) {
        out.add(spec);
        for (const [, specifier] of read(spec).matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
            const target = relative(APP, resolve(dirname(join(APP, spec)), specifier)).split(sep).join('/');
            if (existsSync(join(APP, target))) out.add(target);
        }
    }
    return [...out];
}

/** Files that name docs paths as fixtures or as paths never to read, not as reads. */
const NOT_READS = new Set([
    'src/testing/zone-pixels/no-art-reads.spec.ts',
    'scripts/american-spelling/check.test.mjs',
    'scripts/turbo-tasks.test.mjs',
]);

test('every docs file a spec, a test helper or a specced script names is a test:full input', () => {
    const inputs = new Set(Object.keys(dryRun(['test:full']).tasks[0].inputs));
    // The deny-list spec names art folders that must NOT be read.
    const missing = [];
    for (const file of readers()) {
        if (NOT_READS.has(file)) continue;
        const code = read(file)
            .split('\n')
            .filter(line => !/^\s*(?:\*|\/\/|\/\*)/.test(line))
            .join('\n');
        const named = new Set();
        // A relative import or URL that lands in docs/.
        for (const [, spec] of code.matchAll(/['"`]((?:\.\.\/)+docs\/[^'"`$]*)['"`]/g)) {
            named.add(relative(APP, resolve(dirname(join(APP, file)), spec)).split(sep).join('/'));
        }
        // A path from the app root.
        for (const [, spec] of code.matchAll(/['"`](docs\/[^'"`$]*)['"`]/g)) named.add(spec);
        for (const path of named) {
            const trimmed = path.replace(/\/+$/, '');
            if (!trimmed.startsWith('docs/')) continue;
            const folder = existsSync(join(APP, trimmed)) && statSync(join(APP, trimmed)).isDirectory();
            for (const doc of filesUnder(trimmed)) {
                // A folder's data, not the README beside it; a file named outright, whatever it is.
                if (folder && doc.endsWith('.md')) continue;
                if (!inputs.has(doc)) missing.push(`${doc} (named in ${file})`);
            }
        }
    }
    assert.deepEqual(missing, [], 'add these to the cached tasks\' inputs in turbo.json');
});
