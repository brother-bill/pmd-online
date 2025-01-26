import {
    AdvancedGenerationSettings,
    Dungeon,
    DungeonGenerationInfo,
    FloorGenerationStatus,
    FloorProperties,
    GenerationConstants,
    GenerationStepLevel,
    GenerationType,
} from 'app/shared/lib/dungeon-mystery';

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
