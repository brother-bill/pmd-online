/**
 * Which IQ group a Pokémon is in, for the wiki (owner, 2026-12-30): a player
 * could see it only after recruiting the Pokémon. `wikiIqGroup` is the game's
 * own `iqGroupFor`, called the way the dungeon calls it, so the page cannot
 * drift from it. Read by the finder's cards (through `spawn-index.ts`), the
 * static species pages and the one list by group, `IQ_GROUP_TABLE`, in
 * "Gummis and IQ". Which skills a group learns is said once, by the IQ skills
 * table (`IQ_TABLE`), and everything here points there.
 */
import { baseStatTotal, getPMDSpecies, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { iqGroupFor, lastIqSkillsOn } from '../../../shared/lib/pokemon-data/pmd-iq';
import type { WikiTable, WikiText } from '../wiki.models';

/** The IQ skills topic's heading: its id in the reader, and on the static page, where it is the title's own. */
export const IQ_SKILLS_TOPIC_ID = 'iq-skills';

/** The IQ skills table, as the reader links it. */
export const IQ_SKILLS_READER_HREF = `/wiki#${IQ_SKILLS_TOPIC_ID}`;

/** The same table on the static site. */
export const IQ_SKILLS_PAGE_HREF = `/wiki/recruitment/#${IQ_SKILLS_TOPIC_ID}`;

/** The keyed words beside a group, in the player's language (English on the static pages). */
export const IQ_GROUP_TEXT = {
    label: { key: 'story.wiki.iqGroup.label' },
    skills: { key: 'story.wiki.iqGroup.skills' },
    list: { key: 'story.wiki.iqGroup.list' },
    speciesTotal: { key: 'story.wiki.iqGroup.species-total' },
} as const satisfies Record<string, WikiText>;

/** The IQ group ('A'..'J') of a Pokémon by its dex name, a regional form's included. */
export function wikiIqGroup(species: string): string {
    const info = getPMDSpecies(species);
    return iqGroupFor(info?.num ?? 0, info?.eggGroups ?? []);
}

/**
 * A Pokémon's base stats added up, for the last IQ skills (doc 112 §5), which
 * ask whose is higher. Null while their switch is off: then no page shows it.
 */
export function wikiSpeciesTotal(species: string): number | null {
    return lastIqSkillsOn() ? baseStatTotal(species) : null;
}

function speciesByIqGroup(): [group: string, names: string[]][] {
    const groups = new Map<string, string[]>();
    const dex = [...pmdGenerations.get(9).species]
        .filter(species => !species.forme && species.num > 0)
        .sort((a, b) => a.num - b.num);
    for (const { name } of dex) {
        const group = wikiIqGroup(name);
        groups.set(group, [...(groups.get(group) ?? []), name]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

/** A row a group, its Pokémon in Pokédex order. A regional form is in its usual form's group, so it has no name of its own here. */
export const IQ_GROUP_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Every Pokémon by IQ group, in Pokédex order',
    headings: ['IQ group', 'Pokémon'],
    rows: speciesByIqGroup().map(([group, names]) => [group, names.join(', ')]),
};
