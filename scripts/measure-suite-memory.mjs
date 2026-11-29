#!/usr/bin/env node
// What the unit suite costs in memory: the figures behind `SUITE_MEMORY` in
// vitest.config.ts, measured as PSS rather than RSS.
//
//   node scripts/measure-suite-memory.mjs 1 2 3        # one full `pnpm run test` per worker count
//   node scripts/measure-suite-memory.mjs --json 3     # the same, one JSON line per run
//
// Each run sets `VITEST_MAX_WORKERS=<n>` and samples, once a second, every
// process under the run: `Pss` + `SwapPss` from `/proc/<pid>/smaps_rollup`.
// PSS charges a page shared by k processes 1/k to each, so the tree's sum is
// what the run really holds; summed RSS counts every shared page (node's own
// text, the forks' copy-on-write heap) once per process and overstates the
// tree by a GiB or more at 3 workers. SwapPss is added back because a cgroup
// with swap (the development container has `memory.swap.max` 8 GiB) pages the
// run out instead of killing it, and swapped memory is still the run's.
//
// A process whose command line runs vitest's `workers/forks.js` is a worker;
// everything else (pnpm, `ng test`, its esbuild service, vitest's own main,
// which lives inside `ng test`) is main. Per run it prints the peak of the
// whole tree (and how it split at that moment), main's peak during the build
// (no worker alive yet), main's peak while workers run, and the heaviest
// single worker's. Those peaks are not simultaneous, so `main + n × worker`
// from them bounds the tree's peak from above, which is the shape
// `SUITE_MEMORY` wants: a budget no run at any count goes over. Linux only
// (it needs `/proc`).
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { argv, env, exit } from 'node:process';
import { fileURLToPath } from 'node:url';

import { runScriptCommand } from './lib/package-manager.mjs';

/** `pnpm run test`, without needing `pnpm` on PATH (lib/package-manager.mjs). */
const testRun = runScriptCommand('test');

const WORKER = /vitest\/dist\/workers\/forks\.js/;

/** `Pss` + `SwapPss` in bytes from a `smaps_rollup`, or null when the text has neither. */
export function parseRollup(text) {
    const kb = name => Number(new RegExp(`^${name}:\\s*(\\d+) kB`, 'm').exec(text)?.[1] ?? NaN);
    const pss = kb('Pss');
    if (!Number.isFinite(pss)) return null;
    const swap = kb('SwapPss');
    return (pss + (Number.isFinite(swap) ? swap : 0)) * 1024;
}

/**
 * One sample of the tree under `root`: `{ totalBytes, mainBytes, workerBytes[] }`
 * from a `pid → { ppid, cmdline, bytes }` map.
 */
export function sampleTree(processes, root) {
    const children = new Map();
    for (const [id, { ppid }] of processes) {
        if (!children.has(ppid)) children.set(ppid, []);
        children.get(ppid).push(id);
    }
    const sample = { totalBytes: 0, mainBytes: 0, workerBytes: [] };
    const seen = new Set();
    for (const queue = [root]; queue.length; ) {
        const id = queue.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        const proc = processes.get(id);
        if (proc) {
            sample.totalBytes += proc.bytes;
            if (WORKER.test(proc.cmdline)) sample.workerBytes.push(proc.bytes);
            else sample.mainBytes += proc.bytes;
        }
        queue.push(...(children.get(id) ?? []));
    }
    return sample;
}

/**
 * Folds samples into the run's peaks: the whole tree's, main's while no
 * worker is alive (the build, before vitest forks), main's while workers run,
 * the heaviest single worker's, and the split at the tree's peak.
 */
export function peaks(samples) {
    const result = {
        totalBytes: 0,
        buildBytes: 0,
        mainBytes: 0,
        workerBytes: 0,
        workersSeen: 0,
        atPeak: { mainBytes: 0, workerBytes: [] },
    };
    for (const s of samples) {
        if (s.totalBytes > result.totalBytes) {
            result.totalBytes = s.totalBytes;
            result.atPeak = { mainBytes: s.mainBytes, workerBytes: s.workerBytes };
        }
        if (s.workerBytes.length) result.mainBytes = Math.max(result.mainBytes, s.mainBytes);
        else result.buildBytes = Math.max(result.buildBytes, s.mainBytes);
        result.workerBytes = Math.max(result.workerBytes, ...s.workerBytes, 0);
        result.workersSeen = Math.max(result.workersSeen, s.workerBytes.length);
    }
    return result;
}

export function readProcesses() {
    const processes = new Map();
    for (const name of readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        try {
            const status = readFileSync(`/proc/${name}/status`, 'utf8');
            const bytes = parseRollup(readFileSync(`/proc/${name}/smaps_rollup`, 'utf8'));
            if (bytes === null) continue;
            const ppid = Number(/^PPid:\s*(\d+)/m.exec(status)?.[1]);
            const cmdline = readFileSync(`/proc/${name}/cmdline`, 'utf8').replaceAll('\0', ' ');
            processes.set(Number(name), { ppid, cmdline, bytes });
        } catch {
            // Gone between readdir and read, or not ours to read.
        }
    }
    return processes;
}

function measure(workers) {
    return new Promise(resolve => {
        const started = Date.now();
        const child = spawn(testRun.command, testRun.args, {
            env: { ...env, VITEST_MAX_WORKERS: String(workers) },
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let sizing = '';
        child.stderr.on('data', chunk => {
            sizing ||= /\[vitest\.config\][^\n]*/.exec(String(chunk))?.[0] ?? '';
        });
        const samples = [];
        const timer = setInterval(() => samples.push(sampleTree(readProcesses(), child.pid)), 1000);
        child.on('exit', code => {
            clearInterval(timer);
            resolve({ workers, exitCode: code, seconds: Math.round((Date.now() - started) / 1000), sizing, ...peaks(samples) });
        });
    });
}

if (argv[1] === fileURLToPath(import.meta.url)) {
    const args = argv.slice(2);
    const json = args.includes('--json');
    const counts = args.filter(a => a !== '--json').map(Number);
    if (!counts.length || counts.some(n => !Number.isInteger(n) || n < 1)) {
        console.error('usage: measure-suite-memory.mjs [--json] <workers>...');
        exit(2);
    }
    const gib = bytes => (bytes / 1024 ** 3).toFixed(2);
    for (const n of counts) {
        const run = await measure(n);
        if (json) console.log(JSON.stringify(run));
        else
            console.log(
                `${n} worker(s): exit ${run.exitCode} in ${run.seconds}s; peak PSS: tree ${gib(run.totalBytes)} GiB ` +
                    `(main ${gib(run.atPeak.mainBytes)} + workers ${run.atPeak.workerBytes.map(gib).join(' + ') || 'none'}), ` +
                    `build ${gib(run.buildBytes)}, main while testing ${gib(run.mainBytes)}, ` +
                    `heaviest worker ${gib(run.workerBytes)} GiB (${run.workersSeen} seen)`,
            );
    }
}
