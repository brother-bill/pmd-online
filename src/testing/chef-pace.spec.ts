import { describe, expect, it } from 'vitest';
import { chefPaceOver, type ChefTrailRow } from '../../e2e/helpers/chef-pace';

/** The café e2e's pace reading (`e2e/helpers/chef-pace.ts`), without a browser. */

const RIGHT = 3;

/** A chef standing at `x0` for two ticks, then walking right `step` a tick for `ticks`, stopped by whatever is at `room`. */
function walk(x0: number, step: number, ticks: number, room = Infinity, run = false): ChefTrailRow[] {
    const rows: ChefTrailRow[] = [0, 1].map(i => ({ tick: 381 + i, x: x0, move: 0, run: false }));
    for (let i = 1; i <= ticks; i++) rows.push({ tick: 382 + i, x: x0 + Math.min(i * step, room), move: RIGHT, run });
    return rows;
}

describe('chefPaceOver', () => {
    it('reads the walk of the 2026-12-23 nightly, whose two-tick frame hid tick 385 from a sampler', () => {
        const pace = chefPaceOver(walk(1126, 128, 6), { dir: RIGHT, run: false, x0: 1126, room: 858, ticks: 2 });
        expect(pace).toEqual({ unitsPerTick: 128, sprinting: false });
    });

    it('has two whole sprint ticks in the shortest lane a sample is taken in, the tick into the wall left out', () => {
        const pace = chefPaceOver(walk(0, 192, 8, 768, true), { dir: RIGHT, run: true, x0: 0, room: 768, ticks: 2 });
        expect(pace).toEqual({ unitsPerTick: 192, sprinting: true });
        const long = chefPaceOver(walk(0, 192, 8, 768, true), { dir: RIGHT, run: true, x0: 0, room: 768, ticks: 4 });
        expect(long.unitsPerTick).toBe(192);
    });

    it('starts at the gait asked for, not at a step taken before Shift was read', () => {
        const rows = walk(0, 128, 1).concat([1, 2, 3].map(i => ({ tick: 383 + i, x: 128 + i * 192, move: RIGHT, run: true })));
        expect(chefPaceOver(rows, { dir: RIGHT, run: true, x0: 0, room: 5000, ticks: 4 })).toEqual({ unitsPerTick: 192, sprinting: true });
    });

    it('refuses a walk with fewer than two whole ticks, and one that stopped', () => {
        const asked = { dir: RIGHT, run: false, x0: 0, room: 5000, ticks: 4 };
        expect(() => chefPaceOver(walk(0, 128, 2), asked)).toThrow('fewer than two whole ticks');
        expect(() => chefPaceOver([], asked)).toThrow('fewer than two whole ticks');
        expect(() => chefPaceOver(walk(0, 128, 6, 256), asked)).toThrow('stood still on tick 385');
    });
});
