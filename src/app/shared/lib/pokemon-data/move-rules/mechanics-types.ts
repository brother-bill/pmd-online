import type { BoostID } from '@pkmn/data';
import type { StatusType } from '../../../types/status';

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
 * What a guard does to an attacker whose CONTACT move it turned away (doc 83
 * §3.14): the shields' mainline punishments, each through a state or a
 * stage the dungeon already has. Every field is optional; a guard with none
 * of them (Protect, Max Guard) punishes nothing.
 */
export interface GuardPunishment {
    /** A status laid on the attacker (Baneful Bunker's poison, Burning Bulwark's burn). */
    readonly status?: StatusType;
    /** Stages laid on the attacker, in mainline stages (King's Shield's Attack -1). */
    readonly boosts?: MoveBoosts;
    /** A share of the attacker's max HP it loses (Spiky Shield's eighth). */
    readonly maxHpShare?: DamageFraction;
}

/**
 * A guard move (doc 83 §3.14): the state it lays, on whom, and how its odds
 * run. What the state holds against is the state's, not the move's
 * (`guardHolds`), so two moves that lay one state hold the same.
 */
export interface MoveGuard {
    /** The state laid: `protect`, `enduring`, or a team guard. */
    readonly state: StatusType;
    /** `self`: the user. `team`: the user and its team in its room. */
    readonly reach: 'self' | 'team';
    /**
     * How its success is rolled. `chain`: Explorers of Sky's guard odds,
     * lower on a repeat (`BALANCE.protectBaseChance`, then
     * `protectConsecutiveDecay` per guard in a row). `first`: the same, but
     * a repeat always fails (Mat Block's first-turn rule, doc 83 §4.2).
     */
    readonly odds: 'chain' | 'first';
    /** What a contact move it turned away costs its user. */
    readonly punish?: GuardPunishment;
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
    readonly guard?: MoveGuard | null;
}
