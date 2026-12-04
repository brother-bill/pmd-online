#!/usr/bin/env node
// The unit suite the way the bump gate runs it, measured: ONE vitest worker,
// a 6 GiB heap, and CPU hogs beside it for a loaded runner.
//
//   node scripts/measure-unit-gate.mjs                  # 3 hogs, 1 worker, 6144 MB
//   node scripts/measure-unit-gate.mjs --hogs 2 --workers 2 --heap-mb 4096 --json
//
// One full `pnpm run test` with `VITEST_MAX_WORKERS=<workers>`,
// `NODE_OPTIONS=--max-old-space-size=<heap-mb>` (which the workers inherit,
// as they do under the gate) and `VITEST_PROFILE=<file>`, which makes
// vitest.config.ts record every file's heap and every test's duration
// (vitest-profile-reporter.ts). Meanwhile it samples the run's PSS
// once a second, as scripts/measure-suite-memory.mjs does, and counts the
// workers the recycling pool retired (its `[recycling-forks]` lines).
//
// It prints the wall time, the peak worker and tree PSS, the heap's upper
// envelope (the highest `heapUsed` any file finished at, and where in the run
// it was), how many tests ran past 2s, and the 20 slowest tests, after the
// run's own `[vitest.config]` line, its timed `[ng-test]` line (the compile's
// seconds) and its `[unit-profile]` block (the slowest files). Why it
// exists: gate run 42545035233 timed out two ~50ms tests at 5.5s, because a
// worker that keeps every module grows its heap until each full GC takes
// seconds (ticket #3768). Linux only (it needs `/proc`).
import { spawn } from 'node:child_process';
import { createWriteStream, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { argv, env, exit } from 'node:process';
import { runScriptCommand } from './lib/package-manager.mjs';
import { peaks, readProcesses, sampleTree } from './measure-suite-memory.mjs';

/** `pnpm run test`, without needing `pnpm` on PATH (lib/package-manager.mjs). */
const testRun = runScriptCommand('test');

function option(name, fallback) {
    const at = argv.indexOf(`--${name}`);
    if (at === -1) return fallback;
    const value = Number(argv[at + 1]);
    if (!Number.isInteger(value) || value < 0) {
        console.error(`--${name} takes a whole number`);
        exit(2);
    }
    return value;
}

const hogs = option('hogs', 3);
const workers = option('workers', 1);
const heapMb = option('heap-mb', 6144);
const json = argv.includes('--json');
const dir = mkdtempSync(join(tmpdir(), 'unit-gate-'));
const profile = join(dir, 'profile.json');
const logFile = join(dir, 'run.log');
const log = createWriteStream(logFile);

const hogProcesses = Array.from({ length: hogs }, () =>
    spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }),
);
const stopHogs = () => hogProcesses.forEach(hog => hog.kill('SIGKILL'));
process.on('exit', stopHogs);

const started = Date.now();
const child = spawn(testRun.command, testRun.args, {
    env: {
        ...env,
        VITEST_MAX_WORKERS: String(workers),
        NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} --max-old-space-size=${heapMb}`.trim(),
        VITEST_PROFILE: profile,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
});
let summary = '';
let recycles = 0;
let tail = '';
const scan = chunk => {
    log.write(chunk);
    const text = tail + String(chunk);
    const lines = text.split('\n');
    tail = lines.pop() ?? '';
    for (const line of lines) {
        if (line.includes('[recycling-forks]') && line.includes('retired')) recycles++;
        if (/^\s*(Test Files|Tests|Duration)\s/.test(line)) summary += `${line.trim()}\n`;
        if (/\[(vitest\.config|ng-test|unit-profile)\]/.test(line)) summary += `${line.trim()}\n`;
    }
};
child.stdout.on('data', scan);
child.stderr.on('data', scan);
const samples = [];
const timer = setInterval(() => samples.push(sampleTree(readProcesses(), child.pid)), 1000);
const exitCode = await new Promise(resolve => child.on('exit', resolve));
clearInterval(timer);
stopHogs();

const seconds = Math.round((Date.now() - started) / 1000);
const memory = peaks(samples);
let files = [];
let tests = [];
try {
    ({ files, tests } = JSON.parse(readFileSync(profile, 'utf8')));
} catch {
    // The run died before the reporter wrote: report what was sampled.
}
const heaps = files.map(f => f.heap ?? 0);
const peakHeap = Math.max(0, ...heaps);
const peakAt = heaps.indexOf(peakHeap);
const slowest = [...tests].sort((a, b) => b.duration - a.duration).slice(0, 20);
const over2s = tests.filter(t => t.duration > 2000).length;
const result = {
    workers,
    hogs,
    heapMb,
    exitCode,
    seconds,
    recycles,
    files: files.length,
    tests: tests.length,
    peakHeapBytes: peakHeap,
    peakHeapAtFile: peakAt + 1,
    workerPssBytes: memory.workerBytes,
    treePssBytes: memory.totalBytes,
    testsOver2s: over2s,
    slowest: slowest.map(t => ({ ms: Math.round(t.duration), file: basename(t.file), name: t.name })),
    profile,
    log: logFile,
};
if (json) {
    console.log(JSON.stringify(result));
} else {
    const gib = bytes => (bytes / 1024 ** 3).toFixed(2);
    console.log(summary.trimEnd());
    console.log(
        `${workers} worker(s), ${hogs} hog(s), ${heapMb} MB heap: exit ${exitCode} in ${seconds}s; ` +
            `${files.length} files, ${tests.length} tests; workers retired: ${recycles}`,
    );
    console.log(
        `peak heapUsed ${gib(peakHeap)} GiB (after file ${peakAt + 1} of ${files.length}); ` +
            `peak PSS: worker ${gib(memory.workerBytes)} GiB, tree ${gib(memory.totalBytes)} GiB`,
    );
    console.log(`tests over 2s: ${over2s}; slowest 20:`);
    for (const t of result.slowest) console.log(`  ${String(t.ms).padStart(6)} ms  ${t.file} > ${t.name}`);
    console.log(`profile: ${profile}; the run's output: ${logFile}`);
}
exit(exitCode ?? 1);
