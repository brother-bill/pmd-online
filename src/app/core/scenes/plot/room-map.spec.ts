import { describe, expect, it } from 'vitest';
import { roomColliders, roomMap, safeRoomCell, tentRoom, atRoomDoor, roomDescriptor } from './room-map';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { roomBlocked, roomDoor } from '../../../shared/lib/home/placement';
import type { RoomLayout, PlacedItem } from '../../../shared/lib/home/placement';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';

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
        expect(map.height * map.tileheight).toBe(saved.h * CELL_PX);
        expect(descriptor.key).toBe(Scenes.HomeRoom);
        expect(descriptor.spawnDefault).toEqual({ x: 88, y: 120 });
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
            expect(blocked.has(`${collider.x / CELL_PX},${collider.y / CELL_PX}`)).toBe(true);
            expect(collider.w).toBe(CELL_PX);
        }
        expect(blocked.has('3,2')).toBe(true);
        expect(blocked.has('4,3')).toBe(false);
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
});
