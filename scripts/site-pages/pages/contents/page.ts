/**
 * `/wiki/contents/` (#5123): the static wiki's contents page. It lists every
 * page that declares `hub`, grouped under the hub above it (a hub whose
 * nearest hub ancestor is none starts a group) and ordered by `hub.order`
 * then label, then the in-game wiki's own sections at `/wiki#<id>`. An
 * ItemList carries the same entries in the same order.
 *
 * Hubs come from other tickets' modules, so the list is built from the site
 * at render time; with none landed yet it is just the in-game wiki's list.
 */
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';

export const CONTENTS_PATH = '/wiki/contents/';

/** A hub and the hubs grouped under it. */
export interface HubNode {
    page: SitePage;
    children: HubNode[];
}

const byHubOrder = (a: HubNode, b: HubNode) =>
    a.page.hub!.order - b.page.hub!.order || a.page.hub!.label.localeCompare(b.page.hub!.label);

/** The hubs as a forest: each under its nearest ancestor that is also a hub, every level ordered. */
export function hubTree(site: SiteContext): HubNode[] {
    const nodes = new Map<string, HubNode>();
    for (const page of site.pages) {
        if (page.hub && page.path !== CONTENTS_PATH && !nodes.has(page.path)) nodes.set(page.path, { page, children: [] });
    }
    const roots: HubNode[] = [];
    for (const node of nodes.values()) {
        let parent: HubNode | undefined;
        const seen = new Set([node.page.path]);
        for (let up = node.page.parent; up && !seen.has(up) && !parent; up = site.page(up)?.parent) {
            seen.add(up);
            parent = nodes.get(up);
        }
        (parent ? parent.children : roots).push(node);
    }
    const sort = (list: HubNode[]) => {
        list.sort(byHubOrder);
        for (const node of list) sort(node.children);
    };
    sort(roots);
    return roots;
}

/** The hubs in reading order: each group's hub, then its own hubs, depth first. */
export function flattenHubs(tree: readonly HubNode[]): SitePage[] {
    return tree.flatMap(node => [node.page, ...flattenHubs(node.children)]);
}

function hubItem(node: HubNode, site: SiteContext): Html {
    return html`<li>${site.link(node.page.path, node.page.hub!.label)}: ${node.page.description}${
        node.children.length > 0 &&
        html`
<ul>
${node.children.map(child => hubItem(child, site))}</ul>
`
    }</li>
`;
}

function body(site: SiteContext): Html {
    const tree = hubTree(site);
    const groups = tree.map(
        (node, i) => html`<section aria-labelledby="hub-${i + 1}">
<h2 id="hub-${i + 1}">${site.link(node.page.path, node.page.hub!.label)}</h2>
<p>${node.page.description}</p>
${node.children.length > 0 &&
            html`<ul>
${node.children.map(child => hubItem(child, site))}</ul>
`}</section>
`,
    );
    return html`<p class="site-lede">Everything the PMD Online wiki covers, in one list. PMD Online is a free Pokémon Mystery Dungeon fan game you play in the browser, and every page here is written from the game's own data.</p>
${groups}<section aria-labelledby="player-wiki">
<h2 id="player-wiki">How the game works</h2>
<p>The ${site.link('/wiki', 'player wiki')} explains each part of the game in one long page, with the numbers the game itself uses. Its sections:</p>
<ul>
${WIKI_SECTIONS.map(section => html`<li>${site.link(`/wiki#${section.id}`, section.title)}: ${section.summary}</li>
`)}</ul>
</section>
`;
}

export function pages(): SitePage[] {
    return [
        {
            path: CONTENTS_PATH,
            title: 'PMD Online wiki contents',
            description:
                'Every guide and reference page of the PMD Online wiki in one list, for the free Pokémon Mystery Dungeon fan game you play in the browser.',
            h1: 'PMD Online wiki contents',
            nav: { label: 'Wiki contents', order: 0 },
            body,
            jsonLd: site => [
                itemListNode('PMD Online wiki contents', [
                    ...flattenHubs(hubTree(site)).map(page => ({ name: page.hub!.label, url: site.url(page.path) })),
                    ...WIKI_SECTIONS.map(section => ({ name: section.title, url: site.url(`/wiki#${section.id}`) })),
                ]),
            ],
        },
    ];
}
