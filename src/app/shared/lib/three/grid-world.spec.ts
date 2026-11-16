import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../features/home/config/home-3d.config';
import { gridToWorld, headingTurn, headingYaw, turnOnPlan, worldToGrid, type WorldGrid } from './grid-world';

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

/** Doc 73 §2.2 headings on the plan (H3): clockwise seen from above, exact on a quarter-turn. */
describe('grid-world headings (doc 73 H3)', () => {
    it('turns a quarter-turn with exact 0s and 1s, and any other heading by its cosine and sine', () => {
        expect([0, 90, 180, 270].map(headingTurn)).toEqual([
            { cos: 1, sin: 0 }, { cos: 0, sin: 1 }, { cos: -1, sin: 0 }, { cos: 0, sin: -1 },
        ]);
        expect(headingTurn(-90)).toEqual({ cos: 0, sin: -1 });
        expect(headingTurn(450)).toEqual({ cos: 0, sin: 1 });
        expect(headingTurn(30).cos).toBeCloseTo(Math.sqrt(3) / 2, 15);
        expect(headingTurn(30).sin).toBeCloseTo(0.5, 15);
    });

    it('turns a point as the old quarter-turn loop did, to the bit, and never to -0', () => {
        const points: [number, number][] = [[0.5, -0.25], [-0.75, 0.3], [0, 1], [1, 0], [-0, -0]];
        for (const [x, z] of points) {
            let px = x;
            let pz = z;
            for (let rot = 0; rot < 4; rot++) {
                expect(turnOnPlan(x, z, rot * 90)).toStrictEqual({ x: px + 0, z: pz + 0 });
                [px, pz] = [-pz, px];
            }
        }
        // Clockwise: the front (+z) faces -x after a quarter, and half way there at 45°.
        const half = turnOnPlan(0, 1, 45);
        expect(half.x).toBeCloseTo(-Math.SQRT1_2, 15);
        expect(half.z).toBeCloseTo(Math.SQRT1_2, 15);
    });

    it('yaws by -heading, and a quarter-turn by exactly -rot · π/2', () => {
        for (let rot = 0; rot < 4; rot++) expect(headingYaw(rot * 90)).toBe(-rot * (Math.PI / 2));
        expect(headingYaw(30)).toBeCloseTo(-Math.PI / 6, 15);
        expect(headingYaw(390)).toBeCloseTo(-Math.PI / 6, 15);
    });
});
