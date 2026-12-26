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
import type { DungeonDef } from '../config/dungeon-registry';

export interface DungeonGenerationConfig {
    /** Deterministic floor seed (doc 10): same seed → identical layout. */
    seed?: number;
    /**
     * The dungeon level whose settings the floor is built from
     * (`floorGenerationProfile`). Absent: the free-roam defaults.
     */
    dungeonLevel?: number;
    /**
     * Which row of `BALANCE.floorPropertyOverrides` is laid over that
     * profile (`DungeonRunService.floorProfileId`: the Pit's and a raid's
     * mode id, otherwise the dungeon's id). Absent, or with no row: the
     * dungeon level's profile alone.
     */
    floorProfileId?: string;
    /**
     * Which floor of the run this is, from 1, read with `floorProfileId` for
     * the dungeon's own Monster House chance on it
     * (`EOS_MONSTER_HOUSE_CHANCES`). Absent: the dungeon level's rule.
     */
    floorNumber?: number;
    /**
     * The dungeon the floor belongs to, read with `dungeonLevel` for its
     * buried-item density (`floorGenerationProfile`). Absent: the balance
     * default. Ignored without a dungeon level.
     */
    dungeon?: Pick<DungeonDef, 'buriedItemDensity'> | null;
    /** Overrides laid over that profile (the tutorial floor's); they win. */
    floorProperties?: Partial<FloorProperties>;
    /**
     * Spawn a hidden staircase alongside the real one (doc 30 §1.3). The
     * caller decides — `floorHasHiddenStairs(floorSeed)` is the seeded roll
     * every peer agrees on.
     */
    hiddenStairs?: boolean;
    /**
     * The team's bag makes Kecleon Shops likelier on this run (doc 88 §8,
     * EX-6d, `FloorBoosts.kecleonShop`). The generator draws what it always
     * drew and only compares it with a higher chance.
     */
    kecleonShopBoost?: boolean;
    /**
     * Would the trap on tile (x, y) carry the walker away? Read only by
     * `generateReachableFloor`'s way-out pass, which moves such traps off
     * the only way to the stairs. The scene answers from the floor's trap
     * identities (`DungeonStateManager.trapTypeAt` + `trapBlocksWayOut`),
     * which must already be armed; left out, every trap counts.
     */
    trapBlocksWay?: (x: number, y: number) => boolean;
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
