import { EventBus, AppEvents, type EventMap } from '../../../../shared/events';
import { areHostile, isCalmShopkeeper, isEnemy } from './entity-queries';
import { REGULAR_ATTACK_MOVE } from './regular-attack-move';
import {
    exclusiveCounter,
    exclusiveDamageDealtScalar,
    exclusiveDamageTakenScalar,
    exclusiveExplosionGuard,
    exclusiveItemOfKind,
    exclusiveXpOnDamage,
    type ExclusiveCounter,
} from '../exclusive/exclusive-mechanics';
import { answerStruckHolder } from '../exclusive/exclusive-on-hit';
import { answerWithTypeShift, takeTypeShift, type LiftTypeState } from '../exclusive/exclusive-type-shift';
import type { ExclusiveType } from '../../../../shared/config/exclusive-items/exclusive-effects';
import { DIR_ORDER, DIRECTION_OFFSETS, chebyshev, dirToDelta, manhattan } from '../../../../shared/lib/grid/grid-util';
import { isDevMode } from '@angular/core';
import {
    answersWithStrike,
    calculatePMDDamage,
    counterEffect,
    ENRAGED_RULE,
    explosionDamage,
    formeAfterMove,
    getMoveMechanics,
    hpCostAmount,
    isLittleEffect,
    leavesOneHp,
    liftedFromTarget,
    isStoringMove,
    getPMDMove,
    userMoveEffect,
    moveDamageRule,
    MovePowerError,
    PMD_VARIABLE_DAMAGE,
    rollMagnitude,
    rollPresent,
    rollHitCount,
    rollPsywave,
    recoilDamage,
    strikeDamageFactor,
    offenseStageMultiplier,
    moveBaseCritRate,
    pmdGenerations,
    REACTIVE_STATE_RULES,
    REACTIVE_STATES,
    GUARD_HOLDING_STATES,
    SCREEN_STATES,
    weatherSkipsCharge,
    type ReactiveState,
} from '../../../../shared/lib/pokemon-data';
import type {
    MoveExplosion,
    MoveGuard,
    MoveHpCost,
    MoveTrap,
    StageSteps,
    DamageFraction,
    PMDDamageResult,
    PMDMove,
} from '../../../../shared/lib/pokemon-data';
import { burnWeakens, landedDamage, type LandedDamage } from './landed-damage';
import {
    onPlayerTeam,
    strikeDamageContext,
    strikeHitChance,
    strikeIsSureHit,
    strikeMoveAccuracy,
    strikeMoveType,
    strikeUser,
    strikeSpeciesOf,
    type StrikeMoveType,
    type StrikeUse,
} from './strike-inputs';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { heldBonuses } from './held-item-gate';
import { xpTotal } from '../../../../shared/lib/xp-engine/xp-engine';
import type { AbilityField, ApplyStatusOptions, CombatEvent, DungeonEntity, EntityAction, EntityStatus, TurnEngineContext } from './entity-types';
import type { CombatResult } from './combat-result';
import { moveUseFailed, recordMoveOutcome } from './move-outcome';
import type { StatusType } from '../../../../shared/types/status';
import { logLine, type AddMessage, type LogEntityRef, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import {
    blocksIncomingCrits,
    critAssured,
    floatsOverGround,
    hasStatus,
    isCharged,
    isInvisibleToEnemies,
    losesTurnOutright,
    isEnduring,
    isHealBlocked,
    isHeldDown,
    guardAgainst,
    isPoisoned,
    isRooted,
    mapDexStatus,
    mistBlocksStatDrop,
    screenScalarFor,
    setDamageOf,
    isAffliction,
    statusNameLine,
    statusUnaffectedMessage,
    wideOpenScalarFor,
} from './status-engine';
import { sealOneMove } from './seal-move';
import { DEFEAT_SOURCE } from './defeat-report';
import {
    resolveDefenderOnHit,
    resolveAttackerOnHit,
    abilityTakesStruckItem,
    abilityConfusesPoisoned,
    abilityStatChangesOnTurnedMove,
    abilityAbsorbs,
    abilityBlocksCrit,
    abilityBlocksStatDrop,
    abilitySurvivesOHKO,
    abilityBlocksMoveFlag,
    abilityTurnsStatusMove,
    isAimedStatusMove,
    abilityTurnsQuickMove,
    abilityBlocksSecondaries,
    abilityCritBonus,
    abilityCritsPoisoned,
    abilityExtraPpCost,
    abilityBlocksIndirectDamage,
    abilityIgnoresRecoil,
    abilityMaxesOffenseOnCrit,
    abilityRollsPower,
    abilityPausesAfterMove,
    abilityResistsWarp,
    abilityHoldsAgainstMoves,
    abilityRaiseCopiers,
    abilityDropAnswers,
    abilityPinchWarp,
    abilityInnardsOut,
    abilityPassesGuard,
    abilityReversesDrain,
    abilitySecondaryChanceScalar,
    abilityDropsSecondaries,
    abilityStatChangeScalar,
    abilityWondersGuard,
    abilityAvoidsTeammate,
    abilityTeamAccuracyScalar,
    abilityTeamVeilAgainstStatDrop,
    abilityNamed,
    abilityMaxesHits,
    activeAbilities,
    hasActiveAbility,
    withAbilitiesSuppressed,
    abilityStanceForme,
    abilityShieldsHit,
    abilityGulpCatch,
    abilityStateForme,
    applyAbilityFormeAfter,
    abilityShieldIsBroken,
    type AbilityShield,
} from './ability-engine';
import type { AbilityChange } from './ability-engine';
import {
    iqHealMultiplier,
    iqBlocksCrit,
    iqCritBonus,
    iqHitAndRunner,
    HIT_AND_RUNNER_CHANCE,
    resolveIqCounter,
    iqIntimidator,
    INTIMIDATOR_CHANCE,
    applyPracticeSwingerOnMiss,
    iqBodyguard,
    BODYGUARD_HP_FRACTION,
    iqWaryFighter,
    iqNoCharger,
    NO_CHARGER_EXTRA_PP,
    iqDamageDealtScalar,
    iqSoftenedHit,
} from './iq-skills';
import { chance, gameplayRng, pick, randInt } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RangeResolver, liveMoveReach } from './range-resolver';
import type { StrikeReach } from './range-resolver';
import { allyHoldsForBond, bondedOnFloor } from './spare-bonded-foe';
import { allyHoldsForShopkeeper } from './spare-shopkeeper';
import { addTimedTravelSpeed } from './travel-speed';
import { floorConditionDamageScale, isAloft, isGrounded } from './floor-conditions';
import {
    ACUPRESSURE_MOVE,
    ACUPRESSURE_STAGES,
    ACUPRESSURE_STATS,
    AURORA_VEIL_MOVE,
    BEAT_UP_MOVE,
    BELLY_DRUM_MOVE,
    BLOW_AWAY_MOVES,
    CURSE_MOVE,
    DECOY_MOVE,
    DEFOG_CLEARS,
    DEFOG_MOVE,
    FLING_MOVE,
    FLOOR_CONDITION_MOVES,
    DEFENSIVE_STATUS_MOVES,
    GRUDGE_MOVE,
    HAZE_MOVE,
    HEALING_WISH_MOVE,
    isCallableMove,
    metronomeMoves,
    MOVE_BOOSTS,
    isSharedSelfMove,
    MOVE_CALLERS,
    MOVE_HEALS,
    weatherScaledBoosts,
    MOVE_INFLICTED_STATUSES,
    NAPPING_MOVE,
    NON_GHOST_CURSE_BOOSTS,
    PAIN_SPLIT_MOVE,
    PLUS_MINUS_MOVES,
    POISONED_ONLY_BOOSTS,
    POWER_TRICK_MOVE,
    PSYCH_UP_MOVE,
    PSYCH_UP_STAGES,
    PSYCHO_SHIFT_MOVE,
    PURIFY_MOVE,
    SHED_TAIL_MOVE,
    SOURCELESS_INFLICTED,
    SPITE_MOVE,
    STAGE_SWAP_MOVES,
    STRENGTH_SAP_MOVE,
    TEAM_CURE_MOVES,
    TELEPORT_MOVE,
    TOPSY_TURVY_MOVE,
    TRICK_ROOM_MOVE,
    TYPE_GATED_BOOSTS,
    VITAL_THROW_MOVE,
    WEATHER_SETTING_MOVES,
    strikesOnCast,
    type StageKey,
    type MoveHealRule,
} from './move-support';
import { who, whoAsItIs } from './log-ref';
import { smashFacedWall } from './wall-dig';
import { blastFloor, blastShieldLine, explosionStopped } from './explosion-blast';
import { noteStageRaises } from './stats-rose';
import { hasLiveType, liveTypes, typeStateChangesNothing } from './live-types';
import { castFails, smotheredBySky } from './cast-fails';
import { moveFailsOn, noteMoveUsed, targetSparedBy } from './move-conditions';


/**
 * How long after combat RESOLVES the hit becomes VISIBLE: projectiles take
 * real travel time from attacker to target (damage numbers/flashes/hit sfx
 * wait for the impact frame); everything else lands at the attacker's
 * hitFrame, which already elapsed.
 */
export function impactDelayMs(
    animationType: string | undefined,
    from?: { x: number; y: number },
    to?: { x: number; y: number },
): number {
    if (animationType !== 'projectile' || !from || !to) return 0;
    const tile = DungeonConfig.TILE.TILE_SIZE;
    const dx = (to.x - from.x) * tile;
    const dy = (to.y - from.y) * tile;
    const dist = Math.sqrt(dx * dx + dy * dy);
    return Math.min(BALANCE.maxImpactDelayMs, Math.round((dist / BALANCE.projectileSpeedPxPerSec) * 1000));
}

/** Impact delay straight off a resolved CombatResult. */
export function resultImpactDelayMs(result: {
    animationType?: string;
    attackerPosition?: { x: number; y: number };
    targetPosition?: { x: number; y: number };
}): number {
    return impactDelayMs(result.animationType, result.attackerPosition, result.targetPosition);
}

/** A type state coming off for a newer type (AI Brooch's, doc 98 §5): through the engine's door, and without its own line. */
function liftTypeState(context: TurnEngineContext): LiftTypeState {
    return (holder, state) => void context.cureStatusOnEntity?.(holder, state, true);
}

/**
 * Raise one combat event: on the EventBus, or — when the context captures
 * (a host resolving a teammate's strike, doc 55 §4.3) — into its hook
 * instead. The one way this file emits, so a capturing resolution can never
 * leak a number or a faint onto the host's screen through a missed site.
 */
function emitCombat<K extends CombatEvent['event']>(
    context: TurnEngineContext,
    event: K,
    payload: EventMap[K],
): void {
    if (context.captureCombatEvent) {
        context.captureCombatEvent({ event, payload } as CombatEvent);
        return;
    }
    // An area move's later target shows its number that much after the
    // first's (doc 07 §3.5); the event itself still goes now.
    // A strike late in a long partner phase flies faster too (`hitPace`).
    if (event === AppEvents.ENTITY_DAMAGED) {
        const stagger = context.hitStaggerMs?.() ?? 0;
        const pace = context.hitPace?.() ?? 1;
        if (stagger > 0 || pace !== 1) {
            const damaged = payload as EventMap[typeof AppEvents.ENTITY_DAMAGED];
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                ...damaged,
                visualDelayMs: (damaged.visualDelayMs ?? 0) / pace + stagger,
                ...(pace !== 1 ? { pace } : {}),
            });
            return;
        }
    }
    EventBus.emit(event, payload);
}

/**
 * Pop the rising arrows for a stage change this resolution applied, through
 * the context when it has a say in WHEN (an area move's later target shows
 * them as its hit lands, doc 07 §3.5), straight on the body otherwise.
 */
function showStageArrows(
    context: TurnEngineContext,
    target: DungeonEntity,
    applied: Record<string, number>,
): void {
    if (Object.keys(applied).length === 0) return;
    if (context.showStatStageChange) context.showStatStageChange(target, applied);
    else target.showStatStageChange?.(applied);
}

// The regular attack's stat block lives in a leaf file so the partner's
// move scorer can read it without importing the resolver.
export { REGULAR_ATTACK_MOVE } from './regular-attack-move';

/** A stat stage with nothing on it, on the PMD 0–20 scale. */
const NEUTRAL_STAGE = 10;

/** The top of the PMD 0–20 stage scale. */
const MAX_STAGE = 20;

/** `getRoomIndex` of a tile in no room (a corridor). */
const NO_ROOM = 0xff;

/** A wild body, whose own stage changes the floor host reports to its party (`reportEnemyBoosts`). */
function isFoeBody(body: DungeonEntity): boolean {
    return isEnemy(body) && !body.isRemotePeer;
}

/**
 * The VFX fields every CombatResult carries off its move, in one place —
 * they travel together (a key is useless to the renderer without its
 * fallback and its animation shape) and are spread at nine sites. A5 added
 * the three beam fields to the same bundle for the same reason. The effect is
 * the one of the type the strike has (`userMoveEffect`).
 */
function moveVfx(
    attacker: DungeonEntity,
    used: PMDMove | null | undefined,
    context: TurnEngineContext,
): Pick<
    CombatResult,
    | 'particleKey'
    | 'particleFallbackKey'
    | 'animationType'
    | 'beamKey'
    | 'beamFallbackKey'
    | 'beamShape'
    | 'vfxAnchor'
> {
    const move = used && userMoveEffect(used, strikeUser(attacker, used, context));
    return {
        particleKey: move?.particleKey,
        particleFallbackKey: move?.particleFallbackKey,
        animationType: move?.animationType,
        beamKey: move?.beamKey,
        beamFallbackKey: move?.beamFallbackKey,
        beamShape: move?.beamShape,
        vfxAnchor: move?.vfxAnchor,
    };
}

export type { CombatResult } from './combat-result';

/**
 * The log lines combat repeats dozens of times, in one place each (doc 30
 * §1.7). Every one of them is a `dungeon.log.*` key and its params — the
 * sentence itself lives in the language packs, not here.
 */
const usedMove = (attacker: DungeonEntity, move: string): LogLine =>
    logLine('dungeon.log.combat.used-move', {
        level: attacker.stats.level,
        name: who(attacker),
        move,
    });

const usedMoveOn = (attacker: DungeonEntity, move: string, target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.used-move-on', {
        level: attacker.stats.level,
        name: who(attacker),
        move,
        targetLevel: target.stats.level,
        target: who(target),
    });

/** Why a move failed in the sky Primordial Sea or Desolate Land holds (`smotheredBySky`), by that sky. */
const SMOTHERED_LOG = {
    rain: 'dungeon.log.combat.smothered-rain',
    sunny: 'dungeon.log.combat.smothered-sun',
} as const;

const wallSmashed = (attacker: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.wall-smashed', { name: who(attacker) });

const fainted = (entity: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.fainted', { name: who(entity) });

const tookDamage = (target: DungeonEntity, damage: number): LogLine =>
    logLine('dungeon.log.combat.took-damage', {
        name: who(target),
        damage,
        hp: Math.max(0, target.stats.hp),
        maxHp: target.stats.maxHp,
    });

const softenedLine = (target: DungeonEntity): LogLine => logLine('dungeon.log.iq.big-hit-softener', { name: who(target) });

const recovered = (target: DungeonEntity, amount: number): LogLine =>
    logLine('dungeon.log.combat.recovered', { name: who(target), amount });

const superEffective = (target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.super-effective', { target: who(target) });

const notVeryEffective = (target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.not-very-effective', { target: who(target) });

/** Half damage or less (`isLittleEffect`): a Normal move into a Ghost says this, as in Explorers of Sky. */
const littleEffect = (target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.little-effect', { target: who(target) });

/** The line a landed hit's type factor earns, or null for a neutral or an immunity's 0 (an ability's: no type is immune to another). */
function effectivenessLine(effectiveness: number, target: DungeonEntity): LogLine | null {
    if (effectiveness > 1) return superEffective(target);
    if (isLittleEffect(effectiveness)) return littleEffect(target);
    if (effectiveness > 0 && effectiveness < 1) return notVeryEffective(target);
    return null;
}

const noEffect = (target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.no-effect', { target: who(target) });

/**
 * A stat's display name — the ONE table, now next to nothing else
 * (`stat-label.ts`) so a caller that only wants the word "Attack" does not
 * have to import the damage resolver to get it. Re-exported here because
 * everything that named a stat used to import it from this file.
 */
export { statLabel };

/** Stores a stock for Spit Up (`EntityStats.stockpile`). */
const STOCKPILE_MOVE = 'Stockpile';

/** The dex's boost ids onto this engine's 0–20 stage keys. */
const STAGE_KEYS: Record<string, keyof DungeonEntity['stats']['statStages']> = {
    atk: 'atk',
    def: 'def',
    spa: 'spAtk',
    spd: 'spDef',
    accuracy: 'accuracy',
    evasion: 'evasion',
};

/** Sum `more` into `into`, key by key (two stage changes on one body). */
/** A stage key (`statStages`'s) back to the boost key the stage path takes. */
const STAT_OF_STAGE_KEY: Readonly<Record<string, string>> = {
    atk: 'atk',
    def: 'def',
    spAtk: 'spa',
    spDef: 'spd',
    speed: 'spe',
    accuracy: 'accuracy',
    evasion: 'evasion',
};

function addDeltas(into: Record<string, number>, more: Record<string, number>): void {
    for (const [key, delta] of Object.entries(more)) into[key] = (into[key] ?? 0) + delta;
}

/** An `AddMessage` that collects into `lines` rather than printing. */
function collectInto(lines: LogLine[]): AddMessage {
    return (key, params) => lines.push(typeof key === 'string' ? logLine(key, params) : key);
}

/**
 * Record a landed hit in the target's damage memory (`lastDamageTaken`):
 * the per-category payback Comeuppance reads, and — while the target is
 * biding — Bide's store. It also counts the hit (`hitsTaken`, Rage Fist's
 * power), flat hits included. The one writer, so a host-resolved hit and a
 * replicated one remember the same thing.
 */
function noteDamageTaken(
    target: DungeonEntity,
    category: string | undefined,
    damage: number,
): void {
    if (damage <= 0) return;
    target.stats.hitsTaken = (target.stats.hitsTaken ?? 0) + 1;
    const memory = { ...target.stats.lastDamageTaken };
    if (category === 'Physical') memory.physical = damage;
    if (category === 'Special') memory.special = damage;
    if (isStoringMove(target.stats.charging?.moveName)) memory.bide = (memory.bide ?? 0) + damage;
    target.stats.lastDamageTaken = memory;
}

/** The line each reactive state prints when it answers a hit (`reflectDamage`). */
const ANSWERED_KEYS: Readonly<Record<Exclude<ReactiveState, 'vitalThrow'>, string>> = {
    counter: 'dungeon.log.status.counter.reflected',
    mirrorCoat: 'dungeon.log.status.mirrorCoat.reflected',
    metalBurst: 'dungeon.log.status.metalBurst.reflected',
    shellTrap: 'dungeon.log.status.shellTrap.sprung',
};

/**
 * The production fallback when the damage calc fails (a bug, which throws in
 * dev). `BALANCE.unresolvedMoveDamage` is the range.
 */
/**
 * Set Damage's hit (Future Sight, Doom Desire, EoS): the same number on all
 * sixteen rolls, typeless, no STAB and no critical, as the fixed-damage
 * family's results are.
 */
function setDamageResult(damage: number): PMDDamageResult {
    return {
        damage: [damage, damage],
        damageRolls: Array.from({ length: 16 }, () => damage),
        typeEffectiveness: 1,
        isCritical: false,
        isSTAB: false,
        description: `set damage ${damage}`,
    };
}

function placeholderDamage(attacker: DungeonEntity, moveName: string): PMDDamageResult {
    const [min, max] = BALANCE.unresolvedMoveDamage;
    return {
        damage: [min, max],
        damageRolls: Array.from({ length: 16 }, (_, i) => min + Math.floor((i * (max - min)) / 15)),
        typeEffectiveness: 1.0,
        isCritical: false,
        isSTAB: false,
        description: `${attacker.speciesName} used ${moveName}`,
    };
}

/**
 * Resolves attack actions into damage results.
 * Uses RangeResolver for targeting, supports multi-target moves.
 * Pure logic — no Phaser dependency.
 */
export class CombatResolver {
    /** Resolve all strikes synchronously (headless combat/replay callers). */
    static resolve(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
    ): CombatResult[] {
        const results: CombatResult[] = [];
        for (const strike of this.strikes(attacker, action, context)) results.push(...strike());
        return results;
    }

    /**
     * Yield one lazy resolution per strike. The engine invokes each at its
     * animation's hit frame, then finishes feedback/faint cleanup before
     * requesting the next. Never pre-roll hits after a KO.
     *
     * Sky rechecks accuracy and crits per hit and continues after misses.
     * The count and any rising damage are the move's `hits` (doc 83 §3.1:
     * Sky's counts, the [2, 5] odds of doc 16, the hit cap of §4.4).
     */
    static *strikes(
        attacker: DungeonEntity,
        decided: EntityAction,
        context: TurnEngineContext,
    ): Generator<() => CombatResult[]> {
        // Charged (#6486, part 21): an Electric-type move spends the charge
        // as it is cast, and every strike of this use carries its factor.
        const charge = this.spendCharge(attacker, decided, context);
        const action = charge === 1 ? decided : { ...decided, damageScale: (decided.damageScale ?? 1) * charge };
        // Each use ends by recording whether it failed (`move-outcome.ts`),
        // which Stomping Tantrum reads on the user's NEXT use. It is written
        // after the strike resolves, so a single-strike move (Stomping
        // Tantrum, or the move a Metronome calls) reads the one before.
        // Stance Change (#6486, part 18): the forme is taken before the
        // first strike is worked out, so its stats are the ones that hit.
        this.switchStance(attacker, action, context);
        const single = (reach?: StrikeReach) => () => {
            const results = this.resolveStrike(attacker, action, context, reach);
            recordMoveOutcome(attacker, action, moveUseFailed(results));
            return results;
        };
        const hits = action.moveName ? getMoveMechanics(action.moveName).hits : null;
        if (!hits) {
            yield single();
            return;
        }
        // Lock the original targets: a KO must not retarget the next body
        // down a projectile's line. Bodyguard can still intercept each hit.
        const reach = RangeResolver.findStrikeReach(attacker, action.moveName!, context, action.confused);
        const { targets } = reach;
        if (targets.length === 0) {
            yield single(reach);
            return;
        }
        // Skill Link: the most strikes the move can make, with no draw.
        const count = hits && abilityMaxesHits(attacker) ? hits.max : rollHitCount(hits);
        let landed = 0;
        // A multi-hit use failed only if no strike of it worked. Recorded
        // after each strike, because the engine stops asking at a knockout.
        let worked = false;
        // A body Emergency Exit or a bag item (doc 88 §8 EX-6c) warped away
        // during this use (`pinchWarp`, `itemWarp`) is not struck again
        // across the floor. One it could not move is.
        const itemWarps = (target: DungeonEntity) => exclusiveItemOfKind(target.stats, 'lowHpWarp') !== undefined;
        const stood = new Map(
            targets
                .filter(target => !target.stats.pinchWarped || itemWarps(target))
                .map(target => [target, { ...target.position }]),
        );
        const stillThere = (target: DungeonEntity) => {
            const at = stood.get(target);
            return (
                !at ||
                !(target.stats.pinchWarped || itemWarps(target)) ||
                (at.x === target.position.x && at.y === target.position.y)
            );
        };
        // A user thrown off its tile by a Vital Throw strikes no more.
        const from = { ...attacker.position };
        const thrown = () => attacker.position.x !== from.x || attacker.position.y !== from.y;
        // Rollout and Ice Ball (`untilMiss`) end at a strike that deals nothing.
        let ended = false;
        for (let strike = 0; strike < count && !ended; strike++) {
            const living = targets.filter(target => target.stats.hp > 0 && stillThere(target));
            if (attacker.stats.hp <= 0 || living.length === 0 || thrown()) break;
            // A rising move's nth strike deals n times its damage (Triple
            // Kick in EoS, Triple Axel by doc 83 §4.4), and Rollout's its own
            // factor (`strikeDamageFactor`), on the same factor
            // Me First's boost rides: no draw, so the stream keeps its shape.
            const factor = strikeDamageFactor(hits, strike);
            const strikeAction = factor === 1 ? action : { ...action, damageScale: (action.damageScale ?? 1) * factor };
            yield () => {
                const results = this.resolveStrike(attacker, strikeAction, context, { targets: living });
                const hurt = results.filter(result => result.hit && result.damage > 0).length;
                landed += hurt;
                ended = hits.untilMiss === true && hurt === 0;
                worked ||= !moveUseFailed(results);
                recordMoveOutcome(attacker, action, !worked);
                return results;
            };
        }
        if (landed > 0) context.addMessage('dungeon.log.combat.multihit', { count: landed });
        this.applyUseSelfBoosts(attacker, action.moveName!, landed > 0, context);
        this.applyUseSelfStatus(attacker, action.moveName!, landed > 0, context);
        this.applyUseSelfConfusion(attacker, action.moveName!, landed > 0, context);
    }

    /**
     * Charged (Wind Power, Electromorphosis): when `attacker` is Charged and
     * `action` casts a damaging move whose type this use is Electric
     * (`strikeMoveType`), take the charge off and return the factor its
     * damage rides (`chargedPowerScalar`, on Me First's `damageScale`);
     * otherwise 1. A two-turn move's charging turn casts nothing yet, so it
     * keeps the charge for its release. The regular attack is typeless. On
     * the floor host the charge comes off a party member's mirror, and
     * `self.cured` tells its owner. No draws.
     */
    private static spendCharge(attacker: DungeonEntity, action: EntityAction, context: TurnEngineContext): number {
        const moveName = action.moveName;
        if (!moveName || action.type !== 'attack' || !isCharged(attacker)) return 1;
        let move: PMDMove;
        try {
            move = getPMDMove(moveName);
        } catch {
            return 1;
        }
        if (move.category === 'Status') return 1;
        const chargingTurn =
            getMoveMechanics(moveName).charge &&
            !action.chargedRelease &&
            !weatherSkipsCharge(moveName, context.getWeather?.()) &&
            !iqNoCharger(attacker);
        if (chargingTurn || strikeMoveType(attacker, move, context).effectType !== 'Electric') return 1;
        if (!context.cureStatusOnEntity?.(attacker, 'charged')) {
            attacker.statuses = (attacker.statuses ?? []).filter(status => status.type !== 'charged');
        }
        return BALANCE.abilities.chargedPowerScalar;
    }

    /** Resolve one strike, with normal moves retaining one result per target. */
    private static resolveStrike(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
        /** What a multi-hit use locked in before its first strike. */
        locked?: StrikeReach,
    ): CombatResult[] {
        // No moveName = the REGULAR attack (spacebar/A): always plain
        // Tackle, the PMD standard-attack analog. It used to fall back to
        // moves[0] — a Shinx whose first move was Spark got free STAB Spark
        // damage on every basic attack (no PP), out-damaging its own cast
        // moves and reading as "Tackle the move is weaker than spacebar".
        // It borrows Tackle's power/accuracy/range but is TYPELESS (PMD's
        // regular attack has no type at all): no STAB, no weakness, no
        // resistance, and — unlike Tackle the move — no halving on a Ghost.
        const isRegularAttack = !action.moveName;
        const moveName = action.moveName ?? REGULAR_ATTACK_MOVE;

        // Terrified (doc 30 §1.1, G4d): the regular attack's half of the gate.
        // Every MOVE is refused by `canEntityUseMove` — the one gate Taunt,
        // Torment and Disable already fold into — but the swing carries no
        // move name and never reaches it, so it is refused here, the one
        // place the regular attack exists. The turn is still spent: this is
        // fright, not a free retry.
        if (isRegularAttack && hasStatus(attacker, 'terrified')) {
            const scared = logLine('dungeon.log.status.terrified.blocked', {
                name: who(attacker),
            });
            context.addMessage(scared);
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [scared],
                    targetDefeated: false,
                    attackerPosition: { ...attacker.position },
                },
            ];
        }

        // Encore's memory (doc 30 §1.1, G4b). Recorded at the TOP of resolve
        // so every cast counts — a miss, a Protect, a move that hit nothing.
        // Encore repeats what you last reached for, not what last worked.
        // The regular attack is deliberately not a move and never recorded:
        // an Encore that locked a Pokémon into spacebar would be a silence,
        // not a lock.
        // EoS's guard chain asks what the user cast BEFORE this (doc 83
        // §3.14), so it is read before this cast overwrites it.
        const previousMove = attacker.stats.lastMoveUsed;
        if (!isRegularAttack) attacker.stats.lastMoveUsed = moveName;
        // Last Resort's record of what the body has cast on this floor.
        if (!isRegularAttack && !action.calledMove) noteMoveUsed(attacker, moveName);
        // Core Enforcer's "already moved this turn" (doc 83 §3.11): this body
        // has used a move or the regular attack in this round, whatever came
        // of it. The turn engine keeps the record until the world phase.
        context.noteActed?.(attacker);

        // Look up move data for logging & messages
        let moveData: PMDMove | null = null;
        try {
            moveData = getPMDMove(moveName);
        } catch {
            /* fallback */
        }

        const rangeStr = moveData ? liveMoveReach(moveName, moveData, attacker, context).range : 'front-1';

        // Two-turn charge moves (Solar Beam, Fly, Dig, Focus Punch…, doc 83
        // §3.8): the first use only charges — the turn engine auto-fires the
        // stored move next turn with chargedRelease set. Attacker-local
        // state: in MP the release turn replicates like any attack, the
        // charge turn replicates as a no-damage action, and the charge
        // itself rides the combat sheet (`charging`), which is how the floor
        // host knows a teammate is out of view (`hiddenFromMove`) while it
        // resolves every strike against that teammate (doc 55).
        const mechanics = getMoveMechanics(moveName);
        if (mechanics.charge && !action.chargedRelease) {
            // The weather that fires it at once: Solar Beam (and Solar
            // Blade) in sunshine, Electro Shot in rain (`weatherSkipsCharge`).
            const weatherSkip = weatherSkipsCharge(moveName, context.getWeather?.());
            // No-Charger IQ (doc 16): the charge turn is skipped outright and
            // the saved turn is paid for in PP. The move then falls through
            // and resolves NOW, exactly as the sunny Solar Beam does — which
            // is what "take 1 turn, using 2 PP" means.
            const noCharger = iqNoCharger(attacker);
            if (noCharger) {
                context.spendExtraPp?.(attacker, moveName, NO_CHARGER_EXTRA_PP);
            }
            if (!weatherSkip && !noCharger) {
                attacker.stats.charging = {
                    moveName,
                    direction: action.direction ?? attacker.direction,
                };
                const chargeMsg = logLine('dungeon.log.combat.charging', {
                    name: who(attacker),
                });
                context.addMessage(chargeMsg);
                return [
                    {
                        hit: false,
                        damage: 0,
                        messages: [chargeMsg],
                        targetDefeated: false,
                        attackerPosition: { ...attacker.position },
                    },
                ];
            }
        }

        // The EoS effects that are not a hit on the tiles in range, branched
        // before range resolution for that reason. The Bide wait (Bide,
        // Revenge, Avalanche) and Comeuppance's payback are the counter
        // rule's (`move-rules/counter.ts`); Beat Up and Fling are named in
        // move-support.ts. The reactive states (Counter, Payback, Mirror
        // Coat, Metal Burst) are STATES the user puts on itself, so they
        // ride the defensive-state branch below.
        const counter = counterEffect(moveName);
        if (counter?.kind === 'payback') {
            return [this.resolveComeuppance(attacker, action, moveName, counter.scalar, moveData, context)];
        }
        if (counter?.kind === 'store') {
            return [this.resolveBide(attacker, action, moveName, counter.releaseMultiplier, moveData, context)];
        }
        if (moveName === BEAT_UP_MOVE) {
            return [this.resolveBeatUp(attacker, moveData, context)];
        }
        if (moveName === FLING_MOVE) {
            return this.resolveFling(attacker, action, moveData, context);
        }

        // Dungeon moves 2/2's by-name moves that are not a hit on the tiles
        // in range (move-support.ts): a move that calls another, Haze (the
        // room AND its user), Trick Room (the whole floor but its user), and
        // Roar / Whirlwind (the one in front, blown down the line). A
        // damaging member of the blow-away set (Circle Throw, Dragon Tail)
        // is a hit on the tiles in range like any other, and blows its
        // target after it lands (the per-target loop below).
        if (MOVE_CALLERS[moveName]) {
            return this.resolveCalledMove(attacker, action, moveName, moveData, context);
        }
        if (moveName === HAZE_MOVE) {
            return this.resolveHaze(attacker, action, moveData, context);
        }
        if (moveName === TRICK_ROOM_MOVE) {
            return this.resolveTrickRoom(attacker, moveData, context);
        }
        const blowsAway = BLOW_AWAY_MOVES.has(moveName);
        if (blowsAway && (!moveData || moveData.category === 'Status')) {
            return this.resolveBlowAway(attacker, action, moveName, moveData, context);
        }

        // Weather-setting moves (range 'floor'): no per-target resolution —
        // the engine flips the floor weather via checkWeatherMove on every
        // execution path (local, host, puppet-replicated, MP-mirrored). The
        // floor conditions (dungeon moves 2/2) ride the same path, which is
        // how every screen on a shared floor lays the same one.
        if (WEATHER_SETTING_MOVES[moveName] || FLOOR_CONDITION_MOVES[moveName]) {
            context.addMessage(usedMove(attacker, moveName));
            return [
                {
                    hit: true,
                    damage: 0,
                    messages: [],
                    targetDefeated: false,
                    ...moveVfx(attacker, moveData, context),
                    attackerPosition: { ...attacker.position },
                },
            ];
        }

        // Guards (doc 83 §3.14): Protect, Detect, Endure, the shields and the
        // team guards, read off the move's mechanics (`move-rules/
        // protection.ts`). Cast on the user (or its team in the room), never
        // resolved against a foe, so they skip range resolution too.
        const guard = getMoveMechanics(moveName).guard;
        if (guard) {
            return this.resolveGuard(attacker, action, moveName, guard, moveData, context, previousMove);
        }

        // The other defensive states (doc 30 §1.1, G4a): the screens,
        // Safeguard, Mist and the reactive states are cast ON the user and
        // never resolved against anybody, so they skip range resolution the
        // way the weather setters do.
        //
        // Safeguard's canon PMD range is "all team members in the room"
        // (pmd-canon-ranges ROOM_PARTY) and this grants it per-entity
        // instead: a CombatResult replicates ONE target's status to puppets
        // (doc 10 §2), so a room-wide grant would land on the caster's
        // screen only. Per-entity is also what the ticket's EoS rules for
        // Reflect/Light Screen/Mist already say.
        //
        // Shell Trap's trap answers with the move itself (doc 83 §3.15), so
        // the move is that strike when the trap was sprung, and also where no
        // trap can be (`trapsSpring`: a party floor, the Colosseum). Either
        // way it falls through to the range resolution below.
        const defensiveState = DEFENSIVE_STATUS_MOVES[moveName];
        const strikesNow =
            answersWithStrike(moveName) && (action.sprungTrap === true || context.trapsSpring?.() !== true);
        if (defensiveState && !strikesNow) {
            return this.resolveDefensiveState(attacker, moveName, defensiveState, moveData, context);
        }

        // The two G4b moves the dex can't route on its own (move-support.ts).
        // Both are branched HERE, before range resolution, because both
        // disagree with the range table: Curse is filed 'self' but a Ghost's
        // Curse is aimed at the foe in front, and Substitute is filed
        // 'front-1' but hits nobody — it stands a body up instead.
        if (moveName === CURSE_MOVE) {
            return [this.resolveCurse(attacker, action, moveData, context)];
        }
        if (moveName === DECOY_MOVE) {
            return [this.resolveDecoy(attacker, moveData, context)];
        }

        // Spit Up with nothing stored fails outright, before it aims (EoS).
        if (moveData && moveDamageRule(moveData.id) === 'stockpile' && !(attacker.stats.stockpile ?? 0)) {
            context.addMessage(usedMove(attacker, moveName));
            context.addMessage('dungeon.log.combat.failed');
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [logLine('dungeon.log.combat.failed')],
                    targetDefeated: false,
                    ...moveVfx(attacker, moveData, context),
                    attackerPosition: { ...attacker.position },
                    // Never aimed, so it never left its user.
                    shotEnd: { ...attacker.position },
                },
            ];
        }

        // A move whose user does not meet its condition fails outright, before
        // it aims (`castFails`): Double Shock with no Electric to pay with
        // (doc 98), Last Resort with another move still unused, a Snore
        // from a user that is awake (doc 83 §3.18), Steel Roller with no
        // terrain on the floor, a Fire move in Primordial Sea's rain, which
        // says so.
        if (!isRegularAttack && castFails(attacker, moveName, context)) {
            context.addMessage(usedMove(attacker, moveName));
            const sky = smotheredBySky(attacker, moveName, context);
            return [this.failedOnUser(attacker, moveData, context, sky && SMOTHERED_LOG[sky.weather])];
        }

        // Dungeon moves 1/2's by-name self moves whose effect is not a state
        // or a stage on one body (move-support.ts): Healing Wish heals the
        // team and NOT its user, which the room-party range includes; Shed
        // Tail stands a decoy as Substitute does; Teleport warps the user.
        if (moveName === HEALING_WISH_MOVE) {
            return this.resolveHealingWish(attacker, action, moveData, context);
        }
        if (moveName === SHED_TAIL_MOVE) {
            return [this.resolveDecoy(attacker, moveData, context, SHED_TAIL_MOVE)];
        }
        if (moveName === TELEPORT_MOVE) {
            return this.resolveTeleport(attacker, moveData, context);
        }

        // Self-targeting moves (Recover, Swords Dance…) never enter range
        // resolution — findTargetsInRange excludes the attacker itself.
        if (moveData && (moveData.range === 'self' || moveData.target === 'self')) {
            context.addMessage(usedMove(attacker, moveName));
            // Clangorous Soul and Fillet Away pay before they act, and fail
            // at no cost when the user cannot afford it (doc 83 §4.5).
            const paid = this.payUpFront(attacker, mechanics.hpCost, context);
            if (paid === null) return [this.failedOnUser(attacker, moveData, context)];
            const result = this.resolveStatusEffect(attacker, attacker, moveName, moveData, context);
            return [
                paid ? { ...result, messages: [paid, ...result.messages] } : result,
                ...this.shareSelfMove(attacker, moveName, context, mate =>
                    this.resolveStatusEffect(attacker, mate, moveName, moveData, context)),
            ];
        }

        // An explosion (doc 83 §3.16): Damp anywhere on the floor, or rain,
        // stops the whole of it before it reaches anybody (EoS's
        // `TryExplosion`), so the user is spared as well as the room.
        const explosion = mechanics.explosion;
        const stopped = explosion ? explosionStopped(attacker, context) : null;
        if (stopped) {
            context.addMessage(usedMove(attacker, moveName));
            context.addMessage(stopped);
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [stopped],
                    targetDefeated: false,
                    ...moveVfx(attacker, moveData, context),
                    attackerPosition: { ...attacker.position },
                },
            ];
        }

        // Find all valid targets using RangeResolver. Bodyguard IQ then swaps a
        // low-HP victim for an adjacent ally shielding it (host-authoritative in
        // MP, like the other on-hit IQ reactions).
        const reach = locked ?? RangeResolver.findStrikeReach(attacker, moveName, context, action.confused);
        const targets = reach.targets.map(t => this.redirectBodyguard(t, attacker, context));

        console.debug(
            `[Combat] ${attacker.speciesName} used ${moveName} (${
                moveData?.category ?? '?'
            }/${rangeStr}) → ${targets.length} target(s)`,
        );

        // An explosion with nobody around still catches its user (below).
        if (targets.length === 0 && explosion) context.addMessage(usedMove(attacker, moveName));
        if (targets.length === 0 && !explosion) {
            // Rock Smash at the rock face (`smashFacedWall`): nobody to hit,
            // and the wall it faces breaks, so it did not hit "nothing".
            if (smashFacedWall(attacker, moveName, context)) {
                context.addMessage(usedMove(attacker, moveName));
                context.addMessage(wallSmashed(attacker));
                return [
                    {
                        hit: false,
                        damage: 0,
                        messages: [],
                        targetDefeated: false,
                        ...moveVfx(attacker, moveData, context),
                        attackerPosition: { ...attacker.position },
                    },
                ];
            }
            context.addMessage(
                isRegularAttack
                    ? logLine('dungeon.log.combat.attacked-nothing', {
                          level: attacker.stats.level,
                          name: who(attacker),
                      })
                    : logLine('dungeon.log.combat.used-move-nothing', {
                          level: attacker.stats.level,
                          name: who(attacker),
                          move: moveName,
                      }),
            );
            // A hit-or-miss price (Steel Beam) is paid into thin air too.
            this.payAfterUse(attacker, mechanics.hpCost, false, context);
            // Volt Switch's trade does not wait on a hit: the move was used.
            if (mechanics.swapsBehind) this.switchWithTeammateBehind(attacker, action, context);
            // Nor does Relic Song's forme change, nor Gulp Missile's catch.
            this.switchBattleForme(attacker, moveName, context);
            this.catchGulpMissile(attacker, moveName, context);
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [],
                    targetDefeated: false,
                    ...moveVfx(attacker, moveData, context),
                    attackerPosition: { ...attacker.position },
                    shotEnd: reach.end,
                },
            ];
        }

        // Once per USE, never per target (doc 55): this runs where the strike
        // resolves, which is the floor host on a shared floor, and every
        // target below reads the same level. Other screens get the level as
        // this log line and the damage as the strike's hits; they never roll.
        const use: StrikeUse = {};
        const rule = moveData ? moveDamageRule(moveData.id) : undefined;
        if (rule === 'magnitude') use.magnitudeLevel = rollMagnitude();
        if (rule === 'stockpile') {
            // Spit Up spends every stock it fires, hit or miss.
            use.stockpileCount = attacker.stats.stockpile ?? 0;
            attacker.stats.stockpile = 0;
        }
        // Present's gift and Psywave's share are the same kind of thing as
        // Magnitude's level: settled once here, read by every target.
        if (rule === 'present') use.presentPower = rollPresent();
        if (moveData?.id === 'psywave') use.psywaveRatio = rollPsywave();
        if (action.damageScale !== undefined) use.damageScale = action.damageScale;
        // A called move fights at rank 1 (doc 87 §4), whatever the team's rank.
        if (action.calledMove) use.calledMove = true;

        // One target at a time, in RangeResolver's order (doc 07 §3.5): its
        // announce line, then everything the hit does — damage, procs, the
        // attacker's own recoil — before the next target is touched, so a
        // burn Flame Body lays on target 1 already weakens the swing at 2.
        const results: CombatResult[] = [];
        for (const [hitIndex, target] of targets.entries()) {
            context.beginTargetHit?.(hitIndex, target);
            context.addMessage(this.announceLine(attacker, moveName, target, isRegularAttack));
            // The level is news once, after the first announce.
            if (hitIndex === 0 && use.magnitudeLevel !== undefined) {
                context.addMessage('dungeon.log.combat.magnitude', { level: use.magnitudeLevel });
            }
            const result = this.resolveSingleTarget(
                attacker,
                target,
                moveName,
                context,
                isRegularAttack,
                action.accuracyScale,
                use,
            );
            result.hitIndex = hitIndex;
            results.push(result);
            context.endTargetHit?.(hitIndex, target, result);
            // Circle Throw and Dragon Tail (Gates to Infinity, Super Mystery
            // Dungeon): a hit
            // that lands and leaves its target standing blows it back the
            // way Roar does, after the hit's own lines.
            if (blowsAway && result.hit && result.damage > 0 && target.stats.hp > 0) {
                results.push(...this.blowAfterHit(attacker, target, result, moveName, moveData, context));
            }
            // A user knocked out by what it hit (Rough Skin, Liquid Ooze,
            // recoil, Counter, Aftermath) stops there; a status it caught
            // (Static, Flame Body) does not.
            if (attacker.stats.hp <= 0) break;
        }

        // Rock Smash, once its damage has resolved: the wall it faces breaks.
        // Behind a body that is only a wall when the body was a Ghost inside
        // the rock, and then the rock goes too.
        if (smashFacedWall(attacker, moveName, context)) {
            context.addMessage(wallSmashed(attacker));
        }

        // The move's own price or prize on its user (Close Combat, Draco
        // Meteor, Hammer Arm), once per use. A multi-hit move pays it once
        // after its last strike instead (`strikes`).
        if (moveData && moveData.category !== 'Status' && !mechanics.hits) {
            const landed = results.some(r => r.hit && r.damage > 0);
            this.applyUseSelfBoosts(attacker, moveName, landed, context);
            this.applyUseSelfStatus(attacker, moveName, landed, context);
            this.payTypeCost(attacker, moveName, landed, context);
        }

        // Hyper Beam / Giga Impact: a landed hit costs next turn (consumed
        // like cringe by the status engine's canAct)
        if (
            mechanics.recharge &&
            results.some(r => r.hit && r.damage > 0)
        ) {
            context.applyStatusToEntity?.(attacker, 'recharging');
        }

        // Truant: the Paused turn its line promises is this engine's
        // `recharging` — the one-turn skip canAct already consumes. Hit or
        // miss: the line says "after it uses a move", not after it lands one.
        // The regular attack is not a move and never triggers it, so a
        // Truant holder always has something it can do.
        if (!isRegularAttack && abilityPausesAfterMove(attacker)) {
            context.applyStatusToEntity?.(attacker, 'recharging');
        }

        // An explosion catches its own user last, like every other body in
        // the blast (EoS): a team member loses half its current HP, anyone
        // else the blast's flat number. Damp and rain were checked above.
        // The blast also destroys the ground items in its square and breaks
        // its walls (`explosion-blast.ts`). With nobody caught it is still
        // drawn: one cast on the user (the move's `vfxAnchor`).
        if (explosion) {
            blastFloor(attacker, explosion, context);
            if (attacker.stats.hp > 0) this.catchUserInBlast(attacker, moveName, explosion, context);
            if (results.length === 0) {
                results.push({
                    hit: false,
                    damage: 0,
                    messages: [],
                    targetDefeated: false,
                    ...moveVfx(attacker, moveData, context),
                    attackerPosition: { ...attacker.position },
                });
            }
        }

        // What the move costs its user once it is done (doc 83 §3.16):
        // Memento and Final Gambit leave it at 1 HP when they worked, Steel
        // Beam pays half its max HP hit or miss.
        const landed = results.some(
            result => result.hit && (result.damage > 0 || moveData?.category === 'Status'),
        );
        this.payAfterUse(attacker, mechanics.hpCost, landed, context);

        // Volt Switch (`swapsBehind`, move-rules/teammate-swap.ts): after
        // its hits, the user trades tiles with the teammate right behind it.
        if (mechanics.swapsBehind) this.switchWithTeammateBehind(attacker, action, context);

        // Relic Song (`battle-formes.ts`): its user switches forme after it.
        this.switchBattleForme(attacker, moveName, context);
        // Gulp Missile (#6486, part 19): Surf or Dive, hit or miss, fills
        // the user's mouth.
        this.catchGulpMissile(attacker, moveName, context);

        return results;
    }

    /**
     * MP puppet client (doc 10 §2): apply ONE host-resolved hit without any
     * local rolls — targeting, accuracy, damage, crit, and effects all come
     * from the wire. `real` is true only when the local client OWNS the
     * target (its own player): that applies damage/status/boosts for real.
     * Non-owned targets (teammate mirrors, enemy copies) get a cosmetic HP
     * nudge — presence and enemyHpSet events re-clamp them authoritatively.
     */
    static applyReplicatedHit(
        attacker: DungeonEntity,
        target: DungeonEntity | undefined,
        moveName: string,
        hit: {
            miss?: boolean;
            damage: number;
            crit?: boolean;
            eff?: number;
            status?: string[];
            boosts?: Record<string, number>;
            heal?: number;
            cured?: string[];
            formeAfter?: string;
            warp?: boolean;
            typeShift?: ExclusiveType;
            stockpile?: number;
            grudge?: boolean;
        },
        real: boolean,
        context: TurnEngineContext,
    ): CombatResult {
        let move: PMDMove | null = null;
        try {
            move = getPMDMove(moveName);
        } catch {
            move = null;
        }
        const base: CombatResult = {
            hit: false,
            damage: 0,
            messages: [],
            targetDefeated: false,
            targetId: target?.id,
            ...moveVfx(attacker, move, context),
            attackerPosition: { ...attacker.position },
            targetPosition: target ? { ...target.position } : undefined,
        };
        if (!target) return base;

        const messages: LogLine[] = [];
        if (hit.miss) {
            // The wire says only that it did nothing. A move that fails on
            // this target never rolled, so that is why, not a miss.
            const failed = moveFailsOn(moveName, attacker, target);
            if (failed) context.addMessage(usedMoveOn(attacker, moveName, target));
            messages.push(
                failed ? logLine('dungeon.log.combat.failed') : logLine('dungeon.log.combat.missed', {
                    name: who(attacker),
                    move: moveName,
                    target: who(target),
                }),
            );
            for (const msg of messages) context.addMessage(msg);
            return { ...base, messages };
        }

        context.addMessage(usedMoveOn(attacker, moveName, target));

        const effLine = effectivenessLine(hit.eff ?? 1, target);
        if (effLine) messages.push(effLine);
        if (hit.crit) messages.push(logLine('dungeon.log.combat.critical'));

        // Disguise and Ice Face (#6486, part 19): the host says the hit
        // landed on the target's shield. Every copy spends it.
        const shielded =
            hit.formeAfter !== undefined && !abilityShieldIsBroken(target) && applyAbilityFormeAfter(target, hit.formeAfter);
        if (shielded && target.stats.shieldBroken) {
            messages.push(
                logLine('dungeon.log.ability.shield-took-hit', {
                    name: who(target),
                    ability: abilityNamed(target, 'hitShield'),
                }),
            );
        }
        let targetDefeated = false;
        if (hit.damage > 0) {
            if (real) context.recordFatalDamage?.(target, { source: attacker.speciesName, move: moveName, damage: hit.damage });
            target.stats.hp -= hit.damage;
            if (real) noteDamageTaken(target, move?.category, hit.damage);
            // Illusion (#6486, part 19): a hit that took HP ends the guise on
            // every copy, as it did on the host's (`dropIllusion`).
            const guise = target.stats.illusion ? who(target) : undefined;
            messages.push(tookDamage(target, hit.damage));
            if (guise) this.dropIllusion(target, guise, messages, context);
            if (real) {
                emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                    entityId: target.id,
                    damage: hit.damage,
                    remainingHp: Math.max(0, target.stats.hp),
                    visualDelayMs: impactDelayMs(
                        move?.animationType,
                        attacker.position,
                        target.position,
                    ),
                });
                context.notifyEntityDamaged?.(target, move?.type);
            }
            if (target.stats.hp <= 0) {
                if (real && context.tryReviverIntercept?.(target)) {
                    targetDefeated = false;
                } else if (real) {
                    target.stats.hp = 0;
                    targetDefeated = true;
                    messages.push(fainted(target));
                    emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                        entityId: target.id,
                        defeatedBy: attacker.id,
                    });
                } else {
                    // Cosmetic copy: clamp and let the authoritative
                    // enemyHpSet / enemyDefeated / presence stream decide
                    target.stats.hp = 0;
                }
            } else if (real) {
                // Our bag pays for our own hit (doc 88 §8 EX-6c).
                this.earnFromHit(target, hit.damage, messages, context);
            }
        }

        if (real) {
            // A team cure's half (Heal Bell, Healing Wish): off before
            // anything this hit lays, the wire's order (`ReplicatedHit.cured`).
            for (const statusName of hit.cured ?? []) {
                context.cureStatusOnEntity?.(target, statusName as StatusType);
            }
            // A guard remembers which move laid it, as `resolveGuard` lays it.
            const guard = getMoveMechanics(moveName).guard?.state;
            for (const statusName of hit.status ?? []) {
                const data = statusName === guard ? { moveName } : undefined;
                context.applyStatusToEntity?.(target, statusName as StatusType, undefined, data);
            }
            if (hit.boosts) this.applyStatStageDeltas(target, hit.boosts, messages, context);
            if (hit.heal && hit.heal > 0) {
                target.stats.hp = Math.min(target.stats.maxHp, target.stats.hp + hit.heal);
                messages.push(recovered(target, hit.heal));
            }
            if (hit.stockpile !== undefined) {
                target.stats.stockpile = hit.stockpile;
                messages.push(logLine('dungeon.log.combat.stockpiled', { name: who(target), count: hit.stockpile }));
            }
            if (hit.grudge) {
                target.stats.grudge = true;
                messages.push(logLine('dungeon.log.combat.grudge', { name: who(target) }));
            }
        }
        // Knock Off hurt our own leader and left it standing: the item is ours
        // to let go of, on this board, and the drop tells the party
        // (`knockOffItem`).
        if (real && hit.damage > 0 && target.stats.hp > 0 && getMoveMechanics(moveName).heldItem === 'knock') {
            context.moveHeldItem?.('knock', attacker, target);
        }
        // The forme the hit left our own body's ability in (a busted
        // Disguise, a spat catch): ours to take. A copy is only told.
        if (hit.formeAfter !== undefined) {
            if (!shielded) applyAbilityFormeAfter(target, hit.formeAfter);
            if (real && target.stats.hp > 0) context.changeForme?.(target, hit.formeAfter, true);
        }

        for (const msg of messages) context.addMessage(msg);
        // The PP our bag gives back is ours to roll, as PP Saver is: the host
        // has no PP of ours (doc 88 §8 EX-6f).
        if (real && hit.damage > 0) context.restorePpFromDamage?.(target);
        // The host rolled our bag's warp (doc 88 §8 EX-6c): the tile is ours
        // to pick, on this board. Only for a body that has the item.
        const exit = real && hit.warp && target.stats.hp > 0 ? exclusiveItemOfKind(target.stats, 'lowHpWarp') : undefined;
        if (exit) this.itemWarp(target, exit, context);
        // Or a teammate's Teleport took us along (EX-6h). Its line is the strike's.
        else if (real && hit.warp && isSharedSelfMove(moveName) && target.stats.hp > 0) context.warpEntity?.(target);
        // The type our bag's item took from the hit (doc 88 §8 EX-6g): on
        // every copy of the body, and the line on its owner's screen.
        if (hit.typeShift && target.stats.hp > 0) {
            takeTypeShift(target, hit.typeShift, liftTypeState(context), real ? context.addMessage.bind(context) : undefined);
        }
        return {
            ...base,
            hit: true,
            damage: hit.damage,
            messages,
            targetDefeated,
            isCritical: hit.crit,
            typeEffectiveness: hit.eff,
        };
    }

    /**
     * Grant the user one of the G4a defensive states. No targeting, no
     * accuracy roll (every one of these is sure-hit in EoS) — the move either
     * puts the state up or says out loud that it failed. Lunar Veil puts it
     * up on the party too (`shareSelfMove`).
     */
    private static resolveDefensiveState(
        attacker: DungeonEntity,
        moveName: string,
        state: StatusType,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, moveName));
        // A trap that answers with its move remembers which move that is.
        const data = answersWithStrike(moveName) ? { moveName } : undefined;
        const lay = (body: DungeonEntity): CombatResult => ({
            ...this.selfMoveResult(attacker, body, moveData, context),
            // A state already up fails (StatusEngine.apply refuses a duplicate).
            statusApplied: context.applyStatusToEntity?.(body, state, undefined, data) ? [state] : [],
        });
        const results = [lay(attacker), ...this.shareSelfMove(attacker, moveName, context, lay)];
        if (!results.some(result => (result.statusApplied ?? []).length > 0)) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            results[0].messages.push(failed);
        }
        return results;
    }

    /**
     * Put a guard up (doc 83 §3.14, `move-rules/protection.ts`): one odds
     * roll for the use (`rollProtectGuard`, EoS's chain), then the guard's
     * state on the user, or on the user and its team in its room (on the
     * floor, for a guard of the user's own that Lunar Veil shares). No
     * accuracy roll and no targeting beyond that. The state remembers which
     * move laid it (`data.moveName`), which is how a shield's punishment is
     * found when it turns a contact move away.
     */
    private static resolveGuard(
        attacker: DungeonEntity,
        action: EntityAction,
        moveName: string,
        guard: MoveGuard,
        moveData: PMDMove | null,
        context: TurnEngineContext,
        previousMove: string | undefined,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, moveName));
        const base = {
            hit: true,
            damage: 0,
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };
        const failed = (): CombatResult[] => {
            const line = logLine('dungeon.log.combat.failed');
            context.addMessage(line);
            return [
                {
                    ...base,
                    messages: [line],
                    targetId: attacker.id,
                    targetPosition: { ...attacker.position },
                    statusApplied: [],
                },
            ];
        };
        if (!this.rollProtectGuard(attacker, context, guard, previousMove)) return failed();

        const team =
            guard.reach === 'team'
                ? RangeResolver.findTargetsInRange(attacker, moveName, context, action.confused).filter(
                      body => body.id !== attacker.id && body.stats.hp > 0,
                  )
                : this.selfMoveShare(attacker, moveName, context);
        const data = { moveName };
        const results: CombatResult[] = [];
        // A team guard lands on each body as an area move's hits do, one
        // index each, so every screen prints each body's line with its hit.
        const spread = guard.reach === 'team' || team.length > 0;
        for (const [hitIndex, body] of [attacker, ...team].entries()) {
            if (spread) context.beginTargetHit?.(hitIndex, body);
            const landed = context.applyStatusToEntity?.(body, guard.state, attacker, data) ?? false;
            const result: CombatResult = {
                ...base,
                messages: [],
                targetId: body.id,
                targetPosition: { ...body.position },
                statusApplied: landed ? [guard.state] : [],
                ...(spread ? { hitIndex } : {}),
            };
            results.push(result);
            if (spread) context.endTargetHit?.(hitIndex, body, result);
        }
        // Nobody took it (every body already had it up): the use failed.
        return results.some(result => (result.statusApplied ?? []).length > 0) ? results : failed();
    }

    /**
     * Curse — the move that is two moves (doc 30 §1.1, G4b).
     *
     * A GHOST user pays half its current HP (EoS's `TryInflictCurseStatus`,
     * the move's `hpCost`) to lay a timed bleed on whatever stands in front
     * of it. Everyone else
     * casts the stat trade (`NON_GHOST_CURSE_BOOSTS`) on itself, which is
     * what the mainline `onModifyMove` would have produced and what the
     * ticket means by "already handled" — it goes through the ordinary stage
     * path, Mist and Clear Body included.
     *
     * The HP price is paid only for a curse that lands, as in EoS, where
     * Safeguard or a status guard turns the curse away before the user pays
     * anything, and nobody in front is no curse at all. It never takes the
     * user below 1 HP (EoS's floor).
     */
    private static resolveCurse(
        attacker: DungeonEntity,
        action: EntityAction,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        context.addMessage(usedMove(attacker, 'Curse'));
        const base: CombatResult = {
            hit: true,
            damage: 0,
            messages: [],
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };

        if (!hasLiveType(attacker, 'Ghost')) {
            const messages: LogLine[] = [];
            const boostDeltas = this.applyStageSteps(
                context,
                attacker,
                NON_GHOST_CURSE_BOOSTS,
                messages,
                attacker,
            );
            for (const msg of messages) context.addMessage(msg);
            return { ...base, messages, targetId: attacker.id, boostDeltas };
        }

        const delta = dirToDelta(action.direction ?? attacker.direction);
        const target = context.getEntityAt({
            x: attacker.position.x + delta.x,
            y: attacker.position.y + delta.y,
        });

        const messages: LogLine[] = [];
        const statusApplied: string[] = [];
        if (!target) {
            context.addMessage('dungeon.log.combat.failed');
            messages.push(logLine('dungeon.log.combat.failed'));
        } else if (context.applyStatusToEntity?.(target, 'curse', attacker)) {
            statusApplied.push('curse');
            const price = getMoveMechanics(CURSE_MOVE).hpCost;
            const cost = price ? (hpCostAmount(price, attacker.stats.hp, attacker.stats.maxHp) ?? 0) : 0;
            if (cost > 0) {
                attacker.stats.hp -= cost;
                const paid = logLine('dungeon.log.combat.curse-cost', {
                    name: who(attacker),
                    amount: cost,
                });
                context.addMessage(paid);
                messages.push(paid);
                emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                    entityId: attacker.id,
                    damage: cost,
                    remainingHp: attacker.stats.hp,
                    visualDelayMs: 0,
                });
            }
        }

        return {
            ...base,
            messages,
            targetId: target?.id,
            targetPosition: target ? { ...target.position } : undefined,
            statusApplied,
        };
    }

    /**
     * Decoy (Substitute, PMD's Decoy Maker — doc 30 §1.1, G4b): stand a bait
     * body on a free adjacent tile. Foes aggro onto it (`EnemyAI.findTarget`
     * prefers a decoy over anything else it can see), it has fixed HP, and
     * that is the whole of it — it never acts and never scores.
     *
     * The spawn itself belongs to the turn engine (it owns the grid and the
     * sprite loader), so this asks for one and reports the answer. No free
     * tile, or a decoy already standing, is an ordinary failure.
     */
    private static resolveDecoy(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
        moveName: string = DECOY_MOVE,
    ): CombatResult {
        context.addMessage(usedMove(attacker, moveName));
        const messages: LogLine[] = [];
        // Shed Tail pays half its user's max HP for the same body, and fails
        // before it stands one when that would leave the user at 0. Substitute
        // is EoS's Decoy Maker and costs nothing (`move-rules/self-ko.ts`).
        const price = getMoveMechanics(moveName).hpCost;
        const cost = price ? hpCostAmount(price, attacker.stats.hp, attacker.stats.maxHp) : 0;
        const decoy = cost !== null ? (context.spawnDecoy?.(attacker) ?? null) : null;
        if (decoy && cost !== null) {
            if (cost > 0) {
                attacker.stats.hp -= cost;
                const paid = logLine('dungeon.log.combat.hp-cost', {
                    name: who(attacker),
                    amount: cost,
                });
                context.addMessage(paid);
                messages.push(paid);
                emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                    entityId: attacker.id,
                    damage: cost,
                    remainingHp: attacker.stats.hp,
                    visualDelayMs: 0,
                });
            }
            const msg = logLine('dungeon.log.combat.decoy', { name: who(attacker) });
            context.addMessage(msg);
            messages.push(msg);
        } else {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            messages.push(failed);
        }
        return {
            hit: true,
            damage: 0,
            messages,
            targetDefeated: false,
            targetId: attacker.id,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
        };
    }

    /** What a self move that rolls nothing did to one body: the user, or a teammate it is shared with. */
    private static selfMoveResult(
        attacker: DungeonEntity,
        body: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        return {
            hit: true,
            damage: 0,
            messages: [],
            targetDefeated: false,
            targetId: body.id,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...body.position },
        };
    }

    /**
     * Lunar Veil (doc 88 §8 EX-6h, `statMovesShareParty`): whom a move used
     * on the user itself reaches as well, which is every teammate on the
     * floor, as Explorers of Sky widens it (`GetEntityMoveTargetAndRange`:
     * the user becomes the party on the floor). Nobody without the item, or
     * for a move it does not share (`isSharedSelfMove`).
     */
    private static selfMoveShare(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): DungeonEntity[] {
        if (exclusiveItemOfKind(attacker.stats, 'statMovesShareParty') === undefined) return [];
        if (!isSharedSelfMove(moveName)) return [];
        return RangeResolver.teammatesOnFloor(attacker, moveName, context);
    }

    /**
     * The whole move on each of `selfMoveShare`'s teammates. A price in HP is
     * the user's alone. One result per teammate, so another player's Pokémon
     * gets what landed on it as from any team move.
     */
    private static shareSelfMove(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        use: (mate: DungeonEntity) => CombatResult,
    ): CombatResult[] {
        return this.selfMoveShare(attacker, moveName, context).map((mate, i) => {
            // The user's own result is the strike's first.
            const hitIndex = i + 1;
            context.beginTargetHit?.(hitIndex, mate);
            const result: CombatResult = { ...use(mate), hitIndex };
            context.endTargetHit?.(hitIndex, mate, result);
            return result;
        });
    }

    /**
     * Healing Wish (EoS, HEALING_WISH_MOVE): every teammate in the room is
     * restored to full HP and cured, then the user drops to 1 HP. The canon
     * range is the team INCLUDING the user, and the user is exactly the one
     * body it does not heal, so it is branched before range resolution and
     * the user is taken out of the list. Nobody to heal is a failure, and
     * the user still drops to 1 HP: EoS's `ExecuteMoveEffect` takes the
     * price after the move whatever it reached (`move-rules/self-ko.ts`).
     *
     * One result per teammate (its heal and cure replicate like any hit),
     * and a last one on the user, whose HP drop its owner applies.
     */
    private static resolveHealingWish(
        attacker: DungeonEntity,
        action: EntityAction,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, HEALING_WISH_MOVE));
        const base = {
            hit: true,
            damage: 0,
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };
        const team = RangeResolver.findTargetsInRange(attacker, HEALING_WISH_MOVE, context, action.confused)
            .filter(target => target.id !== attacker.id && target.stats.hp > 0);
        const results: CombatResult[] = [];
        const failed = team.length === 0 ? [logLine('dungeon.log.combat.failed')] : [];
        for (const line of failed) context.addMessage(line);
        for (const [hitIndex, target] of team.entries()) {
            context.beginTargetHit?.(hitIndex, target);
            const messages: LogLine[] = [];
            const cured = context.cureAfflictions?.(target, collectInto(messages)) ?? [];
            const healed = Math.max(0, target.stats.maxHp - target.stats.hp);
            if (healed > 0) {
                target.stats.hp = target.stats.maxHp;
                messages.push(recovered(target, healed));
            }
            if (healed === 0 && cured.length === 0) {
                messages.push(logLine('dungeon.log.combat.hp-full', { name: who(target) }));
            }
            for (const msg of messages) context.addMessage(msg);
            const result: CombatResult = {
                ...base,
                messages,
                targetId: target.id,
                targetPosition: { ...target.position },
                healed,
                ...(cured.length > 0 ? { cured } : {}),
                hitIndex,
            };
            results.push(result);
            context.endTargetHit?.(hitIndex, target, result);
        }
        const cost = Math.max(0, attacker.stats.hp - 1);
        const paid = logLine('dungeon.log.combat.healing-wish-cost', { name: who(attacker) });
        if (cost > 0) {
            attacker.stats.hp = 1;
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: attacker.id,
                damage: cost,
                remainingHp: 1,
                visualDelayMs: 0,
            });
        }
        context.addMessage(paid);
        results.push({
            ...base,
            messages: [...failed, paid],
            targetId: attacker.id,
            targetPosition: { ...attacker.position },
        });
        return results;
    }

    /**
     * An up-front HP price (Clangorous Soul, Fillet Away; doc 83 §4.5): paid
     * before the move acts. Returns the line it paid with, `undefined` when
     * the move has no such price, and `null` when the user cannot afford it,
     * which fails the move at no cost.
     */
    private static payUpFront(
        attacker: DungeonEntity,
        price: MoveHpCost | null,
        context: TurnEngineContext,
    ): LogLine | null | undefined {
        if (price?.kind !== 'max-hp' || price.when !== 'up-front') return undefined;
        const cost = hpCostAmount(price, attacker.stats.hp, attacker.stats.maxHp);
        if (cost === null) return null;
        return this.spendHp(attacker, cost, context);
    }

    /**
     * The price a move takes once it is done (doc 83 §3.16): Memento and
     * Final Gambit drop the user to 1 HP when they landed (and Memento then
     * warps it), Steel Beam and Mind Blown take half its max HP hit or miss,
     * Chloroblast only when it landed. Never below 1 HP. The up-front prices,
     * a Ghost's Curse and Healing Wish are paid where those moves resolve.
     */
    private static payAfterUse(
        attacker: DungeonEntity,
        price: MoveHpCost | null,
        landed: boolean,
        context: TurnEngineContext,
    ): void {
        if (!price || price.kind === 'current-hp' || price.when === 'up-front') return;
        if (price.when === 'if-hit' && !landed) return;
        if (attacker.stats.hp <= 0) return;
        const cost = hpCostAmount(price, attacker.stats.hp, attacker.stats.maxHp) ?? 0;
        if (price.kind === 'to-one-hp') {
            if (cost > 0) {
                attacker.stats.hp -= cost;
                context.addMessage('dungeon.log.combat.left-at-one-hp', { name: who(attacker) });
                emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                    entityId: attacker.id,
                    damage: cost,
                    remainingHp: attacker.stats.hp,
                    visualDelayMs: 0,
                });
            }
            if (price.warp && context.warpEntity?.(attacker)) {
                context.addMessage('dungeon.log.combat.teleported', { name: who(attacker) });
            }
            return;
        }
        this.spendHp(attacker, cost, context);
    }

    /** Take `cost` HP off the user as a price, with its line and its HP event. */
    private static spendHp(attacker: DungeonEntity, cost: number, context: TurnEngineContext): LogLine | undefined {
        if (cost <= 0) return undefined;
        attacker.stats.hp -= cost;
        const paid = logLine('dungeon.log.combat.hp-cost', { name: who(attacker), amount: cost });
        context.addMessage(paid);
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: attacker.id,
            damage: cost,
            remainingHp: attacker.stats.hp,
            visualDelayMs: 0,
        });
        return paid;
    }

    /**
     * A move on the user that failed before it did anything (an unaffordable
     * price). `why` is the line that says so, when the reason has one.
     */
    private static failedOnUser(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
        why = 'dungeon.log.combat.failed',
    ): CombatResult {
        const failed = logLine(why);
        context.addMessage(failed);
        return {
            hit: false,
            damage: 0,
            messages: [failed],
            targetDefeated: false,
            targetId: attacker.id,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
        };
    }

    /**
     * The user's own share of its explosion (EoS: the blast's center takes
     * it last, as every body in the square does). It can faint the user: a
     * foe takes the flat number, and a team member on 1 HP still loses 1.
     * The body is then the dead-sweep's, as a recoil KO is.
     */
    private static catchUserInBlast(
        attacker: DungeonEntity,
        moveName: string,
        explosion: MoveExplosion,
        context: TurnEngineContext,
    ): void {
        const damage = Math.min(
            attacker.stats.hp,
            explosionDamage(explosion, {
                hp: attacker.stats.hp,
                onTeam: onPlayerTeam(attacker),
                types: liveTypes(attacker),
                guard: exclusiveExplosionGuard(attacker.stats)?.guard,
            }),
        );
        emitCombat(context, AppEvents.SCREEN_FLASH, { preset: 'explosion' });
        context.addMessage('dungeon.log.combat.blew-up', { name: who(attacker) });
        const shield = blastShieldLine(attacker);
        if (shield) context.addMessage(shield);
        if (damage >= attacker.stats.hp) {
            context.recordFatalDamage?.(attacker, { source: attacker.speciesName, move: moveName, damage });
        }
        attacker.stats.hp -= damage;
        context.addMessage('dungeon.log.combat.took-damage-plain', { name: who(attacker), damage });
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: attacker.id,
            damage,
            remainingHp: attacker.stats.hp,
            visualDelayMs: 0,
        });
        context.restorePpFromDamage?.(attacker);
        if (attacker.stats.hp > 0) return;
        context.addMessage(fainted(attacker));
        emitCombat(context, AppEvents.ENTITY_DEFEATED, {
            entityId: attacker.id,
            defeatedBy: attacker.id,
        });
    }

    /**
     * Teleport (EoS, TELEPORT_MOVE): the user warps somewhere else on the
     * floor, through the same `warpEntity` a Warp Seed uses — so Ingrain and
     * Suction Cups hold it in place exactly as they hold against the seed.
     * Lunar Veil sends the party after it, each to a tile of its own; another
     * player's Pokémon is warped by its owner (`ReplicatedHit.warp`).
     */
    private static resolveTeleport(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, TELEPORT_MOVE));
        const warp = (body: DungeonEntity, held: LogLine): CombatResult => {
            const theirs = body !== attacker && body.isRemotePeer === true;
            const warped = theirs || (context.warpEntity?.(body) ?? false);
            const line = warped ? logLine('dungeon.log.combat.teleported', { name: who(body) }) : held;
            context.addMessage(line);
            return {
                ...this.selfMoveResult(attacker, body, moveData, context),
                messages: [line],
                ...(theirs ? { warpedBy: TELEPORT_MOVE } : {}),
            };
        };
        return [
            warp(attacker, logLine('dungeon.log.combat.failed')),
            ...this.shareSelfMove(attacker, TELEPORT_MOVE, context, mate => warp(mate, statusUnaffectedMessage(mate))),
        ];
    }

    /**
     * A move that calls another (EoS, MOVE_CALLERS): pick the called move on
     * the seeded stream, say which, and resolve it in the caller's place —
     * the called move's own range, accuracy, damage and effects, at no PP of
     * its own. Nothing to call is a failure, and so is an ally's pick that
     * would reach only a calm shopkeeper (`allyHoldsForShopkeeper`) or a foe it
     * leaves alone for its Destiny Bond (`allyHoldsForBond`), unless it is
     * confused. The pick is drawn first either way, so the stream does not
     * move. On a shared floor this runs where the strike resolves, so the
     * host picks and every screen plays what it picked.
     *
     * `lastMoveUsed` is put back to the CALLER afterwards: it is the slot the
     * caster owns, so an Encore or a Torment names a move it can see.
     */
    private static resolveCalledMove(
        attacker: DungeonEntity,
        action: EntityAction,
        moveName: string,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, moveName));
        const caller = MOVE_CALLERS[moveName];
        const front = this.frontEntity(attacker, action, context);
        const pickFrom = (moves: readonly string[]): string | undefined => {
            const pool = [...new Set(moves)].filter(isCallableMove).sort();
            return pool.length > 0 ? pick(pool) : undefined;
        };
        let called: string | undefined;
        switch (caller) {
            case 'metronome':
                called = pick(metronomeMoves());
                break;
            case 'assist':
                called = pickFrom(
                    this.everyoneOnFloor(context)
                        .filter(body => body.id !== attacker.id)
                        .flatMap(body => body.moves ?? []),
                );
                break;
            case 'copycat': {
                const last = front?.stats.lastMoveUsed;
                called = last && isCallableMove(last) ? last : undefined;
                break;
            }
            case 'meFirst':
                called = pickFrom((front?.moves ?? []).filter(strikesOnCast));
                break;
        }
        if (
            called && !action.confused &&
            (allyHoldsForShopkeeper(attacker, called, action.direction ?? attacker.direction, context) ||
                allyHoldsForBond(attacker, called, action.direction ?? attacker.direction, context))
        ) {
            called = undefined;
        }
        if (!called) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [failed],
                    targetDefeated: false,
                    ...moveVfx(attacker, moveData, context),
                    attackerPosition: { ...attacker.position },
                },
            ];
        }
        context.addMessage('dungeon.log.combat.called-move', { name: who(attacker), move: called });
        const results = this.resolveStrike(attacker, {
            ...action,
            moveName: called,
            calledMove: true,
            ...(caller === 'meFirst' ? { damageScale: BALANCE.meFirstDamageScale } : {}),
        }, context);
        attacker.stats.lastMoveUsed = moveName;
        return results;
    }

    /**
     * `body`'s six stages back to neutral, with the arrows: Haze's reset of
     * each body it reaches, and Clear Smog's of a target its hit leaves
     * standing. Speed is a travel level, never a stage, so it stays. Returns
     * what moved, for the result to carry to every copy. No draw.
     */
    private static neutralizeStages(body: DungeonEntity, context: TurnEngineContext): Record<string, number> {
        const boostDeltas: Record<string, number> = {};
        for (const key of PSYCH_UP_STAGES) {
            const stage = body.stats.statStages[key];
            if (stage === undefined || stage === NEUTRAL_STAGE) continue;
            boostDeltas[key] = NEUTRAL_STAGE - stage;
            body.stats.statStages[key] = NEUTRAL_STAGE;
        }
        showStageArrows(context, body, boostDeltas);
        return boostDeltas;
    }

    /**
     * Spectral Thief (`stageRider` `steal-raised`, move-rules/stat-stages.ts):
     * the user takes every stage `target` has above neutral, held to the top
     * of the scale, and the target's go back to neutral. The stages change
     * hands rather than being raised or lowered, as Psych Up's are copied,
     * so Clear Body, Mist, Simple and Contrary have no say. What the target
     * lost goes into `taken`, for its result to carry to every copy; a foe
     * user's gain is reported as a move's effect on a foe is. No draw.
     */
    private static stealRaisedStages(
        attacker: DungeonEntity,
        target: DungeonEntity,
        context: TurnEngineContext,
        taken: Record<string, number>,
    ): void {
        if (attacker === target) return;
        const gained: Record<string, number> = {};
        const lost: Record<string, number> = {};
        for (const key of PSYCH_UP_STAGES) {
            // `?? NEUTRAL_STAGE`: a partial stage record (an old mirror, a
            // spec's body) reads a missing stage as neutral, never as NaN.
            const raised = (target.stats.statStages[key] ?? NEUTRAL_STAGE) - NEUTRAL_STAGE;
            if (raised <= 0) continue;
            target.stats.statStages[key] = NEUTRAL_STAGE;
            lost[key] = -raised;
            const own = attacker.stats.statStages[key] ?? NEUTRAL_STAGE;
            const next = Math.min(MAX_STAGE, own + raised);
            attacker.stats.statStages[key] = next;
            if (next !== own) gained[key] = next - own;
        }
        if (Object.keys(lost).length === 0) return;
        addDeltas(taken, lost);
        showStageArrows(context, target, lost);
        showStageArrows(context, attacker, gained);
        context.addMessage('dungeon.log.combat.stages-stolen', { name: who(attacker), target: who(target) });
        if (isFoeBody(attacker) && Object.keys(gained).length > 0) context.reportEnemyBoosts?.(attacker.id, gained);
    }

    /**
     * Fell Stinger (`stageRider` `knockout-boost`, move-rules/stat-stages.ts):
     * the hit knocked its target out, so the user's stages rise, through the
     * move stage path (Simple and Contrary have their say). A foe user's
     * rise is reported as Moxie's is (`creditKnockout`); a party member's
     * mirror carries it back to its owner in its strike's `self`. No draw.
     */
    private static knockoutRise(attacker: DungeonEntity, steps: StageSteps, context: TurnEngineContext): void {
        if (attacker.stats.hp <= 0) return;
        const lines: LogLine[] = [];
        const landed = this.applyStageSteps(context, attacker, steps, lines, attacker);
        for (const line of lines) context.addMessage(line);
        if (isFoeBody(attacker) && Object.keys(landed).length > 0) context.reportEnemyBoosts?.(attacker.id, landed);
    }

    /**
     * Haze (EoS): every Pokémon in the room, the user included, back to
     * neutral stages. One result per body, carrying what moved, so every
     * copy on a shared floor resets the same stages.
     */
    private static resolveHaze(
        attacker: DungeonEntity,
        action: EntityAction,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, HAZE_MOVE));
        const bodies = [
            attacker,
            ...RangeResolver.findTargetsInRange(attacker, HAZE_MOVE, context, action.confused),
        ];
        return bodies.map(body => {
            const boostDeltas = this.neutralizeStages(body, context);
            const line = logLine('dungeon.log.combat.stats-reset', { name: who(body) });
            context.addMessage(line);
            return {
                hit: true,
                damage: 0,
                messages: [line],
                targetDefeated: false,
                targetId: body.id,
                ...moveVfx(attacker, moveData, context),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...body.position },
                boostDeltas,
            };
        });
    }

    /**
     * Trick Room (EoS): every other Pokémon on the floor gains or loses one
     * travel-speed level, one coin flip each in the floor's order — "even if
     * already at maximum or minimum", which is the ceiling or floor line.
     */
    private static resolveTrickRoom(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, TRICK_ROOM_MOVE));
        const bodies = this.everyoneOnFloor(context).filter(
            body => body.id !== attacker.id && body.stats.hp > 0 && !body.isDecoy,
        );
        const base = {
            hit: true,
            damage: 0,
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };
        if (bodies.length === 0) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            return [{ ...base, messages: [failed] }];
        }
        return bodies.map(body => {
            const lines: LogLine[] = [];
            const step = this.stepTravelSpeed(body, chance(0.5) ? 1 : -1, lines);
            for (const line of lines) context.addMessage(line);
            return {
                ...base,
                messages: lines,
                targetId: body.id,
                targetPosition: { ...body.position },
                boostDeltas: step !== 0 ? { speed: step } : ({} as Record<string, number>),
            };
        });
    }

    /**
     * Roar and Whirlwind (EoS): the Pokémon in front is blown straight back,
     * up to `BALANCE.blowAwayTiles` (`blowBack`). What cannot be blown
     * (`blowRefusal`) makes the move fail.
     */
    private static resolveBlowAway(
        attacker: DungeonEntity,
        action: EntityAction,
        moveName: string,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, moveName));
        const base: CombatResult = {
            hit: false,
            damage: 0,
            messages: [],
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };
        const fail = (line: LogLine) => {
            context.addMessage(line);
            return [{ ...base, messages: [line] }];
        };
        const target = this.frontEntity(attacker, action, context);
        if (!target) return fail(logLine('dungeon.log.combat.failed'));
        const refusal = this.blowRefusal(attacker, target, moveName, moveData, context);
        if (refusal) {
            const turned = fail(refusal);
            // A shield that turned the move away punishes a contact move
            // (doc 83 §3.14), as it does at a strike.
            const guarding = this.guardOn(target, attacker, moveData, context);
            if (guarding) this.punishContact(attacker, target, guarding, moveName, context);
            // Wind Rider: the Whirlwind it turned away raises its Attack.
            else if (refusal.key === 'dungeon.log.ability.blocked-move') {
                const raised = this.statChangesOnTurnedMove(target, moveName, context);
                if (Object.keys(raised).length > 0) {
                    turned[0] = { ...turned[0], targetId: target.id, targetPosition: { ...target.position }, boostDeltas: raised };
                }
            }
            return turned;
        }

        const { blown, results } = this.blowBack(
            attacker,
            target,
            dirToDelta(action.direction ?? attacker.direction),
            moveName,
            moveData,
            context,
        );
        if (results.length === 0) {
            results.push({ ...base, hit: true, targetId: target.id, targetPosition: { ...target.position } });
        }
        results[0].messages.unshift(blown);
        return results;
    }

    /**
     * Circle Throw and Dragon Tail (Gates to Infinity, Super Mystery
     * Dungeon): after the hit lands, the target is blown back as Roar blows
     * it, away from the thrower. A body nothing can move (a boss, a decoy, a calm shopkeeper,
     * a teammate's mirror) just stays put, since the hit itself was not a
     * failure; Suction Cups and Ingrain still say why it stayed.
     */
    private static blowAfterHit(
        attacker: DungeonEntity,
        target: DungeonEntity,
        hit: CombatResult,
        moveName: string,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        const delta = {
            x: Math.sign(target.position.x - attacker.position.x),
            y: Math.sign(target.position.y - attacker.position.y),
        };
        if (delta.x === 0 && delta.y === 0) return [];
        const refusal = this.blowRefusal(attacker, target, moveName, moveData, context);
        if (refusal) {
            if (refusal.key !== 'dungeon.log.combat.failed') {
                context.addMessage(refusal);
                hit.messages.push(refusal);
            }
            return [];
        }
        const { blown, results } = this.blowBack(attacker, target, delta, moveName, moveData, context);
        hit.messages.push(blown);
        return results;
    }

    /**
     * Why `target` cannot be blown away, or null when it can. What Fling
     * cannot throw cannot be blown either: a boss, a calm shopkeeper, a
     * decoy, a body behind Protect, an anchored one. A teammate's mirror on
     * a shared floor is placed by its owner, so it is refused here rather
     * than moved on one screen. An ability that turns the move away
     * (Soundproof, for Roar) refuses it too, and so does a guard that holds
     * against the move (`guardOn`, doc 83 §3.14).
     */
    private static blowRefusal(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): LogLine | null {
        if (target.isBoss || target.isDecoy || target.isPassive || target.isRemotePeer) {
            return logLine('dungeon.log.combat.failed');
        }
        if (this.guardOn(target, attacker, moveData, context)) return logLine('dungeon.log.combat.protected', { name: who(target) });
        if (abilityBlocksMoveFlag(target, pmdGenerations.get(9).moves.get(moveName)?.flags)) {
            return logLine('dungeon.log.ability.blocked-move', {
                name: who(target),
                ability: abilityNamed(target, 'moveFlagImmunity'),
                move: moveName,
            });
        }
        // Good as Gold and Magic Bounce turn Roar and Whirlwind away. A
        // bounce would blow the user off instead, which nothing here builds,
        // so Magic Bounce refuses them as Good as Gold does (its line says so).
        const turned = withAbilitiesSuppressed(
            attacker,
            target,
            () => abilityTurnsStatusMove(target, pmdGenerations.get(9).moves.get(moveName)),
            moveName,
        );
        if (turned && attacker.id !== target.id) {
            return logLine('dungeon.log.ability.blocked-move', {
                name: who(target),
                ability: turned.ability,
                move: moveName,
            });
        }
        if (abilityResistsWarp(target)) {
            return logLine('dungeon.log.ability.suction-cups', {
                name: who(target),
                ability: abilityNamed(target, 'warpImmunity'),
            });
        }
        // Guard Dog: another Pokémon's move cannot force it off its tile.
        const anchor = abilityHoldsAgainstMoves(target);
        if (anchor) return logLine('dungeon.log.ability.suction-cups', { name: who(target), ability: anchor });
        if (isRooted(target)) return logLine('dungeon.log.status.ingrain.anchored', { name: who(target) });
        return null;
    }

    /**
     * Blow `target` along `delta`, up to `BALANCE.blowAwayTiles`. A wall it
     * meets costs it `BALANCE.blowAwayDamage`; a Pokémon it meets costs both
     * of them that, and it stops on the tile before. Logs the blown-away
     * line and returns it with the landing's hits (none when it flew clear).
     */
    private static blowBack(
        attacker: DungeonEntity,
        target: DungeonEntity,
        delta: { x: number; y: number },
        moveName: string,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): { blown: LogLine; results: CombatResult[] } {
        let landing = { ...target.position };
        let struck: DungeonEntity | undefined;
        let hitWall = false;
        for (let step = 0; step < BALANCE.blowAwayTiles; step++) {
            const next = { x: landing.x + delta.x, y: landing.y + delta.y };
            const body = context.getEntityAt(next);
            if (body && body.stats.hp > 0) {
                struck = body;
                break;
            }
            if (!context.isWalkable(next) || !(context.isWalkableFor?.(target, next) ?? true)) {
                hitWall = true;
                break;
            }
            landing = next;
        }
        const blown = logLine('dungeon.log.combat.blown-away', { name: who(target) });
        context.addMessage(blown);
        if (landing.x !== target.position.x || landing.y !== target.position.y) {
            context.placeEntity?.(target, landing, { quiet: true });
        }
        const results: CombatResult[] = [];
        if (struck || hitWall) {
            results.push(this.landFlatHit(attacker, target, moveName, BALANCE.blowAwayDamage, moveData, context));
        }
        if (struck && !struck.isDecoy && !isCalmShopkeeper(struck)) {
            results.push(this.landFlatHit(attacker, struck, moveName, BALANCE.blowAwayDamage, moveData, context));
        }
        return { blown, results };
    }

    /**
     * Volt Switch (Gates to Infinity, Super Mystery Dungeon): "If there is a
     * teammate right behind the user, the user will switch positions with
     * the teammate." Behind is the tile opposite the way the move went (a
     * confused swing's rolled direction included), and a teammate is a body
     * on the user's own side: the leader, a recruit, an escort or a
     * teammate player for the party, another wild Pokémon for a wild one.
     * Never a decoy or the calm shopkeeper, and nobody is moved when the
     * user went down to its own move (Rough Skin, recoil). Ingrain holds
     * either body where it is. Hit or miss, and with nothing in front: the
     * move was used, which is what the swap follows. Nothing is drawn, so
     * the seeded stream keeps its shape.
     */
    private static switchWithTeammateBehind(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
    ): void {
        if (attacker.stats.hp <= 0) return;
        const ahead = dirToDelta(action.direction ?? attacker.direction);
        const behind = { x: attacker.position.x - ahead.x, y: attacker.position.y - ahead.y };
        const mate = context.getEntityAt(behind);
        if (!mate || mate === attacker || mate.stats.hp <= 0 || mate.isDecoy || mate.isPassive) return;
        if (isEnemy(mate) !== isEnemy(attacker)) return;
        const anchored = [attacker, mate].find(body => isRooted(body));
        if (anchored) {
            context.addMessage('dungeon.log.status.ingrain.anchored', { name: who(anchored) });
            return;
        }
        // Each has to be able to stand where the other does: a walker is never
        // traded into a swimmer's water, nor into a Ghost's wall.
        const stands = (body: DungeonEntity, on: DungeonEntity) => context.isWalkableFor?.(body, on.position) ?? true;
        if (!stands(attacker, mate) || !stands(mate, attacker)) return;
        if (!context.swapTeammates?.(attacker, mate)) return;
        context.addMessage('dungeon.log.combat.switched-places', { name: who(attacker), target: who(mate) });
    }

    /**
     * Relic Song (main series, from Black and White): "If the user is
     * Meloetta, it changes forme", Aria to Pirouette and back, each use.
     * Hit or miss, and with nobody in range: the move was used, which is
     * what the change follows. A user knocked out by its own move (Rough
     * Skin, Destiny Bond) stays as it fell. Only a party-side body changes
     * here (the leader, an ally); a wild or boss Meloetta stays in the
     * forme it spawned in, because nothing redraws an enemy's sprite or
     * keeps its forme yet (`changeForme` refuses it as well). Nothing is
     * drawn, so the seeded stream keeps its shape. A teammate player's
     * mirror is a player's body, even an opponent's in a spar (where it is
     * no ally): the floor host resolving its strike re-forms it
     * (`resolvePartyStrike`), and the engine's own `changeForme` refuses it.
     */
    private static switchBattleForme(attacker: DungeonEntity, moveName: string, context: TurnEngineContext): void {
        if (attacker.stats.hp <= 0 || (isEnemy(attacker) && !attacker.isRemotePeer)) return;
        const forme = formeAfterMove(
            { species: attacker.speciesName, formeSpecies: attacker.formeSpecies },
            moveName,
        );
        if (forme !== null) context.changeForme?.(attacker, forme);
    }

    /**
     * Gulp Missile (#6486, part 19; pmd-ability-effects.ts, "One-hit shields
     * and disguises"): Surf or Dive leaves a catch in the user's mouth, an
     * Arrokuda or a Pikachu by its HP (`abilityGulpCatch`), whatever the
     * move hit. Any holder keeps the catch (`EntityStats.gulpMissile`); a
     * team body also takes the catch's forme, through the engine's
     * `changeForme` (a teammate player's mirror through
     * `resolvePartyStrike`'s, which rides `self.forme` to its owner). No draw.
     */
    private static catchGulpMissile(attacker: DungeonEntity, moveName: string, context: TurnEngineContext): void {
        const caught = abilityGulpCatch(attacker, moveName);
        if (!caught) return;
        attacker.stats.gulpMissile = caught.forme;
        context.addMessage(caught.high ? 'dungeon.log.ability.gulp-arrokuda' : 'dungeon.log.ability.gulp-pikachu', {
            name: who(attacker),
            ability: caught.ability,
        });
        if (isEnemy(attacker) && !attacker.isRemotePeer) return;
        context.changeForme?.(attacker, caught.forme, true);
    }

    /**
     * Stance Change (#6486, part 18; pmd-ability-effects.ts, "Formes that
     * change mid-floor"): just before a use, Aegislash takes its Blade Forme
     * for a damaging move or its regular attack, and its Shield Forme for
     * King's Shield. Through the engine's `changeForme`, as Relic Song's
     * change, so only a party-side body changes (a teammate player's mirror
     * on the floor host through `resolvePartyStrike`'s). Nothing is drawn.
     */
    private static switchStance(attacker: DungeonEntity, action: EntityAction, context: TurnEngineContext): void {
        if (attacker.stats.hp <= 0 || (isEnemy(attacker) && !attacker.isRemotePeer)) return;
        const damaging = !action.moveName || strikesOnCast(action.moveName);
        const change = abilityStanceForme(attacker, action.moveName, damaging);
        if (change) context.changeForme?.(attacker, change.forme);
    }

    /**
     * Destiny Bond (EoS): damage `victim` takes from a move — a hit, its
     * recoil, a fixed number — is dealt to every body it has linked as well,
     * the same number, with its own line and its own faint. Only a move's
     * damage, because that resolves where the strike resolves: on a shared
     * floor, the floor host, which owns the linked enemies. Not passed on a
     * second time, so two links cannot feed each other.
     *
     * `also` is a body the floor's list leaves out that may still be linked:
     * the attacker, when it is a teammate's mirror the host is resolving for.
     */
    private static shareDestinyBond(
        victim: DungeonEntity,
        damage: number,
        context: TurnEngineContext,
        messages: LogLine[],
        also?: DungeonEntity,
    ): void {
        if (damage <= 0) return;
        for (const body of bondedOnFloor(victim, context, also)) {
            context.recordFatalDamage?.(body, { source: victim.speciesName, move: 'Destiny Bond', damage });
            body.stats.hp -= damage;
            messages.push(
                logLine('dungeon.log.status.destinyBond.shared', {
                    name: who(body),
                    source: who(victim),
                    amount: damage,
                }),
            );
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: body.id,
                damage,
                remainingHp: Math.max(0, body.stats.hp),
                visualDelayMs: 0,
            });
            context.noteBondShare?.(body, damage);
            this.enrageUnreported(body, context);
            if (body.stats.hp > 0) continue;
            if ((body.isPlayer || body.isAlly) && context.tryReviverIntercept?.(body)) continue;
            body.stats.hp = 0;
            messages.push(fainted(body));
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: body.id,
                defeatedBy: victim.id,
            });
        }
    }


    /**
     * Heal Block (EoS): "incapable of restoring HP". True when `target` holds
     * it, after saying so in `messages`; the caller then restores nothing.
     */
    private static refuseHeal(target: DungeonEntity, messages: LogLine[]): boolean {
        if (!isHealBlocked(target)) return false;
        messages.push(logLine('dungeon.log.status.healBlock.blocked', { name: who(target) }));
        return true;
    }

    /**
     * The guard on `target` that turns this move away (`guardAgainst`), or
     * `undefined`. A body never guards against its own move, and an Unseen
     * Fist holder's contact move (the regular attack counts: it is a blow)
     * goes through every guard but Max Guard (`abilityPassesGuard`), so the
     * guard neither turns it nor punishes it.
     */
    private static guardOn(
        target: DungeonEntity,
        attacker: DungeonEntity,
        move: PMDMove | null,
        context: TurnEngineContext,
    ): EntityStatus | undefined {
        if (target.id === attacker.id) return undefined;
        const guarding = guardAgainst(target, {
            category: move?.category ?? 'Physical',
            // The floor's reach (`liveMoveReach`): a spread Expanding Force
            // is wide-ranging, a dashing Grassy Glide comes from two tiles.
            range: move ? liveMoveReach(move.name, move, attacker, context).range : 'front-1',
            distance: chebyshev(attacker.position, target.position),
        });
        if (!guarding) return undefined;
        // Feint and Shadow Force (EoS): no guard stops them (`breaksGuard`).
        if (move && getMoveMechanics(move.name).breaksGuard) return undefined;
        const contact = !move || !!pmdGenerations.get(9).moves.get(move.name)?.flags.contact;
        return abilityPassesGuard(attacker, contact, guarding.data?.moveName) ? undefined : guarding;
    }

    /**
     * A shield's punishment (doc 83 §3.14): the move that laid the guard
     * (`data.moveName`) names it, and it lands on an attacker whose CONTACT
     * move the guard just turned away. A status or a stage (in steps, doc 83
     * §4.9) goes through the engine's own paths (Mist, Clear Body and the immunities still apply);
     * Spiky Shield's share of max HP is dealt the way Rough Skin's is. Draws
     * only what those paths draw (a status's duration).
     */
    private static punishContact(
        attacker: DungeonEntity,
        holder: DungeonEntity,
        guarding: EntityStatus,
        moveName: string,
        context: TurnEngineContext,
    ): void {
        const shieldName = guarding.data?.moveName;
        const punish = shieldName ? getMoveMechanics(shieldName).guard?.punish : undefined;
        if (!punish || attacker.stats.hp <= 0) return;
        if (!pmdGenerations.get(9).moves.get(moveName)?.flags.contact) return;
        if (punish.status) context.applyStatusToEntity?.(attacker, punish.status, holder);
        if (punish.boosts) {
            const messages: LogLine[] = [];
            this.applyStageSteps(context, attacker, punish.boosts, messages, holder);
            for (const line of messages) context.addMessage(line);
        }
        if (punish.maxHpShare) {
            const [numerator, denominator] = punish.maxHpShare;
            const amount = Math.max(1, Math.floor((attacker.stats.maxHp * numerator) / denominator));
            context.recordFatalDamage?.(attacker, {
                source: holder.speciesName,
                move: DEFEAT_SOURCE.contact,
                damage: amount,
            });
            attacker.stats.hp = Math.max(0, attacker.stats.hp - amount);
            context.addMessage('dungeon.log.combat.guard-hurt', {
                name: who(attacker),
                source: who(holder),
                move: shieldName ?? '',
            });
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: attacker.id,
                damage: amount,
                remainingHp: attacker.stats.hp,
                visualDelayMs: 0,
            });
            if (attacker.stats.hp <= 0) {
                emitCombat(context, AppEvents.ENTITY_DEFEATED, { entityId: attacker.id, defeatedBy: holder.id });
            }
            this.enrageUnreported(attacker, context);
        }
    }

    /**
     * EoS's guard odds (doc 83 §3.14): a guard that starts a chain lands at
     * `BALANCE.protectBaseChance` (Explorers' 75%), and each guard in a row
     * before it multiplies that by `BALANCE.protectConsecutiveDecay`. A
     * failure resets the chain (mainline rule), so spam self-corrects.
     *
     * The chain is EoS's "the user's most recently used move was Protect or
     * a move that evades enemies' attacks": it holds only while the move
     * cast before this one was a chain guard too (Protect, Detect, Endure,
     * a shield, a team guard). Letting `protectStreakResetTurns` pass
     * without a guard attempt forgets it as well, this game's addition. A
     * `first` guard (Mat Block) fails outright inside a chain.
     *
     * Always draws exactly one roll, even when the odds are 0 or 1: the
     * seeded stream must not fork on per-entity state, or a replay diverges
     * the first time somebody guards.
     */
    private static rollProtectGuard(
        attacker: DungeonEntity,
        context: TurnEngineContext,
        guard: MoveGuard,
        previousMove: string | undefined,
    ): boolean {
        const turn = context.getTurnNumber();
        const record = attacker.stats.protectGuard;
        // `elapsed < 0` is the clock having gone backwards — a new run, or a
        // quicksave restored onto stats that outlived their turn counter. A
        // stale streak must not follow a Pokémon into a floor it never
        // guarded on, so anything but a real 0..reset gap starts fresh.
        const elapsed = record ? turn - record.lastTurn : Infinity;
        const chained = !!previousMove && getMoveMechanics(previousMove).guard !== null;
        const streak =
            record && chained && elapsed >= 0 && elapsed <= BALANCE.protectStreakResetTurns ? record.streak : 0;
        const odds =
            guard.odds === 'first' && streak > 0
                ? 0
                : BALANCE.protectBaseChance * Math.pow(BALANCE.protectConsecutiveDecay, streak);
        const success = chance(odds);
        attacker.stats.protectGuard = { streak: success ? streak + 1 : 0, lastTurn: turn };
        return success;
    }

    /**
     * Move an entity one speed LEVEL (the turn engine's actions-per-turn
     * scale: 0.5 slowed / 1 / 2 / 3 / 4). The ONE implementation — both
     * local resolution and MP replication step through here, otherwise a
     * peer's String Shot slows the enemy on their screen but not on the
     * host's, where enemy turn-skipping is actually decided.
     *
     * Every step is TIMED (`travel-speed.ts`, owner playtest 2026-10-06):
     * it carries its own counter and wears off on the holder's clock.
     * Returns the sign of what landed (0 when already at the bound).
     */
    private static stepTravelSpeed(
        target: DungeonEntity,
        direction: -1 | 1,
        messages: LogLine[],
    ): number {
        const level = target.stats.travelSpeed ?? 1;
        const landed = addTimedTravelSpeed(target.stats, direction);
        if (landed === 0) {
            messages.push(
                logLine(
                    direction < 0
                        ? 'dungeon.log.combat.speed-floor'
                        : 'dungeon.log.combat.speed-ceiling',
                    { name: who(target) },
                ),
            );
            return 0;
        }
        const next = target.stats.travelSpeed;
        if (next > level) void target.playSpeedUpAnim?.();
        messages.push(
            logLine(
                next === 0.5 && level !== 0.5
                    ? 'dungeon.log.combat.speed-halved'
                    : landed < 0
                      ? 'dungeon.log.combat.speed-down'
                      : 'dungeon.log.combat.speed-up',
                { name: who(target) },
            ),
        );
        return landed;
    }

    /**
     * Apply pre-clamped PMD stat-stage deltas (replicated from a peer/host).
     *
     * Returns what it ACTUALLY applied — the clamp at 0/20 and the travel
     * speed floor/ceiling both mean the asked-for delta and the landed one
     * differ, and a caller that has to put the change on the wire (a trap
     * report, doc 30 §1.2) has to send the landed one or the receiving copy
     * drifts by the difference.
     */
    static applyStatStageDeltas(
        target: DungeonEntity,
        deltas: Record<string, number>,
        messages: LogLine[],
        context?: TurnEngineContext,
    ): Record<string, number> {
        const applied: Record<string, number> = {};
        for (const [key, delta] of Object.entries(deltas)) {
            // Speed replicates as a LEVEL step, not a 0–20 stage (see
            // stepTravelSpeed) — the old stage write here was exactly the
            // "slows work on my screen only" MP bug.
            if (key === 'speed') {
                const step = this.stepTravelSpeed(target, delta < 0 ? -1 : 1, messages);
                if (step !== 0) applied['speed'] = step;
                continue;
            }
            const stageKey = key as keyof DungeonEntity['stats']['statStages'];
            const oldStage = target.stats.statStages[stageKey];
            if (oldStage === undefined) continue;
            const newStage = Math.max(0, Math.min(20, oldStage + delta));
            target.stats.statStages[stageKey] = newStage;
            if (newStage !== oldStage) applied[stageKey] = newStage - oldStage;
            messages.push(
                logLine(delta > 0 ? 'dungeon.log.stat.rose' : 'dungeon.log.stat.fell', {
                    name: who(target),
                    stat: statLabel(key),
                }),
            );
        }
        // A replicated change is still a change the player should SEE — the
        // arrows pop on a peer's screen too (doc 30 §3.1), with the hit that
        // made it when `context` plays one (doc 55 §4.5).
        if (context) showStageArrows(context, target, applied);
        else if (Object.keys(applied).length > 0) target.showStatStageChange?.(applied);
        noteStageRaises(context, target, applied);
        return applied;
    }

    /**
     * Resolve damage against a single target.
     */
    /** Everybody standing on the floor, both sides — Damp's presence check. */
    private static everyoneOnFloor(context: TurnEngineContext): DungeonEntity[] {
        const leader = context.getTeamLeader?.();
        return [
            ...(leader ? [leader] : []),
            ...(context.getAllAllies?.() ?? []),
            ...(context.getAllEnemies?.() ?? []),
        ];
    }

    /**
     * Bodyguard IQ: if `target` is a cornered ally (HP ≤ BODYGUARD_HP_FRACTION of
     * max) and a living SAME-SIDE ally on an adjacent tile holds Bodyguard, that
     * ally intercepts the hit. The attacker's own side never triggers it (a foe
     * can't bodyguard your target). Returns the interceptor, else the original.
     */
    private static redirectBodyguard(
        target: DungeonEntity,
        attacker: DungeonEntity,
        context: TurnEngineContext,
    ): DungeonEntity {
        if (target.stats.hp > Math.ceil(target.stats.maxHp * BODYGUARD_HP_FRACTION)) return target;
        const targetIsTeam = target.isPlayer || target.isAlly;
        // A foe attacking one of your side can be intercepted; a same-side hit
        // (confused friendly fire aside) isn't the Bodyguard case.
        if ((attacker.isPlayer || attacker.isAlly) === targetIsTeam) return target;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const guard = context.getEntityAt({
                    x: target.position.x + dx,
                    y: target.position.y + dy,
                });
                if (
                    guard &&
                    guard.id !== target.id &&
                    guard.stats.hp > 0 &&
                    (guard.isPlayer || guard.isAlly) === targetIsTeam &&
                    iqBodyguard(guard)
                ) {
                    context.addMessage('dungeon.log.combat.shielded', {
                        name: who(guard),
                        target: who(target),
                    });
                    return guard;
                }
            }
        }
        return target;
    }

    /**
     * "X used Y on Z", for one target of a strike. Includes the range for a
     * non-melee hit. The regular attack is never announced by move name: it
     * borrows Tackle's numbers, but to the player it is just a swing.
     */
    private static announceLine(
        attacker: DungeonEntity,
        moveName: string,
        target: DungeonEntity,
        isRegularAttack: boolean,
    ): LogLine {
        if (isRegularAttack) {
            return logLine('dungeon.log.combat.attacked', {
                level: attacker.stats.level,
                name: who(attacker),
                targetLevel: target.stats.level,
                target: who(target),
            });
        }
        const dist = chebyshev(attacker.position, target.position);
        if (dist > 1) {
            return logLine('dungeon.log.combat.used-move-on-ranged', {
                level: attacker.stats.level,
                name: who(attacker),
                move: moveName,
                targetLevel: target.stats.level,
                target: who(target),
                distance: dist,
            });
        }
        return usedMoveOn(attacker, moveName, target);
    }

    /**
     * What one rolled number takes off `target` once every balance layer has
     * had its say (`landedDamage`): a burn, the enemy tuning knob, the
     * target's screens, the floor's conditions. The landed hit reads it, and
     * so does a missed crash move's would-be hit (`crashOnMiss`).
     */
    private static landOn(
        attacker: DungeonEntity,
        target: DungeonEntity,
        move: PMDMove | null,
        moveName: string,
        context: TurnEngineContext,
        use: StrikeUse,
        roll: number,
        flat: boolean,
        conditions: StrikeMoveType['conditions'],
        effectType: StrikeMoveType['effectType'],
    ): LandedDamage & { readonly screenScalar: number } {
        // A burned attacker's hit is cut, physical or special (any side),
        // except a Guts holder's (`burnWeakens`).
        const burnWeakened = burnWeakens(attacker, move);

        // Enemy tuning layer (balance.config.ts): enemy → player/ally hits
        // only. Sparring (doc 25 §4) makes an opposing peer's mirror read as
        // hostile, so both halves of that test are pinned to what they
        // actually mean rather than to the faction flags alone:
        //  - a remote peer is never an "enemy" for tuning. enemyDamageScalar
        //    is a difficulty knob for the AI; running player-vs-player
        //    damage through it would silently rescale every spar.
        //  - a remote peer is always player-SIDE, whichever team they are
        //    on, so an enemy that does swing at a fighter in a hazard arena
        //    is tuned exactly as it is in co-op.
        // In a run with no teams every mirror is already an ally, so neither
        // clause changes a single co-op number.
        // The Colosseum's two sides are equals (doc 64 §3.2): no tuning at all.
        const attackerIsEnemy =
            context.neutralSides !== true && isEnemy(attacker) && attacker.isRemotePeer !== true;
        const targetIsPlayerSide =
            target.isPlayer || target.isAlly || target.isRemotePeer === true;

        // Reflect / Light Screen (doc 30 §1.1): the TARGET's own screen
        // halves the matching category, after the enemy tuning layer. An
        // Infiltrator attacker passes it.
        const screenScalar = flat ? 1 : screenScalarFor(target, move?.category, attacker);
        // The floor conditions' factor (dungeon moves 2/2: the sports, the
        // terrains) and Me First's boost, on the same landed number. Exactly
        // 1 on a floor without them, so the arithmetic below is unchanged.
        const floorScalar = flat
            ? 1
            : floorConditionDamageScale(conditions, effectType, moveName, attacker, target) * (use.damageScale ?? 1);
        // Wide Open (Glaive Rush, doc 83 §3.11): a strike on the holder
        // deals double. A fixed number is the effect, so it stays as it is.
        const wideOpenScalar = flat ? 1 : wideOpenScalarFor(target);
        // The bag's exclusive items (doc 88 §8 EX-6a): the attacker's damage
        // dealt and the target's damage taken of this category. 1 without
        // them; a flat hit is left alone, as by every layer here. The second
        // and a screen never go under half together (`landedDamage`).
        const bagDealtScalar = flat ? 1 : exclusiveDamageDealtScalar(attacker, target);
        const bagTakenScalar = flat ? 1 : exclusiveDamageTakenScalar(target, move?.category);

        // The layers themselves are `landedDamage` (landed-damage.ts), the
        // arithmetic the wiki's damage calculator runs too.
        const landed = landedDamage(roll, {
            flat,
            burnWeakened,
            enemyTuning: attackerIsEnemy && targetIsPlayerSide
                ? {
                      // The floor's reach: a dashing Grassy Glide is not melee.
                      range: move ? liveMoveReach(moveName, move, attacker, context).range : 'front-1',
                      isBoss: attacker.isBoss,
                      bossDamageScale: attacker.bossDamageScale,
                      isRaidBoss: attacker.isRaidBoss,
                      attackerLevel: attacker.stats.level,
                      attackerHpFraction:
                          attacker.stats.maxHp > 0
                              ? attacker.stats.hp / attacker.stats.maxHp
                              : 1,
                  }
                : null,
            screenScalar,
            floorScalar,
            wideOpenScalar,
            bagDealtScalar,
            bagTakenScalar,
            iqDealtScalar: iqDamageDealtScalar(attacker, target),
        });
        return { ...landed, screenScalar };
    }

    /**
     * Crash damage (doc 83 §3.7, `mechanics.crash`): a missed Jump Kick or
     * High Jump Kick hurts its user by a share (half) of the damage the
     * strike would have dealt, at least 1, as EoS's `DoMoveJumpKick` and
     * `DoMoveHiJumpKick` do.
     *
     * The would-be hit is this strike against this target with no crit, no
     * Huge Power and the MIDDLE damage roll, through every balance layer a
     * landed hit goes through (`landOn`). None of those is drawn: a miss has
     * always cost the seeded stream the accuracy draw alone, and still does.
     * It is never more than the target had to lose (the owner's ruling of
     * 2026-12-10, made for recoil while recoil was still a share of the
     * damage dealt), so a kick that would have overkilled a
     * nearly fainted foe crashes for half of that foe's HP. A target the
     * move cannot touch (a Ghost) would have taken nothing, which still
     * costs the 1.
     *
     * Magic Guard holds it off, as it holds off recoil; Rock Head does not
     * (it refuses recoil, and a crash is not recoil). It can faint the
     * user, which the turn engine's dead-sweep handles like a recoil KO.
     */
    private static crashOnMiss(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        move: PMDMove,
        context: TurnEngineContext,
        use: StrikeUse,
        share: DamageFraction,
    ): void {
        if (attacker.stats.hp <= 0 || abilityBlocksIndirectDamage(attacker)) return;
        const setDamage = setDamageOf(attacker);
        const { conditions, effectType } = strikeMoveType(attacker, move, context, setDamage !== null);
        let wouldBe: PMDDamageResult;
        try {
            wouldBe = setDamage !== null
                ? setDamageResult(setDamage)
                : calculatePMDDamage(strikeSpeciesOf(attacker), strikeSpeciesOf(target), moveName, {
                      ...strikeDamageContext(attacker, target, moveName, use, context, false),
                      powerAbilityFired: false,
                  });
        } catch (error) {
            console.error(`[Combat] ${attacker.speciesName}'s ${moveName} → ${target.speciesName}: crash damage calc failed`, error);
            if (error instanceof MovePowerError && isDevMode()) throw error;
            wouldBe = placeholderDamage(attacker, moveName);
        }
        const rule = moveDamageRule(move.id);
        const flat = rule === 'fixed' || rule === 'ohko' || setDamage !== null;
        const rolls = wouldBe.damageRolls;
        const roll = rolls[Math.floor(rolls.length / 2)] ?? 0;
        const landed = this.landOn(attacker, target, move, moveName, context, use, roll, flat, conditions, effectType);
        const wouldHaveDealt = Math.min(Math.max(0, landed.landed), Math.max(0, target.stats.hp));
        const damage = Math.max(1, Math.floor((wouldHaveDealt * share[0]) / share[1]));

        context.recordFatalDamage?.(attacker, { source: DEFEAT_SOURCE.crash, move: moveName, damage });
        attacker.stats.hp = Math.max(0, attacker.stats.hp - damage);
        context.addMessage('dungeon.log.combat.crashed', { name: who(attacker), amount: damage });
        // Destiny Bond counts it, as it counts recoil.
        const shared: LogLine[] = [];
        this.shareDestinyBond(attacker, damage, context, shared);
        for (const line of shared) context.addMessage(line);
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: attacker.id,
            damage,
            remainingHp: attacker.stats.hp,
            visualDelayMs: 0,
        });
        if (attacker.stats.hp <= 0) {
            context.addMessage(fainted(attacker));
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: attacker.id,
                defeatedBy: attacker.id,
            });
        }
        this.enrageUnreported(attacker, context);
    }

    private static resolveSingleTarget(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        /** This is the typeless regular attack wearing Tackle's stats. */
        typeless = false,
        /** Linked-move accuracy tax (doc 30 §1.6); absent = an ordinary cast. */
        accuracyScale = 1,
        /** What this use settled once for all its targets (`resolveStrike`). */
        use: StrikeUse = {},
    ): CombatResult {
        // Mold Breaker, or a move that ignores abilities (Moongeist Beam):
        // the target's abilities are off for the whole of this strike
        // (absorbs, Sturdy, Wonder Guard, Soundproof, the on-hit reactions, a
        // status immunity), and back on the moment it returns.
        const hpBefore = target.stats.hp;
        // What Spectral Thief took off the target (`stealRaisedStages`). It
        // goes on whichever result the strike ends in, here rather than at
        // each of the strike's returns, so a hit a shield or an absorber
        // turns away after the theft still carries it to every copy.
        const stolen: Record<string, number> = {};
        const result = withAbilitiesSuppressed(
            attacker,
            target,
            () => this.resolveSingleTargetUnbroken(attacker, target, moveName, context, typeless, accuracyScale, use, stolen),
            typeless ? undefined : moveName,
        );
        if (Object.keys(stolen).length > 0) {
            result.boostDeltas ??= {};
            addDeltas(result.boostDeltas, stolen);
        }
        // Emergency Exit / Wimp Out: read once the strike is over, outside
        // the suppression, because Mold Breaker does not stop them in the
        // main series either.
        if (result.hit && !result.targetDefeated) this.pinchWarp(target, hpBefore, context);
        // The lake trio's Robes (doc 88 §8 EX-6c), once the strike is over too.
        if (result.warpedBy) this.itemWarp(target, result.warpedBy, context);
        // Innards Out (#6486, part 9): read here for the same reason, and
        // because only here is the HP the knockout took known.
        if (result.hit && result.targetDefeated) this.innardsOut(target, attacker, hpBefore, context);
        return result;
    }

    /**
     * Innards Out (#6486, part 9): the strike that knocked `holder` out
     * costs its user the HP the hit took (`abilityInnardsOut`: what the
     * holder had before it). It can fell the attacker, which the turn
     * engine's dead-sweep settles as it does Liquid Ooze or recoil; a party
     * member's mirror takes it as its own HP loss, which the strike's
     * `self` carries back to its owner. No draw.
     */
    private static innardsOut(
        holder: DungeonEntity,
        attacker: DungeonEntity,
        hpBefore: number,
        context: TurnEngineContext,
    ): void {
        const innards = abilityInnardsOut(holder, attacker, hpBefore);
        if (!innards) return;
        const damage = innards.damage;
        context.recordFatalDamage?.(attacker, { source: holder.speciesName, move: innards.ability, damage });
        attacker.stats.hp = Math.max(0, attacker.stats.hp - damage);
        context.addMessage('dungeon.log.ability.innards-out', {
            name: who(attacker),
            source: who(holder),
            ability: innards.ability,
        });
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: attacker.id,
            damage,
            remainingHp: attacker.stats.hp,
            visualDelayMs: 0,
        });
        if (attacker.stats.hp <= 0) {
            context.addMessage(fainted(attacker));
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: attacker.id,
                defeatedBy: holder.id,
            });
        }
        this.enrageUnreported(attacker, context);
    }

    /**
     * Emergency Exit / Wimp Out (#6486, part 7): the first hit on a floor
     * that takes the holder to half its HP or less warps it away, through
     * `warpEntity` (the Warp Trap's path: Suction Cups and Ingrain hold it,
     * and a floor host announces a warped foe to its puppets). A context
     * with no warp (the Colosseum's pit) leaves the ability a dungeon rule:
     * nothing fires and nothing is marked. The warp's draw is behind the
     * ability's gate, so no other body's stream moves.
     */
    private static pinchWarp(target: DungeonEntity, hpBefore: number, context: TurnEngineContext): void {
        if (!context.warpEntity) return;
        const ability = abilityPinchWarp(target, hpBefore);
        if (!ability) return;
        target.stats.pinchWarped = true;
        const warped = context.warpEntity(target);
        context.addMessage(warped ? 'dungeon.log.ability.pinch-warp' : 'dungeon.log.ability.pinch-warp-held', {
            name: who(target),
            ability,
        });
    }

    /**
     * The lake trio's Robes (doc 88 §8 EX-6c, `lowHpWarp`): the roll is made
     * (`answerStruckHolder`), so `target` leaves by the Warp Trap's path, as
     * `pinchWarp` does, the leader included, as in EoS. A teammate's mirror
     * stays: its owner picks the tile (`ReplicatedHit.warp`), and the line
     * here is what every screen reads in the strike's log.
     */
    private static itemWarp(target: DungeonEntity, item: string, context: TurnEngineContext): void {
        const warped = target.isRemotePeer === true || (context.warpEntity?.(target) ?? false);
        context.addMessage(warped ? 'dungeon.log.ability.pinch-warp' : 'dungeon.log.ability.pinch-warp-held', {
            name: who(target),
            ability: item,
        });
    }

    /**
     * Free to answer a hit or to bounce a move (doc 88 §8 EX-6c), as EoS asks
     * (`ov29_02300D50`): not one whose turn a status takes (asleep, frozen,
     * petrified, cringing, paused), nor paralyzed, infatuated or midway
     * through a two-turn move. A hold does not stop it: this game keeps
     * EoS's Wrap, which does, and its Shadow Hold, which does not, as one
     * status.
     */
    private static freeToReact(holder: DungeonEntity): boolean {
        return (
            !holder.stats.charging &&
            !losesTurnOutright(holder) &&
            !hasStatus(holder, 'paralysis') &&
            !hasStatus(holder, 'infatuation')
        );
    }

    /**
     * The bag item that turns `moveName` back on `attacker` (doc 88 §8 EX-6c),
     * by name, or undefined. Both answer only a user within one tile, as in
     * EoS (`ExecuteMoveEffect`), and every test that needs no draw comes
     * first, so nobody without one of the two items draws.
     *  - Rainbow Veil (`statusReflect`): a status move the dex marks
     *    `reflectable`, Magic Coat's list, whoever aimed it.
     *  - Chatot Scarf (`moveReflect`): any move of a foe's but one that takes
     *    two turns, while the holder is free to act.
     */
    private static itemTurnsMove(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        move: PMDMove,
        context: TurnEngineContext,
    ): string | undefined {
        const veil = exclusiveItemOfKind(target.stats, 'statusReflect');
        const scarf = exclusiveItemOfKind(target.stats, 'moveReflect');
        if ((!veil && !scarf) || chebyshev(attacker.position, target.position) > 1) return undefined;
        const dex = pmdGenerations.get(9).moves.get(moveName);
        if (
            veil &&
            move.category === 'Status' &&
            isAimedStatusMove(dex) &&
            dex?.flags.reflectable &&
            chance(BALANCE.exclusiveItems.statusBounceChance)
        ) {
            return veil;
        }
        const twoTurns = getMoveMechanics(moveName).charge && !weatherSkipsCharge(moveName, context.getWeather?.());
        if (
            scarf &&
            areHostile(attacker, target) &&
            !twoTurns &&
            this.freeToReact(target) &&
            chance(BALANCE.exclusiveItems.moveBounceChance)
        ) {
            return scarf;
        }
        return undefined;
    }

    /**
     * Pep Sash and the five like it (doc 88 §8 EX-6c, `xpOnDamage`): Exp.
     * Points for a hit that took HP and left the holder standing. Joy
     * Ribbon's payment, but a flat amount a hit. A teammate's mirror is paid
     * on its owner's game (`applyReplicatedHit`). No draw.
     */
    private static earnFromHit(target: DungeonEntity, hpLost: number, messages: LogLine[], context: TurnEngineContext): void {
        const pay = exclusiveXpOnDamage(target.stats);
        if (!pay || hpLost <= 0 || target.stats.hp <= 0 || target.isRemotePeer || context.isXpDisabled?.()) return;
        target.stats.xp = xpTotal(target.stats.level, target.stats.xp) + pay.amount;
        messages.push(logLine('dungeon.log.item.exclusive-exp', { name: who(target), item: pay.name, amount: pay.amount }));
    }

    /**
     * Wind Rider (#6486, part 8): the stat changes a holder makes when its
     * immunity turns `moveName` away (`abilityStatChangesOnTurnedMove`),
     * applied through the move stage path with the holder as their source.
     * Returns the deltas that landed, for the result to carry to the other
     * copies. No draw.
     */
    private static statChangesOnTurnedMove(
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): Record<string, number> {
        const changes = abilityStatChangesOnTurnedMove(target, pmdGenerations.get(9).moves.get(moveName)?.flags);
        const landed: Record<string, number> = {};
        for (const change of changes) {
            const lines: LogLine[] = [logLine('dungeon.log.ability.hit-stats', { name: who(target), ability: change.ability })];
            addDeltas(landed, this.applyStatStages(context, target, change.stages, lines, target));
            for (const line of lines) context.addMessage(line);
        }
        return landed;
    }

    private static resolveSingleTargetUnbroken(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        typeless: boolean,
        accuracyScale: number,
        use: StrikeUse,
        /** Filled with the stages Spectral Thief takes off the target. */
        stolen: Record<string, number>,
    ): CombatResult {
        const messages: LogLine[] = [];

        // Roll for accuracy
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            move = null;
        }
        // Read before the hit settles: what it does (a sky, a type) must not
        // change what it is drawn as.
        const vfx = moveVfx(attacker, move, context);

        // Protect and the team guards (doc 30 §1.1, doc 83 §3.14): no damage
        // and no status FROM MOVES of the kind the guard holds. Checked
        // BEFORE the accuracy roll — a guard is not a dodge, so it holds
        // against sure-hit moves too, and the attacker's Practice Swinger
        // must not read a blocked swing as a whiff it can profit from.
        // One chokepoint for damage and status alike: status moves resolve
        // through here as well, and the secondaries never get reached.
        const guarding = this.guardOn(target, attacker, move, context);
        if (guarding) {
            const blocked = move?.category === 'Status'
                ? statusUnaffectedMessage(target)
                : logLine('dungeon.log.combat.protected', { name: who(target) });
            context.addMessage(blocked);
            this.punishContact(attacker, target, guarding, moveName, context);
            return {
                hit: false,
                damage: 0,
                messages: [blocked],
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Armor Tail, Dazzling, Queenly Majesty: a quick move a foe aims at
        // the holder or a teammate near it is turned away, beside the guards
        // and for their reasons (before the accuracy roll, never a miss to
        // profit from, nothing drawn). Prankster's quickened status move does
        // nothing to a Dark-type foe here too.
        const quickTurned = typeless
            ? undefined
            : abilityTurnsQuickMove(attacker, target, moveName, context.getFloorBodies?.() ?? []);
        if (quickTurned) {
            const blocked = quickTurned.kind === 'dark'
                ? logLine('dungeon.log.ability.quick-move-dark', {
                      name: who(target),
                      source: who(attacker),
                      ability: quickTurned.ability,
                      move: moveName,
                  })
                : logLine('dungeon.log.ability.quick-move-turned', {
                      name: who(target),
                      source: who(quickTurned.holder),
                      ability: quickTurned.ability,
                      move: moveName,
                  });
            context.addMessage(blocked);
            return {
                hit: false,
                damage: 0,
                messages: [blocked],
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Soundproof: a sound move simply does not reach the holder. Placed
        // beside Protect rather than at the damage step, and for the same
        // reason — it has to hold against a status move (Sing, Growl,
        // Screech are all sound) and against a sure-hit one, and it must not
        // read to the attacker as a miss it can profit from.
        if (
            target.id !== attacker.id &&
            !typeless &&
            abilityBlocksMoveFlag(target, pmdGenerations.get(9).moves.get(moveName)?.flags)
        ) {
            const blocked = logLine('dungeon.log.ability.blocked-move', {
                name: who(target),
                ability: abilityNamed(target, 'moveFlagImmunity'),
                move: moveName,
            });
            context.addMessage(blocked);
            // Wind Rider: the wind move it turned away raises its Attack.
            const raised = this.statChangesOnTurnedMove(target, moveName, context);
            return {
                hit: false,
                damage: 0,
                messages: [blocked],
                targetDefeated: false,
                targetId: target.id,
                ...(Object.keys(raised).length > 0 ? { boostDeltas: raised } : {}),
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Good as Gold and Magic Bounce: a status move another Pokémon aims
        // at the holder fails, or lands on its user instead. Beside
        // Soundproof and for its reasons: before the accuracy roll, so it
        // holds against a sure hit and is never a miss to profit from. The
        // bounce resolves the same move from the holder at the user, all of
        // it (accuracy, Protect, the user's own abilities), and a bounced
        // move is not bounced again (`StrikeUse.bounced`). Draws nothing
        // unless the holder is there to turn it.
        if (!typeless && target.id !== attacker.id && move?.category === 'Status') {
            const turned = abilityTurnsStatusMove(target, pmdGenerations.get(9).moves.get(moveName), use.bounced);
            if (turned?.kind === 'block') {
                const blocked = logLine('dungeon.log.ability.blocked-move', {
                    name: who(target),
                    ability: turned.ability,
                    move: moveName,
                });
                context.addMessage(blocked);
                return {
                    hit: false,
                    damage: 0,
                    messages: [blocked],
                    targetDefeated: false,
                    targetId: target.id,
                    ...vfx,
                    attackerPosition: { ...attacker.position },
                    targetPosition: { ...target.position },
                };
            }
            if (turned?.kind === 'bounce') {
                const bounced = logLine('dungeon.log.ability.bounced', {
                    name: who(target),
                    ability: turned.ability,
                    move: moveName,
                });
                context.addMessage(bounced);
                const back = this.resolveSingleTarget(target, attacker, moveName, context, false, 1, {
                    ...use,
                    bounced: true,
                });
                return { ...back, messages: [bounced, ...back.messages] };
            }
        }

        // Rainbow Veil and Chatot Scarf (doc 88 §8 EX-6c), beside Magic Bounce
        // and by its rules. A status move goes back as Magic Bounce sends it.
        // A damaging one lands on its user with the user's own numbers, as in
        // EoS, which only changes whom the move hits.
        if (!typeless && !use.bounced && move && target.id !== attacker.id) {
            const item = this.itemTurnsMove(attacker, target, moveName, move, context);
            if (item) {
                const bounced = logLine('dungeon.log.ability.bounced', { name: who(target), ability: item, move: moveName });
                context.addMessage(bounced);
                const from = move.category === 'Status' ? target : attacker;
                const back = this.resolveSingleTarget(from, attacker, moveName, context, false, 1, { ...use, bounced: true });
                return { ...back, messages: [bounced, ...back.messages] };
            }
        }

        // Pollen Puff on a teammate (`allyHeal`, move-rules/ally-heal.ts): a
        // heal, never a hit. After the guards (a Protect or a Bulletproof
        // holds it off, as in the main series) and before the accuracy roll,
        // so a teammate is never missed. Confusion does not turn it on a
        // friend: a confused swing that lands on one heals it all the same.
        const allyHeal = typeless ? null : getMoveMechanics(moveName).allyHeal;
        if (allyHeal !== null && target.id !== attacker.id && isEnemy(target) === isEnemy(attacker)) {
            return this.resolveGiftHeal(attacker, target, move, context, allyHeal);
        }

        // Telepathy: a teammate's damaging move or regular attack passes the
        // holder by (an Earthquake beside it, an Explosion, a confused
        // swing). Before the accuracy roll, beside the guards, so it is
        // never a miss and draws nothing; a Mold Breaker teammate still
        // lands (`withAbilitiesSuppressed` has the holder's ability off).
        if ((typeless || move?.category !== 'Status') && abilityAvoidsTeammate(attacker, target)) {
            return this.avoidedByTelepathy(attacker, target, move, context);
        }

        // A one-hit KO has no effect on a boss or on a higher level (doc 83
        // §4.5), nor a Dream Eater on a target that is awake, nor a Captivate
        // on one that is not of the opposite gender (§3.18). Poltergeist,
        // Synchronoise and Sky Drop fail on the targets `moveFailsOn` names.
        // Said before the accuracy roll, so the refusal draws nothing and
        // reads as what it is, not as a miss.
        const weather = context.getWeather?.();
        const ownAccuracy = typeless
            ? (move?.accuracy ?? 100)
            : targetSparedBy(moveName, attacker, target)
              ? null
              : strikeMoveAccuracy(move, attacker, target, weather, use);
        if (ownAccuracy === null) {
            const refused = !typeless && moveFailsOn(moveName, attacker, target)
                ? logLine('dungeon.log.combat.failed')
                : noEffect(target);
            context.addMessage(refused);
            return {
                hit: false,
                damage: 0,
                messages: [refused],
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
                typeEffectiveness: 0,
            };
        }

        // A linked chain taxes every cast in it. Scaling the move's OWN
        // accuracy keeps a PMD sure-hit (accuracy 0) sure — see
        // `EntityAction.accuracyScale`.
        const moveAccuracy = ownAccuracy * accuracyScale;
        if (!this.checkAccuracy(moveAccuracy, attacker, target, weather, typeless ? undefined : move?.id, context)) {
            const missMsg = typeless
                ? logLine('dungeon.log.combat.missed-attack', {
                      name: who(attacker),
                      target: who(target),
                  })
                : logLine('dungeon.log.combat.missed', {
                      name: who(attacker),
                      move: moveName,
                      target: who(target),
                  });
            context.addMessage(missMsg);
            // Practice Swinger IQ: a whiff pumps the holder's offenses briefly.
            applyPracticeSwingerOnMiss(attacker);
            // Wary Fighter IQ: flag the miss so the AI backs off next turn.
            if (iqWaryFighter(attacker)) attacker.stats.waryRetreat = true;
            // Jump Kick and High Jump Kick crash (doc 83 §3.7).
            const crash = typeless ? null : getMoveMechanics(moveName).crash;
            if (crash && move) this.crashOnMiss(attacker, target, moveName, move, context, use, crash);
            return {
                hit: false,
                damage: 0,
                messages: [missMsg],
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Status moves: apply stat changes instead of damage
        if (move?.category === 'Status') {
            return this.resolveStatusEffect(attacker, target, moveName, move, context);
        }

        // Intimidator IQ: a chance to fully stop an incoming close-up (melee,
        // front-1) attack. `iqIntimidator` gates the RNG so non-holders draw
        // none; runs wherever the attack resolves (host-authoritative in MP).
        if (
            (move ? liveMoveReach(moveName, move, attacker, context).range : 'front-1') === 'front-1' &&
            iqIntimidator(target) &&
            chance(INTIMIDATOR_CHANCE)
        ) {
            const blockMsg = logLine('dungeon.log.combat.intercepted', {
                name: who(target),
            });
            context.addMessage(blockMsg);
            return {
                hit: false,
                damage: 0,
                messages: [blockMsg],
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        const rule = move ? moveDamageRule(move.id) : undefined;

        // Present's other gift: the target is HEALED, not hit. After every
        // guard and the accuracy roll, as a damaging Present's would be, and
        // before the crit roll, because a gift of HP has nothing to crit.
        if (rule === 'present' && use.presentPower === 0) {
            return this.resolveGiftHeal(attacker, target, move, context, PMD_VARIABLE_DAMAGE.presentHealFraction);
        }

        const mechanics = getMoveMechanics(moveName);

        // Spectral Thief: the target's raised stages are the user's before
        // the damage is worked out, so what it took counts in this hit.
        if (!typeless && mechanics.stageRider?.kind === 'steal-raised') {
            this.stealRaisedStages(attacker, target, context, stolen);
        }

        // What Hidden Power / Natural Gift are this use, and the floor's
        // retype (Ion Deluge): the type every type-keyed reaction downstream
        // reads. The damage context works it out the same way
        // (`strikeMoveType`), so the type those reactions read is the type the
        // damage roll used. A typeless regular attack has none.
        // Set Damage (Future Sight, Doom Desire, EoS): every attack the
        // holder lands deals a set number, typeless, "regardless of other
        // multipliers", so no type-keyed reaction below reads a type either.
        const setDamage = setDamageOf(attacker);
        const { conditions, effectType } = strikeMoveType(attacker, move, context, typeless || setDamage !== null);

        // Roll for crit — always consume the RNG (keeps the seeded stream
        // stable), but Battle/Shell Armor and the Critical Dodger IQ skill
        // force the outcome to false. Sharp Shooter / Type-Advantage Master
        // and Super Luck raise the attacker's crit THRESHOLD (no extra draw →
        // stream stable).
        // Focus Energy (EoS): a 999% ratio, so the one draw always lands —
        // still drawn, so the seeded stream keeps its shape. Lucky Chant on
        // the target turns any critical away, as the two armors do.
        // The move's own ratio sets the base (`moveBaseCritRate`): a high one
        // (Slash, Night Slash, Stone Edge …) starts at `BALANCE.highCritRate`,
        // a sure one (Wicked Blow, Surging Strikes) at 1, which the same one
        // draw always lands. The regular attack has the flat rate.
        // Merciless makes every hit on a poisoned target a sure one, the
        // same way. A held Scope Lens adds its bonus beside the IQ skills'
        // and the abilities' (`heldBonuses`, so Klutz turns it off).
        const critRate = critAssured(attacker) || (abilityCritsPoisoned(attacker) && isPoisoned(target))
            ? 1
            : (typeless ? BALANCE.critRate : moveBaseCritRate(moveName)) +
              iqCritBonus(attacker, effectType, liveTypes(target)) +
              abilityCritBonus(attacker) +
              (heldBonuses(attacker)?.critBonus ?? 0);
        // Under Set Damage the crit is still drawn, so the stream keeps its
        // shape, and then counts for nothing.
        const isCritical =
            chance(critRate) &&
            !abilityBlocksCrit(target) &&
            !iqBlocksCrit(target) &&
            !blocksIncomingCrits(target) &&
            setDamage === null;
        // Huge Power / Pure Power (EoS): a third of the holder's physical
        // hits land with Attack ×1.5. Drawn only for a holder's physical hit
        // (the regular attack is one), so nobody else's stream changes shape.
        const powerAbilityFired =
            (typeless || move?.category === 'Physical') &&
            abilityRollsPower(attacker) &&
            chance(BALANCE.abilities.hugePowerChance);

        // Calculate damage using the pokemon-data layer. A `'resolver'` move
        // is branched by name in `resolveStrike` and never gets here; one that
        // does is a bug the power layer throws on.
        let damageResult: PMDDamageResult;
        try {
            damageResult = setDamage !== null
                ? setDamageResult(setDamage)
                : calculatePMDDamage(
                      strikeSpeciesOf(attacker),
                      strikeSpeciesOf(target),
                      moveName,
                      {
                          ...strikeDamageContext(attacker, target, moveName, use, context, isCritical, typeless),
                          powerAbilityFired,
                      },
                  );
        } catch (error) {
            // A missing rule or missing context is a bug, never a quiet 3–5:
            // it fails in dev and in every spec, and is an error everywhere.
            console.error(`[Combat] ${attacker.speciesName}'s ${moveName} → ${target.speciesName}: damage calc failed`, error);
            if (error instanceof MovePowerError && isDevMode()) throw error;
            damageResult = placeholderDamage(attacker, moveName);
        }

        // Exactly one variance draw for this landed strike.
        const rollIndex = randInt(damageResult.damageRolls.length);

        // The fixed-damage and one-hit-KO families: the number IS the effect
        // (a Super Fang halves, a Fissure knocks out), so no balance layer
        // below — burn, the enemy tuning knob, a screen — may move it.
        const flat = rule === 'fixed' || rule === 'ohko' || setDamage !== null;

        // Endeavor against a foe with no more HP than the user does nothing
        // (mainline and EoS: "the target's HP minus the user's HP").
        if (flat && damageResult.typeEffectiveness !== 0 && damageResult.damageRolls[rollIndex] <= 0) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            return {
                hit: true,
                damage: 0,
                messages: [failed],
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Brick Break, Psychic Fangs, Raging Bull (doc 83 §3.14,
        // `breaksScreens`): the target's Reflect and Light Screen go before
        // the hit lands, so the hit itself is unscreened. Only a hit that
        // reaches the target breaks them. A miss and a guard returned above;
        // a type immunity, Magnet Rise's float, an absorbing ability and
        // Wonder Guard turn the move away below, so none of them breaks
        // anything either. No draw.
        const screensBroken =
            !typeless &&
            mechanics.breaksScreens &&
            damageResult.typeEffectiveness !== 0 &&
            !(floatsOverGround(target, effectType) && !conditions.includes('gravity')) &&
            !abilityAbsorbs(target, effectType) &&
            !abilityWondersGuard(target, damageResult.typeEffectiveness, typeless)
                ? this.breakScreens(target, moveName, context)
                : [];
        const brokeScreens = screensBroken.length > 0 ? { cured: screensBroken } : {};

        const landed = this.landOn(
            attacker,
            target,
            move,
            moveName,
            context,
            use,
            damageResult.damageRolls[rollIndex],
            flat,
            conditions,
            effectType,
        );
        const { screenScalar } = landed;
        const rawDamage = landed.afterBurn;
        const screenedDamage = landed.landed;

        // Magnet Rise (doc 30 §1.1, G4d): "levitates and can't be hit by
        // Ground-type moves". Read as the type immunity it is — the same
        // `no-effect` line a 0× matchup prints, so nothing downstream has to
        // learn a second word for "that did not land".
        //
        // Checked HERE, beside the absorbers, rather than before the crit
        // roll: every draw above has already happened either way, so a
        // levitating target costs the seeded stream exactly what a grounded
        // one does and the determinism golden is unmoved.
        // Gravity (EoS) pulls a Magnet Rise down with everything else.
        if (floatsOverGround(target, effectType) && !conditions.includes('gravity')) {
            const floated = logLine('dungeon.log.status.magnetRise.floated', {
                name: who(target),
            });
            messages.push(floated);
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Type-absorbing abilities (Volt/Water Absorb, Flash Fire, Lightning
        // Rod, Storm Drain): a matching-type hit is negated; the holder heals
        // by the would-be damage and/or gains Sp. Atk stages.
        const absorb = abilityAbsorbs(target, effectType);
        if (absorb) {
            const ability = absorb.ability;
            if (absorb.heal) {
                // Heal Block (EoS) drinks the hit and restores nothing.
                const healed = isHealBlocked(target)
                    ? 0
                    : Math.min(screenedDamage, target.stats.maxHp - target.stats.hp);
                target.stats.hp += healed;
                messages.push(
                    healed > 0
                        ? logLine('dungeon.log.ability.absorbed-heal', {
                              name: who(target),
                              ability: ability ?? '',
                              amount: healed,
                          })
                        : logLine('dungeon.log.ability.absorbed', {
                              name: who(target),
                              ability: ability ?? '',
                          }),
                );
            } else {
                messages.push(
                    logLine('dungeon.log.ability.absorbed', {
                        name: who(target),
                        ability: ability ?? '',
                    }),
                );
            }
            const boostDeltas = absorb.boost
                ? this.applyStatStages(context, target, { [absorb.boost.stat]: absorb.boost.stages }, messages)
                : {};
            // Motor Drive: one level faster, on the same timed counter a
            // speed move lays, and replicated the same way (`speed` delta).
            if (absorb.boostSpeed) {
                const landed = this.stepTravelSpeed(target, 1, messages);
                if (landed !== 0) boostDeltas['speed'] = landed;
                noteStageRaises(context, target, { speed: landed });
            }
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
                boostDeltas,
            };
        }

        console.debug(
            `[Combat]   ${moveName} → ${target.speciesName}: raw=${rawDamage} tuned=${screenedDamage} (range ${damageResult.damage[0]}-${damageResult.damage[1]}) eff=${damageResult.typeEffectiveness} crit=${damageResult.isCritical} STAB=${damageResult.isSTAB}`,
        );

        // Generate effectiveness messages
        const effLine = effectivenessLine(damageResult.typeEffectiveness, target);
        if (effLine) {
            messages.push(effLine);
        } else if (damageResult.typeEffectiveness === 0) {
            messages.push(noEffect(target));
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Wonder Guard: anything that is not super-effective simply does not
        // land. Checked AFTER the effectiveness messages so the log still
        // says what the move was worth, and after the absorbers so a Shedinja
        // with a type absorber would still drink rather than shrug. Typeless
        // swings (the regular attack, a thrown item) go through, per its text.
        if (abilityWondersGuard(target, damageResult.typeEffectiveness, typeless)) {
            const shrugged = logLine('dungeon.log.ability.shrugged', {
                name: who(target),
                ability: abilityNamed(target, 'superEffectiveOnly'),
            });
            messages.push(shrugged);
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                targetId: target.id,
                ...vfx,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
                typeEffectiveness: damageResult.typeEffectiveness,
            };
        }

        // Disguise and Ice Face (#6486, part 19): the first hit of the floor
        // that would damage the holder lands on its shield instead. After
        // the absorbers and Wonder Guard, which turn a hit away before it
        // lands at all, and before anything below reads what it dealt.
        const shield = abilityShieldsHit(target, attacker, move, typeless);
        if (shield) {
            return {
                ...this.resolveShieldedHit(attacker, target, move, shield, messages, context, damageResult.typeEffectiveness),
                ...brokeScreens,
            };
        }

        if (damageResult.isCritical) {
            messages.push(logLine('dungeon.log.combat.critical'));
        }

        const blastShield = !typeless && mechanics.explosion ? blastShieldLine(target) : null;
        if (blastShield) messages.push(blastShield);

        if (screenScalar !== 1) {
            messages.push(
                logLine('dungeon.log.combat.screen-softened', {
                    name: who(target),
                    screen: statusNameLine(move?.category === 'Physical' ? 'reflect' : 'lightScreen'),
                }),
            );
        }

        // Big-Hit Softener IQ: half of its maximum HP is the most one hit
        // takes. A one-hit knockout move still knocks it out (owner).
        let finalDamage = rule === 'ohko' ? screenedDamage : iqSoftenedHit(target, screenedDamage);
        if (finalDamage < screenedDamage) messages.push(softenedLine(target));
        // Sturdy: a full-HP holder survives an otherwise-lethal hit at 1 HP.
        const sturdyGuard =
            abilitySurvivesOHKO(target) &&
            target.stats.hp === target.stats.maxHp &&
            finalDamage >= target.stats.hp;
        // False Swipe (EoS): the hit itself stops at 1 HP, so nothing below
        // is asked to hold it, and the bird Veils draw nothing for it.
        const swipeStops = !sturdyGuard && !typeless && leavesOneHp(moveName) && finalDamage >= target.stats.hp;
        // Enduring (Endure, EoS): the same 1 HP, at any HP, while it lasts.
        const endureGuard =
            !sturdyGuard &&
            !swipeStops &&
            isEnduring(target) &&
            target.stats.hp > 1 &&
            finalDamage >= target.stats.hp;
        // The three birds' Veils (doc 88 §8 EX-6c, `endureChance`): half the
        // time, the same again, from 1 HP too, as in EoS. Drawn only for a
        // hit that would knock a holder out.
        const endureItem =
            !sturdyGuard && !swipeStops && !endureGuard && target.stats.hp > 0 && finalDamage >= target.stats.hp
                ? exclusiveItemOfKind(target.stats, 'endureChance')
                : undefined;
        const itemGuard = endureItem !== undefined && chance(BALANCE.exclusiveItems.endureChance);
        if (sturdyGuard || swipeStops || endureGuard || itemGuard) finalDamage = Math.max(0, target.stats.hp - 1);

        // Mercy rule (doc 01): with BALANCE.minPlayerHpAfterFullHit >= 1 the
        // leader endures the first otherwise-lethal hit each floor at that
        // HP. Off by default (0). Owner-local like all player-side damage.
        const mercyHp = BALANCE.minPlayerHpAfterFullHit;
        const mercyGuard =
            !sturdyGuard &&
            !swipeStops &&
            !endureGuard &&
            !itemGuard &&
            mercyHp >= 1 &&
            target.isPlayer &&
            finalDamage >= target.stats.hp &&
            (context.tryMercyEndure?.() ?? false);
        if (mercyGuard) finalDamage = Math.max(0, target.stats.hp - mercyHp);

        // Apply damage. `hpLost` is the HP the hit actually took: recoil
        // (below) is charged only when it is above 0.
        const hpLost = Math.min(finalDamage, Math.max(0, target.stats.hp));
        const hpBeforeHit = target.stats.hp;
        context.recordFatalDamage?.(target, { source: attacker.speciesName, move: moveName, damage: finalDamage });
        target.stats.hp -= finalDamage;
        noteDamageTaken(target, move?.category, finalDamage);
        // Illusion (#6486, part 19): the hit is named on the guise it
        // struck, and then the guise is gone.
        const guise = target.stats.illusion && hpLost > 0 ? who(target) : undefined;
        messages.push(tookDamage(target, finalDamage));
        if (guise) this.dropIllusion(target, guise, messages, context);
        this.shareDestinyBond(target, finalDamage, context, messages, attacker);
        if (sturdyGuard) {
            messages.push(
                logLine('dungeon.log.ability.endured', {
                    name: who(target),
                    ability: abilityNamed(target, 'surviveOHKO'),
                }),
            );
        }
        if (endureGuard) {
            messages.push(logLine('dungeon.log.status.enduring.endured', { name: who(target) }));
        }
        if (itemGuard) {
            messages.push(logLine('dungeon.log.ability.endured', { name: who(target), ability: endureItem }));
        }
        if (mercyGuard) {
            messages.push(logLine('dungeon.log.combat.grit', { name: who(target) }));
        }

        context.addDamageTrace?.({
            attacker: attacker.speciesName,
            target: target.speciesName,
            moveName,
            rawDamage,
            tunedDamage: finalDamage,
            targetHpAfter: Math.max(0, target.stats.hp),
            targetMaxHp: target.stats.maxHp,
            turn: context.getTurnNumber(),
        });

        // Emit damage event (visuals wait out projectile travel time)
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage: finalDamage,
            remainingHp: Math.max(0, target.stats.hp),
            visualDelayMs: impactDelayMs(
                move?.animationType,
                attacker.position,
                target.position,
            ),
        });

        // Joy Ribbon (doc 06 §2): the holder turns damage taken into XP
        // (never a Klutz holder's, `heldBonuses`)
        const xpPerDamage = context.isXpDisabled?.() ? 0 : (heldBonuses(target)?.xpFromDamage ?? 0);
        const joyXp = finalDamage * xpPerDamage;
        if (joyXp > 0 && target.stats.hp > 0 && (target.isPlayer || target.isAlly)) {
            target.stats.xp = xpTotal(target.stats.level, target.stats.xp) + joyXp;
            messages.push(logLine('dungeon.log.item.joy-ribbon', { name: who(target), amount: joyXp }));
        }
        this.earnFromHit(target, hpLost, messages, context);

        // Check for defeat — Reviver Seed intercepts player-side faints first
        let targetDefeated = false;
        if (
            target.stats.hp <= 0 &&
            (target.isPlayer || target.isAlly) &&
            context.tryReviverIntercept?.(target)
        ) {
            targetDefeated = false;
        } else if (target.stats.hp <= 0) {
            target.stats.hp = 0;
            targetDefeated = true;
            messages.push(fainted(target));

            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
            // Don't remove here — let turn engine handle faint animation + removal
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }

        // The bag's PP from damage (doc 88 §8 EX-6f), for a hit that took HP.
        if (hpLost > 0) context.restorePpFromDamage?.(target);

        // Rage (doc 83 §3.15): the hit raises an Enraged survivor's Attack.
        // The rise rides this result to the body's other copies.
        const enraged = hpLost > 0 && !targetDefeated ? this.enrage(target, context) : {};

        // Where the attacker struck from: a Vital Throw moves it, and the hit
        // is still drawn from here.
        const struckFrom = { ...attacker.position };
        // Counter / Mirror Coat / Metal Burst / Vital Throw (EoS reactive
        // states): a hit the holder SURVIVES is answered at whoever dealt it.
        if (!targetDefeated) {
            this.reflectDamage(target, attacker, move?.category, finalDamage, context);
        }

        // Snore (doc 83 §3.18): a sleeper that knows it answers the foe beside
        // it once this strike is over, if the hit has not woken it by then.
        if (
            !targetDefeated &&
            hpLost > 0 &&
            attacker.id !== target.id &&
            attacker.stats.hp > 0 &&
            areHostile(attacker, target) &&
            chebyshev(attacker.position, target.position) <= 1
        ) {
            context.answerAsleep?.(target, attacker);
        }

        // Drain / recoil from the move's mechanics (no-mislabel rule: Absorb
        // must heal, Take Down must recoil — both apply even on a KO, like
        // the games). Recoil can faint the attacker; the turn engine's
        // dead-sweep handles the 0-HP body like Counter/Aftermath recoil.
        const { drain, recoil: recoilShare } = mechanics;
        if (drain && finalDamage > 0 && attacker.stats.hp > 0) {
            const share = Math.max(
                1,
                Math.floor((finalDamage * drain[0]) / drain[1]),
            );
            if (abilityReversesDrain(target)) {
                // Liquid Ooze: the drainer takes what it tried to take. It can
                // faint the attacker, which the turn engine's dead-sweep
                // handles like recoil — the same body-cleanup path Aftermath
                // and Counter already rely on.
                context.recordFatalDamage?.(attacker, {
                    source: target.speciesName,
                    move: moveName,
                    damage: share,
                });
                attacker.stats.hp = Math.max(0, attacker.stats.hp - share);
                context.addMessage('dungeon.log.ability.liquid-ooze', {
                    name: who(attacker),
                    source: who(target),
                    ability: abilityNamed(target, 'reverseDrain'),
                });
                emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                    entityId: attacker.id,
                    damage: share,
                    remainingHp: attacker.stats.hp,
                    visualDelayMs: 0,
                });
                if (attacker.stats.hp <= 0) {
                    context.addMessage(fainted(attacker));
                    emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                        entityId: attacker.id,
                        defeatedBy: target.id,
                    });
                }
                this.enrageUnreported(attacker, context);
            } else if (isHealBlocked(attacker)) {
                context.addMessage('dungeon.log.status.healBlock.blocked', { name: who(attacker) });
            } else {
                // Plant Torc and the four like it (doc 88 §8 EX-6f,
                // `drainFull`): all the damage dealt, not the move's share.
                // Liquid Ooze above still takes the share, as in EoS.
                const full = exclusiveItemOfKind(attacker.stats, 'drainFull') !== undefined;
                const gain = full ? Math.max(share, finalDamage) : share;
                const drained = Math.min(gain, attacker.stats.maxHp - attacker.stats.hp);
                if (drained > 0) {
                    attacker.stats.hp += drained;
                    context.addMessage('dungeon.log.combat.drained', {
                        name: who(attacker),
                        amount: drained,
                    });
                }
            }
        }
        // Rock Head: the holder pays no recoil at all — checked here rather
        // than zeroing the number, so nothing reports a 0-damage recoil hit.
        // Recoil is the move's share of the USER'S max HP (doc 83 §3.7,
        // #6484), as EoS's `CalcRecoilDamageFixed` charges it: an eighth for
        // Take Down or Brave Bird, a quarter for Head Smash, at least 1,
        // whatever the hit rolled. It was the dex's share of the HP the
        // target lost before, which an overkill made huge (Discord
        // 2026-12-09). Nothing is charged when the hit took no HP.
        if (
            recoilShare &&
            hpLost > 0 &&
            attacker.stats.hp > 0 &&
            !abilityIgnoresRecoil(attacker)
        ) {
            const recoil = recoilDamage(recoilShare, attacker.stats.maxHp);
            context.recordFatalDamage?.(attacker, { source: DEFEAT_SOURCE.recoil, move: moveName, damage: recoil });
            attacker.stats.hp = Math.max(0, attacker.stats.hp - recoil);
            context.addMessage('dungeon.log.combat.recoil', { name: who(attacker) });
            // Destiny Bond counts recoil too (Bulbapedia, EoS).
            const shared: LogLine[] = [];
            this.shareDestinyBond(attacker, recoil, context, shared);
            for (const line of shared) context.addMessage(line);
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: attacker.id,
                damage: recoil,
                remainingHp: attacker.stats.hp,
                visualDelayMs: 0,
            });
            if (attacker.stats.hp <= 0) {
                context.addMessage(fainted(attacker));
                emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                    entityId: attacker.id,
                    defeatedBy: attacker.id,
                });
            }
            this.enrageUnreported(attacker, context);
        }

        // Rapid Spin (EoS): a hit that dealt damage, a knockout included, frees
        // its user of what holds it (`freesUser`). Before the target answers,
        // so a hold the target's ability lays now is a new one. No draw.
        if (mechanics.freesUser && !typeless && hpLost > 0 && attacker.stats.hp > 0) {
            for (const hold of mechanics.freesUser) context.cureStatusOnEntity?.(attacker, hold);
        }

        const guardsBroken: StatusType[] = [];
        const secondaries: { statusApplied: string[]; boostDeltas: Record<string, number> } = {
            statusApplied: [],
            boostDeltas: {},
        };
        let spatForme: string | undefined;
        let warpedBy: string | undefined;
        let typeShift: ExclusiveType | undefined;
        let lifted: readonly StatusType[] = [];
        if (!targetDefeated) {
            // Feint and Shadow Force (EoS's `EndProtectStatus`): the guard
            // they went through comes off a target left standing. The hit's
            // `cured` carries it to every copy, as a broken screen's does.
            if (mechanics.breaksGuard && !typeless && hpLost > 0) {
                for (const guard of GUARD_HOLDING_STATES) {
                    if (hasStatus(target, guard) && context.cureStatusOnEntity?.(target, guard)) guardsBroken.push(guard);
                }
            }
            // Anger Point: being crit slams the survivor's offenses to the top
            // of the 0–20 scale. Before the secondaries, so a stat DROP the
            // same hit carries still bites into the new maximum rather than
            // being overwritten by it.
            if (damageResult.isCritical && abilityMaxesOffenseOnCrit(target)) {
                const stages = target.stats.statStages;
                const deltas: Record<string, number> = {};
                if (stages.atk < 20) deltas['atk'] = 20 - stages.atk;
                if (stages.spAtk < 20) deltas['spAtk'] = 20 - stages.spAtk;
                if (Object.keys(deltas).length > 0) {
                    stages.atk = 20;
                    stages.spAtk = 20;
                    showStageArrows(context, target, deltas);
                    noteStageRaises(context, target, deltas);
                    context.addMessage('dungeon.log.ability.anger-point', {
                        name: who(target),
                        ability: abilityNamed(target, 'critMaxOffense'),
                    });
                    Object.assign(secondaries.boostDeltas, deltas);
                }
            }
            // Pressure: striking the holder costs the attacker further PP.
            // The tracker lives on the turn engine, so this asks for it —
            // the resolver has never owned PP and does not start here.
            const extraPp = abilityExtraPpCost(target);
            if (extraPp > 0 && !typeless && attacker.id !== target.id) {
                context.spendExtraPp?.(attacker, moveName, extraPp);
            }
            // Wake-Up Slap and Smelling Salts (doc 83 §3.18): what the hit
            // takes off its target, read before the wake roll below, which may
            // take the sleep off first on this copy alone.
            lifted = typeless ? [] : liftedFromTarget(moveName).filter(state => hasStatus(target, state));
            // Wake/thaw/petrify-break rolls for the hit target
            context.notifyEntityDamaged?.(target, effectType);
            for (const state of lifted) this.liftStatus(target, state, context);
            // Before the move's own effects, which EoS lays after its
            // reactions: a hit that makes the holder cringe is still answered.
            const freeToReact = this.freeToReact(target);
            // Secondaries and contact reactions run for this landed strike.
            const roll = this.applySecondaryEffects(attacker, target, moveName, context);
            secondaries.statusApplied.push(...roll.statusApplied);
            Object.assign(secondaries.boostDeltas, roll.boostDeltas);
            // Clear Smog: the survivor's stages back to neutral, after the
            // move's other effects, as Haze resets each body it reaches.
            if (!typeless && mechanics.stageRider?.kind === 'reset-target') {
                const reset = this.neutralizeStages(target, context);
                if (Object.keys(reset).length > 0) {
                    addDeltas(secondaries.boostDeltas, reset);
                    context.addMessage('dungeon.log.combat.stats-reset', { name: who(target) });
                }
            }
            // TOP-LEVEL volatileStatus — on every landed hit, never inside
            // `secondaries` so the loop above can't see it. Skip when a
            // secondary already landed the same status this resolve (no
            // double-apply). A trap's hold is not laid here: the dex's
            // `partiallytrapped` on every hit is mainline's, and the
            // dungeon's is the move's `trap`, just below.
            const topVolatile = mechanics.volatileStatus
                ? mapDexStatus(mechanics.volatileStatus)
                : null;
            // Smack Down's and Thousand Arrows' Grounded (doc 83 §3.11) on a
            // body that is already on the ground is no news: the main series
            // says nothing, so the status engine is not asked to refuse it
            // out loud on every hit.
            const nothingToGround = topVolatile === 'grounded' && (isHeldDown(target) || !isAloft(target));
            if (
                topVolatile &&
                topVolatile !== 'immobilized' &&
                !nothingToGround &&
                !secondaries.statusApplied.includes(topVolatile) &&
                this.applyVolatile(attacker, target, topVolatile, m => context.addMessage(m), context)
            ) {
                secondaries.statusApplied.push(topVolatile);
            }
            // Core Enforcer (doc 83 §3.11): a target that has already used a
            // move this turn (`hasActedThisTurn`) has its abilities
            // suppressed, the profile's `movedTargetStatus`. One that has not
            // moved yet, or is suppressed already, is left as it is, in
            // silence. No draw but the state's own length.
            const movedStatus = mechanics.movedTargetStatus;
            if (
                movedStatus &&
                attacker.id !== target.id &&
                !hasStatus(target, movedStatus) &&
                context.hasActedThisTurn?.(target) === true &&
                this.applyVolatile(attacker, target, movedStatus, m => context.addMessage(m), context)
            ) {
                secondaries.statusApplied.push(movedStatus);
            }
            if (
                mechanics.trap &&
                !secondaries.statusApplied.includes('immobilized') &&
                this.layTrap(attacker, target, mechanics.trap, context)
            ) {
                secondaries.statusApplied.push('immobilized');
            }
            // Poison Touch, Toxic Chain (#6486, part 11): the holder's own
            // hit rolls its status onto the target, after the move's own
            // effects. Each draw sits behind its ability, so a strike by a
            // body without one draws nothing here. What lands rides
            // `statusApplied`, as a move's poison does.
            secondaries.statusApplied.push(
                ...resolveAttackerOnHit(attacker, target, move, {
                    rng: gameplayRng,
                    applyStatus: (e, s, from) => context.applyStatusToEntity?.(e, s, from) ?? false,
                    addMessage: ((key, params) => context.addMessage(key, params)) as AddMessage,
                }, { regular: typeless }),
            );
            // Poison Puppeteer: a target this strike poisoned is confused too.
            this.puppeteerConfuses(attacker, target, secondaries.statusApplied, context, line => context.addMessage(line));
            // Thief, Covet, Knock Off, Bug Bite, Pluck: the hit dealt its
            // damage and the target still stands, so its item is taken or
            // knocked loose, or its food eaten, through the turn engine's one
            // door. Before Magician, which finds full hands after a theft.
            if (mechanics.heldItem && !typeless && hpLost > 0 && attacker.id !== target.id) {
                context.moveHeldItem?.(mechanics.heldItem, attacker, target);
            }
            // Magician (#6486, part 13): an empty-handed holder takes the
            // item of the foe its hit left standing, after the move's own
            // effects. The turn engine's door refuses the rest. No draw.
            const magician = abilityTakesStruckItem(attacker);
            if (magician && attacker.id !== target.id) context.takeItemByAbility?.(attacker, target, magician);
            // On-hit reactions landing on the ATTACKER — PMD abilities (Static /
            // Poison Point / Flame Body / Effect Spore contact status, Rough Skin
            // recoil) and the Counter IQ skills. Host-authoritative, seeded RNG.
            const onHitHooks = {
                rng: gameplayRng,
                applyStatus: (
                    e: DungeonEntity,
                    s: StatusType,
                    from?: DungeonEntity,
                    data?: { moveName?: string },
                    options?: ApplyStatusOptions,
                ) => context.applyStatusToEntity?.(e, s, from, data, options) ?? false,
                // The bag's sealing items (doc 88 §8 EX-6b).
                sealMove: (e: DungeonEntity) =>
                    sealOneMove(e, context.getWeather?.(), (key, params) => context.addMessage(key, params)) !== null,
                // Toxic Debris (#6486, part 11): the turn engine lays it, on a
                // solo floor and a tile that can take it.
                layTrap: (at: { x: number; y: number }, trap: string) => context.layAbilityTrap?.(at, trap) ?? false,
                // Pickpocket (#6486, part 13): through the turn engine's door.
                takeItem: (taker: DungeonEntity, from: DungeonEntity, ability: string) =>
                    context.takeItemByAbility?.(taker, from, ability) ?? false,
                // Mummy, Lingering Aroma, Wandering Spirit (#6486, part 17):
                // through the turn engine's door, all or nothing.
                changeAbilities: (changes: readonly AbilityChange[]) => context.changeAbilities?.(changes) ?? false,
                // Sand Spit, Seed Sower (#6486, part 16): through the turn
                // engine's door, which owns the sky and the terrain.
                setField: (holder: DungeonEntity, field: AbilityField, ability: string) =>
                    context.setFieldByAbility?.(holder, field, ability) ?? false,
                // Wind Power, Electromorphosis (#6486, part 21): the holder is
                // the target, so the charge rides this result's statuses.
                charge: (holder: DungeonEntity) => {
                    if (!(context.applyStatusToEntity?.(holder, 'charged', holder) ?? false)) return false;
                    if (holder === target) secondaries.statusApplied.push('charged');
                    return true;
                },
                dealRecoil: (e: DungeonEntity, amount: number) => {
                    context.recordFatalDamage?.(e, { source: target.speciesName, move: DEFEAT_SOURCE.contact, damage: amount });
                    e.stats.hp = Math.max(0, e.stats.hp - amount);
                    emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                        entityId: e.id,
                        damage: amount,
                        remainingHp: e.stats.hp,
                        visualDelayMs: 0,
                    });
                    if (e.stats.hp <= 0) {
                        emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                            entityId: e.id,
                            defeatedBy: target.id,
                        });
                    }
                    this.enrageUnreported(e, context);
                },
                addMessage: ((key, params) =>
                    context.addMessage(key, params)) as AddMessage,
                // Weak Armor, Gooey, Cotton Down … (#6486, part 8): the move
                // stage path, the holder as the source. The target's own
                // change rides this result to the other copies; an enemy
                // other than the target (Cotton Down's reach) is reported
                // as a move's effect on it is.
                changeStats: (body: DungeonEntity, stages: Partial<Record<string, number>>, source: DungeonEntity) => {
                    const lines: LogLine[] = [];
                    const landed = this.applyStatStages(context, body, stages, lines, source);
                    for (const line of lines) context.addMessage(line);
                    if (body === target) addDeltas(secondaries.boostDeltas, landed);
                    else if (!body.isPlayer && !body.isAlly && !body.isRemotePeer && Object.keys(landed).length > 0) {
                        context.reportEnemyBoosts?.(body.id, landed);
                    }
                },
            };
            // Hit-and-Runner IQ: a chance the attacker slips away before the
            // foe reacts, skipping BOTH the contact abilities and Counter. The
            // roll is gated behind the skill so non-holders draw no RNG. The
            // holder's own stat changes when hit still happen.
            const skipReaction =
                iqHitAndRunner(attacker) && chance(HIT_AND_RUNNER_CHANCE);
            const caught = target.stats.gulpMissile;
            resolveDefenderOnHit(attacker, target, move, finalDamage, onHitHooks, {
                type: typeless ? undefined : effectType,
                hpBefore: hpBeforeHit,
                bodies: context.getFloorBodies?.() ?? this.everyoneOnFloor(context),
                counters: !skipReaction,
                regular: typeless,
            });
            // The bag's other answers (doc 88 §8 EX-6c). A move bounced back
            // hits its own user, which answers itself with nothing.
            if (!skipReaction && freeToReact && attacker.id !== target.id && attacker.stats.hp > 0 && target.stats.hp > 0) {
                answerStruckHolder(attacker, target, {
                    rng: gameplayRng,
                    isInvisible: isInvisibleToEnemies,
                    turnInvisible: holder => {
                        if (!onHitHooks.applyStatus(holder, 'invisible', holder)) return false;
                        secondaries.statusApplied.push('invisible');
                        return true;
                    },
                    changeSpeed: (body, step, source) => onHitHooks.changeStats(body, { spe: step }, source),
                    ...(context.warpEntity
                        ? {
                              warpAway: (_holder: DungeonEntity, item: string) => {
                                  warpedBy = item;
                              },
                          }
                        : {}),
                    addMessage: onHitHooks.addMessage,
                });
            }
            if (!skipReaction && attacker.id !== target.id) {
                resolveIqCounter(
                    target,
                    move?.category === 'Physical',
                    finalDamage,
                    onHitHooks,
                    attacker,
                );
            }
            // Gulp Missile (#6486, part 19): a catch spat is a mouth emptied,
            // and a team body goes back to its own form, quietly (the spit
            // has its own line). The forme rides the hit to the other copies.
            if (caught && !target.stats.gulpMissile) spatForme = this.abilityFormeAfterHit(target, context);
            // AI Brooch (doc 88 §8 EX-6g), last of all, as in EoS: neither
            // distance nor a status on the holder stops it. No draw.
            if (attacker.id !== target.id && hpLost > 0 && target.stats.hp > 0) {
                typeShift = answerWithTypeShift(target, typeless ? undefined : effectType, liftTypeState(context), onHitHooks.addMessage);
            }
        } else {
            // A knockout still pays out what the hit does for its USER: Power-
            // Up Punch's Attack, Metal Claw's chance at one. Only the effects
            // that carry a self boost roll, so a knockout by any other move
            // draws exactly what it always drew.
            this.applySelfSecondaries(attacker, moveName, context);
            // Fell Stinger: the knockout itself raises the user's stages.
            const rider = typeless ? null : mechanics.stageRider;
            if (rider?.kind === 'knockout-boost') this.knockoutRise(attacker, rider.selfBoosts, context);
        }

        addDeltas(secondaries.boostDeltas, enraged);
        return {
            hit: true,
            damage: finalDamage,
            messages,
            targetDefeated,
            targetId: target.id,
            ...vfx,
            attackerPosition: struckFrom,
            targetPosition: { ...target.position },
            isCritical: damageResult.isCritical,
            typeEffectiveness: damageResult.typeEffectiveness,
            statusApplied: secondaries.statusApplied,
            boostDeltas: secondaries.boostDeltas,
            ...(spatForme ? { abilityForme: spatForme } : {}),
            ...(warpedBy ? { warpedBy } : {}),
            ...(typeShift ? { typeShift } : {}),
            ...(screensBroken.length + lifted.length + guardsBroken.length > 0
                ? { cured: [...screensBroken, ...lifted, ...guardsBroken] }
                : {}),
        };
    }

    /**
     * Take `state` off `target` as part of the hit that lifts it (Wake-Up
     * Slap, Smelling Salts), when it is still up. A nap ended this way pays
     * nothing, as one ended by any hit. A context with no cure of its own (the
     * Colosseum's pit) has the state taken off the body, as a spent charge is
     * (`spendCharge`). No draw.
     */
    private static liftStatus(target: DungeonEntity, state: StatusType, context: TurnEngineContext): void {
        if (!hasStatus(target, state)) return;
        if (!context.cureStatusOnEntity?.(target, state)) {
            target.statuses = (target.statuses ?? []).filter(status => status.type !== state);
        }
        if (state === 'napping') context.addMessage('dungeon.log.status.napping.disturbed', { name: who(target) });
    }

    /**
     * Rage (EoS, `ENRAGED_RULE`, doc 83 §3.15): `body` was just hurt, so if it
     * is Enraged and still stands its Attack rises, through the move stage
     * path with itself as the source. Whatever hurt it: Explorers raises it
     * for any damage, a poison's and the weather's too. Returns the deltas
     * that landed, and says nothing at the top stage. No draw.
     */
    private static enrage(body: DungeonEntity, context: TurnEngineContext): Record<string, number> {
        if (body.stats.hp <= 0 || !hasStatus(body, 'enraged')) return {};
        const lines: LogLine[] = [];
        const landed = this.applyStageSteps(context, body, { atk: ENRAGED_RULE.attackSteps }, lines, body);
        if (Object.keys(landed).length > 0) for (const line of lines) context.addMessage(line);
        return landed;
    }

    /**
     * `enrage` for a hurt that no hit on `body` reports: what a reflection or
     * recoil did to the attacker, a poison, the weather, a trap. A foe's rise
     * goes out to the party as any other change on it does; a teammate's
     * mirror carries its own home in the strike's `self`.
     */
    static enrageUnreported(body: DungeonEntity, context: TurnEngineContext): void {
        const landed = this.enrage(body, context);
        if (Object.keys(landed).length > 0 && isFoeBody(body)) context.reportEnemyBoosts?.(body.id, landed);
    }

    /**
     * A screen breaker's break (doc 83 §3.14): the target's Reflect and Light
     * Screen come off, through the same cure Defog uses, with one line for
     * the break (each screen's own "faded" line follows it). Returns what it
     * took off, which the hit's `cured` carries to every copy
     * (`ReplicatedHit.cured`). Nothing up: nothing said. No draw.
     */
    private static breakScreens(target: DungeonEntity, moveName: string, context: TurnEngineContext): StatusType[] {
        const up = SCREEN_STATES.filter(state => hasStatus(target, state));
        if (up.length === 0) return [];
        context.addMessage('dungeon.log.combat.screens-broken', { name: who(target), move: moveName });
        for (const state of up) context.cureStatusOnEntity?.(target, state);
        return up;
    }

    /**
     * Disguise and Ice Face (#6486, part 19; pmd-ability-effects.ts, "One-hit
     * shields and disguises"): the hit lands on `target`'s shield, which is
     * spent for the floor. It deals nothing and does nothing else; Disguise's
     * holder loses its chip of HP in the hit's place, which can knock it
     * out. A team body takes the shield's broken forme, and the forme rides
     * the result to the other copies (`ReplicatedHit.formeAfter`). No draw.
     */
    private static resolveShieldedHit(
        attacker: DungeonEntity,
        target: DungeonEntity,
        move: PMDMove | null,
        shield: AbilityShield,
        messages: LogLine[],
        context: TurnEngineContext,
        typeEffectiveness: number,
    ): CombatResult {
        target.stats.shieldBroken = true;
        messages.push(logLine('dungeon.log.ability.shield-took-hit', { name: who(target), ability: shield.ability }));
        let targetDefeated = false;
        const chip = Math.min(shield.chip, Math.max(0, target.stats.hp));
        if (chip > 0) {
            context.recordFatalDamage?.(target, { source: attacker.speciesName, move: shield.ability, damage: chip });
            target.stats.hp -= chip;
            messages.push(tookDamage(target, chip));
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: target.id,
                damage: chip,
                remainingHp: Math.max(0, target.stats.hp),
                visualDelayMs: impactDelayMs(move?.animationType, attacker.position, target.position),
            });
            if (target.stats.hp <= 0 && !((target.isPlayer || target.isAlly) && context.tryReviverIntercept?.(target))) {
                target.stats.hp = 0;
                targetDefeated = true;
                messages.push(fainted(target));
                emitCombat(context, AppEvents.ENTITY_DEFEATED, { entityId: target.id, defeatedBy: attacker.id });
            }
        }
        for (const msg of messages) context.addMessage(msg);
        const forme = targetDefeated ? undefined : this.abilityFormeAfterHit(target, context, false);
        return {
            hit: true,
            damage: chip,
            messages,
            targetDefeated,
            targetId: target.id,
            ...moveVfx(attacker, move, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            typeEffectiveness,
            ...(forme ? { abilityForme: forme } : {}),
        };
    }

    /**
     * The forme `target`'s shield or catch now calls for (`abilityStateForme`),
     * taken through the engine's `changeForme` (a team body; a wild one is
     * only told), and returned for the hit's result. No draw.
     */
    private static abilityFormeAfterHit(target: DungeonEntity, context: TurnEngineContext, quiet = true): string | undefined {
        const forme = abilityStateForme(target);
        if (!forme) return undefined;
        if (isEnemy(target) && !target.isRemotePeer) return forme;
        context.changeForme?.(target, forme, quiet);
        return forme;
    }

    /**
     * Illusion (#6486, part 19): a hit took HP off `target`, so its guise is
     * gone. `guise` is the name it went by, for the line. The engine clears
     * it and redraws the body (`dropIllusion`); a headless run clears it in
     * place. No draw.
     */
    private static dropIllusion(target: DungeonEntity, guise: LogEntityRef, messages: LogLine[], context: TurnEngineContext): void {
        if (!target.stats.illusion) return;
        messages.push(
            logLine('dungeon.log.ability.illusion-broke', {
                guise,
                name: whoAsItIs(target),
                // Never the body's own ability: under the Hallucination omen
                // (doc 95 §3) one without Illusion wears a guise too.
                ability: 'Illusion',
            }),
        );
        if (context.dropIllusion) context.dropIllusion(target);
        else target.stats.illusion = undefined;
    }

    /**
     * Check if a move hits based on PMD accuracy formula.
     * accuracy === 0 or true in @pkmn/data means "sure hit" (never misses).
     */
    /**
     * Resolve a Status (non-damaging) move against a single target:
     * stat stages, status infliction, and healing — all from dex data.
     */
    private static resolveStatusEffect(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        move: PMDMove,
        context: TurnEngineContext,
    ): CombatResult {
        const messages: LogLine[] = [];

        const gen = pmdGenerations.get(9);
        const moveData = gen.moves.get(moveName);
        const mechanics = getMoveMechanics(moveName);
        let attempted = false;
        const statusApplied: string[] = [];
        let boostDeltas: Record<string, number> = {};
        let healed = 0;
        const cured: string[] = [];
        // What only the body's owner keeps, for its hit to carry there.
        const kept: Pick<CombatResult, 'stockpile' | 'grudge'> = {};

        // The status producers the dex does not describe (doc 30 §1.1, and
        // dungeon moves 1/2's Sure Shot, Lucky Chant and Wish): each one's
        // EoS effect is a status its dex entry does not carry, and it
        // REPLACES that entry — Smokescreen no longer lowers a stage as well
        // as causing Whiffer. The dex gives none of them a status, a
        // volatile or a heal, so the branches below have nothing to add.
        const inflicted = MOVE_INFLICTED_STATUSES[moveName];
        if (inflicted) {
            attempted = true;
            // Worry Seed's own shipped exception: "It doesn't affect a
            // Pokémon with the Truant ability."
            if (moveName === 'Worry Seed' && hasActiveAbility(target, 'Truant')) {
                messages.push(statusUnaffectedMessage(target));
            } else if (
                context.applyStatusToEntity?.(
                    target,
                    inflicted,
                    SOURCELESS_INFLICTED.has(inflicted) ? undefined : attacker,
                    undefined,
                    // Mean Look's, Block's and Spider Web's Shadow Hold
                    // lasts EoS's own turns (`move-rules/trapping.ts`).
                    inflicted === 'immobilized' && mechanics.trap ? { turns: mechanics.trap.turns } : undefined,
                )
            ) {
                statusApplied.push(inflicted);
            }
        } else if (mechanics.boosts) {
            attempted = true;
            // Growth doubles in sun (SUN_DOUBLED_BOOST_MOVES).
            const boosts = weatherScaledBoosts(moveName, mechanics.boosts, context.getWeather?.());
            boostDeltas = this.applyStageSteps(context, target, boosts, messages, attacker);
        }

        // Rest (doc 30 §1.1, G4d): the dex would sleep the user AND heal it to
        // full on this turn. EoS's Rest lays a Napping and pays the heal out
        // when the nap ENDS, so this branch replaces both dex fields — see
        // NAPPING_MOVE for why it is a name and not a shape test.
        if (moveName === NAPPING_MOVE) {
            attempted = true;
            if (context.applyStatusToEntity?.(target, 'napping', attacker)) {
                statusApplied.push('napping');
            }
        } else if (mechanics.status) {
            attempted = true;
            const status = mapDexStatus(mechanics.status);
            if (status && context.applyStatusToEntity?.(target, status, attacker)) {
                statusApplied.push(status);
            }
        }

        // Stockpile (EoS): store one stock, at most three, for Spit Up and
        // Swallow to spend, and +1 Defense and Sp. Def with each one (the
        // boosts outlive the stock). The count is plain data on stats, so it
        // replicates and saves.
        if (moveName === STOCKPILE_MOVE) {
            attempted = true;
            const stocks = target.stats.stockpile ?? 0;
            if (stocks < PMD_VARIABLE_DAMAGE.maxStockpile) {
                target.stats.stockpile = kept.stockpile = stocks + 1;
                messages.push(logLine('dungeon.log.combat.stockpiled', {
                    name: who(target),
                    count: stocks + 1,
                }));
                addDeltas(
                    boostDeltas,
                    this.applyStageSteps(context, target, MOVE_BOOSTS[STOCKPILE_MOVE], messages, attacker),
                );
            } else {
                messages.push(logLine('dungeon.log.combat.failed'));
            }
        } else if (mechanics.volatileStatus) {
            attempted = true;
            const status = mapDexStatus(mechanics.volatileStatus);
            if (
                status &&
                this.applyVolatile(attacker, target, status, m => messages.push(m), context)
            ) {
                statusApplied.push(status);
            }
        }

        // Dungeon moves 1/2 (move-support.ts): the self and team effects the
        // dex keeps in hooks we do not run. Each one writes into the same
        // `boostDeltas` / `statusApplied` / `healed` / `cured` the wire reads,
        // so a teammate's copy gets exactly what landed here.
        const tabled = this.applySelfAndTeamEffect(attacker, target, moveName, context, messages);
        if (tabled) {
            attempted = true;
            addDeltas(boostDeltas, tabled.boostDeltas);
            statusApplied.push(...tabled.statusApplied);
            healed += tabled.healed;
            cured.push(...tabled.cured);
            if (tabled.grudge) kept.grudge = true;
        }
        // Dungeon moves 2/2: the foe-facing effects, the same way round.
        // Whatever they do to the USER (Psych Up's copy, Pain Split's share,
        // Strength Sap's heal) is the user's body's, which its owner reads off
        // the strike's own diff on a shared floor (`resolvePartyStrike`).
        let damage = 0;
        const foe = this.applyFoeEffect(attacker, target, moveName, context, messages);
        if (foe) {
            attempted = true;
            addDeltas(boostDeltas, foe.boostDeltas);
            statusApplied.push(...foe.statusApplied);
            healed += foe.healed;
            cured.push(...foe.cured);
            damage = foe.damage;
        }

        // `moveName !== NAPPING_MOVE`: Rest's dex heal is the nap's payout and
        // is paid by the status engine when the nap runs out, never here.
        if (moveData?.heal && moveName !== NAPPING_MOVE) {
            attempted = true;
            const [num, den] = moveData.heal;
            const missing = target.stats.maxHp - target.stats.hp;
            // Wise Healer IQ skill boosts self-heal moves by 15%.
            const healAmount = Math.min(
                missing,
                Math.max(1, Math.floor(((target.stats.maxHp * num) / den) * iqHealMultiplier(target))),
            );
            if (this.refuseHeal(target, messages)) {
                healed = 0;
            } else if (healAmount > 0) {
                target.stats.hp += healAmount;
                healed = healAmount;
                messages.push(recovered(target, healAmount));
                // Roost (doc 98): a Flying user that healed is no Flying type
                // until its next turn. One that is not Flying has nothing to
                // fold, and says nothing about it.
                const folded = mechanics.selfStatus;
                if (
                    folded &&
                    target === attacker &&
                    !typeStateChangesNothing(attacker, folded) &&
                    context.applyStatusToEntity?.(attacker, folded)
                ) {
                    statusApplied.push(folded);
                }
            } else {
                messages.push(logLine('dungeon.log.combat.hp-full', { name: who(target) }));
            }
        }

        // Poison Puppeteer (#6486, part 11): a target this move poisoned is confused too.
        this.puppeteerConfuses(attacker, target, statusApplied, context, line => messages.push(line));

        if (!attempted) {
            messages.push(logLine('dungeon.log.combat.move-inert', { move: moveName }));
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }

        return {
            hit: true,
            damage,
            messages,
            targetDefeated: false,
            targetId: target.id,
            ...moveVfx(attacker, move, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            statusApplied,
            boostDeltas,
            healed,
            ...(cured.length > 0 ? { cured } : {}),
            ...kept,
        };
    }

    /**
     * The per-target half of dungeon moves 1/2 (move-support.ts), or null
     * for a move that is none of them. Each branch is the EoS effect where
     * the move is in Explorers of Sky, and prints its own line; a branch
     * that cannot work prints `failed` (or `unaffected`, for a Pokémon the
     * move does not reach) rather than doing nothing in silence.
     *
     * No draws except Acupressure's one `pick` per Pokémon, which is the
     * roll the move is.
     */
    private static applySelfAndTeamEffect(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        messages: LogLine[],
    ): { boostDeltas: Record<string, number>; statusApplied: string[]; healed: number; cured: string[]; grudge: boolean } | null {
        const out = {
            boostDeltas: {} as Record<string, number>, statusApplied: [] as string[], healed: 0, cured: [] as string[], grudge: false,
        };
        let handled = false;
        const failed = () => messages.push(logLine('dungeon.log.combat.failed'));

        // Stat stages (Stockpile's are its own branch's: they need a stock).
        const boosts = moveName !== STOCKPILE_MOVE ? MOVE_BOOSTS[moveName] : undefined;
        if (boosts) {
            handled = true;
            const abilities = activeAbilities(target);
            // Flower Shield and Rototiller (dungeon moves 2/2) reach one type.
            const gate = TYPE_GATED_BOOSTS[moveName];
            const gatedOut =
                !!gate &&
                (!hasLiveType(target, gate.type) ||
                    (gate.grounded && !isGrounded(target, context.getFloorConditions?.() ?? [])));
            if (PLUS_MINUS_MOVES.has(moveName) && !abilities.includes('Plus') && !abilities.includes('Minus')) {
                messages.push(statusUnaffectedMessage(target));
            } else if (gatedOut) {
                messages.push(statusUnaffectedMessage(target));
            } else {
                addDeltas(out.boostDeltas, this.applyStageSteps(context, target, boosts, messages, attacker));
            }
        }

        if (moveName === ACUPRESSURE_MOVE) {
            handled = true;
            const open = ACUPRESSURE_STATS.filter(stat => (target.stats.statStages[STAGE_KEYS[stat]] ?? 10) < 20);
            if (open.length === 0) {
                failed();
            } else {
                const stat = pick(open);
                addDeltas(
                    out.boostDeltas,
                    this.applyStageSteps(context, target, { [stat]: ACUPRESSURE_STAGES }, messages, attacker),
                );
            }
        }

        // Power Trick (EoS): Attack's and Defense's stages trade places.
        // Written as deltas, so Mist, Clear Body and Simple have no say —
        // nothing is raised or lowered, two numbers swap.
        if (moveName === POWER_TRICK_MOVE) {
            handled = true;
            const stages = target.stats.statStages;
            const atk = stages.atk;
            const def = stages.def;
            stages.atk = def;
            stages.def = atk;
            if (atk !== def) {
                out.boostDeltas['atk'] = def - atk;
                out.boostDeltas['def'] = atk - def;
                showStageArrows(context, target, out.boostDeltas);
            }
            messages.push(logLine('dungeon.log.combat.power-trick', { name: who(target) }));
        }

        if (moveName === BELLY_DRUM_MOVE) {
            handled = true;
            this.drumBelly(target, context, messages, out.boostDeltas);
        }

        // Grudge (EoS): the Grudge Trap's own flag, settled when the user
        // falls (`collectGrudge`) and cleared with the floor.
        if (moveName === GRUDGE_MOVE) {
            handled = true;
            if (target.stats.grudge) {
                failed();
            } else {
                target.stats.grudge = out.grudge = true;
                messages.push(logLine('dungeon.log.combat.grudge', { name: who(target) }));
            }
        }

        // Aurora Veil (Rescue Team DX): both screens, in Hail or Snow only.
        if (moveName === AURORA_VEIL_MOVE) {
            handled = true;
            const weather = context.getWeather?.();
            if (weather !== 'hail' && weather !== 'snow') {
                failed();
            } else {
                for (const screen of ['reflect', 'lightScreen'] as const) {
                    if (context.applyStatusToEntity?.(target, screen, attacker)) out.statusApplied.push(screen);
                }
            }
        }

        if (TEAM_CURE_MOVES.has(moveName)) {
            handled = true;
            const lines: LogLine[] = [];
            out.cured.push(...(context.cureAfflictions?.(target, collectInto(lines)) ?? []));
            messages.push(...lines);
            // A cure-only move with nothing to cure says so; one that also
            // boosts or heals has already said what it did.
            if (out.cured.length === 0 && !boosts && !MOVE_HEALS[moveName]) {
                messages.push(logLine('dungeon.log.combat.nothing-to-cure', { name: who(target) }));
            }
        }

        const heal = MOVE_HEALS[moveName];
        if (heal) {
            handled = true;
            const amount = this.tabledHealAmount(heal, target, context);
            if (amount === null) {
                failed();
            } else if (this.refuseHeal(target, messages)) {
                out.healed = 0;
            } else {
                const healAmount = Math.min(target.stats.maxHp - target.stats.hp, amount);
                if (healAmount > 0) {
                    target.stats.hp += healAmount;
                    out.healed = healAmount;
                    messages.push(recovered(target, healAmount));
                } else {
                    messages.push(logLine('dungeon.log.combat.hp-full', { name: who(target) }));
                }
            }
        }

        return handled ? out : null;
    }

    /**
     * The per-target half of dungeon moves 2/2 (move-support.ts), or null for
     * a move that is none of them. Same contract as `applySelfAndTeamEffect`:
     * each branch is the EoS effect where the move is in Explorers of Sky,
     * prints its own line, and fails out loud rather than doing nothing.
     * `damage` is HP the TARGET lost (Pain Split's share), which goes on the
     * result like a hit's.
     */
    private static applyFoeEffect(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
        messages: LogLine[],
    ): {
        boostDeltas: Record<string, number>;
        statusApplied: string[];
        healed: number;
        cured: string[];
        damage: number;
    } | null {
        const out = {
            boostDeltas: {} as Record<string, number>,
            statusApplied: [] as string[],
            healed: 0,
            cured: [] as string[],
            damage: 0,
        };
        const failed = () => messages.push(logLine('dungeon.log.combat.failed'));
        const stages = (body: DungeonEntity) => body.stats.statStages as Record<StageKey, number>;

        // Power Swap, Guard Swap, Heart Swap (EoS): the stages trade places.
        // Written as deltas, like Power Trick: nothing is raised or lowered,
        // so Mist and Clear Body have no say.
        const swapped = STAGE_SWAP_MOVES[moveName];
        if (swapped) {
            const mine: Record<string, number> = {};
            for (const key of swapped) {
                const own = stages(attacker)[key];
                const theirs = stages(target)[key];
                if (own === theirs) continue;
                stages(attacker)[key] = theirs;
                stages(target)[key] = own;
                mine[key] = theirs - own;
                out.boostDeltas[key] = own - theirs;
            }
            showStageArrows(context, attacker, mine);
            showStageArrows(context, target, out.boostDeltas);
            messages.push(logLine('dungeon.log.combat.stages-swapped', { name: who(attacker), target: who(target) }));
            return out;
        }

        // Psych Up (EoS): the user takes the target's six stages as its own.
        if (moveName === PSYCH_UP_MOVE) {
            const mine: Record<string, number> = {};
            for (const key of PSYCH_UP_STAGES) {
                const delta = stages(target)[key] - stages(attacker)[key];
                if (delta === 0) continue;
                stages(attacker)[key] = stages(target)[key];
                mine[key] = delta;
            }
            showStageArrows(context, attacker, mine);
            messages.push(logLine('dungeon.log.combat.psyched-up', { name: who(attacker), target: who(target) }));
            return out;
        }

        // Topsy-Turvy (Super): every stage turns over about neutral. Nothing
        // to turn over is a failure, as in the mainline.
        if (moveName === TOPSY_TURVY_MOVE) {
            for (const key of PSYCH_UP_STAGES) {
                const stage = stages(target)[key];
                const turned = 2 * NEUTRAL_STAGE - stage;
                if (turned === stage) continue;
                stages(target)[key] = turned;
                out.boostDeltas[key] = turned - stage;
            }
            if (Object.keys(out.boostDeltas).length === 0) {
                failed();
            } else {
                showStageArrows(context, target, out.boostDeltas);
                messages.push(logLine('dungeon.log.combat.stages-inverted', { name: who(target) }));
            }
            return out;
        }

        // Defog (EoS): one level of evasion down, and the target's screens
        // and guards blown away. The Fog goes in the turn engine, with the
        // weather, so every screen on a shared floor clears it.
        if (moveName === DEFOG_MOVE) {
            addDeltas(out.boostDeltas, this.applyStageSteps(context, target, { evasion: -1 }, messages, attacker));
            for (const state of DEFOG_CLEARS) {
                if (!hasStatus(target, state)) continue;
                context.cureStatusOnEntity?.(target, state);
                out.cured.push(state);
            }
            if (out.cured.length > 0) {
                messages.push(logLine('dungeon.log.combat.defogged', { name: who(target) }));
            }
            return out;
        }

        // Venom Drench (Super): only a poisoned target is drenched.
        const drench = POISONED_ONLY_BOOSTS[moveName];
        if (drench) {
            if (isPoisoned(target)) {
                addDeltas(out.boostDeltas, this.applyStageSteps(context, target, drench, messages, attacker));
            } else {
                messages.push(statusUnaffectedMessage(target));
            }
            return out;
        }

        // Strength Sap: HP back equal to the target's Attack (its stage
        // included), then that Attack one stage down. An Attack already at
        // the bottom fails, as in the mainline.
        if (moveName === STRENGTH_SAP_MOVE) {
            if (stages(target).atk <= 0) {
                failed();
                return out;
            }
            const sapped = Math.max(1, Math.floor(target.stats.atk * offenseStageMultiplier(stages(target).atk)));
            if (!this.refuseHeal(attacker, messages)) {
                const healAmount = Math.min(sapped, attacker.stats.maxHp - attacker.stats.hp);
                if (healAmount > 0) {
                    attacker.stats.hp += healAmount;
                    messages.push(recovered(attacker, healAmount));
                }
            }
            addDeltas(out.boostDeltas, this.applyStageSteps(context, target, { atk: -1 }, messages, attacker));
            return out;
        }

        // Pain Split (EoS): both end on the floor of the two HP's average,
        // never past either's maximum. A rise under Heal Block stays put.
        if (moveName === PAIN_SPLIT_MOVE) {
            const shared = Math.floor((attacker.stats.hp + target.stats.hp) / 2);
            const settle = (body: DungeonEntity): number => {
                const next = Math.min(body.stats.maxHp, shared);
                if (next > body.stats.hp && isHealBlocked(body)) {
                    this.refuseHeal(body, messages);
                    return 0;
                }
                const change = next - body.stats.hp;
                body.stats.hp = next;
                if (change < 0) {
                    emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                        entityId: body.id,
                        damage: -change,
                        remainingHp: body.stats.hp,
                        visualDelayMs: 0,
                    });
                }
                return change;
            };
            settle(attacker);
            const theirs = settle(target);
            if (theirs < 0) out.damage = -theirs;
            if (theirs > 0) out.healed = theirs;
            messages.push(logLine('dungeon.log.combat.pain-split', { name: who(attacker), target: who(target) }));
            return out;
        }

        // Psycho Shift (EoS): each of the user's afflictions the target can
        // take moves across, and leaves the user. A state that names its
        // author or a move stays (see PSYCHO_SHIFT_MOVE).
        if (moveName === PSYCHO_SHIFT_MOVE) {
            const movable = (attacker.statuses ?? []).filter(
                status =>
                    isAffliction(status.type) &&
                    status.data?.sourceId === undefined &&
                    status.data?.moveName === undefined,
            );
            for (const status of movable) {
                if (!context.applyStatusToEntity?.(target, status.type)) continue;
                out.statusApplied.push(status.type);
                context.cureStatusOnEntity?.(attacker, status.type);
            }
            if (out.statusApplied.length === 0) failed();
            return out;
        }

        // Purify (mainline): the target's afflictions cured, and half the
        // user's max HP back for it.
        if (moveName === PURIFY_MOVE) {
            const lines: LogLine[] = [];
            out.cured.push(...(context.cureAfflictions?.(target, collectInto(lines)) ?? []));
            messages.push(...lines);
            if (out.cured.length === 0) {
                failed();
            } else if (!this.refuseHeal(attacker, messages)) {
                const healAmount = Math.min(Math.floor(attacker.stats.maxHp / 2), attacker.stats.maxHp - attacker.stats.hp);
                if (healAmount > 0) {
                    attacker.stats.hp += healAmount;
                    messages.push(recovered(attacker, healAmount));
                }
            }
            return out;
        }

        // Spite (EoS): the move the target last used drops to 0 PP.
        if (moveName === SPITE_MOVE) {
            const last = target.stats.lastMoveUsed;
            if (!last || target.isRemotePeer) {
                failed();
            } else {
                // 99 is more PP than any move carries; the spend stops at 0.
                context.spendExtraPp?.(target, last, 99);
                messages.push(logLine('dungeon.log.combat.spite', { name: who(target), move: last }));
            }
            return out;
        }

        return null;
    }

    /**
     * What a MOVE_HEALS row gives this target, or null when it fails
     * (Swallow with nothing stored). Swallow spends its stocks here, hit or
     * full — the mainline and EoS both reset the count on use. Wise Healer
     * scales the share-of-max-HP heals as it scales every self-heal.
     */
    private static tabledHealAmount(
        heal: MoveHealRule,
        target: DungeonEntity,
        context: TurnEngineContext,
    ): number | null {
        switch (heal.kind) {
            case 'fraction': {
                const [num, den] =
                    heal.sandstorm && context.getWeather?.() === 'sandstorm'
                        ? heal.sandstorm
                        : [heal.num, heal.den];
                return Math.max(1, Math.floor(((target.stats.maxHp * num) / den) * iqHealMultiplier(target)));
            }
            case 'weather': {
                const shares = BALANCE.weatherHealShare;
                const weather = context.getWeather?.() ?? null;
                const share = !weather ? shares.clear : weather === 'sunny' ? shares.sunny : shares.other;
                return Math.max(1, Math.floor(target.stats.maxHp * share * iqHealMultiplier(target)));
            }
            case 'stockpile': {
                const stocks = target.stats.stockpile ?? 0;
                if (stocks <= 0) return null;
                target.stats.stockpile = 0;
                return BALANCE.swallowHealHp[Math.min(stocks, BALANCE.swallowHealHp.length - 1)];
            }
        }
    }

    /**
     * Belly Drum (EoS, BELLY_DRUM_MOVE): Attack to the top stage, Belly down
     * to 1, and no effect at a Belly of 1 or less. Only the team carries a
     * Belly (`TurnEngineContext.payBelly`); any other body pays the mainline
     * half of its max HP, and fails if that would leave it at 0.
     */
    private static drumBelly(
        target: DungeonEntity,
        context: TurnEngineContext,
        messages: LogLine[],
        boostDeltas: Record<string, number>,
    ): void {
        const failed = () => messages.push(logLine('dungeon.log.combat.failed'));
        const paid = context.payBelly?.(target, 1) ?? 'none';
        if (paid === 'short') {
            failed();
            return;
        }
        if (paid === 'none') {
            const cost = Math.max(1, Math.floor(target.stats.maxHp * BALANCE.bellyDrumHpFraction));
            if (cost >= target.stats.hp) {
                failed();
                return;
            }
            target.stats.hp -= cost;
            messages.push(logLine('dungeon.log.combat.hp-cost', { name: who(target), amount: cost }));
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: target.id,
                damage: cost,
                remainingHp: target.stats.hp,
                visualDelayMs: 0,
            });
        } else {
            messages.push(logLine('dungeon.log.combat.belly-drum', { name: who(target) }));
        }
        const before = target.stats.statStages.atk;
        target.stats.statStages.atk = 20;
        if (before !== 20) {
            boostDeltas['atk'] = (boostDeltas['atk'] ?? 0) + (20 - before);
            showStageArrows(context, target, { atk: 20 - before });
            noteStageRaises(context, target, { atk: 20 - before });
        }
        messages.push(logLine('dungeon.log.combat.attack-maxed', { name: who(target), stat: statLabel('atk') }));
    }

    /**
     * Apply a move's volatile onto its target, carrying the two things a G4b
     * state needs and a plain volatile doesn't: who cast it, and what it
     * locked. The ONE place that knows Encore needs a move name, so the
     * secondary-effect path and the top-level-volatile path both come here
     * rather than each learning the rule.
     *
     * Encore against a target that has not cast a move this floor fails out
     * loud — that is the mainline `failencore` rule, and silently laying a
     * lock with nothing in it would freeze the victim on `undefined`.
     * Disable reads the SAME field for the opposite purpose (the move it
     * shuts rather than the move it forces) and fails for the same reason,
     * so the two share one branch.
     *
     * `onFail` rather than a `messages` array because the two callers flush
     * at different times: the status path collects and prints at the end,
     * the damaging path has already printed by the time secondaries run, so
     * a pushed string there would never be seen.
     */
    private static applyVolatile(
        attacker: DungeonEntity,
        target: DungeonEntity,
        status: StatusType,
        onFail: (msg: LogLine) => void,
        context: TurnEngineContext,
    ): boolean {
        if (status === 'encore' || status === 'disable') {
            const named = target.stats.lastMoveUsed;
            if (!named) {
                onFail(statusUnaffectedMessage(target));
                return false;
            }
            return (
                context.applyStatusToEntity?.(target, status, attacker, { moveName: named }) === true
            );
        }
        return context.applyStatusToEntity?.(target, status, attacker) === true;
    }

    /**
     * Poison Puppeteer (#6486, part 11): when `statusApplied`, what the
     * attacker's strike or status move just laid on `target`, holds poison
     * or bad poison, the target is confused too, the attacker as the
     * source, and the confusion joins the list so it rides the result as
     * the poison does. Draws only what the confusion's own length draws.
     */
    private static puppeteerConfuses(
        attacker: DungeonEntity,
        target: DungeonEntity,
        statusApplied: string[],
        context: TurnEngineContext,
        add: (line: LogLine) => void,
    ): void {
        if (attacker.id === target.id || target.stats.hp <= 0) return;
        if (!statusApplied.includes('poison') && !statusApplied.includes('badPoison')) return;
        const ability = abilityConfusesPoisoned(attacker);
        if (!ability || statusApplied.includes('confusion')) return;
        if (context.applyStatusToEntity?.(target, 'confusion', attacker)) {
            statusApplied.push('confusion');
            add(logLine('dungeon.log.ability.affected', { name: who(target), source: who(attacker), ability }));
        }
    }

    /**
     * A damaging hit's hold (doc 83 §3.9, `move-rules/trapping.ts`): Bind's
     * and Fire Spin's EoS Constriction at 10%, Wrap's every time, a move EoS
     * never had at the capped chance, each for its own `turns`. Serene Grace
     * multiplies the chance, as it does a secondary's. A chance under 1 is
     * one draw; a sure one (Wrap) draws nothing, as the 100% trap always
     * has. Shield Dust does not refuse it: it is the move's own effect, not
     * a secondary.
     *
     * A `'bind'` goes in with the attacker as its SOURCE, which is what
     * finishes the half-built Bind (doc 30 §1.1): the `immobilized` it lays
     * remembers its binder, so the status tick can squeeze for it and free
     * the victim the moment the binder walks off. A `'hold'` (Spirit
     * Shackle's) has no source, as Arena Trap's does not.
     *
     * The status engine refuses it while a hold is up, and after one comes
     * off until the freed body starts a turn of its own (doc 83 §5.1,
     * `RECOVERY_GUARDS`), so repeating the move cannot keep its target held.
     */
    private static layTrap(
        attacker: DungeonEntity,
        target: DungeonEntity,
        trap: MoveTrap,
        context: TurnEngineContext,
    ): boolean {
        const chance = Math.min(1, trap.chance * abilitySecondaryChanceScalar(attacker));
        if (chance < 1 && gameplayRng() >= chance) return false;
        return (
            context.applyStatusToEntity?.(
                target,
                'immobilized',
                trap.kind === 'bind' ? attacker : undefined,
                undefined,
                { turns: trap.turns },
            ) === true
        );
    }

    /**
     * Roll a damaging hit's effects (status procs, stat drops, self boosts):
     * the move's mechanics profile, one effect per dex secondary, each with
     * the dungeon's chance for it (Thunderbolt's 10% paralysis is the dex's;
     * Fake Out's cringe is EoS's 35%, from `move-rules/flinch.ts`).
     * Returns what actually landed on the TARGET so the host can replicate
     * the identical outcome to puppet clients (attacker self-boosts stay
     * host-local — puppets no longer resolve enemy combat).
     */
    private static applySecondaryEffects(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): { statusApplied: string[]; boostDeltas: Record<string, number> } {
        const applied = { statusApplied: [] as string[], boostDeltas: {} as Record<string, number> };
        const { effects } = getMoveMechanics(moveName);
        if (effects.length === 0) return applied;

        // Serene Grace multiplies the attacker's chances; Shield Dust refuses
        // whatever they roll. Shield Dust deliberately does NOT skip the loop:
        // every secondary still draws its roll, so a Shield Dust holder in the
        // fight leaves the seeded stream exactly where it would otherwise be
        // (and a same-move replay stays comparable). Only the APPLICATION is
        // refused — and only to the target, which is why the attacker's own
        // `self.boosts` still land: those are not an effect "on this Pokémon".
        // Sheer Force rolls every effect at chance 0: the draws still happen.
        const chanceScalar = abilityDropsSecondaries(attacker) ? 0 : abilitySecondaryChanceScalar(attacker);
        const targetImmune = abilityBlocksSecondaries(target) && target.id !== attacker.id;

        const messages: LogLine[] = [];
        let dusted = false;
        for (const effect of effects) {
            // The dungeon's chance, not mainline's: EoS's own per move and
            // status (Fake Out cringes 35%, not 100%), a non-EoS flinch held
            // to the cap (`move-rules/flinch.ts`). Still one draw per
            // effect, whatever the chance.
            const chance = Math.min(1, effect.chance * chanceScalar);
            if (gameplayRng() >= chance) continue;
            // Alluring Voice, Burning Jealousy (doc 83 §3.11): the roll above
            // is drawn on every landed hit, and the status is laid only on a
            // target whose stats rose this turn. Ahead of Shield Dust, which
            // has nothing to refuse on a target that did not rise.
            if (effect.whenStatsRose && context.statsRoseThisTurn?.(target) !== true) continue;

            if (targetImmune) {
                // The attacker's own boost is not an effect "on this
                // Pokémon", so Shield Dust does not eat it.
                if (effect.selfBoosts) {
                    this.applyStageSteps(context, attacker, effect.selfBoosts, messages, attacker);
                }
                if (!dusted) {
                    dusted = true;
                    messages.push(
                        logLine('dungeon.log.ability.shield-dust', {
                            name: who(target),
                            ability: abilityNamed(target, 'secondaryImmunity'),
                        }),
                    );
                }
                continue;
            }

            if (effect.status) {
                const status = mapDexStatus(effect.status);
                if (status && context.applyStatusToEntity?.(target, status, attacker)) {
                    applied.statusApplied.push(status);
                }
            }
            // A state the dex lays in an `onHit` (Throat Chop's), named by the
            // status rule file: no dex id beside it, and no pick to draw.
            if (effect.lays && !effect.status && !effect.volatileStatus) {
                if (context.applyStatusToEntity?.(target, effect.lays, attacker)) {
                    applied.statusApplied.push(effect.lays);
                }
            }
            // One status of a list (Tri Attack, Dire Claw): one more draw,
            // made only once the chance has landed.
            if (effect.laysOneOf) {
                const status = pick(effect.laysOneOf);
                if (context.applyStatusToEntity?.(target, status, attacker)) {
                    applied.statusApplied.push(status);
                }
            }
            if (effect.volatileStatus) {
                const status = mapDexStatus(effect.volatileStatus);
                if (
                    status &&
                    this.applyVolatile(attacker, target, status, m => messages.push(m), context)
                ) {
                    applied.statusApplied.push(status);
                }
            }
            if (effect.boosts) {
                const deltas = this.applyStageSteps(context, target, effect.boosts, messages, attacker);
                for (const [key, delta] of Object.entries(deltas)) {
                    applied.boostDeltas[key] = (applied.boostDeltas[key] ?? 0) + delta;
                }
            }
            if (effect.selfBoosts) {
                this.applyStageSteps(context, attacker, effect.selfBoosts, messages, attacker);
            }
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }
        return applied;
    }

    /**
     * The user's half of a hit that knocked its target out: each secondary
     * that raises or lowers the USER's stages (Power-Up Punch, Metal Claw,
     * Ancient Power) rolls its chance as `applySecondaryEffects` would, and
     * lands on the attacker. What it would have laid on the fallen target is
     * dropped with the target. One draw per such effect, none for the rest.
     */
    private static applySelfSecondaries(attacker: DungeonEntity, moveName: string, context: TurnEngineContext): void {
        if (attacker.stats.hp <= 0) return;
        const selfEffects = getMoveMechanics(moveName).effects.filter(effect => effect.selfBoosts);
        if (selfEffects.length === 0) return;
        const chanceScalar = abilityDropsSecondaries(attacker) ? 0 : abilitySecondaryChanceScalar(attacker);
        const messages: LogLine[] = [];
        for (const effect of selfEffects) {
            if (gameplayRng() >= Math.min(1, effect.chance * chanceScalar)) continue;
            this.applyStageSteps(context, attacker, effect.selfBoosts!, messages, attacker);
        }
        for (const msg of messages) context.addMessage(msg);
    }

    /**
     * The move's own stage change on its user (`self.boosts` in the dex,
     * EoS's row in `EOS_STAT_STAGES`): Close Combat's Defense and Sp. Def,
     * Draco Meteor's Sp. Atk, Hammer Arm's speed. Once per use, after its
     * hits, when one of them landed damage, a knockout included: EoS's
     * `DoMoveCloseCombat` lowers the user once `DealDamage` hits, whatever
     * became of the target. A status move's own stages are its `boosts`
     * (`resolveStatusEffect`), so it never reaches here.
     */
    private static applyUseSelfBoosts(
        attacker: DungeonEntity,
        moveName: string,
        landed: boolean,
        context: TurnEngineContext,
    ): void {
        const { selfBoosts } = getMoveMechanics(moveName);
        if (!selfBoosts || !landed || attacker.stats.hp <= 0) return;
        // A self effect with a chance of its own (Diamond Storm's 50%) rolls
        // it, with Serene Grace and Sheer Force as on any secondary. Every
        // other one is sure and draws nothing. (The dex's types leave
        // `chance` off `self`; its data carries it.)
        const dexChance = (pmdGenerations.get(9).moves.get(moveName)?.self as { chance?: number } | undefined)?.chance;
        if (dexChance !== undefined && dexChance < 100) {
            const scalar = abilityDropsSecondaries(attacker) ? 0 : abilitySecondaryChanceScalar(attacker);
            if (gameplayRng() >= Math.min(1, (dexChance / 100) * scalar)) return;
        }
        const messages: LogLine[] = [];
        this.applyStageSteps(context, attacker, selfBoosts, messages, attacker);
        for (const msg of messages) context.addMessage(msg);
    }

    /**
     * The state the move lays on its own user (`selfStatus`, doc 83 §3.11):
     * Glaive Rush leaves it Wide Open. Once per use, after its hits, when
     * one of them landed damage and the user still stands, as the main
     * series lays it only when the move succeeds. Through
     * `applyStatusToEntity`, so a party member's mirror reports it to its
     * owner (`self.status`). The duration's draw is the only one, and only
     * a move with a self status makes it.
     */
    private static applyUseSelfStatus(
        attacker: DungeonEntity,
        moveName: string,
        landed: boolean,
        context: TurnEngineContext,
    ): void {
        const { selfStatus } = getMoveMechanics(moveName);
        if (!selfStatus || !landed || attacker.stats.hp <= 0) return;
        context.applyStatusToEntity?.(attacker, selfStatus);
    }

    /**
     * The type a landed use takes off its user (`typeCost`, doc 98: Double
     * Shock's Electric), as the state that keeps it off for the floor. Paid
     * like a self status: once per use, when a hit landed damage and the user
     * still stands, and through `applyStatusToEntity`, so a party member's
     * mirror reports it to its owner. No draw: the state has no length.
     */
    private static payTypeCost(
        attacker: DungeonEntity,
        moveName: string,
        landed: boolean,
        context: TurnEngineContext,
    ): void {
        const cost = getMoveMechanics(moveName).typeCost;
        if (!cost || !landed || attacker.stats.hp <= 0) return;
        if (!(context.applyStatusToEntity?.(attacker, cost.status) ?? false)) return;
        // It lasts the floor, so every other copy of a wild user has to hold
        // it too: no hit's result carries what a move did to its own user.
        if (isFoeBody(attacker)) context.reportEnemyItemEffect?.(attacker.id, [cost.status]);
    }

    /**
     * A rampage's price (Outrage, Thrash, Petal Dance in Explorers of Sky,
     * Raging Fury by the same rule: `MoveMechanics.confusesUser`, doc 83
     * §3.1): once the use is over, its user is confused. Once per use, after
     * the last strike, and only when one of them landed damage, a knockout
     * included, as `applyUseSelfBoosts` pays Close Combat's. A user that
     * fainted mid-use is spared, and one already confused keeps the count it
     * has (no second line). Through the status engine, so Own Tempo holds,
     * the length is confusion's own (one draw) and a boss's is halved.
     */
    private static applyUseSelfConfusion(
        attacker: DungeonEntity,
        moveName: string,
        landed: boolean,
        context: TurnEngineContext,
    ): void {
        if (!landed || attacker.stats.hp <= 0 || hasStatus(attacker, 'confusion')) return;
        if (!getMoveMechanics(moveName).confusesUser) return;
        context.applyStatusToEntity?.(attacker, 'confusion');
    }

    /**
     * Apply MAINLINE boost data onto the PMD 0–20 stat-stage scale (±2 PMD
     * stages per mainline stage — doc 07 §3): what an ability's stage change
     * still is (Storm Drain's Sp. Atk). A move's stages are steps already
     * (`applyStageSteps`). Returns the post-clamp PMD deltas actually
     * applied, keyed by stage key.
     */
    /**
     * An ability's stat change from outside a strike (Moxie and its kin,
     * Soul-Heart: #6486, part 9), through the stage path every move takes
     * (Simple, Contrary, the drop guards), with `line` logged ahead of the
     * stat lines when anything is applied or refused. Returns the deltas
     * that landed.
     */
    static applyAbilityStages(
        context: TurnEngineContext,
        target: DungeonEntity,
        stages: Partial<Record<string, number>>,
        line: LogLine,
        source: DungeonEntity = target,
    ): Record<string, number> {
        const lines: LogLine[] = [line];
        const landed = this.applyStatStages(context, target, stages, lines, source);
        for (const entry of lines) context.addMessage(entry);
        return landed;
    }

    private static applyStatStages(
        context: TurnEngineContext,
        target: DungeonEntity,
        boosts: Partial<Record<string, number | undefined>>,
        messages: LogLine[],
        source?: DungeonEntity,
    ): Record<string, number> {
        const steps: Record<string, number> = {};
        for (const [stat, change] of Object.entries(boosts)) {
            if (change) steps[stat] = change * BALANCE.pmdStagesPerMainlineStage;
        }
        return this.applyStageSteps(context, target, steps, messages, source);
    }

    /**
     * Apply a move's stage changes, in STEPS on the 0–20 scale: the mechanics
     * profile's (`move-rules/stat-stages.ts`: EoS's own count, or doc 83
     * §4.9's rule for a move EoS never had) and the by-name tables' (EoS's
     * and Super's counts). Simple doubles them, abilities and Mist refuse
     * drops, Speed moves one travel level whatever the number. Returns the
     * post-clamp deltas actually applied, keyed by stage key.
     */
    private static applyStageSteps(
        context: TurnEngineContext,
        target: DungeonEntity,
        boosts: Partial<Record<string, number | undefined>>,
        messages: LogLine[],
        source?: DungeonEntity,
        /** An Opportunist's copy, which no Opportunist copies again. */
        copied = false,
    ): Record<string, number> {
        const STAGE_KEY_MAP: Record<string, keyof DungeonEntity['stats']['statStages']> = {
            atk: 'atk',
            def: 'def',
            spa: 'spAtk',
            spd: 'spDef',
            spe: 'speed',
            accuracy: 'accuracy',
            evasion: 'evasion',
        };

        const applied: Record<string, number> = {};
        for (const [stat, change] of Object.entries(boosts)) {
            const stageKey = STAGE_KEY_MAP[stat];
            if (!stageKey || !change) continue;

            // Clear Body / White Smoke / Hyper Cutter / Keen Eye: opponent-
            // inflicted drops bounce off. Self-drops (Overheat) still land.
            if (
                change < 0 &&
                source &&
                source.id !== target.id &&
                abilityBlocksStatDrop(target, stageKey)
            ) {
                messages.push(
                    logLine('dungeon.log.ability.prevents-stat-loss', {
                        name: who(target),
                        ability: abilityNamed(target, 'statDropImmunity'),
                    }),
                );
                continue;
            }
            // Flower Veil: the same refusal, from the target or a teammate
            // near it, for a Grass-type target. The line names the holder.
            const veil =
                change < 0 && source && source.id !== target.id
                    ? abilityTeamVeilAgainstStatDrop(target, source, context.getFloorBodies?.() ?? [])
                    : undefined;
            if (veil) {
                messages.push(
                    logLine('dungeon.log.ability.prevents-stat-loss', {
                        name: who(veil.holder),
                        ability: veil.ability,
                    }),
                );
                continue;
            }

            // Speed is NOT a 0–20 damage stage in PMD — it's the movement
            // LEVEL the turn engine reads (0.5 = slowed, acts every other
            // turn; 2–4 = extra movement sub-rounds). Route spe boosts
            // there, one level per cast regardless of mainline magnitude:
            // String Shot really costs the target actions now (it used to
            // print "slowed!" and change nothing).
            if (stat === 'spe') {
                const delta = this.stepTravelSpeed(target, change < 0 ? -1 : 1, messages);
                if (delta !== 0) applied['speed'] = delta;
                continue;
            }

            // Mist (doc 30 §1.1): a FOE can't lower these stages. Checked
            // AFTER the speed branch on purpose — EoS Mist lists Attack,
            // Defense, Sp. Atk, Sp. Def, accuracy and evasiveness, so a
            // String Shot still costs the holder movement.
            if (change < 0 && mistBlocksStatDrop(target, source)) {
                messages.push(logLine('dungeon.log.combat.mist', { name: who(target) }));
                continue;
            }

            // Simple doubles the MAGNITUDE, both ways: a Swords Dance on the
            // holder is worth twice as much and so is a Growl. Contrary's
            // scalar is negative, so the same Swords Dance lowers it. Applied after
            // every refusal above, so an immunity still wins outright rather
            // than blocking twice as much of nothing.
            const pmdChange = change * abilityStatChangeScalar(target);
            const oldStage = target.stats.statStages[stageKey];
            const newStage = Math.max(0, Math.min(20, oldStage + pmdChange));
            target.stats.statStages[stageKey] = newStage;
            if (newStage !== oldStage) applied[stageKey] = newStage - oldStage;

            // The line follows the change that LANDED: Contrary turns a
            // raise into a drop, and the log says the drop.
            const statName = statLabel(stat);
            if (newStage !== oldStage) {
                messages.push(
                    logLine(pmdChange > 0 ? 'dungeon.log.stat.rose' : 'dungeon.log.stat.fell', {
                        name: who(target),
                        stat: statName,
                    }),
                );
            } else {
                messages.push(
                    logLine(
                        pmdChange > 0 ? 'dungeon.log.stat.capped' : 'dungeon.log.stat.floored',
                        { name: who(target), stat: statName },
                    ),
                );
            }
        }
        // One rising arrow per stage that actually moved (doc 30 §3.1) — the
        // clamped "won't go higher!" cases are in `messages`, not in `applied`,
        // so they say so without drawing anything.
        showStageArrows(context, target, applied);
        noteStageRaises(context, target, applied);
        this.answerStageChanges(context, target, applied, messages, source, copied);
        return applied;
    }

    /**
     * Defiant, Competitive and Opportunist (#6486, part 12): the abilities
     * that answer the stage changes that just LANDED on `target` (`landed`,
     * keyed by stage key, as `applyStageSteps` returns them). A refused
     * drop never got here, and a raise Contrary turned round is a drop.
     *
     * Opportunist: each foe of `target` in reach that holds it gets the
     * raises as they landed, through this same path with itself as the
     * source, marked `copied` so no Opportunist copies a copy. Only a
     * holder this game owns, and only on a solo floor (`partyFloor`).
     *
     * Defiant, Competitive: one rise for each stat a foe lowered, through
     * this same path with the holder as the source (Simple, Contrary), and
     * added to `landed`, so it rides the target's deltas wherever the drop
     * does. No draws.
     */
    private static answerStageChanges(
        context: TurnEngineContext,
        target: DungeonEntity,
        landed: Record<string, number>,
        messages: LogLine[],
        source: DungeonEntity | undefined,
        copied: boolean,
    ): void {
        const changes = Object.entries(landed);
        if (changes.length === 0) return;
        const raises: Record<string, number> = {};
        for (const [stageKey, delta] of changes) {
            const stat = STAT_OF_STAGE_KEY[stageKey];
            // A movement-speed raise is one level, however it was given.
            if (stat && delta > 0) raises[stat] = stat === 'spe' ? 1 : delta;
        }
        if (!copied && Object.keys(raises).length > 0 && context.partyFloor?.() !== true) {
            const puppet = context.isMpPuppet?.() === true;
            for (const { holder, ability } of abilityRaiseCopiers(target, context.getFloorBodies?.() ?? [])) {
                if (holder.isRemotePeer || (puppet && isEnemy(holder))) continue;
                messages.push(logLine('dungeon.log.ability.opportunist', { name: who(holder), source: who(target), ability }));
                this.applyStageSteps(context, holder, raises, messages, holder, true);
            }
        }
        const dropped = changes.filter(([, delta]) => delta < 0).length;
        for (const answer of abilityDropAnswers(target, source, dropped)) {
            messages.push(logLine('dungeon.log.ability.drop-answer', { name: who(target), ability: answer.ability }));
            addDeltas(landed, this.applyStatStages(context, target, answer.stages, messages, target));
        }
    }

    /** Telepathy's answer: the holder takes nothing from its teammate, and says so. */
    private static avoidedByTelepathy(
        attacker: DungeonEntity,
        target: DungeonEntity,
        move: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        const avoided = logLine('dungeon.log.ability.avoided-teammate', {
            name: who(target),
            ability: abilityNamed(target, 'teammateDamageImmunity'),
        });
        context.addMessage(avoided);
        return {
            hit: false,
            damage: 0,
            messages: [avoided],
            targetDefeated: false,
            targetId: target.id,
            ...moveVfx(attacker, move, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
        };
    }

    /**
     * Land a fixed number on one body with no roll at all — the payback
     * moves (Comeuppance, Bide's release) and both halves of a Fling. The
     * HP, the log line, the blink and the faint (Reviver Seed first) are the
     * same ones an ordinary hit gets; nothing a calc would add is here.
     */
    private static landFlatHit(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        fullDamage: number,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        // Telepathy holds against a teammate's flat hit as well (a Fling's
        // second half that strikes a teammate behind the target).
        if (abilityAvoidsTeammate(attacker, target)) {
            return this.avoidedByTelepathy(attacker, target, moveData, context);
        }
        const damage = iqSoftenedHit(target, fullDamage);
        if (damage < fullDamage) context.addMessage(softenedLine(target));
        context.recordFatalDamage?.(target, { source: attacker.speciesName, move: moveName, damage });
        target.stats.hp -= damage;
        noteDamageTaken(target, moveData?.category, damage);
        const msg = tookDamage(target, damage);
        context.addMessage(msg);
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage,
            remainingHp: Math.max(0, target.stats.hp),
            visualDelayMs: 0,
        });
        const shared: LogLine[] = [];
        this.shareDestinyBond(target, damage, context, shared, attacker);
        for (const line of shared) context.addMessage(line);
        if (damage > 0) context.restorePpFromDamage?.(target);
        const boostDeltas = damage > 0 ? this.enrage(target, context) : {};
        let targetDefeated = false;
        if (
            target.stats.hp <= 0 &&
            (target.isPlayer || target.isAlly) &&
            context.tryReviverIntercept?.(target)
        ) {
            targetDefeated = false;
        } else if (target.stats.hp <= 0) {
            target.stats.hp = 0;
            targetDefeated = true;
            context.addMessage(fainted(target));
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
        }
        return {
            hit: true,
            damage,
            messages: [msg],
            targetDefeated,
            targetId: target.id,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            ...(Object.keys(boostDeltas).length > 0 ? { boostDeltas } : {}),
        };
    }

    /**
     * Pay a stored total back at the body in front of the user — Comeuppance
     * and Bide's release. Their dex target is `scripted`/`self`, so range
     * resolution finds nobody; the front tile is aimed at directly. Protect
     * still holds: payback is damage from a move.
     */
    private static payBack(
        attacker: DungeonEntity,
        moveName: string,
        action: EntityAction,
        damage: number,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        const base: CombatResult = {
            hit: false,
            damage: 0,
            messages: [],
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };
        const target = this.frontEntity(attacker, action, context);
        if (damage <= 0 || !target) {
            context.addMessage('dungeon.log.combat.failed');
            return { ...base, messages: [logLine('dungeon.log.combat.failed')] };
        }
        const guarding = this.guardOn(target, attacker, moveData, context);
        if (guarding) {
            context.addMessage('dungeon.log.combat.protected', { name: who(target) });
            this.punishContact(attacker, target, guarding, moveName, context);
            return { ...base, targetId: target.id, targetPosition: { ...target.position } };
        }
        return this.landFlatHit(attacker, target, moveName, damage, moveData, context);
    }

    /** The living body on the tile the action faces, if any. */
    private static frontEntity(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
    ): DungeonEntity | undefined {
        const delta = dirToDelta(action.direction ?? attacker.direction);
        const target = context.getEntityAt({
            x: attacker.position.x + delta.x,
            y: attacker.position.y + delta.y,
        });
        return target && target.stats.hp > 0 ? target : undefined;
    }

    /**
     * Comeuppance (gen 9, no EoS counterpart): the mainline payback, kept —
     * the counter rule's `scalar` times the last damage the user took from
     * a move, at the foe in front.
     */
    private static resolveComeuppance(
        attacker: DungeonEntity,
        action: EntityAction,
        moveName: string,
        scalar: number,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        context.addMessage(usedMove(attacker, moveName));
        // The larger of the two memories stands in for "the last hit": the
        // sheet a party member sends carries only these two.
        const memory = attacker.stats.lastDamageTaken;
        const stored = Math.max(memory?.physical ?? 0, memory?.special ?? 0);
        const damage = stored > 0 ? Math.max(1, Math.floor(stored * scalar)) : 0;
        return this.payBack(attacker, moveName, action, damage, moveData, context);
    }

    /**
     * The Bide wait: Bide, and Revenge and Avalanche, which EoS gives the
     * same Bide status ("waits, then does double any damage it took under
     * Bide status"). The wait is the engine's two-turn charge: the first use
     * stands the user still, and every hit it takes until its next turn is
     * added to `lastDamageTaken.bide` (`noteDamageTaken`). The engine then
     * fires the release, which pays the store back times the counter rule's
     * `releaseMultiplier` at the foe in front. A store of nothing is a
     * failed release. EoS holds the wait for four turns; this one ends on
     * the user's next turn.
     *
     * The charge turn logs `dungeon.log.combat.bide-storing`, which is what
     * a party member's own screen reads to know its body is biding (the
     * floor host resolved the move, `takeOwnStrikeSelf`).
     */
    private static resolveBide(
        attacker: DungeonEntity,
        action: EntityAction,
        moveName: string,
        releaseMultiplier: number,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        if (!action.chargedRelease) {
            context.addMessage(usedMove(attacker, moveName));
            attacker.stats.charging = {
                moveName,
                direction: action.direction ?? attacker.direction,
            };
            attacker.stats.lastDamageTaken = { ...attacker.stats.lastDamageTaken, bide: 0 };
            const storing = logLine('dungeon.log.combat.bide-storing', { name: who(attacker) });
            context.addMessage(storing);
            return {
                hit: false,
                damage: 0,
                messages: [storing],
                targetDefeated: false,
                attackerPosition: { ...attacker.position },
            };
        }
        const { bide: stored = 0, ...rest } = attacker.stats.lastDamageTaken ?? {};
        attacker.stats.lastDamageTaken = rest;
        return this.payBack(attacker, moveName, action, stored * releaseMultiplier, moveData, context);
    }

    /**
     * Beat Up (EoS: "summons the team members from the floor to surround the
     * user"). No damage at all: every teammate the user's side has on the
     * floor is placed on a free tile around it, nearest first, until the
     * ring is full. Whoever already stands next to the user stays put.
     *
     * "Team" is the user's own side: the leader and the party for a team
     * member, the other wild Pokémon for a wild one. A remote player's body
     * is its owner's (doc 10 §2) and a decoy is not a member, so neither is
     * ever summoned; an anchored body (Ingrain, Suction Cups) refuses here
     * exactly as it refuses a warp, because the move goes through the same
     * `placeEntity`.
     */
    private static resolveBeatUp(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        context.addMessage(usedMove(attacker, BEAT_UP_MOVE));
        const team = (isEnemy(attacker)
            ? (context.getAllEnemies?.() ?? [])
            : [context.getTeamLeader?.(), ...(context.getAllAllies?.() ?? [])]
        )
            .filter((mate): mate is DungeonEntity =>
                !!mate &&
                mate.id !== attacker.id &&
                mate.stats.hp > 0 &&
                !mate.isRemotePeer &&
                !mate.isDecoy &&
                !mate.isPassive &&
                chebyshev(mate.position, attacker.position) > 1,
            )
            .sort((a, b) =>
                chebyshev(a.position, attacker.position) - chebyshev(b.position, attacker.position) ||
                (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
            );
        let summoned = 0;
        for (const mate of team) {
            const tile = this.freeTileAround(attacker.position, mate, context);
            if (!tile) break;
            if (context.placeEntity?.(mate, tile)) summoned++;
        }
        const line = summoned > 0
            ? logLine('dungeon.log.combat.beat-up', { name: who(attacker), count: summoned })
            : logLine('dungeon.log.combat.failed');
        context.addMessage(line);
        return {
            hit: summoned > 0,
            damage: 0,
            messages: [line],
            targetDefeated: false,
            targetId: attacker.id,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
        };
    }

    /**
     * The first free tile around `center` that `body` may stand on (and, a
     * team member, walk to the stairs from: `footingFor`), in the
     * fixed clockwise order (`DIR_ORDER`), so every peer picks the same one.
     * With `toward`, the tiles nearest that point come first.
     */
    private static freeTileAround(
        center: { x: number; y: number },
        body: DungeonEntity,
        context: TurnEngineContext,
        toward?: { x: number; y: number },
    ): { x: number; y: number } | null {
        const holds = context.footingFor?.(body);
        const tiles = DIR_ORDER.map(dir => ({
            x: center.x + DIRECTION_OFFSETS[dir].x,
            y: center.y + DIRECTION_OFFSETS[dir].y,
        })).filter(pos =>
            !context.getEntityAt(pos) &&
            context.isWalkable(pos) &&
            (context.isWalkableFor?.(body, pos) ?? true) &&
            (holds?.(pos) ?? true),
        );
        if (toward) {
            // Nearest by steps, then by the straighter line; a stable sort,
            // so what is still tied keeps the clockwise order.
            tiles.sort((a, b) =>
                chebyshev(a, toward) - chebyshev(b, toward) || manhattan(a, toward) - manhattan(b, toward));
        }
        return tiles[0] ?? null;
    }

    /**
     * Fling (EoS: "hurls the target at another enemy Pokémon to inflict
     * damage"). The user picks up the Pokémon in front and throws it at the
     * nearest other Pokémon hostile to the user within
     * `BALANCE.flingRangeTiles`; the two collide, each takes
     * `BALANCE.flingDamage`, and the thrown one lands on the free tile next
     * to the one it hit that is nearest the user (or where it was, when
     * there is no free tile). No second foe in reach is a failure — there
     * is nothing to hurl it AT.
     *
     * What cannot be thrown is refused with a reason: a boss, a calm
     * shopkeeper, a decoy, a body behind Protect, and an anchored body
     * (Ingrain, Suction Cups — "cannot be thrown wildly").
     */
    private static resolveFling(
        attacker: DungeonEntity,
        action: EntityAction,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage(usedMove(attacker, FLING_MOVE));
        const base: CombatResult = {
            hit: false,
            damage: 0,
            messages: [],
            targetDefeated: false,
            ...moveVfx(attacker, moveData, context),
            attackerPosition: { ...attacker.position },
        };
        const fail = (key = 'dungeon.log.combat.failed', params?: LogParams) => {
            const line = logLine(key, params);
            context.addMessage(line);
            return [{ ...base, messages: [line] }];
        };
        const thrown = this.frontEntity(attacker, action, context);
        // A teammate player's body is placed by its owner, as `blowRefusal` says.
        if (!thrown || thrown.isBoss || thrown.isDecoy || thrown.isPassive || thrown.isRemotePeer) return fail();
        if (this.guardOn(thrown, attacker, moveData, context)) return fail('dungeon.log.combat.protected', { name: who(thrown) });
        if (abilityResistsWarp(thrown)) {
            return fail('dungeon.log.ability.suction-cups', {
                name: who(thrown),
                ability: abilityNamed(thrown, 'warpImmunity'),
            });
        }
        // Guard Dog: a Fling is another Pokémon's move forcing it off its tile.
        const anchor = abilityHoldsAgainstMoves(thrown);
        if (anchor) return fail('dungeon.log.ability.suction-cups', { name: who(thrown), ability: anchor });
        if (isRooted(thrown)) return fail('dungeon.log.status.ingrain.anchored', { name: who(thrown) });

        const struck = this.throwTarget(attacker, thrown, context);
        if (!struck) return fail();

        const flung = logLine('dungeon.log.combat.flung', {
            name: who(attacker),
            target: who(thrown),
            other: who(struck),
        });
        context.addMessage(flung);
        const landing = this.freeTileAround(struck.position, thrown, context, attacker.position);
        if (landing) context.placeEntity?.(thrown, landing, { quiet: true });

        const results = [
            this.landFlatHit(attacker, thrown, FLING_MOVE, BALANCE.flingDamage, moveData, context),
            this.landFlatHit(attacker, struck, FLING_MOVE, BALANCE.flingDamage, moveData, context),
        ];
        results[0].messages.unshift(flung);
        return results;
    }

    /**
     * Who `user` throws `thrown` at (Fling, Vital Throw): the nearest other
     * Pokémon hostile to `user` within `BALANCE.flingRangeTiles`, or undefined.
     */
    private static throwTarget(
        user: DungeonEntity,
        thrown: DungeonEntity,
        context: TurnEngineContext,
    ): DungeonEntity | undefined {
        return (context.getAllCombatants?.() ?? [])
            .filter(other =>
                other.id !== thrown.id &&
                other.id !== user.id &&
                other.stats.hp > 0 &&
                !other.isDecoy &&
                areHostile(user, other) &&
                chebyshev(user.position, other.position) <= BALANCE.flingRangeTiles,
            )
            .sort((a, b) =>
                chebyshev(user.position, a.position) - chebyshev(user.position, b.position) ||
                (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
            )[0];
    }

    /**
     * May a Vital Throw send `attacker` flying? Not what a Fling refuses (a
     * boss, a calm shopkeeper, a decoy, an anchored body). Nor a player's own
     * Pokémon on a party floor, whoever's it is: its tile is its owner's, and
     * the wire has no throw to tell that owner. A foe is thrown on every
     * floor.
     */
    private static canBeThrown(attacker: DungeonEntity, context: TurnEngineContext): boolean {
        if (attacker.isBoss || attacker.isDecoy || attacker.isPassive || attacker.isRemotePeer) return false;
        if (attacker.isPlayer && context.partyFloor?.() === true) return false;
        return !abilityResistsWarp(attacker) && !abilityHoldsAgainstMoves(attacker) && !isRooted(attacker);
    }

    /**
     * Vital Throw (EoS, `TryHurl`, doc 83 §3.15): `holder` throws the foe that
     * just hit it, by Fling's own throw. With another foe in reach the two
     * collide, `BALANCE.flingDamage` each. With none the attacker is only
     * thrown clear, onto a free tile of the holder's room (one draw), unhurt.
     */
    private static hurlAttacker(holder: DungeonEntity, attacker: DungeonEntity, context: TurnEngineContext): void {
        const struck = this.throwTarget(holder, attacker, context);
        if (!struck) {
            const tiles = this.clearTilesAround(holder, attacker, context);
            const landing = tiles.length > 0 && context.placeEntity ? pick(tiles) : null;
            if (landing && context.placeEntity?.(attacker, landing, { quiet: true })) {
                context.addMessage('dungeon.log.status.vitalThrow.thrown', { name: who(attacker), source: who(holder) });
            }
            return;
        }
        context.addMessage('dungeon.log.combat.flung', {
            name: who(holder),
            target: who(attacker),
            other: who(struck),
        });
        const landing = this.freeTileAround(struck.position, attacker, context, holder.position);
        if (landing) context.placeEntity?.(attacker, landing, { quiet: true });
        const move = getPMDMove(VITAL_THROW_MOVE);
        for (const body of [attacker, struck]) {
            const { boostDeltas } = this.landFlatHit(holder, body, VITAL_THROW_MOVE, BALANCE.flingDamage, move, context);
            if (boostDeltas && isFoeBody(body)) context.reportEnemyBoosts?.(body.id, boostDeltas);
        }
        // No result of this strike names the one it was thrown at.
        context.noteBondShare?.(struck, BALANCE.flingDamage);
    }

    /**
     * The free tiles a thrown `body` may land on when it hits nobody: the
     * holder's room within `BALANCE.flingRangeTiles`, or within
     * `BALANCE.vitalThrowCorridorTiles` of a holder in a corridor. A team
     * member never lands where it could not walk to the stairs (`footingFor`).
     */
    private static clearTilesAround(
        holder: DungeonEntity,
        body: DungeonEntity,
        context: TurnEngineContext,
    ): { x: number; y: number }[] {
        const room = context.getRoomIndex?.(holder.position) ?? NO_ROOM;
        const reach = room === NO_ROOM ? BALANCE.vitalThrowCorridorTiles : BALANCE.flingRangeTiles;
        const holds = context.footingFor?.(body);
        const tiles: { x: number; y: number }[] = [];
        for (let y = holder.position.y - reach; y <= holder.position.y + reach; y++) {
            for (let x = holder.position.x - reach; x <= holder.position.x + reach; x++) {
                const pos = { x, y };
                if (!context.isWalkable(pos) || context.getEntityAt(pos)) continue;
                if ((context.getRoomIndex?.(pos) ?? NO_ROOM) !== room) continue;
                if ((context.isWalkableFor?.(body, pos) ?? true) && (holds?.(pos) ?? true)) tiles.push(pos);
            }
        }
        return tiles;
    }

    /**
     * A damaging move's heal in place of its hit: `share` of the target's max
     * HP. Present's gift (`presentHealFraction`, foe or friend alike, the
     * gift does not ask whose side it lands on) and Pollen Puff on a
     * teammate (`pollenPuffAllyHealShare`). Heal Block refuses it.
     */
    private static resolveGiftHeal(
        attacker: DungeonEntity,
        target: DungeonEntity,
        move: PMDMove | null,
        context: TurnEngineContext,
        share: number,
    ): CombatResult {
        const blocked = isHealBlocked(target);
        const heal = blocked ? 0 : Math.min(
            target.stats.maxHp - target.stats.hp,
            Math.max(1, Math.floor(target.stats.maxHp * share)),
        );
        const line = blocked
            ? logLine('dungeon.log.status.healBlock.blocked', { name: who(target) })
            : heal > 0
              ? recovered(target, heal)
              : logLine('dungeon.log.combat.hp-full', { name: who(target) });
        if (heal > 0) target.stats.hp += heal;
        context.addMessage(line);
        return {
            hit: true,
            damage: 0,
            messages: [line],
            targetDefeated: false,
            targetId: target.id,
            ...moveVfx(attacker, move, context),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            ...(heal > 0 ? { healed: heal } : {}),
        };
    }

    /**
     * The EoS reactive states, on a hit the holder survived, each by its row
     * in `REACTIVE_STATE_RULES` (`move-rules/counter.ts`):
     *  - Counter (and Payback, which lays it) returns the same damage from a
     *    physical move or the regular attack;
     *  - Mirror Coat does the same for a special move;
     *  - Metal Burst answers any hit, for half the damage;
     *  - Shell Trap's trap answers a physical move or the regular attack
     *    with no damage sent back here: the hit springs it, and the engine
     *    has the holder use Shell Trap once the hit has resolved
     *    (`springTrap`, doc 83 §3.15);
     *  - Vital Throw answers a physical move or the regular attack by
     *    throwing the attacker (`hurlAttacker`), when it can be thrown.
     * Each answers only an attacker next to the holder (EoS: "back to any
     * adjacent opponents"), so a hit from range goes unanswered. One state
     * answers one hit, in that order. Only a hostile attacker is answered:
     * confused friendly fire is not something to retaliate for.
     *
     * A bag item's Counter (`physicalCounter`, doc 88 §8 EX-6a:
     * `exclusiveCounter`) is a permanent Counter status of the item's share
     * (all of it, or a quarter), under the same rules. It answers only a hit
     * no reactive state answered: the status and the item are one question,
     * as an ability and an item of one kind are (EX-1c).
     */
    private static reflectDamage(
        holder: DungeonEntity,
        attacker: DungeonEntity,
        category: string | undefined,
        damage: number,
        context: TurnEngineContext,
    ): void {
        if (damage <= 0 || holder.stats.hp <= 0 || attacker.stats.hp <= 0) return;
        if (attacker.id === holder.id || !areHostile(attacker, holder)) return;
        if (chebyshev(attacker.position, holder.position) > 1) return;
        if (category !== 'Physical' && category !== 'Special') return;
        const state = REACTIVE_STATES.find(reactive => {
            const { answers, reply } = REACTIVE_STATE_RULES[reactive];
            if (!hasStatus(holder, reactive) || (answers !== 'any' && answers !== category)) return false;
            return reply !== 'throw' || this.canBeThrown(attacker, context);
        });
        if (!state) {
            const counter = category === 'Physical' ? exclusiveCounter(holder.stats) : null;
            if (counter) this.reflectForItem(holder, attacker, counter, damage, context);
            return;
        }
        if (state === 'vitalThrow') {
            this.hurlAttacker(holder, attacker, context);
            return;
        }
        const rule = REACTIVE_STATE_RULES[state];
        if (rule.reply !== 'reflect') {
            if (!context.springTrap) return;
            context.addMessage(ANSWERED_KEYS[state], { name: who(holder) });
            context.springTrap(holder, state);
            return;
        }
        const amount = Math.max(1, Math.floor(damage * rule.reflectScalar));
        context.recordFatalDamage?.(attacker, {
            source: holder.speciesName,
            move: statusNameLine(state),
            damage: amount,
        });
        attacker.stats.hp = Math.max(0, attacker.stats.hp - amount);
        context.addMessage(ANSWERED_KEYS[state], {
            name: who(attacker),
            source: who(holder),
            amount,
        });
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: attacker.id,
            damage: amount,
            remainingHp: attacker.stats.hp,
            visualDelayMs: 0,
        });
        if (attacker.stats.hp <= 0) {
            context.addMessage(fainted(attacker));
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: attacker.id,
                defeatedBy: holder.id,
            });
        }
        this.enrageUnreported(attacker, context);
    }

    /**
     * A bag item's Counter answering a physical hit (`reflectDamage`): its
     * share of the damage, floored and at least 1, flat as a Counter status's
     * is, named by the item in the log.
     */
    private static reflectForItem(
        holder: DungeonEntity,
        attacker: DungeonEntity,
        counter: ExclusiveCounter,
        damage: number,
        context: TurnEngineContext,
    ): void {
        const amount = Math.max(1, Math.floor(damage * counter.fraction));
        context.recordFatalDamage?.(attacker, {
            source: holder.speciesName,
            move: counter.name,
            damage: amount,
        });
        attacker.stats.hp = Math.max(0, attacker.stats.hp - amount);
        context.addMessage('dungeon.log.item.exclusive-counter', {
            name: who(attacker),
            source: who(holder),
            item: counter.name,
            amount,
        });
        emitCombat(context, AppEvents.ENTITY_DAMAGED, {
            entityId: attacker.id,
            damage: amount,
            remainingHp: attacker.stats.hp,
            visualDelayMs: 0,
        });
        if (attacker.stats.hp <= 0) {
            context.addMessage(fainted(attacker));
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: attacker.id,
                defeatedBy: holder.id,
            });
        }
        this.enrageUnreported(attacker, context);
    }

    /**
     * The accuracy roll: no draw at all for a sure hit, otherwise exactly one
     * against `strikeHitChance` (strike-inputs.ts).
     */
    private static checkAccuracy(
        moveAccuracy: number,
        attacker: DungeonEntity,
        target: DungeonEntity,
        weather: string | null | undefined,
        moveId: string | undefined,
        context: TurnEngineContext,
    ): boolean {
        if (strikeIsSureHit(moveAccuracy, attacker, target)) return true;
        // Victory Star moves the threshold of the one draw, never the draws.
        const star = abilityTeamAccuracyScalar(attacker, context.getFloorBodies?.() ?? []);
        return chance(strikeHitChance(moveAccuracy, attacker, target, weather, moveId, star));
    }
}
