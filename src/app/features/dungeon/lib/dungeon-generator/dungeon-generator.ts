import {
    AdvancedGenerationSettings,
    Dungeon,
    DungeonObjectiveType,
    FloorLayout,
    GenerateDungeon,
    GenerationConstants,
    GenerationStepLevel,
    HiddenStairsType,
    MissionDestinationInfo,
} from '../../../../shared/lib/floor-generator';
import type { FloorProperties } from '../../../../shared/lib/floor-generator';
import type {
    DungeonGenerationConfig,
    DungeonGenerationResult,
    GenerationStep,
} from '../../../../shared/types/dungeon-generation';
import { carveGroundPath, clearWayOut, isReachableOnFoot } from './floor-reachability';
import type { MovedTrap } from './floor-reachability';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import {
    BALANCE,
    getFloorItemDensity,
    getSecondaryTerrainDensity,
    getSecondaryTerrainRiverAttempts,
} from '../../../../shared/config/balance.config';
import { buriedItemDensityFor } from '../../../../shared/config/dungeon-registry';
import type { DungeonDef } from '../../../../shared/config/dungeon-registry';

/** How many fresh layouts to try before repairing the last one by carving. */
const MAX_REACHABILITY_ATTEMPTS = 12;

export interface ReachableFloorResult {
    result: DungeonGenerationResult;
    /** 1 = first layout was fine; >1 = regenerated that many times. */
    attempts: number;
    /** True when every attempt failed and a corridor was carved instead. */
    carved: boolean;
    /** Traps moved off the way to the stairs (empty = none stood on it). */
    movedTraps: MovedTrap[];
}

/**
 * Floor footprint by dungeon level (doc 02): early dungeons use the small
 * grid (4×2-3 cells) with fewer rooms so first runs aren't a hike; the map
 * grows with DL. LAYOUT_SMALL/MEDIUM also clamp the usable floor size
 * inside the generator, so this shrinks the whole walkable area — not just
 * the room count.
 *
 * `dungeon` sets how many items the floor buries in its walls
 * (`buriedItemDensityFor`: its own `buriedItemDensity`, else
 * `BALANCE.buriedItemDensity`). The density moves no layout: PIGO spends the
 * same draws on buried items whatever the count (one `RandRange`, a shuffle
 * of the wall list, one `RandInt`), and only flags wall tiles.
 */
export function floorGenerationProps(
    dl: number,
    dungeon?: Pick<DungeonDef, 'buriedItemDensity'> | null,
): Partial<FloorProperties> {
    // Loot density ramps with DL on every layout — early dungeons used to
    // pour out the same 4–7 items per floor as the endgame (see
    // BALANCE.floorItemDensityByDL).
    const item_density = getFloorItemDensity(dl);
    // Lake density and river frequency both scale with dungeon level.
    const secondary_terrain_density = getSecondaryTerrainDensity(dl);
    const secondary_terrain_river_attempts = getSecondaryTerrainRiverAttempts(dl);
    const buried_item_density = buriedItemDensityFor(dungeon);
    if (dl <= 5) {
        return {
            layout: FloorLayout.LAYOUT_SMALL,
            room_density: 4,
            floor_connectivity: 10,
            num_extra_hallways: 4,
            item_density,
            buried_item_density,
            secondary_terrain_density,
            secondary_terrain_river_attempts,
        };
    }
    if (dl <= 14) {
        return {
            layout: FloorLayout.LAYOUT_MEDIUM,
            room_density: 5,
            num_extra_hallways: 6,
            item_density,
            buried_item_density,
            secondary_terrain_density,
            secondary_terrain_river_attempts,
        };
    }
    // otherwise full-size LAYOUT_LARGE defaults
    return {
        item_density,
        buried_item_density,
        secondary_terrain_density,
        secondary_terrain_river_attempts,
    };
}

/**
 * Does THIS floor carry a hidden staircase? (doc 30 §1.3)
 *
 * A pure function of the floor seed, so it is authority bucket 1 (doc 10
 * §2.1): every peer in a party derives the same answer with no wire traffic
 * and no roll, and a quicksave resume rebuilds the same floor later. It
 * deliberately does NOT draw from the gameplay rng stream — that stream is
 * consumed by item/trap/spawn rolls whose order would shift if a roll were
 * added ahead of them, which would re-roll every seeded floor in the game.
 *
 * Free-roam (seed `undefined`) never rolls one: an unseeded floor has no
 * run to detour from.
 */
export function floorHasHiddenStairs(seed: number | undefined): boolean {
    if (seed === undefined) return false;
    let h = (seed ^ 0x4a1d357b) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 0x100000000 < BALANCE.hiddenStairsChance;
}

export class DungeonGenerator {
    /**
     * Generate a floor whose stairs are guaranteed reachable from the
     * leader spawn on foot, with no trap that carries the walker away on
     * that way (see floor-reachability.ts). The check is on foot for
     * EVERY leader: it never reads the leader's type, so a water walker
     * gets the same floor as anyone else.
     *
     * Terrain first. Unreachable layouts (stairs across water/lava, split
     * rooms) regenerate with a seed derived deterministically from
     * (floor seed, attempt), so every multiplayer peer walks the same
     * retry sequence and lands on the same final floor. After
     * MAX_REACHABILITY_ATTEMPTS the last layout is repaired by carving a
     * ground corridor instead, so this always terminates with a
     * progressable floor.
     *
     * Then traps, on whichever layout was kept: when the traps
     * `config.trapBlocksWay` names (every trap, if it is not given) would
     * cut the stairs off counted as walls, `clearWayOut` moves the ones on
     * the way to other room tiles. Moving them never rerolls the layout,
     * and the tiles they go to come from the kept layout's seed, so peers
     * agree on those too.
     */
    static generateReachableFloor(config: DungeonGenerationConfig): ReachableFloorResult {
        let result: DungeonGenerationResult | null = null;
        let seed: number | undefined;
        for (let attempt = 0; attempt < MAX_REACHABILITY_ATTEMPTS; attempt++) {
            seed =
                config.seed === undefined
                    ? undefined // free roam: generator picks; retries stay random
                    : attempt === 0
                      ? config.seed
                      : floorSeedFrom(config.seed, 0x5eed0 + attempt);
            result = this.generateDungeonSync({ ...config, seed });
            const step = result.generationSteps[result.generationSteps.length - 1];
            const info = step.dungeon_generation_info;
            const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };
            const stairs = { x: info.stairs_spawn_x, y: info.stairs_spawn_y };
            if (
                spawn.x >= 0 &&
                stairs.x >= 0 &&
                isReachableOnFoot(step.dungeon_data.list_tiles, spawn, stairs)
            ) {
                const movedTraps = clearWayOut(
                    step.dungeon_data.list_tiles,
                    spawn,
                    stairs,
                    seed ?? 0,
                    config.trapBlocksWay,
                );
                return { result, attempts: attempt + 1, carved: false, movedTraps };
            }
        }

        // Every layout failed — repair the last one so the run can proceed
        const step = result!.generationSteps[result!.generationSteps.length - 1];
        const info = step.dungeon_generation_info;
        const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };
        const stairs = { x: info.stairs_spawn_x, y: info.stairs_spawn_y };
        carveGroundPath(step.dungeon_data.list_tiles, spawn, stairs);
        const movedTraps = clearWayOut(
            step.dungeon_data.list_tiles,
            spawn,
            stairs,
            seed ?? 0,
            config.trapBlocksWay,
        );
        return { result: result!, attempts: MAX_REACHABILITY_ATTEMPTS, carved: true, movedTraps };
    }

    static generateDungeonSync(config: DungeonGenerationConfig): DungeonGenerationResult {
        const steps: GenerationStep[] = [];
        let result: DungeonGenerationResult | null = null;

        const overrides = config.floorProperties ?? {};
        const floorProps: FloorProperties = {
            layout: FloorLayout.LAYOUT_LARGE,
            room_density: 6,
            item_density: 5,
            // Items hidden in walls (PIGO adds ±2). A registry run sets its
            // dungeon's own figure through floorGenerationProps.
            buried_item_density: BALANCE.buriedItemDensity,
            enemy_density: 4,
            trap_density: 5,
            floor_connectivity: 15,
            num_extra_hallways: 10,
            kecleon_shop_chance: 20,
            monster_house_chance: 20,
            itemless_monster_house_chance: 0,
            maze_room_chance: 0,
            allow_dead_ends: false,
            secondary_structures_budget: 2,
            room_flags: {
                f_room_imperfections: true,
                // Rivers and lakes ON (doc 30 §1.3). The pass only converts
                // WALL tiles (`SetSecondaryTerrainOnWall`) and is reverted
                // on stairs / shop / Monster House tiles, so it can never
                // flood a room, a corridor or the way out — it opens
                // shortcuts through the rock for whoever can cross them.
                f_secondary_terrain_generation: true,
            },
            // The secret-room detour (doc 30 §1.3): a hidden staircase in
            // ADDITION to the real one, on floors the caller rolled one for.
            hidden_stairs_type: config.hiddenStairs
                ? HiddenStairsType.HIDDEN_STAIRS_SECRET_ROOM
                : HiddenStairsType.HIDDEN_STAIRS_NONE,
            floor_number: 0,
            fixed_room_id: 1,
            // Free-roam/debug default: the mid-game full-size figure. A
            // registry run overrides it per DL (floorGenerationProps).
            secondary_terrain_density: getSecondaryTerrainDensity(BALANCE.secondaryTerrainDefaultDL),
            secondary_terrain_river_attempts: getSecondaryTerrainRiverAttempts(
                BALANCE.secondaryTerrainDefaultDL,
            ),
            hidden_stairs_spawn_chance: 100,
            // Caller overrides (e.g. small early-dungeon layouts) win
            ...overrides,
        };
        config.dungeonData = {
            id: 1,
            floor: 1,
            rescue_floor: 1,
            n_floors_plus_one: 4,
            nonstory_flag: true,
            mission_destination: new MissionDestinationInfo(),
            dungeon_objective: DungeonObjectiveType.OBJECTIVE_NORMAL,
            guaranteed_item_id: 0,
            kecleon_shop_min_x: 0,
            kecleon_shop_min_y: 0,
            kecleon_shop_max_x: 0,
            kecleon_shop_max_y: 0,
            num_items: 0,
            list_tiles: [],
            fixed_room_tiles: [],
            active_traps: new Array(64),
        };
        const advancedSettings = config.advancedSettings || new AdvancedGenerationSettings();
        if (config.seed !== undefined) {
            advancedSettings.generation_seed = config.seed;
        }

        GenerateDungeon(
            floorProps,
            config.dungeonData || new Dungeon(),
            config.generationConstants || new GenerationConstants(),
            advancedSettings,
            (
                generation_step_level,
                generation_type,
                dungeon_data,
                dungeon_generation_info,
                floor_generation_status,
                grid_cell_start_x,
                grid_cell_start_y,
            ) => {
                steps.push({
                    generation_step_level,
                    generation_type,
                    // same reference is being returned on each callback, so we lose that info unless you clone
                    dungeon_data: structuredClone(dungeon_data),
                    dungeon_generation_info: structuredClone(dungeon_generation_info),
                    floor_generation_status: structuredClone(floor_generation_status),
                    grid_cell_start_x,
                    grid_cell_start_y,
                });

                if (generation_step_level === GenerationStepLevel.GEN_STEP_COMPLETE) {
                    result = {
                        generationSteps: steps,
                    };
                }
            },
            config.storeAllSteps
                ? GenerationStepLevel.GEN_STEP_MINOR
                : GenerationStepLevel.GEN_STEP_COMPLETE,
        );

        if (!result) {
            throw new Error('Dungeon generation failed');
        }

        return result;
    }
}
