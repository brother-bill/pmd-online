/**
 * `/wiki/search/` (player report, wiki comment 2026-12-08: "the wiki needs a
 * search function"). Every page's header has a search form that GETs this
 * page with `?q=` (`core/layout.ts`, drawn only while this module emits the
 * page).
 *
 * Without a script the page lists every page of the site, grouped the way
 * `/wiki/contents/` groups its hubs (each page under its nearest hub, then
 * the pages under no hub), so it still reads whole. With its script
 * (`search.ts`) it reads `?q=`, fetches the search index the build wrote from
 * every other page (`core/search-index.ts`; its path comes through
 * `SiteContext.searchIndex` as `data-index`), and shows the ranked results
 * in place of the list, with one polite status line counting them.
 *
 * The script's contract, which this file writes and `page.spec.ts` holds:
 * the results block is `[data-search]` with `data-index`, its status line
 * `[data-search-status]`, its list `[data-search-results]`, the line shown
 * only without the script `[data-search-off]`, and the full list
 * `[data-search-all]`.
 */
import { fileURLToPath, URL } from 'node:url';

import { html, type Html } from '../../core/html.ts';
import { crumbName } from '../../core/layout.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import { SEARCH_PATH } from '../../core/site.ts';
import { CONTENTS_PATH, hubTree, type HubNode } from '../contents/page.ts';

/** The page's module script. */
export const SEARCH_SCRIPT = fileURLToPath(new URL('./search.ts', import.meta.url));

/** A hub's group in the full list: the hub, the hubs grouped under it, and the other pages under it. */
export interface PageGroup {
    hub: SitePage;
    groups: PageGroup[];
    pages: SitePage[];
}

/** Every page but this one, once each, in module order. */
function listedPages(site: SiteContext): SitePage[] {
    return site.pages.filter(page => page.path !== SEARCH_PATH && site.page(page.path) === page);
}

/**
 * Every page but this one, as the contents page's hub tree with each other
 * page under its nearest hub ancestor, and the pages under no hub after.
 */
export function pageGroups(site: SiteContext): { groups: PageGroup[]; ungrouped: SitePage[] } {
    const byHub = new Map<string, PageGroup>();
    const toGroup = (node: HubNode): PageGroup => {
        const group: PageGroup = { hub: node.page, groups: node.children.map(toGroup), pages: [] };
        byHub.set(node.page.path, group);
        return group;
    };
    const groups = hubTree(site).map(toGroup);
    const ungrouped: SitePage[] = [];
    for (const page of listedPages(site)) {
        if (byHub.has(page.path)) continue;
        let group: PageGroup | undefined;
        const seen = new Set([page.path]);
        for (let up = page.parent; up && !seen.has(up) && !group; up = site.page(up)?.parent) {
            seen.add(up);
            group = byHub.get(up);
        }
        (group ? group.pages : ungrouped).push(page);
    }
    return { groups, ungrouped };
}

function pageItem(page: SitePage): Html {
    return html`<li><a href="${page.path}">${page.h1}</a></li>
`;
}

function groupItems(group: PageGroup): Html {
    return html`${group.groups.map(
        child => html`<li><a href="${child.hub.path}">${crumbName(child.hub)}</a>${
            child.groups.length + child.pages.length > 0 &&
            html`
<ul>
${groupItems(child)}</ul>
`
        }</li>
`,
    )}${group.pages.map(pageItem)}`;
}

function body(site: SiteContext): Html {
    const { groups, ungrouped } = pageGroups(site);
    return html`<p class="site-lede">Type a word in the search box at the top of any page to find it on the PMD Online wiki: a Pokémon, a dungeon, an item, a move or a part of the game.</p>
<div data-search${site.searchIndex ? html` data-index="${site.searchIndex}"` : ''}>
<p data-search-off>Searching needs JavaScript. Without it, every page of the wiki is listed below, grouped as on the ${site.link(CONTENTS_PATH, 'wiki contents')}.</p>
<p class="site-search-status" role="status" data-search-status></p>
<ol class="site-search-results" data-search-results hidden></ol>
</div>
<div data-search-all>
${groups.map(
    (group, i) => html`<section aria-labelledby="all-${i + 1}">
<h2 id="all-${i + 1}"><a href="${group.hub.path}">${crumbName(group.hub)}</a></h2>
${group.groups.length + group.pages.length > 0 &&
        html`<ul>
${groupItems(group)}</ul>
`}</section>
`,
)}${ungrouped.length > 0 &&
    html`<section aria-labelledby="all-more">
<h2 id="all-more">More pages</h2>
<ul>
${ungrouped.map(pageItem)}</ul>
</section>
`}</div>
`;
}

export function pages(): SitePage[] {
    return [
        {
            path: SEARCH_PATH,
            title: 'Search the PMD Online wiki',
            description:
                'Search every page of the PMD Online wiki: Pokémon, dungeons, items, moves and guides for the free Pokémon Mystery Dungeon fan game.',
            h1: 'Search the wiki',
            parent: CONTENTS_PATH,
            body,
            script: SEARCH_SCRIPT,
        },
    ];
}
