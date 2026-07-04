/**
 * XP engine (design doc 03 §5). Pure functions, no Phaser.
 *
 * Showdown dex data carries neither base-experience yields nor growth
 * rates, so both are approximated deterministically:
 * - base exp ≈ BST / 2 (tracks the mainline table closely for most mons)
 * - growth curve = medium-fast (level³), the mainline median
 */

/** XP awarded for defeating an enemy of the given BST and level. */
export function xpYield(bst: number, enemyLevel: number): number {
    const baseExp = Math.round(bst / 2);
    return Math.max(1, Math.floor((baseExp * enemyLevel) / 7));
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
