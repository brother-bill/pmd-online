import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { fixturePage } from '../../core/spec-fixtures.ts';
import { CONTENTS_PATH, flattenHubs, hubTree, pages } from './page.ts';

const hub = (path: string, label: string, order: number, parent?: string): SitePage =>
    fixturePage({ path, parent, hub: { label, order }, description: `${label} hub description that is long enough for the length rule.` });

const dungeons = hub('/wiki/dungeons/', 'Dungeons', 2, CONTENTS_PATH);
const bosses = hub('/wiki/dungeons/bosses/', 'Bosses', 1, '/wiki/dungeons/');
const leaf = fixturePage({ path: '/wiki/dungeons/tiny-woods/', parent: '/wiki/dungeons/' });
const deep = hub('/wiki/dungeons/tiny-woods/notes/', 'Notes', 1, '/wiki/dungeons/tiny-woods/');
const items = hub('/wiki/items/', 'Items', 1, CONTENTS_PATH);
const moves = hub('/wiki/moves/', 'Moves', 1);

test('the contents page is /wiki/contents/, in the nav, with its ticket title', () => {
    const [page] = pages();
    assert.equal(page.path, CONTENTS_PATH);
    assert.equal(page.title, 'PMD Online wiki contents');
    assert.ok(page.nav);
    assert.equal(pages().length, 1);
});

test('hubs group under their nearest hub ancestor, each level by order then label', () => {
    const [contents] = pages();
    const site = createSiteContext([contents, dungeons, leaf, deep, bosses, items, moves], {});
    const tree = hubTree(site);
    assert.deepEqual(tree.map(n => n.page.hub!.label), ['Items', 'Moves', 'Dungeons']);
    assert.deepEqual(tree[2].children.map(n => n.page.hub!.label), ['Bosses', 'Notes'], 'Notes skips the non-hub between');
    assert.deepEqual(flattenHubs(tree).map(p => p.hub!.label), ['Items', 'Moves', 'Dungeons', 'Bosses', 'Notes']);
});

test('the page lists the hubs then the in-game wiki, and its ItemList says the same in the same order', async () => {
    const [contents] = pages();
    const site = createSiteContext([contents, dungeons, bosses, items], await spaLinkTargets());
    const doc = parseHtml(renderPage(contents, site, { stylesheet: '/s.css' }));
    const groups = [...doc.querySelectorAll('main h2')].map(h => h.textContent);
    assert.deepEqual(groups, ['Items', 'Dungeons', 'How the game works']);
    assert.ok(doc.querySelector('main a[href="/wiki/dungeons/bosses/"]'), 'a nested hub is listed under its group');

    const list = [...doc.querySelectorAll('script[type="application/ld+json"]')]
        .map(s => JSON.parse(s.textContent!))
        .find(node => node['@type'] === 'ItemList');
    const urls = list.itemListElement.map((item: { url: string }) => item.url);
    assert.deepEqual(urls, [
        'https://pmd-online.com/wiki/items/',
        'https://pmd-online.com/wiki/dungeons/',
        'https://pmd-online.com/wiki/dungeons/bosses/',
        ...WIKI_SECTIONS.map(section => `https://pmd-online.com/wiki#${section.id}`),
    ]);
    const links = [...doc.querySelectorAll('main a')].map(a => a.getAttribute('href'));
    for (const section of WIKI_SECTIONS) assert.ok(links.includes(`/wiki#${section.id}`), section.id);
});

test('with no hub landed yet the page still lists the in-game wiki', async () => {
    const [contents] = pages();
    const site = createSiteContext([contents], await spaLinkTargets());
    const doc = parseHtml(renderPage(contents, site, { stylesheet: '/s.css' }));
    assert.deepEqual([...doc.querySelectorAll('main h2')].map(h => h.textContent), ['How the game works']);
});
