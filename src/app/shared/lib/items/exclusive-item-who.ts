/**
 * Who an exclusive item works for, as its description shows it (owner
 * 2026-12-22: "We could have it in the description though"): every Pokémon
 * its `appliesTo` lists, by this game's names, or its type. A species the
 * source lists by its formes (Burmy's three cloaks, both seas' Shellos) is
 * one entry, because the item helps every forme of it.
 *
 * Read off the item's own source row, never a second table, and the same
 * names `exclusiveItemHelps` compares, so the list and the bag hook cannot
 * disagree. Whether the TEAM has one of them is the "Helps:" line's to say
 * (`exclusive-team-helps.ts`).
 *
 * Pure: no Angular, no save. It reads the dex, as `exclusive-item-helps.ts`
 * does.
 */
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import type { ExclusiveType } from '../../config/exclusive-items/exclusive-effects';
import { pmdGenerations } from '../pokemon-data/pmd-generations';
import { baseSpecies, gameSpeciesName } from './exclusive-item-helps';

export type ExclusiveItemWho =
    | { readonly kind: 'type'; readonly type: ExclusiveType }
    /**
     * `line`: any of several Pokémon of one family. `one`: a single species.
     * `egg`: only the Pokémon that hatched with the item (doc 88 §2.4).
     */
    | { readonly kind: 'line' | 'one' | 'egg'; readonly species: readonly string[] };

/** The words over the list, one whole sentence per kind. */
export const EXCLUSIVE_WHO_KEYS: Readonly<Record<ExclusiveItemWho['kind'], string>> = {
    line: 'story.bag.exclusive.who_line',
    one: 'story.bag.exclusive.who_one',
    egg: 'story.bag.exclusive.who_egg',
    type: 'story.bag.exclusive.who_type',
};

/** How many evolutions a species is from its line's first stage. */
function stage(species: string): number {
    const dex = pmdGenerations.get(9).species;
    let steps = 0;
    for (let prevo = dex.get(species)?.prevo; prevo; prevo = dex.get(prevo)?.prevo) steps += 1;
    return steps;
}

/** Who the exclusive item under a bag id works for, first stages first; null for any other item. */
export function exclusiveItemWho(itemId: string): ExclusiveItemWho | null {
    const row = EXCLUSIVE_ITEMS_BY_ID.get(itemId);
    if (!row) return null;
    if ('type' in row.appliesTo) return { kind: 'type', type: row.appliesTo.type };
    const dex = pmdGenerations.get(9).species;
    const number = (species: string) => dex.get(species)?.num ?? 0;
    const species = [...new Set(row.appliesTo.species.map(name => baseSpecies(gameSpeciesName(name))))].sort(
        (a, b) => stage(a) - stage(b) || number(a) - number(b),
    );
    return { kind: row.group === 'egg' ? 'egg' : species.length > 1 ? 'line' : 'one', species };
}
