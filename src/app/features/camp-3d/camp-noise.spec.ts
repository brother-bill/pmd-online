import { describe, expect, it } from 'vitest';

import { fbm, hash2, lerp, noise3, smoothstep, valueNoise } from './camp-noise';

/** The camp world's noise (ticket #3338): deterministic, bounded, smooth. */

describe('camp noise', () => {
    it('hashes a lattice point into [0, 1), the same every time', () => {
        for (const [i, j] of [[0, 0], [1, -1], [-40, 977], [123456, -654321]]) {
            const h = hash2(i, j);
            expect(h).toBeGreaterThanOrEqual(0);
            expect(h).toBeLessThan(1);
            expect(hash2(i, j)).toBe(h);
        }
        expect(hash2(1, 2)).not.toBe(hash2(2, 1));
    });

    it('is lattice noise in [-1, 1], equal to the hash on the lattice and continuous between', () => {
        expect(valueNoise(3, 4)).toBeCloseTo(hash2(3, 4) * 2 - 1, 12);
        for (let k = 0; k < 200; k++) {
            const x = k * 0.37 - 30;
            const y = k * 0.71 - 50;
            const n = valueNoise(x, y);
            expect(Math.abs(n)).toBeLessThanOrEqual(1);
            expect(Math.abs(valueNoise(x + 1e-6, y) - n)).toBeLessThan(1e-4);
        }
    });

    it('sums octaves into a bounded fbm, and a 3D noise from three 2D ones', () => {
        for (let k = 0; k < 100; k++) {
            expect(Math.abs(fbm(k * 0.53, -k * 0.29))).toBeLessThan(1);
            expect(Math.abs(fbm(k * 0.53, -k * 0.29, 2))).toBeLessThan(0.75);
            expect(Math.abs(noise3(k * 0.1, k * 0.2, k * 0.3))).toBeLessThanOrEqual(1);
        }
        expect(fbm(1.5, 2.5, 1)).toBeCloseTo(0.5 * valueNoise(1.5, 2.5), 12);
    });

    it('steps and blends as GLSL does', () => {
        expect([smoothstep(0, 1, -1), smoothstep(0, 1, 0.5), smoothstep(0, 1, 2)]).toEqual([0, 0.5, 1]);
        expect(smoothstep(9, 46, 9)).toBe(0);
        expect(lerp(2, 6, 0.25)).toBe(3);
    });
});
