// The e2e build (`pnpm run e2e:build`), run as its own step, never inside
// Playwright's webServer.
//
// Until 2026-11-03 the webServer was `ng build && http-server`. When #1241
// floated the Angular build toolchain to esbuild 0.28, `ng build` finished
// its work, printed "Output location", and then never exited: a ref'd
// `esbuild --service` child outlived it (#3563, held at 21.2.13 since
// #1324). http-server never started, and the nightly died on "Timed out
// waiting 300000ms from config.webServer" with no word about the build.
//
// So the build runs here, before Playwright, under a watchdog: once ng build
// has printed its output location (or that the bundle failed), it gets
// EXIT_GRACE_MS to exit. If it has not, its whole process group is killed and
// the build is judged by what it printed: "Application bundle generation
// complete." and an index.html on disk pass, anything else fails. A build
// that exits by itself keeps its own exit code. And `--check-built` is
// e2e:serve's first half: no build on disk is an error at once, not a
// webServer timeout five minutes later.
//
// Usage (from apps/pmd-online/):
//   node scripts/e2e-build.mjs                 # ng build --configuration e2e
//   node scripts/e2e-build.mjs --check-built   # is there a build to serve?
//   node scripts/e2e-build.mjs --community     # ng build --configuration community-e2e
//                                              # (e2e/tests/community-build.spec.ts)
// Tests: node --test scripts/e2e-build.test.mjs

import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

/** What `e2e:serve` serves; angular.json's `e2e` configuration writes it. */
export const E2E_DIST = fileURLToPath(new URL('../../../dist/apps/pmd-online-e2e/browser/', import.meta.url));

/**
 * How long ng build may run after printing its output location. Writing the
 * files follows that line (`emitFilesToDisk` in @angular/build's application
 * builder): ~7 MB, well under a second on any box. A minute is that with a
 * very slow disk's worth of margin, and still five minutes sooner than the
 * webServer timeout that used to find the hang.
 */
export const EXIT_GRACE_MS = 60_000;

/** From SIGTERM to SIGKILL for a group that ignores the first. */
export const KILL_GRACE_MS = 5_000;

/**
 * The community build with the test hooks (`environment.community-e2e.ts`),
 * which `e2e/tests/community-build.spec.ts` serves on a port of its own.
 */
export const COMMUNITY_E2E_DIST = fileURLToPath(
    new URL('../../../dist/apps/pmd-online-community-e2e/browser/', import.meta.url),
);

const BUILD = { command: 'ng', args: ['build', '--configuration', 'e2e'] };

/** `--community`'s build: the same watchdog, the other configuration. */
export const COMMUNITY_BUILD_ARGS = Object.freeze(['build', '--configuration', 'community-e2e']);

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * What one line of ng build's output says about the build, or null.
 * The strings are @angular/build's (src/builders/application/index.js).
 */
export function readLine(line) {
    const text = line.replace(ANSI, '').trim();
    if (/^Output location: /.test(text)) return 'output';
    if (/Application bundle generation complete\./.test(text)) return 'complete';
    if (/Application bundle generation failed\./.test(text)) return 'failed';
    return null;
}

/**
 * Run a build and see it out. Resolves to
 * `{ code, killed, aborted, result, sawOutput }`: `code` is the exit code the
 * caller should take, `killed` that the watchdog ended it, `result` the last
 * of 'complete' / 'failed' it printed.
 */
export function superviseBuild({
    command = BUILD.command,
    args = BUILD.args,
    env = process.env,
    graceMs = EXIT_GRACE_MS,
    killGraceMs = KILL_GRACE_MS,
    out = process.stdout,
    err = process.stderr,
    signal,
    log = message => err.write(`[e2e:build] ${message}\n`),
} = {}) {
    return new Promise((resolve, reject) => {
        // Its own process group, so a kill reaches the esbuild service it spawned.
        const child = spawn(command, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let result = null;
        let sawOutput = false;
        let killed = false;
        let aborted = false;
        let exitTimer;
        let forceTimer;

        const killGroup = sig => {
            try {
                process.kill(-child.pid, sig);
            } catch (error) {
                if (error.code !== 'ESRCH') throw error;
            }
        };
        const stop = () => {
            killGroup('SIGTERM');
            forceTimer = setTimeout(() => killGroup('SIGKILL'), killGraceMs);
        };
        const arm = () => {
            exitTimer ??= setTimeout(() => {
                killed = true;
                log(
                    `ng build printed ${sawOutput ? 'its output location' : 'its result'} but had not exited ` +
                        `${graceMs / 1000} s later (an esbuild service child holding it open, #3563). ` +
                        `Killed it; judging the build by what it printed: ${result ?? 'no result line'}.`,
                );
                stop();
            }, graceMs);
        };
        const onAbort = () => {
            aborted = true;
            stop();
        };
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });

        const scan = (stream, sink) => {
            let partial = '';
            stream.on('data', chunk => {
                sink.write(chunk);
                const lines = (partial + chunk.toString('utf8')).split('\n');
                partial = lines.pop();
                for (const line of lines) {
                    const said = readLine(line);
                    if (said === 'output') sawOutput = true;
                    else if (said) result = said;
                    if (said === 'output' || said === 'failed') arm();
                }
            });
        };
        scan(child.stdout, out);
        scan(child.stderr, err);

        child.on('error', reject);
        child.on('exit', (code, sig) => {
            clearTimeout(exitTimer);
            signal?.removeEventListener('abort', onAbort);
            let exitCode;
            if (aborted) exitCode = 1;
            else if (killed) exitCode = result === 'complete' && sawOutput ? 0 : 1;
            else exitCode = code ?? (sig ? 1 : 0);
            // A pipe still held by a straggler must not keep the promise open.
            let finished = false;
            const finish = () => {
                if (finished) return;
                finished = true;
                clearTimeout(forceTimer);
                // Whatever of a stopped group ignored SIGTERM goes now.
                if (killed || aborted) killGroup('SIGKILL');
                child.stdout.destroy();
                child.stderr.destroy();
                resolve({ code: exitCode, killed, aborted, result, sawOutput });
            };
            const late = setTimeout(finish, 1_000);
            child.on('close', () => {
                clearTimeout(late);
                finish();
            });
        });
    });
}

/** The served build's index.html, or null when there is none. */
export function builtIndex(dist = E2E_DIST) {
    const index = join(dist, 'index.html');
    return existsSync(index) ? index : null;
}

/** `--check-built`: exit code, after saying which build will be served. */
export function checkBuilt({
    dist = E2E_DIST,
    build = 'pnpm run e2e:build',
    now = Date.now(),
    out = process.stdout,
    err = process.stderr,
} = {}) {
    const index = builtIndex(dist);
    if (!index) {
        err.write(
            `[e2e:serve] No e2e build at ${dist}. The webServer only serves; ` +
                `build first, from apps/pmd-online/: ${build}\n`,
        );
        return 1;
    }
    const built = statSync(index).mtime;
    const minutes = Math.max(0, Math.round((now - built.getTime()) / 60_000));
    out.write(`[e2e:serve] Serving the e2e build at ${dist}, built ${built.toISOString()} (${minutes} min ago).\n`);
    return 0;
}

async function main(argv) {
    if (argv.includes('--check-built')) return checkBuilt();

    const community = argv.includes('--community');
    const dist = community ? COMMUNITY_E2E_DIST : E2E_DIST;
    const controller = new AbortController();
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => controller.abort());
    const { code, killed } = await superviseBuild({
        signal: controller.signal,
        ...(community ? { args: [...COMMUNITY_BUILD_ARGS] } : {}),
    });
    if (code === 0 && !builtIndex(dist)) {
        process.stderr.write(`[e2e:build] ng build ${killed ? 'was judged' : 'exited'} successful, but ${dist} has no index.html.\n`);
        return 1;
    }
    return code;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = await main(process.argv.slice(2));
}
