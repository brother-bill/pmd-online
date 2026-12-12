/**
 * Electivire's TM page (Discord, owner-approved 2026-12-10, epic #84): any
 * TM's move, taught at his counter without the disc, paid for in CRAFTED
 * materials (`BALANCE.tmSupply.tutorCost`). The move relearner and the
 * egg-move tutor are the same counter (doc 30 §1.5), and this is the same
 * question a third time: which moves can this Pokémon be given.
 *
 * The rules a TM follows hold here too, because a taught move is a TM
 * without a disc: the species must be able to learn it (`canLearnMove`, the
 * predicate the bag's picker greys a row with), and the price follows the
 * disc's tier (`tmTier`, stated per disc in `TM_LIST`), so a finisher costs
 * the dearest bundle here.
 *
 * Pure apart from the dex's lazy learnset read: no Angular, no save.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import type { CraftIngredient } from '../../../shared/config/craft-recipes.config';
import { getItemDef, tmItemId } from '../../../shared/config/item-registry';
import { allTms, tmTier } from '../../../shared/config/shops/tm-stall.config';
import { canLearnMove } from '../../dungeon/lib/progression';

/** Every move a TM teaches, in name order: the page's whole catalogue. */
export function tmMoves(): string[] {
    return allTms()
        .flatMap(item => (item.effect.kind === 'teach-move' ? [item.effect.move] : []))
        .sort((a, b) => a.localeCompare(b));
}

/** The TM moves `species` can learn, in name order. */
export async function tmTutorMoves(species: string): Promise<string[]> {
    const moves = tmMoves();
    const learnable = await Promise.all(moves.map(move => canLearnMove(species, move)));
    return moves.filter((_, i) => learnable[i]);
}

/** What teaching `move` costs: its TM's tier's bundle. Empty for a move no TM teaches. */
export function tmTutorCost(move: string): readonly CraftIngredient[] {
    const item = getItemDef(tmItemId(move));
    if (!item || item.category !== 'tm' || item.retired) return [];
    return BALANCE.tmSupply.tutorCost[tmTier(item)];
}

/** Every material any tutor price names, in the order the prices first name them. */
export const TM_TUTOR_MATERIALS: readonly string[] = [
    ...new Set(Object.values(BALANCE.tmSupply.tutorCost).flatMap(cost => cost.map(input => input.itemId))),
];

/** Can `counts` (usable copies by item id) pay for `cost`? */
export function canPayTutor(cost: readonly CraftIngredient[], counts: ReadonlyMap<string, number>): boolean {
    return cost.length > 0 && cost.every(input => (counts.get(input.itemId) ?? 0) >= input.qty);
}
