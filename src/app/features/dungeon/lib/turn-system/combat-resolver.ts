import { EventBus, AppEvents, type EventMap } from '../../../../shared/events';
import { areHostile, isEnemy } from './entity-queries';
import { DIR_ORDER, DIRECTION_OFFSETS, chebyshev, dirToDelta, manhattan } from '../../../../shared/lib/grid/grid-util';
import { isDevMode } from '@angular/core';
import {
    calculatePMDDamage,
    getPMDMove,
    moveDamageRule,
    MovePowerError,
    PMD_VARIABLE_DAMAGE,
    rollMagnitude,
    rollPresent,
    rollPsywave,
    stageToMultiplier,
    pmdGenerations,
    variableMoveType,
} from '../../../../shared/lib/pokemon-data';
import type { PMDBeamShape, PMDDamageResult, PMDMove, PMDVfxAnchor } from '../../../../shared/lib/pokemon-data';
import { applyEnemyDamageTuning } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { getItemDef } from '../../../../shared/config/item-registry';
import type { CombatEvent, DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { logLine, type AddMessage, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import {
    blocksIncomingCrits,
    critAssured,
    destinyBondedTo,
    floatsOverGround,
    hasAfflictingStatus,
    hasStatus,
    hasSureShot,
    isEnduring,
    isHealBlocked,
    isMoveProof,
    isRooted,
    mapDexStatus,
    mistBlocksStatDrop,
    screenScalarFor,
    STATUS_META,
    statusAccuracyStages,
    statusUnaffectedMessage,
} from './status-engine';
import {
    resolveDefenderOnHit,
    abilityAbsorbs,
    abilityBlocksCrit,
    abilityBlocksStatDrop,
    abilitySurvivesOHKO,
    abilityAccuracyStageBonus,
    abilityBlocksMoveFlag,
    abilityBlocksSecondaries,
    abilityCritBonus,
    abilityEvasionStageBonus,
    abilityExtraPpCost,
    abilityIgnoresRecoil,
    abilityMaxesOffenseOnCrit,
    abilityPairSpecialScalar,
    abilityPausesAfterMove,
    abilityResistsWarp,
    abilityReversesDrain,
    abilitySecondaryChanceScalar,
    abilityStatChangeScalar,
    abilitySuppressesExplosions,
    abilityWondersGuard,
    activeAbility,
} from './ability-engine';
import { genderOf } from './gender';
import {
    iqSureHit,
    iqHealMultiplier,
    iqBlocksCrit,
    iqAccuracyPenalty,
    iqAccuracyMultiplier,
    iqCritBonus,
    iqHitAndRunner,
    HIT_AND_RUNNER_CHANCE,
    resolveIqCounter,
    iqIntimidator,
    INTIMIDATOR_CHANCE,
    applyPracticeSwingerOnMiss,
    iqErraticPlayer,
    iqCheerleader,
    CHEERLEADER_ATK_STAGES,
    iqBodyguard,
    BODYGUARD_HP_FRACTION,
    iqWaryFighter,
    iqNoCharger,
    NO_CHARGER_EXTRA_PP,
} from './iq-skills';
import { chance, gameplayRng, pick, randInt } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RangeResolver } from './range-resolver';
import { addTimedTravelSpeed } from './travel-speed';
import { floorConditionDamageScale, floorMoveType, isGrounded, wonderRoomActive } from './floor-conditions';
import {
    ACUPRESSURE_MOVE,
    ACUPRESSURE_STAGES,
    ACUPRESSURE_STATS,
    AURORA_VEIL_MOVE,
    BEAT_UP_MOVE,
    BELLY_DRUM_MOVE,
    BIDE_MOVE,
    BLOW_AWAY_MOVES,
    COMEUPPANCE_MOVE,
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
    MOVE_CALLERS,
    MOVE_HEALS,
    MOVE_INFLICTED_STATUSES,
    NAPPING_MOVE,
    NON_GHOST_CURSE_BOOSTS,
    PAIN_SPLIT_MOVE,
    PERISH_SONG_MOVE,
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
    WEATHER_SETTING_MOVES,
    strikesOnCast,
    type StageKey,
    type MoveHealRule,
} from './move-support';
import { who } from './log-ref';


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
    const stagger = event === AppEvents.ENTITY_DAMAGED ? (context.hitStaggerMs?.() ?? 0) : 0;
    if (stagger > 0) {
        const damaged = payload as EventMap[typeof AppEvents.ENTITY_DAMAGED];
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            ...damaged,
            visualDelayMs: (damaged.visualDelayMs ?? 0) + stagger,
        });
        return;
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

/**
 * The move the REGULAR attack (spacebar / A) borrows its power, accuracy and
 * range from. It is cast typeless (see CombatResolver.resolve), so this is a
 * stat block, not the Normal-type move — Ghosts are not immune to a swing.
 */
export const REGULAR_ATTACK_MOVE = 'Tackle';

/** A stat stage with nothing on it, on the PMD 0–20 scale. */
const NEUTRAL_STAGE = 10;

/**
 * The VFX fields every CombatResult carries off its move, in one place —
 * they travel together (a key is useless to the renderer without its
 * fallback and its animation shape) and are spread at nine sites. A5 added
 * the three beam fields to the same bundle for the same reason.
 */
function moveVfx(
    move?: {
        particleKey?: string;
        particleFallbackKey?: string;
        animationType?: string;
        beamKey?: string;
        beamFallbackKey?: string;
        beamShape?: PMDBeamShape;
        vfxAnchor?: PMDVfxAnchor;
    } | null,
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

export interface CombatResult {
    hit: boolean;
    damage: number;
    /** i18n log lines (doc 30 §1.7), never finished sentences. */
    messages: LogLine[];
    targetDefeated: boolean;
    targetId?: string;
    particleKey?: string;
    /** Played when `particleKey` has no sheet (doc 30 §1.7) — the move's
     *  TYPE burst, so a move the manifest never shipped still reads as an
     *  attack of the right element instead of rendering nothing. */
    particleFallbackKey?: string;
    animationType?: string;
    /** Beam drawn along the hit line under the particle (doc 30 §3.3). */
    beamKey?: string;
    /** Beam drawn in place of the type burst when `particleKey` has no sheet. */
    beamFallbackKey?: string;
    /** `column` = a strike from above rather than a cast along the line. */
    beamShape?: PMDBeamShape;
    /** `user`: the particle plays on the attacker, not here (`inferVfxAnchor`). */
    vfxAnchor?: PMDVfxAnchor;
    attackerPosition?: { x: number; y: number };
    targetPosition?: { x: number; y: number };
    /** Multiplayer replication (doc 10 §2): what this resolution actually
     *  applied, so the host can broadcast identical numbers to puppets. */
    isCritical?: boolean;
    typeEffectiveness?: number;
    statusApplied?: string[];
    /** PMD stat-stage deltas applied to the TARGET (post-clamp), by key. */
    boostDeltas?: Record<string, number>;
    healed?: number;
    /**
     * Statuses this resolution took OFF the target (a Heal Bell, Refresh,
     * Healing Wish): `ReplicatedHit.cured` on the wire, removed on every copy
     * before `statusApplied` lands.
     */
    cured?: string[];
    /**
     * This target's place in its strike's order, 0-based (doc 07 §3.5): an
     * area move resolves its targets one at a time, and playback staggers
     * each hit by `aoeHitStaggerMs(hitIndex)`. Absent on a result that is
     * not one of a strike's targets (a charge turn, a whiff at nothing, the
     * moves `resolveStrike` branches by name).
     */
    hitIndex?: number;
}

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

const fainted = (entity: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.fainted', { name: who(entity) });

const tookDamage = (target: DungeonEntity, damage: number): LogLine =>
    logLine('dungeon.log.combat.took-damage', {
        name: who(target),
        damage,
        hp: Math.max(0, target.stats.hp),
        maxHp: target.stats.maxHp,
    });

const recovered = (target: DungeonEntity, amount: number): LogLine =>
    logLine('dungeon.log.combat.recovered', { name: who(target), amount });

const superEffective = (target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.super-effective', { target: who(target) });

const notVeryEffective = (target: DungeonEntity): LogLine =>
    logLine('dungeon.log.combat.not-very-effective', { target: who(target) });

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
function addDeltas(into: Record<string, number>, more: Record<string, number>): void {
    for (const [key, delta] of Object.entries(more)) into[key] = (into[key] ?? 0) + delta;
}

/** An `AddMessage` that collects into `lines` rather than printing. */
function collectInto(lines: LogLine[]): AddMessage {
    return (key, params) => lines.push(typeof key === 'string' ? logLine(key, params) : key);
}

/** What one use of a move settled before it reached any target. */
interface MoveUse {
    /** Magnitude's level, rolled once on the resolving client. */
    magnitudeLevel?: number;
    /** Spit Up's stocks, already taken off the user. */
    stockpileCount?: number;
    /** Present's gift: a power, or 0 for the heal (`rollPresent`). */
    presentPower?: number;
    /** Psywave's share of the user's level, in percent (`rollPsywave`). */
    psywavePercent?: number;
    /** Me First's factor on the called move's damage (`EntityAction.damageScale`). */
    damageScale?: number;
}

/**
 * Record a landed hit in the target's damage memory (`lastDamageTaken`):
 * the per-category payback Comeuppance reads, and — while the target is
 * biding — Bide's store. The one writer, so a host-resolved hit and a
 * replicated one remember the same thing.
 */
function noteDamageTaken(
    target: DungeonEntity,
    category: string | undefined,
    damage: number,
): void {
    if (damage <= 0) return;
    const memory = { ...target.stats.lastDamageTaken };
    if (category === 'Physical') memory.physical = damage;
    if (category === 'Special') memory.special = damage;
    if (target.stats.charging?.moveName === BIDE_MOVE) memory.bide = (memory.bide ?? 0) + damage;
    target.stats.lastDamageTaken = memory;
}

/** The line each reactive state prints when it answers a hit (`reflectDamage`). */
const REFLECTED_KEYS = {
    counter: 'dungeon.log.status.counter.reflected',
    mirrorCoat: 'dungeon.log.status.mirrorCoat.reflected',
    metalBurst: 'dungeon.log.status.metalBurst.reflected',
} as const;

/**
 * The production fallback when the damage calc fails (a bug, which throws in
 * dev). `BALANCE.unresolvedMoveDamage` is the range.
 */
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
     * Keep our existing dex hit counts/odds and damage balance (doc 16).
     */
    static *strikes(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
    ): Generator<() => CombatResult[]> {
        const multihit = action.moveName
            ? pmdGenerations.get(9).moves.get(action.moveName)?.multihit
            : undefined;
        if (!multihit) {
            yield () => this.resolveStrike(attacker, action, context);
            return;
        }
        // Lock the original targets: a KO must not retarget the next body
        // down a projectile's line. Bodyguard can still intercept each hit.
        const targets = RangeResolver.findTargetsInRange(
            attacker, action.moveName!, context, action.confused,
        );
        if (targets.length === 0) {
            yield () => this.resolveStrike(attacker, action, context, targets);
            return;
        }
        const count = this.rollMultihitCount(multihit as number | number[]);
        let landed = 0;
        for (let strike = 0; strike < count; strike++) {
            const living = targets.filter(target => target.stats.hp > 0);
            if (attacker.stats.hp <= 0 || living.length === 0) break;
            yield () => {
                const results = this.resolveStrike(attacker, action, context, living);
                landed += results.filter(result => result.hit && result.damage > 0).length;
                return results;
            };
        }
        if (landed > 0) context.addMessage('dungeon.log.combat.multihit', { count: landed });
    }

    /** Resolve one strike, with normal moves retaining one result per target. */
    private static resolveStrike(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
        strikeTargets?: DungeonEntity[],
    ): CombatResult[] {
        // No moveName = the REGULAR attack (spacebar/A): always plain
        // Tackle, the PMD standard-attack analog. It used to fall back to
        // moves[0] — a Shinx whose first move was Spark got free STAB Spark
        // damage on every basic attack (no PP), out-damaging its own cast
        // moves and reading as "Tackle the move is weaker than spacebar".
        // It borrows Tackle's power/accuracy/range but is TYPELESS (PMD's
        // regular attack has no type at all): no STAB, no weakness, no
        // resistance, and — unlike Tackle the move — Ghosts are not immune.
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
        if (!isRegularAttack) attacker.stats.lastMoveUsed = moveName;

        // Look up move data for logging & messages
        let moveData: PMDMove | null = null;
        try {
            moveData = getPMDMove(moveName);
        } catch {
            /* fallback */
        }

        const rangeStr = moveData?.range ?? 'front-1';

        // Two-turn charge moves (Solar Beam, Fly, Dig…): the first use only
        // charges — the turn engine auto-fires the stored move next turn
        // with chargedRelease set. Attacker-local state: in MP the release
        // turn replicates like any attack, the charge turn replicates as a
        // no-damage action.
        const dexEarly = pmdGenerations.get(9).moves.get(moveName);
        if (dexEarly?.flags.charge && !action.chargedRelease) {
            // PMD/mainline sun rule: Solar Beam skips its charge in sunshine
            const sunnySkip = moveName === 'Solar Beam' && context.getWeather?.() === 'sunny';
            // No-Charger IQ (doc 16): the charge turn is skipped outright and
            // the saved turn is paid for in PP. The move then falls through
            // and resolves NOW, exactly as the sunny Solar Beam does — which
            // is what "take 1 turn, using 2 PP" means.
            const noCharger = iqNoCharger(attacker);
            if (noCharger) {
                context.spendExtraPp?.(attacker, moveName, NO_CHARGER_EXTRA_PP);
            }
            if (!sunnySkip && !noCharger) {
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

        // The four EoS effects that are not a hit on the tiles in range
        // (move-support.ts), branched before range resolution for that
        // reason. Counter, Mirror Coat and Metal Burst are not here: they
        // are reactive STATES the user puts on itself, so they ride the
        // defensive-state branch below.
        if (moveName === COMEUPPANCE_MOVE) {
            return [this.resolveComeuppance(attacker, action, moveData, context)];
        }
        if (moveName === BIDE_MOVE) {
            return [this.resolveBide(attacker, action, moveData, context)];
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
        // Roar / Whirlwind (the one in front, blown down the line).
        if (MOVE_CALLERS[moveName]) {
            return this.resolveCalledMove(attacker, action, moveName, moveData, context);
        }
        if (moveName === HAZE_MOVE) {
            return this.resolveHaze(attacker, action, moveData, context);
        }
        if (moveName === TRICK_ROOM_MOVE) {
            return this.resolveTrickRoom(attacker, moveData, context);
        }
        if (BLOW_AWAY_MOVES.has(moveName)) {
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
                    ...moveVfx(moveData),
                    attackerPosition: { ...attacker.position },
                },
            ];
        }

        // Defensive states (doc 30 §1.1, G4a): Protect and friends are cast
        // ON the user and never resolved against anybody, so they skip range
        // resolution the way the weather setters do.
        //
        // Safeguard's canon PMD range is "all team members in the room"
        // (pmd-canon-ranges ROOM_PARTY) and this grants it per-entity
        // instead: a CombatResult replicates ONE target's status to puppets
        // (doc 10 §2), so a room-wide grant would land on the caster's
        // screen only. Per-entity is also what the ticket's EoS rules for
        // Reflect/Light Screen/Mist already say.
        const defensiveState = DEFENSIVE_STATUS_MOVES[moveName];
        if (defensiveState) {
            return [
                this.resolveDefensiveState(attacker, moveName, defensiveState, moveData, context),
            ];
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
        if (moveName === PERISH_SONG_MOVE) {
            return this.resolvePerishSong(attacker, moveData, context);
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
                    ...moveVfx(moveData),
                    attackerPosition: { ...attacker.position },
                },
            ];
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
            return [this.resolveTeleport(attacker, moveData, context)];
        }

        // Self-targeting moves (Recover, Swords Dance…) never enter range
        // resolution — findTargetsInRange excludes the attacker itself.
        if (moveData && (moveData.range === 'self' || moveData.target === 'self')) {
            context.addMessage(usedMove(attacker, moveName));
            return [this.resolveStatusEffect(attacker, attacker, moveName, moveData, context)];
        }

        // Find all valid targets using RangeResolver. Bodyguard IQ then swaps a
        // low-HP victim for an adjacent ally shielding it (host-authoritative in
        // MP, like the other on-hit IQ reactions).
        const targets = (strikeTargets ?? RangeResolver.findTargetsInRange(
            attacker,
            moveName,
            context,
            action.confused,
        )).map(t => this.redirectBodyguard(t, attacker, context));

        console.debug(
            `[Combat] ${attacker.speciesName} used ${moveName} (${
                moveData?.category ?? '?'
            }/${rangeStr}) → ${targets.length} target(s)`,
        );

        if (targets.length === 0) {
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
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [],
                    targetDefeated: false,
                    ...moveVfx(moveData),
                    attackerPosition: { ...attacker.position },
                },
            ];
        }

        // Once per USE, never per target (doc 55): this runs where the strike
        // resolves, which is the floor host on a shared floor, and every
        // target below reads the same level. Other screens get the level as
        // this log line and the damage as the strike's hits; they never roll.
        const use: MoveUse = {};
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
        if (moveData?.id === 'psywave') use.psywavePercent = rollPsywave();
        if (action.damageScale !== undefined) use.damageScale = action.damageScale;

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
            // A user knocked out by what it hit (Rough Skin, Liquid Ooze,
            // recoil, Counter, Aftermath) stops there; a status it caught
            // (Static, Flame Body) does not.
            if (attacker.stats.hp <= 0) break;
        }

        // Hyper Beam / Giga Impact: a landed hit costs next turn (consumed
        // like cringe by the status engine's canAct)
        if (
            dexEarly?.self?.volatileStatus === 'mustrecharge' &&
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

        // Explosion / Self-Destruct: the user faints, hit or miss (mainline
        // rule) — same body-cleanup path as a recoil self-KO (dead-sweep /
        // handlePlayerDown pick it up from 0 HP). Damp is the exception: the
        // user does not faint, which is what Damp's line in
        // pmd-ability-effects.ts promises. The hits it made still land.
        const damp =
            dexEarly?.selfdestruct === 'always'
                ? abilitySuppressesExplosions(this.everyoneOnFloor(context))
                : undefined;
        if (damp) {
            context.addMessage('dungeon.log.ability.prevents-explosions', {
                name: who(damp),
                ability: damp.stats.ability ?? '',
            });
        }
        if (!damp && dexEarly?.selfdestruct === 'always' && attacker.stats.hp > 0) {
            emitCombat(context, AppEvents.SCREEN_FLASH, { preset: 'explosion' });
            context.recordFatalDamage?.(attacker, { source: attacker.speciesName, move: moveName, damage: attacker.stats.hp });
            attacker.stats.hp = 0;
            context.addMessage('dungeon.log.combat.blew-up', { name: who(attacker) });
            context.addMessage(fainted(attacker));
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: attacker.id,
                damage: attacker.stats.maxHp,
                remainingHp: 0,
                visualDelayMs: 0,
            });
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: attacker.id,
                defeatedBy: attacker.id,
            });
        }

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
            ...moveVfx(move),
            attackerPosition: { ...attacker.position },
            targetPosition: target ? { ...target.position } : undefined,
        };
        if (!target) return base;

        const messages: LogLine[] = [];
        if (hit.miss) {
            messages.push(
                logLine('dungeon.log.combat.missed', {
                    name: who(attacker),
                    move: moveName,
                    target: who(target),
                }),
            );
            for (const msg of messages) context.addMessage(msg);
            return { ...base, messages };
        }

        context.addMessage(usedMoveOn(attacker, moveName, target));

        if ((hit.eff ?? 1) > 1) {
            messages.push(superEffective(target));
        } else if ((hit.eff ?? 1) < 1 && (hit.eff ?? 1) > 0) {
            messages.push(notVeryEffective(target));
        }
        if (hit.crit) messages.push(logLine('dungeon.log.combat.critical'));

        let targetDefeated = false;
        if (hit.damage > 0) {
            if (real) context.recordFatalDamage?.(target, { source: attacker.speciesName, move: moveName, damage: hit.damage });
            target.stats.hp -= hit.damage;
            if (real) noteDamageTaken(target, move?.category, hit.damage);
            messages.push(tookDamage(target, hit.damage));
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
            }
        }

        if (real) {
            // A team cure's half (Heal Bell, Healing Wish): off before
            // anything this hit lays, the wire's order (`ReplicatedHit.cured`).
            for (const statusName of hit.cured ?? []) {
                context.cureStatusOnEntity?.(target, statusName as StatusType);
            }
            for (const statusName of hit.status ?? []) {
                context.applyStatusToEntity?.(target, statusName as StatusType);
            }
            if (hit.boosts) this.applyStatStageDeltas(target, hit.boosts, messages, context);
            if (hit.heal && hit.heal > 0) {
                target.stats.hp = Math.min(target.stats.maxHp, target.stats.hp + hit.heal);
                messages.push(recovered(target, hit.heal));
            }
        }

        for (const msg of messages) context.addMessage(msg);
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
     * puts the state up or says out loud that it failed.
     */
    private static resolveDefensiveState(
        attacker: DungeonEntity,
        moveName: string,
        state: StatusType,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        context.addMessage(usedMove(attacker, moveName));

        const messages: LogLine[] = [];
        const statusApplied: string[] = [];
        // Protect decays on consecutive use; every other state just fails
        // when it is already up (StatusEngine.apply refuses a duplicate).
        const guarded = state !== 'protect' || this.rollProtectGuard(attacker, context);
        if (guarded && context.applyStatusToEntity?.(attacker, state)) {
            statusApplied.push(state);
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
            particleKey: moveData?.particleKey,
            animationType: moveData?.animationType,
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
            statusApplied,
        };
    }

    /**
     * Curse — the move that is two moves (doc 30 §1.1, G4b).
     *
     * A GHOST user pays `BALANCE.curseUserHpFraction` of its own max HP to
     * lay a timed bleed on whatever stands in front of it. Everyone else
     * casts the stat trade (`NON_GHOST_CURSE_BOOSTS`) on itself, which is
     * what the mainline `onModifyMove` would have produced and what the
     * ticket means by "already handled" — it goes through the ordinary stage
     * path, Mist and Clear Body included.
     *
     * The HP price is paid whether or not the curse lands, exactly as in the
     * mainline: it is the cost of the attempt. It can't kill the user (a
     * floor of 1 HP), because a self-KO here would fire the faint pipeline
     * mid-resolution with no killer to credit.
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
        };

        if (!attacker.stats.types.includes('Ghost')) {
            const messages: LogLine[] = [];
            const boostDeltas = this.applyStatStages(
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

        const cost = Math.min(
            attacker.stats.hp - 1,
            Math.max(1, Math.floor(attacker.stats.maxHp * BALANCE.curseUserHpFraction)),
        );
        const messages: LogLine[] = [];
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

        const statusApplied: string[] = [];
        if (target && context.applyStatusToEntity?.(target, 'curse', attacker)) {
            statusApplied.push('curse');
        } else if (!target) {
            context.addMessage('dungeon.log.combat.failed');
            messages.push(logLine('dungeon.log.combat.failed'));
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
        // before it stands one when that would leave the user at 0.
        const cost =
            moveName === SHED_TAIL_MOVE
                ? Math.max(1, Math.floor(attacker.stats.maxHp * BALANCE.shedTailHpFraction))
                : 0;
        const decoy = cost < attacker.stats.hp ? (context.spawnDecoy?.(attacker) ?? null) : null;
        if (decoy) {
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
        };
    }

    /**
     * Healing Wish (EoS, HEALING_WISH_MOVE): every teammate in the room is
     * restored to full HP and cured, then the user drops to 1 HP. The canon
     * range is the team INCLUDING the user, and the user is exactly the one
     * body it does not heal, so it is branched before range resolution and
     * the user is taken out of the list. Nobody to heal is a failure that
     * costs nothing — the price is paid only for a wish that lands.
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
        };
        const team = RangeResolver.findTargetsInRange(attacker, HEALING_WISH_MOVE, context, action.confused)
            .filter(target => target.id !== attacker.id && target.stats.hp > 0);
        if (team.length === 0) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            return [{ ...base, messages: [failed], targetId: attacker.id }];
        }
        const results: CombatResult[] = [];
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
            messages: [paid],
            targetId: attacker.id,
            targetPosition: { ...attacker.position },
        });
        return results;
    }

    /**
     * Teleport (EoS, TELEPORT_MOVE): the user warps somewhere else on the
     * floor, through the same `warpEntity` a Warp Seed uses — so Ingrain and
     * Suction Cups hold it in place exactly as they hold against the seed.
     */
    private static resolveTeleport(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        context.addMessage(usedMove(attacker, TELEPORT_MOVE));
        const warped = context.warpEntity?.(attacker) ?? false;
        const line = warped
            ? logLine('dungeon.log.combat.teleported', { name: who(attacker) })
            : logLine('dungeon.log.combat.failed');
        context.addMessage(line);
        return {
            hit: true,
            damage: 0,
            messages: [line],
            targetDefeated: false,
            targetId: attacker.id,
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
        };
    }

    /**
     * Perish Song (doc 30 §1.1, G4c): everything hostile to the singer, on
     * the whole FLOOR, starts counting down to a faint.
     *
     * Branched by name for two reasons at once — the dex gives it no
     * volatile to map (it is an `onHitField` we don't run), and its canon
     * range is the floor, which `RangeResolver` deliberately answers with an
     * empty tile list. Both of those would otherwise read as "the move hit
     * nothing".
     *
     * HOSTILE, not "the enemy roster": the same song sung by a wild Murkrow
     * has to reach the player's team, and `areHostile` is the one predicate
     * that answers that from either side. The singer never hears its own
     * song — EoS's own description is "all ENEMIES on the floor", which is
     * the one place this parts company with the mainline.
     *
     * One CombatResult per hearer, so the host replicates the countdown to
     * puppet clients exactly as it does any other applied status (doc 10 §2).
     */
    private static resolvePerishSong(
        attacker: DungeonEntity,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult[] {
        context.addMessage('dungeon.log.combat.used-move', {
            level: attacker.stats.level,
            name: who(attacker),
            move: PERISH_SONG_MOVE,
        });
        const hearers = (context.getAllCombatants?.() ?? []).filter(
            e => e.id !== attacker.id && e.stats.hp > 0 && areHostile(attacker, e),
        );
        const base = {
            hit: true,
            damage: 0,
            targetDefeated: false,
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
        };
        const results: CombatResult[] = [];
        for (const hearer of hearers) {
            if (!context.applyStatusToEntity?.(hearer, 'perishSong', attacker)) continue;
            results.push({
                ...base,
                messages: [],
                targetId: hearer.id,
                targetPosition: { ...hearer.position },
                statusApplied: ['perishSong'],
            });
        }
        if (results.length === 0) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            return [{ ...base, messages: [failed] }];
        }
        return results;
    }

    /**
     * A move that calls another (EoS, MOVE_CALLERS): pick the called move on
     * the seeded stream, say which, and resolve it in the caller's place —
     * the called move's own range, accuracy, damage and effects, at no PP of
     * its own. Nothing to call is a failure. On a shared floor this runs
     * where the strike resolves, so the host picks and every screen plays
     * what it picked.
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
        if (!called) {
            const failed = logLine('dungeon.log.combat.failed');
            context.addMessage(failed);
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [failed],
                    targetDefeated: false,
                    ...moveVfx(moveData),
                    attackerPosition: { ...attacker.position },
                },
            ];
        }
        context.addMessage('dungeon.log.combat.called-move', { name: who(attacker), move: called });
        const results = this.resolveStrike(attacker, {
            ...action,
            moveName: called,
            ...(caller === 'meFirst' ? { damageScale: BALANCE.meFirstDamageScale } : {}),
        }, context);
        attacker.stats.lastMoveUsed = moveName;
        return results;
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
            const boostDeltas: Record<string, number> = {};
            for (const key of PSYCH_UP_STAGES) {
                const stage = body.stats.statStages[key];
                if (stage === undefined || stage === NEUTRAL_STAGE) continue;
                boostDeltas[key] = NEUTRAL_STAGE - stage;
                body.stats.statStages[key] = NEUTRAL_STAGE;
            }
            showStageArrows(context, body, boostDeltas);
            const line = logLine('dungeon.log.combat.stats-reset', { name: who(body) });
            context.addMessage(line);
            return {
                hit: true,
                damage: 0,
                messages: [line],
                targetDefeated: false,
                targetId: body.id,
                ...moveVfx(moveData),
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
            ...moveVfx(moveData),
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
     * up to `BALANCE.blowAwayTiles`. A wall it meets costs it
     * `BALANCE.blowAwayDamage`; a Pokémon it meets costs both of them that,
     * and it stops on the tile before. What Fling cannot throw cannot be
     * blown either: a boss, a calm shopkeeper, a decoy, a body behind
     * Protect, an anchored one. A teammate's mirror on a shared floor is
     * placed by its owner, so it is refused here rather than moved on one
     * screen. Sound-based, so Soundproof turns it away.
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
        };
        const fail = (key = 'dungeon.log.combat.failed', params?: LogParams) => {
            const line = logLine(key, params);
            context.addMessage(line);
            return [{ ...base, messages: [line] }];
        };
        const target = this.frontEntity(attacker, action, context);
        if (!target || target.isBoss || target.isDecoy || target.isPassive || target.isRemotePeer) return fail();
        if (isMoveProof(target)) return fail('dungeon.log.combat.protected', { name: who(target) });
        if (abilityBlocksMoveFlag(target, pmdGenerations.get(9).moves.get(moveName)?.flags)) {
            return fail('dungeon.log.ability.blocked-move', {
                name: who(target),
                ability: target.stats.ability ?? '',
                move: moveName,
            });
        }
        if (abilityResistsWarp(target)) {
            return fail('dungeon.log.ability.suction-cups', {
                name: who(target),
                ability: target.stats.ability ?? '',
            });
        }
        if (isRooted(target)) return fail('dungeon.log.status.ingrain.anchored', { name: who(target) });

        const delta = dirToDelta(action.direction ?? attacker.direction);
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
        if (struck && !struck.isDecoy) {
            results.push(this.landFlatHit(attacker, struck, moveName, BALANCE.blowAwayDamage, moveData, context));
        }
        if (results.length === 0) {
            results.push({ ...base, hit: true, targetId: target.id, targetPosition: { ...target.position } });
        }
        results[0].messages.unshift(blown);
        return results;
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
        const bodies = context.getAllCombatants?.() ?? [];
        const candidates = also && !bodies.includes(also) ? [...bodies, also] : bodies;
        for (const body of destinyBondedTo(victim, candidates)) {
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
     * EoS Protect decay: the first guard of a streak always works, each
     * IMMEDIATE repeat multiplies the odds by BALANCE.protectConsecutiveDecay,
     * and a failure resets the streak (mainline rule) so spam self-corrects.
     * Letting `protectStreakResetTurns` elapse without attempting one forgets
     * the streak — walking away is how you get your free guard back.
     *
     * Always draws exactly one roll, including the guaranteed first use
     * (`chance(1)` can't fail — gameplayRng is [0,1)): the seeded stream must
     * not fork on per-entity state, or a replay diverges the first time
     * somebody guards.
     */
    private static rollProtectGuard(
        attacker: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        const turn = context.getTurnNumber();
        const guard = attacker.stats.protectGuard;
        // `elapsed < 0` is the clock having gone backwards — a new run, or a
        // quicksave restored onto stats that outlived their turn counter. A
        // stale streak must not follow a Pokémon into a floor it never
        // guarded on, so anything but a real 0..reset gap starts fresh.
        const elapsed = guard ? turn - guard.lastTurn : Infinity;
        const streak =
            guard && elapsed >= 0 && elapsed <= BALANCE.protectStreakResetTurns ? guard.streak : 0;
        const success = chance(Math.pow(BALANCE.protectConsecutiveDecay, streak));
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
        return applied;
    }

    /**
     * Resolve damage against a single target.
     */
    /**
     * The attacker's stat stages, raised for the Cheerleader IQ aura: if a
     * living SAME-SIDE ally on one of the 8 neighbouring tiles holds Cheerleader,
     * Attack & Sp. Atk go up CHEERLEADER_ATK_STAGES. Returns the original object
     * when there's no boost (no clone, so the common path is allocation-free and
     * a Cheerleader-less fight — e.g. the combat goldens — is byte-identical).
     */
    private static cheerleaderAdjustedStages(
        attacker: DungeonEntity,
        context: TurnEngineContext,
    ): DungeonEntity['stats']['statStages'] {
        const stages = attacker.stats.statStages;
        const attackerIsTeam = attacker.isPlayer || attacker.isAlly;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const ally = context.getEntityAt({
                    x: attacker.position.x + dx,
                    y: attacker.position.y + dy,
                });
                if (
                    ally &&
                    ally.id !== attacker.id &&
                    ally.stats.hp > 0 &&
                    (ally.isPlayer || ally.isAlly) === attackerIsTeam &&
                    iqCheerleader(ally)
                ) {
                    return {
                        ...stages,
                        atk: Math.min(20, stages.atk + CHEERLEADER_ATK_STAGES),
                        spAtk: Math.min(20, stages.spAtk + CHEERLEADER_ATK_STAGES),
                    };
                }
            }
        }
        return stages;
    }

    /**
     * Who counts as "an ally on the floor" for `entity` — the Plus/Minus
     * pairing, and nothing else so far. Floor-WIDE (the pair's lines say "on
     * its side of the floor", not "next to it"), so it asks the context for the whole side
     * rather than walking the eight neighbours the way Cheerleader does.
     *
     * A hostile's companions are the other hostiles; a team member's are the
     * party — the LEADER included, which is why the leader is asked for
     * separately: `getAllAllies` deliberately excludes them, so without this
     * a Minus ally would never find the Plus on the Pokémon walking in front
     * of it while the leader found the ally fine. Returns an empty list when
     * the context offers neither hook, which is the right answer for a bare
     * spec harness: no partner, no boost.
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

    private static floorCompanionsOf(
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): readonly DungeonEntity[] {
        if (!entity.isPlayer && !entity.isAlly) return context.getAllEnemies?.() ?? [];
        const leader = context.getTeamLeader?.();
        const allies = context.getAllAllies?.() ?? [];
        return leader ? [leader, ...allies] : allies;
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
        use: MoveUse = {},
    ): CombatResult {
        const messages: LogLine[] = [];

        // Roll for accuracy
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            move = null;
        }

        // Protect (doc 30 §1.1): no damage and no status FROM MOVES. Checked
        // BEFORE the accuracy roll — a guard is not a dodge, so it holds
        // against sure-hit moves too, and the attacker's Practice Swinger
        // must not read a blocked swing as a whiff it can profit from.
        // One chokepoint for damage and status alike: status moves resolve
        // through here as well, and the secondaries never get reached.
        if (target.id !== attacker.id && isMoveProof(target)) {
            const blocked = move?.category === 'Status'
                ? statusUnaffectedMessage(target)
                : logLine('dungeon.log.combat.protected', { name: who(target) });
            context.addMessage(blocked);
            return {
                hit: false,
                damage: 0,
                messages: [blocked],
                targetDefeated: false,
                targetId: target.id,
                particleKey: move?.particleKey,
                animationType: move?.animationType,
                vfxAnchor: move?.vfxAnchor,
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
                ability: target.stats.ability ?? '',
                move: moveName,
            });
            context.addMessage(blocked);
            return {
                hit: false,
                damage: 0,
                messages: [blocked],
                targetDefeated: false,
                targetId: target.id,
                ...moveVfx(move),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // A linked chain taxes every cast in it. Scaling the move's OWN
        // accuracy keeps a PMD sure-hit (accuracy 0) sure — see
        // `EntityAction.accuracyScale`.
        const moveAccuracy = (move?.accuracy ?? 100) * accuracyScale;
        if (!this.checkAccuracy(moveAccuracy, attacker, target, context.getWeather?.())) {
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
            return {
                hit: false,
                damage: 0,
                messages: [missMsg],
                targetDefeated: false,
                targetId: target.id,
                ...moveVfx(move),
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
            (move?.range ?? 'front-1') === 'front-1' &&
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
                ...moveVfx(move),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        const rule = move ? moveDamageRule(move.id) : undefined;

        // Present's other gift: the target is HEALED, not hit. After every
        // guard and the accuracy roll, as a damaging Present's would be, and
        // before the crit roll, because a gift of HP has nothing to crit.
        if (rule === 'present' && use.presentPower === 0) {
            return this.resolvePresentHeal(attacker, target, move, context);
        }

        // What Hidden Power / Natural Gift are this use (pmd-move-power.ts).
        // Both reach the calc with the same inputs, so the type every
        // reaction below reads is the type the damage roll used.
        const dungeonId = context.getDungeonId?.();
        const naturalGiftItem = attacker.heldItem ? (getItemDef(attacker.heldItem)?.name ?? null) : null;
        const variableType = move ? variableMoveType(move.id, { dungeonId, naturalGiftItem }) : undefined;

        // The type every type-keyed reaction downstream reads. A typeless
        // regular attack has none, so Volt Absorb can't drink it and
        // Type-Advantage Master can't sharpen it — Tackle's Normal typing is
        // an implementation detail of the damage roll, not a property of the
        // swing.
        // Ion Deluge (dungeon moves 2/2) retypes a Normal move — after the
        // variable types, so a Hidden Power that rolled Normal is caught too.
        const conditions = context.getFloorConditions?.() ?? [];
        const floorType = typeless ? undefined : floorMoveType(variableType ?? move?.type, conditions);
        const effectType = typeless ? undefined : (floorType ?? variableType ?? move?.type);

        // Roll for crit — always consume the RNG (keeps the seeded stream
        // stable), but Battle/Shell Armor and the Critical Dodger IQ skill
        // force the outcome to false. Sharp Shooter / Type-Advantage Master
        // and Super Luck raise the attacker's crit THRESHOLD (no extra draw →
        // stream stable).
        // Focus Energy (EoS): a 999% ratio, so the one draw always lands —
        // still drawn, so the seeded stream keeps its shape. Lucky Chant on
        // the target turns any critical away, as the two armors do.
        const critRate = critAssured(attacker)
            ? 1
            : BALANCE.critRate +
              iqCritBonus(attacker, effectType, target.stats.types) +
              abilityCritBonus(attacker);
        const isCritical =
            chance(critRate) &&
            !abilityBlocksCrit(target) &&
            !iqBlocksCrit(target) &&
            !blocksIncomingCrits(target);

        const dexMove = pmdGenerations.get(9).moves.get(moveName);

        // Calculate damage using the pokemon-data layer. A `'resolver'` move
        // is branched by name in `resolveStrike` and never gets here; one that
        // does is a bug the power layer throws on.
        let damageResult: PMDDamageResult;
        try {
            damageResult = calculatePMDDamage(attacker.speciesName, target.speciesName, moveName, {
                // Variable-power context (pmd-move-power.ts). Each field is
                // read only by the moves whose rule names it.
                magnitudeLevel: use.magnitudeLevel,
                stockpileCount: use.stockpileCount,
                presentPower: use.presentPower,
                psywavePercent: use.psywavePercent,
                dungeonId,
                naturalGiftItem,
                // The real bodies' HP, for the fixed-damage family — the
                // calc's own Pokemon has species HP, never these.
                attackerHp: attacker.stats.hp,
                defenderHp: target.stats.hp,
                // Dig's charge turn is this engine's "underground".
                defenderDigging: target.stats.charging?.moveName === 'Dig',
                attackerHalfSpeed: (attacker.stats.travelSpeed ?? 1) < 1,
                // A body with no roster IQ (a wild Pokémon, an escort) has 0.
                attackerIq: attacker.stats.iq ?? 0,
                movePpFraction: rule === 'pp' ? context.movePpFraction?.(attacker, moveName) : undefined,
                hitsOverride: dexMove?.multihit ? 1 : undefined,
                attackerLevel: attacker.stats.level,
                defenderLevel: target.stats.level,
                // Cheerleader IQ: an adjacent ally raises the attacker's offenses.
                attackerStatStages: this.cheerleaderAdjustedStages(attacker, context),
                defenderStatStages: target.stats.statStages,
                // Gastro Acid (dungeon moves 2/2): a suppressed ability is
                // no ability to the calc either.
                attackerAbility: activeAbility(attacker),
                defenderAbility: activeAbility(target),
                // Live HP + status state: pinch abilities (Torrent etc.),
                // engine-side HP gates (Defeatist/Multiscale), and the PMD
                // Guts/Marvel Scale modifiers all read these — the full-HP/
                // no-status defaults kept them permanently inert (or, for
                // Multiscale, permanently ON)
                attackerHpFraction:
                    attacker.stats.maxHp > 0 ? attacker.stats.hp / attacker.stats.maxHp : 1,
                defenderHpFraction:
                    target.stats.maxHp > 0 ? target.stats.hp / target.stats.maxHp : 1,
                // Guts / Marvel Scale want "is something WRONG with it" —
                // the defensive half lives in the same array, and a Reflect
                // is not a burn to profit from.
                attackerHasStatus: hasAfflictingStatus(attacker),
                defenderHasStatus: hasAfflictingStatus(target),
                isCritical,
                isTeamMember: context.neutralSides === true || attacker.isPlayer || attacker.isAlly,
                weather: context.getWeather?.() ?? undefined,
                attackerCombatBonuses: attacker.stats.combatBonuses,
                defenderCombatBonuses: target.stats.combatBonuses,
                // Erratic Player IQ sharpens type match-ups in the damage roll.
                iqSkills: iqErraticPlayer(attacker) ? ['Erratic Player'] : [],
                typeless,
                // Rivalry's gender term (doc 16). Derived, never rolled —
                // `genderOf` reads the id, so asking costs no seeded draw
                // and every peer gets the same answer for the same mob.
                attackerGender: genderOf(attacker),
                defenderGender: genderOf(target),
                // Plus / Minus: live only while the other half of the pair is
                // on the floor, which is a board question the calc can't ask.
                pairSpecialScalar: abilityPairSpecialScalar(
                    attacker,
                    this.floorCompanionsOf(attacker, context),
                ),
                // The floor conditions the calc has to know (floor-conditions.ts).
                ...(conditions.includes('gravity') ? { gravity: true } : {}),
                ...(wonderRoomActive(conditions) ? { wonderRoom: true } : {}),
                ...(floorType ? { moveType: floorType } : {}),
            });
        } catch (error) {
            // A missing rule or missing context is a bug, never a quiet 3–5:
            // it fails in dev and in every spec, and is an error everywhere.
            console.error(`[Combat] ${attacker.speciesName}'s ${moveName} → ${target.speciesName}: damage calc failed`, error);
            if (error instanceof MovePowerError && isDevMode()) throw error;
            damageResult = placeholderDamage(attacker, moveName);
        }

        // Exactly one variance draw for this landed strike.
        const rollIndex = randInt(damageResult.damageRolls.length);
        let rawDamage = Math.max(1, damageResult.damageRolls[rollIndex]);

        // The fixed-damage and one-hit-KO families: the number IS the effect
        // (a Super Fang halves, a Fissure knocks out), so no balance layer
        // below — burn, the enemy tuning knob, a screen — may move it.
        const flat = rule === 'fixed' || rule === 'ohko';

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
                ...moveVfx(move),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Burned attackers deal reduced physical damage (any side) — except
        // Guts holders: its line says a burn does not weaken their physical
        // hits, and pmd-damage already applies their statused x2 boost.
        if (
            !flat &&
            move?.category === 'Physical' &&
            hasStatus(attacker, 'burn') &&
            (attacker.stats.ability ?? '').toLowerCase() !== 'guts'
        ) {
            rawDamage = Math.max(1, Math.floor(rawDamage * BALANCE.burnPhysicalScalar));
        }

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
        const damage =
            attackerIsEnemy && targetIsPlayerSide && !flat
                ? applyEnemyDamageTuning(rawDamage, {
                      range: move?.range ?? 'front-1',
                      isBoss: attacker.isBoss,
                      isRaidBoss: attacker.isRaidBoss,
                      attackerHpFraction:
                          attacker.stats.maxHp > 0
                              ? attacker.stats.hp / attacker.stats.maxHp
                              : 1,
                  })
                : rawDamage;

        // Reflect / Light Screen (doc 30 §1.1): the TARGET's own screen
        // halves the matching category. Applied after the enemy tuning
        // layer, so a screen halves what would really have landed rather
        // than a pre-tuning number the player never sees. Floored, with a
        // 1-damage minimum — halving is a halving, never an immunity.
        const screenScalar = flat ? 1 : screenScalarFor(target, move?.category);
        // The floor conditions' factor (dungeon moves 2/2: the sports, the
        // terrains) and Me First's boost, on the same landed number. Exactly
        // 1 on a floor without them, so the arithmetic below is unchanged.
        const floorScalar = flat
            ? 1
            : floorConditionDamageScale(conditions, effectType, moveName, attacker, target) * (use.damageScale ?? 1);
        const screenedDamage =
            screenScalar * floorScalar === 1
                ? damage
                : Math.max(1, Math.floor(damage * screenScalar * floorScalar));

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
                ...moveVfx(move),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Type-absorbing abilities (Volt/Water Absorb, Flash Fire, Lightning
        // Rod, Storm Drain): a matching-type hit is negated; the holder heals
        // by the would-be damage and/or gains Sp. Atk stages.
        const absorb = abilityAbsorbs(target, effectType);
        if (absorb) {
            const ability = target.stats.ability;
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
            const boostDeltas =
                absorb.boostSpaStages > 0
                    ? this.applyStatStages(context, target, { spa: absorb.boostSpaStages }, messages)
                    : {};
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                targetId: target.id,
                ...moveVfx(move),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
                boostDeltas,
            };
        }

        console.debug(
            `[Combat]   ${moveName} → ${target.speciesName}: raw=${rawDamage} tuned=${screenedDamage} (range ${damageResult.damage[0]}-${damageResult.damage[1]}) eff=${damageResult.typeEffectiveness} crit=${damageResult.isCritical} STAB=${damageResult.isSTAB}`,
        );

        // Generate effectiveness messages
        if (damageResult.typeEffectiveness > 1) {
            messages.push(superEffective(target));
        } else if (damageResult.typeEffectiveness > 0 && damageResult.typeEffectiveness < 1) {
            messages.push(notVeryEffective(target));
        } else if (damageResult.typeEffectiveness === 0) {
            messages.push(noEffect(target));
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                ...moveVfx(move),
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
                ability: target.stats.ability ?? '',
            });
            messages.push(shrugged);
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                targetId: target.id,
                ...moveVfx(move),
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
                typeEffectiveness: damageResult.typeEffectiveness,
            };
        }

        if (damageResult.isCritical) {
            messages.push(logLine('dungeon.log.combat.critical'));
        }

        if (screenScalar !== 1) {
            messages.push(
                logLine('dungeon.log.combat.screen-softened', {
                    name: who(target),
                    screen: move?.category === 'Physical' ? 'Reflect' : 'Light Screen',
                }),
            );
        }

        // Sturdy: a full-HP holder survives an otherwise-lethal hit at 1 HP.
        let finalDamage = screenedDamage;
        const sturdyGuard =
            abilitySurvivesOHKO(target) &&
            target.stats.hp === target.stats.maxHp &&
            finalDamage >= target.stats.hp;
        // Enduring (Endure, EoS): the same 1 HP, at any HP, while it lasts.
        const endureGuard =
            !sturdyGuard &&
            isEnduring(target) &&
            target.stats.hp > 1 &&
            finalDamage >= target.stats.hp;
        if (sturdyGuard || endureGuard) finalDamage = target.stats.hp - 1;

        // Mercy rule (doc 01): with BALANCE.minPlayerHpAfterFullHit >= 1 the
        // leader endures the first otherwise-lethal hit each floor at that
        // HP. Off by default (0). Owner-local like all player-side damage.
        const mercyHp = BALANCE.minPlayerHpAfterFullHit;
        const mercyGuard =
            !sturdyGuard &&
            !endureGuard &&
            mercyHp >= 1 &&
            target.isPlayer &&
            finalDamage >= target.stats.hp &&
            (context.tryMercyEndure?.() ?? false);
        if (mercyGuard) finalDamage = Math.max(0, target.stats.hp - mercyHp);

        // Apply damage
        context.recordFatalDamage?.(target, { source: attacker.speciesName, move: moveName, damage: finalDamage });
        target.stats.hp -= finalDamage;
        noteDamageTaken(target, move?.category, finalDamage);
        messages.push(tookDamage(target, finalDamage));
        this.shareDestinyBond(target, finalDamage, context, messages, attacker);
        if (sturdyGuard) {
            messages.push(
                logLine('dungeon.log.ability.endured', {
                    name: who(target),
                    ability: target.stats.ability ?? '',
                }),
            );
        }
        if (endureGuard) {
            messages.push(logLine('dungeon.log.status.enduring.endured', { name: who(target) }));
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
        const xpPerDamage = context.isXpDisabled?.()
            ? 0
            : (getItemDef(target.heldItem ?? '')?.held?.xpFromDamage ?? 0);
        if (xpPerDamage > 0 && target.stats.hp > 0 && (target.isPlayer || target.isAlly)) {
            target.stats.xp = (target.stats.xp ?? 0) + finalDamage * xpPerDamage;
            messages.push(logLine('dungeon.log.item.joy-ribbon', { name: who(target) }));
        }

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

        // Counter / Mirror Coat / Metal Burst (EoS reactive states): a hit
        // the holder SURVIVES goes back at whoever dealt it.
        if (!targetDefeated) {
            this.reflectDamage(target, attacker, move?.category, typeless, finalDamage, context);
        }

        // Final Gambit: the user's whole HP was the damage, and it faints for
        // it — only when the move connected, as in the mainline.
        if (move?.id === 'finalgambit' && finalDamage > 0 && attacker.stats.hp > 0) {
            context.recordFatalDamage?.(attacker, {
                source: attacker.speciesName,
                move: moveName,
                damage: attacker.stats.hp,
            });
            attacker.stats.hp = 0;
            context.addMessage(fainted(attacker));
            emitCombat(context, AppEvents.ENTITY_DAMAGED, {
                entityId: attacker.id,
                damage: attacker.stats.maxHp,
                remainingHp: 0,
                visualDelayMs: 0,
            });
            emitCombat(context, AppEvents.ENTITY_DEFEATED, {
                entityId: attacker.id,
                defeatedBy: attacker.id,
            });
        }

        // Drain / recoil straight from dex data (no-mislabel rule: Absorb
        // must heal, Take Down must recoil — both apply even on a KO, like
        // the games). Recoil can faint the attacker; the turn engine's
        // dead-sweep handles the 0-HP body like Counter/Aftermath recoil.
        if (dexMove?.drain && finalDamage > 0 && attacker.stats.hp > 0) {
            const share = Math.max(
                1,
                Math.floor((finalDamage * dexMove.drain[0]) / dexMove.drain[1]),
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
                    ability: target.stats.ability ?? '',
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
            } else if (isHealBlocked(attacker)) {
                context.addMessage('dungeon.log.status.healBlock.blocked', { name: who(attacker) });
            } else {
                const drained = Math.min(share, attacker.stats.maxHp - attacker.stats.hp);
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
        if (
            dexMove?.recoil &&
            finalDamage > 0 &&
            attacker.stats.hp > 0 &&
            !abilityIgnoresRecoil(attacker)
        ) {
            const recoil = Math.max(
                1,
                Math.floor((finalDamage * dexMove.recoil[0]) / dexMove.recoil[1]),
            );
            context.recordFatalDamage?.(attacker, { source: 'Recoil', move: moveName, damage: recoil });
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
        }

        const secondaries: { statusApplied: string[]; boostDeltas: Record<string, number> } = {
            statusApplied: [],
            boostDeltas: {},
        };
        if (!targetDefeated) {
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
                    context.addMessage('dungeon.log.ability.anger-point', {
                        name: who(target),
                        ability: target.stats.ability ?? '',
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
            // Wake/thaw/petrify-break rolls for the hit target
            context.notifyEntityDamaged?.(target, effectType);
            // Secondaries and contact reactions run for this landed strike.
            const roll = this.applySecondaryEffects(attacker, target, moveName, context);
            secondaries.statusApplied.push(...roll.statusApplied);
            Object.assign(secondaries.boostDeltas, roll.boostDeltas);
            // TOP-LEVEL volatileStatus (Wrap/Bind's 'partiallytrapped' trap)
            // — 100% on hit, never inside `secondaries` so the loop above
            // can't see it. Skip when a secondary already landed the same
            // status this resolve (no double-apply).
            //
            // The attacker goes in as the SOURCE, which is what finishes the
            // half-built Bind (doc 30 §1.1): the `immobilized` it lays now
            // remembers its binder, so the status tick can squeeze for it
            // and free the victim the moment the binder walks off. An
            // `immobilized` with no source is still the ability version.
            const topVolatile = dexMove?.volatileStatus
                ? mapDexStatus(String(dexMove.volatileStatus))
                : null;
            if (
                topVolatile &&
                !secondaries.statusApplied.includes(topVolatile) &&
                this.applyVolatile(attacker, target, topVolatile, m => context.addMessage(m), context)
            ) {
                secondaries.statusApplied.push(topVolatile);
            }
            // On-hit reactions landing on the ATTACKER — PMD abilities (Static /
            // Poison Point / Flame Body / Effect Spore contact status, Rough Skin
            // recoil) and the Counter IQ skills. Host-authoritative, seeded RNG.
            const onHitHooks = {
                rng: gameplayRng,
                applyStatus: (e: DungeonEntity, s: StatusType, from?: DungeonEntity) =>
                    context.applyStatusToEntity?.(e, s, from) ?? false,
                dealRecoil: (e: DungeonEntity, amount: number) => {
                    context.recordFatalDamage?.(e, { source: target.speciesName, move: 'Contact retaliation', damage: amount });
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
                },
                addMessage: ((key, params) =>
                    context.addMessage(key, params)) as AddMessage,
            };
            // Hit-and-Runner IQ: a chance the attacker slips away before the
            // foe reacts, skipping BOTH the contact abilities and Counter. The
            // roll is gated behind the skill so non-holders draw no RNG.
            const skipReaction =
                iqHitAndRunner(attacker) && chance(HIT_AND_RUNNER_CHANCE);
            if (!skipReaction) {
                resolveDefenderOnHit(attacker, target, move, finalDamage, onHitHooks);
                resolveIqCounter(
                    target,
                    move?.category === 'Physical',
                    finalDamage,
                    onHitHooks,
                    attacker,
                );
            }
        }

        return {
            hit: true,
            damage: finalDamage,
            messages,
            targetDefeated,
            targetId: target.id,
            ...moveVfx(move),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            isCritical: damageResult.isCritical,
            typeEffectiveness: damageResult.typeEffectiveness,
            statusApplied: secondaries.statusApplied,
            boostDeltas: secondaries.boostDeltas,
        };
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
        let attempted = false;
        const statusApplied: string[] = [];
        let boostDeltas: Record<string, number> = {};
        let healed = 0;
        const cured: string[] = [];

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
            if (moveName === 'Worry Seed' && target.stats.ability === 'Truant') {
                messages.push(statusUnaffectedMessage(target));
            } else if (
                context.applyStatusToEntity?.(
                    target,
                    inflicted,
                    SOURCELESS_INFLICTED.has(inflicted) ? undefined : attacker,
                )
            ) {
                statusApplied.push(inflicted);
            }
        } else if (moveData?.boosts) {
            attempted = true;
            boostDeltas = this.applyStatStages(context, target, moveData.boosts, messages, attacker);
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
        } else if (moveData?.status) {
            attempted = true;
            const status = mapDexStatus(moveData.status);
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
                target.stats.stockpile = stocks + 1;
                messages.push(logLine('dungeon.log.combat.stockpiled', {
                    name: who(target),
                    count: stocks + 1,
                }));
                addDeltas(
                    boostDeltas,
                    this.applyStatStages(context, target, MOVE_BOOSTS[STOCKPILE_MOVE], messages, attacker),
                );
            } else {
                messages.push(logLine('dungeon.log.combat.failed'));
            }
        } else if (moveData?.volatileStatus) {
            attempted = true;
            const status = mapDexStatus(String(moveData.volatileStatus));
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
            } else {
                messages.push(logLine('dungeon.log.combat.hp-full', { name: who(target) }));
            }
        }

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
            ...moveVfx(move),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            statusApplied,
            boostDeltas,
            healed,
            ...(cured.length > 0 ? { cured } : {}),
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
    ): { boostDeltas: Record<string, number>; statusApplied: string[]; healed: number; cured: string[] } | null {
        const out = { boostDeltas: {} as Record<string, number>, statusApplied: [] as string[], healed: 0, cured: [] as string[] };
        let handled = false;
        const failed = () => messages.push(logLine('dungeon.log.combat.failed'));

        // Stat stages (Stockpile's are its own branch's: they need a stock).
        const boosts = moveName !== STOCKPILE_MOVE ? MOVE_BOOSTS[moveName] : undefined;
        if (boosts) {
            handled = true;
            const ability = target.stats.ability ?? '';
            // Flower Shield and Rototiller (dungeon moves 2/2) reach one type.
            const gate = TYPE_GATED_BOOSTS[moveName];
            const gatedOut =
                !!gate &&
                (!target.stats.types.includes(gate.type as never) ||
                    (gate.grounded && !isGrounded(target, context.getFloorConditions?.() ?? [])));
            if (PLUS_MINUS_MOVES.has(moveName) && ability !== 'Plus' && ability !== 'Minus') {
                messages.push(statusUnaffectedMessage(target));
            } else if (gatedOut) {
                messages.push(statusUnaffectedMessage(target));
            } else {
                addDeltas(out.boostDeltas, this.applyStatStages(context, target, boosts, messages, attacker));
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
                    this.applyStatStages(context, target, { [stat]: ACUPRESSURE_STAGES }, messages, attacker),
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
                target.stats.grudge = true;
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
            addDeltas(out.boostDeltas, this.applyStatStages(context, target, { evasion: -1 }, messages, attacker));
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
            if (hasStatus(target, 'poison') || hasStatus(target, 'badPoison')) {
                addDeltas(out.boostDeltas, this.applyStatStages(context, target, drench, messages, attacker));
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
            const sapped = Math.max(1, Math.floor(target.stats.atk * stageToMultiplier(stages(target).atk)));
            if (!this.refuseHeal(attacker, messages)) {
                const healAmount = Math.min(sapped, attacker.stats.maxHp - attacker.stats.hp);
                if (healAmount > 0) {
                    attacker.stats.hp += healAmount;
                    messages.push(recovered(attacker, healAmount));
                }
            }
            addDeltas(out.boostDeltas, this.applyStatStages(context, target, { atk: -1 }, messages, attacker));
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
                    !STATUS_META[status.type].beneficial &&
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
                const weather = (context.getWeather?.() ?? 'clear') as keyof typeof BALANCE.weatherHealHp;
                return BALANCE.weatherHealHp[weather] ?? BALANCE.weatherHealHp.clear;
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
     * Roll dex secondary effects for a damaging hit (status procs, stat drops,
     * self boosts). Thunderbolt gets its 10% paralysis for free from dex data.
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
        const gen = pmdGenerations.get(9);
        const moveData = gen.moves.get(moveName);
        const secondaries = moveData?.secondaries ?? [];
        if (secondaries.length === 0) return applied;

        // Serene Grace multiplies the attacker's chances; Shield Dust refuses
        // whatever they roll. Shield Dust deliberately does NOT skip the loop:
        // every secondary still draws its roll, so a Shield Dust holder in the
        // fight leaves the seeded stream exactly where it would otherwise be
        // (and a same-move replay stays comparable). Only the APPLICATION is
        // refused — and only to the target, which is why the attacker's own
        // `self.boosts` still land: those are not an effect "on this Pokémon".
        const chanceScalar = abilitySecondaryChanceScalar(attacker);
        const targetImmune = abilityBlocksSecondaries(target) && target.id !== attacker.id;

        const messages: LogLine[] = [];
        let dusted = false;
        for (const secondary of secondaries) {
            const chance = Math.min(1, ((secondary.chance ?? 100) / 100) * chanceScalar);
            if (gameplayRng() >= chance) continue;

            if (targetImmune) {
                // The attacker's own boost is not an effect "on this
                // Pokémon", so Shield Dust does not eat it.
                if (secondary.self?.boosts) {
                    this.applyStatStages(context, attacker, secondary.self.boosts, messages, attacker);
                }
                if (!dusted) {
                    dusted = true;
                    messages.push(
                        logLine('dungeon.log.ability.shield-dust', {
                            name: who(target),
                            ability: target.stats.ability ?? '',
                        }),
                    );
                }
                continue;
            }

            if (secondary.status) {
                const status = mapDexStatus(secondary.status);
                if (status && context.applyStatusToEntity?.(target, status, attacker)) {
                    applied.statusApplied.push(status);
                }
            }
            if (secondary.volatileStatus) {
                const status = mapDexStatus(String(secondary.volatileStatus));
                if (
                    status &&
                    this.applyVolatile(attacker, target, status, m => messages.push(m), context)
                ) {
                    applied.statusApplied.push(status);
                }
            }
            if (secondary.boosts) {
                const deltas = this.applyStatStages(context, target, secondary.boosts, messages, attacker);
                for (const [key, delta] of Object.entries(deltas)) {
                    applied.boostDeltas[key] = (applied.boostDeltas[key] ?? 0) + delta;
                }
            }
            if (secondary.self?.boosts) {
                this.applyStatStages(context, attacker, secondary.self.boosts, messages, attacker);
            }
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }
        return applied;
    }

    /**
     * Apply mainline boost data onto the PMD 0–20 stat-stage scale
     * (±2 PMD stages per mainline stage — doc 07 §3). Returns the
     * post-clamp PMD deltas actually applied, keyed by stage key.
     */
    private static applyStatStages(
        context: TurnEngineContext,
        target: DungeonEntity,
        boosts: Partial<Record<string, number | undefined>>,
        messages: LogLine[],
        source?: DungeonEntity,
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
                        ability: target.stats.ability ?? '',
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
            // holder is worth twice as much and so is a Growl. Applied after
            // every refusal above, so an immunity still wins outright rather
            // than blocking twice as much of nothing.
            const pmdChange =
                change * BALANCE.pmdStagesPerMainlineStage * abilityStatChangeScalar(target);
            const oldStage = target.stats.statStages[stageKey];
            const newStage = Math.max(0, Math.min(20, oldStage + pmdChange));
            target.stats.statStages[stageKey] = newStage;
            if (newStage !== oldStage) applied[stageKey] = newStage - oldStage;

            const statName = statLabel(stat);
            if (newStage !== oldStage) {
                messages.push(
                    logLine(change > 0 ? 'dungeon.log.stat.rose' : 'dungeon.log.stat.fell', {
                        name: who(target),
                        stat: statName,
                    }),
                );
            } else {
                messages.push(
                    logLine(
                        change > 0 ? 'dungeon.log.stat.capped' : 'dungeon.log.stat.floored',
                        { name: who(target), stat: statName },
                    ),
                );
            }
        }
        // One rising arrow per stage that actually moved (doc 30 §3.1) — the
        // clamped "won't go higher!" cases are in `messages`, not in `applied`,
        // so they say so without drawing anything.
        showStageArrows(context, target, applied);
        return applied;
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
        damage: number,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
        };
        const target = this.frontEntity(attacker, action, context);
        if (damage <= 0 || !target) {
            context.addMessage('dungeon.log.combat.failed');
            return { ...base, messages: [logLine('dungeon.log.combat.failed')] };
        }
        if (isMoveProof(target)) {
            context.addMessage('dungeon.log.combat.protected', { name: who(target) });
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
     * `BALANCE.comeuppanceScalar` times the last damage the user took from
     * a move, at the foe in front.
     */
    private static resolveComeuppance(
        attacker: DungeonEntity,
        action: EntityAction,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        context.addMessage(usedMove(attacker, COMEUPPANCE_MOVE));
        // The larger of the two memories stands in for "the last hit": the
        // sheet a party member sends carries only these two.
        const memory = attacker.stats.lastDamageTaken;
        const stored = Math.max(memory?.physical ?? 0, memory?.special ?? 0);
        const damage = stored > 0 ? Math.max(1, Math.floor(stored * BALANCE.comeuppanceScalar)) : 0;
        return this.payBack(attacker, COMEUPPANCE_MOVE, action, damage, moveData, context);
    }

    /**
     * Bide (EoS: "waits, then does double any damage it took under Bide
     * status"). The wait is the engine's two-turn charge: the first use
     * stands the user still, and every hit it takes until its next turn is
     * added to `lastDamageTaken.bide` (`noteDamageTaken`). The engine then
     * fires the release, which pays the store back doubled at the foe in
     * front. A store of nothing is a failed release.
     *
     * The charge turn logs `dungeon.log.combat.bide-storing`, which is what
     * a party member's own screen reads to know its body is biding (the
     * floor host resolved the move, `takeOwnStrikeSelf`).
     */
    private static resolveBide(
        attacker: DungeonEntity,
        action: EntityAction,
        moveData: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        if (!action.chargedRelease) {
            context.addMessage(usedMove(attacker, BIDE_MOVE));
            attacker.stats.charging = {
                moveName: BIDE_MOVE,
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
        return this.payBack(
            attacker,
            BIDE_MOVE,
            action,
            stored * BALANCE.bideReleaseMultiplier,
            moveData,
            context,
        );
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...attacker.position },
        };
    }

    /**
     * The first free tile around `center` that `body` may stand on, in the
     * fixed clockwise order (`DIR_ORDER`), so every peer picks the same one.
     * With `toward`, the tiles nearest that point come first.
     */
    private static freeTileAround(
        center: { x: number; y: number },
        body: DungeonEntity,
        context: TurnEngineContext,
        toward?: { x: number; y: number },
    ): { x: number; y: number } | null {
        const tiles = DIR_ORDER.map(dir => ({
            x: center.x + DIRECTION_OFFSETS[dir].x,
            y: center.y + DIRECTION_OFFSETS[dir].y,
        })).filter(pos =>
            !context.getEntityAt(pos) &&
            context.isWalkable(pos) &&
            (context.isWalkableFor?.(body, pos) ?? true),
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
            ...moveVfx(moveData),
            attackerPosition: { ...attacker.position },
        };
        const fail = (key = 'dungeon.log.combat.failed', params?: LogParams) => {
            const line = logLine(key, params);
            context.addMessage(line);
            return [{ ...base, messages: [line] }];
        };
        const thrown = this.frontEntity(attacker, action, context);
        if (!thrown || thrown.isBoss || thrown.isDecoy || thrown.isPassive) return fail();
        if (isMoveProof(thrown)) return fail('dungeon.log.combat.protected', { name: who(thrown) });
        if (abilityResistsWarp(thrown)) {
            return fail('dungeon.log.ability.suction-cups', {
                name: who(thrown),
                ability: thrown.stats.ability ?? '',
            });
        }
        if (isRooted(thrown)) return fail('dungeon.log.status.ingrain.anchored', { name: who(thrown) });

        const struck = (context.getAllCombatants?.() ?? [])
            .filter(other =>
                other.id !== thrown.id &&
                other.id !== attacker.id &&
                other.stats.hp > 0 &&
                !other.isDecoy &&
                areHostile(attacker, other) &&
                chebyshev(attacker.position, other.position) <= BALANCE.flingRangeTiles,
            )
            .sort((a, b) =>
                chebyshev(attacker.position, a.position) - chebyshev(attacker.position, b.position) ||
                (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
            )[0];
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
     * Present's heal: `presentHealFraction` of the target's max HP, foe or
     * friend alike — the gift does not ask whose side it lands on.
     */
    private static resolvePresentHeal(
        attacker: DungeonEntity,
        target: DungeonEntity,
        move: PMDMove | null,
        context: TurnEngineContext,
    ): CombatResult {
        const blocked = isHealBlocked(target);
        const heal = blocked ? 0 : Math.min(
            target.stats.maxHp - target.stats.hp,
            Math.max(1, Math.floor(target.stats.maxHp * PMD_VARIABLE_DAMAGE.presentHealFraction)),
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
            ...moveVfx(move),
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
            ...(heal > 0 ? { healed: heal } : {}),
        };
    }

    /**
     * The EoS reactive states, on a hit the holder survived (movelist.txt's
     * status glossary):
     *  - Counter returns the same damage from a physical MOVE to its user,
     *    wherever it stood;
     *  - Mirror Coat does the same for a special move "used by an enemy in
     *    direct contact" — an adjacent one;
     *  - Metal Burst answers moves AND the regular attack, half the damage,
     *    to an attacker "that made direct contact".
     * One state answers one hit, in that order. Only a hostile attacker is
     * answered: confused friendly fire is not something to retaliate for.
     */
    private static reflectDamage(
        holder: DungeonEntity,
        attacker: DungeonEntity,
        category: string | undefined,
        typeless: boolean,
        damage: number,
        context: TurnEngineContext,
    ): void {
        if (damage <= 0 || holder.stats.hp <= 0 || attacker.stats.hp <= 0) return;
        if (attacker.id === holder.id || !areHostile(attacker, holder)) return;
        const adjacent = chebyshev(attacker.position, holder.position) <= 1;
        let state: 'counter' | 'mirrorCoat' | 'metalBurst' | null = null;
        let scalar = 0;
        if (hasStatus(holder, 'counter') && category === 'Physical' && !typeless) {
            state = 'counter';
            scalar = BALANCE.counterReflectScalar;
        } else if (hasStatus(holder, 'mirrorCoat') && category === 'Special' && !typeless && adjacent) {
            state = 'mirrorCoat';
            scalar = BALANCE.mirrorCoatReflectScalar;
        } else if (
            hasStatus(holder, 'metalBurst') &&
            (category === 'Physical' || category === 'Special') &&
            adjacent
        ) {
            state = 'metalBurst';
            scalar = BALANCE.metalBurstReflectScalar;
        }
        if (!state) return;
        const amount = Math.max(1, Math.floor(damage * scalar));
        context.recordFatalDamage?.(attacker, {
            source: holder.speciesName,
            move: STATUS_META[state].label,
            damage: amount,
        });
        attacker.stats.hp = Math.max(0, attacker.stats.hp - amount);
        context.addMessage(REFLECTED_KEYS[state], {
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
    }

    /**
     * Strike count for a multi-hit move. Mainline [2,5] distribution:
     * 2 or 3 strikes 35% each, 4 or 5 strikes 15% each; fixed counts stay
     * fixed; other ranges roll uniform. Single draw (or none for 1-hit).
     */
    private static rollMultihitCount(multihit?: number | number[]): number {
        if (!multihit) return 1;
        if (typeof multihit === 'number') return multihit;
        const [min, max] = multihit;
        if (min === 2 && max === 5) {
            const r = gameplayRng();
            for (const entry of BALANCE.multihitDistribution) {
                if (r < entry.cumulativeChance) return entry.hits;
            }
            return max;
        }
        return min + randInt(max - min + 1);
    }

    private static checkAccuracy(
        moveAccuracy: number,
        attacker: DungeonEntity,
        target: DungeonEntity,
        weather?: string | null,
    ): boolean {
        // "Sure hit" moves (accuracy === 0 means always hits in PMD)
        if (moveAccuracy === 0) return true;
        // Sure-Hit Attacker IQ skill — the holder's attacks never miss.
        if (iqSureHit(attacker)) return true;
        // Sure Shot (Lock-On, Mind Reader, EoS): the same, for a while.
        if (hasSureShot(attacker)) return true;

        // Compound Eyes: a permanent accuracy stage bonus (PMD +2). Whiffer
        // (doc 30 §1.1): the holder's own state takes stages OFF, in the same
        // units and at the same place — it never touches `statStages`, so it
        // ends with the state. Clamped to the 0–20 PMD stage range both ways.
        const accStage = Math.max(
            0,
            Math.min(
                20,
                (attacker.stats.statStages?.accuracy ?? 10) +
                    abilityAccuracyStageBonus(attacker) +
                    statusAccuracyStages(attacker),
            ),
        );
        // Sand Veil (its weather) and Tangled Feet (its confusion) are
        // conditional evasion stages the holder carries but never OWNS in
        // `statStages` — see abilityEvasionStageBonus for why they are added
        // here instead of written into the stat.
        const evaStage = Math.min(
            20,
            (target.stats.statStages?.evasion ?? 10) +
                abilityEvasionStageBonus(target, weather, hasStatus(target, 'confusion')),
        );
        const accMultiplier = stageToMultiplier(accStage);
        const evaMultiplier = stageToMultiplier(evaStage);

        // PMD accuracy: moveAcc * (accMultiplier / evaMultiplier) / 100, then
        // the attacker's Concentrator raises it and the target's evasion IQ
        // skills (Quick Dodger / Clutch Performer / Concentrator) adjust it.
        const hitChance =
            ((moveAccuracy * accMultiplier) / evaMultiplier / 100) *
            iqAccuracyMultiplier(attacker) *
            iqAccuracyPenalty(target);
        return chance(hitChance);
    }
}
