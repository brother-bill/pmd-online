import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { explainPMDDamage, type PMDDamageExplanation } from './pmd-damage';
import type { PMDDamageContext, PMDStatStages } from './pmd-types';
import {
    DEFAULT_PMD_STAT_STAGES,
    defenseStageMultiplier,
    EOS_OFFENSIVE_STAGE_MULTIPLIERS,
    offenseStageMultiplier,
    stageToMultiplier,
    statStageMultiplier,
} from './pmd-types';

/**
 * Stat stages reach damage on Explorers of Sky's offensive table: the
 * attacking stage read straight (`offenseStageMultiplier`, +10 is ×1.85) and
 * the defending stage read from the other end (`defenseStageMultiplier`, the
 * hit is divided by it: −10 Defense lets it through at ×1.85). Before
 * 2026-12-03 the stages went to @smogon/calc as mainline boosts (+10 Sp. Atk
 * was ×4, and five stacked boosts one-shot bosses); until 2026-12-07 they
 * used a table that was not EoS's (+10 ×2.25, −10 ×0.25), so Belly Drum into
 * a −10 Defense was ×9 (Discord pass dec7, #5821).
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

describe('the stage tables', () => {
    it('the offensive table is the ROM\'s OFFENSIVE_STAT_STAGE_MULTIPLIERS, in 256ths', () => {
        // pret/pmd-sky asm/overlay_10_rodata_022C490C.s (NA 0x22C4D98).
        expect(EOS_OFFENSIVE_STAGE_MULTIPLIERS.map(f => f * 256)).toEqual([
            128, 133, 138, 143, 148, 153, 161, 171, 179, 204, 256,
            307, 332, 358, 384, 409, 422, 435, 448, 460, 473,
        ]);
        expect(offenseStageMultiplier(10)).toBe(1);
        expect(offenseStageMultiplier(0)).toBe(0.5);
        expect(offenseStageMultiplier(20)).toBe(473 / 256);
    });

    it('the defending stage is the same table read from the other end', () => {
        for (let stage = 0; stage <= 20; stage++) {
            expect(defenseStageMultiplier(stage)).toBe(1 / offenseStageMultiplier(20 - stage));
        }
        expect(defenseStageMultiplier(10)).toBe(1);
        expect(defenseStageMultiplier(20)).toBe(2);
        expect(1 / defenseStageMultiplier(0)).toBe(473 / 256);
    });

    it('clamps out-of-range stages to the ends, never past them', () => {
        expect(offenseStageMultiplier(25)).toBe(offenseStageMultiplier(20));
        expect(offenseStageMultiplier(-3)).toBe(offenseStageMultiplier(0));
        expect(defenseStageMultiplier(-3)).toBe(defenseStageMultiplier(0));
    });

    it('the status panel reads each stat on the table that stat uses', () => {
        expect(statStageMultiplier('atk', 14)).toBe(offenseStageMultiplier(14));
        expect(statStageMultiplier('spAtk', 6)).toBe(offenseStageMultiplier(6));
        expect(statStageMultiplier('def', 14)).toBe(defenseStageMultiplier(14));
        expect(statStageMultiplier('spDef', 6)).toBe(defenseStageMultiplier(6));
        // Accuracy and evasion keep the hit-chance table the roll reads.
        expect(statStageMultiplier('accuracy', 14)).toBe(stageToMultiplier(14));
        expect(statStageMultiplier('evasion', 6)).toBe(stageToMultiplier(6));
    });
});

describe('stat stages scale damage by the EoS tables', () => {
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
                const factor = c.side === 'attacker'
                    ? offenseStageMultiplier(10 + change)
                    : 1 / defenseStageMultiplier(10 + change);
                const staged = explain('Pikachu', 'Bidoof', c.move, c.side === 'attacker'
                    ? { attackerStatStages: stages({ [c.key]: 10 + change }) }
                    : { defenderStatStages: stages({ [c.key]: 10 + change }) });
                expect(before(staged) / before(neutral), `${c.key} ${change}`).toBeCloseTo(factor, 12);
                expect(staged.result.damage[1], `${c.key} ${change}`).toBe(pinnedTop(neutral, factor));
            }
        });
    }

    it('a +10 Sp. Atk Thunderbolt does ×1.85 of a neutral one, not ×4', () => {
        const neutral = explain('Pikachu', 'Bidoof', 'Thunderbolt');
        const boosted = explain('Pikachu', 'Bidoof', 'Thunderbolt', { attackerStatStages: stages({ spAtk: 20 }) });
        expect(before(boosted) / before(neutral)).toBeCloseTo(473 / 256, 12);
        expect(boosted.result.damage[1]).toBe(pinnedTop(neutral, 473 / 256));
        expect(boosted.trace.modifiers).toContainEqual(expect.objectContaining({ id: 'attack-stage', factor: 473 / 256 }));
        // The calc is handed no boosts: its own attack stat is the unstaged one.
        expect(boosted.trace.attack).toBe(neutral.trace.attack);
    });

    it('stacked: Belly Drum\'s +10 Attack into a −10 Defense is ×3.4, not ×9', () => {
        const neutral = explain('Azumarill', 'Bidoof', 'Waterfall');
        const stacked = explain('Azumarill', 'Bidoof', 'Waterfall', {
            attackerStatStages: stages({ atk: 20 }), defenderStatStages: stages({ def: 0 }),
        });
        const ratio = before(stacked) / before(neutral);
        expect(ratio).toBeCloseTo((473 / 256) ** 2, 12);
        expect(ratio).toBeLessThan(3.5);
        expect(stacked.result.damage[1]).toBe(pinnedTop(neutral, (473 / 256) ** 2));
    });

    it('raised Defense halves a hit at +10, and every raise helps less than the one before it', () => {
        const neutral = explain('Pikachu', 'Bidoof', 'Tackle');
        const walled = explain('Pikachu', 'Bidoof', 'Tackle', { defenderStatStages: stages({ def: 20 }) });
        expect(before(walled) / before(neutral)).toBeCloseTo(0.5, 12);
        for (let stage = 11; stage <= 20; stage++) {
            const step = defenseStageMultiplier(stage) - defenseStageMultiplier(stage - 1);
            expect(step, `+${stage - 10}`).toBeGreaterThan(0);
        }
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
        expect(before(kept) / before(neutral)).toBeCloseTo(offenseStageMultiplier(16) / defenseStageMultiplier(6), 12);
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
        expect(before(boosted) / before(base)).toBeCloseTo(offenseStageMultiplier(20), 12);
        // A lowered Defense still counts (and adds no bonus).
        const lowered = explain('Sableye', 'Squirtle', 'Punishment', { defenderStatStages: stages({ def: 6 }) });
        expect(before(lowered) / before(base)).toBeCloseTo(1 / defenseStageMultiplier(6), 12);
    });
});

describe('Huge Power and Pure Power, as Explorers of Sky has them', () => {
    const chance = BALANCE.abilities.hugePowerChance;
    const scalar = BALANCE.abilities.hugePowerScalar;

    it('EoS\'s numbers: a 33-in-100 roll, Attack ×3/2', () => {
        expect(chance).toBe(0.33);
        expect(scalar).toBe(1.5);
    });

    it('a hit the roll missed is the plain hit: the calc never doubles Attack', () => {
        const plain = explain('Azumarill', 'Bidoof', 'Waterfall', { attackerAbilities: ['Thick Fat'] });
        const missed = explain('Azumarill', 'Bidoof', 'Waterfall', { attackerAbilities: ['Thick Fat', 'Huge Power'] });
        expect(missed.result.damageRolls).toEqual(plain.result.damageRolls);
        expect(missed.trace.attack).toBe(plain.trace.attack);
    });

    it('a hit the roll landed is ×1.5, on a physical move only', () => {
        const abilities = ['Thick Fat', 'Huge Power'];
        const missed = explain('Azumarill', 'Bidoof', 'Waterfall', { attackerAbilities: abilities });
        const landed = explain('Azumarill', 'Bidoof', 'Waterfall', { attackerAbilities: abilities, powerAbilityFired: true });
        expect(before(landed) / before(missed)).toBeCloseTo(scalar, 12);
        expect(landed.trace.modifiers).toContainEqual(expect.objectContaining({ id: 'huge-power', factor: scalar }));

        const special = explain('Azumarill', 'Bidoof', 'Surf', { attackerAbilities: abilities });
        const specialLanded = explain('Azumarill', 'Bidoof', 'Surf', { attackerAbilities: abilities, powerAbilityFired: true });
        expect(specialLanded.result.damageRolls).toEqual(special.result.damageRolls);
    });

    it('Mega Mawile, Huge Power alone: no main-series ×2 from the calc\'s species default', () => {
        // Its one ability is applied here, so the calc holds "No Ability"
        // rather than filling in the species' first (Huge Power).
        const mega = explain('Mawile-Mega', 'Bidoof', 'Iron Head', { attackerAbilities: ['Huge Power'] });
        const blank = explain('Mawile-Mega', 'Bidoof', 'Iron Head', { attackerAbilities: [] });
        expect(mega.trace.attack).toBe(blank.trace.attack);
        expect(mega.result.damageRolls).toEqual(blank.result.damageRolls);
        const landed = explain('Mawile-Mega', 'Bidoof', 'Iron Head', { attackerAbilities: ['Huge Power'], powerAbilityFired: true });
        expect(before(landed) / before(mega)).toBeCloseTo(scalar, 12);
    });

    it('Pure Power is the same rule', () => {
        const plain = explain('Medicham', 'Bidoof', 'High Jump Kick', { attackerAbilities: ['Pure Power'] });
        const landed = explain('Medicham', 'Bidoof', 'High Jump Kick', { attackerAbilities: ['Pure Power'], powerAbilityFired: true });
        expect(before(landed) / before(plain)).toBeCloseTo(scalar, 12);
    });

    it('a caller that names no abilities keeps the calc\'s species default (an estimate, not a body)', () => {
        const unnamed = explain('Mawile-Mega', 'Bidoof', 'Iron Head');
        const named = explain('Mawile-Mega', 'Bidoof', 'Iron Head', { attackerAbilities: ['Huge Power'] });
        expect(unnamed.trace.attack).toBeGreaterThan(named.trace.attack ?? Number.POSITIVE_INFINITY);
    });

    it('the worst stack, Mega Mawile at +10 Attack with the roll into −10 Defense, is ×5.1 of its plain hit', () => {
        const plain = explain('Mawile-Mega', 'Bidoof', 'Iron Head', { attackerAbilities: ['Huge Power'] });
        const worst = explain('Mawile-Mega', 'Bidoof', 'Iron Head', {
            attackerAbilities: ['Huge Power'], powerAbilityFired: true,
            attackerStatStages: stages({ atk: 20 }), defenderStatStages: stages({ def: 0 }),
        });
        // Before: the calc's ×2 on every hit, ×2.25, ÷0.25: ×18.
        expect(before(worst) / before(plain)).toBeCloseTo(scalar * (473 / 256) ** 2, 12);
    });
});
