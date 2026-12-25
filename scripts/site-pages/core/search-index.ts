/**
 * The site search's index (player report, wiki comment 2026-12-08: "the wiki
 * needs a search function"). The build hands each page it renders to
 * {@link searchEntry} and writes the entries as one JSON file,
 * `/static/search-index.<hash>.json`, hashed like the stylesheet since every
 * file under `/static/` is served immutable. The search page's script
 * (`pages/search/search.ts`) fetches it and does the matching in the
 * browser. No server is involved.
 *
 * Read from the RENDERED output, not from the page modules, so a page module
 * written tomorrow is indexed with no work in it. Each entry is the page's
 * path, title, h1, description, every `<h2 id>` in its `<main>` with its
 * text, and the start of its body as plain text, capped at
 * {@link EXCERPT_CHARS}. A page that asks for it (`SitePage.searchRows`: the
 * moves of each type) also has the name of every table row, since the start
 * of its body holds only the first few, but not of a row whose name links to a
 * page of its own: that page is the result.
 *
 * Left out: the search page itself, and any page under `/es/` or `/ja/` (the
 * index is English only; the static site has no translated pages yet).
 *
 * Case and accents are folded when matching (`pokemon` finds `Pokémon`),
 * which is the script's work: the index keeps the text as the page has it,
 * since the results show it.
 *
 * Kept free of pmd imports, like `check.ts`.
 */
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import { parseHtml, releaseHtml } from './check.ts';

/** The first characters of a page's body the index keeps. */
export const EXCERPT_CHARS = 280;

/**
 * The most the written index may weigh. There are over a thousand pages
 * (Pokémon, dungeons, items, moves), and the search page downloads the whole
 * file before it can answer, so the gzip figure is the one a player waits
 * for. `build.spec.ts` holds the real site's index under both.
 */
export const SEARCH_INDEX_BUDGET = Object.freeze({ rawBytes: 1536 * 1024, gzipBytes: 160 * 1024 });

/** Path prefixes of the translated sections the English index leaves out. */
export const UNINDEXED_PREFIXES: readonly string[] = ['/es/', '/ja/'];

/** One page of the index. */
export interface SearchEntry {
    /** The page's path, `/wiki/x/`. */
    path: string;
    /** Its `<title>`. */
    title: string;
    /** Its `<h1>`. */
    h1: string;
    /** Its meta description. */
    description: string;
    /** Each `<h2 id>` in its `<main>`, as `[id, text]`, in page order. */
    headings: [id: string, text: string][];
    /** The start of its body (everything in `<main>` after the h1) as plain text, at most {@link EXCERPT_CHARS}. */
    text: string;
    /** Each table row's `[id, name]`, in page order, on a page that lists its rows (`SitePage.searchRows`). */
    rows?: [id: string, name: string][];
    /** A page found by its h1 the way a row is by its name (`SitePage.searchByName`). */
    byName?: true;
}

/** The file the build writes. */
export interface SearchIndex {
    version: 1;
    pages: SearchEntry[];
}

/** The written index: its site path, its text, and its two sizes. */
export interface WrittenSearchIndex {
    /** `/static/search-index.<hash>.json`. */
    path: string;
    json: string;
    pages: number;
    rawBytes: number;
    gzipBytes: number;
}

/** True for a page the index carries: not the search page, not a translated section. */
export function isIndexedPath(path: string, searchPath: string): boolean {
    return path !== searchPath && !UNINDEXED_PREFIXES.some(prefix => path.startsWith(prefix));
}

/** Elements whose text is not part of what the page says (controls, a closed dialog, anything hidden). */
const SKIPPED = new Set(['script', 'style', 'template', 'noscript', 'button', 'dialog', 'select', 'textarea', 'svg']);

/** Elements that end a run of words, so the text of two cells or list items never runs together. */
const BLOCKS = new Set([
    'address', 'article', 'aside', 'blockquote', 'br', 'caption', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure',
    'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'nav', 'ol', 'p', 'pre', 'section', 'summary',
    'table', 'td', 'th', 'tr', 'ul',
]);

/** Whitespace collapsed to single spaces, ends trimmed. */
export function collapse(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** The words an element shows, a space at every block boundary, hidden parts left out. */
export function plainText(root: Element): string {
    const parts: string[] = [];
    const walk = (node: Node): void => {
        for (const child of node.childNodes) {
            if (child.nodeType === 3) {
                parts.push(child.nodeValue ?? '');
                continue;
            }
            if (child.nodeType !== 1) continue;
            const element = child as Element;
            if (SKIPPED.has(element.localName) || element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') continue;
            const block = BLOCKS.has(element.localName);
            if (block) parts.push(' ');
            if (element.localName === 'img') parts.push(` ${element.getAttribute('alt') ?? ''} `);
            walk(element);
            if (block) parts.push(' ');
        }
    };
    walk(root);
    return collapse(parts.join(''));
}

/** A text cut to at most `max` characters, at the last word boundary, with an ellipsis when cut. */
export function excerpt(text: string, max = EXCERPT_CHARS): string {
    if (text.length <= max) return text;
    const cut = text.slice(0, max - 1);
    const space = cut.lastIndexOf(' ');
    return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/**
 * How much of `<main>` is parsed for the excerpt at first: the start of a
 * page holds far more than {@link EXCERPT_CHARS} of text. Parsing every page
 * whole (a species page's learnset, a story section's every line) cost the
 * build ~14 s over the real site (~7 s this way); the cut is redone whole
 * only when it falls short.
 */
const MAIN_PREFIX_CHARS = 6_144;

/** A table row with an id, up to the end of the heading cell that names it. */
const NAMED_ROW = /<tr\b[^>]*\sid="[^"]*"[^>]*>\s*<th\b[^>]*\sscope="row"[^>]*>[\s\S]*?<\/th>/g;

/** One page's entry, read from its rendered HTML, with its table rows' names when `rows` asks for them, and marked `byName` when asked. */
export function searchEntry(path: string, html: string, options: { rows?: boolean; byName?: boolean } = {}): SearchEntry {
    const main = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1] ?? '';
    const head = [/<title>[\s\S]*?<\/title>/.exec(html)?.[0] ?? '', /<meta\s+name="description"[^>]*>/.exec(html)?.[0] ?? ''].join('');
    // Every h2 of the page, but not one in a dialog or a template, which no
    // reader lands on.
    const h2s = [...main.replace(/<(dialog|template)\b[\s\S]*?<\/\1>/g, '').matchAll(/<h2\b[^>]*>[\s\S]*?<\/h2>/g)]
        .map(match => match[0])
        .join('');
    const named = options.rows
        ? [...main.matchAll(NAMED_ROW)].filter(match => !/<a\b/.test(match[0])).map(match => `${match[0]}</tr>`).join('')
        : '';
    const read = (body: string) => {
        const doc = parseHtml(`<!DOCTYPE html><html lang="en"><head>${head}</head><body><div>${h2s}<table>${named}</table></div><main>${body}</main></body></html>`);
        try {
            // Tag-name lookups: jsdom's selector engine doubled the cost of a parse.
            const [div] = doc.body.getElementsByTagName('div');
            const mainElement = doc.getElementsByTagName('main')[0];
            const headings = [...div.getElementsByTagName('h2')]
                .filter(h2 => !h2.hasAttribute('hidden'))
                .map(h2 => [h2.getAttribute('id') ?? '', plainText(h2)] as [string, string])
                .filter(([id, text]) => id && text);
            const rows = [...div.getElementsByTagName('tr')].map(
                row => [row.getAttribute('id') ?? '', plainText(row)] as [string, string],
            );
            const h1 = mainElement.getElementsByTagName('h1')[0];
            const h1Text = h1 ? plainText(h1) : '';
            h1?.remove();
            return {
                path,
                title: collapse(doc.title),
                h1: h1Text,
                description: collapse(doc.head.getElementsByTagName('meta')[0]?.getAttribute('content')),
                headings,
                text: plainText(mainElement),
                ...(rows.length > 0 ? { rows } : {}),
                ...(options.byName ? { byName: true as const } : {}),
            };
        } finally {
            releaseHtml(doc);
        }
    };
    let entry = read(main.slice(0, MAIN_PREFIX_CHARS));
    if (main.length > MAIN_PREFIX_CHARS && entry.text.length <= EXCERPT_CHARS) entry = read(main);
    return { ...entry, text: excerpt(entry.text) };
}

/** The index file over the entries, in path order so the hash moves only when a page's words do. */
export function writeSearchIndex(entries: readonly SearchEntry[]): WrittenSearchIndex {
    const pages = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const index: SearchIndex = { version: 1, pages };
    const json = `${JSON.stringify(index)}\n`;
    const hash = createHash('sha256').update(json).digest('hex').slice(0, 12);
    return {
        path: `/static/search-index.${hash}.json`,
        json,
        pages: pages.length,
        rawBytes: Buffer.byteLength(json),
        gzipBytes: gzipSync(json, { level: 9 }).length,
    };
}

/** The index's problems against {@link SEARCH_INDEX_BUDGET}: none when it fits. */
export function budgetProblems(index: Pick<WrittenSearchIndex, 'rawBytes' | 'gzipBytes'>, budget = SEARCH_INDEX_BUDGET): string[] {
    const problems: string[] = [];
    if (index.rawBytes > budget.rawBytes) problems.push(`the search index is ${kib(index.rawBytes)} raw, over its ${kib(budget.rawBytes)} budget`);
    if (index.gzipBytes > budget.gzipBytes) problems.push(`the search index is ${kib(index.gzipBytes)} gzip, over its ${kib(budget.gzipBytes)} budget`);
    return problems;
}

/** A byte count in KiB, one decimal. */
export function kib(bytes: number): string {
    return `${(bytes / 1024).toFixed(1)} KiB`;
}

/** The build log's line for the index. */
export function searchIndexLogLine(index: WrittenSearchIndex, budget = SEARCH_INDEX_BUDGET): string {
    return (
        `[site-pages] search index ${index.path}: ${index.pages} page(s), ${kib(index.rawBytes)} raw, ${kib(index.gzipBytes)} gzip ` +
        `(budget ${kib(budget.rawBytes)} raw, ${kib(budget.gzipBytes)} gzip)`
    );
}
