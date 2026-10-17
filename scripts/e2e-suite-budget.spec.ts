/**
 * The e2e suite budget reporter (e2e/reporters/suite-budget.ts), under plain
 * node: its pure core, then the reporter itself driven by hand-built
 * Playwright events, because fleet jobs cannot run Playwright and the first
 * real run is CI's. Run with `pnpm run test:dir scripts`.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import SuiteBudgetReporter from '../e2e/reporters/suite-budget.ts';
import {
    BOOT_ANNOTATION,
    bootAnnotation,
    bootMsOf,
    budgetMinutes,
    budgetWarning,
    DEFAULT_BUDGET_MINUTES,
    formatDuration,
    htmlReportFolder,
    isOverBudget,
    rankFiles,
    rankTests,
    suiteTimings,
    summaryMarkdown,
    TIMINGS_FILE,
    type TestTiming,
} from '../e2e/reporters/suite-budget-core.ts';

const MIN = 60_000;

function timing(file: string, title: string, durationMs: number, status = 'passed'): TestTiming {
    return { file, title, durationMs, status };
}

test('the budget is 20 minutes unless PMD_E2E_BUDGET_MIN is a positive number', () => {
    assert.equal(DEFAULT_BUDGET_MINUTES, 20);
    assert.equal(budgetMinutes({}), 20);
    assert.equal(budgetMinutes({ PMD_E2E_BUDGET_MIN: '35' }), 35);
    assert.equal(budgetMinutes({ PMD_E2E_BUDGET_MIN: ' 7.5 ' }), 7.5);
    for (const typo of ['', '0', '-5', 'twenty', 'NaN', 'Infinity']) {
        assert.equal(budgetMinutes({ PMD_E2E_BUDGET_MIN: typo }), 20, typo);
    }
});

test('over budget means past it, not at it', () => {
    assert.equal(isOverBudget(20 * MIN, 20 * MIN), false);
    assert.equal(isOverBudget(20 * MIN + 1, 20 * MIN), true);
});

test('durations read as seconds under a minute and m/ss above', () => {
    assert.equal(formatDuration(0), '0.0s');
    assert.equal(formatDuration(42_340), '42.3s');
    assert.equal(formatDuration(59_940), '59.9s');
    assert.equal(formatDuration(60_000), '1m 00s');
    assert.equal(formatDuration(187_400), '3m 07s');
    assert.equal(formatDuration(61 * MIN), '61m 00s');
    assert.equal(formatDuration(-5), '0.0s');
});

test('the live warning is one GitHub annotation line naming the slowest files', () => {
    const line = budgetWarning({
        elapsedMs: 20 * MIN + 400,
        budgetMs: 20 * MIN,
        finished: 41,
        total: 95,
        slowestFiles: rankFiles([
            timing('a.spec.ts', 'a', 1 * MIN), timing('b.spec.ts', 'b', 4 * MIN),
            timing('c.spec.ts', 'c', 2 * MIN), timing('d.spec.ts', 'd', 3 * MIN),
        ]),
    });
    assert.match(line, /^::warning title=pmd-online e2e budget::/);
    assert.ok(!line.includes('\n'));
    assert.match(line, /has run 20m 00s, past its 20m budget, with 41 of 95 tests finished/);
    assert.match(line, /kills the job at 60m/);
    assert.match(line, /Slowest files so far: b\.spec\.ts 4m 00s, d\.spec\.ts 3m 00s, c\.spec\.ts 2m 00s\.$/);
});

test('the warning escapes what would break a workflow command', () => {
    const line = budgetWarning({
        elapsedMs: 21 * MIN, budgetMs: 7.5 * MIN, finished: 0, total: 1,
        slowestFiles: [{ file: '100%\nodd.spec.ts', tests: 1, durationMs: 1000 }],
    });
    assert.ok(!line.includes('\n'));
    assert.match(line, /past its 7\.5m budget/);
    assert.match(line, /100%25%0Aodd\.spec\.ts/);
    // Nothing finished yet: no empty "slowest" clause.
    assert.ok(!budgetWarning({ elapsedMs: 21 * MIN, budgetMs: 20 * MIN, finished: 0, total: 9, slowestFiles: [] })
        .includes('Slowest'));
});

test('tests rank slowest first, ties broken by file then title', () => {
    const ranked = rankTests([
        timing('b.spec.ts', 'two', 5), timing('a.spec.ts', 'zed', 5),
        timing('a.spec.ts', 'alpha', 5), timing('c.spec.ts', 'slow', 9),
    ]);
    assert.deepEqual(ranked.map(t => `${t.file}:${t.title}`),
        ['c.spec.ts:slow', 'a.spec.ts:alpha', 'a.spec.ts:zed', 'b.spec.ts:two']);
});

test('files total their tests and rank slowest first', () => {
    assert.deepEqual(rankFiles([
        timing('a.spec.ts', 'one', 30), timing('b.spec.ts', 'one', 50),
        timing('a.spec.ts', 'two', 40), timing('c.spec.ts', 'one', 70),
    ]), [
        // a and c tie on 70: by name.
        { file: 'a.spec.ts', tests: 2, durationMs: 70 },
        { file: 'c.spec.ts', tests: 1, durationMs: 70 },
        { file: 'b.spec.ts', tests: 1, durationMs: 50 },
    ]);
});

test('suite timings carry the verdict and both rankings', () => {
    const t = suiteTimings({
        budgetMs: 20 * MIN, totalMs: 23 * MIN, setupMs: 4 * MIN, status: 'passed',
        tests: [timing('a.spec.ts', 'quick', 1000), timing('b.spec.ts', 'slow', 9000)],
    });
    assert.equal(t.overBudget, true);
    assert.equal(t.tests[0].title, 'slow');
    assert.deepEqual(t.files.map(f => f.file), ['b.spec.ts', 'a.spec.ts']);
    assert.equal(suiteTimings({ ...t, totalMs: 19 * MIN }).overBudget, false);
});

test('the step summary shows the total against the budget, 15 slowest tests and 10 slowest files', () => {
    const tests = Array.from({ length: 20 }, (_, i) =>
        timing(`file-${String(i % 12).padStart(2, '0')}.spec.ts`, `test ${i}`, (i + 1) * 1000, i === 0 ? 'failed' : 'passed'));
    const md = summaryMarkdown(suiteTimings({ budgetMs: 20 * MIN, totalMs: 23 * MIN + 14_000, setupMs: 4 * MIN, status: 'failed', tests }));
    assert.match(md, /^## pmd-online e2e timings\n/);
    assert.match(md, /\*\*23m 14s\*\* against a \*\*20m\*\* budget: \*\*over budget\*\* by 3m 14s\. The job limit is 60m\./);
    assert.match(md, /20 tests \(1 failed, 19 passed\); Playwright status failed\. 4m 00s of web-server build/);

    const section = (heading: string) => md.split(`### ${heading}\n\n`)[1].split('\n\n')[0].split('\n');
    const testRows = section('15 slowest tests');
    assert.equal(testRows.length, 2 + 15);
    assert.equal(testRows[2], '| 1 | test 19 | file-07.spec.ts | passed | 20.0s |');
    assert.equal(testRows[16], '| 15 | test 5 | file-05.spec.ts | passed | 6.0s |');
    const fileRows = section('10 slowest files');
    assert.equal(fileRows.length, 2 + 10);
    // file-07 holds tests 7 and 19: 8s + 20s.
    assert.equal(fileRows[2], '| 1 | file-07.spec.ts | 2 | 28.0s |');
    assert.match(md, /`e2e-timings\.json` inside the playwright-report artifact/);

    const under = summaryMarkdown(suiteTimings({ budgetMs: 20 * MIN, totalMs: 12 * MIN, setupMs: 0, status: 'passed', tests: [] }));
    assert.match(under, /within budget, 8m 00s to spare/);
    assert.match(under, /0 tests \(none ran\)/);
    assert.match(under, /### 0 slowest tests/);
});

test('a title with a pipe or a newline stays in its table cell', () => {
    const md = summaryMarkdown(suiteTimings({
        budgetMs: MIN, totalMs: 1, setupMs: 0, status: 'passed',
        tests: [timing('a.spec.ts', 'left | right\n  next', 5)],
    }));
    assert.ok(md.includes('| 1 | left \\| right next | a.spec.ts | passed | 0.0s |'));
});

test('the timings land where the HTML reporter writes', () => {
    const configDir = '/repo/apps/pmd-online/e2e';
    const packageAt = (dir: string) => (file: string) => file === path.join(dir, 'package.json');
    const base = { env: {}, configDir, cwd: '/somewhere', fileExists: packageAt('/repo/apps/pmd-online') };
    // The live layout: no package.json in e2e/, so the app root's.
    assert.equal(htmlReportFolder(base), '/repo/apps/pmd-online/playwright-report');
    assert.equal(htmlReportFolder({ ...base, outputFolder: 'out/report' }), '/repo/apps/pmd-online/e2e/out/report');
    assert.equal(htmlReportFolder({ ...base, outputFolder: 'x', env: { PLAYWRIGHT_HTML_REPORT: 'legacy' } }), '/somewhere/legacy');
    assert.equal(htmlReportFolder({ ...base, env: { PLAYWRIGHT_HTML_OUTPUT_DIR: '/abs', PLAYWRIGHT_HTML_REPORT: 'legacy' } }), '/abs');
    assert.equal(htmlReportFolder({ ...base, fileExists: () => false }), '/somewhere/playwright-report');
    // And on the real disk, from the real config folder.
    const appRoot = path.resolve(import.meta.dirname, '..');
    assert.equal(htmlReportFolder({ env: {}, configDir: path.join(appRoot, 'e2e'), cwd: '/' }), path.join(appRoot, 'playwright-report'));
});

// ── The reporter, driven by hand ──────────────────────────────────────────

interface FakeSuite { type: string; title: string; parent?: FakeSuite }

function fakeTest(id: string, file: string, titles: string[]) {
    let parent: FakeSuite = { type: 'file', title: file, parent: { type: 'project', title: 'chromium' } };
    for (const title of titles.slice(0, -1)) parent = { type: 'describe', title, parent };
    return { id, title: titles.at(-1), parent, location: { file: `/app/e2e/tests/${file}`, line: 1, column: 1 } };
}

async function runReporter(budgetMin: string, drive: (r: SuiteBudgetReporter, out: string[]) => void | Promise<void>) {
    const dir = mkdtempSync(path.join(tmpdir(), 'suite-budget-'));
    const summary = path.join(dir, 'summary.md');
    const report = path.join(dir, 'report');
    const saved = { ...process.env };
    process.env['PMD_E2E_BUDGET_MIN'] = budgetMin;
    process.env['GITHUB_STEP_SUMMARY'] = summary;
    process.env['PLAYWRIGHT_HTML_OUTPUT_DIR'] = report;
    const out: string[] = [];
    const write = mock.method(process.stdout, 'write', (chunk: string) => { out.push(chunk); return true; });
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    try {
        const reporter = new SuiteBudgetReporter();
        await drive(reporter, out);
        return {
            out,
            json: JSON.parse(readFileSync(path.join(report, TIMINGS_FILE), 'utf8')),
            summary: readFileSync(summary, 'utf8'),
        };
    } finally {
        mock.timers.reset();
        write.mock.restore();
        process.env = saved;
        rmSync(dir, { recursive: true, force: true });
    }
}

const config = { rootDir: '/app/e2e/tests', configFile: '/app/e2e/playwright.config.ts', reporter: [['html', {}]] } as never;
const one = fakeTest('t1', 'slow.spec.ts', ['Hub', 'walks home']);
const two = fakeTest('t2', 'nested/quick.spec.ts', ['opens the bag']);
const suite = { allTests: () => [one, two] } as never;

test('the reporter warns once, live, the moment the budget passes', async () => {
    const run = await runReporter('1', async (reporter, out) => {
        mock.timers.tick(3 * MIN);
        reporter.onBegin(config, suite);
        mock.timers.tick(40_000);
        reporter.onTestEnd(one as never, { status: 'passed', duration: 40_000 } as never);
        mock.timers.tick(MIN - 40_000 - 1);
        assert.deepEqual(out, [], 'not before the budget');
        mock.timers.tick(1);
        assert.equal(out.length, 1, 'at the budget, before any onEnd');
        assert.match(out[0], /^\n::warning title=pmd-online e2e budget::pmd-online e2e has run 1m 00s, past its 1m budget, with 1 of 2 tests finished\..*Slowest files so far: slow\.spec\.ts 40\.0s\.\n$/);
        mock.timers.tick(30_000);
        reporter.onTestEnd(two as never, { status: 'skipped', duration: 0 } as never);
        await reporter.onEnd({ status: 'passed' } as never);
        assert.equal(out.length, 1, 'never twice');
    });
    assert.equal(run.json.totalMs, 90_000);
    assert.equal(run.json.setupMs, 3 * MIN);
    assert.equal(run.json.budgetMs, MIN);
    assert.equal(run.json.overBudget, true);
    assert.deepEqual(run.json.tests, [
        { title: 'Hub › walks home', file: 'slow.spec.ts', status: 'passed', durationMs: 40_000 },
        { title: 'opens the bag', file: 'nested/quick.spec.ts', status: 'skipped', durationMs: 0 },
    ]);
    assert.deepEqual(run.json.files.map((f: { file: string }) => f.file), ['slow.spec.ts', 'nested/quick.spec.ts']);
    assert.match(run.summary, /\*\*1m 30s\*\* against a \*\*1m\*\* budget: \*\*over budget\*\* by 30\.0s/);
    assert.match(run.summary, /\| 1 \| Hub › walks home \| slow\.spec\.ts \| passed \| 40\.0s \|/);
});

test('the reporter stays quiet inside the budget and adds up retried attempts', async () => {
    const run = await runReporter('20', async (reporter, out) => {
        reporter.onBegin(config, suite);
        reporter.onTestEnd(one as never, { status: 'failed', duration: 5000 } as never);
        reporter.onTestEnd(one as never, { status: 'passed', duration: 7000 } as never);
        mock.timers.tick(10 * MIN);
        await reporter.onEnd({ status: 'passed' } as never);
        assert.deepEqual(out, []);
    });
    assert.equal(run.json.overBudget, false);
    assert.deepEqual(run.json.tests, [{ title: 'Hub › walks home', file: 'slow.spec.ts', status: 'passed', durationMs: 12_000 }]);
    assert.match(run.summary, /within budget, 10m 00s to spare/);
});

test('a boot annotation round-trips its whole milliseconds, and only boot annotations count', () => {
    assert.deepEqual(bootAnnotation('recycle', 41_234.6), { type: BOOT_ANNOTATION, description: 'recycle 41235ms' });
    assert.equal(bootMsOf([
        bootAnnotation('worker start', 30_000),
        { type: 'skip', description: 'game asset CDN unreachable here 5ms' },
        { type: BOOT_ANNOTATION },
        bootAnnotation('recovery', 12_000),
    ]), 42_000);
    assert.equal(bootMsOf([]), 0);
});

test('the reporter keeps boot time beside a test, across attempts, and totals it in the summary', async () => {
    const run = await runReporter('20', async reporter => {
        reporter.onBegin(config, suite);
        reporter.onTestEnd(one as never, { status: 'failed', duration: 5000, annotations: [bootAnnotation('recycle', 30_000)] } as never);
        reporter.onTestEnd(one as never, { status: 'passed', duration: 7000, annotations: [bootAnnotation('worker start', 20_000)] } as never);
        reporter.onTestEnd(two as never, { status: 'passed', duration: 1000, annotations: [] } as never);
        await reporter.onEnd({ status: 'passed' } as never);
    });
    assert.deepEqual(run.json.tests, [
        { title: 'Hub › walks home', file: 'slow.spec.ts', status: 'passed', durationMs: 12_000, bootMs: 50_000 },
        { title: 'opens the bag', file: 'nested/quick.spec.ts', status: 'passed', durationMs: 1000 },
    ]);
    assert.match(run.summary, /1 tests were served a page boot, 50\.0s in all\./);
});

test('the reporter leaves the terminal to list and line', () => {
    assert.equal(new SuiteBudgetReporter().printsToStdio(), false);
});
