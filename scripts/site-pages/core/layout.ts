/**
 * The frame around every static page (#5123): skip link, header with the
 * site's nav (the table of groups, `features/wiki/wiki-groups.ts`),
 * breadcrumbs, `<main>` with the one `<h1>`, and the footer with the fan-game
 * notice, links to About and Privacy and a Play now link.
 *
 * Everything that links to another page goes through `SiteContext.link`,
 * which renders an `<a>` only for a page that exists. Page tickets land in
 * any order, so a nav entry, a breadcrumb or a body link to a page not built
 * yet is plain text (or, for the nav, absent) rather than a dead link.
 */
import { WIKI_ENTRIES, WIKI_START, wikiEntryPath } from '../../../src/app/features/wiki/wiki-groups.ts';
import { escapeHtml, html, raw, type Html } from './html.ts';
import { renderHead, type Crumb } from './head.ts';
import type { JsonLdNode, SiteContext, SitePage, SitePath, SiteValue } from './page.ts';
import { ABOUT_PATH, FOOTER_NOTICE, PRIVACY_PATH, SEARCH_PATH, SITE_NAME, SITE_ORIGIN } from './site.ts';
import { boxTables } from './tables.ts';

/** The id `<main>` carries; the skip link's target. */
export const MAIN_ID = 'main';

/**
 * A site context over the generated pages and the game's own linkable URLs
 * (`spaTargets`: path to the fragments it takes, as `spaLinkTargets()`).
 * The first page at a path wins; `check.ts` fails the duplicates.
 */
export function createSiteContext(
    pages: readonly SitePage[],
    spaTargets: Readonly<Record<string, readonly string[]>>,
    origin = SITE_ORIGIN,
): SiteContext {
    const byPath = new Map<SitePath, SitePage>();
    for (const page of pages) if (!byPath.has(page.path)) byPath.set(page.path, page);
    const has = (href: string): boolean => {
        const hash = href.indexOf('#');
        const path = hash < 0 ? href : href.slice(0, hash);
        const fragment = hash < 0 ? null : href.slice(hash + 1);
        if (byPath.has(path)) return true;
        const fragments = Object.hasOwn(spaTargets, path) ? spaTargets[path] : undefined;
        if (!fragments) return false;
        // A section may take inputs after a `?` (`#damage-calculator?m=ember`).
        return fragment === null || fragments.includes(fragment.split('?', 1)[0]);
    };
    return {
        origin,
        pages,
        page: path => byPath.get(path),
        has,
        link: (href, label) => (has(href) ? html`<a href="${href}">${label}</a>` : html`${label}`),
        url: path => origin + path,
    };
}

/** A value that may want the site first. */
export function resolve<T>(value: SiteValue<T>, site: SiteContext): T {
    return typeof value === 'function' ? (value as (site: SiteContext) => T)(site) : value;
}

/** The short name a page goes by in breadcrumbs: its hub label, else its h1. The wiki's start page has the header's name for it. */
export function crumbName(page: SitePage): string {
    return page.path === WIKI_START.page ? WIKI_START.label : (page.hub?.label ?? page.h1);
}

/**
 * The trail from the site root to the page: PMD Online, then each ancestor
 * along `parent` that exists, then the page. A parent that does not exist
 * (its ticket has not landed) ends the walk; a cycle stops at the repeat.
 */
export function breadcrumbTrail(page: SitePage, site: SiteContext): Crumb[] {
    const chain: SitePage[] = [page];
    const seen = new Set([page.path]);
    let parent = page.parent ? site.page(page.parent) : undefined;
    while (parent && !seen.has(parent.path)) {
        chain.unshift(parent);
        seen.add(parent.path);
        parent = parent.parent ? site.page(parent.parent) : undefined;
    }
    return [
        { name: SITE_NAME, url: `${site.origin}/` },
        ...chain.map(step => ({ name: crumbName(step), url: site.url(step.path) })),
    ];
}

/** The header's links: the wiki's start page, then the entries the table of groups marks, each only once its page exists. */
export function headerLinks(site: SiteContext): { path: SitePath; label: string }[] {
    const marked = WIKI_ENTRIES.filter(entry => entry.header).map(entry => ({ path: wikiEntryPath(entry), label: entry.label }));
    return [{ path: WIKI_START.page, label: WIKI_START.label }, ...marked].flatMap(({ path, label }) => {
        const page = site.page(path);
        return page ? [{ path, label: label ?? crumbName(page) }] : [];
    });
}

/**
 * The header's search form: a GET to the search page, so it works with no
 * script at all (the page lists every page then). Drawn only while a module
 * emits the search page, like the nav. The field is labeled by wrapping, so
 * the form carries no id a page could repeat. With `label` it is a page's own
 * (`SitePage.ownSearch`): bigger, and the label is in sight.
 */
export function searchForm(site: SiteContext, label?: string): Html | null {
    if (!site.page(SEARCH_PATH)) return null;
    return html`<form class="${label ? 'site-start-search' : 'site-search'}" role="search" action="${SEARCH_PATH}" method="get">
<label>${label ? html`<span>${label}</span>` : html`<span class="site-visually-hidden">Search the wiki</span>`}<input type="search" name="q" autocomplete="off" spellcheck="false"></label>
<button class="site-button" type="submit">Search</button>
</form>
`;
}

function header(page: SitePage, site: SiteContext): Html {
    const nav = headerLinks(site);
    const search = page.ownSearch ? null : searchForm(site);
    return html`<header class="site-header">
<div class="site-wrap">
<a class="site-name" href="/">${SITE_NAME}</a>
${nav.length > 0 && html`<nav class="site-nav" aria-label="Site">
<ul>
${nav.map(entry => html`<li><a href="${entry.path}"${entry.path === page.path ? html` aria-current="page"` : ''}>${entry.label}</a></li>
`)}</ul>
</nav>
`}${search}</div>
</header>`;
}

function breadcrumbs(trail: readonly Crumb[], site: SiteContext): Html {
    const last = trail.length - 1;
    return html`<nav class="site-crumbs" aria-label="Breadcrumb">
<ol>
${trail.map((crumb, i) => {
        const href = crumb.url.slice(site.origin.length);
        return i === last
            ? html`<li><a href="${href}" aria-current="page">${crumb.name}</a></li>
`
            : html`<li><a href="${href}">${crumb.name}</a></li>
`;
    })}</ol>
</nav>`;
}

/** The footer every page carries: the notice, word for word, About and Privacy (each once it exists) and Play now. */
export function footer(site: SiteContext): Html {
    const links = [ABOUT_PATH, PRIVACY_PATH].flatMap(path => site.page(path) ?? []);
    return html`<footer class="site-footer">
<div class="site-wrap">
<p>${FOOTER_NOTICE}</p>
${links.map(page => html`<p>${site.link(page.path, crumbName(page))}</p>
`)}<p><a class="site-play" href="/">Play now</a></p>
</div>
</footer>`;
}

export interface RenderOptions {
    /** The stylesheet's site path. */
    stylesheet: string;
    /** The page's module script's site path (`SitePage.script`, as the build wrote it). */
    script?: string;
}

/** A whole page, `<!DOCTYPE html>` to `</html>`. */
export function renderPage(page: SitePage, site: SiteContext, options: RenderOptions): string {
    const trail = breadcrumbTrail(page, site);
    const ownNodes: JsonLdNode[] = page.jsonLd ? resolve(page.jsonLd, site) : [];
    const head = renderHead(page, { trail, stylesheet: options.stylesheet, script: options.script, ownNodes, origin: site.origin });
    const body = raw(boxTables(resolve(page.body, site).value, escapeHtml(page.h1)));
    return `<!DOCTYPE html>
${html`<html lang="en">
${head}
<body>
<a class="site-skip" href="#${MAIN_ID}">Skip to content</a>
${header(page, site)}
<div class="site-wrap">
${breadcrumbs(trail, site)}
<main id="${MAIN_ID}">
<h1>${page.h1}</h1>
${body}
</main>
</div>
${footer(site)}
</body>
</html>`}
`;
}
