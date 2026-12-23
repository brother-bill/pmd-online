/**
 * Who an exclusive item helps (doc 88 §2.4): the ONE compatibility test.
 * The dungeon's bag hook (`features/dungeon/lib/exclusive/`) asks it for
 * every team member, and the bag's "who it helps" line (EX-1f) asks it too,
 * so the two can never disagree.
 *
 * - A type item helps a Pokémon whose species has the type in THIS game,
 *   either of its two types (Clefairy is Fairy here, Normal in EoS).
 * - A species item helps a listed species. The table spells them as EoS
 *   does (`Nidoran♀`, `Unown A`, `Burmy (Plant Cloak)`, `Shellos (East Sea)`,
 *   `Farfetch'd`), so each name goes through `gameSpeciesName` first.
 * - A Mega, or a forme a move or an ability gave it, is helped as its base
 *   species: the comparison is on the dex's base species.
 *
 * An egg item's species test is this one too, but whether the item is the
 * member's own is `eggItemHelps`'s question (`egg-item-binding.ts`).
 *
 * Pure: no Angular, no save. It reads the dex, which every dungeon and bag
 * screen has loaded by the time it asks.
 */
import type { EosExclusiveItem } from '../../config/exclusive-items/exclusive-item-source';
import { getPMDSpecies } from '../pokemon-data/pmd-species-adapter';
import { pmdGenerations } from '../pokemon-data/pmd-generations';

/** EoS's spellings that are not this game's, name for name. */
const EOS_SPELLINGS: Readonly<Record<string, string>> = {
    'Nidoran♀': 'Nidoran-F',
    'Nidoran♂': 'Nidoran-M',
    "Farfetch'd": 'Farfetch’d',
};

/**
 * This game's species name for one of the source table's names. A forme EoS
 * writes in parentheses becomes the dex's forme name: the Plant Cloak and
 * the West Sea are the base forme, the others `-Sandy`, `-Trash`, `-East`.
 * EoS lists each Unown letter, and this game's Unown is one species whose
 * letter is only its look, so every letter is `Unown`.
 */
export function gameSpeciesName(eosName: string): string {
    const spelled = EOS_SPELLINGS[eosName];
    if (spelled) return spelled;
    if (/^Unown .$/.test(eosName)) return 'Unown';
    const cloak = /^(Burmy|Wormadam) \((Plant|Sandy|Trash) Cloak\)$/.exec(eosName);
    if (cloak) return cloak[2] === 'Plant' ? cloak[1] : `${cloak[1]}-${cloak[2]}`;
    const sea = /^(Shellos|Gastrodon) \((East|West) Sea\)$/.exec(eosName);
    if (sea) return sea[2] === 'West' ? sea[1] : `${sea[1]}-East`;
    return eosName;
}

/** The dex's base species of a game species name, or the name itself when the dex does not know it. */
export function baseSpecies(species: string): string {
    return pmdGenerations.get(9).species.get(species)?.baseSpecies ?? species;
}

/** Each species item's base species, worked out once per row. */
const SPECIES_KEYS = new WeakMap<object, ReadonlySet<string>>();

function speciesKeys(species: readonly string[]): ReadonlySet<string> {
    let keys = SPECIES_KEYS.get(species);
    if (!keys) {
        keys = new Set(species.map(name => baseSpecies(gameSpeciesName(name))));
        SPECIES_KEYS.set(species, keys);
    }
    return keys;
}

/**
 * Whether an exclusive item's `appliesTo` covers a Pokémon of `species`
 * (this game's name: a body's `speciesName`, a roster entry's `species`).
 * An egg item answers for its species only; ask `eggItemHelps` for the
 * binding as well.
 */
export function exclusiveItemHelps(row: Pick<EosExclusiveItem, 'appliesTo'>, species: string): boolean {
    const applies = row.appliesTo;
    if ('type' in applies) return getPMDSpecies(species)?.types.includes(applies.type) ?? false;
    return speciesKeys(applies.species).has(baseSpecies(species));
}
