import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { buildDate, pageHash, pageText, readPageDates, resolveLastmods, serializePageDates } from './lastmod.ts';
import { PAGE_DATES } from './site.ts';

const dirs: string[] = [];
after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

const page = (main: string, extra = '') =>
    `<!DOCTYPE html><html><head><title>T</title><meta name="description" content="D"><link rel="stylesheet" href="/static/site.${extra || 'a'}.css"></head><body><header>${extra}</header><main id="main"><h1>H</h1>${main}</main><footer>${extra}</footer></body></html>`;

test('a page’s text is its title, description and <main>: the stylesheet, header and footer do not count', () => {
    assert.equal(pageHash(page('<p>x</p>')), pageHash(page('<p>x</p>', 'b')));
    assert.notEqual(pageHash(page('<p>x</p>')), pageHash(page('<p>y</p>')));
    assert.match(pageHash(page('<p>x</p>')), /^[0-9a-f]{16}$/);
    // The root page's head spreads a meta over lines, and its static block is a <main> too.
    const root = '<title>Root</title><meta\n  name="description"\n  content="Root words" /><main id="pmd-about"><h1>R</h1></main><app-root></app-root>';
    assert.equal(pageText(root), 'Root\nRoot words\n<main id="pmd-about"><h1>R</h1></main>');
});

test('a page keeps its recorded date while its text is unchanged, and a new or changed page gets the build’s', () => {
    const recorded = { '/a/': { hash: '0000000000000000', date: '2026-10-01' }, '/b/': { hash: '1111111111111111', date: '2026-10-02' }, '/gone/': { hash: '2222222222222222', date: '2026-10-03' } };
    const result = resolveLastmods({ '/a/': '0000000000000000', '/b/': 'ffffffffffffffff', '/c/': 'eeeeeeeeeeeeeeee' }, recorded, '2026-11-29');
    assert.deepEqual(result.dates, { '/a/': '2026-10-01', '/b/': '2026-11-29', '/c/': '2026-11-29' });
    assert.deepEqual(result.unrecorded, ['/b/', '/c/']);
    assert.deepEqual(Object.keys(result.record), ['/a/', '/b/', '/c/'], 'a path no module emits is dropped');
    assert.deepEqual(result.record['/b/'], { hash: 'ffffffffffffffff', date: '2026-11-29' });
});

test('the record is written sorted, one row a line, and reads back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'page-dates-'));
    dirs.push(dir);
    const file = join(dir, 'dates.json');
    const dates = { '/b/': { hash: '1111111111111111', date: '2026-10-02' }, '/': { hash: '0000000000000000', date: '2026-10-01' } };
    const text = serializePageDates(dates);
    assert.equal(text, '{\n    "/": { "hash": "0000000000000000", "date": "2026-10-01" },\n    "/b/": { "hash": "1111111111111111", "date": "2026-10-02" }\n}\n');
    writeFileSync(file, text);
    assert.deepEqual(readPageDates(file), dates);
    assert.deepEqual(readPageDates(join(dir, 'none.json')), {});
    writeFileSync(file, '{ "/x/": { "hash": "nope", "date": "2026-10-01" } }');
    assert.throws(() => readPageDates(file), /the row for \/x\//);
});

test('the build date: SOURCE_DATE_EPOCH, else the commit, else today, in UTC', () => {
    assert.equal(buildDate({ env: { SOURCE_DATE_EPOCH: String(Date.UTC(2026, 10, 29, 23, 59) / 1000) } }), '2026-11-29');
    assert.equal(buildDate({ env: {}, cwd: tmpdir(), now: () => new Date('2026-01-02T03:04:05Z') }), '2026-01-02', 'not a checkout: today');
    assert.match(buildDate({ env: {} }), /^\d{4}-\d{2}-\d{2}$/);
});

test('the committed record is well formed and every date is a real day, none after today', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const [path, row] of Object.entries(readPageDates(PAGE_DATES))) {
        assert.ok(path === '/' || /^\/(?:[a-z0-9._~-]+\/)+$/.test(path), path);
        assert.equal(new Date(`${row.date}T00:00:00Z`).toISOString().slice(0, 10), row.date, `${path}: ${row.date}`);
        assert.ok(row.date <= today, `${path}: ${row.date} is in the future`);
    }
});
