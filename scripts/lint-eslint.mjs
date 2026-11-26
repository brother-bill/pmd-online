#!/usr/bin/env node
/**
 * `pnpm run lint`'s ESLint step: the same `eslint .`, in one process per
 * TypeScript program, one after another.
 *
 * Why: the typed rules run on typescript-eslint's project service, which
 * builds one TypeScript program per tsconfig a linted file belongs to and
 * keeps every one of them until the process exits. `eslint .` reaches three:
 * `tsconfig.editor.json` (every non-spec file under src/, 4,056 files in the
 * program), `tsconfig.spec.json` (the specs and the root vitest configs,
 * 5,901) and `e2e/tsconfig.json` (2,260, through `@pmd-app/*`). The spec
 * program is nearly a superset of the editor one, so one process held two
 * copies of the app, a third of it again, and three type checkers: a 6.6 GB
 * peak against a 6 GiB heap, which died on the bump gate on 2026-11-23.
 * Here each process builds one program, so the peak is the largest single
 * program's, not their sum.
 *
 * Which project a file gets is still tsserver's choice, file by file, exactly
 * as in one `eslint .`: the parts only decide which files share a process.
 * Together they lint exactly the files `eslint .` lints, each once (the
 * patterns below are complements of each other; `lint-eslint.test.mjs` holds
 * the partition to the tsconfigs). Every part reads the same config, the same
 * `eslint-suppressions.json` (checked per linted file, so a part never sees
 * another part's suppressions as unused) and the same content cache (ESLint
 * keeps the cache entries of files a run did not visit).
 *
 * Every part runs even when one fails, and the exit status is the worst one.
 * Arguments pass through to each part: `node scripts/lint-eslint.mjs
 * --no-cache` is the cache-free run, and `--fix`, `--prune-suppressions` and
 * `--format` work the same way. A `{part}` in an argument is replaced with
 * the part's name, so `--format json -o lint-{part}.json` writes one report
 * per part instead of each part overwriting the last.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Owned by `tsconfig.spec.json` and not by `tsconfig.editor.json`. */
export const SPEC_PATTERNS = ['src/**/*.spec.ts', 'src/**/*.test.ts', '*.ts'];

/** Owned by `e2e/tsconfig.json`. */
export const E2E_PATTERNS = ['e2e'];

/**
 * The parts, smallest program first. `app` is `eslint .` without the other
 * two, so a file no part names still gets linted (in the editor program's
 * process, which is where an unknown file costs least to be wrong about).
 */
export const PARTS = [
    { name: 'e2e', args: E2E_PATTERNS },
    { name: 'spec', args: SPEC_PATTERNS },
    {
        name: 'app',
        args: ['.', ...[...E2E_PATTERNS.map(p => `${p}/**`), ...SPEC_PATTERNS].flatMap(p => ['--ignore-pattern', p])],
    },
];

/**
 * The cache `pnpm run lint` lints with: by content, because fleet worktrees
 * and CI checkouts reset every mtime. Left out when `--no-cache` is passed
 * (ESLint refuses `--cache-strategy` without `--cache`).
 */
export const CACHE_ARGS = ['--cache', '--cache-strategy', 'content', '--cache-location', 'node_modules/.cache/eslint/'];

/** A part's patterns can match nothing in a checkout without e2e/. */
export const BASE_ARGS = ['--no-error-on-unmatched-pattern'];

/** The ESLint arguments of one part. */
export function partArgs(part, passThrough) {
    const cache = passThrough.includes('--no-cache') ? [] : CACHE_ARGS;
    return [...part.args, ...cache, ...BASE_ARGS, ...passThrough.map(arg => arg.replaceAll('{part}', part.name))];
}

/**
 * Node flags for each part (V8 flags, which NODE_OPTIONS refuses, so they
 * go on the command line).
 * - The heap allowance is the old single run's. It is headroom now: the
 *   largest part, the spec program, ends at ~3.1 GiB live.
 * - `--heap-growing-percent=10` lets the old generation grow 10% past the
 *   live heap before the next full GC, instead of V8's own factor, which let
 *   the spec part sit ~1.4 GiB above its live heap (4.73 GiB peak RSS; 4.01
 *   GiB at 20%, 3.75 GiB at 10%, measured 2026-11-23).
 * - `--max-semi-space-size=32` buys back the time the tighter growth costs
 *   (107s → 94s for the spec part): fewer per-file objects survive into the
 *   old generation only to die there.
 */
export const NODE_ARGS = ['--max-old-space-size=6144', '--heap-growing-percent=10', '--max-semi-space-size=32'];

function main(passThrough) {
    // The package's own bin (its `exports` hide the path). Keeping the
    // `node_modules/eslint/bin/eslint.js` shape also keeps typescript-estree's
    // CLI detection (inferSingleRun) seeing an ESLint CLI run.
    const eslintBin = join(dirname(createRequire(join(APP, 'package.json')).resolve('eslint/package.json')), 'bin/eslint.js');
    let status = 0;
    for (const part of PARTS) {
        const started = Date.now();
        const run = spawnSync(process.execPath, [...NODE_ARGS, eslintBin, ...partArgs(part, passThrough)], {
            cwd: APP,
            stdio: 'inherit',
        });
        const code = run.status ?? 2;
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        console.log(`[lint-eslint] ${part.name}: exit ${code} in ${seconds}s${run.signal ? ` (${run.signal})` : ''}`);
        status = Math.max(status, code);
    }
    process.exitCode = status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2));
}
