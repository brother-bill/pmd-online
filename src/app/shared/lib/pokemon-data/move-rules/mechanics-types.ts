import type { BoostID } from '@pkmn/data';

/**
 * The value types of the move mechanics profile that `PMD_MOVE_OVERRIDES`
 * also names (its `mechanics` block). A leaf: the override table imports
 * these without importing the rule files, which import the table.
 */

/** A stat-stage change in mainline stages, as the dex writes it. */
export type MoveBoosts = Readonly<Partial<Record<BoostID, number>>>;

/**
 * A stat-stage change in steps on Explorers of Sky's 0 to 20 scale (10
 * neutral), the unit the bodies store: what the mechanics profile resolves
 * a move's stages to (`move-rules/stat-stages.ts`). Swords Dance is
 * `{ atk: 2 }` in both units by EoS's own count, Growl `{ atk: -1 }`. Speed is a
 * travel level, moved one level per use in the sign's direction.
 */
export type StageSteps = Readonly<Partial<Record<BoostID, number>>>;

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
 * The hold a trapping move lays (doc 83 §3.9, `move-rules/trapping.ts`), as
 * the dungeon's `immobilized`:
 *
 * - `'bind'` remembers its binder (`sourceId`): the binder squeezes it on the
 *   status tick and walking off frees the victim. EoS's Constriction (Bind,
 *   Clamp, Fire Spin, Whirlpool, Sand Tomb, Magma Storm) and its Wrapped.
 * - `'hold'` has no author: EoS's Shadow Hold (Mean Look, Block, Spider
 *   Web), which nobody squeezes and walking away frees nobody.
 */
export interface MoveTrap {
    readonly kind: 'bind' | 'hold';
    /**
     * The chance a landed hit lays it, 0 to 1, before Serene Grace. A status
     * move's hold is its whole effect, so its chance is its accuracy and this
     * is 1.
     */
    readonly chance: number;
    /** How many of the holder's turns it lasts, both ends included (before a boss's halving). */
    readonly turns: readonly [number, number];
}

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
    /** In steps (`StageSteps`), not the dex's mainline stages. */
    readonly boosts?: StageSteps | null;
    /** In steps (`StageSteps`), not the dex's mainline stages. */
    readonly selfBoosts?: StageSteps | null;
    readonly selfKo?: MoveSelfKo | null;
    readonly charge?: boolean;
    readonly recharge?: boolean;
}
