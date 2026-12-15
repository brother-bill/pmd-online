/**
 * How starved the e2e run's host was, in numbers: the arithmetic behind
 * `host-pressure.ts`, with no file system and no Playwright, so
 * `scripts/e2e-suite-budget.spec.ts` runs it under plain node.
 *
 * Why it exists (2026-12-09): every full pmd-online e2e run on the mc1
 * runner on 2026-12-08/09 lost a DIFFERENT 2-6 specs, all to timeouts (a
 * scene change past 30 s, `app-root` hidden for 90 s), while the host ran
 * fleet agent containers, image builds, Minecraft and the other CI runners
 * at the same time. That host has no metrics anywhere else, so the run
 * measures itself: every 10 s the budget reporter reads
 *
 *   - the host's pressure stall information (`/proc/pressure/cpu`,
 *     `/proc/pressure/memory`): the share of wall time some (or every)
 *     runnable task waited for a CPU, or for memory;
 *   - `/proc/loadavg` and `/proc/stat`'s busy share of every CPU;
 *   - its own cgroup and the job's slice: the nearest cgroup carrying a CPU
 *     quota (the top-level one when none does), its own or an ancestor
 *     (`cpu.stat`: CPU used, periods throttled by the slice's `cpu.max`;
 *     `cpu.pressure`: the job's own tasks waiting). The top-level cgroup's
 *     weight is reported beside it when that is a different cgroup;
 *   - which other cgroups used the CPU in that interval (the top-level ones
 *     and their children: Minecraft's service, each Docker scope, the other
 *     runners' units).
 *
 * Every counter is kept CUMULATIVE in the samples, so the pressure over any
 * window (a test's) is the difference of the two samples around it divided
 * by the time between them: exact, whatever the sampling interval, and no
 * average of averages.
 */

/** One `/proc/pressure/*` or `cpu.pressure` file, the counters only. */
export interface Psi {
    /** Microseconds in which at least one runnable task was stalled. */
    someUs: number;
    /** Microseconds in which every non-idle task was stalled; absent for host CPU on old kernels. */
    fullUs?: number;
}

/** The part of a cgroup v2 `cpu.stat` this reads. */
export interface CgroupCpu {
    usageUs: number;
    periods: number;
    throttled: number;
    throttledUs: number;
}

/** A cgroup the job runs in: its own unit, or the slice that carries its quota. */
export interface CgroupReading {
    cpu?: CgroupCpu;
    pressure?: Psi;
}

export interface HostSample {
    /** Epoch milliseconds, read when the sample was taken. */
    t: number;
    cpu?: Psi;
    memory?: Psi;
    /** `/proc/loadavg`'s 1, 5 and 15 minute figures. */
    load?: [number, number, number];
    /** `/proc/stat`'s first line in jiffies: busy (everything but idle and iowait) and total. */
    host?: { busy: number; total: number };
    /** The reporter's own cgroup (the runner's unit, which holds every worker and browser). */
    own?: CgroupReading;
    /**
     * The job's slice: the nearest cgroup carrying a CPU quota, its own or an
     * ancestor (the top-level one when none does), whose counters say how
     * often that quota throttled it.
     */
    slice?: CgroupReading;
    /**
     * CPUs each other cgroup used over the interval that ends here, the
     * busiest `TOP_CONSUMERS_KEPT` only, rounded to 0.01. The job's own slice,
     * what is under it and its ancestors are left out. Absent on the first sample, which has nothing to compare.
     */
    consumers?: Record<string, number>;
}

/** What is read once, at the start: the box and the limits the job runs under. */
export interface HostMeta {
    /** CPUs the kernel shows (the host's, inside a quota too). */
    cpus: number;
    /** The reporter's cgroup v2 path, `/` outside any unit. */
    cgroup?: string;
    /** The nearest cgroup carrying a CPU quota, its own or an ancestor (the top-level one when none does). */
    slice?: string;
    /** The slice's `cpu.max` as CPUs; absent when it has no quota. */
    sliceQuotaCpus?: number;
    sliceWeight?: number;
    /** The top-level cgroup above the job, set only when it is not the slice. */
    top?: string;
    /** The top-level cgroup's `cpu.weight`, the share it competes for at the root; only with `top`. */
    topWeight?: number;
    ownWeight?: number;
    /** The reporter's nice value. */
    nice?: number;
    /** Whether the kernel reports pressure stall information at all. */
    psi: boolean;
}

/** Pressure over a stretch of the run, each a share of wall time unless named otherwise. */
export interface WindowPressure {
    /** The samples' span the figures are measured over: the window, widened to the samples around it. */
    spanMs: number;
    /** Host: some task waited for a CPU, % of the span. */
    cpuSomePct?: number;
    /** Host: every task waited for a CPU, % of the span. */
    cpuFullPct?: number;
    /** Host: some task waited on memory (reclaim, swap-in), % of the span. */
    memorySomePct?: number;
    /** Host: % of every CPU's time that was busy. */
    hostBusyPct?: number;
    /** The job's slice: CPUs it used on average. */
    sliceCpus?: number;
    /** The job's slice: some task of the job waited for a CPU, % of the span. */
    sliceCpuSomePct?: number;
    /** The job's slice: % of its scheduler periods its own quota throttled. */
    sliceThrottledPct?: number;
    /** Highest 1-minute load average seen in the span. */
    load1Max?: number;
    /** The busiest other cgroups over the span, CPUs on average, busiest first. */
    consumers?: { name: string; cpus: number }[];
}

export const HOST_SAMPLE_SECONDS = 10;
export const TOP_CONSUMERS_KEPT = 8;
export const TOP_CONSUMERS_SHOWN = 5;
/** A cgroup that used less than this many CPUs over an interval is not worth a line. */
export const MIN_CONSUMER_CPUS = 0.05;

/**
 * Sampling interval from `PMD_E2E_HOST_SAMPLE_SEC`: 0 switches sampling off,
 * anything unreadable falls back to the default rather than switching it off.
 */
export function hostSampleSeconds(env: Record<string, string | undefined>): number {
    const raw = env['PMD_E2E_HOST_SAMPLE_SEC']?.trim();
    if (!raw) return HOST_SAMPLE_SECONDS;
    const seconds = Number(raw);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : HOST_SAMPLE_SECONDS;
}

/** `some avg10=… total=N` / `full …` lines; undefined when there is no `some` line. */
export function parsePsi(text: string | undefined): Psi | undefined {
    if (!text) return undefined;
    const total = (kind: string) => {
        const match = new RegExp(`^${kind}\\b.*\\btotal=(\\d+)`, 'm').exec(text);
        return match ? Number(match[1]) : undefined;
    };
    const someUs = total('some');
    if (someUs === undefined) return undefined;
    const fullUs = total('full');
    return fullUs === undefined ? { someUs } : { someUs, fullUs };
}

export function parseLoadavg(text: string | undefined): [number, number, number] | undefined {
    const parts = text?.trim().split(/\s+/).slice(0, 3).map(Number);
    return parts?.length === 3 && parts.every(Number.isFinite) ? [parts[0], parts[1], parts[2]] : undefined;
}

/** `/proc/stat`'s aggregate `cpu` line: user nice system idle iowait irq softirq steal … */
export function parseProcStat(text: string | undefined): { busy: number; total: number } | undefined {
    const line = text?.split('\n').find(l => /^cpu\s/.test(l));
    if (!line) return undefined;
    const fields = line.trim().split(/\s+/).slice(1).map(Number);
    if (fields.length < 4 || !fields.every(Number.isFinite)) return undefined;
    // guest and guest_nice (fields 9, 10) are already counted in user and nice.
    const counted = fields.slice(0, 8);
    const total = counted.reduce((sum, n) => sum + n, 0);
    const idle = counted[3] + (counted[4] ?? 0);
    return { busy: total - idle, total };
}

export function parseCgroupCpuStat(text: string | undefined): CgroupCpu | undefined {
    if (!text) return undefined;
    const field = (name: string) => {
        const match = new RegExp(`^${name} (\\d+)$`, 'm').exec(text);
        return match ? Number(match[1]) : 0;
    };
    if (!/^usage_usec /m.test(text)) return undefined;
    return {
        usageUs: field('usage_usec'),
        periods: field('nr_periods'),
        throttled: field('nr_throttled'),
        throttledUs: field('throttled_usec'),
    };
}

/** `cpu.max` (`800000 100000`, or `max 100000`) as CPUs; undefined when unlimited. */
export function parseCpuMax(text: string | undefined): number | undefined {
    const [quota, period] = text?.trim().split(/\s+/) ?? [];
    if (!quota || quota === 'max') return undefined;
    const cpus = Number(quota) / Number(period);
    return Number.isFinite(cpus) && cpus > 0 ? cpus : undefined;
}

/** The cgroup v2 path in `/proc/self/cgroup` (the `0::` line). */
export function cgroupV2Path(text: string | undefined): string | undefined {
    return /^0::(\S+)$/m.exec(text ?? '')?.[1];
}

/** `/gh-e2e.slice/gh-runner@gh-e2e.service` → `/gh-e2e.slice`; undefined at the root. */
export function topLevelCgroup(cgroupPath: string | undefined): string | undefined {
    const first = cgroupPath?.split('/').find(Boolean);
    return first ? `/${first}` : undefined;
}

/**
 * The cgroup whose CPU quota throttles the job: its own cgroup, then each
 * ancestor, nearest first, the first whose `cpu.max` is a number of CPUs.
 * `max …` does not count (every cgroup with the cpu controller has the file).
 * The nearest, not the tightest, because the throttle counters belong to the
 * cgroup whose quota throttles. With no quota anywhere it is the top level,
 * which is what competes at the root; undefined at the root itself.
 */
export function quotaCgroup(
    cgroupPath: string | undefined,
    readCpuMax: (cgroup: string) => string | undefined,
): string | undefined {
    const segments = cgroupPath?.split('/').filter(Boolean) ?? [];
    for (let depth = segments.length; depth > 0; depth--) {
        const cgroup = `/${segments.slice(0, depth).join('/')}`;
        if (parseCpuMax(readCpuMax(cgroup)) !== undefined) return cgroup;
    }
    return topLevelCgroup(cgroupPath);
}

/** A consumer's label: its path under the root, a Docker scope's id cut to 12. */
export function consumerName(relativePath: string): string {
    return relativePath.replace(/^\//, '').replace(/docker-([0-9a-f]{12})[0-9a-f]*\.scope$/, 'docker-$1.scope');
}

/**
 * CPUs each cgroup used between two readings of every cgroup's
 * `usage_usec`, busiest first, `TOP_CONSUMERS_KEPT` at most. Left out: the
 * job's own slice, everything under it and every ancestor of it (a top-level
 * `gh.slice` above a `gh.slice/gh-e2e.slice` holds the job's own CPU), and
 * anything under `MIN_CONSUMER_CPUS`. The slice's siblings are other jobs and
 * are listed.
 */
export function topConsumers(
    before: ReadonlyMap<string, number>,
    after: ReadonlyMap<string, number>,
    elapsedMs: number,
    ownSlice: string | undefined,
): Record<string, number> {
    if (elapsedMs <= 0) return {};
    const own = ownSlice ? consumerName(ownSlice) : undefined;
    const rows: [string, number][] = [];
    for (const [name, usage] of after) {
        const previous = before.get(name);
        const mine = own !== undefined && (name === own || name.startsWith(`${own}/`) || own.startsWith(`${name}/`));
        if (previous === undefined || mine) continue;
        const cpus = (usage - previous) / (elapsedMs * 1000);
        if (cpus >= MIN_CONSUMER_CPUS) rows.push([name, round2(cpus)]);
    }
    rows.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return Object.fromEntries(rows.slice(0, TOP_CONSUMERS_KEPT));
}

function round1(n: number): number {
    return Math.round(n * 10) / 10;
}

function round2(n: number): number {
    return Math.round(n * 100) / 100;
}

function pct(deltaUs: number | undefined, spanUs: number): number | undefined {
    return deltaUs === undefined ? undefined : round1(Math.max(0, deltaUs) / spanUs * 100);
}

function delta<T>(a: T | undefined, b: T | undefined, read: (x: T) => number | undefined): number | undefined {
    if (a === undefined || b === undefined) return undefined;
    const x = read(a);
    const y = read(b);
    return x === undefined || y === undefined ? undefined : y - x;
}

/**
 * The pressure between `startMs` and `endMs`: measured from the last sample
 * at or before the start to the first at or after the end (the run's first
 * and last when the window runs past them). Undefined when no two samples
 * bracket any of it.
 */
export function pressureOver(samples: readonly HostSample[], startMs: number, endMs: number): WindowPressure | undefined {
    if (samples.length < 2 || endMs < startMs) return undefined;
    let first = 0;
    for (let i = 0; i < samples.length; i++) if (samples[i].t <= startMs) first = i;
    let last = samples.length - 1;
    for (let i = samples.length - 1; i >= 0; i--) if (samples[i].t >= endMs) last = i;
    if (last <= first) last = Math.min(first + 1, samples.length - 1);
    if (last <= first) return undefined;
    const a = samples[first];
    const b = samples[last];
    const spanMs = b.t - a.t;
    if (spanMs <= 0) return undefined;
    const spanUs = spanMs * 1000;

    const out: WindowPressure = { spanMs };
    const set = <K extends keyof WindowPressure>(key: K, value: WindowPressure[K] | undefined) => {
        if (value !== undefined) out[key] = value;
    };
    set('cpuSomePct', pct(delta(a.cpu, b.cpu, p => p.someUs), spanUs));
    set('cpuFullPct', pct(delta(a.cpu, b.cpu, p => p.fullUs), spanUs));
    set('memorySomePct', pct(delta(a.memory, b.memory, p => p.someUs), spanUs));
    const busy = delta(a.host, b.host, h => h.busy);
    const total = delta(a.host, b.host, h => h.total);
    if (busy !== undefined && total) set('hostBusyPct', round1(busy / total * 100));
    const used = delta(a.slice?.cpu, b.slice?.cpu, c => c.usageUs);
    if (used !== undefined) set('sliceCpus', round2(used / spanUs));
    set('sliceCpuSomePct', pct(delta(a.slice?.pressure, b.slice?.pressure, p => p.someUs), spanUs));
    const periods = delta(a.slice?.cpu, b.slice?.cpu, c => c.periods);
    const throttled = delta(a.slice?.cpu, b.slice?.cpu, c => c.throttled);
    if (periods !== undefined && throttled !== undefined && periods > 0) {
        set('sliceThrottledPct', round1(throttled / periods * 100));
    }

    const inSpan = samples.slice(first, last + 1);
    const loads = inSpan.flatMap(s => (s.load ? [s.load[0]] : []));
    if (loads.length) set('load1Max', Math.max(...loads));

    // Each sample's consumers cover the interval before it, so the ones after
    // `a` up to `b` tile the span; weight each by its interval.
    const cpuMs = new Map<string, number>();
    for (let i = first + 1; i <= last; i++) {
        const interval = samples[i].t - samples[i - 1].t;
        for (const [name, cpus] of Object.entries(samples[i].consumers ?? {})) {
            cpuMs.set(name, (cpuMs.get(name) ?? 0) + cpus * interval);
        }
    }
    const consumers = [...cpuMs]
        .map(([name, ms]) => ({ name, cpus: round2(ms / spanMs) }))
        .filter(c => c.cpus >= MIN_CONSUMER_CPUS)
        .sort((x, y) => y.cpus - x.cpus || x.name.localeCompare(y.name))
        .slice(0, TOP_CONSUMERS_SHOWN);
    if (consumers.length) out.consumers = consumers;
    return out;
}

/** The figures the summary compares, in its row order. */
export const PRESSURE_ROWS: readonly { key: Exclude<keyof WindowPressure, 'spanMs' | 'consumers'>; label: string; unit: '%' | 'CPUs' | '' }[] = [
    { key: 'cpuSomePct', label: 'Host: some task waiting for a CPU', unit: '%' },
    { key: 'cpuFullPct', label: 'Host: every task waiting for a CPU', unit: '%' },
    { key: 'sliceCpuSomePct', label: "The job's slice: a task of the job waiting for a CPU", unit: '%' },
    { key: 'sliceThrottledPct', label: "The job's slice: periods throttled by its own quota", unit: '%' },
    { key: 'sliceCpus', label: "The job's slice: CPUs used", unit: 'CPUs' },
    { key: 'hostBusyPct', label: 'Host: CPU busy', unit: '%' },
    { key: 'memorySomePct', label: 'Host: some task waiting on memory', unit: '%' },
    { key: 'load1Max', label: 'Host: highest 1-minute load', unit: '' },
];

/** The median of each figure over several windows; a figure no window has is left out. */
export function medianPressure(windows: readonly WindowPressure[]): Partial<WindowPressure> | undefined {
    if (!windows.length) return undefined;
    const out: Partial<WindowPressure> = {};
    for (const { key } of PRESSURE_ROWS) {
        const values = windows.flatMap(w => (w[key] === undefined ? [] : [w[key]])).sort((x, y) => x - y);
        if (!values.length) continue;
        const mid = values.length / 2;
        const median = values.length % 2 ? values[Math.floor(mid)] : (values[mid - 1] + values[mid]) / 2;
        out[key] = key === 'sliceCpus' ? round2(median) : round1(median);
    }
    return out;
}

/**
 * Whether a failed test ran out of time rather than asserting something
 * wrong: Playwright's own `timedOut`, or a failure whose error is an expect,
 * wait or locator timeout (the scene-change waits and `app-root` hidden).
 */
export function isTimeoutFailure(status: string, errorMessages: readonly string[]): boolean {
    if (status === 'timedOut') return true;
    if (status !== 'failed') return false;
    return errorMessages.some(m => /\bTimeout \d+ms exceeded|\btimed out\b|\bTimed out\b/i.test(m));
}

/** The record `e2e-timings.json` carries under `host`. */
export interface HostPressureRecord {
    intervalMs: number;
    meta: HostMeta;
    /** The whole run, first sample to last. */
    run?: WindowPressure;
    /** The median over the windows of the tests that passed. */
    passedMedian?: Partial<WindowPressure>;
    /** The median over the windows of the tests that ran out of time. */
    timedOutMedian?: Partial<WindowPressure>;
    /** Every sample, oldest first: the series to read a spike from. */
    samples: HostSample[];
}

/** One timed-out test, as the summary lists it. */
export interface TimedOutWindow {
    title: string;
    file: string;
    pressure?: WindowPressure;
}

/**
 * Pressure past this share of the time, in a timed-out test's window, is
 * enough starvation to explain a 30 s wait that takes 5 s on an idle box.
 */
export const STARVED_PCT = 20;

/**
 * One sentence on what the run's numbers say, for whoever opens the
 * summary of a red run: the job's own quota, the rest of the host, or
 * neither. It reads the timed-out tests' median against the passed tests'.
 */
export function pressureReading(record: HostPressureRecord, timedOut: number): string {
    if (record.samples.length < 2) return 'Too few samples to read (the run was shorter than one interval, or sampling was off).';
    if (!record.meta.psi) {
        return 'This kernel reports no pressure stall information (`/proc/pressure`), so only load, busy share and the slice\'s throttling are measured.';
    }
    if (!timedOut) return 'No test timed out in this run; the figures are the baseline for one that does.';
    const bad = record.timedOutMedian ?? {};
    const good = record.passedMedian ?? {};
    const others = (record.run?.consumers ?? []).map(c => `${c.name} ${c.cpus} CPUs`).join(', ');
    if ((bad.sliceThrottledPct ?? 0) >= STARVED_PCT) {
        return `**The job's own quota starved it**: its slice was throttled in ${bad.sliceThrottledPct}% of periods ` +
            `while the timed-out tests ran (${good.sliceThrottledPct ?? 0}% for the ones that passed). ` +
            'Weights and other load do not move this; fewer workers or a larger `CPUQuota` do.';
    }
    const starved = Math.max(bad.sliceCpuSomePct ?? 0, bad.cpuSomePct ?? 0);
    if (starved >= STARVED_PCT) {
        return `**The host starved it**: tasks waited for a CPU ${starved}% of the time while the timed-out tests ran ` +
            `(${Math.max(good.sliceCpuSomePct ?? 0, good.cpuSomePct ?? 0)}% for the ones that passed), ` +
            `below the slice's own quota. Busiest other cgroups over the run: ${others || 'none recorded'}.`;
    }
    return `**No CPU starvation in the timed-out tests' windows** (waiting ${starved}% of the time, under ${STARVED_PCT}%): ` +
        'look at the specs before the host.';
}

function show(value: number | undefined, unit: '%' | 'CPUs' | ''): string {
    if (value === undefined) return '–';
    return unit === '%' ? `${value}%` : String(value);
}

function tableCell(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*[\r\n]+\s*/g, ' ');
}

function consumerList(consumers: WindowPressure['consumers']): string {
    return consumers?.length ? consumers.map(c => `${c.name} ${c.cpus}`).join(', ') : '–';
}

/** What the job runs under, in one line. */
export function hostMetaLine(meta: HostMeta, intervalMs: number): string {
    const parts = [`${meta.cpus} CPUs visible`];
    if (meta.slice) {
        const limits = [
            meta.sliceQuotaCpus === undefined ? 'no CPU quota' : `quota ${meta.sliceQuotaCpus} CPUs`,
            ...(meta.sliceWeight === undefined ? [] : [`CPUWeight ${meta.sliceWeight}`]),
        ];
        parts.push(`slice \`${meta.slice}\` (${limits.join(', ')})`);
        if (meta.top) {
            parts.push(`top-level \`${meta.top}\`${meta.topWeight === undefined ? '' : ` (CPUWeight ${meta.topWeight})`}`);
        }
    } else {
        parts.push('no cgroup of its own');
    }
    if (meta.cgroup && meta.cgroup !== meta.slice) {
        parts.push(`unit \`${meta.cgroup}\`${meta.ownWeight === undefined ? '' : ` (CPUWeight ${meta.ownWeight})`}`);
    }
    if (meta.nice !== undefined) parts.push(`nice ${meta.nice}`);
    const every = intervalMs > 0 ? `every ${Math.round(intervalMs / 1000)} s` : 'at the start and the end';
    return `Sampled ${every}: ${parts.join('; ')}.`;
}

/** The step summary's host section: the run, passed against timed out, and each timed-out test. */
export function hostPressureMarkdown(record: HostPressureRecord, timedOut: readonly TimedOutWindow[]): string {
    const lines = [
        '### Host CPU pressure',
        '',
        `${hostMetaLine(record.meta, record.intervalMs)} ${record.samples.length} samples.`,
        '',
        pressureReading(record, timedOut.length),
        '',
    ];
    if (record.samples.length < 2) return lines.join('\n');
    lines.push(
        '| | Whole run | Passed tests (median) | Timed-out tests (median) |',
        '|---|---:|---:|---:|',
        ...PRESSURE_ROWS.map(({ key, label, unit }) =>
            `| ${label} | ${show(record.run?.[key], unit)} | ${show(record.passedMedian?.[key], unit)} | ` +
            `${show(record.timedOutMedian?.[key], unit)} |`),
        '',
        `Busiest other cgroups over the run (CPUs on average): ${consumerList(record.run?.consumers)}.`,
        '',
    );
    if (timedOut.length) {
        lines.push(
            `#### ${timedOut.length} tests that ran out of time, and the pressure in their window`,
            '',
            '| Test | File | Host CPU wait | Slice CPU wait | Slice throttled | Slice CPUs | Host busy | Busiest other cgroups (CPUs) |',
            '|---|---|---:|---:|---:|---:|---:|---|',
            ...timedOut.map(t => {
                const p = t.pressure;
                return `| ${tableCell(t.title)} | ${tableCell(t.file)} | ${show(p?.cpuSomePct, '%')} | ` +
                    `${show(p?.sliceCpuSomePct, '%')} | ${show(p?.sliceThrottledPct, '%')} | ${show(p?.sliceCpus, 'CPUs')} | ` +
                    `${show(p?.hostBusyPct, '%')} | ${tableCell(consumerList(p?.consumers))} |`;
            }),
            '',
        );
    }
    lines.push('Every sample is under `host.samples` in `e2e-timings.json`; each timed-out test carries its window as `pressure`.');
    return lines.join('\n');
}
