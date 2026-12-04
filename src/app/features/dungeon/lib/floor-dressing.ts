/**
 * The two things a regular floor build lays down after the generator and
 * `DungeonStateManager.processGenerationResult` have run, as functions of
 * the floor's tile state and seed: the Kecleon stall's wares and the sealed
 * staircase's tile (doc 30 §1.3, §1.3.3).
 *
 * They live here rather than inside `DungeonScene` so that the floor the
 * scene builds and the floor `src/testing/treasure-sim` builds are the same
 * code (`treasure-rates.spec.ts` measures how often a seal is placed and
 * what lies on the floor). The scene keeps every decision about WHETHER to
 * call them: no stall or seal on a boss floor, a dojo mat, a detour floor or
 * the tutorial, and no second seal on a resumed floor.
 *
 * Free of Phaser and of Angular.
 */
import type { Tile } from '../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../shared/types/grid';
import { dungeonShopPlacement, dungeonShopStock } from '../../../shared/config/shops/kecleon-shop.config';
import type { DungeonShopEntry } from '../../../shared/config/shops/kecleon-shop.config';
import { sealedStairsIndex } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import type { DungeonStateManager } from './dungeon-state';

/**
 * Stock the floor's Kecleon carpet: clear whatever the generator dropped on
 * it, then lay `dungeonShopStock`'s wares on the tiles `dungeonShopPlacement`
 * picks. Returns the wares that found a tile (none when the floor has no
 * stall). Pure in (tile state, floor seed, dungeon level), so every peer
 * lays the same shelf.
 */
export function layShopWares(
    state: DungeonStateManager,
    floorSeed: number,
    dungeonLevel: number,
): DungeonShopEntry[] {
    if (!state.hasKecleonShop()) return [];
    const stock = dungeonShopStock(floorSeed, dungeonLevel);
    state.clearShopFloorItems();
    const tiles = dungeonShopPlacement(state.getShopTiles(), floorSeed, stock.length);
    const laid = stock.slice(0, tiles.length);
    laid.forEach((entry, i) => {
        state.setShopItemAt(tiles[i].x, tiles[i].y, entry.itemKey, entry.count, entry.buyPrice);
    });
    return laid;
}

/**
 * Which tile this floor's sealed staircase goes on, or null when no tile can
 * take it.
 *
 * Placed on a walkable room tile rather than by the generator, which only
 * ever marks one exit. The candidates are plain ground that nothing else
 * owns: no stairs, item or trap, no shop carpet, and no Monster House (the
 * seal is a reward, not a trap). They are scanned x-then-y, so the list is
 * sorted by construction, and the floor seed's own hash picks one: the same
 * tile on every client however many gameplay rolls each has spent.
 */
export function sealedStairsSite(
    listTiles: Tile[][],
    state: DungeonStateManager,
    floorSeed: number,
): GridPosition | null {
    const candidates: GridPosition[] = [];
    for (let x = 0; x < listTiles.length; x++) {
        for (let y = 0; y < listTiles[x].length; y++) {
            if (listTiles[x][y].terrain_flags.terrain_type !== 1) continue;
            const tile = state.getTileStateAt(x, y);
            if (tile?.hasStairs || tile?.hasItem || tile?.hasTrap) continue;
            if (state.isShopTileAt(x, y)) continue;
            if (state.isMonsterHouseAt(x, y)) continue;
            candidates.push({ x, y });
        }
    }
    if (candidates.length === 0) return null;
    return candidates[sealedStairsIndex(floorSeed, candidates.length)];
}
