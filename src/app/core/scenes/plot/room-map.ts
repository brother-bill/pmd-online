import { BALANCE } from '../../../shared/config/balance.config';
import { PLOT_BGM } from '../../../shared/config/music-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { CELL_PX, WALL_FACE_PX, cellToWorld } from '../../../shared/lib/home/furniture-draw';
import type { RoomOrigin } from '../../../shared/lib/home/furniture-draw';
import { cellKey, reachableFrom, roomBlocked, roomDoor } from '../../../shared/lib/home/placement';
import type { Cell, RoomLayout } from '../../../shared/lib/home/placement';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { ColliderSpec, TiledMapJson } from '../district/district-map';

/**
 * Where cell (0,0) of the room sits in the room scene's world (ticket #1583).
 *
 * One row down from the top of the map: the back wall draws as a
 * `WALL_FACE_PX` face — row 0 and the row above it — and the camera's bounds
 * start at world y 0, so a room drawn from the map's corner had the top half
 * of its own wall outside the picture. Everything that turns a cell into a
 * world point in that scene (the map, the colliders, the spawn, the physics
 * bounds, the set itself) goes through this one value.
 */
export const ROOM_ORIGIN: Readonly<RoomOrigin> = { x: 0, y: WALL_FACE_PX - CELL_PX };

/** Map rows above the room's own: the part of the wall face over row 0. */
const FACE_ROWS_ABOVE = ROOM_ORIGIN.y / CELL_PX;

/** Transient geometry only: tier-zero saves still have no editable rooms. */
export function tentRoom(): RoomLayout {
    return { id: 'tent', ...BALANCE.homeTentSize, placed: [] };
}

export function roomColliders(room: RoomLayout): ColliderSpec[] {
    return [...roomBlocked(room)].map(key => {
        const [x, y] = key.split(',').map(Number);
        const world = cellToWorld(ROOM_ORIGIN, x, y);
        return { kind: 'rect', x: world.x, y: world.y, w: CELL_PX, h: CELL_PX };
    });
}

/** A live furniture edit cannot leave the walker inside a cupboard. */
export function safeRoomCell(room: RoomLayout, wanted: Cell): Cell {
    const door = roomDoor(room);
    const reachable = reachableFrom(room, roomBlocked(room), door);
    return reachable.has(cellKey(wanted.x, wanted.y)) ? wanted : door;
}

export function atRoomDoor(room: RoomLayout, cell: Cell): boolean {
    const door = roomDoor(room);
    return cell.x === door.x && cell.y === door.y;
}

/** The room's map: its own cells, plus the wall face's rows above row 0. */
export function roomMap(room: RoomLayout): TiledMapJson {
    return {
        width: room.w,
        height: room.h + FACE_ROWS_ABOVE,
        tilewidth: CELL_PX,
        tileheight: CELL_PX,
        layers: [],
    };
}

/**
 * Where the walker may go, in world px: every floor row, never the wall row
 * (row 0, which `roomBlocked` refuses anyway) nor the face above it.
 */
export function roomWalkBounds(room: Pick<RoomLayout, 'w' | 'h'>): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const firstFloor = cellToWorld(ROOM_ORIGIN, 0, 1);
    return {
        x: firstFloor.x,
        y: firstFloor.y,
        width: room.w * CELL_PX,
        height: (room.h - 1) * CELL_PX,
    };
}

/** The camera's bounds: the whole map, wall face included. */
export function roomCameraBounds(room: Pick<RoomLayout, 'w' | 'h'>): {
    width: number;
    height: number;
} {
    return { width: room.w * CELL_PX, height: (room.h + FACE_ROWS_ABOVE) * CELL_PX };
}

export function roomDescriptor(room: RoomLayout): DistrictDescriptor {
    const door = roomDoor(room);
    const spawn = cellToWorld(ROOM_ORIGIN, door.x, door.y);
    return {
        key: Scenes.HomeRoom,
        // roomMap is inserted into the cache before district asset resolution.
        mapJson: '',
        zoom: BALANCE.homeRoomZoom,
        bgm: PLOT_BGM,
        presence: 'plot',
        stationsOnMap: false,
        spawnDefault: { x: spawn.x + CELL_PX / 2, y: spawn.y + CELL_PX / 2 },
        exits: {},
    };
}
