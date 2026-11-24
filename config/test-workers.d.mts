// Types for test-workers.mjs, which is plain ESM so `node` runs it from CI
// without a build and every vitest config imports it without a dependency.

export function cpuBudget(parallelism: number, quotaCpus: number | null): number;
export function workersFor(parallelism: number, quotaCpus: number | null): number;
export function turboConcurrencyFor(parallelism: number, quotaCpus: number | null): number;
export const MEMORY_HEADROOM_BYTES: number;

/** A suite's measured memory cost: its main process (builder, bundler, vitest) and each worker. */
export interface SuiteMemory {
    mainBytes: number;
    workerBytes: number;
}

export interface CgroupMemory {
    limitBytes: number;
    availableBytes: number;
}

export const MEMORY_LIMIT_EXIT: number;
export function suiteFloorBytes(memory: SuiteMemory): number;
export function memoryLimitRefusal(input: {
    limitBytes: number | null;
    memory: SuiteMemory | null;
}): string | null;
export function memoryWorkersFor(availableBytes: number, memory: SuiteMemory): number;
export function availableMemory(freeBytes: number, cgroup: CgroupMemory | null): number;
export function planWorkers(input: {
    parallelism: number;
    quotaCpus: number | null;
    availableBytes: number;
    memory?: SuiteMemory | null;
    serial?: boolean;
    override?: number | null;
}): { workers: number; limitedBy: 'cpu' | 'memory' | 'serial by config' | 'VITEST_MAX_WORKERS' };
export function parseWorkerOverride(text: string | undefined): number | null;
export function testCpus(): { parallelism: number; quotaCpus: number | null };
export function testMemory(): {
    availableBytes: number;
    freeBytes: number;
    freeWhere: 'host' | 'cgroup';
    heldBytes: number;
    cgroupLimitBytes: number | null;
};
export function readTreeRss(proc?: string, root?: number): number | null;
export function treeRss(
    processes: Map<number, { ppid: number; rssBytes: number }>,
    root: number,
): number;
export function sizeVitestWorkers(input: {
    parallelism: number;
    quotaCpus: number | null;
    availableBytes: number;
    freeBytes: number;
    freeWhere?: 'host' | 'cgroup' | null;
    heldBytes: number;
    cgroupLimitBytes: number | null;
    memory?: SuiteMemory | null;
    serial?: boolean;
    override?: number | null;
    ignoreMemoryLimit?: boolean;
}): { workers: number; line: string } | { refusal: string; line: string };
export function vitestWorkers(options?: { serial?: boolean; memory?: SuiteMemory | null }): number;
export function parseCpuMax(text: string): number | null;
export function parseCfsQuota(quotaText: string, periodText: string): number | null;
export function readCgroupCpuLimit(root?: string, selfCgroup?: string): number | null;
export function parseMemoryLimit(text: string): number | null;
export function parseInactiveFile(statText: string): number;
export function parseReclaimable(statText: string): number;
export function readCgroupMemory(root?: string, selfCgroup?: string): CgroupMemory | null;
