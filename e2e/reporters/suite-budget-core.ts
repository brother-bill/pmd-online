/**
 * The arithmetic behind `suite-budget.ts`, with no Playwright import.
 *
 * Everything that decides something (is the run over budget, what the
 * annotation says, which tests are slowest, what the step summary looks
 * like, where the HTML report lives) is here, so the unit spec in
 * `scripts/e2e-suite-budget.spec.ts` can run it under plain node. The
 * reporter itself only feeds it Playwright's events and writes the results.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { hostPressureMarkdown, type HostPressureRecord, type WindowPressure } from './host-pressure-core';

/** Overridden by `PMD_E2E_BUDGET_MIN`; see `budgetMinutes`. */
export const DEFAULT_BUDGET_MINUTES = 20;

/**
 * build-sites-site.yml kills the e2e job at this many minutes (run
 * 38877084250). Quoted in the warning and the summary so whoever reads either
 * knows how close the run came.
 */
export const JOB_LIMIT_MINUTES = 60;

/**
 * What the job spends before `playwright test` starts: checkout, install,
 * contracts, the library build, the app's own e2e build (`e2e:build`, its
 * own step since 2026-11-03; it was inside Playwright's webServer before),
 * and the browser install and apt steps on a GitHub-hosted runner. They run
 * outside Playwright, so nothing here can measure them; this is an
 * allowance, not a reading. The whole setup, e2e build included, took ~4-6
 * minutes a job (deploy/github/README.md, "pmd-online's suite in parts").
 * Raise it if a run's step list shows them taking longer.
 */
export const PRE_PLAYWRIGHT_MINUTES = 10;

/**
 * Left on the job's clock after Playwright gives up: stopping the workers,
 * every reporter's `onEnd` (the HTML report is the slow one), and the
 * workflow's upload of that report and the traces.
 */
export const UPLOAD_MARGIN_MINUTES = 5;

/**
 * Playwright's `globalTimeout` under CI, in minutes (playwright.config.ts).
 *
 * Run 39024848147 was cancelled at the job limit, so `onEnd` never ran and
 * the upload, gated on `!cancelled()`, was skipped: no report, no traces, no
 * timings. With this, Playwright stops first, runs every reporter's `onEnd`
 * and exits non-zero, so the step FAILS instead and the upload still runs.
 *
 * Playwright 1.60 starts this clock before the webServer plugin's setup
 * (`runTasks` takes its deadline before the first task), so the webServer's
 * start is inside it, and is the `setupMs` the timings record. Since
 * 2026-11-03 that is http-server's start alone: the e2e build is a step of
 * its own before Playwright, counted in PRE_PLAYWRIGHT_MINUTES.
 */
export const CI_GLOBAL_TIMEOUT_MINUTES = JOB_LIMIT_MINUTES - PRE_PLAYWRIGHT_MINUTES - UPLOAD_MARGIN_MINUTES;

/** Playwright's overall status when `globalTimeout` stopped the run. */
export const TIMED_OUT_STATUS = 'timedout';

export const SLOWEST_TESTS_SHOWN = 15;
export const SLOWEST_FILES_SHOWN = 10;

/** The file `onEnd` writes into the HTML report's folder. */
export const TIMINGS_FILE = 'e2e-timings.json';

export interface TestTiming {
    /** Describe titles and the test title, joined with ' › '. */
    title: string;
    /** Relative to the suite's `testDir`, '/'-separated. */
    file: string;
    /** The last attempt's status: passed, failed, timedOut, skipped, interrupted. */
    status: string;
    /** Every attempt's duration added up, retries included. */
    durationMs: number;
    /**
     * Page boots this test was served, every attempt's added up. A boot runs
     * on its fixture's own timeout, so Playwright leaves it out of
     * `durationMs`; this is where it went. Absent when there was none.
     */
    bootMs?: number;
    /**
     * The last attempt ran out of time (`timedOut`, or an expect, wait or
     * locator timeout) rather than failing an assertion. Absent otherwise.
     */
    timedOut?: true;
    /**
     * The host's CPU and memory pressure over that attempt's window, from
     * the samples in `host`. Only on a test that timed out.
     */
    pressure?: WindowPressure;
}

/** A test the run reached `onEnd` without a result for. */
export interface UnfinishedTest {
    title: string;
    file: string;
    /** It had begun when the run stopped, so it was cut off mid-test. */
    started: boolean;
}

export interface FileTiming {
    file: string;
    tests: number;
    /**
     * The sum of its tests' durations: busy time, not wall time. Under
     * `fullyParallel` a file's tests can run side by side on several workers.
     */
    durationMs: number;
}

export interface SuiteTimings {
    budgetMs: number;
    /** Wall clock from `onBegin` to `onEnd`. */
    totalMs: number;
    /** Wall clock before `onBegin`: the webServer's start and global setup. */
    setupMs: number;
    overBudget: boolean;
    /** Playwright's overall status: passed, failed, timedout, interrupted. */
    status: string;
    /** The config's `globalTimeout`; 0 means none (every local run). */
    globalTimeoutMs: number;
    /** Slowest first. */
    tests: TestTiming[];
    /** Slowest first. */
    files: FileTiming[];
    /**
     * Every test in the run with no result by `onEnd`, by file then title.
     * Empty unless the run was stopped early (the whole-run timeout, Ctrl-C).
     */
    notRun: UnfinishedTest[];
    /**
     * The host's pressure, sampled through the run (`host-pressure-core.ts`):
     * the whole run, the passed and the timed-out tests' medians, and every
     * sample. Absent when sampling was off (`PMD_E2E_HOST_SAMPLE_SEC=0`).
     */
    host?: HostPressureRecord;
}

/**
 * The annotation `e2e/helpers/fixtures.ts` adds to a test for each page boot
 * done on a fixture's own clock (the worker's first, a recycle, a recovery).
 * `description` is `<reason> <ms>ms`.
 */
export const BOOT_ANNOTATION = 'pmd-boot';

export function bootAnnotation(reason: string, ms: number): { type: string; description: string } {
    return { type: BOOT_ANNOTATION, description: `${reason} ${Math.round(ms)}ms` };
}

/** The boot time a test's annotations record; 0 when there was none. */
export function bootMsOf(annotations: readonly { type: string; description?: string }[]): number {
    let total = 0;
    for (const a of annotations) {
        if (a.type !== BOOT_ANNOTATION) continue;
        const ms = /(\d+)ms$/.exec(a.description ?? '');
        if (ms) total += Number(ms[1]);
    }
    return total;
}

/**
 * The budget in minutes: `PMD_E2E_BUDGET_MIN` when it is a positive number,
 * otherwise the default. A typo falls back rather than switching the check
 * off, which is the failure nobody would notice.
 */
export function budgetMinutes(env: Record<string, string | undefined>): number {
    const raw = env['PMD_E2E_BUDGET_MIN']?.trim();
    const minutes = raw ? Number(raw) : NaN;
    return Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_BUDGET_MINUTES;
}

export function isOverBudget(elapsedMs: number, budgetMs: number): boolean {
    return elapsedMs > budgetMs;
}

/** `42.3s` under a minute, `3m 07s` from there on. */
export function formatDuration(ms: number): string {
    const seconds = Math.max(0, ms) / 1000;
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    const whole = Math.round(seconds);
    return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
}

/** `20` → `20m`, `7.5` → `7.5m`. */
function formatMinutes(minutes: number): string {
    return `${Number(minutes.toFixed(2))}m`;
}

/**
 * A GitHub workflow command's message, escaped the way the runner unescapes
 * it: a raw newline would end the annotation at the first line.
 */
function escapeAnnotationData(text: string): string {
    return text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/**
 * The one live annotation. It names the files that have cost the most so
 * far because a run killed at the job limit never reaches `onEnd`, so this
 * line may be the only timing evidence the run leaves.
 */
export function budgetWarning(input: {
    elapsedMs: number;
    budgetMs: number;
    finished: number;
    total: number;
    slowestFiles: readonly FileTiming[];
}): string {
    const slowest = input.slowestFiles.slice(0, 3)
        .map(f => `${f.file} ${formatDuration(f.durationMs)}`)
        .join(', ');
    const message =
        `pmd-online e2e has run ${formatDuration(input.elapsedMs)}, past its ` +
        `${formatMinutes(input.budgetMs / 60_000)} budget, with ${input.finished} of ` +
        `${input.total} tests finished. build-sites-site.yml kills the job at ` +
        `${JOB_LIMIT_MINUTES}m.` +
        (slowest ? ` Slowest files so far: ${slowest}.` : '');
    return `::warning title=pmd-online e2e budget::${escapeAnnotationData(message)}`;
}

/** Slowest first; ties by file then title, so the order is stable. */
export function rankTests(tests: readonly TestTiming[]): TestTiming[] {
    return [...tests].sort((a, b) =>
        b.durationMs - a.durationMs || a.file.localeCompare(b.file) || a.title.localeCompare(b.title));
}

/** Per-file totals, slowest first; ties by file name. */
export function rankFiles(tests: readonly TestTiming[]): FileTiming[] {
    const byFile = new Map<string, FileTiming>();
    for (const t of tests) {
        const entry = byFile.get(t.file) ?? { file: t.file, tests: 0, durationMs: 0 };
        entry.tests += 1;
        entry.durationMs += t.durationMs;
        byFile.set(t.file, entry);
    }
    return [...byFile.values()].sort((a, b) => b.durationMs - a.durationMs || a.file.localeCompare(b.file));
}

export function suiteTimings(input: {
    budgetMs: number;
    totalMs: number;
    setupMs: number;
    status: string;
    globalTimeoutMs?: number;
    tests: readonly TestTiming[];
    notRun?: readonly UnfinishedTest[];
    host?: HostPressureRecord;
}): SuiteTimings {
    const timings: SuiteTimings = {
        budgetMs: input.budgetMs,
        totalMs: input.totalMs,
        setupMs: input.setupMs,
        overBudget: isOverBudget(input.totalMs, input.budgetMs),
        status: input.status,
        globalTimeoutMs: input.globalTimeoutMs ?? 0,
        tests: rankTests(input.tests),
        files: rankFiles(input.tests),
        notRun: [...(input.notRun ?? [])].sort((a, b) => a.file.localeCompare(b.file) || a.title.localeCompare(b.title)),
    };
    if (input.host) timings.host = input.host;
    return timings;
}

/** A table cell: a pipe would split it, a newline would end the row. */
function cell(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*[\r\n]+\s*/g, ' ');
}

function statusCounts(tests: readonly TestTiming[]): string {
    const counts = new Map<string, number>();
    for (const t of tests) counts.set(t.status, (counts.get(t.status) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([s, n]) => `${n} ${s}`).join(', ');
}

/**
 * The paragraph that leads a timed-out summary: whoever opens it is asking
 * why the step failed, and the slowest-test tables do not say.
 */
function timedOutNotice(timings: SuiteTimings): string {
    const limit = timings.globalTimeoutMs > 0 ? ` (\`globalTimeout\`, ${formatDuration(timings.globalTimeoutMs)})` : '';
    const ran = timings.tests.length;
    const total = ran + timings.notRun.length;
    const where = total === 0
        ? 'before the first test began, during the web-server build or global setup'
        : `with ${ran} of ${total} tests finished and ${timings.notRun.length} not run`;
    return `**The run was cut short by the whole-run timeout**${limit}, ${where}. ` +
        `Playwright stopped it so this report and the traces upload before the job's ${JOB_LIMIT_MINUTES}m limit ` +
        'cancels the job; the step fails instead.';
}

/** The block `onEnd` appends to `$GITHUB_STEP_SUMMARY`. */
export function summaryMarkdown(timings: SuiteTimings): string {
    const budget = formatMinutes(timings.budgetMs / 60_000);
    const verdict = timings.overBudget
        ? `**over budget** by ${formatDuration(timings.totalMs - timings.budgetMs)}`
        : `within budget, ${formatDuration(timings.budgetMs - timings.totalMs)} to spare`;
    const tests = timings.tests.slice(0, SLOWEST_TESTS_SHOWN);
    const booted = timings.tests.filter(t => t.bootMs);
    const bootMs = booted.reduce((sum, t) => sum + (t.bootMs ?? 0), 0);
    const files = timings.files.slice(0, SLOWEST_FILES_SHOWN);
    const timedOut = timings.status === TIMED_OUT_STATUS;
    const notRun = timings.notRun.length === 0 ? [] : [
        `### ${timings.notRun.length} tests that did not run`,
        '',
        '| # | Test | File | When the run stopped |',
        '|---:|---|---|---|',
        ...timings.notRun.map((t, i) =>
            `| ${i + 1} | ${cell(t.title)} | ${cell(t.file)} | ${t.started ? 'running, cut off' : 'not started'} |`),
        '',
    ];
    const lines = [
        '## pmd-online e2e timings',
        '',
        ...(timedOut ? [timedOutNotice(timings), ''] : []),
        `**${formatDuration(timings.totalMs)}** against a **${budget}** budget: ${verdict}. ` +
            `The job limit is ${JOB_LIMIT_MINUTES}m.`,
        '',
        `${timings.tests.length} tests (${statusCounts(timings.tests) || 'none ran'}); Playwright status ${timings.status}. ` +
            `${formatDuration(timings.setupMs)} of web-server build and global setup came before the first test ` +
            'and is not counted against the budget.',
        '',
        `${booted.length} tests were served a page boot, ${formatDuration(bootMs)} in all. ` +
            'A boot runs on its own fixture timeout and is not in the durations below.',
        '',
        `### ${tests.length} slowest tests`,
        '',
        '| # | Test | File | Status | Duration |',
        '|---:|---|---|---|---:|',
        ...tests.map((t, i) =>
            `| ${i + 1} | ${cell(t.title)} | ${cell(t.file)} | ${t.status} | ${formatDuration(t.durationMs)} |`),
        '',
        `### ${files.length} slowest files`,
        '',
        '| # | File | Tests | Total |',
        '|---:|---|---:|---:|',
        ...files.map((f, i) =>
            `| ${i + 1} | ${cell(f.file)} | ${f.tests} | ${formatDuration(f.durationMs)} |`),
        '',
        ...notRun,
        ...(timings.host ? [hostPressureMarkdown(timings.host, timings.tests.filter(t => t.timedOut)), ''] : []),
        `Every test is in \`${TIMINGS_FILE}\` inside the playwright-report artifact.`,
        '',
    ];
    return lines.join('\n');
}

/**
 * Where the HTML reporter writes, resolved the way Playwright 1.60's
 * `HtmlReporter` resolves it: `PLAYWRIGHT_HTML_OUTPUT_DIR` (or the older
 * `PLAYWRIGHT_HTML_REPORT`) first, then the reporter's `outputFolder` option
 * against the config's folder, then `playwright-report` beside the nearest
 * package.json above the config — `apps/pmd-online/playwright-report` here,
 * which is the path build-sites-site.yml uploads.
 */
export function htmlReportFolder(input: {
    env: Record<string, string | undefined>;
    configDir: string;
    outputFolder?: string;
    cwd: string;
    fileExists?: (file: string) => boolean;
}): string {
    const fromEnv = input.env['PLAYWRIGHT_HTML_OUTPUT_DIR'] || input.env['PLAYWRIGHT_HTML_REPORT'];
    if (fromEnv) return path.resolve(input.cwd, fromEnv);
    if (input.outputFolder) return path.resolve(input.configDir, input.outputFolder);
    const exists = input.fileExists ?? existsSync;
    for (let dir = path.resolve(input.configDir); ; dir = path.dirname(dir)) {
        if (exists(path.join(dir, 'package.json'))) return path.join(dir, 'playwright-report');
        if (path.dirname(dir) === dir) return path.resolve(input.cwd, 'playwright-report');
    }
}
