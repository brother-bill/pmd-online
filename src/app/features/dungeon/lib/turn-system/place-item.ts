import { getItemDef } from '../../../../shared/config/item-registry';
import { staysOffFloor } from '../../../../shared/lib/items/stays-in-bag';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * What these rules read of a bag slot. Declared here, not imported as the
 * store's `InventoryItem`: the store's side imports this file through the
 * engine, so even a type import closed a cycle (check-import-cycles.mjs).
 */
interface BagSlot {
    itemKey: string;
    count: number;
    sticky?: boolean;
}

/**
 * Place (Discord 2026-12-17, owner 2026-12-19): a bag item goes down on the
 * leader's own tile, the EoS verb, so a co-op teammate can walk over and
 * take it instead of the item being thrown at a wall to hand it over.
 *
 * The rules live here, as one pure function, so the engine's place and the
 * queued-action drop check refuse on the same thing (the `heldTakeRefusal`
 * pattern). A refused place costs no turn: the engine re-prompts.
 *
 * - `missing`: no loose copy left in the bag (eaten, thrown, stolen since).
 * - `stuck`: only a sticky pile of it is left (doc 30 §1.4).
 * - `kept`: the Egg, a client's box or an item that gives a form, never put
 *   down (`staysOffFloor`).
 * - `stairs`: no floor item lies on a staircase (#5850, `tileRefusesFloorItem`).
 * - `occupied`: something already lies here; one item to a tile.
 */
export type PlaceRefusal = 'missing' | 'stuck' | 'kept' | 'stairs' | 'occupied';

export interface PlaceRequest {
    itemKey: string;
    /** The run bag, as `DungeonTurnStore.inventory()`. */
    inventory: readonly BagSlot[];
    /** The clients' boxes in it, as `DungeonTurnStore.clientBoxes()`. */
    clientBoxes?: readonly string[];
    /** The leader's tile, as `DungeonState.getTileStateAt` reads it. */
    tile: { hasItem?: { pickedUp: boolean }; hasStairs?: object } | undefined;
}

/** Why a place cannot happen, or null when it can. */
export function placeRefusal(req: PlaceRequest): PlaceRefusal | null {
    if (placeSlotIndex(req.inventory, req.itemKey) < 0) {
        return req.inventory.some(i => i.itemKey === req.itemKey && i.sticky) ? 'stuck' : 'missing';
    }
    if (staysOffFloor(req.itemKey, req.inventory, req.clientBoxes)) return 'kept';
    if (req.tile?.hasStairs) return 'stairs';
    if (req.tile?.hasItem && !req.tile.hasItem.pickedUp) return 'occupied';
    return null;
}

/**
 * The bag slot a place lays down, whole (a stack goes down as a stack, as
 * the full-bag swap trades one): the stack the player picked (`picked`,
 * #3095) while it is still a loose stack of the item, else the first loose
 * stack of it, or -1.
 */
export function placeSlotIndex(inventory: readonly BagSlot[], itemKey: string, picked?: number): number {
    const loose = (i: BagSlot | undefined): boolean => !!i && i.itemKey === itemKey && !i.sticky && i.count > 0;
    if (picked !== undefined && loose(inventory[picked])) return picked;
    return inventory.findIndex(loose);
}

/** The combat log's line for a refusal; the stuck and kept lines are Give's own. */
export function placeRefusalLogLine(refusal: PlaceRefusal, itemKey: string): LogLine {
    const item = getItemDef(itemKey)?.name ?? itemKey;
    switch (refusal) {
        case 'missing':
            return logLine('dungeon.log.item.place-missing', { item });
        case 'stuck':
            return logLine('dungeon.log.item.stuck-in-bag', { item });
        case 'kept':
            return logLine('dungeon.log.egg.kept', { item });
        case 'stairs':
            return logLine('dungeon.log.item.place-stairs', { item });
        case 'occupied':
            return logLine('dungeon.log.item.place-occupied', { item });
    }
}
