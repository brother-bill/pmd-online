import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { WIKI_START } from '../../../src/app/features/wiki/wiki-groups.ts';
import { parseHtml } from './check.ts';
import { html } from './html.ts';
import { pageHash } from './lastmod.ts';
import { breadcrumbTrail, createSiteContext, headerLinks, MAIN_ID, renderPage } from './layout.ts';
import { ABOUT_PATH, FOOTER_NOTICE, PRIVACY_PATH, SEARCH_PATH, SITE_NAME, SITE_ORIGIN } from './site.ts';
import { FIXTURE_SPA, fixturePage } from './spec-fixtures.ts';

const top = fixturePage({ path: '/wiki/top/', h1: 'Top page', hub: { label: 'Top', order: 1 } });
const mid = fixturePage({ path: '/wiki/top/mid/', parent: '/wiki/top/', h1: 'Mid page' });
const leaf = fixturePage({ path: '/wiki/top/mid/leaf/', parent: '/wiki/top/mid/', h1: 'Leaf page' });
const orphan = fixturePage({ path: '/wiki/orphan/', parent: '/wiki/not-landed/', h1: 'Orphan' });
const site = createSiteContext([top, mid, leaf, orphan], FIXTURE_SPA);

const render = (page = leaf) => parseHtml(renderPage(page, site, { stylesheet: '/static/site.x.css' }));

test('the trail runs from PMD Online down the parent chain to the page', () => {
    assert.deepEqual(breadcrumbTrail(leaf, site), [
        { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
        { name: 'Top', url: `${SITE_ORIGIN}/wiki/top/` },
        { name: 'Mid page', url: `${SITE_ORIGIN}/wiki/top/mid/` },
        { name: 'Leaf page', url: `${SITE_ORIGIN}/wiki/top/mid/leaf/` },
    ]);
});

test('a parent that has not landed ends the trail rather than linking nowhere', () => {
    assert.deepEqual(breadcrumbTrail(orphan, site).map(c => c.name), [SITE_NAME, 'Orphan']);
});

test('a parent cycle stops at the repeat', () => {
    const a = fixturePage({ path: '/wiki/a/', parent: '/wiki/b/' });
    const b = fixturePage({ path: '/wiki/b/', parent: '/wiki/a/' });
    assert.equal(breadcrumbTrail(a, createSiteContext([a, b], FIXTURE_SPA)).length, 3);
});

test('the visible breadcrumbs match the trail, the page marked current', () => {
    const crumbs = [...render().querySelectorAll('nav[aria-label="Breadcrumb"] li a')];
    assert.deepEqual(crumbs.map(a => a.getAttribute('href')), ['/', '/wiki/top/', '/wiki/top/mid/', '/wiki/top/mid/leaf/']);
    assert.equal(crumbs.at(-1)?.getAttribute('aria-current'), 'page');
});

test('the header links the pages the table of groups marks, in its order, under its names, once they exist', () => {
    const start = fixturePage({ path: WIKI_START.page, h1: 'The start page' });
    const dungeons = fixturePage({ path: '/wiki/dungeons/', hub: { label: 'Dungeons' } });
    const moves = fixturePage({ path: '/wiki/moves/', hub: { label: 'Moves, and a longer name' } });
    const guide = fixturePage({ path: '/guide/', hub: { label: 'How to play' } });
    const some = createSiteContext([guide, dungeons, moves, start, top], FIXTURE_SPA);
    assert.deepEqual(headerLinks(some).map(link => link.label), ['Wiki', 'Moves', 'Dungeons', 'How to play']);
    const doc = parseHtml(renderPage(moves, some, { stylesheet: '/s.css' }));
    const links = [...doc.querySelectorAll('nav[aria-label="Site"] a')];
    assert.deepEqual(links.map(a => a.getAttribute('href')), [WIKI_START.page, '/wiki/moves/', '/wiki/dungeons/', '/guide/']);
    assert.deepEqual(links.filter(a => a.hasAttribute('aria-current')).map(a => a.textContent), ['Moves']);
    const under = fixturePage({ parent: WIKI_START.page });
    assert.equal(breadcrumbTrail(under, createSiteContext([start, under], FIXTURE_SPA))[1].name, 'Wiki', "the trail has the header's name for the start page");
});

test('the footer links About and Privacy, each once it exists', () => {
    const about = fixturePage({ path: ABOUT_PATH, hub: { label: 'About the game' } });
    const doc = parseHtml(renderPage(top, createSiteContext([top, about], FIXTURE_SPA), { stylesheet: '/s.css' }));
    assert.equal(doc.querySelector(`footer a[href="${ABOUT_PATH}"]`)?.textContent, 'About the game');
    assert.equal(render().querySelector(`footer a[href="${ABOUT_PATH}"]`), null);
    const privacy = fixturePage({ path: PRIVACY_PATH, h1: 'Privacy' });
    const both = parseHtml(renderPage(top, createSiteContext([privacy, top, about], FIXTURE_SPA), { stylesheet: '/s.css' }));
    assert.deepEqual([...both.querySelectorAll('footer a')].map(a => a.textContent), ['About the game', 'Privacy', 'Play now']);
});

test('a site with none of the header pages has no empty nav', () => {
    const lone = fixturePage();
    const doc = parseHtml(renderPage(lone, createSiteContext([lone], FIXTURE_SPA), { stylesheet: '/s.css' }));
    assert.equal(doc.querySelector('nav[aria-label="Site"]'), null);
});

test('every page has a skip link to main, one h1, the footer notice and Play now', () => {
    const doc = render();
    const skip = doc.querySelector('body > a');
    assert.equal(skip?.getAttribute('href'), `#${MAIN_ID}`);
    assert.ok(doc.getElementById(MAIN_ID)?.matches('main'));
    assert.equal(doc.querySelectorAll('h1').length, 1);
    assert.equal(doc.querySelector('h1')?.textContent, 'Leaf page');
    assert.equal(doc.documentElement.getAttribute('lang'), 'en');
    const footer = doc.querySelector('footer')!;
    assert.ok(footer.textContent!.includes(FOOTER_NOTICE));
    const play = [...footer.querySelectorAll('a')].find(a => a.textContent === 'Play now');
    assert.equal(play?.getAttribute('href'), '/');
});

test('link() renders an anchor only for a page that exists or an allowed game URL', () => {
    assert.equal(site.link('/wiki/top/', 'Top').value, '<a href="/wiki/top/">Top</a>');
    assert.equal(site.link('/wiki/not-landed/', 'Soon & later').value, 'Soon &amp; later');
    assert.equal(site.link('/wiki#items', 'Items').value, '<a href="/wiki#items">Items</a>');
    assert.equal(site.link('/wiki#nope', 'Nope').value, 'Nope');
    assert.equal(site.link('/wiki#items?m=x', 'With inputs').value, '<a href="/wiki#items?m=x">With inputs</a>');
    assert.equal(site.link('/wiki#nope?m=x', 'Nope').value, 'Nope');
    assert.equal(site.link('/', html`<b>Play</b>`).value, '<a href="/"><b>Play</b></a>');
    assert.equal(site.link('/#x', 'x').value, 'x');
});

test('a body or jsonLd given as a function is handed the site', () => {
    const page = fixturePage({
        body: s => html`<p>${s.pages.length} pages</p>`,
        jsonLd: s => [{ '@type': 'ItemList', name: String(s.pages.length) }],
    });
    const text = renderPage(page, createSiteContext([page, top], FIXTURE_SPA), { stylesheet: '/s.css' });
    assert.ok(text.includes('<p>2 pages</p>'));
    assert.ok(text.includes('"name": "2"'));
});

test('the header has a search form only while the search page exists: a GET to it, with a labeled search field', () => {
    const lone = fixturePage();
    const without = parseHtml(renderPage(lone, createSiteContext([lone], FIXTURE_SPA), { stylesheet: '/s.css' }));
    assert.equal(without.querySelector('form'), null, 'no search page, no form');

    const searchPage = fixturePage({ path: SEARCH_PATH });
    const doc = parseHtml(renderPage(lone, createSiteContext([lone, searchPage], FIXTURE_SPA), { stylesheet: '/s.css' }));
    const form = doc.querySelector('header form')!;
    assert.ok(form, 'the form is in the header');
    assert.equal(form.getAttribute('role'), 'search');
    assert.equal(form.getAttribute('action'), SEARCH_PATH);
    assert.equal(form.getAttribute('method'), 'get');
    const input = form.querySelector('input')!;
    assert.equal(input.getAttribute('type'), 'search');
    assert.equal(input.getAttribute('name'), 'q');
    const label = input.closest('label');
    assert.ok(label && form.contains(label), 'the field is labeled by the label around it');
    assert.equal(label.textContent?.trim(), 'Search the wiki');
    const submit = form.querySelector('button')!;
    assert.equal(submit.getAttribute('type'), 'submit');
    assert.equal(submit.textContent, 'Search');
    assert.equal(form.querySelector('[id]'), null, 'no id a page could repeat');
    assert.equal(form.querySelectorAll('[for]').length, 0);

    const own = fixturePage({ ownSearch: true });
    assert.equal(parseHtml(renderPage(own, createSiteContext([own, searchPage], FIXTURE_SPA), { stylesheet: '/s.css' })).querySelector('header form'), null, 'a page with a form of its own has no second one');
});

test("the search form leaves every page's lastmod hash as it was", () => {
    const page = fixturePage();
    const before = renderPage(page, createSiteContext([page], FIXTURE_SPA), { stylesheet: '/s.css' });
    const after = renderPage(page, createSiteContext([page, fixturePage({ path: SEARCH_PATH })], FIXTURE_SPA), { stylesheet: '/s.css' });
    assert.notEqual(after, before);
    assert.equal(pageHash(after), pageHash(before));
});
