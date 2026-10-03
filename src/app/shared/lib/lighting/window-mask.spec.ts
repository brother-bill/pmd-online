import { describe, expect, it } from 'vitest';
import { windowMask } from './window-mask';
import type { WindowSeed } from './lighting.types';

function pixels(width: number, height: number, value: number): Uint8ClampedArray {
    const result = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < result.length; i += 4) result.set([value, value, value, 255], i);
    return result;
}
const seed: WindowSeed = { x: 3, y: 3, opening: { x: 2, y: 2, width: 4, height: 4 } };
describe('bounded window masks', () => {
    it('cannot escape an authored opening into a connected dark roof', () => {
        const source = pixels(8, 8, 20);
        const mask = windowMask(source, 8, 8, [seed]);
        expect(mask).toMatchObject({ x: 2, y: 2, width: 4, height: 4 });
        expect(mask?.pixels.filter((_, i) => i % 4 === 3).every(alpha => alpha === 255)).toBe(true);
        expect(mask).toEqual(windowMask(source, 8, 8, [seed, seed]));
        expect(mask?.pixels[0]).toBe(255);
        expect(mask?.pixels[1]).toBeLessThan(mask?.pixels[mask.pixels.length - 3] ?? 0);
    });
    it('rejects oversized fills, oversized bounds and seeds outside bounds', () => {
        const source = pixels(8, 8, 20);
        expect(windowMask(source, 8, 8, [{ ...seed, maxPixels: 2 }])).toBeNull();
        expect(windowMask(source, 8, 8, [{ ...seed, x: 0 }])).toBeNull();
        expect(windowMask(source, 8, 8, [{ ...seed, opening: { x: 0, y: 0, width: 100, height: 100 } }])).toBeNull();
    });
    it('spills exactly one or two source pixels, never beyond the opening or through transparent pixels', () => {
        const source = pixels(9, 9, 200);
        source.set([10, 10, 10, 128], (4 * 9 + 4) * 4);
        const centre = { x: 4, y: 4, opening: { x: 1, y: 1, width: 7, height: 7 } };
        expect(windowMask(source, 9, 9, [{ ...centre, rimPixels: 1 }])).toMatchObject({ x: 3, y: 3, width: 3, height: 3 });
        const mask = windowMask(source, 9, 9, [{ ...centre, rimPixels: 2 }]);
        expect(mask).toMatchObject({ x: 2, y: 2, width: 5, height: 5 });
        expect(mask?.pixels[(2 * 5 + 2) * 4 + 3]).toBe(128);
        expect(mask?.pixels[3]).toBeLessThan(mask?.pixels[(1 * 5 + 1) * 4 + 3] ?? 0);
        source[(3 * 9 + 3) * 4 + 3] = 0;
        expect(windowMask(source, 9, 9, [{ ...centre, rimPixels: 1 }])?.pixels[3]).toBe(0);
    });
    it('does not traverse diagonal or bright barriers', () => {
        const source = pixels(8, 8, 200);
        source.set([10, 10, 10, 255], (3 * 8 + 3) * 4);
        source.set([10, 10, 10, 255], (4 * 8 + 4) * 4);
        const mask = windowMask(source, 8, 8, [{ ...seed, rimPixels: 1 }]);
        expect(mask?.pixels.filter((_, i) => i % 4 === 3 && mask.pixels[i] === 255)).toHaveLength(1);
    });
});
