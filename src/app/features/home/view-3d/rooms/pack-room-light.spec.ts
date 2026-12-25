import { describe, expect, it } from 'vitest';

import { RoomLightGrid, sunThrough, type RoomBulb } from './pack-room-light';

const bulb = (x: number, color: [number, number, number] = [1, 1, 1]): RoomBulb => ({ x, y: 1.5, z: 2, color, power: 1 });
const at = (grid: RoomLightGrid, x: number, y = 1.5): number => grid.at(x, y, 2, [0, 0, 0])[0];

/** Two rooms four meters square with a wall between them at x = 4. */
function rooms(): RoomLightGrid {
    const grid = new RoomLightGrid({ min: { x: 0, y: 0, z: 0 }, max: { x: 8, y: 3, z: 4 } });
    for (let x = 3.8; x < 4.3; x += 0.1) for (let y = 0; y < 3; y += 0.1) for (let z = 0; z < 4; z += 0.1) grid.block(x, y, z);
    return grid;
}

describe('the furnished rooms: lamplight', () => {
    it('lights a room all round, less the further off, and not through its wall', () => {
        const grid = rooms();
        grid.add(bulb(2));
        grid.mix([1]);
        expect(at(grid, 2.5)).toBeGreaterThan(at(grid, 3.5));
        // The wall itself is lit on this side as the floor is, at the same distance.
        expect(at(grid, 3.6)).toBeGreaterThan(0.1);
        expect(at(grid, 4.8)).toBeLessThan(at(grid, 3.6) * 0.05);
    });

    it('counts a corner as less open than the middle of a room, and under a table less than over it', () => {
        const grid = rooms();
        for (let x = 1; x < 2; x += 0.1) for (let z = 1; z < 2; z += 0.1) grid.block(x, 0.6, z);
        grid.shade();
        const open = (x: number, y: number, z: number): number => grid.open[(Math.floor(z / 0.15) * grid.layers + Math.floor(y / 0.15)) * grid.cols + Math.floor(x / 0.15)];
        expect(open(2.5, 1.5, 3)).toBe(1);
        expect(open(3.6, 0.05, 3)).toBeLessThan(open(2.5, 0.05, 3));
        expect(open(1.5, 0.3, 1.5)).toBeLessThan(open(1.5, 0.9, 1.5) - 0.2);
    });

    it('says which way the light comes from', () => {
        const grid = rooms();
        grid.add(bulb(2));
        grid.mix([1]);
        const cell = (Math.floor(2 / 0.15) * grid.layers + Math.floor(1.5 / 0.15)) * grid.cols + Math.floor(3 / 0.15);
        expect(grid.from[cell * 4]).toBeLessThan(-0.9);
    });

    it('takes a lamp out when it is off, and mixes the colors of those that are on', () => {
        const grid = rooms();
        grid.add(bulb(1, [1, 0, 0]));
        grid.add(bulb(3, [0, 0, 1]));
        grid.mix([1, 1]);
        const both = grid.at(2, 1.5, 2, [0, 0, 0]);
        expect(both[0]).toBeGreaterThan(0);
        expect(both[2]).toBeGreaterThan(0);
        grid.mix([0, 1]);
        const one = grid.at(2, 1.5, 2, [0, 0, 0]);
        expect(one[0]).toBe(0);
        expect(one[2]).toBeCloseTo(both[2], 5);
    });
});

describe('the lamplight after a small change', () => {
    const BOX = { min: { x: 0, y: -0.15, z: 0 }, max: { x: 9, y: 3, z: 6 } };
    const build = (box: number, before?: RoomLightGrid): RoomLightGrid => {
        const grid = new RoomLightGrid(BOX);
        // A wall between two rooms, a lamp in each, and a box in the first.
        for (let y = 0; y < 3; y += 0.1) for (let z = 0; z < 6; z += 0.1) for (const x of [4.4, 4.55, 4.7]) grid.block(x, y, z);
        for (let x = 0; x < 0.6; x += 0.1) for (let y = 0; y < 0.8; y += 0.1) for (let z = 0; z < 0.6; z += 0.1) grid.block(box + x, y, 2 + z);
        grid.shade(before);
        grid.add({ x: 2, y: 2, z: 3, color: [1, 1, 1], power: 1 });
        grid.add({ x: 7, y: 2, z: 3, color: [1, 0.5, 0], power: 1 });
        grid.mix([1, 1]);
        return grid;
    };

    it('comes out as if it had all been worked out again', () => {
        const again = build(2.4, build(0.8));
        const fresh = build(2.4);
        const furthest = (a: Float32Array, b: Float32Array): number => a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0);
        expect(furthest(again.open, fresh.open)).toBe(0);
        expect(furthest(again.light, fresh.light)).toBeLessThan(0.02);
    });

    describe('the sun through a window', () => {
        // In the left wall, half a meter off the floor's edge, a meter wide and high.
        const window = { x: -2, y: 1.5, z: 0, axis: 'x', inward: 1, wide: 0.5, high: 0.5, toward: sunThrough('x', 1, { down: 0.62, along: 0.28 }) } as const;
        const sunned = (stands?: (grid: RoomLightGrid) => void): RoomLightGrid => {
            const grid = new RoomLightGrid({ min: { x: -2.3, y: -0.15, z: -2.3 }, max: { x: 2.3, y: 3, z: 2.3 } });
            stands?.(grid);
            grid.addSun([window]);
            return grid;
        };
        /** Where the middle of the pane's light lands. */
        const [tx, ty, tz] = window.toward;
        const land = { x: -2 - tx * (1.5 / ty), z: -tz * (1.5 / ty) };

        it('falls on whoever stands in its patch, and on no one else', () => {
            const grid = sunned();
            expect(grid.sunAt(land.x, 0.05, land.z)).toBe(1);
            expect(grid.sunAt(land.x, 0.05, land.z + 1.5)).toBe(0);
            expect(grid.sunAt(-1.8, 0.05, 0)).toBe(0);
        });

        it('is stopped by what stands in it', () => {
            const half = { x: (land.x - 2) / 2, y: 0.75, z: land.z / 2 };
            const grid = sunned(into => {
                for (let y = -0.4; y <= 0.4; y += 0.1) for (let z = -0.6; z <= 0.6; z += 0.1) for (const x of [0, 0.15, 0.3]) into.block(half.x + x, half.y + y, half.z + z);
            });
            expect(grid.sunAt(land.x, 0.05, land.z)).toBeLessThan(0.1);
        });

        it('moves on when the sun does', () => {
            const grid = sunned();
            grid.addSun([{ ...window, toward: sunThrough('x', 1, { down: 0.62, along: -0.6 }) }]);
            expect(grid.sunAt(land.x, 0.05, land.z)).toBe(0);
        });

        it('is more on a body in the middle of it than on one at its edge, and none on one beside it', () => {
            const grid = sunned();
            const on = (z: number): number => grid.onBody(land.x - 0.4, 0, z, [0, 0, 0, 0])[3];
            expect(on(land.z)).toBeGreaterThan(0.5);
            expect(on(land.z + 0.55)).toBeLessThan(on(land.z));
            expect(on(land.z + 1.5)).toBe(0);
        });

        it('gets in less where something hangs right behind the pane', () => {
            const curtain = (into: RoomLightGrid): void => { for (let y = 0.9; y <= 2.1; y += 0.1) for (let z = -0.6; z <= 0; z += 0.1) into.block(-1.4, y, z); };
            expect(sunned().openShare(window)).toBe(1);
            expect(sunned(curtain).openShare(window)).toBeLessThan(0.8);
        });
    });
});
