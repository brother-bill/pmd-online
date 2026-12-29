/**
 * Formes a held item gives (doc 109 §4): one row a forme. Primal Kyogre and
 * Primal Groudon so far; a later forme (Arceus's Plates, Silvally's
 * Memories) is another row.
 *
 * HOW the item changes its holder is the row's `how`:
 *
 * - `action`: the leader's own act from the dungeon menu, which costs the
 *   turn. These rows ride the Mega path (`pmd-mega.ts`, which reads them
 *   here): a Primal lasts for the expedition, stays on its member through a
 *   leader switch, and ends when the orb comes off.
 *
 * Stats, types and the ability are the dex's, read off the forme's own
 * species, and never written here. The item is a registry row marked
 * `formeFor` (item-registry.ts), which keeps it out of every shop, floor,
 * box, market and trade; `held-formes.spec.ts` holds the two tables and the
 * dex to one another.
 *
 * Pure data and lookups: no dex read, no RNG, nothing on module load.
 */

export type HeldFormeChange = 'action';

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
}

export const HELD_FORMES: readonly HeldFormeRow[] = [
    { itemId: 'blue_orb', itemName: 'Blue Orb', species: 'Kyogre', forme: 'Kyogre-Primal', how: 'action' },
    { itemId: 'red_orb', itemName: 'Red Orb', species: 'Groudon', forme: 'Groudon-Primal', how: 'action' },
];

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
