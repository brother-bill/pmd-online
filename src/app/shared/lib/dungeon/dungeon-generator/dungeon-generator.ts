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
} from '../../dungeon-mystery';
import type { FloorProperties } from '../../dungeon-mystery';
import type {
    DungeonGenerationConfig,
    DungeonGenerationResult,
    GenerationStep,
} from '../../../types/dungeon-generation';
import { carveGroundPath, isReachableOnFoot } from './floor-reachability';
import { floorSeedFrom } from '../rng';
import { getFloorItemDensity } from '../../../config/balance.config';

/** How many fresh layouts to try before repairing the last one by carving. */
const MAX_REACHABILITY_ATTEMPTS = 12;

export interface ReachableFloorResult {
    result: DungeonGenerationResult;
    /** 1 = first layout was fine; >1 = regenerated that many times. */
    attempts: number;
    /** True when every attempt failed and a corridor was carved instead. */
    carved: boolean;
}

/**
 * Floor footprint by dungeon level (doc 02): early dungeons use the small
 * grid (4×2-3 cells) with fewer rooms so first runs aren't a hike; the map
 * grows with DL. LAYOUT_SMALL/MEDIUM also clamp the usable floor size
 * inside the generator, so this shrinks the whole walkable area — not just
 * the room count.
 */
export function floorGenerationProps(dl: number): Partial<FloorProperties> {
    // Loot density ramps with DL on every layout — early dungeons used to
    // pour out the same 4–7 items per floor as the endgame (see
    // BALANCE.floorItemDensityByDL).
    const item_density = getFloorItemDensity(dl);
    if (dl <= 5) {
        return {
            layout: FloorLayout.LAYOUT_SMALL,
            room_density: 4,
            floor_connectivity: 10,
            num_extra_hallways: 4,
            item_density,
        };
    }
    if (dl <= 14) {
        return {
            layout: FloorLayout.LAYOUT_MEDIUM,
            room_density: 5,
            num_extra_hallways: 6,
            item_density,
        };
    }
    return { item_density }; // otherwise full-size LAYOUT_LARGE defaults
}

export class DungeonGenerator {
    /**
     * Generate a floor whose stairs are guaranteed reachable from the
     * leader spawn on foot (see floor-reachability.ts for why the check is
     * leader-independent). Unreachable layouts — stairs across water/lava,
     * split rooms — regenerate with a seed derived deterministically from
     * (floor seed, attempt), so every multiplayer peer walks the same
     * retry sequence and lands on the same final floor. After
     * MAX_REACHABILITY_ATTEMPTS the last layout is repaired by carving a
     * ground corridor instead, so this always terminates with a
     * progressable floor.
     */
    static generateReachableFloor(config: DungeonGenerationConfig): ReachableFloorResult {
        let result: DungeonGenerationResult | null = null;
        for (let attempt = 0; attempt < MAX_REACHABILITY_ATTEMPTS; attempt++) {
            const seed =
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
                return { result, attempts: attempt + 1, carved: false };
            }
        }

        // Every layout failed — repair the last one so the run can proceed
        const step = result!.generationSteps[result!.generationSteps.length - 1];
        const info = step.dungeon_generation_info;
        carveGroundPath(
            step.dungeon_data.list_tiles,
            { x: info.player_spawn_x, y: info.player_spawn_y },
            { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
        );
        return { result: result!, attempts: MAX_REACHABILITY_ATTEMPTS, carved: true };
    }

    static generateDungeonSync(config: DungeonGenerationConfig): DungeonGenerationResult {
        const steps: GenerationStep[] = [];
        let result: DungeonGenerationResult | null = null;

        const overrides = config.floorProperties ?? {};
        const floorProps: FloorProperties = {
            layout: FloorLayout.LAYOUT_LARGE,
            room_density: 6,
            item_density: 5,
            buried_item_density: 10,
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
                f_secondary_terrain_generation: false,
            },
            hidden_stairs_type: HiddenStairsType.HIDDEN_STAIRS_NONE,
            floor_number: 0,
            fixed_room_id: 1,
            secondary_terrain_density: 50,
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
