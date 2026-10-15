import { deepStrictEqual } from 'node:assert/strict';
import { describe, expect, it, vi } from 'vitest';
import { FloorLayout, HiddenStairsType, TerrainType, Tile } from '../../dungeon-mystery';
import { DungeonGenerator } from '../dungeon-generator/dungeon-generator';
import { carveGroundPath, isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import type { GridPoint } from '../dungeon-generator/floor-reachability';
import { chebyshev } from '../grid-util';
import { setGameplayRng } from '../rng';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonPathfinder } from '../turn-system/dungeon-pathfinder';
import { planTutorialFloor, tutorialFloorProperties } from './tutorial-floor';
import type { TutorialFloorPlan } from './tutorial-floor';

const recipe = {
    items: ['apple', 'oran-berry', 'reviver-seed'],
    enemies: [{ species: 'Pidgey', level: 2 }, { species: 'Rattata', level: 3 }],
} as const;

function floor(seed: number) {
    const generated = DungeonGenerator.generateReachableFloor({ seed, floorProperties: tutorialFloorProperties() });
    const step = generated.result.generationSteps.at(-1)!;
    const info = step.dungeon_generation_info;
    return {
        tiles: step.dungeon_data.list_tiles,
        spawn: { x: info.player_spawn_x, y: info.player_spawn_y },
        stairs: { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
    };
}

function groundRectangle(width: number, height: number): Tile[][] {
    return Array.from({ length: width }, () => Array.from({ length: height }, () => {
        const tile = new Tile();
        tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        tile.room_index = 0;
        return tile;
    }));
}

function valid(plan: TutorialFloorPlan, tiles: Tile[][], spawn: GridPoint, stairs: GridPoint) {
    expect(plan.items.map(item => item.itemId)).toEqual(recipe.items);
    expect(plan.enemies.map(({ species, level }) => ({ species, level }))).toEqual(recipe.enemies);
    const positions = [...plan.items, ...plan.enemies].map(placement => placement.pos);
    expect(new Set(positions.map(pos => `${pos.x},${pos.y}`)).size).toBe(5);
    for (const pos of positions) {
        expect(pos).not.toEqual(spawn);
        expect(pos).not.toEqual(stairs);
        expect(tiles[pos.x][pos.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(isReachableOnFoot(tiles, spawn, pos)).toBe(true);
    }
    const ground = (pos: GridPoint) => tiles[pos.x]?.[pos.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
    const path = [spawn, ...DungeonPathfinder.findPath(spawn, stairs, ground, pos => !ground(pos))];
    if (path.length >= recipe.items.length + 2) {
        const indices = plan.items.map(item => path.findIndex(pos => pos.x === item.pos.x && pos.y === item.pos.y));
        expect(indices[0]).toBeGreaterThan(0);
        expect(indices[1]).toBeGreaterThan(indices[0]);
        expect(indices[2]).toBeGreaterThan(indices[1]);
    }
    expect(path).not.toContainEqual(plan.enemies[0].pos);
    expect(path.some(pos => chebyshev(pos, plan.enemies[0].pos) <= 2)).toBe(true);
}

describe('tutorial floor post-pass', () => {
    it('reproduces a complete, reachable plan for 50 seeds without changing terrain or gameplay rolls', () => {
        const rng = vi.fn(() => 0.5);
        setGameplayRng(rng);
        for (let seed = 0; seed < 50; seed++) {
            const { tiles, spawn, stairs } = floor(seed);
            const before = structuredClone(tiles);
            const plan = (() => {
                try { return planTutorialFloor(tiles, spawn, stairs, seed, recipe); }
                catch (error) { throw new Error(`seed ${seed}: ${String(error)}`); }
            })();
            expect(planTutorialFloor(tiles, spawn, stairs, seed, recipe), `seed ${seed}`).toEqual(plan);
            valid(plan, tiles, spawn, stairs);
            // Compare every nested tile field without Vitest's expensive recursive matcher.
            // Strict equality also catches added undefined fields and sparse-array changes.
            deepStrictEqual(tiles, before, `seed ${seed}: tutorial planning mutated the generated floor`);
            // PIGO flags one item even at density zero; clear it before authoring loot.
            const state = new DungeonStateManager();
            expect(rng).not.toHaveBeenCalled();
            state.processGenerationResult(tiles);
            state.clearFloorItems();
            expect(state.getItemLocations()).toEqual([]);
            for (const { pos, itemId } of plan.items) state.setItemAt(pos.x, pos.y, itemId);
            expect(state.getItemLocations().map(item => item.itemKey)).toEqual(recipe.items);
            rng.mockClear();
        }
        expect(rng).not.toHaveBeenCalled();
    });

    it('orders the three items at 25%, 60% and 80%, with encounters beside the route and in the stairs room', () => {
        const tiles = groundRectangle(25, 7);
        const spawn = { x: 0, y: 3 };
        const stairs = { x: 24, y: 3 };
        const plan = planTutorialFloor(tiles, spawn, stairs, 42, recipe);
        valid(plan, tiles, spawn, stairs);
        expect(plan.items.map(item => item.pos)).toEqual([{ x: 6, y: 3 }, { x: 14, y: 3 }, { x: 19, y: 3 }]);
        expect(chebyshev(plan.enemies[0].pos, { x: 11, y: 3 })).toBe(1);
        expect(chebyshev(plan.enemies[1].pos, stairs)).toBe(1);
        expect(tiles[plan.enemies[1].pos.x][plan.enemies[1].pos.y].room_index).toBe(0);
    });

    it('bounds terrain reads when considering the reachable placement cells', () => {
        const tiles = groundRectangle(25, 7);
        let terrainReads = 0;
        for (const column of tiles) for (const tile of column) {
            Object.defineProperty(tile.terrain_flags, 'terrain_type', {
                get: () => { terrainReads++; return TerrainType.TERRAIN_NORMAL; },
            });
        }
        const plan = planTutorialFloor(tiles, { x: 0, y: 3 }, { x: 24, y: 3 }, 42, recipe);
        // Count work, not elapsed time: repeated whole-floor searches exceed
        // this linear budget even on a fast or otherwise idle test runner.
        expect(terrainReads).toBeLessThanOrEqual(25 * 7 * 20);
        valid(plan, tiles, { x: 0, y: 3 }, { x: 24, y: 3 });
    });

    it('excludes an isolated ground pocket behind water from encounter candidates', () => {
        const tiles = groundRectangle(9, 3);
        for (let x = 1; x < 9; x++) for (let y = 1; y < 3; y++) {
            tiles[x][y].terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
        }
        tiles[4][1].terrain_flags.terrain_type = TerrainType.TERRAIN_SECONDARY;
        tiles[4][2].terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        const spawn = { x: 0, y: 0 };
        const stairs = { x: 8, y: 0 };
        const plan = planTutorialFloor(tiles, spawn, stairs, 42, recipe);
        // The isolated pocket is closer to the first encounter's target
        // than the reachable side pocket, so a ground-only filter is wrong.
        expect(plan.enemies[0].pos.x).toBe(0);
        valid(plan, tiles, spawn, stairs);
    });

    it('plans a repaired seeded floor after carveGroundPath connects split rooms', () => {
        const { tiles, spawn, stairs } = floor(17);
        // Force the otherwise unreachable repair branch on a real seeded layout.
        for (const column of tiles) for (const tile of column) tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
        for (const centre of [spawn, stairs]) {
            for (let x = centre.x - 2; x <= centre.x + 2; x++) {
                for (let y = centre.y - 2; y <= centre.y + 2; y++) {
                    if (tiles[x]?.[y]) tiles[x][y].terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                }
            }
        }
        expect(isReachableOnFoot(tiles, spawn, stairs)).toBe(false);
        carveGroundPath(tiles, spawn, stairs);
        const plan = planTutorialFloor(tiles, spawn, stairs, 17, recipe);
        valid(plan, tiles, spawn, stairs);
        expect(planTutorialFloor(tiles, spawn, stairs, 17, recipe)).toEqual(plan);
    });

    it('plans nearby reachable encounters when a generated seed puts spawn on the stairs', () => {
        const { tiles, spawn, stairs } = floor(106);
        expect(spawn).toEqual(stairs);
        const plan = planTutorialFloor(tiles, spawn, stairs, 106, recipe);
        valid(plan, tiles, spawn, stairs);
        expect(planTutorialFloor(tiles, spawn, stairs, 106, recipe)).toEqual(plan);
    });

    it('clears all floor loot, including picked-up items, while retaining other features and tracking removals', () => {
        const state = new DungeonStateManager();
        state.setItemAt(1, 1, 'apple');
        state.setItemAt(2, 2, 'oran-berry');
        state.pickUpItem(2, 2);
        state.setStairsAt(1, 1);
        state.setTrapAt(2, 2, 'pitfall');
        state.clearChanges();
        state.clearFloorItems();
        expect(state.getItemLocations()).toEqual([]);
        expect(state.getLootedTiles()).toEqual([]);
        expect(state.getTileStateAt(1, 1)?.hasStairs).toBeDefined();
        expect(state.getTileStateAt(2, 2)?.hasTrap?.trapType).toBe('pitfall');
        expect(state.getChanges().map(change => change.location)).toEqual(['1,1', '2,2']);
        expect(state.getChanges().every(change => !change.state.hasItem)).toBe(true);
    });

    it('disables incidental spawns, secondary terrain and hidden stairs without changing generator defaults', () => {
        expect(tutorialFloorProperties()).toMatchObject({
            layout: FloorLayout.LAYOUT_SMALL,
            item_density: 0, buried_item_density: 0, enemy_density: 0, trap_density: 0,
            kecleon_shop_chance: 0, monster_house_chance: 0,
            secondary_terrain_density: 0,
            room_flags: { f_secondary_terrain_generation: false },
            hidden_stairs_type: HiddenStairsType.HIDDEN_STAIRS_NONE,
            hidden_stairs_spawn_chance: 0,
        });
    });
});
