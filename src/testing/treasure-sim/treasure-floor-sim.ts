/**
 * A dungeon floor's treasure, built headless: the same calls, in the same
 * order, as `DungeonScene`'s regular floor build and its sealed-chamber
 * detour, with the renderer, sprites and scene left out
 * (`treasure-rates.spec.ts`).
 *
 * A regular floor (`DungeonScene.buildDungeon`'s seeded-run branch):
 *  1. the gameplay stream seeded from the floor seed
 *     (`gameplaySeedForFloor`), and the trap salt and DL-weighted pool;
 *  2. `DungeonGenerator.generateReachableFloor` with the run's
 *     `floorGenerationProps(dl)` and the floor's hidden-staircase roll;
 *  3. `DungeonStateManager.processGenerationResult`, which rolls every item
 *     tile in `rollFloorItem`'s steps (a Poké pile, a treasure row, a
 *     lookalike on a floor `LOOKALIKE_LOOT` covers, or one draw of the
 *     floor's `floorLootPool`);
 *  4. `layBonusWonderTile` (`BALANCE.wonderTileFloorChance`);
 *  5. `layShopWares` (the Kecleon stall, when the floor has one), given the
 *     run's dungeon so a stall dungeon's stall can be an evolution stall;
 *  6. `floorHasSealedStairs`, then `sealedStairsSite` and `sealStairsAt`.
 *
 * The scene's `buryItems` (between 3 and 4) is left out on purpose. Buried
 * items roll on a stream of their own off the floor seed, never the
 * gameplay stream, and nothing here reads one (no shop, seal or treasure
 * count sees a buried item), so calling it would change nothing this sim
 * measures. `buried-items.spec.ts` holds that line: a floor's items and
 * money piles are identical with and without it. For the same reason step
 * 2 passes no dungeon to `floorGenerationProps`: the buried-item density is
 * the only thing the dungeon sets there, and it moves no layout.
 *
 * A sealed chamber (`DungeonScene.buildDetourFloor` with `'chamber'`):
 * `buildSecretRoom(seed, sealedChamberShape())`, the gameplay stream seeded
 * from `seed ^ 0x53c7e7`, `processGenerationResult` over the room, and
 * `chamberTreasure(seed, dl)` set on the builder's treasure tile.
 *
 * Seeded throughout; nothing reads `Math.random`. Each build reseeds the
 * gameplay stream itself, as the scene does, so the order floors are built
 * in changes nothing.
 */
import { BALANCE } from '../../app/shared/config/balance.config';
import { trapBandForDl, trapPoolForBand } from '../../app/shared/config/trap-table';
import type { DungeonShopEntry } from '../../app/shared/config/shops/kecleon-shop.config';
import type { StallBand } from '../../app/shared/config/shops/evolution-stall.config';
import { floorHasSealedStairs, sealedChamberShape } from '../../app/shared/lib/dungeon-detour/dungeon-detour';
import { chamberTreasure } from '../../app/shared/lib/items/deposit-box';
import { gameplaySeedForFloor, seedGameplayRng } from '../../app/shared/lib/util/rng';
import type { GridPosition } from '../../app/shared/types/grid';
import {
    DungeonGenerator,
    floorGenerationProps,
    floorHasHiddenStairs,
} from '../../app/features/dungeon/lib/dungeon-generator/dungeon-generator';
import { DungeonStateManager } from '../../app/features/dungeon/lib/dungeon-state';
import { floorLootKey } from '../../app/shared/lib/items/floor-loot-pool';
import { getDungeonById } from '../../app/shared/config/dungeon-registry';
import { layBonusWonderTile, layShopWares, sealedStairsSite } from '../../app/features/dungeon/lib/floor-dressing';
import { buildSecretRoom } from '../../app/features/dungeon/lib/secret-room/secret-room-builder';

/** One item on the ground (a Poké pile included), as `getItemLocations` reports it. */
export interface SimItem {
    x: number;
    y: number;
    itemKey: string;
}

export interface SimFloor {
    /** The generator's item tiles, as rolled (before the stall clears its carpet). */
    rolled: SimItem[];
    /** Kecleon's wares, when the floor has a stall. */
    wares: DungeonShopEntry[];
    /** The band an evolution stall sells; null for an ordinary stall or none. */
    stallBand: StallBand | null;
    /** What lies on the floor once it is built: rolled loot off the carpet, and the wares. */
    ground: SimItem[];
    /** `floorHasSealedStairs` said yes. */
    sealRolled: boolean;
    /** The tile `sealedStairsSite` picks (computed on EVERY floor, so each one tests the pick). */
    sealSite: GridPosition | null;
    /** A sealed staircase was placed: rolled AND a site found. */
    sealed: boolean;
}

/**
 * Build one regular floor of a seeded run.
 *
 * @param stairsLeadToBoss - the floor's stairs lead to the boss arena (the
 *   dungeon's last regular floor), which never rolls a hidden staircase.
 * @param dungeonId - the registry dungeon, as `DungeonScene` passes it to
 *   `layShopWares`; null (the default) for a run that is not an expedition,
 *   whose stall is always the ordinary one.
 */
export function simulateFloor(
    floorSeed: number,
    dl: number,
    stairsLeadToBoss = false,
    dungeonId: string | null = null,
): SimFloor {
    seedGameplayRng(gameplaySeedForFloor(floorSeed));
    const state = new DungeonStateManager();
    state.setTrapSalt(
        floorSeed,
        trapPoolForBand(trapBandForDl(dl, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)),
    );
    const hiddenStairs = !stairsLeadToBoss && floorHasHiddenStairs(floorSeed);
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        hiddenStairs,
        floorProperties: floorGenerationProps(dl),
    });
    const last = result.generationSteps[result.generationSteps.length - 1];
    const info = last.dungeon_generation_info;
    const tiles = last.dungeon_data.list_tiles;
    state.setMoneyLevel(dl);
    // The loot pool's key: the dungeon's theme (neutral with none) and the
    // band of `dl`. The sim names no floor, and the floor only picks a
    // dungeon's signature rows, so it reads as the first.
    state.processGenerationResult(
        tiles,
        floorLootKey({
            themeTags: dungeonId === null ? undefined : getDungeonById(dungeonId)?.themeTags,
            dungeonId,
            dungeonLevel: dl,
            floor: 1,
        }),
        hiddenStairs && info.hidden_stairs_spawn_x >= 0
            ? { x: info.hidden_stairs_spawn_x, y: info.hidden_stairs_spawn_y }
            : undefined,
    );
    const rolled = state.getItemLocations().map(({ x, y, itemKey }) => ({ x, y, itemKey }));
    layBonusWonderTile(tiles, state, floorSeed, { x: info.player_spawn_x, y: info.player_spawn_y });
    const laid = layShopWares(state, floorSeed, dl, dungeonId);
    const wares = [...laid];
    const sealRolled = floorHasSealedStairs(floorSeed);
    const sealSite = sealedStairsSite(tiles, state, floorSeed);
    const sealed = sealRolled && sealSite !== null;
    if (sealed) state.sealStairsAt(sealSite.x, sealSite.y);
    const ground = state.getItemLocations().map(({ x, y, itemKey }) => ({ x, y, itemKey }));
    return { rolled, wares, stallBand: laid.band, ground, sealRolled, sealSite, sealed };
}

export interface SimChamber {
    /** Every item in the chamber, the box included. */
    items: SimItem[];
    /** The builder's treasure tile (null when the footprint left none). */
    treasure: GridPosition | null;
    /** `chamberTreasure(seed, dl)`, the box set on the treasure tile. */
    box: string;
}

/** Build the sealed chamber a floor of seed `floorSeed` leads to. */
export function simulateChamber(floorSeed: number, dl: number): SimChamber {
    const room = buildSecretRoom(floorSeed, sealedChamberShape());
    const salted = floorSeed ^ 0x53c7e7;
    seedGameplayRng(gameplaySeedForFloor(salted));
    const state = new DungeonStateManager();
    state.setTrapSalt(salted);
    state.setMoneyLevel(dl);
    // A chamber with no dungeon named: the neutral theme at the band of `dl`.
    state.processGenerationResult(
        room.tiles,
        floorLootKey({ themeTags: undefined, dungeonId: null, dungeonLevel: dl, floor: 1 }),
    );
    const box = chamberTreasure(floorSeed, dl);
    if (room.treasure) state.setItemAt(room.treasure.x, room.treasure.y, box);
    const items = state.getItemLocations().map(({ x, y, itemKey }) => ({ x, y, itemKey }));
    return { items, treasure: room.treasure, box };
}
