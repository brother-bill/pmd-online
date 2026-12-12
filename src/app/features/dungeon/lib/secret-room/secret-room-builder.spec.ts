import { TerrainType } from '../../../../shared/lib/floor-generator';
import { buildSecretRoom } from './secret-room-builder';
import { DungeonStateManager } from '../dungeon-state';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import { BALANCE } from '../../../../shared/config/balance.config';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * The secret room (doc 30 §1.3) — where a hidden staircase leads. One safe
 * treasure room with an exit back onto the expedition.
 */

describe('buildSecretRoom', () => {
    const room = () => buildSecretRoom(floorSeedFrom(0x5ec2e7, 1));

    it('is one walled room with the entry and the exit inside it', () => {
        const { tiles, spawn, stairs, width, height } = room();
        expect(width).toBe(BALANCE.secretRoomWidth);
        expect(height).toBe(BALANCE.secretRoomHeight);
        for (let x = 0; x < width; x++) {
            for (let y = 0; y < height; y++) {
                const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
                expect(tiles[x][y].terrain_flags.terrain_type).toBe(
                    border ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL,
                );
                if (border) expect(tiles[x][y].terrain_flags.f_impassable_wall).toBe(true);
            }
        }
        expect(tiles[spawn.x][spawn.y].terrain_flags.terrain_type).toBe(
            TerrainType.TERRAIN_NORMAL,
        );
        expect(tiles[stairs.x][stairs.y].spawn_or_visibility_flags.f_stairs).toBe(true);
    });

    it('the way out is walkable from the way in', () => {
        const { tiles, spawn, stairs } = room();
        expect(isReachableOnFoot(tiles, spawn, stairs)).toBe(true);
    });

    it('is stocked, and never on the entry or the exit tile', () => {
        const { tiles, spawn, stairs } = room();
        const items = tiles
            .flatMap((column, x) => column.map((tile, y) => ({ tile, x, y })))
            .filter(({ tile }) => tile.spawn_or_visibility_flags.f_item);
        expect(items).toHaveLength(BALANCE.secretRoomItems);
        for (const { x, y } of items) {
            expect([x, y]).not.toEqual([spawn.x, spawn.y]);
            expect([x, y]).not.toEqual([stairs.x, stairs.y]);
        }
    });

    it('holds nothing hostile: no traps, no Monster House, no enemies', () => {
        const { tiles } = room();
        for (const column of tiles) {
            for (const tile of column) {
                expect(tile.spawn_or_visibility_flags.f_trap).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_monster).toBe(false);
                expect(tile.terrain_flags.f_in_monster_house).toBe(false);
            }
        }
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        expect(state.hasMonsterHouse()).toBe(false);
        expect(state.getTrapLocations()).toHaveLength(0);
        // …and its one staircase is the ordinary kind: the exit, not another detour
        const stairs = state.getStairLocations();
        expect(stairs).toHaveLength(1);
        expect(stairs[0].hidden).toBe(false);
    });

    it('is deterministic per seed, and different across seeds (MP-safe)', () => {
        const fingerprint = (seed: number) =>
            buildSecretRoom(seed)
                .tiles.flat()
                .map(t => `${t.terrain_flags.terrain_type}${t.spawn_or_visibility_flags.f_item ? 'i' : ''}`)
                .join('');
        const a = floorSeedFrom(0xc0c0a, 2);
        const b = floorSeedFrom(0xc0c0a, 3);
        expect(fingerprint(a)).toBe(fingerprint(a));
        expect(fingerprint(a)).not.toBe(fingerprint(b));
    });
});
