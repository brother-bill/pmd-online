import { describe, expect, it } from 'vitest';
import { DungeonGenerator, floorGenerationProps, floorHasHiddenStairs } from './dungeon-generator/dungeon-generator';
import { groundRegion } from './dungeon-generator/floor-reachability';
import { dmaTypeForTerrain } from './dungeon-renderer/dungeon-tile-selector';
import { canEnterTile, traversalFor } from './turn-system/terrain-traversal';
import { floorSeedFrom } from '../../../shared/lib/util/rng';
import { floorHasSealedStairs } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { simulateFloor } from '../../../../testing/treasure-sim/treasure-floor-sim';

/**
 * The sealed staircase stands on ground the team can WALK to (owner and
 * Discord report 2026-12-08: "the stairs are walled off by water and cannot
 * be reached, depending on the team").
 *
 * The real stairs were already guaranteed on foot from the spawn
 * (`generateReachableFloor`; a sweep of every registry dungeon, four floors
 * of six runs each, found no floor where they were not). The sealed
 * staircase (doc 30 §1.3.3) is laid after the generator, by
 * `sealedStairsSite`, which picked from ANY plain ground, so on about one
 * sealed floor in thirty-five it stood in a pocket that water, lava or a
 * chasm closes off: a staircase a Water type could swim to and a grounded
 * team could only look at.
 *
 * The floor is the one `src/testing/treasure-sim` builds, which is the
 * scene's own sequence (generator, items, the bonus Wonder Tile, the stall,
 * then the seal). Reachability is asked the way the live floor answers a
 * step: each tile's DmaType as the renderer records it, and `canEnterTile`
 * for a Normal type, who crosses nothing, in the dungeon kind's every
 * flavor (a grounded walker enters no water, lava or chasm).
 */

interface Built {
    seal: { x: number; y: number } | null;
    /** Can a grounded walker get from the spawn to (x, y) by the engine's rule? */
    walkable(x: number, y: number): boolean;
}

function buildFloor(floorSeed: number, dl: number): Built {
    const { sealSite } = simulateFloor(floorSeed, dl);
    // The same layout simulateFloor built: the generator is a pure function
    // of these arguments
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        hiddenStairs: floorHasHiddenStairs(floorSeed),
        floorProperties: floorGenerationProps(dl),
    });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const tiles = step.dungeon_data.list_tiles;
    const info = step.dungeon_generation_info;
    const walker = traversalFor(['Normal']);
    const engineStandable = (x: number, y: number) => {
        const tile = tiles[x]?.[y];
        if (!tile) return false;
        const type = dmaTypeForTerrain(tile.terrain_flags.terrain_type);
        return (['water', 'lava', 'chasm'] as const).every(kind => canEnterTile(type, walker, kind));
    };
    const region = groundRegion(tiles.length, engineStandable, [
        { x: info.player_spawn_x, y: info.player_spawn_y },
    ]);
    return { seal: sealSite, walkable: (x, y) => region.has(x, y) };
}

describe('the sealed staircase is on ground the team can walk to', () => {
    // Floors that put it in a closed-off pocket before the fix, found by
    // sweeping the treasure sim's floors (floor 2 of runs 0-119 at each DL).
    // Each one rolls a seal, so the player saw it there.
    it.each([
        { dl: 6, seed: 765054605 },
        { dl: 21, seed: 1000391005 },
        { dl: 40, seed: 316773201 },
    ])('DL $dl seed $seed: the seal is reachable on foot from the spawn', ({ dl, seed }) => {
        expect(floorHasSealedStairs(seed), 'the floor rolls a seal').toBe(true);
        const floor = buildFloor(seed, dl);
        expect(floor.seal, 'a tile for the seal').not.toBeNull();
        expect(floor.walkable(floor.seal!.x, floor.seal!.y), `seal at ${floor.seal!.x},${floor.seal!.y}`).toBe(true);
    });

    it('on every floor of a sweep across the layout tiers (the site is picked on every floor, rolled or not)', () => {
        // ~1.8% of these floors picked a pocket before the fix (15 of 840 in
        // the sweep that found the seeds above), so 210 floors hold several.
        const stranded: string[] = [];
        for (const dl of [3, 6, 12, 21, 40, 58, 80]) {
            for (let run = 0; run < 30; run++) {
                const seed = floorSeedFrom(dl * 1000 + run, 2);
                const floor = buildFloor(seed, dl);
                if (floor.seal && !floor.walkable(floor.seal.x, floor.seal.y)) {
                    stranded.push(`DL ${dl} seed ${seed}: ${floor.seal.x},${floor.seal.y}`);
                }
            }
        }
        expect(stranded).toEqual([]);
        // 210 floors, each built twice: a few seconds of CPU. The ceiling is
        // headroom for a loaded runner, not a budget.
    }, 60_000);
});
