/**
 * XP engine (design doc 03 §5). Pure functions, no Phaser.
 *
 * Showdown dex data carries neither base-experience yields nor growth
 * rates, so both are approximated deterministically:
 * - base exp ≈ BST² / 1500 (quadratic tracks the mainline table across the
 *   whole range: Bidoof 42 vs real 50, Charizard 190 vs 240, Mewtwo 308 vs
 *   306 — a flat BST/2 overshoots early-route mons 2×, which snowballed
 *   early-game levels)
 * - growth curve = medium-fast (level³), the mainline median
 */

/**
 * XP awarded for defeating an enemy of the given BST and level.
 *
 * Applies the mainline Gen 5/7 "scaled experience" factor,
 * ((2·enemyLv + 10) / (enemyLv + receiverLv + 10))^2.5, per recipient:
 * equal-level kills are unaffected (factor = 1), overleveled recipients get
 * a trickle, underleveled recruits catch up fast.
 *
 * The /18 divisor is tuned for PMD kill volume (~20–40 kills per 5-floor
 * full clear vs a handful per mainline route): simulated full clears of all
 * 104 dungeons hold the leader at DL+3..DL+5 — even with the DL+5 boss —
 * per doc 02 §3's ±3-of-recommendedLevel target.
 */
export function xpYield(bst: number, enemyLevel: number, receiverLevel = enemyLevel): number {
    const baseExp = Math.round((bst * bst) / 1500);
    const scale = ((2 * enemyLevel + 10) / (enemyLevel + receiverLevel + 10)) ** 2.5;
    return Math.max(1, Math.floor((baseExp * enemyLevel * scale) / 18));
}

/** PMD share rule: the killer earns full XP, other party members half. */
export function shareXp(total: number, isKiller: boolean): number {
    return isKiller ? total : Math.max(1, Math.floor(total / 2));
}

/** Total XP required to reach a level (medium-fast curve). */
export function xpForLevel(level: number): number {
    return Math.max(0, level ** 3);
}

/** Level reached with the given total XP (inverse of xpForLevel, capped 100). */
export function levelForXp(xp: number): number {
    if (xp <= 0) return 1;
    return Math.min(100, Math.max(1, Math.floor(Math.cbrt(xp))));
}
