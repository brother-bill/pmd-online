import {
    AdvancedGenerationSettings,
    Dungeon,
    DungeonObjectiveType,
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
import { hiddenStairsChanceFor, kecleonShopPercentFor } from '../../../../shared/lib/items/exclusive-floor-boosts';
import { floorGenerationProfile } from './floor-generation-profile';

export { floorGenerationProfile, floorGenerationProps } from './floor-generation-profile';
export type { FloorGenerationProfile, FloorProfileDungeon } from './floor-generation-profile';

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
 *
 * `boosted` is the run's `FloorBoosts.hiddenStairs` (doc 88 §8, EX-6d): the
 * same hash against a higher chance, so a floor that has a hidden staircase
 * without the item has it with the item too.
 */
export function floorHasHiddenStairs(seed: number | undefined, boosted = false): boolean {
    if (seed === undefined) return false;
    let h = (seed ^ 0x4a1d357b) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 0x100000000 < hiddenStairsChanceFor(boosted);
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

        // The complete settings for this dungeon level and the dungeon's or
        // mode's own override row (the wiki prints the same object), then
        // this floor's hidden-stairs roll, then a caller's own overrides (the
        // tutorial floor's), which win.
        const { floor } = floorGenerationProfile(config.dungeonLevel, config.floorProfileId, config.dungeon, config.floorNumber);
        const floorProps: FloorProperties = {
            ...floor,
            kecleon_shop_chance: kecleonShopPercentFor(floor.kecleon_shop_chance, config.kecleonShopBoost === true),
            // The secret-room detour (doc 30 §1.3): a hidden staircase in
            // ADDITION to the real one, on floors the caller rolled one for.
            hidden_stairs_type: config.hiddenStairs
                ? HiddenStairsType.HIDDEN_STAIRS_SECRET_ROOM
                : HiddenStairsType.HIDDEN_STAIRS_NONE,
            ...config.floorProperties,
        };
        config.dungeonData = {
            id: 1,
            floor: 1,
            rescue_floor: 1,
            n_floors_plus_one: 4,
            // Read for one thing: whether a Monster House lays traps among its
            // items. EoS clears it in the story dungeons before Dark Hill, whose
            // houses hold items alone; here a floor that lays no traps
            // (`BALANCE.floorHazardsByDL`, the first dungeons) gets a house
            // with none either, and every other floor a house with them.
            nonstory_flag: floorProps.trap_density > 0,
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
