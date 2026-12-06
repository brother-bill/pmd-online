import type { TypeName } from '@pkmn/data';

/**
 * Declared PMD type effectiveness multipliers.
 *
 * PMD uses different multipliers than mainline:
 * - Super effective:     1.4x  (mainline: 2.0x)
 * - Not very effective:  0.7x  (mainline: 0.5x)
 * - Immune:              0.5x  (mainline: 0.0x)
 * - True immunity:       0.0x  (only a few cases, like Ghost vs Normal)
 *
 * With "Erratic Player" IQ skill: 1.7x / 0.5x / 0.25x
 *
 * These factors describe the type chart, not guaranteed damage.
 * `calculatePMDDamage` cannot recover half damage from a mainline zero, so a
 * main-series immunity declared ×0.5 does 1 on every roll. A true immunity
 * (×0) reports a 0 effectiveness, and the combat resolver and the wiki's
 * damage calculator deal 0 for it ("It doesn't affect…").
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
 */
const TRUE_IMMUNITIES: ReadonlySet<string> = new Set([
    'Normal>Ghost',
    'Ghost>Normal',
    'Electric>Ground', // in some PMD games
    'Fighting>Ghost',
]);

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
        TRUE_IMMUNITIES.has(`${attackType}>${defendType}`)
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
