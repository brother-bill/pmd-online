import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { boundsOf, floorOf, readPlan, roomById } from '../view-3d/rooms/home-plan';
import { inPlaceOf, parseDecor } from '../view-3d/rooms/pack-room-decor';
import { MODEL_HOMES } from './model-homes';
import { modelHomeRooms } from './model-home-rooms';

describe('the authored neighbors\' rooms', () => {
    it.each(MODEL_HOMES.map(({ id, snapshot }) => [id, snapshot.tier] as const))('%s has a furnished home of its level', (id, tier) => {
        const { plan, pieces } = modelHomeRooms(id)!;
        expect(plan.rooms).toHaveLength(BALANCE.packHomeRoomsByTier[tier]);
        // Rooms that fit together come back as they are.
        expect(readPlan(plan, { rooms: [], ways: {} }).rooms).toEqual(plan.rooms);
        expect(pieces.length).toBeGreaterThan(5);
        // Every one told apart, and standing on one of its own or on the floor.
        expect(parseDecor(pieces)).toEqual(pieces);
        for (const piece of pieces) {
            expect(piece.on === null || pieces.some(({ id: host }) => host === piece.on), piece.id).toBe(true);
            expect(inPlaceOf(piece, pieces), piece.id).toBe(false);
        }
    });

    it.each(MODEL_HOMES.map(({ id }) => id))('%s has all of it inside its walls, and the middle of its last room free to arrive in', id => {
        const { plan, pieces } = modelHomeRooms(id)!;
        const { w, d } = boundsOf(plan);
        for (const { id: piece, x, z } of pieces) {
            expect(Math.abs(x), piece).toBeLessThan(w / 2);
            expect(Math.abs(z), piece).toBeLessThan(d / 2);
        }
        const last = floorOf(plan, roomById(plan, plan.rooms.length)!);
        const [x, z] = [(last.minX + last.maxX) / 2, (last.minZ + last.maxZ) / 2];
        for (const piece of pieces) if (!/Carpet/.test(piece.name)) expect(Math.hypot(piece.x - x, piece.z - z), piece.id).toBeGreaterThan(0.35);
    });

    it('is nobody else\'s', () => {
        expect(modelHomeRooms('42')).toBeNull();
    });
});
