import { describe, expect, it } from 'vitest';

import { FLOOR_LAYS, WALL_LAYS, layOut, type Face } from './home-lay';

/** A flat piece from 0,0 with a mark of its own in each tile: its `u` is which it was. */
function tiles(xs: readonly number[], zs: readonly number[]): Face[] {
    const out: Face[] = [];
    for (let i = 0; i + 1 < xs.length; i++) {
        for (let k = 0; k + 1 < zs.length; k++) {
            const at = (x: number, z: number) => [x, 0, z, 0, 1, 0, (i + k) % 2, 0] as const;
            const [a, b, c, d] = [at(xs[i], zs[k]), at(xs[i], zs[k + 1]), at(xs[i + 1], zs[k + 1]), at(xs[i + 1], zs[k])];
            out.push([a, b, c], [a, c, d]);
        }
    }
    return out;
}

/** Seen from above; negative where a face looks down. */
const area = (faces: readonly Face[]): number => faces.reduce((sum, [a, b, c]) => sum + ((c[0] - a[0]) * (b[2] - a[2]) - (b[0] - a[0]) * (c[2] - a[2])) / 2, 0);
const mark = (faces: readonly Face[], x: number, z: number): number | null => {
    const side = (a: readonly number[], b: readonly number[]): number => (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]);
    const found = faces.find(([a, b, c]) => {
        const [p, q, r] = [side(a, b), side(b, c), side(c, a)];
        return (p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0);
    });
    return found ? found[0][6] : null;
};

describe('how a floor of the pack is laid over a room', () => {
    // Tiles of 0.8 m in a piece whose edges run through tiles, as the pack's do.
    const check = tiles([0, 0.3, 1.1, 1.9, 2.7, 3.5, 4], [0, 0.5, 1.3, 2.1, 2.9, 3.7, 4]);
    const lay = { x: [0.3, 1.9], z: [0.5, 2.1] } as const;

    it.each([[4, 4], [8, 8], [12, 12], [3.5, 11]])('covers all of a room of %d by %d m, facing up, and no more', (long, deep) => {
        const over = area(layOut(check, lay, long, deep)) / (long * deep);
        // Each lies a little under the next.
        expect(over).toBeGreaterThanOrEqual(1 - 1e-6);
        expect(over).toBeLessThan(1.01);
    });

    it('goes on with its pattern over every seam, whole tiles only', () => {
        const laid = layOut(check, lay, 12, 12);
        const first = mark(laid, 0.4, 0.4)!;
        for (let i = 0; i < 15; i++) for (let k = 0; k < 15; k++) expect(mark(laid, 0.4 + i * 0.8, 0.4 + k * 0.8)).toBe((first + i + k) % 2);
    });

    it('shifts each row of a pattern whose blocks swap places', () => {
        const row = tiles([0, 1, 2], [0, 1]);
        const laid = layOut(row, { x: [0, 2], z: [0, 1], slide: 1 }, 6, 4);
        expect([0, 1, 2, 3].map(z => mark(laid, 0.5, z + 0.5))).toEqual([0, 1, 0, 1]);
        expect(area(laid) / 24).toBeCloseTo(1, 1);
    });

    it('goes on along a wall from where the stretch before it ended', () => {
        const wall = tiles([0, 1, 2], [0, 1]);
        const whole = layOut(wall, { x: [0, 2] }, 9, 0);
        const rest = layOut(wall, { x: [0, 2] }, 5.7, 0, 3.3);
        for (const x of [0.1, 0.9, 2.4, 5.5]) expect(mark(rest, x, 0.5)).toBe(mark(whole, x + 3.3, 0.5));
    });

    describe('of boards', () => {
        const rows = [0.1, 0.6, 1.1, 1.6];
        const joints = [[0.9, 2.9], [0.4, 2.1, 3.7], [1.5, 3.2]];
        const boards = { along: 'x', side: 4, rows, joints } as const;
        const faces = tiles([0, 4], [0, 0.1, 0.6, 1.1, 1.6, 2]);

        it('covers the room, whichever way they run', () => {
            expect(area(layOut(faces, boards, 12, 12)) / 144).toBeCloseTo(1.004, 2);
            const turned = faces.map((face): Face => [face[0], face[2], face[1]].map(at => [at[2], at[1], at[0], ...at.slice(3)]) as unknown as Face);
            expect(area(layOut(turned, { ...boards, along: 'z' }, 7, 12)) / 84).toBeCloseTo(1.004, 2);
        });

        it('brings the sheet under a board up to it and gives it the color of that board, as it shows in the joints', () => {
            const raised = faces.map((face): Face => face.map(at => [at[0], 0.15, ...at.slice(2, 6), 0.7, 0.2]) as unknown as Face);
            const laid = layOut([...faces, ...raised], boards, 6, 6);
            expect(new Set(laid.flatMap(face => face.map(at => at[1].toFixed(3))))).toEqual(new Set(['0.150', '0.115']));
            expect(laid.every(face => face.every(at => at[6] === 0.7 && at[7] === 0.2))).toBe(true);
        });

        it('comes out the same each time it is built, and no two rows alike', () => {
            const laid = layOut(faces, boards, 12, 3);
            expect(layOut(faces, boards, 12, 3)).toEqual(laid);
            const ends = [0.25, 0.75, 1.25].map(z => laid.filter(face => face.every(at => Math.abs(at[2] - z) < 0.26)).map(face => Math.max(...face.map(at => at[0])).toFixed(2)).join());
            expect(new Set(ends).size).toBe(3);
        });
    });

    it('leaves out the loose spots its edge cut through', () => {
        const spot = (x: number, z: number, w: number): Face[] => tiles([x, x + w], [z, z + w]);
        const laid = layOut([...tiles([0, 4], [0, 4]), ...spot(1, 1, 0.5), ...spot(3.8, 2, 0.2)], { spots: true, side: 4 }, 8, 8);
        // The ground, and one spot of the two on each of what is laid of it.
        const over = area(laid) - 64;
        expect(over).toBeGreaterThan(0.7);
        expect(over / 0.25).toBeLessThan(7.5);
    });
});

describe('the pack\'s own patterns', () => {
    it('each name one whole repeat inside their piece', () => {
        for (const [file, lay] of [...Object.entries(FLOOR_LAYS), ...Object.entries(WALL_LAYS)]) {
            if ('spots' in lay) continue;
            if ('rows' in lay) {
                expect(lay.joints, file).toHaveLength(lay.rows.length - 1);
                for (const line of [lay.rows, ...lay.joints]) {
                    expect([...line].sort((a, b) => a - b), file).toEqual(line);
                    expect(line[0], file).toBeGreaterThan(0);
                    expect(line[line.length - 1], file).toBeLessThan(lay.side);
                }
                continue;
            }
            for (const span of [lay.x, 'z' in lay ? lay.z : undefined]) {
                if (!span) continue;
                expect(span[0], file).toBeGreaterThanOrEqual(0);
                expect(span[1] - span[0], file).toBeGreaterThan(1);
                expect(span[1], file).toBeLessThan(5.2);
            }
        }
    });
});
