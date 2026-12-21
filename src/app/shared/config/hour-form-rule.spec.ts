import { HOUR_RULE_SINCE, hourFormChangeOpen, hourFormFixedFlag } from './hour-form-rule';

/** Owner 2026-12-19, option B: a Lycanroc's form is permanent; one from before the hour rule changes once. */
describe('hour-form-rule', () => {
    const before = { id: 'old-lycanroc', recruitedAt: '2026-09-01T00:00:00.000Z' };
    const after = { id: 'new-lycanroc', recruitedAt: '2026-12-19T12:00:00.000Z' };

    it('opens the one change for a Pokémon that joined before the rule, until its flag is set', () => {
        expect(hourFormChangeOpen(before, {})).toBe(true);
        expect(hourFormChangeOpen(before, undefined)).toBe(true);
        expect(hourFormChangeOpen(before, { [hourFormFixedFlag('old-lycanroc')]: true })).toBe(false);
        // Another row's flag is not this one's.
        expect(hourFormChangeOpen(before, { [hourFormFixedFlag('new-lycanroc')]: true })).toBe(true);
    });

    it('gives no change to a Pokémon that joined at or after the rule, nor to one with no readable arrival', () => {
        expect(hourFormChangeOpen(after, {})).toBe(false);
        expect(hourFormChangeOpen({ id: 'edge', recruitedAt: HOUR_RULE_SINCE }, {})).toBe(false);
        expect(hourFormChangeOpen({ id: 'edge', recruitedAt: '2026-12-18T04:59:59.999Z' }, {})).toBe(true);
        expect(hourFormChangeOpen({ id: 'odd', recruitedAt: 'not a date' }, {})).toBe(false);
        expect(hourFormChangeOpen({ id: 'none' }, {})).toBe(false);
    });

    it('keys the flag on the roster id, within the save contract’s record key bound', () => {
        expect(hourFormFixedFlag('abc')).toBe('hour-form-fixed:abc');
        // A register uuid (36) or a local id well past it still fits `recordKeyMax` (128).
        expect(hourFormFixedFlag('x'.repeat(64)).length).toBeLessThanOrEqual(128);
    });
});
