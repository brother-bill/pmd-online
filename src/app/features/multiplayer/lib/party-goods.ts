import { BALANCE } from '../../../shared/config/balance.config';
import { isTradeable } from '../../../shared/lib/items/item-trade';
import { getItemDef, POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';

/**
 * Whose goods a party's floor items are (doc 100 §4.8). A drop on the wire
 * is one of two things:
 *
 * - **a player's goods**: it left somebody's bag or a team member's hand (a
 *   swap, Place, a throw, a Trip trap). The floor follows the trade table
 *   (`isTradeable`, doc 54 §2): what a trade refuses cannot change hands
 *   here either, so no other floor lays it. What one does lay counts against
 *   the taker's daily limit (`PartyGoodsService`).
 * - **the floor's own** (`spawned`): what a beaten foe leaves (a box, a Poké
 *   pile, the item it carried). It belongs to nobody, so it is laid whatever
 *   it is and counts for nobody.
 *
 * The sender says which. A receiver believes `spawned` only within what a
 * floor could have made (`isFloorsOwnDrop`), and reads every other drop as a
 * player's goods.
 *
 * Pure, and read by the floor host, by the reducer on every client and by
 * the scene, so all three give one answer.
 */

/** What a floor item is, as the ledger carries it (`FloorItemInstance`). */
export interface FloorGoodsMark {
    itemKey: string;
    /** The peer whose goods it was. Absent on seeded loot and on the floor's own drops. */
    from?: string;
    spawned?: boolean;
    missionId?: string;
    shopPrice?: number;
}

/** What the reducer knows when it judges a drop. */
interface FloorDropCount {
    defeatedEnemies: readonly string[];
    spawnedDrops?: number;
}

/**
 * Whether a floor makes such an item by itself: Poké and the boxes a foe
 * leaves, and anything tradeable (the item a wild Pokémon was carrying).
 */
export function floorMakes(itemKey: string): boolean {
    return itemKey === POKE_MONEY_ITEM_ID || isTradeable(itemKey) || getItemDef(itemKey)?.category === 'box';
}

/**
 * Whether a drop marked `spawned` is believed. A foe leaves at most
 * `BALANCE.partyGoods.floorDropsPerFoe` things, so a floor has made no more
 * than that for each foe beaten on it. One foe is allowed ahead, because a
 * drop can be ordered just before the knockout it came from.
 */
export function isFloorsOwnDrop(state: FloorDropCount, drop: { itemKey: string; spawned?: boolean }): boolean {
    return drop.spawned === true &&
        floorMakes(drop.itemKey) &&
        (state.spawnedDrops ?? 0) < (state.defeatedEnemies.length + 1) * BALANCE.partyGoods.floorDropsPerFoe;
}

/**
 * Whether `left` copies can be what is left of a pile the floor made itself.
 * The ledger has no entry for seeded loot, so its size is only known from
 * what a floor lays: a few of a throwing item, one of anything else.
 */
export function floorLeaves(itemKey: string, left: number): boolean {
    return getItemDef(itemKey)?.category === 'throwable' && left < BALANCE.floorThrowablePile.max;
}

/**
 * Whose goods the rest of a pile is once `leftBy` took part of it (doc 104
 * §7): whoever the pile's were, never the taker's, or a teammate picking up
 * the floor's own loot would spend their daily limit on it. A leftover that
 * cannot have come from the pile on the tile counts as the taker's goods.
 */
export function leftoverMark(
    pile: (FloorGoodsMark & { count: number; by?: string }) | undefined,
    rest: { itemKey: string; count: number; leftBy: string },
): { from: string } | { spawned: true } {
    if (pile?.by !== rest.leftBy || pile.itemKey !== rest.itemKey) return { from: rest.leftBy };
    if (pile.from !== undefined) return { from: pile.from };
    const own = pile.spawned ? rest.count < pile.count : floorLeaves(rest.itemKey, rest.count);
    return own ? { spawned: true } : { from: rest.leftBy };
}

/** Whether this drop may reach another player's floor at all. */
export function mayCrossFloors(state: FloorDropCount, drop: { itemKey: string; spawned?: boolean }): boolean {
    return isFloorsOwnDrop(state, drop) || isTradeable(drop.itemKey);
}

/** Whether a ledger entry is a player's goods, rather than the floor's loot, a quest item or a ware. */
export function isPlayerGoods(item: FloorGoodsMark): boolean {
    return item.spawned !== true && item.missionId === undefined && item.shopPrice === undefined;
}

/** Whether an unclaimed ledger entry is laid on this player's floor. */
export function liesOnFloor(item: FloorGoodsMark): boolean {
    return !isPlayerGoods(item) || isTradeable(item.itemKey);
}
