/**
 * The static site check (#5123): reads what the generator WROTE, from disk,
 * the way a crawler and the deploy will, and returns one message per broken
 * rule. `build.ts` runs it after writing and fails the build on any.
 *
 * Kept free of pmd imports (it reads only node:* and jsdom, and is told the
 * site's facts by its caller), so it can move to `libs/kit` for tt-marketing
 * later. It is not shared now: singularity's `scripts/check-seo.mjs` cannot be
 * imported from this repository, which is public and its own root.
 *
 * The rules, per page: unique titles of 10-60 characters, unique descriptions
 * of 70-160, one h1, `<html lang>`, canonical and `og:url` equal to the page's
 * URL, JSON-LD that parses with `@context`, an allowed `@type` and its required
 * fields, breadcrumbs in order over real pages, every internal link and
 * fragment resolving (a generated page or one of its ids, a file in the
 * output, or one of the game's allowed URLs), no link of any kind under the
 * caller's one API prefix (`apiPostPrefix`), where only a form's button may
 * go, by POST, and no form that posts anywhere else, https links only, no script but
 * ld+json and a page's own module file (`PAGE_SCRIPT`, empty, from a file in
 * the output), no `on*=` handler, every `<img>` with alt, width and height,
 * every `<th>` with scope, and the footer notice. Site-wide: every page in the
 * sitemap and every sitemap URL real, no page with the root page's title or
 * description (the app's own `index.html`, which the sitemap lists first), no path emitted twice, nothing written
 * over the game's own files (index.html, ngsw.json, a script other than a
 * `PAGE_SCRIPT`, anything in
 * ngsw.json's hashTable), and no page the service worker would answer with
 * the game (the BUILT ngsw.json's `navigationUrls`). And the way in from
 * the app's own files: every link in the built `index.html` and `llms.txt`
 * whose path the static pages own (the caller's `isStaticPath`) is a
 * generated page, with the id its fragment names.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export const LIMITS = Object.freeze({
    title: Object.freeze({ min: 10, max: 60 }),
    description: Object.freeze({ min: 70, max: 160 }),
});

/**
 * The one script a page may load besides its JSON-LD: a module the generator
 * wrote, `/static/<name>.<hash>.js`, hashed because every .js is served
 * immutable. Same-origin and external, so a `script-src 'self'` policy runs
 * it with no hash to keep in step; an inline script is never allowed.
 */
export const PAGE_SCRIPT = /^\/static\/[a-z0-9-]+\.[0-9a-f]{12}\.js$/;

/** The top-level JSON-LD types a page may carry, and the fields each needs. */
export const JSON_LD_TYPES: Readonly<Record<string, readonly string[]>> = Object.freeze({
    WebPage: ['name', 'url'],
    CollectionPage: ['name', 'url'],
    Article: ['headline'],
    VideoGame: ['name'],
    FAQPage: ['mainEntity'],
    BreadcrumbList: ['itemListElement'],
    ItemList: ['itemListElement'],
});

export interface CheckedPage {
    /** `/x/y/`. */
    path: string;
    /** The module that emitted it, for the duplicate message. */
    source: string;
}

/** One `navigationUrls` entry of a BUILT ngsw.json. */
export interface NavigationUrl {
    positive: boolean;
    regex: string;
}

export interface SiteCheckInput {
    /** The served root (`dist/.../browser`). Pages are read from `<outDir><path>index.html`. */
    outDir: string;
    /** `https://example.com`, no trailing slash. */
    origin: string;
    /** Every page every module emitted, duplicates included. */
    pages: readonly CheckedPage[];
    /** Every file the generator wrote, as an output path (`/sitemap.xml`). */
    written: readonly string[];
    /** The app's own URLs a page may link to, each with the fragments it takes. */
    spaTargets: Readonly<Record<string, readonly string[]>>;
    /** The one API path prefix (`/api/x/`) a form may post under, and nothing may link to. See {@link formProblems}. */
    apiPostPrefix: string;
    /** The text every page's `<footer>` must carry. */
    footerNotice: string;
    /**
     * True for a pathname under one of the site's static prefixes (`/about/x/`,
     * `/wiki/x/`). A link from an {@link ENTRY_FILES} file to such a path must
     * be a generated page.
     */
    isStaticPath: (pathname: string) => boolean;
    /** Where an informational line goes (the skipped service-worker rule). */
    log?: (line: string) => void;
}

/** The slice of jsdom this file uses (jsdom ships no types; `@types/jsdom` is not installed). */
interface JsdomModule {
    JSDOM: new (html?: string) => { window: { DOMParser: typeof DOMParser; addEventListener: unknown } };
}

let parser: DOMParser | null = null;

/**
 * Parses HTML the way a browser does, scripts off. One jsdom window serves
 * every page, so a page must not stay reachable from it once read: see
 * `releaseHtml`.
 *
 * jsdom (27.4) gives every document a selector engine
 * (`@asamuzakjp/dom-selector`) whose `Finder` adds focus, key and mouse
 * listeners to the window and never removes them, and the engine keeps the
 * results of its queries (`querySelectorAll('*')` is every element). So
 * every page the window ever parsed stayed in memory, about a megabyte each,
 * and the check ran out of Node's default heap at ~1,100 pages. This window
 * only parses and never dispatches an event, so its `addEventListener` is a
 * no-op and no listener ever holds a page.
 *
 * jsdom also sets a timer for each `<details open>` it parses (for its
 * `toggle` event), and the timer holds the page. The build reads every page
 * without a pause, so no timer ran until the end, and the ~750 move pages
 * kept about 400 MB in each of the check's two passes. Parsing is
 * synchronous, so timers are off while it runs.
 */
export function parseHtml(text: string): Document {
    if (!parser) {
        const { JSDOM } = createRequire(import.meta.url)('jsdom') as JsdomModule;
        const { window } = new JSDOM('');
        window.addEventListener = () => undefined;
        parser = new window.DOMParser();
    }
    const { setTimeout } = globalThis;
    globalThis.setTimeout = (() => undefined) as unknown as typeof setTimeout;
    try {
        return parser.parseFromString(text, 'text/html');
    } finally {
        globalThis.setTimeout = setTimeout;
    }
}

/**
 * Lets a parsed page go once it is read; the document is empty after. jsdom
 * files every element with an `id` or `name` under the parser's window
 * (`window-properties.js`, the `window.<id>` lookup) for as long as the
 * element is in its document, so a page merely dropped stays reachable.
 * Detaching the root unfiles them.
 */
export function releaseHtml(doc: Document): void {
    doc.documentElement?.remove();
}

const clean = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

/** True for a path the service worker answers with the app shell (Angular's rule: a positive matches, no negative does). */
export function isSpaNavigation(path: string, navigationUrls: readonly NavigationUrl[]): boolean {
    const test = (entry: NavigationUrl) => new RegExp(entry.regex).test(path);
    const include = navigationUrls.filter(entry => entry.positive);
    const exclude = navigationUrls.filter(entry => !entry.positive);
    return include.some(test) && !exclude.some(test);
}

/** A page path is `/x/` or deeper, with the trailing slash and nothing odd in it. */
export function pathProblem(path: string): string | null {
    if (!/^\/(?:[a-z0-9._~-]+\/)+$/.test(path)) return `path "${path}" is not of the form /x/y/ (lowercase segments, trailing slash)`;
    if (path.split('/').some(segment => segment === '.' || segment === '..')) return `path "${path}" has a dot segment`;
    return null;
}

/** Duplicated paths, one message each, naming every module that emitted it. */
export function duplicateProblems(pages: readonly CheckedPage[]): string[] {
    const byPath = new Map<string, string[]>();
    for (const page of pages) byPath.set(page.path, [...(byPath.get(page.path) ?? []), page.source]);
    return [...byPath]
        .filter(([, sources]) => sources.length > 1)
        .map(([path, sources]) => `${path}: emitted ${sources.length} times (${sources.join(', ')})`);
}

/** Files the generator must never write: the app's index.html, ngsw.json, any script, anything the worker hashes. */
export function writtenProblems(written: readonly string[], hashTable: Readonly<Record<string, string>> | null): string[] {
    const problems: string[] = [];
    for (const file of written) {
        if (file === '/index.html') problems.push(`${file}: the generator wrote the app's index.html`);
        else if (file === '/ngsw.json') problems.push(`${file}: the generator wrote the service worker's manifest`);
        else if (/\.[cm]?js$/.test(file) && !PAGE_SCRIPT.test(file)) problems.push(`${file}: the generator wrote a script`);
        else if (hashTable && Object.hasOwn(hashTable, file)) problems.push(`${file}: the generator wrote a file in ngsw.json's hashTable`);
    }
    return problems;
}

/** Title and description lengths and uniqueness, over every page. */
export function textProblems(entries: readonly { path: string; title: string; description: string }[]): string[] {
    const problems: string[] = [];
    const seen = { title: new Map<string, string>(), description: new Map<string, string>() };
    for (const entry of entries) {
        for (const field of ['title', 'description'] as const) {
            const value = entry[field];
            const { min, max } = LIMITS[field];
            if (value.length < min || value.length > max) {
                problems.push(`${entry.path}: ${field} is ${value.length} characters (${min}-${max}): "${value}"`);
            }
            const first = seen[field].get(value);
            if (first !== undefined) problems.push(`${entry.path}: ${field} is the same as ${first}'s: "${value}"`);
            else seen[field].set(value, entry.path);
        }
    }
    return problems;
}

/** The app's own files, in the output, that link into the static pages: the root page and the file for AI assistants. */
export const ENTRY_FILES = Object.freeze(['/index.html', '/llms.txt']);

/** The `href`s of a parsed page's links (`<a>`, `<area>`, `<link>`), as written. */
export function htmlLinks(doc: Document): string[] {
    return [...doc.querySelectorAll('a[href], area[href], link[href]')].map(element => element.getAttribute('href')!);
}

/**
 * The URLs in a Markdown text such as `llms.txt`, as written: every link
 * target (`[label](url)`, relative ones included), then every bare absolute
 * URL outside them, less the punctuation that ends a sentence after it.
 */
export function textLinks(text: string): string[] {
    const links: string[] = [];
    const rest = text.replace(/\]\(\s*<?([^()\s<>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_match, target: string) => {
        links.push(target);
        return '] ';
    });
    for (const match of rest.matchAll(/\bhttps?:\/\/[^\s<>()[\]"'`]+/g)) links.push(match[0].replace(/[.,;:!?*_]+$/, ''));
    return links;
}

/**
 * Problems with one entry file's links: each that points under a static
 * prefix on `origin` must be a page in `pageIds` (exactly: `/about` is not
 * `/about/`), and its fragment one of that page's ids. Relative links resolve
 * against the root, where both entry files are served. None may point under
 * the API prefix.
 */
export function entryLinkProblems(
    file: string,
    links: readonly string[],
    options: { origin: string; apiPostPrefix: string; isStaticPath: (pathname: string) => boolean; pageIds: ReadonlyMap<string, ReadonlySet<string>> },
): string[] {
    const problems: string[] = [];
    for (const raw of links) {
        let url: URL;
        try {
            url = new URL(raw, `${options.origin}/`);
        } catch {
            continue;
        }
        if (url.origin !== options.origin) continue;
        const pathname = decodeURIComponent(url.pathname);
        if (pathname.startsWith(options.apiPostPrefix)) problems.push(`${file}: link "${raw}" ${getProblem(options.apiPostPrefix)}`);
        if (!options.isStaticPath(pathname)) continue;
        const ids = options.pageIds.get(pathname);
        if (!ids) {
            problems.push(`${file}: link "${raw}" points under a static prefix, but ${pathname} is not a generated page`);
            continue;
        }
        const fragment = url.hash ? decodeURIComponent(url.hash.slice(1)) : null;
        if (fragment !== null && !ids.has(fragment)) problems.push(`${file}: link "${raw}": no id "${fragment}" on ${pathname}`);
    }
    return problems;
}

/** Resolves a site URL to what the output serves there. */
export interface LinkResolver {
    /** A problem with an internal URL (pathname plus optional fragment), or null when it resolves. */
    internal(url: URL): string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const filled = (value: unknown): boolean =>
    value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);

/**
 * Problems with one page's JSON-LD script texts. `pageUrl` is the page's own
 * URL (a WebPage's `url` must equal it); `resolver` is asked about every
 * internal URL a breadcrumb or list item points at.
 */
export function jsonLdProblems(texts: readonly string[], pageUrl: string, origin: string, resolver: LinkResolver): string[] {
    const problems: string[] = [];
    for (const text of texts) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch (error) {
            problems.push(`JSON-LD does not parse: ${(error as Error).message}`);
            continue;
        }
        const nodes = Array.isArray(parsed) ? parsed : [parsed];
        for (const node of nodes) {
            if (!isRecord(node)) {
                problems.push('JSON-LD node is not an object');
                continue;
            }
            const context = node['@context'];
            if (typeof context !== 'string' || !/^https?:\/\/schema\.org\/?$/.test(context)) {
                problems.push(`JSON-LD node has no schema.org @context (${JSON.stringify(context)})`);
            }
            const type = node['@type'];
            if (typeof type !== 'string' || !type) {
                problems.push('JSON-LD node has no @type');
                continue;
            }
            const required = Object.hasOwn(JSON_LD_TYPES, type) ? JSON_LD_TYPES[type] : undefined;
            if (!required) {
                problems.push(`JSON-LD @type ${type} is not allowed (${Object.keys(JSON_LD_TYPES).join(', ')})`);
                continue;
            }
            const missing = required.filter(field => !filled(node[field]));
            if (missing.length) {
                problems.push(`JSON-LD ${type} lacks ${missing.join(', ')}`);
                continue;
            }
            problems.push(...nodeProblems(type, node, pageUrl, origin, resolver).map(p => `JSON-LD ${type}: ${p}`));
        }
    }
    return problems;
}

function nodeProblems(type: string, node: Record<string, unknown>, pageUrl: string, origin: string, resolver: LinkResolver): string[] {
    const problems: string[] = [];
    const target = (raw: unknown, what: string) => {
        if (typeof raw !== 'string' || !raw) return problems.push(`${what} has no URL`);
        let url: URL;
        try {
            url = new URL(raw);
        } catch {
            return problems.push(`${what} URL "${raw}" is not absolute`);
        }
        if (url.protocol !== 'https:') return problems.push(`${what} URL "${raw}" is not https`);
        if (url.origin !== origin) return;
        const problem = resolver.internal(url);
        if (problem) problems.push(`${what} ${problem}`);
    };
    switch (type) {
        case 'WebPage':
        case 'CollectionPage':
            if (node['url'] !== pageUrl) problems.push(`url "${String(node['url'])}" is not the page's (${pageUrl})`);
            break;
        case 'FAQPage': {
            const entries = Array.isArray(node['mainEntity']) ? node['mainEntity'] : [node['mainEntity']];
            entries.forEach((entry, i) => {
                const answer = isRecord(entry) ? entry['acceptedAnswer'] : undefined;
                if (!isRecord(entry) || entry['@type'] !== 'Question' || !filled(entry['name'])) {
                    problems.push(`mainEntity[${i}] is not a Question with a name`);
                } else if (!isRecord(answer) || answer['@type'] !== 'Answer' || !filled(answer['text'])) {
                    problems.push(`mainEntity[${i}] has no acceptedAnswer with text`);
                }
            });
            break;
        }
        case 'BreadcrumbList':
        case 'ItemList': {
            const items = node['itemListElement'];
            if (!Array.isArray(items)) {
                problems.push('itemListElement is not a list');
                break;
            }
            items.forEach((item, i) => {
                if (!isRecord(item) || item['@type'] !== 'ListItem') {
                    problems.push(`itemListElement[${i}] is not a ListItem`);
                    return;
                }
                if (item['position'] !== i + 1) {
                    problems.push(`itemListElement[${i}] has position ${JSON.stringify(item['position'])}, expected ${i + 1}`);
                }
                if (!filled(item['name'])) problems.push(`itemListElement[${i}] has no name`);
                if (type === 'BreadcrumbList') target(item['item'], `itemListElement[${i}]`);
                else target(item['url'] ?? item['item'], `itemListElement[${i}]`);
            });
            if (type === 'BreadcrumbList') {
                const last = items[items.length - 1];
                if (isRecord(last) && last['item'] !== pageUrl) problems.push(`the last crumb is not the page itself (${pageUrl})`);
            }
            break;
        }
    }
    return problems;
}

/** What is wrong with anything a browser or a crawler GETs under the API prefix. */
const getProblem = (apiPostPrefix: string): string => `is a GET under ${apiPostPrefix}, where following it can write; only a form may go there, by POST`;

/**
 * Problems with where a page's forms go. A press under the API prefix can
 * write, so it is a POST, to something below the prefix with no query or
 * fragment; and a POST goes nowhere else, since every other address here is a
 * file, which answers none. Asked of each button that submits (its own
 * `formaction` and `formmethod` before its form's) and of each form, which can
 * be sent without one.
 */
export function formProblems(doc: Document, pageUrl: string, apiPostPrefix: string): string[] {
    const problems: string[] = [];
    const ask = (what: string, action: string | null, method: string | null) => {
        let url: URL;
        try {
            url = new URL(action || pageUrl, pageUrl);
        } catch {
            problems.push(`${what} "${action}" is not a URL`);
            return;
        }
        const posts = method?.toLowerCase() === 'post';
        const here = url.origin === new URL(pageUrl).origin && url.pathname.startsWith(apiPostPrefix);
        if (here && !posts) problems.push(`${what} "${action}": ${getProblem(apiPostPrefix)}`);
        else if (here && (url.pathname.length === apiPostPrefix.length || url.search || url.hash)) problems.push(`${what} "${action}" is not a plain path under ${apiPostPrefix}`);
        else if (!here && posts) problems.push(`${what} "${action ?? ''}" posts outside ${apiPostPrefix}`);
    };
    for (const form of doc.querySelectorAll('form[action]')) ask('<form> action', form.getAttribute('action'), form.getAttribute('method'));
    for (const button of doc.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) {
        const type = button.getAttribute('type')?.toLowerCase();
        if (button.localName === 'button' ? type === 'button' || type === 'reset' : type !== 'submit' && type !== 'image') continue;
        const { form } = button;
        const own = button.getAttribute('formaction');
        if (form) ask(`<${button.localName}> formaction`, own ?? form.getAttribute('action'), button.getAttribute('formmethod') ?? form.getAttribute('method'));
        else if (own !== null) problems.push(`<${button.localName}> formaction "${own}" is in no form, so it does nothing`);
    }
    return problems;
}

/** Problems with one parsed page, apart from the site-wide ones. */
export function pageProblems(
    doc: Document,
    options: { pageUrl: string; origin: string; apiPostPrefix: string; footerNotice: string; resolver: LinkResolver },
): string[] {
    const { pageUrl, origin } = options;
    const problems: string[] = [];
    if (!clean(doc.documentElement.getAttribute('lang'))) problems.push('<html> has no lang');

    const h1s = doc.querySelectorAll('h1').length;
    if (h1s !== 1) problems.push(`has ${h1s} h1 elements, not one`);

    const canonicals = [...doc.querySelectorAll('link[rel="canonical"]')].map(link => link.getAttribute('href'));
    if (canonicals.length !== 1 || canonicals[0] !== pageUrl) {
        problems.push(`canonical is ${JSON.stringify(canonicals)}, expected "${pageUrl}"`);
    }
    const ogUrl = doc.querySelector('meta[property="og:url"]')?.getAttribute('content');
    if (ogUrl !== pageUrl) problems.push(`og:url is ${JSON.stringify(ogUrl ?? null)}, expected "${pageUrl}"`);

    const scriptSources: string[] = [];
    for (const script of doc.querySelectorAll('script')) {
        const type = clean(script.getAttribute('type')).toLowerCase();
        if (type === 'application/ld+json') continue;
        const src = script.getAttribute('src');
        if (type === 'module' && src !== null && PAGE_SCRIPT.test(src) && !script.textContent?.trim()) {
            scriptSources.push(src);
            continue;
        }
        problems.push(
            `has a <script${type ? ` type="${type}"` : ''}${src === null ? '' : ` src="${src}"`}>; only application/ld+json, ` +
                'or an empty <script type="module"> whose src is a page script (/static/<name>.<hash>.js), is allowed',
        );
    }
    const ids = new Set<string>();
    for (const element of doc.querySelectorAll('*')) {
        for (const attribute of element.attributes) {
            if (/^on/i.test(attribute.name)) problems.push(`<${element.localName}> has an ${attribute.name}= handler`);
        }
        const id = element.getAttribute('id');
        if (id !== null) {
            if (ids.has(id)) problems.push(`id "${id}" is used twice`);
            ids.add(id);
        }
    }
    for (const img of doc.querySelectorAll('img')) {
        const name = img.getAttribute('src') ?? '(no src)';
        if (!img.hasAttribute('alt')) problems.push(`<img src="${name}"> has no alt`);
        for (const dimension of ['width', 'height']) {
            if (!/^[1-9]\d*$/.test(img.getAttribute(dimension) ?? '')) problems.push(`<img src="${name}"> has no whole ${dimension}`);
        }
    }
    for (const th of doc.querySelectorAll('th')) {
        if (!clean(th.getAttribute('scope'))) problems.push(`<th>${clean(th.textContent).slice(0, 40)}</th> has no scope`);
    }

    const urls: { raw: string; what: string; checkTarget: boolean }[] = [];
    for (const element of doc.querySelectorAll('a[href], area[href], link[href]')) {
        const rel = clean(element.getAttribute('rel'));
        urls.push({ raw: element.getAttribute('href')!, what: `<${element.localName}${rel ? ` rel="${rel}"` : ''}> href`, checkTarget: rel !== 'canonical' });
    }
    for (const src of scriptSources) urls.push({ raw: src, what: '<script> src', checkTarget: true });
    for (const element of doc.querySelectorAll('img[src], source[src], iframe[src]')) {
        urls.push({ raw: element.getAttribute('src')!, what: `<${element.localName}> src`, checkTarget: true });
    }
    for (const meta of doc.querySelectorAll('meta[property="og:image"], meta[property="og:url"], meta[name="twitter:image"]')) {
        urls.push({ raw: meta.getAttribute('content') ?? '', what: `<meta ${meta.getAttribute('property') ?? meta.getAttribute('name')}>`, checkTarget: true });
    }
    for (const { raw, what, checkTarget } of urls) {
        let url: URL;
        try {
            url = new URL(raw, pageUrl);
        } catch {
            problems.push(`${what} "${raw}" is not a URL`);
            continue;
        }
        if (url.pathname.startsWith(options.apiPostPrefix)) {
            problems.push(`${what} "${raw}": ${getProblem(options.apiPostPrefix)}`);
            continue;
        }
        if (url.protocol !== 'https:') {
            problems.push(`${what} "${raw}" is not https`);
            continue;
        }
        if (!checkTarget || url.origin !== origin) continue;
        if (url.href.split('#')[0] === pageUrl && url.hash) {
            const fragment = decodeURIComponent(url.hash.slice(1));
            if (!ids.has(fragment)) problems.push(`${what} "${raw}": no id "${fragment}" on this page`);
            continue;
        }
        const problem = options.resolver.internal(url);
        if (problem) problems.push(`${what} "${raw}": ${problem}`);
    }

    problems.push(...formProblems(doc, pageUrl, options.apiPostPrefix));

    const ldTexts = [...doc.querySelectorAll('script')]
        .filter(script => clean(script.getAttribute('type')).toLowerCase() === 'application/ld+json')
        .map(script => script.textContent ?? '');
    problems.push(...jsonLdProblems(ldTexts, pageUrl, origin, options.resolver));

    const footers = [...doc.querySelectorAll('footer')].map(footer => clean(footer.textContent));
    if (!footers.some(text => text.includes(clean(options.footerNotice)))) problems.push('the footer notice is missing');
    return problems;
}

function readJson(file: string): unknown {
    return JSON.parse(readFileSync(file, 'utf8'));
}

function isFile(file: string): boolean {
    try {
        return statSync(file).isFile();
    } catch {
        return false;
    }
}

/** The ids of an HTML file, for a fragment that points into it. */
function idsOf(text: string): Set<string> {
    const doc = parseHtml(text);
    const ids = new Set([...doc.querySelectorAll('[id]')].map(element => element.getAttribute('id')!));
    releaseHtml(doc);
    return ids;
}

/** The whole check. Returns one message per broken rule; an empty list is a pass. */
export function checkSite(input: SiteCheckInput): string[] {
    const { outDir, origin, spaTargets } = input;
    const log = input.log ?? (() => undefined);
    const problems: string[] = [];

    problems.push(...duplicateProblems(input.pages));
    const paths = [...new Set(input.pages.map(page => page.path))];
    for (const path of paths) {
        const problem = pathProblem(path);
        if (problem) problems.push(`${path}: ${problem}`);
    }

    const ngswFile = join(outDir, 'ngsw.json');
    const ngsw = existsSync(ngswFile) ? readJson(ngswFile) : null;
    const hashTable = isRecord(ngsw) && isRecord(ngsw['hashTable']) ? (ngsw['hashTable'] as Record<string, string>) : null;
    problems.push(...writtenProblems(input.written, hashTable));
    if (!ngsw) {
        log(`[site-pages] no ngsw.json in ${outDir}: skipped the service-worker navigation rule`);
    } else {
        const navigationUrls = isRecord(ngsw) && Array.isArray(ngsw['navigationUrls']) ? (ngsw['navigationUrls'] as NavigationUrl[]) : [];
        for (const path of paths) {
            for (const visited of [path, path.replace(/\/$/, '')]) {
                if (isSpaNavigation(visited, navigationUrls)) {
                    problems.push(`${path}: the service worker answers ${visited} with the game (ngsw.json navigationUrls)`);
                }
            }
        }
    }

    // Two passes, one parsed page alive at a time (`releaseHtml`): first every
    // page's ids (a fragment into another page asks for them), then each
    // page's rules. Holding all ~1,100 Documents at once ran the generator out
    // of Node's default heap once the species pages carried their learnsets,
    // and `pnpm run build` gives its 4 GiB only to ng build.
    const pageFiles = new Map<string, string>();
    const pageIds = new Map<string, Set<string>>();
    for (const path of paths) {
        const file = join(outDir, path, 'index.html');
        if (!isFile(file)) {
            problems.push(`${path}: no file at ${path}index.html`);
            continue;
        }
        pageFiles.set(path, file);
        pageIds.set(path, idsOf(readFileSync(file, 'utf8')));
    }
    const fileIds = new Map<string, Set<string>>();
    const resolver: LinkResolver = {
        internal(url) {
            const pathname = decodeURIComponent(url.pathname);
            const fragment = url.hash ? decodeURIComponent(url.hash.slice(1)) : null;
            const ids = pageIds.get(pathname);
            if (ids) return fragment === null || ids.has(fragment) ? null : `no id "${fragment}" on ${pathname}`;
            if (Object.hasOwn(spaTargets, pathname)) {
                if (url.search) return `the game's ${pathname} takes no query`;
                // A section may take inputs after a `?` (`#damage-calculator?m=ember`).
                if (fragment === null || spaTargets[pathname].includes(fragment.split('?', 1)[0])) return null;
                return `"#${fragment}" is not one of ${pathname}'s sections`;
            }
            if (pathname.split('/').includes('..')) return 'has a dot segment';
            const file = join(outDir, pathname);
            if (!pathname.endsWith('/') && isFile(file)) {
                if (fragment === null) return null;
                if (!/\.html?$/.test(pathname)) return `a fragment into ${pathname}, which is not a page`;
                if (!fileIds.has(file)) fileIds.set(file, idsOf(readFileSync(file, 'utf8')));
                return fileIds.get(file)!.has(fragment) ? null : `no id "${fragment}" in ${pathname}`;
            }
            return 'is not a generated page, a file in the output or one of the game\'s own URLs';
        },
    };

    const texts: { path: string; title: string; description: string }[] = [];
    for (const [path, file] of pageFiles) {
        const doc = parseHtml(readFileSync(file, 'utf8'));
        const pageUrl = origin + path;
        texts.push({
            path,
            title: clean(doc.title),
            description: clean(doc.querySelector('meta[name="description"]')?.getAttribute('content')),
        });
        problems.push(...pageProblems(doc, { pageUrl, origin, apiPostPrefix: input.apiPostPrefix, footerNotice: input.footerNotice, resolver }).map(p => `${path}: ${p}`));
        releaseHtml(doc);
    }
    problems.push(...textProblems(texts));
    problems.push(...rootTextProblems(outDir, texts));
    problems.push(...sitemapProblems(outDir, origin, paths, resolver));
    for (const file of ENTRY_FILES) {
        const onDisk = join(outDir, file);
        if (!isFile(onDisk)) {
            log(`[site-pages] no ${file} in ${outDir}: skipped its links into the static pages`);
            continue;
        }
        const text = readFileSync(onDisk, 'utf8');
        const links = /\.html?$/.test(file) ? htmlLinks(parseHtml(text)) : textLinks(text);
        problems.push(...entryLinkProblems(file, links, { origin, apiPostPrefix: input.apiPostPrefix, isStaticPath: input.isStaticPath, pageIds }));
    }
    return problems;
}

/**
 * No page shares the root page's title or description. The root is the app's
 * `index.html`, held to its own lengths by `scripts/seo-head.mjs`, so only
 * the uniqueness is checked here: one search result per text (owner
 * 2026-11-29, after `/wiki/` was measured carrying the root's title).
 */
export function rootTextProblems(outDir: string, texts: readonly { path: string; title: string; description: string }[]): string[] {
    const file = join(outDir, 'index.html');
    if (!isFile(file)) return [];
    const doc = parseHtml(readFileSync(file, 'utf8'));
    const root = { title: clean(doc.title), description: clean(doc.querySelector('meta[name="description"]')?.getAttribute('content')) };
    releaseHtml(doc);
    const problems: string[] = [];
    for (const entry of texts) {
        for (const field of ['title', 'description'] as const) {
            if (root[field] && entry[field] === root[field]) problems.push(`${entry.path}: ${field} is the same as the root page's (/index.html): "${root[field]}"`);
        }
    }
    return problems;
}

/** The written sitemap lists every page, and only URLs that exist. */
export function sitemapProblems(outDir: string, origin: string, paths: readonly string[], resolver: LinkResolver): string[] {
    const file = join(outDir, 'sitemap.xml');
    if (!isFile(file)) return ['/sitemap.xml: missing'];
    const withoutComments = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const locs = [...withoutComments.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map(match => match[1].replace(/&amp;/g, '&'));
    const problems: string[] = [];
    const listed = new Set<string>();
    for (const loc of locs) {
        if (listed.has(loc)) problems.push(`/sitemap.xml: ${loc} is listed twice`);
        listed.add(loc);
        let url: URL;
        try {
            url = new URL(loc);
        } catch {
            problems.push(`/sitemap.xml: "${loc}" is not an absolute URL`);
            continue;
        }
        if (url.origin !== origin || url.protocol !== 'https:') {
            problems.push(`/sitemap.xml: ${loc} is not on ${origin}`);
            continue;
        }
        if (url.hash) {
            problems.push(`/sitemap.xml: ${loc} has a fragment`);
            continue;
        }
        const problem = resolver.internal(url);
        if (problem) problems.push(`/sitemap.xml: ${loc} ${problem}`);
    }
    for (const path of paths) {
        if (!listed.has(origin + path)) problems.push(`/sitemap.xml: ${origin + path} is missing`);
    }
    return problems;
}
