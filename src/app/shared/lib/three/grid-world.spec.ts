import { describe, expect, it } from 'vitest';

import { CAFE_3D } from '../../config/cafe-3d.config';
import { cellCentre, gridToWorld, worldToCell, worldToGrid, type WorldGrid } from './grid-world';

/**
 * The grid ↔ world mapping the café draws its room with, and the home view
 * will hit-test with: every cell's centre maps back to that cell, and every
 * point inside a cell (not only its centre) does too.
 */
describe('grid-world mapping', () => {
    const grids: readonly WorldGrid[] = [
        { w: 13, h: 9, cellWorld: CAFE_3D.cellWorld },
        { w: 1, h: 1, cellWorld: 1 },
        { w: 8, h: 14, cellWorld: 0.5 },
        { w: 7, h: 3, cellWorld: 2.25 },
    ];

    it('centres the grid on the world origin', () => {
        const grid: WorldGrid = { w: 4, h: 2, cellWorld: 1 };
        expect(gridToWorld(grid, 0, 0)).toEqual({ x: -2, z: -1 });
        expect(gridToWorld(grid, 4, 2)).toEqual({ x: 2, z: 1 });
        expect(gridToWorld(grid, 2, 1)).toEqual({ x: 0, z: 0 });
        expect(cellCentre(grid, 0)).toEqual({ x: -1.5, z: -0.5 });
        // Row-major: cell 5 is column 1, row 1.
        expect(cellCentre(grid, 5)).toEqual({ x: -0.5, z: 0.5 });
    });

    it('maps every cell centre back to its own cell', () => {
        for (const grid of grids) {
            for (let cell = 0; cell < grid.w * grid.h; cell++) {
                const { x, z } = cellCentre(grid, cell);
                expect(worldToCell(grid, x, z)).toBe(cell);
            }
        }
    });

    it('maps any point inside a cell to that cell', () => {
        for (const grid of grids) {
            for (let cell = 0; cell < grid.w * grid.h; cell++) {
                const { x, z } = cellCentre(grid, cell);
                const nearEdge = grid.cellWorld * 0.49;
                for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                    expect(worldToCell(grid, x + dx * nearEdge, z + dz * nearEdge)).toBe(cell);
                }
            }
        }
    });

    it('round-trips fractional grid positions', () => {
        const grid = grids[0];
        for (const [col, row] of [[0, 0], [3.25, 7.5], [12.999, 0.001], [6.5, 4.5]]) {
            const { x, z } = gridToWorld(grid, col, row);
            const back = worldToGrid(grid, x, z);
            expect(back.col).toBeCloseTo(col, 12);
            expect(back.row).toBeCloseTo(row, 12);
        }
    });

    it('says -1 off the grid, far edges included', () => {
        const grid: WorldGrid = { w: 4, h: 2, cellWorld: 1 };
        expect(worldToCell(grid, -2.01, 0)).toBe(-1);
        expect(worldToCell(grid, 0, -1.01)).toBe(-1);
        expect(worldToCell(grid, 2, 0)).toBe(-1);
        expect(worldToCell(grid, 0, 1)).toBe(-1);
        // The near edges are inside: the corner is cell 0.
        expect(worldToCell(grid, -2, -1)).toBe(0);
    });
});
