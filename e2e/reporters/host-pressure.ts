/**
 * Samples the host's CPU and memory pressure every few seconds for the
 * suite-budget reporter (`suite-budget.ts`). What it reads and why is in
 * `host-pressure-core.ts`; this file only reads files and keeps the series.
 *
 * Every read is allowed to fail: a GitHub-hosted runner or a container may
 * have no `/proc/pressure` and no cgroup of its own, and a sample then simply
 * lacks those fields. Nothing here may fail a run.
 */
import { readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    cgroupV2Path,
    consumerName,
    parseCgroupCpuStat,
    parseCpuMax,
    parseLoadavg,
    parsePsi,
    parseProcStat,
    quotaCgroup,
    topConsumers,
    topLevelCgroup,
    type CgroupReading,
    type HostMeta,
    type HostSample,
} from './host-pressure-core';

/** Where the files are; a spec points it at a fake tree. */
export interface HostPaths {
    proc: string;
    cgroupRoot: string;
}

const REAL_PATHS: HostPaths = { proc: '/proc', cgroupRoot: '/sys/fs/cgroup' };

/** A busy host has a few hundred cgroups at two levels; past this, stop listing. */
const MAX_CONSUMER_CGROUPS = 400;

function read(file: string): string | undefined {
    try {
        return readFileSync(file, 'utf8');
    } catch {
        return undefined;
    }
}

function subdirs(dir: string): string[] {
    try {
        return readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
    } catch {
        return [];
    }
}

export class HostSampler {
    readonly samples: HostSample[] = [];
    readonly meta: HostMeta;
    /** The interval `start` was given, in ms; 0 before it or when it samples only on demand. */
    intervalMs = 0;
    private readonly own?: string;
    private readonly slice?: string;
    private previousUsage = new Map<string, number>();
    private previousAt = 0;
    private timer?: ReturnType<typeof setInterval>;

    constructor(private readonly paths: HostPaths = REAL_PATHS) {
        const own = cgroupV2Path(read(path.join(paths.proc, 'self/cgroup')));
        this.own = own && own !== '/' ? own : undefined;
        this.slice = quotaCgroup(this.own, cgroup => read(this.cgroupFile(cgroup, 'cpu.max')));
        const top = topLevelCgroup(this.own);
        const weight = (cgroup: string | undefined) => {
            const value = cgroup ? Number(read(this.cgroupFile(cgroup, 'cpu.weight'))?.trim()) : NaN;
            return Number.isFinite(value) ? value : undefined;
        };
        let nice: number | undefined;
        try {
            nice = os.getPriority();
        } catch {
            nice = undefined;
        }
        const meta: HostMeta = { cpus: os.cpus().length, psi: read(path.join(paths.proc, 'pressure/cpu')) !== undefined };
        if (own) meta.cgroup = own;
        if (this.slice) meta.slice = this.slice;
        const quota = this.slice ? parseCpuMax(read(this.cgroupFile(this.slice, 'cpu.max'))) : undefined;
        if (quota !== undefined) meta.sliceQuotaCpus = quota;
        const sliceWeight = weight(this.slice);
        if (sliceWeight !== undefined) meta.sliceWeight = sliceWeight;
        const ownWeight = weight(this.own);
        if (ownWeight !== undefined) meta.ownWeight = ownWeight;
        if (top && top !== this.slice) {
            meta.top = top;
            const topWeight = weight(top);
            if (topWeight !== undefined) meta.topWeight = topWeight;
        }
        if (nice !== undefined) meta.nice = nice;
        this.meta = meta;
    }

    /** Samples now and then every `seconds`; the timer never holds the process open. */
    start(seconds: number): void {
        this.sample();
        if (seconds <= 0) return;
        this.intervalMs = seconds * 1000;
        this.timer = setInterval(() => this.sample(), seconds * 1000);
        this.timer.unref();
    }

    /** One last sample, so the series reaches the end of the run. */
    stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = undefined;
        this.sample();
    }

    sample(now = Date.now()): HostSample {
        const proc = (name: string) => read(path.join(this.paths.proc, name));
        const sample: HostSample = { t: now };
        const cpu = parsePsi(proc('pressure/cpu'));
        if (cpu) sample.cpu = cpu;
        const memory = parsePsi(proc('pressure/memory'));
        if (memory) sample.memory = memory;
        const load = parseLoadavg(proc('loadavg'));
        if (load) sample.load = load;
        const host = parseProcStat(proc('stat'));
        if (host) sample.host = host;
        const own = this.readCgroup(this.own);
        if (own) sample.own = own;
        const slice = this.readCgroup(this.slice);
        if (slice) sample.slice = slice;

        const usage = this.readUsage();
        if (this.previousAt && usage.size) {
            const consumers = topConsumers(this.previousUsage, usage, now - this.previousAt, this.slice);
            if (Object.keys(consumers).length) sample.consumers = consumers;
        }
        this.previousUsage = usage;
        this.previousAt = now;
        this.samples.push(sample);
        return sample;
    }

    private cgroupFile(cgroup: string, file: string): string {
        return path.join(this.paths.cgroupRoot, cgroup, file);
    }

    private readCgroup(cgroup: string | undefined): CgroupReading | undefined {
        if (!cgroup) return undefined;
        const reading: CgroupReading = {};
        const cpu = parseCgroupCpuStat(read(this.cgroupFile(cgroup, 'cpu.stat')));
        if (cpu) reading.cpu = cpu;
        const pressure = parsePsi(read(this.cgroupFile(cgroup, 'cpu.pressure')));
        if (pressure) reading.pressure = pressure;
        return reading.cpu || reading.pressure ? reading : undefined;
    }

    /**
     * `usage_usec` of every top-level cgroup with no children, and of every
     * child of one that has them: `system.slice/minecraft.service`, each
     * `system.slice/docker-<id>.scope`, the other runners' units.
     */
    private readUsage(): Map<string, number> {
        const usage = new Map<string, number>();
        const root = this.paths.cgroupRoot;
        const add = (relative: string) => {
            const stat = parseCgroupCpuStat(read(path.join(root, relative, 'cpu.stat')));
            if (stat) usage.set(consumerName(relative), stat.usageUs);
        };
        for (const top of subdirs(root)) {
            const children = subdirs(path.join(root, top));
            if (!children.length) add(top);
            for (const child of children) {
                if (usage.size >= MAX_CONSUMER_CGROUPS) return usage;
                add(`${top}/${child}`);
            }
            if (usage.size >= MAX_CONSUMER_CGROUPS) return usage;
        }
        return usage;
    }
}
