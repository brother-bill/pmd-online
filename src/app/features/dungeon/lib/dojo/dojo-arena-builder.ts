import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chance, floorSeedFrom, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import type { DojoRuleset } from '../../../../shared/config/dojo/dojo.config';

/**
 * The fair arena — sibling of `buildBossArena` (boss/boss-arena-builder.ts).
 *
 * A boss arena is deliberately UNFAIR: the player walks in from the south
 * and the guardian owns the north. A dojo arena is the opposite promise. It
 * is **mirror-symmetric about its vertical centre line**, so whatever cover,
 * water and traps one side gets, the other side gets the reflection of —
 * pixel for pixel. Neither corner of the mat is a better corner. That is
 * what makes a dojo result mean something, and it is why this is a builder
 * of its own rather than a flag on the boss one.
 *
 * Everything is derived from `seed`, so every client of a bout (and every
 * replay of one) lays out the same mat.
 *
 * ## RNG ownership
 *
 * This function OWNS the gameplay rng stream while it runs: each attempt
 * seeds it from `floorSeedFrom(seed, attempt)` and rolls through the
 * canonical `chance()` helper. It does NOT restore the previous stream —
 * exactly like `DungeonGenerator.generateReachableFloor`, whose caller
 * re-seeds afterwards. Callers that need a floor stream must seed AFTER
 * building (the dungeon scene's dojo path does).
 */

export interface DojoArena {
    tiles: Tile[][];
    /** West-edge spawn slots, north to south. Slot 0 is the entrant's. */
    westSpawns: GridPosition[];
    /** East-edge spawn slots — the exact mirror of `westSpawns`. */
    eastSpawns: GridPosition[];
    width: number;
    height: number;
    /**
     * Layouts built before one passed the reachability guard (1 = the first
     * attempt was fine). Pinned by the golden: it is the cheapest possible
     * canary that a hazard-density change altered every arena in the game.
     */
    attempts: number;
    /**
     * True when even `dojoArenaMaxAttempts` layouts failed and the builder
     * cleared the centre lane by hand. Symmetric repair, so the fairness
     * promise survives the repair — see `clearCentreLane`.
     */
    carved: boolean;
}

/** Arena footprint by head-count — bodies on the mat, not teams. */
export function dojoArenaSize(headCount: number): { width: number; height: number } {
    if (headCount <= 2) return { width: 13, height: 11 };
    if (headCount <= 4) return { width: 17, height: 13 };
    return { width: 21, height: 15 };
}

/**
 * Spawn slots per side. The worst case a bout can ask for is one entrant
 * against everyone else, so each edge column offers `headCount - 1` slots
 * and a one-on-one still gets its single centred tile. Unused slots cost
 * nothing — they are ordinary floor.
 */
function slotsPerSide(headCount: number): number {
    return Math.max(1, headCount - 1);
}

function freshTile(): Tile {
    const tile = new Tile();
    tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
    return tile;
}

/** Evenly spaced rows down the interior, north to south. */
function spawnRows(height: number, slots: number): number[] {
    const top = 1;
    const bottom = height - 2;
    if (slots === 1) return [Math.floor((top + bottom) / 2)];
    const span = bottom - top;
    const rows: number[] = [];
    for (let i = 0; i < slots; i++) {
        rows.push(top + Math.round((span * i) / (slots - 1)));
    }
    return rows;
}

/**
 * Last-resort symmetric repair, the dojo's answer to `carveGroundPath`.
 * Clearing the middle ROW to plain ground reconnects both edge columns
 * across the whole width, and a full-width row is its own mirror image —
 * so unlike an L-shaped carve it cannot tilt the arena toward one side.
 */
function clearCentreLane(tiles: Tile[][], width: number, height: number): void {
    const y = Math.floor(height / 2);
    for (let x = 1; x <= width - 2; x++) {
        const tile = tiles[x][y];
        tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        tile.terrain_flags.f_impassable_wall = false;
        tile.spawn_or_visibility_flags.f_trap = false;
        tile.spawn_or_visibility_flags.f_special_tile = false;
        tile.room_index = 0;
    }
}

/** One layout attempt. The gameplay rng must already be seeded for it. */
function layout(
    width: number,
    height: number,
    slots: number,
    ruleset: DojoRuleset,
): { tiles: Tile[][]; westSpawns: GridPosition[]; eastSpawns: GridPosition[] } {
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles[x] = [];
        for (let y = 0; y < height; y++) {
            const tile = freshTile();
            const inRoom = x >= 1 && x <= width - 2 && y >= 1 && y <= height - 2;
            if (inRoom) {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.room_index = 0;
            } else {
                // Border only — interior pillars stay breakable, so an
                // Absolute Mover fighter keeps its identity on the mat.
                tile.terrain_flags.f_impassable_wall = true;
            }
            tiles[x][y] = tile;
        }
    }

    // Column 1 is the spawn column and column 2 its breathing room: never
    // featured, so nobody starts the bout walled in or standing in water.
    // The centre column is left clear too — it is its own mirror image, and
    // a feature there would have to be symmetric with itself.
    const centreX = (width - 1) / 2;
    for (let x = 3; x < centreX; x++) {
        for (let y = 1; y <= height - 2; y++) {
            const tile = tiles[x][y];
            if (ruleset.pillars && chance(BALANCE.dojoArenaPillarChance)) {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
                tile.room_index = 0xff;
                continue;
            }
            if (ruleset.water && chance(BALANCE.dojoArenaWaterChance)) {
                // Written straight onto terrain_type: the generator's
                // secondary-terrain pass is disabled and irrelevant here,
                // and traversal reads terrain (terrain-traversal.ts), so a
                // Water/Flying/Ghost fighter crosses these and a grounded
                // one walks around — exactly as in a dungeon.
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_SECONDARY;
                continue;
            }
            if (ruleset.traps && chance(BALANCE.dojoArenaTrapChance)) {
                tile.spawn_or_visibility_flags.f_trap = true;
                tile.spawn_or_visibility_flags.f_special_tile = true;
            }
        }
    }

    // Mirror the featured half onto the other one. Copying FIELDS (not the
    // Tile object) keeps the two halves independent instances, so runtime
    // mutation of one tile can never ghost onto its reflection.
    for (let x = 3; x < centreX; x++) {
        const mirrorX = width - 1 - x;
        for (let y = 1; y <= height - 2; y++) {
            const source = tiles[x][y];
            const target = tiles[mirrorX][y];
            target.terrain_flags.terrain_type = source.terrain_flags.terrain_type;
            target.room_index = source.room_index;
            target.spawn_or_visibility_flags.f_trap = source.spawn_or_visibility_flags.f_trap;
            target.spawn_or_visibility_flags.f_special_tile =
                source.spawn_or_visibility_flags.f_special_tile;
        }
    }

    const rows = spawnRows(height, slots);
    const westSpawns = rows.map(y => ({ x: 1, y }));
    const eastSpawns = rows.map(y => ({ x: width - 2, y }));
    return { tiles, westSpawns, eastSpawns };
}

/**
 * Build the arena for a bout. `headCount` is bodies on the mat (entrant +
 * opponents); `ruleset` decides which hazards are allowed.
 *
 * No stairs, no items, no monster house — a dojo bout ends when one side is
 * down, and there is nothing else in the room to find.
 */
export function buildDojoArena(seed: number, headCount: number, ruleset: DojoRuleset): DojoArena {
    const { width, height } = dojoArenaSize(headCount);
    const slots = slotsPerSide(headCount);

    let attempts = 1;
    seedGameplayRng(floorSeedFrom(seed, attempts));
    let built = layout(width, height, slots, ruleset);
    while (!allSpawnsConnected(built) && attempts < BALANCE.dojoArenaMaxAttempts) {
        attempts++;
        seedGameplayRng(floorSeedFrom(seed, attempts));
        built = layout(width, height, slots, ruleset);
    }

    let carved = false;
    if (!allSpawnsConnected(built)) {
        clearCentreLane(built.tiles, width, height);
        carved = true;
    }

    return { ...built, width, height, attempts, carved };
}

/**
 * Every spawn slot must reach every other one on foot — grounded, plain
 * ground only, the same conservative predicate `floor-reachability.ts`
 * applies to stairs and for the same reason: the arena is built from a
 * shared seed for fighters whose traversal differs, so the guarantee has to
 * hold for the fighter who can do least.
 */
function allSpawnsConnected(built: {
    tiles: Tile[][];
    westSpawns: GridPosition[];
    eastSpawns: GridPosition[];
}): boolean {
    const all = [...built.westSpawns, ...built.eastSpawns];
    const from = all[0];
    return all.every(to => isReachableOnFoot(built.tiles, from, to));
}
