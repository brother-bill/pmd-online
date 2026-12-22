import { BALANCE } from '../../../../shared/config/balance.config';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { manhattan } from '../../../../shared/lib/grid/grid-util';
import {
    isGroundTile,
    stairsGroundRegion,
    type GridPoint,
    type StairStart,
} from '../dungeon-generator/floor-reachability';
import type { MissionTileState } from './mission-tile';

/** `Tile.room_index` of a hallway cell. */
const HALLWAY = 0xff;

/** The fewest tiles a room needs: the outlaw's own, and one for each of its gang. */
const MIN_ROOM_TILES = 1 + BALANCE.monsterHouseWaveSize;

export interface OutlawRoomFloor {
    /** The generated floor, x-major (`dungeon_data.list_tiles`). */
    tiles: Tile[][];
    /** The tile the job drew (`pickMissionTile`). */
    drawn: GridPoint;
    /** The leader's seeded spawn, the party's shared one: its room is no ambush. */
    anchor: GridPoint;
    /** The floor's staircases (`getStairLocations`). */
    stairs: readonly StairStart[];
    /** The Monster House the floor already has (`getMonsterHouseTiles`), or none. */
    house: readonly GridPoint[];
    tileState: (x: number, y: number) => MissionTileState | undefined;
    /** Tiles other outlaws of this floor were staged on (`x,y`). */
    taken?: ReadonlySet<string>;
}

export interface OutlawRoom {
    /** Where the outlaw stands. */
    at: GridPoint;
    /** The room the ambush drops in: the floor's own house when it has one. */
    tiles: GridPoint[];
}

/**
 * The room a monster house outlaw waits in (#7152): the ambush drops on
 * whoever enters it.
 *
 * The floor's own Monster House when the generator built one, else the drawn
 * tile's room. A tile drawn in a hallway, in the room the leader starts in or
 * in a Kecleon shop takes the nearest other room instead, "nearest" being
 * the first of the closest tiles in an x, then y scan. Null when no room
 * fits; the caller then stages an ordinary outlaw on the drawn tile.
 *
 * Only ground a walker can reach the stairs from counts, as in
 * `pickMissionTile`. The outlaw keeps the drawn tile when it is in the room,
 * and otherwise stands clear of stairs, items, traps, mission clients and the
 * tiles the floor's wild Pokémon start on.
 *
 * Reads the seeded floor only, never a body on the board, and draws nothing:
 * every client of a party finds the same room and the same tile.
 */
export function outlawRoom(floor: OutlawRoomFloor): OutlawRoom | null {
    const { tiles, drawn, anchor } = floor;
    const reachable = stairsGroundRegion(
        tiles.length,
        (x, y) => isGroundTile(tiles, x, y),
        floor.stairs,
    );
    const standable = ({ x, y }: GridPoint) =>
        isGroundTile(tiles, x, y) && (!reachable || reachable.has(x, y));

    const free = (at: GridPoint) => {
        if (!standable(at) || floor.taken?.has(`${at.x},${at.y}`)) return false;
        if (at.x === drawn.x && at.y === drawn.y) return true;
        const state = floor.tileState(at.x, at.y);
        return (
            !state?.hasStairs &&
            !state?.hasItem &&
            !state?.hasTrap &&
            !state?.hasMissionClient &&
            !tiles[at.x][at.y].spawn_or_visibility_flags.f_monster
        );
    };
    const nearestFree = (room: readonly GridPoint[]): GridPoint | null => {
        let best: GridPoint | null = null;
        for (const at of room) {
            if (best && manhattan(at, drawn) >= manhattan(best, drawn)) continue;
            if (free(at)) best = at;
        }
        return best;
    };

    if (floor.house.length > 0) {
        const at = nearestFree(floor.house);
        return at && { at, tiles: [...floor.house] };
    }

    const rooms = new Map<number, GridPoint[]>();
    const barred = new Set([HALLWAY, tiles[anchor.x]?.[anchor.y]?.room_index]);
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const tile = tiles[x][y];
            if (tile.terrain_flags.f_in_kecleon_shop) barred.add(tile.room_index);
            // Nobody drops onto a staircase.
            if (!standable({ x, y }) || floor.tileState(x, y)?.hasStairs) continue;
            const room = rooms.get(tile.room_index);
            if (room) room.push({ x, y });
            else rooms.set(tile.room_index, [{ x, y }]);
        }
    }
    for (const [index, room] of rooms) {
        if (barred.has(index) || room.length < MIN_ROOM_TILES) rooms.delete(index);
    }

    const own = rooms.get(tiles[drawn.x]?.[drawn.y]?.room_index);
    const ownAt = own && nearestFree(own);
    if (ownAt) return { at: ownAt, tiles: own };

    // One scan over every room left, so a tie goes to the same tile everywhere.
    const at = nearestFree(
        [...rooms.values()].flat().sort((a, b) => a.x - b.x || a.y - b.y),
    );
    return at && { at, tiles: rooms.get(tiles[at.x][at.y].room_index)! };
}
