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

import { BALANCE } from '../../../config/balance.config';

/**
 * XP awarded for defeating an enemy of the given BST and level.
 *
 * Applies the mainline Gen 5/7 "scaled experience" factor,
 * ((2·enemyLv + 10) / (enemyLv + receiverLv + 10))^2.5, per recipient:
 * equal-level kills are unaffected (factor = 1), overleveled recipients get
 * a trickle, underleveled recruits catch up fast. The flat +1 is also
 * mainline — and it matters here: low-BST early-route kills used to
 * truncate to 1 XP, which is how a whole 5-floor clear could pass without
 * a single level-up.
 *
 * The balance divisors are tuned for PMD kill volume (~15–40 kills per 5-floor
 * full clear vs a handful per mainline route). Re-simulated 2026-07-15
 * (scratchpad xp-sim.mjs) against the DL..DL+4 floor curve: a light
 * player (3 kills/floor) tracks DL−2..DL+5 across all 104 dungeons, a
 * normal one (5/floor) gains ~3 levels on the first Tiny Woods clear and
 * rides DL+5..DL+7 — inside doc 02 §3's band. The previous /18 (tuned for
 * the old DL−2..DL+2 spawns) left light players 8 levels UNDER by the
 * endgame and the first clear level-less.
 */
export function xpYield(bst: number, enemyLevel: number, receiverLevel = enemyLevel): number {
    const baseExp = Math.round((bst * bst) / BALANCE.xpBstDivisor);
    const scale = ((2 * enemyLevel + 10) / (enemyLevel + receiverLevel + 10)) ** 2.5;
    return Math.max(1, Math.floor((baseExp * enemyLevel * scale) / BALANCE.xpYieldDivisor) + 1);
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
