import { describe, expect, it } from 'vitest';

import { makeRoom, setWay, shiftSide, stretches, type HomePlan, type HomeWay } from './home-plan';
import { holeOf } from './home-shell';

const HOME: HomePlan = { rooms: [makeRoom(1, 0, 0, 5, 5), makeRoom(2, 5, 0, 5, 5)], ways: {} };
const PANE = { w: 1.6, low: 1.2, high: 2.8 };
const hole = (key: string, change: Partial<HomeWay>, home = HOME) => holeOf(stretches(setWay(home, key, change)).find(stretch => stretch.key === key)!, PANE);

describe('what is cut out of a home\'s wall', () => {
    it('is nothing where it is whole, and all of it where there is none', () => {
        expect(hole('2.left.1', { kind: 'whole' })).toBeNull();
        expect(hole('2.left.1', { kind: 'none' })).toMatchObject({ low: 0, high: Infinity, to: 5 });
    });

    it('is a door from the floor, in the middle or as far along as asked, never past the wall\'s end', () => {
        const middle = hole('2.left.1', { kind: 'door' })!;
        expect([middle.low, +(middle.to - middle.from).toFixed(3)]).toEqual([0, 1.4]);
        expect(hole('2.left.1', { kind: 'door', at: 1 })!.from).toBeCloseTo(middle.from + 1);
        expect(hole('2.left.1', { kind: 'door', at: 50 })!.to).toBeLessThan(5);
        expect(hole('2.left.1', { kind: 'arch' })!.to - hole('2.left.1', { kind: 'arch' })!.from).toBeCloseTo(3.2);
    });

    it('is a window of its own size, or none where the wall is too short for it', () => {
        expect(hole('1.left.out0', { kind: 'window' })).toMatchObject({ low: 1.2, high: 2.8 });
        const narrow = shiftSide(HOME, 1, 'front', -2.5)!;
        expect(holeOf(stretches(narrow).find(({ key }) => key === '1.left.out0')!, { ...PANE, w: 2.4 })).toBeNull();
    });
});
