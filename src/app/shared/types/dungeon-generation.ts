import type {
    AdvancedGenerationSettings,
    Dungeon,
    DungeonGenerationInfo,
    FloorGenerationStatus,
    FloorProperties,
    GenerationConstants,
    GenerationStepLevel,
    GenerationType,
} from '../lib/floor-generator';

export interface DungeonGenerationConfig {
    /** Deterministic floor seed (doc 10): same seed → identical layout. */
    seed?: number;
    /**
     * The dungeon level whose settings the floor is built from
     * (`floorGenerationProfile`). Absent: the free-roam defaults.
     */
    dungeonLevel?: number;
    /** Overrides laid over that profile (the tutorial floor's); they win. */
    floorProperties?: Partial<FloorProperties>;
    /**
     * Spawn a hidden staircase alongside the real one (doc 30 §1.3). The
     * caller decides — `floorHasHiddenStairs(floorSeed)` is the seeded roll
     * every peer agrees on.
     */
    hiddenStairs?: boolean;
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
