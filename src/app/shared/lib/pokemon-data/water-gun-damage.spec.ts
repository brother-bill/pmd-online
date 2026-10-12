import { describe, expect, it } from 'vitest';
import { calculate, Field, Move, Pokemon } from '@smogon/calc';

import { calculatePMDDamage, pmdWeatherScalar } from './pmd-damage';
import { pmdGenerations } from './pmd-generations';
import { getPMDMove } from './pmd-move-adapter';
import { moveDamageRule, resolveMovePower } from './pmd-move-power';
import { calcPMDTypeEffectiveness } from './pmd-type-effectiveness';

/**
 * Play report, 2026-10-09: Lv17 Wartortle critically hits Lv16 Kingdra
 * with Water Gun for 1 in Groudon's sun. The mainline engine rounds BEFORE
 * we replace its double resistance: sunny crit range [1, 1], midpoint 1,
 * type adjustment 0.49 / 0.25 = 1.96, team divisor 1, PMD weather scalar 1,
 * move scalar 1. PMD variance spans 1.715–2.205, flooring to 1–2.
 * This is an ordinary power-formula move, not a special-move regression.
 */
describe('reported Wartortle Water Gun into Kingdra', () => {
    const context = {
        attackerLevel: 17,
        defenderLevel: 16,
        attackerAbility: 'Torrent',
        defenderAbility: 'Swift Swim',
        attackerHpFraction: 1,
        defenderHpFraction: 1,
        isCritical: true,
    } as const;

    it('keeps ordinary 40 power and scalar 1 through special-move resolution', () => {
        const move = getPMDMove('Water Gun');
        expect(move).toMatchObject({ basePower: 40, category: 'Special', type: 'Water' });
        expect(moveDamageRule(move.id)).toBeUndefined();
        expect(resolveMovePower(move, context, 152)).toEqual({ power: 40, scalar: 1 });
    });

    it.each([
        { weather: undefined, isCritical: false, range: [1, 2] },
        { weather: undefined, isCritical: true, range: [3, 3] },
        { weather: 'Sun' as const, isCritical: false, range: [1, 1] },
        { weather: 'Sun' as const, isCritical: true, range: [1, 1] },
    ])('records mainline range $range in $weather (crit=$isCritical)', ({ weather, isCritical, range }) => {
        const gen = pmdGenerations.get(9);
        const attacker = new Pokemon(gen, 'Wartortle', { level: 17, ability: 'Torrent' });
        const defender = new Pokemon(gen, 'Kingdra', { level: 16, ability: 'Swift Swim' });
        expect(attacker.rawStats.spa).toBe(32);
        expect(defender.rawStats.spd).toBe(40);
        const result = calculate(gen, attacker, defender,
            new Move(gen, 'Water Gun', { isCrit: isCritical }), new Field({ weather }));
        expect(result.range()).toEqual(range);
        const effectiveness = calcPMDTypeEffectiveness('Water', ['Water', 'Dragon'], gen);
        expect(effectiveness).toBeCloseTo(0.49);
        expect(effectiveness / 0.25).toBeCloseTo(1.96);
        // Sun's Water reduction is already in the mainline range above.
        expect(pmdWeatherScalar(weather ? 'sunny' : undefined, 'Water')).toBe(1);
    });

    it.each([
        { weather: 'sunny', isTeamMember: true, midpoint: 1, damage: [1, 2] },
        { weather: 'sunny', isTeamMember: false, midpoint: 1, damage: [1, 1] },
        { weather: undefined, isTeamMember: true, midpoint: 3, damage: [5, 6] },
        { weather: undefined, isTeamMember: false, midpoint: 3, damage: [3, 4] },
    ])('pins every final crit roll in $weather (team=$isTeamMember)', ({ weather, isTeamMember, midpoint, damage }) => {
        const result = calculatePMDDamage('Wartortle', 'Kingdra', 'Water Gun', {
            ...context, weather, isTeamMember,
        });
        const teamPenalty = isTeamMember ? 1 : 340 / 256;
        const base = midpoint * (0.7 * 0.7 / 0.25) / teamPenalty;
        expect(result.damageRolls).toEqual(Array.from({ length: 16 }, (_, i) =>
            Math.max(1, Math.floor(base * (0.875 + i * 0.25 / 15)))));
        expect(result.damage).toEqual(damage);
        expect(result.isCritical).toBe(true);
        expect(result.isSTAB).toBe(true);
        expect(result.typeEffectiveness).toBeCloseTo(0.49);
        if (weather === 'sunny' && isTeamMember) {
            expect(base).toBeCloseTo(1.96);
            expect(result.damageRolls).toEqual([...Array<number>(9).fill(1), ...Array<number>(7).fill(2)]);
        }
    });
});
