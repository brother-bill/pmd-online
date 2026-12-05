import { BALANCE } from '../../../config/balance.config';

/**
 * One-hit KOs (doc 83 §3.3 and §4.5): Fissure, Guillotine, Sheer Cold and
 * Horn Drill. The damage is the target's real HP (`resolveMovePower`'s
 * `'ohko'` case); this file is when the move may land at all.
 *
 * Explorers of Sky gives each a flat 20% (Bulbapedia's Explorers rows, the
 * `pmdAccuracy` of the override rows) and names no level rule. Doc 83 §4.5
 * adds two limits as this game's rule about the run, so they reach these EoS
 * moves too: no effect on a boss or on a higher-level target, and a chance
 * that rises a point per level the user stands above the target, never past
 * `BALANCE.ohkoAccuracyMax`. A level gap cannot make it a sure kill.
 */

/** What the gate reads off a body. */
export interface OhkoBody {
    readonly level: number;
    /** A boss floor's boss or a raid boss: never knocked out in one hit. */
    readonly boss: boolean;
}

/** Why a one-hit KO has no effect on `target`, or null when it may land. */
export function ohkoRefusal(user: OhkoBody, target: OhkoBody): 'boss' | 'higher-level' | null {
    if (target.boss) return 'boss';
    if (target.level > user.level) return 'higher-level';
    return null;
}

/**
 * The move accuracy a one-hit KO rolls with, in percent: its own (EoS's 20)
 * plus `BALANCE.ohkoAccuracyPerLevel` for each level the user stands above
 * the target, held to `BALANCE.ohkoAccuracyMax`. A refused target never gets
 * here (`ohkoRefusal`). Stages, abilities and IQ skills then apply as to any
 * other move (`strikeHitChance`).
 */
export function ohkoAccuracy(baseAccuracy: number, userLevel: number, targetLevel: number): number {
    const gap = Math.max(0, userLevel - targetLevel);
    return Math.min(BALANCE.ohkoAccuracyMax, baseAccuracy + gap * BALANCE.ohkoAccuracyPerLevel);
}
