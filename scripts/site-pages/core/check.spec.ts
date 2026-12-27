import { strict as assert } from 'node:assert';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import {
    checkSite,
    duplicateProblems,
    entryLinkProblems,
    htmlLinks,
    isSpaNavigation,
    jsonLdProblems,
    parseHtml,
    pathProblem,
    textLinks,
    releaseHtml,
    textProblems,
    writtenProblems,
    type LinkResolver,
    type SiteCheckInput,
} from './check.ts';
import { raw } from './html.ts';
import { createSiteContext, renderPage } from './layout.ts';
import type { SitePage } from './page.ts';
import { API_POST_PREFIX, discussPath, FOOTER_NOTICE, isStaticSitePath } from './site.ts';
import { renderSitemap, sitemapUrls } from './sitemap.ts';
import { FIXTURE_NAVIGATION_URLS, FIXTURE_SPA, fixtureBuild, fixturePage } from './spec-fixtures.ts';

const ORIGIN = 'https://pmd-online.com';
const dirs: string[] = [];
after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

interface SiteOptions {
    mutate?: (path: string, text: string) => string;
    sitemap?: (urls: string[]) => string[];
    ngsw?: boolean;
    sources?: SiteCheckInput['pages'];
    written?: string[];
    /** The app's own files to put in the build, by output path (`/index.html`, `/llms.txt`). */
    entry?: Record<string, string>;
    /** Files the generator wrote besides the pages, by output path under `/static/`; listed as written. */
    files?: Record<string, string>;
}

/** Writes pages into a fixture build the way build.ts does, and checks it. */
function check(pages: SitePage[], options: SiteOptions = {}): { problems: string[]; logs: string[] } {
    const outDir = fixtureBuild({ ngsw: options.ngsw ?? true });
    dirs.push(outDir);
    for (const [file, text] of Object.entries(options.entry ?? {})) writeFileSync(join(outDir, file), text);
    const site = createSiteContext(pages, FIXTURE_SPA);
    const stylesheet = '/static/site.abc.css';
    mkdirSync(join(outDir, 'static'));
    writeFileSync(join(outDir, stylesheet), 'body{}');
    const written = [stylesheet, '/sitemap.xml'];
    for (const [file, text] of Object.entries(options.files ?? {})) {
        writeFileSync(join(outDir, file), text);
        written.push(file);
    }
    for (const page of pages) {
        mkdirSync(join(outDir, page.path), { recursive: true });
        const text = renderPage(page, site, { stylesheet });
        writeFileSync(join(outDir, page.path, 'index.html'), options.mutate ? options.mutate(page.path, text) : text);
        written.push(`${page.path}index.html`);
    }
    const urls = sitemapUrls(ORIGIN, pages.map(page => page.path));
    writeFileSync(join(outDir, 'sitemap.xml'), renderSitemap(options.sitemap ? options.sitemap(urls) : urls));
    const logs: string[] = [];
    const problems = checkSite({
        outDir,
        origin: ORIGIN,
        pages: options.sources ?? pages.map(page => ({ path: page.path, source: 'pages/x/page.ts' })),
        written: options.written ?? written,
        spaTargets: FIXTURE_SPA,
        apiPostPrefix: API_POST_PREFIX,
        footerNotice: FOOTER_NOTICE,
        isStaticPath: isStaticSitePath,
        log: line => logs.push(line),
    });
    return { problems, logs };
}

const has = (problems: string[], pattern: RegExp) =>
    assert.ok(problems.some(p => pattern.test(p)), `expected a problem matching ${pattern}, got:\n${problems.join('\n') || '(none)'}`);

test('a well-formed site passes', () => {
    const parent = fixturePage({ path: '/wiki/parent/' });
    const child = fixturePage({
        path: '/wiki/parent/child/',
        parent: '/wiki/parent/',
        body: raw(
            '<p id="x"><a href="#x">here</a> <a href="/wiki/parent/">up</a> <a href="/wiki#items">items</a> <a href="/wiki#items?m=x">with inputs</a> <a href="/">play</a>' +
                ' <a href="/status.html#es">status</a> <a href="/robots.txt">robots</a> <a href="https://example.org/a">out</a></p>' +
                '<img src="https://assets.tahatime.com/a.png" alt="" width="40" height="40">' +
                '<table><tr><th scope="col">A</th></tr><tr><td>1</td></tr></table>',
        ),
        jsonLd: [{ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'P', url: `${ORIGIN}/wiki/parent/` }] }],
    });
    assert.deepEqual(check([parent, child]).problems, []);
});

test('titles: 10-60 characters, and unique', () => {
    const { problems } = check([
        fixturePage({ title: 'Too short' }),
        fixturePage({ title: 'x'.repeat(61) }),
        fixturePage({ title: 'The same title twice' }),
        fixturePage({ title: 'The same title twice' }),
    ]);
    has(problems, /title is 9 characters/);
    has(problems, /title is 61 characters/);
    has(problems, /title is the same as/);
});

test('descriptions: 70-160 characters, and unique', () => {
    const same = 'A description used by two pages, which is long enough to pass the length rule.';
    const { problems } = check([
        fixturePage({ description: 'Short.' }),
        fixturePage({ description: 'y'.repeat(161) }),
        fixturePage({ description: same }),
        fixturePage({ description: same }),
    ]);
    has(problems, /description is 6 characters/);
    has(problems, /description is 161 characters/);
    has(problems, /description is the same as/);
});

test("no page shares the root page's title or description: one search result per text across the sitemap", () => {
    const rootTitle = 'PMD Online: a free multiplayer fan game for the spec';
    const rootDescription = 'The root page of the fixture build, whose description no static page may repeat word for word.';
    const index = `<!DOCTYPE html><html lang="en"><head><title>${rootTitle}</title><meta name="description" content="${rootDescription}"></head><body><app-root></app-root></body></html>`;
    const { problems } = check([fixturePage({ title: rootTitle }), fixturePage({ description: rootDescription }), fixturePage()], { entry: { '/index.html': index } });
    has(problems, /title is the same as the root page's/);
    has(problems, /description is the same as the root page's/);
    assert.equal(problems.filter(p => /root page's/.test(p)).length, 2, problems.join('\n'));
});

test('one h1 and a lang', () => {
    has(check([fixturePage({ body: raw('<h1>Second</h1>') })]).problems, /has 2 h1 elements/);
    has(check([fixturePage()], { mutate: (_, t) => t.replace('<html lang="en">', '<html>') }).problems, /<html> has no lang/);
});

test('canonical and og:url are the page URL', () => {
    const page = fixturePage({ path: '/wiki/canon/' });
    has(check([page], { mutate: (_, t) => t.replace('rel="canonical" href="https://pmd-online.com/wiki/canon/"', 'rel="canonical" href="https://pmd-online.com/"') }).problems, /canonical is/);
    has(check([page], { mutate: (_, t) => t.replace('og:url" content="https://pmd-online.com/wiki/canon/"', 'og:url" content="https://pmd-online.com/wiki/other/"') }).problems, /og:url is/);
});

test('JSON-LD must parse, carry a schema.org context, an allowed type and its fields', () => {
    const bad = (text: string) => check([fixturePage({ body: raw(`<script type="application/ld+json">${text}</script>`) })]).problems;
    has(bad('{ nope'), /JSON-LD does not parse/);
    has(bad('{"@type": "WebPage", "name": "x", "url": "x"}'), /no schema.org @context/);
    has(bad('{"@context": "https://schema.org", "name": "x"}'), /no @type/);
    has(bad('{"@context": "https://schema.org", "@type": "Product", "name": "x"}'), /@type Product is not allowed/);
    has(bad('{"@context": "https://schema.org", "@type": "ItemList"}'), /ItemList lacks itemListElement/);
    has(bad('{"@context": "https://schema.org", "@type": "Article"}'), /Article lacks headline/);
    has(bad('{"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": "Q"}]}'), /no acceptedAnswer/);
    has(bad('{"@context": "https://schema.org", "@type": "WebPage", "name": "x", "url": "https://pmd-online.com/elsewhere/"}'), /url .* is not the page's/);
});

test('a BreadcrumbList is in order, over real pages, ending at the page', () => {
    const pageUrl = `${ORIGIN}/wiki/a/`;
    const resolver: LinkResolver = { internal: url => (['/', '/wiki/a/'].includes(url.pathname) ? null : 'not real') };
    const list = (items: unknown[]) => JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items });
    const crumb = (position: number, item: string) => ({ '@type': 'ListItem', position, name: 'n', item });
    assert.deepEqual(jsonLdProblems([list([crumb(1, `${ORIGIN}/`), crumb(2, pageUrl)])], pageUrl, ORIGIN, resolver), []);
    const order = jsonLdProblems([list([crumb(2, `${ORIGIN}/`), crumb(1, pageUrl)])], pageUrl, ORIGIN, resolver);
    assert.ok(order.some(p => /position 2, expected 1/.test(p)), order.join('\n'));
    const fake = jsonLdProblems([list([crumb(1, `${ORIGIN}/nowhere/`), crumb(2, pageUrl)])], pageUrl, ORIGIN, resolver);
    assert.ok(fake.some(p => /not real/.test(p)), fake.join('\n'));
    const last = jsonLdProblems([list([crumb(1, `${ORIGIN}/`)])], pageUrl, ORIGIN, resolver);
    assert.ok(last.some(p => /last crumb is not the page/.test(p)), last.join('\n'));
});

test('internal links and fragments resolve; links are https', () => {
    const body = (markup: string) => check([fixturePage({ body: raw(markup) })]).problems;
    has(body('<a href="/wiki/nowhere/">x</a>'), /"\/wiki\/nowhere\/": is not a generated page/);
    has(body('<a href="/wiki#nope">x</a>'), /"#nope" is not one of \/wiki's sections/);
    has(body('<a href="/wiki#nope?m=x">x</a>'), /"#nope\?m=x" is not one of \/wiki's sections/);
    has(body('<a href="#nope">x</a>'), /no id "nope" on this page/);
    has(body('<a href="/#play">x</a>'), /"#play" is not one of \/'s sections/);
    has(body('<a href="/status.html#nope">x</a>'), /no id "nope" in \/status.html/);
    has(body('<a href="/wiki/">x</a>'), /"\/wiki\/": is not a generated page/);
    has(body('<a href="http://example.org/">x</a>'), /is not https/);
    has(body('<a href="mailto:a@example.org">x</a>'), /is not https/);
    has(body('<a href="javascript:void(0)">x</a>'), /is not https/);
    has(body('<img src="/missing.png" alt="" width="1" height="1">'), /"\/missing.png": is not a generated page/);
});

test('nothing links under the API prefix: a page that has a GET there fails', () => {
    const body = (markup: string) => check([fixturePage({ body: raw(markup) })]).problems;
    const path = discussPath('move', 'tackle');
    const get = /is a GET under \/api\/pmd\/wiki\/discuss\//;
    for (const markup of [
        `<a href="${path}">x</a>`,
        `<a href="${path}" rel="nofollow">x</a>`,
        `<a href="${ORIGIN}${path}" rel="nofollow">x</a>`,
        `<a href="https://www.pmd-online.com${path}">x</a>`,
        `<img src="${path}" alt="" width="1" height="1">`,
        `<form><button formaction="${path}">x</button></form>`,
        `<form method="post"><button formaction="${path}" formmethod="get">x</button></form>`,
        `<form action="${path}"></form>`,
    ]) {
        has(body(markup), get);
    }
    for (const other of ['/api/pmd/save', '/api/pmd/wiki/discuss', `${API_POST_PREFIX}../../save`]) {
        has(body(`<a href="${other}" rel="nofollow">x</a>`), /is not a generated page/);
    }
    has(check([fixturePage()], { sitemap: urls => [...urls, ORIGIN + path] }).problems, /sitemap.xml: .*discuss\/move\/tackle is not a generated page/);
    has(check([fixturePage()], { entry: { '/llms.txt': `[Discuss](${ORIGIN}${path})` } }).problems, /llms.txt: link .* is a GET under/);
});

test('a form posts to a plain path under the API prefix, and nowhere else', () => {
    const body = (markup: string) => check([fixturePage({ body: raw(markup) })]).problems;
    const path = discussPath('move', 'tackle');
    const post = (inner: string) => body(`<form method="post">${inner}</form>`);
    assert.deepEqual(post(`<button formaction="${path}">x</button> <button type="button">y</button>`), []);
    assert.deepEqual(body(`<form method="POST" action="${path}"><button>x</button></form>`), []);
    assert.deepEqual(body('<form><button>x</button></form>'), [], 'a GET to a page of ours is no concern of this rule');

    has(body(`<button formaction="${path}">x</button>`), /is in no form/);
    has(post('<button>x</button>'), /formaction "" posts outside/);
    has(post('<input type="submit" formaction="/api/pmd/save">'), /<input> formaction "\/api\/pmd\/save" posts outside/);
    has(post(`<button formaction="https://example.org${path}">x</button>`), /posts outside/);
    for (const odd of [API_POST_PREFIX, `${path}?a=1`, `${path}#a`]) has(post(`<button formaction="${odd}">x</button>`), /is not a plain path under/);
});

test('no script but ld+json, and no on*= handler', () => {
    has(check([fixturePage({ body: raw('<script>alert(1)</script>') })]).problems, /has a <script>/);
    has(check([fixturePage({ body: raw('<script type="module" src="/x.js"></script>') })]).problems, /type="module"/);
    has(check([fixturePage({ body: raw('<p onclick="x()">x</p>') })]).problems, /has an onclick= handler/);
});

test("a page's own module script passes: empty, from /static/<name>.<hash>.js, a file in the output", () => {
    const script = '/static/suggest.0123456789ab.js';
    const tag = (body = '', src = script) => raw(`<script type="module" src="${src}">${body}</script>`);
    assert.deepEqual(check([fixturePage({ body: tag() })], { files: { [script]: 'export {};' } }).problems, []);
    has(check([fixturePage({ body: tag() })]).problems, /<script> src "\/static\/suggest\.0123456789ab\.js": is not a generated page/);
    has(check([fixturePage({ body: tag('alert(1)') })], { files: { [script]: '' } }).problems, /type="module" src="\/static\/suggest/);
    has(check([fixturePage({ body: tag('', '/static/suggest.js') })]).problems, /only application\/ld\+json, or an empty/);
    has(check([fixturePage({ body: tag('', 'https://example.org/static/suggest.0123456789ab.js') })]).problems, /only application\/ld\+json/);
    has(check([fixturePage({ body: raw(`<script src="${script}"></script>`) })], { files: { [script]: '' } }).problems, /has a <script src=/);
});

test('every img has alt, width and height; every th has scope', () => {
    const { problems } = check([fixturePage({ body: raw('<img src="https://assets.tahatime.com/a.png" width="4"><table><tr><th>A</th></tr></table>') })]);
    has(problems, /has no alt/);
    has(problems, /has no whole height/);
    has(problems, /<th>A<\/th> has no scope/);
});

test('ids are unique on a page', () => {
    has(check([fixturePage({ body: raw('<p id="main">x</p>') })]).problems, /id "main" is used twice/);
});

test('the footer notice is on every page', () => {
    has(check([fixturePage()], { mutate: (_, t) => t.replace(FOOTER_NOTICE, 'A fan game.') }).problems, /footer notice is missing/);
});

test('the sitemap lists every page, and only URLs that exist', () => {
    const page = fixturePage({ path: '/wiki/listed/' });
    has(check([page], { sitemap: urls => urls.filter(url => !url.endsWith('/listed/')) }).problems, /wiki\/listed\/ is missing/);
    has(check([page], { sitemap: urls => [...urls, `${ORIGIN}/wiki/ghost/`] }).problems, /ghost\/ is not a generated page/);
    has(check([page], { sitemap: urls => [...urls, 'https://example.org/'] }).problems, /is not on https:\/\/pmd-online.com/);
    assert.deepEqual(check([page], { sitemap: urls => [...urls, `${ORIGIN}/status.html`, `${ORIGIN}/wiki`] }).problems, []);
});

test('two modules emitting one path fail, naming both', () => {
    const page = fixturePage({ path: '/wiki/twice/' });
    const { problems } = check([page], {
        sources: [
            { path: page.path, source: 'pages/a/page.ts' },
            { path: page.path, source: 'pages/b/page.ts' },
        ],
    });
    has(problems, /\/wiki\/twice\/: emitted 2 times \(pages\/a\/page.ts, pages\/b\/page.ts\)/);
    assert.deepEqual(duplicateProblems([{ path: '/a/', source: 'x' }]), []);
});

test("the generator never writes the app's files", () => {
    const table = { '/favicon.ico': 'h' };
    assert.deepEqual(writtenProblems(['/wiki/a/index.html', '/sitemap.xml', '/static/site.1.css'], table), []);
    assert.deepEqual(writtenProblems(['/static/suggest-edit.0123456789ab.js'], table), [], "a page's own hashed module script");
    for (const file of ['/index.html', '/ngsw.json', '/main-ABC.js', '/static/x.mjs', '/static/suggest-edit.js', '/favicon.ico']) {
        assert.equal(writtenProblems([file], table).length, 1, file);
    }
    has(check([fixturePage()], { written: ['/robots.txt'] }).problems, /\/robots.txt: the generator wrote a file in ngsw.json's hashTable/);
});

test("a page the service worker answers with the game fails; with no ngsw.json the rule is skipped and says so", () => {
    assert.equal(isSpaNavigation('/wiki/contents/', FIXTURE_NAVIGATION_URLS), false);
    assert.equal(isSpaNavigation('/wiki/contents', FIXTURE_NAVIGATION_URLS), false);
    assert.equal(isSpaNavigation('/about/', FIXTURE_NAVIGATION_URLS), false);
    assert.equal(isSpaNavigation('/play/', FIXTURE_NAVIGATION_URLS), true);
    const page = fixturePage({ path: '/play/' });
    has(check([page]).problems, /the service worker answers \/play\/ with the game/);
    const skipped = check([page], { ngsw: false });
    assert.deepEqual(skipped.problems, []);
    assert.ok(skipped.logs.some(line => /no ngsw.json .* skipped the service-worker navigation rule/.test(line)), skipped.logs.join('\n'));
});

test('a page path is /x/y/ with lowercase segments and the trailing slash', () => {
    assert.equal(pathProblem('/wiki/contents/'), null);
    for (const path of ['/', '/wiki/contents', 'wiki/contents/', '/Wiki/', '/wiki//x/', '/wiki/../x/', '/a b/']) {
        assert.ok(pathProblem(path), path);
    }
});

test('textProblems names the first page a duplicate repeats', () => {
    const entry = (path: string) => ({ path, title: 'Same title here', description: 'd'.repeat(80) });
    const problems = textProblems([entry('/a/'), entry('/b/')]);
    assert.ok(problems.some(p => p === `/b/: title is the same as /a/'s: "Same title here"`), problems.join('\n'));
});

test('the check reads the files, not the renderer: a page with no file fails', () => {
    const page = fixturePage({ path: '/wiki/gone/' });
    const { problems } = check([page], {
        written: [],
        sources: [
            { path: page.path, source: 'pages/x/page.ts' },
            { path: '/wiki/unwritten/', source: 'pages/x/page.ts' },
        ],
    });
    has(problems, /\/wiki\/unwritten\/: no file at \/wiki\/unwritten\/index.html/);
});

test("the static prefixes are the app's: the sections and their pages, and every page under /wiki/ but the reader", () => {
    for (const path of ['/about', '/about/', '/guide/x/', '/es/', '/ja/wiki/', '/wiki/contents/', '/wiki/x']) {
        assert.equal(isStaticSitePath(path), true, path);
    }
    for (const path of ['/', '/wiki', '/wiki/', '/status.html', '/favicon.ico', '/aboutx/', '/play/']) {
        assert.equal(isStaticSitePath(path), false, path);
    }
});

test('textLinks finds Markdown link targets and bare URLs, without the punctuation after them', () => {
    const text = [
        '# Site',
        '',
        '> Play at https://pmd-online.com/. Or https://pmd-online.com/guide/, then (https://pmd-online.com/about/).',
        '',
        '- [Contents](https://pmd-online.com/wiki/contents/): every page.',
        '- [Relative](/wiki/items/#food "Food")',
        '- [Angled](<https://pmd-online.com/wiki/pokemon/>)',
    ].join('\n');
    assert.deepEqual(textLinks(text), [
        'https://pmd-online.com/wiki/contents/',
        '/wiki/items/#food',
        'https://pmd-online.com/wiki/pokemon/',
        'https://pmd-online.com/',
        'https://pmd-online.com/guide/',
        'https://pmd-online.com/about/',
    ]);
});

test('htmlLinks reads every a, area and link href as written', () => {
    const doc = parseHtml('<head><link rel="icon" href="favicon.ico"></head><body><a href="/about/">a</a><a>none</a><map><area href="/guide/"></map></body>');
    assert.deepEqual(htmlLinks(doc), ['favicon.ico', '/about/', '/guide/']);
});

test('entryLinkProblems: a link under a static prefix is a generated page, exactly, with its fragment', () => {
    const pageIds = new Map([['/about/', new Set(['faq'])], ['/wiki/contents/', new Set<string>()]]);
    const options = { origin: ORIGIN, apiPostPrefix: API_POST_PREFIX, isStaticPath: isStaticSitePath, pageIds };
    const fine = ['/about/', 'about/#faq', `${ORIGIN}/wiki/contents/`, '/', '/wiki', '/wiki/#items', '/status.html', 'favicon.ico', 'https://example.org/about/x/', 'mailto:a@b.c'];
    assert.deepEqual(entryLinkProblems('/index.html', fine, options), []);
    assert.deepEqual(entryLinkProblems('/llms.txt', ['/about', '/guide/', `${ORIGIN}/wiki/gone/`, '/about/#nope'], options), [
        '/llms.txt: link "/about" points under a static prefix, but /about is not a generated page',
        '/llms.txt: link "/guide/" points under a static prefix, but /guide/ is not a generated page',
        `/llms.txt: link "${ORIGIN}/wiki/gone/" points under a static prefix, but /wiki/gone/ is not a generated page`,
        '/llms.txt: link "/about/#nope": no id "nope" on /about/',
    ]);
});

test("the built index.html's and llms.txt's links into the static prefixes must resolve; a missing one is skipped and says so", () => {
    const about = fixturePage({ path: '/about/', body: raw('<p id="faq">Questions.</p>') });
    const index = (links: string) =>
        `<!DOCTYPE html><html lang="en"><head><base href="/"><link rel="icon" href="favicon.ico"></head><body><app-root><main>${links}</main></app-root></body></html>`;
    const passing = check([about], {
        entry: {
            '/index.html': index('<a href="/about/">about</a> <a href="/about/#faq">faq</a> <a href="/wiki#items">reader</a> <a href="/status.html">status</a>'),
            '/llms.txt': `# Site\n\n- [About](${ORIGIN}/about/): about.\n- Play: ${ORIGIN}/\n`,
        },
    });
    assert.deepEqual(passing.problems, []);

    const failing = check([about], {
        entry: {
            '/index.html': index('<a href="/guide/">guide</a> <a href="/about">about</a>'),
            '/llms.txt': `# Site\n\n- [Contents](${ORIGIN}/wiki/contents/): every page.\n- See ${ORIGIN}/about/#gone.\n`,
        },
    }).problems;
    assert.deepEqual(failing, [
        '/index.html: link "/guide/" points under a static prefix, but /guide/ is not a generated page',
        '/index.html: link "/about" points under a static prefix, but /about is not a generated page',
        `/llms.txt: link "${ORIGIN}/wiki/contents/" points under a static prefix, but /wiki/contents/ is not a generated page`,
        `/llms.txt: link "${ORIGIN}/about/#gone": no id "gone" on /about/`,
    ]);

    const skipped = check([about], { entry: { '/index.html': index('<a href="/guide/">guide</a>') } });
    has(skipped.problems, /\/index.html: link "\/guide\/"/);
    assert.ok(skipped.logs.some(line => /no \/llms.txt in .*: skipped its links into the static pages/.test(line)), skipped.logs.join('\n'));
});

test('check.ts imports nothing from the game (it is meant to move to libs/kit)', () => {
    const source = readFileSync(join(import.meta.dirname, 'check.ts'), 'utf8');
    const imports = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map(match => match[1]);
    assert.deepEqual(imports.filter(spec => !spec.startsWith('node:')), []);
    assert.ok(!/require\('(?!jsdom)/.test(source));
});

test('a page parsed and released is not kept by the shared jsdom window', () => {
    // jsdom 27.4 kept every page reachable from the parser's window: its
    // selector engine's listeners held each page's query results, and the
    // `window.<id>` table held every element with an id, and each open
    // <details> has a timer that holds its page. ~1 MB a page ran the
    // generator out of Node's default heap at ~1,100 pages. 300 such pages
    // would grow the heap by ~300 MB; released, they grow it by a few.
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const rows = Array.from({ length: 400 }, (_, i) => `<tr id="r${i}"><th scope="row">${i}</th><td><a href="/x/#r${i}">x</a></td></tr>`).join('');
    const page = `<!DOCTYPE html><html lang="en"><head><title>t</title><meta name="description" content="d"></head><body><main id="main"><table>${rows}</table><details open><summary>s</summary><table>${rows.replace(/ id="[^"]*"/g, '')}</table></details></main></body></html>`;
    const read = () => {
        const doc = parseHtml(page);
        doc.querySelectorAll('*');
        doc.querySelector('meta[name="description"]')?.getAttribute('content');
        assert.ok(doc.querySelector('main')?.textContent);
        releaseHtml(doc);
        assert.equal(doc.documentElement, null, 'the document is empty after');
    };
    read();
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 300; i++) read();
    gc();
    const grown = (process.memoryUsage().heapUsed - before) / 2 ** 20;
    assert.ok(grown < 40, `the heap grew ${grown.toFixed(1)} MiB over 300 pages`);
});
