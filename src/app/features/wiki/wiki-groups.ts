/**
 * Where every page of the wiki is listed (doc 101 §4): six things to look up,
 * then seven short groups. The public wiki's start page, its header and the
 * list on its search page are drawn from this one table
 * (`scripts/site-pages/`), and so are the list and the order of the game's
 * wiki (`wiki.component.ts`), so a page is moved here and nowhere else.
 *
 * Every section of `WIKI_SECTIONS` is in it once: `wiki-groups.spec.ts` fails
 * a section in no group, or in two. A public page that is no section is named
 * by its path, and `pages/contents/page.spec.ts` holds those to real pages.
 */

interface WikiEntryOptions {
    /** The short name it is listed by, where the page's own is longer. */
    label?: string;
    /** Linked from the header of every public page, in this table's order. */
    header?: true;
    /** Listed below it, after the pages that sit under it already (the item kinds, Furniture). */
    under?: readonly WikiGroupEntry[];
}

/** A section of the player wiki by its id, or another public page by its path. */
export type WikiGroupEntry = WikiEntryOptions & ({ section: string; page?: never } | { page: string; section?: never });

export interface WikiGroup {
    title: string;
    entries: readonly WikiGroupEntry[];
}

/** The public wiki's start page, first in the header and in every page's trail. */
export const WIKI_START = { page: '/wiki/contents/', label: 'Wiki' } as const;

/** What a player comes to look up: the start page draws each as a tile with a line of its own. */
export const WIKI_LOOK_UP: WikiGroup = {
    title: 'Look it up',
    entries: [
        { section: 'moves', label: 'Moves', header: true },
        { page: '/wiki/pokemon/', header: true },
        { section: 'items', label: 'Items', header: true, under: [{ section: 'exclusive-items' }] },
        { page: '/wiki/dungeons/', header: true },
        { section: 'abilities' },
        { section: 'statuses' },
    ],
};

/** The seven short groups. */
export const WIKI_SHORT_GROUPS: readonly WikiGroup[] = [
    {
        title: 'New here?',
        entries: [{ page: '/guide/', header: true }, { section: 'features' }, { section: 'party' }, { section: 'shops' }],
    },
    {
        title: 'Dungeons and battles',
        entries: [
            { section: 'exploring' },
            { section: 'floors' },
            { section: 'floor-generation' },
            { section: 'floor-loot' },
            { section: 'traps' },
            { section: 'treasure' },
            { section: 'rank' },
            { section: 'battle' },
            { section: 'damage-calculator' },
        ],
    },
    {
        title: 'Your Pokémon',
        entries: [
            { section: 'recruitment' },
            { section: 'evolution' },
            { section: 'eggs' },
            { section: 'where-pokemon-live' },
            { section: 'shiny' },
            { section: 'friend-areas' },
        ],
    },
    {
        title: 'Town and home',
        entries: [{ section: 'home' }, { section: 'crafting' }, { section: 'flowers' }, { section: 'fishing' }, { section: 'cafe' }],
    },
    {
        title: 'With other players',
        entries: [{ section: 'multiplayer' }, { section: 'trading-rescues' }, { section: 'register' }],
    },
    {
        title: 'Challenges',
        entries: [{ section: 'events' }, { section: 'dojo' }, { section: 'colosseum' }, { section: 'pastimes' }],
    },
    {
        title: 'The story and this game',
        entries: [
            { page: '/wiki/story/' },
            { page: '/wiki/story-script/' },
            { page: '/wiki/patch-notes/' },
            { section: 'differences' },
            { section: 'gaps' },
            { page: '/wiki/open-moves/' },
            { section: 'credits' },
            { page: '/about/' },
        ],
    },
];

/** Every group, in the order a reader meets them. */
export const WIKI_GROUPS: readonly WikiGroup[] = [WIKI_LOOK_UP, ...WIKI_SHORT_GROUPS];

/** The public page of an entry. A section's is named after its id. */
export function wikiEntryPath(entry: WikiGroupEntry): string {
    return entry.page ?? `/wiki/${entry.section}/`;
}

/** Entries in reading order, each followed by those listed under it. */
export function flattenWikiEntries(entries: readonly WikiGroupEntry[]): WikiGroupEntry[] {
    return entries.flatMap(entry => [entry, ...flattenWikiEntries(entry.under ?? [])]);
}

/** Every entry of every group, in reading order. */
export const WIKI_ENTRIES: readonly WikiGroupEntry[] = WIKI_GROUPS.flatMap(group => flattenWikiEntries(group.entries));

/** A section as the game's wiki lists it, and the sections listed under it. */
export interface WikiSectionLink {
    id: string;
    label: string;
    under: readonly WikiSectionLink[];
}

export interface WikiSectionGroup {
    title: string;
    links: readonly WikiSectionLink[];
}

/**
 * The groups as the game's wiki lists them: its own sections only, because
 * its list is of what is on that one page. A public page is left out, and
 * whatever sits under it moves up into its place.
 */
export function wikiSectionGroups(sections: readonly { id: string; title: string }[]): WikiSectionGroup[] {
    const titles = new Map(sections.map(section => [section.id, section.title]));
    const links = (entries: readonly WikiGroupEntry[]): WikiSectionLink[] =>
        entries.flatMap(entry => {
            const under = links(entry.under ?? []);
            const title = entry.section === undefined ? undefined : titles.get(entry.section);
            return entry.section === undefined || title === undefined ? under : [{ id: entry.section, label: entry.label ?? title, under }];
        });
    return WIKI_GROUPS.map(group => ({ title: group.title, links: links(group.entries) })).filter(group => group.links.length > 0);
}

/** Sections in the order the groups list them. One in no group (`wiki-groups.spec.ts` fails it) comes last. */
export function inWikiOrder<T extends { id: string }>(sections: readonly T[]): T[] {
    const place = new Map(WIKI_ENTRIES.flatMap(entry => entry.section ?? []).map((id, i) => [id, i]));
    const of = (section: T): number => place.get(section.id) ?? place.size;
    return [...sections].sort((a, b) => of(a) - of(b));
}
