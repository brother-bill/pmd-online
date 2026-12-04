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
import { dungeonShopPlacement } from '../../../shared/config/shops/kecleon-shop.config';
import type { DungeonShopEntry } from '../../../shared/config/shops/kecleon-shop.config';
import { floorStallStock } from '../../../shared/config/shops/evolution-stall.config';
import type { StallBand } from '../../../shared/config/shops/evolution-stall.config';
import { sealedStairsIndex } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import type { DungeonStateManager } from './dungeon-state';

/**
 * The wares a stall laid, and which kind of stall it was: `band` is the
 * evolution band it sells (`evolution-stall.config.ts`), null for an
 * ordinary stall or a floor with none. An array still, so a caller that
 * only wants the wares reads it as one.
 */
export type LaidShopWares = DungeonShopEntry[] & { readonly band: StallBand | null };

/**
 * Stock the floor's Kecleon carpet: clear whatever the generator dropped on
 * it, then lay `floorStallStock`'s wares on the tiles `dungeonShopPlacement`
 * picks. Returns the wares that found a tile (none when the floor has no
 * stall), with the stall's band. Pure in (tile state, floor seed, dungeon
 * level, dungeon), so every peer lays the same shelf.
 *
 * @param dungeonId - the registry dungeon of an ordinary expedition, whose
 *   stall may be an evolution stall; null (the default) for every other run
 *   (a pit, a raid, the dojo, a story run, a debug floor), which always lays
 *   the ordinary shelf
 */
export function layShopWares(
    state: DungeonStateManager,
    floorSeed: number,
    dungeonLevel: number,
    dungeonId: string | null = null,
): LaidShopWares {
    if (!state.hasKecleonShop()) return Object.assign([], { band: null });
    const { band, stock } = floorStallStock(floorSeed, dungeonLevel, dungeonId);
    state.clearShopFloorItems();
    const tiles = dungeonShopPlacement(state.getShopTiles(), floorSeed, stock.length);
    const laid = stock.slice(0, tiles.length);
    laid.forEach((entry, i) => {
        state.setShopItemAt(tiles[i].x, tiles[i].y, entry.itemKey, entry.count, entry.buyPrice);
    });
    return Object.assign(laid, { band });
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
