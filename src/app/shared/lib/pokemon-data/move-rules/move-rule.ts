import type { BoostID, Move } from '@pkmn/data';
import type { StatusType } from '../../../types/status';
import type { PMDMoveOverride } from '../pmd-move-overrides';
import type { MoveDamageRule } from '../pmd-move-power';
import type { PMDMoveRange } from '../pmd-types';
import type {
    DamageFraction,
    MoveBoosts,
    MoveExplosion,
    MoveGuard,
    MoveHeldItemEffect,
    MoveHitCount,
    MoveHpCost,
    MoveMechanicsOverride,
    MoveSelfKo,
    MoveTrap,
    MoveTypeCost,
    StageRider,
    StageSteps,
} from './mechanics-types';

export type {
    DamageFraction,
    GuardPunishment,
    MoveBoosts,
    MoveExplosion,
    MoveGuard,
    MoveHeldItemEffect,
    MoveHitCount,
    MoveHpCost,
    MoveMechanicsOverride,
    MoveSelfKo,
    MoveTrap,
    MoveTypeCost,
    StageRider,
    StageSteps,
} from './mechanics-types';

/**
 * The move categories of doc 83 §3, one rule file each in this folder. A
 * move has one damage path and any number of riders, so it can sit in
 * several categories at once (Fire Fang is `flinch` and `status-chance`).
 *
 * The names are this folder's file names. Where the doc splits a category
 * further, the file holds the whole family: `fixed-damage` is §3.2 to §3.4
 * (fixed, level, one-hit KO and HP-based power), `range` is §3.5 and §3.13
 * (priority's dash and room or floor reach), `deferred` is §3.8 and §3.17
 * (charge, recharge and delayed moves), `status-chance` is §3.11 and
 * `self-ko` is §3.16.
 */
export const MOVE_MECHANIC_CATEGORIES = [
    'multi-hit',
    'flinch',
    'status-chance',
    'stat-stages',
    'recoil-drain',
    'fixed-damage',
    'range',
    'deferred',
    'trapping',
    'protection',
    'counter',
    'self-ko',
] as const;

export type MoveMechanicCategory = (typeof MOVE_MECHANIC_CATEGORIES)[number];

/**
 * Where a resolved value came from, in doc 83 §2's order: this game's
 * override row, a committed Explorers of Sky fact, the category's balance
 * rule, or the gen-9 dex as it stands.
 */
export type MechanicSource = 'override' | 'eos' | 'rule' | 'dex';

/** A value with the layer that produced it. */
export interface Resolved<T> {
    readonly value: T;
    readonly source: MechanicSource;
}

/**
 * One rolled effect of a damaging move: a dex secondary with the dungeon's
 * chance for it. Each is one draw per landed strike, whatever its chance.
 */
export interface MoveEffect {
    /**
     * The status it lays (`mapDexStatus` of the volatile, else the status),
     * or `null` for a stat change. With no dex `status` or `volatileStatus`
     * beside it, it is a state the dex lays in an `onHit` (Throat Chop's:
     * `status-chance.ts`'s `FIXED_STATUS_EFFECTS`), and combat lays it from
     * here.
     */
    readonly lays: StatusType | null;
    /** The dex's major status id (`'brn'`, `'par'`), when it has one. */
    readonly status: string | null;
    /** The dex's volatile id (`'flinch'`, `'confusion'`), when it has one. */
    readonly volatileStatus: string | null;
    /**
     * A secondary that lays ONE of these, picked with one more draw once the
     * chance lands (Tri Attack, Dire Claw: `status-chance.ts`'s
     * `RANDOM_STATUS_EFFECTS`), or `null`. `lays` is `null` for one.
     */
    readonly laysOneOf: readonly StatusType[] | null;
    /**
     * The status lands only on a target whose stats rose this turn (Alluring
     * Voice's confusion, Burning Jealousy's burn: `status-chance.ts`'s
     * `STATS_ROSE_STATUS_EFFECTS`, doc 83 §3.11). The chance is still drawn
     * on every landed hit, raised target or not.
     */
    readonly whenStatsRose: boolean;
    /** Stages laid on the target, in steps (`stat-stages.ts`). */
    readonly boosts: StageSteps | null;
    /** Stages laid on the user, in steps (`stat-stages.ts`). */
    readonly selfBoosts: StageSteps | null;
    /** The layer `boosts` and `selfBoosts` came from, `null` when the effect moves no stage. */
    readonly stagesSource: MechanicSource | null;
    /** The dungeon's chance, 0 to 1, before Serene Grace. */
    readonly chance: number;
    /** The dex's chance, in percent. */
    readonly dexChance: number;
    /** The layer `chance` came from. */
    readonly source: MechanicSource;
}

/** What every rule file reads for one move. Built once per move by `getMoveMechanics`. */
export interface MoveRuleInput {
    /** The move's dex id (the name lowercased and stripped when the dex does not know it). */
    readonly id: string;
    /**
     * The gen-9 dex entry, exactly what combat has always read: no walk back
     * through older generations (that is `getPMDMove`'s, for the adapter's
     * fields). `undefined` for a move gen 9 does not have.
     */
    readonly dex: Move | undefined;
    /** This game's override row (`PMD_MOVE_OVERRIDES`). */
    readonly override: PMDMoveOverride | undefined;
    /** Its `mechanics` block, the override layer of every field below. */
    readonly mechanics: MoveMechanicsOverride | undefined;
    /**
     * Whether Explorers of Sky has the move (a `PMD_MOVE_DATA` row). Doc 83
     * §2 confines the balance rules to moves it does not have; no rule reads
     * it yet, because none changes a number yet.
     */
    readonly isEos: boolean;
    /** The adapter's accuracy (`getPMDMove`), 0 for a sure hit. */
    readonly accuracy: number;
    /** The adapter's range (override, then canon, then the classifier). */
    readonly range: PMDMoveRange;
    /** This game's damage rule for the move, if it has one. */
    readonly damageRule: MoveDamageRule | undefined;
}

/**
 * The first layer with a value, in doc 83 §2's order. `undefined` means the
 * layer has nothing to say; `null` is a value (a mechanic taken away).
 */
export function resolveLayers<T>(layers: {
    readonly override?: T;
    readonly eos?: T;
    readonly rule?: T;
    readonly dex: T;
}): Resolved<T> {
    if (layers.override !== undefined) return { value: layers.override, source: 'override' };
    if (layers.eos !== undefined) return { value: layers.eos, source: 'eos' };
    if (layers.rule !== undefined) return { value: layers.rule, source: 'rule' };
    return { value: layers.dex, source: 'dex' };
}

/**
 * The dungeon's chance for one dex secondary that lays `lays`, 0 to 1, in
 * doc 83 §2's order: the override row's `pmdEffectChance` for that status,
 * then the category's EoS percent, then its rule (already 0 to 1), then the
 * dex's percent. The rule files for the effects (flinch, trapping, status
 * and stat stages) each call this with their own EoS row and rule.
 */
export function resolveEffectChance(
    input: MoveRuleInput,
    lays: StatusType | null,
    dexPercent: number,
    eosPercent: number | undefined,
    rule: number | undefined,
): Resolved<number> {
    const own = lays ? input.override?.pmdEffectChance?.[lays] : undefined;
    return resolveLayers({
        override: own === undefined ? undefined : own / 100,
        eos: eosPercent === undefined ? undefined : eosPercent / 100,
        rule,
        dex: dexPercent / 100,
    });
}

/**
 * A frozen copy of a dex boosts table, or `null` for none. The dex's own
 * object is never frozen. An empty table stays a table, because combat has
 * always tested the dex field for presence, not for content.
 */
export function copyBoosts(boosts: Partial<Record<BoostID, number>> | undefined): MoveBoosts | null {
    return boosts ? Object.freeze({ ...boosts }) : null;
}

/** An own-property read of a table keyed by dex id (no prototype keys). */
export function byId<T>(table: Readonly<Record<string, T>>, id: string): T | undefined {
    return Object.hasOwn(table, id) ? table[id] : undefined;
}

/** The profile's resolved fields, which the categories classify a move by. */
export interface MoveMechanicFields {
    /** The adapter's accuracy (`getPMDMove`): `pmdAccuracy` override, EoS sure hit, then the dex. 0 is a sure hit. */
    readonly accuracy: number;
    /** `multi-hit.ts`. `null` for a single strike. */
    readonly hits: MoveHitCount | null;
    /**
     * `multi-hit.ts`: once the use is over, the user is confused, when one
     * of its strikes landed damage (Outrage, Thrash, Petal Dance in EoS;
     * Raging Fury by the same rule). Once per use, never per strike.
     */
    readonly confusesUser: boolean;
    /** One per dex secondary, each with its chance from `flinch.ts`, `trapping.ts`, `status-chance.ts` or `stat-stages.ts`. */
    readonly effects: readonly MoveEffect[];
    /** `stat-stages.ts`: a status move's stages on its target, in steps. */
    readonly boosts: StageSteps | null;
    /** `stat-stages.ts`: the move's own `self.boosts`, in steps (no turn-system file reads it yet). */
    readonly selfBoosts: StageSteps | null;
    /** `stat-stages.ts`: Clear Smog's reset, Spectral Thief's theft, Fell Stinger's knockout rise. `null` for none. */
    readonly stageRider: StageRider | null;
    /** `status-chance.ts`: the dex's top-level major status (a status move's). */
    readonly status: string | null;
    /** `status-chance.ts`: the dex's top-level volatile (Wrap's trap, Confuse Ray's confusion). */
    readonly volatileStatus: string | null;
    /**
     * `status-chance.ts`: the state a damaging move's landed hit lays on its
     * own user, the dex's `self.volatileStatus` mapped (Glaive Rush's Wide
     * Open). `null` for none. A recharge is `recharge`'s, not this.
     */
    readonly selfStatus: StatusType | null;
    /**
     * `recoil-drain.ts`: after a hit that dealt damage, the user takes this
     * share of its own MAX HP, at least 1 (`recoilDamage`; Take Down, Brave
     * Bird). Not a share of the damage, as EoS charges it.
     */
    readonly recoil: DamageFraction | null;
    /** `recoil-drain.ts`: a share of the damage dealt. */
    readonly drain: DamageFraction | null;
    /**
     * `recoil-drain.ts`: on a miss, the user takes this share of the damage
     * the strike would have dealt, at least 1 (Jump Kick, High Jump Kick).
     * `null` for a move whose miss costs nothing.
     */
    readonly crash: DamageFraction | null;
    /** `range.ts`: the dex priority, which nothing in the dungeon reads yet (doc 83 §4.2). */
    readonly priority: number;
    /** `range.ts`: the adapter's range. */
    readonly range: PMDMoveRange;
    /** `fixed-damage.ts`: this game's damage rule, `null` for the plain calc. */
    readonly damageRule: MoveDamageRule | null;
    /** `self-ko.ts`: the dex's self-KO flag (the ally AI's refusal), not what the user pays. */
    readonly selfKo: MoveSelfKo | null;
    /** `self-ko.ts`: the move is an EoS explosion that takes its user in too. */
    readonly explosion: MoveExplosion | null;
    /** `self-ko.ts`: what the move costs its user's HP. */
    readonly hpCost: MoveHpCost | null;
    /** `self-ko.ts`: the type the move needs its user to have, and takes off it when it lands (doc 98). */
    readonly typeCost: MoveTypeCost | null;
    /** `deferred.ts`: a two-turn move's charge turn. */
    readonly charge: boolean;
    /** `deferred.ts`: a landed hit costs the user its next turn. */
    readonly recharge: boolean;
    /**
     * `deferred.ts`: the user may not use it twice running (Blood Moon,
     * Gigaton Hammer): shut while it is the user's last move and that use
     * did not fail (`moveLockReason`'s `'repeatLockout'`).
     */
    readonly repeatLockout: boolean;
    /** `trapping.ts`: the hold the move lays, its chance and its length. `null` for none. */
    readonly trap: MoveTrap | null;
    /** `protection.ts`: the guard the move puts up, `null` for none. */
    readonly guard: MoveGuard | null;
    /** `protection.ts`: a landed hit takes the target's Reflect and Light Screen off first (Brick Break). */
    readonly breaksScreens: boolean;
    /** `protection.ts`: the move passes the target's guard, and a hit takes that guard off (Feint, Shadow Force). */
    readonly breaksGuard: boolean;
    /** `trapping.ts`: the holds a landed hit takes off its own user (Rapid Spin). `null` for none. */
    readonly freesUser: readonly StatusType[] | null;
    /** `held-item.ts`: what the move does with the item its target holds. `null` for nothing. */
    readonly heldItem: MoveHeldItemEffect | null;
    /** `teammate-swap.ts`: once used, the user trades tiles with the teammate right behind it. */
    readonly swapsBehind: boolean;
    /** `ally-heal.ts`: the share of max HP a teammate it reaches is healed instead of hit, `null` for none. */
    readonly allyHeal: number | null;
    /**
     * `status-chance.ts`: the state a landed hit lays on a target that has
     * already used a move this turn (Core Enforcer's Gastro Acid, doc 83
     * §3.11), `null` for none.
     */
    readonly movedTargetStatus: StatusType | null;
}

/** What each rule file exports: which moves its category holds (doc 83 §3). */
export interface MoveCategoryRule {
    readonly category: MoveMechanicCategory;
    /** Pure, no draws. Reads the resolved fields, so an override moves a move in or out. */
    matches(input: MoveRuleInput, fields: MoveMechanicFields): boolean;
}
