import { POKE_MONEY_ITEM_ID, getItemDef, type ItemCategoryId } from '../../../../shared/config/item-registry';
import type { TileState } from '../dungeon-state';
import { isEnemy } from './entity-queries';
import type { DungeonEntity } from './entity-types';

/**
 * A wild Pokémon picks up a floor item (owner 2026-12-19, epic #85: "enemies
 * should be able to pickup items", the Explorers of Sky way). What is EoS's
 * and what is ours:
 *
 * - **EoS** (`TryNonLeaderItemPickUp`, pret/pmd-sky
 *   `src/overlay_29_0230F810.c`): a body that is not the leader and ends a
 *   step on a floor item takes it, into its one held slot when it is not on
 *   the team. Never a shopkeeper, never a rescue target, never a ware still
 *   in the shop and, for a wild, never a mission's item. A wild with full
 *   hands leaves it.
 * - **Ours**, narrower on purpose. Only one item (`count === 1`): a hand
 *   here holds one item and no count, so a stack (a handful of thorns)
 *   would come back as one on the KO. No Poké pile, because a hand holds an
 *   item and not money. Only the categories a Pokémon carries in EoS
 *   (`WILD_PICKUP_CATEGORIES`): a Key, a box, an Egg, furniture, materials
 *   and tools are the floor's or the team's business, and a Key carried off
 *   would shut its chamber for good if its carrier never fell.
 * - **Allies have their own rule**: what an ally steps on goes in the team
 *   bag, by an IQ skill the player can switch off per Pokémon (Item
 *   Gatherer, owner 2026-12-26; `TileInteractionHandler.allyTakesFloorItem`).
 * - **What happens to it**: it is held. A held item's passive effect works
 *   for its holder as it does for anyone (`heldBonuses`), and the item comes
 *   back down where the holder faints (`TurnEngine.dropCarriedItem`). A wild
 *   never USES what it holds (the owner chose option 1 without enemy item
 *   use).
 *
 * Pure, and it draws nothing: the floor's authority asks it as a step
 * lands (`TurnEngine.wildPickUp`).
 */

/** The item categories a wild Pokémon picks up off the floor. */
export const WILD_PICKUP_CATEGORIES: readonly ItemCategoryId[] = [
    'food',
    'berry',
    'seed',
    'orb',
    'drink',
    'held',
    'tm',
    'throwable',
];

/** May this body pick a floor item up at all? A wild with empty hands. */
export function wildMayPickUp(
    body: Pick<
        DungeonEntity,
        'isPlayer' | 'isAlly' | 'isBoss' | 'isPassive' | 'isDecoy' | 'isRemotePeer' | 'heldItem' | 'stats'
    >,
): boolean {
    return (
        isEnemy(body) &&
        !body.isBoss &&
        !body.isPassive &&
        !body.isDecoy &&
        !body.isRemotePeer &&
        !body.heldItem &&
        body.stats.hp > 0
    );
}

/** Would a wild take this floor item? One ordinary item, no ware, no mission's. */
export function wildTakesFloorItem(item: TileState['hasItem'] | undefined): boolean {
    if (!item || item.pickedUp || item.count !== 1) return false;
    if (item.shopPrice !== undefined || item.missionId !== undefined) return false;
    // On this player's floor alone: a party's wild would carry off, and drop
    // for everyone, an item that cannot change hands.
    if (item.own) return false;
    // Poké is a `throwable` row in the registry, so the category list alone
    // would let it through.
    if (item.itemKey === POKE_MONEY_ITEM_ID) return false;
    const def = getItemDef(item.itemKey);
    return !!def && WILD_PICKUP_CATEGORIES.includes(def.category);
}
