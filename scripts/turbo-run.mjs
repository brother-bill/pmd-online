#!/usr/bin/env node
/**
 * `turbo run <args>` for this package's scripts: today only `test:folders`,
 * the per-folder unit test tasks (test-folders/README.md). No gate script
 * goes through turbo (#2422).
 *
 * Turbo starts every task as `pnpm run <task>`, and it finds `pnpm` on PATH
 * only. A clone set up the way the README says, with only Corepack, has none
 * there: it is `corepack pnpm`, and turbo stopped at once with "Unable to find
 * package manager binary" (singularity #1851 is the same failure for a bare
 * `pnpm` in a chain). So when PATH has no `pnpm`, this puts a one-line `pnpm`
 * in a temporary folder at the front of PATH for turbo's run, which starts
 * whatever lib/package-manager.mjs picks: the package manager running us
 * (`npm_execpath`), else `corepack pnpm`. With a `pnpm` on PATH it adds
 * nothing.
 *
 * Turbo itself is this package's own devDependency, run under this Node,
 * with its telemetry and update notifier off unless the caller set them, as
 * every turbo run in singularity has them.
 * The exit status is turbo's. SIGINT, SIGTERM and SIGHUP sent to this process
 * are passed on to turbo, which stops its tasks: a watchdog that signals only
 * the process it started (`unit-run-watchdog.mjs` in singularity's bump gate)
 * must not leave a unit suite running behind it.
 *
 * Tests: node --test scripts/test-folders/turbo.test.mjs
 */
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { onPath, packageManagerCommand } from './lib/package-manager.mjs';

/** A word quoted for a POSIX shell. */
const quote = word => `'${String(word).replace(/'/g, `'\\''`)}'`;

/**
 * The `pnpm` shim's text for an environment with no `pnpm` on PATH, or null
 * when there is one (nothing to add).
 *
 * @param {{ env?: NodeJS.ProcessEnv, execPath?: string, hasOnPath?: (name: string) => boolean }} [options]
 * @returns {string | null}
 */
export function pnpmShim(options = {}) {
    const env = options.env ?? process.env;
    const hasOnPath = options.hasOnPath ?? (name => onPath(name, env));
    if (hasOnPath('pnpm')) return null;
    const { command, args } = packageManagerCommand([], { ...options, env, hasOnPath });
    return `#!/bin/sh\nexec ${[command, ...args].map(quote).join(' ')} "$@"\n`;
}

/** The turbo entry this package installs. */
export function turboEntry() {
    return createRequire(import.meta.url).resolve('turbo/bin/turbo');
}

/**
 * The environment turbo runs in: telemetry and the update notifier off,
 * unless the caller chose otherwise.
 *
 * @param {NodeJS.ProcessEnv} env
 */
export function turboEnv(env) {
    return { TURBO_TELEMETRY_DISABLED: '1', TURBO_NO_UPDATE_NOTIFIER: '1', ...env };
}

/** The signals passed on to turbo. */
export const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Run `turbo run <args>`; resolves to its exit status.
 *
 * @param {readonly string[]} args
 */
export async function turboRun(args, env = process.env) {
    const shim = pnpmShim({ env });
    let dir = null;
    let childEnv = turboEnv(env);
    if (shim) {
        dir = mkdtempSync(join(tmpdir(), 'pmd-turbo-pnpm-'));
        const file = join(dir, 'pnpm');
        writeFileSync(file, shim);
        chmodSync(file, 0o755);
        childEnv = { ...childEnv, PATH: [dir, env.PATH].filter(Boolean).join(delimiter) };
    }
    const child = spawn(process.execPath, [turboEntry(), 'run', ...args], { stdio: 'inherit', env: childEnv });
    const forward = signal => child.kill(signal);
    for (const signal of FORWARDED_SIGNALS) process.on(signal, forward);
    try {
        return await new Promise(done => {
            child.on('error', error => {
                console.error(`[turbo-run] could not start turbo (${error.message})`);
                done(1);
            });
            child.on('exit', (code, signal) => {
                if (signal) console.error(`[turbo-run] turbo ended on ${signal}`);
                done(signal ? 1 : (code ?? 1));
            });
        });
    } finally {
        for (const signal of FORWARDED_SIGNALS) process.off(signal, forward);
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    if (args.length === 0) {
        console.error('usage: node scripts/turbo-run.mjs <task> [<task> ...] [turbo flags] [-- <task args>]');
        process.exit(2);
    }
    process.exitCode = await turboRun(args);
}
