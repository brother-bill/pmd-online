import { WIKI_SECTIONS } from './wiki.content';
import { inWikiOrder, WIKI_ENTRIES, WIKI_GROUPS, WIKI_SHORT_GROUPS, wikiEntryPath, wikiSectionGroups, type WikiSectionLink } from './wiki-groups';

describe('the wiki groups (doc 101 §4)', () => {
    it('list every section of the wiki exactly once, and no section it does not have', () => {
        const listed = WIKI_ENTRIES.flatMap(entry => entry.section ?? []);
        const ids = WIKI_SECTIONS.map(section => section.id);
        expect(ids.filter(id => !listed.includes(id)), 'sections in no group').toEqual([]);
        expect(listed.filter((id, i) => listed.indexOf(id) !== i), 'sections in two places').toEqual([]);
        expect(listed.filter(id => !ids.includes(id)), 'sections the wiki does not have').toEqual([]);
    });

    it('list every page once, under a title no other group has', () => {
        const paths = WIKI_ENTRIES.map(wikiEntryPath);
        expect(paths.filter((path, i) => paths.indexOf(path) !== i)).toEqual([]);
        const titles = WIKI_GROUPS.map(group => group.title);
        expect(new Set(titles).size).toBe(titles.length);
    });

    it('start with the six things to look up, Moves first, then have seven short groups', () => {
        expect(WIKI_GROUPS[0].entries.map(wikiEntryPath)).toEqual([
            '/wiki/moves/', '/wiki/pokemon/', '/wiki/items/', '/wiki/dungeons/', '/wiki/abilities/', '/wiki/statuses/',
        ]);
        expect(WIKI_SHORT_GROUPS.length).toBe(7);
    });

    it('give the game\'s wiki its order and its list: every section it had, once, in the same order in both', () => {
        const flat = (links: readonly WikiSectionLink[]): string[] => links.flatMap(link => [link.id, ...flat(link.under)]);
        const listed = wikiSectionGroups(WIKI_SECTIONS).flatMap(group => flat(group.links));
        const ordered = inWikiOrder(WIKI_SECTIONS);
        expect(listed).toEqual(ordered.map(section => section.id));
        expect(ordered.length).toBe(WIKI_SECTIONS.length);
        expect(new Set(ordered)).toEqual(new Set(WIKI_SECTIONS));
        expect(listed[0]).toBe('moves');
        expect(listed.at(-1)).toBe('credits');
    });

    it('never lose a section that is in no group, and leave out a group with none of its sections', () => {
        expect(inWikiOrder([{ id: 'new' }, { id: 'credits' }, { id: 'moves' }]).map(section => section.id)).toEqual(['moves', 'credits', 'new']);
        expect(wikiSectionGroups([{ id: 'exclusive-items', title: 'Exclusive items' }, { id: 'eggs', title: 'Eggs' }])).toEqual([
            { title: 'Look it up', links: [{ id: 'exclusive-items', label: 'Exclusive items', under: [] }] },
            { title: 'Your Pokémon', links: [{ id: 'eggs', label: 'Eggs', under: [] }] },
        ]);
    });
});
