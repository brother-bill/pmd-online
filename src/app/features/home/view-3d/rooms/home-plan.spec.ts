import { describe, expect, it } from 'vitest';

import {
    HOME_PLAN_START, HOME_ROOM, addRoom, boundsOf, edgeOf, floorOf, makeRoom, paint, readPlan, refitPieces, removeRoom, roomById, setWay, shiftAsFar, shiftSide, stretches,
    stretchesOf, waysOf, type HomePlan,
} from './home-plan';

const plan = (...rooms: HomePlan['rooms']): HomePlan => ({ rooms, ways: {} });
const ROW = plan(makeRoom(1, 0, 0, 5, 5), makeRoom(2, 5, 0, 5, 5), makeRoom(3, 10, 0, 5, 5));
const wayOf = (home: HomePlan, key: string) => stretches(home).find(stretch => stretch.key === key)!.way.kind;

describe('a home built of rooms', () => {
    it('gets a new room against any side that has the space, as large as fits', () => {
        const made = addRoom(ROW, 1, 'front')!;
        expect(roomById(made.plan, made.id)).toMatchObject({ x: 0, z: 5, w: 5, d: 5 });
        // The next room is on that side.
        expect(addRoom(ROW, 1, 'right')).toBeNull();
        // 24 m of ground: 9 are left, then 4.
        const long = addRoom(addRoom(ROW, 3, 'right')!.plan, 4, 'right')!;
        expect(roomById(long.plan, long.id)!.w).toBe(4);
        expect(addRoom(long.plan, long.id, 'right')).toBeNull();
    });

    it('loses a room, but never one that cuts another off, nor the last', () => {
        expect(removeRoom(ROW, 3)!.rooms).toHaveLength(2);
        expect(removeRoom(ROW, 2)).toBeNull();
        expect(removeRoom(plan(ROW.rooms[0]), 1)).toBeNull();
    });

    it('moves a shared wall for both its rooms, and the outside one for its own', () => {
        const moved = shiftSide(ROW, 1, 'right', 1)!;
        expect(moved.rooms.map(({ x, w }) => [x, w])).toEqual([[0, 6], [6, 4], [10, 5]]);
        expect(shiftSide(ROW, 1, 'front', 2)!.rooms.map(({ d }) => d)).toEqual([7, 5, 5]);
    });

    it('takes every room along when one wall runs past several', () => {
        const home = plan(makeRoom(1, 0, 0, 10, 5), makeRoom(2, 0, 5, 5, 5), makeRoom(3, 5, 5, 5, 5));
        const moved = shiftSide(home, 2, 'back', 1)!;
        expect(moved.rooms.map(({ z, d }) => [z, d])).toEqual([[0, 4], [4, 6], [4, 6]]);
    });

    it('stops a wall where a room would be too small', () => {
        const moved = shiftAsFar(ROW, 1, 'right', 9)!;
        expect(roomById(moved, 2)!.w).toBe(HOME_ROOM.least);
        expect(shiftSide(moved, 1, 'right', 0.5)).toBeNull();
    });

    it('lets every wall between two rooms be changed, whichever room it belongs to', () => {
        for (const stretch of stretches(HOME_PLAN_START).filter(({ beyond }) => beyond)) {
            for (const kind of ['whole', 'door', 'arch', 'none'] as const) expect(wayOf(setWay(HOME_PLAN_START, stretch.key, { kind }), stretch.key)).toBe(kind);
            expect(stretchesOf(HOME_PLAN_START, stretch.beyond!.id)).toContainEqual(stretch);
        }
    });

    it('offers no doorway or window where the wall is too short for one', () => {
        const home = plan(makeRoom(1, 0, 0, 5, 5), makeRoom(2, 5, 0, 5, 5), makeRoom(3, 0, 5, 6, 5));
        const short = stretches(home).find(({ key }) => key === '3.back.2')!;
        expect([short.to - short.from, waysOf(short), short.way.kind]).toEqual([1, ['whole', 'none'], 'whole']);
        expect(wayOf(setWay(home, short.key, { kind: 'door' }), short.key)).toBe('whole');
        expect(wayOf(setWay(home, short.key, { kind: 'none' }), short.key)).toBe('none');
    });

    it('has a window only to the outside, and a way through only between rooms', () => {
        expect(wayOf(ROW, '1.left.out0')).toBe('window');
        expect(wayOf(ROW, '2.left.1')).toBe('door');
        expect(wayOf(setWay(ROW, '1.left.out0', { kind: 'door' }), '1.left.out0')).toBe('window');
        expect(wayOf(setWay(ROW, '2.left.1', { kind: 'window' }), '2.left.1')).toBe('door');
    });

    it('paints one wall of a room, or all of them, and no other room\'s', () => {
        const one = paint(ROW, 2, 'left', 7);
        expect(roomById(one, 2)!.looks).toEqual({ ...ROW.rooms[1].looks, left: 7 });
        expect(one.rooms[0]).toBe(ROW.rooms[0]);
        expect(new Set(Object.values(roomById(paint(ROW, 2, 'all', 7), 2)!.looks))).toEqual(new Set([7]));
    });

    it('has its floor inside its walls, from the middle of the home', () => {
        const { minX, maxX, minZ, maxZ } = floorOf(ROW, ROW.rooms[0]);
        expect([minX, maxX, minZ, maxZ].map(at => +at.toFixed(3))).toEqual([-7.1, -2.5, -2.1, 2.5]);
    });

    it('keeps furniture by the wall it stood at, with what is on it, and puts away what was in a lost room', () => {
        const at = (id: string, x: number, z: number, on: string | null = null) => ({ id, on, x, z });
        const middle = (home: HomePlan) => boundsOf(home).x + boundsOf(home).w / 2;
        const wider = shiftSide(ROW, 1, 'right', 2)!;
        // Half a meter left of the first room's right wall, a cup on it; and by its left wall.
        const pieces = [at('shelf', 4.5 - middle(ROW), 0), at('cup', 4.4 - middle(ROW), 0, 'shelf'), at('bed', 0.8 - middle(ROW), 0)];
        const moved = refitPieces(pieces, ROW, wider).map(({ x }) => +(x + middle(wider)).toFixed(3));
        expect(moved).toEqual([edgeOf(wider.rooms[0], 'right') - 0.5, 6.4, 0.8]);
        const less = removeRoom(ROW, 3)!;
        expect(refitPieces([at('gone', 12 - middle(ROW), 0), at('on it', 12 - middle(ROW), 0, 'gone'), at('kept', 1 - middle(ROW), 0)], ROW, less).map(({ id }) => id)).toEqual(['kept']);
    });

    it('reads a kept plan back, and starts anew from anything else', () => {
        const kept = setWay(paint(ROW, 1, 'back', 9), '2.left.1', { kind: 'arch', at: 0.5 });
        expect(readPlan(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
        const overlapping = plan(ROW.rooms[0], { ...ROW.rooms[1], x: 3 });
        const twice = plan(ROW.rooms[0], { ...ROW.rooms[1], id: 1 });
        for (const bad of [null, 'x', [], { rooms: [] , ways: {} }, { rooms: [null], ways: {} }, overlapping, twice, plan(ROW.rooms[0], ROW.rooms[2])]) expect(readPlan(bad)).toBe(HOME_PLAN_START);
    });
});
