import type { Tile } from '../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../shared/types/grid';

/**
 * Where a floor's story object stands (R81, owner: "The gray patch should be
 * in the room where the stairs are so a player is guaranteed to come across
 * it"). Every story object a floor needs for the plot
 * (`STORY_FLOOR_OBJECTS`, `story-floor-encounters.config.ts`) stands in the
 * room of the floor's real exit, because every player heading down walks
 * into that room. That holds when the exit shares the spawn room too: the
 * object then stands in the room the player starts in.
 *
 * Everything here reads the generator's own output (`list_tiles` and
 * `dungeon_generation_info`), never a client's entity grid, and draws no
 * RNG, so every client of a party picks the same room and tile from the
 * same floor and no floor pin moves.
 */

/** The generator's word on the floor: the leader's spawn and the one real exit. */
export interface FloorSpawnInfo {
    player_spawn_x: number;
    player_spawn_y: number;
    stairs_spawn_x: number;
    stairs_spawn_y: number;
}

/** A stair as the floor state lists it. */
export interface FloorStair {
    x: number;
    y: number;
    hidden: boolean;
    sealed: boolean;
}

/** Room indexes from 0xf0 up are corridors and the generator's own markers. */
const FIRST_NON_ROOM = 0xf0;

export function isRoomIndex(room: number): boolean {
    return room >= 0 && room < FIRST_NON_ROOM;
}

/**
 * The floor's real exit: the generator's `stairs_spawn_x/y`. The floor
 * state's stair list mixes the real stairs with a hidden staircase
 * (`hiddenStairsChance`) and a sealed one (doc 30 §1.3.3), in column order,
 * so its first entry can be either of those. Only with no generator word
 * (a floor built without one) does the first open, unsealed stair stand in.
 */
export function floorExit(info: FloorSpawnInfo | null | undefined, stairs: readonly FloorStair[]): GridPosition | null {
    if (info && info.stairs_spawn_x >= 0 && info.stairs_spawn_y >= 0) {
        return { x: info.stairs_spawn_x, y: info.stairs_spawn_y };
    }
    const open = stairs.find(stair => !stair.hidden && !stair.sealed);
    return open ? { x: open.x, y: open.y } : null;
}

/** The room a story object stands in, and how it relates to the exit and the spawn. */
export interface StoryObjectRoom {
    room: number;
    /** The room holds the floor's real exit (the rule; false only on a fallback). */
    stairsRoom: boolean;
    /** The player starts in this room. */
    spawnRoom: boolean;
}

/**
 * Pick the story object's room: the exit's room, whether or not the spawn
 * shares it. Only when the exit is in no room at all (none on the floor, or
 * in a corridor) does it fall back to the lowest room index that is not the
 * spawn room. Null when the floor has no room to give.
 */
export function storyObjectRoom(
    roomIndexAt: (pos: GridPosition) => number,
    spawn: GridPosition,
    floorSize: { width: number; height: number },
    exit: GridPosition | null,
): StoryObjectRoom | null {
    const spawnRoom = roomIndexAt(spawn);
    if (exit) {
        const room = roomIndexAt(exit);
        if (isRoomIndex(room)) return { room, stairsRoom: true, spawnRoom: room === spawnRoom };
    }
    let best: number | null = null;
    for (let x = 0; x < floorSize.width; x++) {
        for (let y = 0; y < floorSize.height; y++) {
            const room = roomIndexAt({ x, y });
            if (!isRoomIndex(room) || room === spawnRoom) continue;
            if (best === null || room < best) best = room;
        }
    }
    return best === null ? null : { room: best, stairsRoom: false, spawnRoom: false };
}

/** What a story object's tile may not be, beyond the generator's own flags. */
export interface StoryTileClaims {
    /** `"x,y"` tiles the floor already gave away after generation (a sealed stair, the shop, a mission client). */
    claimed?: ReadonlySet<string>;
    /** Where the party stands as the floor opens (the seeded spawn and its ring): each tile and its neighbors are where allies walk in. */
    party?: readonly GridPosition[];
}

const key = (x: number, y: number) => `${x},${y}`;

/**
 * Every plain floor tile of `room` a story object may stand on, nearest the
 * exit first, ties broken by x then y. Never a tile the generator flagged
 * (stairs, an item, a trap, a wild Pokémon's spawn), nor a claimed one,
 * nor the party's opening tiles or the ring around them, where allies walk
 * in, which matters once the exit shares the spawn room. If those rules
 * leave nothing, the ring is given back before the room is given up. The
 * caller takes the first tile nothing local stands on, which on a fresh
 * floor is the first.
 */
export function storyObjectTiles(
    tiles: readonly (readonly Tile[])[],
    room: number,
    exit: GridPosition | null,
    claims: StoryTileClaims = {},
): GridPosition[] {
    const halo = new Set<string>();
    for (const at of claims.party ?? []) {
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) halo.add(key(at.x + dx, at.y + dy));
        }
    }
    const strict: GridPosition[] = [];
    const relaxed: GridPosition[] = [];
    for (let x = 0; x < tiles.length; x++) {
        const column = tiles[x];
        for (let y = 0; y < column.length; y++) {
            const tile = column[y];
            if (tile.room_index !== room || tile.terrain_flags.terrain_type !== 1) continue;
            const flags = tile.spawn_or_visibility_flags;
            if (flags.f_stairs || flags.f_item || flags.f_trap || flags.f_monster) continue;
            if (exit && exit.x === x && exit.y === y) continue;
            const at = key(x, y);
            if (claims.claimed?.has(at)) continue;
            relaxed.push({ x, y });
            if (!halo.has(at)) strict.push({ x, y });
        }
    }
    const pool = strict.length > 0 ? strict : relaxed;
    const near = exit ?? pool[0];
    if (!near) return [];
    const dist = (p: GridPosition) => Math.abs(p.x - near.x) + Math.abs(p.y - near.y);
    return pool.sort((a, b) => dist(a) - dist(b) || a.x - b.x || a.y - b.y);
}
