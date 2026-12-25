import { isDevMode } from '@angular/core';
import type { TypeName } from '@pkmn/data';
import { hashString } from '@singularity/pmd-contracts';

import { BALANCE } from '../../config/balance.config';
import { randInt, weightedIndex } from '../util/rng';
import { EOS_EXPLOSIONS, explosionDamage } from './move-rules/explosion';
import { pmdGenerations } from './pmd-generations';
import { PMD_MOVE_OVERRIDES, PMD_VARIABLE_DAMAGE } from './pmd-move-overrides';
import type { PMDDamageContext, PMDMove } from './pmd-types';
import { doublesOnHiddenPlace } from './move-rules/hidden-place';

export type MoveDamageRule =
    | 'user-hp' | 'user-hp-falloff' | 'target-hp' | 'target-half-hp' | 'target-weight' | 'weight-ratio'
    | 'half-speed' | 'faster-user' | 'moves-first' | 'last-move-failed' | 'empty-hand' | 'poisoned-target' | 'lowered-user'
    | 'raised-user' | 'hits-taken' | 'user-type' | 'pp'
    | 'statused-user' | 'sleeping-target' | 'sleepers-only' | 'paralyzed-target' | 'empty-moves'
    | 'stockpile' | 'magnitude' | 'iq' | 'punishment'
    | 'fixed' | 'ohko' | 'present' | 'hidden-power' | 'natural-gift' | 'weather-ball'
    | 'resolver';

/** Call ONCE per use on the floor host, before iterating targets (doc 55).
 * Reuse the returned level for every target. Calculation and peer replay never roll.
 */
export function rollMagnitude(): number {
    return PMD_VARIABLE_DAMAGE.magnitude[weightedIndex(PMD_VARIABLE_DAMAGE.magnitude.map(row => row.weight))].level;
}

/**
 * Present's gift for one use: a power, or `0` for the heal (one seeded draw).
 * Same contract as `rollMagnitude`: the floor host rolls, every target reads it.
 */
export function rollPresent(): number {
    return PMD_VARIABLE_DAMAGE.present[weightedIndex(PMD_VARIABLE_DAMAGE.present.map(row => row.weight))].power;
}

/** Psywave's share of the user's level for one use, in 256ths (one seeded draw, EoS's 128 to 383). */
export function rollPsywave(): number {
    const [min, max] = PMD_VARIABLE_DAMAGE.psywaveRatio256;
    return min + randInt(max - min + 1);
}

/** A variable move's type and power for this use. */
export interface VariableMoveForm {
    type: TypeName;
    power: number;
}

/**
 * Hidden Power in a dungeon: a pure function of the dungeon id, so it costs
 * no draw and every peer on the floor computes the same move. The low bits
 * pick the type and the rest the power, so two dungeons sharing a type need
 * not share a power.
 */
export function hiddenPowerFor(dungeonId: string): VariableMoveForm {
    const { hiddenPowerTypes: types, hiddenPowerPower: [min, max] } = PMD_VARIABLE_DAMAGE;
    const hash = hashString(`hiddenpower:${dungeonId}`) >>> 0;
    return {
        type: types[hash % types.length] as TypeName,
        power: min + (Math.floor(hash / types.length) % (max - min + 1)),
    };
}

/**
 * Natural Gift for the item the user holds (its display NAME, the dex's key):
 * the gen-4 Berry table, which is the EoS era's. Anything that is not a Berry
 * with a gift, or no item at all, is the plain Normal hit.
 */
export function naturalGiftFor(itemName: string | null | undefined): VariableMoveForm {
    const gift = itemName ? pmdGenerations.get(4).items.get(itemName)?.naturalGift : undefined;
    if (gift) return { type: gift.type as TypeName, power: gift.basePower };
    const { type, power } = PMD_VARIABLE_DAMAGE.naturalGiftNoBerry;
    return { type, power };
}

/** Weather Ball's type and damage factor on a floor with `weather` (EoS: a weather it does not name is clear). */
export function weatherBallFor(weather: string | null | undefined): { type: TypeName; scalar: number } {
    const { weatherBall, weatherBallClear } = PMD_VARIABLE_DAMAGE;
    const row = weather && Object.hasOwn(weatherBall, weather)
        ? weatherBall[weather as keyof typeof weatherBall]
        : weatherBallClear;
    return { type: row.type, scalar: row.scalar };
}

/** Revelation Dance's type: the user's primary type, or the dex's when the caller names none. */
function userTypeFor(types: readonly TypeName[] | undefined): TypeName | undefined {
    return types?.[0];
}

/** The type a variable-type move takes this use, or undefined for every other move. */
export function variableMoveType(
    moveId: string,
    context: Pick<Partial<PMDDamageContext>, 'dungeonId' | 'naturalGiftItem' | 'weather' | 'attackerTypes'>,
): TypeName | undefined {
    switch (PMD_MOVE_OVERRIDES[moveId]?.damageRule) {
        case 'user-type':
            return userTypeFor(context.attackerTypes);
        case 'hidden-power':
            return hiddenPowerFor(context.dungeonId ?? '').type;
        case 'natural-gift':
            return naturalGiftFor(context.naturalGiftItem).type;
        case 'weather-ball':
            return weatherBallFor(context.weather).type;
        default:
            return undefined;
    }
}

/** What one fixed-damage move reads off the two real bodies. */
interface FixedDamageInput {
    level: number;
    attackerHp: number;
    defenderHp: number;
    psywaveRatio: number;
    /** The defender is on the player's team (an explosion's half-HP rule). */
    defenderOnTeam: boolean;
    defenderTypes: readonly TypeName[];
    /** The defender's bag item against explosions. */
    defenderExplosionGuard: PMDDamageContext['defenderExplosionGuard'];
}

/** An explosion's bite on the defender (`move-rules/self-ko.ts`). */
function blast(radius: 1 | 2): (input: FixedDamageInput) => number {
    const explosion = radius === 2 ? EOS_EXPLOSIONS.explosion : EOS_EXPLOSIONS.selfdestruct;
    return ({ defenderHp, defenderOnTeam, defenderTypes, defenderExplosionGuard }) =>
        explosionDamage(explosion, {
            hp: defenderHp,
            onTeam: defenderOnTeam,
            types: defenderTypes,
            guard: defenderExplosionGuard,
        });
}

/**
 * The fixed-damage family, by move id: EoS's flat numbers and level rules,
 * and the HP rules read off the real bodies. `0` is a failure the resolver
 * prints: Endeavor against a foe with no more HP than the user, and Super
 * Fang's family against a foe on 1 HP, which EoS's Super Fang cannot knock
 * out. The flat and level entries are at least 1.
 */
const FIXED_DAMAGE: Readonly<Record<string, (input: FixedDamageInput) => number>> = {
    sonicboom: () => PMD_VARIABLE_DAMAGE.sonicBoomDamage,
    dragonrage: () => PMD_VARIABLE_DAMAGE.dragonRageDamage,
    seismictoss: ({ level }) => level,
    nightshade: ({ level }) => level,
    psywave: ({ level, psywaveRatio }) => Math.min(PMD_VARIABLE_DAMAGE.psywaveMaxDamage,
        Math.max(1, Math.floor((level * psywaveRatio) / 256))),
    superfang: ({ defenderHp }) => halveHp(defenderHp),
    naturesmadness: ({ defenderHp }) => halveHp(defenderHp),
    ruination: ({ defenderHp }) => halveHp(defenderHp),
    guardianofalola: ({ defenderHp }) => Math.floor(defenderHp * PMD_VARIABLE_DAMAGE.guardianOfAlolaFraction),
    endeavor: ({ attackerHp, defenderHp }) => Math.max(0, defenderHp - attackerHp),
    finalgambit: ({ attackerHp }) => attackerHp,
    // EoS's explosions, and Misty Explosion as wide as Self-Destruct (doc
    // 83 §3.16): `getMoveMechanics(id).explosion` names the same radius,
    // which `self-ko-moves.spec.ts` holds equal.
    explosion: blast(2),
    selfdestruct: blast(1),
    mistyexplosion: blast(1),
};

/** The explosions: the flat bite reads no type matchup at all (EoS's `CalcDamageFixedNoCategory`). */
const FIXED_NO_MATCHUP: ReadonlySet<string> = new Set(['explosion', 'selfdestruct', 'mistyexplosion']);

/** Rounded down, so 1 HP halves to 0: the failure, never a knockout. */
function halveHp(hp: number): number {
    return Math.floor(hp * PMD_VARIABLE_DAMAGE.halveHpFraction);
}

/** Fixed damage that still takes type matchup and STAB, as Magnitude's does (EoS). */
const FIXED_TYPE_MODIFIED: ReadonlySet<string> = new Set(['psywave']);

/** A damaging move reached the formula without its rule or its context. */
export class MovePowerError extends Error {
    override readonly name = 'MovePowerError';
}

export function movePowerError(move: string, detail: string): never {
    const message = `[Combat] ${move}: ${detail}`;
    if (isDevMode()) console.error(message);
    throw new MovePowerError(message);
}

/** The override's damage rule for a move id, if it has one. */
export function moveDamageRule(moveId: string): MoveDamageRule | undefined {
    return PMD_MOVE_OVERRIDES[moveId]?.damageRule;
}

/** Zero is a sentinel for an explicit special rule, never ordinary power. */
export function assertMovePower(move: Pick<PMDMove, 'id' | 'category' | 'basePower'>): void {
    if (move.category === 'Status') return;
    if (!Number.isFinite(move.basePower) || move.basePower < 0 ||
        (move.basePower === 0 && !PMD_MOVE_OVERRIDES[move.id]?.damageRule)) {
        movePowerError(move.id, 'damaging move has no positive power or damage rule');
    }
}

export interface ResolvedMovePower {
    /** Undefined only for a fixed-damage rule. */
    power?: number;
    scalar: number;
    attackStageBonus?: number;
    ignoreDefenseBoosts?: boolean;
    fixedDamage?: number;
    /** Magnitude's and Psywave's fixed damage alone are modified by STAB and type matchup (EoS). */
    fixedTypeModifiers?: boolean;
    /**
     * The one-hit-KO family: the number is the effect, so no type multiplier
     * touches it, but it fails outright on a main-series immune matchup
     * (Fissure into a Flying-type, Horn Drill into a Ghost), as Explorers of
     * Sky's `DoMoveOhko` does (doc 01, decompiled 2026-12-13). A damaging
     * move is only halved there (no type grants an immunity, owner
     * 2026-12-10); a move whose whole effect is "knock out" has nothing to
     * halve.
     */
    fixedImmunityOnly?: boolean;
    /**
     * The fixed-damage family (Seismic Toss, Night Shade, Sonic Boom, Dragon
     * Rage, Super Fang, Endeavor …): the number is dealt as it is, 0 included,
     * and no type is read at all, an immunity neither. Explorers of Sky's
     * Seismic Toss hits a Ghost in full (owner 2026-12-06, #5647).
     */
    fixedIgnoresType?: boolean;
    /** The move's type this use, when the rule replaces the dex's. */
    type?: TypeName;
}

/** The HP-rule moves that read the defender's real current HP. */
const FIXED_NEEDS_DEFENDER_HP: ReadonlySet<string> = new Set([
    'superfang', 'naturesmadness', 'ruination', 'guardianofalola', 'endeavor', ...FIXED_NO_MATCHUP,
]);

function required(value: number | undefined, move: string, field: string): number {
    if (value === undefined || !Number.isFinite(value) || value < 0) {
        return movePowerError(move, `requires ${field} from the combat resolver`);
    }
    return value;
}

function tier(value: number, rows: readonly (readonly [number, number])[]): number {
    return rows.find(([ceiling]) => value <= ceiling)![1];
}

/** The stages Lash Out reads: every one but travel speed, which is a level of its own. */
const LOWERED_USER_STAGES = ['atk', 'def', 'spAtk', 'spDef', 'accuracy', 'evasion'] as const;

/**
 * Stored Power's and Power Trip's raised steps: each of the user's stages
 * above neutral (`LOWERED_USER_STAGES`, so travel speed is left out), at most
 * the main series' +6 a stat, so the move's power stops where the main
 * series' stops for those stats.
 */
export function raisedUserSteps(stages: Partial<PMDDamageContext['attackerStatStages']> | undefined): number {
    const { neutralStatStage, raisedUserMaxStepsPerStat } = PMD_VARIABLE_DAMAGE;
    if (!stages) return 0;
    return LOWERED_USER_STAGES.reduce((sum, stat) =>
        sum + Math.min(raisedUserMaxStepsPerStat, Math.max(0, (stages[stat] ?? neutralStatStage) - neutralStatStage)), 0);
}

/**
 * Rage Fist's power: `base` plus `hitsTakenPowerPerHit` for each hit the user
 * has taken on this floor, counting at most `hitsTakenMaxHits` of them (the
 * main series' 50 + 50 a hit, 350 at most). A count that is not a whole
 * number at or above 0 reads as no hits.
 */
export function hitsTakenPower(base: number, hitsTaken: number | undefined): number {
    const { hitsTakenPowerPerHit, hitsTakenMaxHits } = PMD_VARIABLE_DAMAGE;
    const hits = Number.isFinite(hitsTaken) ? Math.max(0, Math.floor(hitsTaken!)) : 0;
    return base + hitsTakenPowerPerHit * Math.min(hitsTakenMaxHits, hits);
}

/** Pure target calculation. State-changing effects belong to the turn resolver. */
export function resolveMovePower(
    move: PMDMove,
    context: Partial<PMDDamageContext>,
    targetWeightKg: number,
    /** The user's weight, read by the weight-ratio rule (Heavy Slam, Heat Crash) alone. */
    userWeightKg?: number,
): ResolvedMovePower {
    assertMovePower(move);
    const rule = PMD_MOVE_OVERRIDES[move.id]?.damageRule;
    const config = PMD_VARIABLE_DAMAGE;
    // A target Dig, Fly or Dive hid, struck by a move that names the place
    // (doc 83 §3.8): ×2 on the formula's scalar, and on Magnitude's number.
    const hidden = doublesOnHiddenPlace(move.name, context.defenderHiddenIn) ? config.hiddenBodyScalar : 1;
    let scalar = 1;
    switch (rule) {
        case 'resolver':
            return movePowerError(move.name, 'requires a turn-system effect; cannot use the power formula');
        case 'punishment': {
            // EoS adds positive target stages to the user's Attack stage,
            // including accuracy/evasion but excluding travel speed.
            // https://gamefaqs.gamespot.com/ds/938931-pokemon-mystery-dungeon-explorers-of-time/faqs/75112/damage-mechanics-guide
            const stats = ['atk', 'def', 'spAtk', 'spDef', 'accuracy', 'evasion'] as const;
            const boost = stats.reduce((sum, stat) => sum + Math.max(0,
                (context.defenderStatStages?.[stat] ?? config.neutralStatStage) - config.neutralStatStage), 0);
            return { power: move.basePower, scalar,
                attackStageBonus: Math.min(config.punishmentMaxBoost, boost), ignoreDefenseBoosts: true };
        }
        case 'fixed': {
            const formula = FIXED_DAMAGE[move.id];
            if (!formula) return movePowerError(move.name, 'has the fixed rule but no FIXED_DAMAGE entry');
            return {
                fixedDamage: formula({
                    level: required(context.attackerLevel, move.name, 'attackerLevel'),
                    attackerHp: move.id === 'endeavor' || move.id === 'finalgambit'
                        ? required(context.attackerHp, move.name, 'attackerHp (the real body)')
                        : 0,
                    defenderHp: FIXED_NEEDS_DEFENDER_HP.has(move.id)
                        ? required(context.defenderHp, move.name, 'defenderHp (the real body)')
                        : 0,
                    psywaveRatio: move.id === 'psywave'
                        ? required(context.psywaveRatio, move.name, 'psywaveRatio (rolled once per use)')
                        : 0,
                    // Without the body's side, the defender is the user's foe.
                    defenderOnTeam: context.defenderOnTeam ?? !context.isTeamMember,
                    defenderTypes: context.defenderTypes ?? [],
                    defenderExplosionGuard: context.defenderExplosionGuard,
                }),
                ...(FIXED_NO_MATCHUP.has(move.id)
                    ? {}
                    : FIXED_TYPE_MODIFIED.has(move.id) ? { fixedTypeModifiers: true } : { fixedIgnoresType: true }),
                scalar,
            };
        }
        case 'ohko':
            return {
                fixedDamage: Math.max(1, required(context.defenderHp, move.name, 'defenderHp (the real body)')),
                fixedImmunityOnly: true,
                scalar,
            };
        case 'present': {
            const power = required(context.presentPower, move.name, 'presentPower (rolled once per use)');
            if (power <= 0) return movePowerError(move.name, 'the heal gift is the resolver\'s, not the formula\'s');
            return { power, scalar };
        }
        case 'hidden-power':
            return { ...hiddenPowerFor(context.dungeonId ?? ''), scalar };
        case 'natural-gift':
            return { ...naturalGiftFor(context.naturalGiftItem), scalar };
        case 'weather-ball':
            // The dex's power, the sky's type, and EoS's ×2 on the damage
            // (`DealDamageWithType`'s multiplier, not a power change).
            return { power: move.basePower, ...weatherBallFor(context.weather) };
        case 'magnitude': {
            const level = required(context.magnitudeLevel, move.name, 'magnitudeLevel (rolled once per use)');
            const row = config.magnitude.find(row => row.level === level);
            if (!row) return movePowerError(move.name, 'invalid magnitude level');
            return {
                fixedDamage: row.damage * hidden,
                fixedTypeModifiers: true,
                scalar,
            };
        }
        case 'iq': {
            const iq = required(context.attackerIq, move.name, 'attackerIq');
            const damage = tier(iq, move.id === 'return' ? config.returnDamage : config.frustrationDamage);
            return { fixedDamage: damage, scalar };
        }
        case 'user-hp':
            scalar = tier(context.attackerHpFraction ?? 1, config.userHpScalars);
            break;
        case 'user-hp-falloff':
            scalar = tier(context.attackerHpFraction ?? 1, config.userHpFalloffScalars);
            break;
        case 'target-hp':
            scalar = tier(context.defenderHpFraction ?? 1, config.targetHpScalars);
            break;
        case 'target-half-hp':
            scalar = (context.defenderHpFraction ?? 1) <= 0.5 ? config.targetHalfHpScalar : 1;
            break;
        case 'target-weight':
            scalar = config.weightScalars.find(([ceiling]) => targetWeightKg < ceiling)![1];
            break;
        case 'weight-ratio': {
            const user = required(userWeightKg, move.name, 'the user\'s weight');
            scalar = tier(user > 0 ? targetWeightKg / user : Infinity, config.weightRatioScalars);
            break;
        }
        case 'half-speed':
            scalar = context.attackerHalfSpeed ? config.halfSpeedScalar : 1;
            break;
        case 'faster-user':
            scalar = context.attackerFaster ? config.fasterUserScalar : 1;
            break;
        case 'moves-first':
            scalar = context.attackerFaster ? config.movesFirstScalar : 1;
            break;
        case 'raised-user':
            return {
                power: move.basePower + config.raisedUserPowerPerStep * raisedUserSteps(context.attackerStatStages),
                scalar: hidden,
            };
        case 'hits-taken':
            return { power: hitsTakenPower(move.basePower, context.attackerHitsTaken), scalar: hidden };
        case 'user-type': {
            const type = userTypeFor(context.attackerTypes);
            return { power: move.basePower, scalar: hidden, ...(type ? { type } : {}) };
        }
        case 'last-move-failed':
            scalar = context.attackerLastMoveFailed ? BALANCE.stompingTantrumFailedScalar : 1;
            break;
        case 'empty-hand':
            // A caller that names an item (`attackerItem`) holds one too.
            scalar = (context.attackerHoldsItem ?? !!context.attackerItem) ? 1 : config.emptyHandScalar;
            break;
        case 'poisoned-target':
            scalar = context.defenderPoisoned ? config.poisonedTargetScalar : 1;
            break;
        case 'lowered-user': {
            const stages = context.attackerStatStages;
            const lowered = !!stages && LOWERED_USER_STAGES.some(stat => stages[stat] < config.neutralStatStage);
            scalar = lowered ? config.loweredUserScalar : 1;
            break;
        }
        case 'statused-user':
            scalar = context.attackerFacadeStatus ? config.facadeScalar : 1;
            break;
        case 'sleeping-target':
            scalar = context.defenderAsleep ? config.wakeUpSlapScalar : 1;
            break;
        case 'paralyzed-target':
            scalar = context.defenderParalyzed ? config.smellingSaltsScalar : 1;
            break;
        case 'sleepers-only':
            // Dream Eater at its own power. The resolver turns it away from
            // a target that is awake (`needsSleepingTarget`), and the calc,
            // which never hears of a dungeon sleep, dealt 0 without a rule.
            break;
        case 'empty-moves': {
            // The resolver fails a use with none empty before it aims.
            const empty = Math.min(Math.max(1, context.attackerEmptyMoves ?? 1), config.lastResortScalars.length);
            scalar = config.lastResortScalars[empty - 1];
            break;
        }
        case 'pp':
            scalar = tier(required(context.movePpFraction, move.name, 'movePpFraction'), config.ppScalars);
            break;
        case 'stockpile': {
            const stocks = required(context.stockpileCount, move.name, 'stockpileCount');
            if (!Number.isInteger(stocks) || stocks < 1 || stocks > config.maxStockpile) {
                return movePowerError(move.name, 'Spit Up requires 1–3 stocks; resolve failure before damage');
            }
            return { power: move.basePower * stocks, scalar };
        }
    }
    if (move.category !== 'Status' && move.basePower <= 0) {
        return movePowerError(move.name, 'unresolved zero power');
    }
    // Hex: half again as much on a target with a bad status condition (Gates
    // to Infinity, Super Mystery Dungeon). The calc never sees a dungeon
    // status, so its own mainline doubling never fires and this is the one
    // application.
    if (move.id === 'hex' && context.defenderHasStatus) scalar *= config.hexStatusScalar;
    return { power: move.basePower, scalar: scalar * hidden };
}
