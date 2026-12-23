import { describe, expect, it } from 'vitest';
import {
    ROOM_ORIGIN,
    roomCameraBounds,
    roomColliders,
    roomMap,
    roomWalkBounds,
    safeRoomCell,
    atRoomDoor,
    besideRoomDoor,
    houseHasBackRoom,
    innerDoorOf,
    onInnerDoor,
    roomDescriptor,
} from './room-map';
import { CELL_PX, WALL_FACE_PX, cellToWorld, worldToCell } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, roomBlocked, roomDoor, tentRoom } from '../../../shared/lib/home-layout/placement';
import type { RoomLayout, PlacedItem } from '../../../shared/lib/home-layout/placement';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { YARD_PLOTS } from '../../../shared/config/home/yard-plots.config';
import { clampCenterToRoom } from '../../../shared/lib/rendering/room-camera-bounds';

function placed(id: string, x: number, y: number, rot: 0 | 1 = 0): PlacedItem {
    return { instanceId: id, furnitureId: id, x, y, rot, layer: getFurnitureDef(id)!.layer };
}
const saved: RoomLayout = { id: 'main', w: 12, h: 8, placed: [
    placed('bed', 1, 1, 1), placed('chair_wood', 7, 4), placed('rug_round', 4, 3),
] };

describe('saved bases become walkable rooms', () => {
    it('uses saved dimensions and placements without mutating the save', () => {
        const before = structuredClone(saved);
        const map = roomMap(saved);
        const descriptor = roomDescriptor(saved);
        expect(map.width * map.tilewidth).toBe(saved.w * CELL_PX);
        // The room's rows, plus the wall face's row above row 0 (#1583).
        expect(map.height * map.tileheight).toBe(saved.h * CELL_PX + ROOM_ORIGIN.y);
        expect(descriptor.key).toBe(Scenes.HomeRoom);
        // The door cell (5, 7), one row further down than before the shift.
        expect(descriptor.spawnDefault).toEqual({ x: 88, y: 136 });
        roomColliders(saved);
        expect(saved).toEqual(before);
    });

    it('makes exactly the validator’s blocked cells solid, including rotated furniture', () => {
        const blocked = roomBlocked(saved);
        const colliders = roomColliders(saved);
        expect(colliders).toHaveLength(blocked.size);
        for (const collider of colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            const cell = worldToCell(ROOM_ORIGIN, collider.x, collider.y);
            expect(blocked.has(`${cell.x},${cell.y}`)).toBe(true);
            expect(collider.w).toBe(CELL_PX);
        }
        expect(blocked.has('3,2')).toBe(true);
        expect(blocked.has('4,3')).toBe(false);
    });

    it('walls off every cell a piece off the grid overlaps (doc 73 H1)', () => {
        // A 1×1 chair at (2.5, 3.5) reaches into four cells; the walker
        // meets a wall on each, as the door-path rule already assumes.
        const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [{ ...placed('chair_wood', 0, 0), x: 2.5, y: 3.5 }] };
        const solid = roomColliders(room)
            .filter(c => c.kind === 'rect' && c.y > ROOM_ORIGIN.y)
            .map(c => c.kind === 'rect' ? worldToCell(ROOM_ORIGIN, c.x, c.y) : null);
        expect(solid).toEqual(expect.arrayContaining([{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }]));
        expect(solid).toHaveLength(4);
        expect(safeRoomCell(room, { x: 3, y: 4 })).toEqual(roomDoor(room));
    });

    it('preserves free positions and rescues walkers trapped by live edits', () => {
        expect(safeRoomCell(saved, { x: 5, y: 5 })).toEqual({ x: 5, y: 5 });
        expect(safeRoomCell(saved, { x: 7, y: 4 })).toEqual(roomDoor(saved));
        expect(safeRoomCell(saved, { x: 20, y: 20 })).toEqual(roomDoor(saved));
        const sealed: RoomLayout = { id: 'main', w: 8, h: 6, placed: [
            placed('table', 0, 2), placed('table', 2, 2),
            placed('table', 4, 2), placed('table', 6, 2),
        ] };
        expect(safeRoomCell(sealed, { x: 1, y: 1 })).toEqual(roomDoor(sealed));
    });

    it('offers the exit at the threshold, never on arbitrary empty floor', () => {
        for (const shapes of BALANCE.homeRoomsByTier) {
            for (const [w, h] of shapes) {
                const room: RoomLayout = { id: 'main', w, h, placed: [] };
                expect(atRoomDoor(room, roomDoor(room))).toBe(true);
                expect(atRoomDoor(room, { x: 1, y: 1 })).toBe(false);
                const door = roomDoor(room);
                expect(besideRoomDoor(room, { x: door.x - 1, y: door.y })).toBe(true);
                expect(besideRoomDoor(room, { x: door.x, y: door.y - 1 })).toBe(true);
                expect(besideRoomDoor(room, { x: door.x + 1, y: door.y - 1 })).toBe(false);
            }
        }
    });

    it('gives tier-zero saves transient geometry without granting furniture', () => {
        const room = tentRoom();
        expect(room.placed).toEqual([]);
        expect(safeRoomCell(room, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
        room.placed.push(placed('chair_wood', 1, 1));
        expect(tentRoom().placed).toEqual([]);
    });

    it('shifts the whole room one row down, so the wall face is inside the camera (#1583)', () => {
        // The face is row 0 plus the row above it, and the camera's bounds
        // start at y 0: cell (0,0) has to sit one row down for the top half
        // of the wall to be on screen at all.
        expect(ROOM_ORIGIN).toEqual({ x: 0, y: WALL_FACE_PX - CELL_PX });
        expect(ROOM_ORIGIN.y).toBe(CELL_PX);

        // Colliders: the wall row's cells are at world y 16, not 0.
        const wallRow = roomColliders(saved).filter(c => c.kind === 'rect' && c.y === ROOM_ORIGIN.y);
        expect(wallRow).toHaveLength(saved.w);

        // Spawn: the middle of the door cell, through the same origin.
        const door = roomDoor(saved);
        const doorWorld = cellToWorld(ROOM_ORIGIN, door.x, door.y);
        expect(roomDescriptor(saved).spawnDefault).toEqual({
            x: doorWorld.x + CELL_PX / 2,
            y: doorWorld.y + CELL_PX / 2,
        });

        // Physics: every floor row and nothing above it — not row 0, not the face.
        expect(roomWalkBounds(saved)).toEqual({
            x: 0,
            y: ROOM_ORIGIN.y + CELL_PX,
            width: saved.w * CELL_PX,
            height: (saved.h - 1) * CELL_PX,
        });
        const walk = roomWalkBounds(saved);
        expect(walk.y + walk.height).toBe(doorWorld.y + CELL_PX);

        // Camera: the whole face, from world y 0 to the bottom of the room —
        // exactly the map, so the district base and the room agree.
        const camera = roomCameraBounds(saved);
        const map = roomMap(saved);
        expect(camera).toEqual({ width: map.width * CELL_PX, height: map.height * CELL_PX });
        expect(cellToWorld(ROOM_ORIGIN, 0, 1).y - WALL_FACE_PX).toBe(0);
        expect(camera.height).toBe(doorWorld.y + CELL_PX);
    });
});

describe('the door between the main room and the back room (owner playtest 2026-11-21)', () => {
    const main: RoomLayout = { id: 'main', w: 12, h: 8, placed: [] };
    const back: RoomLayout = { id: 'ext', w: 8, h: 6, placed: [] };
    const yard: RoomLayout = { id: 'yard', w: 9, h: 9, placed: [] };

    it('the main room walks up through its back wall into the back room, at the back room\'s own door', () => {
        const door = innerDoorOf(main, [main, back, yard]);
        expect(door).toEqual({
            at: { x: 9, y: 1 }, intent: 'up', wall: { x: 9, y: 0 },
            to: 'ext', arrive: roomDoor(back), face: 'up',
        });
    });

    it('the back room walks down out of its own door onto the main room\'s step, facing back in', () => {
        const door = innerDoorOf(back, [main, back, yard]);
        expect(door).toEqual({ at: roomDoor(back), intent: 'down', to: 'main', arrive: { x: 9, y: 1 }, face: 'down' });
        expect(door?.wall).toBeUndefined();
    });

    it('there is none without both rooms, and none in the yard or the tent', () => {
        expect(houseHasBackRoom([main, yard])).toBe(false);
        expect(innerDoorOf(main, [main, yard])).toBeNull();
        expect(houseHasBackRoom([main, back, yard])).toBe(true);
        expect(innerDoorOf(yard, [main, back, yard])).toBeNull();
        expect(innerDoorOf(tentRoom(), [main, back])).toBeNull();
    });

    it('a tap goes through it on its step or on the wall it is drawn on, and nowhere else', () => {
        const door = innerDoorOf(main, [main, back])!;
        expect(onInnerDoor(door, { x: 9, y: 1 })).toBe(true);
        expect(onInnerDoor(door, { x: 9, y: 0 })).toBe(true);
        // A Free pick inside the cell is the cell.
        expect(onInnerDoor(door, { x: 9.5, y: 0.25 })).toBe(true);
        expect(onInnerDoor(door, { x: 8, y: 1 })).toBe(false);
        expect(onInnerDoor(door, roomDoor(main))).toBe(false);
    });

    it('its step is a floor cell a walker can reach from the front door', () => {
        const door = innerDoorOf(main, [main, back])!;
        expect(roomBlocked(main).has(`${door.at.x},${door.at.y}`)).toBe(false);
        expect(safeRoomCell(main, door.at)).toEqual(door.at);
    });
});

describe('the yard pane in the 2D room scene scrolls the whole grid at every size up to 19×19 (#6142)', () => {
    // The game's canvas at the room's fixed zoom: 240×135 world px, 15 by 8.4 cells.
    const VIEW = { width: 1920, height: 1080, zoom: BALANCE.homeRoomZoom };
    const SIZES = YARD_PLOTS.filter(plot => ['full', 'broad', 'grand'].includes(plot.id));

    it('reads the 15×15, 17×17 and 19×19 rows', () => {
        expect(SIZES.map(plot => [plot.w, plot.h])).toEqual([[15, 15], [17, 17], [19, 19]]);
    });

    it.each(SIZES.map(plot => [`${plot.w}×${plot.h}`, plot] as const))('a %s yard: every cell is inside the bounds, and the follow reaches each corner', (_label, plot) => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: plot.w, h: plot.h, placed: [] };
        const bounds = { x: 0, y: 0, ...roomCameraBounds(yard) };
        const walk = roomWalkBounds(yard);
        // At least the view on both axes (the 15×15 is exactly its 240 px wide), so the
        // camera scrolls, never letterboxes; the 17×17 and 19×19 scroll both ways.
        expect(bounds.width).toBeGreaterThanOrEqual(VIEW.width / VIEW.zoom);
        expect(bounds.height).toBeGreaterThan(VIEW.height / VIEW.zoom);
        if (plot.w > 15) expect(bounds.width).toBeGreaterThan(VIEW.width / VIEW.zoom);
        // The walker reaches the last column and the last row (the door's).
        expect(walk.x + walk.width).toBe(cellToWorld(ROOM_ORIGIN, plot.w - 1, 0).x + CELL_PX);
        expect(walk.y + walk.height).toBe(cellToWorld(ROOM_ORIGIN, 0, plot.h - 1).y + CELL_PX);
        const half = { x: VIEW.width / VIEW.zoom / 2, y: VIEW.height / VIEW.zoom / 2 };
        for (const cell of [{ x: 0, y: 0 }, { x: plot.w - 1, y: 0 }, { x: 0, y: plot.h - 1 }, { x: plot.w - 1, y: plot.h - 1 }]) {
            const at = cellToWorld(ROOM_ORIGIN, cell.x, cell.y);
            // The cell is on the camera's ground…
            expect(at.x).toBeGreaterThanOrEqual(bounds.x);
            expect(at.y).toBeGreaterThanOrEqual(bounds.y);
            expect(at.x + CELL_PX).toBeLessThanOrEqual(bounds.x + bounds.width);
            expect(at.y + CELL_PX).toBeLessThanOrEqual(bounds.y + bounds.height);
            // …and a camera following a walker on it, clamped as Phaser clamps it, has the whole cell on screen.
            const centre = clampCenterToRoom({ x: at.x + CELL_PX / 2, y: at.y + CELL_PX / 2 }, bounds, VIEW);
            expect(at.x, JSON.stringify(cell)).toBeGreaterThanOrEqual(centre.x - half.x);
            expect(at.x + CELL_PX, JSON.stringify(cell)).toBeLessThanOrEqual(centre.x + half.x);
            expect(at.y, JSON.stringify(cell)).toBeGreaterThanOrEqual(centre.y - half.y);
            expect(at.y + CELL_PX, JSON.stringify(cell)).toBeLessThanOrEqual(centre.y + half.y);
        }
    });
});
