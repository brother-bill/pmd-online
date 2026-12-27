import type { BoostID, TypeName } from '@pkmn/data';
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
    /**
     * Each strike's damage factor, first strike first, for a move whose
     * strikes grow by a table of their own (Rollout and Ice Ball). Absent
     * for a flat move and for a `rising` one.
     */
    readonly factors?: readonly number[];
    /**
     * The use ends at the first strike that deals nothing (Rollout, Ice
     * Ball). Every other multi-hit move strikes on after a miss (doc 16).
     */
    readonly untilMiss?: true;
}

/**
 * The dex's self-KO flag: `'always'` hit or miss (Explosion), `'ifHit'`
 * only when the move does its thing (Memento, Final Gambit). It marks the
 * self-sacrifice family, which the ally AI never picks (doc 83 §4.5); what
 * the user actually pays in the dungeon is `MoveExplosion` and `MoveHpCost`,
 * since no Explorers of Sky move faints its own user outright.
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
 * What a guard does to an attacker whose CONTACT move it turned away (doc 83
 * §3.14): the shields' mainline punishments, each through a state or a
 * stage the dungeon already has. Every field is optional; a guard with none
 * of them (Protect, Max Guard) punishes nothing.
 */
export interface GuardPunishment {
    /** A status laid on the attacker (Baneful Bunker's poison, Burning Bulwark's burn). */
    readonly status?: StatusType;
    /**
     * Stages laid on the attacker, in steps (`StageSteps`): the shields are
     * moves EoS never had, so their mainline stages go through doc 83 §4.9's
     * rule (King's Shield's Attack −1 is one step).
     */
    readonly boosts?: StageSteps;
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
 * A damaging move's stage effect that is not a count laid on a hit (doc 83
 * §3.10, `move-rules/stat-stages.ts`):
 *
 * - `reset-target`: a target the hit leaves standing goes back to neutral
 *   stages (Clear Smog), as Haze does to each body it reaches.
 * - `steal-raised`: once the strike has passed the accuracy roll, and before
 *   its damage, the user takes every stage the target has above neutral and
 *   the target's go back to it (Spectral Thief).
 * - `knockout-boost`: a hit that knocks its target out raises the user's
 *   stages by `selfBoosts`, in steps (Fell Stinger).
 *
 * Speed is a travel level here, never a stage, so none of them touches it.
 */
export type StageRider =
    | { readonly kind: 'reset-target' }
    | { readonly kind: 'steal-raised' }
    | { readonly kind: 'knockout-boost'; readonly selfBoosts: StageSteps };

/**
 * What a move does with the item its target holds (`move-rules/held-item.ts`):
 *
 * - `steal`: a hit moves it into the user's empty hands (Thief, Covet).
 * - `knock`: a hit knocks it onto the floor (Knock Off).
 * - `eat`: a hit takes a helpful food and the user eats it (Bug Bite, Pluck).
 */
export type MoveHeldItemEffect = 'steal' | 'knock' | 'eat';

/**
 * An Explorers of Sky explosion (`TryExplosion`): every body within
 * `radius` tiles of the user AND the user itself take the blast. A team
 * member loses half its current HP (at least 1), anyone else `foeDamage`,
 * and a Fire type half of either. Damp anywhere on the floor, or rain,
 * stops the whole explosion (doc 83 §3.16).
 */
export interface MoveExplosion {
    readonly radius: 1 | 2;
    readonly foeDamage: number;
}

/**
 * What a move costs its own user's HP (doc 83 §3.16), beside an explosion.
 * `when` is `'always'` (hit or miss), `'if-hit'` (only when the move landed
 * on something), or `'up-front'` (checked before the move does anything:
 * at or below the cost, the move fails and costs nothing).
 *
 * - `to-one-hp`: the user drops to 1 HP (Memento, Healing Wish), and with
 *   `warp` is then warped elsewhere on the floor (Memento).
 * - `current-hp`: a share of the user's current HP, rounded down, never
 *   leaving it below 1 HP (a Ghost's Curse).
 * - `max-hp`: a share of the user's max HP, rounded down and at least 1,
 *   never leaving it below 1 HP (Steel Beam, Clangorous Soul).
 */
export type MoveHpCost =
    | { readonly kind: 'to-one-hp'; readonly when: 'always' | 'if-hit'; readonly warp?: true }
    | { readonly kind: 'current-hp'; readonly share: DamageFraction }
    | { readonly kind: 'max-hp'; readonly share: DamageFraction; readonly when: 'always' | 'if-hit' | 'up-front' };

/**
 * What a move costs its own user's TYPE (doc 98): the user must have `type`
 * right now, or the move fails before it does anything, and a use that lands
 * leaves the user with `status`, the state that takes the type away (Double
 * Shock's Electric).
 */
export interface MoveTypeCost {
    readonly type: TypeName;
    readonly status: StatusType;
}

/**
 * The per-move mechanics this game pins over the dex: one optional field per
 * profile field, each beating the EoS row and the rule (doc 83 §4.7). A
 * `null` takes the mechanic away (an override `hits: null` makes a move hit
 * once). Every row says why, as every `PMD_MOVE_OVERRIDES` row does.
 */
export interface MoveMechanicsOverride {
    readonly hits?: MoveHitCount | null;
    /** The user is confused once the use is over (Outrage's rampage, `multi-hit.ts`). */
    readonly confusesUser?: boolean;
    /** A share of the user's MAX HP (`resolveRecoil`), not of the damage. */
    readonly recoil?: DamageFraction | null;
    readonly drain?: DamageFraction | null;
    readonly crash?: DamageFraction | null;
    readonly priority?: number;
    /** In steps (`StageSteps`), not the dex's mainline stages. */
    readonly boosts?: StageSteps | null;
    /** In steps (`StageSteps`), not the dex's mainline stages. */
    readonly selfBoosts?: StageSteps | null;
    readonly stageRider?: StageRider | null;
    readonly selfKo?: MoveSelfKo | null;
    readonly explosion?: MoveExplosion | null;
    readonly hpCost?: MoveHpCost | null;
    /** The type a landed use takes off its user, `null` for none (`resolveTypeCost`). */
    readonly typeCost?: MoveTypeCost | null;
    readonly charge?: boolean;
    readonly recharge?: boolean;
    readonly repeatLockout?: boolean;
    /** The state a landed hit lays on the user (`resolveSelfStatus`), `null` for none. */
    readonly selfStatus?: StatusType | null;
    readonly guard?: MoveGuard | null;
    readonly breaksScreens?: boolean;
    readonly breaksGuard?: boolean;
    /** The holds a landed hit takes off its own user (`resolveFreesUser`), `null` for none. */
    readonly freesUser?: readonly StatusType[] | null;
    readonly heldItem?: MoveHeldItemEffect | null;
    readonly swapsBehind?: boolean;
    readonly allyHeal?: number | null;
    /** The state a landed hit lays on a target that already moved this turn (`resolveMovedTargetStatus`), `null` for none. */
    readonly movedTargetStatus?: StatusType | null;
}

/**
 * Where a two-turn move puts its user for the charge turn (Explorers of Sky's
 * Flying, Bouncing, Digging, Diving and Shadow Force statuses): out of view,
 * so no move reaches it but the few that name the place
 * (`move-rules/deferred.ts`). A leaf type, read by the damage context.
 */
export type HiddenPlace = 'sky' | 'underground' | 'underwater' | 'vanished';
