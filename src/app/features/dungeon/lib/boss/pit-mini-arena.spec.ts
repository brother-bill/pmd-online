import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import { DungeonStateManager } from '../dungeon-state';
import { buildPitMiniArena, type PitMiniArena } from './pit-mini-arena';

/** The Pit mini boss's own floor (doc 103 §2.1). */
describe('buildPitMiniArena', () => {
    const SEEDS = Array.from({ length: 80 }, (_, i) => floorSeedFrom(i + 1, 10));
    const terrain = ({ tiles }: PitMiniArena, x: number, y: number) => tiles[x][y].terrain_flags.terrain_type;
    const tilesOf = (arena: PitMiniArena, kind: TerrainType): GridPosition[] =>
        arena.tiles.flatMap((column, x) => column.flatMap((_, y) => (terrain(arena, x, y) === kind ? [{ x, y }] : [])));
    const each = (check: (arena: PitMiniArena, pools: boolean) => void) => {
        for (const seed of SEEDS) for (const pools of [true, false]) check(buildPitMiniArena(seed, { pools }), pools);
    };

    it('has the party in on the south, the boss on the north and the stairs right behind it', () => {
        each(arena => {
            const { spawn, boss, stairs } = arena;
            expect([boss.x, stairs.x]).toEqual([spawn.x, spawn.x]);
            expect(boss.y - stairs.y).toBe(2);
            expect(spawn.y).toBeGreaterThanOrEqual(boss.y + 3);
            // Straight up the middle, and wide enough to fight in
            for (let y = stairs.y; y <= spawn.y; y++) {
                for (let x = spawn.x - 3; x <= spawn.x + 3; x++) expect(terrain(arena, x, y)).toBe(TerrainType.TERRAIN_NORMAL);
            }
        });
    });

    it('has all of the room in the camera\'s frame, no taller than a wide screen shows', () => {
        const side = DungeonConfig.TILE.TILE_SIZE;
        each(({ frame, spawn, stairs }) => {
            expect(frame.y).toBeLessThan(stairs.y * side);
            expect(frame.y + frame.height).toBeGreaterThan((spawn.y + 2) * side);
            expect(frame.height).toBeLessThanOrEqual(1080 / BALANCE.dungeonZoom.base);
        });
    });

    it('is one walled room, the same on both sides, with no ground cut off', () => {
        each(arena => {
            const { spawn, width, height } = arena;
            for (let x = 0; x < width; x++) {
                for (let y = 0; y < height; y++) {
                    expect(terrain(arena, x, y)).toBe(terrain(arena, width - 1 - x, y));
                    if (x === 0 || y === 0 || y === height - 1) expect(terrain(arena, x, y)).toBe(TerrainType.TERRAIN_WALL);
                }
            }
            for (const at of tilesOf(arena, TerrainType.TERRAIN_NORMAL)) expect(isReachableOnFoot(arena.tiles, spawn, at)).toBe(true);
        });
    });

    it('has the dungeon\'s water, lava or chasm beside the fight only where its floors have any', () => {
        each((arena, pools) => expect(tilesOf(arena, TerrainType.TERRAIN_SECONDARY).length > 0).toBe(pools));
    });

    it('holds no item, trap or Monster House, and one staircase', () => {
        each(arena => {
            const state = new DungeonStateManager();
            state.processGenerationResult(arena.tiles, NEUTRAL_LOOT_KEY);
            expect([state.getItemLocations(), state.getTrapLocations(), state.hasMonsterHouse()]).toEqual([[], [], false]);
            expect(state.getStairLocations().map(({ x, y, hidden }) => ({ x, y, hidden }))).toEqual([{ ...arena.stairs, hidden: false }]);
        });
    });

    it('has room for a full party by the entrance', () => {
        each(arena => {
            const near = tilesOf(arena, TerrainType.TERRAIN_NORMAL).filter(at => Math.abs(at.y - arena.spawn.y) <= 1 && Math.abs(at.x - arena.spawn.x) <= 2);
            expect(near.length).toBeGreaterThanOrEqual(BALANCE.partyMaxPlayers);
        });
    });

    it('is the same floor for every client of the run, and not always the same shape', () => {
        const shape = (seed: number) => JSON.stringify(buildPitMiniArena(seed, { pools: true }).tiles);
        expect(shape(SEEDS[0])).toBe(shape(SEEDS[0]));
        expect(new Set(SEEDS.map(shape)).size).toBeGreaterThan(20);
    });
});
