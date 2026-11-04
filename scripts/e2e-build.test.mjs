/**
 * The e2e build's watchdog (scripts/e2e-build.mjs), against fake builds:
 * small node programs that print what ng build prints and then exit, fail,
 * or hang the way #3563's leaked esbuild service made ng build hang.
 * Run with node --test scripts/e2e-build.test.mjs (also `test:e2e-config`).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { checkBuilt, readLine, superviseBuild } from './e2e-build.mjs';

const COMPLETE = '\u001b[32mApplication bundle generation complete.\u001b[39m [12.3 seconds]';
const FAILED = '\u001b[31mApplication bundle generation failed.\u001b[39m [4.1 seconds]';
const OUTPUT = 'Output location: /repo/dist/apps/pmd-online-e2e';

/** A writable that keeps what it was given. */
function sink() {
    let text = '';
    const stream = new Writable({
        write(chunk, _encoding, done) {
            text += chunk.toString('utf8');
            done();
        },
    });
    return { stream, text: () => text };
}

/**
 * A fake ng build. `lines` go to stdout (a [stream, text] pair picks stderr),
 * each write separate; then it exits with `exit`, or with `hang` keeps itself
 * AND a grandchild alive, as a ref'd esbuild service does.
 */
function fakeBuild({ lines = [], exit = 0, hang = false }) {
    const program = `
        const { spawn } = require('node:child_process');
        const writes = ${JSON.stringify(lines)};
        for (const w of writes) {
            const [stream, text] = Array.isArray(w) ? w : ['stdout', w];
            process[stream].write(text);
        }
        if (${hang}) {
            const service = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'ignore', 'inherit'] });
            process.stdout.write('service pid ' + service.pid + '\\n');
            setInterval(() => {}, 1000);
        } else {
            process.exitCode = ${exit};
        }
    `;
    return { command: process.execPath, args: ['-e', program] };
}

async function run(build, opts = {}) {
    const out = sink();
    const err = sink();
    const logs = [];
    const outcome = await superviseBuild({
        ...build,
        graceMs: 300,
        killGraceMs: 300,
        out: out.stream,
        err: err.stream,
        log: message => logs.push(message),
        ...opts,
    });
    return { ...outcome, out: out.text(), err: err.text(), logs };
}

function alive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/**
 * Whether `pid` is gone within `ms`. A SIGKILLed process is not gone the
 * instant the kill returns: the kernel still has to tear it down, and on a
 * loaded two-CPU runner that took long enough for one immediate check to see
 * it alive (singularity #1386, run 41925283541). Poll on the monotonic clock.
 */
async function goneWithin(pid, ms = 2000) {
    const until = performance.now() + ms;
    while (alive(pid)) {
        if (performance.now() >= until) return false;
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    return true;
}

const servicePid = text => Number(/service pid (\d+)/.exec(text)?.[1]);

test('readLine knows the three lines it judges by, coloured or not', () => {
    assert.equal(readLine(OUTPUT), 'output');
    assert.equal(readLine(COMPLETE), 'complete');
    assert.equal(readLine(FAILED), 'failed');
    assert.equal(readLine('Initial chunk files | Names | Raw size'), null);
    // Only a line that STARTS with it: a path mentioning it is not the line.
    assert.equal(readLine('warning: see Output location: docs'), null);
});

test('a build that exits by itself keeps its own exit code, and nobody is killed', async () => {
    const ok = await run(fakeBuild({ lines: [`${COMPLETE}\n`, `${OUTPUT}\n`], exit: 0 }));
    assert.deepEqual([ok.code, ok.killed, ok.result, ok.sawOutput], [0, false, 'complete', true]);
    assert.match(ok.out, /Output location/, 'the build output passes through');
    assert.deepEqual(ok.logs, []);

    const bad = await run(fakeBuild({ lines: [['stderr', 'X [ERROR] TS2322\n'], `${FAILED}\n`], exit: 1 }));
    assert.deepEqual([bad.code, bad.killed, bad.result], [1, false, 'failed']);
    assert.match(bad.err, /TS2322/);

    // Exiting 0 is the build's call even without the lines; main() then checks index.html.
    const quiet = await run(fakeBuild({ lines: [], exit: 0 }));
    assert.deepEqual([quiet.code, quiet.killed], [0, false]);
});

test('a complete build that does not exit is killed after the grace, with its service, and passes', async () => {
    // The output-location line split across writes, as a pipe may deliver it.
    const outcome = await run(fakeBuild({ lines: [`${COMPLETE}\n`, 'Output loc', 'ation: /repo/dist\n'], hang: true }));
    assert.deepEqual([outcome.code, outcome.killed, outcome.result, outcome.sawOutput], [0, true, 'complete', true]);
    assert.equal(outcome.logs.length, 1);
    assert.match(outcome.logs[0], /had not exited 0.3 s later.*complete/);
    const pid = servicePid(outcome.out);
    assert.ok(pid > 0, outcome.out);
    assert.equal(await goneWithin(pid), true, 'the grandchild (the leaked service) is gone too');
});

test('a failed build that does not exit is killed after the grace and fails', async () => {
    const outcome = await run(fakeBuild({ lines: [`${FAILED}\n`], hang: true }));
    assert.deepEqual([outcome.code, outcome.killed, outcome.result, outcome.sawOutput], [1, true, 'failed', false]);
    assert.match(outcome.logs[0], /failed/);
});

test('an output location with no "complete" line before it fails when killed', async () => {
    const outcome = await run(fakeBuild({ lines: [`${OUTPUT}\n`], hang: true }));
    assert.deepEqual([outcome.code, outcome.killed, outcome.result], [1, true, null]);
});

test('a build still working is never cut short by the watchdog; an abort stops it', async () => {
    const controller = new AbortController();
    // Monotonic: Date.now() is the wall clock, which WSL2's time sync can
    // step backwards mid-test (the test lasted 909 ms by node's own clock
    // while Date.now() said under 850).
    const started = performance.now();
    // Three graces with nothing printed, then the abort a SIGINT would send.
    setTimeout(() => controller.abort(), 900);
    const outcome = await run(fakeBuild({ lines: ['Building...\n'], hang: true }), { signal: controller.signal });
    assert.ok(performance.now() - started >= 850, "not before the abort");
    assert.deepEqual([outcome.code, outcome.killed, outcome.aborted], [1, false, true]);
    assert.deepEqual(outcome.logs, []);
    assert.equal(await goneWithin(servicePid(outcome.out)), true);
});

test('--check-built fails fast without a build and names the served one with one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-dist-'));
    try {
        const missing = { out: sink(), err: sink() };
        assert.equal(checkBuilt({ dist: join(dir, 'browser'), out: missing.out.stream, err: missing.err.stream }), 1);
        assert.match(missing.err.text(), /No e2e build at .*pnpm run e2e:build/);

        mkdirSync(join(dir, 'browser'));
        const index = join(dir, 'browser', 'index.html');
        writeFileSync(index, '<!doctype html>');
        const builtAt = new Date('2026-11-03T08:00:00Z');
        utimesSync(index, builtAt, builtAt);
        const present = { out: sink(), err: sink() };
        const now = builtAt.getTime() + 90 * 60_000;
        assert.equal(checkBuilt({ dist: join(dir, 'browser'), now, out: present.out.stream, err: present.err.stream }), 0);
        assert.match(present.out.text(), /built 2026-11-03T08:00:00\.000Z \(90 min ago\)/);
        assert.equal(present.err.text(), '');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
