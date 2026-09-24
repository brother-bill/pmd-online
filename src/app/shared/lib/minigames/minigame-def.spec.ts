import { describe, expect, it } from 'vitest';
import { hashSerializable, moveKey } from './minigame-def';

/**
 * `moveKey` is the canonical text every table game compares moves by and the
 * café hashes its state through, so its output is a wire contract: two
 * builds that disagree on one character disagree on every hash. These pin
 * the text itself, including the corners plain JSON would render
 * differently.
 */
describe('moveKey — the canonical text', () => {
    it('sorts keys by code unit, numeric-looking ones included', () => {
        expect(moveKey({ b: 3, A: 4, 10: 1, 2: 2 })).toBe('{10:1,2:2,A:4,b:3}');
        expect(moveKey({ a: 1, b: 2 })).toBe(moveKey({ b: 2, a: 1 }));
    });

    it('skips undefined fields; renders undefined, NaN and Infinity in arrays as null, a hole as nothing', () => {
        expect(moveKey({ a: undefined, b: 1 })).toBe('{b:1}');
        expect(moveKey([undefined, null, Number.NaN, Infinity, -0])).toBe('[null,null,null,null,0]');
        // eslint-disable-next-line no-sparse-arrays
        expect(moveKey([1, , 3])).toBe('[1,,3]');
    });

    it('quotes strings as JSON does, and nests', () => {
        expect(moveKey({ s: 'x"y', t: [true, false], o: { z: 'é' } })).toBe('{o:{z:"é"},s:"x\\"y",t:[true,false]}');
        expect(moveKey('plain')).toBe('"plain"');
        expect(moveKey(undefined)).toBe('null');
    });

    it('hashes the same text to the same 32-bit number', () => {
        expect(hashSerializable({ b: [1, 2], a: 'x' })).toBe(hashSerializable({ a: 'x', b: [1, 2] }));
        expect(hashSerializable({ a: 1 })).not.toBe(hashSerializable({ a: 2 }));
    });
});
