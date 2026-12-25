import { WIKI_SECTIONS } from './wiki.content';
import { WIKI_ENTRIES, WIKI_GROUPS, WIKI_SHORT_GROUPS, wikiEntryPath } from './wiki-groups';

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
});
