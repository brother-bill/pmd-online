import { clamp, clamp01 } from './clamp';

describe('clamp', () => {
    it('holds a value inside the range', () => {
        expect(clamp(5, 0, 10)).toBe(5);
        expect(clamp(-3, 0, 10)).toBe(0);
        expect(clamp(13, 0, 10)).toBe(10);
    });

    it('lets low win when the range is inverted', () => {
        expect(clamp(5, 8, 2)).toBe(8);
        expect(clamp(-5, 8, 2)).toBe(8);
    });

    it('takes infinite bounds as no bound', () => {
        expect(clamp(-1e9, Number.NEGATIVE_INFINITY, 1)).toBe(-1e9);
        expect(clamp(1e9, 0, Number.POSITIVE_INFINITY)).toBe(1e9);
    });

    it('passes NaN through', () => {
        expect(clamp(Number.NaN, 0, 1)).toBeNaN();
    });
});

describe('clamp01', () => {
    it('holds a value inside 0..1', () => {
        expect(clamp01(0.25)).toBe(0.25);
        expect(clamp01(-2)).toBe(0);
        expect(clamp01(2)).toBe(1);
        expect(clamp01(Number.POSITIVE_INFINITY)).toBe(1);
    });

    it('passes NaN through', () => {
        expect(clamp01(Number.NaN)).toBeNaN();
    });
});
