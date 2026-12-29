import type { BoostID } from '@pkmn/data';
import { BALANCE } from '../../../config/balance.config';
import {
    byId,
    copyBoosts,
    resolveEffectChance,
    resolveLayers,
    type MechanicSource,
    type MoveBoosts,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
    type StageRider,
    type StageSteps,
} from './move-rule';

/**
 * Stat moves (doc 83 §3.10): a status move's own stages (Swords Dance,
 * Growl, Calm Mind), a move's `self.boosts` (Close Combat, Overheat), and a
 * secondary's stages on the target or the user (Metal Claw, Ancient Power).
 *
 * Every amount this file resolves is in STEPS on Explorers of Sky's 0 to 20
 * stage scale (10 neutral), the scale the bodies store and the damage table
 * (`stageToMultiplier`) reads, so combat applies it as it stands. The dex
 * writes mainline stages; three layers turn them into steps:
 *
 *   - an EoS move takes EoS's own numbers (`EOS_STAT_STAGES`). EoS adds a
 *     move's count straight onto the 0 to 20 scale (`BoostOffensiveStat(…,
 *     n)` adds `n`), so its Swords Dance is +2 steps and its Growl −1, where
 *     the dex's stages doubled (`BALANCE.pmdStagesPerMainlineStage`) made
 *     them +4 and −2;
 *   - a move EoS never had takes doc 83 §4.9's rule (`nonEosStages`): one
 *     step per mainline stage, EoS's own rate, held to EoS's cap;
 *   - an EoS move with no row keeps the dex's stages doubled, as it always
 *     played (the multiplier moves below, and anything not transcribed).
 *
 * Speed is a travel LEVEL, not a 0 to 20 stage: combat moves it one level
 * per use in the sign's direction, whatever the number, which is EoS's
 * `BoostSpeedOneStage` / `LowerSpeed(…, 1)` for every move here.
 */

/** One EoS move's stage changes, in steps. A missing key keeps that field's next layer. */
export interface EosStageRow {
    /** A status move's stages on its target (the dex's `boosts`). */
    readonly boosts?: StageSteps;
    /** The move's own `self.boosts`, the user's cost (Close Combat, Draco Meteor). */
    readonly selfBoosts?: StageSteps;
    /**
     * A damaging move's stage side effect: its chance in percent and the
     * stages it moves on the target and the user. It replaces every dex
     * secondary that changes a stage; one with neither table changes none
     * (Rapid Spin's speed rise is gen 8's).
     */
    readonly effect?: {
        readonly percent: number;
        readonly boosts?: StageSteps;
        readonly selfBoosts?: StageSteps;
    };
}

/**
 * Explorers of Sky's stat moves, transcribed from the ROM's own move
 * handlers: pret's decompilation (<https://github.com/pret/pmd-sky>,
 * `src/overlay_29_*.c` and `asm/overlay_29_*.s`, each `DoMove…` and the
 * `ExecuteMoveEffect` jump table that picks it by move id) for the stat and
 * the count, and pmdsky-debug's `symbols/overlay10.yml` for each chance
 * constant (`CRUNCH_LOWER_DEFENSE_CHANCE` 20 …), as `flinch.ts`'s
 * `EOS_CRINGE_PERCENT` was. The handler shared by several moves is named on
 * the row group. Bulbapedia's Explorers rows sit behind a bot wall from this
 * job, so they were not read.
 *
 * A dex stat move that IS in EoS but has no row here is either one whose EoS
 * effect is not a stage (`EOS_NOT_STAGES`) or a gap, and
 * `stat-moves.spec.ts` fails on a gap.
 */
export const EOS_STAT_STAGES: Readonly<Record<string, EosStageRow>> = {
    // ── Status moves on the user ──
    swordsdance: { boosts: { atk: 2 } }, // DoMoveSwordsDance
    nastyplot: { boosts: { spa: 2 } }, // DoMoveNastyPlot
    tailglow: { boosts: { spa: 2 } }, // DoMoveTailGlow (the dex's +3 is gen 5's)
    // DoMoveBoostAttack1
    sharpen: { boosts: { atk: 1 } },
    howl: { boosts: { atk: 1 } },
    meditate: { boosts: { atk: 1 } },
    growth: { boosts: { spa: 1 } }, // DoMoveGrowth: Sp. Atk alone. Played as gen 5's +1 Attack and Sp. Atk by its override row (owner 2026-12-10)
    // DoMoveBoostDefense1
    harden: { boosts: { def: 1 } },
    withdraw: { boosts: { def: 1 } },
    defensecurl: { boosts: { def: 1 } }, // DoMoveDefenseCurl
    // DoMoveBoostDefense2
    irondefense: { boosts: { def: 2 } },
    acidarmor: { boosts: { def: 2 } },
    barrier: { boosts: { def: 2 } },
    amnesia: { boosts: { spd: 2 } }, // DoMoveAmnesia
    charge: { boosts: { spd: 1 } }, // DoMoveCharge
    bulkup: { boosts: { atk: 1, def: 1 } }, // DoMoveBulkUp
    calmmind: { boosts: { spa: 1, spd: 1 } }, // DoMoveCalmMind
    cosmicpower: { boosts: { def: 1, spd: 1 } }, // DoMoveCosmicPower
    defendorder: { boosts: { def: 1, spd: 1 } }, // DoMoveDefendOrder
    dragondance: { boosts: { atk: 1, spe: 1 } }, // DoMoveDragonDance: Attack, then BoostSpeedOneStage
    agility: { boosts: { spe: 1 } }, // DoMoveBoostSpeed1
    rockpolish: { boosts: { spe: 1 } }, // DoMoveRockPolish
    doubleteam: { boosts: { evasion: 1 } }, // DoMoveDoubleTeam: BoostHitChanceStat, always one step
    minimize: { boosts: { evasion: 1 } }, // DoMoveMinimize (the dex's +2 is mainline's)
    // ── Status moves on a target ──
    growl: { boosts: { atk: -1 } }, // DoMoveGrowl
    // DoMoveLowerDefense1
    leer: { boosts: { def: -1 } },
    tailwhip: { boosts: { def: -1 } },
    tickle: { boosts: { atk: -1, def: -1 } }, // DoMoveTickle
    featherdance: { boosts: { atk: -2 } }, // DoMoveFeatherDance
    captivate: { boosts: { spa: -2 } }, // DoMoveCaptivate (its gender test: `conditional.ts`)
    faketears: { boosts: { spd: -2 } }, // DoMoveFakeTears
    metalsound: { boosts: { spd: -3 } }, // DoMoveMetalSound: three steps, one more than the dex
    // DoMoveLowerAccuracy1: LowerHitChanceStat, always one step
    sandattack: { boosts: { accuracy: -1 } },
    kinesis: { boosts: { accuracy: -1 } },
    flash: { boosts: { accuracy: -1 } },
    sweetscent: { boosts: { evasion: -1 } }, // DoMoveSweetScent (the dex's −2 is gen 5's)
    // DoMoveLowerSpeed1, DoMoveStringShot
    scaryface: { boosts: { spe: -1 } },
    cottonspore: { boosts: { spe: -1 } },
    stringshot: { boosts: { spe: -1 } },
    swagger: { boosts: { atk: 2 } }, // DoMoveSwagger (its confusion is the dex's volatile)
    flatter: { boosts: { spa: 1 } }, // DoMoveFlatter
    // ── The user's own cost on a damaging move ──
    closecombat: { selfBoosts: { def: -1, spd: -1 } }, // DoMoveCloseCombat
    superpower: { selfBoosts: { atk: -1, def: -1 } }, // DoMoveSuperpower
    dracometeor: { selfBoosts: { spa: -2 } }, // DoMoveDracoMeteor
    leafstorm: { selfBoosts: { spa: -2 } }, // DoMoveLeafStorm
    psychoboost: { selfBoosts: { spa: -2 } }, // DoMovePsychoBoost
    // DoMoveOverheat sets `overheat_special_attack_drop_flag` on a hit, and
    // ExecuteMoveEffect spends it after the move: LowerOffensiveStat(user, 2)
    overheat: { selfBoosts: { spa: -2 } },
    hammerarm: { selfBoosts: { spe: -1 } }, // DoMoveHammerArm
    // ── Side effects of damaging moves ──
    crunch: { effect: { percent: 20, boosts: { def: -1 } } }, // CRUNCH_LOWER_DEFENSE_CHANCE
    crushclaw: { effect: { percent: 50, boosts: { def: -1 } } }, // CRUSH_CLAW_LOWER_DEFENSE_CHANCE
    irontail: { effect: { percent: 30, boosts: { def: -1 } } }, // IRON_TAIL_LOWER_DEFENSE_CHANCE
    shadowball: { effect: { percent: 20, boosts: { spd: -1 } } }, // SHADOW_BALL_LOWER_SPECIAL_DEFENSE_CHANCE
    // DoMoveDamageLowerDefensiveStatVariable, Sp. Def, each with its own constant
    psychic: { effect: { percent: 20, boosts: { spd: -1 } } }, // ACID_PSYCHIC_LOWER_DEFENSE_CHANCE
    acid: { effect: { percent: 20, boosts: { spd: -1 } } }, // ACID_PSYCHIC_LOWER_DEFENSE_CHANCE
    earthpower: { effect: { percent: 20, boosts: { spd: -1 } } }, // EARTH_POWER_LOWER_SPECIAL_DEFENSE_CHANCE
    bugbuzz: { effect: { percent: 20, boosts: { spd: -1 } } }, // BUG_BUZZ_LOWER_SPECIAL_DEFENSE_CHANCE
    flashcannon: { effect: { percent: 20, boosts: { spd: -1 } } }, // FLASH_CANNON_LOWER_SPECIAL_DEFENSE_CHANCE
    seedflare: { effect: { percent: 20, boosts: { spd: -2 } } }, // SEED_FLARE_LOWER_SPECIAL_DEFENSE_CHANCE, two steps
    // DoMoveDamageLowerSpecialDefense50: LUSTER_PURGE_LOWER_SPECIAL_DEFENSE_CHANCE
    lusterpurge: { effect: { percent: 50, boosts: { spd: -1 } } },
    energyball: { effect: { percent: 50, boosts: { spd: -1 } } },
    focusblast: { effect: { percent: 50, boosts: { spd: -1 } } },
    mistball: { effect: { percent: 50, boosts: { spa: -1 } } }, // MIST_BALL_LOWER_SPECIAL_ATTACK_CHANCE
    // DoMoveDamageLowerSpeed20: CONSTRICT_LOWER_SPEED_CHANCE
    constrict: { effect: { percent: 20, boosts: { spe: -1 } } },
    bubblebeam: { effect: { percent: 20, boosts: { spe: -1 } } },
    bubble: { effect: { percent: 10, boosts: { spe: -1 } } }, // BUBBLE_LOWER_SPEED_CHANCE
    // DoMoveDamageLowerSpeed100: a chance of 0, which the ROM's roll treats as sure
    rocktomb: { effect: { percent: 100, boosts: { spe: -1 } } },
    icywind: { effect: { percent: 100, boosts: { spe: -1 } } },
    mudshot: { effect: { percent: 100, boosts: { spe: -1 } } },
    mudslap: { effect: { percent: 100, boosts: { accuracy: -1 } } }, // DoMoveMudSlap: a chance of 0, sure
    // DoMoveDamageLowerAccuracy40: MUDDY_WATER_LOWER_ACCURACY_CHANCE
    muddywater: { effect: { percent: 40, boosts: { accuracy: -1 } } },
    mudbomb: { effect: { percent: 40, boosts: { accuracy: -1 } } },
    mirrorshot: { effect: { percent: 40, boosts: { accuracy: -1 } } },
    octazooka: { effect: { percent: 60, boosts: { accuracy: -1 } } }, // OCTAZOOKA_LOWER_ACCURACY_CHANCE
    metalclaw: { effect: { percent: 20, selfBoosts: { atk: 1 } } }, // METAL_CLAW_BOOST_ATTACK_CHANCE
    meteormash: { effect: { percent: 20, selfBoosts: { atk: 1 } } }, // METEOR_MASH_BOOST_ATTACK_CHANCE
    steelwing: { effect: { percent: 20, selfBoosts: { def: 1 } } }, // STEEL_WING_BOOST_DEFENSE_CHANCE
    chargebeam: { effect: { percent: 40, selfBoosts: { spa: 1 } } }, // CHARGE_BEAM_BOOST_SPECIAL_ATTACK_CHANCE
    // DoMoveDamageBoostAllStats: SILVER_WIND_BOOST_CHANCE, every stat one step and one speed level
    ancientpower: { effect: { percent: 20, selfBoosts: { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 } } },
    silverwind: { effect: { percent: 20, selfBoosts: { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 } } },
    ominouswind: { effect: { percent: 20, selfBoosts: { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 } } },
    rapidspin: { effect: { percent: 100 } }, // DoMoveRapidSpin: frees the user, raises nothing
};

/**
 * The EoS moves the dex gives stages whose EoS effect is not a stage change,
 * each with what EoS does instead. They keep the dex's stages doubled, as
 * they always played, until the mechanic they need exists.
 */
export const EOS_NOT_STAGES: Readonly<Record<string, string>> = {
    screech: 'a Defense multiplier of ×0.25 (ApplyDefensiveStatMultiplier), which no body here carries',
    charm: 'an Attack multiplier of ×0.5 (ApplyOffensiveStatMultiplier), which no body here carries',
    memento: 'Attack and Sp. Atk multipliers of ×0.25, which no body here carries',
    aurorabeam: 'a 60% chance to halve Attack, a multiplier no body here carries',
    smokescreen: 'Whiffer, which MOVE_INFLICTED_STATUSES lays in place of the stage',
    rocksmash: 'breaking the wall in front; the dungeon plays the mainline attack',
};

/**
 * Stages the dex keeps in an `onHit` rather than a `boosts` field, read out
 * by hand so the move sits in this category and under the rule: Tidy Up's
 * +1 Attack and Speed. Mainline stages, as the dex would have written them.
 * Tidy Up is still withheld (its hazard clearing has no dungeon rule).
 */
export const DEX_ONHIT_BOOSTS: Readonly<Record<string, MoveBoosts>> = {
    tidyup: { atk: 1, spe: 1 },
};

/**
 * A damaging move's secondary whose dex volatile is a stage change in all
 * but name, read as those stages (mainline stages, as the dex would have
 * written them). Syrup Bomb's syrup lowers the target's Speed a stage at the
 * end of each of three turns; here that is one speed level, which wears off
 * on its own timed clock as every speed change does (doc 83 §4.9).
 */
export const DEX_VOLATILE_STAGES: Readonly<Record<string, MoveBoosts>> = {
    syrupbomb: { spe: -1 },
};

/** The stages a dex secondary's volatile stands for, or null (`DEX_VOLATILE_STAGES`). */
export function dexVolatileStages(volatileStatus: string | undefined): MoveBoosts | null {
    return volatileStatus ? (byId(DEX_VOLATILE_STAGES, volatileStatus) ?? null) : null;
}

/** The dex's own stages for a status move: its `boosts`, or its `onHit`'s. */
function dexBoosts(input: MoveRuleInput): MoveBoosts | null {
    return copyBoosts(input.dex?.boosts) ?? (input.dex ? (byId(DEX_ONHIT_BOOSTS, input.id) ?? null) : null);
}

/** Mainline stages as steps at a rate, frozen. `null` stays `null`. */
function toSteps(boosts: MoveBoosts | null, perStage: number): StageSteps | null {
    if (!boosts) return null;
    const out: Partial<Record<BoostID, number>> = {};
    for (const [stat, change] of Object.entries(boosts) as [BoostID, number][]) out[stat] = change * perStage;
    return Object.freeze(out);
}

/** The dex fallback: mainline stages doubled, how every stat move played before doc 83 §4.9. */
export function dexSteps(boosts: MoveBoosts | null): StageSteps | null {
    return toSteps(boosts, BALANCE.pmdStagesPerMainlineStage);
}

/**
 * Doc 83 §4.9, a stat move EoS never had: one step per mainline stage
 * (`nonEosStages.stepsPerMainlineStage`, EoS's own rate), and no stat moved
 * further than EoS moves one. A move that raises ONE stat raises it at most
 * `singleStatCap` (EoS's Swords Dance, Nasty Plot and Iron Defense are +2);
 * a move that raises SEVERAL raises each at most `multiStatCap` (EoS's Bulk
 * Up, Calm Mind, Dragon Dance and Ancient Power are +1 each). Drops on a
 * target are held the same way, counted apart from the raises (EoS's Tickle
 * is −1 each, Feather Dance −2). A drop on the user itself is the move's
 * price (Shell Smash's defenses, Make It Rain's Sp. Atk) and is converted
 * but never capped. So Quiver Dance is +1 each and Shelter +2.
 *
 * `perStatCap` holds each raise to the single-stat cap however many stats
 * the move raises: a move in `BALANCE.nonEosStages.perStatCapMoves`. That is
 * Shell Smash, +2 Attack, +2 Sp. Atk and one speed level for −1 Defense
 * and Sp. Def.
 */
export function nonEosStageSteps(boosts: MoveBoosts | null, onUser: boolean, perStatCap = false): StageSteps | null {
    const steps = toSteps(boosts, BALANCE.nonEosStages.stepsPerMainlineStage);
    if (!steps) return null;
    const entries = Object.entries(steps) as [BoostID, number][];
    const raised = entries.filter(([, change]) => change > 0).length;
    const lowered = entries.filter(([, change]) => change < 0).length;
    const cap = (count: number): number =>
        count > 1 && !perStatCap ? BALANCE.nonEosStages.multiStatCap : BALANCE.nonEosStages.singleStatCap;
    const out: Partial<Record<BoostID, number>> = {};
    for (const [stat, change] of entries) {
        if (change > 0) out[stat] = Math.min(change, cap(raised));
        else if (change < 0 && !onUser) out[stat] = Math.max(change, -cap(lowered));
        else out[stat] = change;
    }
    return Object.freeze(out);
}

/** The rule layer: §4.9's steps for a move EoS never had, nothing for an EoS move. */
function ruleSteps(input: MoveRuleInput, boosts: MoveBoosts | null, onUser: boolean): StageSteps | null | undefined {
    if (input.isEos || !boosts) return undefined;
    return nonEosStageSteps(boosts, onUser, BALANCE.nonEosStages.perStatCapMoves.includes(input.id));
}

/** An EoS row's field, `undefined` when the row has nothing to say about it. */
function eosField(input: MoveRuleInput, field: 'boosts' | 'selfBoosts'): StageSteps | undefined {
    const value = byId(EOS_STAT_STAGES, input.id)?.[field];
    return value === undefined ? undefined : Object.freeze({ ...value });
}

/**
 * A status move's stages on its target, in steps: override, EoS, §4.9's
 * rule, then the dex doubled. A self-targeted move's drops are its cost.
 */
export function resolveBoosts(input: MoveRuleInput): Resolved<StageSteps | null> {
    const dex = dexBoosts(input);
    return resolveLayers({
        override: input.mechanics?.boosts,
        eos: eosField(input, 'boosts'),
        rule: ruleSteps(input, dex, input.dex?.target === 'self'),
        dex: dexSteps(dex),
    });
}

/** The move's own `self.boosts`, in steps: override, EoS, §4.9's rule, then the dex doubled. */
export function resolveSelfBoosts(input: MoveRuleInput): Resolved<StageSteps | null> {
    const dex = copyBoosts(input.dex?.self?.boosts);
    return resolveLayers({
        override: input.mechanics?.selfBoosts,
        eos: eosField(input, 'selfBoosts'),
        rule: ruleSteps(input, dex, true),
        dex: dexSteps(dex),
    });
}

/** One dex secondary's stage changes, in steps, with the layer they came from. */
export interface StageEffect {
    /** Steps laid on the target, or `null`. */
    readonly boosts: StageSteps | null;
    /** Steps laid on the user, or `null`. */
    readonly selfBoosts: StageSteps | null;
    /** Where the steps came from. */
    readonly source: MechanicSource;
}

/**
 * The stages one dex secondary moves, in steps: EoS's row when the move has
 * one (its stat, count and target replace the dex's), §4.9's rule for a move
 * EoS never had, else the dex doubled.
 */
export function resolveStageEffect(
    input: MoveRuleInput,
    boosts: MoveBoosts | null,
    selfBoosts: MoveBoosts | null,
): StageEffect {
    const eos = byId(EOS_STAT_STAGES, input.id)?.effect;
    if (eos) {
        return {
            boosts: eos.boosts ? Object.freeze({ ...eos.boosts }) : null,
            selfBoosts: eos.selfBoosts ? Object.freeze({ ...eos.selfBoosts }) : null,
            source: 'eos',
        };
    }
    if (!input.isEos) {
        return {
            boosts: nonEosStageSteps(boosts, false),
            selfBoosts: nonEosStageSteps(selfBoosts, true),
            source: 'rule',
        };
    }
    return { boosts: dexSteps(boosts), selfBoosts: dexSteps(selfBoosts), source: 'dex' };
}

/**
 * The dungeon's chance for a dex secondary that lays no status (a stage
 * change), 0 to 1, before Serene Grace: EoS's constant for an EoS row, else
 * the dex's. A stage change is never capped (doc 83 §3.10: a self-boost is
 * the user's own effect, and a drop costs its target no turn).
 */
export function stageEffectChance(input: MoveRuleInput, dexPercent: number): Resolved<number> {
    return resolveEffectChance(input, null, dexPercent, byId(EOS_STAT_STAGES, input.id)?.effect?.percent, undefined);
}

/** One `STAGE_RIDER_MOVES` row: a `StageRider`, with a knockout rise in mainline stages. */
export type StageRiderRow =
    | { readonly kind: 'reset-target' }
    | { readonly kind: 'steal-raised' }
    | { readonly kind: 'knockout-boost'; readonly stages: MoveBoosts };

/**
 * The damaging moves whose stage effect the dex keeps in a hook rather than
 * a `boosts` field (doc 83 §3.10), keyed by dex id. None is in Explorers of
 * Sky, so each is read off its later Mystery Dungeon row, or the main series
 * where no Mystery Dungeon game has it (Bulbapedia, the audit's
 * `MD_REFERENCE` rows):
 *
 * - Clear Smog (Gates to Infinity, Super Mystery Dungeon): damage, and the
 *   target's stat changes are reset.
 * - Spectral Thief (main series only): before the damage, the user takes
 *   every raised stage the target has, and the target's go to neutral.
 * - Fell Stinger (Super Mystery Dungeon): when it knocks its target out, the
 *   user's Attack rises two stages. §4.9 turns that into steps: one a
 *   stage, a lone stat at most 2, so +2 steps. The dex's gen-7 +3 comes out
 *   the same under that cap.
 */
export const STAGE_RIDER_MOVES: Readonly<Record<string, StageRiderRow>> = {
    clearsmog: { kind: 'reset-target' },
    spectralthief: { kind: 'steal-raised' },
    fellstinger: { kind: 'knockout-boost', stages: { atk: 2 } },
};

/** The move's stage rider: override, then this file's table (§4.9 for a knockout rise). The dex has no say. */
export function resolveStageRider(input: MoveRuleInput): Resolved<StageRider | null> {
    return resolveLayers<StageRider | null>({
        override: input.mechanics?.stageRider,
        rule: riderOf(byId(STAGE_RIDER_MOVES, input.id)),
        dex: null,
    });
}

function riderOf(row: StageRiderRow | undefined): StageRider | undefined {
    if (!row) return undefined;
    if (row.kind !== 'knockout-boost') return Object.freeze({ kind: row.kind });
    const selfBoosts = nonEosStageSteps(row.stages, true);
    return selfBoosts ? Object.freeze({ kind: row.kind, selfBoosts }) : undefined;
}

export const statStagesRule: MoveCategoryRule = {
    category: 'stat-stages',
    matches: (_input, fields) =>
        fields.boosts !== null ||
        fields.selfBoosts !== null ||
        fields.stageRider !== null ||
        fields.effects.some(effect => effect.boosts !== null || effect.selfBoosts !== null),
};
