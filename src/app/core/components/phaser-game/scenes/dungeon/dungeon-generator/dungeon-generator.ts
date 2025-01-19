import {
    GenerateDungeon,
    FloorLayout,
    HiddenStairsType,
    DungeonObjectiveType,
    GenerationStepLevel,
    GenerationType,
    Dungeon,
    DungeonGenerationInfo,
    FloorGenerationStatus,
    FloorProperties,
    GenerationConstants,
    AdvancedGenerationSettings,
    MissionDestinationInfo,
} from '../dungeon-mystery';

export interface DungeonGenerationConfig {
    floorProperties?: FloorProperties;
    advancedSettings?: AdvancedGenerationSettings;
    generationConstants?: GenerationConstants;
    dungeonData?: Dungeon;
    storeAllSteps?: boolean;
}

export interface GenerationStep {
    generation_step_level: GenerationStepLevel;
    generation_type: GenerationType;
    dungeon_data: Dungeon;
    dungeon_generation_info: DungeonGenerationInfo;
    floor_generation_status: FloorGenerationStatus;
    grid_cell_start_x: number[];
    grid_cell_start_y: number[];
}

export interface DungeonGenerationResult {
    generationSteps: GenerationStep[];
}

export class DungeonGenerator {
    static generateDungeonSync(
        config: DungeonGenerationConfig,
    ): DungeonGenerationResult {
        const steps: GenerationStep[] = [];
        let result: DungeonGenerationResult | null = null;

        // todo map to ui inputs
        config.floorProperties = {
            layout: FloorLayout.LAYOUT_LARGE,
            room_density: 6,
            item_density: 5,
            buried_item_density: 10,
            enemy_density: 10,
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
        GenerateDungeon(
            config.floorProperties || new FloorProperties(),
            config.dungeonData || new Dungeon(),
            config.generationConstants || new GenerationConstants(),
            config.advancedSettings || new AdvancedGenerationSettings(),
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
                    dungeon_generation_info: structuredClone(
                        dungeon_generation_info,
                    ),
                    floor_generation_status: structuredClone(
                        floor_generation_status,
                    ),
                    grid_cell_start_x,
                    grid_cell_start_y,
                });

                if (
                    generation_step_level ===
                    GenerationStepLevel.GEN_STEP_COMPLETE
                ) {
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
