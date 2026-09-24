import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseCfsQuota, parseCpuMax, readCgroupCpuLimit, workersFor } from './test-workers';

describe('unit-suite worker count', () => {
    it('is vitest’s own parallelism - 1 when nothing caps the CPUs', () => {
        expect(workersFor(24, null)).toBe(23);
        expect(workersFor(4, null)).toBe(3);
    });

    it('sizes to the quota, not the host, when a cgroup grants fewer CPUs than it shows', () => {
        // The fleet box: 24 cores visible, 4 granted. Vitest's default
        // forked 23 workers onto them.
        expect(workersFor(24, 4)).toBe(3);
        // A fractional grant rounds down; a quota above the cores changes nothing.
        expect(workersFor(24, 2.5)).toBe(1);
        expect(workersFor(4, 16)).toBe(3);
    });

    it('never goes below one worker', () => {
        expect(workersFor(1, null)).toBe(1);
        expect(workersFor(24, 0.5)).toBe(1);
    });

    it('reads both cgroup formats, and "no limit" in each', () => {
        expect(parseCpuMax('400000 100000\n')).toBe(4);
        expect(parseCpuMax('max 100000\n')).toBeNull();
        expect(parseCfsQuota('400000\n', '100000\n')).toBe(4);
        expect(parseCfsQuota('-1\n', '100000\n')).toBeNull();
        expect(parseCpuMax('')).toBeNull();
    });

    describe('on a cgroup tree', () => {
        let root: string;
        const write = (path: string, text: string) => {
            mkdirSync(dirname(join(root, path)), { recursive: true });
            writeFileSync(join(root, path), text);
        };

        beforeEach(() => {
            root = mkdtempSync(join(tmpdir(), 'cgroup-'));
        });
        afterEach(() => rmSync(root, { recursive: true, force: true }));

        it('finds a v1 container quota at the mount root (the fleet’s Docker)', () => {
            write('fs/cpu/cpu.cfs_quota_us', '400000\n');
            write('fs/cpu/cpu.cfs_period_us', '100000\n');
            write('self', '2:cpu:/docker/244d5b48\n1:cpuset:/docker/244d5b48\n');
            expect(readCgroupCpuLimit(join(root, 'fs'), join(root, 'self'))).toBe(4);
        });

        it('takes the tightest v2 limit on the process’s own path and its ancestors', () => {
            write('fs/cpu.max', 'max 100000\n');
            write('fs/runner.slice/cpu.max', '600000 100000\n');
            write('fs/runner.slice/job.scope/cpu.max', '200000 100000\n');
            write('self', '0::/runner.slice/job.scope\n');
            expect(readCgroupCpuLimit(join(root, 'fs'), join(root, 'self'))).toBe(2);
        });

        it('is null when no file limits anything, or there is no cgroup at all', () => {
            write('fs/cpu.max', 'max 100000\n');
            write('self', '0::/\n');
            expect(readCgroupCpuLimit(join(root, 'fs'), join(root, 'self'))).toBeNull();
            expect(readCgroupCpuLimit(join(root, 'absent'), join(root, 'absent-self'))).toBeNull();
        });
    });
});
