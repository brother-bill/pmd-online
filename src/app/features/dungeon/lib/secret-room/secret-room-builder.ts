import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { floorSeedFrom, seedGameplayRng, randInt } from '../../../../shared/lib/util/rng';

/**
 * The secret room — where a hidden staircase leads (doc 30 §1.3).
 *
 * ## Why a treasure room and not a Secret Bazaar
 *
 * EoS hidden stairs lead to one of two places: the Secret Bazaar (four
 * Kecleon-style stalls that heal you, restore PP and sell an escape) or a
 * Secret Room — one sealed chamber, no enemies, floor covered in items.
 * Both are canon; the brief said pick the simpler that still reads as PMD.
 *
 * This is the Secret Room, because the bazaar is not one feature but four:
 * stall NPCs, a price model per service, a shop dialog that works from
 * inside a dungeon, and a money sink that has to be balanced against the
 * town's. The Secret Room needs none of that — it is a floor, and the game
 * already knows how to build, render, walk and loot a floor. It lands the
 * thing the hidden staircase is FOR (a rare, unmistakable reward for
 * exploring) with the machinery that already exists, and leaves the bazaar
 * available later as pure addition rather than a rewrite.
 *
 * ## Shape
 *
 * One rectangular room, wall border, the player in from the west, the exit
 * staircase on the east, and items strewn between the two so that crossing
 * the room IS the reward. No enemies, no traps, no Monster House: it is
 * the one room in the game that is safe, and that contrast is the point.
 *
 * Like `buildDojoArena`, everything derives from `seed`, so every peer in a
 * party (and every replay of the same run) walks into the same room. It
 * OWNS the gameplay rng stream while it runs and does not restore it — the
 * caller re-seeds the floor stream afterwards, exactly as the dojo path does.
 */
export interface SecretRoom {
    tiles: Tile[][];
    /** West-side entry tile. */
    spawn: GridPosition;
    /** East-side exit staircase — back to the expedition. */
    stairs: GridPosition;
    width: number;
    height: number;
    /**
     * A free interior tile the CALLER may put a named item on (doc 30
     * §1.3.3). The treasure room has no use for it — all eight of its items
     * are floor-table rolls — but a sealed chamber's whole point is the one
     * thing that is always in it, and "which tile" is the builder's business
     * rather than the scene's. Null when the footprint left no room.
     */
    treasure: GridPosition | null;
}

/**
 * The footprint and the salt. Defaulted to the treasure room's knobs, so the
 * hidden-staircase caller passes nothing and reads exactly as it did before
 * doc 30 §1.3.3 gave this builder a second customer.
 *
 * The SALT is why this is an option and not just three numbers: a sealed
 * chamber and a treasure room can be reached from the same floor seed, and a
 * shared salt would lay the identical room out twice.
 */
export interface SecretRoomShape {
    width: number;
    height: number;
    items: number;
    salt: number;
}

const TREASURE_ROOM: () => SecretRoomShape = () => ({
    width: BALANCE.secretRoomWidth,
    height: BALANCE.secretRoomHeight,
    items: BALANCE.secretRoomItems,
    salt: 0x53c7e7,
});

function freshTile(): Tile {
    const tile = new Tile();
    tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
    tile.terrain_flags.f_impassable_wall = true;
    tile.room_index = 0xff;
    return tile;
}

export function buildSecretRoom(seed: number, shape?: Partial<SecretRoomShape>): SecretRoom {
    const { width, height, items, salt } = { ...TREASURE_ROOM(), ...shape };
    // Own the stream for the duration — see the class comment
    seedGameplayRng(floorSeedFrom(seed, salt));

    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles[x] = [];
        for (let y = 0; y < height; y++) {
            const tile = freshTile();
            if (x >= 1 && x <= width - 2 && y >= 1 && y <= height - 2) {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.terrain_flags.f_impassable_wall = false;
                tile.room_index = 0;
            }
            tiles[x][y] = tile;
        }
    }

    const midY = Math.floor(height / 2);
    const spawn: GridPosition = { x: 1, y: midY };
    const stairs: GridPosition = { x: width - 2, y: midY };
    const stairsTile = tiles[stairs.x][stairs.y];
    stairsTile.spawn_or_visibility_flags.f_stairs = true;
    stairsTile.terrain_flags.f_stairs = true;

    // Items on distinct interior tiles, never on the entry or the exit.
    // Rejection sampling over the free tiles rather than a shuffle: the
    // room is 11×7, so the draw count is small and this keeps the rng
    // consumption a simple function of secretRoomItems.
    const free: GridPosition[] = [];
    for (let x = 1; x <= width - 2; x++) {
        for (let y = 1; y <= height - 2; y++) {
            if (x === spawn.x && y === spawn.y) continue;
            if (x === stairs.x && y === stairs.y) continue;
            free.push({ x, y });
        }
    }
    const wanted = Math.min(items, free.length);
    for (let i = 0; i < wanted; i++) {
        // Fisher-Yates prefix: one draw per item, no retries, so the stream
        // position after this depends only on `wanted`
        const pick = i + randInt(free.length - i);
        [free[i], free[pick]] = [free[pick], free[i]];
        tiles[free[i].x][free[i].y].spawn_or_visibility_flags.f_item = true;
    }

    // The next tile the shuffle would have dealt, which is therefore not one
    // of the rolled item tiles — no extra draw, and no tile holding two
    // items (see `SecretRoom.treasure`).
    const treasure = wanted < free.length ? free[wanted] : null;

    return { tiles, spawn, stairs, width, height, treasure };
}
