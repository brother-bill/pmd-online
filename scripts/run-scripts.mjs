#!/usr/bin/env node
/**
 * Runs package scripts in order and stops at the first that fails, with its
 * exit code: `node scripts/run-scripts.mjs test:a test:b` is
 * `pnpm run test:a && pnpm run test:b` with no `pnpm` on PATH needed.
 *
 * The package manager comes from `lib/package-manager.mjs` (the one running
 * us, else a global pnpm, else `corepack pnpm`), so a chain in package.json
 * works the same for a Corepack-only clone and a global install
 * (singularity #1851).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { runScriptCommand } from './lib/package-manager.mjs';

/**
 * @param {readonly string[]} scripts
 * @param {{ spawn?: typeof spawnSync, log?: (line: string) => void }} [options]
 * @returns {number} 0, or the exit code of the first script that failed
 */
export function runScripts(scripts, options = {}) {
    const spawn = options.spawn ?? spawnSync;
    const log = options.log ?? (line => console.error(line));
    for (const script of scripts) {
        const { command, args } = runScriptCommand(script);
        const result = spawn(command, args, { stdio: 'inherit' });
        if (result.error) {
            log(`[run-scripts] ${script}: could not start ${command} (${result.error.message})`);
            return 1;
        }
        if (result.status !== 0) {
            log(`[run-scripts] ${script} failed (${result.signal ? `signal ${result.signal}` : `exit ${result.status}`})`);
            return result.status || 1;
        }
    }
    return 0;
}

/**
 * The package scripts a package.json command runs through this file, in
 * order: what the specs read to prove `pnpm run test` runs them.
 *
 * @param {string} command e.g. `node scripts/run-scripts.mjs a b && node x.mjs`
 * @returns {string[]}
 */
export function chainedScripts(command) {
    return command.split('&&').flatMap(segment => {
        const words = segment.trim().split(/\s+/);
        return words[0] === 'node' && words[1] === 'scripts/run-scripts.mjs' ? words.slice(2) : [];
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const scripts = process.argv.slice(2);
    if (scripts.length === 0) {
        console.error('usage: node scripts/run-scripts.mjs <script> [<script> ...]');
        process.exit(2);
    }
    process.exit(runScripts(scripts));
}
