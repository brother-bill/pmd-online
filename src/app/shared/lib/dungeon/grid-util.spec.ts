import { describe, expect, it } from 'vitest';
import { ALL_OFFSETS, CARDINAL_FIRST_OFFSETS, ROW_MAJOR_OFFSETS } from './grid-util';

/**
 * The ordered neighbour tables replaced local copies whose walk order fed a
 * log sequence (Synchronize / Aftermath) or a peer's spawn tile (mp-spawn).
 * These pin each table to the literal it replaced, so a reorder is red here
 * before it is a desync somewhere else.
 */
describe('grid-util ordered neighbour tables', () => {
    it('ROW_MAJOR_OFFSETS is the old turn-engine NEIGHBOR_OFFSETS, in order', () => {
        expect(ROW_MAJOR_OFFSETS.map(o => [o.x, o.y])).toEqual([
            [-1, -1], [0, -1], [1, -1],
            [-1, 0], [1, 0],
            [-1, 1], [0, 1], [1, 1],
        ]);
    });

    it('CARDINAL_FIRST_OFFSETS is the old mp-spawn NEIGHBORS, in order', () => {
        expect(CARDINAL_FIRST_OFFSETS).toEqual([
            { x: 0, y: -1 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
            { x: -1, y: 0 },
            { x: 1, y: -1 },
            { x: 1, y: 1 },
            { x: -1, y: 1 },
            { x: -1, y: -1 },
        ]);
    });

    it('every ordered table holds the same 8 deltas as ALL_OFFSETS', () => {
        const key = (o: { x: number; y: number }) => `${o.x},${o.y}`;
        const all = ALL_OFFSETS.map(key).sort();
        expect(ROW_MAJOR_OFFSETS.map(key).sort()).toEqual(all);
        expect(CARDINAL_FIRST_OFFSETS.map(key).sort()).toEqual(all);
    });
});
