/**
 * XP engine (design doc 03 §5). Pure functions, no Phaser.
 *
 * Showdown dex data carries neither base-experience yields nor growth
 * rates, so both are approximated deterministically:
 * - base exp ≈ BST² / configured divisor (quadratic tracks the mainline table across the
 *   whole range: Bidoof 42 vs real 50, Charizard 190 vs 240, Mewtwo 308 vs
 *   306 — a flat BST/2 overshoots early-route mons 2×, which snowballed
 *   early-game levels)
 * - growth curve = medium-fast (level³), the mainline median
 */

import { pmdXpForLevel } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { MAX_LEVEL } from '../../types/pokemon';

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
 * full clear vs a handful per mainline route). The progression spec simulates
 * a level-5 lead, four regular defeats per floor, and the authored boss count
 * through dungeons 1–20; the configured divisor keeps every post-clear lead
 * within three levels of the next dungeon's recommendation.
 *
 * The enemy level enters as `enemyLevel + BALANCE.xpYieldLevelOffset`: a
 * small offset that lifts the starved Lv 3–7 floors of the first dungeons
 * (a Lv 5 starter's Wingull kill at Lv 3, Tiny Woods B1F when it went in,
 * 2 → 4 XP) and fades as levels rise. Since the opening ease B1F is Lv 2,
 * where a kill pays that starter 2–7 XP by species (`odds-claims.spec.ts`).
 */
export function xpYield(bst: number, enemyLevel: number, receiverLevel = enemyLevel): number {
    const baseExp = Math.round((bst * bst) / BALANCE.xpBstDivisor);
    const scale = ((2 * enemyLevel + 10) / (enemyLevel + receiverLevel + 10)) ** 2.5;
    const levelTerm = enemyLevel + BALANCE.xpYieldLevelOffset;
    return Math.max(1, Math.floor((baseExp * levelTerm * scale) / BALANCE.xpYieldDivisor) + 1);
}

/** PMD share rule: the killer earns full XP, other party members half. */
export function shareXp(total: number, isKiller: boolean): number {
    return isKiller ? total : Math.max(1, Math.floor(total / 2));
}

/**
 * Total XP required to reach a level (medium-fast curve). The contract's
 * curve, not a copy of it: a Pokémon brought over from brobot starts at
 * `pmdXpForLevel(level)`, so the two cannot be allowed to drift.
 */
export { pmdXpForLevel as xpForLevel } from '@singularity/pmd-contracts';

/** Level reached with the given total XP (inverse of xpForLevel, capped at MAX_LEVEL). */
export function levelForXp(xp: number): number {
    if (xp <= 0) return 1;
    return Math.min(MAX_LEVEL, Math.max(1, Math.floor(Math.cbrt(xp))));
}

/** Where a Pokémon stands between two levels: what `xpToNextLevel` returns. */
export interface XpToNextLevel {
    /** The level it is really at, read off its total (a capped body's real one). */
    readonly level: number;
    /** The level it is filling toward. */
    readonly next: number;
    /** EXP still to earn before `next`: at least 1. */
    readonly remaining: number;
    /** EXP earned since `level` began. */
    readonly into: number;
    /** EXP between `level` and `next`. */
    readonly span: number;
}

/**
 * EXP toward the next level, from the Pokémon's REAL total, or null at the
 * top level. A first-clear-capped body fights at `level` (the cap) while `xp`
 * keeps banking its real total, so the level is read off the XP, never below
 * `level`. `xp` is lazily seeded, so a body without one sits at the start of
 * its level. The dungeon HUD's EXP bar and the log's EXP line both read this.
 */
export function xpToNextLevel(level: number, xp: number | undefined): XpToNextLevel | null {
    const real = xp === undefined ? level : Math.max(level, levelForXp(xp));
    if (real >= MAX_LEVEL) return null;
    const floor = pmdXpForLevel(real);
    const ceil = pmdXpForLevel(real + 1);
    const into = Math.max(0, (xp ?? floor) - floor);
    const span = ceil - floor;
    return { level: real, next: real + 1, remaining: Math.max(1, span - into), into, span };
}
