/**
 * How a script starts this package's own scripts without a bare `pnpm`
 * (singularity #1851).
 *
 * A clone set up the way the README says, with only Corepack, has no `pnpm`
 * on PATH: it is `corepack pnpm`. A chain like `pnpm run a && pnpm run b`
 * then failed at once with `sh: 1: pnpm: not found`. So nothing here names
 * `pnpm` as a command. It asks, in order:
 *
 *   1. `npm_execpath`: the package manager that is running us, set by pnpm
 *      (through Corepack or not) and npm for every script they start. A
 *      JavaScript entry (`pnpm.mjs`, `pnpm.cjs`, `npm-cli.js`) runs under this
 *      same Node; anything else (pnpm's standalone binary) runs as itself.
 *   2. `pnpm` on PATH: a global install, for a script started with plain
 *      `node scripts/...`.
 *   3. `corepack pnpm`: Node 22 ships Corepack, and `packageManager` in
 *      package.json pins the version it brings.
 */
import { accessSync, constants } from 'node:fs';
import { delimiter, extname, join } from 'node:path';

const JS_ENTRY = new Set(['.js', '.cjs', '.mjs']);

/** Whether an executable `name` is in one of `PATH`'s folders. */
export function onPath(name, env = process.env) {
    for (const dir of (env.PATH ?? '').split(delimiter)) {
        if (!dir) continue;
        try {
            accessSync(join(dir, name), constants.X_OK);
            return true;
        } catch {
            // Not in this folder.
        }
    }
    return false;
}

/**
 * The command and arguments that run `pnpm <args>`.
 *
 * @param {readonly string[]} args e.g. `['run', 'test']`
 * @param {{ env?: NodeJS.ProcessEnv, execPath?: string, hasOnPath?: (name: string) => boolean }} [options]
 * @returns {{ command: string, args: string[] }}
 */
export function packageManagerCommand(args, options = {}) {
    const env = options.env ?? process.env;
    const execPath = options.execPath ?? process.execPath;
    const hasOnPath = options.hasOnPath ?? (name => onPath(name, env));
    const entry = env.npm_execpath;
    if (entry) {
        return JS_ENTRY.has(extname(entry).toLowerCase())
            ? { command: execPath, args: [entry, ...args] }
            : { command: entry, args: [...args] };
    }
    if (hasOnPath('pnpm')) return { command: 'pnpm', args: [...args] };
    return { command: 'corepack', args: ['pnpm', ...args] };
}

/** `packageManagerCommand(['run', script])`, for a package script by name. */
export function runScriptCommand(script, options) {
    return packageManagerCommand(['run', script], options);
}
