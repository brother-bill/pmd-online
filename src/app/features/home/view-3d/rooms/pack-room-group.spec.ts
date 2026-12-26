import { describe, expect, it } from 'vitest';

import type { DecorPiece } from './pack-room-decor';
import { GROUP_STILL, allowed, inBox, joined, leadersOf, middleOf, moveGroup, putAwayGroup, toggled, waysOf, wholeOf } from './pack-room-group';

const piece = (id: string, x: number, z: number, on: string | null = null, y = 0): DecorPiece => ({ id, file: 1, name: id, x, y, z, turn: 0, on });
/** A table with a cup on a tray on it, a chair beside it, and a box that is never chosen. */
const ROOM = [piece('table', 0, 0), piece('tray', 0.1, 0, 'table', 0.7), piece('cup', 0.2, 0, 'tray', 0.75), piece('chair', 2, 0), piece('box', 0, 3)];
const at = (pieces: readonly DecorPiece[], id: string): DecorPiece => pieces.find(each => each.id === id)!;

describe('several pieces chosen at once', () => {
    it('takes a piece in and out again, and a box adds without taking any out', () => {
        expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
        expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
        expect(joined(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    });

    it('boxes whose middle is inside, whichever corner the box was drawn from', () => {
        const spots = [{ id: 'in', x: 5, y: 5 }, { id: 'edge', x: 10, y: 10 }, { id: 'right', x: 11, y: 5 }, { id: 'below', x: 5, y: 11 }];
        expect(inBox(spots, { x: 0, y: 0 }, { x: 10, y: 10 })).toEqual(['in', 'edge']);
        expect(inBox(spots, { x: 10, y: 0 }, { x: 0, y: 10 })).toEqual(['in', 'edge']);
    });

    it('moves what stands on a chosen piece along, once, chosen itself or not', () => {
        expect(leadersOf(ROOM, ['cup', 'table', 'chair']).map(({ id }) => id)).toEqual(['table', 'chair']);
        expect([...wholeOf(ROOM, ['table'])]).toEqual(['table', 'tray', 'cup']);
        const moved = moveGroup(ROOM, ['cup', 'table', 'chair'], { ...GROUP_STILL, x: 1, z: 0.5 });
        expect(at(moved, 'cup')).toMatchObject({ x: 1.2, z: 0.5, y: 0.75, on: 'tray' });
        expect(at(moved, 'chair')).toMatchObject({ x: 3, z: 0.5 });
        expect(at(moved, 'box')).toBe(at(ROOM, 'box'));
    });

    it('turns about its middle, with every distance and angle between its pieces as it was', () => {
        const chosen = ['table', 'chair'];
        expect(middleOf(leadersOf(ROOM, chosen))).toEqual({ x: 1, z: 0 });
        const turned = moveGroup(ROOM, chosen, { ...GROUP_STILL, turn: 90 });
        expect(at(turned, 'table').x).toBeCloseTo(1);
        expect(at(turned, 'table').z).toBeCloseTo(1);
        expect(at(turned, 'chair').z).toBeCloseTo(-1);
        expect(at(turned, 'table').turn).toBe(90);
        const apart = (pieces: readonly DecorPiece[], a: string, b: string): number => Math.hypot(at(pieces, a).x - at(pieces, b).x, at(pieces, a).z - at(pieces, b).z);
        for (const [a, b] of [['table', 'chair'], ['cup', 'chair'], ['tray', 'cup']]) expect(apart(turned, a, b)).toBeCloseTo(apart(ROOM, a, b));
        // Four quarter turns, and it is where it was.
        expect(at(moveGroup(ROOM, chosen, { ...GROUP_STILL, turn: 360 }), 'chair').x).toBeCloseTo(2);
    });

    it('goes only the ways every piece of it can', () => {
        const stand = { mount: 'stand', wall: 0 } as const;
        const back = { mount: 'wall', wall: 0 } as const;
        const left = { mount: 'wall', wall: 90 } as const;
        expect(waysOf([stand, stand])).toEqual({ x: true, y: false, z: true, turn: true });
        expect(waysOf([back, back])).toEqual({ x: true, y: true, z: false, turn: false });
        expect(waysOf([left, stand])).toEqual({ x: false, y: false, z: true, turn: false });
        expect(waysOf([left, back])).toEqual({ x: false, y: true, z: false, turn: false });
        expect(allowed({ x: 1, y: 1, z: 1, turn: 15 }, waysOf([left, stand]))).toEqual({ x: 0, y: 0, z: 1, turn: 0 });
    });

    it('is put away whole, with what stands on it', () => {
        expect(putAwayGroup(ROOM, ['tray', 'table']).map(({ id }) => id)).toEqual(['chair', 'box']);
    });
});
