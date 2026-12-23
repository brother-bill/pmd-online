import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { rosterCapWarningStep } from './roster-cap-warning';

const { belowCap, step } = BALANCE.rosterCapWarning;

/** Every number is counted from the cap, so raising the cap leaves this spec alone. */
describe.each([
    ["today's cap", BALANCE.rosterCap],
    ['a cap twice as big', BALANCE.rosterCap * 2],
])('rosterCapWarningStep at %s', (_name, cap) => {
    const first = cap - belowCap;

    it.each([
        ['an empty roster', 0, null],
        ['one short of the first warning', first - 1, null],
        ['the first warning', first, first],
        ['one short of the second', first + step - 1, first],
        ['the second', first + step, first + step],
        ['one short of the cap', cap - 1, cap - step],
        ['the cap', cap, cap],
        ['over the cap', cap + 1, cap],
    ])('%s', (_case, count, expected) => {
        expect(rosterCapWarningStep(count, cap)).toBe(expected);
    });
});

it('reads BALANCE.rosterCap when no cap is given', () => {
    expect(rosterCapWarningStep(BALANCE.rosterCap - belowCap - 1)).toBeNull();
    expect(rosterCapWarningStep(BALANCE.rosterCap - belowCap)).toBe(BALANCE.rosterCap - belowCap);
    expect(rosterCapWarningStep(BALANCE.rosterCap + 1)).toBe(BALANCE.rosterCap);
});
