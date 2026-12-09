/**
 * A wall-clock budget for the whole suite, and where the time went.
 *
 * build-sites-site.yml gives pmd-online's e2e job 60 minutes and run
 * 38877084250 was killed at 60. A suite only gets there one slow spec at a
 * time, so this makes the growth visible long before the limit:
 *
 *   - LIVE: the moment the run passes its budget (20 minutes from `onBegin`,
 *     `PMD_E2E_BUDGET_MIN` to change it) it prints ONE
 *     `::warning title=pmd-online e2e budget::` annotation. It is printed then
 *     and not at the end on purpose: a job killed at the limit never reaches
 *     `onEnd`, and the annotation still shows on the run.
 *   - `onEnd` writes `e2e-timings.json` (every test's duration, file and
 *     status, the page boots it was served as `bootMs`, plus per-file totals) into the HTML report's folder, so it rides
 *     in the playwright-report artifact the workflow already uploads.
 *   - `onEnd` appends the total against the budget, the slowest tests and the
 *     slowest files to `$GITHUB_STEP_SUMMARY` when that is set.
 *   - From its construction (before the webServer starts) to `onEnd` it
 *     samples the host's CPU and memory pressure every 10 s
 *     (`host-pressure.ts`, `PMD_E2E_HOST_SAMPLE_SEC`, 0 for off). The
 *     samples go into `e2e-timings.json` under `host`, every test that ran
 *     out of time carries the pressure in its own window, and the summary
 *     sets the timed-out tests against the passed ones: was the host
 *     starving the run when those specs missed?
 *   - Under CI the config's `globalTimeout` (`CI_GLOBAL_TIMEOUT_MINUTES`) stops
 *     the run before the job limit does, so `onEnd` still runs. Its status is
 *     then `timedout`: the summary leads with that, and both it and the
 *     timings file list the tests that never got a result.
 *
 * ORDER MATTERS in playwright.config.ts: this goes AFTER `html`. Reporters'
 * `onEnd` run one at a time in list order, and the HTML reporter empties its
 * folder at the start of its own `onEnd` — so a timings file written before
 * it would be deleted. `scripts/playwright-ci-policy.test.mjs` holds the order.
 *
 * The decisions live in `suite-budget-core.ts`, unit-tested under plain node
 * by `scripts/e2e-suite-budget.spec.ts`; this file only listens and writes.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { HostSampler } from './host-pressure';
import {
    hostSampleSeconds,
    isTimeoutFailure,
    medianPressure,
    pressureOver,
    type HostPressureRecord,
    type WindowPressure,
} from './host-pressure-core';
import {
    budgetMinutes,
    budgetWarning,
    bootMsOf,
    htmlReportFolder,
    isOverBudget,
    rankFiles,
    suiteTimings,
    summaryMarkdown,
    TIMINGS_FILE,
    type TestTiming,
    type UnfinishedTest,
} from './suite-budget-core';

/** setTimeout's ceiling; a budget beyond it would fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export default class SuiteBudgetReporter implements Reporter {
    private readonly budgetMs = budgetMinutes(process.env) * 60_000;
    /**
     * Playwright builds its reporters before the webServer starts and global
     * setup runs, so the gap from here to `onBegin` is that setup.
     */
    private readonly createdAt = Date.now();
    private beganAt = 0;
    private totalTests = 0;
    private config?: FullConfig;
    private suite?: Suite;
    private readonly started = new Set<string>();
    private timer?: ReturnType<typeof setTimeout>;
    private warned = false;
    private readonly timings = new Map<string, TestTiming>();
    /** When each test's latest attempt began, and its window once it ended. */
    private readonly attemptStart = new Map<string, number>();
    private readonly windows = new Map<string, { start: number; end: number }>();
    private readonly sampleSeconds = hostSampleSeconds(process.env);
    private readonly host?: HostSampler;

    /**
     * Playwright passes the config's reporter options here; a spec passes
     * a `HostSampler` over a fake tree instead of the real one.
     */
    constructor(options: { hostSampler?: HostSampler } = {}) {
        if (options.hostSampler) this.host = options.hostSampler;
        else if (this.sampleSeconds > 0) this.host = new HostSampler();
        this.host?.start(this.sampleSeconds);
    }

    /** It prints one line in a whole run; `list`/`line` keep the terminal. */
    printsToStdio(): boolean {
        return false;
    }

    /**
     * A whole-run timeout during the webServer's start still lands here:
     * Playwright 1.60's InternalReporter calls `onBegin` with an empty root
     * suite just before `onEnd` when the run never began.
     */
    onBegin(config: FullConfig, suite: Suite): void {
        this.beganAt = Date.now();
        this.config = config;
        this.suite = suite;
        this.totalTests = suite.allTests().length;
        this.timer = setTimeout(() => this.warnOnce(), Math.min(this.budgetMs, MAX_TIMER_MS));
        this.timer.unref();
    }

    onTestBegin(test: TestCase): void {
        this.started.add(test.id);
        this.attemptStart.set(test.id, Date.now());
    }

    onTestEnd(test: TestCase, result: TestResult): void {
        const entry = this.timings.get(test.id) ?? {
            title: testTitle(test),
            file: this.relativeFile(test.location.file),
            status: result.status,
            durationMs: 0,
        };
        entry.status = result.status;
        entry.durationMs += result.duration;
        const end = Date.now();
        // A boot on its fixture's own clock is outside `duration`, so the
        // window runs from the attempt's begin, not from end minus duration.
        this.windows.set(test.id, { start: this.attemptStart.get(test.id) ?? end - result.duration, end });
        const errors = (result.errors ?? []).map(e => e.message ?? '');
        if (isTimeoutFailure(result.status, errors)) entry.timedOut = true;
        else delete entry.timedOut;
        const bootMs = bootMsOf(result.annotations ?? []);
        if (bootMs) entry.bootMs = (entry.bootMs ?? 0) + bootMs;
        this.timings.set(test.id, entry);
    }

    async onEnd(result: FullResult): Promise<void> {
        clearTimeout(this.timer);
        const totalMs = Date.now() - this.beganAt;
        // The timer and onEnd can be due on the same turn of the loop.
        if (isOverBudget(totalMs, this.budgetMs)) this.warnOnce();

        const host = this.hostRecord();
        const timings = suiteTimings({
            budgetMs: this.budgetMs,
            totalMs,
            setupMs: this.beganAt - this.createdAt,
            status: result.status,
            globalTimeoutMs: this.config?.globalTimeout ?? 0,
            tests: [...this.timings.values()],
            notRun: this.notRun(),
            host,
        });

        const folder = this.reportFolder();
        mkdirSync(folder, { recursive: true });
        writeFileSync(path.join(folder, TIMINGS_FILE), `${JSON.stringify(timings, null, 2)}\n`);

        const summary = process.env['GITHUB_STEP_SUMMARY'];
        if (summary) appendFileSync(summary, summaryMarkdown(timings));
    }

    /**
     * Stops the sampler and measures each window: every timed-out test's
     * own, and the medians the summary compares.
     */
    private hostRecord(): HostPressureRecord | undefined {
        const host = this.host;
        if (!host) return undefined;
        host.stop();
        const samples = host.samples;
        const passed: WindowPressure[] = [];
        const timedOut: WindowPressure[] = [];
        for (const [id, entry] of this.timings) {
            const window = this.windows.get(id);
            const pressure = window && pressureOver(samples, window.start, window.end);
            if (!pressure) continue;
            if (entry.timedOut) {
                entry.pressure = pressure;
                timedOut.push(pressure);
            } else if (entry.status === 'passed') {
                passed.push(pressure);
            }
        }
        const record: HostPressureRecord = {
            intervalMs: host.intervalMs,
            meta: host.meta,
            samples,
        };
        const run = samples.length > 1 ? pressureOver(samples, samples[0].t, samples[samples.length - 1].t) : undefined;
        if (run) record.run = run;
        const passedMedian = medianPressure(passed);
        if (passedMedian) record.passedMedian = passedMedian;
        const timedOutMedian = medianPressure(timedOut);
        if (timedOutMedian) record.timedOutMedian = timedOutMedian;
        return record;
    }

    private warnOnce(): void {
        if (this.warned) return;
        this.warned = true;
        // Leading newline: a workflow command only counts at the start of a line.
        process.stdout.write(`\n${budgetWarning({
            elapsedMs: Date.now() - this.beganAt,
            budgetMs: this.budgetMs,
            finished: this.timings.size,
            total: this.totalTests,
            slowestFiles: rankFiles([...this.timings.values()]),
        })}\n`);
    }

    /** The run's tests with no result yet: everything a stopped run left. */
    private notRun(): UnfinishedTest[] {
        return (this.suite?.allTests() ?? [])
            .filter(test => !this.timings.has(test.id))
            .map(test => ({
                title: testTitle(test),
                file: this.relativeFile(test.location.file),
                started: this.started.has(test.id),
            }));
    }

    private relativeFile(file: string): string {
        const root = this.config?.rootDir;
        return (root ? path.relative(root, file) : path.basename(file)).split(path.sep).join('/');
    }

    private reportFolder(): string {
        const config = this.config;
        const configDir = config?.configFile ? path.dirname(config.configFile) : (config?.rootDir ?? process.cwd());
        const html = config?.reporter.find(([name]) => name === 'html');
        const outputFolder: unknown = (html?.[1] as { outputFolder?: unknown } | undefined)?.outputFolder;
        return htmlReportFolder({
            env: process.env,
            configDir,
            outputFolder: typeof outputFolder === 'string' ? outputFolder : undefined,
            cwd: process.cwd(),
        });
    }
}

/** Describe titles down to the test's own, without project or file. */
function testTitle(test: TestCase): string {
    const titles = [test.title];
    for (let suite: Suite | undefined = test.parent; suite?.type === 'describe'; suite = suite.parent) {
        titles.unshift(suite.title);
    }
    return titles.join(' › ');
}
