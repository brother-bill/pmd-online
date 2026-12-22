/**
 * Whom an exclusive item is FOR, as one small mark (owner 2026-12-22: 910
 * items share 98 pictures, so "it would be nice to have the pokemon portrait
 * or some sprite in the corner of these icons so players can tell the
 * difference"). A PREVIEW: nothing a player can reach draws it yet
 * (`ExclusiveMarkPreviewService`, `docs/design/previews/exclusive-marks/`).
 *
 * Read off the item's own source row, never a second table:
 *
 * - a type item (a Silk, Dust, Gem or Globe) is its type;
 * - an item that helps a whole line is the line's FIRST stage, among the
 *   Pokémon it helps: Ivy-Claw, for Bulbasaur, Ivysaur and Venusaur, is
 *   Bulbasaur;
 * - an item that helps one species is that species (Prism Ruff is Eevee, and
 *   an egg item its hatched Pokémon).
 *
 * Pure: no Angular, no save. It reads the dex, as `exclusive-item-helps.ts`
 * does.
 */
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem } from '../../config/exclusive-items/exclusive-item-source';
import type { ExclusiveType } from '../../config/exclusive-items/exclusive-effects';
import { TYPE_LABEL_KEYS } from '../../config/type-labels.config';
import { pmdGenerations } from '../pokemon-data/pmd-generations';
import { gameSpeciesName } from './exclusive-item-helps';

export type ExclusiveItemMark =
    | { readonly kind: 'type'; readonly type: ExclusiveType }
    /** `line`: the item helps more of the family than `species` alone. */
    | { readonly kind: 'species'; readonly species: string; readonly line: boolean };

/**
 * The first stage of the row's family that the row helps. It climbs from the
 * species EoS names on the item (`family`), and takes the earliest ancestor
 * on the item's list, so a line whose list skips a stage (the Impact Torc
 * names Nidoqueen and Nidoran♀) still ends at its first.
 */
function firstStage(row: EosExclusiveItem, helped: ReadonlySet<string>): string {
    const dex = pmdGenerations.get(9).species;
    const family = gameSpeciesName(row.family);
    let first = helped.has(family) ? family : [...helped][0];
    for (let name: string | undefined = family; name; name = dex.get(name)?.prevo) {
        if (helped.has(name)) first = name;
    }
    return first;
}

/** The mark of the exclusive item under a bag id, or null for any other item. */
export function exclusiveItemMark(itemId: string): ExclusiveItemMark | null {
    const row = EXCLUSIVE_ITEMS_BY_ID.get(itemId);
    if (!row) return null;
    if ('type' in row.appliesTo) return { kind: 'type', type: row.appliesTo.type };
    const helped = new Set(row.appliesTo.species.map(gameSpeciesName));
    return { kind: 'species', species: firstStage(row, helped), line: helped.size > 1 };
}

/** The mark in words, added to an item's accessible name: a picture is never the only cue (WCAG 1.4.1, 1.1.1). */
export const EXCLUSIVE_MARK_KEYS = {
    /** "for {{species}}" */
    species: 'story.bag.exclusive.for_species',
    /** "for the {{species}} line" */
    line: 'story.bag.exclusive.for_line',
    /** "for {{type}} types" */
    type: 'story.bag.exclusive.for_type',
} as const;

/** "for Eevee", "for the Bulbasaur line", "for Grass types", in the player's language. */
export function exclusiveMarkWords(
    mark: ExclusiveItemMark,
    t: (key: string, params?: Record<string, string>) => string,
): string {
    if (mark.kind === 'type') return t(EXCLUSIVE_MARK_KEYS.type, { type: t(TYPE_LABEL_KEYS[mark.type]) });
    return t(mark.line ? EXCLUSIVE_MARK_KEYS.line : EXCLUSIVE_MARK_KEYS.species, { species: mark.species });
}
