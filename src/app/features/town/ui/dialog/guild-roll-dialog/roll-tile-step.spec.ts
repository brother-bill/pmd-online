import { describe, expect, it } from 'vitest';
import { rollTileStep, type TileBox } from './roll-tile-step';

/** `count` tiles, `columns` to a row, 100 px apart. */
const grid = (count: number, columns: number): TileBox[] =>
    Array.from({ length: count }, (_, index) => ({ left: (index % columns) * 100, top: Math.floor(index / columns) * 140 }));

describe('rollTileStep', () => {
    it('goes up and down in the same column', () => {
        expect(rollTileStep(grid(8, 4), 1, 'ArrowDown')).toEqual({ to: 5 });
        expect(rollTileStep(grid(8, 4), 6, 'ArrowUp')).toEqual({ to: 2 });
        expect(rollTileStep(grid(9, 3), 1, 'ArrowDown')).toEqual({ to: 4 });
    });

    it('lands on the last tile of a short last row', () => {
        expect(rollTileStep(grid(6, 4), 3, 'ArrowDown')).toEqual({ to: 5 });
        expect(rollTileStep(grid(6, 4), 5, 'ArrowUp')).toEqual({ to: 1 });
    });

    it('goes left and right in reading order, past the end of a row', () => {
        expect(rollTileStep(grid(8, 4), 3, 'ArrowRight')).toEqual({ to: 4 });
        expect(rollTileStep(grid(8, 4), 4, 'ArrowLeft')).toEqual({ to: 3 });
    });

    it('leaves the grid past its edges', () => {
        expect(rollTileStep(grid(8, 4), 2, 'ArrowUp')).toEqual({ leave: -1 });
        expect(rollTileStep(grid(8, 4), 5, 'ArrowDown')).toEqual({ leave: 1 });
        expect(rollTileStep(grid(8, 4), 0, 'ArrowLeft')).toEqual({ leave: -1 });
        expect(rollTileStep(grid(8, 4), 7, 'ArrowRight')).toEqual({ leave: 1 });
        expect(rollTileStep(grid(1, 1), 0, 'ArrowDown')).toEqual({ leave: 1 });
    });

    it('takes a rounding of a zoomed pane for the same row', () => {
        const boxes = [{ left: 0, top: 0 }, { left: 100, top: 0.6 }, { left: 0, top: 140 }, { left: 100, top: 140.4 }];
        expect(rollTileStep(boxes, 0, 'ArrowDown')).toEqual({ to: 2 });
        expect(rollTileStep(boxes, 3, 'ArrowUp')).toEqual({ to: 1 });
    });

    it('answers no other key', () => {
        expect(rollTileStep(grid(8, 4), 0, 'Enter')).toBeNull();
        expect(rollTileStep(grid(8, 4), 0, 'Tab')).toBeNull();
    });
});
