import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../dungeon-mystery';
import type { Tile } from '../../dungeon-mystery';
import { DungeonGenerator, floorGenerationProps, floorHasHiddenStairs } from './dungeon-generator';
import { isReachableOnFoot } from './floor-reachability';
import { floorSeedFrom } from '../rng';
import {
    E2E_FLOOR_DL,
    KECLEON_SHOP_CLEAR_RADIUS,
    KECLEON_SHOP_RUN_SEED,
    SECONDARY_TERRAIN_RUN_SEED,
    TURN_PACING_LEG,
    TURN_PACING_RUN_SEED,
} from '../../../../../testing/e2e-floor-seeds';

/**
 * The floors the dungeon e2e specs are pinned to (`src/testing/
 * e2e-floor-seeds.ts`), rebuilt here with the SCENE's own arguments.
 *
 * A pinned seed is a fixture, and a fixture nothing asserts is a fixture that
 * rots: retune `secondary_structures_budget`, the room tables or
 * `floorGenerationProps` and the probe that needs water — or the probe that
 * needs room to walk — goes red five minutes into a browser run, looking
 * exactly like the flakiness the pin was introduced to remove. This is the
 * two-second version of that failure, and it says what to do about it.
 *
 * The arguments below are `dungeon.scene.ts`'s (`buildDungeon`), not a
 * convenient subset: same floor-seed derivation, same hidden-stairs roll,
 * same per-DL floor properties. Anything less and this guard could stay green
 * while the floor the browser builds has changed.
 */

function floorOne(runSeed: number) {
    const floorSeed = floorSeedFrom(runSeed, 1);
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        hiddenStairs: floorHasHiddenStairs(floorSeed),
        floorProperties: floorGenerationProps(E2E_FLOOR_DL),
    });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const info = step.dungeon_generation_info;
    return {
        tiles: step.dungeon_data.list_tiles,
        spawn: { x: info.player_spawn_x, y: info.player_spawn_y },
        stairs: { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
    };
}

/** Plain floor the leader can stand on, and not the way out. */
function walkableGround(tiles: Tile[][], x: number, y: number): boolean {
    const tile = tiles[x]?.[y];
    return (
        tile?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL &&
        !tile.spawn_or_visibility_flags.f_stairs
    );
}

describe('the floors the dungeon e2e specs pin', () => {
    it('secondary-terrain: still holds water a Water type can walk to', () => {
        const { tiles, spawn } = floorOne(SECONDARY_TERRAIN_RUN_SEED);

        // Water the leader can reach: a secondary tile with a ground tile
        // beside it the spawn connects to. That last cardinal step, from the
        // shore onto the tile, is the move the e2e is there to make.
        const wadeable: { x: number; y: number }[] = [];
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[x].length; y++) {
                if (tiles[x][y].terrain_flags.terrain_type !== TerrainType.TERRAIN_SECONDARY) {
                    continue;
                }
                const shore = [
                    { x: x + 1, y },
                    { x: x - 1, y },
                    { x, y: y + 1 },
                    { x, y: y - 1 },
                ].filter(p => isReachableOnFoot(tiles, spawn, p));
                if (shore.length > 0) wadeable.push({ x, y });
            }
        }
        expect(
            wadeable.length,
            `run seed ${SECONDARY_TERRAIN_RUN_SEED} no longer floods floor 1 of a DL-` +
                `${E2E_FLOOR_DL} dungeon. Scan run seeds for one whose floor 1 carries ` +
                'reachable TERRAIN_SECONDARY and update src/testing/e2e-floor-seeds.ts — ' +
                'do NOT hand the e2e more floors to hunt through.',
        ).toBeGreaterThan(0);
    });

    it('turn-pacing: still gives the walk room to produce rounds', () => {
        const { tiles, spawn, stairs } = floorOne(TURN_PACING_RUN_SEED);

        // The probe paces east then west, `TURN_PACING_LEG` presses each way.
        // Every tile of both legs has to be ground: a press into a wall spends
        // no turn, and a press onto the STAIRS ends the floor — which is the
        // failure seed 20260802 produced the moment the pin started working.
        for (let step = 1; step <= TURN_PACING_LEG; step++) {
            expect(
                walkableGround(tiles, spawn.x + step, spawn.y),
                `run seed ${TURN_PACING_RUN_SEED}: ${step} east of the spawn is not clear floor`,
            ).toBe(true);
            expect(
                walkableGround(tiles, spawn.x - step, spawn.y),
                `run seed ${TURN_PACING_RUN_SEED}: ${step} west of the spawn is not clear floor`,
            ).toBe(true);
        }
        // …and the stairs are nowhere near the pacing lane, so a walk that
        // overshoots its leg still measures the floor it started on.
        expect(
            Math.max(Math.abs(stairs.x - spawn.x), Math.abs(stairs.y - spawn.y)),
            `run seed ${TURN_PACING_RUN_SEED}: the stairs are on top of the pacing lane. ` +
                'Scan run seeds for a floor with clear ground both ways and update ' +
                'src/testing/e2e-floor-seeds.ts.',
        ).toBeGreaterThan(TURN_PACING_LEG + 4);
    });

    it('kecleon-shop: still leaves open ground on every side of the stall', () => {
        const { tiles, spawn } = floorOne(KECLEON_SHOP_RUN_SEED);

        // The carpet is the ring around the spawn; the ring beyond it is
        // where the leader steps off. A wall in either one is the floor that
        // left the spec hemmed in on the carpet's edge.
        const blocked: string[] = [];
        for (let dx = -KECLEON_SHOP_CLEAR_RADIUS; dx <= KECLEON_SHOP_CLEAR_RADIUS; dx++) {
            for (let dy = -KECLEON_SHOP_CLEAR_RADIUS; dy <= KECLEON_SHOP_CLEAR_RADIUS; dy++) {
                if (!walkableGround(tiles, spawn.x + dx, spawn.y + dy)) blocked.push(`${dx},${dy}`);
            }
        }
        expect(
            blocked,
            `run seed ${KECLEON_SHOP_RUN_SEED}: these offsets from the spawn are no longer clear ` +
                'floor. Scan run seeds for a floor 1 with clear ground two tiles every way and ' +
                'update src/testing/e2e-floor-seeds.ts.',
        ).toEqual([]);
    });
});
