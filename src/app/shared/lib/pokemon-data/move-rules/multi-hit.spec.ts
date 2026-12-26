import { toID } from '@pkmn/data';
import { setGameplayRng } from '../../util/rng';
import { BALANCE } from '../../../config/balance.config';
import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { getPMDMove } from '../pmd-move-adapter';
import { pmdGenerations } from '../pmd-generations';
import {
    cappedHitCount,
    dexHitCount,
    expectedHitCount,
    fewestHitCount,
    multiHitRule,
    resolveConfusesUser,
    resolveHits,
    rampageStrikePower,
    rollHitCount,
    splitsRampagePower,
    strikeDamageFactor,
} from './multi-hit';

describe('move rules: multi-hit', () => {
    it('reads the dex count: a range, a fixed count, or none', () => {
        expect(resolveHits(moveRuleInput('Tail Slap'))).toEqual({ value: { min: 2, max: 5 }, source: 'dex' });
        expect(resolveHits(moveRuleInput('Twin Beam'))).toEqual({ value: { min: 2, max: 2 }, source: 'dex' });
        expect(resolveHits(moveRuleInput('Tackle')).value).toBeNull();
        expect(dexHitCount(10)).toEqual({ min: 10, max: 10 });
        expect(dexHitCount(undefined)).toBeNull();
    });

    it('takes Explorers of Sky\'s count for every EoS multi-hit, the same as the dex but for Triple Kick\'s rise', () => {
        const eos = [
            'Arm Thrust', 'Barrage', 'Bone Rush', 'Bullet Seed', 'Comet Punch', 'Double Slap', 'Fury Attack',
            'Fury Swipes', 'Icicle Spear', 'Pin Missile', 'Rock Blast', 'Spike Cannon',
            'Bonemerang', 'Double Hit', 'Double Kick', 'Twineedle', 'Triple Kick',
        ];
        for (const name of eos) {
            const input = moveRuleInput(name);
            expect(input.isEos, name).toBe(true);
            const resolved = resolveHits(input);
            expect(resolved.source, name).toBe('eos');
            const dex = dexHitCount(input.dex?.multihit);
            expect({ min: resolved.value?.min, max: resolved.value?.max }, name).toEqual(dex);
        }
        expect(resolveHits(moveRuleInput('Triple Kick')).value).toEqual({ min: 3, max: 3, rising: true });
        expect(resolveHits(moveRuleInput('Fury Attack')).value?.rising).toBeUndefined();
    });

    it('strikes Fury Cutter twice, Explorers\' count, where the dex strikes once', () => {
        const input = moveRuleInput('Fury Cutter');
        expect(input.isEos).toBe(true);
        expect(dexHitCount(input.dex?.multihit)).toBeNull();
        expect(resolveHits(input)).toEqual({ value: { min: 2, max: 2 }, source: 'eos' });
        expect(expectedHitCount(resolveHits(input).value)).toBe(2);
    });

    it('caps a non-EoS count at BALANCE.moveRules.hitCap and lets Triple Axel rise (doc 83 §4.4)', () => {
        const cap = BALANCE.moveRules.hitCap;
        expect(resolveHits(moveRuleInput('Population Bomb'))).toEqual({ value: { min: cap, max: cap }, source: 'rule' });
        expect(resolveHits(moveRuleInput('Triple Axel'))).toEqual({ value: { min: 3, max: 3, rising: true }, source: 'rule' });
        expect(cappedHitCount(moveRuleInput('Surging Strikes'), { min: 3, max: 3 })).toBeUndefined();
        expect(cappedHitCount(moveRuleInput('Scale Shot'), { min: 2, max: 5 })).toBeUndefined();
        // An EoS move never reaches the rule, whatever its count.
        expect(cappedHitCount(moveRuleInput('Fury Attack'), { min: 9, max: 9 })).toBeUndefined();
    });

    it('scales a rising move\'s nth strike by n and nothing else', () => {
        const kick = resolveHits(moveRuleInput('Triple Kick')).value;
        expect([0, 1, 2].map(strike => strikeDamageFactor(kick, strike))).toEqual([1, 2, 3]);
        expect(strikeDamageFactor({ min: 2, max: 5 }, 3)).toBe(1);
        expect(strikeDamageFactor(null, 0)).toBe(1);
    });

    it('rampages Outrage and Petal Dance 2 to 5 strikes and Thrash three, then confuses the user, by Explorers of Sky (doc 83 §3.1)', () => {
        const counts: Record<string, { min: number; max: number }> = {
            Outrage: { min: 2, max: 5 },
            'Petal Dance': { min: 2, max: 5 },
            // Sky's Thrash: "attacks three times facing in random directions".
            Thrash: { min: 3, max: 3 },
        };
        for (const [name, count] of Object.entries(counts)) {
            const input = moveRuleInput(name);
            expect(input.isEos, name).toBe(true);
            // The dex's one strike and turn lock are not what the dungeon plays.
            expect(input.dex?.multihit, name).toBeUndefined();
            expect(resolveHits(input), name).toEqual({ value: count, source: 'eos' });
            expect(resolveConfusesUser(input), name).toEqual({ value: true, source: 'eos' });
            expect(mechanicsOf(input).categories, name).toContain('multi-hit');
        }
    });

    it('gives Raging Fury, a move Sky never had, Outrage\'s rampage as the rule (doc 83a)', () => {
        const input = moveRuleInput('Raging Fury');
        expect(input.isEos).toBe(false);
        expect(resolveHits(input)).toEqual({ value: { min: 2, max: 5 }, source: 'rule' });
        expect(resolveConfusesUser(input)).toEqual({ value: true, source: 'rule' });
    });

    it('splits a rampage\'s power over its strikes: about one strong hit a use on average (owner 2026-12-21)', () => {
        // The factor is the inverse of the [2, 5] spread's mean strike count.
        const mean = expectedHitCount({ min: 2, max: 5 });
        expect(BALANCE.rampageStrikePowerFactor * mean).toBeGreaterThan(0.95);
        expect(BALANCE.rampageStrikePowerFactor * mean).toBeLessThan(1.05);
        for (const name of ['Outrage', 'Thrash', 'Petal Dance', 'Raging Fury']) {
            const dexPower = pmdGenerations.get(9).moves.get(name)!.basePower;
            const strike = getPMDMove(name).basePower;
            expect(strike, name).toBe(Math.round(dexPower * BALANCE.rampageStrikePowerFactor));
            expect(rampageStrikePower(toID(name), dexPower), name).toBe(strike);
            const hits = expectedHitCount(resolveHits(moveRuleInput(name)).value);
            // A use's strikes add up to within 10% of one hit of the dex power.
            expect(Math.abs(strike * hits - dexPower) / dexPower, name).toBeLessThan(0.1);
            expect(splitsRampagePower(toID(name)), name).toBe(true);
        }
        // Every other move keeps its own power, multi-hits included.
        for (const name of ['Tackle', 'Fury Attack', 'Double Kick', 'Dragon Claw']) {
            expect(getPMDMove(name).basePower, name).toBe(pmdGenerations.get(9).moves.get(name)!.basePower);
            expect(splitsRampagePower(toID(name)), name).toBe(false);
        }
    });

    it('confuses no other user: a plain move, a multi-hit, and an override can take it away', () => {
        expect(resolveConfusesUser(moveRuleInput('Tackle'))).toEqual({ value: false, source: 'dex' });
        expect(resolveConfusesUser(moveRuleInput('Fury Attack'))).toEqual({ value: false, source: 'dex' });
        const calm = { ...moveRuleInput('Outrage'), mechanics: { confusesUser: false } };
        expect(resolveConfusesUser(calm)).toEqual({ value: false, source: 'override' });
        expect(mechanicsOf(calm).confusesUser).toBe(false);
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
        // A rising use is worth 1 + 2 + 3 strikes of its first.
        expect(expectedHitCount({ min: 3, max: 3, rising: true })).toBe(6);
    });

    it('counts the fewest strikes a use makes', () => {
        expect(fewestHitCount(null)).toBe(1);
        expect(fewestHitCount({ min: 2, max: 2 })).toBe(2);
        expect(fewestHitCount({ min: 2, max: 5 })).toBe(2);
        expect(fewestHitCount({ min: 3, max: 3, rising: true })).toBe(6);
        // Rollout's five, ×1 to ×1.4.
        expect(fewestHitCount(resolveHits(moveRuleInput('Rollout')).value)).toBeCloseTo(5.99, 1);
    });

    it('holds a move with more than one strike', () => {
        const fury = moveRuleInput('Fury Attack');
        expect(multiHitRule.matches(fury, mechanicsOf(fury))).toBe(true);
        const tackle = moveRuleInput('Tackle');
        expect(multiHitRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
