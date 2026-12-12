import { describe, expect, it } from 'vitest';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { EVOLUTION_STALL_DUNGEONS, evolutionStallBand } from '../../../shared/config/shops/evolution-stall.config';
import { dungeonShopStock } from '../../../shared/config/shops/kecleon-shop.config';
import { evolutionItemsInBand } from '../../../shared/lib/items/evolution-bands';
import type { Tile } from '../../../shared/lib/floor-generator';
import { DungeonStateManager } from './dungeon-state';
import { layShopWares } from './floor-dressing';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/**
 * `layShopWares` is the stall the scene and `src/testing/treasure-sim` both
 * lay. With a dungeon that has evolution stalls, a floor whose roll says so
 * lays evolution wares; with no dungeon (the default) it lays exactly the
 * ordinary shelf it always has.
 */

/** Open 7×7 floor with a 3×3 carpet in the middle: room for any shelf. */
function stallFloor(): DungeonStateManager {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 7; x++) {
        tiles.push([]);
        for (let y = 0; y < 7; y++) {
            tiles[x].push({
                terrain_flags: {
                    terrain_type: 1,
                    f_in_monster_house: false,
                    f_in_kecleon_shop: x >= 2 && x <= 4 && y >= 2 && y <= 4,
                },
                spawn_or_visibility_flags: { f_item: false, f_stairs: false, f_trap: false },
            } as unknown as Tile);
        }
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return state;
}

const DUNGEON = 'mystifying-forest';
const DL = 48;
const SEEDS = Array.from({ length: 400 }, (_, i) => i * 7919 + 13);
const stallSeed = SEEDS.find(seed => evolutionStallBand(DUNGEON, seed) !== null)!;
const ordinarySeed = SEEDS.find(seed => evolutionStallBand(DUNGEON, seed) === null)!;

/** What lies on the carpet, sorted, so two floors can be compared. */
function carpetWares(state: DungeonStateManager) {
    return state
        .getItemLocations()
        .filter(({ x, y }) => state.isShopTileAt(x, y))
        .map(({ x, y, itemKey, count }) => ({ x, y, itemKey, count, price: state.getTileStateAt(x, y)?.hasItem?.shopPrice }))
        .sort((a, b) => a.x - b.x || a.y - b.y);
}

describe('layShopWares — which stall a floor lays', () => {
    it('lays evolution wares of the dungeon band on a floor that rolls an evolution stall', () => {
        expect(EVOLUTION_STALL_DUNGEONS[DUNGEON]).toBe('common');
        const state = stallFloor();
        const laid = layShopWares(state, stallSeed, DL, DUNGEON);
        expect(laid.band).toBe('common');
        expect(laid.length).toBeGreaterThan(0);
        const pool = new Set(evolutionItemsInBand('common'));
        for (const ware of laid) expect(pool.has(ware.itemKey), ware.itemKey).toBe(true);
        expect(carpetWares(state).map(w => w.itemKey).sort()).toEqual(laid.map(w => w.itemKey).sort());
    });

    it("lays the ordinary shelf on that dungeon's other floors", () => {
        const laid = layShopWares(stallFloor(), ordinarySeed, DL, DUNGEON);
        expect(laid.band).toBeNull();
        expect([...laid]).toEqual(dungeonShopStock(ordinarySeed, DL));
        for (const ware of laid) expect(ITEM_REGISTRY[ware.itemKey].evolutionItem ?? false).toBe(false);
    });

    it("with no dungeon lays exactly today's shelf, on the same tiles, even where a stall dungeon would not", () => {
        for (const seed of [stallSeed, ordinarySeed]) {
            const omitted = stallFloor();
            const passedNull = stallFloor();
            const laid = layShopWares(omitted, seed, DL);
            expect(laid.band).toBeNull();
            expect([...laid]).toEqual(dungeonShopStock(seed, DL));
            expect([...layShopWares(passedNull, seed, DL, null)]).toEqual([...laid]);
            expect(carpetWares(passedNull)).toEqual(carpetWares(omitted));
        }
    });

    it('lays nothing, and no band, on a floor without a stall', () => {
        const state = new DungeonStateManager();
        const laid = layShopWares(state, stallSeed, DL, DUNGEON);
        expect([...laid]).toEqual([]);
        expect(laid.band).toBeNull();
    });
});
