import { describe, expect, it, vi } from 'vitest';
import type { Scene } from 'phaser';
import { PMD_DIRECTIONS, dirToDelta } from '../grid/grid-util';
import { DUNGEON_SORT_MAX_Y } from './dungeon-depth';
import { seenDirection, seenFeetY, setViewTurn, standingAt, turnTo, viewTurnOf } from './view-turn';

const QUARTER = Math.PI / 2;

describe('a scene\'s view turn', () => {
    it('is kept per scene, to the nearest quarter, and is straight again at 0', () => {
        const [arena, other] = [{} as Scene, {} as Scene];
        setViewTurn(arena, QUARTER * 0.4);
        expect(viewTurnOf(arena)).toEqual({ radians: QUARTER * 0.4, quarters: 0 });
        setViewTurn(arena, QUARTER * 0.6);
        expect(viewTurnOf(arena).quarters).toBe(1);
        setViewTurn(arena, Math.PI);
        expect(viewTurnOf(arena).quarters).toBe(2);
        expect(viewTurnOf(other)).toEqual({ radians: 0, quarters: 0 });
        setViewTurn(arena, 0);
        expect(viewTurnOf(arena)).toEqual({ radians: 0, quarters: 0 });
    });
});

describe('seenDirection', () => {
    it('turns a board facing with the camera: at 90° the board\'s up is the screen\'s right', () => {
        expect(seenDirection('up', 1)).toBe('right');
        expect(seenDirection('down-left', 1)).toBe('up-left');
        expect(seenDirection('left', 2)).toBe('right');
        expect(seenDirection('up-right', 2)).toBe('down-left');
    });

    it('is undone by the turns that are left of a whole one', () => {
        for (const direction of PMD_DIRECTIONS) {
            expect(seenDirection(direction, 0)).toBe(direction);
            for (const quarters of [1, 2, 3]) {
                expect(seenDirection(seenDirection(direction, quarters), 4 - quarters)).toBe(direction);
            }
        }
    });
});

describe('seenFeetY', () => {
    it.each([0, 1, 2])('grows down the screen at %s quarter turns, inside the sort\'s range', quarters => {
        const feet = { x: 200, y: 180 };
        const at = (dx: number, dy: number) => seenFeetY({ x: feet.x + dx * 24, y: feet.y + dy * 24 }, quarters * QUARTER);
        const down = PMD_DIRECTIONS.find(d => seenDirection(d, quarters) === 'down')!;
        const { x, y } = dirToDelta(down);
        expect(at(x, y) - at(0, 0)).toBeCloseTo(24, 6);
        expect(at(-x, -y) - at(0, 0)).toBeCloseTo(-24, 6);
        expect(at(0, 0)).toBeGreaterThan(0);
        expect(at(0, 0)).toBeLessThan(DUNGEON_SORT_MAX_Y);
    });
});

describe('standingAt and turnTo', () => {
    it('keeps what hangs over a head over it on the screen', () => {
        expect(standingAt({ x: 10, y: 20 }, 0, 0, -8)).toEqual({ x: 10, y: 12 });
        // The camera at 90°: the screen's up is the board's west.
        const side = standingAt({ x: 10, y: 20 }, -QUARTER, 0, -8);
        expect(side.x).toBeCloseTo(2, 9);
        expect(side.y).toBeCloseTo(20, 9);
        const under = standingAt({ x: 10, y: 20 }, -Math.PI, 0, -8);
        expect(under.y).toBeCloseTo(28, 9);
    });

    it('turns an object only when that changes it, and leaves a double without a turn alone', () => {
        const setRotation = vi.fn();
        turnTo({ rotation: 0, setRotation }, 0);
        expect(setRotation).not.toHaveBeenCalled();
        turnTo({ rotation: 0, setRotation }, 1);
        expect(setRotation).toHaveBeenCalledWith(1);
        expect(() => turnTo({}, 1)).not.toThrow();
    });
});
