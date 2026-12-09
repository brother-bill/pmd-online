/**
 * The search page's script (`/wiki/search/`). The build strips its types
 * and writes it as `/static/search.<hash>.js`, loaded with
 * `<script type="module" src>` (`SitePage.script`), a same-origin file the
 * site's CSP allows as 'self'. So it may import nothing: the shape of the
 * index is restated below, and `page.spec.ts` feeds it an index from
 * `core/search-index.ts` so tsc holds the two equal.
 *
 * On load it reads `?q=`, puts the query back in the header's search field,
 * fetches the index named by `[data-search][data-index]` (same origin, which
 * the CSP's `connect-src 'self'` allows), and lists the results in place of
 * the page's full list, with one polite status line counting them.
 *
 * Matching: the query is split into terms, and a page matches only when it
 * has every term, each at the start of a word, case and accents folded
 * (`pokemon` finds `Pokémon`, `farfetchd` finds `Farfetch’d`). Results rank
 * by where the terms all are: the title (or h1), one heading (the result
 * then links to that heading), the description, the body, and last a page
 * that has them only spread over its fields. Within a rank, a page whose h1
 * holds every term (the Evolution guide, before every species whose title
 * says "evolution"), then the page whose title holds more of the terms, then
 * the shorter title, comes first.
 */

/** One page of the index (`SearchEntry` in `core/search-index.ts`). */
export interface SearchPage {
    path: string;
    title: string;
    h1: string;
    description: string;
    headings: [id: string, text: string][];
    text: string;
}

/** The most results listed; the status line still counts them all. */
export const MAX_SHOWN = 100;

/** A match: the page, where it links, the heading it links to, and its rank (0 best). */
export interface SearchResult {
    page: SearchPage;
    href: string;
    heading: string | null;
    rank: number;
}

/** Every sentence the script can show. */
export const MESSAGES = {
    failed: 'The search could not load. Check your connection and try again. Every page of the wiki is listed below.',
};

/** Lowercase, accents and apostrophes dropped: the form both the query and the pages are matched in. */
export function fold(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/['’]/g, '')
        .toLowerCase();
}

/** The query's terms, folded, each once. */
export function queryTerms(query: string): string[] {
    return [...new Set(fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
}

const WORD = /[\p{L}\p{N}]/u;

/** True when `term` starts a word somewhere in the folded `text`. */
export function hasTerm(text: string, term: string): boolean {
    for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
        if (at === 0 || !WORD.test(text[at - 1])) return true;
    }
    return false;
}

interface Folded {
    page: SearchPage;
    h1: string;
    title: string;
    headings: string[];
    description: string;
    text: string;
}

const folded = new WeakMap<SearchPage, Folded>();

function foldPage(page: SearchPage): Folded {
    let entry = folded.get(page);
    if (!entry) {
        entry = {
            page,
            h1: fold(page.h1),
            title: fold(`${page.title} ${page.h1}`),
            headings: page.headings.map(([, text]) => fold(text)),
            description: fold(page.description),
            text: fold(page.text),
        };
        folded.set(page, entry);
    }
    return entry;
}

/** The pages that have every term of the query, best first. No terms, no results. */
export function search(pages: readonly SearchPage[], query: string): SearchResult[] {
    const terms = queryTerms(query);
    if (terms.length === 0) return [];
    const all = (text: string) => terms.every(term => hasTerm(text, term));
    const results: (SearchResult & { inH1: boolean; inTitle: number })[] = [];
    for (const page of pages) {
        const f = foldPage(page);
        let rank: number;
        let heading = -1;
        if (all(f.title)) rank = 0;
        else if ((heading = f.headings.findIndex(all)) >= 0) rank = 1;
        else if (all(f.description)) rank = 2;
        else if (all(f.text)) rank = 3;
        else if (all([f.title, ...f.headings, f.description, f.text].join(' \n '))) rank = 4;
        else continue;
        const [id, text] = heading >= 0 ? page.headings[heading] : [null, null];
        results.push({
            page,
            href: id === null ? page.path : `${page.path}#${id}`,
            heading: text,
            rank,
            inH1: all(f.h1),
            inTitle: terms.filter(term => hasTerm(f.title, term)).length,
        });
    }
    results.sort(
        (a, b) =>
            a.rank - b.rank ||
            Number(b.inH1) - Number(a.inH1) ||
            b.inTitle - a.inTitle ||
            (a.page.h1 || a.page.title).length - (b.page.h1 || b.page.title).length ||
            (a.page.h1 || a.page.title).localeCompare(b.page.h1 || b.page.title),
    );
    return results.map(({ inH1: _inH1, inTitle: _inTitle, ...result }) => result);
}

/** The status line: `12 results for friend area`. */
export function statusLine(count: number, query: string): string {
    const shown = query.replace(/\s+/g, ' ').trim();
    const found = count === 0 ? 'No results' : count === 1 ? '1 result' : `${count.toLocaleString('en-US')} results`;
    return `${found} for ${shown}${count > MAX_SHOWN ? `, showing the first ${MAX_SHOWN}` : ''}`;
}

/** Fetches the index's pages. */
export type LoadIndex = (url: string) => Promise<unknown>;

/** The index's pages, or null when the file is not an index. */
export function readIndex(value: unknown): SearchPage[] | null {
    if (typeof value !== 'object' || value === null) return null;
    const pages = (value as { pages?: unknown }).pages;
    return Array.isArray(pages) ? (pages as SearchPage[]) : null;
}

/**
 * Wires the page: `search` is `location.search`. Resolves once the results
 * (or the failure) are on the page; does nothing on a page without
 * `[data-search]`.
 */
export async function installSearch(doc: Document, query: string, load: LoadIndex): Promise<void> {
    const root = doc.querySelector<HTMLElement>('[data-search]');
    const status = root?.querySelector<HTMLElement>('[data-search-status]');
    const list = root?.querySelector<HTMLOListElement>('[data-search-results]');
    if (!root || !status || !list) return;
    for (const off of doc.querySelectorAll<HTMLElement>('[data-search-off]')) off.hidden = true;

    const q = new URLSearchParams(query).get('q') ?? '';
    const field = doc.querySelector<HTMLInputElement>('form[role="search"] input[name="q"]');
    if (field) field.value = q;
    if (q.trim() === '') return;

    const indexUrl = root.getAttribute('data-index');
    let pages: SearchPage[] | null = null;
    if (indexUrl) {
        try {
            pages = readIndex(await load(indexUrl));
        } catch {
            pages = null;
        }
    }
    if (!pages) {
        status.textContent = MESSAGES.failed;
        return;
    }

    const results = search(pages, q);
    list.replaceChildren(
        ...results.slice(0, MAX_SHOWN).map(result => {
            const item = doc.createElement('li');
            const link = doc.createElement('a');
            const name = result.page.h1 || result.page.title;
            link.href = result.href;
            link.textContent = result.heading ? `${name}: ${result.heading}` : name;
            const about = doc.createElement('p');
            about.textContent = result.page.description;
            item.append(link, about);
            return item;
        }),
    );
    list.hidden = results.length === 0;
    for (const all of doc.querySelectorAll<HTMLElement>('[data-search-all]')) all.hidden = results.length > 0;
    status.textContent = statusLine(results.length, q);
}

if (typeof document !== 'undefined' && typeof fetch === 'function') {
    void installSearch(document, location.search, url =>
        fetch(url, { credentials: 'same-origin' }).then(response => {
            if (!response.ok) throw new Error(`${response.status}`);
            return response.json();
        }),
    );
}
