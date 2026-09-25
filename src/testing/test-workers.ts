import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

/**
 * How many vitest workers the unit suite may run — read by the app root's `vitest.config.ts`.
 *
 * Vitest sizes its pool from `os.availableParallelism() - 1`, and inside a
 * container that is the HOST's core count: the fleet box reports 24 while
 * its cgroup grants 4 CPUs (`cpu.cfs_quota_us` 400000 over a 100000 period).
 * So the suite forked 23 workers onto 4 CPUs, the kernel throttled the
 * container in half of all 100ms periods, and every worker ran at ~20% of a
 * core. A spec that takes 65ms alone took 1–5s in the full run — the
 * durations came out in whole multiples of the 100ms CFS period — and the
 * ones near vitest's 5s default went red depending on which files happened
 * to share the box's slices with them (chat-widget, quiz-dock, R17).
 *
 * That is the suite overloading ITSELF, so the fix is its own concurrency,
 * not a timeout: the same `parallelism - 1` vitest would pick, but of the
 * CPUs this process may actually use. The one held back is the main vitest
 * process, which serves every module a worker imports and collects every
 * result. Without a quota this is exactly vitest's default (23 here, 3 on a
 * 4-core CI runner), so only a quota-capped box changes.
 *
 * Measured on the 4-CPU fleet box, full suite, 515 files: 23 workers ran the
 * tests in ~65s with 57 tests over 1s; 3 workers in ~36s with 4, and every
 * spec left at the default timeout under 2s.
 */
export function unitTestWorkers(): { workers: number; parallelism: number; quotaCpus: number | null } {
    const parallelism = availableParallelism();
    const quotaCpus = readCgroupCpuLimit();
    return { workers: workersFor(parallelism, quotaCpus), parallelism, quotaCpus };
}

/** `parallelism - 1`, of the CPUs a quota allows; never fewer than one. */
export function workersFor(parallelism: number, quotaCpus: number | null): number {
    const budget = quotaCpus === null ? parallelism : Math.min(parallelism, Math.floor(quotaCpus));
    return Math.max(1, budget - 1);
}

/** cgroup v2 `cpu.max`: `"400000 100000"` is 4 CPUs, `"max 100000"` is no limit. */
export function parseCpuMax(text: string): number | null {
    const [quota, period] = text.trim().split(/\s+/);
    return cpusOf(quota, period);
}

/** cgroup v1 `cpu.cfs_quota_us` / `cpu.cfs_period_us`: a quota of -1 is no limit. */
export function parseCfsQuota(quotaText: string, periodText: string): number | null {
    return cpusOf(quotaText.trim(), periodText.trim());
}

function cpusOf(quota: string | undefined, period: string | undefined): number | null {
    const q = Number(quota);
    const p = Number(period);
    if (!Number.isFinite(q) || !Number.isFinite(p) || q <= 0 || p <= 0) return null;
    return q / p;
}

/**
 * The tightest CPU quota on this process's cgroup, or null when none binds.
 * Looks at the cgroup mount's own files (a container sees its cgroup there)
 * and at the process's cgroup path and every ancestor of it (a host process
 * in a limited slice does not) — v2 and v1 both, because the fleet's Docker
 * is v1 and a current runner is v2. libuv reads v2 itself; nothing reads v1.
 */
export function readCgroupCpuLimit(root = '/sys/fs/cgroup', selfCgroup = '/proc/self/cgroup'): number | null {
    const paths = new Set(['/']);
    for (const line of readText(selfCgroup)?.split('\n') ?? []) {
        // `hierarchy-id:controllers:/path`; walk `/a/b` → `/a/b`, `/a`.
        let dir = line.split(':').slice(2).join(':');
        if (!dir.startsWith('/')) continue;
        for (; dir.length > 1; dir = dir.slice(0, dir.lastIndexOf('/'))) paths.add(dir);
    }

    const limits: number[] = [];
    for (const path of paths) {
        const at = (dir: string, file: string) => readText(`${root}${dir}${path === '/' ? '' : path}/${file}`);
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

function push(into: number[], value: number | null): void {
    if (value !== null) into.push(value);
}

function readText(path: string): string | null {
    try {
        return existsSync(path) ? readFileSync(path, 'utf8') : null;
    } catch {
        return null;
    }
}
