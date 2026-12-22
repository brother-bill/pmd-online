import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID } from '../../../shared/config/item-registry';
import { Tile, TerrainType } from '../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { randInt, seedGameplayRng } from '../../../shared/lib/util/rng';
import { DungeonStateManager } from './dungeon-state';

/** What Trawl gathers off a floor (doc 95 §4.1): the operation the Trawl Orb lacked here. */

/** An open 6×4 room, walled at y 0, with nothing on it. */
function emptyFloor(): { state: DungeonStateManager; tiles: Tile[][] } {
    const tiles = Array.from({ length: 6 }, () =>
        Array.from({ length: 4 }, (_, y) => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = y === 0 ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL;
            return tile;
        }),
    );
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return { state, tiles };
}

describe('takeLyingItems (doc 95 §4.1)', () => {
    it('takes every lying item, the Key and whole stacks included, in scan order', () => {
        const { state } = emptyFloor();
        state.setItemAt(4, 1, 'gravelerock', 5);
        state.setItemAt(1, 3, SEALED_KEY_ITEM_ID);
        state.setItemAt(1, 2, 'oran_berry');

        const taken = state.takeLyingItems();

        expect(taken).toEqual([
            { x: 1, y: 2, itemKey: 'oran_berry', count: 1 },
            { x: 1, y: 3, itemKey: SEALED_KEY_ITEM_ID, count: 1 },
            { x: 4, y: 1, itemKey: 'gravelerock', count: 5 },
        ]);
        expect(state.getItemLocations()).toEqual([]);
        expect(state.takeLyingItems()).toEqual([]);
    });

    it('leaves Kecleon\'s wares, Poké piles, buried items and what was already picked up', () => {
        const { state } = emptyFloor();
        state.setShopItemAt(1, 1, 'reviver_seed', 1, 800);
        state.setItemAt(2, 1, POKE_MONEY_ITEM_ID, 120);
        state.setItemAt(3, 1, 'apple_red');
        state.pickUpItem(3, 1);
        state.restoreBuriedItem(4, 0, { itemKey: 'oran_berry', count: 1 });

        expect(state.takeLyingItems()).toEqual([]);
        expect(state.getItemLocations().map(item => item.itemKey)).toEqual(['reviver_seed', POKE_MONEY_ITEM_ID]);
        expect(state.getTileStateAt(1, 1)?.hasItem?.shopPrice).toBe(800);
        expect(state.getBuriedItemAt(4, 0)).toEqual({ itemKey: 'oran_berry', count: 1 });
    });

    it('gathers nothing in a detour room, and the next floor is an ordinary one again', () => {
        const { state, tiles } = emptyFloor();
        state.markDetourRoom();
        state.setItemAt(2, 2, 'oran_berry');
        expect(state.takeLyingItems()).toEqual([]);
        expect(state.getItemLocations()).toHaveLength(1);

        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        state.setItemAt(2, 2, 'oran_berry');
        expect(state.takeLyingItems()).toHaveLength(1);
    });

    it('spends no gameplay draw', () => {
        const { state } = emptyFloor();
        state.setItemAt(2, 2, 'oran_berry');
        seedGameplayRng(95);
        const next = randInt(1_000_000_000);
        seedGameplayRng(95);
        state.takeLyingItems();
        expect(randInt(1_000_000_000)).toBe(next);
    });
});
