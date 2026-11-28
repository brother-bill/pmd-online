import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseHtml } from './check.ts';
import { html } from './html.ts';
import { breadcrumbTrail, createSiteContext, MAIN_ID, navPages, renderPage } from './layout.ts';
import { FOOTER_NOTICE, SITE_NAME, SITE_ORIGIN } from './site.ts';
import { FIXTURE_SPA, fixturePage } from './spec-fixtures.ts';

const top = fixturePage({ path: '/wiki/top/', h1: 'Top page', hub: { label: 'Top', order: 1 }, nav: { label: 'Top nav', order: 2 } });
const mid = fixturePage({ path: '/wiki/top/mid/', parent: '/wiki/top/', h1: 'Mid page' });
const leaf = fixturePage({ path: '/wiki/top/mid/leaf/', parent: '/wiki/top/mid/', h1: 'Leaf page', nav: { label: 'Leaf nav', order: 1 } });
const orphan = fixturePage({ path: '/wiki/orphan/', parent: '/wiki/not-landed/', h1: 'Orphan' });
const site = createSiteContext([top, mid, leaf, orphan], FIXTURE_SPA);

const render = (page = leaf) => parseHtml(renderPage(page, site, { stylesheet: '/static/site.x.css' }));

test('the trail runs from PMD Online down the parent chain to the page', () => {
    assert.deepEqual(breadcrumbTrail(leaf, site), [
        { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
        { name: 'Top', url: `${SITE_ORIGIN}/wiki/top/` },
        { name: 'Mid page', url: `${SITE_ORIGIN}/wiki/top/mid/` },
        { name: 'Leaf nav', url: `${SITE_ORIGIN}/wiki/top/mid/leaf/` },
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

test('the header nav lists the pages that declare nav, by order', () => {
    assert.deepEqual(navPages(site).map(p => p.nav!.label), ['Leaf nav', 'Top nav']);
    const links = [...render().querySelectorAll('nav[aria-label="Site"] a')];
    assert.deepEqual(links.map(a => a.textContent), ['Leaf nav', 'Top nav']);
    assert.equal(links[0].getAttribute('aria-current'), 'page');
    assert.equal(links[1].getAttribute('aria-current'), null);
});

test('a site with no nav pages has no empty nav', () => {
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
