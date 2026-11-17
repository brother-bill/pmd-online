import { TerrainType } from '../../../../shared/lib/floor-generator';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import { buildMemoryRoom } from './memory-room';

describe('buildMemoryRoom', () => {
    it('is deterministic for a seed', () => {
        expect(buildMemoryRoom(2943)).toEqual(buildMemoryRoom(2943));
    });

    it.each([0, 1, 2943, 0xffffffff])('keeps the child and approach reachable for seed %s', seed => {
        const room = buildMemoryRoom(seed);
        for (const pos of [room.childAt, room.approachAt, room.partnerAt]) {
            expect(room.tiles[pos.x][pos.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
            expect(isReachableOnFoot(room.tiles, room.spawn, pos)).toBe(true);
            expect(pos).not.toEqual(room.spawn);
            expect(pos).not.toEqual(room.stairs);
        }
        expect(room.childAt).toEqual({ x: room.spawn.x + 3, y: room.spawn.y });
        expect(room.approachAt).toEqual({ x: room.childAt.x - 1, y: room.childAt.y });
        // All four points of the staged child's circuit are interior ground.
        for (const dx of [0, 1]) {
            for (const dy of [0, 1]) {
                expect(room.tiles[room.childAt.x + dx][room.childAt.y + dy]
                    .terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
            }
        }
    });

    it.each([0, 2943])('puts the partner on its own tile, behind the leader, for seed %s', seed => {
        const room = buildMemoryRoom(seed);
        // Behind = west: the leader faces east, toward the child.
        expect(room.partnerAt).toEqual({ x: room.spawn.x - 1, y: room.spawn.y });
        expect(room.tiles[room.spawn.x][room.spawn.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(room.childAt.x).toBeGreaterThan(room.spawn.x);
    });

    it('has no items, usable stairs or hostile spawns', () => {
        for (const tile of buildMemoryRoom(2943).tiles.flat()) {
            expect(tile.spawn_or_visibility_flags.f_item).toBe(false);
            expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
            expect(tile.terrain_flags.f_stairs).toBe(false);
            expect(tile.spawn_or_visibility_flags.f_monster).toBe(false);
            expect(tile.spawn_or_visibility_flags.f_trap).toBe(false);
            expect(tile.terrain_flags.f_in_monster_house).toBe(false);
        }
    });
});
