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
 *
 * A page can also carry named table rows (the moves of a type). A row is a
 * result of its own, listed by its name and linking to the row. It matches
 * when its name has every term, or when its name has one and its page's h1
 * has the rest (`flamethrower fire`, `tackle move`). A result named exactly
 * what was typed comes first of all; otherwise a page comes before a row.
 * Spaces and hyphens in a row's name do not count: `uturn` and
 * `flame thrower` are exactly U-turn and Flamethrower. The start of a name
 * typed that way (`firepu` for Fire Punch) is a match too, listed last.
 *
 * A page about one such thing (`byName`: a move's own page) is found by its
 * h1 exactly as a row is by its name, its description standing in for the
 * page a row is on (`flamethrower fire`), and is listed where a row would be:
 * `fire` lists Fire moves before Fire Punch. The words every such page has in
 * its title and headings ("who learns it") rank as its description does, or
 * a search for one of them would bury the page about it under hundreds.
 */

/** One page of the index (`SearchEntry` in `core/search-index.ts`). */
export interface SearchPage {
    path: string;
    title: string;
    h1: string;
    description: string;
    headings: [id: string, text: string][];
    text: string;
    rows?: [id: string, name: string][];
    byName?: true;
}

/** The most results listed; the status line still counts them all. */
export const MAX_SHOWN = 100;

/** A match: the page, where it links, the heading or the row it links to, and its rank (0 best). */
export interface SearchResult {
    page: SearchPage;
    href: string;
    heading: string | null;
    row: string | null;
    rank: number;
}

/** Every sentence the script can show. */
export const MESSAGES = {
    failed: 'The search could not load. Check your connection and try again. Every page of the wiki is listed below.',
    /** Under a row's name: the page it is on, `On the Fire moves page.` */
    onPage: (page: string) => `On the ${page} page.`,
};

/** Lowercase, accents and apostrophes dropped: the form both the query and the pages are matched in. */
export function fold(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/['’]/g, '')
        .toLowerCase();
}

/** A text's words, folded. */
function words(text: string): string[] {
    return fold(text)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
}

/** The query's terms, folded, each once. */
export function queryTerms(query: string): string[] {
    return [...new Set(words(query))];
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
    rows: FoldedRow[];
    /** For a page found by its h1 as a row is: that name, and its description without it. */
    self: { name: FoldedRow; about: string } | null;
}

/** A row's name, and the name run together from each of its words on (`Fire Punch`: `firepunch`, `punch`). */
interface FoldedRow {
    name: string;
    joined: string[];
}

const folded = new WeakMap<SearchPage, Folded>();

function foldName(name: string): FoldedRow {
    return { name: fold(name), joined: words(name).map((_, i, all) => all.slice(i).join('')) };
}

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
            rows: (page.rows ?? []).map(([, name]) => foldName(name)),
            self: page.byName ? { name: foldName(page.h1), about: fold(page.description).replaceAll(fold(page.h1), ' ') } : null,
        };
        folded.set(page, entry);
    }
    return entry;
}

/**
 * How a row answers the query, or null when it does not: whether its name
 * is what was typed, spaces and hyphens aside, and its rank (0 the name has
 * it all, 1 the name and `about`, its page's h1, do, 4 only the start of the
 * name run together does).
 */
function matchRow(row: FoldedRow, about: string, typed: string[]): { rank: number; exact: boolean; inName: number } | null {
    const [whole] = row.joined;
    const terms = [...new Set(typed)];
    const inName = terms.filter(term => hasTerm(row.name, term)).length;
    if (whole === typed.join('')) return { rank: 0, exact: true, inName };
    if (inName === terms.length) return { rank: 0, exact: false, inName };
    // The words `about` does not already account for: `uturn` of `uturn move`.
    const own = typed.filter(term => !hasTerm(about, term)).join('');
    if (whole === own || (inName > 0 && terms.every(term => hasTerm(row.name, term) || hasTerm(about, term)))) return { rank: 1, exact: false, inName };
    const starts = (text: string) => text !== '' && row.joined.some(joined => joined.startsWith(text));
    return starts(typed.join('')) || starts(own) ? { rank: 4, exact: false, inName } : null;
}

/** What a result sorts by within its rank, beside its name. */
interface Ranked extends SearchResult {
    name: string;
    /** A row, or a page found as one is: listed after the pages of its rank. */
    named: boolean;
    exact: boolean;
    inH1: boolean;
    inTitle: number;
}

/** The pages and the rows that have every term of the query, best first. No terms, no results. */
export function search(pages: readonly SearchPage[], query: string): SearchResult[] {
    const typedWords = words(query);
    const terms = queryTerms(query);
    if (terms.length === 0) return [];
    const all = (text: string) => terms.every(term => hasTerm(text, term));
    const typed = terms.join(' ');
    const isExact = (name: string) => queryTerms(name).join(' ') === typed;
    const results: Ranked[] = [];
    for (const page of pages) {
        const f = foldPage(page);
        f.rows.forEach((row, i) => {
            const match = matchRow(row, f.h1, typedWords);
            if (!match) return;
            const [id, text] = page.rows![i];
            results.push({
                page,
                href: `${page.path}#${id}`,
                heading: null,
                row: text,
                rank: match.rank,
                name: text,
                named: true,
                exact: match.exact,
                inH1: match.rank === 0,
                inTitle: match.inName,
            });
        });
        if (f.self) {
            const match = matchRow(f.self.name, f.self.about, typedWords);
            const rank = Math.min(match?.rank ?? Infinity, all(`${f.title} \n ${f.description}`) ? 2 : all(f.text) ? 3 : Infinity);
            if (rank === Infinity) continue;
            results.push({
                page,
                href: page.path,
                heading: null,
                row: null,
                rank,
                name: page.h1,
                named: true,
                exact: match?.exact ?? false,
                inH1: rank === 0,
                inTitle: match?.inName ?? 0,
            });
            continue;
        }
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
            row: null,
            rank,
            name: page.h1 || page.title,
            named: false,
            exact: isExact(f.h1),
            inH1: all(f.h1),
            inTitle: terms.filter(term => hasTerm(f.title, term)).length,
        });
    }
    results.sort(
        (a, b) =>
            a.rank - b.rank ||
            Number(b.exact) - Number(a.exact) ||
            Number(a.named) - Number(b.named) ||
            Number(b.inH1) - Number(a.inH1) ||
            b.inTitle - a.inTitle ||
            a.name.length - b.name.length ||
            a.name.localeCompare(b.name),
    );
    return results.map(({ page, href, heading, row, rank }) => ({ page, href, heading, row, rank }));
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
            link.textContent = result.row ?? (result.heading ? `${name}: ${result.heading}` : name);
            const about = doc.createElement('p');
            about.textContent = result.row === null ? result.page.description : MESSAGES.onPage(name);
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
