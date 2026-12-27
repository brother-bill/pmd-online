/**
 * The search page: without its script it lists every page of the real site,
 * in the start page's groups; its script imports nothing,
 * and on the page as the build renders it (in a jsdom window, the index
 * stood in for) it reads `?q=`, ranks, links and counts.
 */
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { compilePageScript, loadPages } from '../../core/build.ts';
import { parseHtml } from '../../core/check.ts';
import { html } from '../../core/html.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { searchEntry, writeSearchIndex } from '../../core/search-index.ts';
import { PAGES_DIR, SEARCH_PATH, spaLinkTargets } from '../../core/site.ts';
import { FIXTURE_SPA, fixturePage } from '../../core/spec-fixtures.ts';
import { CONTENTS_PATH, startGroups } from '../contents/page.ts';
import { pageGroups, pages, SEARCH_SCRIPT } from './page.ts';
import { installSearch, MAX_SHOWN, MESSAGES, queryTerms, search, statusLine, type SearchPage } from './search.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new (html: string) => { window: { document: Document } } };

const [searchPage] = pages();
const INDEX_URL = '/static/search-index.0123456789ab.json';

test('the search page is /wiki/search/, under the contents, with its script', () => {
    assert.equal(pages().length, 1);
    assert.equal(searchPage.path, SEARCH_PATH);
    assert.equal(searchPage.parent, CONTENTS_PATH);
    assert.equal(searchPage.script, SEARCH_SCRIPT);
});

test("the script imports nothing, and the build's copy is a module that runs nothing without a page", async () => {
    const js = compilePageScript(SEARCH_SCRIPT);
    const module = (await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)) as { installSearch?: unknown; search?: unknown };
    assert.equal(typeof module.installSearch, 'function');
    assert.equal(typeof module.search, 'function');
});

test('without the script the page lists every page of the real site once, in the start page\'s groups', async () => {
    const all = (await loadPages(PAGES_DIR)).map(entry => entry.page);
    const site = createSiteContext(all, await spaLinkTargets());
    const doc = parseHtml(renderPage(site.page(SEARCH_PATH)!, site, { stylesheet: '/s.css' }));
    const listed = [...doc.querySelectorAll('[data-search-all] a')].map(a => a.getAttribute('href'));
    const expected = [...new Set(all.map(page => page.path))].filter(path => path !== SEARCH_PATH);
    assert.ok(expected.length > 1000, `${expected.length} pages`);
    assert.deepEqual([...listed].sort(), [...expected].sort(), 'every page but this one, each once');
    const groups = [...doc.querySelectorAll('[data-search-all] h2')].map(h2 => h2.textContent);
    assert.deepEqual(groups, [...startGroups(site).map(group => group.title), 'More pages']);
    assert.ok(doc.querySelector('[data-search-off]'), 'the page says the search needs JavaScript');
});

test('each page sits under its nearest hub, through pages that are not hubs; pages under no hub come last', () => {
    const dungeons = fixturePage({ path: '/wiki/dungeons/', hub: { label: 'Dungeons', order: 1 } });
    const woods = fixturePage({ path: '/wiki/dungeons/woods/', parent: '/wiki/dungeons/', h1: 'Tiny Woods' });
    const floor = fixturePage({ path: '/wiki/dungeons/woods/floor/', parent: '/wiki/dungeons/woods/', h1: 'Floor' });
    const bosses = fixturePage({ path: '/wiki/dungeons/bosses/', parent: '/wiki/dungeons/', hub: { label: 'Bosses', order: 1 } });
    const boss = fixturePage({ path: '/wiki/dungeons/bosses/one/', parent: '/wiki/dungeons/bosses/', h1: 'Boss one' });
    const lone = fixturePage({ path: '/wiki/lone/', h1: 'Lone page' });
    const site = createSiteContext([searchPage, dungeons, woods, floor, bosses, boss, lone], FIXTURE_SPA);
    const { groups, ungrouped } = pageGroups(site);
    assert.deepEqual(groups.map(group => [group.title, group.hubs.map(hub => hub.label)]), [['Look it up', ['Dungeons']]]);
    const [hub] = groups[0].hubs;
    assert.deepEqual(hub.pages.map(page => page.h1), ['Tiny Woods', 'Floor']);
    assert.deepEqual(hub.hubs.map(below => below.hub.path), ['/wiki/dungeons/bosses/']);
    assert.deepEqual(hub.hubs[0].pages.map(page => page.h1), ['Boss one']);
    assert.deepEqual(ungrouped.map(page => page.h1), ['Lone page'], 'the search page does not list itself');
});

/** Index entries as the build reads them, from rendered fixture pages. */
function indexOf(list: SitePage[]): SearchPage[] {
    const site = createSiteContext(list, FIXTURE_SPA);
    const entries = list.map(page => searchEntry(page.path, renderPage(page, site, { stylesheet: '/s.css' }), { rows: page.searchRows, byName: page.searchByName }));
    return (JSON.parse(writeSearchIndex(entries).json) as { pages: SearchPage[] }).pages;
}

const friendAreas = fixturePage({ path: '/wiki/friend-areas/', title: 'Friend areas in PMD Online, every one', h1: 'Friend areas', body: html`<p>Where recruits live.</p>` });
const recruiting = fixturePage({
    path: '/wiki/recruiting/',
    h1: 'Recruiting',
    body: html`<p>How to recruit.</p><h2 id="area">Your friend area</h2><p>Room for more.</p>`,
});
const camps = fixturePage({
    path: '/wiki/camps/',
    h1: 'Base camps',
    description: 'Base camps are the friend area of PMD Online: a description long enough for the rule, with words.',
});
const pond = fixturePage({ path: '/wiki/pond/', h1: 'Whiscash Pond', body: html`<p>A friend waits by the area near the pond.</p>` });
const spread = fixturePage({ path: '/wiki/spread/', h1: 'Friends', body: html`<p>An area of the town.</p>` });
const unrelated = fixturePage({ path: '/wiki/moves/', h1: 'Moves', body: html`<p>Every move.</p>` });
const INDEX = indexOf([unrelated, spread, pond, camps, recruiting, friendAreas]);

test('every term is required; results rank title, heading, description, body, then terms spread over fields', () => {
    const results = search(INDEX, 'friend area');
    assert.deepEqual(
        results.map(result => [result.href, result.rank]),
        [
            ['/wiki/friend-areas/', 0],
            ['/wiki/recruiting/#area', 1],
            ['/wiki/camps/', 2],
            ['/wiki/pond/', 3],
            ['/wiki/spread/', 4],
        ],
    );
    assert.equal(results[1].heading, 'Your friend area', 'a heading match links to the heading');
    assert.deepEqual(search(INDEX, 'friend zebra'), [], 'a page must have every term');
    assert.deepEqual(search(INDEX, '   '), []);
    assert.deepEqual(search(INDEX, 'riend'), [], 'a term matches at the start of a word');
    assert.deepEqual(queryTerms("Farfetch'd  farfetch’d"), ['farfetchd']);
});

test('within a rank, an h1 with every term, then more of the terms in the title, then the shorter title, comes first', () => {
    const index = indexOf([
        fixturePage({ path: '/wiki/pikachu-moves/', h1: 'Pikachu moves' }),
        fixturePage({ path: '/wiki/pikachu/', h1: 'Pikachu' }),
    ]);
    assert.deepEqual(search(index, 'pikachu').map(result => result.href), ['/wiki/pikachu/', '/wiki/pikachu-moves/']);
    const evolution = indexOf([
        fixturePage({ path: '/wiki/pokemon/muk/', title: 'Muk in PMD Online: moves, evolution', h1: 'Muk' }),
        fixturePage({ path: '/wiki/evolution/', title: 'How evolving works in PMD Online', h1: 'Evolution guide' }),
    ]);
    assert.deepEqual(search(evolution, 'evolution').map(result => result.href), ['/wiki/evolution/', '/wiki/pokemon/muk/']);
});

/** A type's page as the search sees it: a named row for each move. */
const typePage = (type: string, moves: string[]) =>
    fixturePage({
        path: `/wiki/moves/${type.toLowerCase()}/`,
        title: `${type} moves | PMD Online wiki`,
        h1: `${type} moves`,
        // Longer than the excerpt, so a name is found by its row alone.
        body: html`<p>${'How they work in a dungeon. '.repeat(20)}</p><table>${moves.map(name => html`<tr id="${name.toLowerCase().replace(/[^a-z]/g, '')}"><th scope="row">${name}</th><td>90</td></tr>`)}</table>`,
        searchRows: true,
    });
const MOVES = indexOf([
    typePage('Fire', ['Fire Fang', 'Flamethrower']),
    typePage('Psychic', ['Psychic', 'Psychic Fangs']),
    typePage('Bug', ['U-turn']),
    fixturePage({ path: '/wiki/pokemon/psyduck/', h1: 'Psyduck', body: html`<p>It learns Flamethrower from nobody.</p>` }),
]);
const hrefs = (query: string) => search(MOVES, query).map(result => result.href);

test('a named row is a result of its own that opens the row, before a page that only mentions the name', () => {
    const [flamethrower, psyduck] = search(MOVES, 'FLAMETHROWER');
    assert.deepEqual([flamethrower.href, flamethrower.row, flamethrower.heading], ['/wiki/moves/fire/#flamethrower', 'Flamethrower', null]);
    assert.deepEqual([psyduck.href, psyduck.row], ['/wiki/pokemon/psyduck/', null]);
    assert.deepEqual(hrefs('u-turn'), ['/wiki/moves/bug/#uturn']);
    assert.deepEqual(hrefs('flamet'), ['/wiki/moves/fire/#flamethrower', '/wiki/pokemon/psyduck/'], 'the start of a name is enough');
});

test('a name typed in full comes first; short of that, a page comes before the rows', () => {
    assert.deepEqual(hrefs('psychic'), ['/wiki/moves/psychic/#psychic', '/wiki/moves/psychic/', '/wiki/moves/psychic/#psychicfangs']);
    assert.deepEqual(hrefs('fire'), ['/wiki/moves/fire/', '/wiki/moves/fire/#firefang']);
});

test('a row is also found by its name and its page’s, but never by its page’s alone', () => {
    assert.deepEqual(hrefs('flamethrower move'), ['/wiki/moves/fire/#flamethrower']);
    assert.deepEqual(hrefs('fire flamethrower'), ['/wiki/moves/fire/#flamethrower']);
    assert.deepEqual(hrefs('bug moves'), ['/wiki/moves/bug/']);
});

test('spaces and hyphens in a row’s name do not count', () => {
    for (const query of ['uturn', 'u turn', 'U-Turn', 'uturn move', 'bug uturn']) assert.deepEqual(hrefs(query), ['/wiki/moves/bug/#uturn'], query);
    for (const query of ['flame thrower', 'flame-thrower', 'flame thrower move', 'fire flame thrower', 'flame thr']) {
        assert.deepEqual(hrefs(query), ['/wiki/moves/fire/#flamethrower'], query);
    }
    assert.deepEqual(hrefs('firefang'), ['/wiki/moves/fire/#firefang']);
    assert.deepEqual(hrefs('psychicf'), ['/wiki/moves/psychic/#psychicfangs'], 'the start of a name is enough');
    assert.deepEqual(hrefs('turnu'), [], 'the words keep their order');
    assert.deepEqual(hrefs('lamethrower'), [], 'and start where a word does');
});

/** A move's own page as the search sees it. */
const movePage = (name: string, type: string) =>
    fixturePage({
        path: `/wiki/move/${name.toLowerCase().replace(/[^a-z]+/g, '-')}/`,
        title: `${name} in PMD Online: power, range, who learns it`,
        description: `${name}, a ${type} move in PMD Online: physical, 100% accuracy, 12 PP. What it does and every Pokémon that learns it by level, TM or egg.`,
        h1: name,
        body: html`<p>It hits.</p><h2 id="how-to-get-it">How to get it</h2>`,
        searchByName: true,
    });
const MOVE_PAGES = indexOf([
    typePage('Fire', ['Max Flare']),
    fixturePage({ path: '/wiki/moves/', title: 'Moves in PMD Online and their range', h1: 'Moves', body: html`<h2 id="range">Range</h2>` }),
    ...[['Fire Punch', 'Fire'], ['Flamethrower', 'Fire'], ['U-turn', 'Bug']].map(([name, type]) => movePage(name, type)),
]);

test('a page about one move is found as a row is: by its name, spaces and hyphens aside, and with its type', () => {
    const found = (query: string) => search(MOVE_PAGES, query).map(result => result.href);
    for (const query of ['U-turn', 'uturn', 'u turn', 'uturn move', 'bug uturn']) assert.deepEqual(found(query), ['/wiki/move/u-turn/'], query);
    for (const query of ['flamet', 'flame thrower', 'fire flamethrower']) assert.deepEqual(found(query), ['/wiki/move/flamethrower/'], query);
    assert.deepEqual(found('firepu'), ['/wiki/move/fire-punch/']);
    assert.equal(search(MOVE_PAGES, 'u-turn')[0].row, null, 'it is a page, listed with its own description');
});

test('those pages come after a page that covers more, and the words they all share do not bury it', () => {
    const found = (query: string) => search(MOVE_PAGES, query).map(result => result.href);
    assert.deepEqual(found('fire'), ['/wiki/moves/fire/', '/wiki/move/fire-punch/', '/wiki/move/flamethrower/']);
    assert.equal(found('range')[0], '/wiki/moves/');
    assert.equal(found('range').length, 4, 'still found, after it');
});

test('the status line counts the results, says what was searched, and says when the list is cut', () => {
    assert.equal(statusLine(12, ' friend   area '), '12 results for friend area');
    assert.equal(statusLine(1, 'pond'), '1 result for pond');
    assert.equal(statusLine(0, 'zebra'), 'No results for zebra');
    assert.equal(statusLine(1200, 'pokemon'), `1,200 results for pokemon, showing the first ${MAX_SHOWN}`);
});

/** The search page as the build renders it, in a jsdom window. */
function searchDocument(): Document {
    const site = createSiteContext([searchPage, ...[unrelated, spread, pond, camps, recruiting, friendAreas]], FIXTURE_SPA);
    return new JSDOM(renderPage(searchPage, { ...site, searchIndex: INDEX_URL }, { stylesheet: '/s.css', script: '/static/search.0123456789ab.js' })).window.document;
}

test('with the script: ?q= goes back in the field, the index is fetched, the results replace the list and one polite line counts them', async () => {
    const doc = searchDocument();
    const asked: string[] = [];
    await installSearch(doc, '?q=friend+area', url => {
        asked.push(url);
        return Promise.resolve({ version: 1, pages: INDEX });
    });
    assert.deepEqual(asked, [INDEX_URL]);
    assert.equal(doc.querySelector<HTMLInputElement>('header form[role="search"] input[name="q"]')!.value, 'friend area');
    const status = doc.querySelector('[data-search-status]')!;
    assert.equal(status.getAttribute('role'), 'status', 'a polite live region');
    assert.equal(doc.querySelectorAll('[role="status"]').length, 1, 'one status line');
    assert.equal(status.textContent, '5 results for friend area');
    const links = [...doc.querySelectorAll('[data-search-results] li a')];
    assert.deepEqual(links.map(a => a.getAttribute('href')), ['/wiki/friend-areas/', '/wiki/recruiting/#area', '/wiki/camps/', '/wiki/pond/', '/wiki/spread/']);
    assert.equal(links[1].textContent, 'Recruiting: Your friend area');
    assert.equal(doc.querySelector<HTMLElement>('[data-search-results]')!.hidden, false);
    assert.equal(doc.querySelector<HTMLElement>('[data-search-all]')!.hidden, true);
    assert.equal(doc.querySelector<HTMLElement>('[data-search-off]')!.hidden, true);
});

test('a row is listed by its name, with the page it is on under it', async () => {
    const doc = searchDocument();
    await installSearch(doc, '?q=u-turn', () => Promise.resolve({ version: 1, pages: MOVES }));
    const item = doc.querySelector('[data-search-results] li')!;
    assert.equal(item.querySelector('a')!.getAttribute('href'), '/wiki/moves/bug/#uturn');
    assert.equal(item.querySelector('a')!.textContent, 'U-turn');
    assert.equal(item.querySelector('p')!.textContent, 'On the Bug moves page.');
    assert.equal(doc.querySelector('[data-search-status]')!.textContent, '1 result for u-turn');
});

test('no results: the line says so and the full list stays', async () => {
    const doc = searchDocument();
    await installSearch(doc, '?q=zebra', () => Promise.resolve({ version: 1, pages: INDEX }));
    assert.equal(doc.querySelector('[data-search-status]')!.textContent, 'No results for zebra');
    assert.equal(doc.querySelector<HTMLElement>('[data-search-results]')!.hidden, true);
    assert.equal(doc.querySelector<HTMLElement>('[data-search-all]')!.hidden, false);
});

test('no query: nothing is fetched, nothing announced, the full list stays', async () => {
    const doc = searchDocument();
    let fetched = false;
    await installSearch(doc, '', () => {
        fetched = true;
        return Promise.resolve({});
    });
    assert.equal(fetched, false);
    assert.equal(doc.querySelector('[data-search-status]')!.textContent, '');
    assert.equal(doc.querySelector<HTMLElement>('[data-search-all]')!.hidden, false);
});

test('an index that will not load says so, and the full list stays', async () => {
    for (const load of [() => Promise.reject(new Error('offline')), () => Promise.resolve('not an index')]) {
        const doc = searchDocument();
        await installSearch(doc, '?q=pond', load);
        assert.equal(doc.querySelector('[data-search-status]')!.textContent, MESSAGES.failed);
        assert.equal(doc.querySelector<HTMLElement>('[data-search-all]')!.hidden, false);
    }
});

test('a result shows the page as the page has it: text, never markup', async () => {
    const doc = searchDocument();
    const page: SearchPage = { path: '/wiki/x/', title: 'X', h1: '<img src=x onerror=alert(1)>', description: '<b>bold</b>', headings: [], text: '' };
    await installSearch(doc, '?q=img', () => Promise.resolve({ version: 1, pages: [page] }));
    const item = doc.querySelector('[data-search-results] li')!;
    assert.equal(item.querySelector('img'), null);
    assert.equal(item.querySelector('a')!.textContent, '<img src=x onerror=alert(1)>');
    assert.equal(item.querySelector('p')!.textContent, '<b>bold</b>');
});
