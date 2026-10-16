import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../config/home-3d.config';
import { gridToWorld, worldToGrid, type WorldGrid } from './grid-world';

/**
 * The grid ↔ world mapping the home view draws its room with: centred on
 * the origin, and `worldToGrid` is exactly `gridToWorld`'s inverse.
 */
describe('grid-world mapping', () => {

    it('centres the grid on the world origin', () => {
        const grid: WorldGrid = { w: 4, h: 2, cellWorld: 1 };
        expect(gridToWorld(grid, 0, 0)).toEqual({ x: -2, z: -1 });
        expect(gridToWorld(grid, 4, 2)).toEqual({ x: 2, z: 1 });
        expect(gridToWorld(grid, 2, 1)).toEqual({ x: 0, z: 0 });
    });

    it('round-trips fractional grid positions', () => {
        const grid: WorldGrid = { w: 13, h: 9, cellWorld: HOME_3D.cellWorld };
        for (const [col, row] of [[0, 0], [3.25, 7.5], [12.999, 0.001], [6.5, 4.5]]) {
            const { x, z } = gridToWorld(grid, col, row);
            const back = worldToGrid(grid, x, z);
            expect(back.col).toBeCloseTo(col, 12);
            expect(back.row).toBeCloseTo(row, 12);
        }
    });
});
