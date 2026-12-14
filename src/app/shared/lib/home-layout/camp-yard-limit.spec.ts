import { describe, expect, it } from 'vitest';
import { YARD_PLOTS, campYardLimit } from '../../config/home/yard-plots.config';
import { EXTERIOR_ID } from './placement';
import type { PlacedItem, RoomLayout } from './placement';
import {
    cellPastLimit,
    piecesPastLimit,
    yardLimitSquare,
    yardPastLimit,
    yardWithinLimit,
} from './camp-yard-limit';

/**
 * A yard bigger than its camp holds (#6142). Every camp is at 15×15 today, so
 * the 19×19 yard here is built in the spec: the case a camp raised to 19×19
 * and a Change of Ground back onto a 15×15 one would make.
 */

const GRAND = YARD_PLOTS.find(plot => plot.id === 'grand')!;
const FULL = YARD_PLOTS.find(plot => plot.id === 'full')!;

function piece(instanceId: string, furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId, furnitureId, x, y, rot: 0, layer: 'object' };
}

function grandYard(placed: PlacedItem[]): RoomLayout {
    return { id: EXTERIOR_ID, w: GRAND.w, h: GRAND.h, placed };
}

describe('camp yard limit (#6142)', () => {
    it('is a square round the door cell, never wider than the yard', () => {
        // 19×19: door at (9, 9), a 15×15 square is two cells in from each edge.
        expect(yardLimitSquare(GRAND, FULL)).toEqual({ x0: 2, y0: 2, x1: 16, y1: 16 });
        // A limit the yard already fits in is the whole yard.
        expect(yardLimitSquare({ w: 13, h: 9 }, FULL)).toEqual({ x0: 0, y0: 0, x1: 12, y1: 8 });
        expect(yardPastLimit(GRAND, FULL)).toBe(true);
        expect(yardPastLimit({ w: 13, h: 9 }, FULL)).toBe(false);
        expect(cellPastLimit({ x: 1, y: 9 }, GRAND, FULL)).toBe(true);
        expect(cellPastLimit({ x: 2, y: 9 }, GRAND, FULL)).toBe(false);
    });

    it('keeps out of sight every piece that reaches past the square, a straddling one too', () => {
        const corner = piece('pot-1', 'pot', 0, 0);
        const door = piece('pot-2', 'pot', 9, 10);
        const edge = piece('pot-3', 'pot', 16, 16);
        // A 3×2 tent at x 0..2: its last column is inside, its first two are not.
        const straddle = piece('tent-1', 'tent', 0, 6);
        const yard = grandYard([corner, door, edge, straddle]);
        expect(piecesPastLimit(yard, FULL)).toEqual([corner, straddle]);

        const shown = yardWithinLimit(yard, FULL);
        expect(shown.placed).toEqual([door, edge]);
        // The yard keeps its size, and the save's own room is not touched.
        expect({ w: shown.w, h: shown.h }).toEqual({ w: 19, h: 19 });
        expect(yard.placed).toHaveLength(4);
    });

    it('changes nothing on a camp that holds the yard, the same object back', () => {
        const yard = grandYard([piece('pot-1', 'pot', 0, 0)]);
        expect(yardWithinLimit(yard, GRAND)).toBe(yard);
        expect(piecesPastLimit(yard, GRAND)).toEqual([]);
        // Every camp holds a 15×15 yard today: a no-op until a camp is raised.
        const full = { id: EXTERIOR_ID, w: 15, h: 15, placed: [piece('pot-1', 'pot', 0, 0)] };
        expect(yardWithinLimit(full, campYardLimit('forest'))).toBe(full);
    });

    it('judges a piece the registry no longer knows by its anchor cell', () => {
        const lost = piece('gone-1', 'no-such-piece', 0, 9);
        const kept = piece('gone-2', 'no-such-piece', 9, 9);
        expect(piecesPastLimit(grandYard([lost, kept]), FULL)).toEqual([lost]);
    });
});
