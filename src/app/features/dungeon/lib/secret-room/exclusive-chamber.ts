import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import { chamberPlacements } from '../../../../shared/config/exclusive-items/exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import type { SecretRoom } from './secret-room-builder';

/**
 * The exclusive items that lie in a sealed chamber at a fixed floor (doc 88
 * §5.1, EX-3b): which ones a floor's chamber holds, and on which tiles.
 *
 * Where each item sits is `chamberPlacements()`'s answer, never a list here.
 *
 * Decided:
 *  - The floor always has a sealed staircase, whatever its seed rolls
 *    (`DungeonScene.placeSealedStairs`), and the chamber behind it always
 *    holds the item.
 *  - The item is extra: the chamber keeps its deposit box and its rolled
 *    items.
 *  - It is there on every visit, and each visit costs a Key.
 *  - It depends on the dungeon and the floor alone, never on
 *    `floorContentsSeed`, so every party member sees the same item. The
 *    tiles come from the room, which is the floor seed's.
 *  - Only a registry dungeon entered as itself has it (an expedition). A
 *    pit, raid, dojo, story, tutorial or seeded run gets neither the
 *    guaranteed seal nor the item; the scene asks, as `stockKecleonShop`
 *    does for its themed stalls.
 *  - Nothing here draws from the gameplay RNG, and the room is not changed,
 *    so no existing tile, item or trap moves and `GENERATOR_VERSION` stays.
 */

/**
 * The placed rows a chamber holds today: the 18 type Silks. The legend
 * items are EX-5's, and this is the one place that leaves them out.
 */
const CHAMBER_ROWS = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'type');

/**
 * The item ids in the chamber of this dungeon's floor (1-based), in table
 * order; empty on every other floor. A list, because EX-5 puts several on
 * one floor.
 */
export function exclusiveChamberItems(dungeonId: string, floor: number): string[] {
    return chamberPlacements(CHAMBER_ROWS)
        .filter(placement => placement.dungeonId === dungeonId && placement.floor === floor)
        .map(placement => exclusiveItemId(placement.item));
}

/**
 * `count` distinct tiles of a built chamber for those items: plain floor
 * that is not the entry, the exit, a rolled item's tile or the deposit
 * box's. The nearest to the box first, in scan order on a tie, so the
 * answer is the room's alone and costs no draw. Fewer than `count` only
 * when the room has no more free floor.
 */
export function exclusiveChamberTiles(room: SecretRoom, count: number): GridPosition[] {
    const { tiles, spawn, stairs, treasure } = room;
    const taken = [spawn, stairs, ...(treasure ? [treasure] : [])];
    const from = treasure ?? stairs;
    const distance = (at: GridPosition) => (at.x - from.x) ** 2 + (at.y - from.y) ** 2;
    const free: GridPosition[] = [];
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const tile = tiles[x][y];
            if (tile.terrain_flags.terrain_type !== TerrainType.TERRAIN_NORMAL) continue;
            if (tile.spawn_or_visibility_flags.f_item) continue;
            if (taken.some(at => at.x === x && at.y === y)) continue;
            free.push({ x, y });
        }
    }
    // A stable sort: equal distances keep the scan order.
    return free.sort((a, b) => distance(a) - distance(b)).slice(0, count);
}
