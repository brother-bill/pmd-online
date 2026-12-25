import { isThrowOnlyItem, type ItemDef } from '../../../../shared/config/item-registry';
import { bagFace } from '../../../../shared/lib/items/item-target';

/** A row of an item's action list, the bag's and a quick slot's. */
export type ItemAction = 'Use' | 'Give' | 'Throw' | 'Place' | 'Sell' | 'Quick' | 'Wiki';

/**
 * The dungeon bag's action list for one item (`DungeonGroundMenuComponent`'s
 * item submenu). Throw-only ammunition has no Use. Place (Discord
 * 2026-12-17) puts it down on your own tile for a teammate to pick up, after
 * Throw so Use and Throw keep their rows. Sell is there only at a Kecleon
 * counter, and Quick follows them (#6105): any item may go in a quick slot,
 * ammunition included. A TM ends on Wiki, which reads about its move (doc 101
 * §8, ticket 13); it goes by the bag face, as the rest of a TM's row does.
 *
 * Pure, so `lookalike-bag-face.spec.ts` can hold every lookalike's list to
 * its counterpart's (doc 06 §3.12).
 */
export function bagItemActions(item: ItemDef | undefined, canSell: boolean): ItemAction[] {
    const actions: ItemAction[] =
        item && isThrowOnlyItem(item) ? ['Give', 'Throw'] : ['Use', 'Give', 'Throw'];
    actions.push('Place');
    if (canSell) actions.push('Sell');
    actions.push('Quick');
    if (item && bagFace(item).effect.kind === 'teach-move') actions.push('Wiki');
    return actions;
}

/** The action a quick slot's list opens on: Use, or Throw for ammunition, which has none. */
export function defaultBagAction(item: ItemDef | undefined): ItemAction {
    return item && isThrowOnlyItem(item) ? 'Throw' : 'Use';
}
