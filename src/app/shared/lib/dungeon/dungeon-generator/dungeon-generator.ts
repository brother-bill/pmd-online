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

/**
 * Floor footprint by dungeon level (doc 02): early dungeons use the small
 * grid (4×2-3 cells) with fewer rooms so first runs aren't a hike; the map
 * grows with DL. LAYOUT_SMALL/MEDIUM also clamp the usable floor size
 * inside the generator, so this shrinks the whole walkable area — not just
 * the room count.
 */
export function floorGenerationProps(dl: number): Partial<FloorProperties> {
    if (dl <= 5) {
        return {
            layout: FloorLayout.LAYOUT_SMALL,
            room_density: 4,
            floor_connectivity: 10,
            num_extra_hallways: 4,
        };
    }
    if (dl <= 14) {
        return {
            layout: FloorLayout.LAYOUT_MEDIUM,
            room_density: 5,
            num_extra_hallways: 6,
        };
    }
    return {}; // full-size LAYOUT_LARGE defaults
}

export class DungeonGenerator {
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
