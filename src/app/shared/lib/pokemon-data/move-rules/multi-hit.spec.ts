import { setGameplayRng } from '../../util/rng';
import { BALANCE } from '../../../config/balance.config';
import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { dexHitCount, expectedHitCount, multiHitRule, resolveHits, rollHitCount } from './multi-hit';

describe('move rules: multi-hit', () => {
    it('reads the dex count: a range, a fixed count, or none', () => {
        expect(resolveHits(moveRuleInput('Fury Attack'))).toEqual({ value: { min: 2, max: 5 }, source: 'dex' });
        expect(resolveHits(moveRuleInput('Double Kick')).value).toEqual({ min: 2, max: 2 });
        expect(resolveHits(moveRuleInput('Population Bomb')).value).toEqual({ min: 10, max: 10 });
        expect(resolveHits(moveRuleInput('Tackle')).value).toBeNull();
        expect(dexHitCount(undefined)).toBeNull();
    });

    it('takes an override over the dex', () => {
        const input = { ...moveRuleInput('Population Bomb'), mechanics: { hits: { min: 5, max: 5 } } };
        expect(resolveHits(input)).toEqual({ value: { min: 5, max: 5 }, source: 'override' });
        const single = { ...moveRuleInput('Fury Attack'), mechanics: { hits: null } };
        expect(resolveHits(single)).toEqual({ value: null, source: 'override' });
        expect(multiHitRule.matches(single, mechanicsOf(single))).toBe(false);
    });

    it('draws once for the [2, 5] spread on BALANCE.multihitDistribution, never for a fixed count', () => {
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0.5;
        });
        expect(rollHitCount(null)).toBe(1);
        expect(rollHitCount({ min: 3, max: 3 })).toBe(3);
        expect(draws).toBe(0);
        const expected = BALANCE.multihitDistribution.find(entry => 0.5 < entry.cumulativeChance)?.hits;
        expect(rollHitCount({ min: 2, max: 5 })).toBe(expected);
        expect(draws).toBe(1);
        // Any other range is uniform: 0.5 over [1, 3] is the middle.
        expect(rollHitCount({ min: 1, max: 3 })).toBe(2);
        expect(draws).toBe(2);
    });

    it('expects the mean of those odds', () => {
        expect(expectedHitCount(null)).toBe(1);
        expect(expectedHitCount({ min: 2, max: 2 })).toBe(2);
        expect(expectedHitCount({ min: 2, max: 4 })).toBe(3);
        expect(expectedHitCount({ min: 2, max: 5 })).toBeCloseTo(3.1);
    });

    it('holds a move with more than one strike', () => {
        const fury = moveRuleInput('Fury Attack');
        expect(multiHitRule.matches(fury, mechanicsOf(fury))).toBe(true);
        const tackle = moveRuleInput('Tackle');
        expect(multiHitRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
