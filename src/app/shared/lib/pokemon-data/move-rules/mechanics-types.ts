import type { BoostID } from '@pkmn/data';

/**
 * The value types of the move mechanics profile that `PMD_MOVE_OVERRIDES`
 * also names (its `mechanics` block). A leaf: the override table imports
 * these without importing the rule files, which import the table.
 */

/** A stat-stage change in mainline stages, as the dex writes it. */
export type MoveBoosts = Readonly<Partial<Record<BoostID, number>>>;

/** A share of the damage dealt, as the dex writes it: `[numerator, denominator]`. */
export type DamageFraction = readonly [number, number];

/**
 * How many strikes a multi-hit move makes. A fixed count has `min === max`
 * and draws nothing; a range draws once per use (`rollHitCount`).
 */
export interface MoveHitCount {
    readonly min: number;
    readonly max: number;
    /**
     * Each strike lands harder than the one before: the nth strike deals n
     * times its damage (Triple Kick in Explorers of Sky, Triple Axel by doc
     * 83 §4.4). Absent for a flat move.
     */
    readonly rising?: true;
}

/**
 * A dex self-KO: `'always'` faints the user hit or miss (Explosion), and
 * `'ifHit'` only when the move does its thing (Memento, Final Gambit).
 */
export type MoveSelfKo = 'always' | 'ifHit';

/**
 * The per-move mechanics this game pins over the dex: one optional field per
 * profile field, each beating the EoS row and the rule (doc 83 §4.7). A
 * `null` takes the mechanic away (an override `hits: null` makes a move hit
 * once). Every row says why, as every `PMD_MOVE_OVERRIDES` row does.
 */
export interface MoveMechanicsOverride {
    readonly hits?: MoveHitCount | null;
    readonly recoil?: DamageFraction | null;
    readonly drain?: DamageFraction | null;
    readonly priority?: number;
    readonly boosts?: MoveBoosts | null;
    readonly selfBoosts?: MoveBoosts | null;
    readonly selfKo?: MoveSelfKo | null;
    readonly charge?: boolean;
    readonly recharge?: boolean;
}
