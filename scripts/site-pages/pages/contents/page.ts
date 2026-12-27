/**
 * `/wiki/contents/` (#5123): the public wiki's start page, as doc 101 §4's
 * first sketch draws it. A search form, then the things to look up as tiles
 * (Moves first and widest), then the seven short groups. Which page is where
 * comes from the table of groups (`features/wiki/wiki-groups.ts`); each
 * tile's line is written here (`TILE_LINES`).
 *
 * A page's own hubs follow it: the move types and item kinds in their tile's
 * line, Furniture and Base camps under Home. An ItemList carries the same
 * entries in the same order. A page that does not exist yet is left out.
 */
import { MOVE_TYPES, moveFacts } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { WIKI_GROUPS, WIKI_LOOK_UP, WIKI_START, wikiEntryPath, type WikiGroupEntry } from '../../../../src/app/features/wiki/wiki-groups.ts';
import { itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import { crumbName, searchForm } from '../../core/layout.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';
import { categoryPath, PAGE_CATEGORIES, type PageCategory } from '../items/page.ts';
import { typePath } from '../moves/page.ts';

export const CONTENTS_PATH = WIKI_START.page;

/** A page as the start page lists it, and the pages listed below it. */
export interface StartEntry {
    page: SitePage;
    label: string;
    under: StartEntry[];
}

export interface StartGroup {
    title: string;
    entries: StartEntry[];
}

/** The hubs the table does not name, by the path of the nearest hub above each, every list ordered. */
function hubsBelow(site: SiteContext, placed: ReadonlySet<SitePath>): Map<SitePath, SitePage[]> {
    const below = new Map<SitePath, SitePage[]>();
    for (const page of site.pages) {
        if (!page.hub || placed.has(page.path) || site.page(page.path) !== page) continue;
        const seen = new Set([page.path]);
        let up = page.parent ? site.page(page.parent) : undefined;
        while (up && !up.hub && !seen.has(up.path)) {
            seen.add(up.path);
            up = up.parent ? site.page(up.parent) : undefined;
        }
        if (up?.hub) below.set(up.path, [...(below.get(up.path) ?? []), page]);
    }
    for (const list of below.values()) {
        list.sort((a, b) => (a.hub!.order ?? 0) - (b.hub!.order ?? 0) || a.hub!.label.localeCompare(b.hub!.label));
    }
    return below;
}

/** The table's groups over the pages that exist; a group with none of its pages is left out. */
export function startGroups(site: SiteContext): StartGroup[] {
    const placed = new Set<SitePath>([CONTENTS_PATH]);
    const place = (entries: readonly WikiGroupEntry[]): void => {
        for (const entry of entries) {
            placed.add(wikiEntryPath(entry));
            place(entry.under ?? []);
        }
    };
    for (const group of WIKI_GROUPS) place(group.entries);
    const below = hubsBelow(site, placed);
    const hubs = (path: SitePath): StartEntry[] =>
        (below.get(path) ?? []).map(page => ({ page, label: crumbName(page), under: hubs(page.path) }));
    const listed = (entries: readonly WikiGroupEntry[]): StartEntry[] =>
        entries.flatMap(entry => {
            const page = site.page(wikiEntryPath(entry));
            return page ? [{ page, label: entry.label ?? crumbName(page), under: [...hubs(page.path), ...listed(entry.under ?? [])] }] : [];
        });
    return WIKI_GROUPS.map(group => ({ title: group.title, entries: listed(group.entries) })).filter(group => group.entries.length > 0);
}

/** Entries in reading order, each followed by those below it. */
export function flattenEntries(entries: readonly StartEntry[]): StartEntry[] {
    return entries.flatMap(entry => [entry, ...flattenEntries(entry.under)]);
}

/** Each item kind as the Items tile's sentence names it. */
export const KIND_WORDS: Readonly<Record<PageCategory, string>> = {
    food: 'food',
    berry: 'berries',
    drink: 'drinks',
    seed: 'seeds',
    orb: 'orbs',
    held: 'held items',
    throwable: 'throwing items',
    tm: 'TMs',
    key: 'keys',
    box: 'boxes',
    material: 'materials',
    tool: 'tools',
};

/** `a, b and c`, of links. */
function sentenceList(parts: readonly Html[]): Html {
    return html`${parts.map((part, i) => html`${i === 0 ? '' : i === parts.length - 1 ? ' and ' : ', '}${part}`)}`;
}

/** How many pages sit right under a page. */
const pagesUnder = (path: SitePath, site: SiteContext): number => site.pages.filter(page => page.parent === path).length;

/** The line under each thing to look up, by its page. */
export const TILE_LINES: Readonly<Record<SitePath, (site: SiteContext, path: SitePath) => Html>> = {
    '/wiki/moves/': site => html`All ${moveFacts().length} moves: filter by type, range, category, or the Pokémon that learns it. Or go straight to a type: ${
        MOVE_TYPES.map((type, i) => html`${i > 0 && ' · '}${site.link(typePath(type), type)}`)
    }`,
    '/wiki/pokemon/': (site, path) => html`${pagesUnder(path, site)} Pokémon: where each lives, how it joins, and its moves.`,
    '/wiki/items/': site => html`By kind: ${sentenceList(PAGE_CATEGORIES.map(kind => site.link(categoryPath(kind), KIND_WORDS[kind])))}. ${
        site.link('/wiki/exclusive-items/', 'Exclusive items')
    } too.`,
    '/wiki/dungeons/': (site, path) => html`${pagesUnder(path, site)} dungeons: floors, level, boss and loot.`,
    '/wiki/abilities/': () => html`What each ability does here.`,
    '/wiki/statuses/': () => html`What each one does and how long it lasts.`,
};

function tile({ page, label }: StartEntry, site: SiteContext): Html {
    const line = TILE_LINES[page.path];
    return html`<li><h3>${site.link(page.path, label)}</h3>${line && html`<p>${line(site, page.path)}</p>`}</li>
`;
}

function entryList(entries: readonly StartEntry[], site: SiteContext): Html {
    return html`<ul>
${entries.map(entry => html`<li>${site.link(entry.page.path, entry.label)}${entry.under.length > 0 && html`
${entryList(entry.under, site)}`}</li>
`)}</ul>
`;
}

function body(site: SiteContext): Html {
    const groups = startGroups(site);
    const lookUp = groups.find(group => group.title === WIKI_LOOK_UP.title);
    return html`${searchForm(site, 'Search for a move, a Pokémon, an item or a dungeon')}${lookUp && html`<section aria-labelledby="look-it-up">
<h2 id="look-it-up">${lookUp.title}</h2>
<ul class="site-tiles">
${lookUp.entries.map(entry => tile(entry, site))}</ul>
</section>
`}<div class="site-groups">
${groups.filter(group => group !== lookUp).map((group, i) => html`<section aria-labelledby="group-${i + 1}">
<h2 id="group-${i + 1}">${group.title}</h2>
${entryList(group.entries, site)}</section>
`)}</div>
`;
}

export function pages(): SitePage[] {
    return [
        {
            path: CONTENTS_PATH,
            title: 'PMD Online wiki contents',
            description:
                'Every guide and reference page of the PMD Online wiki in one list, for the free Pokémon Mystery Dungeon fan game you play in the browser.',
            h1: 'PMD Online wiki',
            ownSearch: true,
            body,
            jsonLd: site => [
                itemListNode(
                    'PMD Online wiki contents',
                    startGroups(site).flatMap(group => flattenEntries(group.entries)).map(({ page, label }) => ({ name: label, url: site.url(page.path) })),
                ),
            ],
        },
    ];
}
