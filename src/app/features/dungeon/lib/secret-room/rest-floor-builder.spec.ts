import { TerrainType } from '../../../../shared/lib/floor-generator';
import { buildRestFloor } from './rest-floor-builder';
import { DungeonStateManager } from '../dungeon-state';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import { BALANCE } from '../../../../shared/config/balance.config';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/** The Pit's rest floor (doc 97 §2.1): one small safe room with nothing in it. */
describe('buildRestFloor', () => {
    const room = (runSeed = 0x9e57) => buildRestFloor(floorSeedFrom(runSeed, 22));

    it('is one walled room, in from the west and down on the east', () => {
        const { tiles, spawn, stairs, width, height } = room();
        expect([width, height]).toEqual([BALANCE.pitRest.roomWidth, BALANCE.pitRest.roomHeight]);
        for (let x = 0; x < width; x++) {
            for (let y = 0; y < height; y++) {
                const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
                expect(tiles[x][y].terrain_flags.terrain_type).toBe(
                    border ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL,
                );
            }
        }
        expect(spawn.x).toBe(1);
        expect(stairs).toEqual({ x: width - 2, y: spawn.y });
        expect(isReachableOnFoot(tiles, spawn, stairs)).toBe(true);
    });

    it('holds no item, trap or Monster House, and one ordinary staircase', () => {
        const { tiles, treasure } = room();
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        expect(state.getItemLocations()).toEqual([]);
        expect(state.getTrapLocations()).toEqual([]);
        expect(state.hasMonsterHouse()).toBe(false);
        expect(state.getStairLocations()).toHaveLength(1);
        expect(state.getStairLocations()[0].hidden).toBe(false);
        expect(treasure).toBeNull();
    });

    it('stands the keeper on open floor, two tiles off the walk to the stairs', () => {
        const { tiles, spawn, stairs, keeper } = room();
        expect(tiles[keeper.x][keeper.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(keeper.x).toBeGreaterThan(spawn.x);
        expect(keeper.x).toBeLessThan(stairs.x);
        expect(spawn.y - keeper.y).toBe(2);
    });

    it('stands Kangaskhan in it on a restock floor only, where no step beside one keeper is beside the other (doc 104 §6)', () => {
        const plain = room();
        expect(plain.restocker).toBeNull();
        const { restocker, ...rest } = buildRestFloor(floorSeedFrom(0x9e57, 22), true);
        expect({ ...rest, restocker: null }).toEqual(plain);
        expect(restocker).toMatchObject({ kind: 'restock', species: 'Kangaskhan', y: rest.keeper.y });
        expect(rest.tiles[restocker!.x][restocker!.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(restocker!.x - rest.keeper.x).toBeGreaterThan(2);
        // Off the walk, the stairs included
        expect(Math.max(Math.abs(restocker!.x - rest.stairs.x), rest.stairs.y - restocker!.y)).toBe(2);
    });

    it('is the same room for every client of the run', () => {
        expect(room(7)).toEqual(room(7));
    });
});
