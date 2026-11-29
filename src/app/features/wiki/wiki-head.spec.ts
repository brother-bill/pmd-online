import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyWikiReaderHead, WIKI_HEAD_KEYS, WIKI_READER_URL } from './wiki-head';

/** The head as index.html serves it for every path the game answers. */
function servedHead(): Document {
    const doc = document.implementation.createHTMLDocument('PMD Online: the root title');
    doc.head.insertAdjacentHTML('beforeend', [
        '<meta name="description" content="Root description">',
        '<link rel="canonical" href="https://pmd-online.com/">',
        '<meta property="og:title" content="PMD Online: the root title">',
        '<meta property="og:description" content="Root description">',
        '<meta property="og:url" content="https://pmd-online.com/">',
        '<meta name="twitter:title" content="PMD Online: the root title">',
        '<meta name="twitter:description" content="Root description">',
    ].join(''));
    return doc;
}

const attr = (doc: Document, selector: string, name: string) => doc.head.querySelector(selector)?.getAttribute(name);

describe('applyWikiReaderHead', () => {
    it('gives /wiki its own title, description and canonical, and puts the root head back after', () => {
        const doc = servedHead();
        const text = (key: string) => (key === WIKI_HEAD_KEYS.title ? 'Reader title' : 'Reader description');
        const restore = applyWikiReaderHead(doc, text);
        expect(doc.title).toBe('Reader title');
        expect(attr(doc, 'meta[name="description"]', 'content')).toBe('Reader description');
        expect(attr(doc, 'link[rel="canonical"]', 'href')).toBe(WIKI_READER_URL);
        expect(attr(doc, 'meta[property="og:url"]', 'content')).toBe(WIKI_READER_URL);
        expect(attr(doc, 'meta[property="og:title"]', 'content')).toBe('Reader title');
        expect(attr(doc, 'meta[name="twitter:description"]', 'content')).toBe('Reader description');

        restore();
        expect(doc.title).toBe('PMD Online: the root title');
        expect(attr(doc, 'meta[name="description"]', 'content')).toBe('Root description');
        expect(attr(doc, 'link[rel="canonical"]', 'href')).toBe('https://pmd-online.com/');
        expect(attr(doc, 'meta[property="og:url"]', 'content')).toBe('https://pmd-online.com/');
    });

    it('adds nothing a head lacks', () => {
        const doc = document.implementation.createHTMLDocument('x');
        const restore = applyWikiReaderHead(doc, () => 'Reader');
        expect(doc.head.querySelectorAll('meta, link')).toHaveLength(0);
        restore();
        expect(doc.title).toBe('x');
    });

    it('reads keys every pack has, and none of them is the root page’s title or description', () => {
        const packs = ['en', 'es', 'ja'].map(lang => JSON.parse(readFileSync(join(process.cwd(), `public/i18n/${lang}.json`), 'utf8')));
        const row = (pack: Record<string, unknown>, key: string): unknown =>
            key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), pack);
        for (const pack of packs) {
            for (const key of Object.values(WIKI_HEAD_KEYS)) expect(row(pack, key)).toEqual(expect.any(String));
            expect(row(pack, WIKI_HEAD_KEYS.title)).not.toBe(row(pack, 'site_home.title'));
            expect(row(pack, WIKI_HEAD_KEYS.description)).not.toBe(row(pack, 'site_home.description'));
        }
    });
});
