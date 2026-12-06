/**
 * `package-manager.mjs` and `run-scripts.mjs`: a Corepack-only clone runs
 * every package script, and nothing calls a bare `pnpm` (singularity #1851).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import { chainedScripts, runScripts } from '../run-scripts.mjs';
import { onPath, packageManagerCommand, runScriptCommand } from './package-manager.mjs';

const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const pkg = JSON.parse(readFileSync(join(APP_ROOT, 'package.json'), 'utf8'));
const never = () => false;

test('a JavaScript npm_execpath runs under this Node', () => {
    for (const entry of ['/c/pnpm/11.5.1/bin/pnpm.mjs', '/g/pnpm/bin/pnpm.cjs', '/n/npm/bin/npm-cli.js']) {
        assert.deepEqual(
            packageManagerCommand(['run', 'x'], { env: { npm_execpath: entry }, execPath: '/node', hasOnPath: never }),
            { command: '/node', args: [entry, 'run', 'x'] },
        );
    }
});

test('a native npm_execpath (pnpm standalone) runs as itself', () => {
    assert.deepEqual(
        runScriptCommand('x', { env: { npm_execpath: '/home/u/.local/share/pnpm/pnpm' }, hasOnPath: () => true }),
        { command: '/home/u/.local/share/pnpm/pnpm', args: ['run', 'x'] },
    );
});

test('with no npm_execpath: a global pnpm, else corepack pnpm', () => {
    assert.deepEqual(runScriptCommand('x', { env: {}, hasOnPath: name => name === 'pnpm' }), { command: 'pnpm', args: ['run', 'x'] });
    assert.deepEqual(runScriptCommand('x', { env: {}, hasOnPath: never }), { command: 'corepack', args: ['pnpm', 'run', 'x'] });
    assert.deepEqual(runScriptCommand('x', { env: { npm_execpath: '' }, hasOnPath: never }), { command: 'corepack', args: ['pnpm', 'run', 'x'] });
});

test('onPath finds an executable in PATH and nothing else', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pm-onpath-'));
    try {
        writeFileSync(join(dir, 'tool'), '#!/bin/sh\n');
        writeFileSync(join(dir, 'plain'), '');
        chmodSync(join(dir, 'tool'), 0o755);
        chmodSync(join(dir, 'plain'), 0o644);
        assert.equal(onPath('tool', { PATH: `/nonexistent:${dir}` }), true);
        assert.equal(onPath('plain', { PATH: dir }), false);
        assert.equal(onPath('tool', { PATH: '' }), false);
        assert.equal(onPath('tool', {}), false);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('runScripts runs each script in order and stops at the first failure with its code', () => {
    const calls = [];
    const logs = [];
    const codes = { a: 0, b: 3, c: 0 };
    const spawn = (command, args) => {
        calls.push(args.at(-1));
        return { status: codes[args.at(-1)], signal: null };
    };
    assert.equal(runScripts(['a', 'b', 'c'], { spawn, log: line => logs.push(line) }), 3);
    assert.deepEqual(calls, ['a', 'b']);
    assert.match(logs.join('\n'), /b failed \(exit 3\)/);
    calls.length = 0;
    assert.equal(runScripts(['a', 'c'], { spawn, log: line => logs.push(line) }), 0);
    assert.deepEqual(calls, ['a', 'c']);
});

test('runScripts fails on a signal or a command that cannot start', () => {
    const logs = [];
    const log = line => logs.push(line);
    assert.equal(runScripts(['a'], { spawn: () => ({ status: null, signal: 'SIGKILL' }), log }), 1);
    assert.equal(runScripts(['a'], { spawn: () => ({ error: new Error('ENOENT'), status: null }), log }), 1);
    assert.match(logs.join('\n'), /signal SIGKILL/);
    assert.match(logs.join('\n'), /could not start/);
});

test('run-scripts.mjs as a command, with the package manager taken from npm_execpath', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pm-run-'));
    try {
        // A stand-in package manager: records its arguments, fails on "bad".
        const fake = join(dir, 'fake-pm.mjs');
        const record = join(dir, 'calls.txt');
        writeFileSync(fake, [
            "import { appendFileSync } from 'node:fs';",
            `appendFileSync(${JSON.stringify(record)}, process.argv.slice(2).join(' ') + '\\n');`,
            "process.exit(process.argv.at(-1) === 'bad' ? 7 : 0);",
        ].join('\n'));
        const run = (...scripts) => spawnSync(process.execPath, [join(APP_ROOT, 'scripts/run-scripts.mjs'), ...scripts], {
            env: { PATH: dirname(process.execPath), npm_execpath: fake },
            encoding: 'utf8',
        });
        assert.equal(run('one', 'two').status, 0);
        assert.equal(run('three', 'bad', 'never').status, 7);
        assert.deepEqual(readFileSync(record, 'utf8').trim().split('\n'), ['run one', 'run two', 'run three', 'run bad']);
        assert.equal(run().status, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('pnpm run test (turbo over test:full) runs every chained script through run-scripts.mjs, and each exists', () => {
    const chained = chainedScripts(pkg.scripts['test:full']);
    assert.ok(chained.includes('test:package-manager'));
    for (const script of chained) assert.equal(typeof pkg.scripts[script], 'string', script);
    assert.deepEqual(chainedScripts('node scripts/run-scripts.mjs a b && node x.mjs && node scripts/run-scripts.mjs c'), ['a', 'b', 'c']);
    assert.deepEqual(chainedScripts('node x.mjs'), []);
});

test('no package script calls a bare pnpm or pnpx', () => {
    // A command word: at the start, or after a shell separator. `pnpm` in a
    // path or a quoted message is not one.
    const bare = /(?:^|[;&|(]\s*|\$\(\s*)(?:pnpm|pnpx)(?=\s|$)/;
    for (const [name, command] of Object.entries(pkg.scripts)) {
        assert.doesNotMatch(command, bare, `${name}: run it through node scripts/run-scripts.mjs (or lib/package-manager.mjs)`);
    }
    assert.match('pnpm run x', bare);
    assert.match('node a.mjs && pnpm run x', bare);
    assert.doesNotMatch('node scripts/run-scripts.mjs x', bare);
});

test('no script or e2e helper spawns a bare pnpm', () => {
    const spawnsPnpm = /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\(\s*['"`](?:pnpm|pnpx)\b/;
    const offenders = [];
    const walk = dir => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const path = join(dir, name);
            if (statSync(path).isDirectory()) walk(path);
            else if (/\.(?:[cm]?js|[cm]?ts)$/.test(name) && spawnsPnpm.test(readFileSync(path, 'utf8'))) {
                offenders.push(relative(APP_ROOT, path));
            }
        }
    };
    for (const dir of ['scripts', 'e2e', 'config']) walk(join(APP_ROOT, dir));
    const self = relative(APP_ROOT, fileURLToPath(import.meta.url));
    assert.deepEqual(offenders.filter(path => path !== self), [], 'use runScriptCommand from scripts/lib/package-manager.mjs');
});
