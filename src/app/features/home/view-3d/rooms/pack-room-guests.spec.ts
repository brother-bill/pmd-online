import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { RoomGuests, type GuestRoom } from './pack-room-guests';
import type { PackUse } from './pack-room-set';
import type { RoomGuest } from './pack-room-together';

const GUEST: RoomGuest = { id: 'b', name: 'Bo', species: 'Eevee', variant: {}, x: 0, z: 0, dir: 'left', moving: false, seat: null, lying: false };
const room = (): GuestRoom => ({
    raised: new Map(), seated: new Map(), underfoot: () => 0.02,
    seatOf: id => (id === 'sofa' ? { act: () => ({ x: 9, z: 9, y: 0.5, faceX: 1, faceZ: 0 }) } as unknown as PackUse : null),
});
const guests = (): RoomGuests => new RoomGuests(40, () => new THREE.Sprite(new THREE.SpriteMaterial()));
const place = (point: { x: number; z: number }): { x: number; y: number } => ({ x: point.x, y: point.z });

describe('the others in a furnished room', () => {
    it('glide to where they were last heard to be, and are simply there from afar', () => {
        const others = guests();
        const set = room();
        others.show([GUEST]);
        others.step(0.016, set, false);
        others.show([{ ...GUEST, x: 1 }]);
        others.step(0.05, set, false);
        const [{ x, moving }] = others.frames(place);
        expect(x).toBeGreaterThan(0.2);
        expect(x).toBeLessThan(0.8);
        expect(moving).toBe(true);
        for (let i = 0; i < 60; i++) others.step(0.05, set, false);
        expect(others.frames(place)[0]).toMatchObject({ id: 'b', species: 'Eevee', dir: 'left', moving: false });
        others.show([{ ...GUEST, x: 20 }]);
        others.step(0.016, set, false);
        expect(others.frames(place)[0].x).toBe(20);
    });

    it('sit at the height of their seat, look off it, and sleep where they lie', () => {
        const others = guests();
        const set = room();
        others.show([{ ...GUEST, seat: 'sofa', lying: true }]);
        others.step(0.016, set, false);
        expect(set.raised.get('peer:b')).toBe(0.5);
        expect(set.seated.get('peer:b')).toEqual({ x: 1, z: 0 });
        expect(others.frames(place)[0]).toMatchObject({ anim: 'Sleep', moving: false });
        // A room built again has none of it until it is asked anew.
        const again = room();
        others.step(0.016, again, false);
        expect(again.raised.get('peer:b')).toBe(0.5);
        others.show([{ ...GUEST, seat: 'a sofa this room has not' }]);
        others.step(0.016, again, false);
        expect(again.raised.get('peer:b')).toBe(0.02);
        expect(again.seated.size).toBe(0);
    });

    it('are sat beside, not on: a chair somebody is in is full', () => {
        const others = guests();
        const seat = (wide: number) => ({
            box: new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(wide, 1, 1)),
            act: ({ x }: { x: number }) => ({ x: Math.min(Math.max(x, 0.3), wide - 0.3), z: 0.5, y: 0.4, faceX: 0, faceZ: 1 }),
        });
        expect(others.roomOn(seat(2.4), { x: 1.2, z: 0.5 })).toMatchObject({ x: 1.2 });
        others.show([{ ...GUEST, x: 1.2, z: 0.5, seat: 'sofa' }]);
        const beside = others.roomOn(seat(2.4), { x: 1.2, z: 0.5 })!;
        expect(Math.abs(beside.x - 1.2)).toBeGreaterThan(0.7);
        others.show([{ ...GUEST, x: 0.45, z: 0.5, seat: 'chair' }]);
        expect(others.roomOn(seat(0.9), { x: 0.45, z: 0.5 })).toBeNull();
    });

    it('take their names and places with them', () => {
        const others = guests();
        const set = room();
        others.show([GUEST, { ...GUEST, id: 'c' }]);
        others.step(0.016, set, false);
        expect(others.names.children).toHaveLength(2);
        others.show([]);
        others.step(0.016, set, false);
        expect(others.names.children).toHaveLength(0);
        expect(set.raised.size).toBe(0);
        expect(others.frames(place)).toEqual([]);
    });
});
