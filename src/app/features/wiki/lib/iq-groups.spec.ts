import { describe, expect, it } from 'vitest';
import { getPMDSpecies, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { IQ_SKILLS, iqGroupFor } from '../../../shared/lib/pokemon-data/pmd-iq';
import { IQ_TABLE, WIKI_SECTIONS } from '../wiki.content';
import { IQ_GROUP_TABLE, IQ_GROUP_TEXT, IQ_SKILLS_PAGE_HREF, IQ_SKILLS_READER_HREF, wikiIqGroup } from './iq-groups';
import { regionalForm, regionalFormNames } from './regional-forms';

const topics = WIKI_SECTIONS.find(section => section.id === 'recruitment')!.topics;

describe('the wiki’s IQ groups', () => {
    it('lists every Pokémon once, in the group the game gives it, in Pokédex order', () => {
        const dex = [...pmdGenerations.get(9).species].filter(species => !species.forme && species.num > 0);
        const listed = IQ_GROUP_TABLE.rows.flatMap(([group, names]) => names.split(', ').map(name => ({ group, name })));
        expect(listed).toHaveLength(dex.length);
        expect(new Set(listed.map(row => row.name))).toEqual(new Set(dex.map(species => species.name)));
        for (const { group, name } of listed) {
            const info = getPMDSpecies(name)!;
            expect(group, name).toBe(iqGroupFor(info.num, info.eggGroups));
        }
        for (const [group, names] of IQ_GROUP_TABLE.rows) {
            const nums = names.split(', ').map(name => getPMDSpecies(name)!.num);
            expect(nums, group).toEqual([...nums].sort((a, b) => a - b));
        }
    });

    it('has a row for each group the skills table names, and no other', () => {
        const named = [...new Set(IQ_SKILLS.flatMap(skill => skill.groups.split('')))].sort();
        expect(IQ_GROUP_TABLE.rows.map(row => row[0])).toEqual(named);
    });

    it('can leave regional forms out: each is in its usual form’s group', () => {
        for (const name of regionalFormNames()) {
            expect(wikiIqGroup(name), name).toBe(wikiIqGroup(regionalForm(name)!.base));
        }
    });

    it('is one list, folded under "Gummis and IQ", and the skills table is said once, where the links land', () => {
        const gummis = topics.find(topic => topic.title === 'Gummis and IQ')!;
        expect(gummis.more?.table).toBe(IQ_GROUP_TABLE);
        expect(gummis.keyedBullets).toEqual([IQ_GROUP_TEXT.list]);
        const tables = WIKI_SECTIONS.flatMap(section => section.topics.flatMap(topic => [topic.table, topic.extraTable, topic.more?.table]));
        expect(tables.filter(table => table === IQ_GROUP_TABLE)).toHaveLength(1);
        expect(tables.filter(table => table === IQ_TABLE)).toHaveLength(1);
        const skills = topics.find(topic => topic.table === IQ_TABLE)!;
        expect(IQ_SKILLS_READER_HREF).toBe(`/wiki#${skills.id}`);
        expect(IQ_SKILLS_PAGE_HREF).toBe(`/wiki/recruitment/#${skills.id}`);
        // A topic's id shares the page with the sections'.
        expect(WIKI_SECTIONS.map(section => section.id)).not.toContain(skills.id);
    });
});
