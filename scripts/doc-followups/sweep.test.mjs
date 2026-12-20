/**
 * The doc-followups sweep (#6319 part 3): one fixture per violation kind, the
 * seven-day grace boundary, a clean pass, the board reader and the CLI.
 * Run with `node --test` (chained in `pnpm run lint`).
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openItemsOf } from './check.mjs';
import {
    CLOSED_STATUSES,
    formatReport,
    GRACE_DAYS,
    main,
    parseArgs,
    parseTimestamp,
    readBoard,
    sweepItems,
} from './sweep.mjs';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const at = ms => new Date(ms).toISOString();
const doc = (...bullets) => ['# T', '', '## Open items', '', ...bullets, ''].join('\n');

const BOARD = readBoard({
    tickets: [
        { id: 10, status: 'todo', updated_at: at(NOW - 30 * DAY) },
        { id: 20, status: 'done', updated_at: at(NOW - 30 * DAY) },
        { id: 21, status: 'done', updated_at: at(NOW - 2 * DAY) },
        { id: 30, status: 'abandoned', updated_at: at(NOW - 1 * DAY) },
        { id: 31, status: 'abandoned', updated_at: at(NOW - 1 * DAY) },
        { id: 40, status: 'merged', updated_at: at(NOW) },
        { id: 41, status: 'merged', updated_at: at(NOW - 30 * DAY) },
        { id: 50, status: 'frozen', updated_at: at(NOW - 30 * DAY) },
        { id: 60, status: 'planned', updated_at: at(NOW - 30 * DAY) },
    ],
});
const sweep = (text, board = BOARD, now = NOW) => sweepItems(openItemsOf(text), board, now);
const kinds = (text, board, now) =>
    sweep(text, board, now).violations.map(v => `${v.line}:${v.kind}:${v.id}`);

test('a clean doc passes: live, recently done, marked done, superseded to a live ticket, none, other repositories', () => {
    const text = doc(
        '- #10 the gate reads the ledger',
        '- #21 the chest, done two days ago and not marked yet',
        '- #20 done: the board',
        '- #30 superseded by #10: folded into the gate',
        '- #31 superseded by #20',
        '- #40 merged today, not marked yet',
        '- #41 done: merged a month ago and marked',
        '- #50 frozen: the Daily Card, parked',
        '- #60 the parent, split into children',
        '- none (the owner parked it)',
        '- api-time#620 the server half',
        '- #20 superseded by pmd-world#7',
    );
    assert.deepEqual(sweep(text), { violations: [], skipped: 2 });
});

test('(unknown) an id that is not on the board, whatever its bullet says', () => {
    const text = doc(
        '- #999 the sea sound',
        '- #998 done: the old chest',
        '- #10, #997 two halves',
    );
    assert.deepEqual(kinds(text), ['5:unknown:#999', '6:unknown:#998', '7:unknown:#997']);
    assert.match(sweep(text).violations[0].message, /#999 is not on the board/);
});

test('(done) an id done for more than seven days while its bullet is still open', () => {
    const text = doc('- #20 the board');
    const [violation] = sweep(text).violations;
    assert.deepEqual(kinds(text), ['5:done:#20']);
    assert.equal(violation.updatedAt, at(NOW - 30 * DAY));
    assert.match(
        violation.message,
        /#20 is done since .* \(30 days\) and its bullet is still open: write `#20 done` or remove the bullet/,
    );
});

test('(done) the closed parent with an unbuilt bullet: a merged ticket counts as closed', () => {
    const text = doc('- #41 BM-2 to BM-6, the bag rework (only BM-7 was built)', '- #41 done: BM-7');
    const [violation] = sweep(text).violations;
    assert.deepEqual(kinds(text), ['5:done:#41']);
    assert.equal(violation.status, 'merged');
    assert.match(
        violation.message,
        /#41 is merged since .* \(30 days\) and its bullet is still open: write `#41 done` .*a bullet of its own/,
    );
});

test('(done) a bullet marked frozen on a closed ticket is unbuilt too; superseded is not', () => {
    const text = doc('- #20 frozen: the Daily Card', '- #41 frozen', '- #20 superseded by #10');
    assert.deepEqual(kinds(text), ['5:done:#20', '6:done:#41']);
    assert.match(sweep(text).violations[0].message, /its bullet is marked frozen/);
});

test('(done) the closed statuses are done and merged, never planned or frozen', () => {
    assert.deepEqual([...CLOSED_STATUSES], ['done', 'merged']);
    assert.deepEqual(kinds(doc('- #60 the parent', '- #50 the Daily Card')), []);
});

test('(done) the grace boundary: exactly seven days passes, a millisecond more fails', () => {
    const board = age => readBoard([{ id: 5, status: 'done', updated_at: at(NOW - age) }]);
    const text = doc('- #5 the gate');
    assert.equal(GRACE_DAYS, 7);
    assert.deepEqual(kinds(text, board(7 * DAY)), []);
    assert.deepEqual(kinds(text, board(7 * DAY - 1)), []);
    assert.deepEqual(kinds(text, board(7 * DAY + 1)), ['5:done:#5']);
});

test('(done) a done ticket with no updated_at has no grace left', () => {
    const board = readBoard([{ id: 5, status: 'done' }]);
    const [violation] = sweep(doc('- #5 the gate'), board).violations;
    assert.equal(violation.kind, 'done');
    assert.equal(violation.updatedAt, null);
    assert.match(violation.message, /with no updated_at on the board/);
});

test('(abandoned) an abandoned id whose bullet does not say superseded by', () => {
    const text = doc('- #30 the board', '- #31 done: the chest', '- #30 superseded by #10');
    assert.deepEqual(kinds(text), ['5:abandoned:#30', '6:abandoned:#31']);
    assert.match(sweep(text).violations[0].message, /write `#30 superseded by #id`/);
});

test('(dead-target) a superseded by target that is abandoned or not on the board', () => {
    const text = doc(
        '- #20 superseded by #31: the raid',
        '- #30 superseded by #996',
        '- #30 superseded by #21',
    );
    const { violations } = sweep(text);
    assert.deepEqual(kinds(text), ['5:dead-target:#20', '6:dead-target:#30']);
    assert.equal(violations[0].target, '#31');
    assert.equal(violations[0].status, 'abandoned');
    assert.match(violations[0].message, /#31, which is abandoned too/);
    assert.match(violations[1].message, /#996, which is not on the board/);
});

test('readBoard: the list payload or a bare array, string ids, and a bad payload refused', () => {
    assert.deepEqual(
        [
            ...readBoard({
                tickets: [{ id: '7', status: 'todo', updated_at: '2026-12-01 10:00:00' }],
            }).values(),
        ],
        [{ id: 7, status: 'todo', updatedAt: Date.parse('2026-12-01T10:00:00Z') }],
    );
    assert.equal(readBoard([{ id: 8, status: 'done' }]).get(8)?.updatedAt, null);
    assert.throws(() => readBoard({ jobs: [] }), /no ticket list/);
    assert.throws(() => readBoard([{ status: 'todo' }]), /ticket 0 on the board has no numeric id/);
    assert.throws(() => readBoard([{ id: 3 }]), /#3 on the board has no status/);
});

test('parseTimestamp: ISO with a zone, a SQL timestamp read as UTC, junk as null', () => {
    assert.equal(parseTimestamp('2026-12-12T12:00:00+02:00'), Date.parse('2026-12-12T10:00:00Z'));
    assert.equal(parseTimestamp('2026-12-12 12:00:00'), Date.parse('2026-12-12T12:00:00Z'));
    assert.equal(parseTimestamp('2026-12-12'), Date.parse('2026-12-12T00:00:00Z'));
    assert.equal(parseTimestamp('soon'), null);
    assert.equal(parseTimestamp(undefined), null);
});

test('parseArgs: both inputs are required, --now must be a date, unknown options refused', () => {
    assert.deepEqual(
        parseArgs(['--', '--tickets', 'b.json', '--now', '2026-12-12', '--json', 'docs/design']),
        {
            tickets: 'b.json',
            now: Date.parse('2026-12-12'),
            json: true,
            paths: ['docs/design'],
        },
    );
    assert.throws(() => parseArgs(['--now', '2026-12-12']), /--tickets <board.json> is required/);
    assert.throws(() => parseArgs(['--tickets', 'b.json']), /--now <ISO date> is required/);
    assert.throws(() => parseArgs(['--tickets', 'b.json', '--now', 'later']), /not a date/);
    assert.throws(() => parseArgs(['--tickets', '--now', '2026-12-12']), /--tickets needs a value/);
    assert.throws(
        () => parseArgs(['--tickets', 'b.json', '--now', '2026-12-12', '--fix']),
        /unknown option --fix/,
    );
});

test('formatReport: grouped per doc, summary last; a clean run is one line', () => {
    const report = formatReport(
        [
            {
                path: 'docs/design/a.md',
                violations: [{ line: 5, kind: 'unknown', id: '#9', message: 'm1' }],
            },
            {
                path: 'docs/audit/b.md',
                violations: [{ line: 7, kind: 'done', id: '#2', message: 'm2' }],
            },
        ],
        { read: 3, skipped: 1, now: NOW },
    );
    assert.deepEqual(report.split('\n').slice(0, 6), [
        'docs/design/a.md (1)',
        '  docs/design/a.md:5  (unknown) m1',
        '',
        'docs/audit/b.md (1)',
        '  docs/audit/b.md:7  (done) m2',
        '',
    ]);
    assert.match(
        report,
        /2 violation\(s\) in 2 of 3 doc\(s\), against the board at 2026-12-12T12:00:00\.000Z; 1 other-repository id\(s\) skipped\./,
    );
    assert.equal(
        formatReport([], { read: 3, skipped: 0, now: NOW }),
        'doc-followups sweep: 3 doc(s) clean against the board at 2026-12-12T12:00:00.000Z.',
    );
});

test('main: reads the scanned docs and the saved board, exit 1 with a report or JSON, 0 when clean, 2 on bad input', () => {
    const root = mkdtempSync(join(tmpdir(), 'doc-followups-sweep-'));
    try {
        for (const dir of ['docs/audit', 'docs/design/sub', 'docs/faq'])
            mkdirSync(join(root, dir), { recursive: true });
        writeFileSync(join(root, 'docs/faq/a.md'), doc('- #999 not read'));
        writeFileSync(join(root, 'docs/audit/ok.md'), doc('- #10 live'));
        writeFileSync(
            join(root, 'docs/design/sub/bad.md'),
            doc('- #20 the board, still open', '- #999 gone'),
        );
        writeFileSync(
            join(root, 'board.json'),
            JSON.stringify({
                tickets: [
                    { id: 10, status: 'todo', updated_at: at(NOW) },
                    { id: 20, status: 'done', updated_at: at(NOW - 8 * DAY) },
                ],
            }),
        );
        let out = [];
        let err = [];
        const io = { root, cwd: root, log: s => out.push(s), error: s => err.push(s) };
        const args = ['--tickets', 'board.json', '--now', at(NOW)];

        assert.equal(main(args, io), 1);
        const report = err.join('\n');
        assert.match(
            report,
            /^docs\/design\/sub\/bad\.md \(2\)\n {2}docs\/design\/sub\/bad\.md:5 {2}\(done\) #20 is done/,
        );
        assert.match(report, /bad\.md:6 {2}\(unknown\) #999/);
        assert.match(report, /2 violation\(s\) in 1 of 2 doc\(s\)/);
        assert.doesNotMatch(report, /faq/);

        out = [];
        assert.equal(main([...args, '--json'], io), 1);
        const json = JSON.parse(out.join('\n'));
        assert.equal(json.violations, 2);
        assert.equal(json.docsRead, 2);
        assert.equal(json.graceDays, 7);
        assert.equal(json.now, at(NOW));
        assert.deepEqual(
            json.docs.map(d => [d.path, d.violations.map(v => `${v.line}:${v.kind}`)]),
            [['docs/design/sub/bad.md', ['5:done', '6:unknown']]],
        );

        out = [];
        assert.equal(main([...args, 'docs/audit'], io), 0);
        assert.match(out.join('\n'), /1 doc\(s\) clean/);
        out = [];
        assert.equal(main([...args, '--json', 'docs/audit'], io), 0);
        assert.deepEqual(JSON.parse(out.join('\n')).docs, []);

        err = [];
        assert.equal(main(['--tickets', 'missing.json', '--now', at(NOW)], io), 2);
        assert.match(err.join('\n'), /cannot read the board from missing\.json/);
        assert.match(err.join('\n'), /Usage: pnpm run doc-followups:sweep/);
        assert.equal(main(['--tickets', 'board.json'], io), 2);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
