import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { FloorProperties, Tile } from '../../../../shared/lib/floor-generator';
import { DungeonGenerator, floorGenerationProps, floorHasHiddenStairs } from './dungeon-generator';
import { isReachableOnFoot } from './floor-reachability';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { BALANCE, getSecondaryTerrainDensity } from '../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { secondaryTerrainFor } from '../../config/secondary-terrain.config';

/**
 * Secondary terrain generation (doc 30 §1.3), the half of the feature that
 * lives in the generator: rivers and lakes exist, they are the kind the
 * dungeon's theme says they are, and turning them on did not cost the
 * floor-progression guarantee.
 *
 * That last one — the stairs stay reachable on foot with water on, across
 * the terrain kinds and layout tiers — is swept in
 * `floor-reachability.spec.ts`, beside `generateReachableFloor` itself. It
 * used to be swept here as well, 1000 floors deep, on top of that file's own
 * 75: one sweep, one place.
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

type Floor = ReturnType<typeof floorFor>;

/** Starter, medium, large and deep tiers — scripts/measure-secondary-terrain.ts's. */
const SAMPLE_DLS = [3, 10, 20, 60] as const;
const SAMPLE_RUNS = 24;

describe('secondary terrain generation', () => {
    /**
     * The sample the per-floor properties below are asserted over, built once:
     * the same 24 playable floors per tier as scripts/measure-secondary-
     * terrain.ts, whose measurements the sparseness ceilings came from.
     */
    const sample = new Map<number, Floor[]>();
    beforeAll(() => {
        for (const dl of SAMPLE_DLS) {
            sample.set(
                dl,
                Array.from({ length: SAMPLE_RUNS }, (_, run) =>
                    floorFor(floorSeedFrom(0x5ec0, run), dl),
                ),
            );
        }
        // 96 floors, ~0.6s on the development box. The ceiling is for a loaded
        // runner, not the budget.
    }, 30_000);

    it('keeps secondary terrain sparse, especially on starter floors', () => {
        // Before retuning the means were 86/124/141/180. These ceilings
        // catch a return to canals without pinning every tile to a golden.
        for (const [dl, ceiling] of [[3, 10], [10, 60], [20, 90], [60, 125]]) {
            let water = 0;
            let shoreline = 0;
            for (const step of sample.get(dl)!) {
                const { secondary, shore } = countTerrain(step.dungeon_data.list_tiles);
                water += secondary;
                shoreline += shore;
            }
            expect(water / SAMPLE_RUNS, `dl=${dl} mean secondary`).toBeLessThan(ceiling);
            // The feature still provides accessible shoreline, including
            // existing room structures in the otherwise dry starter tier.
            expect(shoreline / SAMPLE_RUNS, `dl=${dl} mean shoreline`).toBeGreaterThan(0);
        }
    });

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
        const shoreOf = (dl: number) =>
            sample
                .get(dl)!
                .reduce((n, step) => n + countTerrain(step.dungeon_data.list_tiles).shore, 0);
        expect(shoreOf(60)).toBeGreaterThan(shoreOf(3));
        expect(getSecondaryTerrainDensity(3)).toBeLessThan(getSecondaryTerrainDensity(60));
    });

    it('never floods a room, a corridor or the stairs', () => {
        // PIGO only converts WALL tiles and reverts the ones that landed on
        // something important — this is the property the safety rails rest
        // on, so it is asserted rather than assumed, on every floor of every
        // tier in the sample.
        for (const dl of SAMPLE_DLS) {
            sample.get(dl)!.forEach((step, run) => {
                const tiles = step.dungeon_data.list_tiles;
                const info = step.dungeon_generation_info;
                const where = `dl=${dl} run=${run}`;
                expect(
                    tiles[info.stairs_spawn_x][info.stairs_spawn_y].terrain_flags.terrain_type,
                    where,
                ).toBe(TerrainType.TERRAIN_NORMAL);
                expect(
                    tiles[info.player_spawn_x][info.player_spawn_y].terrain_flags.terrain_type,
                    where,
                ).toBe(TerrainType.TERRAIN_NORMAL);
                const flooded = tiles
                    .flat()
                    .filter(
                        tile =>
                            tile.terrain_flags.terrain_type === TerrainType.TERRAIN_SECONDARY &&
                            (tile.terrain_flags.f_in_monster_house ||
                                tile.terrain_flags.f_in_kecleon_shop ||
                                tile.spawn_or_visibility_flags.f_stairs),
                    );
                expect(flooded, where).toEqual([]);
            });
        }
    });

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
    });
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

    /** Both placement tests read the same floor, so it is found once. */
    let hidden: Floor;
    beforeAll(() => {
        hidden = generateWithHiddenStairs();
    });

    it('places a SECOND staircase, on its own tile', () => {
        const step = hidden;
        const info = step.dungeon_generation_info;
        expect(info.hidden_stairs_spawn_x).toBeGreaterThanOrEqual(0);
        expect([info.hidden_stairs_spawn_x, info.hidden_stairs_spawn_y]).not.toEqual([
            info.stairs_spawn_x,
            info.stairs_spawn_y,
        ]);
        const tile =
            step.dungeon_data.list_tiles[info.hidden_stairs_spawn_x][info.hidden_stairs_spawn_y];
        expect(tile.spawn_or_visibility_flags.f_stairs).toBe(true);
    });

    it('the hidden staircase is reachable on foot too', () => {
        const step = hidden;
        const info = step.dungeon_generation_info;
        expect(
            isReachableOnFoot(
                step.dungeon_data.list_tiles,
                { x: info.player_spawn_x, y: info.player_spawn_y },
                { x: info.hidden_stairs_spawn_x, y: info.hidden_stairs_spawn_y },
            ),
        ).toBe(true);
    });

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
    });
});
