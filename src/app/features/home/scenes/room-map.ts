import { BALANCE } from '../../../shared/config/balance.config';
import { PLOT_BGM } from '../../../shared/config/music-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { CELL_PX, WALL_FACE_PX, cellToWorld } from '../../../shared/lib/home-draw/furniture-draw';
import type { RoomOrigin } from '../../../shared/lib/home-draw/furniture-draw';
import {
    BACK_ROOM_ID,
    MAIN_ROOM_ID,
    backRoomDoorCells,
    cellKey,
    reachableFrom,
    roomBlocked,
    roomDoor,
} from '../../../shared/lib/home-layout/placement';
import type { Cell, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { DistrictDescriptor } from '../../../core/scenes/district-kit/district-descriptor';
import type { ColliderSpec, TiledMapJson } from '../../../core/scenes/district-kit/district-map';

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

/** One step off the front door's cell: to either side of it, or in front. */
export function besideRoomDoor(room: RoomLayout, cell: Cell): boolean {
    const door = roomDoor(room);
    return Math.abs(cell.x - door.x) + Math.abs(cell.y - door.y) === 1;
}

/**
 * A door from one room of the house to another (owner playtest 2026-11-21:
 * the back room is a door you walk into, and the front door only ever
 * leads outside). Read off the rooms on screen, so a visitor's copy of a
 * host's house has the same doors as the host's own.
 *
 *  - `at`: the cell the walker stands on to go through, and `intent` the
 *    way they walk into it there. The main room's door is in its back wall
 *    (`backRoomDoorCells`): the step in front of it, walking up. The back
 *    room's is its own `roomDoor`, walking down.
 *  - `wall`: the back-wall cell the main room's door is drawn on, which a
 *    tap in 3D can land on; absent for the back room's.
 *  - `to`: the room it leads to; `arrive` the cell the walker comes in on
 *    there, facing `face` — the other side of the same door.
 */
export interface InnerDoor {
    readonly at: Cell;
    readonly intent: 'up' | 'down';
    readonly wall?: Cell;
    readonly to: string;
    readonly arrive: Cell;
    readonly face: 'up' | 'down';
}

/** Does this house have both rooms an inner door joins? */
export function houseHasBackRoom(rooms: readonly Pick<RoomLayout, 'id'>[]): boolean {
    return rooms.some(room => room.id === MAIN_ROOM_ID) && rooms.some(room => room.id === BACK_ROOM_ID);
}

/** The door between the main room and the back room in `room`, or null: none without both rooms. */
export function innerDoorOf(room: Pick<RoomLayout, 'id' | 'w' | 'h'>, rooms: readonly Pick<RoomLayout, 'id' | 'w' | 'h'>[]): InnerDoor | null {
    const main = rooms.find(candidate => candidate.id === MAIN_ROOM_ID);
    const back = rooms.find(candidate => candidate.id === BACK_ROOM_ID);
    if (!main || !back) return null;
    if (room.id === MAIN_ROOM_ID) {
        const door = backRoomDoorCells(room);
        return { at: door.threshold, intent: 'up', wall: door.wall, to: BACK_ROOM_ID, arrive: roomDoor(back), face: 'up' };
    }
    if (room.id === BACK_ROOM_ID) {
        return { at: roomDoor(room), intent: 'down', to: MAIN_ROOM_ID, arrive: backRoomDoorCells(main).threshold, face: 'down' };
    }
    return null;
}

/** Is `cell` where a tap or a step goes through `door`: its step, or the wall cell it is drawn on? */
export function onInnerDoor(door: InnerDoor, cell: Cell): boolean {
    const same = (a: Cell, b: Cell) => Math.floor(a.x) === b.x && Math.floor(a.y) === b.y;
    return same(cell, door.at) || (!!door.wall && same(cell, door.wall));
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
