/**
 * The head of the in-game wiki reader at `/wiki` (owner 2026-11-29: `/wiki/`
 * was measured carrying the root page's title). nginx answers `/wiki` with the
 * game's `index.html`, so the served head is the root page's; while the reader
 * is the page, this gives the tab, a search engine that runs the scripts, and
 * a bookmark the reader's own title, description and canonical URL, and puts
 * the root's back when it leaves.
 *
 * A link preview (Reddit, Discord) reads only the served HTML and never sees
 * this: share `/wiki/contents/`, the static wiki home, which has a head of its
 * own. The reader embedded in the Journal leaves the head alone.
 */

/** The reader's own address, the canonical while it is the page. */
export const WIKI_READER_URL = 'https://pmd-online.com/wiki';

/** The i18n keys of the reader's title and description. */
export const WIKI_HEAD_KEYS = Object.freeze({
    title: 'story.wiki.document.title',
    description: 'story.wiki.document.description',
});

/** One head element and the attribute this changes on it. */
const TARGETS = [
    { selector: 'meta[name="description"]', attribute: 'content', value: 'description' },
    { selector: 'meta[property="og:title"]', attribute: 'content', value: 'title' },
    { selector: 'meta[property="og:description"]', attribute: 'content', value: 'description' },
    { selector: 'meta[property="og:url"]', attribute: 'content', value: 'url' },
    { selector: 'meta[name="twitter:title"]', attribute: 'content', value: 'title' },
    { selector: 'meta[name="twitter:description"]', attribute: 'content', value: 'description' },
    { selector: 'link[rel="canonical"]', attribute: 'href', value: 'url' },
] as const;

/**
 * Gives the document the reader's head; returns what puts the previous one
 * back. Only elements already in the head change: none is added.
 */
export function applyWikiReaderHead(doc: Document, text: (key: string) => string): () => void {
    const values = { title: text(WIKI_HEAD_KEYS.title), description: text(WIKI_HEAD_KEYS.description), url: WIKI_READER_URL };
    const previousTitle = doc.title;
    const restore: (() => void)[] = [() => { doc.title = previousTitle; }];
    doc.title = values.title;
    for (const target of TARGETS) {
        const element = doc.head.querySelector(target.selector);
        if (!element) continue;
        const previous = element.getAttribute(target.attribute);
        element.setAttribute(target.attribute, values[target.value]);
        restore.push(() => {
            if (previous === null) element.removeAttribute(target.attribute);
            else element.setAttribute(target.attribute, previous);
        });
    }
    return () => restore.forEach(undo => undo());
}
