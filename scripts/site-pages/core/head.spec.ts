import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
    articleNode,
    breadcrumbListNode,
    faqPageNode,
    itemListNode,
    jsonForScript,
    jsonLdScript,
    pageNodes,
    renderHead,
    THEME_COLOR,
    webPageNode,
} from './head.ts';
import { parseHtml } from './check.ts';
import { DEFAULT_SHARE_IMAGE, SITE_NAME, SITE_ORIGIN } from './site.ts';
import { fixturePage } from './spec-fixtures.ts';

const trail = [
    { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    { name: 'Parent', url: `${SITE_ORIGIN}/wiki/parent/` },
    { name: 'Here', url: `${SITE_ORIGIN}/wiki/parent/here/` },
];

function head(page = fixturePage(), ownNodes: Record<string, unknown>[] = []) {
    const text = `<!DOCTYPE html><html>${renderHead(page, { trail, stylesheet: '/static/site.abc.css', ownNodes }).value}<body></body></html>`;
    const doc = parseHtml(text);
    const meta = (key: string) =>
        doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute('content') ?? null;
    return { doc, meta, text };
}

test('the head carries the title, description, canonical and every card tag', () => {
    const page = fixturePage({ path: '/wiki/x/', title: 'A & B title here', description: 'Says "what" it is & more' });
    const { doc, meta } = head(page);
    const url = `${SITE_ORIGIN}/wiki/x/`;
    assert.equal(doc.title, 'A & B title here');
    assert.equal(meta('description'), 'Says "what" it is & more');
    assert.equal(doc.querySelector('link[rel="canonical"]')?.getAttribute('href'), url);
    assert.equal(meta('og:site_name'), SITE_NAME);
    assert.equal(meta('og:type'), 'website');
    assert.equal(meta('og:title'), page.title);
    assert.equal(meta('og:description'), page.description);
    assert.equal(meta('og:url'), url);
    assert.equal(meta('og:image'), DEFAULT_SHARE_IMAGE.url);
    assert.equal(meta('og:image:alt'), DEFAULT_SHARE_IMAGE.alt);
    assert.equal(meta('og:image:width'), String(DEFAULT_SHARE_IMAGE.width));
    assert.equal(meta('twitter:card'), 'summary_large_image');
    assert.equal(meta('theme-color'), THEME_COLOR);
    assert.equal(doc.querySelector('link[rel="stylesheet"]')?.getAttribute('href'), '/static/site.abc.css');
    for (const href of ['/favicon.ico', '/favicon-32x32.png', '/favicon-16x16.png', '/apple-touch-icon.png', '/site.webmanifest']) {
        assert.ok(doc.querySelector(`link[href="${href}"]`), `links ${href}`);
    }
});

test('a page script is one empty module element with its src; no script means none', () => {
    const page = fixturePage();
    const doc = parseHtml(
        `<!DOCTYPE html><html>${renderHead(page, { trail, stylesheet: '/static/site.abc.css', script: '/static/x.0123456789ab.js', ownNodes: [] }).value}<body></body></html>`,
    );
    const scripts = [...doc.querySelectorAll('script:not([type="application/ld+json"])')];
    assert.deepEqual(
        scripts.map(script => [script.getAttribute('type'), script.getAttribute('src'), script.textContent]),
        [['module', '/static/x.0123456789ab.js', '']],
    );
    assert.equal(head(page).doc.querySelectorAll('script:not([type="application/ld+json"])').length, 0);
});

test("a page's own image replaces the default, without the default's size", () => {
    const { meta } = head(fixturePage({ image: { url: 'https://assets.tahatime.com/x.png', alt: 'X' }, ogType: 'article' }));
    assert.equal(meta('og:image'), 'https://assets.tahatime.com/x.png');
    assert.equal(meta('og:image:alt'), 'X');
    assert.equal(meta('og:image:width'), null);
    assert.equal(meta('og:type'), 'article');
});

test('JSON-LD: a WebPage, a BreadcrumbList only with a parent, then the page\'s own nodes', () => {
    const own = [{ '@type': 'ItemList', itemListElement: [] }];
    const orphan = fixturePage();
    assert.deepEqual(pageNodes(orphan, { trail, stylesheet: '', ownNodes: own }).map(n => n['@type']), ['WebPage', 'ItemList']);
    const child = fixturePage({ parent: '/wiki/parent/' });
    assert.deepEqual(pageNodes(child, { trail, stylesheet: '', ownNodes: own }).map(n => n['@type']), ['WebPage', 'BreadcrumbList', 'ItemList']);
    const { doc } = head(child, own);
    const nodes = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent!));
    assert.equal(nodes.length, 3);
    for (const node of nodes) assert.equal(node['@context'], 'https://schema.org');
});

test('JSON-LD text escapes < and >, so no string can close its script', () => {
    const text = jsonForScript({ name: '</script><script>alert(1)</script>' });
    assert.ok(!text.includes('<') && !text.includes('>'));
    assert.deepEqual(JSON.parse(text), { name: '</script><script>alert(1)</script>' });
    const script = jsonLdScript({ '@type': 'WebPage', name: 'a b' }).value;
    assert.equal(script.match(/<\/script>/g)?.length, 1);
    assert.ok(!script.includes(' '));
});

test('the builders number positions from 1 and name what they point at', () => {
    const crumbs = breadcrumbListNode(trail);
    assert.deepEqual((crumbs['itemListElement'] as { position: number; item: string }[]).map(i => [i.position, i.item]), [
        [1, `${SITE_ORIGIN}/`],
        [2, `${SITE_ORIGIN}/wiki/parent/`],
        [3, `${SITE_ORIGIN}/wiki/parent/here/`],
    ]);
    const list = itemListNode('L', [{ name: 'a', url: 'https://x/a' }, { name: 'b', url: 'https://x/b', description: 'B' }]);
    assert.equal(list['numberOfItems'], 2);
    assert.deepEqual((list['itemListElement'] as { position: number }[]).map(i => i.position), [1, 2]);
    const page = fixturePage();
    assert.equal(webPageNode(page)['url'], SITE_ORIGIN + page.path);
    assert.equal(articleNode(page)['headline'], page.h1);
    const faq = faqPageNode([{ question: 'Q?', answer: 'A.' }]);
    assert.deepEqual(faq['mainEntity'], [{ '@type': 'Question', name: 'Q?', acceptedAnswer: { '@type': 'Answer', text: 'A.' } }]);
});
