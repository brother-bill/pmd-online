import { describe, expect, it } from 'vitest';

import { explainPMDDamage, type PMDDamageExplanation } from './pmd-damage';
import type { PMDDamageContext, PMDStatStages } from './pmd-types';
import { DEFAULT_PMD_STAT_STAGES, stageToMultiplier } from './pmd-types';

/**
 * Stat stages reach damage on the EoS table (`stageToMultiplier`), the one
 * the status panel and the wiki show: +10 is ×2.25, never the main series'
 * ×4. Before 2026-12-03 the stages went to @smogon/calc as mainline boosts
 * (offset ×0.6, rounded, capped at ±6), so +10 Sp. Atk was ×4 and five
 * stacked boosts one-shot bosses.
 *
 * "Pinned roll": the top roll is the spread's ×1.125 of the number before
 * the spread, floored, so a stage that scales that number by exactly the
 * table's factor gives exactly this roll.
 */
const CHANGES = [-10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10] as const;
const TOP_SPREAD = 1.125;

const stages = (overrides: Partial<PMDStatStages>): PMDStatStages => ({ ...DEFAULT_PMD_STAT_STAGES, ...overrides });

function explain(
    attacker: string, defender: string, move: string, context: Partial<PMDDamageContext> = {},
): PMDDamageExplanation {
    return explainPMDDamage(attacker, defender, move, { attackerLevel: 30, defenderLevel: 30, ...context });
}

const before = (e: PMDDamageExplanation): number => e.trace.beforeSpread ?? Number.NaN;
const pinnedTop = (neutral: PMDDamageExplanation, factor: number): number =>
    Math.max(1, Math.floor(before(neutral) * factor * TOP_SPREAD));

describe('stat stages scale damage by the EoS table', () => {
    const cases = [
        { name: 'Attack (physical)', move: 'Tackle', side: 'attacker', key: 'atk' },
        { name: 'Sp. Atk (special)', move: 'Thunderbolt', side: 'attacker', key: 'spAtk' },
        { name: 'Defense (physical)', move: 'Tackle', side: 'defender', key: 'def' },
        { name: 'Sp. Def (special)', move: 'Thunderbolt', side: 'defender', key: 'spDef' },
    ] as const;

    for (const c of cases) {
        it(`${c.name}: every stage from -10 to +10 is exactly its table factor`, () => {
            const neutral = explain('Pikachu', 'Bidoof', c.move);
            for (const change of CHANGES) {
                const table = stageToMultiplier(10 + change);
                const factor = c.side === 'attacker' ? table : 1 / table;
                const staged = explain('Pikachu', 'Bidoof', c.move, c.side === 'attacker'
                    ? { attackerStatStages: stages({ [c.key]: 10 + change }) }
                    : { defenderStatStages: stages({ [c.key]: 10 + change }) });
                expect(before(staged) / before(neutral), `${c.key} ${change}`).toBeCloseTo(factor, 12);
                expect(staged.result.damage[1], `${c.key} ${change}`).toBe(pinnedTop(neutral, factor));
            }
        });
    }

    it('reads the table rows the status panel shows (+2 ×1.25 … +10 ×2.25, −10 ×0.25)', () => {
        expect([12, 14, 16, 18, 20].map(stageToMultiplier)).toEqual([1.25, 1.5, 1.75, 2, 2.25]);
        expect([8, 6, 4, 2, 0].map(stageToMultiplier)).toEqual([0.75, 0.5, 0.375, 0.3125, 0.25]);
    });

    it('a +10 Sp. Atk Thunderbolt does ×2.25 of a neutral one, not ×4', () => {
        const neutral = explain('Pikachu', 'Bidoof', 'Thunderbolt');
        const boosted = explain('Pikachu', 'Bidoof', 'Thunderbolt', { attackerStatStages: stages({ spAtk: 20 }) });
        expect(before(boosted) / before(neutral)).toBeCloseTo(2.25, 12);
        expect(boosted.result.damage[1]).toBe(pinnedTop(neutral, 2.25));
        expect(boosted.result.damage[1] / neutral.result.damage[1]).toBeLessThan(2.4);
        expect(boosted.trace.modifiers).toContainEqual(expect.objectContaining({ id: 'attack-stage', factor: 2.25 }));
        // The calc is handed no boosts: its own attack stat is the unstaged one.
        expect(boosted.trace.attack).toBe(neutral.trace.attack);
    });

    it('a stat the move does not use changes nothing', () => {
        const neutral = explain('Pikachu', 'Bidoof', 'Thunderbolt');
        const offStat = explain('Pikachu', 'Bidoof', 'Thunderbolt', {
            attackerStatStages: stages({ atk: 20 }), defenderStatStages: stages({ def: 20 }),
        });
        expect(offStat.result.damageRolls).toEqual(neutral.result.damageRolls);
        expect(offStat.trace.modifiers.map(m => m.id)).not.toContain('attack-stage');
    });
});

describe('the special stage rules the calc used to apply, kept', () => {
    const neutral = explain('Pikachu', 'Bidoof', 'Tackle', { isCritical: true });

    it('a critical hit ignores the attacker\'s drops and the defender\'s raises, and keeps the rest', () => {
        const ignored = explain('Pikachu', 'Bidoof', 'Tackle', {
            isCritical: true, attackerStatStages: stages({ atk: 4 }), defenderStatStages: stages({ def: 18 }),
        });
        expect(ignored.result.damageRolls).toEqual(neutral.result.damageRolls);

        const kept = explain('Pikachu', 'Bidoof', 'Tackle', {
            isCritical: true, attackerStatStages: stages({ atk: 16 }), defenderStatStages: stages({ def: 6 }),
        });
        expect(before(kept) / before(neutral)).toBeCloseTo(stageToMultiplier(16) / stageToMultiplier(6), 12);
    });

    it('Unaware on the defender ignores the attacking stage; on the attacker, the defending one', () => {
        const unawareTarget = explain('Pikachu', 'Quagsire', 'Tackle', {
            defenderAbility: 'Unaware', attackerStatStages: stages({ atk: 20 }),
        });
        const plainTarget = explain('Pikachu', 'Quagsire', 'Tackle', { defenderAbility: 'Unaware' });
        expect(before(plainTarget)).toBeGreaterThan(1);
        expect(unawareTarget.result.damageRolls).toEqual(plainTarget.result.damageRolls);
        // The same stage without Unaware does count.
        const dampTarget = explain('Pikachu', 'Quagsire', 'Tackle', {
            defenderAbility: 'Damp', attackerStatStages: stages({ atk: 20 }),
        });
        expect(dampTarget.result.damage[1]).toBeGreaterThan(plainTarget.result.damage[1]);

        const unawareUser = explain('Quagsire', 'Pikachu', 'Water Gun', {
            attackerAbility: 'Unaware', defenderStatStages: stages({ spDef: 20 }),
        });
        const unawareUserNeutral = explain('Quagsire', 'Pikachu', 'Water Gun', { attackerAbility: 'Unaware' });
        expect(before(unawareUserNeutral)).toBeGreaterThan(1);
        expect(unawareUser.result.damageRolls).toEqual(unawareUserNeutral.result.damageRolls);
    });

    it('Punishment adds its bonus to the Attack stage on the table, and ignores raised Defense only', () => {
        const base = explain('Sableye', 'Squirtle', 'Punishment');
        // +4 Attack and +8 Defense on the target: a +12 bonus, capped at +10.
        const boosted = explain('Sableye', 'Squirtle', 'Punishment', {
            defenderStatStages: stages({ atk: 14, def: 18 }),
        });
        expect(before(boosted) / before(base)).toBeCloseTo(stageToMultiplier(20), 12);
        // A lowered Defense still counts (and adds no bonus).
        const lowered = explain('Sableye', 'Squirtle', 'Punishment', { defenderStatStages: stages({ def: 6 }) });
        expect(before(lowered) / before(base)).toBeCloseTo(1 / stageToMultiplier(6), 12);
    });
});
