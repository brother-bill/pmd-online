/**
 * One number-and-strings summary of everything a floor IS, so two clients
 * can be asked whether they built the same one (doc 16 tier 3, doc 10 §2).
 *
 * A rescue code promises a dungeon, not a message: type it in and you walk
 * the floor the fallen team fell on. `fingerprintFloor` is how that promise
 * is tested — the same `(dungeonId, floor, runSeed)` triple has to produce
 * an identical fingerprint here, on a second engine, and on a second
 * client, and when it stops doing so `GENERATOR_VERSION` has to move with
 * it (see `floor-purity.spec.ts`).
 *
 * It mirrors `DungeonScene.buildDungeon`'s order deliberately, because the
 * ORDER is part of what is being pinned: the floor seed derives the layout,
 * the gameplay stream is seeded from `gameplaySeedForFloor(floorSeed)`, the trap
 * salt is the raw floor seed, and item/money rolls are drawn during
 * `processGenerationResult`. Buried items follow, from `buryItems` on their
 * own stream off the floor seed, so they move nothing above them. Move any
 * of those and this fingerprint moves, which is exactly the alarm we want.
 *
 * What it deliberately does NOT do is touch Phaser. The enemy ROSTER
 * (species, level, shiny) is rolled from the same gameplay stream inside
 * `EnemySpawner.spawnEnemies`, and their tiles are a pure function of the
 * layout (`selectSpawnTiles` draws no rng) — so the spawn tiles below plus
 * `stream`, the next draws off the floor's stream once the floor's own
 * rolls are spent, pin the enemy layout without dragging a scene, a
 * texture registry or a sprite loader into a determinism test.
 *
 * The wild Pokémon's MOVESETS (EoS's random roll, `rollEosMoveset`) are
 * drawn on a stream of their own per body, off the floor seed and the
 * body's id (`wild-moveset.ts`), so they move no stream above. They are part
 * of what a floor is, and a rescue code promises them, but a real learnset
 * needs @pkmn's async data. So `wildMovesets` rolls one fixed probe learnset
 * on each opening body's stream instead: that pins both the seed derivation
 * and the roll, which is everything a moveset is made of besides the
 * learnset tables themselves.
 *
 * `contentsSalt` is a rescue run's or a resume's (`floor-contents.ts`): the
 * item fields (`items`, `buried`) move with it, and nothing else does: not
 * the layout, not the wild Pokémon's tiles, not `stream` (the roster's
 * draws). Omitted or null is the unsalted floor, the one
 * `floor-purity.spec.ts` pins.
 */
import {
    DungeonGenerator,
    floorHasHiddenStairs,
} from '../app/features/dungeon/lib/dungeon-generator/dungeon-generator';
import type { Tile } from '../app/shared/lib/floor-generator';
import { DungeonStateManager } from '../app/features/dungeon/lib/dungeon-state';
import { floorLootKey } from '../app/shared/lib/items/floor-loot-pool';
import { layBonusWonderTile } from '../app/features/dungeon/lib/floor-dressing';
import { floorContentsSeed } from '../app/features/dungeon/lib/floor-contents';
import { wildMovesetRng } from '../app/features/dungeon/lib/wild-moveset';
import { rollEosMoveset } from '../app/shared/lib/pokemon-data/pmd-learnset';
import { floorSeedFrom, gameplayRng, gameplaySeedForFloor, seedGameplayRng } from '../app/shared/lib/util/rng';
import { BALANCE } from '../app/shared/config/balance.config';
import { dungeonLevel, getDungeonById } from '../app/shared/config/dungeon-registry';
import { trapBandForDl, trapBlocksWayOut, trapPoolForBand } from '../app/shared/config/trap-table';

export interface FloorFingerprint {
    /** FNV-1a over every tile's terrain type and position. */
    terrain: number;
    walkable: number;
    secondary: number;
    /** `"x,y"` of the leader spawn and the staircase, from the generation info. */
    spawn: string;
    stairs: string;
    /** Every stair the floor carries, hidden one included. */
    stairTiles: string;
    /** `"x,y:itemKey:count"` per floor item, in scan order. */
    items: string;
    /** `"x,y:itemKey:count"` per item buried in a wall, in scan order. */
    buried: string;
    /** `"x,y:trapType"` per trap. */
    traps: string;
    monsterHouse: string;
    shop: string;
    /** Tiles the generator flagged for a wild Pokémon. */
    spawnTiles: string;
    /** The next 32 draws of the floor's stream — what the enemy roster rolls on. */
    stream: string;
    /**
     * `PROBE_LEARNSET` rolled by `rollEosMoveset` on each opening body's
     * moveset stream (`enemy-0` … up to `BALANCE.maxEnemiesPerFloor`).
     */
    wildMovesets: string;
}

/**
 * Eight one-letter "moves", one a level: enough overwrites past the fourth
 * slot that the roll's every draw shows in the result.
 */
const PROBE_LEARNSET: readonly (readonly [number, string])[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(
    (move, i) => [i + 1, move] as const,
);

/**
 * `"x,y"` of every tile the generator flagged for a wild Pokémon, in scan
 * order — the same scan `EnemySpawner.getMonsterSpawnLocations` does,
 * repeated here so a determinism test doesn't have to import a module that
 * pulls in Phaser, sprite loading and the stats factory to read a flag.
 */
function monsterSpawnTiles(tiles: Tile[][]): string[] {
    const out: string[] = [];
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            if (tiles[x][y].spawn_or_visibility_flags.f_monster) out.push(`${x},${y}`);
        }
    }
    return out;
}

/** Everything about the floor in one string — readable, for debugging. */
export function fingerprintDigest(print: FloorFingerprint): string {
    return Object.values(print).join('/');
}

/**
 * The digest as one unsigned 32-bit number, which is what a spec can pin as
 * a literal without becoming a wall of coordinates. A hash collision would
 * hide a change, but this is a tripwire on our own refactors, not a defence
 * against someone constructing a floor to match.
 */
export function fingerprintHash(print: FloorFingerprint): number {
    const digest = fingerprintDigest(print);
    let h = 2166136261;
    for (let i = 0; i < digest.length; i++) {
        h = Math.imul(h ^ digest.charCodeAt(i), 16777619);
    }
    return h >>> 0;
}

/**
 * Build `floor` of `dungeonId` from `runSeed` in a fresh generator and a
 * fresh state manager, and describe what came out.
 *
 * Throws on an unknown dungeon id: a fingerprint of "nothing" that silently
 * matched another "nothing" would be the one failure mode this whole file
 * exists to catch.
 */
export function fingerprintFloor(
    dungeonId: string,
    floor: number,
    runSeed: number,
    contentsSalt: number | null = null,
): FloorFingerprint {
    const def = getDungeonById(dungeonId);
    if (!def) throw new Error(`fingerprintFloor: no dungeon "${dungeonId}" in the registry`);
    const dl = dungeonLevel(def.index);

    const floorSeed = floorSeedFrom(runSeed, floor);
    const contentsSeed = floorContentsSeed(floorSeed, contentsSalt);
    const hiddenStairs = floorHasHiddenStairs(floorSeed);
    // Scene order: the trap salt is armed before the layout, because the
    // generator's way-out pass asks it which traps would warp the walker.
    // It draws nothing, so arming it first moves no stream.
    const state = new DungeonStateManager();
    state.setTrapSalt(
        floorSeed,
        trapPoolForBand(trapBandForDl(dl, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)),
    );
    const generated = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        hiddenStairs,
        dungeonLevel: dl,
        // A registry run's floor profile id is its dungeon's id
        // (`DungeonRunService.floorProfileId`), as a rescuer's is.
        floorProfileId: def.id,
        floorNumber: floor,
        dungeon: def,
        trapBlocksWay: (x, y) => trapBlocksWayOut(state.trapTypeAt(x, y)),
    });
    const step = generated.result.generationSteps[generated.result.generationSteps.length - 1];
    const tiles = step.dungeon_data.list_tiles;
    const info = step.dungeon_generation_info;

    // Then the stream, then the pass that spends it on items and money piles.
    seedGameplayRng(gameplaySeedForFloor(floorSeed));
    state.setMoneyLevel(dl, floor);
    // The loot pool's key, as the scene builds it for an active run.
    const lootKey = floorLootKey({
        themeTags: def.themeTags,
        dungeonId: def.id,
        dungeonLevel: dl,
        floor,
    });
    state.processGenerationResult(
        tiles,
        lootKey,
        hiddenStairs && info.hidden_stairs_spawn_x >= 0
            ? { x: info.hidden_stairs_spawn_x, y: info.hidden_stairs_spawn_y }
            : undefined,
    );
    // A salted visit rolls new items onto the same tiles off a stream of
    // its own, as the scene does, leaving the gameplay stream where the
    // seed's items left it.
    if (contentsSalt !== null) state.rerollFloorItems(contentsSeed, lootKey);
    state.buryItems(tiles, contentsSeed);
    // The bonus Wonder Tile, which the scene lays next (before the stall and
    // the seal, neither of which this fingerprint builds). It reads only the
    // generator's flags, so it is part of what a rescue code promises.
    layBonusWonderTile(tiles, state, floorSeed, { x: info.player_spawn_x, y: info.player_spawn_y });

    let terrain = 2166136261;
    let walkable = 0;
    let secondary = 0;
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const type = tiles[x][y].terrain_flags.terrain_type;
            terrain = Math.imul(terrain ^ (type + x * 31 + y * 7), 16777619);
            if (type !== 0) walkable++;
            if (type === 2) secondary++;
        }
    }

    return {
        terrain: terrain >>> 0,
        walkable,
        secondary,
        spawn: `${info.player_spawn_x},${info.player_spawn_y}`,
        stairs: `${info.stairs_spawn_x},${info.stairs_spawn_y}`,
        stairTiles: state
            .getStairLocations()
            .map(s => `${s.x},${s.y}:${s.direction}:${s.hidden ? 'hidden' : 'open'}`)
            .join('|'),
        items: state
            .getItemLocations()
            .map(i => `${i.x},${i.y}:${i.itemKey}:${i.count}`)
            .join('|'),
        buried: state
            .getBuriedItemLocations()
            .map(i => `${i.x},${i.y}:${i.itemKey}:${i.count}`)
            .join('|'),
        traps: state
            .getTrapLocations()
            .map(t => `${t.x},${t.y}:${t.trapType}`)
            .join('|'),
        monsterHouse: state
            .getMonsterHouseTiles()
            .map(t => `${t.x},${t.y}`)
            .join('|'),
        shop: state
            .getShopTiles()
            .map(t => `${t.x},${t.y}`)
            .join('|'),
        spawnTiles: monsterSpawnTiles(tiles).join('|'),
        stream: Array.from({ length: 32 }, () => Math.floor(gameplayRng() * 0x10000).toString(16))
            .join(','),
        wildMovesets: Array.from({ length: BALANCE.maxEnemiesPerFloor }, (_, i) =>
            rollEosMoveset(PROBE_LEARNSET, PROBE_LEARNSET.length, wildMovesetRng(floorSeed, `enemy-${i}`)).join(''),
        ).join('|'),
    };
}
