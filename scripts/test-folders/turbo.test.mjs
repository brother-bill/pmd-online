/**
 * The turbo wiring of the per-folder unit test tasks (README.md here):
 *
 *   - turbo.json's root tasks are the generated folder tasks and nothing else,
 *     and no script a gate runs (`test`, `lint`, `typecheck`,
 *     `validate:content`) goes through turbo: the bump gate's unit run ran out
 *     of memory under turbo's runner, which #2422 reverted;
 *   - `test:folders` checks the tasks against the import graph, then runs them
 *     through scripts/turbo-run.mjs one at a time;
 *   - turbo accepts every task, hashes each folder's own specs and nothing
 *     under node_modules, and sees the app once, as the root, so a hash is
 *     the same run after run;
 *   - a Corepack-only clone gets a `pnpm` turbo can start, and a stop signal
 *     reaches turbo.
 *
 * Tests: node --test scripts/test-folders/*.test.mjs (`test:test-folders`)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { FORWARDED_SIGNALS, pnpmShim, turboEntry, turboEnv } from '../turbo-run.mjs';

const APP = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(APP, path), 'utf8');
const { scripts } = JSON.parse(read('package.json'));
/** turbo.json is JSONC: its comments are whole lines (a key holds `//#`). */
const turbo = JSON.parse(read('turbo.json').replace(/^\s*\/\/.*$/gm, ''));
const FOLDER_TASK = /^test:folder:[a-z0-9-]+$/;
const folders = Object.keys(turbo.tasks).map(key => key.slice(3));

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

test('turbo.json holds the folder tasks and nothing else, and no gate script runs turbo', () => {
    assert.ok(folders.length > 0);
    for (const key of Object.keys(turbo.tasks)) assert.match(key, /^\/\/#test:folder:[a-z0-9-]+$/);
    for (const gate of ['test', 'lint', 'typecheck', 'validate:content', 'build']) {
        assert.doesNotMatch(scripts[gate] ?? '', /turbo/, `${gate} does not go through turbo`);
    }
});

test('test:folders checks the tasks against the import graph, then runs each through turbo, one at a time', () => {
    assert.deepEqual(Object.keys(scripts).filter(name => FOLDER_TASK.test(name)).sort(), [...folders].sort());
    assert.equal(
        scripts['test:folders'],
        `node scripts/test-folders/generate.mjs --check && node scripts/turbo-run.mjs ${folders.join(' ')} --concurrency=1 --continue`,
    );
    for (const task of folders) {
        const definition = turbo.tasks[`//#${task}`];
        assert.notEqual(definition.cache, false, task);
        assert.deepEqual(definition.outputs, [], task);
        assert.doesNotMatch(scripts[task], /turbo/, `${task} runs its command, not turbo`);
    }
});

test('turbo accepts every folder task, and each hashes its own specs and nothing installed', () => {
    const dry = dryRun(folders);
    assert.equal(dry.tasks.length, folders.length);
    for (const task of dry.tasks) {
        const include = /--include='([^']+)\/\*\*\/\*\.spec\.ts'|--test '([^']+)\/\*\*\/\*\.spec\.ts'/.exec(scripts[task.task]);
        assert.ok(include, `${task.task} runs a directory glob`);
        const dir = include[1] ?? include[2];
        assert.ok(
            Object.keys(task.inputs).some(file => file.startsWith(`${dir}/`) && file.endsWith('.spec.ts')),
            `${task.taskId} hashes the specs under ${dir}`,
        );
        for (const file of Object.keys(task.inputs)) {
            // Nothing installed, and not turbo's own log: a run must not change its next hash.
            assert.doesNotMatch(file, /(?:^|\/)node_modules\/|^\.turbo\//, `${task.taskId}: ${file}`);
        }
    }
});

test('turbo sees the app once, as the root, so a hash is the same run after run', () => {
    const runs = [1, 2, 3].map(() => dryRun([folders[0]]));
    assert.ok(runs[0].packages.includes('//'));
    // Listed again as a package, the root's lockfile hash came from either entry at random.
    assert.ok(!runs[0].packages.includes('@singularity/pmd-online'), runs[0].packages.join(', '));
    assert.equal(new Set(runs.map(run => run.tasks[0].hash)).size, 1);
});

test('a Corepack-only environment gets a pnpm shim that starts the running package manager', () => {
    assert.equal(pnpmShim({ hasOnPath: () => true }), null);
    assert.equal(
        pnpmShim({ env: { npm_execpath: '/opt/pnpm/bin/pnpm.cjs' }, execPath: '/usr/bin/node', hasOnPath: () => false }),
        `#!/bin/sh\nexec '/usr/bin/node' '/opt/pnpm/bin/pnpm.cjs' "$@"\n`,
    );
    assert.equal(pnpmShim({ env: {}, hasOnPath: () => false }), `#!/bin/sh\nexec 'corepack' 'pnpm' "$@"\n`);
});

test('a stop signal to the wrapper reaches turbo', () => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.ok(FORWARDED_SIGNALS.includes(signal), signal);
});

test('turbo runs with telemetry and the update notifier off, unless the caller set them', () => {
    const env = turboEnv({ PATH: '/bin' });
    assert.equal(env.TURBO_TELEMETRY_DISABLED, '1');
    assert.equal(env.TURBO_NO_UPDATE_NOTIFIER, '1');
    assert.equal(env.PATH, '/bin');
    assert.equal(turboEnv({ TURBO_TELEMETRY_DISABLED: '0' }).TURBO_TELEMETRY_DISABLED, '0');
});
