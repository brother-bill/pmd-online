import { describe, expect, it } from 'vitest';

import { LAKE_PHASE_SCENE_KEYS, addedLines, arcPoint, lakeActionFor, lakeActionIdle } from './lake-reel';

describe('lake fishing presentation rules', () => {
    it('draws a parabolic cast/catch arc with clamped endpoints', () => {
        const from = { x: 0, y: 0, z: -10 };
        const to = { x: 0.5, y: 0.45, z: -2.3 };
        expect(arcPoint(from, to, 0, 2)).toEqual(from);
        expect(arcPoint(from, to, 1, 2)).toEqual(to);
        expect(arcPoint(from, to, 3, 2)).toEqual(to);
        expect(arcPoint(from, to, 0.5, 2).y).toBeCloseTo((from.y + to.y) / 2 + 2, 9);
    });

    it('offers Cast at rest and after a result, waits while the line is out, strikes on the bite', () => {
        // Owner playtest 2026-09-27: nothing casts on its own, and a miss
        // hands the lake back to the player rather than recasting for them.
        for (const phase of ['idle', 'landed', 'missed'] as const) {
            expect(lakeActionFor(phase), phase).toBe('cast');
            expect(lakeActionIdle(phase), phase).toBe(false);
        }
        for (const phase of ['starting', 'wait'] as const) {
            expect(lakeActionFor(phase), phase).toBe('waiting');
            expect(lakeActionIdle(phase), phase).toBe(true);
        }
        expect(lakeActionFor('bite')).toBe('strike');
        expect(lakeActionIdle('bite')).toBe(false);
    });

    it('gives every fishing phase an accessible canvas name, the resting lake included', () => {
        for (const phase of ['idle', 'starting', 'wait', 'bite', 'landed', 'missed'] as const) {
            expect(LAKE_PHASE_SCENE_KEYS[phase], phase).toMatch(/^story\.fishing\.ui\.lake\.phase\./);
        }
    });

    it('announces only the newly added fishing log lines', () => {
        expect(addedLines(['a', 'b'], ['a', 'b', 'c'])).toEqual(['c']);
        expect(addedLines(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual(['d']);
        expect(addedLines(['old'], ['cast'])).toEqual(['cast']);
    });
});
