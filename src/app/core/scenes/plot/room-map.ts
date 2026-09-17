import { BALANCE } from '../../../shared/config/balance.config';
import { PLOT_BGM } from '../../../shared/config/music-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { CELL_PX, cellToWorld } from '../../../shared/lib/home/furniture-draw';
import { cellKey, reachableFrom, roomBlocked, roomDoor } from '../../../shared/lib/home/placement';
import type { Cell, RoomLayout } from '../../../shared/lib/home/placement';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { ColliderSpec, TiledMapJson } from '../district/district-map';

/** Transient geometry only: tier-zero saves still have no editable rooms. */
export function tentRoom(): RoomLayout {
    return { id: 'tent', ...BALANCE.homeTentSize, placed: [] };
}

export function roomColliders(room: RoomLayout): ColliderSpec[] {
    return [...roomBlocked(room)].map(key => {
        const [x, y] = key.split(',').map(Number);
        return { kind: 'rect', x: x * CELL_PX, y: y * CELL_PX, w: CELL_PX, h: CELL_PX };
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

export function roomMap(room: RoomLayout): TiledMapJson {
    return { width: room.w, height: room.h, tilewidth: CELL_PX, tileheight: CELL_PX, layers: [] };
}

export function roomDescriptor(room: RoomLayout): DistrictDescriptor {
    const door = roomDoor(room);
    const spawn = cellToWorld({ x: 0, y: 0 }, door.x, door.y);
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
