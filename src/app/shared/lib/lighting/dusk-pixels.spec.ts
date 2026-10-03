import { describe, expect, it } from 'vitest';
import { duskPixels } from './dusk-pixels';

describe('dusk RGBA grade', () => {
    it('preserves alpha, transparent hidden RGB, and the input buffer', () => {
        const source = new Uint8ClampedArray([3, 80, 9, 0, 30, 60, 90, 127]);
        const before = source.slice(), result = duskPixels(source);
        expect(source).toEqual(before);
        expect([...result.slice(0, 4)]).toEqual([3, 80, 9, 0]);
        expect(result[7]).toBe(127);
    });
    it('grades representative green, warm, white and black pixels once', () => {
        const grade = (r: number, g: number, b: number): number[] => [...duskPixels(new Uint8ClampedArray([r, g, b, 255]))];
        expect(grade(40, 180, 40)).toEqual([61, 109, 96, 255]);
        expect(grade(220, 150, 50)).toEqual([165, 104, 52, 255]);
        expect(grade(255, 255, 255)).toEqual([190, 168, 216, 255]);
        expect(grade(0, 0, 0)).toEqual([12, 12, 12, 255]);
    });
});
