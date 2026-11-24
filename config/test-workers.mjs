import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { availableParallelism, freemem } from 'node:os';
import { env, exit, memoryUsage, pid } from 'node:process';
import console from 'node:console';

/**
 * How many CPUs a test run may actually use, and how to split them between
 * vitest's workers and turbo's packages. Every vitest config in the workspace
 * takes `maxWorkers` from `vitestWorkers()`; CI's `turbo run test` steps take
 * `--concurrency` from `scripts/test-concurrency.mjs`, which reads the same
 * numbers. Types: `test-workers.d.mts`. Tests: `test-workers.test.mjs`.
 *
 * Vitest sizes its pool from `os.availableParallelism() - 1`, and that is the
 * cores the kernel SHOWS the process, not the ones its cgroup grants. Two boxes
 * found it the hard way:
 *
 * - The fleet box shows 24 cores and grants its containers 4
 *   (`cpu.cfs_quota_us` 400000 over a 100000 period). pmd-online forked 23
 *   workers onto 4 CPUs, and a spec that takes 65ms alone took 1–5s.
 * - The self-hosted CI runner (hub-eu-1, 2026-09-27) shows 4 cores and grants
 *   2 (systemd `CPUQuota=200%`). Turbo ran every package's `test` at once,
 *   each forking 3 workers, and brobot's `app.boot.spec.ts` spent 206s
 *   importing modules and timed out its 10s `beforeAll`.
 *
 * Both are the run overloading ITSELF, so the fix is its own concurrency, not a
 * timeout. With no quota and no affinity mask every number here is exactly what
 * vitest would have picked, so only a constrained box changes.
 *
 * Memory is the other half (2026-10-04). Fleet jobs #2098 and #2102 died with
 * exit 134 (V8 out of memory) in pmd-online's full `ng test`, in a container
 * with no CPU quota: 23 workers of a suite that costs ~0.5 GiB each, on top of
 * a ~4 GiB build, do not fit in what an agent's box has left. A config that
 * passes `memory` (what its own suite measured) is also capped to the workers
 * that fit in the memory free right now — the tightest of the host's and the
 * cgroup's — plus what the run itself already holds. A config that passes
 * nothing is sized by CPU alone, as before.
 *
 * And a run that cannot fit at all is refused (2026-11-03). The memory cap
 * floors at one worker, which is right when the box is merely busy, and wrong
 * when the cgroup's LIMIT is below the suite's main process plus that one
 * worker: no worker count fits, and the run starts anyway, pages itself in and
 * out for fifteen minutes and dies as a "test failure" (pmd-online on
 * brobot-mc1's 12 GiB slice under #1241's toolchain, 2026-11-02). So when a
 * config passes `memory` and the limit cannot hold `mainBytes + workerBytes`,
 * `vitestWorkers` prints why and exits `MEMORY_LIMIT_EXIT` before vitest
 * starts a worker. The limit, not what is free: free memory is a busy box,
 * which the cap already handles, while the limit is a box that can never hold
 * the run. `VITEST_IGNORE_MEMORY_LIMIT=1` starts it anyway.
 */

/** Kept free beyond the suite's own measured cost: the agent or shell that started the run, the page cache, a second tool. */
export const MEMORY_HEADROOM_BYTES = 1024 ** 3;

/**
 * The CPUs this process may use: the visible cores (which already honour an
 * affinity mask — `taskset` — because libuv reads it), capped by the tightest
 * cgroup CPU quota, rounded down, never below one.
 */
export function cpuBudget(parallelism, quotaCpus) {
    const budget = quotaCpus === null ? parallelism : Math.min(parallelism, Math.floor(quotaCpus));
    return Math.max(1, budget);
}

/**
 * Vitest's own `parallelism - 1`, of the CPUs the budget allows; never fewer
 * than one. The CPU held back is vitest's main process, which serves every
 * module a worker imports and collects every result.
 */
export function workersFor(parallelism, quotaCpus) {
    return Math.max(1, cpuBudget(parallelism, quotaCpus) - 1);
}

/**
 * How many packages turbo may test at once: as many as fit when each runs
 * `workersFor` workers, so that packages × workers ≤ the CPU budget. Every
 * package's main process is the slack — it is busiest while workers are still
 * starting, and mostly waits once they run.
 *
 * On a 2-CPU budget that is 2 packages of 1 worker; on anything wider one
 * package's pool already covers the budget, so packages run one at a time.
 */
export function turboConcurrencyFor(parallelism, quotaCpus) {
    return Math.max(
        1,
        Math.floor(cpuBudget(parallelism, quotaCpus) / workersFor(parallelism, quotaCpus)),
    );
}

/**
 * Exit status of a run refused because the cgroup's memory limit cannot hold
 * the suite's smallest run. The bump gate's `scripts/unit-memory-fit.mjs`
 * reports the same verdict with the same status.
 */
export const MEMORY_LIMIT_EXIT = 10;

/**
 * The smallest run a suite's measured cost allows: its main process and ONE
 * worker, the floor `memoryWorkersFor` never goes below. No headroom: it is a
 * need, not a margin, so a limit that equals it is not refused.
 */
export function suiteFloorBytes({ mainBytes, workerBytes }) {
    return mainBytes + workerBytes;
}

/**
 * Why a suite cannot run at all under `limitBytes` (the tightest cgroup memory
 * limit; null when none binds), or null when it can, or when the config
 * passed no `memory` budget to judge it by.
 */
export function memoryLimitRefusal({ limitBytes, memory }) {
    if (memory === null || limitBytes === null) return null;
    const need = suiteFloorBytes(memory);
    if (limitBytes >= need) return null;
    return (
        `this suite needs ~${gib(need)} for its smallest run (its measured SUITE_MEMORY: ` +
        `${gib(memory.mainBytes)} main + ${gib(memory.workerBytes)} for one worker), ` +
        `and this cgroup's memory limit is ${gib(limitBytes)}. No worker count fits, so ` +
        `the run would swap or be OOM-killed rather than fail a test. Run it where the ` +
        `limit is at least ${gib(need)}; VITEST_IGNORE_MEMORY_LIMIT=1 starts it anyway`
    );
}

/** `1.5 GiB`: one decimal, for the printed lines. */
function gib(bytes) {
    return `${Math.round((bytes / 1024 ** 3) * 10) / 10} GiB`;
}

/**
 * How many workers fit in `availableBytes` when the run's main process (the
 * builder, its bundler, vitest's own) costs `mainBytes` and each worker
 * `workerBytes`, keeping `MEMORY_HEADROOM_BYTES` free; never fewer than one.
 */
export function memoryWorkersFor(availableBytes, { mainBytes, workerBytes }) {
    return Math.max(
        1,
        Math.floor((availableBytes - mainBytes - MEMORY_HEADROOM_BYTES) / workerBytes),
    );
}

/**
 * The memory a run may still take: the host's free memory (`os.freemem()`,
 * which is MemAvailable on Linux and counts every other job on the box), capped
 * by what the tightest cgroup has left when one limits this process.
 */
export function availableMemory(freeBytes, cgroup) {
    return cgroup === null ? freeBytes : Math.min(freeBytes, cgroup.availableBytes);
}

/**
 * The worker count and which limit set it. `override` (`VITEST_MAX_WORKERS`,
 * which vitest 4 applies on top of any config) wins outright; then `serial`;
 * otherwise the CPU count, lowered to what fits in memory when the config
 * passed a `memory` budget. A tie is reported as the CPU's.
 */
export function planWorkers({
    parallelism,
    quotaCpus,
    availableBytes,
    memory = null,
    serial = false,
    override = null,
}) {
    if (override !== null) return { workers: override, limitedBy: 'VITEST_MAX_WORKERS' };
    if (serial) return { workers: 1, limitedBy: 'serial by config' };
    const cpu = workersFor(parallelism, quotaCpus);
    if (memory === null) return { workers: cpu, limitedBy: 'cpu' };
    const fit = memoryWorkersFor(availableBytes, memory);
    return fit < cpu ? { workers: fit, limitedBy: 'memory' } : { workers: cpu, limitedBy: 'cpu' };
}

/** `VITEST_MAX_WORKERS` when it is a positive integer, else null (vitest ignores the rest too, or worse). */
export function parseWorkerOverride(text) {
    if (text === undefined || !/^\s*\d+\s*$/.test(text)) return null;
    const n = Number(text);
    return n > 0 ? n : null;
}

/** What this process sees and is granted. */
export function testCpus() {
    return { parallelism: availableParallelism(), quotaCpus: readCgroupCpuLimit() };
}

/**
 * The memory this run may use in all: what is still free, plus what the run
 * already holds. The second half matters because the config is read INSIDE
 * the run — `ng test` loads it after building the bundle, with ~3 GiB of its
 * own and its esbuild's already resident — and the suite's `mainBytes` counts
 * those, so leaving them out charged them twice (one worker on an 8 GiB box).
 * `{ availableBytes, freeBytes, freeWhere, heldBytes, cgroupLimitBytes }`, the
 * limit null when none binds; `freeWhere` says which bound the free figure is,
 * `host` (MemAvailable: other jobs, other slices) or `cgroup` (what is left
 * under its limit).
 */
export function testMemory() {
    const cgroup = readCgroupMemory();
    const hostFreeBytes = freemem();
    const freeBytes = availableMemory(hostFreeBytes, cgroup);
    const heldBytes = readTreeRss() ?? memoryUsage.rss();
    return {
        availableBytes: freeBytes + heldBytes,
        freeBytes,
        freeWhere: cgroup !== null && cgroup.availableBytes < hostFreeBytes ? 'cgroup' : 'host',
        heldBytes,
        cgroupLimitBytes: cgroup?.limitBytes ?? null,
    };
}

/**
 * The resident memory of process `root` and every descendant, from each
 * `/proc/<pid>/status`'s `PPid` and `VmRSS`; null where there is no `/proc`
 * (macOS), and the caller falls back to this process's own RSS.
 */
export function readTreeRss(proc = '/proc', root = pid) {
    let names;
    try {
        names = readdirSync(proc).filter(name => /^\d+$/.test(name));
    } catch {
        return null;
    }
    const processes = new Map();
    for (const name of names) {
        const status = readText(`${proc}/${name}/status`);
        if (status === null) continue;
        const ppid = Number(/^PPid:\s*(\d+)/m.exec(status)?.[1]);
        const rssKb = Number(/^VmRSS:\s*(\d+)/m.exec(status)?.[1] ?? 0);
        processes.set(Number(name), { ppid, rssBytes: rssKb * 1024 });
    }
    return processes.has(root) ? treeRss(processes, root) : null;
}

/** Sum of `rssBytes` over `root` and its descendants in a `pid → { ppid, rssBytes }` map. */
export function treeRss(processes, root) {
    const children = new Map();
    for (const [id, { ppid }] of processes) {
        if (!children.has(ppid)) children.set(ppid, []);
        children.get(ppid).push(id);
    }
    let total = 0;
    const seen = new Set();
    for (const queue = [root]; queue.length; ) {
        const id = queue.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        total += processes.get(id)?.rssBytes ?? 0;
        queue.push(...(children.get(id) ?? []));
    }
    return total;
}

/**
 * The decision `vitestWorkers` prints, from what the box reports: either
 * `{ workers, line }`, or `{ refusal, line }` when the cgroup's memory limit
 * cannot hold the suite's smallest run (see `memoryLimitRefusal`). Pure, so a
 * spec can feed it any box; `vitestWorkers` reads the real one.
 *
 * `ignoreMemoryLimit` is `VITEST_IGNORE_MEMORY_LIMIT=1`. `VITEST_MAX_WORKERS`
 * does not lift the refusal: one worker is already the smallest run.
 */
export function sizeVitestWorkers({
    parallelism,
    quotaCpus,
    availableBytes,
    freeBytes,
    freeWhere = null,
    heldBytes,
    cgroupLimitBytes,
    memory = null,
    serial = false,
    override = null,
    ignoreMemoryLimit = false,
}) {
    const refusal = ignoreMemoryLimit
        ? null
        : memoryLimitRefusal({ limitBytes: cgroupLimitBytes, memory });
    if (refusal !== null) return { refusal, line: `[vitest.config] refusing to start: ${refusal}.` };
    const { workers, limitedBy } = planWorkers({
        parallelism,
        quotaCpus,
        availableBytes,
        memory,
        serial,
        override,
    });
    const line =
        `[vitest.config] ${workers} worker(s): ` +
        `${parallelism} cores visible, cgroup CPU quota ${quotaCpus === null ? 'none' : quotaCpus}, ` +
        `${gib(availableBytes)} memory (${gib(freeBytes)} free${
            freeWhere === null ? '' : freeWhere === 'cgroup' ? ' in the cgroup' : ' on the host'
        } + ${gib(heldBytes)} this run's)` +
        `${cgroupLimitBytes === null ? '' : ` (cgroup limit ${gib(cgroupLimitBytes)})`} → limited by ${limitedBy}`;
    return { workers, line };
}

/**
 * `maxWorkers` for a vitest config, printed so a run says what it was sized to
 * and which limit won:
 *
 *   [vitest.config] 5 worker(s): 24 cores visible, cgroup CPU quota none,
 *   7.8 GiB memory (4.9 GiB free + 2.9 GiB this run's) (cgroup limit 8 GiB)
 *   → limited by memory
 *
 * A log showing more workers than the quota is the regression, and a missing
 * line means the config was not loaded at all (Angular's `runnerConfig`
 * accepts a wrong path in silence).
 *
 * `memory` is the suite's own measured cost, `{ mainBytes, workerBytes }` —
 * see pmd-online's `vitest.config.ts` for how it was measured. Without it the
 * count is the CPUs' alone. With it, a cgroup limit below `mainBytes +
 * workerBytes` ends the process here, with `[vitest.config] refusing to
 * start: …` and exit `MEMORY_LIMIT_EXIT`: the config is read inside the run
 * (`ng test` loads it after its build), so exiting is what stops the run.
 *
 * `serial: true` is for a config with `fileParallelism: false`, which vitest 4
 * pins to one worker whatever `maxWorkers` says — asking for one keeps the
 * config and the printed line honest about it.
 *
 * `VITEST_MAX_WORKERS=N` sets the count by hand; vitest applies it over any
 * config, so the line just says so.
 */
export function vitestWorkers({ serial = false, memory = null } = {}) {
    const decision = sizeVitestWorkers({
        ...testCpus(),
        ...testMemory(),
        memory,
        serial,
        override: parseWorkerOverride(env.VITEST_MAX_WORKERS),
        ignoreMemoryLimit: env.VITEST_IGNORE_MEMORY_LIMIT === '1',
    });
    console.error(decision.line);
    if ('refusal' in decision) exit(MEMORY_LIMIT_EXIT);
    return decision.workers;
}

/** cgroup v2 `cpu.max`: `"400000 100000"` is 4 CPUs, `"max 100000"` is no limit. */
export function parseCpuMax(text) {
    const [quota, period] = text.trim().split(/\s+/);
    return cpusOf(quota, period);
}

/** cgroup v1 `cpu.cfs_quota_us` / `cpu.cfs_period_us`: a quota of -1 is no limit. */
export function parseCfsQuota(quotaText, periodText) {
    return cpusOf(quotaText.trim(), periodText.trim());
}

function cpusOf(quota, period) {
    const q = Number(quota);
    const p = Number(period);
    if (!Number.isFinite(q) || !Number.isFinite(p) || q <= 0 || p <= 0) return null;
    return q / p;
}

/**
 * The tightest CPU quota on this process's cgroup, or null when none binds.
 * Looks at the cgroup mount's own files (a container sees its cgroup there)
 * and at the process's cgroup path and every ancestor of it (a host process
 * in a limited slice does not — the CI runner's systemd unit is that case) —
 * v2 and v1 both, because the fleet's Docker is v1 and a current runner is v2.
 * libuv reads v2 itself; nothing reads v1.
 */
export function readCgroupCpuLimit(root = '/sys/fs/cgroup', selfCgroup = '/proc/self/cgroup') {
    const limits = [];
    for (const path of cgroupPaths(selfCgroup)) {
        const at = (dir, file) => readText(`${root}${dir}${path === '/' ? '' : path}/${file}`);
        const v2 = at('', 'cpu.max');
        if (v2 !== null) push(limits, parseCpuMax(v2));
        for (const v1 of ['/cpu', '/cpu,cpuacct']) {
            const quota = at(v1, 'cpu.cfs_quota_us');
            const period = at(v1, 'cpu.cfs_period_us');
            if (quota !== null && period !== null) push(limits, parseCfsQuota(quota, period));
        }
    }
    return limits.length ? Math.min(...limits) : null;
}

/**
 * cgroup v2 `memory.max` / v1 `memory.limit_in_bytes`, in bytes, or null for
 * no limit: v2 writes `max`, v1 a page-rounded 2^63 (9223372036854771712).
 */
export function parseMemoryLimit(text) {
    const value = Number(text.trim());
    if (!Number.isFinite(value) || value <= 0 || value >= 2 ** 62) return null;
    return value;
}

/** `memory.stat`'s fields as numbers; v1's hierarchical `total_<x>` wins over its own `<x>`. */
function statFields(statText) {
    const raw = new Map(statText.split('\n').map(line => line.trim().split(/\s+/)));
    return name => {
        const value = Number(raw.get(`total_${name}`) ?? raw.get(name));
        return Number.isFinite(value) ? value : 0;
    };
}

/** `memory.stat`'s `inactive_file` (v2) or `total_inactive_file` (v1): page cache the kernel reclaims first. */
export function parseInactiveFile(statText) {
    return statFields(statText)('inactive_file');
}

/**
 * What a cgroup's usage counts that the kernel gives back before it OOM-kills
 * anything, from `memory.stat`: the page cache on both file LRUs, less the
 * pages a process has mapped (the run's own are in its RSS, which
 * `testMemory` adds back, and a mapped page is the last the kernel evicts),
 * plus reclaimable slab (dentries and inodes; v2 charges kernel memory to
 * `memory.current`, v1 has no such field).
 *
 * Until 2026-11-16 this was `inactive_file` alone, and `active_file` read as
 * memory in use. On brobot-mc1's 12 GiB slice that is most of a job's page
 * cache: `static` installs, generates, builds and type-aware-lints the whole
 * workspace before pmd-online's suite sizes its pool, and every file read
 * twice is active. Runs 43800053001-43815202357 gave that suite one worker,
 * "limited by memory", 5.8 GiB free; the host's own MemAvailable, the other
 * bound, already counts both lists and reclaimable slab as available.
 */
export function parseReclaimable(statText) {
    const field = statFields(statText);
    const cache = field('active_file') + field('inactive_file') - field('mapped_file') - field('file_mapped');
    return Math.max(0, cache) + field('slab_reclaimable');
}

/**
 * The tightest memory limit on this process's cgroup, and what is left under
 * it, or null when none binds. The same walk as `readCgroupCpuLimit`: the
 * mount's own files and every ancestor of the process's cgroup path, v2 and
 * v1. What is left is the limit less the usage, less what the kernel would
 * reclaim before an OOM kill (`parseReclaimable`: unmapped page cache and
 * reclaimable slab, which usage counts).
 */
export function readCgroupMemory(root = '/sys/fs/cgroup', selfCgroup = '/proc/self/cgroup') {
    let limitBytes = null;
    let availableBytes = null;
    for (const path of cgroupPaths(selfCgroup)) {
        const at = (dir, file) => readText(`${root}${dir}${path === '/' ? '' : path}/${file}`);
        for (const [limitFile, usageFile, dir] of [
            ['memory.max', 'memory.current', ''],
            ['memory.limit_in_bytes', 'memory.usage_in_bytes', '/memory'],
        ]) {
            const limitText = at(dir, limitFile);
            const limit = limitText === null ? null : parseMemoryLimit(limitText);
            if (limit === null) continue;
            const usage =
                Number(at(dir, usageFile) ?? 0) - parseReclaimable(at(dir, 'memory.stat') ?? '');
            const left = Math.max(0, limit - (Number.isFinite(usage) ? Math.max(0, usage) : 0));
            limitBytes = Math.min(limitBytes ?? Infinity, limit);
            availableBytes = Math.min(availableBytes ?? Infinity, left);
        }
    }
    return limitBytes === null ? null : { limitBytes, availableBytes };
}

/** `/` plus the process's own cgroup path and every ancestor of it, from `/proc/self/cgroup`. */
function cgroupPaths(selfCgroup) {
    const paths = new Set(['/']);
    for (const line of readText(selfCgroup)?.split('\n') ?? []) {
        // `hierarchy-id:controllers:/path`; walk `/a/b` → `/a/b`, `/a`.
        let dir = line.split(':').slice(2).join(':');
        if (!dir.startsWith('/')) continue;
        for (; dir.length > 1; dir = dir.slice(0, dir.lastIndexOf('/'))) paths.add(dir);
    }
    return paths;
}

function push(into, value) {
    if (value !== null) into.push(value);
}

function readText(path) {
    try {
        return existsSync(path) ? readFileSync(path, 'utf8') : null;
    } catch {
        return null;
    }
}
