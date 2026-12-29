import { getItemDef, isFormeItem, POKE_MONEY_ITEM_ID, type ItemCategoryId } from '../../config/item-registry';

/**
 * What may be handed to a partied player (doc 54 §2). One table, one
 * predicate, read by the trade picker and by `parseTradeMessage` on receive.
 *
 * - `yes`: tradeable.
 * - `owner`: waiting on an owner ruling, so NOT tradeable until it gets one.
 *   No row holds it today: the owner answered every §10 question on
 *   2026-10-04. It stays in the type so the next undecided category has a
 *   word that is not a quiet "no".
 * - `never`: not tradeable, by decision.
 *
 * The type is a mapped `Record`, so a new `ItemCategoryId` does not compile
 * until somebody picks its row here (doc 54 §11.1). That is the point: a
 * category becomes tradeable on purpose, never by default.
 */
export type TradeRule = 'yes' | 'owner' | 'never';

export const TRADE_CATEGORY_RULES: Record<ItemCategoryId, TradeRule> = {
    food: 'yes',
    berry: 'yes',
    seed: 'yes',
    orb: 'yes',
    drink: 'yes',
    tm: 'yes',
    throwable: 'yes',
    // Owner, 2026-10-04 (doc 54 §10 Q1): team gear, freely given.
    held: 'yes',
    // Owner, 2026-10-04 (Q2): crafted-only included — "made, not bought".
    furniture: 'yes',
    // The owner's own words (doc 53 §13 Q1): "players can trade between each
    // other in a session".
    material: 'yes',
    // Owner, 2026-10-04 (Q1): never consumed, so one copy is permanent value.
    tool: 'never',
    // The Key and the Link Box.
    key: 'never',
    // The deposit box is a fixture, not goods.
    box: 'never',
    // Doc 91 §8: an Egg is one of a kind, held one at a time, and its record
    // (species, steps, arrival) stays in the save that walked it.
    egg: 'never',
    // Doc 88 §9 Q5: Explorers of Sky has no player market for them, so they
    // stay off this one.
    exclusive: 'never',
};

/**
 * Whether a bag copy of `itemId` may be offered in a trade. Unknown ids are
 * refused, and so is Poké: it is a currency pile filed under `throwable`,
 * and a P2P transfer of it is mintable (doc 54 §5, owner Q3). So is an old
 * piece of furniture (`ItemDef.replaced`): each is converted once, in the
 * save it is in. And so is an item that gives a Pokémon another forme (doc
 * 109): each comes from its own boss alone.
 *
 * Sticky copies are the picker's concern (it counts `qty - stickyQty`), not
 * this predicate's: stickiness belongs to a copy, not to an item.
 */
export function isTradeable(itemId: string): boolean {
    if (itemId === POKE_MONEY_ITEM_ID || isFormeItem(itemId)) return false;
    const def = getItemDef(itemId);
    return def !== undefined && !def.replaced && TRADE_CATEGORY_RULES[def.category] === 'yes';
}
