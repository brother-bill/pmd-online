import { describe, expect, it } from 'vitest';
import { coatSaltOn, lateNumberOf, numberAskDay, numberAskDayOf } from './late-number';

const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
const LATE = { numberKey, coatSalt: 1000, fromFloor: 4 };

describe('a run number that came on the way', () => {
    it('reads back whole, or not at all', () => {
        expect(lateNumberOf({ ...LATE, more: 1 })).toEqual(LATE);
        expect(lateNumberOf({ ...LATE, fromFloor: 100_000, coatSalt: 0x7fffffff })).toBeDefined();
        for (const bad of [
            null, 'x', {}, { ...LATE, numberKey: 'n' }, { ...LATE, coatSalt: 0 }, { ...LATE, coatSalt: 2 ** 31 }, { ...LATE, coatSalt: 1.5 },
            { ...LATE, fromFloor: 1 }, { ...LATE, fromFloor: 100_001 }, { ...LATE, fromFloor: '4' },
        ]) expect(lateNumberOf(bad), JSON.stringify(bad)).toBeUndefined();
    });

    it('is the salt of its floors, and the run\'s own the salt of the ones before', () => {
        expect([1, 3, 4, 9].map(floor => coatSaltOn({ coatSalt: 7, lateNumber: LATE }, floor))).toEqual([7, 7, 1000, 1000]);
        expect(coatSaltOn({ coatSalt: 7 }, 4)).toBe(7);
        expect(coatSaltOn({}, 4)).toBeUndefined();
    });

    it('may be asked for at once with no answer, on the next game day past the limit, else never', () => {
        // 1:30 AM and 2:30 AM in New York: the game day changes in between
        const [before, after] = [new Date('2027-01-05T06:30:00Z'), new Date('2027-01-05T07:30:00Z')];
        for (const why of ['no-answer', 'busy'] as const) {
            expect(numberAskDay(why, before)).toBe('2027-01-04');
            expect(numberAskDay(why, after)).toBe('2027-01-05');
        }
        expect(numberAskDay('day-cap', before)).toBe('2027-01-05');
        expect(numberAskDay('day-cap', after)).toBe('2027-01-06');
        expect(numberAskDay('signed-out', after)).toBeUndefined();
        expect(numberAskDay('refused', after)).toBeUndefined();
        expect(numberAskDayOf('2027-01-05')).toBe('2027-01-05');
        for (const bad of ['', 'soon', 20270105, null, '2027-01-05T00:00']) expect(numberAskDayOf(bad)).toBeUndefined();
    });
});
