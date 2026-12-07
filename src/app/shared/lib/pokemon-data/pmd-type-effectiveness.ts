import type { TypeName } from '@pkmn/data';

/**
 * Declared PMD type effectiveness multipliers.
 *
 * PMD uses different multipliers than mainline:
 * - Super effective:     1.4x  (mainline: 2.0x)
 * - Not very effective:  0.7x  (mainline: 0.5x)
 * - Immune:              0.5x  (mainline: 0.0x) "It had little effect"
 * - True immunity:       0.0x  (two cases: Ghost vs Normal, Electric vs Ground)
 *
 * With "Erratic Player" IQ skill: 1.7x / 0.5x / 0.25x
 *
 * A main-series immunity declared ×0.5 is real half damage:
 * `calculatePMDDamage` builds its base roll with the immune slot neutral, then
 * applies this factor (Tackle into a Gastly deals half what it deals to a
 * neutral target, as in Explorers of Sky). A true immunity (×0) reports a 0
 * effectiveness, and the combat resolver and the wiki's damage calculator
 * deal 0 for it ("It doesn't affect…").
 */

export const PMD_SUPER_EFFECTIVE = 1.4;
export const PMD_NOT_EFFECTIVE = 0.7;
export const PMD_IMMUNE = 0.5;
export const PMD_TRUE_IMMUNE = 0.0;
export const PMD_NEUTRAL = 1.0;

// Erratic Player variants
export const PMD_ERRATIC_SUPER = 1.7;
export const PMD_ERRATIC_NOT_EFFECTIVE = 0.5;
export const PMD_ERRATIC_IMMUNE = 0.25;

/**
 * Pairings declared as true immunities (a zero type-effectiveness factor).
 * Most mainline immunities map to 0.5x, but these remain 0, and a hit with a
 * 0 factor deals no damage at all (the resolver's 0× branch).
 *
 * Normal and Fighting into a Ghost are NOT here (owner 2026-12-06, #5647
 * Option A): Explorers of Sky halves them with "It had little effect", and a
 * team whose moves were all Normal could not knock out an early Ghost at all
 * (#5657).
 */
const TRUE_IMMUNITIES: ReadonlySet<string> = new Set([
    'Ghost>Normal',
    'Electric>Ground', // in some PMD games
]);

/** Whether `attackType` into `defendType` is a main-series immunity this chart halves (×0.5, not a true ×0). */
export function isHalvedImmunity(mainlineEffectiveness: number, attackType: TypeName, defendType: TypeName): boolean {
    return mainlineEffectiveness === 0 && !TRUE_IMMUNITIES.has(`${attackType}>${defendType}`);
}

/**
 * Whether a landed hit's factor earns Explorers of Sky's "It had little
 * effect" rather than "It's not very effective": half damage or less, which
 * is a halved immunity (×0.5, ×0.25 under Erratic Player) or a stack of
 * resistances as deep. Read off the factor alone, so a party client replaying
 * the host's hit (`eff` on the wire) says the same line.
 */
export function isLittleEffect(effectiveness: number): boolean {
    return effectiveness > 0 && effectiveness <= PMD_IMMUNE;
}

/**
 * Convert a mainline type effectiveness value to PMD equivalent.
 *
 * @param mainlineEffectiveness - The mainline effectiveness (0, 0.5, 1, 2)
 * @param attackType - The attacking move's type
 * @param defendType - The defending Pokemon's type
 * @param hasErraticPlayer - Whether attacker has the Erratic Player IQ skill
 */
export function toPMDEffectiveness(
    mainlineEffectiveness: number,
    attackType?: TypeName,
    defendType?: TypeName,
    hasErraticPlayer = false,
): number {
    // Check for true immunities
    if (
        mainlineEffectiveness === 0 &&
        attackType &&
        defendType &&
        !isHalvedImmunity(mainlineEffectiveness, attackType, defendType)
    ) {
        return PMD_TRUE_IMMUNE;
    }

    if (hasErraticPlayer) {
        if (mainlineEffectiveness >= 2) return PMD_ERRATIC_SUPER;
        if (mainlineEffectiveness <= 0) return PMD_ERRATIC_IMMUNE;
        if (mainlineEffectiveness < 1) return PMD_ERRATIC_NOT_EFFECTIVE;
        return PMD_NEUTRAL;
    }

    if (mainlineEffectiveness >= 2) return PMD_SUPER_EFFECTIVE;
    if (mainlineEffectiveness <= 0) return PMD_IMMUNE;
    if (mainlineEffectiveness < 1) return PMD_NOT_EFFECTIVE;
    return PMD_NEUTRAL;
}

/**
 * Calculate total PMD type effectiveness against a dual-typed defender.
 * In PMD, each type matchup is converted individually then multiplied.
 */
export function calcPMDTypeEffectiveness(
    attackType: TypeName,
    defenderTypes: TypeName[],
    gen: { types: { get(name: string): { effectiveness?: Record<string, number> } | undefined } },
    hasErraticPlayer = false,
): number {
    let total = 1.0;

    for (const defType of defenderTypes) {
        const typeData = gen.types.get(attackType);
        const mainlineEff = typeData?.effectiveness?.[defType] ?? 1;
        total *= toPMDEffectiveness(mainlineEff, attackType, defType, hasErraticPlayer);
    }

    return total;
}
