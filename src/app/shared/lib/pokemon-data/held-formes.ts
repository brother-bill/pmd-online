/**
 * Formes a held item gives (doc 109 §4): one row a forme. Primal Kyogre and
 * Primal Groudon, Origin Dialga, Palkia and Giratina, Ogerpon in each of
 * its three masks, Mega Zygarde (doc 114), whose stone is its boss's and not a
 * counter's, and Crowned Zacian and Zamazenta (doc 109 §12); a later forme (Arceus's Plates, Silvally's Memories) is
 * another row. A species may have several, one an item.
 *
 * HOW the item changes its holder is the row's `how`:
 *
 * - `action`: the leader's own act from the dungeon menu, which costs the
 *   turn. These rows ride the Mega path (`pmd-mega.ts`, which reads them
 *   here): a Primal lasts for the expedition, stays on its member through a
 *   leader switch, and ends when the orb comes off.
 * - `held`: by itself, for as long as the holder holds it, leader and partner
 *   alike, in town too. These rows ride the path of the formes that change
 *   mid-floor (`battle-formes.ts` lists their two formes from here): a body is
 *   built in the forme (`entryFormeSpecies`) and changes the moment its hand
 *   does (`TurnEngine.applyHeldForme`). Like a stone, the item is read off the
 *   hand: Klutz stops its bonus, not the forme.
 *
 * Stats, types and the ability are the dex's, read off the forme's own
 * species, and never written here. The item is a registry row marked
 * `formeFor` (item-registry.ts), which keeps it out of every shop, floor,
 * box, market and trade; `held-formes.spec.ts` holds the two tables and the
 * dex to one another.
 *
 * Pure data and lookups: no dex read, no RNG, nothing on module load.
 */
import type { TypeName } from '@pkmn/data';
import { FUSIONS, fusionTownForme, suffixOf, type FusedEntry } from './fusions';

export type HeldFormeChange = 'action' | 'held';

export interface HeldFormeRow {
    /** The held item's registry id. */
    readonly itemId: string;
    /** The item's name, as the dex spells it (`requiredItem`). */
    readonly itemName: string;
    /** Whose forme it is: the species, as the roster names it. */
    readonly species: string;
    /** Dex species name of the forme: 'Kyogre-Primal'. */
    readonly forme: string;
    readonly how: HeldFormeChange;
    /** What the player calls the species' own forme and this one, where the log names the change (`held` rows). */
    readonly names?: { readonly base: string; readonly forme: string };
    /**
     * The move types the item makes stronger in this forme's hands, by the
     * main series' 20%. The number is the damage calculator's own rule for the
     * item (`strikeDamageContext` hands it the name); this list is for the
     * words, and `held-formes.spec.ts` measures it against the calculator.
     * `'all'`: every move, whatever its type (Ogerpon's masks, doc 109 §11).
     */
    readonly boosts?: readonly TypeName[] | 'all';
    /** Moves that have another type in this forme, by move id: Ivy Cudgel has the mask's (`formeMoveType`). */
    readonly moveTypes?: Readonly<Record<string, TypeName>>;
    /** The item is a mask its holder puts on, and the log says so (`formeChangeLine`). */
    readonly mask?: true;
    /** One of the two crowned forms (doc 109 §12), whose drops have a switch of their own and whose words say "crowned". */
    readonly crowned?: true;
    /** The forme its leader has to be in to act (doc 114 §3.4): Mega Zygarde comes from Complete Zygarde only. */
    readonly from?: string;
    /** More roster species that take this forme: the 10% Zygarde turns Complete too. */
    readonly alsoOf?: readonly string[];
}

/** One of Ogerpon's masks (doc 109 §11): Ivy Cudgel takes `type`, and all its moves are stronger. */
const ogerponMask = (itemId: string, suffix: string, type: TypeName): HeldFormeRow => ({
    itemId, itemName: `${suffix} Mask`, species: 'Ogerpon', forme: `Ogerpon-${suffix}`, how: 'held',
    names: { base: 'Teal Mask', forme: `${suffix} Mask` }, boosts: 'all', moveTypes: { ivycudgel: type }, mask: true,
});

/** Crowned Zacian or Zamazenta (doc 109 §12): the dex's own stats and its Steel type, and no bonus to any move. */
const crownedForme = (itemId: string, itemName: string, species: string, crown: string): HeldFormeRow => ({
    itemId, itemName, species, forme: `${species}-Crowned`, how: 'held',
    names: { base: 'Normal Form', forme: `${crown} Form` }, crowned: true,
});

export const HELD_FORMES: readonly HeldFormeRow[] = [
    { itemId: 'blue_orb', itemName: 'Blue Orb', species: 'Kyogre', forme: 'Kyogre-Primal', how: 'action' },
    { itemId: 'red_orb', itemName: 'Red Orb', species: 'Groudon', forme: 'Groudon-Primal', how: 'action' },
    {
        itemId: 'adamant_crystal', itemName: 'Adamant Crystal', species: 'Dialga', forme: 'Dialga-Origin', how: 'held',
        names: { base: 'Normal Form', forme: 'Origin Forme' }, boosts: ['Steel', 'Dragon'],
    },
    {
        itemId: 'lustrous_globe', itemName: 'Lustrous Globe', species: 'Palkia', forme: 'Palkia-Origin', how: 'held',
        names: { base: 'Normal Form', forme: 'Origin Forme' }, boosts: ['Water', 'Dragon'],
    },
    {
        itemId: 'griseous_core', itemName: 'Griseous Core', species: 'Giratina', forme: 'Giratina-Origin', how: 'held',
        names: { base: 'Altered Forme', forme: 'Origin Forme' }, boosts: ['Ghost', 'Dragon'],
    },
    ogerponMask('wellspring_mask', 'Wellspring', 'Water'),
    ogerponMask('hearthflame_mask', 'Hearthflame', 'Fire'),
    ogerponMask('cornerstone_mask', 'Cornerstone', 'Rock'),
    { itemId: 'zygardite', itemName: 'Zygardite', species: 'Zygarde', forme: 'Zygarde-Mega', how: 'action', from: 'Zygarde-Complete', alsoOf: ['Zygarde-10%'] },
    crownedForme('rusted_sword', 'Rusted Sword', 'Zacian', 'Crowned Sword'),
    crownedForme('rusted_shield', 'Rusted Shield', 'Zamazenta', 'Crowned Shield'),
];

/**
 * The rows town shows in presence `tf`. Mega Zygarde's is a Mega, so it goes
 * in `tm`, where every game and the town relay know the word (doc 114 §7).
 */
const TOWN_ROWS = HELD_FORMES.filter(row => !row.forme.endsWith('-Mega'));

/** The forme suffix a Primal goes by, where a Mega's is 'Mega' or 'Mega-X' (`MegaForme.forme`). */
export const PRIMAL_FORME = 'Primal';

/** Is this the suffix of a Primal rather than a Mega (`DungeonEntity.megaForme`, presence `mega`)? */
export function isPrimalForme(forme: string | null | undefined): boolean {
    return forme === PRIMAL_FORME;
}

/** The row whose item is `itemId`, whoever holds it. */
export function heldFormeByItem(itemId: string | null | undefined): HeldFormeRow | undefined {
    return itemId ? HELD_FORMES.find(row => row.itemId === itemId) : undefined;
}

/** Loose species match, the dex's way: 'dialga' is 'Dialga', and 'Dialga-Origin' is not. */
const same = (a: string, b: string): boolean => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The forme `species` is in while it holds `itemId` (a `held` row), or
 * undefined: another item, another species' item, or one the leader has to
 * act with. A Pokémon stored as its forme ('Dialga-Origin', from another game)
 * is always in it and is no holder here.
 */
export function heldFormeSpecies(species: string, itemId: string | null | undefined): string | undefined {
    const row = heldFormeByItem(itemId);
    return row?.how === 'held' && typeof species === 'string' && same(row.species, species) ? row.forme : undefined;
}

/**
 * The name the damage calculator knows `itemId` by, when it makes some of
 * `formeSpecies`' moves stronger (`boosts`), or undefined. The forme's species
 * is asked for, so a Pokémon stored as its forme gets the bonus too.
 */
export function formeItemBoosting(formeSpecies: string, itemId: string | null | undefined): string | undefined {
    const row = heldFormeByItem(itemId);
    return row?.boosts && same(row.forme, formeSpecies) ? row.itemName : undefined;
}

/** The row whose forme is the dex species `formeSpecies` ('Dialga-Origin'), or undefined. */
export function heldFormeRowOf(formeSpecies: string | null | undefined): HeldFormeRow | undefined {
    return typeof formeSpecies === 'string' ? HELD_FORMES.find(row => same(row.forme, formeSpecies)) : undefined;
}

/**
 * The suffix a Pokémon shows in town for the item it holds ('Primal',
 * 'Origin', 'Wellspring', 'Crowned') or the partner it is fused with ('Black', doc 113), or '' for none.
 */
export function townFormeOf(entry: FusedEntry & { readonly heldItem?: string | null }): string {
    const row = TOWN_ROWS.find(held => held.itemId === entry.heldItem);
    return row && same(row.species, entry.species) ? row.forme.slice(row.species.length + 1) : fusionTownForme(entry);
}

/** The forme species a town suffix names for `species` ('Origin' → 'Dialga-Origin', 'Black' → 'Kyurem-Black'), or undefined. */
export function townFormeSpecies(species: string | undefined, suffix: string | null | undefined): string | undefined {
    if (!species || !suffix) return undefined;
    return TOWN_ROWS.find(row => same(row.species, species) && row.forme === `${row.species}-${suffix}`)?.forme
        ?? FUSIONS.find(row => same(row.base, species) && suffixOf(row) === suffix)?.forme;
}

/** Every suffix `townFormeOf` can give, '' apart: the closed set presence `tf` carries. */
export const TOWN_FORMES: readonly string[] = [
    ...new Set([...TOWN_ROWS.map(row => row.forme.slice(row.species.length + 1)), ...FUSIONS.map(suffixOf)]),
];
