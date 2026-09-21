import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../dungeon-mystery';
import type { FloorProperties, Tile } from '../../dungeon-mystery';
import { DungeonGenerator, floorGenerationProps, floorHasHiddenStairs } from './dungeon-generator';
import { isReachableOnFoot } from './floor-reachability';
import { floorSeedFrom } from '../rng';
import { BALANCE, getSecondaryTerrainDensity } from '../../../config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../config/dungeon-registry';
import { secondaryTerrainFor } from '../../../config/secondary-terrain.config';
import {
    SECONDARY_TERRAIN_RUN_DL,
    SECONDARY_TERRAIN_RUN_SEED,
} from '../../../../../testing/secondary-terrain-seed';

/**
 * Secondary terrain generation (doc 30 §1.3), the half of the feature that
 * lives in the generator: rivers and lakes exist, they are the kind the
 * dungeon's theme says they are, and turning them on did not cost the
 * floor-progression guarantee.
 */

function countTerrain(tiles: Tile[][]): { ground: number; secondary: number; shore: number } {
    let ground = 0;
    let secondary = 0;
    let shore = 0;
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const type = tiles[x][y].terrain_flags.terrain_type;
            if (type === TerrainType.TERRAIN_NORMAL) ground++;
            else if (type === TerrainType.TERRAIN_SECONDARY) {
                secondary++;
                const touchesFloor = [
                    tiles[x + 1]?.[y],
                    tiles[x - 1]?.[y],
                    tiles[x]?.[y + 1],
                    tiles[x]?.[y - 1],
                ].some(t => t?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL);
                if (touchesFloor) shore++;
            }
        }
    }
    return { ground, secondary, shore };
}

function floorFor(seed: number, dl: number) {
    const { result } = DungeonGenerator.generateReachableFloor({
        seed,
        floorProperties: floorGenerationProps(dl),
    });
    return result.generationSteps[result.generationSteps.length - 1];
}

describe('secondary terrain generation', () => {
    it('keeps secondary terrain sparse, especially on starter floors', () => {
        // Same 24 playable floors as scripts/measure-secondary-terrain.ts.
        // Before retuning the means were 86/124/141/180. These ceilings
        // catch a return to canals without pinning every tile to a golden.
        for (const [dl, ceiling] of [[3, 10], [10, 60], [20, 90], [60, 125]]) {
            let water = 0;
            let shoreline = 0;
            for (let run = 0; run < 24; run++) {
                const { secondary, shore } = countTerrain(
                    floorFor(floorSeedFrom(0x5ec0, run), dl).dungeon_data.list_tiles,
                );
                water += secondary;
                shoreline += shore;
            }
            expect(water / 24, `dl=${dl} mean secondary`).toBeLessThan(ceiling);
            // The feature still provides accessible shoreline, including
            // existing room structures in the otherwise dry starter tier.
            expect(shoreline / 24, `dl=${dl} mean shoreline`).toBeGreaterThan(0);
        }
    }, 120_000);

    it('density zero suppresses rivers as well as lakes on any dungeon level', () => {
        const generate = (dl: number, floorProperties: Partial<FloorProperties>) =>
            DungeonGenerator.generateDungeonSync({
                seed: floorSeedFrom(0x5ec0, dl),
                floorProperties: { ...floorGenerationProps(dl), ...floorProperties },
            }).generationSteps.at(-1)!;
        for (const dl of [3, 10, 20, 60]) {
            const dry = generate(dl, {
                secondary_terrain_density: 0,
                secondary_terrain_river_attempts: [3],
            });
            const disabled = generate(dl, {
                room_flags: {
                    f_room_imperfections: true,
                    f_secondary_terrain_generation: false,
                },
            });
            // Also checks later spawn rolls: the dry pass consumes no RNG.
            expect(dry.dungeon_data).toEqual(disabled.dungeon_data);
            expect(dry.dungeon_generation_info).toEqual(disabled.dungeon_generation_info);
        }
    });

    it('caller river settings suppress rivers without suppressing standalone lakes', () => {
        const generate = (riverAttempts: readonly number[]) =>
            DungeonGenerator.generateDungeonSync({
                seed: 123456789,
                floorProperties: {
                    ...floorGenerationProps(60),
                    secondary_structures_budget: 0,
                    secondary_terrain_river_attempts: riverAttempts,
                },
            }).generationSteps.at(-1)!.dungeon_data.list_tiles;
        const lakesOnly = generate([]);
        expect(countTerrain(lakesOnly).secondary).toBeGreaterThan(0);
        expect(generate([3])).not.toEqual(lakesOnly);
        expect(generate([])).toEqual(lakesOnly);
    });

    it('depth thickens it: a deep floor holds more water than a starter one', () => {
        const shallow = [1, 2, 3, 4].reduce(
            (n, i) => n + countTerrain(floorFor(floorSeedFrom(0xd33d, i), 3).dungeon_data.list_tiles).shore,
            0,
        );
        const deep = [1, 2, 3, 4].reduce(
            (n, i) => n + countTerrain(floorFor(floorSeedFrom(0xd33d, i), 60).dungeon_data.list_tiles).shore,
            0,
        );
        expect(deep).toBeGreaterThan(shallow);
        expect(getSecondaryTerrainDensity(3)).toBeLessThan(getSecondaryTerrainDensity(60));
    }, 120_000);

    it('never floods a room, a corridor or the stairs', () => {
        // PIGO only converts WALL tiles and reverts the ones that landed on
        // something important — this is the property the safety rails rest
        // on, so it is asserted rather than assumed.
        for (let run = 0; run < 20; run++) {
            const step = floorFor(floorSeedFrom(0xf100d, run), 30);
            const tiles = step.dungeon_data.list_tiles;
            const info = step.dungeon_generation_info;
            expect(
                tiles[info.stairs_spawn_x][info.stairs_spawn_y].terrain_flags.terrain_type,
            ).toBe(TerrainType.TERRAIN_NORMAL);
            expect(
                tiles[info.player_spawn_x][info.player_spawn_y].terrain_flags.terrain_type,
            ).toBe(TerrainType.TERRAIN_NORMAL);
            for (const column of tiles) {
                for (const tile of column) {
                    if (tile.terrain_flags.terrain_type !== TerrainType.TERRAIN_SECONDARY) continue;
                    expect(tile.terrain_flags.f_in_monster_house).toBe(false);
                    expect(tile.terrain_flags.f_in_kecleon_shop).toBe(false);
                    expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
                }
            }
        }
    }, 120_000);

    it('the stairs stay reachable on foot: 200 seeds across 5 dungeons', () => {
        // The safety rail. A grounded leader must be able to walk from the
        // spawn to the stairs on EVERY floor the registry can produce, with
        // water in it — unreachable layouts regenerate from the next
        // deterministic seed derivation (generateReachableFloor), and the
        // carve is the backstop. 5 real dungeons spanning the terrain kinds
        // and the three layout tiers.
        const dungeons = [
            'tiny-woods', // dl 3, small layout, water
            'mt-blaze', // dl 7, medium layout, LAVA
            'sky-tower', // dl 21, large layout, CHASM
            'water-maze', // dl 59, large layout, water
            'silent-chasm', // dl 101 → clamped, large layout, water
        ];
        for (const id of dungeons) {
            const def = DUNGEON_REGISTRY.find(d => d.id === id)!;
            expect(def, id).toBeDefined();
            const dl = dungeonLevel(def.index);
            for (let run = 0; run < 200; run++) {
                const seed = floorSeedFrom(def.index * 0x9e37, run);
                const { result } = DungeonGenerator.generateReachableFloor({
                    seed,
                    floorProperties: floorGenerationProps(dl),
                });
                const step = result.generationSteps[result.generationSteps.length - 1];
                const info = step.dungeon_generation_info;
                expect(
                    isReachableOnFoot(
                        step.dungeon_data.list_tiles,
                        { x: info.player_spawn_x, y: info.player_spawn_y },
                        { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
                    ),
                    `${id} seed=${seed}`,
                ).toBe(true);
            }
        }
    }, 600_000);

    it('is deterministic across terrain tiers, including later spawn rolls (MP-safe)', () => {
        const seed = floorSeedFrom(0xa11ce, 3);
        for (const dl of [3, 10, 20, 60]) {
            const first = floorFor(seed, dl);
            // Interleave another seed to exercise the generator's RNG reset.
            const other = floorFor(floorSeedFrom(0xa11ce, 4), dl);
            const replay = floorFor(seed, dl);
            expect(replay.dungeon_data).toEqual(first.dungeon_data);
            expect(replay.dungeon_generation_info).toEqual(first.dungeon_generation_info);
            expect(other.dungeon_data.list_tiles).not.toEqual(first.dungeon_data.list_tiles);
        }
    }, 120_000);
});

describe('the floor e2e/tests/secondary-terrain.spec.ts is pinned to', () => {
    /**
     * The e2e enters Tiny Woods on a fixed run seed because "walk a few
     * floors and hope for water" is a coin flip — about a third of DL-3
     * floors carry any (see `src/testing/secondary-terrain-seed.ts`).
     *
     * That makes the seed a fixture, and a fixture nothing asserts is a
     * fixture that rots: retune `secondary_structures_budget`, the room
     * tables or `floorGenerationProps` and the e2e goes red five minutes
     * into a browser run, looking exactly like the flake it replaced. This
     * is the two-second version of that failure, and it says what to do.
     *
     * The arguments below are the SCENE's (`dungeon.scene.ts` →
     * `buildDungeon`), not a convenient subset: same floor seed derivation,
     * same hidden-stairs roll, same per-DL floor properties.
     */
    it('still holds water a Water type can walk to', () => {
        const floorSeed = floorSeedFrom(SECONDARY_TERRAIN_RUN_SEED, 1);
        const { result } = DungeonGenerator.generateReachableFloor({
            storeAllSteps: false,
            seed: floorSeed,
            hiddenStairs: floorHasHiddenStairs(floorSeed),
            floorProperties: floorGenerationProps(SECONDARY_TERRAIN_RUN_DL),
        });
        const step = result.generationSteps[result.generationSteps.length - 1];
        const tiles = step.dungeon_data.list_tiles;
        const info = step.dungeon_generation_info;
        const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };

        // Water the leader can reach: a secondary tile with a ground tile
        // beside it that the spawn connects to. That last cardinal step from
        // the shore onto the tile is the move the e2e makes.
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
                `${SECONDARY_TERRAIN_RUN_DL} dungeon. Re-pick one (scan run seeds for a ` +
                'floor with reachable TERRAIN_SECONDARY) and update ' +
                'src/testing/secondary-terrain-seed.ts — do NOT hand the e2e more floors ' +
                'to hunt through.',
        ).toBeGreaterThan(0);
    }, 120_000);
});

describe('secondaryTerrainFor (theme → terrain)', () => {
    it('maps the registry themes onto the three PMD terrains', () => {
        expect(secondaryTerrainFor(['fire', 'cave'])).toBe('lava');
        expect(secondaryTerrainFor(['sky'])).toBe('chasm');
        expect(secondaryTerrainFor(['space', 'ruin'])).toBe('chasm');
        expect(secondaryTerrainFor(['forest'])).toBe('water');
        expect(secondaryTerrainFor([])).toBe('water');
        expect(secondaryTerrainFor(undefined)).toBe('water');
    });

    it('fire wins over sky — a volcano is lava, never a hole', () => {
        // Mt. Blaze is ['fire','mountain']; the ordering matters for any
        // dungeon that ever picks up both tags.
        expect(secondaryTerrainFor(['sky', 'fire'])).toBe('lava');
    });

    it('every registry dungeon resolves to a real terrain kind', () => {
        for (const def of DUNGEON_REGISTRY) {
            expect(['water', 'lava', 'chasm']).toContain(secondaryTerrainFor(def.themeTags));
        }
    });
});

describe('floorHasHiddenStairs', () => {
    it('is a pure function of the floor seed (no per-client roll)', () => {
        for (const seed of [1, 2, 999, 0x7fffffff, -12345]) {
            expect(floorHasHiddenStairs(seed)).toBe(floorHasHiddenStairs(seed));
        }
    });

    it('fires at roughly the balance rate, and is rare', () => {
        const trials = 20_000;
        let hits = 0;
        for (let i = 0; i < trials; i++) {
            if (floorHasHiddenStairs(floorSeedFrom(0xbeef, i))) hits++;
        }
        const rate = hits / trials;
        expect(rate).toBeGreaterThan(BALANCE.hiddenStairsChance * 0.6);
        expect(rate).toBeLessThan(BALANCE.hiddenStairsChance * 1.4);
    });

    it('free-roam (no seed) never rolls one', () => {
        expect(floorHasHiddenStairs(undefined)).toBe(false);
    });
});

describe('hidden stairs in the generated floor', () => {
    /** A seed the generator actually placed a hidden staircase for. */
    function generateWithHiddenStairs(dl = 20) {
        for (let run = 0; run < 40; run++) {
            const seed = floorSeedFrom(0x4add, run);
            const { result } = DungeonGenerator.generateReachableFloor({
                seed,
                hiddenStairs: true,
                floorProperties: floorGenerationProps(dl),
            });
            const step = result.generationSteps[result.generationSteps.length - 1];
            if (step.dungeon_generation_info.hidden_stairs_spawn_x >= 0) return step;
        }
        throw new Error('no floor produced hidden stairs');
    }

    it('places a SECOND staircase, on its own tile', () => {
        const step = generateWithHiddenStairs();
        const info = step.dungeon_generation_info;
        expect(info.hidden_stairs_spawn_x).toBeGreaterThanOrEqual(0);
        expect([info.hidden_stairs_spawn_x, info.hidden_stairs_spawn_y]).not.toEqual([
            info.stairs_spawn_x,
            info.stairs_spawn_y,
        ]);
        const tile =
            step.dungeon_data.list_tiles[info.hidden_stairs_spawn_x][info.hidden_stairs_spawn_y];
        expect(tile.spawn_or_visibility_flags.f_stairs).toBe(true);
    }, 120_000);

    it('the hidden staircase is reachable on foot too', () => {
        const step = generateWithHiddenStairs();
        const info = step.dungeon_generation_info;
        expect(
            isReachableOnFoot(
                step.dungeon_data.list_tiles,
                { x: info.player_spawn_x, y: info.player_spawn_y },
                { x: info.hidden_stairs_spawn_x, y: info.hidden_stairs_spawn_y },
            ),
        ).toBe(true);
    }, 120_000);

    it('opting out places exactly one staircase', () => {
        const { result } = DungeonGenerator.generateReachableFloor({
            seed: floorSeedFrom(0x4add, 1),
            hiddenStairs: false,
            floorProperties: floorGenerationProps(20),
        });
        const step = result.generationSteps[result.generationSteps.length - 1];
        expect(step.dungeon_generation_info.hidden_stairs_spawn_x).toBe(-1);
        const stairTiles = step.dungeon_data.list_tiles
            .flat()
            .filter(t => t.spawn_or_visibility_flags.f_stairs);
        expect(stairTiles).toHaveLength(1);
    }, 120_000);
});
