import { deepStrictEqual } from 'node:assert/strict';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { FloorLayout, HiddenStairsType, TerrainType, Tile } from '../../../../shared/lib/floor-generator';
import { DungeonGenerator } from '../dungeon-generator/dungeon-generator';
import { carveGroundPath, isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import type { GridPoint } from '../dungeon-generator/floor-reachability';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { floorSeedFrom, setGameplayRng } from '../../../../shared/lib/util/rng';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonPathfinder } from '../turn-system/dungeon-pathfinder';
import type { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from '../turn-system/entity-types';
import { TileInteractionHandler } from '../turn-system/tile-interaction-handler';
import { TUTORIAL_FLOOR } from '../../../story/config/tutorial.config';
import { allySpawnTiles, planTutorialFloor, tutorialFloorProperties } from './tutorial-floor';
import type { TutorialFloorPlan } from './tutorial-floor';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

const recipe = {
    items: ['apple', 'oran-berry', 'reviver-seed'],
    enemies: [{ species: 'Pidgey', level: 2 }, { species: 'Rattata', level: 3 }],
} as const;

function floor(seed: number) {
    // storeAllSteps: false, as the scene builds it.
    const generated = DungeonGenerator.generateReachableFloor({ seed, storeAllSteps: false, floorProperties: tutorialFloorProperties() });
    const step = generated.result.generationSteps.at(-1)!;
    const info = step.dungeon_generation_info;
    return {
        tiles: step.dungeon_data.list_tiles,
        spawn: { x: info.player_spawn_x, y: info.player_spawn_y },
        stairs: { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
    };
}

/**
 * Run seeds, each B1F seeded as the scene seeds it (`run.floorSeed(1)`).
 * Runs 1-50 hold the edges a sweep of runs 1-200 found: run 46 is the one
 * route the path search gives up on (the flood fallback), and 10 of them
 * (run 1 first) would put a placement on an ally's tile without the
 * reservation. Run 98 is the first whose spawn is the stairs. Generating a
 * floor is most of the cost, so the list stays this short (2026-10-18:
 * 200 runs timed out at 5s under the full suite).
 */
const TUTORIAL_RUNS = [...Array.from({ length: 50 }, (_, i) => i + 1), 98];
interface TutorialFloorRun { run: number; tiles: Tile[][]; spawn: GridPoint; stairs: GridPoint; plan: TutorialFloorPlan }
function tutorialFloorRuns(): TutorialFloorRun[] {
    return TUTORIAL_RUNS.map(run => {
        const seed = floorSeedFrom(run, 1);
        const { tiles, spawn, stairs } = floor(seed);
        return { run, tiles, spawn, stairs, plan: planTutorialFloor(tiles, spawn, stairs, seed, TUTORIAL_FLOOR) };
    });
}

/** Cardinal ground steps from `from` to every tile it can reach. */
function bfsSteps(tiles: Tile[][], from: GridPoint): Map<string, number> {
    const steps = new Map([[`${from.x},${from.y}`, 0]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const next = { x: at.x + dx, y: at.y + dy };
            const id = `${next.x},${next.y}`;
            if (steps.has(id) || tiles[next.x]?.[next.y]?.terrain_flags.terrain_type !== TerrainType.TERRAIN_NORMAL) continue;
            steps.set(id, steps.get(`${at.x},${at.y}`)! + 1);
            queue.push(next);
        }
    }
    return steps;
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
    const allies = allySpawnTiles(tiles, spawn);
    for (const pos of positions) {
        expect(pos).not.toEqual(spawn);
        expect(pos).not.toEqual(stairs);
        expect(allies).not.toContainEqual(pos);
        expect(tiles[pos.x][pos.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(isReachableOnFoot(tiles, spawn, pos)).toBe(true);
    }
    const ground = (pos: GridPoint) => tiles[pos.x]?.[pos.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
    const path = [spawn, ...DungeonPathfinder.findPath(spawn, stairs, ground, pos => !ground(pos))];
    // A route the search gave up on is the planner's flood route instead,
    // checked by its own case through BFS distance.
    if (path.length < 2 && (spawn.x !== stairs.x || spawn.y !== stairs.y)) return;
    const reserved = [spawn, stairs, ...allies];
    const freeOnPath = path.filter(pos => !reserved.some(r => r.x === pos.x && r.y === pos.y));
    if (freeOnPath.length >= recipe.items.length) {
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
            state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
            state.clearFloorItems();
            expect(state.getItemLocations()).toEqual([]);
            for (const { pos, itemId } of plan.items) state.setItemAt(pos.x, pos.y, itemId);
            expect(state.getItemLocations().map(item => item.itemKey)).toEqual(recipe.items);
            rng.mockClear();
        }
        expect(rng).not.toHaveBeenCalled();
        // 50 generated floors run close to the 5 s default when the whole suite shares the runner.
    }, 30_000);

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

    it('plans a floor whose route outruns the path search, along the flood route in order', () => {
        // Run seed 46's B1F: connected, but the A* search gives up on its
        // route, and before the flood fallback the plan threw and the
        // tutorial floor never went live.
        const seed = floorSeedFrom(46, 1);
        const { tiles, spawn, stairs } = floor(seed);
        const ground = (pos: GridPoint) => tiles[pos.x]?.[pos.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
        expect(DungeonPathfinder.findPath(spawn, stairs, ground, pos => !ground(pos))).toEqual([]);
        const plan = planTutorialFloor(tiles, spawn, stairs, seed, recipe);
        valid(plan, tiles, spawn, stairs);
        // On a shortest route, a tile's step count is its BFS distance.
        const steps = bfsSteps(tiles, spawn);
        const along = plan.items.map(item => steps.get(`${item.pos.x},${item.pos.y}`)!);
        expect(along[0]).toBeGreaterThan(0);
        expect(along[1]).toBeGreaterThan(along[0]);
        expect(along[2]).toBeGreaterThan(along[1]);
        expect(along[2]).toBeLessThan(steps.get(`${stairs.x},${stairs.y}`)!);
    });

    it('keeps items and encounters off the tiles the party spawns on', () => {
        // The ally ring is a 3x3 around the spawn; on this open rectangle the
        // route's first steps run straight through it.
        const tiles = groundRectangle(6, 3);
        const spawn = { x: 0, y: 1 };
        const stairs = { x: 5, y: 1 };
        expect(allySpawnTiles(tiles, spawn)).toEqual([{ x: 0, y: 2 }, { x: 1, y: 1 }]);
        const plan = planTutorialFloor(tiles, spawn, stairs, 42, recipe);
        valid(plan, tiles, spawn, stairs);
        expect(plan.items.map(item => item.pos)).toEqual([{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }]);
    });

    describe('across run seeds', () => {
        // Generated once for both sweeps, outside either case's clock.
        let runs: TutorialFloorRun[];
        beforeAll(() => { runs = tutorialFloorRuns(); });

        it(`puts every authored item on a reachable, free, walkable tile for ${TUTORIAL_RUNS.length} run seeds`, () => {
            for (const { run, tiles, spawn, stairs, plan } of runs) {
                const taken = new Set([spawn, stairs, ...allySpawnTiles(tiles, spawn), ...plan.enemies.map(e => e.pos)]
                    .map(pos => `${pos.x},${pos.y}`));
                for (const { pos, itemId } of plan.items) {
                    const at = `run ${run}: ${itemId} at ${pos.x},${pos.y}`;
                    expect(tiles[pos.x][pos.y].terrain_flags.terrain_type, at).toBe(TerrainType.TERRAIN_NORMAL);
                    expect(isReachableOnFoot(tiles, spawn, pos), at).toBe(true);
                    expect(taken.has(`${pos.x},${pos.y}`), at).toBe(false);
                    taken.add(`${pos.x},${pos.y}`);
                }
                // An encounter planned on an ally's tile was never spawned at all.
                for (const { pos, species } of plan.enemies) {
                    expect(allySpawnTiles(tiles, spawn), `run ${run}: ${species}`).not.toContainEqual(pos);
                }
            }
        });

        it(`picks up every authored item when the leader steps onto it, for ${TUTORIAL_RUNS.length} run seeds`, () => {
            const leader = { isPlayer: true, speciesName: 'Charmander', stats: { hp: 20 } } as DungeonEntity;
            const context = { addMessage: () => undefined } as unknown as TurnEngineContext;
            for (const { run, tiles, plan } of runs) {
                // The scene's order (applyTutorialFloor): generated state, no
                // generated loot, then the recipe.
                const state = new DungeonStateManager();
                state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
                state.clearFloorItems();
                for (const { pos, itemId } of plan.items) state.setItemAt(pos.x, pos.y, itemId);
                const bag: string[] = [];
                const store = { addToInventory: (itemKey: string) => bag.push(itemKey) > 0, setOnShopCarpet: () => undefined };
                const handler = new TileInteractionHandler(state, store as unknown as DungeonTurnStore);
                for (const { pos, itemId } of plan.items) {
                    expect(handler.checkTile(leader, pos, context), `run ${run}: ${itemId}`).toEqual({ type: 'item', itemKey: itemId });
                }
                expect(bag, `run ${run}`).toEqual([...TUTORIAL_FLOOR.items]);
                expect(state.getItemLocations(), `run ${run}`).toEqual([]);
            }
        });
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
