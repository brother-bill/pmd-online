import { strict as assert } from 'node:assert';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { buildSite, compilePageScript, loadPages, main, pageDataPath, pageScriptPath, resolveOutDir, STYLESHEET_SOURCE, stylesheetPath } from './build.ts';
import { moveFacts } from '../../../src/app/features/wiki/lib/move-facts.ts';
import { moveHref, movePath } from '../pages/moves/page.ts';
import { search } from '../pages/search/search.ts';
import { htmlLinks, parseHtml, textLinks } from './check.ts';
import { budgetProblems, isIndexedPath, kib, type SearchIndex } from './search-index.ts';
import { APP_ROOT, DEFAULT_SHARE_IMAGE, SEARCH_PATH, SITE_ORIGIN } from './site.ts';
import { readSitemapLocs } from './sitemap.ts';
import { FIXTURE_INDEX, fixtureBuild } from './spec-fixtures.ts';

const dirs: string[] = [];
after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));
/** A fixture build carrying what the real pages link from public/ (the credits' attribution records). */
const build = (options?: { ngsw?: boolean }) => {
    const dir = fixtureBuild(options);
    cpSync(join(APP_ROOT, 'public/asset-attribution'), join(dir, 'asset-attribution'), { recursive: true });
    dirs.push(dir);
    return dir;
};
const tmp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-pages-mod-'));
    dirs.push(dir);
    return dir;
};

const htmlModule = pathToFileURL(join(import.meta.dirname, 'html.ts')).href;

/** A pages/ folder with one module per entry, each emitting the given paths. */
function pagesDir(modules: Record<string, string[]>): string {
    const dir = tmp();
    for (const [name, paths] of Object.entries(modules)) {
        mkdirSync(join(dir, name));
        const pages = paths.map(
            (path, i) => `{ path: ${JSON.stringify(path)}, title: 'Module ${name} page ${i} title', description: 'Module ${name}, page ${i}: a description long enough for the rule, with words.', h1: 'H', body: html\`<p>x</p>\` }`,
        );
        writeFileSync(join(dir, name, 'page.ts'), `import { html } from '${htmlModule}';\nexport function pages() { return [${pages.join(', ')}]; }\n`);
    }
    return dir;
}

const sink = () => {
    let text = '';
    return { stream: new Writable({ write: (chunk, _e, done) => ((text += chunk), done()) }), text: () => text };
};

test('the real pages build into a fixture build and pass the check, leaving the app untouched', async () => {
    const outDir = build();
    // The app's real index.html and llms.txt, so the check also proves every
    // link they make into the static pages resolves. This is the file's one
    // real build: it takes over a minute and gigabytes, so every other test
    // passes a pages folder of its own.
    const index = readFileSync(join(APP_ROOT, 'src/index.html'), 'utf8');
    const llms = readFileSync(join(APP_ROOT, 'public/llms.txt'), 'utf8');
    writeFileSync(join(outDir, 'index.html'), index);
    writeFileSync(join(outDir, 'llms.txt'), llms);
    const ngswBefore = readFileSync(join(outDir, 'ngsw.json'), 'utf8');
    const result = await buildSite({ outDir, sitemapSeed: null });
    assert.deepEqual(result.problems, []);
    assert.equal(readFileSync(join(outDir, 'index.html'), 'utf8'), index, 'index.html is byte for byte what ng build wrote');
    assert.equal(readFileSync(join(outDir, 'ngsw.json'), 'utf8'), ngswBefore);
    assert.ok(result.written.includes('/wiki/contents/index.html'));
    assert.ok(result.written.includes('/sitemap.xml'));
    assert.ok(result.written.includes(result.stylesheet));
    assert.equal(readFileSync(join(outDir, result.stylesheet), 'utf8'), readFileSync(STYLESHEET_SOURCE, 'utf8'));
    assert.ok(readFileSync(join(outDir, 'wiki/contents/index.html'), 'utf8').includes(`href="${result.stylesheet}"`));
    // Every URL carries a lastmod, and the root its share image.
    assert.ok(result.sitemap.every(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry.lastmod ?? '')), 'every URL has a lastmod');
    assert.deepEqual(result.sitemap[0], { loc: `${SITE_ORIGIN}/`, lastmod: result.sitemap[0].lastmod, images: [DEFAULT_SHARE_IMAGE.url] });
    // The search index over every real page: written, under its budget, and
    // the English pages only (search-index.ts).
    const searchIndex = result.searchIndex;
    assert.ok(searchIndex, 'the search page exists, so the index is written');
    assert.deepEqual(budgetProblems(searchIndex), [], `${kib(searchIndex.rawBytes)} raw, ${kib(searchIndex.gzipBytes)} gzip`);
    const indexPages = (JSON.parse(readFileSync(join(outDir, searchIndex.path), 'utf8')) as SearchIndex).pages;
    const indexed = indexPages.map(page => page.path);
    assert.ok(!indexed.includes(SEARCH_PATH), 'the search page is not in its own index');
    assert.deepEqual(new Set(indexed), new Set(result.pages.map(page => page.path).filter(path => isIndexedPath(path, SEARCH_PATH))));
    // Every move's name, typed into the search, lists that move first, by its
    // name, and opens its own page, or its row on its type's page when it has
    // none (doc 101 §8 tickets 1 and 8). So does the name with its spaces and
    // hyphens left out.
    const written = new Set(indexed);
    for (const typed of [(name: string) => name, (name: string) => name.replace(/[\s-]+/g, '')]) {
        const lost = moveFacts().filter(move => {
            const [best] = search(indexPages, typed(move.name));
            const own = written.has(movePath(move));
            return best?.href !== (own ? movePath(move) : moveHref(move)) || (own ? best.page.h1 : best.row) !== move.name;
        });
        assert.deepEqual(lost.map(move => typed(move.name)), [], 'moves the search does not find by name');
    }
    assert.equal(moveFacts().length, 892, 'every move of the game was searched for');
});

test('lastmod: --record-dates writes the record; an unchanged page keeps its date on a later build, a changed one gets the new date', async () => {
    const outDir = build();
    const record = join(tmp(), 'page-dates.json');
    const modules = pagesDir({ one: ['/wiki/one/', '/wiki/two/'] });
    const options = { outDir, pagesDir: modules, sitemapSeed: null, spaTargets: { '/': [] }, pageDates: record };
    const first = await buildSite({ ...options, recordDates: true, date: '2026-11-01' });
    assert.deepEqual(first.problems, []);
    assert.deepEqual(first.unrecordedDates, ['/', '/wiki/one/', '/wiki/two/']);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(record, 'utf8'))), ['/', '/wiki/one/', '/wiki/two/']);

    const second = await buildSite({ ...options, date: '2026-11-29' });
    assert.deepEqual(second.unrecordedDates, []);
    assert.deepEqual(second.sitemap.map(entry => entry.lastmod), ['2026-11-01', '2026-11-01', '2026-11-01']);
    assert.match(readFileSync(join(outDir, 'sitemap.xml'), 'utf8'), /<lastmod>2026-11-01<\/lastmod>/);

    writeFileSync(join(outDir, 'index.html'), FIXTURE_INDEX.replace('<title>app</title>', '<title>app, changed</title>'));
    const lines: string[] = [];
    const third = await buildSite({ ...options, date: '2026-11-29', log: line => lines.push(line) });
    assert.deepEqual(third.unrecordedDates, ['/']);
    assert.deepEqual(third.sitemap.map(entry => entry.lastmod), ['2026-11-29', '2026-11-01', '2026-11-01']);
    assert.ok(lines.some(line => /lastmod: 1 page\(s\) changed .*--record-dates/.test(line)), lines.join('\n'));
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(record, 'utf8'))), ['/', '/wiki/one/', '/wiki/two/'], 'a build without --record-dates writes nothing');
});

test("the app's index.html and llms.txt link the key pages (the check above holds those links to real pages)", () => {
    const index = parseHtml(readFileSync(join(APP_ROOT, 'src/index.html'), 'utf8'));
    const block = index.querySelector('body > #pmd-about');
    assert.ok(block, 'the static block is a child of body (before app-root, which bootstrap empties)');
    const blockLinks = [...block.querySelectorAll('a[href]')].map(a => a.getAttribute('href'));
    for (const path of ['/about/', '/guide/', '/wiki/contents/']) assert.ok(blockLinks.includes(path), `the static block links ${path}`);
    assert.ok(htmlLinks(index).length > blockLinks.length, 'htmlLinks reads the head too');

    const llmsLinks = textLinks(readFileSync(join(APP_ROOT, 'public/llms.txt'), 'utf8'));
    for (const path of ['/about/', '/guide/', '/wiki/contents/', '/wiki/dungeons/', '/wiki/pokemon/']) {
        assert.ok(llmsLinks.includes(`${SITE_ORIGIN}${path}`), `llms.txt links ${path}`);
    }
});

test("the stylesheet's name carries its hash, and a stale one is removed", async () => {
    assert.match(stylesheetPath('a{}'), /^\/static\/site\.[0-9a-f]{12}\.css$/);
    assert.notEqual(stylesheetPath('a{}'), stylesheetPath('b{}'));
    const outDir = build();
    mkdirSync(join(outDir, 'static'));
    writeFileSync(join(outDir, 'static/site.000000000000.css'), 'old');
    writeFileSync(join(outDir, 'static/keep.txt'), 'not ours');
    const result = await buildSite({ outDir, pagesDir: pagesDir({ one: ['/wiki/one/'] }), sitemapSeed: null, spaTargets: { '/': [] } });
    assert.ok(!existsSync(join(outDir, 'static/site.000000000000.css')));
    assert.ok(existsSync(join(outDir, 'static/keep.txt')));
    assert.ok(existsSync(join(outDir, result.stylesheet)));
});

test('a page script is written once, hashed and stripped of types, loaded by every page that names it; a stale one is removed', async () => {
    const dir = tmp();
    const source = join(dir, 'Suggest_Edit.ts');
    writeFileSync(source, 'export function hello(name: string): string {\n    return `hi ${name}`;\n}\n');
    const js = compilePageScript(source);
    assert.ok(!js.includes(': string'), 'types are stripped');
    assert.match(js, /export function hello\(name\s*\) \s*\{/);
    assert.match(pageScriptPath(source, js), /^\/static\/suggest-edit\.[0-9a-f]{12}\.js$/);

    const pages = tmp();
    mkdirSync(join(pages, 'two'));
    writeFileSync(
        join(pages, 'two', 'page.ts'),
        `import { html } from '${htmlModule}';\nexport function pages() { return ['a', 'b'].map(n => ({ path: '/wiki/' + n + '/', title: 'Scripted page ' + n + ' title', description: 'Scripted page ' + n + ': a description long enough for the rule, with a few more words.', h1: 'H', body: html\`<p>x</p>\`, script: ${JSON.stringify(source)} })); }\n`,
    );
    const outDir = build();
    mkdirSync(join(outDir, 'static'));
    writeFileSync(join(outDir, 'static/suggest-edit.000000000000.js'), 'old');
    const result = await buildSite({ outDir, pagesDir: pages, sitemapSeed: null, spaTargets: { '/': [] } });
    assert.deepEqual(result.problems, []);
    const scripts = result.written.filter(file => file.endsWith('.js'));
    assert.deepEqual(scripts, [pageScriptPath(source, js)]);
    assert.equal(readFileSync(join(outDir, scripts[0]), 'utf8'), js);
    assert.ok(!existsSync(join(outDir, 'static/suggest-edit.000000000000.js')));
    for (const path of ['/wiki/a/', '/wiki/b/']) {
        assert.match(readFileSync(join(outDir, path, 'index.html'), 'utf8'), new RegExp(`<script type="module" src="${scripts[0].replaceAll('.', '\\.')}"></script>`));
    }
});

/** A pages/ folder of one module whose pages each have a data file of the given name. */
function dataPagesDir(names: string[]): string {
    const dir = tmp();
    mkdirSync(join(dir, 'data'));
    writeFileSync(
        join(dir, 'data', 'page.ts'),
        `import { html } from '${htmlModule}';\nexport function pages() { return ${JSON.stringify(names)}.map((name, n) => ({ path: '/wiki/d' + n + '/', title: 'Page with data ' + n + ' title', description: 'Page with data ' + n + ': a description long enough for the rule, with a few more words.', h1: 'H', body: site => html\`<p>\${site.data}</p>\`, data: { name, json: async () => ({ n }) } })); }\n`,
    );
    return dir;
}

test("a page's data file is written once, hashed, and only that page is told its path; a stale one is removed", async () => {
    const outDir = build();
    mkdirSync(join(outDir, 'static'));
    writeFileSync(join(outDir, 'static/who-learns.000000000000.json'), 'old');
    const result = await buildSite({ outDir, pagesDir: dataPagesDir(['who-learns', 'who']), sitemapSeed: null, spaTargets: { '/': [] } });
    assert.deepEqual(result.problems, []);
    const paths = [pageDataPath('who-learns', '{"n":0}\n'), pageDataPath('who', '{"n":1}\n')];
    assert.match(paths[0], /^\/static\/who-learns\.[0-9a-f]{12}\.json$/);
    assert.deepEqual(result.written.filter(file => file.endsWith('.json')), paths);
    assert.ok(!existsSync(join(outDir, 'static/who-learns.000000000000.json')));
    paths.forEach((path, n) => {
        assert.deepEqual(JSON.parse(readFileSync(join(outDir, path), 'utf8')), { n });
        assert.ok(readFileSync(join(outDir, `wiki/d${n}/index.html`), 'utf8').includes(`<p>${path}</p>`));
    });
});

test('a data file name that is taken, or is not a plain one, is an error', async () => {
    const options = { outDir: build(), sitemapSeed: null, spaTargets: { '/': [] } };
    await assert.rejects(buildSite({ ...options, pagesDir: dataPagesDir(['same', 'same']) }), /"same" is taken/);
    await assert.rejects(buildSite({ ...options, pagesDir: dataPagesDir(['search-index']) }), /"search-index" is taken/);
    await assert.rejects(buildSite({ ...options, pagesDir: dataPagesDir(['No.Dots']) }), /is not a data file name/);
});

test('a page script that imports anything is refused: it is loaded alone', () => {
    const dir = tmp();
    for (const [name, text] of [
        ['a.ts', "import { x } from './x.ts';\n"],
        ['b.ts', "export { x } from './x.ts';\n"],
    ]) {
        writeFileSync(join(dir, name), text);
        assert.throws(() => compilePageScript(join(dir, name)), /may import nothing/);
    }
});

test('the sitemap keeps every URL of the hand-written seed', async () => {
    const outDir = build();
    const seed = join(tmp(), 'sitemap.xml');
    writeFileSync(seed, '<urlset><url><loc>https://pmd-online.com/</loc></url><url><loc>https://pmd-online.com/status.html</loc></url></urlset>');
    // A pages folder of its own: the real site is a thousand pages, and this test is about the seed.
    const result = await buildSite({ outDir, pagesDir: pagesDir({ one: ['/wiki/one/'] }), sitemapSeed: seed, spaTargets: { '/': [] } });
    assert.deepEqual(result.problems, []);
    const locs = readSitemapLocs(readFileSync(join(outDir, 'sitemap.xml'), 'utf8'));
    // The seed first, then every page the modules emit.
    assert.deepEqual(locs, ['https://pmd-online.com/', 'https://pmd-online.com/status.html', 'https://pmd-online.com/wiki/one/']);
    assert.deepEqual(locs, result.sitemapUrls);
});

test('modules are found by reading the folder, in name order', async () => {
    const dir = pagesDir({ b: ['/wiki/b/'], a: ['/wiki/a/', '/wiki/a/two/'] });
    const emitted = await loadPages(dir);
    assert.deepEqual(emitted.map(e => [e.source, e.page.path]), [
        ['pages/a/page.ts', '/wiki/a/'],
        ['pages/a/page.ts', '/wiki/a/two/'],
        ['pages/b/page.ts', '/wiki/b/'],
    ]);
});

test('two modules emitting one path fail the build', async () => {
    const outDir = build();
    const result = await buildSite({ outDir, pagesDir: pagesDir({ one: ['/wiki/same/'], two: ['/wiki/same/'] }), sitemapSeed: null, spaTargets: { '/': [] } });
    assert.ok(result.problems.some(p => p.includes('/wiki/same/: emitted 2 times (pages/one/page.ts, pages/two/page.ts)')), result.problems.join('\n'));
});

test("a page at / is refused before it is written, so the app's index.html survives", async () => {
    const outDir = build();
    const result = await buildSite({ outDir, pagesDir: pagesDir({ root: ['/'] }), sitemapSeed: null, spaTargets: { '/': [] } });
    assert.equal(readFileSync(join(outDir, 'index.html'), 'utf8'), FIXTURE_INDEX);
    assert.ok(!result.written.includes('/index.html'));
    assert.ok(result.problems.some(p => p.includes('path "/" is not of the form')), result.problems.join('\n'));
});

test('a folder without page.ts, or a module without pages(), is an error', async () => {
    const empty = tmp();
    mkdirSync(join(empty, 'nothing'));
    await assert.rejects(loadPages(empty), /pages\/nothing\/page.ts is missing/);
    const wrong = tmp();
    mkdirSync(join(wrong, 'wrong'));
    writeFileSync(join(wrong, 'wrong', 'page.ts'), 'export const page = 1;\n');
    await assert.rejects(loadPages(wrong), /does not export pages\(\)/);
});

test('--dist takes the build output path or its served root', () => {
    const outer = tmp();
    mkdirSync(join(outer, 'browser'));
    assert.equal(resolveOutDir(outer), join(outer, 'browser'));
    assert.equal(resolveOutDir(join(outer, 'browser')), join(outer, 'browser'));
});

test('main: 0 and a summary on a pass, 1 with no build, 2 on a bad argument', async () => {
    const out = sink();
    const err = sink();
    const outDir = build();
    const site = { pagesDir: pagesDir({ one: ['/wiki/one/', '/wiki/two/'] }), sitemapSeed: null, spaTargets: { '/': [] }, pageDates: null };
    // The `--` is what `pnpm run site:pages -- --dist <dir>` hands over.
    assert.equal(await main(['--', '--dist', outDir], { out: out.stream, err: err.stream, site }), 0, err.text());
    assert.match(out.text(), /\[site-pages\] .*: 2 page\(s\), \/static\/site\.[0-9a-f]+\.css, sitemap.xml \(3 URLs\); check OK/);
    assert.ok(existsSync(join(outDir, 'wiki/two/index.html')), '--dist is where the pages went');
    assert.equal(await main(['--dist', tmp()], { out: out.stream, err: err.stream }), 1);
    assert.match(err.text(), /no build at .* run ng build first/);
    assert.equal(await main(['--nope'], { out: out.stream, err: err.stream }), 2);
});
