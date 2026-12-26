import { describe, expect, it } from 'vitest';

import { nearFor } from './orbit-placement';

describe('how near the lens starts to draw', () => {
    it('tells the layers of a picture apart from as far as a home is ever seen', () => {
        // The step between two depths of a 24 bit buffer, at `dist`, meters.
        const step = (dist: number, near: number): number => dist ** 2 / (near * 2 ** 24);
        for (const dist of [2.5, 7, 13, 25, 45]) expect(step(dist, nearFor(dist, 0.05))).toBeLessThan(0.00005);
        // What it was: coarser than the half millimeter between the thinnest layers.
        expect(step(25, 0.05)).toBeGreaterThan(0.0005);
    });

    it('never starts nearer than the view asks, nor past what is looked at', () => {
        expect(nearFor(0.1, 0.05)).toBe(0.05);
        expect(nearFor(2.5, 0.05)).toBeLessThan(0.5);
    });
});
