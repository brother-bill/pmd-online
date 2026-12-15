/**
 * The host-pressure sampler behind the e2e budget reporter
 * (e2e/reporters/host-pressure*.ts), under plain node: the parsers and the
 * window arithmetic, the sampler over a fake /proc and cgroup tree, and the
 * reporter carrying a timed-out test's window into e2e-timings.json and the
 * summary. Run with `pnpm run test:dir scripts/e2e-host-pressure.spec.ts`.
 */
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { HostSampler } from '../e2e/reporters/host-pressure.ts';
import {
    cgroupV2Path,
    consumerName,
    hostMetaLine,
    hostPressureMarkdown,
    hostSampleSeconds,
    HOST_SAMPLE_SECONDS,
    isTimeoutFailure,
    medianPressure,
    parseCgroupCpuStat,
    parseCpuMax,
    parseLoadavg,
    parseProcStat,
    parsePsi,
    pressureOver,
    pressureReading,
    quotaCgroup,
    topConsumers,
    topLevelCgroup,
    type HostPressureRecord,
    type HostSample,
} from '../e2e/reporters/host-pressure-core.ts';
import SuiteBudgetReporter from '../e2e/reporters/suite-budget.ts';
import { TIMINGS_FILE } from '../e2e/reporters/suite-budget-core.ts';

const PSI = (someUs: number, fullUs: number) =>
    `some avg10=12.50 avg60=8.00 avg300=3.10 total=${someUs}\nfull avg10=1.00 avg60=0.50 avg300=0.10 total=${fullUs}\n`;
const CPU_STAT = (usageUs: number, periods = 0, throttled = 0) =>
    `usage_usec ${usageUs}\nuser_usec 1\nsystem_usec 1\nnr_periods ${periods}\nnr_throttled ${throttled}\nthrottled_usec ${throttled * 1000}\n`;

test('the parsers read the kernel files as they are written', () => {
    assert.deepEqual(parsePsi(PSI(500, 20)), { someUs: 500, fullUs: 20 });
    assert.deepEqual(parsePsi('some avg10=0.00 avg60=0.00 avg300=0.00 total=7\n'), { someUs: 7 });
    assert.equal(parsePsi(undefined), undefined);
    assert.equal(parsePsi('garbage'), undefined);
    assert.deepEqual(parseLoadavg('9.12 7.50 4.00 3/1889 245\n'), [9.12, 7.5, 4]);
    assert.equal(parseLoadavg(''), undefined);
    // user nice system idle iowait irq softirq steal guest guest_nice
    assert.deepEqual(parseProcStat('cpu  100 10 40 800 50 0 0 0 30 0\ncpu0 1 1 1 1 1 0 0 0 0 0\n'), { busy: 150, total: 1000 });
    assert.deepEqual(parseCgroupCpuStat(CPU_STAT(42, 10, 3)), { usageUs: 42, periods: 10, throttled: 3, throttledUs: 3000 });
    assert.equal(parseCgroupCpuStat('nr_periods 1\n'), undefined);
    assert.equal(parseCpuMax('800000 100000\n'), 8);
    assert.equal(parseCpuMax('max 100000\n'), undefined);
    assert.equal(cgroupV2Path('0::/gh-e2e.slice/gh-runner@gh-e2e.service\n'), '/gh-e2e.slice/gh-runner@gh-e2e.service');
    assert.equal(cgroupV2Path('12:cpu:/x\n'), undefined);
    assert.equal(topLevelCgroup('/gh-e2e.slice/gh-runner@gh-e2e.service'), '/gh-e2e.slice');
    assert.equal(topLevelCgroup('/'), undefined);
    assert.equal(consumerName('/system.slice/docker-0123456789abcdef0123.scope'), 'system.slice/docker-0123456789ab.scope');
    assert.equal(consumerName('system.slice/minecraft.service'), 'system.slice/minecraft.service');
});

test('the sampling interval is 10 s, 0 switches it off, and a typo keeps the default', () => {
    assert.equal(hostSampleSeconds({}), HOST_SAMPLE_SECONDS);
    assert.equal(hostSampleSeconds({ PMD_E2E_HOST_SAMPLE_SEC: '0' }), 0);
    assert.equal(hostSampleSeconds({ PMD_E2E_HOST_SAMPLE_SEC: '5' }), 5);
    assert.equal(hostSampleSeconds({ PMD_E2E_HOST_SAMPLE_SEC: 'ten' }), HOST_SAMPLE_SECONDS);
});

test('a timeout is Playwright\'s own or an expect, wait or locator timeout; an assertion is not', () => {
    assert.equal(isTimeoutFailure('timedOut', []), true);
    assert.equal(isTimeoutFailure('failed', ['Error: expect(locator).toBeVisible() failed\n\nTimeout: 90000ms\n…Timeout 90000ms exceeded.']), true);
    assert.equal(isTimeoutFailure('failed', ['page.waitForFunction: Timeout 30000ms exceeded.']), true);
    assert.equal(isTimeoutFailure('failed', ['expect(received).toBe(expected)']), false);
    assert.equal(isTimeoutFailure('passed', ['Timeout 1ms exceeded']), false);
});

test('consumers: CPUs over the interval, busiest first, the job\'s own slice and the idle left out', () => {
    const before = new Map([['system.slice/minecraft.service', 0], ['gh-e2e.slice/gh-runner@gh-e2e.service', 0], ['system.slice/docker-aa.scope', 0], ['user.slice', 0]]);
    const after = new Map([
        ['system.slice/minecraft.service', 30_000_000],
        ['gh-e2e.slice/gh-runner@gh-e2e.service', 80_000_000],
        ['system.slice/docker-aa.scope', 40_000_000],
        ['user.slice', 100_000],
        ['system.slice/new.service', 9_000_000],
    ]);
    assert.deepEqual(topConsumers(before, after, 10_000, '/gh-e2e.slice'), {
        'system.slice/docker-aa.scope': 4,
        'system.slice/minecraft.service': 3,
    });
});

test('consumers: a slice one level down leaves out its ancestor and lists its siblings', () => {
    const before = new Map([['gh.slice', 0], ['gh.slice/gh-e2e.slice', 0], ['gh.slice/other.slice', 0], ['gh.slicer', 0]]);
    const after = new Map([
        ['gh.slice', 120_000_000],
        ['gh.slice/gh-e2e.slice', 80_000_000],
        ['gh.slice/other.slice', 40_000_000],
        ['gh.slicer', 10_000_000],
    ]);
    assert.deepEqual(topConsumers(before, after, 10_000, '/gh.slice/gh-e2e.slice'), {
        'gh.slice/other.slice': 4,
        'gh.slicer': 1,
    });
    assert.deepEqual(topConsumers(before, after, 10_000, undefined), {
        'gh.slice': 12,
        'gh.slice/gh-e2e.slice': 8,
        'gh.slice/other.slice': 4,
        'gh.slicer': 1,
    });
});

test('the quota cgroup is the nearest with a CPU quota, the top level when none has one', () => {
    const tree = (quotas: Record<string, string>) => (cgroup: string) => quotas[cgroup];
    const own = '/gh.slice/gh-e2e.slice/unit';
    assert.equal(quotaCgroup(own, tree({})), '/gh.slice');
    assert.equal(quotaCgroup(own, tree({ '/gh.slice': 'max 100000\n', [own]: 'max 100000\n' })), '/gh.slice');
    assert.equal(quotaCgroup(own, tree({ [own]: '200000 100000\n', '/gh.slice/gh-e2e.slice': '800000 100000\n' })), own);
    assert.equal(quotaCgroup(own, tree({ '/gh.slice': '1600000 100000\n', '/gh.slice/gh-e2e.slice': '800000 100000\n' })),
        '/gh.slice/gh-e2e.slice', 'the nearest, not the tightest');
    assert.equal(quotaCgroup(own, tree({ '/gh.slice': '400000 100000\n', '/gh.slice/gh-e2e.slice': '800000 100000\n' })),
        '/gh.slice/gh-e2e.slice', 'the nearest even when an ancestor is tighter');
    assert.equal(quotaCgroup('/', tree({})), undefined);
    assert.equal(quotaCgroup(undefined, tree({})), undefined);
});

test('the meta line names the top-level cgroup when the slice is below it', () => {
    assert.equal(hostMetaLine({
        cpus: 24, psi: true, cgroup: '/gh.slice/gh-e2e.slice/unit', slice: '/gh.slice/gh-e2e.slice', sliceQuotaCpus: 8, sliceWeight: 50,
        top: '/gh.slice', topWeight: 100,
    }, 10_000), 'Sampled every 10 s: 24 CPUs visible; slice `/gh.slice/gh-e2e.slice` (quota 8 CPUs, CPUWeight 50); ' +
        'top-level `/gh.slice` (CPUWeight 100); unit `/gh.slice/gh-e2e.slice/unit`.');
    assert.match(hostMetaLine({ cpus: 4, psi: true, slice: '/a.slice/b.slice', top: '/a.slice' }, 0),
        /slice `\/a\.slice\/b\.slice` \(no CPU quota\); top-level `\/a\.slice`\./);
});

function sample(t: number, at: { cpu: number; full?: number; slice: number; sliceWait?: number; periods?: number; throttled?: number; busy: number; load?: number; consumers?: Record<string, number> }): HostSample {
    return {
        t,
        cpu: { someUs: at.cpu, fullUs: at.full ?? 0 },
        memory: { someUs: 0, fullUs: 0 },
        load: [at.load ?? 1, 1, 1],
        host: { busy: at.busy, total: t },
        slice: {
            cpu: { usageUs: at.slice, periods: at.periods ?? 0, throttled: at.throttled ?? 0, throttledUs: 0 },
            pressure: { someUs: at.sliceWait ?? 0 },
        },
        ...(at.consumers ? { consumers: at.consumers } : {}),
    };
}

// t in ms; busy/total in the same unit so busy share is busy/Δt.
const SERIES: HostSample[] = [
    sample(0, { cpu: 0, slice: 0, busy: 0 }),
    sample(10_000, { cpu: 1_000_000, slice: 40_000_000, busy: 5_000, consumers: { 'system.slice/minecraft.service': 2 } }),
    sample(20_000, { cpu: 7_000_000, full: 2_000_000, slice: 60_000_000, sliceWait: 5_000_000, periods: 100, throttled: 0, busy: 14_000, load: 22, consumers: { 'system.slice/minecraft.service': 2, 'system.slice/docker-aa.scope': 6 } }),
    sample(30_000, { cpu: 8_000_000, full: 2_000_000, slice: 100_000_000, sliceWait: 6_000_000, periods: 200, throttled: 50, busy: 20_000, consumers: { 'system.slice/minecraft.service': 4 } }),
];

test('a window is measured from the sample before it to the sample after it, exactly', () => {
    // 12 s → 18 s widens to the 10 s → 20 s interval.
    assert.deepEqual(pressureOver(SERIES, 12_000, 18_000), {
        spanMs: 10_000,
        cpuSomePct: 60,
        cpuFullPct: 20,
        memorySomePct: 0,
        hostBusyPct: 90,
        sliceCpus: 2,
        sliceCpuSomePct: 50,
        sliceThrottledPct: 0,
        load1Max: 22,
        consumers: [{ name: 'system.slice/docker-aa.scope', cpus: 6 }, { name: 'system.slice/minecraft.service', cpus: 2 }],
    });
    const run = pressureOver(SERIES, 0, 30_000);
    assert.equal(run?.spanMs, 30_000);
    assert.equal(run?.cpuSomePct, 26.7);
    assert.equal(run?.sliceThrottledPct, 25);
    assert.deepEqual(run?.consumers, [
        { name: 'system.slice/minecraft.service', cpus: 2.67 },
        { name: 'system.slice/docker-aa.scope', cpus: 2 },
    ]);
    // A window past the last sample still gets the last interval.
    assert.equal(pressureOver(SERIES, 29_000, 45_000)?.spanMs, 10_000);
    assert.equal(pressureOver(SERIES.slice(0, 1), 0, 1), undefined);
    assert.equal(pressureOver(SERIES, 10, 5), undefined);
});

test('medians are per figure, over the windows that have it', () => {
    assert.deepEqual(medianPressure([
        { spanMs: 1, cpuSomePct: 10, sliceCpus: 1 },
        { spanMs: 1, cpuSomePct: 30, sliceCpus: 2 },
        { spanMs: 1, cpuSomePct: 50 },
    ]), { cpuSomePct: 30, sliceCpus: 1.5 });
    assert.equal(medianPressure([]), undefined);
});

function record(over: Partial<HostPressureRecord>): HostPressureRecord {
    return { intervalMs: 10_000, meta: { cpus: 32, psi: true, slice: '/gh-e2e.slice', sliceQuotaCpus: 8 }, samples: SERIES, ...over };
}

test('the reading names the job\'s quota, the host, or neither', () => {
    assert.match(pressureReading(record({ timedOutMedian: { sliceThrottledPct: 40 }, passedMedian: { sliceThrottledPct: 2 } }), 2),
        /own quota starved it.*40% of periods.*2% for the ones that passed/);
    assert.match(pressureReading(record({
        timedOutMedian: { cpuSomePct: 55, sliceCpuSomePct: 48 },
        passedMedian: { cpuSomePct: 6 },
        run: { spanMs: 1, consumers: [{ name: 'system.slice/docker-aa.scope', cpus: 6 }] },
    }), 3), /host starved it.*55% of the time.*6% for the ones that passed.*system\.slice\/docker-aa\.scope 6 CPUs/);
    assert.match(pressureReading(record({ timedOutMedian: { cpuSomePct: 4 } }), 1), /No CPU starvation/);
    assert.match(pressureReading(record({}), 0), /No test timed out/);
    assert.match(pressureReading(record({ meta: { cpus: 2, psi: false } }), 1), /no pressure stall information/);
    assert.match(pressureReading(record({ samples: [] }), 1), /Too few samples/);
});

test('the summary section lists the limits, the comparison and each timed-out test', () => {
    const md = hostPressureMarkdown(record({
        meta: { cpus: 32, psi: true, cgroup: '/gh-e2e.slice/gh-runner@gh-e2e.service', slice: '/gh-e2e.slice', sliceQuotaCpus: 8, sliceWeight: 100, ownWeight: 50, nice: 10 },
        run: pressureOver(SERIES, 0, 30_000),
        timedOutMedian: { cpuSomePct: 60 },
    }), [{ title: 'Hub › walks | home', file: 'hub.spec.ts', pressure: pressureOver(SERIES, 12_000, 18_000) }]);
    assert.match(md, /Sampled every 10 s: 32 CPUs visible; slice `\/gh-e2e\.slice` \(quota 8 CPUs, CPUWeight 100\); unit `\/gh-e2e\.slice\/gh-runner@gh-e2e\.service` \(CPUWeight 50\); nice 10\. 4 samples\./);
    assert.match(md, /\| Host: some task waiting for a CPU \| 26\.7% \| – \| 60% \|/);
    assert.match(md, /\| Hub › walks \\\| home \| hub\.spec\.ts \| 60% \| 50% \| 0% \| 2 \| 90% \| system\.slice\/docker-aa\.scope 6, system\.slice\/minecraft\.service 2 \|/);
});

// ── The sampler over a fake tree ─────────────────────────────────────────

function fakeHost() {
    const root = mkdtempSync(path.join(tmpdir(), 'host-pressure-'));
    const paths = { proc: path.join(root, 'proc'), cgroupRoot: path.join(root, 'cg') };
    const put = (file: string, text: string) => {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text);
    };
    const state = (cpu: number, e2e: number, minecraft: number, docker: number) => {
        put(path.join(paths.proc, 'pressure/cpu'), PSI(cpu, 0));
        put(path.join(paths.proc, 'pressure/memory'), PSI(0, 0));
        put(path.join(paths.proc, 'loadavg'), '12.00 8.00 4.00 3/100 1\n');
        put(path.join(paths.proc, 'stat'), `cpu  ${e2e / 10_000} 0 0 1000 0 0 0 0 0 0\n`);
        put(path.join(paths.cgroupRoot, 'gh-e2e.slice/cpu.stat'), CPU_STAT(e2e, 100, 10));
        put(path.join(paths.cgroupRoot, 'gh-e2e.slice/cpu.pressure'), PSI(cpu / 2, 0));
        put(path.join(paths.cgroupRoot, 'gh-e2e.slice/gh-runner@gh-e2e.service/cpu.stat'), CPU_STAT(e2e));
        put(path.join(paths.cgroupRoot, 'system.slice/minecraft.service/cpu.stat'), CPU_STAT(minecraft));
        put(path.join(paths.cgroupRoot, 'system.slice/docker-0123456789abcdef.scope/cpu.stat'), CPU_STAT(docker));
    };
    put(path.join(paths.proc, 'self/cgroup'), '0::/gh-e2e.slice/gh-runner@gh-e2e.service\n');
    put(path.join(paths.cgroupRoot, 'gh-e2e.slice/cpu.max'), '800000 100000\n');
    put(path.join(paths.cgroupRoot, 'gh-e2e.slice/cpu.weight'), '100\n');
    put(path.join(paths.cgroupRoot, 'gh-e2e.slice/gh-runner@gh-e2e.service/cpu.weight'), '50\n');
    state(0, 0, 0, 0);
    return { paths, state, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('the sampler reads its own slice, its limits and the other cgroups, and keeps counters cumulative', () => {
    const host = fakeHost();
    try {
        const sampler = new HostSampler(host.paths);
        assert.equal(sampler.meta.slice, '/gh-e2e.slice');
        assert.equal(sampler.meta.cgroup, '/gh-e2e.slice/gh-runner@gh-e2e.service');
        assert.equal(sampler.meta.sliceQuotaCpus, 8);
        assert.equal(sampler.meta.sliceWeight, 100);
        assert.equal(sampler.meta.ownWeight, 50);
        assert.equal(sampler.meta.psi, true);
        assert.equal(sampler.meta.top, undefined, 'the slice is the top level');
        assert.equal(sampler.meta.topWeight, undefined);
        const first = sampler.sample(1_000);
        assert.equal(first.consumers, undefined, 'nothing to compare the first sample with');
        host.state(2_000_000, 60_000_000, 30_000_000, 50_000_000);
        const second = sampler.sample(11_000);
        assert.deepEqual(second.cpu, { someUs: 2_000_000, fullUs: 0 });
        assert.deepEqual(second.slice?.cpu, { usageUs: 60_000_000, periods: 100, throttled: 10, throttledUs: 10_000 });
        assert.deepEqual(second.slice?.pressure, { someUs: 1_000_000, fullUs: 0 });
        assert.deepEqual(second.load, [12, 8, 4]);
        assert.deepEqual(second.consumers, { 'system.slice/docker-0123456789ab.scope': 5, 'system.slice/minecraft.service': 3 });
        assert.equal(pressureOver(sampler.samples, 1_000, 11_000)?.sliceCpus, 6);
    } finally {
        host.cleanup();
    }
});

test('the sampler takes the nearest quota-carrying cgroup as its slice and reports the top level apart', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'host-pressure-nested-'));
    const paths = { proc: path.join(root, 'proc'), cgroupRoot: path.join(root, 'cg') };
    const put = (file: string, text: string) => {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text);
    };
    const cg = (relative: string, file: string, text: string) => put(path.join(paths.cgroupRoot, relative, file), text);
    const state = (job: number, periods: number, throttled: number, other: number) => {
        put(path.join(paths.proc, 'pressure/cpu'), PSI(job / 10, 0));
        put(path.join(paths.proc, 'pressure/memory'), PSI(0, 0));
        cg('gh.slice', 'cpu.stat', CPU_STAT(job + other));
        cg('gh.slice/gh-e2e.slice', 'cpu.stat', CPU_STAT(job, periods, throttled));
        cg('gh.slice/gh-e2e.slice', 'cpu.pressure', PSI(job / 20, 0));
        cg('gh.slice/gh-e2e.slice/unit', 'cpu.stat', CPU_STAT(job));
        cg('gh.slice/other.slice', 'cpu.stat', CPU_STAT(other));
    };
    try {
        put(path.join(paths.proc, 'self/cgroup'), '0::/gh.slice/gh-e2e.slice/unit\n');
        cg('gh.slice', 'cpu.max', 'max 100000\n');
        cg('gh.slice', 'cpu.weight', '100\n');
        cg('gh.slice/gh-e2e.slice', 'cpu.max', '800000 100000\n');
        cg('gh.slice/gh-e2e.slice', 'cpu.weight', '50\n');
        cg('gh.slice/gh-e2e.slice/unit', 'cpu.max', 'max 100000\n');
        state(0, 0, 0, 0);
        const sampler = new HostSampler(paths);
        assert.equal(sampler.meta.cgroup, '/gh.slice/gh-e2e.slice/unit');
        assert.equal(sampler.meta.slice, '/gh.slice/gh-e2e.slice');
        assert.equal(sampler.meta.sliceQuotaCpus, 8);
        assert.equal(sampler.meta.sliceWeight, 50);
        assert.equal(sampler.meta.top, '/gh.slice');
        assert.equal(sampler.meta.topWeight, 100);
        sampler.sample(1_000);
        state(70_000_000, 100, 40, 30_000_000);
        const second = sampler.sample(11_000);
        assert.deepEqual(second.slice?.cpu, { usageUs: 70_000_000, periods: 100, throttled: 40, throttledUs: 40_000 });
        const consumers = Object.keys(second.consumers ?? {});
        assert.ok(!consumers.includes('gh.slice'), 'the ancestor holds the job\'s own CPU');
        assert.ok(!consumers.includes('gh.slice/gh-e2e.slice'), 'the job\'s own slice');
        assert.deepEqual(second.consumers, { 'gh.slice/other.slice': 3 });
        const window = pressureOver(sampler.samples, 1_000, 11_000);
        assert.equal(window?.sliceThrottledPct, 40);
        assert.equal(window?.sliceCpus, 7);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the sampler survives a host with none of it', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'host-pressure-empty-'));
    try {
        const sampler = new HostSampler({ proc: path.join(root, 'proc'), cgroupRoot: path.join(root, 'cg') });
        assert.equal(sampler.meta.psi, false);
        assert.equal(sampler.meta.slice, undefined);
        assert.deepEqual(sampler.sample(5), { t: 5 });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// ── The reporter carries it ──────────────────────────────────────────────

test('the reporter tags a timed-out test with its window and leaves an assertion failure alone', async () => {
    const host = fakeHost();
    const dir = mkdtempSync(path.join(tmpdir(), 'suite-budget-host-'));
    const saved = { ...process.env };
    process.env['GITHUB_STEP_SUMMARY'] = path.join(dir, 'summary.md');
    process.env['PLAYWRIGHT_HTML_OUTPUT_DIR'] = path.join(dir, 'report');
    process.env['PMD_E2E_HOST_SAMPLE_SEC'] = '10';
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
    try {
        const reporter = new SuiteBudgetReporter({ hostSampler: new HostSampler(host.paths) });
        const test = (id: string, title: string) =>
            ({ id, title, parent: { type: 'file', title: 'hub.spec.ts' }, location: { file: '/app/e2e/tests/hub.spec.ts', line: 1, column: 1 } });
        const slow = test('a', 'walks home');
        const wrong = test('b', 'counts coins');
        const quick = test('c', 'opens the bag');
        reporter.onBegin({ rootDir: '/app/e2e/tests', configFile: '/app/e2e/playwright.config.ts', reporter: [['html', {}]] } as never,
            { allTests: () => [slow, wrong, quick] } as never);
        reporter.onTestBegin(quick as never);
        host.state(100_000, 20_000_000, 0, 0);
        mock.timers.tick(10_000); // a quiet interval
        reporter.onTestEnd(quick as never, { status: 'passed', duration: 10_000 } as never);
        reporter.onTestBegin(slow as never);
        reporter.onTestBegin(wrong as never);
        host.state(8_100_000, 40_000_000, 30_000_000, 60_000_000);
        mock.timers.tick(10_000); // a starved one
        reporter.onTestEnd(slow as never, { status: 'failed', duration: 10_000, errors: [{ message: 'page.waitForFunction: Timeout 30000ms exceeded.' }] } as never);
        reporter.onTestEnd(wrong as never, { status: 'failed', duration: 10_000, errors: [{ message: 'expect(received).toBe(expected)' }] } as never);
        await reporter.onEnd({ status: 'failed' } as never);

        const json = JSON.parse(readFileSync(path.join(dir, 'report', TIMINGS_FILE), 'utf8'));
        const byTitle = Object.fromEntries(json.tests.map((t: { title: string }) => [t.title, t]));
        assert.equal(byTitle['walks home'].timedOut, true);
        assert.equal(byTitle['walks home'].pressure.cpuSomePct, 80);
        assert.equal(byTitle['walks home'].pressure.sliceCpus, 2);
        assert.deepEqual(byTitle['walks home'].pressure.consumers, [
            { name: 'system.slice/docker-0123456789ab.scope', cpus: 6 },
            { name: 'system.slice/minecraft.service', cpus: 3 },
        ]);
        assert.equal(byTitle['counts coins'].timedOut, undefined);
        assert.equal(byTitle['counts coins'].pressure, undefined);
        assert.equal(byTitle['opens the bag'].pressure, undefined);
        assert.equal(json.host.intervalMs, 10_000);
        assert.equal(json.host.samples.length, 4, 'construction, two ticks and onEnd');
        assert.equal(json.host.passedMedian.cpuSomePct, 1);
        assert.equal(json.host.timedOutMedian.cpuSomePct, 80);
        const summary = readFileSync(path.join(dir, 'summary.md'), 'utf8');
        assert.match(summary, /### Host CPU pressure/);
        assert.match(summary, /\*\*The host starved it\*\*: tasks waited for a CPU 80% of the time/);
        assert.match(summary, /\| walks home \| hub\.spec\.ts \| 80% \|/);
    } finally {
        mock.timers.reset();
        process.env = saved;
        host.cleanup();
        rmSync(dir, { recursive: true, force: true });
    }
});
