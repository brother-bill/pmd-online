import { Dex } from '@pkmn/dex';
import { Generations } from '@pkmn/data';
import type { TypeName } from '@pkmn/data';
import {
    calculate,
    Pokemon,
    Move,
    Field,
} from '@smogon/calc';

import type { PMDDamageContext, PMDDamageResult, PMDMove, PMDStatStages } from './pmd-types';
import { stageToMultiplier } from './pmd-types';
import {
    toPMDEffectiveness,
    PMD_SUPER_EFFECTIVE,
    PMD_NOT_EFFECTIVE,
    PMD_NEUTRAL,
} from './pmd-type-effectiveness';

const gens = new Generations(Dex);

/**
 * Calculate PMD-style damage using @smogon/calc as the base engine.
 *
 * Strategy:
 * 1. Use @smogon/calc to compute mainline damage (handles abilities, items, weather, etc.)
 * 2. Adjust the result with PMD-specific modifiers:
 *    - Replace mainline type effectiveness with PMD multipliers (1.4x/0.7x)
 *    - Apply PMD damage variance (+/-12.5% instead of 85-100%)
 *    - Apply non-team penalty if applicable
 *
 * This preserves all the complex ability/item/move interactions from @smogon/calc
 * while giving PMD-flavored damage numbers.
 */
export function calculatePMDDamage(
    attackerName: string,
    defenderName: string,
    moveName: string,
    context: Partial<PMDDamageContext> = {},
    genNum = 9,
): PMDDamageResult {
    const gen = gens.get(genNum);

    // Convert PMD stat stages to @smogon/calc boosts (-6 to +6)
    const attackerBoosts = pmdStagesToCalcBoosts(context.attackerStatStages);
    const defenderBoosts = pmdStagesToCalcBoosts(context.defenderStatStages);

    const attacker = new Pokemon(gen, attackerName, {
        level: context.attackerLevel ?? 50,
        ability: context.attackerAbility,
        item: context.attackerItem,
        boosts: attackerBoosts,
    });

    const defender = new Pokemon(gen, defenderName, {
        level: context.defenderLevel ?? context.attackerLevel ?? 50,
        ability: context.defenderAbility,
        item: context.defenderItem,
        boosts: defenderBoosts,
    });

    const move = new Move(gen, moveName, {
        isCrit: context.isCritical ?? false,
    });

    const field = new Field({
        weather: context.weather as any,
    });

    // Get base calculation from @smogon/calc
    const result = calculate(gen, attacker, defender, move, field);

    // Extract the mainline damage range
    const [minDmg, maxDmg] = result.range();

    // Calculate the midpoint for applying PMD adjustments
    const midDamage = (minDmg + maxDmg) / 2;

    // --- Apply PMD-specific adjustments ---

    // 1. Compute type effectiveness ratio: PMD vs mainline
    const attackType = move.type as TypeName;
    const defenderTypes = defender.types as TypeName[];
    const hasErratic = context.iqSkills?.includes('Erratic Player') ?? false;

    let mainlineTypeEff = 1.0;
    let pmdTypeEff = 1.0;
    for (const defType of defenderTypes) {
        const typeData = gen.types.get(attackType);
        const eff = typeData?.effectiveness?.[defType] ?? 1;
        mainlineTypeEff *= eff;
        pmdTypeEff *= toPMDEffectiveness(eff, attackType, defType, hasErratic);
    }

    // Adjust damage by replacing mainline type eff with PMD type eff
    const typeAdjustment = mainlineTypeEff > 0 ? pmdTypeEff / mainlineTypeEff : pmdTypeEff;
    const adjustedDamage = midDamage * typeAdjustment;

    // 2. Apply non-team penalty (Y divisor)
    const isTeamMember = context.isTeamMember ?? true;
    const teamPenalty = isTeamMember ? 1.0 : 340 / 256;
    const penalizedDamage = adjustedDamage / teamPenalty;

    // 3. Generate PMD damage rolls with +/-12.5% variance (16 rolls)
    const rolls = generatePMDRolls(penalizedDamage);
    const pmdMin = Math.max(1, Math.floor(rolls[0]));
    const pmdMax = Math.max(1, Math.floor(rolls[rolls.length - 1]));

    // Determine STAB
    const attackerTypes = attacker.types as TypeName[];
    const isSTAB = attackerTypes.includes(attackType);

    // Build description
    const effLabel = getEffectivenessLabel(pmdTypeEff);
    const description = buildDescription(
        attacker.name,
        defender.name,
        move.name,
        pmdMin,
        pmdMax,
        effLabel,
        isSTAB,
        context.isCritical ?? false,
    );

    return {
        damage: [pmdMin, pmdMax],
        damageRolls: rolls.map(r => Math.max(1, Math.floor(r))),
        typeEffectiveness: pmdTypeEff,
        isCritical: context.isCritical ?? false,
        isSTAB,
        description,
    };
}

/**
 * Generate 16 damage rolls with PMD's +/-12.5% variance.
 * PMD uses a wider, symmetric variance vs mainline's 85-100%.
 */
function generatePMDRolls(baseDamage: number): number[] {
    const rolls: number[] = [];
    for (let i = 0; i < 16; i++) {
        // Spread from 87.5% to 112.5% (symmetric around 100%)
        const multiplier = 0.875 + (i * 0.25) / 15;
        rolls.push(baseDamage * multiplier);
    }
    return rolls.sort((a, b) => a - b);
}

/**
 * Convert PMD stat stages (0-20, neutral=10) to @smogon/calc boosts (-6 to +6).
 * Maps PMD's 21-stage system to mainline's 13-stage system proportionally.
 */
function pmdStagesToCalcBoosts(stages?: PMDStatStages): Partial<Record<string, number>> {
    if (!stages) return {};

    const convert = (pmdStage: number): number => {
        // PMD stage 10 = neutral (0), range 0-20
        // Mainline boost range -6 to +6
        const offset = pmdStage - 10;
        return Math.max(-6, Math.min(6, Math.round(offset * 0.6)));
    };

    return {
        atk: convert(stages.atk),
        spa: convert(stages.spAtk),
        def: convert(stages.def),
        spd: convert(stages.spDef),
    };
}

function getEffectivenessLabel(eff: number): string {
    if (eff > PMD_NEUTRAL) return 'super effective';
    if (eff < PMD_NOT_EFFECTIVE) return 'immune';
    if (eff < PMD_NEUTRAL) return 'not very effective';
    return '';
}

function buildDescription(
    attackerName: string,
    defenderName: string,
    moveName: string,
    min: number,
    max: number,
    effLabel: string,
    isSTAB: boolean,
    isCrit: boolean,
): string {
    let desc = `${attackerName}'s ${moveName}: ${min}-${max} damage to ${defenderName}`;
    const modifiers: string[] = [];
    if (effLabel) modifiers.push(effLabel);
    if (isSTAB) modifiers.push('STAB');
    if (isCrit) modifiers.push('critical hit');
    if (modifiers.length > 0) {
        desc += ` (${modifiers.join(', ')})`;
    }
    return desc;
}
