import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { WIKI_ENTRIES, WIKI_GROUPS, WIKI_LOOK_UP, wikiEntryPath } from '../../../../src/app/features/wiki/wiki-groups.ts';
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { loadPages } from '../../core/build.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { PAGES_DIR, SEARCH_PATH, spaLinkTargets } from '../../core/site.ts';
import { FIXTURE_SPA, fixturePage } from '../../core/spec-fixtures.ts';
import { CONTENTS_PATH, flattenEntries, pages, startGroups, TILE_LINES } from './page.ts';

const [contents] = pages();
const hub = (path: string, label: string, order?: number, parent?: string): SitePage => fixturePage({ path, parent, hub: { label, order } });
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The real site, and its start page as the build draws it. */
const real = (async () => {
    const all = (await loadPages(PAGES_DIR)).map(entry => entry.page);
    const site = createSiteContext(all, await spaLinkTargets());
    return { site, doc: parseHtml(renderPage(site.page(CONTENTS_PATH)!, site, { stylesheet: '/s.css' })) };
})();

test('the start page is /wiki/contents/, the address every old link has', () => {
    assert.equal(pages().length, 1);
    assert.equal(CONTENTS_PATH, '/wiki/contents/');
    assert.equal(contents.path, CONTENTS_PATH);
    assert.equal(contents.title, 'PMD Online wiki contents');
});

test('every entry of the table is a real page, and every hub of the site is listed exactly once', async () => {
    const { site } = await real;
    assert.deepEqual(WIKI_ENTRIES.map(wikiEntryPath).filter(path => !site.page(path)), [], 'entries with no page');
    const listed = startGroups(site).flatMap(group => flattenEntries(group.entries)).map(entry => entry.page.path);
    const hubs = site.pages.filter(page => page.hub).map(page => page.path);
    assert.deepEqual(hubs.filter(path => !listed.includes(path)), [], 'in no group: give it a place in wiki-groups.ts');
    assert.deepEqual(listed.filter((path, i) => listed.indexOf(path) !== i), [], 'in two places');
    for (const { id } of WIKI_SECTIONS) assert.ok(listed.includes(`/wiki/${id}/`), id);
});

test('the page links every one of them, and its ItemList says the same in the same order', async () => {
    const { site, doc } = await real;
    const listed = startGroups(site).flatMap(group => flattenEntries(group.entries)).map(entry => entry.page.path);
    const links = [...doc.querySelectorAll('main a')].map(a => a.getAttribute('href'));
    assert.deepEqual([...links].sort(), [...listed].sort(), 'each once');
    const list = [...doc.querySelectorAll('script[type="application/ld+json"]')]
        .map(s => JSON.parse(s.textContent!))
        .find(node => node['@type'] === 'ItemList');
    assert.deepEqual(list.itemListElement.map((item: { url: string }) => item.url), listed.map(path => `https://pmd-online.com${path}`));
});

test('it reads as the first sketch of doc 101: Moves first, six tiles, seven groups', async () => {
    const { doc } = await real;
    assert.equal(text(doc.querySelector('h1')), 'PMD Online wiki');
    assert.deepEqual([...doc.querySelectorAll('nav[aria-label="Site"] a')].map(text), ['Wiki', 'Moves', 'Pokémon', 'Items', 'Dungeons', 'How to play']);
    assert.deepEqual([...doc.querySelectorAll('main h2')].map(text), WIKI_GROUPS.map(group => group.title));
    const tiles = [...doc.querySelectorAll('.site-tiles > li')];
    assert.deepEqual(tiles.map(tile => text(tile.querySelector('h3'))), ['Moves', 'Pokémon', 'Items', 'Dungeons', 'Abilities', 'Status conditions']);
    assert.deepEqual(Object.keys(TILE_LINES).sort(), WIKI_LOOK_UP.entries.map(wikiEntryPath).sort(), 'a line for each');
    const lines = tiles.map(tile => text(tile.querySelector('p')));
    assert.match(lines[0], /^All 892 moves: .* Or go straight to a type: Normal · Fire · .* · Fairy$/);
    assert.match(lines[1], /^\d{3,} Pokémon: /);
    assert.equal(lines[2], 'By kind: food, berries, drinks, seeds, orbs, held items, throwing items, TMs, keys, boxes, materials and tools. Exclusive items too.');
    assert.match(lines[3], /^104 dungeons: /);
});

test('its search form is the only one on the page', async () => {
    const { doc } = await real;
    const forms = [...doc.querySelectorAll('form[role="search"]')];
    assert.equal(forms.length, 1);
    assert.ok(forms[0].closest('main'));
    assert.equal(forms[0].getAttribute('action'), SEARCH_PATH);
    assert.equal(text(forms[0].querySelector('label')), 'Search for a move, a Pokémon, an item or a dungeon');
    assert.ok(forms[0].querySelector('label input[name="q"]'));
});

test('a hub the table does not name follows the nearest hub above it, by order then label', () => {
    const site = createSiteContext(
        [
            contents,
            hub('/wiki/dungeons/', 'Dungeons', undefined, CONTENTS_PATH),
            hub('/wiki/dungeons/bosses/', 'Bosses', 2, '/wiki/dungeons/'),
            fixturePage({ path: '/wiki/dungeons/tiny-woods/', parent: '/wiki/dungeons/' }),
            hub('/wiki/dungeons/tiny-woods/notes/', 'Notes', 1, '/wiki/dungeons/tiny-woods/'),
            hub('/wiki/dungeons/bosses/first/', 'First', 1, '/wiki/dungeons/bosses/'),
            hub('/wiki/nowhere/', 'In no group', 1, CONTENTS_PATH),
        ],
        FIXTURE_SPA,
    );
    const groups = startGroups(site);
    assert.deepEqual(groups.map(group => group.title), ['Look it up'], 'a group with no page yet is left out');
    assert.deepEqual(flattenEntries(groups[0].entries).map(entry => entry.label), ['Dungeons', 'Notes', 'Bosses', 'First'], 'Notes skips the page between that is no hub');
});

test('with none of its pages built yet the start page still renders', () => {
    const doc = parseHtml(renderPage(contents, createSiteContext([contents], FIXTURE_SPA), { stylesheet: '/s.css' }));
    assert.equal(doc.querySelectorAll('main a, main h2').length, 0);
});
