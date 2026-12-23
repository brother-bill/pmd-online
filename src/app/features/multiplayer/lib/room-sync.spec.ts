import { describe, expect, it } from 'vitest';

import { ROOM_SYNC_LIMITS, RoomSyncState, packRoomSync, parseRoomSync, type RoomSyncMessage, type RoomSyncPose } from './room-sync';

const POSE: RoomSyncPose = { x: 1.25, z: -3.5, dir: 3, moving: true, seat: null, lying: false };
const SEATED: RoomSyncPose = { x: 0, z: 0, dir: 0, moving: false, seat: 'R1_Sofa_1', lying: true };
const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('the room sync messages', () => {
    it.each<RoomSyncMessage>([
        { room: 'room-1', kind: 'ask' },
        { room: 'room-1', kind: 'bye' },
        { room: 'room-1', kind: 'me', pose: POSE },
        { room: 'room-1', kind: 'set', id: 'R1_Lamp_1/bulb', value: true, count: 4 },
        { room: 'room-1', kind: 'turn', id: 'R1_Sofa_1', value: 345, count: 5 },
        { room: 'room-1', kind: 'all', pose: SEATED, sets: [{ id: 'a', value: false, count: 1, by: 'p' }], turns: [{ id: 'b', value: 90, count: 2, by: 'q' }] },
        { room: 'room-1', kind: 'all', pose: null, sets: [], turns: [] },
    ])('reads back what it sent: $kind', message => {
        expect(parseRoomSync(overTheWire(packRoomSync(message)))).toEqual(message);
    });

    it('keeps a walking pose small', () => {
        expect(JSON.stringify(packRoomSync({ room: 'shop-101', kind: 'me', pose: POSE })).length).toBeLessThan(70);
    });

    const long = 'x'.repeat(ROOM_SYNC_LIMITS.id + 1);
    const entry = ['a', 1, 1, 'p'];
    it.each([
        ['nothing', null], ['a word', 'ask'], ['a list', []], ['no room', { k: 'ask' }], ['a long room', { r: long, k: 'ask' }], ['another kind', { r: 'a', k: 'own' }],
        ['a pose out of the world', { r: 'a', k: 'me', p: [ROOM_SYNC_LIMITS.reach + 1, 0, 0, 0, null, 0] }],
        ['a pose that is no number', { r: 'a', k: 'me', p: [null, 0, 0, 0, null, 0] }],
        ['a ninth way to face', { r: 'a', k: 'me', p: [0, 0, 8, 0, null, 0] }],
        ['a long seat', { r: 'a', k: 'me', p: [0, 0, 0, 0, long, 0] }],
        ['a half-open door', { r: 'a', k: 'set', i: 'b', v: 0.5, n: 1 }],
        ['a count below one', { r: 'a', k: 'set', i: 'b', v: 1, n: 0 }],
        ['a count past the end', { r: 'a', k: 'set', i: 'b', v: 1, n: ROOM_SYNC_LIMITS.count + 1 }],
        ['a turn past the full circle', { r: 'a', k: 'turn', i: 'b', v: 360, n: 1 }],
        ['too many entries', { r: 'a', k: 'all', p: null, s: Array.from({ length: ROOM_SYNC_LIMITS.entries + 1 }, () => entry), t: [] }],
        ['one bad entry', { r: 'a', k: 'all', p: null, s: [entry, ['a', 1, 1]], t: [] }],
        ['no pose at all', { r: 'a', k: 'all', s: [], t: [] }],
    ])('refuses %s', (_, value) => {
        expect(parseRoomSync(value)).toBeNull();
    });
});

describe('the room everyone ends with', () => {
    it('is the same whatever order the messages come in', () => {
        const [a, b] = [new RoomSyncState(), new RoomSyncState()];
        const mine = a.write('set', 'door', true, 'a')!;
        const theirs = b.write('set', 'door', false, 'b')!;
        expect(a.take('set', theirs)).toBe(true);
        expect(b.take('set', mine)).toBe(false);
        expect(a.all()).toEqual(b.all());
        // Done after hearing of it, so it is newer.
        const again = a.write('set', 'door', true, 'a')!;
        expect(again.count).toBe(2);
        expect(b.take('set', again)).toBe(true);
        expect(b.take('set', again)).toBe(false);
        expect(a.all()).toEqual(b.all());
    });

    it('tells doors from turned pieces, and holds only so many', () => {
        const state = new RoomSyncState();
        state.write('set', 'sofa', true, 'a');
        state.write('turn', 'sofa', 90, 'a');
        expect(state.all()).toMatchObject({ sets: [{ value: true }], turns: [{ value: 90 }] });
        for (let i = 1; i < ROOM_SYNC_LIMITS.entries; i++) state.write('set', `${i}`, true, 'a');
        expect(state.write('set', 'one more', true, 'a')).toBeNull();
        expect(state.write('set', 'sofa', false, 'a')).not.toBeNull();
        expect(parseRoomSync(overTheWire(packRoomSync({ room: 'r', kind: 'all', pose: null, ...state.all() })))).not.toBeNull();
    });
});
