import type { TypeName } from '@pkmn/data';

/**
 * Declared PMD type effectiveness multipliers.
 *
 * PMD uses different multipliers than mainline:
 * - Super effective:     1.4x  (mainline: 2.0x)
 * - Not very effective:  0.7x  (mainline: 0.5x)
 * - Immune:              0.5x  (mainline: 0.0x) "It had little effect"
 *
 * With "Erratic Player" IQ skill: 1.7x / 0.5x / 0.25x, applied to a hit whose
 * composite is a real swing (`calcPMDTypeEffectiveness`).
 *
 * Types never grant an immunity, as in Explorers of Sky (owner 2026-12-10,
 * epic #84): EVERY main-series ×0 pairing is "It had little effect", real
 * half damage, the attacker's side and the foe's alike. Ghost into a Normal
 * type and Electric into a Ground type were the last two ×0 pairs, and are
 * ×0.5 like Normal into a Ghost. An immunity is an ability's, an item's or
 * a status's (Levitate against Ground, Volt Absorb, Flash Fire, Wonder
 * Guard), never this chart's.
 *
 * A main-series immunity declared ×0.5 is real half damage:
 * `calculatePMDDamage` builds its base roll with the immune slot neutral, then
 * applies this factor (Tackle into a Gastly deals half what it deals to a
 * neutral target, as in Explorers of Sky).
 */

export const PMD_SUPER_EFFECTIVE = 1.4;
export const PMD_NOT_EFFECTIVE = 0.7;
export const PMD_IMMUNE = 0.5;
export const PMD_NEUTRAL = 1.0;

// Erratic Player variants
export const PMD_ERRATIC_SUPER = 1.7;
export const PMD_ERRATIC_NOT_EFFECTIVE = 0.5;
export const PMD_ERRATIC_IMMUNE = 0.25;

/**
 * How far a composite factor may sit from ×1 and still count as neutral for
 * Erratic Player. A super-effective slot against a resisting one is
 * 1.4 × 0.7 = 0.98 (Grass into a Gyarados): no real swing, so Erratic Player
 * leaves it alone rather than cutting it as a resist (chat 2026-12-09). The
 * closest composite that IS a swing is 0.7 or 1.4, so any band under 0.3
 * draws the same line.
 */
export const PMD_NEAR_NEUTRAL_BAND = 0.05;

/** Whether a composite factor is neutral for Erratic Player (`PMD_NEAR_NEUTRAL_BAND`). */
export function isNearNeutral(effectiveness: number): boolean {
    return Math.abs(effectiveness - PMD_NEUTRAL) <= PMD_NEAR_NEUTRAL_BAND;
}

/**
 * Whether a main-series matchup is an immunity this chart halves (×0.5).
 * Every one is, since types never grant immunity; the name is kept so the
 * damage path reads as the rule it applies.
 */
export function isHalvedImmunity(mainlineEffectiveness: number): boolean {
    return mainlineEffectiveness === 0;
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
 * Convert ONE mainline type effectiveness slot to its PMD equivalent. Never 0:
 * a main-series immunity is ×0.5 here. A dual-typed defender is
 * `pmdCompositeEffectiveness`, which is where Erratic Player's near-neutral
 * rule lives, so pass `hasErraticPlayer` here only for a single slot.
 *
 * @param mainlineEffectiveness - The mainline effectiveness (0, 0.5, 1, 2)
 * @param hasErraticPlayer - Whether attacker has the Erratic Player IQ skill
 */
export function toPMDEffectiveness(mainlineEffectiveness: number, hasErraticPlayer = false): number {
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
 * The PMD factor for a hit on every one of the defender's types, from each
 * slot's mainline factor. Each slot is converted and the results multiplied.
 *
 * Erratic Player swings only a real super-effective or not-very-effective
 * result: the plain composite decides, and when it is near neutral
 * (`isNearNeutral`, a 0.98 from a super-effective slot against a resisting
 * one) the hit counts as neutral, ×1. Otherwise each slot takes its Erratic
 * multiplier.
 */
export function pmdCompositeEffectiveness(mainlineFactors: readonly number[], hasErraticPlayer = false): number {
    const plain = mainlineFactors.reduce((total, m) => total * toPMDEffectiveness(m), 1);
    if (!hasErraticPlayer) return plain;
    if (isNearNeutral(plain)) return PMD_NEUTRAL;
    return mainlineFactors.reduce((total, m) => total * toPMDEffectiveness(m, true), 1);
}

/**
 * Calculate total PMD type effectiveness against a dual-typed defender.
 * In PMD, each type matchup is converted individually then multiplied
 * (`pmdCompositeEffectiveness`).
 */
export function calcPMDTypeEffectiveness(
    attackType: TypeName,
    defenderTypes: readonly TypeName[],
    gen: { types: { get(name: string): { effectiveness?: Record<string, number> } | undefined } },
    hasErraticPlayer = false,
): number {
    const typeData = gen.types.get(attackType);
    return pmdCompositeEffectiveness(
        defenderTypes.map(defType => typeData?.effectiveness?.[defType] ?? 1),
        hasErraticPlayer,
    );
}
