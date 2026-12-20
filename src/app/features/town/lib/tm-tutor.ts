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
 * Every price is crafted, and a new player holds none of it: even tier 1
 * wants Nails, which are made from an Iron Ingot, which is an Anvil, Tongs
 * and a scroll recipe away. So when the purse cannot pay, the page says what
 * is missing and where each piece is made (`tmShortfall`), read off
 * `CRAFT_RECIPES` so the line cannot drift from the recipes (2026-12-19,
 * parent #6397).
 *
 * Pure apart from the dex's lazy learnset read: no Angular, no save.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import {
    CRAFT_RECIPES,
    type CraftIngredient,
    type CraftRecipeDef,
    type CraftStationId,
} from '../../../shared/config/craft-recipes.config';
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

/** How a material is made: the one `CRAFT_RECIPES` row whose output it is. */
export interface TmMaterialSource {
    itemId: string;
    station: CraftStationId;
    /** Owned, never spent (doc 53 §1.1). Empty when the recipe needs none. */
    tools: readonly string[];
    inputs: readonly CraftIngredient[];
    /** `scroll`: the recipe is learned from a recipe scroll first. */
    learn: CraftRecipeDef['learn'];
}

/** The recipe that makes `itemId` as an item, or undefined for a raw material. */
export function tmMaterialSource(itemId: string): TmMaterialSource | undefined {
    const recipe = CRAFT_RECIPES.find(row => row.output.kind === 'item' && row.output.id === itemId);
    if (!recipe) return undefined;
    return { itemId, station: recipe.station, tools: recipe.tools ?? [], inputs: recipe.inputs, learn: recipe.learn };
}

/**
 * What `counts` is short of across `costs` (the prices it cannot pay), and
 * how each is made: every material some cost asks for more of than is held,
 * in `TM_TUTOR_MATERIALS` order, then (depth first, each once) a crafted input of one of those that
 * none are held of. That is what takes Nails to the Iron Ingot they are made
 * from, and stops at a raw material (Wood, Iron Ore), which no recipe makes.
 * Empty when every cost can be paid.
 */
export function tmShortfall(
    costs: readonly (readonly CraftIngredient[])[],
    counts: ReadonlyMap<string, number>,
): TmMaterialSource[] {
    const short = new Set<string>();
    for (const cost of costs) {
        for (const input of cost) {
            if ((counts.get(input.itemId) ?? 0) < input.qty) short.add(input.itemId);
        }
    }
    const order = [...TM_TUTOR_MATERIALS, ...[...short].filter(id => !TM_TUTOR_MATERIALS.includes(id))];
    const sources: TmMaterialSource[] = [];
    const seen = new Set<string>();
    const visit = (itemId: string): void => {
        if (seen.has(itemId)) return;
        seen.add(itemId);
        const source = tmMaterialSource(itemId);
        if (!source) return;
        sources.push(source);
        for (const input of source.inputs) {
            if ((counts.get(input.itemId) ?? 0) === 0) visit(input.itemId);
        }
    };
    for (const itemId of order) {
        if (short.has(itemId)) visit(itemId);
    }
    return sources;
}
