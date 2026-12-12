import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';
import { trapBandForDl, trapBlocksWayOut, trapPoolForBand, TrapType } from '../../../shared/config/trap-table';
import { floorSeedFrom, gameplaySeedForFloor, resetGameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';
import { fingerprintFloor } from '../../../../testing/floor-fingerprint';
import { DungeonGenerator, floorHasHiddenStairs } from './dungeon-generator/dungeon-generator';
import { DungeonStateManager } from './dungeon-state';
import { bonusWonderTileSite, floorHasBonusWonderTile, layBonusWonderTile } from './floor-dressing';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/**
 * The bonus Wonder Tile (owner 2026-12-04: more Wonder Tiles than Explorers
 * of Sky's trap pool lays, never one on every floor). `layBonusWonderTile` is
 * what the scene, the floor fingerprint and the treasure sim all call.
 */

const SEEDS = Array.from({ length: 4000 }, (_, i) => Math.imul(i + 1, 2654435761) | 0);

/** A real floor at a dungeon level, built the way the scene builds one, up to the dressing. */
function buildFloor(floorSeed: number, dl: number) {
    const state = new DungeonStateManager();
    state.setTrapSalt(
        floorSeed,
        trapPoolForBand(trapBandForDl(dl, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)),
    );
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        // As the scene and the fingerprint do: a hidden staircase changes the layout.
        hiddenStairs: floorHasHiddenStairs(floorSeed),
        dungeonLevel: dl,
        trapBlocksWay: (x, y) => trapBlocksWayOut(state.trapTypeAt(x, y)),
    });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const tiles = step.dungeon_data.list_tiles;
    const info = step.dungeon_generation_info;
    seedGameplayRng(gameplaySeedForFloor(floorSeed));
    state.setMoneyLevel(dl);
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    const spawn: GridPosition = { x: info.player_spawn_x, y: info.player_spawn_y };
    return { state, tiles, spawn };
}

const wonderTiles = (state: DungeonStateManager) =>
    state.getTrapLocations().filter(t => t.trapType === TrapType.WonderTile);

afterEach(() => resetGameplayRng());

describe('floorHasBonusWonderTile — how often a floor rolls one', () => {
    it('rolls on about BALANCE.wonderTileFloorChance of floors, and so not on every floor', () => {
        expect(BALANCE.wonderTileFloorChance).toBeGreaterThan(0);
        expect(BALANCE.wonderTileFloorChance).toBeLessThan(1);
        const share = SEEDS.filter(seed => floorHasBonusWonderTile(seed)).length / SEEDS.length;
        expect(Math.abs(share - BALANCE.wonderTileFloorChance)).toBeLessThan(0.02);
    });

    it('is off at 0 and on every floor at 1', () => {
        expect(SEEDS.some(seed => floorHasBonusWonderTile(seed, 0))).toBe(false);
        expect(SEEDS.every(seed => floorHasBonusWonderTile(seed, 1))).toBe(true);
    });
});

describe('layBonusWonderTile — where it goes', () => {
    // Tiny Woods' level (no traps at all) and a deep one (traps and houses).
    for (const dl of [3, 21]) {
        it(`lays one visible Wonder Tile on a free room tile at DL ${dl}`, () => {
            for (let floor = 1; floor <= 12; floor++) {
                const floorSeed = floorSeedFrom(0x5eed + dl, floor);
                const { state, tiles, spawn } = buildFloor(floorSeed, dl);
                const before = state.getTrapLocations().length;
                const at = layBonusWonderTile(tiles, state, floorSeed, spawn, 1);
                expect(at, `floor ${floor}`).not.toBeNull();
                const { x, y } = at!;
                const tile = tiles[x][y];
                expect(tile.terrain_flags.terrain_type).toBe(1);
                expect(tile.room_index).not.toBe(0xff);
                expect(tile.terrain_flags.f_in_kecleon_shop).toBe(false);
                expect(tile.terrain_flags.f_in_monster_house).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_item).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_trap).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
                expect(at).not.toEqual(spawn);
                expect(state.getTrapLocations().length).toBe(before + 1);
                expect(state.getTileStateAt(x, y)?.hasTrap).toEqual({
                    trapType: TrapType.WonderTile,
                    revealed: true,
                });
            }
        });
    }

    it('lays nothing on a floor that does not roll one', () => {
        const floorSeed = SEEDS.find(seed => !floorHasBonusWonderTile(seed))!;
        const { state, tiles, spawn } = buildFloor(floorSeed, 3);
        expect(layBonusWonderTile(tiles, state, floorSeed, spawn)).toBeNull();
        expect(wonderTiles(state)).toEqual([]);
    });

    it('picks the same tile on a rebuild of the same floor (a resume, a joiner)', () => {
        const floorSeed = SEEDS.find(seed => floorHasBonusWonderTile(seed))!;
        const first = buildFloor(floorSeed, 3);
        const second = buildFloor(floorSeed, 3);
        const a = layBonusWonderTile(first.tiles, first.state, floorSeed, first.spawn);
        const b = layBonusWonderTile(second.tiles, second.state, floorSeed, second.spawn);
        expect(a).not.toBeNull();
        expect(b).toEqual(a);
        expect(bonusWonderTileSite(first.tiles, floorSeed, first.spawn)).toEqual(a);
    });
});

describe('the floor fingerprint lays it too (GENERATOR_VERSION 9)', () => {
    it("puts a rolled floor's Wonder Tile in its traps, where the scene lays it", () => {
        // Tiny Woods (DL 3) lays no traps of its own, so a trap on its floor
        // can only be the bonus tile.
        const runSeed = 777;
        const floor = Array.from({ length: 40 }, (_, i) => i + 1).find(f =>
            floorHasBonusWonderTile(floorSeedFrom(runSeed, f)),
        )!;
        expect(floor).toBeDefined();
        expect(dungeonLevel(getDungeonById('tiny-woods')!.index)).toBe(3);
        const floorSeed = floorSeedFrom(runSeed, floor);
        const { state, tiles, spawn } = buildFloor(floorSeed, 3);
        const at = layBonusWonderTile(tiles, state, floorSeed, spawn)!;
        expect(fingerprintFloor('tiny-woods', floor, runSeed).traps).toBe(
            `${at.x},${at.y}:${TrapType.WonderTile}`,
        );
    });
});
