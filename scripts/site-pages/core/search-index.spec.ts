/**
 * The search index: what an entry reads from a rendered page, accent folding
 * as the search page's script matches, the search page and the translated
 * sections left out, the budget, and the build writing it. The real site's
 * index is held to the budget in `build.spec.ts`, the one real build.
 */
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { search } from '../pages/search/search.ts';
import { buildSite } from './build.ts';
import { parseHtml } from './check.ts';
import { html, raw } from './html.ts';
import { createSiteContext, renderPage } from './layout.ts';
import {
    budgetProblems,
    excerpt,
    EXCERPT_CHARS,
    isIndexedPath,
    SEARCH_INDEX_BUDGET,
    searchEntry,
    searchIndexLogLine,
    writeSearchIndex,
    type SearchIndex,
} from './search-index.ts';
import { SEARCH_PATH } from './site.ts';
import { FIXTURE_SPA, fixtureBuild, fixturePage } from './spec-fixtures.ts';

const dirs: string[] = [];
after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

const rendered = (page = fixturePage()) => renderPage(page, createSiteContext([page], FIXTURE_SPA), { stylesheet: '/s.css' });

test('an entry is the path, title, h1, description, each h2 with an id, and the body as plain text', () => {
    const page = fixturePage({
        path: '/wiki/pokemon/flabebe/',
        title: 'Flabébé in PMD Online: where to find it',
        description: 'Flabébé & friends: a description long enough for the rule, with an ampersand in it.',
        h1: 'Flabébé',
        body: html`<p class="site-lede">Flabébé floats <strong>near</strong> flowers.</p>
<img src="/x.png" alt="Flabébé portrait" width="1" height="1">
<table><tr><th scope="row">Type</th><td>Fairy</td></tr></table>
<h2 id="where">Where to <em>find</em> it</h2>
<ul><li>Petal Field</li><li>Garden</li></ul>
<h2>No id, no entry</h2>
<p hidden>Hidden words</p>
<button type="button">Suggest edit</button>
<dialog><h2 id="dialog-title">A dialog</h2><p>Dialog words</p></dialog>`,
    });
    const entry = searchEntry(page.path, rendered(page));
    assert.deepEqual(entry, {
        path: '/wiki/pokemon/flabebe/',
        title: 'Flabébé in PMD Online: where to find it',
        h1: 'Flabébé',
        description: 'Flabébé & friends: a description long enough for the rule, with an ampersand in it.',
        headings: [['where', 'Where to find it']],
        text: 'Flabébé floats near flowers. Flabébé portrait Type Fairy Where to find it Petal Field Garden No id, no entry',
    });
});

test('a page that asks for its rows has the name of each table row with an id, from any part of the page; another page has none', () => {
    const page = fixturePage({
        body: html`<p>${'Long opening. '.repeat(800)}</p>
<table><caption>Moves</caption><thead><tr><th scope="col">Move</th><th scope="col">Power</th></tr></thead>
<tbody><tr id="uturn"><th scope="row">U-turn</th><td>70</td></tr>
<tr id="kingsshield"><th scope="row">King’s <em>Shield</em> &amp; more</th><td>—</td></tr>
<tr id="surf"><th scope="row"><a href="/wiki/move/surf/">Surf</a></th><td>90</td></tr>
<tr><th scope="row">No id</th><td>1</td></tr>
<tr id="no-name"><td>No heading cell</td></tr></tbody></table>`,
    });
    assert.deepEqual(searchEntry(page.path, rendered(page), { rows: true }).rows, [
        ['uturn', 'U-turn'],
        ['kingsshield', 'King’s Shield & more'],
    ], 'a row whose name opens a page of its own is left to that page');
    assert.equal('rows' in searchEntry(page.path, rendered(page)), false);
    assert.equal('rows' in searchEntry('/wiki/x/', rendered(), { rows: true }), false, 'no named row, no field');
});

test('a page found by its name is marked, and no other page carries the mark', () => {
    assert.equal(searchEntry('/wiki/move/surf/', rendered(), { byName: true }).byName, true);
    assert.equal('byName' in searchEntry('/wiki/x/', rendered()), false);
});

test('the header, breadcrumbs and footer are not the body: only <main> after the h1 is', () => {
    const entry = searchEntry('/wiki/x/', rendered(fixturePage({ body: html`<p>Only this.</p>` })));
    assert.equal(entry.text, 'Only this.');
});

test('the body is capped at a word boundary, with an ellipsis', () => {
    const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
    const entry = searchEntry('/wiki/x/', rendered(fixturePage({ body: html`<p>${words}</p>` })));
    assert.ok(entry.text.length <= EXCERPT_CHARS, `${entry.text.length} characters`);
    assert.match(entry.text, /^word0 word1 .* word\d+…$/);
    assert.equal(excerpt('short'), 'short');
    assert.equal(excerpt('one two three, four', 16), 'one two three…');
});

test('a page whose text starts late is read whole, not from a cut that holds no words', () => {
    const filler = html`<div hidden>${raw('<span>x</span>'.repeat(2000))}</div>`;
    const entry = searchEntry('/wiki/x/', rendered(fixturePage({ body: html`${filler}<p>The words come late.</p><h2 id="late">Late heading</h2>` })));
    assert.equal(entry.text, 'The words come late. Late heading');
    assert.deepEqual(entry.headings, [['late', 'Late heading']]);
});

test('matching folds case and accents: pokemon finds Pokémon, and POKÉMON too', () => {
    const page = fixturePage({ h1: 'Pokémon', body: html`<p>Every Pokémon in the game.</p>` });
    const other = fixturePage({ h1: 'Dungeons', body: html`<p>Every dungeon.</p>` });
    const index = JSON.parse(writeSearchIndex([searchEntry(page.path, rendered(page)), searchEntry(other.path, rendered(other))]).json) as SearchIndex;
    for (const query of ['pokemon', 'POKÉMON', 'Pokemon', 'pokémon']) {
        assert.deepEqual(search(index.pages, query).map(result => result.page.path), [page.path], query);
    }
    assert.deepEqual(search(index.pages, 'dungeon').map(result => result.page.path), [other.path]);
});

test('the search page and the translated sections are left out', () => {
    assert.equal(isIndexedPath(SEARCH_PATH, SEARCH_PATH), false);
    assert.equal(isIndexedPath('/es/wiki/pokemon/', SEARCH_PATH), false);
    assert.equal(isIndexedPath('/ja/', SEARCH_PATH), false);
    assert.equal(isIndexedPath('/wiki/pokemon/', SEARCH_PATH), true);
    assert.equal(isIndexedPath('/guide/', SEARCH_PATH), true);
});

test('the file is hashed like the stylesheet, its pages in path order, and the same pages give the same file', () => {
    const a = searchEntry('/wiki/b/', rendered());
    const b = searchEntry('/wiki/a/', rendered());
    const index = writeSearchIndex([a, b]);
    assert.match(index.path, /^\/static\/search-index\.[0-9a-f]{12}\.json$/);
    assert.deepEqual((JSON.parse(index.json) as SearchIndex).pages.map(p => p.path), ['/wiki/a/', '/wiki/b/']);
    assert.equal(writeSearchIndex([b, a]).path, index.path);
    assert.equal(index.rawBytes, Buffer.byteLength(index.json));
    assert.ok(index.gzipBytes > 0 && index.gzipBytes < index.rawBytes);
    assert.match(searchIndexLogLine(index), /search index \/static\/search-index\.[0-9a-f]{12}\.json: 2 page\(s\), [\d.]+ KiB raw, [\d.]+ KiB gzip \(budget/);
});

test('the budget: an index over either size is a problem, one under both is not', () => {
    assert.deepEqual(budgetProblems({ rawBytes: SEARCH_INDEX_BUDGET.rawBytes, gzipBytes: SEARCH_INDEX_BUDGET.gzipBytes }), []);
    assert.equal(budgetProblems({ rawBytes: SEARCH_INDEX_BUDGET.rawBytes + 1, gzipBytes: 1 }).length, 1);
    assert.match(budgetProblems({ rawBytes: 1, gzipBytes: SEARCH_INDEX_BUDGET.gzipBytes + 1 })[0], /gzip, over its/);
    assert.ok(SEARCH_INDEX_BUDGET.gzipBytes <= 256 * 1024, 'a player downloads the whole index before the first result');
});

const htmlModule = pathToFileURL(join(import.meta.dirname, 'html.ts')).href;
const searchModule = pathToFileURL(join(import.meta.dirname, '../pages/search/page.ts')).href;

/** A pages/ folder: one module with two pages, and, with `withSearch`, the real search page. */
function pagesDir(withSearch: boolean): string {
    const dir = mkdtempSync(join(tmpdir(), 'site-pages-search-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'one'));
    writeFileSync(
        join(dir, 'one', 'page.ts'),
        `import { html } from '${htmlModule}';
export function pages() { return ['a', 'b'].map(name => ({ path: '/wiki/' + name + '/', title: 'Fixture page ' + name + ' for search', description: 'Fixture page ' + name + ': a description long enough for the rule, with enough words.', h1: 'Page ' + name, body: html\`<p>Body of \${name}.</p>\` })); }
`,
    );
    if (withSearch) {
        mkdirSync(join(dir, 'search'));
        writeFileSync(join(dir, 'search', 'page.ts'), `export { pages } from '${searchModule}';\n`);
    }
    return dir;
}

test('the build writes the index from every page but the search page, and hands its path to the search page alone', async () => {
    const outDir = fixtureBuild();
    dirs.push(outDir);
    mkdirSync(join(outDir, 'static'));
    writeFileSync(join(outDir, 'static', 'search-index.000000000000.json'), '{}');
    const lines: string[] = [];
    const result = await buildSite({ outDir, pagesDir: pagesDir(true), sitemapSeed: null, spaTargets: { '/': [] }, pageDates: null, log: line => lines.push(line) });
    assert.deepEqual(result.problems, []);
    const index = result.searchIndex!;
    assert.ok(result.written.includes(index.path));
    assert.deepEqual(readdirSync(join(outDir, 'static')).filter(name => name.startsWith('search-index.')), [index.path.slice('/static/'.length)], 'the stale index is removed');
    const written = JSON.parse(readFileSync(join(outDir, index.path), 'utf8')) as SearchIndex;
    assert.deepEqual(written.pages.map(page => page.path), ['/wiki/a/', '/wiki/b/']);
    assert.equal(written.pages[0].text, 'Body of a.');
    assert.ok(lines.some(line => line === searchIndexLogLine(index)), 'the build log prints both sizes');

    const searchDoc = parseHtml(readFileSync(join(outDir, 'wiki/search/index.html'), 'utf8'));
    assert.equal(searchDoc.querySelector('[data-search]')?.getAttribute('data-index'), index.path);
    const other = readFileSync(join(outDir, 'wiki/a/index.html'), 'utf8');
    assert.ok(!other.includes('data-index'), 'no other page names the index');
});

test('with no search page, no index is written', async () => {
    const outDir = fixtureBuild();
    dirs.push(outDir);
    const result = await buildSite({ outDir, pagesDir: pagesDir(false), sitemapSeed: null, spaTargets: { '/': [] }, pageDates: null });
    assert.equal(result.searchIndex, null);
    assert.ok(!result.written.some(file => file.includes('search-index')));
});
