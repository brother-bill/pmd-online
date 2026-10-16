import { isRecord } from './is-record';

describe('isRecord', () => {
    it('accepts a plain object, empty or not', () => {
        expect(isRecord({})).toBe(true);
        expect(isRecord({ a: 1 })).toBe(true);
        expect(isRecord(Object.create(null))).toBe(true);
    });

    it.each([
        ['null', null],
        ['undefined', undefined],
        ['an array', []],
        ['a filled array', [1, 2]],
        ['a string', '{}'],
        ['a number', 1],
        ['a boolean', true],
        ['a function', () => ({})],
    ])('rejects %s', (_label, value) => {
        expect(isRecord(value)).toBe(false);
    });
});
