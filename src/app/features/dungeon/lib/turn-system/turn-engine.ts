import { bellyDrainScale, floorMaxBelly, linkedChainBellyCost } from './max-belly';
import { rollFaintSong } from './faint-song';
import { isPayDay, payDayPile } from './pay-day';
import type { WallBreakOptions } from '../wall-break/wall-break';
import type { SeededModifierId } from '@singularity/pmd-contracts';
import {
    cafeMealBellyDrainSteps,
    cafeMealXpMultiplier,
    type CafeMealEffect,
} from '../../../../shared/lib/cafe-meal/cafe-meal';
import { movementCornersClear, movementWallBlocker } from './movement-corners';
import { recordMirrorExclusiveGrant, type RemotePeerEntity } from './remote-peer-entity';
import { bufferedActionDropLine, bufferedActionLabel } from './buffered-action';
import { placeRefusal, placeRefusalLogLine, placeSlotIndex } from './place-item';
import { foeTickLine } from './foe-tick-lines';
import { waterBeside } from './fishable-water';
import { abilityTheftRefusal, heldTakeRefusal, heldTakeRefusalLogLine, isHelpfulFood, knockOffRefusal } from './held-item-take';
import { capturingContext, resolvePartyItem, resolvePartyThrow } from './party-strike-resolver';
import { DEFEAT_SOURCE, type DamageSource, type DamageSourceName, type FatalDamage } from './defeat-report';
import { trapDef, trapDisplayName, trapIsHazard } from '../../../../shared/config/trap-table';
import type { Scene } from 'phaser';
import { emitMoveVfx, emitStrikeSfx, strikeEndOf, strikeSfxAtPace, strikeSfxFromResults, vfxHitsFromResults } from './combat-vfx';
import type { MoveVfxHit, StrikeSfx } from './combat-vfx';
import { rollConfusedDirection } from './confusion-roll';
import { hitDoesAnything, replicatedHitsFromResults } from './replicated-hits';
import { emitColumn, emitStatusBeam } from '../sheets/column-vfx';
import type { Tile } from '../../../../shared/lib/floor-generator';
import type { DungeonDataManager } from '../dungeon-renderer/dungeon-data-manager';
import { DmaType } from '../dungeon-renderer/dungeon-tile-selector';
import { tileRefusesFloorItem, type DungeonStateManager, type LyingItem } from '../dungeon-state';
import { nearestStandableTile } from '../../../multiplayer/lib/mp-spawn';
import { groundRegion, stairsGroundRegion, type GroundRegion } from '../dungeon-generator/floor-reachability';
import { cutOffFromStairs } from '../party-tiles';
import { nearestWayAshore } from '../way-to-stairs';
import {
    checkoutSheet,
    commitShopTheft,
    payShopDebt,
    putBackShopItem,
    putBackShopItems,
} from '../kecleon-shop';
import type { LooseFloorItem, PutBackGround, ShopCheckoutChoice, ShopCheckoutSheet } from '../kecleon-shop';
import {
    dungeonBuyPrice,
    dungeonSellPrice,
    KECLEON_SHOPKEEPER_ID,
    isKecleonShopEnemy,
} from '../../../../shared/config/shops/kecleon-shop.config';
import type { EntityGrid } from './entity-grid';
import type { Direction8 } from '../../../../shared/types/grid';
import {
    ALL_OFFSETS,
    chebyshev,
    deltaToDir,
    dirToDelta,
    isAdjacent,
    DIRECTION_OFFSETS,
    manhattan,
    ROW_MAJOR_OFFSETS,
} from '../../../../shared/lib/grid/grid-util';
import { clampStepDurationMs, defaultStepDurationMs, type LeaderStep } from '../grid-walk';
import { visibleTiles, type VisibleArea } from '../visibility';
import { canTarget } from '../visibility/target-sight';
import { wildMayPickUp, wildTakesFloorItem } from './wild-pickup';
import { wallDropTile } from './wall-drop';
import {
    areHostile,
    isCalmShopkeeper,
    isEnemy,
    isWalkingPartyAlly,
    swapsPastShopkeeper,
} from './entity-queries';
import { onPlayerTeam } from './strike-inputs';
import { noteMoveUsed } from './move-conditions';
import { DungeonPathfinder } from './dungeon-pathfinder';
import type { AbilityField, ApplyStatusOptions, ConfusionRedirect, DamageTrace, DungeonEntity, DungeonEntitySnapshot, EntityAction, EntityStats, EntityStatus, FoeWorth, MoveLockReason, MoveSlotSnapshot, TurnEngineContext, TurnPhase } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import type { GridPosition } from '../../../../shared/types/grid';
import { MAX_MOVES } from '../../../../shared/types/pokemon';
import {
    StatusEngine,
    STATUS_META,
    disabledMove,
    encoredMove,
    firstMoveLock,
    hasStatus,
    countsAsAsleep,
    isAsleep,
    SLEEP_STATUSES,
    sleepsUntilRoused,
    isBlinded,
    hasDropeye,
    isHealBlocked,
    isMuzzled,
    isThroatChopped,
    isRooted,
    losesTurnOutright,
    mayLoseTurn,
    statusBeamKey,
    statusTraversal,
    walkBlocker,
    statusUnaffectedMessage,
    tauntBlocksMove,
    terrifiedBlocksMove,
    repeatLockoutBlocksMove,
    tormentBlocksMove,
    wishRegenPerTurn,
} from './status-engine';
import { chance, gameplayRng, pick, randInt } from '../../../../shared/lib/util/rng';
import type { ShinyCoat } from '../../../../shared/lib/recruit-ask/recruit-ask';
import {
    answersAsleep,
    heldFormeTarget,
    isBattleFormeOf,
    DEFAULT_PMD_STAT_STAGES,
    getPMDSpecies,
    getPMDMove,
    getMoveMechanics,
    moveRankKey,
    moveRankStep,
    speciesGenders,
} from '../../../../shared/lib/pokemon-data';
import { drawsFemaleArt } from '../../../../shared/lib/sprites/sprite-variant';
import {
    abilityBellyDrainSteps,
    abilityCommandedPartner,
    abilityDanceCopiers,
    isDanceMove,
    abilityDoubleStrikeName,
    abilityStakesOut,
    abilityStrikesAgainScale,
    abilityPicksUpOnFloorEntry,
    abilityFloorEntryFind,
    abilityFetchesMissedThrow,
    abilityAnchorsItem,
    abilityBlocksSecondaries,
    applyUnburdenOnItemLoss,
    abilityRegenIntervalScalar,
    abilityResistsWarp,
    abilitySleepAura,
    abilitySpeedBoostInterval,
    abilityFormeAt,
    type FormeAbilityMoment,
    abilityShieldRestores,
    abilityStateForme,
    abilitySuppressesExplosions,
    abilityClearsScreensOnFloorEntry,
    abilityNamed,
    abilityTeamHost,
    abilityKeepsFirstMove,
    abilityLeaveHeal,
    abilityActsLast,
    abilityQuickDraw,
    abilityQuickensMove,
    abilityMapReveals,
    hasAbilityMechanic,
    abilityFaintStages,
    abilityInheritedOnFaint,
    abilityLocked,
    abilityTraceCopy,
    type AbilityChange,
    abilityKnockoutStages,
    abilityFloorEntryFoeDrop,
    abilityFloorEntrySlow,
    floorEntryTerrain,
    abilityFloorEntryStages,
} from './ability-engine';
import { emitsNeutralizingGas, holdsNeutralizingGas } from './held-abilities';
import {
    applyLevelUps,
    applyLevelUpsWithSummary,
    chainForMove,
    chainWithPp,
    experienceCatchUp,
    joinMoves,
    levelForXp,
    linkAccuracyScale,
    linkBoxRequiredAt,
    learnLevelUpMoves,
    linksAfterAppend,
    moveSlot,
    normalizeMoveLinks,
    toggleMoveLink,
    wildRecruitChance,
    xpForLevel,
    xpToNextLevel,
    xpTotal,
    xpYield,
    PMD_RECRUIT_DATA,
    bankedLevel,
    isLevelCapped,
} from '../progression';
import type { ExperienceCatchUp, RecruitModifiers } from '../progression';
import { breaksIntoTile, burnsOnTile, canEnterTile, curesBurnOnTile, traversalOf, isLavaTile, isWaterTile } from './terrain-traversal';
import {
    iqXpMultiplier,
    iqQuickHealer,
    iqPpSaver,
    PP_SAVER_CHANCE,
    iqExtraStrikeChance,
    tickPracticeSwinger,
    iqBellyDrainSteps,
    iqFastFriendBonus,
    iqMultitalentBonus,
    iqTeamMapSurveyor,
    iqTeamStairSensor,
    iqAcuteSniffer,
    iqBellyCapMultiplier,
    applyDeepBreatherOnEntry,
    iqItemMaster,
    iqCollector,
    iqExtraStep,
    COLLECTOR_BOX_DROP_CHANCE,
    COLLECTOR_BOXES,
    permanentTravelSpeed,
} from './iq-skills';
import { revealFloorMap } from './reveal-floor-map';
import { wholeFloorTiles } from './whole-floor-tiles';
import { addCombatBonus, reformStats } from './entity-stats-factory';
import type { CombatSheet, PeerSelfEffect, ReplicatedHit } from '../../../multiplayer/lib/protocol';
import type { HostStrikeDrop } from '../../../multiplayer/lib/host-strike-drop';
import { isTradeable } from '../../../../shared/lib/items/item-trade';
import type { MoveHeldItemEffect } from '../../../../shared/lib/pokemon-data/move-rules/mechanics-types';
import type { SecondaryTerrainKind } from './terrain-traversal';
import type { DungeonTurnStore, InventoryItem, MinimapItem, UnpaidItem } from './dungeon-turn.store';
import type { PlayerEntityAdapter } from './player-entity-adapter';
import type { AllyTactic } from './ally-tactics';
import { takesMoveSwitches } from './ally-move-switch';
import { extendLeaderRoute } from './leader-route';
import { EnemyAI } from './enemy-ai';
import { genderOf } from './gender';
import { explosionFizzles, shieldedBlast } from './explosion-blast';
import { lastingTraversal, teamWay, wayFloor, type TeamWay, type TeamWayInput } from './team-way';
import { EscortFollowTargets } from './escort-follow-target';
import { alliesFrontToBack } from './ally-order';
import { entityRef, logLine, toLogLine, type AddMessage, type LogEntityRef, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { indefiniteItem } from '../../../../shared/lib/items/indefinite-item';
import { staysInBag } from '../../../../shared/lib/items/stays-in-bag';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { PokemonConfig } from '../../../../shared/config/pokemon.config';
import type { KeeperKind } from '../../config/secret-bazaar.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { isPhoneDevice } from '../../../../shared/lib/rendering/district-texture-budget';
import { treasureBoxLeftBy } from '../../../../shared/lib/items/treasure-box';
import {
    felledByRegularOnly,
    MIXED_DAMAGE,
    noteRegularHit,
    type RegularOnlyMark,
} from '../../../../shared/lib/xp-engine/regular-only-exp';
import { DECOY_ANIMATIONS, DUNGEON_ACTOR_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { isConvertedFurniture } from '../../../../shared/config/furniture-old.config';
import { LINK_BOX_ITEM_ID, PLAIN_SEED_ITEM_ID, POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID, getItemDef, heldBellyDrainSteps, isFormeItem, isExclusiveItem } from '../../../../shared/config/item-registry';
import { LOOKALIKE_LOG } from '../../../../shared/config/lookalike-log.config';
import { heldBonuses, heldItemSilenced, workingHeldItem } from './held-item-gate';
import { dropCharge, faceHeldAim, heldAim, takeChargedRelease } from './held-aim';
import type { CombatResult } from './combat-resolver';
import { landedOnTarget } from './combat-result';
import type { ShotEnd } from './combat-result';
import { EventBus, AppEvents } from '../../../../shared/events';
import {
    DEFOG_MOVE,
    FLOOR_CONDITION_MOVES,
    hitsAllySide,
    isCallableMove,
    isHealBlockedMove,
    isSoundMove,
    strikesOnCast,
    TERRAIN_ENDING_MOVES,
    TERRAINS,
    TOGGLED_CONDITIONS,
    WEATHER_SETTING_MOVES,
    type FloorConditionType,
} from './move-support';
import { activeTerrain, floorConditionLabel, floorRegenScale, magicRoomActive, terrainBlocksStatus } from './floor-conditions';
import { isSupportiveEffect } from './item-throw-path';
import { FLAT_REGEN, naturalRegenPerTurn, takeWholeHp, type NaturalRegenRule } from './natural-regen';
import { chipImmune } from './weather-chip';
import { isDamagingWeather } from './weather-rules';
import { CombatResolver, REGULAR_ATTACK_MOVE, resultImpactDelayMs } from './combat-resolver';
import { allyHoldsForBond } from './spare-bonded-foe';
import { aimedOnlyAtCalmShopkeeper, allyHoldsForShopkeeper } from './spare-shopkeeper';
import { RETALIATE_ATTACK_DELTA, retaliators } from './retaliate';
import { RangeResolver, hiddenFromMove, passesWallCorner } from './range-resolver';
import { AreaHitPlayback, type ShownVitals } from './area-hit-playback';
import { PartnerPhasePace } from './partner-pace';
import { StrikeFaints } from './strike-faints';
import { RoundTrace } from './round-trace';
import { aoeHitStaggerMs } from './attack-timeline';
import { combatSheetOf } from './combat-sheet';
import { addTimedTravelSpeed, raiseTravelSpeedBase, resetTravelSpeed } from './travel-speed';
import { predictStrikeVfx } from './predicted-strike';
import { EnemySpawner, likeliestSpawns, spawnArtDeadline } from './enemy-spawner';
import type { SpawnOptions } from './enemy-spawner';
import { PPTracker } from './pp-tracker';
import { moveRankPpBonus, moveRankPpBonuses } from './body-move-ranks';
import type { MoveRankLedger } from '../progression/move-rank-ledger';
import { TileInteractionHandler } from './tile-interaction-handler';
import type { DeliveryOffer, StairsOffer } from './tile-interaction-handler';
import { TrapEffectHandler } from './trap-effect-handler';
import { ItemUseHandler } from './item-use-handler';
import type { LocalThrowCue } from './item-use-handler';
import { DecoyEntity } from './decoy-entity';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { entityName, who } from './log-ref';
import { teamIllusionGuise } from './illusion';
import { formeChangeLine } from '../forme-change-line';
import { megaHoldHint, megaHoldLogLine } from '../mega-floor-hint';
import { bellyWarningLevel, type BellyWarningLevel } from './belly-warning';
import type { EngineRoundDiagnostics } from '../../../../shared/types/engine-round-diagnostics';
import type { PlayerInput } from './player-input';
import { exclusiveBagEntries, type EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';
import { exclusiveGrants, type ExclusiveTeamMember } from '../exclusive/exclusive-bag-hook';
import { applyExclusiveGrant } from '../exclusive/exclusive-grant';
import {
    exclusiveAmountOfKind,
    exclusiveBoxDropScalar,
    exclusiveXpScalar,
    exclusiveItemOfKind,
    exclusiveRegenIntervalScalar,
} from '../exclusive/exclusive-mechanics';
import type { ExclusiveBagEntry } from '../../../../shared/lib/items/exclusive-bag-set';
import { readBerryGuards, type BerryGuard, type BerryGuardTurns } from '../../../../shared/lib/berry-guards/berry-guards';
import {
    exclusiveSetFor,
    exclusiveSetKey,
    type PlayerExclusiveSet,
} from '../../../multiplayer/lib/party-exclusive-set';

/**
 * The two log keys this file says most often (doc 30 §1.7). Named so a
 * rename is one edit, and so a reader can see at the call site that the
 * argument is a KEY and not a sentence.
 */
const FAINTED = 'dungeon.log.combat.fainted';
const REVIVED = 'dungeon.log.item.revived';

/** What the bag adds to every move's max PP on this body (doc 88 §8 EX-6e, `ppBoost`), 0 without the item. */
function itemPpBonus(body: DungeonEntity): number {
    return exclusiveAmountOfKind(body.stats, 'ppBoost')?.amount ?? 0;
}

/**
 * The line a sky an ability starts is announced with (Sand Spit's, part 16
 * of #6486): the floor weather's own flavor line for that sky.
 */
const SKY_STARTED_KEYS: Readonly<Record<'sandstorm', string>> = {
    sandstorm: 'dungeon.log.weather.flavor.sandstorm',
};

/** The screens Screen Cleaner takes down (Aurora Veil lays these two as well). */
const SCREEN_CLEANER_CLEARS: readonly StatusType[] = ['reflect', 'lightScreen'];

/**
 * `ENTITY_DEFEATED.defeatedBy` for an enemy no blow felled: the floor's own
 * clock (`faintOnFloorClock`) or an Aftermath blast's splash
 * (`applyAftermath`). Not an entity id, so the scene's `wasPlayerKill`
 * reads it as nobody's kill, the way it reads `'trap'`.
 */
export const UNCREDITED_DEFEAT = { status: 'status', weather: 'weather', aftermath: 'aftermath' } as const;

/** A beaten wild that may ask to join, as `TurnEngine.onWildRecruit` hears of it. */
type RecruitCandidate = Parameters<NonNullable<TurnEngine['onWildRecruit']>>[0];

/**
 * `debugDefeatAllEnemies`' options. `next`: asked after each round of
 * faints, the promise of whatever the fight is standing up on the emptied
 * board (a phased boss's next forme), or null when nothing is coming.
 */
export interface DebugDefeatOptions {
    next?: () => Promise<void> | null;
}

/** A bound on `debugDefeatAllEnemies`' rounds: a fight that keeps standing someone up must still end. */
const DEBUG_DEFEAT_MAX_ROUNDS = 16;

/** Tiles across a standard dungeon floor, the widest there is. */
const FLOOR_WIDTH = 56;

export const STRUGGLE_POWER = 1;
/** Pause after a status-skipped turn so the skip reads as a real turn. */
const STATUS_SKIP_DELAY_MS = 350;

/**
 * How long the turn loop will wait on a UI animation before giving up on it
 * (see awaitAnimation). Every real tween is an order of magnitude shorter —
 * a walk step is ~250ms, an attack with its hit-blink ~750ms — so reaching
 * this bound never means "slow", it means the completion callback is never
 * coming.
 */
const ANIMATION_BOUND_MS = 2000;
/** Least wait before a round that was not due for a report is looked at again (`watchRound`). */
const ROUND_LOOK_AGAIN_MS = 250;

/** One of the local player's strikes at its hit frame (`onPlayerStrikeHit`). */
export interface PlayerStrike {
    /**
     * The turn's action for the first strike; that strike's own after it, and
     * for the first too when the turn's cast was turned away (a seal, a lock,
     * Struggle, no PP: `refuseMirroredCast`).
     */
    action: EntityAction;
    /** The geometry this strike just resolved, for the observers' particles. */
    vfx: MoveVfxHit[];
    /** Its hit/miss/crit cues, for the observers' sound. */
    sfx: StrikeSfx;
    /**
     * The swing's shape (doc 51 §2): swing start → this hit frame, and →
     * the animation's end. An observer replays the strike on that timeline
     * from the moment it starts the swing.
     */
    hitDelayMs: number;
    animMs: number;
    /** A later strike of a turn the first one already spent. */
    followUp: boolean;
    /**
     * What it did, for the floor host's own `strikeResolved` (doc 55
     * ticket 6): each target's hit with its HP after (`hpAfter`) and KO.
     */
    hits: ReplicatedHit[];
    /** Every log line the strike printed here, in order — the event carries them. */
    log: LogLine[];
    /**
     * Volt Switch traded tiles with this teammate player (`swapTeammates`).
     * Neither body moved here: the floor host orders both steps behind the
     * strike (`FloorHost.resolvedStrike`).
     */
    swapWith?: string;
    /**
     * The leader is out of PP and Struggles. `action` is then the regular
     * attack, so no screen sets the weather of the move it picked; this keeps
     * it a move for EXP (owner 2026-12-07), as `HostStrikeRequest.struggle`.
     */
    struggle?: boolean;
}

/**
 * One of the leader's attacks on a host-combat floor, as a non-host (doc 55
 * §4.4): what goes to the floor host at decision time, and what the swing
 * will draw at its hit frame before the host has said anything.
 */
export interface HostStrikeRequest {
    /** The turn's attack, Encore applied: what the host resolves. */
    action: EntityAction;
    /** The leader's body as the host's resolver reads it. */
    sheet: CombatSheet;
    /** Swing start → hit frame, and → the animation's end (doc 51 §2). */
    hitDelayMs: number;
    animMs: number;
    /** The particles drawn at the hit frame. Empty when nothing is predicted. */
    vfx: MoveVfxHit[];
    /** No swing played: the host rolls a confused leader's direction. */
    deferred: boolean;
    /**
     * The leader is out of PP and Struggles. `action` is then the regular
     * attack, which is how the host resolves it; this tells the host it is
     * still a move for EXP (owner 2026-12-07).
     */
    struggle?: boolean;
    /** The moves of a linked chain this cast paid for, in cast order: what the host casts. */
    paidMoves?: string[];
}

/** A strike on its way to the floor host (`onHostStrike`). */
export interface HostStrikeTicket {
    /**
     * Resolves once the outcome has been drawn — every swing of it played,
     * its number, log and self effects landed — with true, or with false the
     * moment it is known that none is coming (refused, or timed out).
     */
    settled: Promise<boolean>;
    /**
     * Once `settled`: the direction the host swung the leader, which for a
     * confused leader is the host's roll. Undefined when it swung nowhere
     * (Nontraitor held the attack) or no outcome came.
     */
    swungTo(): Direction8 | undefined;
}

/** Why the full-bag prompt opened: an item stepped on, or the one kept from a Trawl (doc 95 §4). */
export type FullBagSource = 'step' | 'trawl';

/** Which await hit the bound — the labels `getPacingReport()` reports. */
export type AnimationAwaitLabel =
    | 'player-action'
    | 'player-attack'
    | 'mp-player-move'
    | 'puppet-player-move'
    | 'puppet-enemy-walk'
    | 'puppet-enemy-attack'
    | 'puppet-damage-flash'
    | 'entity-attack'
    | 'movement-batch'
    | 'speed-movement-batch'
    | 'extra-step-batch'
    | 'ally-second-choice'
    | 'enemy-attack'
    | 'trap-walk'
    | 'trap-spring'
    | 'trawl-gather'
    | 'damage-flash'
    | 'faint';

/**
 * What the turn loop lost to animations that never finished.
 *
 * `stalls` is the number of awaits the bound had to cut short. It is a
 * property of the code, not of the host: the promise and the timeout sit in
 * the same event loop, so a busy machine delays both equally, and the bound
 * is ~8x the longest animation the game actually plays. Wall-clock round
 * timings cannot make that distinction — a round with three sequential enemy
 * strikes legitimately runs ~1.8s — which is why this is what the pacing
 * probe asserts on.
 */
export interface TurnPacingReport {
    /** Total UI awaits the round loop has made. */
    awaits: number;
    /** How many of them the bound had to cut short. */
    stalls: number;
    /** Stall count per await site, present only for sites that stalled. */
    stallsByLabel: Partial<Record<AnimationAwaitLabel, number>>;
    /** The bound itself, so callers don't restate it. */
    boundMs: number;
}

/**
 * Which half of the world phase a tick runs (see processWorldPhase).
 * 'all' is solo/classic; a party splits the personal and shared clocks.
 */
/**
 * The answer to a question about leaving the floor (the stairs prompt, the
 * detours' offers, "leave anyway?"): true leaves, false stays and says so,
 * and null is a question the floor took away before it was answered (a
 * party's stairs vote resolved, or the floor was rebuilt, while it was
 * open), which neither leaves nor says anything (ticket stairs-prompt-party).
 */
export type LeaveAnswer = boolean | null;

export type WorldPhaseScope = 'all' | 'shared' | 'personal';

/**
 * What the bag hook needs from the scene (doc 88 §3, EX-1b): the player's
 * egg item bindings (`CARRIED_EGG.itemBindings()`), and who a team body is.
 */
export interface ExclusiveBagSource {
    readonly bindings: readonly EggItemBinding[];
    /**
     * The roster id of a team body (null for one that is nobody's: an
     * escort client, a story guest, a fresh recruit), or null as the whole
     * answer when the player's set does not reach that body here.
     */
    member(body: DungeonEntity): { rosterId: string | null } | null;
    /**
     * The other players on this run, each with the set it last sent (EX-1e,
     * `PartySessionService.runExclusiveSets`). Absent or empty solo; a peer
     * that sent nothing (an older build) is simply not in it.
     */
    party?(): readonly PartyMemberExclusiveSet[];
    /**
     * Told this player's own set, and its leader's roster id, each time the
     * hook works it out (EX-1e): the party channel sends it on when it
     * differs from the last (`PartySessionService.publishExclusiveSet`).
     */
    publish?(set: readonly ExclusiveBagEntry[], leader: string | null): void;
}

/** Another player's exclusive set, as `ExclusiveBagSource.party` hands it over. */
export interface PartyMemberExclusiveSet extends PlayerExclusiveSet {
    readonly peerId: string;
}

/** One team body as `syncExclusiveGrants` last saw it. */
interface ExclusiveSeenBody {
    readonly body: DungeonEntity;
    readonly stats: EntityStats;
    readonly species: string;
}

/** What `syncExclusiveGrants` last worked the grants out for. */
interface ExclusiveSeen {
    readonly inventory: readonly InventoryItem[];
    /** The party's sets, as one key ('' solo). */
    readonly party: string;
    /** This client's own bodies, then the teammates' mirrors. */
    readonly team: readonly ExclusiveSeenBody[];
}

/** What a foe does this turn. */
interface FoeDecision {
    readonly enemy: DungeonEntity;
    action: EntityAction;
    readonly oldPos: GridPosition;
}

/** One strike out of its user's own turn, waiting for the strike that set it off to resolve (`answerTraps`). */
interface OutOfTurnAnswer {
    readonly holder: DungeonEntity;
    readonly moveName: string;
    /** A sleeper's Snore: the foe that struck it. Absent for a sprung trap. */
    readonly asleepAt?: DungeonEntity;
}

/**
 * One of a turn's rounds before the normal one: a travel speed's, in which
 * who is that fast takes a whole action, or Nimble Stepper's, a step only.
 */
type SubRound = number | 'step';

export class TurnEngine implements TurnEngineContext {
    private running = false;
    private enemies: DungeonEntity[] = [];
    /** Dungeon level (DL) — set from the dungeon registry entry (doc 02); drives AI BP caps. */
    private dungeonLevel = 1;
    /** What this dungeon's secondary (type-1) tiles are: water or lava. */
    private secondaryTerrain: SecondaryTerrainKind = 'water';
    /** The run's dungeon registry id (Hidden Power); unset outside a run. */
    private dungeonId: string | undefined;

    private readonly ppTracker: PPTracker;
    private readonly tileHandler: TileInteractionHandler;
    private readonly trapHandler: TrapEffectHandler;
    private readonly itemHandler: ItemUseHandler;

    private itemOnWire = false;

    /**
     * Our goods may not reach another player (`ACCOUNT_RESTRICTION`, doc 100
     * §4.4): a throw that would hand a teammate player an item is refused,
     * and nothing of ours is laid on another floor. Set by the scene.
     */
    set goodsClosed(closed: () => boolean) {
        this.itemHandler.goodsClosed = closed;
    }

    configurePartyItems(
        send: ItemUseHandler['sendUse'],
        enabled: () => boolean,
        sendThrow?: ItemUseHandler['sendThrow'],
    ): void {
        this.itemHandler.partyItemsEnabled = enabled;
        this.itemHandler.sendUse = send ? (key, user, resolve) => {
            this.itemOnWire = true;
            send(key, user, resolve);
        } : undefined;
        // A throw that went to the host is on the wire already: the turn's
        // commit must not mirror it again as a legacy `throwItem`.
        this.itemHandler.sendThrow = sendThrow ? request => {
            this.itemOnWire = true;
            return sendThrow(request);
        } : undefined;
    }

    resolvePartyItemUse(mirror: RemotePeerEntity, itemKey: string, floorSeed: number, seq: number, resolve: boolean) {
        return resolvePartyItem(this.itemHandler, this, mirror, itemKey, { floorSeed, seq }, resolve);
    }

    /** FLOOR HOST: a teammate's (or our own) thrown item, on its action's stream (doc 55 ticket 8). */
    resolvePartyThrow(mirror: RemotePeerEntity, itemKey: string, floorSeed: number, seq: number) {
        return resolvePartyThrow(this.itemHandler, this, mirror, itemKey, { floorSeed, seq });
    }
    readonly statusEngine = new StatusEngine();

    /**
     * An area move's later targets, shown one at a time (doc 07 §3.5): the
     * log lines, status beams and icons, stat-stage arrows, and the HUD's HP
     * of a hit held until it lands. The strikes this engine resolves itself
     * play through it (`playCombatStrikes`), and so do the hits the floor
     * host resolved that land on this engine's bodies: an enemy's replicated
     * attack (`replayEnemyAttack`) and a teammate's hit on our leader
     * (`applyPeerAttackOnSelf`, doc 55 §4.5).
     */
    private readonly areaHits = new AreaHitPlayback(
        { after: (delayMs, run) => void setTimeout(run, delayMs) },
        {
            log: line => this.store.addMessage(line),
            sync: () => {
                this.syncHeldStages();
                this.store.syncEntities(this.snapshotEntities());
            },
        },
    );
    /** Bodies whose persistent stage arrows read a held reading (`showStatStageChange`). */
    private readonly heldStages = new Set<DungeonEntity>();

    /**
     * The belly's warning level at the last personal tick
     * (`bellyWarningLevel`): a warning line prints when it rises past a
     * line, and falls back when the leader eats, so the next drain warns
     * again. Starts at 0, so a floor entered already hungry warns once.
     */
    private lastBellyWarning: BellyWarningLevel = 0;
    /**
     * Thousandths of a belly point drained but not yet taken from the store,
     * whose belly is a whole number (the run quicksave, presence, the rescue
     * snapshot). Always under 1000 after a personal tick.
     */
    private bellyDrainThousandths = 0;
    /**
     * Moves of the leader's linked chain cast since the last personal tick
     * (`executeLinkedChain`, or a chain sent to the floor host), which that
     * tick charges as `BALANCE.linkedChainBelly` and clears. Explorers of
     * Sky's per-monster link counter, read and reset by the leader's
     * end-of-turn drain (#6317, `docs/audit/belly-costs.md` row 8).
     */
    private linkedChainCast = 0;

    /** Animation-stall tally — see TurnPacingReport / awaitAnimation. */
    private animationAwaits = 0;
    private readonly animationStalls = new Map<AnimationAwaitLabel, number>();

    /** Opted in only by the gated test API; bounded and owned by this floor engine. */
    private shopDiagnosticEvents?: { sequence: number; boundary: string; turn: number; position: GridPosition; detail: string | null }[];
    private shopDiagnosticSequence = 0;

    enableShopCheckoutDiagnostics(): void {
        this.shopDiagnosticEvents ??= [];
    }

    recordShopCheckoutBoundary(boundary: string, detail: string | null = null): void {
        if (!this.shopDiagnosticEvents) return;
        this.shopDiagnosticEvents.push({
            sequence: ++this.shopDiagnosticSequence, boundary, detail,
            turn: this.getTurnNumber(), position: { ...this.playerAdapter.position },
        });
        if (this.shopDiagnosticEvents.length > 64) this.shopDiagnosticEvents.shift();
    }

    /** Copies only: no action submission, RNG, tile handling or ledger reads with side effects. */
    shopCheckoutDiagnostics(target?: GridPosition) {
        const describe = (entity: DungeonEntity | undefined) => entity ? {
            id: entity.id, position: { ...entity.position }, hp: entity.stats.hp,
            isAlly: entity.isAlly, isPlayer: entity.isPlayer,
            isRemotePeer: !!entity.isRemotePeer, midStep: !!entity.midStep,
            calmShopkeeper: isCalmShopkeeper(entity),
        } : null;
        return {
            position: { ...this.playerAdapter.position }, turn: this.getTurnNumber(),
            phase: this.getPhase(), acceptsActions: this.playerAcceptsActions(),
            promptOpen: this.playerAdapter.promptOpen,
            movementBlocker: walkBlocker(this.playerAdapter) ?? null,
            checkoutHookRegistered: !!this.onShopCheckoutPrompt,
            target: target ? {
                tile: this.describeTile(target),
                indexedOccupant: describe(this.entityGrid.getAt(target)),
                scannedOccupant: describe(this.entityAtScan(target)),
            } : null,
            occupants: [this.playerAdapter, ...this.entityGrid.getAllAllies(), ...this.enemies]
                .filter(entity => chebyshev(entity.position, this.playerAdapter.position) <= 1 ||
                    (!!target && chebyshev(entity.position, target) === 0))
                .slice(0, 32).map(describe),
            events: (this.shopDiagnosticEvents ?? []).map(event => ({ ...event, position: { ...event.position } })),
        };
    }

    /** Boss floors: clearing every enemy wins the dungeon (doc 03 §1). */
    private annihilationVictory = false;
    private annihilationGate: (() => boolean) | null = null;

    /**
     * Wild recruitment placement hook (doc 03 §3) — set by the scene, which
     * owns the roster and ally sprite spawning. Returns where the recruit
     * landed, or null when recruitment is unavailable.
     */
    /** Ask the player before spending a Reviver Seed on a fainted ALLY
     *  (doc 06 §3.4 amendment): resolves true to revive. Unset = never. */
    onConfirmAllyRevive?: (ally: DungeonEntity) => Promise<boolean>;
    /**
     * Every command this engine accepts from the player (doc 87 §5.3, SR-6):
     * the leader's action as the prompt hands it over, and each answer to a
     * prompt the run puts to them (`PlayerInput`). A seeded attempt's input
     * log listens here. An observer only: it reads what was decided, draws
     * nothing and changes nothing, so a run plays the same with it set or not.
     * Never an MP world tick (`synthetic`), which nobody chose.
     */
    onPlayerInput?: (input: PlayerInput) => void;
    /**
     * A Reviver Seed (the bag's, or the ally's own held one) stood a fainted
     * ALLY back up. The faint was already announced (`ENTITY_DEFEATED` goes
     * out as the hit lands, before the seed question), so whatever acted on
     * it takes it back here: a mission escort is alive again (doc 05 §1).
     */
    onAllyRevived?: (ally: DungeonEntity) => void;

    onWildRecruit?: (recruit: {
        species: string;
        level: number;
        moves: string[];
        position: GridPosition;
        /** The fallen wild wore the shiny coat — the recruit keeps it. */
        shiny?: boolean;
        /** The fallen wild Spinda's spot seed (`DungeonEntity.spotSeed`) — the recruit keeps it. */
        spotSeed?: number;
        /** The gender it was drawn and fought in (`genderOf`; null = none), so the recruit is the one the player saw. */
        gender?: 'M' | 'F' | null;
        /** Which shiny of the run this is, so its question is answered once and a resume can ask it again. */
        coat?: ShinyCoat;
    }) => Promise<'party' | 'storage' | null>;

    /**
     * Only a shiny asks to join (the Pit, doc 03 §3): a plain wild rolls
     * nothing and draws nothing. It has to be one the floor rolled
     * (`coat`), so the purple Kecleon, shiny by design, never asks.
     */
    onlyShiniesJoin = false;

    /**
     * May a plain wild that would join ask to (the player's own switch,
     * `UiSettingsService.wildRecruits`)? Asked after the draw, so a run draws
     * the same either way. A shiny never asks this, and a boss never rolls here.
     */
    plainWildsMayJoin: () => boolean = () => true;

    /**
     * The floor stands and the HUD shows it, and nobody has acted: asked
     * once a floor build, and the first turn waits for it. Unset, nothing is
     * awaited.
     */
    onFloorReady?: () => Promise<void>;

    /** A shiny fell and nobody will be asked about it: not the leader's own kill after all. */
    onRecruitPassed?: (coat: ShinyCoat) => void;

    /**
     * Whether the local roster can take one more, asked once a wild would
     * join (doc 93 §5.3). At the cap it does not ask, so the "wants to join"
     * line is not logged; `onWildRecruit` still hears of it and says what
     * became of it. Unset means there is room.
     */
    hasRecruitRoom?: () => Promise<boolean>;

    /**
     * The team-rank recruit bonus (doc 04), set by the scene when the floor
     * starts. Rank cannot change mid-floor, so a stored value is safe. The
     * leader's held item is NOT stored here: `tryWildRecruit` reads it off the
     * leader at roll time, so giving, taking, swapping or losing the item
     * can never leave a stale or doubled bonus behind.
     */
    recruitRankBonus = 0;

    /**
     * Where the bag's exclusive items reach (doc 88 §3, EX-1b), set by the
     * scene for a dungeon run or boss floor, or null where they do nothing
     * (a dojo bout, a bare engine). `syncExclusiveGrants` reads it.
     */
    private exclusiveBag: ExclusiveBagSource | null = null;
    /** The bag and team the grants were last worked out for (`syncExclusiveGrants`). */
    private exclusiveSeen: ExclusiveSeen | null = null;

    /**
     * Multiplayer combat-lock gate (doc 10 §3): when set and false, the
     * player's turn is held (another party member is acting in the locked
     * room). Single-player leaves this unset.
     */
    externalTurnGate?: () => boolean;
    /**
     * Resolves when `externalTurnGate` next opens (doc 51 §1). A closed gate
     * sleeps on this, so the host's reply wakes the loop the moment it lands
     * rather than on the next quarter-second poll. Unset = the loop only
     * re-checks after `BALANCE.turnGateWakeBoundMs`.
     */
    externalTurnGateOpened?: () => Promise<void>;
    /**
     * Fires after the player's action resolves — MP mirrors it as an intent.
     * NOT for an attack whose strike already went out through
     * `onPlayerStrikeHit`: that one is on the wire from its hit frame.
     */
    onPlayerActionCommitted?: (action: EntityAction) => void;
    /**
     * MP: the local player's throw met nothing the floor host owns, and its
     * whirl is starting. True when it went on the wire — that is the turn's
     * mirror, so `onPlayerActionCommitted` does not fire for it.
     */
    onLocalThrow?: (cue: LocalThrowCue) => boolean;
    /**
     * MP (doc 51 §1): one of the local player's strikes is about to resolve
     * at its hit frame. Everything the resolution reports (damage, statuses,
     * KOs, friendly fire) belongs AFTER that strike on the wire, and
     * `onPlayerStrikeHit` follows synchronously, so the pair brackets it.
     */
    onPlayerStrikeResolving?: () => void;
    /**
     * MP (doc 51 §1): one of the local player's strikes just resolved — send
     * it now, not after the swing, so the round trip runs under the rest of
     * the animation. The first strike of the turn carries the turn's action
     * and spends it; every later one (a multi-hit's next hit, a linked
     * chain's next move, an Extra Striker swing) is a `followUp`.
     */
    onPlayerStrikeHit?: (strike: PlayerStrike) => void;
    /**
     * Co-op, host-combat floor, and we are NOT its host (doc 55 §4.4): the
     * floor host resolves our strikes. Then nothing about an attack is rolled
     * here — its outcome arrives as the host's `strikeResolved` — and the
     * attack branch sends a `strike` at decision time through `onHostStrike`
     * instead of resolving. Unset (solo) or false (the host itself, a spar)
     * and every strike resolves here as it always has.
     */
    strikesViaHost?: () => boolean;
    /**
     * Co-op: the floor host orders a Volt Switch trade between two players
     * (`PlayerStrike.swapWith` → `HostStrikeOutcome.swapWith`, doc 55). True
     * on a co-op floor. Unset (solo) or false (a spar), and
     * such a trade is refused: nobody would move the other player's body.
     */
    partySwapsOrdered?: () => boolean;
    /**
     * Send one of our strikes to the floor host (doc 55 §4.4). Null when it
     * could not be sent (the floor is recovering), which ends the swing.
     */
    onHostStrike?: (strike: HostStrikeRequest) => HostStrikeTicket | null;
    /** In-battle mega evolution (2026-07-16): the scene runs the transform. */
    onMegaEvolve?: () => Promise<void> | void;
    /**
     * A cast into the water beside the leader (doc 27 §2.3). The scene rolls
     * it on a stream of its own, never the floor's, saves what it caught and
     * logs the outcome. 'spent' costs the turn; 'refused' costs nothing, and
     * the hook has logged why. Unset = refused.
     */
    onFish?: () => Promise<'spent' | 'refused'>;
    /**
     * The leader stepped onto a hidden staircase (doc 30 §1.3): resolve
     * true to take the secret-room detour. Unset = the offer is declined,
     * so a scene that never wires it simply has an inert extra staircase
     * rather than a run that walks into an unbuilt floor.
     */
    onHiddenStairs?: () => Promise<LeaveAnswer>;
    /**
     * The leader stepped onto the floor's own staircase (#5511, the EoS
     * "Proceed / Cancel"): resolve true to leave. Asked AFTER anything lying
     * on the stairs was picked up, and never when a job on the floor is
     * still open (the leave-mission prompt asks instead). Unset LEAVES at
     * once, as every step onto the stairs did before the prompt, so a
     * harness that never wires it keeps its meaning.
     */
    onConfirmStairs?: () => Promise<LeaveAnswer>;
    /**
     * The leader stepped onto a SEALED staircase holding a Key (doc 30
     * §1.3.3): resolve true to spend the Key and take the chamber detour.
     * Unset = declined, same inert-extra-staircase fallback as above.
     */
    onSealedStairs?: () => Promise<LeaveAnswer>;
    /**
     * Who keeps every staircase of this floor shut, as the log names it (a
     * Pit mini boss, doc 103 §2.1), or null when nobody does. Asked at each
     * step onto one, the hidden and the sealed one included, before the
     * staircase's own question. Unset = never shut.
     */
    stairsGuard?: () => LogEntityRef | null;
    /**
     * Is a mission objective staged on THIS floor still unfinished (a
     * client waiting, an outlaw loose, a quest item on the ground)? Read
     * when the leader steps onto a way off the floor. Unset = nothing ever
     * pending, so a harness that never wires it leaves exactly as before.
     */
    floorMissionPending?: () => boolean;
    /**
     * "Your mission here isn't done. Leave anyway?" (owner 2026-10-05):
     * resolve true to leave. Unlike the staircases' own offers, unset
     * LEAVES — the floor's exit is not an optional extra, and a harness
     * that wires the question's trigger but not the dialog must not trap
     * the leader on the floor.
     */
    onLeaveUnfinishedMission?: () => Promise<LeaveAnswer>;
    /**
     * The leader stepped up to a deliver client while carrying what they
     * want (doc 05): resolve true to hand ONE over. Unlike the staircases,
     * unset GIVES — this is a job the player accepted and walked to, and a
     * harness that never wires the prompt must still be able to finish it
     * (an inert client is the "no way to deliver" bug, 2026-09-24).
     */
    onDeliveryOffer?: (offer: DeliveryOffer) => Promise<boolean>;
    /**
     * The leader stepped up to a Secret Bazaar counter (doc 30 §1.3.2). The
     * scene opens the keeper's sheet and applies whatever was bought; the
     * engine only awaits it, exactly as it awaits the checkout sheet.
     * Unset = the keepers are scenery.
     *
     * Resolves to the offer the player took (`BazaarOffer.id`), null when
     * they left the stall without one, or undefined when no sheet opened.
     * The engine hands the first two to `onPlayerInput` (doc 87 §5.3): a
     * purchase is a command the player made, and a seeded attempt's input
     * log would otherwise show the step onto the counter and nothing bought.
     */
    onBazaarStall?: (kind: KeeperKind) => Promise<string | null | undefined>;
    /**
     * MP puppet mode (doc 10 §2 upgrade): true on non-host clients — the
     * local enemy phase (AI, movement, attacks, status ticks) is skipped and
     * host-ordered enemyActed/enemyHpSet events are replayed instead. A
     * callback, not a boolean, so host migration flips behavior live.
     */
    puppetEnemyPhase?: () => boolean;
    /**
     * MP, off the floor host: is this client several world rounds behind the
     * host's stream (`FloorSyncService.isFarBehind`)? The replay then waits
     * for no animation and stands bodies on their tiles. Every round it waits
     * on is a round the host is further ahead, and the player's turn opens
     * only once the backlog is gone (doc 51 §3.2). Only what is drawn
     * changes: the same ticks run, in the same order.
     */
    replayFarBehind?: () => boolean;
    /**
     * MP host: one enemy action resolved locally — replicate it to the
     * party. Attacks include the host-resolved hits (targets/damage/
     * effects) so puppets apply identical numbers instead of re-rolling, and
     * where the attack ended (`strikeEndOf`), for drawing it.
     */
    onEnemyActed?: (enemy: DungeonEntity, action: EntityAction, hits?: ReplicatedHit[], end?: ShotEnd) => void;
    /**
     * One enemy strike and what it did to each target: resolved on this
     * client (solo, or the floor host), or the floor host's hits replayed
     * on a puppet (`replayEnemyAttack`), so every client of a party hears
     * of the same strikes in the same order. The boss floor reads it for a
     * story crew's tells (doc 68 §2.4: Zangoose apologizes after every hit
     * it lands, Sableye brags). Words only: it must never change an outcome.
     */
    onEnemyStruck?: (enemy: DungeonEntity, results: readonly CombatResult[]) => void;
    /**
     * An enemy left the board, by whatever path took it off (a kill, the
     * dead-sweep, a recruit, the floor host's ordered defeat), once per
     * body, before the annihilation check runs. Every client gets it from
     * its own copy of the same defeat. The boss floor stands a descent
     * crew's next wave from it (doc 71 A4-5c, `boss-waves.ts`).
     */
    onEnemyLeftBoard?: (enemy: DungeonEntity) => void;
    /**
     * A party ally traded places with the calm shopkeeper (owner 2026-10-05):
     * he stood on `from` and stands on `to` now. MP reports it so the host
     * orders his half (`shopkeeperSwap`); the leader's own trade rides its
     * move intent instead (`consumeLastMoveSwap`).
     */
    onShopkeeperSwapped?: (from: GridPosition, to: GridPosition) => void;
    /**
     * A wall breaker's committed step landed on a breakable wall (Absolute
     * Mover, `TerrainTraversal.breaksWalls`): `at` is that wall, `breaker`
     * who broke it. Called BEFORE the move resolves, after the belly cost is
     * spent and any buried item there is dug out onto the tile
     * (`digOutBuriedItem`), so the step's own tile check picks it up. The
     * scene wires it to `applyWallBreak` (which rewrites the data manager
     * this engine reads walkability from) and an item re-render; in a party
     * the same hook is where `at` goes out as the `breakWall` intent. With
     * no hook wired nothing breaks.
     */
    onWallBroken?: (at: GridPosition, breaker: DungeonEntity) => void;
    /** MP host: announce shared mission-escort steps; the host already moved the ally locally. */
    onEscortMoved?: (escort: DungeonEntity, to: GridPosition, direction: Direction8) => void;
    /** Fires at the end of every full round — the MP host diffs enemy HP here. */
    onRoundCompleted?: () => void;
    /**
     * Fires as each player phase begins (a speed sub-round's too), right
     * after `phase` turns 'player' and BEFORE the prompt opens. Whatever is
     * going to take input away for this phase (the tutorial coach's tip,
     * the memory room) claims it here. Claimed from the next frame's update
     * instead, there was one frame where the prompt was open and input was
     * free, and the frame after took it: a key pressed in between was
     * swallowed by a dialog that had not opened yet, and a probe that read
     * `playerPromptReady()` in that frame was told a lie.
     */
    onPlayerPhase?: () => void;
    /** MP: the local session peer id — maps replicated hits to "my player". */
    localPeerId?: () => string;
    /**
     * MP: how many human teams share this enemy's EXP award (the shared
     * floor's participation ledger). Only BALANCE.multiplayerXpShare ===
     * 'split' reads it; on the default 'full' every participant's team is
     * paid in full and the count never divides anything. Unset (solo) = 1.
     */
    xpParticipantCount?: (enemyId: string) => number;
    /**
     * MP: was this enemy felled by regular attacks alone, by the floor
     * host's ledger (`FloorSimState.enemyRegularOnly`)? Set on a party
     * floor, where it replaces this engine's own ledger for our own kills:
     * the host saw every teammate's strike, this engine only ours. Unset
     * (solo) = this engine's ledger (`regularOnlyMarks`).
     */
    partyRegularOnlyKill?: (enemyId: string) => boolean;
    /**
     * MP: what a felled foe pays as on this floor (`party-foe-worth.ts`), or
     * null for one it could not hold. Set on a party floor, where another
     * game can name a foe and its level; unset (solo) = the foe as it stood.
     */
    partyFoeWorth?: (foe: FoeWorth) => FoeWorth | null;
    /**
     * MP spectator-down (doc 10 §5): true while at least one teammate is
     * still standing — our faint DOWNS us (hp 0, engine keeps running, we
     * idle and watch) instead of collapsing the run. Revival: a teammate's
     * Reviver Seed, or the team advancing a floor (1 HP).
     */
    mpSpectatorDown?: () => boolean;
    /**
     * MP escape carry (doc 10 §5): the run just ended as an escape on our own
     * feet (the Escape Orb, a bazaar walk-out). The scene tells the party, so
     * a teammate lying down on this floor leaves with us rather than being
     * stranded there. Called once, after the reason is set, before the stop.
     */
    onRunEscaped?: () => void;
    /**
     * MP floor-done (doc 10 §5): true when the local player can't act this
     * floor for a reason OTHER than fainting — currently, waiting on the
     * stairs for the party. The player-phase idles (auto-wait) so the run
     * keeps ticking for teammates while we stand safely aside.
     */
    mpFloorDone?: () => boolean;
    /**
     * MP: our move put status/stat-stage effects on an ENEMY — report them
     * so every other copy (the host's above all) applies the same effects.
     * Stat stages feed damage calc; an unsynced Screech splits damage math.
     */
    onEnemyEffectApplied?: (
        enemyId: string,
        status: string[],
        boosts: Record<string, number>,
    ) => void;
    /**
     * MP FLOOR HOST: statuses that came off an enemy on THIS copy during the
     * round just finished, and that it still does not hold (the counter ran
     * out, it woke on a hit, Shed Skin, a cringe spent …). Fired once per
     * enemy at round end, before `onRoundCompleted`. A puppet never ticks
     * an enemy's statuses (`processSharedWorldPhase`), so without this an
     * enemy's sleep or hold outlived the host's on every other screen.
     */
    onEnemyStatusesEnded?: (enemyId: string, statuses: StatusType[]) => void;
    /**
     * MP: a trap SPRANG under something of ours (doc 30 §1.2). Fired for
     * every stepper the local sim resolves — the leader, an ally, and (on
     * the host) an enemy — with the effect it actually landed, so peers
     * reveal the tile and apply the outcome instead of re-rolling it.
     *
     * The reveal-only outcomes do NOT come through here: a trap sensed by a
     * Trap Seer or smashed by a Trap Buster never reaches `resolveTrap`, and
     * the scene reports those off `TRAP_REVEALED` / `TRAP_DESTROYED`.
     */
    onTrapResolved?: (report: {
        at: GridPosition;
        trapType: string;
        /** The stepper — 'player', an ally id, or a replicated enemy id. */
        entityId: string;
        status?: string[];
        boosts?: Record<string, number>;
    }) => void;
    /**
     * A trap (or a Wonder Tile) is about to go off under `entityId`: the
     * scene plays its spring on the tile (`trap-spring-animation.ts`) and
     * hands back the beat, which `resolveTrap` awaits BEFORE the effect is
     * applied (bounded, `'trap-spring'`). Undefined for a spring the leader
     * cannot see, which then costs no time at all.
     *
     * Every stepper the local sim resolves comes through here, from the one
     * resolution point, after the walk that brought it onto the tile. The
     * await draws nothing from the seeded stream and moves nothing in the
     * round's order, so a party stays in step: only this screen's wall clock
     * between the step and the effect grows. Unset (every headless spec, the
     * combat golden), a spring costs nothing and the leader's step is not
     * awaited early either.
     */
    onTrapSpring?: (spring: {
        at: GridPosition;
        trapType: string;
        entityId: string;
    }) => Promise<void> | undefined;

    private isPuppet(): boolean {
        return this.puppetEnemyPhase?.() === true;
    }

    /**
     * MP: this screen takes the floor's weather from the floor host
     * (`weatherSet`) rather than changing it itself. Read live, like
     * `puppetEnemyPhase`, so a promoted guest starts setting the sky on its
     * next move. While true a weather move still SAYS what it did here, but
     * the sky changes when the host's word arrives, and a sky's turns run
     * down without ever ending it (the host's event does). Unset: solo, and
     * every headless spec.
     */
    weatherFromHost?: () => boolean;

    private followsHostWeather(): boolean {
        return this.weatherFromHost?.() === true;
    }

    /** FLOOR HOST: what came off each enemy since the last round end (`onEnemyStatusesEnded`). */
    private readonly endedEnemyStatuses = new Map<string, Set<StatusType>>();

    /** Completed MP rounds awaiting a world tick while the engine was busy. */
    private readonly pendingExternalTicks: {
        round: number;
        scope: WorldPhaseScope;
        resolve: () => void;
        reject: (error: Error) => void;
        done: Promise<void>;
    }[] = [];
    private activeExternalTick: (typeof this.pendingExternalTicks)[number] | undefined;
    /**
     * Round mode: the leader's step still in flight when the world round it
     * completed was queued, carried into that round's movement batch
     * (`landOrCarryLeaderStep`), with the tile he walked off.
     *
     * A floor in round mode can hold local partners: a party session with
     * nobody else in it fields them (`mayFieldLocalAllies`) and still runs
     * on the round. They take their turn in the world round's ally phase,
     * and with the leader's walk awaited whole before that round ran, the
     * leader stepped and THEN the partner did, a full step apart and every
     * tile taking two (Discord report 2026-12-03). Carried, the partner's
     * walk joins the leader's as it does on a solo floor. Null outside that
     * window.
     */
    private carriedLeaderStep: { walk: Promise<void>; vacated: GridPosition | null } | null = null;
    /** Wakes `landOrCarryLeaderStep` when a world round is queued. */
    private wakeOnRoundQueued: (() => void) | null = null;
    private lastProcessedRound = 0;
    private halted = false;
    /**
     * Why this engine stopped taking world rounds — a round arrived that was
     * not the next one — or null while it is in step. Input stays closed
     * until `rebaseExternalRound` puts it back in step (the floor's resync).
     */
    private roundGap: string | null = null;

    /**
     * The speed sub-rounds still to run this turn (`SPEED_SUB_ROUNDS`
     * order, then Nimble Stepper's `'step'`), or null between turns. Solo
     * only: a co-op leader's extra action is the round allowance (doc 10 §3).
     */
    private speedTurn: SubRound[] | null = null;

    /**
     * The sub-round the leader's current action belongs to, or null for the
     * turn's normal round. Explorers of Sky (owner 2026-12-06, #5790): a
     * sped-up Pokémon gets full actions in its sub-rounds, attacks included,
     * so the leader's extra action runs down the same player phase as the
     * normal one and only the phases after it differ (`finishSpeedSubRound`).
     */
    private playerSpeedSlot: SubRound | null = null;

    /**
     * Nimble Stepper, solo: the leader acted instead of taking its extra step,
     * which makes that action the turn's own. Its partners' extra steps are
     * still to come (`runExtraSteps`).
     */
    private partnerStepsOwed = false;

    /**
     * Nimble Stepper, in a party: the leader took its extra step in the open
     * round, so the round owes it its own action still (`actionSpeed`).
     */
    private extraStepTaken = false;

    /** The leader has been told of its extra step on this floor. */
    private extraStepSaid = false;

    /** The leader attacked in a sub-round this turn (natural healing pauses). */
    private attackedInSpeedSlot = false;

    /**
     * Prankster and Triage (#6486): the bodies whose quick move this turn
     * earned them one more action, not taken yet (`noteQuickMove`). The
     * leader takes its own at once, in the player phase; the partners and
     * foes take theirs in a round of their own after the one they earned it
     * in (`runQuickActions`).
     */
    private readonly quickEarned = new Set<string>();

    /** The bodies that have had their once-a-turn quick action this turn. */
    private readonly quickSpent = new Set<string>();

    /** Dancer (#6486, part 21): the holders that have copied a dance this turn. */
    private readonly dancedThisTurn = new Set<string>();

    /**
     * The strikes the strike being played has set off, in that order: the
     * Shell Traps it sprang (doc 83 §3.15, `springTrap`) and the sleepers
     * that may answer it with Snore (§3.18, `answerAsleep`). `answerTraps`
     * plays them.
     */
    private readonly sprungTraps: OutOfTurnAnswer[] = [];

    /**
     * Core Enforcer (doc 83 §3.11): the bodies that have used a move or the
     * regular attack this turn (`noteActed`, from the resolver's every
     * strike). Cleared with the Dancer record at the world phase, so "this
     * turn" is the round: a speed sub-round's strike counts, and a step or
     * an item does not. No draws.
     */
    private readonly actedThisTurn = new Set<string>();

    /**
     * The leader's quick move earned it another action: the next pass of
     * the loop prompts it again in the same slot, without moving the speed
     * sub-rounds on.
     */
    private holdLeaderSlot = false;

    /**
     * The attack turn in progress, while the player branch runs it: the
     * action its first resolved strike carries onto the wire, and whether
     * one has (`resolveMirrored`). Null outside an attack turn, so no other
     * strike of the player's is ever mirrored as one.
     *
     * `refused`: the turn's cast was turned away (a seal, a lock, Struggle,
     * no PP) before anything went out (`refuseMirroredCast`). The turn's
     * action is then not what happened: the first strike that does go out
     * carries its own action, and a turn with none mirrors as the regular
     * attack, so no other screen sets a weather this one did not.
     */
    private attackMirror: { action: EntityAction; sent: boolean; refused?: boolean } | null = null;
    /** Lines `addMessage` printed while one mirrored strike resolved (`resolveMirrored`). */
    private strikeLog: LogLine[] | null = null;
    /** The teammate player one mirrored strike traded tiles with (`swapTeammates`), for its `swapWith`. */
    private strikeSwap: string | null = null;
    /**
     * The walks of the trades a strike made (`swapTeammates`). The grid
     * moved at the hit frame; the bodies walk once the swing is over
     * (`playSwapWalks`), so a sprite is never tweened out of its own attack.
     */
    private swapWalks: (() => void)[] = [];
    /** …and where each of its targets' lines end (`endTargetHit`, doc 55 §4.2). */
    private strikeLogEnds: Map<CombatResult, number> | null = null;
    /** The scene's lines about the target being hit now (`addLocalMessage`); null between hits. */
    private targetHitLines: LogLine[] | null = null;

    /**
     * PUPPET: wild Pokémon whose replayed strike was a Volt Switch, until
     * their next ordered step, which may be its trade (`applyReplicatedEnemyMove`).
     */
    private readonly voltSwitchers = new Set<string>();

    /** Wakes a loop parked on the closed turn gate (`waitForTurnGate`). */
    private wakeTurnGate: (() => void) | null = null;

    /**
     * MP round lockstep (doc 10 §3): true while a party session is active —
     * player actions commit WITHOUT running enemy/world phases; the world
     * ticks exactly once per completed round via requestExternalTick.
     */
    mpRoundMode?: () => boolean;

    /**
     * MP (doc 10 §3.2): the leader has committed a step that is about to be
     * reported. Does its own upkeep (Belly, status clocks, weather, regen)
     * run now? True for a free step (out of combat), which no round charges:
     * exploring costs Belly and standing still costs nothing. False for a
     * step the floor charges to a round: that round's tick runs the upkeep,
     * as it does for every other action, so a turn is never aged twice.
     * Asked before the report, which can close that round on the spot.
     */
    mpStepAges?: (to: GridPosition) => boolean;

    /**
     * Keep every completed round, including its historical upkeep scope.
     * The returned barrier keeps FloorSync from applying later events until
     * this round has finished. A synthetic wait only wakes the input prompt;
     * ownership of the tick always stays in this queue. `ages`: the round
     * took a turn of ours, so its tick runs our own upkeep too.
     */
    requestExternalTick(round: number, ages = true): Promise<void> {
        if (this.halted) return Promise.reject(new Error('Turn engine has halted'));
        if (this.roundGap !== null) {
            return Promise.reject(new Error(`Turn engine is out of round step: ${this.roundGap}`));
        }
        if (round <= this.lastProcessedRound) return Promise.resolve();
        const existing = this.pendingExternalTicks.find(tick => tick.round === round)
            ?? (this.activeExternalTick?.round === round ? this.activeExternalTick : undefined);
        if (existing) return existing.done;
        const previous = this.pendingExternalTicks[this.pendingExternalTicks.length - 1]?.round
            ?? this.activeExternalTick?.round ?? this.lastProcessedRound;
        if (!Number.isSafeInteger(round) || round !== previous + 1) {
            const error = new Error(`World round gap: expected ${previous + 1}, received ${round}`);
            console.error('[TurnEngine] Multiplayer desync:', error.message);
            this.suspendRounds(error.message);
            return Promise.reject(error);
        }
        let resolve!: () => void;
        let reject!: (error: Error) => void;
        const done = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
        this.pendingExternalTicks.push({ round, scope: ages ? 'all' : 'shared', resolve, reject, done });
        // Before run() (floor reveal / cinematic), retain the round too.
        if (this.running) this.playerAdapter.tickIdleWait();
        this.wakeTurnGate?.();
        this.wakeOnRoundQueued?.();
        return done;
    }
    /**
     * The party's round counter was replaced, not advanced: the floor was
     * adopted whole from its host (a cold join, or the handover to a host
     * that built the floor after us — doc 51 §3 B) at `round`, and the next
     * completed round is `round + 1`.
     *
     * `requestExternalTick` treats any other next round as a desync (it
     * halted the engine then, locking input for the rest of the floor; it
     * suspends rounds now, until this is called). Before this, nothing
     * re-anchored `lastProcessedRound` on an adoption, so:
     *
     *  - a cold join onto a floor already past round 0 halted on the host's
     *    first `roundAdvanced` ("expected 1, received R+1");
     *  - a handover to a host whose round had passed ours halted the same
     *    way — the player whose turn it was could not act, and the partner's
     *    screen said it was waiting on them (owner report 2026-09-30);
     *  - a handover to a host BEHIND us resolved its next rounds as already
     *    done, silently skipping their world ticks until it caught up.
     *
     * The rounds jumped over had no world tick on this client, and none can
     * be replayed: the snapshot carries positions, not the effects of the
     * ticks. FloorSync adopts only between effects, so nothing is queued
     * here when it calls this; anything that somehow is belongs to the
     * replaced stream and is settled rather than left to hang its caller.
     */
    rebaseExternalRound(round: number): void {
        if (this.halted || !Number.isSafeInteger(round) || round < 0) return;
        for (const tick of this.pendingExternalTicks.splice(0)) tick.resolve();
        // A resync can land while a round of the old stream is still being
        // played out. It finishes, but it no longer owns the ledger: its
        // completion must not write its round over the one set here.
        this.activeExternalTick?.resolve();
        this.activeExternalTick = undefined;
        // A step charged to a round that was jumped over buys nothing in this one.
        if (round !== this.lastProcessedRound) this.extraStepTaken = false;
        this.lastProcessedRound = round;
        if (this.roundGap !== null) {
            this.roundGap = null;
            this.wakeTurnGate?.();
        }
    }

    /**
     * A round arrived that was not the next one (owner playtest 2026-10-06).
     *
     * This used to `halt()`, and a halted engine locks input for good: the
     * player stood frozen with nothing on screen to say why, and the only
     * way back was a reload. Now the engine only stops TAKING rounds — the
     * queued ones belong to a stream it has lost step with and are refused,
     * an open prompt is closed, and the loop parks on the turn gate — while
     * the floor resyncs. `rebaseExternalRound` puts it back in step.
     */
    private suspendRounds(reason: string): void {
        this.roundGap = reason;
        const error = new Error(`World rounds suspended: ${reason}`);
        for (const tick of this.pendingExternalTicks.splice(0)) tick.reject(error);
        this.playerAdapter.tickIdleWait?.();
        this.wakeTurnGate?.();
    }

    /**
     * Is the turn loop on: started, and not stopped (a boss floor's win, a
     * floor on its way out) or halted? Not `isRunning`, which is the
     * leader's run mode. A boss's next forme stands up only on a live loop.
     */
    isLive(): boolean {
        return this.running && !this.halted;
    }

    /**
     * Is the leader at the open prompt of a normal round, nothing of it
     * played yet? The one point where a solo loop can become a party's
     * (`DungeonScene.handEscortToParty`): `mpRoundMode` is read again once the
     * action is in. A doubled-speed sub-round's prompt is not one, because
     * what is left of that sub-round is solo's to run.
     */
    atTurnPrompt(): boolean {
        return this.isLive() && this.playerAdapter.promptOpen && this.playerSpeedSlot === null;
    }

    /** Has this engine stopped for good (`halt`)? A halted engine never runs again. */
    isHalted(): boolean {
        return this.halted;
    }

    /** Where this engine's world-round ledger stands, for the co-op report. */
    roundDiagnostics(): EngineRoundDiagnostics {
        return {
            state: this.halted ? 'halted' : this.running ? 'running' : 'idle',
            lastProcessedRound: this.lastProcessedRound,
            activeRound: this.activeExternalTick?.round ?? null,
            pendingRounds: this.pendingExternalTicks.map(tick => tick.round),
            roundGap: this.roundGap,
        };
    }

    /** Keep-4 move prompt (doc 03 §5) — the scene supplies the dialog. */
    onMoveReplacePrompt?: (entity: DungeonEntity, newMove: string) => Promise<string | null>;

    async promptMoveReplace(entity: DungeonEntity, newMove: string): Promise<string | null> {
        if (!this.onMoveReplacePrompt) return null;
        const forget = await this.onMoveReplacePrompt(entity, newMove);
        this.onPlayerInput?.({ kind: 'choice', prompt: 'learn-move', forget });
        return forget;
    }

    /**
     * A TM taught `entity` a move (`ItemUseHandler`, after the disc is
     * spent): the scene writes the moveset to the roster there and then.
     */
    onMoveTaught?: (entity: DungeonEntity) => void;

    /**
     * A Dough Seed was eaten on the player's side (`runLookalikeEffect`):
     * the scene arms the next floor's extra Poké. False where the seed does
     * nothing (Aegis Cave) or the scene armed nothing.
     */
    onDoughSeedEaten?: () => boolean;

    /**
     * A move switched a party body's forme (`changeForme`; Relic Song), or
     * its ability did (Schooling, Stance Change and the rest): the scene
     * redraws its sprite in the forme's art and keeps the forme for the rest
     * of the run. The body's numbers have already changed. `quiet` (Hunger
     * Switch's flip) asks for no party cue: the line is not printed anywhere.
     */
    onFormeChanged?: (body: DungeonEntity, quiet?: boolean) => void;

    /**
     * Illusion (#6486, part 19): `body`'s guise is gone (`dropIllusion`),
     * so the scene draws it as itself, and our leader's presence stops
     * naming the guise.
     */
    onIllusionDropped?: (body: DungeonEntity) => void;

    /**
     * An ability swap changed what a body holds for the floor
     * (`changeAbilities`, #6486 part 17: Mummy, Trace and the rest). The
     * scene sends the leader's to the party in presence (`ab`) at once.
     */
    onAbilityChanged?: (body: DungeonEntity) => void;

    /**
     * The roster's side of a TM taught to a run copy (the Pit), asked
     * before the disc is spent (`TurnEngineContext.stageRosterTeach`).
     */
    onStageRosterTeach?: (entity: DungeonEntity, move: string) => Promise<boolean>;

    /** Party floors: see `TurnEngineContext.floorItemRefusal`. The scene sets it; solo has none. */
    floorItemRefusal?: (at: GridPosition) => LogLine | null;

    /** Party floors: did what lies on `at` come out of a player's bag? Solo has none. */
    floorItemIsGoods?: (at: GridPosition) => boolean;

    /** Party floors: is what lies on `at` ANOTHER player's goods? Solo has none. */
    floorItemIsOthers?: (at: GridPosition) => boolean;

    /** What the run keeps for the leader (`ally-pickup.ts`). The scene sets it. */
    keepsForLeader?: (at: GridPosition, itemKey: string) => boolean;

    /**
     * See `TurnEngineContext.allyLeavesFloorItem`: the tutorial's lesson
     * items, anything that came out of a player's bag on a party's floor
     * (ours too: the ledger remembers it past a re-laid floor, where the
     * tile's own `putDown` mark does not), and what the run says.
     */
    allyLeavesFloorItem(at: GridPosition, itemKey: string): boolean {
        return (
            this.floorEntryPickupDisabled ||
            this.floorItemIsGoods?.(at) === true ||
            this.keepsForLeader?.(at, itemKey) === true
        );
    }

    /** Wild Pokémon holding an item that came out of a player's bag (`wildPickUp`). */
    private readonly carriesGoods = new WeakSet<DungeonEntity>();

    /** Wild Pokémon holding an item they took out of OUR team's hands (`handOver`). */
    private readonly tookFromTeam = new WeakSet<DungeonEntity>();

    /** Our own held items a foe knocked onto this floor, and where (`gatherKnockedLoose`). */
    private knockedLoose: { at: GridPosition; itemKey: string }[] = [];

    /** What teammate players' strikes took or knocked loose, until the outcome carries it (`takeHostedItems`). */
    private hostedItems: { drops: HostStrikeDrop[]; fed: string[] } = { drops: [], fed: [] };

    /**
     * Full-bag prompt (doc 06 §3.1): the scene asks which bag SLOT to swap
     * onto the tile; resolves with its index, or null to leave the item.
     *
     * An index and not an itemKey since doc 30 §1.4: one item id can own
     * several slots (a 99-overflow stack, a sticky pile beside a clean one),
     * and a key would have swapped away whichever the engine found first.
     */
    onFullBagPrompt?: (itemKey: string, source: FullBagSource) => Promise<number | null>;

    /**
     * Trawl (doc 95 §4): the floor's lying items have left their tiles and
     * fly to the leader at `to`. The scene redraws the floor and plays it;
     * under reduced motion they only vanish.
     */
    onTrawlGather?: (items: readonly LyingItem[], to: GridPosition) => Promise<void>;

    /**
     * Trawl's pick (doc 95 §4): the scene asks which of the gathered items
     * the leader keeps, and answers with its index, or null for none. Unset
     * = nothing is gathered, so a floor nobody can choose on keeps its items.
     */
    onTrawlPick?: (items: readonly LyingItem[]) => Promise<number | null>;

    /**
     * The bag's fill for a "bag is full" line: SLOTS, one per stack, which
     * is what `bagCap` limits — the same `capacity.bag` count the menus show.
     */
    private bagFill(): { used: number; max: number } {
        return { used: this.store.inventorySlots(), max: this.store.bagCap() };
    }

    /** A full bag left the item where it lies: stepped over, or at the leader's feet (Trawl). */
    private sayLeftForFullBag(item: string, source: FullBagSource): void {
        if (source === 'trawl') this.addMessage('dungeon.log.trawl.left-full', { item, ...this.bagFill() });
        else this.addMessage('dungeon.log.bag.full-stepped-over', { item, ...this.bagFill() });
    }

    /** Swap/leave resolution for a full-bag step-over (doc 06 §3.1), or for a Trawl pick (doc 95 §4). */
    private async handleFullBag(
        itemKey: string,
        pos: GridPosition,
        count = 1,
        missionId?: string,
        source: FullBagSource = 'step',
    ): Promise<void> {
        const itemName = getItemDef(itemKey)?.name ?? itemKey;
        // A bag from before the bag limits may need more slots than it has
        // (doc 104 §7). One stack out makes no room there, so nothing is asked.
        if (BALANCE.bagLimits.enabled && this.store.inventorySlots() > this.store.bagCap()) {
            this.sayLeftForFullBag(itemName, source);
            return;
        }
        const asked = this.onFullBagPrompt;
        const index = (await asked?.(itemKey, source)) ?? null;
        if (asked) this.onPlayerInput?.({ kind: 'choice', prompt: 'full-bag', drop: index });
        // The Egg is never the stack left on the tile (doc 91 §8): an Egg
        // not carried out of the dungeon is lost. Nor is a client's box.
        const offered = index === null ? undefined : this.store.inventory()[index];
        if (offered && this.staysInBag(offered.itemKey)) {
            this.addMessage('dungeon.log.egg.kept', { item: getItemDef(offered.itemKey)?.name ?? offered.itemKey });
            this.sayLeftForFullBag(itemName, source);
            return;
        }
        // removeInventorySlot refuses a sticky slot, which is also the
        // enforcement point for "a sticky item can't be dropped"
        const slot = index === null ? null : this.store.removeInventorySlot(index);
        if (!slot) {
            this.sayLeftForFullBag(itemName, source);
            return;
        }
        // Trade the tile's item for the dropped stack (classic PMD swap).
        // The freed slot may still not hold the whole pile (a 5-rock tile
        // into a bag one slot short) — put the stack back and leave it,
        // rather than pocketing part of a pile the tile no longer has.
        if (!this.store.addToInventory(itemKey, count)) {
            this.store.addToInventory(slot.itemKey, slot.count, { returned: true });
            this.sayLeftForFullBag(itemName, source);
            return;
        }
        // A full bag reaches a ware only on a hostile carpet (a calm one
        // refuses with its own line): swapped off the shelf, it is stolen
        // all the same (`TileInteractionHandler.pickUpTileItem`).
        const taken = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem;
        const stolenPrice = taken?.shopPrice;
        const own = taken?.own ? { own: true as const } : {};
        this.dungeonState.pickUpItem(pos.x, pos.y);
        const down = (this.isWallAt(pos) && this.wallDropTile(pos)) || pos;
        this.dungeonState.setItemAt(down.x, down.y, slot.itemKey, slot.count);
        if (stolenPrice !== undefined) this.store.bookStolenWare(stolenPrice);
        const dropName = getItemDef(slot.itemKey)?.name ?? slot.itemKey;
        this.addMessage('dungeon.log.bag.swapped', { dropped: dropName, item: itemName });
        EventBus.emit(AppEvents.ITEM_PICKED_UP, {
            x: pos.x,
            y: pos.y,
            itemKey,
            count,
            missionId,
            ...own,
        });
        EventBus.emit(AppEvents.ITEM_DROPPED, {
            x: down.x,
            y: down.y,
            itemKey: slot.itemKey,
            count: slot.count,
            fromBag: true,
        });
    }

    /**
     * Kecleon's pay-up sheet (doc 30 §1.3): the scene shows what is held and
     * comes back with pay / put-back / walk. Absent (specs, a scene that
     * never wired it) resolves as a put-back — never as a free theft.
     */
    onShopCheckoutPrompt?: (sheet: ShopCheckoutSheet) => Promise<ShopCheckoutChoice>;

    /**
     * Kecleon's sale offer (doc 30 §1.3): he quotes a price for a bag item
     * laid on the carpet, and the scene comes back with accept/decline.
     */
    onShopSellPrompt?: (offer: { itemKey: string; name: string; price: number }) => Promise<boolean>;

    /** Multiplayer scene mirrors successful debt settlement through the floor host. */
    onShopDebtSettled?: (
        action: 'paid' | 'returned',
        items: { from: GridPosition }[],
    ) => void;

    /**
     * Stepped off the carpet holding unpaid wares. The turn is already spent
     * (you walked), so this resolves the sheet and nothing else — the
     * shopkeeper does not stop the round.
     */
    private async resolveShopCheckout(): Promise<void> {
        this.recordShopCheckoutBoundary('checkout-enter');
        if (this.store.unpaidItems().length === 0) return;
        // The wallet as the save holds it now, so the sheet counts what the
        // ground menu's purse shows (`rereadWallet`).
        await this.store.rereadWallet();
        const sheet = checkoutSheet(this.store);
        if (sheet.lines.length === 0) return;
        const names = sheet.lines.map(l => `${l.name}${l.count > 1 ? ` ×${l.count}` : ''}`);
        this.addMessage('dungeon.log.shop.checkout', {
            items: names.join(', '),
            amount: sheet.total,
        });
        this.recordShopCheckoutBoundary('checkout-prompt', this.onShopCheckoutPrompt ? 'registered' : 'absent');
        const asked = this.onShopCheckoutPrompt;
        const choice = (await asked?.(sheet)) ?? 'put-back';
        if (asked) this.onPlayerInput?.({ kind: 'choice', prompt: 'checkout', answer: choice });
        this.recordShopCheckoutBoundary('checkout-resolved', choice);

        if (choice === 'pay' && payShopDebt(this.store)) {
            this.addMessage('dungeon.log.shop.paid', { amount: sheet.total });
            this.onShopDebtSettled?.('paid', []);
            return;
        }
        if (choice === 'steal') {
            commitShopTheft(this.store, (key, params) => this.addMessage(key, params));
            return;
        }
        if (choice === 'pay') {
            // Asked to pay and came up short — the wares go back rather than
            // the debt being written off (the sheet's canPay says so too).
            this.addMessage('dungeon.log.shop.short');
        }
        this.returnWares(ground => putBackShopItems(this.store, this.dungeonState, ground));
        // What could not go back (thrown, eaten, stuck in the bag) is still
        // his, and the sheet is not asked again until the next departure
        // from the carpet, so say so now rather than leave a silent Put back.
        for (const entry of this.store.unpaidItems()) {
            this.addMessage('dungeon.log.shop.still-owed', {
                item: getItemDef(entry.itemKey)?.name ?? entry.itemKey,
            });
        }
    }

    /**
     * Run a put-back and announce it. What the player had lying on a shelf
     * tile a ware went back on is laid on the nearest free tile, and only
     * once the return is announced: the floor host's ledger puts the ware on
     * that tile over whatever it held, so the drop has to come after it.
     * Somebody else's goods stay the shelf's, as before: laid down again by
     * us they would count as ours, past the daily limit on received goods
     * (doc 100 §4.8).
     */
    private returnWares(
        putBack: (ground: PutBackGround) => UnpaidItem[],
        how: 'put-back' | 'reclaimed' = 'put-back',
    ): UnpaidItem[] {
        const at = this.playerAdapter.position;
        const displaced: { item: LooseFloorItem; from: GridPosition }[] = [];
        const returned = putBack({
            feet: this.floorItemRefusal?.(at) ? undefined : { x: at.x, y: at.y },
            onDisplaced: (item, from) => {
                if (!this.floorItemIsOthers?.(from)) displaced.push({ item, from });
            },
        });
        this.announceShopReturn(returned, how);
        for (const { item, from } of displaced) {
            if (this.scatterItem(item.itemKey, from, false, item.count)) continue;
            if (this.scatterItem(item.itemKey, at, false, item.count)) continue;
            this.store.addToInventory(item.itemKey, item.count, { returned: true });
        }
        return returned;
    }

    /**
     * Place on the carpet, for an item Kecleon is still owed for: every held
     * ware of it goes back on its own shelf tile, off the ledger. Laid down
     * as plain loot it stayed owed with nothing in the bag to put back, so
     * the sheet asked on the way out and the stairs were theft (player
     * report 2026-12-24).
     *
     * Own copies in the same stack stay in the bag, and the next Place lays
     * them down, as Sell's next lay-down sells one. `short`: part of the
     * ware is gone (thrown, spent), so none of it can go back; the rest
     * stays in the bag, where finding the missing part completes it.
     * `not-held` leaves the item to an ordinary Place: off the carpet, with
     * nothing owed for it, or once the shop is hostile.
     */
    private placeHeldWares(itemKey: string): 'returned' | 'short' | 'not-held' {
        const at = this.playerAdapter.position;
        if (!this.store.unpaidItems().some(entry => entry.itemKey === itemKey)) return 'not-held';
        if (this.store.shopHostile() || !this.dungeonState.isShopTileAt(at.x, at.y)) return 'not-held';
        const returned = this.returnWares(ground => {
            const entries: UnpaidItem[] = [];
            let entry = putBackShopItem(this.store, this.dungeonState, itemKey, ground);
            while (entry) {
                entries.push(entry);
                entry = putBackShopItem(this.store, this.dungeonState, itemKey, ground);
            }
            return entries;
        });
        if (returned.length > 0) return 'returned';
        this.addMessage('dungeon.log.shop.still-owed', { item: getItemDef(itemKey)?.name ?? itemKey });
        return 'short';
    }

    /** An Escape Orb with unpaid wares in the bag: they go back on the shelf before the leader goes. */
    private reclaimHeldWares(): void {
        if (this.store.unpaidItems().length === 0) return;
        const returned = this.returnWares(ground => putBackShopItems(this.store, this.dungeonState, ground), 'reclaimed');
        if (returned.length > 0) this.store.syncEntities(this.snapshotEntities());
    }

    /** Wares that went back on the carpet: drawn, logged, and told to the host's ledger. */
    private announceShopReturn(returned: UnpaidItem[], how: 'put-back' | 'reclaimed'): void {
        for (const entry of returned) {
            EventBus.emit(AppEvents.ITEM_DROPPED, {
                x: entry.from.x,
                y: entry.from.y,
                itemKey: entry.itemKey,
                count: entry.count,
                shopReturn: true,
            });
        }
        if (returned.length > 0) {
            this.addMessage(how === 'reclaimed' ? 'dungeon.log.shop.reclaimed' : 'dungeon.log.shop.put-back');
            this.onShopDebtSettled?.('returned', returned);
        }
    }

    /**
     * Lay a bag item on the carpet and take Kecleon's offer for it (doc 30
     * §1.3 — the selling half). The item leaves the bag, the Poké lands in
     * run money, and the ware joins the shelf at his own asking price, so a
     * sold-then-stolen item is worth what he would have charged for it.
     */
    private async sellItemToShop(itemKey: string): Promise<void> {
        // The LOOSE pile, not the first one (doc 30 §1.4): one item id can
        // own several stacks, and a stuck 99 sitting ahead of a loose 21
        // must not refuse a sale the player can legitimately make.
        const piles = this.store.inventory().filter(i => i.itemKey === itemKey && i.count > 0);
        const slot = piles.find(i => !i.sticky) ?? piles[0];
        const def = getItemDef(itemKey);
        if (!slot || !def) return;
        const name = def.name;
        if (!this.dungeonState.isShopTileAt(this.playerAdapter.position.x, this.playerAdapter.position.y)) {
            this.addMessage('dungeon.log.shop.no-buyer', { item: name });
            return;
        }
        if (this.store.shopHostile()) {
            this.addMessage('dungeon.log.shop.no-deal');
            return;
        }
        // An Egg is never sold (doc 91 §8), nor a client's box, nor an
        // exclusive item (doc 88 §3): it stays in the bag, asked about before the offer so no price
        // is ever named for it.
        // Nor an old piece of furniture, worth nothing here and a new piece at home.
        // Nor an item that gives a Pokémon another forme (doc 109), which he would pay nothing for.
        if (this.staysInBag(itemKey) || isExclusiveItem(itemKey) || isFormeItem(itemKey) || isConvertedFurniture(itemKey)) {
            this.addMessage('dungeon.log.shop.wont-buy', { item: name });
            return;
        }
        // Sticky items can't be got out of the bag at all (doc 30 §1.2 / G5).
        if (slot.sticky) {
            this.addMessage('dungeon.log.bag.sticky', { item: name });
            return;
        }
        // A ware still on his ledger is his: laying it down is putting it
        // BACK, never a sale (player report 2026-12-02 — it was bought from
        // you and stayed owed, so the stairs made you a thief). The held copy
        // goes first even if you own others of the item; the next lay-down
        // sells one of those. A stack with some of it spent cannot go back
        // whole, and is not bought from you either: it stays owed.
        if (this.store.unpaidItems().some(entry => entry.itemKey === itemKey)) {
            const returned = this.returnWares(ground => {
                const entry = putBackShopItem(this.store, this.dungeonState, itemKey, ground);
                return entry ? [entry] : [];
            });
            if (returned.length === 0) this.addMessage('dungeon.log.shop.still-owed', { item: name });
            return;
        }
        const dungeonLevel = this.shopDungeonLevel();
        const price = dungeonSellPrice(def.sellPrice, dungeonLevel);
        const asked = this.onShopSellPrompt;
        const accepted = (await asked?.({ itemKey, name, price })) ?? false;
        if (asked) this.onPlayerInput?.({ kind: 'choice', prompt: 'shop-sell', answer: accepted });
        if (!accepted) {
            this.addMessage('dungeon.log.shop.kept', { item: name });
            return;
        }
        this.store.removeFromInventory(itemKey, 1);
        this.store.earnRunMoney(price);
        this.addMessage('dungeon.log.shop.sold', { item: name, amount: price });
        const tile = this.freeShopTileNear(this.playerAdapter.position);
        if (tile) {
            this.dungeonState.setShopItemAt(
                tile.x,
                tile.y,
                itemKey,
                1,
                dungeonBuyPrice(def.buyPrice, dungeonLevel),
            );
            EventBus.emit(AppEvents.ITEM_DROPPED, { x: tile.x, y: tile.y, itemKey });
        }
    }

    /** DL for shop pricing; the scene sets it on every floor build. */
    private shopLevel = 1;

    setShopDungeonLevel(dungeonLevel: number): void {
        this.shopLevel = Math.max(1, dungeonLevel);
    }

    private shopDungeonLevel(): number {
        return this.shopLevel;
    }

    /** The carpet tile a sold ware lands on: under your feet, else nearest free. */
    private freeShopTileNear(from: GridPosition): GridPosition | null {
        const candidates: GridPosition[] = [
            from,
            ...ALL_OFFSETS.map(o => ({ x: from.x + o.x, y: from.y + o.y })),
            ...this.dungeonState.getShopTiles(),
        ];
        for (const pos of candidates) {
            if (!this.dungeonState.isShopTileAt(pos.x, pos.y)) continue;
            const existing = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem;
            if (existing && !existing.pickedUp) continue;
            return { x: pos.x, y: pos.y };
        }
        return null;
    }

    /**
     * Put an item onto a floor tile — the ONE path for scatter onto the floor
     * (the Trip trap, the boxes a foe leaves, the debug drop). Walks outward for
     * a free tile so a drop onto an occupied tile isn't silently swallowed,
     * and never lands on the stairs (#5850: a drop there could only be
     * taken by stepping onto the way down). Emits ITEM_DROPPED, which the
     * scene both re-renders and replicates to the party. False when every
     * tile around was taken. `fromBag` marks a drop that left OUR bag (the
     * leader's Trip-trap fall, the debug drop) for a co-op refund (#6482);
     * a foe's box and an ally's or a foe's fall leave it off.
     * `count` is the stack laid down (a Pay Day pile's Poké); the event
     * carries it only above 1, where an absent count reads as 1. `spawned`
     * marks what a beaten foe left, which is nobody's goods.
     */
    private scatterItem(itemKey: string, from: GridPosition, fromBag = false, count = 1, spawned = false): boolean {
        const pos = this.freeFloorItemTile(from);
        if (!pos) return false;
        this.dungeonState.setItemAt(pos.x, pos.y, itemKey, count);
        EventBus.emit(AppEvents.ITEM_DROPPED, {
            x: pos.x,
            y: pos.y,
            itemKey,
            ...(count > 1 ? { count } : {}),
            ...(fromBag ? { fromBag: true as const } : {}),
            ...(spawned ? { spawned: true as const } : {}),
        });
        return true;
    }

    /**
     * FLOOR HOST: an item the host itself orders onto the floor for the
     * party, laid on our own board by `scatterItem`'s rule (the tile, else
     * the nearest free one around it). Its `ITEM_DROPPED` is `replicated`,
     * so the scene redraws it without reporting it as a `dropItem` intent:
     * the caller hands it to `FloorHost` instead, which orders it as the
     * host's own `itemDropped` (a teammate's Pay Day KO,
     * `HostStrikeOutcome.drops`). Where it landed, or null when every tile
     * around was taken.
     */
    layHostedItem(itemKey: string, from: GridPosition, count = 1): GridPosition | null {
        const pos = this.freeFloorItemTile(from);
        if (!pos) return null;
        this.dungeonState.setItemAt(pos.x, pos.y, itemKey, count);
        EventBus.emit(AppEvents.ITEM_DROPPED, {
            x: pos.x,
            y: pos.y,
            itemKey,
            ...(count > 1 ? { count } : {}),
            replicated: true,
        });
        return pos;
    }

    /**
     * `scatterItem`'s tile rule: `from` itself (whoever stands there), else
     * the first walkable tile around it, never one that refuses a floor
     * item (the stairs, one already holding an item). Inside a wall it is
     * the wall's own rule instead (`wallDropTile`).
     */
    private freeFloorItemTile(from: GridPosition): GridPosition | null {
        if (this.isWallAt(from)) return this.wallDropTile(from);
        const candidates: GridPosition[] = [from, ...ALL_OFFSETS.map(o => ({
            x: from.x + o.x,
            y: from.y + o.y,
        }))];
        for (const pos of candidates) {
            if (pos !== from && !this.isWalkable(pos)) continue;
            if (tileRefusesFloorItem(this.dungeonState.getTileStateAt(pos.x, pos.y))) continue;
            return { x: pos.x, y: pos.y };
        }
        return null;
    }

    private isWallAt(pos: GridPosition): boolean {
        return this.dataManager.getTileAt(pos.x, pos.y)?.type === DmaType.WALL;
    }

    /**
     * Where an item let go of at `from`, inside a wall, comes down
     * (`wall-drop.ts`): the nearest floor tile with room for it that the
     * leader can walk to. That is ground the stairs can be reached from, the
     * set a warp lands in, which is the same on every client; a floor with
     * no stairs floods from the leader. Never under a mission client or a
     * Bazaar keeper, who cannot be stepped onto.
     *
     * One client picks the tile (the one that reports the drop, or the floor
     * host) and the ordered drop carries it, so nobody picks another. The
     * host refuses a teammate's drop beyond a throw's range of them
     * (`FloorHost.dropReach`), so a guest looks within that first; `dropper`
     * is who that is measured from. No draws.
     */
    wallDropTile(from: GridPosition, dropper: DungeonEntity = this.playerAdapter): GridPosition | null {
        const isGround = (x: number, y: number) => this.dataManager.getTileAt(x, y)?.type === DmaType.FLOOR;
        const flooded = this.warpLandingRegion(FLOOR_WIDTH) ?? groundRegion(FLOOR_WIDTH, isGround, [this.playerAdapter.position]);
        // A leader who is in the rock too floods nothing: any open floor will do.
        const region = flooded.size > 0 ? flooded : null;
        const reachFrom = dropper.isRemotePeer || this.isPuppet() ? dropper.position : null;
        return wallDropTile(from, {
            reachable: pos => {
                const state = this.dungeonState.getTileStateAt(pos.x, pos.y);
                if (state?.hasMissionClient || state?.hasBazaarStall) return false;
                return region ? region.has(pos.x, pos.y) : isGround(pos.x, pos.y);
            },
            holds: pos => {
                const state = this.dungeonState.getTileStateAt(pos.x, pos.y);
                return !!this.dataManager.getTileAt(pos.x, pos.y) && !tileRefusesFloorItem(state) && !state?.hasBuriedItem;
            },
            taken: pos => !!this.getEntityAt(pos),
            inReach: pos => !reachFrom || chebyshev(reachFrom, pos) <= BALANCE.throwRange,
        });
    }

    /** Fires after every world phase — bossScript runners hook in here (doc 03 §1). */
    onWorldPhaseEnd?: () => Promise<void> | void;

    /**
     * Fires once when the last enemy of an annihilation-victory floor falls,
     * BEFORE the clear is committed — boss outro cutscenes hook in here. The
     * engine is already stopped while the hook runs. Return 'continue' to
     * suppress the clear (endless modes descend past beaten arenas).
     */
    onAnnihilationVictory?: () => Promise<void | 'continue'> | void | 'continue';

    /** Solo or floor host: put one more Kecleon on a robbed shop's floor (the scene owns his sprite). */
    onKecleonPursuit?: () => Promise<void>;
    /** MP host: a reinforcement spawned locally — announce it to the party. */
    onReinforcementSpawned?: (enemy: DungeonEntity) => void;

    /**
     * The wind blew the team out (doc 30 §1.3) and we are the authority for
     * this floor — tell the party before we settle it locally. MP only; solo
     * runs leave it unset.
     */
    onFloorWindEject?: () => void;

    // Reinforcement spawning context
    /**
     * Turns elapsed on the CURRENT floor — drives the reinforcement cadence
     * AND the floor's turn limit (doc 30 §1.3). Ticked once per shared world
     * phase, which in a party is once per round for every client.
     */
    private turnsOnFloor = 0;
    private spawnerScene?: Scene;
    private spawnerTiles?: Tile[][];
    private spawnerLoader?: PokemonLoaderService;
    private spawnerPool?: PokemonConfig[];
    /** A sprung Monster House's wave, while its sprites load (`springMonsterHouseWave`). */
    private houseWaveLanding: Promise<void> | null = null;
    private spawnerOptions?: SpawnOptions;

    constructor(
        private readonly store: DungeonTurnStore,
        private readonly entityGrid: EntityGrid,
        private readonly dataManager: DungeonDataManager,
        private readonly playerAdapter: PlayerEntityAdapter,
        private readonly dungeonState: DungeonStateManager,
    ) {
        this.ppTracker = new PPTracker();
        this.tileHandler = new TileInteractionHandler(dungeonState, store);
        this.trapHandler = new TrapEffectHandler(store, this.statusEngine, this.ppTracker);
        this.itemHandler = new ItemUseHandler(store, this.ppTracker, this.statusEngine, dungeonState);
        this.statusEngine.onRemoved = (entity, type) => this.noteEnemyStatusEnded(entity, type);
        this.statusEngine.getWeather = () => this.getWeather();
        this.statusEngine.getFloorBodies = () => this.getFloorBodies();
        this.statusEngine.getFloorConditions = () => this.getFloorConditions();
        this.statusEngine.showIndicator = (entity, statuses) => {
            // Held, it draws the row as it is now, not as it is when it lands.
            const row = statuses.map(status => ({ ...status }));
            if (!this.areaHits.hold(() => entity.updateStatusIndicator?.(row))) {
                entity.updateStatusIndicator?.(statuses);
            }
        };
        // A throw announced as it starts is on the wire already: the turn's
        // commit must not mirror it a second time.
        this.itemHandler.announceThrow = cue => {
            if (this.onLocalThrow?.(cue)) this.itemOnWire = true;
        };
    }

    setSpawnerContext(
        scene: Scene,
        listTiles: Tile[][],
        pokemonLoader: PokemonLoaderService,
        enemyPool: PokemonConfig[],
        options?: SpawnOptions,
    ): void {
        this.spawnerScene = scene;
        this.spawnerTiles = listTiles;
        this.spawnerLoader = pokemonLoader;
        this.spawnerPool = enemyPool;
        this.spawnerOptions = options;
        // A new floor restarts the reinforcement clock (see turnsOnFloor),
        // and the party's weather chip with it: the old floor's sandstorm
        // owes the new floor's nothing.
        this.turnsOnFloor = 0;
        this.weatherChipCounter = 0;
        this.prewarmSpawnPool();
    }

    /**
     * Warm this floor's spawn-pool sprites in the background.
     *
     * A reinforcement calls `loadPokemon` from inside the world phase, and
     * the loader only caches species it has already seen — so the FIRST
     * appearance of a species fetched its sheets from the CDN while the turn
     * loop was awaiting it. That is the hitch that shows up exactly when
     * "Something is stirring..." prints. Pulling the pool in now, off the
     * turn loop, makes those later loads cache hits.
     *
     * Deliberately not awaited and deliberately failure-tolerant: this is an
     * optimisation, and a floor whose prewarm fails must still play (the
     * spawn path will just pay the fetch as it did before).
     *
     * Scoped to the shared combatant set, NOT the full manifest. This is by
     * far the largest sprite load a floor entry makes — the whole pool, not
     * the four that spawn — so the difference between 7 animations and 35
     * is the difference between warming a floor and downloading a dex.
     * The move-derived set a real spawn asks for later is a different cache
     * key, so it gets its own manager; that manager's atlases are the ones
     * warmed here plus whatever its moves name, and Phaser's loader skips
     * every file it already holds. The hitch this exists to prevent stays
     * prevented.
     *
     * A phone warms only the likeliest few (`likeliestSpawns`).
     */
    /**
     * The floor's spawn table as the scene handed it over
     * (`setSpawnerContext`): what a wild body's guise is picked
     * from (#6486, part 19), on a follower's roster repair too. Empty before
     * the floor has one.
     */
    spawnPool(): readonly PokemonConfig[] {
        return this.spawnerPool ?? [];
    }

    private prewarmSpawnPool(): void {
        const scene = this.spawnerScene;
        const loader = this.spawnerLoader;
        const pool = this.spawnerPool;
        if (!scene || !loader || !pool?.length) return;
        // The stand-in first: it is what a spawn wears when the CDN is slow,
        // which is the worst time to start asking for it.
        void loader
            .loadPokemon(scene, DecoyEntity.SPRITE_ID, DecoyEntity.SPECIES, { animations: DECOY_ANIMATIONS })
            .catch(() => undefined);
        const ahead = isPhoneDevice() ? likeliestSpawns(pool, BALANCE.phoneSpawnPrewarm) : pool;
        const warm = async ({ id, name }: PokemonConfig): Promise<void> => {
            const manager = await loader.loadPokemon(scene, id, name, { animations: DUNGEON_ACTOR_ANIMATIONS });
            // Its females' sheets too, where they are drawn apart: half of its
            // reinforcements wear those, and ask against a deadline.
            const manifest = manager?.getManifest();
            if (!manifest || !drawsFemaleArt(manifest) || !speciesGenders(name).includes('F')) return;
            await loader.loadPokemon(scene, id, name, { female: true, animations: DUNGEON_ACTOR_ANIMATIONS });
        };
        for (const species of ahead) void warm(species).catch(() => undefined);
    }

    setEnemies(enemies: DungeonEntity[]): void {
        this.enemies = enemies;
        // Ids restart at `enemy-0` on a new floor: nothing ended there yet.
        this.endedEnemyStatuses.clear();
        this.regularOnlyMarks.clear();
        // Enemy ids restart at `enemy-0` on every floor, so a tween chain
        // left over from the last one would make the new enemy-0 queue its
        // first step behind a destroyed sprite's animation.
        this.replicatedMoveAnims.clear();
        this.replicatedMoveSnaps.clear();

        // Init PP tracking for all enemies
        for (const enemy of enemies) {
            this.ppTracker.initEntity(enemy.id, enemy.moves);
        }
        // Neutralizing Gas: the new roster's holders, before the scene
        // reads the floor's weather abilities. The line waits for `run`.
        this.settleNeutralizingGas();
    }

    /**
     * Remaining PP in move order for a tracked entity (quicksave, doc 09 §1).
     * Before `run` sets the PP up, what it was handed to restore: a floor is
     * saved as the team arrives, and read as untracked the row said every
     * move was full (player report 2026-12-29).
     */
    getPpSnapshot(entityId: string): number[] | undefined {
        const queued = this.pendingPpRestore.get(entityId);
        return this.ppTracker.snapshotPp(entityId) ?? (queued && [...queued]);
    }

    /** Queue a saved PP snapshot to apply once PP tracking initializes. */
    setPpRestore(entityId: string, pp: number[]): void {
        this.pendingPpRestore.set(entityId, pp);
    }

    private readonly pendingPpRestore = new Map<string, number[]>();

    /**
     * A resumed run's member gets back the berry guards it was parked with
     * (doc 07 §6), at the turns they had left. Quiet: the line was printed
     * when the berry was eaten.
     */
    restoreBerryGuards(body: DungeonEntity, saved: BerryGuardTurns | undefined): void {
        for (const [guard, turns] of Object.entries(readBerryGuards(saved) ?? {}) as [BerryGuard, number][]) {
            this.statusEngine.layBerryGuard(body, guard, undefined, turns);
        }
    }

    /**
     * True when any of a tracked entity's moves is below its max PP — what
     * Kirlia's paid heal reads to decide whether there is anything to sell
     * (doc 30 §1.3.2). An entity with no tracked moves is missing none.
     */
    isMissingPp(entityId: string): boolean {
        return (this.ppTracker.getMoveSlotsForEntity(entityId) ?? []).some(s => s.currentPp < s.maxPp);
    }

    /**
     * Every move of a tracked entity back to its max PP (Kirlia's paid heal).
     * The HUD hears it through the `syncEntities` that follows every stall
     * visit (`visitBazaarStall`).
     */
    restoreAllPp(entityId: string): void {
        this.ppTracker.restoreAllPP(entityId);
    }

    async run(): Promise<void> {
        if (this.halted) return;
        this.running = true;
        try {
            await this.runTurns();
        } finally {
            this.halt();
        }
    }

    private async runTurns(): Promise<void> {
        // Confusion has to reach the leader's input layer: its step and swing
        // animate off the keypress, so the roll happens there, not here.
        this.playerAdapter.setConfusionRedirect(this.playerConfusionRedirect);
        // A buffered pick whose item or target is gone by its prompt is
        // dropped with a line, not spent on nothing (co-op ticket 2026-10-06).
        this.playerAdapter.setBufferedActionCheck?.(action =>
            bufferedActionDropLine(action, {
                looseCount: itemKey =>
                    this.store
                        .inventory()
                        .filter(item => item.itemKey === itemKey && !item.sticky)
                        .reduce((sum, item) => sum + item.count, 0),
                memberStanding: id =>
                    id === this.playerAdapter.id
                        ? this.playerAdapter.stats.hp > 0
                        : this.entityGrid.getAllAllies().some(ally => ally.id === id && ally.stats.hp > 0),
                leaderIsMega: () => !!this.playerAdapter.megaForme,
                heldBy: id => {
                    const holder = this.partyMember(id);
                    return holder
                        ? { heldItem: holder.heldItem ?? null, sticky: !!holder.heldItemSticky, name: entityName(holder) }
                        : null;
                },
                hasRoomFor: itemKey => this.store.hasRoomFor(itemKey),
                bagSlots: () => ({ used: this.store.inventorySlots(), max: this.store.bagCap() }),
            }),
        );

        // A Seal Trap holds for the floor it was sprung on (EoS) — the stairs
        // are the cure, and this is the one place every floor passes through.
        // A Grudge is floor-scoped for the same reason and cleared with it;
        // enemies need no line here because a new floor spawns new ones.
        this.clearFloorScopedPartyState();

        // The bag's exclusive items on the team as the floor begins (doc 88
        // §3), before anything reads a stat or a PP maximum this floor.
        this.syncExclusiveGrants();

        // Init PP tracking for player + allies (Multitalent IQ raises max PP,
        // and so does each move's rank, doc 87 §3.3, and a bag item, doc 88
        // §8 EX-6e)
        this.ppTracker.initEntity(
            this.playerAdapter.id,
            this.playerAdapter.moves,
            iqMultitalentBonus(this.playerAdapter),
            moveRankPpBonuses(this.playerAdapter),
            itemPpBonus(this.playerAdapter),
        );
        for (const ally of this.entityGrid.getAllAllies()) {
            this.ppTracker.initEntity(
                ally.id,
                ally.moves,
                iqMultitalentBonus(ally),
                moveRankPpBonuses(ally),
                itemPpBonus(ally),
            );
        }
        // Resumed runs restore saved PP over the fresh init (doc 05 §4)
        for (const [entityId, pp] of this.pendingPpRestore) {
            this.ppTracker.applyPpSnapshot(entityId, pp);
        }
        this.pendingPpRestore.clear();

        // Neutralizing Gas before anything an ability does as the floor
        // begins (Pickup, Screen Cleaner, the terrain setters and the rest),
        // so a suppressed body's does nothing. A leader switch is the same
        // floor, whose line was already said.
        this.announceNeutralizingGas(!this.continuesFloor);

        // What a floor does once, as the party walks in, waits for a real
        // arrival: a leader switch (`continueFloor`) is the same floor, and
        // each of these ran again on every one (a free PP, a free find, the
        // IQ lines; 2026-12-04 audit).
        if (!this.continuesFloor) {
            // Deep Breather IQ (doc 16): +1 PP to a random not-full move on
            // floor entry — after the snapshots, so it tops up carried PP
            for (const msg of applyDeepBreatherOnEntry(this.ppTracker, [
                this.playerAdapter,
                ...this.entityGrid.getAllAllies(),
            ])) {
                this.addMessage(msg);
            }

            this.applyFloorEntryItems();
            this.applyFloorEntryPickup();
            if (this.seededModifierId === 'trawl') {
                await this.applyTrawl();
                // The floor was torn down while the prompt stood open.
                if (!this.running) return;
            }
            // Hallucination (doc 95 §3): the layout is known on arrival, as
            // a Luminous Orb leaves it. No line of its own: the omen's own,
            // as the run begins, says it.
            if (this.seededModifierId === 'hallucination') revealFloorMap(this.store);
            this.applyScreenCleaner(this.everyoneOnFloor());
            this.applyFloorEntryTerrain();
            this.applyFloorEntryAbilities(this.everyoneOnFloor());
            this.applyHospitality();
            this.noteArrivals(this.everyoneOnFloor());
        }

        // Survivalist IQ (doc 16): the leader's belly ceiling — a raise
        // never feeds the belly; runs AFTER a resume so saved belly survives.
        // Well rested (doc 58 §4.2) and a café meal (doc 75 §4.3) add their
        // bonuses on top (sleep is not food, so they stack), and only a fresh
        // run's first floor fills the belly up to that ceiling. Apples eaten
        // with the belly full raised it for the run (`maxBellyRaise`), up to
        // `BALANCE.maxBellyCeiling` (`floorMaxBelly`).
        const bellyBonus = this.restedBellyBonus + (this.cafeMeal?.bellyBonus ?? 0);
        this.store.setMaxBelly(
            floorMaxBelly(
                Math.round(100 * iqBellyCapMultiplier(this.playerAdapter)) + bellyBonus,
                this.maxBellyRaise,
            ),
        );
        if (this.fillBellyOnEntry) {
            this.fillBellyOnEntry = false;
            if (bellyBonus > 0) this.store.restoreBelly(this.store.maxBelly());
        }
        if (this.fullBellyOnEntry) {
            this.fullBellyOnEntry = false;
            this.store.restoreBelly(this.store.maxBelly());
        }

        // Mark initial explored tiles around player
        this.markTilesAroundPlayer();

        // Floor-entry IQ skills (Map Surveyor / Stair Sensor / Acute Sniffer).
        if (this.continuesFloor) this.syncMinimapPois();
        else this.applyFloorEntryIqSkills();

        // The ground menu's Sell entry follows the tile the leader is on, and
        // a switch puts the input on another tile without a step: it kept
        // the OLD leader's answer until the new one moved.
        const at = this.playerAdapter.position;
        this.store.setOnShopCarpet?.(this.dungeonState.isShopTileAt?.(at.x, at.y) === true);

        this.store.syncEntities(this.snapshotEntities());

        const floorReady = this.onFloorReady;
        if (floorReady) await this.tracked('floor-ready', () => floorReady());

        while (this.running && this.store.dungeonActive()) {
            // The bag hook (doc 88 §3): whatever the last round did to the
            // bag or the team is on the bodies before the leader acts.
            this.syncExclusiveGrants();
            // A Monster House that sprang on the last turn: its wave lands
            // before anyone acts again (`waitForHouseWave`, bounded).
            if (this.houseWaveLanding) {
                await this.waitForHouseWave();
                if (!this.running) break;
            }
            // Solo runs speed prompts before the action. MP already reports
            // player allowance through intents; enemy speed steps belong to
            // the completed world round, never to a new input prompt.
            this.atStage('speed-sub-rounds');
            if (this.holdLeaderSlot) this.holdLeaderSlot = false;
            else if (!this.mpRoundMode?.()) await this.advanceSpeedTurn();
            if (!this.running) break;

            this.watchLeaderCrossing();

            // Player phase (normal round)
            this.beginPlayerPhase();
            this.atStage('player-phase');
            let roundFrame = this.playerAdapter.frameNumber?.() ?? null;

            let playerAction: EntityAction;
            const wasCharging = heldAim(this.playerAdapter) !== null;
            /** The partner's half of a place-swap, walked with the round's batch. */
            let swapWalk: Promise<void> | undefined;
            /** Nimble Stepper, in a party: a step taken now is the extra one. */
            let extraStep = false;
            if (this.pendingExternalTicks.length > 0) {
                playerAction = { type: 'wait', synthetic: true };
            } else if (this.playerAdapter.stats.hp <= 0 || this.mpFloorDone?.()) {
                // MP spectator-down / stairs-wait (doc 10 §5): idle and watch
                // the world — the round auto-wait (scene presence tick) keeps
                // the party unblocked; a revive or the floor advance restores
                // real prompts
                playerAction = { type: 'wait' };
                await this.delayMs(STATUS_SKIP_DELAY_MS);
            } else if (this.roundGap !== null || (this.externalTurnGate && !this.externalTurnGate())) {
                // MP round lockstep: allowance spent, or a replay holds input
                // — sleep until the gate opens or a world round arrives. Out
                // of round step (`suspendRounds`), until the floor resyncs.
                this.endRoundWatch();
                await this.waitForTurnGate();
                continue;
            } else if (!this.canTakeTurn(this.playerAdapter)) {
                // Sleep, freeze, cringe … (`STATUS_ACTIONS` rows with a
                // `turn`). A hold is not one: an immobilized leader gets the
                // prompt, and only a step is refused (`walkBlocker`).
                playerAction = { type: 'wait', ...(wasCharging ? { chargeLost: true as const } : {}) };
                this.store.syncEntities(this.snapshotEntities());
                await this.delayMs(STATUS_SKIP_DELAY_MS);
            } else if (!this.actsThisTurn(this.playerAdapter)) {
                // Half speed (Slow Trap, String Shot): the leader sits this
                // turn out, the same rule slowed enemies and allies get in
                // the phases below. Until 2026-09-22 only THEY read
                // `travelSpeed < 1` — the leader's loop had no branch for it,
                // so the one trap whose whole effect is "you act half as
                // often" did nothing at all to the player who sprang it.
                //
                // The turn is spent HERE rather than at a prompt whose input
                // gets thrown away: being slowed costs you the turn, not the
                // keypress, and that is how sleep and paralysis above already
                // spend it. The wait still commits (and still mirrors as an
                // MP round action) so the world moves twice per step you take.
                // The slow itself is timed (`travel-speed.ts`): it ends on
                // the leader's own clock and says so, so this line stops.
                playerAction = { type: 'wait' };
                this.addMessage('dungeon.log.combat.too-slow', {
                    name: who(this.playerAdapter),
                });
                this.store.syncEntities(this.snapshotEntities());
                await this.delayMs(STATUS_SKIP_DELAY_MS);
            } else if (this.playerAdapter.stats.charging) {
                // Mid two-turn move: the stored release consumes this turn
                playerAction = this.chargedRelease(this.playerAdapter)!;
                // No prompt opened, and the prompt is what starts a swing: the
                // move went off with the leader standing still (2026-12-30).
                this.playerAdapter.beginChainedAttack(playerAction.moveName!);
            } else {
                // Confusion is rolled inside the prompt (playerConfusionRedirect),
                // before the sprite commits to a step or a swing.
                this.atStage('player-prompt');
                this.endRoundWatch();
                const partyStep = () =>
                    !!this.mpRoundMode?.() && !this.extraStepTaken && this.mayTakeExtraStep(this.playerAdapter);
                if (this.playerSpeedSlot === 'step' || partyStep()) this.sayExtraStep();
                playerAction = await this.playerAdapter.waitForAction(this);
                // Asked again: the board can change while the prompt is open.
                extraStep = playerAction.type === 'move' && partyStep();
                if (this.running && !playerAction.synthetic) this.onPlayerInput?.({ kind: 'action', action: playerAction });
                // The round is timed from the action, not from however long
                // the prompt stood open.
                roundFrame = this.playerAdapter.frameNumber?.() ?? null;
            }
            this.atStage(`player-action:${playerAction.type}`);
            this.watchRound();

            if (!this.running) break;

            if (playerAction.synthetic && this.mpRoundMode?.()) {
                this.activeExternalTick = this.pendingExternalTicks.shift();
                // Input cancellation is also synthetic; it is not a round.
                if (!this.activeExternalTick) continue;
                await this.processSpeedSubRounds();
                if (!this.running) break;
            }

            /** A host-combat strike went out at decision time (`executeHostStrike`). */
            let strikeOnWire = false;
            /**
             * A host-combat cast was turned away before it went out (a seal, a
             * lock, no PP): the turn mirrors as the regular attack, so no other
             * screen sets the move's weather either.
             */
            let hostCastRefused = false;
            this.itemOnWire = false;
            // The bag stack this item action was picked from pays for it
            // (`DungeonTurnStore.chooseStack`); cleared after each item arm,
            // so a refused action leaves nothing for a later spend. Only a
            // bag pick carries an index; nothing else touches the hook.
            const pickedStack = playerAction.bagIndex !== undefined && !!playerAction.itemKey;
            if (pickedStack) this.store.chooseStack(playerAction.itemKey ?? '', playerAction.bagIndex);

            // An attack or a throw that would only reach the calm shopkeeper
            // does nothing to him, so it is refused as a Place is: said once,
            // nothing spent, and the leader is prompted again in the same slot.
            if (this.aimedAtShopkeeper(playerAction)) {
                this.addMessage('dungeon.log.shop.untouchable');
                // A two-turn move's charge is already gone, and a confused
                // swing is confusion's: those keep the turn they cost.
                if (!playerAction.chargedRelease && !playerAction.confused) {
                    if (pickedStack) this.store.clearChosenStack();
                    this.holdLeaderSlot = true;
                    if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                    continue;
                }
            }

            // A throw a restricted account may not make is refused the same way.
            if (this.throwGivesToTeammate(playerAction)) {
                this.addMessage('dungeon.log.mp.restricted-throw', {
                    item: getItemDef(playerAction.itemKey ?? '')?.name ?? '',
                });
                if (pickedStack) this.store.clearChosenStack();
                this.holdLeaderSlot = true;
                if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                continue;
            }

            // Handle useItem action
            if (playerAction.type === 'useItem' && playerAction.itemKey) {
                // The bag's one target picker answers WHO, in two flavours the
                // engine has to keep apart: a local party member rides
                // `targetId` into the effect executor, a fallen teammate
                // rides `targetPeerId` out to their own client.
                if (playerAction.targetPeerId) {
                    // Aimed at a fallen teammate (doc 10 §5): the seed acts
                    // on somebody else's client, so it never goes through
                    // `useItem`'s effect executor — but it costs the turn
                    // like every other use, which is what this branch being
                    // INSIDE the useItem arm buys.
                    this.itemHandler.useReviveOnTeammate(
                        playerAction.itemKey,
                        playerAction.targetPeerId,
                        this,
                        this.playerAdapter,
                    );
                } else {
                    // targetId: the party member the picker chose, or
                    // undefined for the items that have no per-Pokémon target.
                    // targetMove: the slot an Elixir was aimed at, picked in
                    // the menu before this action was ever submitted.
                    await this.itemHandler.useItem(
                        playerAction.itemKey,
                        this.playerAdapter,
                        this,
                        playerAction.targetId,
                        playerAction.targetMove,
                    );
                }
                if (pickedStack) this.store.clearChosenStack();
                this.store.syncEntities(this.snapshotEntities());
                // Check if escape orb was used
                if (this.store.endReason() === 'escape') {
                    // Held wares stay behind: he takes them back, and leaving
                    // by orb is no theft (owner 2026-12-29, as in the
                    // originals, which clear the shop's goods from the bag).
                    // What was already used or thrown away cannot go back,
                    // and is still stolen.
                    this.reclaimHeldWares();
                    commitShopTheft(this.store, (key, params) => this.addMessage(key, params));
                    this.onRunEscaped?.();
                    this.stop();
                    break;
                }
                // Item use consumes the player's turn, continue to ally/enemy/world phases
            } else if (playerAction.type === 'throwItem' && playerAction.itemKey) {
                // An explicitly aimed throw turns the thrower first (the
                // ground menu throws along current facing; probes/future UI
                // may aim)
                if (playerAction.direction) {
                    this.playerAdapter.direction = playerAction.direction;
                }
                // Confusion is rolled inside `throwItem` (`confusedThrowDirection`),
                // before the flight is worked out, so a co-op host is sent
                // the direction the item really flew.
                await this.itemHandler.throwItem(playerAction.itemKey, this.playerAdapter, this);
                if (pickedStack) this.store.clearChosenStack();
                this.store.syncEntities(this.snapshotEntities());
                // Throw consumes the turn
            } else if (
                playerAction.type === 'giveItem' &&
                playerAction.itemKey &&
                playerAction.targetId
            ) {
                this.giveHeldItem(playerAction.itemKey, playerAction.targetId);
                if (pickedStack) this.store.clearChosenStack();
                this.store.syncEntities(this.snapshotEntities());
                // Equipping consumes the turn
            } else if (playerAction.type === 'placeItem' && playerAction.itemKey) {
                // Put down on the leader's own tile (Discord 2026-12-17). A
                // refusal (the stairs, an item already there, the pile gone
                // since the pick) says why and costs nothing: the leader is
                // prompted again in the same slot, as a quick move's extra
                // action is, and nothing was committed, so nothing mirrors.
                if (!this.placeBagItem(playerAction.itemKey)) {
                    if (pickedStack) this.store.clearChosenStack();
                    this.holdLeaderSlot = true;
                    if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                    continue;
                }
                this.store.syncEntities(this.snapshotEntities());
                // Placing consumes the turn, like a throw
            } else if (playerAction.type === 'takeItem' && playerAction.targetId) {
                this.takeHeldItem(playerAction.targetId);
                this.store.syncEntities(this.snapshotEntities());
                // Taking back consumes the turn, like equipping
            } else if (playerAction.type === 'sellItem' && playerAction.itemKey) {
                // Laying a ware on the carpet is the sale offer (doc 30 §1.3);
                // like using an item, it costs the turn whether or not the
                // price is accepted.
                await this.sellItemToShop(playerAction.itemKey);
                if (pickedStack) this.store.clearChosenStack();
                this.store.syncEntities(this.snapshotEntities());
            } else if (playerAction.type === 'megaEvolve') {
                // In-battle mega evolution (2026-07-16): the scene owns the
                // transform (stats/type/ability/sprite); it costs the turn
                // (enemies act after), like using an item.
                await this.onMegaEvolve?.();
                this.store.syncEntities(this.snapshotEntities());
            } else if (playerAction.type === 'fish') {
                // Refused with no water beside the leader, or by the scene
                // (the floor's catches are spent): free, as a refused place
                // is. The leader is prompted again and nothing mirrors.
                if (!(await this.castLine())) {
                    this.holdLeaderSlot = true;
                    if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                    continue;
                }
                this.store.syncEntities(this.snapshotEntities());
                // A cast consumes the turn, whatever it caught
            } else if (playerAction.type === 'comeAshore') {
                // Unstuck's last step. Asked again here, on the board as it
                // stands now: with a way after all it is refused for free.
                const at = this.ashoreTile();
                if (!at) {
                    this.addMessage('dungeon.log.unstuck.ashore-off');
                    this.holdLeaderSlot = true;
                    if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                    continue;
                }
                playerAction = { ...playerAction, targetPosition: at };
                // In a party the floor host orders it: the tile goes out with
                // the action, and every screen moves us on the one event.
                if (!this.mpRoundMode?.()) this.bringAshore(at);
                // Being set down consumes the turn
            } else if (playerAction.type === 'move' && playerAction.targetPosition) {
                // === Movement branch: simultaneous movement ===

                // 1. Update grid position immediately (before animation);
                //    stepping onto an ally trades places with them
                //
                //    The partner's walk is NOT awaited here. It runs for as
                //    long as the leader's own step, and waiting it out before
                //    anything else decided meant every mover on camera then
                //    walked a SECOND step's worth of time with the leader
                //    standing on his tile — a quarter-second hold whenever he
                //    turned back into his partner (2026-11-30). It joins the
                //    movement batch, as it already does in a speed sub-round.
                const oldPos = { ...this.playerAdapter.position };
                swapWalk = this.commitPlayerMove(oldPos, playerAction.targetPosition);
                this.applyTerrainHazard(this.playerAdapter, playerAction.targetPosition);

                // 2. Mark explored tiles at target position (avoid stale getter)
                this.markTilesAroundPlayer(playerAction.targetPosition);

                // 3. Check tile interactions at target
                const tileResult = this.tileHandler.checkTile(
                    this.playerAdapter,
                    playerAction.targetPosition,
                    this,
                );
                this.recordShopCheckoutBoundary('tile-result', tileResult.type);
                if (tileResult.delivery) await this.offerDelivery(tileResult.delivery);

                if (tileResult.type === 'full-bag' && tileResult.itemKey) {
                    await this.handleFullBag(
                        tileResult.itemKey,
                        playerAction.targetPosition,
                        tileResult.itemCount ?? 1,
                        tileResult.missionId,
                    );
                }

                if (tileResult.type === 'shop-checkout') {
                    await this.resolveShopCheckout();
                }

                if (
                    tileResult.type === 'bazaar-stall' &&
                    tileResult.stallKind &&
                    (await this.visitBazaarStall(tileResult.stallKind))
                ) {
                    break;
                }

                // The stairs come after the item on them (and its full-bag
                // swap above): what lies on the staircase is taken, THEN the
                // floor's exit asks (#5511).
                if (tileResult.stairs && (await this.resolveStairsStep(tileResult.stairs))) {
                    this.store.syncEntities(this.snapshotEntities());
                    // The scene parked this player on stairs, but teammates
                    // still need this engine to replay shared world rounds.
                    // Only the eventual floor rebuild tears the engine down.
                    if (this.waitsOffTheBoard()) continue;
                    this.running = false;
                    break;
                }
                // The floor was torn down while its question was open (a
                // party's stairs vote resolved): this step belongs to a floor
                // that is gone, so it is never mirrored onto the next one.
                if (tileResult.stairs && this.halted) break;

                if (tileResult.type === 'trap' && tileResult.trapType) {
                    // The leader's trap resolves here, ahead of the movement
                    // batch, so the spring would play while the leader was
                    // still walking onto the tile. When a scene plays springs,
                    // let the step land first: the batch's later await on the
                    // same walk then finds it done (the adapter's walk promise
                    // is consumed once). The rest of the board waits a beat on
                    // a trap step, which is the original games' feel too.
                    if (this.onTrapSpring) {
                        await this.awaitAnimation(
                            this.playerAdapter.executeAction(playerAction, this),
                            'trap-walk',
                        );
                    }
                    const halt = await this.resolveTrap(
                        this.playerAdapter,
                        tileResult.trapType,
                        playerAction.targetPosition,
                        tileResult.hiddenTrap,
                    );
                    if (halt) {
                        this.store.syncEntities(this.snapshotEntities());
                        // A Pitfall with teammates on the floor opens the
                        // stairs vote, and this floor's rounds go on under it
                        // as they do for a leader waiting on the stairs.
                        if (this.waitsOffTheBoard()) continue;
                        this.running = false;
                        break;
                    }
                }
            } else if (playerAction.type === 'attack' && this.strikesViaHost?.() && this.onHostStrike) {
                const send = this.onHostStrike;
                // === Attack branch, host-combat floor (doc 55 §4.4) ===
                // The floor host resolves it; nothing about it is rolled here.
                playerAction = this.applyEncore(this.playerAdapter, playerAction);
                strikeOnWire = await this.tracked('player-host-strike', () =>
                    this.holdingAim(this.playerAdapter, () => this.executeHostStrike(playerAction, send)));
                hostCastRefused = !strikeOnWire;
            } else if (playerAction.type === 'attack') {
                // === Attack branch ===
                // Encore rewrites the swing before it is spent — the leader
                // picked a move, the lock decides which one actually goes.
                playerAction = this.applyEncore(this.playerAdapter, playerAction);
                this.attackMirror = { action: playerAction, sent: false };
                await this.holdingAim(this.playerAdapter, async () => {
                    const cast = await this.tracked('player-strike', () => this.executeLinkedChain(playerAction));
                    await this.tracked('player-extra-strike', () => this.executeExtraSwing(playerAction, cast));
                });
            } else if (playerAction.synthetic && this.carriedLeaderStep) {
                // The world round a carried step completed: the leader's walk
                // is the adapter's armed animation, and awaiting it here would
                // hold the round until he lands. It walks in this round's
                // movement batch instead.
            } else {
                // Wait/other actions
                await this.awaitAnimation(this.playerAdapter.executeAction(playerAction, this), 'player-action');
            }

            this.store.syncEntities(this.snapshotEntities());
            // An attack whose strike resolved is already on the wire (sent at
            // its hit frame); one refused before it could (a seal, no PP)
            // still spends the turn, so it mirrors here like any action: as
            // the regular attack, because the move never went off (a refused
            // Hail sets no weather on any screen).
            const mirroredAtHit = this.itemOnWire || strikeOnWire || this.attackMirror?.sent === true;
            const castRefused = hostCastRefused || this.attackMirror?.refused === true;
            this.attackMirror = null;
            const stepAges = !!this.mpRoundMode?.() && !playerAction.synthetic &&
                playerAction.type === 'move' && !!playerAction.targetPosition &&
                this.mpStepAges?.(playerAction.targetPosition) === true;
            // Read by the report right below (`actionSpeed`). A step out of
            // every foe's range is the turn's own: nothing would charge the
            // free steps after it, and the party would wait on the action owed.
            if (extraStep && this.bodiesNear(this.playerAdapter).some(
                body => body.stats.hp > 0 && areHostile(this.playerAdapter, body))) {
                this.extraStepTaken = true;
            }
            if (!playerAction.synthetic && !mirroredAtHit) {
                this.onPlayerActionCommitted?.(castRefused ? { ...playerAction, moveName: undefined } : playerAction);
            }

            if (!this.running) break;

            // MP round lockstep: a real player action only commits + mirrors;
            // ally/enemy/world phases run once per round via the synthetic
            // world tick (requestExternalTick on roundAdvanced)
            if (this.mpRoundMode?.() && !playerAction.synthetic) {
                if (playerAction.type === 'move') {
                    // The step's walk animation still has to finish, here or
                    // in the movement batch of the round it completed.
                    await this.landOrCarryLeaderStep(
                        Promise.all([this.playerAdapter.executeAction(playerAction, this), swapWalk]),
                    );
                }
                // Our own clock (doc 10 §3.2): a free step ages this body
                // here, and every other action in the round it is charged to.
                if (stepAges) {
                    this.store.setPhase('world');
                    this.playerAttackedThisTurn = false;
                    await this.processWorldPhase('personal');
                }
                // A carried step goes straight on to its round: the yield is
                // there so a round that took no frame cannot spin, and that
                // round's batch waits out the walk. A frame spent here is a
                // frame the partner starts behind the leader.
                if (!this.carriedLeaderStep && !this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                continue;
            }

            // Nimble Stepper's extra action is a step and nothing else: any
            // other action is the turn's own, and the normal round follows.
            if (this.playerSpeedSlot === 'step' && playerAction.type !== 'move') {
                this.playerSpeedSlot = null;
                this.partnerStepsOwed = true;
            }

            // Prankster / Triage: the leader's quick move did not use up its
            // action (`noteQuickMove`, solo only). Nobody else moves; the
            // loop prompts the leader again in the same slot, as the one
            // more speed level it stands for would have.
            if (this.quickEarned.delete(this.playerAdapter.id)) {
                if (playerAction.type === 'attack') this.attackedInSpeedSlot = true;
                if (!(await this.settleFaints())) break;
                this.holdLeaderSlot = true;
                if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                continue;
            }

            // A sub-round action (doubled speed, solo): the rest of that
            // sub-round runs, then the loop comes back for the next action.
            // The normal round's ally, enemy and world phases are the turn's
            // LAST action's; a sub-round never ticks the world.
            if (this.playerSpeedSlot !== null) {
                await this.finishSpeedSubRound(playerAction, swapWalk);
                if (!this.running) break;
                if (!this.roundSpannedFrame(roundFrame)) await this.yieldFrame();
                continue;
            }

            // Whatever the player phase left at 0 HP goes down before the
            // enemies move (`settleFaints`: recoil, Destiny Bond, a blast).
            // A last enemy felled off the combat path still ends the boss
            // floor, through the removal's annihilation check.
            if (!(await this.settleFaints())) break;
            if (this.partnerStepsOwed) {
                this.partnerStepsOwed = false;
                await this.runExtraSteps([]);
                if (!this.running) break;
            }

            // Enemy phase
            this.store.setPhase('enemy');
            this.atStage('enemy-phase');
            const enemies = this.getSortedEnemies();

            if (this.isPuppet()) {
                // MP non-host: enemies are replayed from host events — only
                // the player's own pending move animation runs here
                if (playerAction.type === 'move') {
                    await this.awaitAnimation(this.playerAdapter.executeAction(playerAction, this), 'puppet-player-move');
                }
                // No ally phase here, so no swap carries into the next round
                this.swappedAllies.clear();
            } else {
            // Filter out half-speed enemies on odd turns (they only act every other turn)
            const activeEnemies = enemies.filter(e => {
                // A shopkeeper minds his stall: passive entities take no turn
                // at all until something makes them hostile (doc 30 §1.3).
                if (e.isPassive) return false;
                return this.actsThisTurn(e);
            });

            // Decide all enemy actions with position claiming to prevent overlap
            const enemyActions = await this.tracked('enemy-decide', () => this.decideEnemyActions(activeEnemies));
            this.releaseOrEncore(enemyActions);

            // Batch 1: Execute movers/waiters — include player animation for simultaneous movement
            const movers: FoeDecision[] = enemyActions.filter(
                ea => ea.action.type === 'move' || ea.action.type === 'wait',
            );

            // Update enemy grid positions synchronously first
            for (const { enemy, action, oldPos } of movers) {
                if (action.type === 'move' && action.targetPosition) {
                    this.entityGrid.moveEntity(enemy, oldPos, action.targetPosition);
                    this.applyTerrainHazard(enemy, action.targetPosition);
                    this.queueTrapStep(enemy, action.targetPosition);
                    this.onEnemyActed?.(enemy, action);
                }
            }
            // The calm shopkeeper's one possible step, back toward his post
            // (owner 2026-10-05) — decided on the board the movers just left.
            const keeperStep = this.shopkeeperReturnStep();
            if (keeperStep?.action.targetPosition) {
                const { enemy, action, oldPos } = keeperStep;
                this.entityGrid.moveEntity(enemy, oldPos, action.targetPosition!);
                this.onEnemyActed?.(enemy, action);
                movers.push(keeperStep);
            }

            // Build parallel movement promises
            const movementPromises: Promise<void>[] = movers.map(({ enemy, action }) =>
                enemy.executeAction(action, this),
            );

            // If player is moving, include their animation in the parallel batch
            if (playerAction.type === 'move') {
                movementPromises.push(this.playerAdapter.executeAction(playerAction, this));
            }
            if (swapWalk) movementPromises.push(swapWalk);
            // Round mode: the step this world round completed, still walking.
            if (this.carriedLeaderStep) movementPromises.push(this.carriedLeaderStep.walk);

            // Ally decisions join the SAME batch (2026-07-23): they decide
            // AFTER the enemy grid commits (react to final positions — the
            // 2026-07-21 anti-body-block ordering) but their walk tweens run
            // WITH the player's step, so the party visibly moves together
            // (original PMD feel). Attacks queue and run after the batch.
            // Roster allies remain local-only in MP (doc 10 §1). The host
            // simulates shared mission escorts in this phase and relays their
            // movement/hits, so puppets stay out of their decision loop.
            const allyAttackThunks: (() => Promise<void>)[] = [];
            /** Stall, Mycelium Might: partners' swings put off to the round's end (`abilityActsLast`). */
            const lateAllyAttacks: (() => Promise<void>)[] = [];
            // Front to back (ally-order.ts): the ally nearest the leader
            // steps first, so the one behind it finds that tile vacated
            // instead of waiting on it and catching up a round late.
            for (const ally of alliesFrontToBack(
                this.entityGrid.getAllAllies(),
                this.playerAdapter.position,
            )) {
                if (!this.running) break;
                if (ally.isRemotePeer) continue; // mirrors don't take turns
                if (ally.stats.hp <= 0) continue;
                // Swapped with the leader this round: that walk was its turn
                if (this.swappedAllies.has(ally.id)) continue;
                // Slowed allies act every other turn (same rule enemies get)
                if (!this.actsThisTurn(ally)) continue;
                await this.tracked(`ally-turn:${ally.id}`, () => this.processEntity(ally, {
                    deferMoveAnim: anim => movementPromises.push(anim),
                    deferAttack: (run, last) => (last ? lateAllyAttacks : allyAttackThunks).push(run),
                }));
            }
            this.swappedAllies.clear();
            this.leaderWalkedSinceAllies = false;

            this.atStage('movement-batch');
            if (movementPromises.length > 0) {
                await this.awaitAnimation(Promise.all(movementPromises), 'movement-batch');
            }
            this.carriedLeaderStep = null;

            // Traps spring AFTER the walk batch: a trap can fell or remove
            // the stepper, and doing that mid-tween would run an action on a
            // destroyed entity.
            await this.tracked('trap-steps', () => this.drainTrapSteps());

            // Ally attacks land BEFORE enemy strikes (your team acts with
            // you) — an ally kill cancels that enemy's queued attack via the
            // alive-guard below.
            if (allyAttackThunks.length > 0) {
                this.store.setPhase('ally');
                this.atStage('ally-attacks');
                await this.runPartnerAttacks('ally-attack', allyAttackThunks);
                this.store.setPhase('enemy');
            }
            // A partner's blow can fell the LEADER (the Aftermath of the foe
            // it knocked out, a Destiny Bond), and so can a trap the walk
            // just sprang. With no enemy left to swing, nothing below would
            // ever ask.
            if (this.running && !(await this.settleFaints())) break;

            // Batch 2: Execute attackers sequentially (so damage/faint resolves in order)
            const attackers = enemyActions.filter(ea => ea.action.type === 'attack');
            const lateEnemies = attackers.filter(ea => abilityActsLast(ea.enemy, ea.action.moveName));
            let fought = true;
            for (const { enemy, action } of attackers) {
                if (!this.running) break;
                if (lateEnemies.some(late => late.enemy === enemy)) continue;
                if (enemy.stats.hp <= 0) continue; // felled by an ally just now
                if (!(await this.runEnemyAttack(enemy, action))) { fought = false; break; }
            }
            // Stall, Mycelium Might: what was put off lands last, then the
            // quick actions Prankster and Triage earned this round.
            if (fought && this.running) fought = await this.runLateSwings(lateAllyAttacks, lateEnemies);
            if (fought && this.running) await this.runQuickActions();

            }

            // Everyone who walked this round settles into idle with the
            // leader: the foes, and the partners (`settleIdle`).
            this.settleIdle(enemies);

            if (!this.running) break;

            this.store.syncEntities(this.snapshotEntities());

            if (!this.running) break;

            // World phase
            this.store.setPhase('world');
            this.atStage('world-phase');
            // Classic PMD: attacking pauses natural healing for that turn —
            // an attack in one of its speed sub-rounds included.
            this.playerAttackedThisTurn = playerAction.type === 'attack' || this.attackedInSpeedSlot;
            this.attackedInSpeedSlot = false;
            this.speedTurn = null;
            this.extraStepTaken = false;
            this.quickEarned.clear();
            this.quickSpent.clear();
            this.dancedThisTurn.clear();
            this.actedThisTurn.clear();
            await this.tracked('world-phase', () => this.processWorldPhase(this.activeExternalTick?.scope));
            this.reportEndedEnemyStatuses();
            this.onRoundCompleted?.();
            this.store.advanceTurn();
            if (this.activeExternalTick) {
                this.lastProcessedRound = this.activeExternalTick.round;
                this.activeExternalTick.resolve();
                this.activeExternalTick = undefined;
            }

            this.atStage('round-end');
            if (!this.roundSpannedFrame(roundFrame)) await this.tracked('frame', () => this.yieldFrame());
        }
    }

    /**
     * One enemy's attack, from its swing to the faint cascade it may cause:
     * the normal round's attackers and a speed sub-round's (#5790) both
     * come through here. False when the run ended (the leader went down
     * and no cascade took over, or the last foe fell).
     */
    private async runEnemyAttack(enemy: DungeonEntity, action: EntityAction): Promise<boolean> {
        this.atStage(`enemy-attack:${enemy.id}`);

        // Start attack animation, resolve combat at hitFrame
        const animDone = enemy.executeAction(action, this);
        let animationHandled = false;
        const hitDelay = enemy.getAttackHitDelayMs?.() ?? 0;
        if (hitDelay > 0) {
            await this.delayMs(hitDelay);
        }

        const moveName = action.moveName ?? enemy.moves[0] ?? 'Tackle';

        if (this.releaseRefused(enemy, action)) {
            // Shut since it charged: the swing is all there is, and the party
            // hears of it as the regular attack reaching nobody, as it does
            // of a leader's refused cast (`refuseMirroredCast`).
            this.onEnemyActed?.(enemy, { ...action, moveName: undefined }, []);
        } else if (action.chargedRelease) {
            // Two-turn release: PP was paid on the charge turn, so
            // no PP check/deduction — otherwise identical resolve
            await this.tracked('enemy-strikes', () => this.playCombatStrikes(enemy, action, animDone, results => {
                this.onEnemyActed?.(enemy, action, this.buildReplicatedHits(results), strikeEndOf(results));
            }));
            animationHandled = true;
        } else if (this.mustStruggle(enemy, action)) {
            const struggleResults = this.applyStruggleDamage(enemy, action);
            // Replicate AFTER resolution so the event carries the
            // authoritative outcome (doc 10 §2) — puppets apply
            // these numbers, they never re-roll locally
            this.onEnemyActed?.(enemy, action, this.buildReplicatedHits(struggleResults), strikeEndOf(struggleResults));
            this.onEnemyStruck?.(enemy, struggleResults);
            await this.tracked('defeat', () => this.handleDefeatedEntities(struggleResults, enemy));
        } else if (action.moveName === undefined) {
            // The regular attack (a wild Pokémon's draw, `EnemyAI.eosMoveDraw`):
            // typeless, free, and never a move, so it spends no PP and sets
            // no weather. It is announced with no move name, which a puppet
            // replays as the regular attack.
            await this.tracked('enemy-strikes', () => this.playCombatStrikes(enemy, action, animDone, results => {
                this.onEnemyActed?.(enemy, action, this.buildReplicatedHits(results), strikeEndOf(results));
            }));
            animationHandled = true;
        } else if (this.ppTracker.canUseMove(enemy.id, moveName)) {
            this.ppTracker.deductPP(enemy.id, moveName);
            await this.tracked('enemy-strikes', () => this.playCombatStrikes(enemy, action, animDone, results => {
                this.onEnemyActed?.(enemy, action, this.buildReplicatedHits(results), strikeEndOf(results));
            }));
            animationHandled = true;
            this.checkWeatherMove(moveName);
            this.noteQuickMove(enemy, moveName);
        } else {
            // No usable PP variant — still tell puppets the enemy swung
            this.onEnemyActed?.(enemy, action, []);
        }

        // Attackers are deliberately SEQUENTIAL, animation included:
        // you watch each strike land before the next begins. Batching
        // these tails to shave wall-clock made every attacker swing
        // at once, which reads as a single confused blur rather than
        // a round of combat. The pacing is the feature.
        if (!animationHandled) await this.awaitAnimation(animDone, 'enemy-attack');

        // Faint cascade (doc 03 §4): the leader, and whatever else this
        // strike left at 0 HP off its targets (the attacker's own recoil,
        // Rough Skin, a shared Destiny Bond).
        return this.settleFaints();
    }

    /**
     * Has a frame already been drawn since this round opened?
     *
     * Every round used to end on a frame yield, so the loop could never spin
     * without painting. A round the leader WALKED has painted fifteen frames
     * by then, and the extra one was a frame of standing still on every tile
     * of a held direction (grid-walk.ts, 2026-11-30). Only a round that
     * resolved inside a single frame still needs the yield — and so does any
     * engine with no frame counter to ask, which is every spec.
     */
    private roundSpannedFrame(openedOn: number | null): boolean {
        const now = this.playerAdapter.frameNumber?.() ?? null;
        return openedOn !== null && now !== null && now !== openedOn;
    }

    /**
     * Fish: true when the cast spent the turn. The engine checks the water
     * and says when there is none; the rest is the scene's (`onFish`). It
     * draws nothing, so the floor's stream never sees a cast.
     */
    private async castLine(): Promise<boolean> {
        if (!this.fishWaterBeside()) {
            this.addMessage('dungeon.log.fish.no-water');
            return false;
        }
        return (await this.onFish?.()) === 'spent';
    }

    /**
     * Place: the first loose stack of `itemKey` goes down on the leader's
     * tile (`place-item.ts`). False, with the refusal's line, when it cannot.
     *
     * Out of the bag BEFORE the drop is announced, as a throw's landing is:
     * in a party, `ITEM_DROPPED` (marked `fromBag`) is what replicates the
     * stack to the floor host's ledger, and a drop the host can never receive
     * is refunded by its listener (#6482), which needs the bag to have let go
     * of it already.
     *
     * On Kecleon's carpet a ware still on his ledger is put BACK instead
     * (`placeHeldWares`), as Sell does with one.
     *
     * A leader inside a wall puts it on the nearest floor tile that can be
     * walked to (`wallDropTile`), and the line says it fell, not "at your feet".
     */
    private placeBagItem(itemKey: string): boolean {
        const feet = this.playerAdapter.position;
        const at = (this.isWallAt(feet) && this.wallDropTile(feet)) || feet;
        const refusal = placeRefusal({
            itemKey,
            inventory: this.store.inventory(),
            clientBoxes: this.store.clientBoxes?.(),
            tile: this.dungeonState.getTileStateAt(at.x, at.y),
        });
        if (refusal) {
            this.addMessage(placeRefusalLogLine(refusal, itemKey));
            return false;
        }
        const ware = this.placeHeldWares(itemKey);
        if (ware !== 'not-held') return ware === 'returned';
        const picked = this.store.takeChosenStack(itemKey);
        const slot = this.store.removeInventorySlot(placeSlotIndex(this.store.inventory(), itemKey, picked));
        if (!slot) return false;
        this.dungeonState.setItemAt(at.x, at.y, slot.itemKey, slot.count);
        const item = getItemDef(slot.itemKey)?.name ?? slot.itemKey;
        this.addMessage(
            at !== feet
                ? logLine('dungeon.log.item.throw-landed', { item })
                : slot.count > 1
                ? logLine('dungeon.log.item.placed-many', { item, count: slot.count })
                : logLine('dungeon.log.item.placed', { item }),
        );
        EventBus.emit(AppEvents.ITEM_DROPPED, {
            x: at.x,
            y: at.y,
            itemKey: slot.itemKey,
            count: slot.count,
            fromBag: true,
        });
        return true;
    }

    /**
     * Equip a bag item as a party member's held item (doc 06 §3.5). Any
     * item they already held swaps back into the bag. Giving a single frees
     * its own slot for it, but one off a stack (Apple x5) frees nothing, so
     * a full bag refuses the swap before anything moves (Discord,
     * 2026-12-13: the held Farsight Specs used to vanish).
     */
    private giveHeldItem(itemKey: string, targetId: string): void {
        const target = this.partyMember(targetId);
        const def = getItemDef(itemKey);
        if (!target || !def) return;
        // The Egg is walked in the bag, never held (doc 91 §2.2, §8), and a
        // client's box is not the player's to hand over.
        if (this.staysInBag(itemKey)) {
            this.addMessage('dungeon.log.egg.kept', { item: def.name });
            return;
        }
        // An exclusive item works from the bag, never held (doc 88 §3).
        if (isExclusiveItem(itemKey)) {
            this.addMessage('dungeon.log.item.exclusive', { item: def.name });
            return;
        }
        // A sticky pile can't be handed over either (doc 30 §1.4) — only a
        // loose copy counts, and being stuck is worth saying out loud.
        if (!this.store.inventory().some(i => i.itemKey === itemKey && i.count > 0 && !i.sticky)) {
            if (this.store.inventory().some(i => i.itemKey === itemKey && i.sticky)) {
                this.addMessage('dungeon.log.item.stuck-in-bag', { item: def.name });
            }
            return;
        }
        // …and a STUCK held item can't be swapped out to make room for it
        // (doc 30 §1.4). Refused before the bag is touched, so a refused
        // give costs the player nothing but the message.
        if (target.heldItemSticky && target.heldItem) {
            const stuck = getItemDef(target.heldItem)?.name ?? target.heldItem;
            this.addMessage('dungeon.log.item.stuck-held', {
                item: stuck,
                name: who(target),
            });
            return;
        }

        const returned = target.heldItem ?? null;
        // …and what comes off has to fit back in the bag once the given
        // copy has left it. Refused before the bag is touched, like the two
        // above: a dropped held item is not a trade the player agreed to.
        if (returned && !this.store.hasRoomForSwap(itemKey, returned)) {
            this.addMessage('dungeon.log.item.give-bag-full', {
                item: def.name,
                held: getItemDef(returned)?.name ?? returned,
                name: who(target),
                used: this.store.inventorySlots(),
                max: this.store.bagCap(),
            });
            return;
        }
        this.store.removeFromInventory(itemKey, 1);
        if (returned) {
            this.applyHeldStatBonuses(target, returned, -1);
            this.store.addToInventory(returned, 1);
        }
        target.heldItem = itemKey;
        this.applyHeldStatBonuses(target, itemKey, 1);
        this.addMessage(
            returned
                ? logLine('dungeon.log.item.traded-held', {
                      name: who(target),
                      returned: getItemDef(returned)?.name ?? returned,
                      item: def.name,
                  })
                : logLine('dungeon.log.item.gave-held', {
                      name: who(target),
                      item: def.name,
                  }),
        );
        // A Mega Stone held does nothing by itself: say where Mega
        // Evolution is, or whose stone it is (Discord, 2026-12-04/06).
        const mega = megaHoldHint(target, itemKey);
        const megaLine = mega && megaHoldLogLine(mega, { name: who(target), isLeader: target.id === this.playerAdapter.id });
        if (megaLine) this.addMessage(megaLine);
        // The scene persists the change to the roster doc
        EventBus.emit(AppEvents.ITEM_GIVEN, {
            targetId,
            itemKey,
            returnedItemKey: returned,
        });
    }

    /** The Egg, a fusion tool or a client's box: no way out of the bag takes it. */
    private staysInBag(itemKey: string): boolean {
        return staysInBag(itemKey, this.store.inventory(), this.store.clientBoxes?.());
    }

    /** The leader ('player') or an ally, by the id a give or take names. */
    private partyMember(id: string): DungeonEntity | undefined {
        return id === this.playerAdapter.id
            ? this.playerAdapter
            : this.entityGrid.getAllAllies().find(a => a.id === id);
    }

    /**
     * Take a party member's held item back into the bag (ticket #3111), the
     * mirror of `giveHeldItem`. Refused through `heldTakeRefusal`, the rule
     * the menu and the queued-action check share, and refused BEFORE
     * anything moves: a refusal leaves the bag, the holder, its stats and
     * the save exactly as they were, and costs only the message.
     */
    private takeHeldItem(targetId: string): void {
        const target = this.partyMember(targetId);
        if (!target) return;
        const held = target.heldItem ?? null;
        const refusal = heldTakeRefusal({
            heldItem: held,
            sticky: target.heldItemSticky,
            bagHasRoom: !!held && this.store.hasRoomFor(held),
        });
        if (refusal || !held) {
            this.addMessage(
                heldTakeRefusalLogLine(refusal ?? 'nothing-held', {
                    name: who(target),
                    heldItem: held,
                    used: this.store.inventorySlots(),
                    max: this.store.bagCap(),
                }),
            );
            return;
        }

        this.applyHeldStatBonuses(target, held, -1);
        this.store.addToInventory(held, 1);
        target.heldItem = null;
        target.heldItemSticky = false;
        this.addMessage('dungeon.log.item.took-held', {
            item: getItemDef(held)?.name ?? held,
            name: who(target),
        });
        // The scene persists the empty slot to the roster doc
        EventBus.emit(AppEvents.ITEM_TAKEN, { targetId, itemKey: held });
    }

    /**
     * TurnEngineContext: Magician and Pickpocket (#6486, part 13) move
     * `loser`'s held item into `taker`'s empty hands. The one door for an
     * ability's theft, refused through `abilityTheftRefusal`: only on the
     * floor's authority (a solo game or the floor host), never a party
     * member's body, never into full hands or out of empty ones, and never
     * a stuck item. Sticky Hold says it held on; Unburden answers the loss.
     * A team member's hand is a roster slot, so the scene saves both ends
     * (`ITEM_TAKEN`, `ITEM_GIVEN`), as it saves a give or a take; a wild's
     * hand is no slot, and it drops what it holds where it faints
     * (`dropCarriedItem`). No draws.
     */
    takeItemByAbility(taker: DungeonEntity, loser: DungeonEntity, ability: string): boolean {
        const anchored = !!loser.heldItem && abilityAnchorsItem(loser);
        const refusal = abilityTheftRefusal({ taker, loser, puppet: this.isPuppet(), anchored });
        const itemKey = loser.heldItem;
        if (refusal === 'anchored') this.sayHeldOn(loser);
        if (refusal || !itemKey) return false;
        this.addMessage('dungeon.log.ability.took-item', {
            name: who(taker),
            ability,
            target: who(loser),
            item: getItemDef(itemKey)?.name ?? itemKey,
        });
        this.handOver(loser, taker, itemKey);
        return true;
    }

    /** Sticky Hold kept the item, whatever reached for it. */
    private sayHeldOn(holder: DungeonEntity): void {
        if (!holder.heldItem) return;
        this.addMessage('dungeon.log.ability.held-on', {
            name: who(holder),
            ability: abilityNamed(holder, 'itemAnchor'),
            item: getItemDef(holder.heldItem)?.name ?? holder.heldItem,
        });
    }

    /**
     * `loser`'s held item goes into `taker`'s empty hands. A team member's
     * hand is a roster slot, saved at both ends; whose goods a wild now
     * carries is remembered, for when it falls (`dropCarriedItem`).
     */
    private handOver(loser: DungeonEntity, taker: DungeonEntity, itemKey: string): void {
        const goods = !isEnemy(loser) || this.carriesGoods.has(loser);
        const ours = !isEnemy(loser);
        this.emptyHand(loser, itemKey);
        taker.heldItem = itemKey;
        taker.heldItemSticky = false;
        this.applyHeldStatBonuses(taker, itemKey, 1);
        if (isEnemy(taker)) {
            if (goods) this.carriesGoods.add(taker);
            if (ours) this.tookFromTeam.add(taker);
        } else {
            EventBus.emit(AppEvents.ITEM_GIVEN, { targetId: taker.id, itemKey, returnedItemKey: null });
        }
        this.answerItemLoss(loser);
    }

    /** `holder` lets go of `itemKey`: its bonus, its roster slot, and what a wild was carrying for whom. */
    private emptyHand(holder: DungeonEntity, itemKey: string): void {
        this.applyHeldStatBonuses(holder, itemKey, -1);
        holder.heldItem = null;
        holder.heldItemSticky = false;
        this.carriesGoods.delete(holder);
        this.tookFromTeam.delete(holder);
        if (!isEnemy(holder)) EventBus.emit(AppEvents.ITEM_TAKEN, { targetId: holder.id, itemKey });
    }

    /** Unburden: empty hands, quicker feet, on whichever side lost the item. */
    private answerItemLoss(loser: DungeonEntity): void {
        if (!applyUnburdenOnItemLoss(loser)) return;
        this.addMessage('dungeon.log.ability.unburden', {
            name: who(loser),
            ability: abilityNamed(loser, 'unburdenSpeed'),
        });
    }

    /**
     * TurnEngineContext: a move that reaches for its target's item
     * (`move-rules/held-item.ts`; doc 83 §3.19). The item is in exactly one
     * place before and after: a hand, a mouth, a floor tile or, for a
     * teammate player, the one ordered drop the floor host hands it
     * (`takeHostedItems`). Whatever refuses leaves it where it was. No draws,
     * but the one that picks a food out of the leader's bag.
     */
    moveHeldItem(effect: MoveHeldItemEffect, user: DungeonEntity, target: DungeonEntity): boolean {
        switch (effect) {
            case 'steal':
                return this.stealByMove(user, target);
            case 'knock':
                return this.knockOffItem(user, target);
            case 'eat':
                return this.eatFromTarget(user, target);
        }
    }

    /** Thief and Covet (EoS's `DoMoveTakeaway`): Sticky Hold and Shield Dust keep the item. */
    private stealByMove(taker: DungeonEntity, loser: DungeonEntity): boolean {
        const anchored = !!loser.heldItem && abilityAnchorsItem(loser);
        const refusal = abilityTheftRefusal({ taker, loser, puppet: this.isPuppet(), anchored, peerTakes: true });
        if (refusal === 'anchored') this.sayHeldOn(loser);
        const itemKey = loser.heldItem;
        if (refusal || !itemKey) return false;
        if (abilityBlocksSecondaries(loser)) {
            this.addMessage('dungeon.log.ability.shield-dust', {
                name: who(loser),
                ability: abilityNamed(loser, 'secondaryImmunity'),
            });
            return false;
        }
        // A teammate player's hands are its own game's, so the item lands at
        // its feet and it catches it: laid first, so a floor with no room
        // for it leaves it with the wild.
        if (taker.isRemotePeer && !this.layForPeer(loser, itemKey, taker.position, (taker as RemotePeerEntity).peerId)) {
            return false;
        }
        this.addMessage('dungeon.log.combat.stole-item', {
            name: who(taker),
            target: who(loser),
            item: getItemDef(itemKey)?.name ?? itemKey,
        });
        if (!taker.isRemotePeer) {
            this.handOver(loser, taker, itemKey);
            return true;
        }
        this.emptyHand(loser, itemKey);
        this.answerItemLoss(loser);
        return true;
    }

    /**
     * Lay what a wild held on the host's board for a teammate player's
     * strike, to be ordered behind that strike (`HostStrikeOutcome.drops`).
     * False, with nothing moved, when no tile is free, or for goods a trade
     * refuses, which cannot change hands on the floor either, as none of ours
     * can while our account is restricted.
     */
    private layForPeer(loser: DungeonEntity, itemKey: string, from: GridPosition, catcher?: string): boolean {
        const goods = this.carriesGoods.has(loser);
        if (goods && (!isTradeable(itemKey) || this.itemHandler.goodsClosed?.())) return false;
        const at = this.layHostedItem(itemKey, from);
        if (!at) return false;
        this.hostedItems.drops.push({
            at,
            itemKey,
            count: 1,
            ...(catcher !== undefined ? { catcher } : {}),
            ...(goods ? { goods: true as const } : {}),
        });
        return true;
    }

    /**
     * Knock Off (EoS): the item flies on past its holder and lands there, or
     * on the nearest free tile (one the leader can walk to, when the holder
     * is inside a wall). A teammate player's item is let go on its
     * own game, when the hit reaches it (`CombatResolver.applyReplicatedHit`).
     */
    private knockOffItem(user: DungeonEntity, holder: DungeonEntity): boolean {
        const itemKey = holder.heldItem;
        const refusal = knockOffRefusal({
            user,
            holder,
            puppet: this.isPuppet(),
            ownLeader: holder.id === this.playerAdapter.id,
            anchored: !!itemKey && abilityAnchorsItem(holder),
        });
        if (refusal === 'theirs') return true;
        if (refusal === 'anchored') this.sayHeldOn(holder);
        if (refusal || !itemKey) return false;
        const past = {
            x: holder.position.x + Math.sign(holder.position.x - user.position.x),
            y: holder.position.y + Math.sign(holder.position.y - user.position.y),
        };
        const from = this.isWalkable(past) ? past : holder.position;
        // Knocked out of somebody in a wall, it comes down where it can be reached.
        const at = this.isWallAt(holder.position) ? this.wallDropTile(from) : this.freeFloorItemTile(from);
        if (!at) return false;
        const ours = !isEnemy(holder);
        const made = !ours && !this.carriesGoods.has(holder);
        if (user.isRemotePeer && !this.layForPeer(holder, itemKey, at)) return false;
        this.emptyHand(holder, itemKey);
        this.addMessage('dungeon.log.combat.knocked-item', {
            name: who(holder),
            item: getItemDef(itemKey)?.name ?? itemKey,
        });
        if (!user.isRemotePeer) {
            this.scatterItem(itemKey, at, ours, 1, made);
            if (ours) this.knockedLoose.push({ at, itemKey });
        }
        this.answerItemLoss(holder);
        return true;
    }

    /**
     * Bug Bite and Pluck (EoS's `TryEatItem`): the food in the target's
     * hand, or, for the leader, one out of the bag it carries. Sticky Hold
     * guards both, and a muzzled user takes nothing.
     */
    private eatFromTarget(eater: DungeonEntity, target: DungeonEntity): boolean {
        if (this.isPuppet() || target.isRemotePeer || target.isDecoy || eater.isDecoy) return false;
        if (isEnemy(eater) === isEnemy(target) || eater.stats.hp <= 0) return false;
        if (isMuzzled(eater) || magicRoomActive(this.getFloorConditions())) return false;
        const held = target.heldItem;
        const heldFood = !!held && !target.heldItemSticky && isHelpfulFood(getItemDef(held)) ? held : null;
        const fromBag = !heldFood && target.id === this.playerAdapter.id;
        if (!heldFood && !fromBag) return false;
        if (abilityAnchorsItem(target)) {
            if (heldFood) this.sayHeldOn(target);
            return false;
        }
        // A teammate player eats on its own game, through the thrown-berry
        // event, which carries only what works on whoever it hits.
        const forPeer = eater.isRemotePeer === true;
        if (forPeer && heldFood) {
            const def = getItemDef(heldFood);
            if (!def?.throwable?.applyEffectOnHit || !isSupportiveEffect(def.effect.kind)) return false;
        }
        const itemKey = heldFood ?? this.store.dropRandomItem(key => isHelpfulFood(getItemDef(key)));
        const def = itemKey ? getItemDef(itemKey) : undefined;
        if (!itemKey || !def) return false;
        if (heldFood) this.emptyHand(target, itemKey);
        this.addMessage('dungeon.log.combat.ate-item', { name: who(eater), target: who(target), item: def.name });
        if (forPeer) this.hostedItems.fed.push(itemKey);
        else this.itemHandler.eatTaken(def, eater, this);
        if (heldFood) this.answerItemLoss(target);
        return true;
    }

    /**
     * FLOOR HOST: what a teammate player's strike took or knocked loose
     * since the last ask, for the outcome that orders it (`HostStrikeOutcome`).
     */
    takeHostedItems(): { drops: HostStrikeDrop[]; fed: string[] } {
        const taken = this.hostedItems;
        this.hostedItems = { drops: [], fed: [] };
        return taken;
    }

    /**
     * FLOOR HOST: a wild a teammate player's strike felled drops what it
     * held, laid on our board and ordered behind that strike. Null when it
     * held nothing, or no tile was free (`removeEntity` then tries again).
     */
    dropCarriedForPeer(enemyId: string): (HostStrikeDrop & { line: LogLine }) | null {
        const fallen = this.findEnemyBody(enemyId);
        const itemKey = fallen?.heldItem;
        if (!fallen || !itemKey || !this.layForPeer(fallen, itemKey, fallen.position)) return null;
        this.emptyHand(fallen, itemKey);
        const drop = this.hostedItems.drops.pop()!;
        return { ...drop, line: logLine('dungeon.log.item.dropped-carried', { name: who(fallen), item: indefiniteItem(itemKey) }) };
    }

    /**
     * A boss floor ends as its last foe falls, with no turn left to pick
     * anything up: what a foe knocked out of our hands on it comes back to
     * the bag. In a party it goes through the ordinary pickup, whose claim
     * the floor host settles.
     */
    private gatherKnockedLoose(): void {
        for (const { at, itemKey } of this.knockedLoose.splice(0)) {
            const lying = this.dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
            if (!lying || lying.pickedUp || lying.itemKey !== itemKey) continue;
            if (this.puppetEnemyPhase !== undefined) {
                this.tileHandler.checkTile(this.playerAdapter, at, this);
            } else if (this.dungeonState.pickUpItem(at.x, at.y)) {
                this.returnToBag(itemKey);
            }
        }
    }

    /** One of our own items back in the bag, past its limit if need be: it was ours a moment ago. */
    private returnToBag(itemKey: string): void {
        this.store.addToInventory(itemKey, 1, { returned: true });
        this.addMessage('dungeon.log.ability.pickup', { name: who(this.playerAdapter), item: indefiniteItem(itemKey) });
    }

    /**
     * TurnEngineContext: the one door for an ability swap (#6486, part 17;
     * pmd-ability-effects.ts, "Ability swaps"). Each body in `changes`
     * holds its new ability in place of both of its own until it leaves
     * the floor (`EntityStats.abilityOverride`), or, when any one of them
     * may not change, none does. A body may change when it stands, is no
     * decoy, holds no ability bound to its species or form
     * (`abilityLocked`), and is this game's to change: not a foe on a
     * puppet's game (the floor host owns those), and a teammate player's
     * mirror only as `resolving`, the mirror whose own strike the floor
     * host is resolving (`resolvePartyStrike`), which carries it back to
     * its owner in the strike's `self`. Prints nothing; no draws.
     */
    changeAbilities(changes: readonly AbilityChange[], resolving?: DungeonEntity): boolean {
        if (changes.length === 0) return false;
        const puppet = this.isPuppet();
        const may = (body: DungeonEntity): boolean =>
            body.stats.hp > 0 &&
            !body.isDecoy &&
            (body.isRemotePeer ? body === resolving : !(puppet && isEnemy(body))) &&
            !abilityLocked(body);
        if (!changes.every(change => may(change.body))) return false;
        for (const { body, ability } of changes) body.stats.abilityOverride = ability;
        // A swap that gave or took Neutralizing Gas (Wandering Spirit).
        this.announceNeutralizingGas();
        this.store.syncEntities(this.snapshotEntities());
        for (const { body } of changes) this.onAbilityChanged?.(body);
        return true;
    }

    /**
     * TurnEngineContext: Ball Fetch (#6486, part 13). A throw of the team's
     * that reached no body comes back to a holder instead of coming down
     * at `at`: the thrower itself if it holds the ability, else the holder
     * nearest `at`. A holder is a body of the thrower's team this game
     * owns (the leader or a local ally, never a party member's), standing,
     * empty-handed and not yet fetching on this floor
     * (`abilityFetchesMissedThrow`). A wild's throw is no team's. No draws.
     */
    fetchMissedThrow(itemKey: string, thrower: DungeonEntity, at: GridPosition): boolean {
        if (isEnemy(thrower) || thrower.isRemotePeer || !getItemDef(itemKey)) return false;
        const team = [this.playerAdapter as DungeonEntity, ...this.entityGrid.getAllAllies()].filter(
            body => !body.isRemotePeer && !body.isDecoy && abilityFetchesMissedThrow(body),
        );
        const holder = team.includes(thrower)
            ? thrower
            : team.sort((a, b) => chebyshev(a.position, at) - chebyshev(b.position, at))[0];
        const ability = holder && abilityFetchesMissedThrow(holder);
        if (!holder || !ability) return false;
        holder.heldItem = itemKey;
        holder.heldItemSticky = false;
        holder.stats.ballFetched = true;
        this.applyHeldStatBonuses(holder, itemKey, 1);
        this.addMessage('dungeon.log.ability.ball-fetch', {
            name: who(holder),
            ability,
            item: getItemDef(itemKey)?.name ?? itemKey,
        });
        EventBus.emit(AppEvents.ITEM_GIVEN, { targetId: holder.id, itemKey, returnedItemKey: null });
        return true;
    }

    /**
     * A wild Pokémon that faints holding an item (one it picked up off the
     * floor, `wildPickUp`, or took with Magician or Pickpocket: a wild spawns
     * holding nothing) drops it on the floor where it fell, through the one
     * scatter path, so the item can be won back. Only on the floor's
     * authority, the one game where a wild's hand ever fills
     * (`takeItemByAbility`, `wildPickUp`); its `ITEM_DROPPED` tells the party.
     */
    private dropCarriedItem(defeated: DungeonEntity, at: GridPosition): void {
        const itemKey = defeated.heldItem;
        if (!itemKey || !isEnemy(defeated) || this.isPuppet()) return;
        const ours = this.tookFromTeam.has(defeated);
        const made = !this.carriesGoods.has(defeated);
        defeated.heldItem = null;
        // The last foe of a boss floor takes the floor with it, so what it
        // took from us goes back to the bag, not to a tile nobody can reach.
        const floorOver = this.annihilationVictory && this.enemies.every(foe => foe === defeated);
        // Off a teammate's drop it is still a player's goods; anything else a
        // foe held is what the floor made.
        if ((ours && floorOver) || !this.scatterItem(itemKey, at, false, 1, made)) {
            if (ours) this.returnToBag(itemKey);
            return;
        }
        this.addMessage('dungeon.log.item.dropped-carried', { name: who(defeated), item: indefiniteItem(itemKey) });
    }

    /**
     * Pay Day (#7339): a wild it knocks out drops one of the floor's Poké
     * piles where it fell, through the one scatter path, whose
     * `ITEM_DROPPED` carries the amount to the party. Only a cast Pay Day
     * strike by our own side counts (the regular attack, a thrown item, a
     * trap never do), and only on a wild that is not a boss: a boss pays at
     * the clear, as with Collector. A teammate's KO arrives here with
     * their mirror as the killer and drops nothing here: the floor host
     * drops that pile for the party (`resolveHostedStrike`'s `payDay`). A
     * foe's Pay Day that fells one of our team drops nothing ("a foe" in
     * the move's description).
     * Never on a puppet, like `dropCarriedItem`. One gameplay draw, and
     * only on a Pay Day KO, so every other faint draws what it always did.
     */
    private dropPayDayMoney(
        defeated: DungeonEntity,
        killer: DungeonEntity | undefined,
        killingMove: string | undefined,
        candidate: { position: GridPosition; isEnemy: boolean; isBoss: boolean },
    ): void {
        if (!isPayDay(killingMove) || !candidate.isEnemy || candidate.isBoss) return;
        if (!killer || killer.isRemotePeer || !(killer.isPlayer || killer.isAlly) || this.isPuppet()) return;
        const amount = payDayPile(() => this.dungeonState.rollMoneyPile(gameplayRng));
        if (!this.scatterItem(POKE_MONEY_ITEM_ID, candidate.position, false, amount, true)) return;
        this.addMessage('dungeon.log.item.pay-day-dropped', { name: who(defeated), amount });
    }

    /**
     * Turn the bag hook on for this floor (doc 88 §3, EX-1b), or off with
     * null. The scene sets it for a dungeon run and a boss floor, and leaves
     * a dojo bout without it.
     */
    setExclusiveBag(source: ExclusiveBagSource | null): void {
        this.exclusiveBag = source;
        this.exclusiveSeen = null;
        // Off, it reaches nobody, and the bag's "Helps:" line says so.
        if (!source) this.store.setExclusiveTeam({ set: [], members: [] });
    }

    /**
     * The bag hook (doc 88 §3, EX-1b): the bag's exclusive items, worked out
     * for the team by `exclusiveGrants` and put on each body with a sign
     * (`applyExclusiveGrant`), the way a held item's bonus goes on and comes
     * off. The ONE path: it runs as the floor starts (the run's first floor,
     * the stairs, a leader switch's rebuild) and before every turn anyone
     * takes, so a bag change or a member joining (a recruit, a revive, an
     * escort client, a body a switch stood up) is on the team before the
     * next swing. The store makes a new `inventory` array on every change, so
     * a bag and team it has already seen cost one comparison. No RNG.
     *
     * Its team is this client's own bodies: the leader and the allies on the
     * grid. In a party (EX-1e, doc 88 §3 Co-op) the set they are helped by
     * is this player's own set with every other player's non-egg items
     * added (`exclusiveSetFor`: an egg item counts only from its owner's
     * set), so a guest's Grass Silk raises the host leader. A teammate's
     * mirror is never one of these bodies (its owner applies its own grant,
     * and presence carries the numbers), but it is given the RECORD of the
     * same grant from the same rule (`recordMirrorExclusiveGrant`), so a hit
     * the floor host resolves reads the target's and the attacker's bag
     * mechanics. A sticky pile does not work from the bag, as in Explorers
     * of Sky.
     */
    syncExclusiveGrants(): void {
        const source = this.exclusiveBag;
        if (!source) return;
        const inventory = this.store.inventory();
        const party = source.party?.() ?? [];
        const partyKey = party
            .map(peer => `${peer.peerId}\u0002${peer.leader ?? ''}\u0002${exclusiveSetKey(peer.set)}`)
            .join('\u0003');
        const everyone = [this.playerAdapter as DungeonEntity, ...this.entityGrid.getAllAllies()];
        const bodies = everyone.filter(body => !body.isRemotePeer);
        const mirrors = everyone.filter((body): body is RemotePeerEntity => body.isRemotePeer === true);
        const looked = [...bodies, ...mirrors];
        const seen = this.exclusiveSeen;
        if (
            seen &&
            seen.inventory === inventory &&
            seen.party === partyKey &&
            seen.team.length === looked.length &&
            seen.team.every(
                (was, i) => was.body === looked[i] && was.stats === looked[i].stats && was.species === looked[i].speciesName,
            )
        ) {
            return;
        }
        this.exclusiveSeen = {
            inventory,
            party: partyKey,
            team: looked.map(body => ({ body, stats: body.stats, species: body.speciesName })),
        };
        const team: (ExclusiveTeamMember & { body: DungeonEntity })[] = [];
        for (const body of bodies) {
            const member = source.member(body);
            if (member) team.push({ id: body.id, species: body.speciesName, rosterId: member.rosterId, body });
        }
        const own = exclusiveBagEntries(
            inventory.filter(slot => slot.count > 0 && !slot.sticky).map(slot => slot.itemKey),
            source.bindings,
            team.flatMap(member => (member.rosterId === null ? [] : [member.rosterId])),
        );
        source.publish?.(own, team.find(member => member.body === this.playerAdapter)?.rosterId ?? null);
        const set = exclusiveSetFor(
            own,
            party.map(peer => peer.set),
        );
        const grants = exclusiveGrants(set, team);
        // The bag's "Helps:" line (doc 88 §6, EX-1f) and the Status panel's
        // list read the same inputs.
        const mine = new Set(own.map(entry => entry.item));
        const lent = set.map(entry => entry.item).filter(item => !mine.has(item));
        this.store.setExclusiveTeam({
            set,
            members: team.map(({ id, species, rosterId }) => ({ id, species, rosterId })),
            ...(lent.length > 0 ? { lent } : {}),
        });
        // A body the set no longer reaches gives back what it was given.
        for (const body of bodies) {
            applyExclusiveGrant(body.stats, grants.get(body.id) ?? {});
            this.ppTracker.setItemPpBonus(body.id, itemPpBonus(body));
        }
        // Each teammate's mirror, by the same rule from its owner's side: the
        // owner's set whole, everyone else's non-egg items (ours included).
        for (const mirror of mirrors) {
            const owner = party.find(peer => peer.peerId === mirror.peerId);
            const others = [own, ...party.filter(peer => peer !== owner).map(peer => peer.set)];
            const grant = exclusiveGrants(exclusiveSetFor(owner?.set ?? [], others), [
                { id: mirror.id, species: mirror.speciesName, rosterId: owner?.leader ?? null },
            ]).get(mirror.id);
            recordMirrorExclusiveGrant(mirror, grant ?? {});
        }
    }

    /**
     * A held item's flat stat bonus, added as it is given and taken away as
     * it leaves, through the Klutz gate: a Klutz holder neither gains it nor
     * loses it (`abilityDisablesHeldItem` reads the abilities the body has,
     * so the two halves always agree).
     */
    private applyHeldStatBonuses(entity: DungeonEntity, itemKey: string, sign: 1 | -1): void {
        const held = heldBonuses({ heldItem: itemKey, stats: entity.stats });
        if (!held) return;
        entity.stats.atk += sign * (held.atk ?? 0);
        entity.stats.def += sign * (held.def ?? 0);
        entity.stats.spAtk += sign * (held.spAtk ?? 0);
        entity.stats.spDef += sign * (held.spDef ?? 0);
        addCombatBonus(entity.stats, 'atk', sign * (held.atk ?? 0));
        addCombatBonus(entity.stats, 'def', sign * (held.def ?? 0));
        addCombatBonus(entity.stats, 'spAtk', sign * (held.spAtk ?? 0));
        addCombatBonus(entity.stats, 'spDef', sign * (held.spDef ?? 0));
    }

    /**
     * Commit the player's move in the grid. Stepping onto an ally trades
     * places (PMD swap): the ally walks into the tile the leader vacated.
     * A calm Kecleon shopkeeper trades places the same way (owner
     * 2026-10-05) — he stands wherever a ring tile was free, and that is
     * sometimes the only way into a hallway.
     *
     * The swap is ONE action that spends both turns (owner 2026-11-06): an
     * ally traded with is recorded in `swappedAllies` and sits out the rest
     * of the round. A teammate PLAYER is never traded with here — their
     * swap is mutual and host-ordered (`FloorHost`'s `swapOffer`).
     * Returns the ally's walk animation (already-resolved when no swap).
     */
    private commitPlayerMove(oldPos: GridPosition, target: GridPosition): Promise<void> {
        this.lastMoveSwapped = false;
        // A step of our own goes to the floor host as an intent, so from
        // here its strikes are aimed at where we really are.
        this.leaderWarped = false;
        this.leaderVacated = { ...oldPos };
        this.leaderWalkedSinceAllies = true;
        extendLeaderRoute(this.leaderRouteTiles, oldPos);
        this.breakWallUnder(this.playerAdapter, target);
        // Allies deliberately don't block the leader (we swap with them), so
        // this lookup is what stands between "trade places" and "stand
        // inside your partner". Fall back to a scan of the live entity list
        // if the spatial index ever disagrees with it.
        const occupant = this.entityGrid.getAt(target) ?? this.entityAtScan(target);
        if (
            occupant &&
            occupant.isAlly &&
            !occupant.isPlayer &&
            (occupant.midStep || occupant.isRemotePeer)
        ) {
            // A moving teammate is solid (2026-09-22), and so is a standing
            // teammate PLAYER (2026-11-06: a swap with one is mutual).
            // `tileOccupiedCheck` refuses this step at input time; reaching
            // here means the mirror arrived between the keypress and this
            // commit. No swap — yanking a walker is the teleport the owner
            // saw, and a one-sided trade is the shove the owner ruled out —
            // and no swap:true on the wire: the host settles it as a race
            // (moveRejected → rollback if they still hold the tile, an
            // ordinary step if they have left it). Locally the stale mirror
            // yields the tile (claimStep) and presence re-places it.
            const committed = this.entityGrid.claimStep(this.playerAdapter, oldPos, target);
            this.recordShopCheckoutBoundary(committed ? 'movement-commit' : 'movement-rejected', 'moving-ally');
            return Promise.resolve();
        }
        const shopkeeper = !!occupant && isCalmShopkeeper(occupant);
        let allyTo = oldPos;
        if (occupant && ((occupant.isAlly && !occupant.isPlayer) || shopkeeper)) {
            // The shopkeeper is a replicated enemy, so his half of the swap
            // is host-ordered (`FloorHost`, an `enemyActed` step) and the
            // intent carries swap:true.
            if (shopkeeper) {
                this.lastMoveSwapped = true;
                this.shopkeeperSwapped = true;
            } else {
                this.swappedAllies.add(occupant.id);
                allyTo = this.tilePastClient(occupant, oldPos, target);
                // A phasing leader in a wall trading places with a phasing
                // ally pushes it into the rock, and it takes what is buried
                // there (EoS); an ally with Item Gatherer takes what lies
                // on the open tile. Never queued onto a trap: a swapped
                // ally springs none the leader just stood on, as before.
                if (!this.hasTrapAt(allyTo) && this.tileHandler.allyPicksUpAt(occupant, allyTo, this)) {
                    this.queueTrapStep(occupant, allyTo);
                }
            }
            this.entityGrid.swapEntities(this.playerAdapter, occupant);
            if (allyTo !== oldPos) this.entityGrid.moveEntity(occupant, oldPos, allyTo);
            // The ally's half of the swap is a step onto the leader's old
            // tile, and that tile's terrain acts on it (a Water-type partner
            // traded back onto water is cured of a burn).
            if (!shopkeeper) this.applyTerrainHazard(occupant, allyTo);
            this.recordShopCheckoutBoundary('movement-commit', 'swap');
            return occupant.executeAction(
                {
                    type: 'move',
                    direction: deltaToDir(allyTo.x - target.x, allyTo.y - target.y),
                    targetPosition: allyTo,
                },
                this,
            );
        }
        const committed = this.entityGrid.moveEntity(this.playerAdapter, oldPos, target);
        this.recordShopCheckoutBoundary(committed ? 'movement-commit' : 'movement-rejected');
        return Promise.resolve();
    }

    /**
     * Where an ally traded off `leaderTo` ends its walk: the leader's old
     * tile, or, when a request client stands there, the free tile past the
     * client (or a row of them) nearest the leader, straight on first. With
     * none, the client's own tile: there is no other way through. No draws.
     */
    private tilePastClient(ally: DungeonEntity, vacated: GridPosition, leaderTo: GridPosition): GridPosition {
        if (!this.isMissionClientAt(vacated)) return vacated;
        const blocker = movementWallBlocker(ally, this);
        const ahead = { x: vacated.x - leaderTo.x, y: vacated.y - leaderTo.y };
        const clients = [vacated];
        for (const client of clients) {
            const open = ROW_MAJOR_OFFSETS.map(off => ({ x: client.x + off.x, y: client.y + off.y })).filter(
                pos => this.isWalkableFor(ally, pos) && movementCornersClear(client, pos, blocker),
            );
            const straight = (pos: GridPosition) => (pos.x - client.x) * ahead.x + (pos.y - client.y) * ahead.y;
            const free = open
                .filter(
                    pos =>
                        !this.isMissionClientAt(pos) &&
                        !this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasBazaarStall &&
                        !this.hasTrapHazardAt(pos) &&
                        !this.entityGrid.getAt(pos),
                )
                .sort((a, b) => chebyshev(a, leaderTo) - chebyshev(b, leaderTo) || straight(b) - straight(a));
            if (free[0]) return free[0];
            clients.push(
                ...open.filter(
                    pos => this.isMissionClientAt(pos) && !clients.some(seen => seen.x === pos.x && seen.y === pos.y),
                ),
            );
        }
        return vacated;
    }

    /** A request client stands on this tile (`TurnEngineContext.isMissionClientAt`). */
    isMissionClientAt(pos: GridPosition): boolean {
        return !!this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasMissionClient;
    }

    /**
     * Absolute Mover: a party breaker's step onto a breakable wall breaks it
     * before the step resolves (`breaksInto`). The leader's own step gets
     * here through `commitPlayerMove` (its main and speed sub-round steps),
     * an ally's through `commitStep` (owner 2026-12-06: allies break walls
     * on their follow path rather than phasing), and an ally's `breakWall`
     * action opens the wall a foe stands in. A diagonal step's corners were
     * already judged by `movementCornersClear` as a phaser's are, and only
     * `at` breaks. The leader's break costs `BALANCE.wallBreakBellyCost`
     * (none where the belly clock is off, the dojo); an ally's costs nothing,
     * since the store's belly is the leader's and an ally has none of its
     * own. A buried item in the wall becomes a floor item there either way.
     */
    private breakWallUnder(breaker: DungeonEntity, at: GridPosition): void {
        if (!this.breaksInto(breaker, at)) return;
        const bellyCost = breaker === this.playerAdapter ? BALANCE.wallBreakBellyCost : 0;
        this.breakWallAt(at, breaker, { bellyCost });
    }

    /**
     * The one way this engine breaks a wall: Absolute Mover's step
     * (`breakWallUnder`), Rock Smash and the Tunnel Wand (`wall-dig.ts`,
     * through `TurnEngineContext.breakWallAt`). `at` must be a BREAKABLE wall
     * (`DungeonTileData.breakable`, `canBreakWall`); anything else (open
     * ground, an unbreakable, impassable or border wall, a wall already
     * broken) is refused and nothing is spent. So is every wall when no
     * `onWallBroken` hook is wired.
     *
     * In order: the belly (`options.bellyCost`, none by default and none
     * where the belly clock is off), the buried item (dug out onto the tile,
     * or with `buried: 'destroy'` taken out of the game, `WallBreakOptions`),
     * then the hook, which opens the wall in the tiles, the renderer, the data
     * manager this engine reads walkability from, and the store, and in a
     * party sends it to the host.
     */
    breakWallAt(at: GridPosition, breaker: DungeonEntity, options: WallBreakOptions = {}): boolean {
        if (!this.onWallBroken) return false;
        const tile = this.dataManager.getTileAt(at.x, at.y);
        if (!tile || tile.type !== 0 || !tile.breakable) return false;
        const bellyCost = options.bellyCost ?? 0;
        if (bellyCost > 0 && !this.bellyDisabled) this.store.depleteBelly(bellyCost);
        if (options.buried === 'destroy') this.dungeonState.takeBuriedItem(at.x, at.y);
        else this.dungeonState.digOutBuriedItem(at.x, at.y);
        this.onWallBroken({ x: at.x, y: at.y }, breaker);
        return true;
    }

    /**
     * An explosion's blast (`explosion-blast.ts`, doc 83 §3.16): the ground
     * items within `radius` of `center` are destroyed, as EoS's
     * `TryExplosion` destroys them. Two are spared, by this game's rule: a
     * Kecleon shop's priced stock (the keeper's, not the floor's) and a
     * find-item mission's item, whose job would otherwise be lost for the
     * run. Reported as consumed, never as a pick-up, so a party claims the
     * tiles for everyone and no mission is credited.
     */
    destroyFloorItemsAround(center: GridPosition, radius: number): number {
        const destroyed = this.dungeonState.getItemLocations().filter(item => {
            if (chebyshev(item, center) > radius) return false;
            const held = this.dungeonState.getTileStateAt(item.x, item.y)?.hasItem;
            return held?.shopPrice === undefined && held?.missionId === undefined;
        });
        for (const item of destroyed) this.dungeonState.pickUpItem(item.x, item.y);
        if (destroyed.length > 0) {
            EventBus.emit(AppEvents.FLOOR_ITEMS_CONSUMED, { tiles: destroyed, cause: 'blast' });
        }
        return destroyed.length;
    }

    /**
     * Would `entity` break the wall at `pos` by stepping onto it? A
     * breakable wall, under a local party member (the leader or an ally,
     * never an enemy, a teammate's mirror or a decoy) whose traversal breaks
     * walls without phasing them (`breaksIntoTile`). Only roster members
     * carry IQ skills, so no wild Pokémon ever does.
     *
     * Movement only: `canMoveTo` and the corner rule (`movementWallBlocker`)
     * read it, and an ally's pursuit plans over it. Sight, room checks and
     * attack reach (`isWalkableFor`, `reachFor`) keep the rock solid.
     */
    breaksInto(entity: DungeonEntity, pos: GridPosition): boolean {
        if (entity.isRemotePeer || entity.isDecoy || isEnemy(entity)) return false;
        if (!entity.isPlayer && !entity.isAlly) return false;
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        return !!tile && breaksIntoTile(tile.type, traversalOf(entity.stats), tile.breakable);
    }

    /**
     * Commit an AI body's step. A party ally stepping onto the calm
     * shopkeeper trades places with him (owner 2026-10-05) — `canMoveTo`
     * let it choose that tile — and his walk into the ally's old tile is
     * queued like a replicated one, so it never holds the round. Returns his
     * half of the trade for `reportShopkeeperSwap`, which the caller makes
     * after announcing its own step (an escort's, in MP, must go first).
     */
    private commitStep(
        entity: DungeonEntity,
        from: GridPosition,
        to: GridPosition,
    ): { from: GridPosition; to: GridPosition } | undefined {
        this.breakWallUnder(entity, to);
        const keeper = this.entityGrid.getAt(to);
        if (!keeper || keeper === entity || !swapsPastShopkeeper(entity, keeper)) {
            this.entityGrid.moveEntity(entity, from, to);
            return undefined;
        }
        this.entityGrid.swapEntities(entity, keeper);
        this.shopkeeperSwapped = true;
        this.queueReplicatedMoveAnim(keeper, { direction: deltaToDir(from.x - to.x, from.y - to.y), to: { ...from } });
        return { from: { ...to }, to: { ...from } };
    }

    private reportShopkeeperSwap(swap: { from: GridPosition; to: GridPosition } | undefined): void {
        if (swap) this.onShopkeeperSwapped?.(swap.from, swap.to);
    }

    /**
     * Somebody traded places with the shopkeeper since his last turn, so he
     * holds still for it (owner 2026-10-05: back to his post "when no one is
     * swapping with him"). Consumed by `shopkeeperReturnStep`.
     */
    private shopkeeperSwapped = false;

    /**
     * Allies the leader traded places with this round (owner 2026-11-06,
     * PMD's rule): the swap is one action that spends BOTH turns, so the
     * ally's walk into the leader's old tile was its turn and it takes no
     * other — no step, strike, item or speed-sub-round step. Read by both
     * ally phases and cleared once the round's main ally phase has run (in
     * co-op that is the world tick, after the leader's action committed).
     */
    private readonly swappedAllies = new Set<string>();

    /**
     * The calm shopkeeper's turn (owner 2026-10-05). He takes none at all —
     * unless a walk past him has left him off his post. Then, on a turn
     * nobody traded with him, he takes one step back toward it. A taken
     * post he waits out, except on the carpet: there he makes for the
     * nearest free ring tile instead, so he is never left standing in his
     * own shop's way out. He never trades with anybody himself; a step he
     * cannot take is a turn he waits. Host/solo only — a puppet replays the
     * host's `enemyActed`.
     */
    private shopkeeperReturnStep():
        | { enemy: DungeonEntity; action: EntityAction; oldPos: GridPosition }
        | null {
        if (this.shopkeeperSwapped) {
            this.shopkeeperSwapped = false;
            return null;
        }
        const keeper = this.enemies.find(e => e.id === KECLEON_SHOPKEEPER_ID);
        if (!keeper || keeper.stats.hp <= 0 || !isCalmShopkeeper(keeper)) return null;
        const ring = this.dungeonState.getShopDoorTiles();
        if (ring.length === 0) return null;
        const at = { ...keeper.position };
        const nearest = (tiles: GridPosition[]) =>
            tiles.reduce((best, tile) => (chebyshev(tile, at) < chebyshev(best, at) ? tile : best));
        // A copy built from the host's roster never saw his spawn: the
        // nearest ring tile stands in, and is his from then on.
        keeper.shopPost ??= { ...nearest(ring) };
        const post = keeper.shopPost;
        if (at.x === post.x && at.y === post.y) return null;
        const free = (pos: GridPosition) => {
            const occupant = this.entityGrid.getAt(pos);
            return !occupant || occupant === keeper;
        };
        let goal = post;
        if (!free(post)) {
            if (!this.dungeonState.isShopTileAt(at.x, at.y)) return null;
            const open = ring.filter(free);
            if (open.length === 0) return null;
            goal = nearest(open);
        }
        const step = DungeonPathfinder.getNextStep(
            at,
            goal,
            pos => this.isWalkableFor(keeper, pos) && free(pos),
            movementWallBlocker(keeper, this),
        );
        if (!step || !this.canMoveTo(keeper, step)) return null;
        return {
            enemy: keeper,
            oldPos: at,
            action: {
                type: 'move',
                direction: deltaToDir(step.x - at.x, step.y - at.y),
                targetPosition: step,
            },
        };
    }

    /**
     * Index-independent occupancy lookup: walks the living party and enemy
     * lists instead of the spatial map. Only for the few checks where a
     * stale index would be visible to the player (the leader/ally swap).
     */
    private entityAtScan(pos: GridPosition): DungeonEntity | undefined {
        const at = (e: DungeonEntity) =>
            e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y;
        if (at(this.playerAdapter)) return this.playerAdapter;
        return this.entityGrid.getAllAllies().find(at) ?? this.enemies.find(at);
    }

    /**
     * Halt the turn loop without ending the run in the store — for teardown
     * between floors (stairs, boss arena, pokemon switch), where the next
     * engine's run() still needs dungeonActive to be true.
     */
    halt(): void {
        this.running = false;
        this.halted = true;
        this.endRoundWatch();
        // The floor's Neutralizing Gas does not follow its bodies off it: a
        // body carried to the next floor still points at this cloud until
        // the next engine settles it.
        this.gasCloud.holders = [];
        const error = new Error('Turn engine halted before queued world rounds completed');
        this.activeExternalTick?.reject(error);
        this.activeExternalTick = undefined;
        for (const tick of this.pendingExternalTicks.splice(0)) tick.reject(error);
        this.playerAdapter.tickIdleWait?.();
        // A buffered pick does not outlive its floor; it is dropped where
        // the player can read it, never silently (co-op ticket 2026-10-06).
        const dropped = this.playerAdapter.dropBufferedAction?.();
        if (dropped && this.store.dungeonActive()) {
            this.addMessage('dungeon.log.buffer.dropped-halt', { action: bufferedActionLabel(dropped) });
        }
        this.playerAdapter.lockInput();
        this.wakeTurnGate?.();
    }

    /**
     * Unstuck (co-op ticket 2026-10-06): wake a loop parked on the closed
     * turn gate so it re-reads the gate now rather than at the next wake.
     * The loop re-checks every branch on waking, so this can only ever
     * open a prompt the gate already allows.
     */
    nudgeTurnGate(): void {
        this.wakeTurnGate?.();
    }

    /** End the run for real (escape, defeat, victory): halt + close the store. */
    stop(): void {
        this.halt();
        this.store.endDungeon();
    }

    /**
     * Which half of the world phase to run (doc 10 §3, 2026-07-27).
     *
     * The world phase is really TWO clocks that solo play conflates:
     *  - `personal` — this body's own upkeep: belly, its status DoT, the
     *    damaging weather's chip on the party and its natural regen. Driven
     *    by what THIS player does.
     *  - `shared`   — the floor's clock: enemy status ticks, weather duration,
     *    the weather's chip on the enemies, reinforcements, boss scripts.
     *    Must stay round-locked so every client agrees.
     *
     * Solo runs both together ('all'), which is the classic PMD behaviour.
     * In a party they split: a round's tick runs `personal` only when the
     * round took a turn of ours (`requestExternalTick`), and a free step runs
     * it by itself (`mpStepAges`).
     */
    private async processWorldPhase(scope: WorldPhaseScope = 'all'): Promise<void> {
        if (scope !== 'shared') {
            if (!(await this.processPersonalWorldPhase())) return;
        }
        if (scope !== 'personal') {
            if (!(await this.processSharedWorldPhase())) return;
        }
    }

    /**
     * The local body's upkeep. Returns false when the run ended under it
     * (handlePlayerDown collapsed the team), matching the old early-returns.
     */
    private async processPersonalWorldPhase(): Promise<boolean> {
        // Belly drain: Explorers of Sky's 0.1 a turn
        // (`BALANCE.bellyDrainPerTurnThousandths`), times its step table
        // (`bellyDrainStepScales`, #6317): Energy Saver, a held Stamina Band
        // and a hearty café meal are a step down each, Gluttony a step up,
        // all the leader's since the belly is the team's. Carried in
        // thousandths so the store's belly stays whole. Dojo bouts have no
        // belly clock: a hunger timer in a bagless room is a loss condition
        // with no counterplay, not a resource.
        const linkedChainCast = this.linkedChainCast;
        this.linkedChainCast = 0;
        if (!this.bellyDisabled) {
            const leader = this.playerAdapter;
            const scale = bellyDrainScale(
                iqBellyDrainSteps(leader) +
                    heldBellyDrainSteps(workingHeldItem(leader)) +
                    cafeMealBellyDrainSteps(this.cafeMeal?.buff ?? null) +
                    abilityBellyDrainSteps(leader),
            );
            this.bellyDrainThousandths += Math.round(BALANCE.bellyDrainPerTurnThousandths * scale);
            const points = Math.floor(this.bellyDrainThousandths / 1000);
            if (points > 0) {
                this.bellyDrainThousandths -= points * 1000;
                this.store.depleteBelly(points);
            }
            // A turn spent standing inside a wall (a Ghost phasing through)
            // costs `BALANCE.inWallBellyPerTurn` on top, Explorers of Sky's
            // in-wall drain. The leader's tile only: the team shares one
            // Belly, so an ally in the rock costs nothing.
            if (this.standsInWall(this.playerAdapter)) {
                this.store.depleteBelly(BALANCE.inWallBellyPerTurn);
            }
            // A linked chain the leader cast since the last tick: whole
            // points after the scale, so no slow-down touches them (EoS).
            const linkedCost = linkedChainBellyCost(linkedChainCast);
            if (linkedCost > 0) this.store.depleteBelly(linkedCost);
        }

        const belly = this.store.belly();

        // Belly warnings: a line the turn the belly drops below each of
        // `BALANCE.bellyWarningBelow` (Explorers of Sky's 20 and 10). An
        // empty belly says so through the starvation line below instead.
        const warning = bellyWarningLevel(belly);
        if (warning > this.lastBellyWarning && warning < 3) {
            this.addMessage(warning === 2 ? 'dungeon.log.belly.very-hungry' : 'dungeon.log.belly.getting-empty');
        }
        this.lastBellyWarning = warning;

        // Starvation damage at 0 belly, `BALANCE.starvationDamagePerTurn` a
        // personal turn (EoS: 1). Spectator-downed players are spared the
        // repeat faint-loop: they're already at 0.
        if (belly <= 0 && this.playerAdapter.stats.hp > 0) {
            const damage = BALANCE.starvationDamagePerTurn;
            this.recordFatalDamage(this.playerAdapter, { source: DEFEAT_SOURCE.starvation, damage });
            this.playerAdapter.stats.hp -= damage;
            this.addMessage('dungeon.log.belly.starving', { amount: damage });
            this.restorePpFromDamage(this.playerAdapter);
            CombatResolver.enrageUnreported(this.playerAdapter, this);

            if (this.playerAdapter.stats.hp <= 0) {
                if (!(await this.handlePlayerDown())) return false;
            }
        }

        // Before the poison bites, as in Explorers of Sky.
        this.absorbTeamPoison();

        // Tick status conditions on every entity (DoT, duration expiry).
        // A downed spectator has no statuses (cleared on the faint) and
        // must not re-faint off a stale tick.
        const playerTick =
            this.playerAdapter.stats.hp > 0
                ? this.statusEngine.tick(
                      this.playerAdapter,
                      (key, params) => this.addMessage(key, params),
                      this,
                  )
                : { damage: 0 };
        if (playerTick.damage > 0) {
            this.playerAdapter.stats.hp -= playerTick.damage;

            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: this.playerAdapter.id,
                damage: playerTick.damage,
                remainingHp: Math.max(0, this.playerAdapter.stats.hp),
            });
            this.restorePpFromDamage(this.playerAdapter);
            CombatResolver.enrageUnreported(this.playerAdapter, this);

            if (this.playerAdapter.stats.hp <= 0) {
                if (!(await this.handlePlayerDown())) return false;
            }
        }
        // Cud Chew: a berry eaten last turn comes back at this turn's end.
        if (this.playerAdapter.stats.hp > 0) this.itemHandler.chewCud(this.playerAdapter, this);

        this.rollNoSlipCap();

        await this.tickAllyStatuses();

        if (!(await this.applyPartyWeatherChip())) return false;
        this.applyWaterItems();
        this.applyNaturalRegen();
        return true;
    }

    /**
     * No-Slip Cap (a lookalike, doc 06 §3.12, #6643): while the leader or a
     * local ally standing on the floor holds one, each personal turn has
     * `BALANCE.noSlipCapStickyChancePerTurn` of gluing one clean bag pile
     * down, through the Sticky Trap's own `makeRandomItemSticky`. The item
     * is read through `heldBonuses`, so a Klutz holder's cap does nothing.
     *
     * Both draws ride the seeded stream (doc 10 §2), and nothing is drawn
     * while nobody holds one, so every floor without a cap keeps the
     * stream it had. The bag and the team are this client's own, so in a
     * party only the holder's player rolls, the way Collector's box is
     * rolled only on the KO'ing player's screen.
     */
    private rollNoSlipCap(): void {
        const team = [this.playerAdapter, ...this.getAllAllies()];
        if (!team.some(body => body.stats.hp > 0 && heldBonuses(body)?.bagTurnsSticky)) return;
        if (gameplayRng() >= BALANCE.noSlipCapStickyChancePerTurn) return;
        const stuck = this.store.makeRandomItemSticky();
        if (stuck) this.addMessage(LOOKALIKE_LOG.sticky, { item: getItemDef(stuck)?.name ?? stuck });
    }

    /** Whether `entity` is standing on a wall tile (DmaType 0). */
    private standsInWall(entity: DungeonEntity): boolean {
        if (entity.stats.hp <= 0) return false;
        return this.dataManager.getTileAt(entity.position.x, entity.position.y)?.type === 0;
    }

    /**
     * Personal turns the party has spent in damaging weather since its last
     * chip. ONE counter for the leader and its local allies (EoS keeps one
     * per floor too, `weather_damage_counter`), so the whole party is
     * chipped on the same turn and its log lines arrive together.
     */
    private weatherChipCounter = 0;

    /**
     * Damaging weather's chip on the local party (#5509), on the PERSONAL
     * clock beside natural regen, so chip and regen count the same turns for
     * every player whatever their engagement. On the shared round clock (as
     * it was) a free-roamer standing still bled on a teammate's rounds while
     * its regen, which counts its own turns, never moved.
     *
     * `damagingWeatherDamage` every `damagingWeatherTickEvery` turns. A body
     * it hurts does not heal by itself meanwhile (`BALANCE.stormHealing`,
     * owner 2026-12-29), so a walking party that is not immune slowly loses
     * HP. `chipImmune` says who is spared. Owner-authoritative in MP like the regen:
     * remote-peer mirrors are never chipped here. Returns false when the run
     * ended under it.
     */
    private async applyPartyWeatherChip(): Promise<boolean> {
        const weather = this.getWeather();
        if (!isDamagingWeather(weather)) {
            this.weatherChipCounter = 0;
            return true;
        }
        this.weatherChipCounter++;
        if (this.weatherChipCounter < BALANCE.damagingWeatherTickEvery) return true;
        this.weatherChipCounter = 0;

        const chip = BALANCE.damagingWeatherDamage;
        const label = weather ?? '';
        let moved = false;

        // The leader. A downed spectator (0 HP) is not chipped again.
        const leader = this.playerAdapter;
        if (leader.stats.hp > 0 && !chipImmune(leader, weather)) {
            moved = true;
            this.recordFatalDamage(leader, {
                source: weather ? { key: `dungeon.hud.weather.${weather}` } : DEFEAT_SOURCE.weather,
                damage: chip,
            });
            leader.stats.hp -= chip;
            this.addMessage('dungeon.log.weather.buffets', { weather: label, amount: chip });
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: leader.id,
                damage: chip,
                remainingHp: Math.max(0, leader.stats.hp),
            });
            this.restorePpFromDamage(leader);
            CombatResolver.enrageUnreported(leader, this);
            if (leader.stats.hp <= 0) {
                if (!(await this.handlePlayerDown())) return false;
            }
        }

        // Local allies, the same chip on the same turn (they were never
        // chipped at all before #5509, while their regen paused for it).
        for (const ally of this.getAllAllies()) {
            if (ally.stats.hp <= 0 || chipImmune(ally, weather)) continue;
            moved = true;
            ally.stats.hp -= chip;
            this.addMessage('dungeon.log.weather.buffets-ally', {
                weather: label,
                name: who(ally),
                amount: chip,
            });
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: ally.id,
                damage: chip,
                remainingHp: Math.max(0, ally.stats.hp),
            });
            this.restorePpFromDamage(ally);
            CombatResolver.enrageUnreported(ally, this);
            if (ally.stats.hp <= 0) {
                ally.stats.hp = 0;
                this.addMessage('dungeon.log.weather.fainted', { name: who(ally), weather: label });
                // The ONE ally-defeat pipeline (Reviver Seed prompt, faint,
                // removal, the annihilation check), as `tickAllyStatuses`.
                await this.defeatEntity(ally);
            }
        }
        if (moved) this.store.syncEntities(this.snapshotEntities());
        return true;
    }

    /**
     * The rest of the party's statuses, on the SAME beat and through the same
     * `StatusEngine.tick` the leader and the enemies use (doc 30 §1.1). Until
     * 2026-09-21 nothing ticked them at all: an ally's poison never hurt it,
     * an enemy's Leech Seed on your partner drained nothing, and a status
     * with a timer on an ally simply never ran out. Sleep, paralysis and
     * confusion looked like they worked because those gate the ACTION, which
     * the ally phase already asks about — the world-phase half was missing.
     *
     * Personal clock, not the shared one (doc 10 §3): an ally belongs to the
     * body it follows, so it ages when its owner acts. Ticking the party on
     * the floor's round clock would age a free-roamer's partner off a
     * teammate's fight on the other side of the map.
     *
     * Owner-authoritative in MP by construction: `getAllAllies()` drops
     * `isRemotePeer` mirrors, so a peer's partner is ticked on exactly one
     * client — the one that owns it — and what peers see is the HP that
     * client's presence carries. Nobody rolls the same poison twice.
     */
    private async tickAllyStatuses(): Promise<void> {
        const party = this.getAllAllies();
        if (party.length === 0) return;
        let moved = false;
        for (const ally of party) {
            // Re-checked inside the loop: an earlier ally's Aftermath, or the
            // seeder half of a drain, can move HP while we are walking it.
            if (ally.stats.hp <= 0) continue;
            const { damage } = this.statusEngine.tick(
                ally,
                (key, params) => this.addMessage(key, params),
                this,
            );
            if (damage > 0) {
                moved = true;
                ally.stats.hp -= damage;
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: ally.id,
                    damage,
                    remainingHp: Math.max(0, ally.stats.hp),
                });
                this.restorePpFromDamage(ally);
                CombatResolver.enrageUnreported(ally, this);
            }
            // Cud Chew, on the same personal clock as the statuses.
            if (ally.stats.hp > 0 && this.itemHandler.chewCud(ally, this)) moved = true;

            if (ally.stats.hp <= 0) {
                ally.stats.hp = 0;
                this.addMessage(FAINTED, { name: who(ally) });
                // The ONE ally-defeat pipeline — the Reviver Seed prompt, the
                // faint animation, removal, the annihilation check. A second
                // death path here is how a revived partner ends up removed
                // from the board anyway.
                await this.defeatEntity(ally);
            }
        }
        // Only when a bar actually moved — the HUD reads this snapshot every
        // turn already, and an untouched party has nothing new to say.
        if (moved) this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Per-body multiplier on status-tick damage (`StatusTickEnv`). The leader
     * and the enemies are parity always; the party the player does not steer
     * is what `BALANCE.allyStatusTickScale` softens.
     */
    tickDamageScale(entity: DungeonEntity): number {
        if (!entity.isAlly || entity.isPlayer) return 1;
        return BALANCE.allyStatusTickScale;
    }

    /**
     * The floor's clock — shared by every client, so it only ever runs on the
     * round tick (or the solo turn). Returns false when the run ended under it.
     */
    private async processSharedWorldPhase(): Promise<boolean> {
        // Bad Dreams, before the status tick that may wake its victims: a
        // Pokémon that is asleep NOW is the one the ability torments, and
        // sweeping after the tick would spare whoever woke this turn.
        // Host-only for the same reason the enemy tick below is.
        if (!this.isPuppet()) this.applySleepAuras();

        // Puppets don't tick enemy statuses — enemy HP is host-authoritative
        // (enemyHpSet) and a local DoT tick would drift it between clamps.
        // What wears off on the host reaches them at its round end instead
        // (`onEnemyStatusesEnded` → `endReplicatedEnemyStatuses`).
        // The speed counters are the exception: they draw nothing and touch
        // no HP, and the slow this copy laid when the host's String Shot
        // replicated has to wear off here too, or the badge stays forever.
        if (this.isPuppet()) {
            for (const enemy of this.enemies) {
                if (enemy.stats.hp > 0) {
                    this.statusEngine.tickTravelSpeed(enemy, (key, params) => this.addMessage(key, params));
                }
            }
        } else {
            for (const enemy of [...this.enemies]) {
                if (enemy.stats.hp <= 0) continue;
                // Logged once the damage is known: a tick that knocks the foe
                // out never folds into its earlier ones (`foeTickLine`).
                const lines: LogLine[] = [];
                const enemyTick = this.statusEngine.tick(
                    enemy,
                    (key, params) => void lines.push(toLogLine(key, params)),
                    this,
                );
                const knockedOut = enemyTick.damage >= enemy.stats.hp;
                for (const line of lines) {
                    this.addMessage(foeTickLine(line, enemy, this.store.floorNumber(), knockedOut));
                }
                if (enemyTick.damage > 0) {
                    enemy.stats.hp -= enemyTick.damage;
                    CombatResolver.enrageUnreported(enemy, this);
                    if (enemy.stats.hp <= 0) {
                        await this.faintOnFloorClock(
                            enemy,
                            logLine(FAINTED, { name: who(enemy) }),
                            UNCREDITED_DEFEAT.status,
                        );
                        if (!this.running) return false;
                    }
                }
                // Cud Chew: a foe fed a thrown berry chews it again too.
                if (enemy.stats.hp > 0) this.itemHandler.chewCud(enemy, this);
            }
            // Ice Face (#6486, part 19): the floor's clock is the wild
            // side's turn end, so hail freezes a foe's shield back on here.
            this.restoreEnemyShields();
        }

        // Weather tick — chip damage only every Nth turn (balance.config):
        // a turn is a single step, so per-step damage bled ~1 HP per tile.
        // Floor conditions (dungeon moves 2/2) run down beside the weather.
        for (const ended of this.store.tickFloorConditions?.() ?? []) {
            this.addMessage('dungeon.log.weather.condition.ended', { condition: floorConditionLabel(ended) });
        }

        const weatherTick = this.followsHostWeather()
            ? this.store.tickWeather({ expire: false })
            : this.store.tickWeather();
        if (
            isDamagingWeather(weatherTick) &&
            this.store.turnNumber() % BALANCE.damagingWeatherTickEvery === 0 &&
            // Puppets: enemy weather chip is host-authoritative (enemyHpSet)
            !this.isPuppet()
        ) {
            // The ENEMIES' chip only (sandstorm spares Rock/Ground/Steel, hail
            // AND snow spare Ice — weather-rules.ts). The party's chip is on
            // each player's personal clock beside its regen
            // (`applyPartyWeatherChip`, #5509): here a free-roamer standing
            // still bled on a teammate's rounds and never healed.
            const chip = BALANCE.damagingWeatherDamage;
            for (const enemy of [...this.enemies]) {
                if (!chipImmune(enemy, weatherTick) && enemy.stats.hp > 0) {
                    enemy.stats.hp -= chip;
                    CombatResolver.enrageUnreported(enemy, this);
                    if (enemy.stats.hp <= 0) {
                        await this.faintOnFloorClock(
                            enemy,
                            logLine('dungeon.log.weather.fainted', { name: who(enemy), weather: weatherTick ?? '' }),
                            UNCREDITED_DEFEAT.weather,
                        );
                        if (!this.running) return false;
                    }
                }
            }
        }

        // Reinforcement spawning. Only the floor's authority spawns (doc 10
        // §2) — a puppet waits for the host's announcement — and the check is
        // the LIVE isPuppet(), so a peer promoted to host mid-floor starts
        // spawning and a demoted host stops, on the very next interval.
        //
        // Counted PER FLOOR, not from the run-wide turn number. `turnNumber`
        // never resets between floors, so the old `turnNumber % INTERVAL`
        // fired on whatever turn the run happened to be on — arrive on a new
        // floor at turn 34 and something stirred two steps later, which is
        // what made reinforcements feel immediate instead of earned. PMD
        // gives each floor its own timer, so this does too.
        //
        // First, what the floor's clock felled with no faint of its own
        // (Bad Dreams' flat damage; a blast a DoT faint set off has its own
        // settle) goes down. A puppet's enemies are the host's to faint.
        if (!this.isPuppet() && !(await this.settleFaints())) return false;
        this.turnsOnFloor++;

        // The floor's turn limit rides the same clock (doc 30 §1.3), and is
        // checked BEFORE the restock: the wind blowing you out on the same
        // tick something else wandered in would be two endings to one turn.
        if (!this.checkFloorClock()) return false;

        // A robbed shop's floor: more Kecleon keep arriving, and nothing else
        // does (owner 2026-12-29, Explorers of Sky's
        // `TrySpawnMonsterAndTickSpawnCounter` under its thief alert).
        const robbed = this.store.shopHostile?.() === true;
        if (robbed && !this.isPuppet() && this.kecleonDue()) {
            const pursue = this.onKecleonPursuit;
            if (pursue) await this.tracked('kecleon-pursuit', () => pursue());
            if (this.halted) return false;
        }

        if (
            !robbed &&
            !this.isPuppet() &&
            this.turnsOnFloor > 0 &&
            this.turnsOnFloor % BALANCE.reinforcementIntervalTurns === 0 &&
            this.enemies.length < BALANCE.maxEnemiesAfterReinforcements &&
            this.spawnerScene &&
            this.spawnerTiles &&
            this.spawnerLoader &&
            this.spawnerPool
        ) {
            const { spawnerScene: scene, spawnerTiles: tiles, spawnerLoader: loader, spawnerPool: pool } = this;
            const newEnemy = await this.tracked('reinforcement', () => EnemySpawner.spawnSingleEnemy(
                scene,
                tiles,
                this.entityGrid,
                loader,
                pool,
                this.playerAdapter.position,
                this.enemies.length,
                this.spawnerOptions,
            ));
            // The floor ended while its sprite loaded: too late to join it.
            if (this.halted) {
                newEnemy?.destroy();
                return false;
            }

            if (newEnemy && this.addEnemy(newEnemy)) {
                this.addMessage('dungeon.log.floor.reinforcement');
                this.onReinforcementSpawned?.(newEnemy);
            }
        }

        const worldPhaseEnd = this.onWorldPhaseEnd;
        if (worldPhaseEnd) await this.tracked('world-phase-end', () => Promise.resolve(worldPhaseEnd()));
        return true;
    }

    /** Is it a turn another hunter arrives on, with room for one (`BALANCE.kecleonPursuit`)? */
    private kecleonDue(): boolean {
        const { intervalTurns, maxOnFloor } = BALANCE.kecleonPursuit;
        return this.turnsOnFloor % intervalTurns === 0 &&
            this.enemies.filter(enemy => enemy.stats.hp > 0 && isKecleonShopEnemy(enemy.id)).length < maxOnFloor;
    }

    /**
     * An enemy the floor's clock felled on the floor's authority (a status's
     * bleed, Perish Song's zero, the weather's chip): its line, the defeat
     * REPORT, the faint, the removal — a trap kill's order
     * (`applyTrapDamage`).
     *
     * The report is what reaches a party. A guest never ticks an enemy's
     * statuses or chip, and the host's round-end HP diff walks only the
     * enemies still standing, so without `ENTITY_DEFEATED` the scene never
     * asked for the ordered `enemyDefeated` and the enemy stood on every
     * other screen with the HP it had before (two-client report
     * 2026-12-07: Perish Song felled it on the host, the guest kept it at
     * 18 HP still singing).
     *
     * It pays nobody, solo or party: `defeatedBy` is no entity of the
     * team's, so the scene reports it as `byPlayer: false` (an empty EXP
     * roster), and `defeatEntity` runs with no killer, so there is no
     * local EXP, recruit roll or box drop either. It is still the one
     * defeat pipeline (Discord dec7): the holder's Aftermath goes off, and
     * what the blast fells, the leader included, faints with it. The
     * removal still runs the annihilation check.
     */
    private async faintOnFloorClock(
        enemy: DungeonEntity,
        line: LogLine,
        cause: typeof UNCREDITED_DEFEAT.status | typeof UNCREDITED_DEFEAT.weather,
    ): Promise<void> {
        enemy.stats.hp = 0;
        this.addMessage(line);
        EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: enemy.id, defeatedBy: cause });
        await this.defeatEntity(enemy);
    }

    /**
     * Spring the Monster House wave (host/solo only — the scene gates on
     * authority). Spawns onto the house's own tiles from the spawner
     * context; each new enemy fires onReinforcementSpawned so the scene's
     * existing MP announcement (enemyReinforced) replicates it to puppets.
     *
     * Until the wave has landed the loop holds the leader's next turn
     * (`waitForHouseWave`), so the house's Pokémon are in the room before
     * the leader acts again, as in Explorers of Sky.
     */
    async springMonsterHouseWave(houseTiles: GridPosition[]): Promise<void> {
        if (
            this.isPuppet() ||
            !this.spawnerScene ||
            !this.spawnerTiles ||
            !this.spawnerLoader ||
            !this.spawnerPool
        ) {
            return;
        }
        // Started before anything is awaited, so the spawner's placement and
        // species draws still come off the stream at the trigger, as before.
        const landing = EnemySpawner.spawnMonsterHouseWave(
            this.spawnerScene,
            houseTiles,
            this.spawnerTiles,
            this.entityGrid,
            this.spawnerLoader,
            this.spawnerPool,
            this.spawnerOptions,
        ).then(wave => {
            for (const enemy of wave) {
                if (this.addEnemy(enemy)) this.onReinforcementSpawned?.(enemy);
            }
        });
        this.houseWaveLanding = landing;
        try {
            await landing;
        } finally {
            if (this.houseWaveLanding === landing) this.houseWaveLanding = null;
        }
    }

    /**
     * Whether a sprung Monster House's wave is still loading
     * (`springMonsterHouseWave`), which holds the leader's next turn.
     */
    houseWaveLoading(): boolean {
        return this.houseWaveLanding !== null;
    }

    /**
     * Hold the loop until a sprung Monster House's wave has landed, at most
     * `BALANCE.monsterHouseWaveHoldMs`. Past the bound the turn goes on and
     * the wave still lands when its sprites do; a failed load holds nothing.
     */
    private async waitForHouseWave(): Promise<void> {
        const landing = this.houseWaveLanding;
        if (!landing) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const bound = new Promise<void>(resolve => {
            timer = setTimeout(resolve, BALANCE.monsterHouseWaveHoldMs);
        });
        try {
            await Promise.race([landing.catch(() => undefined), bound]);
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Consume a stored two-turn charge: clears the state and returns the
     * auto-fired release action (PP-free — paid on the charge turn).
     */
    private chargedRelease(entity: DungeonEntity): EntityAction | null {
        const release = takeChargedRelease(entity);
        if (!release) return null;
        this.addMessage('dungeon.log.combat.unleashed', {
            name: who(entity),
            move: release.moveName!,
        });
        return release;
    }

    /**
     * Whether `entity` may act this turn (`StatusEngine.canAct`). When its
     * statuses take the turn, a two-turn move it was charging is lost and the
     * log says so: Explorers of Sky's rule, asked where it asks it, as the
     * turn comes (owner 2026-12-30, doc 83 §3.8). The one gate for the leader,
     * a guest, a partner, a wild Pokémon and a boss. The Colosseum has its own
     * (`ColosseumSim.decide`), with the same rule for a bout sealed since.
     */
    private canTakeTurn(entity: DungeonEntity): boolean {
        if (this.statusEngine.canAct(entity, (key, params) => this.addMessage(key, params))) return true;
        if (dropCharge(entity)) this.addMessage('dungeon.log.party.strike-lost', { name: who(entity) });
        return false;
    }

    /**
     * The foes' decisions, before any is carried out. A charging foe fires its
     * stored move instead; one that could not act has lost it by now
     * (`canTakeTurn`). An Encored one is rewritten into its lock (a charged
     * release is exempt: its PP was paid last turn and it is already
     * committed).
     */
    private releaseOrEncore(decided: readonly FoeDecision[]): void {
        for (const foe of decided) {
            foe.action = this.chargedRelease(foe.enemy) ?? this.applyEncore(foe.enemy, foe.action);
        }
    }

    /**
     * Run `strike` with `body`'s aim held, start to end (owner 2026-12-30).
     * Every strike is worked out from the live facing, and the leader is the
     * one body whose player can turn it between two of them: the links of a
     * chain, a second swing, the strikes of a Rollout. Nobody else is held.
     */
    private async holdingAim<T>(body: DungeonEntity, strike: () => Promise<T>): Promise<T> {
        if (body !== this.playerAdapter) return strike();
        const outer = this.playerAdapter.striking;
        this.playerAdapter.striking = true;
        try {
            return await strike();
        } finally {
            this.playerAdapter.striking = outer;
        }
    }

    /**
     * A strike outside its holder's own turn (a sprung trap, Snore's answer,
     * a Dancer's copy). It has an aim of its own, so a holder in the middle
     * of a charge goes back to facing the way it is charging.
     */
    private async strikeOutOfTurn(holder: DungeonEntity, action: EntityAction): Promise<void> {
        await this.holdingAim(holder, async () => {
            const { animation: animDone, hitDelayMs } = this.startSwing(holder, action);
            if (hitDelayMs > 0) await this.delayMs(hitDelayMs);
            await this.playCombatStrikes(holder, action, animDone);
        });
        // The leader's own setter turns its sprite; an AI body's idle does.
        if (faceHeldAim(holder) && holder !== this.playerAdapter) await holder.executeAction({ type: 'wait' }, this);
    }

    /**
     * Register a late-spawned enemy (reinforcements, bossScript add-waves).
     * Returns false, and destroys the body, when the tile was taken between
     * pick and placement, or when the floor ended while its sprite loaded: a
     * halted engine's board has already been torn down, so a body put on it
     * would stand on every later floor.
     */
    addEnemy(enemy: DungeonEntity): boolean {
        if (this.halted) {
            enemy.destroy();
            return false;
        }
        // `claim`: a replicated reinforcement lands on the tile the HOST
        // named, so a teammate mirror sampled onto it must not delete the
        // spawn on this client alone.
        if (!this.entityGrid.claim(enemy)) {
            enemy.destroy();
            return false;
        }
        this.enemies.push(enemy);
        this.ppTracker.initEntity(enemy.id, enemy.moves);
        // Neutralizing Gas first: an arriving holder turns the floor's
        // abilities off, and an arrival beside one has its own off, before
        // any of its entry abilities acts. The weather and terrain the floor
        // began with stay.
        this.announceNeutralizingGas();
        // A Screen Cleaner that walks onto the floor mid-way clears it as
        // one there from the start would (the main series' switch-in), and
        // so do Slow Start, Intrepid Sword, Dauntless Shield and Supersweet
        // Syrup.
        this.applyScreenCleaner([enemy]);
        this.applyFloorEntryAbilities([enemy]);
        this.noteArrivals([enemy]);
        this.store.syncEntities(this.snapshotEntities());
        return true;
    }

    /**
     * Place an enemy the HOST placed (doc 51 §3 C): on its tile when it can
     * be had — a teammate mirror yields it, as in `addEnemy` — and on the
     * nearest free one when a real body holds it. `addEnemy` alone destroyed
     * the copy, so the enemy stood on every screen but this one.
     *
     * The shared state keeps the host's tile; the drift back-stop walks the
     * body onto it once whoever holds it moves off. False only when no tile
     * within reach is free, and then the enemy is destroyed, as `addEnemy`
     * would have.
     */
    addReplicatedEnemy(enemy: DungeonEntity & { warpTo(pos: GridPosition): void }): boolean {
        const occupant = this.entityGrid.getAt(enemy.position);
        if (occupant && occupant.id !== enemy.id && !occupant.isRemotePeer) {
            const free = this.findNearestFreeTile(enemy, enemy.position);
            if (!free) {
                enemy.destroy();
                return false;
            }
            enemy.warpTo(free);
        }
        return this.addEnemy(enemy);
    }

    /**
     * Swap one enemy body for another under the same id (doc 51 §3 — the
     * roster repair's re-species). The old body leaves without the
     * annihilation check `removeEntity` runs: the floor is never one enemy
     * short, even between the two halves, so a boss floor cannot be "won"
     * by a repair. The new body is placed like any replicated one
     * (`addReplicatedEnemy`), on whatever tile it was built for.
     */
    replaceEnemy(
        previous: DungeonEntity,
        next: DungeonEntity & { warpTo(pos: GridPosition): void },
    ): boolean {
        this.entityGrid.remove(previous);
        this.ppTracker.removeEntity(previous.id);
        this.enemies = this.enemies.filter(e => e !== previous);
        this.replicatedMoveAnims.delete(previous.id);
        previous.destroy();
        return this.addReplicatedEnemy(next);
    }

    /**
     * The OTHER half of the travel-speed scale, and the one place it is
     * spelled: a half-speed entity (`travelSpeed` 0.5 — Slow Trap, String
     * Shot) takes its turn every OTHER turn. Above 1 is the sub-rounds
     * below; at 1 everything acts every turn.
     *
     * One predicate for the leader, the allies and the enemies, so "every
     * other turn" cannot mean two different parities depending on who got
     * slowed — and so a fix to one of them can never again be a fix to only
     * one of them.
     */
    private actsThisTurn(entity: DungeonEntity): boolean {
        return (entity.stats.travelSpeed ?? 1) >= 1 || this.store.turnNumber() % 2 === 0;
    }

    /**
     * Speed sub-rounds, Explorers of Sky's rule (owner 2026-12-06, #5790):
     * a sped-up Pokémon gets a FULL extra action per sub-round it qualifies
     * for — a swing, an item, a step — and that holds for the leader, the
     * partners and the enemies alike. Until then a sub-round was movement
     * only: an attack entered there was put off to the normal round, and
     * the attack KEY was dropped outright while its swing still played
     * (Discord, "Agility breaks basic attacks").
     *
     * PMD's order, before the normal round: Quad (4x), Double (2x), Triple
     * (3x). Each sub-round is a small round of its own: the leader's action
     * (when the leader is that fast), then the fast foes decide and step,
     * the fast partners take their turns, the walks play together, traps
     * spring, partner swings land, then foe swings. The world (belly,
     * status clocks, weather) ticks once a turn, after the normal round.
     */
    private static readonly SPEED_SUB_ROUNDS: readonly number[] = [4, 2, 3];

    /**
     * Run this turn's sub-rounds up to the next one the leader acts in, and
     * leave `playerSpeedSlot` on it; the player phase takes that action.
     * With none left, the slot is null and the normal round follows.
     */
    private async advanceSpeedTurn(): Promise<void> {
        this.playerSpeedSlot = null;
        this.speedTurn ??= [...TurnEngine.SPEED_SUB_ROUNDS, 'step'];
        while (this.running && this.speedTurn.length > 0) {
            const subRound = this.speedTurn.shift()!;
            if (this.leaderTakesSubRound(subRound)) {
                this.playerSpeedSlot = subRound;
                return;
            }
            await this.runLeaderlessSubRound(subRound, []);
        }
    }

    /** One sub-round's other bodies, the leader's own walks in its batch. */
    private async runLeaderlessSubRound(subRound: SubRound, walks: Promise<void>[]): Promise<void> {
        if (subRound === 'step') await this.runExtraSteps(walks);
        else await this.runSpeedSubRound(subRound, walks);
    }

    /** Is the leader fast enough for this sub-round, and able to take it? */
    private leaderTakesSubRound(subRound: SubRound): boolean {
        return (
            (subRound === 'step'
                ? this.mayTakeExtraStep(this.playerAdapter)
                : (this.playerAdapter.stats.travelSpeed ?? 1) >= subRound) &&
            this.playerAdapter.stats.hp > 0 &&
            this.pendingExternalTicks.length === 0
        );
    }

    /**
     * The leader's sub-round action is resolved: the rest of that sub-round
     * runs, the leader's walk (and a swapped partner's) in its batch.
     */
    private async finishSpeedSubRound(playerAction: EntityAction, swapWalk?: Promise<void>): Promise<void> {
        const subRound = this.playerSpeedSlot!;
        this.playerSpeedSlot = null;
        if (playerAction.type === 'attack') this.attackedInSpeedSlot = true;
        const walks: Promise<void>[] = [];
        if (playerAction.type === 'move') walks.push(this.playerAdapter.executeAction(playerAction, this));
        if (swapWalk) walks.push(swapWalk);
        await this.runLeaderlessSubRound(subRound, walks);
    }

    /**
     * A world tick's sub-rounds in co-op (`requestExternalTick`): partners
     * and, on the floor host, foes. The players' own extra actions are
     * their round allowance there (doc 10 §3), so none of them is asked.
     */
    private async processSpeedSubRounds(): Promise<void> {
        for (const threshold of TurnEngine.SPEED_SUB_ROUNDS) {
            if (!this.running) break;
            await this.runSpeedSubRound(threshold, []);
        }
        if (this.running) await this.runExtraSteps([]);
    }

    /** Is a foe of a stronger species near this Nimble Stepper (doc 112)? False for everybody else. */
    private strongerFoeNear(entity: DungeonEntity): boolean {
        return iqExtraStep(entity, () => this.bodiesNear(entity));
    }

    private bodiesNear(entity: DungeonEntity): DungeonEntity[] {
        return this.entityGrid.getEntitiesInRange(entity.position, BALANCE.lastIqSkills.nimbleStepperTiles);
    }

    /**
     * Nimble Stepper (doc 112): may this body take its one extra step now? It
     * comes before the turn's own action, on a turn the body has, while no
     * status holds its feet or may take the turn, and no charge is waiting.
     */
    private mayTakeExtraStep(entity: DungeonEntity): boolean {
        return (
            entity.stats.hp > 0 &&
            !entity.stats.charging &&
            this.strongerFoeNear(entity) &&
            this.actsThisTurn(entity) &&
            !mayLoseTurn(entity) &&
            walkBlocker(entity) === null
        );
    }

    /** Tell the leader of its extra step, once a floor. */
    private sayExtraStep(): void {
        if (this.extraStepSaid) return;
        this.extraStepSaid = true;
        this.addMessage('dungeon.log.iq.nimble-stepper', { name: who(this.playerAdapter) });
    }

    /**
     * The travel speed the leader's action goes to the party with, which is
     * how many actions the round has room for (`clampAllowance`): two from
     * Nimble Stepper's extra step on, so every game on the floor counts it the
     * way it counts a sped-up player's first action. A leader already at
     * double speed gains nothing: two is the most a round takes from anybody.
     */
    actionSpeed(): number {
        const level = this.playerAdapter.stats.travelSpeed ?? 1;
        return this.extraStepTaken ? Math.max(2, level) : level;
    }

    /**
     * The partners' extra steps (Nimble Stepper), `walks` the leader's own in
     * the same batch. A partner that would rather do anything but step keeps
     * it for its turn. One the leader just swapped with has had its step.
     */
    private async runExtraSteps(walks: Promise<void>[]): Promise<void> {
        const squad = alliesFrontToBack(this.getAllAllies(), this.playerAdapter.position).filter(
            ally => !ally.isRemotePeer && this.mayTakeExtraStep(ally),
        );
        const steppers = squad.filter(ally => !this.swappedAllies.has(ally.id));
        for (const ally of squad) this.swappedAllies.delete(ally.id);
        if (steppers.length === 0 && walks.length === 0) return;
        const movement = [...walks];
        this.store.setPhase('ally');
        for (const ally of steppers) {
            this.syncExclusiveGrants();
            const action = await this.decideEntityAction(ally);
            if (action?.type !== 'move') continue;
            await this.carryOutEntityAction(ally, action, walk => movement.push(walk));
        }
        if (movement.length > 0) await this.awaitAnimation(Promise.all(movement), 'extra-step-batch');
        await this.drainTrapSteps();
        if (this.running && !(await this.settleFaints())) return;
        this.settleIdle([]);
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Everyone but the leader who is fast enough for `threshold`, one full
     * action each, the normal round's phases in the normal round's order.
     * `walks` are the leader's own animations to play in the same batch.
     * Then the quick actions Prankster and Triage earned in it
     * (`runQuickActions`).
     */
    private async runSpeedSubRound(threshold: number, walks: Promise<void>[]): Promise<void> {
        const fast = (entity: DungeonEntity) =>
            (entity.stats.travelSpeed ?? 1) >= threshold && entity.stats.hp > 0;
        if (await this.runSubRound(fast, walks, false)) await this.runQuickActions();
    }

    /**
     * Prankster and Triage (#6486): every partner and foe whose quick move
     * earned it one more action this turn (`noteQuickMove`) takes it now,
     * in a round of its own run as a speed sub-round, since one more speed
     * level is what the quick move stands for. The leader takes its own in
     * the player phase, so it is never here. Nobody earns a second one in
     * the same turn (`quickSpent`), so this never runs twice in a row.
     */
    private async runQuickActions(): Promise<void> {
        const leaderId = this.playerAdapter.id;
        const quick = new Set([...this.quickEarned].filter(id => id !== leaderId));
        if (quick.size === 0) return;
        for (const id of quick) this.quickEarned.delete(id);
        await this.runSubRound(entity => quick.has(entity.id) && entity.stats.hp > 0, [], true);
    }

    /**
     * One sub-round: every body but the leader that `fast` admits takes one
     * full action, the normal round's phases in the normal round's order.
     * A quick round (`runQuickActions`) leaves a swapped partner's claim on
     * its next action alone. False when the run ended in it.
     */
    private async runSubRound(
        fast: (entity: DungeonEntity) => boolean,
        walks: Promise<void>[],
        quickRound: boolean,
    ): Promise<boolean> {
        const fastEnemies = this.isPuppet()
            ? []
            : this.getSortedEnemies().filter(enemy => fast(enemy) && !enemy.isPassive);
        const fastSquad = alliesFrontToBack(this.getAllAllies(), this.playerAdapter.position).filter(
            ally => fast(ally) && !ally.isRemotePeer,
        );
        // A partner the leader swapped with spent its next action on that
        // walk: this sub-round's, when it is fast enough to have one.
        const fastAllies = fastSquad.filter(ally => !this.swappedAllies.has(ally.id));
        if (!quickRound) for (const ally of fastSquad) this.swappedAllies.delete(ally.id);
        if (fastEnemies.length === 0 && fastAllies.length === 0 && walks.length === 0) return this.running;

        const movementPromises = [...walks];

        // Foes decide on the board as it stands, every other foe's tile
        // claimed (only the fast ones move), and commit their steps.
        this.store.setPhase('enemy');
        const enemyActions = fastEnemies.length > 0
            ? await this.tracked('speed-enemy-decide', () => this.decideEnemyActions(fastEnemies, this.enemies))
            : [];
        this.releaseOrEncore(enemyActions);
        for (const { enemy, action, oldPos } of enemyActions) {
            if (action.type !== 'move' && action.type !== 'wait') continue;
            if (action.type === 'move' && action.targetPosition) {
                this.entityGrid.moveEntity(enemy, oldPos, action.targetPosition);
                this.applyTerrainHazard(enemy, action.targetPosition);
                this.queueTrapStep(enemy, action.targetPosition);
                this.onEnemyActed?.(enemy, action);
            }
            movementPromises.push(enemy.executeAction(action, this));
        }

        // Partners: a whole turn each, their swings queued behind the walks.
        const allyAttacks: (() => Promise<void>)[] = [];
        const lateAllyAttacks: (() => Promise<void>)[] = [];
        this.store.setPhase('ally');
        for (const ally of fastAllies) {
            if (!this.running) break;
            await this.tracked(`speed-ally-turn:${ally.id}`, () => this.processEntity(ally, {
                deferMoveAnim: anim => movementPromises.push(anim),
                deferAttack: (run, last) => (last ? lateAllyAttacks : allyAttacks).push(run),
            }));
        }

        if (movementPromises.length > 0) {
            await this.awaitAnimation(Promise.all(movementPromises), 'speed-movement-batch');
        }
        await this.drainTrapSteps();

        if (allyAttacks.length > 0) await this.runPartnerAttacks('speed-ally-attack', allyAttacks);
        // As the normal round: what the partners' blows and the walk's traps
        // felled goes down before the foes swing (`settleFaints`).
        if (this.running && !(await this.settleFaints())) return false;

        this.store.setPhase('enemy');
        const attackers = enemyActions.filter(ea => ea.action.type === 'attack');
        const lateEnemies = attackers.filter(ea => abilityActsLast(ea.enemy, ea.action.moveName));
        let fought = true;
        for (const { enemy, action } of attackers) {
            if (!this.running) break;
            if (lateEnemies.some(late => late.enemy === enemy) || enemy.stats.hp <= 0) continue;
            if (!(await this.runEnemyAttack(enemy, action))) { fought = false; break; }
        }
        if (fought && this.running) fought = await this.runLateSwings(lateAllyAttacks, lateEnemies);
        this.settleIdle(fastEnemies);

        this.store.syncEntities(this.snapshotEntities());
        return fought && this.running;
    }

    /**
     * End of a round or a speed sub-round: every living body that may have
     * walked goes back to idle once its walk cycle ends (`returnToIdle`),
     * the given foes and every partner of this client. A partner's walk does
     * not idle on landing (a trailing partner walks on with the leader), and
     * with nothing settling it, a partner that took one step kept walking on
     * the spot until the player acted again (Discord report 2026-12-19). A
     * peer's mirror is its own client's to animate (FloorSync). While the
     * leader is in a step the party walks on, so nobody idles until he stops.
     */
    private settleIdle(enemies: readonly DungeonEntity[]): void {
        // His landing frame, drawn past the tile, is the one between two
        // steps of a held direction (`landingOvershoot`).
        const walkingOn = () =>
            this.playerAdapter.currentStep?.() != null || this.playerAdapter.landingOvershoot?.() != null;
        for (const enemy of enemies) {
            if (enemy.stats.hp > 0) enemy.returnToIdle?.(walkingOn);
        }
        for (const ally of this.entityGrid.getAllAllies()) {
            if (ally.isRemotePeer || ally.stats.hp <= 0) continue;
            ally.returnToIdle?.(walkingOn);
        }
    }

    /**
     * Stall and Mycelium Might (#6486): the swings put off to the end of
     * their round (`abilityActsLast`), the partners' first and then the
     * foes', as the round itself orders them. False when the run ended.
     */
    private async runLateSwings(
        allyAttacks: readonly (() => Promise<void>)[],
        enemyAttacks: readonly { enemy: DungeonEntity; action: EntityAction }[],
    ): Promise<boolean> {
        if (allyAttacks.length > 0) {
            this.store.setPhase('ally');
            await this.runPartnerAttacks('late-ally-attack', allyAttacks);
            if (!this.running) return false;
            this.store.setPhase('enemy');
            if (this.running && !(await this.settleFaints())) return false;
        }
        for (const { enemy, action } of enemyAttacks) {
            if (!this.running) return false;
            if (enemy.stats.hp <= 0) continue;
            if (!(await this.runEnemyAttack(enemy, action))) return false;
        }
        return this.running;
    }

    /**
     * Link flags per party member (doc 30 §1.6), keyed by entity id —
     * `[i] === true` means that member's move slot i chains into slot i+1.
     *
     * A link belongs to the Pokémon's OWN moveset (owner, 2026-12-06), not
     * to whoever leads: the leader and every party ally hold their own, so
     * a leader/partner swap moves nothing and a partner's chain is its own
     * to fire. The scene seeds each member on floor entry (the floor carry,
     * else the roster entry, `setMoveLinks`), the ground menu edits them
     * (`toggleMoveLink`, `moveMoveSlot`), and the scene reads them back out
     * (`getMoveLinks`) when the run persists.
     *
     * Kept raw and normalized on every read against the member's live
     * moveset, so a move appended since (a level-up, a TM) arrives unlinked
     * and a shrunk moveset never indexes into nothing. Foes, escorts and a
     * teammate's mirror hold none (`holdsMoveLinks`): linking is something a
     * player arranges in a menu, and none of them has one.
     */
    private readonly moveLinksById = new Map<string, boolean[]>();

    /**
     * Can this body hold links? The leader, and the player's own AI party
     * allies (the bodies `takesMoveSwitches` accepts: never an escort, a
     * decoy or a co-op teammate's mirror).
     */
    private holdsMoveLinks(entity: DungeonEntity | undefined): entity is DungeonEntity {
        if (!entity) return false;
        return entity === this.playerAdapter || takesMoveSwitches(entity);
    }

    /** The member links are read against, or undefined for a body that holds none. */
    private linkHolder(entityId: string): DungeonEntity | undefined {
        if (entityId === this.playerAdapter.id) return this.playerAdapter;
        const entity = this.getEntitiesById(entityId);
        return this.holdsMoveLinks(entity) ? entity : undefined;
    }

    /**
     * Seed a member's link flags (the scene, on floor entry). Stored as
     * given and normalized on read, so a body that has not reached the grid
     * yet can be seeded too.
     */
    setMoveLinks(entityId: string, links: readonly boolean[] | undefined): void {
        this.moveLinksById.set(entityId, [...(links ?? [])]);
    }

    /**
     * A member's live link flags, normalized against its current moveset;
     * the leader's when no id is given. A body that holds no links reads
     * as an all-unlinked list.
     */
    getMoveLinks(entityId: string = this.playerAdapter.id): boolean[] {
        const holder = this.linkHolder(entityId);
        return normalizeMoveLinks(holder?.moves ?? [], holder ? this.moveLinksById.get(entityId) : undefined);
    }

    /**
     * Flip the link between move slot `index` and the one after it on a
     * member's moveset (the leader's by default), and push the new state to
     * the HUD. Returns the flags actually stored — an illegal link (past
     * the end, or over `BALANCE.maxLinkedMoves`) is refused by
     * `toggleMoveLink` and comes back unchanged, and so does any ask about
     * a body that holds no links.
     *
     * ## The Link Box (owner, 2026-09-22)
     *
     * A link made in a dungeon costs one Link Box per LINK OPERATION — the
     * gap is what the player toggles, so a three-move chain is two gaps and
     * two boxes, whichever member's moves they are. The box leaves the bag
     * HERE and only here, for the same reason the Key does in
     * `offerSealedStairs`: the menu can only grey a row out from the bag as
     * it was when the page opened, and a Sticky trap or a full-bag swap can
     * have spent the last one since. Charging on the ASK would also charge
     * for a link the cap refuses, which is why the pure toggle runs first
     * and the spend is decided by what it actually changed.
     *
     * Breaking a link never costs anything, and a refused spend leaves the
     * flags exactly as they were.
     */
    toggleMoveLink(index: number, entityId: string = this.playerAdapter.id): boolean[] {
        const holder = this.linkHolder(entityId);
        const before = this.getMoveLinks(entityId);
        if (!holder) return before;
        const after = toggleMoveLink(holder.moves, before, index);
        const linking = after[index] === true && before[index] !== true;
        if (linking && linkBoxRequiredAt('dungeon')) {
            const item = linkBoxName();
            if (this.store.removeFromInventory(LINK_BOX_ITEM_ID, 1) <= 0) {
                this.addMessage('dungeon.log.move.link-no-box', { item: indefiniteItem(LINK_BOX_ITEM_ID) });
                this.moveLinksById.set(entityId, before);
                return before;
            }
            this.addMessage('dungeon.log.move.link-box-spent', {
                item,
                first: holder.moves[index],
                second: holder.moves[index + 1],
            });
        }
        this.moveLinksById.set(entityId, after);
        this.store.syncEntities(this.snapshotEntities());
        return [...after];
    }

    /**
     * Step a member's move in slot `index` (the leader's by default) one
     * place up (-1) or down (+1) (owner, 2026-12-04: links only join
     * neighboring moves, so a player who wants slots 1 and 4 linked has to
     * bring them together first).
     *
     * `moveSlot` decides the new order: the slot's whole linked chain moves
     * as one block, and a move stepping past a chain jumps all of it, so a
     * link the player paid a Link Box for is never broken. The moveset, its
     * PP (`PPTracker.reorder`) and its links change together, then the HUD
     * hears it in the same sync, so the move cards and their 1-4 keys follow
     * at once. Free, and no turn: like arranging links, it is menu work.
     *
     * A partner's switched-off moves need nothing: they are kept by move
     * NAME (`ally-move-switch.ts`), so they follow their move.
     * Returns where the moved slot landed, or null for a refused step (the
     * end of the list, or a body that holds no links), which changes
     * nothing.
     */
    moveMoveSlot(index: number, step: -1 | 1, entityId: string = this.playerAdapter.id): number | null {
        const holder = this.linkHolder(entityId);
        if (!holder) return null;
        const moved = moveSlot(holder.moves, this.getMoveLinks(entityId), undefined, index, step);
        if (!moved) return null;
        holder.moves = moved.moves;
        this.ppTracker.reorder(holder.id, moved.order);
        this.moveLinksById.set(entityId, moved.links);
        this.store.syncEntities(this.snapshotEntities());
        return moved.to;
    }

    /**
     * Link ANY two of a member's moves (Discord feedback 2026-12-04, owner
     * 2026-12-10): `first` fires first, `second` right after it.
     *
     * `joinMoves` decides the new order: when the two are not neighbors,
     * the second move's chain moves, as one block, to sit directly under the
     * first move's chain, and the gap between them is linked. That is one
     * link more than before and no link broken, so it costs what
     * `toggleMoveLink` costs for one gap: a Link Box in a dungeon, spent
     * here and only after the join is known to be legal (a refused join
     * spends nothing and moves nothing).
     *
     * The moveset, its PP and its links change together, then the HUD hears
     * it in one sync, like `moveMoveSlot`; the log says where the second
     * move went when it had to move. Free of turns.
     *
     * Returns where the first and second move now sit, or null for a refusal
     * (`joinRefusal`, no Link Box, or a body that holds no links).
     */
    linkMoves(
        first: number,
        second: number,
        entityId: string = this.playerAdapter.id,
    ): { firstAt: number; secondAt: number } | null {
        const holder = this.linkHolder(entityId);
        if (!holder) return null;
        const joined = joinMoves(holder.moves, this.getMoveLinks(entityId), undefined, first, second);
        if (!joined) return null;
        const firstName = holder.moves[first];
        const secondName = holder.moves[second];
        if (linkBoxRequiredAt('dungeon')) {
            if (this.store.removeFromInventory(LINK_BOX_ITEM_ID, 1) <= 0) {
                this.addMessage('dungeon.log.move.link-no-box', { item: indefiniteItem(LINK_BOX_ITEM_ID) });
                return null;
            }
        }
        holder.moves = joined.moves;
        this.ppTracker.reorder(holder.id, joined.order);
        this.moveLinksById.set(entityId, joined.links);
        if (joined.reordered) {
            this.addMessage('dungeon.log.move.link-moved', {
                first: firstName,
                second: secondName,
                slot: joined.to + 1,
            });
        }
        if (linkBoxRequiredAt('dungeon')) {
            this.addMessage('dungeon.log.move.link-box-spent', {
                item: linkBoxName(),
                first: joined.moves[joined.gap],
                second: joined.moves[joined.gap + 1],
            });
        }
        this.store.syncEntities(this.snapshotEntities());
        return { firstAt: joined.firstAt, secondAt: joined.to };
    }

    /**
     * Teach a party body a move it chose from a tutor (doc 97 §3: the Pit's
     * relearner), over `forget` when its four slots are full.
     *
     * A free slot always takes it, whatever `forget` says, as in every other
     * way of learning a move here; the new slot arrives unlinked
     * (`linksAfterAppend`). A replaced slot is overwritten IN PLACE, so the
     * links stay on their gaps. Either way the new move starts at full PP
     * with the team's rank in it (`moveRankPpBonus`) and no other slot's PP
     * moves.
     *
     * Only the live body of the leader or of the player's own party ally
     * (`holdsMoveLinks`): never a teammate's mirror, an escort or a foe, and
     * never a body from a floor this engine does not run. False, and nothing
     * changed, for any other body, a move it knows, and a full moveset with
     * no move of its own named to forget.
     *
     * Whether the move is for sale, and its price, are the caller's
     * (`buyTutorMove`, `pit-tutor.ts`). `onMoveTaught` is NOT raised: it
     * quicksaves, and the Poké has not been taken yet.
     */
    teachPartyMove(member: DungeonEntity, move: string, forget: string | null): boolean {
        if (this.linkHolder(member.id) !== member) return false;
        if (member.moves.includes(move)) return false;
        const ppBonus = moveRankPpBonus(member, move);
        if (member.moves.length < MAX_MOVES) {
            const links = this.getMoveLinks(member.id);
            member.moves.push(move);
            this.ppTracker.addMove(member.id, move, ppBonus);
            this.moveLinksById.set(member.id, linksAfterAppend(member.moves, links));
            this.addMessage('dungeon.log.move.learned', { name: who(member), move });
        } else {
            const slot = forget === null ? -1 : member.moves.indexOf(forget);
            if (forget === null || slot === -1) return false;
            member.moves[slot] = move;
            this.ppTracker.replaceMove(member.id, forget, move, ppBonus);
            this.addMessage('dungeon.log.move.replaced', { name: who(member), forgot: forget, move });
        }
        // The quick-attack binding follows slot 1, as on floor entry.
        if (member === this.playerAdapter) this.playerAdapter.defaultMoveName = member.moves[0];
        this.store.syncEntities(this.snapshotEntities());
        return true;
    }

    /**
     * The chain a cast fires, as move names — the picked move alone unless
     * linking is on AND the slot it came from chains forward. The leader's
     * by default; a partner's turn asks for its own
     * (`performLinkedEntityAttack`).
     *
     * Derived HERE rather than carried on the action on purpose: every route
     * into a cast (the ground menu, the move wheel, a menu action parked
     * through an MP world tick) has to fire the same chain, and the only
     * thing all of them agree on is the move's name.
     */
    private linkedChainFor(action: EntityAction, attacker: DungeonEntity = this.playerAdapter): string[] {
        // A charged release is the second half of a turn that was already
        // spent, and the regular attack is not a move — neither chains.
        if (!action.moveName || action.chargedRelease) {
            return action.moveName ? [action.moveName] : [];
        }
        // Gorilla Tactics holds its user to one move, so nothing goes off behind it.
        if (!BALANCE.linkedMovesEnabled || !this.holdsMoveLinks(attacker) || abilityKeepsFirstMove(attacker)) return [action.moveName];
        return chainForMove(attacker.moves, this.getMoveLinks(attacker.id), action.moveName);
    }

    /**
     * `linkedChainFor`, less every later link that has no PP (`chainWithPp`):
     * what this cast fires, and what its tax, its line in the log and its
     * belly go by. Ask it before the cast pays: a move whose last point this
     * very cast spends is in it.
     */
    private castableChainFor(action: EntityAction, attacker: DungeonEntity = this.playerAdapter): string[] {
        return chainWithPp(
            this.linkedChainFor(action, attacker),
            move => this.ppTracker.canUseMove(attacker.id, move),
        );
    }

    /**
     * Spend the player's turn on a cast — one move, or the whole linked
     * chain it heads (doc 30 §1.6).
     *
     * What a chain does NOT change is as much the point as what it does: it
     * is still one turn, it still mirrors to the party as ONE intent (the
     * caller's single `onPlayerActionCommitted`, so MP round accounting sees
     * one action), and each move in it still goes through
     * `executeAttackStrike` — so PP, seals, Taunt, Struggle, PP Saver and
     * the friendly-fire report are the ordinary ones, per move, in order.
     *
     * The chain stops early when the leader goes down mid-way (a linked
     * Explosion, recoil, a Counter) or the engine is torn down under it. It
     * deliberately does NOT stop when a move misses or a target faints: EoS
     * fires the whole link and so do we, which is what makes the accuracy
     * tax a real cost rather than a formality.
     *
     * A later link with no PP is not part of the cast (`castableChainFor`):
     * no swing, no tax, no place in the chain's line. A dry FIRST move is
     * refused, and nothing behind it fires.
     *
     * What it adds is belly: the moves that went off are counted
     * (`linkedChainCast`) and the next personal tick charges +1, +2 or +4
     * for 2, 3 or 4 of them (`BALANCE.linkedChainBelly`, Explorers of Sky,
     * #6317). Only the leader's chain: a partner's costs nothing.
     *
     * Resolves to whether the head of the chain was cast (see
     * `executeAttackStrike`), which is what a weather double-strike repeats.
     */
    private async executeLinkedChain(playerAction: EntityAction): Promise<boolean> {
        const chain = this.castableChainFor(playerAction);
        if (chain.length <= 1) {
            return this.executeAttackStrike(playerAction, true);
        }

        const scale = linkAccuracyScale(chain.length);
        this.addMessage('dungeon.log.move.linked-chain', {
            name: who(this.playerAdapter),
            chain: chain.join(' → '),
        });
        let headCast = false;
        let castCount = 0;
        for (let step = 0; step < chain.length; step++) {
            if (!this.running || this.playerAdapter.stats.hp <= 0) break;
            // Emptied by the casts before it: skipped before it can swing.
            if (step > 0 && !this.ppTracker.canUseMove(this.playerAdapter.id, chain[step])) continue;
            // The first cast rides the animation the prompt already started;
            // each later one re-arms its own, so a three-link plays three
            // swings instead of one swing and two silent resolutions.
            if (step > 0) this.playerAdapter.beginChainedAttack(chain[step]);
            const cast = await this.executeAttackStrike(
                { ...playerAction, moveName: chain[step], accuracyScale: scale },
                true,
                false,
                step > 0,
            );
            if (step === 0) headCast = cast;
            if (cast) castCount++;
        }
        // The chain's belly (`BALANCE.linkedChainBelly`) is charged by the
        // next personal tick, by the moves that went off: a chain cut short
        // costs less, as in Explorers of Sky.
        this.linkedChainCast = castCount;
        return headCast;
    }

    /**
     * The leader's attack on a host-combat floor, as a non-host (doc 55 §4.4).
     * The swing is predicted; the outcome is not.
     *
     * What is the owner's is decided here, at decision time, exactly as the
     * local branch decides it: a seal, Taunt or fright refuses the cast, and
     * PP is spent — for every move a linked chain will cast, since the host
     * resolves the whole chain. A later link with no PP is not one of them,
     * and the strike says which are (`paidMoves`), because the sheet's PP is
     * what is left AFTER paying: 0 there is a dry move or a last point just
     * spent. Then the `strike` goes out (`onHostStrike`),
     * the swing plays on, and at its hit frame the move's particles play
     * along the tiles it reaches (`predictStrikeVfx`) with no number and no
     * HP change. The number, the sound, the blinks, the log and our own self
     * effects are the scene's to draw when the host's answer is in.
     *
     * A confused leader predicts nothing (`deferredSwing`): the host rolls
     * the direction and the scene plays every swing from its answer.
     *
     * Struggle goes to the floor host as the regular attack: it is this
     * engine's own special case (`applyStruggleDamage`), not a cast the
     * host's resolver makes, and a leader with no PP left swings the way the
     * spacebar does.
     *
     * Returns whether the turn reached the wire. A cast refused here did
     * not, and mirrors as an ordinary spent attack, like the local branch's.
     */
    private async executeHostStrike(
        playerAction: EntityAction,
        send: (strike: HostStrikeRequest) => HostStrikeTicket | null,
    ): Promise<boolean> {
        const adapter = this.playerAdapter;
        const animDone = adapter.executeAction(playerAction, this);
        let action = playerAction;
        let struggle = false;
        const moveName = playerAction.moveName;
        // Read before anything is paid: what this cast fires.
        const chain = this.castableChainFor(playerAction);
        if (moveName) {
            const shut = this.castRefusal(adapter, moveName);
            let refused = true;
            if (shut) {
                this.addMessage(shut.key, shut.params);
            } else if (this.mustStruggle(adapter, playerAction)) {
                this.addMessage('dungeon.log.move.struggle', { name: who(adapter) });
                action = { ...playerAction, moveName: undefined };
                struggle = true;
                refused = false;
            } else if (!playerAction.chargedRelease && !this.ppTracker.canUseMove(adapter.id, moveName)) {
                this.addMessage('dungeon.log.move.no-pp', { move: moveName });
            } else {
                refused = false;
                if (!playerAction.chargedRelease) {
                    this.spendChainPp(chain);
                    // The host resolves the chain; its belly is ours, paid
                    // for every link we spend PP on (`linkedChainBelly`).
                    this.linkedChainCast = chain.length;
                }
                // The move this cast leaves as our last, owner-local as the
                // gate that reads it (Torment, Blood Moon's repeat lockout):
                // the host records it on its mirror, which never comes back.
                // A chain's last link is the last move it casts.
                adapter.stats.lastMoveUsed = chain.at(-1) ?? moveName;
            }
            if (refused) {
                await this.awaitAnimation(animDone, 'player-attack');
                return false;
            }
        }

        const deferred = action.deferredSwing === true;
        const direction = action.direction ?? adapter.direction;
        const from = { ...adapter.position };
        const hitDelayMs = Math.round(adapter.getAttackHitDelayMs?.() ?? 0);
        const vfx = deferred ? [] : predictStrikeVfx(adapter, action, this);
        const ticket = send({
            action: { ...action, direction },
            sheet: combatSheetOf(adapter, {
                moveLinks: this.getMoveLinks(),
                charging: action.chargedRelease ? moveName : undefined,
                movePp: this.ppTracker.getMoveSlotsForEntity(adapter.id),
                belly: this.store.belly(),
                statsRose: this.statsRoseThisTurn(adapter),
            }),
            hitDelayMs,
            animMs: Math.round(adapter.getAttackAnimMs?.() ?? 0),
            vfx,
            deferred,
            ...(struggle ? { struggle } : {}),
            ...(!struggle && this.linkedChainFor(playerAction).length > 1 ? { paidMoves: chain } : {}),
        });
        // Last Resort's record, ours as `lastMoveUsed` is, every link of the
        // chain we paid for. After the sheet, which tells the host what was
        // used BEFORE this strike: the host adds each link as it casts it.
        if (moveName && !struggle) {
            for (const link of new Set([moveName, ...chain])) noteMoveUsed(adapter, link);
        }
        if (!ticket) {
            this.addMessage('dungeon.log.party.strike-lost', { name: who(adapter) });
            await this.awaitAnimation(animDone, 'player-attack');
            return true;
        }
        if (!deferred) {
            if (hitDelayMs > 0) await this.delayMs(hitDelayMs);
            emitMoveVfx(vfx, direction);
        }
        const landed = await ticket.settled;
        if (landed && !action.moveName && !struggle) {
            this.findTrapAt(this.attackedTile(deferred ? ticket.swungTo() : direction, from));
        }
        await this.awaitAnimation(animDone, 'player-attack');
        if (landed && moveName && !struggle) {
            // Owner-local, as in the local branch: the floor's weather flips
            // on every screen from its own copy of the event. A Struggle cast
            // nothing: the move picked never went off.
            this.checkWeatherMove(moveName);
        }
        this.store.syncEntities(this.snapshotEntities());
        if (adapter.stats.hp <= 0) await this.handlePlayerDown();
        return true;
    }

    /**
     * PP for a cast the floor host resolves (doc 55 §4.1: PP is the owner's,
     * spent at decision time) — one per move of `chain` (`castableChainFor`),
     * each with its own PP Saver chance, as the local branch spends them
     * strike by strike.
     */
    private spendChainPp(chain: readonly string[]): void {
        const adapter = this.playerAdapter;
        for (const link of chain) {
            if (!iqPpSaver(adapter) || gameplayRng() >= PP_SAVER_CHANCE) {
                this.ppTracker.deductPP(adapter.id, link);
            }
        }
    }

    /**
     * Resolve one player attack strike (animation → hit-frame → damage/effects).
     * Factored out of the player-attack branch so `executeExtraSwing` can
     * replay it for a bonus hit. `deductPp` is false on Extra/Quick Striker's
     * repeat of the regular attack (which costs nothing anyway) and on a
     * weather double-strike's repeat. `repeat` marks that repeat: it is the
     * same use of the move as the cast before it (Discord 2026-12-09, owner
     * 2026-12-10: Mystery Dungeon spends a move's PP once per use), so it
     * neither pays nor asks for PP, and the cast that just spent the last
     * point still strikes twice. The caller mirrors the intent to peers only
     * once (the extra hit's enemy damage reconciles through the
     * ENTITY_DAMAGED → reportEnemyDamage path). `laterLink` marks a linked
     * chain's moves after the first: whether the leader must Struggle was
     * settled by the first one, so an Encored move that spent its last point
     * there does not turn the rest of its chain into Struggles.
     *
     * Resolves to whether the strike went off: the regular attack or a cast
     * move, not a cast a seal, a lock, Struggle or empty PP turned away.
     */
    private async executeAttackStrike(
        playerAction: EntityAction,
        deductPp: boolean,
        repeat = false,
        laterLink = false,
    ): Promise<boolean> {
        let cast = false;
        // Start attack animation (don't await — resolve combat at hitFrame)
        const animDone = this.playerAdapter.executeAction(playerAction, this);
        let animationHandled = false;
        const isBasicAttack = !playerAction.moveName;

        // Wait until the attacker's hitFrame (moment of impact)
        const hitDelay = this.playerAdapter.getAttackHitDelayMs?.() ?? 0;
        if (hitDelay > 0) {
            await this.delayMs(hitDelay);
        }

        if (isBasicAttack) {
            // Regular attack (spacebar): the SAME resolution path as any
            // move — it just costs no PP and resolves typeless (see
            // CombatResolver.resolve). It used to run its own
            // `basicAttackBase + (ATK - DEF)` formula and its own removal,
            // which is why it granted no XP (never reached defeatEntity),
            // barely read the target's defenses, and scaled without limit:
            // ATK - DEF is linear and uncapped, so past ~Lv30 the free
            // spacebar out-damaged the real moves it was meant to be a
            // fallback for.
            const inFront = this.attackedTile(playerAction.direction ?? this.playerAdapter.direction);
            const strikes = this.playCombatStrikes(this.playerAdapter, playerAction, animDone, results => {
                this.reportEnemyEffects(results);
                this.reportPeerFriendlyFire(this.playerAdapter, results, undefined);
            });
            // The strike resolved in that call, at the hit frame, and what
            // follows is its flashes and faints: the trap is found now, and
            // its line comes after the attack's own.
            this.findTrapAt(inFront);
            await strikes;
            animationHandled = true;
            cast = true;
        } else {
            const moveName = playerAction.moveName!;
            // Taunt and Terrified both refuse the cast by CATEGORY, and both
            // say so by name the way the seal does — the leader has to be
            // told WHICH rule ate the turn, and "you fell for the taunt" for
            // a Pokémon that is frightened is worse than silence.
            // `canEntityUseMove` merges the two because every gate downstream
            // only needs a yes or a no; this is the one place that needs to
            // know which. Torment, Disable and Heal Block refuse here the same
            // way (dungeon moves 2/2), each by name (`castRefusal`); the
            // menus already gray those slots and say why.
            const shut = this.castRefusal(this.playerAdapter, moveName);
            if (shut) {
                this.refuseMirroredCast();
                this.addMessage(shut.key, shut.params);
            } else if (!repeat && !laterLink && this.mustStruggle(this.playerAdapter, playerAction)) {
                this.refuseMirroredCast();
                this.addMessage('dungeon.log.move.struggle', {
                    name: who(this.playerAdapter),
                });
                // Struggle goes out as the regular attack, as it goes to the
                // floor host (`executeHostStrike`): the move picked never
                // went off, so no screen sets its weather. `struggle` keeps it
                // a move for EXP (owner 2026-12-07).
                const struggleResults = this.resolveMirrored(
                    this.playerAdapter,
                    { ...playerAction, moveName: undefined },
                    () => this.applyStruggleDamage(this.playerAdapter, playerAction),
                    true,
                );
                // Struggle is a move for EXP (owner 2026-12-07): what it hurt
                // pays in full.
                this.markMixedDamage(struggleResults);
                await this.tracked('defeat', () => this.handleDefeatedEntities(struggleResults, this.playerAdapter));
            } else if (
                !repeat &&
                !playerAction.chargedRelease &&
                !this.ppTracker.canUseMove(this.playerAdapter.id, moveName)
            ) {
                this.refuseMirroredCast();
                this.addMessage('dungeon.log.move.no-pp', { move: moveName });
            } else {
                // PP Saver IQ skill: a chance the move costs no PP. RNG only
                // drawn when the skill is active (owner-local). A charged
                // release paid its PP on the charge turn.
                if (
                    deductPp &&
                    !playerAction.chargedRelease &&
                    (!iqPpSaver(this.playerAdapter) || gameplayRng() >= PP_SAVER_CHANCE)
                ) {
                    this.ppTracker.deductPP(this.playerAdapter.id, moveName);
                }
                await this.playCombatStrikes(this.playerAdapter, playerAction, animDone, results => {
                    this.reportEnemyEffects(results);
                    this.reportPeerFriendlyFire(this.playerAdapter, results, moveName);
                }, repeat);
                animationHandled = true;
                cast = true;
                if (deductPp && !repeat) this.noteQuickMove(this.playerAdapter, moveName);
                // Only a cast that went off sets the floor's weather or
                // condition: a seal, a lock, Struggle or empty PP turns the
                // move away, and the sky stays as it was. A weather
                // ability's repeat is the same use, and sets it again.
                this.checkWeatherMove(moveName);
            }
        }

        // Wait for attack animation to finish if it hasn't already
        if (!animationHandled) await this.awaitAnimation(animDone, 'player-attack');

        // Self-KO (Explosion, recoil): resolve the down NOW — the round
        // loop's own checks only fire on enemy-inflicted faints, and a solo
        // 0-HP player would otherwise idle forever
        if (this.playerAdapter.stats.hp <= 0) {
            await this.handlePlayerDown();
        }
        return cast;
    }

    /**
     * The one tile the leader's regular attack reaches in `direction`
     * (`RangeResolver.regularAttackTile`), where it looks for a hidden trap;
     * null when a wall or a wall corner stops it, when it swung nowhere, and
     * for a leader too frightened to swing (`terrified`), whose attack the
     * resolver refuses.
     */
    private attackedTile(direction: Direction8 | undefined, from?: GridPosition): GridPosition | null {
        if (!direction || hasStatus(this.playerAdapter, 'terrified')) return null;
        return RangeResolver.regularAttackTile(this.playerAdapter, direction, this, from);
    }

    /**
     * The leader's regular attack went over `at`: a hidden trap there is
     * found (owner 2026-12-22), whether the attack hit, missed or met
     * nobody. Only ever called for this client's own leader: a move, a
     * Struggle, a throw, a partner and a foe find nothing. A teammate finds
     * theirs on their own screen, and `TRAP_REVEALED` carries it to the
     * party. No draw.
     */
    private findTrapAt(at: GridPosition | null): void {
        // The minimap's markers are otherwise re-read on a step.
        if (at && this.tileHandler.findTrapByAttack(this.playerAdapter, at, this)) this.syncMinimapPois();
    }

    /**
     * The leader's second swing in one turn (#5821), as Explorers of Sky has it.
     *
     * Extra Striker (a third of the time) and Quick Striker (always) repeat
     * the REGULAR attack only: "two regular attacks in one turn". A move gets
     * no IQ repeat. The roll is gated behind the skill and the regular attack
     * (chance 0 → no RNG drawn), so a holder-less party keeps the seeded
     * stream stable.
     *
     * Chlorophyll / Swift Swim repeat the holder's attack in their weather,
     * and the repeat is part of the same use: Mystery Dungeon spends a move's
     * PP once per use (Discord 2026-12-09, owner 2026-12-10), so Double Hit
     * lands four hits in the sun for 1 PP, and a cast that spent the move's
     * last point still repeats. `cast` is whether the first strike went off:
     * a cast turned away (no PP, a seal, a lock, Struggle) is not repeated.
     * Their repeat of the regular attack is free, as the regular attack
     * always is. They are checked only when the IQ roll did not fire, so the
     * two never stack into three swings in one turn.
     *
     * The repeat mirrors no second intent: its enemy damage reconciles
     * through the normal ENTITY_DAMAGED report.
     *
     * Parental Bond (#6486, part 14) repeats a move that strikes once, at a
     * share of the damage, where the weather abilities' repeat would be: one
     * repeat a turn, whichever gives it.
     */
    private async executeExtraSwing(playerAction: EntityAction, cast = true): Promise<void> {
        const adapter = this.playerAdapter;
        if (adapter.stats.hp <= 0 || !this.isDamagingAttack(playerAction)) return;
        const moveName = playerAction.moveName;
        if (!moveName) {
            const strikeChance = iqExtraStrikeChance(adapter);
            if (strikeChance > 0 && chance(strikeChance)) {
                this.addMessage('dungeon.log.iq.extra-strike', { name: who(adapter) });
                await this.swingAgain(playerAction);
                return;
            }
        }
        if (!cast) return;
        const doubleStrike = abilityDoubleStrikeName(adapter, this.getWeather(), this.getFloorConditions());
        if (doubleStrike !== undefined) {
            this.addMessage('dungeon.log.ability.strike-again', {
                name: who(adapter),
                ability: doubleStrike,
            });
            await this.swingAgain(playerAction, true);
            return;
        }
        // Parental Bond (#6486, part 14): a move that strikes once strikes
        // again, smaller, on Me First's factor. The same use, so no PP.
        const scale = moveName ? abilityStrikesAgainScale(adapter, !getMoveMechanics(moveName).hits) : 0;
        if (scale <= 0) return;
        this.addMessage('dungeon.log.ability.strike-again', {
            name: who(adapter),
            ability: abilityNamed(adapter, 'moveStrikesAgain'),
        });
        await this.swingAgain({ ...playerAction, damageScale: (playerAction.damageScale ?? 1) * scale }, true);
    }

    /**
     * The second swing itself. The prompt started the first one's animation
     * and nothing had started this one's (2026-12-30): it takes as long as a
     * partner's second swing, its own hit frame and the rest of its animation.
     */
    private async swingAgain(action: EntityAction, repeat = false): Promise<void> {
        this.playerAdapter.beginChainedAttack(action.moveName ?? REGULAR_ATTACK_MOVE);
        await this.executeAttackStrike(action, false, repeat);
    }

    /** Whether an attack action deals damage (basic attack or a non-Status move). */
    private isDamagingAttack(playerAction: EntityAction): boolean {
        if (!playerAction.moveName) return true; // basic attack
        return strikesOnCast(playerAction.moveName);
    }

    /** Set per round before the world phase; attack turns pause healing. */
    private playerAttackedThisTurn = false;
    /** The part of 1 HP each body has healed so far, by entity id. */
    private readonly regenCounters = new Map<string, number>();
    private naturalRegenRule: NaturalRegenRule = FLAT_REGEN;

    /**
     * How fast the team heals by itself (`DungeonRunService.naturalRegenRule`,
     * set on every floor's engine). The flat rate by default, which is what
     * the combat goldens run.
     */
    setNaturalRegenRule(rule: NaturalRegenRule): void {
        this.naturalRegenRule = rule;
    }

    /**
     * Natural walking regen (doc 01): the player and allies heal at
     * `naturalRegenPerTurn`. The count only advances on turns where healing
     * is possible — an empty belly, a damaging status (poison/bad
     * poison/burn) or attacking all pause it. Damaging weather runs its chip
     * beside this on the same personal clock (`applyPartyWeatherChip`), and
     * whoever it hurts heals by the rule's `storm`.
     * Local-only in MP by
     * construction: each client heals its own player (stats are
     * client-authoritative) and presence carries the HP to teammates'
     * mirrors/HUD; remote-peer mirrors never tick here.
     */
    /** Per-entity Speed Boost turn counters (doc 16). */
    private readonly speedBoostCounters = new Map<string, number>();

    /**
     * Speed Boost ability: a party member's travel speed rises one level
     * (1→2→3→4) as it arrives on a floor (`applyFloorEntryAbilities`: every
     * floor, the first and a resumed one included), and again every N turns
     * it spends there after that (player report 2026-12-10, owner's call: a
     * counter that started at 0 on each floor almost never reached N).
     * Owner-authoritative (only the player's own party); no draws.
     */
    private tickSpeedBoost(member: DungeonEntity): void {
        const interval = abilitySpeedBoostInterval(member);
        if (interval <= 0 || member.stats.hp <= 0) return;
        const progress = (this.speedBoostCounters.get(member.id) ?? 0) + 1;
        if (progress >= interval && member.stats.travelSpeed < 4) {
            this.raiseSpeedBoost(member);
        } else {
            this.speedBoostCounters.set(member.id, progress);
        }
    }

    /** Speed Boost's arrival rise: the first level, and the clock to the next starts now. */
    private applySpeedBoostOnArrival(member: DungeonEntity): void {
        if (abilitySpeedBoostInterval(member) <= 0 || member.stats.hp <= 0) return;
        if (member.stats.travelSpeed < 4) this.raiseSpeedBoost(member);
        else this.speedBoostCounters.set(member.id, 0);
    }

    private raiseSpeedBoost(member: DungeonEntity): void {
        this.speedBoostCounters.set(member.id, 0);
        // Permanent (the ability's own clock is the counter), so it goes
        // under any timed slow rather than being wiped when that ends.
        raiseTravelSpeedBase(member.stats, 1);
        this.addMessage('dungeon.log.ability.speed-boost', { name: who(member) });
    }

    /**
     * The bag items that work on a water tile (doc 88 §8 EX-6e), at the end
     * of each of the holder's turns there, the turn it steps in included:
     * Phione's Ripple Cape and Manaphy's Tidal Cape give HP back
     * (`waterRegen`), then Phione's Marine Cache washes every affliction off
     * (`waterCure`), Explorers of Sky's order. Heal Block stops the HP.
     * This client's own bodies only, as natural recovery is. No draws.
     */
    private applyWaterItems(): void {
        let changed = false;
        for (const body of this.ownTeamStanding()) {
            const tile = this.dataManager.getTileAt(body.position.x, body.position.y);
            if (!tile || !isWaterTile(tile.type, this.secondaryTerrain)) continue;
            const cape = exclusiveAmountOfKind(body.stats, 'waterRegen');
            if (cape && this.healByItem(body, cape.name, cape.amount)) changed = true;
            const cache = exclusiveItemOfKind(body.stats, 'waterCure');
            if (cache !== undefined && this.statusEngine.cureAfflictions(body).length > 0) {
                changed = true;
                this.addMessage('dungeon.log.ability.hydration', { name: who(body), ability: cache });
            }
        }
        if (changed) this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Shaymin's Purify Veil (doc 88 §8 EX-6f, `absorbTeamPoison`): at the end
     * of a turn it draws the poison, badly or not, out of everybody on the
     * team who has it, itself included, and then gives its holder its HP back
     * once, however many there were (Explorers of Sky,
     * `ActivateEndOfTurnEffects`). Heal Block stops the HP, never the cure.
     *
     * Each client cures its own bodies, whoever on the floor has the Veil, so
     * another player's Pokémon is cured on its own screen. The HP is for a
     * poison this client cured: a mirror's is told by presence, late, and
     * would be paid for twice. No draws.
     */
    private absorbTeamPoison(): void {
        const veiled = (body: DungeonEntity) => exclusiveAmountOfKind(body.stats, 'absorbTeamPoison');
        const own = this.ownTeamStanding();
        const holder =
            own.find(body => veiled(body) !== null) ??
            this.getFloorBodies().find(body => body.isRemotePeer && body.isAlly && body.stats.hp > 0 && veiled(body) !== null);
        const veil = holder && veiled(holder);
        if (!holder || !veil) return;
        let drawn = false;
        for (const body of own) {
            for (const poison of ['poison', 'badPoison'] as const) {
                if (!this.statusEngine.cure(body, poison)) continue;
                drawn = true;
                this.addMessage('dungeon.log.item.exclusive-absorb-poison', {
                    name: who(holder),
                    item: veil.name,
                    target: who(body),
                });
            }
        }
        if (!drawn) return;
        if (!holder.isRemotePeer) this.healByItem(holder, veil.name, veil.amount);
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * TurnEngineContext: the nine `ppOnDamage` items (doc 88 §8 EX-6f). Damage
     * the holder survived sometimes gives 1 PP back to one of its moves that
     * is missing some, each as likely as the others: Explorers of Sky's
     * `RestoreRandomMovePP`, for the items whose text says "one of their
     * moves" and those whose text does not. Whoever keeps the body's PP rolls,
     * as PP Saver's roll is; nothing is drawn without the item, or with every
     * move full.
     */
    restorePpFromDamage(body: DungeonEntity): void {
        if (body.stats.hp <= 0 || body.isRemotePeer || body.isDecoy) return;
        const item = exclusiveItemOfKind(body.stats, 'ppOnDamage');
        if (item === undefined) return;
        const missing = (this.ppTracker.getMoveSlotsForEntity(body.id) ?? []).filter(slot => slot.currentPp < slot.maxPp);
        if (missing.length === 0 || !chance(BALANCE.exclusiveItems.ppOnDamageChance)) return;
        const { name: move } = pick(missing);
        const amount = BALANCE.exclusiveItems.ppOnDamageAmount;
        this.ppTracker.restorePP(body.id, move, amount);
        this.addMessage('dungeon.log.item.exclusive-pp', { name: who(body), item, move, amount });
    }

    /** The leader and the local allies on their feet: the bodies whose HP and PP are this client's. */
    private ownTeamStanding(): DungeonEntity[] {
        const team: DungeonEntity[] = [this.playerAdapter, ...this.entityGrid.getAllAllies()];
        return team.filter(body => !body.isRemotePeer && !body.isDecoy && body.stats.hp > 0);
    }

    /** Up to `amount` HP back from a bag item, with its line. False at full HP and under Heal Block. */
    private healByItem(body: DungeonEntity, item: string, amount: number): boolean {
        const healed = Math.min(amount, body.stats.maxHp - body.stats.hp);
        if (healed <= 0 || isHealBlocked(body)) return false;
        body.stats.hp += healed;
        this.addMessage('dungeon.log.ability.healed-by', { name: who(body), ability: item, amount: healed });
        return true;
    }

    private applyNaturalRegen(): void {
        const weather = this.getWeather();

        let healed = false;
        const party: DungeonEntity[] = [
            this.playerAdapter,
            ...this.entityGrid.getAllAllies().filter(a => !a.isRemotePeer),
        ];
        for (const member of party) {
            this.tickSpeedBoost(member);
            // Schooling, Shields Down, Hunger Switch (#6486, part 18): the
            // end of the member's turn, the main series' end of turn.
            this.applyFormeAbility(member, 'turnEnd');
            // Ice Face (#6486, part 19): hail freezes a spent shield back on.
            this.restoreAbilityShield(member, weather);
            // Practice Swinger IQ: expire the on-miss offense boost (owner-local).
            tickPracticeSwinger(member);
            if (member.stats.hp <= 0 || member.stats.hp >= member.stats.maxHp) {
                this.regenCounters.delete(member.id);
                continue;
            }
            const paused =
                this.store.belly() <= 0 ||
                hasStatus(member, 'poison') ||
                hasStatus(member, 'badPoison') ||
                hasStatus(member, 'burn') ||
                (member.isPlayer && this.playerAttackedThisTurn) ||
                // Heal Block (EoS): "including natural HP recovery".
                isHealBlocked(member);
            if (paused) continue;
            // Grassy Terrain (Super) triples natural recovery, a Wish's
            // share included. 1 elsewhere.
            const terrainScale = floorRegenScale(member, this.getFloorConditions());

            // Wish (EoS): natural recovery becomes a share of max HP every
            // turn while it holds, in place of the rate below. The
            // pauses above still hold it — Wish raises the rate, it does not
            // heal through a poison.
            const wished = wishRegenPerTurn(member);
            if (wished > 0) {
                this.regenCounters.delete(member.id);
                member.stats.hp = Math.min(member.stats.maxHp, member.stats.hp + wished * terrainScale);
                healed = true;
                continue;
            }

            // Quick Healer IQ halves the regen interval (recovery doubled);
            // Rain Dish scales it again while its weather holds. Both are
            // interval SCALARS on the same number, so a Ludicolo with Quick
            // Healer in the rain heals four times as fast rather than
            // twice — which is what both descriptions promise separately.
            // A bag item's rate (EX-6d) is one more scalar on it.
            const perTurn = naturalRegenPerTurn(this.naturalRegenRule, {
                maxHp: member.stats.maxHp,
                intervalScalar:
                    (iqQuickHealer(member) ? 0.5 : 1) *
                    abilityRegenIntervalScalar(member, weather) *
                    exclusiveRegenIntervalScalar(member.stats),
                terrainScale,
                hurtByWeather: !chipImmune(member, weather),
            });
            const { hp, left } = takeWholeHp((this.regenCounters.get(member.id) ?? 0) + perTurn);
            this.regenCounters.set(member.id, left);
            if (hp > 0) {
                member.stats.hp = Math.min(member.stats.maxHp, member.stats.hp + hp);
                healed = true;
            }
        }
        if (healed) this.store.syncEntities(this.snapshotEntities());
    }

    private applyStruggleDamage(
        attacker: DungeonEntity,
        action: { direction?: string; targetPosition?: GridPosition },
    ): CombatResult[] {
        // Struggle hits adjacent target in the facing direction
        if (!action.direction) return [];

        const offset = (DIRECTION_OFFSETS as Record<string, GridPosition>)[action.direction];
        if (!offset) return [];

        const targetPos = { x: attacker.position.x + offset.x, y: attacker.position.y + offset.y };
        const target = this.getEntityAt(targetPos);
        if (!target || target.id === attacker.id) return [];
        // A body on Fly's or Dig's charge turn is out of reach (doc 83 §3.8).
        if (hiddenFromMove(target, 'Struggle')) return [];

        // Struggle does fixed low damage
        this.recordFatalDamage(target, { source: attacker.speciesName, move: 'Struggle', damage: STRUGGLE_POWER });
        target.stats.hp -= STRUGGLE_POWER;
        this.addMessage('dungeon.log.move.struggle-hit', {
            name: who(attacker),
            target: who(target),
            damage: STRUGGLE_POWER,
        });

        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage: STRUGGLE_POWER,
            remainingHp: Math.max(0, target.stats.hp),
        });
        this.restorePpFromDamage(target);
        CombatResolver.enrageUnreported(target, this);

        // A KO here is a combat blow's KO: the leader's seed first, then the
        // faint line and report, and the caller runs the defeat pipeline
        // (`handleDefeatedEntities`) — EXP, Aftermath, the faint, the removal.
        let targetDefeated = false;
        if (target.stats.hp <= 0 && !this.tryReviverIntercept(target)) {
            target.stats.hp = 0;
            targetDefeated = true;
            this.addMessage(FAINTED, { name: who(target) });
            EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
        }

        // Struggle recoil
        this.recordFatalDamage(attacker, { source: DEFEAT_SOURCE.recoil, move: 'Struggle', damage: STRUGGLE_POWER });
        attacker.stats.hp -= STRUGGLE_POWER;
        this.addMessage('dungeon.log.combat.recoil', { name: who(attacker) });
        // It can take the last HP, and it is reported as any move's recoil is
        // (`CombatResolver`): `settleFaints` only takes the body off a party's
        // board, so with no report a guest kept its copy and the shared roster
        // held the foe at 0 HP until the floor ended.
        if (attacker.stats.hp <= 0) {
            EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: attacker.id, defeatedBy: attacker.id });
        }

        return [
            {
                hit: true,
                damage: STRUGGLE_POWER,
                messages: [],
                targetDefeated,
                targetId: target.id,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            },
        ];
    }

    private findRandomWalkableTile(forEntity?: DungeonEntity): GridPosition | null {
        // Standard PMD dungeon dimensions
        const width = FLOOR_WIDTH;
        const height = 32;
        const maxAttempts = 200;
        const landing = this.warpLandingRegion(width);

        for (let i = 0; i < maxAttempts; i++) {
            const x = randInt(width);
            const y = randInt(height);
            const pos = { x, y };
            const standable = forEntity
                ? this.isWalkableFor(forEntity, pos) &&
                  // Warping INTO a wall strands non-ghosts watching a ghost
                  // arrive; keep warps on open tiles for everyone.
                  this.isWalkable(pos)
                : this.isWalkable(pos);
            if (standable && (!landing || landing.has(x, y)) && !this.getEntityAt(pos)) {
                return pos;
            }
        }
        return null;
    }

    /**
     * Where a warp may land (player report 2026-12-04: a Water-type leader
     * stepped on a Warp Trap and came down inside a room walled by water,
     * with no way out on foot). A warp (a trap, a seed, an orb, the Teleport
     * move) lands only on plain ground a walker can reach the stairs from:
     * the flood from the stairs over floor tiles (`stairsGroundRegion`, the
     * same flood the generator's spawn-to-stairs check runs, and the one a
     * floor's mission staging draws from). It never reads the warped Pokémon's traversal, for the same
     * reasons the generator's check does not: the leader can change on the
     * floor, and every peer has to agree on the same set (a switch to a
     * walker must not leave anyone stranded where the swimmer landed). So a
     * water, lava or chasm tile, or ground cut off by one, is never a
     * landing, and a sealed room is out of every warp's reach.
     *
     * The flood reads the LIVE floor, so a wall broken open since the
     * floor was built joins the region at once. The stairs it starts from
     * are the open ones (not hidden, not locked), then any staircase. A
     * floor with no stairs at all (a boss arena, the dojo) returns null,
     * and the warp keeps its old rule there: any open tile the warped
     * Pokémon can stand on.
     */
    private warpLandingRegion(width: number): GroundRegion | null {
        return stairsGroundRegion(
            width,
            (x, y) => this.dataManager.getTileAt(x, y)?.type === DmaType.FLOOR,
            this.dungeonState.getStairLocations(),
        );
    }

    /**
     * A party partner's attack as ONE action (owner, 2026-12-06): the move
     * its AI chose, or, when that move's slot chains forward, the whole
     * linked chain from it (doc 30 §1.6), on this one turn. The same rule
     * the leader's cast follows (`linkedChainFor`, `executeLinkedChain`):
     * every cast in the chain takes the link's accuracy tax, the log says
     * the chain once, and it stops early only when the partner goes down
     * or the engine is torn down under it — never on a miss or a faint.
     *
     * A link after the first that the partner may not use right now is
     * skipped, not cast: one the player switched off for it, a sealed or
     * Taunted one (`canEntityUseMove`, the gate its AI chose the first move
     * through), one with no PP, or one that would hit a calm shopkeeper
     * (`sparesShopkeeper`; both asked again before each cast, since the casts
     * before it move bodies and may spend PP). A first move that ran dry
     * since the decision is the regular attack (`payEntityMovePp`), alone:
     * none of its links fire. A foe, an
     * escort or a body with no links attacks as before, so a party with no
     * links draws exactly what it always drew.
     */
    private async performLinkedEntityAttack(
        entity: DungeonEntity,
        decided: EntityAction,
    ): Promise<void> {
        const struggles = this.partnerMustStruggle(entity, decided);
        const action = struggles ? decided : this.holdForBond(entity, this.holdForShopkeeper(entity, decided));
        if (action.type !== 'attack') {
            await entity.executeAction(action, this);
            return;
        }
        const linked = entity === this.playerAdapter ? [] : this.castableChainFor(action, entity);
        const chain = linked.filter((move, step) => step === 0 || (
            this.canEntityUseMove(entity.id, move) &&
            !this.holdsBack(entity, { ...action, moveName: move })
        ));
        // A partner that must Struggle swings once: the chain is of moves,
        // and an Encore holding a dry lock lets none of them be cast.
        if (chain.length <= 1 || struggles) {
            const paid = await this.performEntityAttack(entity, action);
            if (paid) await this.performPartnerWeatherRepeat(entity, paid);
            return;
        }
        const scale = linkAccuracyScale(chain.length);
        this.addMessage('dungeon.log.move.linked-chain', {
            name: who(entity),
            chain: chain.join(' → '),
        });
        let head: EntityAction | null = null;
        for (let step = 0; step < chain.length; step++) {
            if (!this.running || entity.stats.hp <= 0) break;
            const link: EntityAction = { ...action, moveName: chain[step], accuracyScale: scale };
            if (step > 0 && (
                !this.ppTracker.canUseMove(entity.id, chain[step]) || this.holdsBack(entity, link)
            )) continue;
            const paid = await this.performEntityAttack(entity, link, step > 0);
            if (step === 0) head = paid;
        }
        // The leader's repeat is of the head cast at its own accuracy
        // (`executeExtraSwing` gets the action the player chose), so a
        // partner's is too: the chain's link tax was for the chain.
        if (head) await this.performPartnerWeatherRepeat(entity, { ...head, accuracyScale: action.accuracyScale });
    }

    /**
     * Does an ally hold this cast back because it would reach only a calm
     * shopkeeper (`allyHoldsForShopkeeper`, owner 2026-12-21)? Never a
     * confused one: its aim is not its own.
     */
    private sparesShopkeeper(entity: DungeonEntity, action: EntityAction): boolean {
        if (action.type !== 'attack' || !action.moveName || action.confused) return false;
        return allyHoldsForShopkeeper(entity, action.moveName, action.direction ?? entity.direction, this);
    }

    /**
     * Would this partner's strike reach a foe it leaves alone, because what
     * the foe's Destiny Bond passed on could knock a teammate out
     * (`spare-bonded-foe.ts`, owner 2027-01-01)? Asked as each swing comes,
     * on the HP the team has by then: the partners ahead of this one, and the
     * links of its own chain, have already struck. Never a confused swing,
     * whose aim is not its own. Draws nothing.
     */
    private sparesBondedFoe(entity: DungeonEntity, action: EntityAction): boolean {
        if (action.type !== 'attack' || action.confused) return false;
        return allyHoldsForBond(entity, action.moveName, action.direction ?? entity.direction, this);
    }

    /** Does an ally hold this cast back, for the shopkeeper's sake or a teammate's? */
    private holdsBack(entity: DungeonEntity, action: EntityAction): boolean {
        return this.sparesShopkeeper(entity, action) || this.sparesBondedFoe(entity, action);
    }

    /**
     * The attack an ally is about to land, or a wait when it would reach a
     * foe it leaves alone (`sparesBondedFoe`). It costs no PP. A two-turn
     * release has already spent its charge, so that one fails.
     */
    private holdForBond(entity: DungeonEntity, action: EntityAction): EntityAction {
        if (!this.sparesBondedFoe(entity, action)) return action;
        if (action.chargedRelease) this.addMessage('dungeon.log.combat.failed');
        return { type: 'wait' };
    }

    /**
     * What an ally does with the attack it decided, now that it is about to
     * land: the attack itself, unless that would hit a calm shopkeeper (an
     * Encore named the move, or he traded places since the decision). Then
     * it is the regular attack when a foe on the faced tile is in its reach,
     * else a wait. The held move costs no PP, and none of its links fire.
     *
     * A two-turn release is never swung away: the charge is spent and the
     * move fails. A move that ran dry is left alone, because it is about to
     * become the regular attack anyway (`payEntityMovePp`).
     */
    private holdForShopkeeper(entity: DungeonEntity, action: EntityAction): EntityAction {
        if (!this.sparesShopkeeper(entity, action)) return action;
        if (action.chargedRelease) {
            this.addMessage('dungeon.log.combat.failed');
            return { type: 'wait' };
        }
        if (!this.ppTracker.canUseMove(entity.id, action.moveName!)) return action;
        const facing = entity.direction;
        entity.direction = action.direction ?? facing;
        const foeInFront = RangeResolver.findTargetsInRange(entity, REGULAR_ATTACK_MOVE, this).some(
            body => body.stats.hp > 0 && areHostile(entity, body) && !entity.spares?.has(body.id),
        );
        entity.direction = facing;
        return foeInFront ? { ...action, moveName: undefined } : { type: 'wait' };
    }

    /**
     * Chlorophyll, Swift Swim, Sand Rush and Slush Rush for a partner (owner
     * 2026-12-19, #6988: player 969's Slush Rush worked in hail only while
     * its holder led). The leader's rule (`executeExtraSwing`): in the
     * ability's weather a damaging attack strikes once more as the same
     * use, so no PP, no second rank point and no second Dancer answer
     * (`playCombatStrikes`' `repeat`). `action` is the head cast as paid: a
     * move that ran dry before the swing is the regular attack it became,
     * and a partner that had to Struggle gets no repeat (its caller passes
     * nothing), as a leader's turned-away cast gets none.
     *
     * The player's own partners only (`payBelly`'s set: never a peer's
     * mirror, a decoy or an escort), and never a foe: the owner's call was
     * about the team. The sky is read after the first strike, as the
     * leader's is. Draws nothing of its own, so a team with none of the four
     * abilities, or out of their weather, replays as before.
     *
     * Not when the first strike opened the way to a calm shopkeeper: a line
     * that felled the foe in front of him would fly on into him.
     */
    private async performPartnerWeatherRepeat(entity: DungeonEntity, action: EntityAction): Promise<void> {
        if (!this.running || entity.stats.hp <= 0) return;
        if (entity === this.playerAdapter || entity.isPlayer || !entity.isAlly) return;
        if (entity.isRemotePeer || entity.isDecoy || entity.id.startsWith('escort-')) return;
        const doubleStrike = this.isDamagingAttack(action) ? abilityDoubleStrikeName(entity, this.getWeather(), this.getFloorConditions()) : undefined;
        if (doubleStrike === undefined || this.holdsBack(entity, action)) return;
        this.addMessage('dungeon.log.ability.strike-again', {
            name: who(entity),
            ability: doubleStrike,
        });
        const { animation: animDone, hitDelayMs } = this.startSwing(entity, action);
        if (hitDelayMs > 0) {
            await this.delayMs(hitDelayMs);
        }
        await this.playCombatStrikes(
            entity,
            action,
            animDone,
            results => this.reportPeerFriendlyFire(entity, results, action.moveName),
            true,
        );
    }

    /**
     * One partner phase: the queued attacks, one after another. Past
     * `BALANCE.partnerPhasePace.fullSpeedMs` the rest of its hits play
     * faster (`partner-pace.ts`), a foe's answer to one of them included.
     */
    private async runPartnerAttacks(label: string, attacks: readonly (() => Promise<void>)[]): Promise<void> {
        this.partnerPace.begin();
        try {
            for (const runAttack of attacks) {
                if (!this.running) break;
                await this.tracked(label, runAttack);
            }
        } finally {
            this.partnerPace.end();
        }
    }

    /**
     * Start one swing of a strike that may be a partner phase's: its
     * animation, and how long until its hit frame, both at the phase's pace.
     * The leader's own swing (a later strike of a Double Kick, a Dancer's
     * copy) is driven by the player's body and keeps its usual speed. No
     * prompt starts it, so it is started here.
     */
    private startSwing(attacker: DungeonEntity, action: EntityAction): { animation: Promise<void>; hitDelayMs: number } {
        if (attacker === this.playerAdapter) this.playerAdapter.beginChainedAttack(action.moveName ?? REGULAR_ATTACK_MOVE);
        const pace = attacker === this.playerAdapter ? 1 : this.partnerPace.rate();
        const animation = attacker.executeAction(pace === 1 ? action : { ...action, pace }, this);
        return { animation, hitDelayMs: (attacker.getAttackHitDelayMs?.() ?? 0) / pace };
    }

    /**
     * Attack execution shared by the inline and deferred (ally batch) paths.
     *
     * Fully sequential by design: the caller runs these one at a time so an
     * ally's strike and an enemy's strike are separate, readable beats. Do
     * not batch the animations to save wall-clock — that was tried, and
     * every attacker swinging simultaneously reads as a blur.
     *
     * Returns the action as paid (a move gone dry is the regular attack),
     * or null for a partner's Struggle or refused release, which nothing
     * repeats. `laterLink`
     * is `executeAttackStrike`'s: a chain's later move never Struggles.
     */
    private async performEntityAttack(
        entity: DungeonEntity,
        decided: EntityAction,
        laterLink = false,
    ): Promise<EntityAction | null> {
        if (!laterLink && this.partnerMustStruggle(entity, decided)) {
            await this.performPartnerStruggle(entity, decided);
            return null;
        }
        const action = this.payEntityMovePp(entity, decided);
        // Start attack animation, resolve combat at hitFrame
        const { animation: animDone, hitDelayMs } = this.startSwing(entity, action);
        if (hitDelayMs > 0) {
            await this.delayMs(hitDelayMs);
        }
        if (this.releaseRefused(entity, action)) {
            await this.awaitAnimation(animDone, 'entity-attack');
            return null;
        }

        await this.playCombatStrikes(entity, action, animDone, results => {
            this.reportPeerFriendlyFire(entity, results, action.moveName);
        });
        // A partner's weather and floor-condition moves flip the floor as
        // everyone else's do (#6988: a partner's Hail only spent PP). The
        // action as paid: a move that ran dry is the regular attack now
        // and flips nothing; each link of a chain comes through here once.
        if (action.moveName !== undefined) this.checkWeatherMove(action.moveName);
        this.noteQuickMove(entity, action.moveName);
        return action;
    }

    /**
     * Does this partner have to Struggle (#6037)? The leader's rule
     * (`mustStruggle`: every slot at 0 PP, or an Encore lock with none),
     * asked only of the player's own AI partners, and whatever the AI
     * decided: a dry partner no longer fights on with a free regular attack.
     *
     * Never for a body with no tracked slots (an escort, a decoy, a peer's
     * mirror), for which `hasAnyUsableMove` is false without meaning "empty";
     * never for a two-turn release (`mustStruggle` already frees it); and
     * never for a partner whose every move the player switched off
     * (`ally-move-switch.ts`), whose regular attack is a choice, not a
     * penalty. Draws no RNG, so a party that never runs dry replays as
     * before.
     */
    private partnerMustStruggle(entity: DungeonEntity, action: EntityAction): boolean {
        if (action.type !== 'attack') return false;
        if (entity === this.playerAdapter || entity.isPlayer || !entity.isAlly) return false;
        if (entity.isRemotePeer || entity.isDecoy) return false;
        const slots = this.ppTracker.getMoveSlotsForEntity(entity.id);
        if (!slots || slots.length === 0) return false;
        if (!this.mustStruggle(entity, action)) return false;
        return !slots.every(slot => this.switchedOffFor(entity, slot.name));
    }

    /**
     * A partner's Struggle, as the leader's branch runs it: the log line,
     * the swing (the regular attack's, since no move of its own is cast),
     * Struggle's fixed damage and recoil, no PP, and full EXP for what it
     * hurt (Struggle is a move for EXP, owner 2026-12-07).
     */
    private async performPartnerStruggle(entity: DungeonEntity, action: EntityAction): Promise<void> {
        const swing: EntityAction = { ...action, moveName: undefined };
        const { animation: animDone, hitDelayMs } = this.startSwing(entity, swing);
        if (hitDelayMs > 0) {
            await this.delayMs(hitDelayMs);
        }
        this.addMessage('dungeon.log.move.struggle', { name: who(entity) });
        const results = this.applyStruggleDamage(entity, action);
        this.markMixedDamage(results);
        await this.tracked('defeat', () => this.handleDefeatedEntities(results, entity));
        await this.awaitAnimation(animDone, 'entity-attack');
    }

    /**
     * A partner's move costs PP, as in EoS (#5821): one per cast, with its
     * own PP Saver chance, exactly as the leader's local branch pays. The
     * AI already leaves a dry move alone (`canEntityUseMove`) and swings a
     * regular attack instead, which costs nothing; this is the payment the
     * ally path never made, so a partner used Drain Punch forever.
     *
     * Free, as for everyone: the regular attack (no move name) and a
     * two-turn release, paid on its charge turn. A move that ran dry between
     * the decision and the swing (a teammate's Grudge trap drains the whole
     * team's PP) becomes the regular attack the AI would have picked, rather
     * than a free cast or a lost turn.
     */
    /**
     * Prankster and Triage (#6486): `entity` just used `moveName`. When its
     * ability makes that move quick, and it has not had a quick action this
     * turn, the move did not use up its action: it earns one more, as one
     * more speed level would have given it (`quickEarned`). Nothing at the
     * top speed level, which has no level above it, and nothing for a
     * co-op leader, whose actions a round are the party's allowance
     * (doc 10 §3), counted alike on every client. Quick Draw earns the same
     * action on its chance, after a damaging move: the one draw here, taken
     * only for its holder.
     */
    private noteQuickMove(entity: DungeonEntity, moveName: string | undefined): void {
        if (entity.stats.hp <= 0 || this.quickSpent.has(entity.id)) return;
        if (entity.id === this.playerAdapter.id && this.mpRoundMode?.()) return;
        if ((entity.stats.travelSpeed ?? 1) >= Math.max(...TurnEngine.SPEED_SUB_ROUNDS)) return;
        if (!moveName) return;
        let ability = abilityQuickensMove(entity, moveName)?.name;
        if (ability === undefined) {
            const draw = abilityQuickDraw(entity, moveName);
            if (!draw || !chance(draw.chance)) return;
            ability = draw.ability;
        }
        this.quickSpent.add(entity.id);
        this.quickEarned.add(entity.id);
        this.addMessage('dungeon.log.ability.quick-move', { name: who(entity), ability, move: moveName });
    }

    private payEntityMovePp(entity: DungeonEntity, action: EntityAction): EntityAction {
        const moveName = action.moveName;
        if (action.type !== 'attack' || !moveName || action.chargedRelease) return action;
        if (!this.ppTracker.canUseMove(entity.id, moveName)) {
            return { ...action, moveName: undefined };
        }
        if (!iqPpSaver(entity) || gameplayRng() >= PP_SAVER_CHANCE) {
            this.ppTracker.deductPP(entity.id, moveName);
        }
        return action;
    }

    /**
     * The first animation is already at its hit frame. Resolve subsequent
     * strikes only after their own animation reaches that frame; finish each
     * impact and faint before advancing. PP/turn costs remain with the caller.
     */
    private async playCombatStrikes(
        attacker: DungeonEntity,
        action: EntityAction,
        firstAnimation: Promise<void>,
        onResolved?: (results: CombatResult[]) => void,
        repeat = false,
    ): Promise<void> {
        let first = true;
        // One rank point per use at most (doc 87 §3.4), however many strikes
        // or targets it has; a weather repeat is the same use (`repeat`).
        let rankEarned = repeat;
        for (const resolve of CombatResolver.strikes(attacker, action, this)) {
            let animation = firstAnimation;
            if (!first) {
                const swing = this.startSwing(attacker, action);
                animation = swing.animation;
                if (swing.hitDelayMs > 0) await this.delayMs(swing.hitDelayMs);
            }
            // One pace for all this strike shows, so its shot, number, sound
            // and flash still land together (1 outside a partner phase).
            const pace = this.partnerPace.rate();
            // An area move's targets land one at a time (doc 07 §3.5): what
            // target i did is held and shown `aoeHitStaggerMs(i)` after the
            // first, and the strike's faints wait for the last of them.
            this.areaHits.beginStrike(true, pace);
            let results: CombatResult[];
            try {
                results = this.resolveMirrored(attacker, action, () => {
                    const resolved = resolve();
                    onResolved?.(resolved);
                    return resolved;
                });
            } catch (error) {
                this.flushTargetHitLines();
                this.areaHits.abortStrike();
                this.swapWalks = [];
                throw error;
            }
            this.noteStrikeForExp(attacker, action, results);
            const landed = this.areaHits.endStrike(results);
            this.emitParticleForCombat(
                results,
                action.moveName ?? REGULAR_ATTACK_MOVE,
                action.direction ?? attacker.direction,
                pace,
            );
            // Bounded, as a puppet's is: a dropped callback costs the flash, not
            // the round. The travel and stagger are waits, not a stall.
            const leadMs = results.reduce(
                (most, result) => Math.max(most, resultImpactDelayMs(result) + aoeHitStaggerMs(result.hitIndex ?? 0)), 0,
            );
            await this.tracked('damage-flash', () => this.awaitAnimation(
                this.playDamageFlashes(results, landed, 0, pace), 'damage-flash', leadMs + ANIMATION_BOUND_MS,
            ));
            // After its lines and flashes, before anyone it felled leaves the
            // board: a story crew's tell follows the hit it is about.
            if (isEnemy(attacker)) this.onEnemyStruck?.(attacker, results);
            // `action.moveName` and not the REGULAR_ATTACK_MOVE fallback used
            // for the particles above: spacebar is not a move and has no PP
            // slot, so a Grudge must not name Tackle and drain it.
            await this.tracked('defeat', () => this.handleDefeatedEntities(results, attacker, action.moveName));
            await this.awaitAnimation(
                animation, attacker.isPlayer ? 'player-attack' : isEnemy(attacker) ? 'enemy-attack' : 'entity-attack',
            );
            this.playSwapWalks();
            if (!rankEarned && this.earnsMoveRank(attacker, action) && this.damagedFoe(attacker, results)) {
                rankEarned = true;
                this.earnMoveRankPoint(action.moveName!);
            }
            first = false;
        }
        // Dancer (#6486, part 21): once the dance has resolved. A weather
        // repeat is the same use, so it is answered once.
        if (!repeat) await this.answerDance(attacker, action);
        // Shell Trap (doc 83 §3.15): a trap this use sprang goes off now.
        await this.answerTraps();
    }

    /**
     * TurnEngineContext: Shell Trap (doc 83 §3.15). A trap is laid only on
     * a solo floor: a party floor's strikes are resolved on the floor host
     * and told to the other players as they happened, and the wire has no
     * out-of-turn strike to tell, so there the move is the plain strike on
     * its own turn.
     */
    trapsSpring(): boolean {
        return this.puppetEnemyPhase === undefined;
    }

    /**
     * TurnEngineContext: a physical hit sprang `holder`'s trap. The trap is
     * spent at once (one hit springs it, and nothing is said: the resolver
     * already said it went off), and the holder strikes once the strike
     * that sprang it has resolved (`answerTraps`). A trap whose move is not
     * on record is spent with no strike.
     */
    springTrap(holder: DungeonEntity, state: StatusType): void {
        const moveName = holder.statuses?.find(status => status.type === state)?.data?.moveName;
        this.statusEngine.cure(holder, state);
        if (moveName) this.sprungTraps.push({ holder, moveName });
    }

    /**
     * TurnEngineContext: `attacker` just hurt `sleeper` (Snore, doc 83
     * §3.18). Noted only: whether it answers is asked once the strike has
     * resolved (`answerTraps`), because the hit may still wake it. Never on a
     * party floor, for `trapsSpring`'s reason, and once a strike however many
     * times it was hit.
     */
    answerAsleep(sleeper: DungeonEntity, attacker: DungeonEntity): void {
        if (!this.trapsSpring() || !isAsleep(sleeper)) return;
        const moveName = sleeper.moves.find(name => answersAsleep(name));
        if (!moveName || this.sprungTraps.some(answer => answer.holder === sleeper && answer.asleepAt)) return;
        this.sprungTraps.push({ holder: sleeper, moveName, asleepAt: attacker });
    }

    /**
     * Can `sleeper` answer `foe` with `moveName` now? Still asleep, the foe
     * still standing beside it, nothing but the sleep taking its turn, and the
     * move usable (`canEntityUseMove`: its PP, its locks, and a partner's
     * switched-off moves, which EoS asks too).
     */
    private answersInItsSleep(sleeper: DungeonEntity, foe: DungeonEntity, moveName: string): boolean {
        if (!isAsleep(sleeper) || foe.stats.hp <= 0 || !isAdjacent(sleeper.position, foe.position)) return false;
        return !losesTurnOutright(sleeper, SLEEP_STATUSES) && this.canEntityUseMove(sleeper.id, moveName);
    }

    /**
     * Shell Trap (doc 83 §3.15): each sprung trap's holder uses the move that
     * laid it, out of its own turn: a strike through the damage calc, at
     * every foe around it (the move's own `around-1`), with the same flashes,
     * faints and EXP as any strike. The cast paid the PP, so this pays none;
     * it is the move's own use, so it fights at the team's rank and earns
     * its point like any cast (unlike a called move). A holder that fell
     * before its turn to answer, or that the hit left unable to act (asleep,
     * frozen, cringing: `losesTurnOutright`, as Dancer reads it), does not,
     * nor does an ally whose blast it holds back (`holdsBack`). Reads no RNG of its own.
     *
     * A sleeper's Snore goes the same way (doc 83 §3.18, `answerAsleep`):
     * asleep, it turns on the foe that struck it and hits every foe around
     * it (its `around-1`, owner 2026-12-31), and stays asleep. No cast paid
     * for that one, so it pays its own PP.
     */
    private async answerTraps(): Promise<void> {
        while (this.sprungTraps.length > 0) {
            const { holder, moveName, asleepAt } = this.sprungTraps.shift()!;
            if (!this.running || this.playerAdapter.stats.hp <= 0) {
                this.sprungTraps.length = 0;
                return;
            }
            if (holder.stats.hp <= 0) continue;
            if (asleepAt ? !this.answersInItsSleep(holder, asleepAt, moveName) : losesTurnOutright(holder)) continue;
            const direction = asleepAt
                ? deltaToDir(asleepAt.position.x - holder.position.x, asleepAt.position.y - holder.position.y)
                : holder.direction;
            const blast: EntityAction = {
                type: 'attack',
                moveName,
                direction,
                ...(asleepAt ? { asleep: true } : { sprungTrap: true }),
            };
            if (this.holdsBack(holder, blast)) continue;
            if (asleepAt) {
                holder.direction = direction;
                this.payEntityMovePp(holder, blast);
            }
            await this.strikeOutOfTurn(holder, blast);
        }
    }

    /**
     * Dancer (#6486, part 21): `user` just used `action`. When it was a dance
     * (the dex's `dance` flag) it chose, each holder in reach this game owns
     * uses the same move straight after, once a turn, as a called move: no
     * PP, the move's first rank, and a called move is never copied, so two
     * holders cannot answer each other. It turns to face a foe that danced.
     * Solo floors only, as Opportunist is: a party floor's enemy turns are
     * told to the other players as the host resolved them, with no wire for
     * an extra one. A holder that could not act (`losesTurnOutright`), a
     * status dance under Taunt or terror, one that costs HP, a move this
     * game does not offer, and an ally's copy that it holds
     * back (`holdsBack`) are not copied. Reads no RNG of its own.
     */
    private async answerDance(user: DungeonEntity, action: EntityAction): Promise<void> {
        const moveName = action.moveName;
        if (!moveName || action.calledMove || this.puppetEnemyPhase !== undefined || !isDanceMove(moveName)) return;
        if (!isCallableMove(moveName) || getMoveMechanics(moveName).hpCost) return;
        for (const { holder, ability } of abilityDanceCopiers(user, this.everyoneOnFloor())) {
            if (!this.running || this.playerAdapter.stats.hp <= 0) return;
            if (holder.isRemotePeer || this.dancedThisTurn.has(holder.id) || holder.stats.hp <= 0) continue;
            if (losesTurnOutright(holder) || this.isMoveBlockedByCategory(holder.id, moveName)) continue;
            const direction = isEnemy(holder) !== isEnemy(user)
                ? deltaToDir(user.position.x - holder.position.x, user.position.y - holder.position.y)
                : holder.direction;
            const copy: EntityAction = { type: 'attack', moveName, direction, calledMove: true };
            if (this.holdsBack(holder, copy)) continue;
            this.dancedThisTurn.add(holder.id);
            holder.direction = direction;
            this.addMessage('dungeon.log.ability.dancer', { name: who(holder), ability, move: moveName });
            await this.strikeOutOfTurn(holder, copy);
        }
    }

    /**
     * Does this use of `action` earn its move a rank point if it hurts a foe
     * (doc 87 §3.4, §4)? Only a cast move (not the regular attack, not a
     * move another one called), only on a run with a ledger, and only by a
     * body carrying the team's ranks: the leader and the player's own roster
     * partners. A story guest, an escort, a peer's mirror, a decoy and every
     * foe carry none, so they never earn.
     */
    private earnsMoveRank(attacker: DungeonEntity, action: EntityAction): boolean {
        if (!this.moveRankLedger || !action.moveName || action.calledMove) return false;
        if (!attacker.moveRanks || attacker.isRemotePeer || attacker.isDecoy) return false;
        return attacker === this.playerAdapter || attacker.isPlayer || attacker.isAlly;
    }

    /**
     * Our own strike, resolved by the floor host (doc 87 §6): the owner earns
     * its own rank points, never the host. `foeHurtBy` is the host's word on
     * which of the action's moves took HP off a foe (`strikeResolved.
     * foeHurtBy`); each earns one point here, through the same ledger, cap
     * and rank-up as a strike this engine resolved. Only the moves this
     * action cast count (the move, or the linked chain it heads), so a list
     * naming anything else earns nothing for it. An older host sends no list,
     * and the strike earns nothing.
     */
    earnHostStrikeRanks(action: EntityAction, foeHurtBy: readonly string[] | undefined): void {
        if (!foeHurtBy?.length || !this.earnsMoveRank(this.playerAdapter, action)) return;
        const cast = new Set(this.linkedChainFor(action));
        for (const moveName of new Set(foeHurtBy)) {
            if (cast.has(moveName)) this.earnMoveRankPoint(moveName);
        }
    }

    /**
     * Did one strike deal damage to a foe of `attacker`? A miss, a guard, an
     * immunity, a heal and damage only to allies did not (doc 87 §3.4). Read
     * before the strike's knockouts leave the board.
     */
    private damagedFoe(attacker: DungeonEntity, results: readonly CombatResult[]): boolean {
        return results.some(result => {
            if (!result.hit || result.damage <= 0 || !result.targetId) return false;
            const target = this.getEntitiesById(result.targetId);
            return !!target && target !== attacker && isEnemy(target) !== isEnemy(attacker);
        });
    }

    /**
     * One rank point for `moveName` (doc 87 §3.4), and a rank-up at once
     * when it crosses a threshold (§4): every body carrying the team's ranks
     * fights at the new rank from its next use, the max PP the rank adds
     * rises on each body that knows the move, its current PP by the same
     * amount (a rank-up never feels like losing PP), and the log says so.
     * No RNG is drawn.
     */
    private earnMoveRankPoint(moveName: string): void {
        const earned = this.moveRankLedger?.earn(moveName);
        if (!earned || earned.toRank === earned.fromRank) return;
        const ranks = this.moveRankLedger!.ranks();
        const ppGain =
            moveRankStep(moveName, earned.toRank).ppBonus - moveRankStep(moveName, earned.fromRank).ppBonus;
        const team: DungeonEntity[] = [this.playerAdapter, ...this.entityGrid.getAllAllies()];
        for (const body of team) {
            if (!body.moveRanks || body.isRemotePeer || body.isDecoy) continue;
            body.moveRanks = ranks;
            if (ppGain <= 0) continue;
            for (const slot of this.ppTracker.getMoveSlotsForEntity(body.id) ?? []) {
                if (moveRankKey(slot.name) === earned.moveId) this.ppTracker.raiseMaxPp(body.id, slot.name, ppGain);
            }
        }
        this.addMessage('dungeon.log.move.rank-up', { move: moveName, rank: earned.toRank });
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * The leader's cast was turned away (a seal, a lock, Struggle, no PP).
     * When nothing of the turn is on the wire yet, the turn's action is not
     * what happened (`attackMirror.refused`).
     */
    private refuseMirroredCast(): void {
        const mirror = this.attackMirror;
        if (mirror && !mirror.sent) mirror.refused = true;
    }

    /**
     * Resolve one strike at its hit frame and, when it is the local player's
     * in a mirrored attack turn, put it on the wire right behind itself
     * (doc 51 §1). The bracket is synchronous — `resolve` never awaits — so
     * nothing but this strike's own reports can land inside it, and those
     * leave after the strike they belong to.
     *
     * Only WHEN a message is sent changes here. `resolve` runs exactly where
     * it always did, and nothing in the bracket draws from `gameplayRng`.
     */
    private resolveMirrored(
        attacker: DungeonEntity,
        action: EntityAction,
        resolve: () => CombatResult[],
        struggle = false,
    ): CombatResult[] {
        const mirror = attacker === this.playerAdapter ? this.attackMirror : null;
        if (!mirror || !this.onPlayerStrikeHit) return resolve();
        this.onPlayerStrikeResolving?.();
        let results: CombatResult[] = [];
        this.strikeLog = [];
        this.strikeSwap = null;
        const logEnds = new Map<CombatResult, number>();
        this.strikeLogEnds = logEnds;
        try {
            results = resolve();
            return results;
        } finally {
            const log = this.strikeLog;
            const swapWith = this.strikeSwap;
            this.strikeLog = null;
            this.strikeSwap = null;
            this.strikeLogEnds = null;
            const followUp = mirror.sent;
            mirror.sent = true;
            this.onPlayerStrikeHit({
                // A refused turn action never went off: the strike that does
                // go out first is what happened, and carries its own.
                action: followUp || mirror.refused ? action : mirror.action,
                ...(struggle ? { struggle } : {}),
                vfx: vfxHitsFromResults(results),
                sfx: strikeSfxFromResults(results),
                hitDelayMs: Math.round(attacker.getAttackHitDelayMs?.() ?? 0),
                animMs: Math.round(attacker.getAttackAnimMs?.() ?? 0),
                followUp,
                // Read now, before the KO'd bodies leave the grid.
                // Each hit says where its own lines end, so every other
                // screen prints them as that hit lands (doc 55 §4.2).
                hits: replicatedHitsFromResults(
                    results,
                    { entityById: id => this.getEntitiesById(id), localPeerId: this.localPeerId?.() },
                    true,
                    logEnds,
                ),
                log,
                ...(swapWith !== null ? { swapWith } : {}),
            });
        }
    }

    private async processEntity(
        entity: DungeonEntity,
        opts?: {
            deferMoveAnim?: (anim: Promise<void>) => void;
            /** Queue the attack instead of running it — the round loop runs
             *  the queued thunks after the shared movement batch. `last`:
             *  Stall or Mycelium Might puts it off to the round's end
             *  (`abilityActsLast`). */
            deferAttack?: (run: () => Promise<void>, last: boolean) => void;
        },
    ): Promise<void> {
        const deferMoveAnim = opts?.deferMoveAnim;
        // The bag hook (doc 88 §3): the leader's action, or the last body's,
        // may have changed the bag or the team.
        this.syncExclusiveGrants();
        // Never act while fainted (removal may still be pending this phase)
        if (entity.stats.hp <= 0) return;
        if (!this.canTakeTurn(entity)) {
            this.store.syncEntities(this.snapshotEntities());
            return;
        }
        // Item Master IQ: an ally in need eats what it is holding, and that
        // is its turn.
        if (await this.useHeldItemIfNeeded(entity)) {
            this.store.syncEntities(this.snapshotEntities());
            return;
        }
        const action = await this.decideEntityAction(entity);
        if (!action) return;

        if (action.type === 'attack' && opts?.deferAttack) {
            const aimed = this.aimedAtFoe(entity, action);
            const leaderWalked = this.leaderWalkedSinceAllies;
            // Alive-check at RUN time: an enemy strike may fell the attacker
            // between its decision and the queued execution
            opts.deferAttack(async () => {
                if (entity.stats.hp <= 0) return;
                const spared = !action.chargedRelease && this.sparesBondedFoe(entity, action);
                if (spared || (aimed && !this.aimedAtFoe(entity, action))) {
                    await this.chooseAgain(entity, leaderWalked);
                    return;
                }
                await this.performLinkedEntityAttack(entity, action);
            }, abilityActsLast(entity, action.moveName));
            this.store.syncEntities(this.snapshotEntities());
            return;
        }
        await this.carryOutEntityAction(entity, action, deferMoveAnim);
    }

    /** What an AI body does this turn, its locks and its confusion applied. Null when its AI threw. */
    private async decideEntityAction(entity: DungeonEntity): Promise<EntityAction | null> {
        let decided: EntityAction;
        try {
            decided = await entity.waitForAction(this);
        } catch (error) {
            console.error(`[TurnEngine] ${entity.speciesName} AI failed`, error);
            return null;
        }
        return this.applyEncore(
            entity,
            this.chargedRelease(entity) ?? this.redirectIfConfused(entity, decided),
        );
    }

    /**
     * Would this partner's attack, as decided, land on a foe right now? Asked
     * when it is decided and again when its swing comes, which is after every
     * partner ahead of it has struck: a yes that became a no is a target that
     * is gone. So a move that never needed a foe (a heal, a Swords Dance) is
     * never taken back, and a line whose first foe fell still flies at the
     * next one behind it. Reads the board only and draws nothing.
     *
     * Never for a two-turn release, whose charge is already paid, nor for a
     * confused swing, whose aim was not the partner's own.
     */
    private aimedAtFoe(entity: DungeonEntity, action: EntityAction): boolean {
        if (!entity.isAlly || action.chargedRelease || action.confused) return false;
        const facing = entity.direction;
        entity.direction = action.direction ?? facing;
        try {
            return RangeResolver.findTargetsInRange(entity, action.moveName ?? REGULAR_ATTACK_MOVE, this).some(
                body => body.stats.hp > 0 && areHostile(entity, body),
            );
        } finally {
            entity.direction = facing;
        }
    }

    /**
     * The foe a partner chose its attack for went down, or was moved out of
     * reach, before its swing (player report 2026-12-26: it used the move
     * anyway and wasted the PP). Its turn is still its own, so it chooses once
     * more on the board as it stands, before any PP is paid: another foe, a
     * step, or a wait. What already happened this turn (`canAct`, its held
     * item) is not asked again.
     *
     * The team's walk is over by now, so a step plays on its own and its trap
     * springs straight after. `leaderWalked` is what the partner was told of
     * the leader when it first chose: the round has cleared it since, and a
     * leader who walked must not read as one standing his ground.
     */
    private async chooseAgain(entity: DungeonEntity, leaderWalked: boolean): Promise<void> {
        const cleared = this.leaderWalkedSinceAllies;
        this.leaderWalkedSinceAllies = leaderWalked;
        let action: EntityAction | null;
        try {
            action = await this.decideEntityAction(entity);
        } finally {
            this.leaderWalkedSinceAllies = cleared;
        }
        if (!action) return;
        const walks: Promise<void>[] = [];
        await this.carryOutEntityAction(entity, action, walk => walks.push(walk));
        if (walks.length === 0) return;
        await this.awaitAnimation(Promise.all(walks), 'ally-second-choice');
        await this.drainTrapSteps();
    }

    /** Do what an AI body decided, now. A step's walk goes to `deferMoveAnim` when the caller waits for it itself. */
    private async carryOutEntityAction(
        entity: DungeonEntity,
        action: EntityAction,
        deferMoveAnim?: (anim: Promise<void>) => void,
    ): Promise<void> {
        const oldPos = { ...entity.position };
        if (action.type === 'attack') {
            await this.performLinkedEntityAttack(entity, action);
        } else if (action.type === 'breakWall' && action.targetPosition) {
            // An ally opening the wall a foe stands in, so its next swing
            // reaches (owner 2026-12-06). Its turn; the foe stays put.
            if (action.direction) entity.direction = action.direction;
            this.breakWallUnder(entity, action.targetPosition);
            await entity.executeAction(action, this);
        } else if (action.type === 'move' && action.targetPosition && deferMoveAnim) {
            // Grid commits NOW (enemy-batch pattern) — the walk tween is
            // cosmetic, so the caller may let it play out instead of
            // stalling the round on it.
            const swap = this.commitStep(entity, oldPos, action.targetPosition);
            this.applyTerrainHazard(entity, action.targetPosition);
            this.announceEscortMove(entity, action.targetPosition, action.direction);
            this.reportShopkeeperSwap(swap);
            this.queueTrapStep(entity, action.targetPosition);
            deferMoveAnim(entity.executeAction(action, this));
        } else {
            // A step into rock opens it before the walk, not after.
            if (action.type === 'move' && action.targetPosition) this.breakWallUnder(entity, action.targetPosition);
            await entity.executeAction(action, this);

            if (action.type === 'move' && action.targetPosition) {
                const swap = this.commitStep(entity, oldPos, action.targetPosition);
                this.applyTerrainHazard(entity, action.targetPosition);
                this.announceEscortMove(entity, action.targetPosition, action.direction);
                this.reportShopkeeperSwap(swap);
                await this.checkEntityTrap(entity, action.targetPosition);
            }
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Item Master IQ, the turn half (`ItemUseHandler.useHeldItem`). The scene
     * persists the emptied hand through `ITEM_TAKEN`, the event a held item
     * leaving a Pokémon's hand already raises, or the next floor would build
     * the ally holding the berry it ate.
     */
    private async useHeldItemIfNeeded(entity: DungeonEntity): Promise<boolean> {
        const itemKey = entity.heldItem;
        if (!itemKey || !(await this.itemHandler.useHeldItem(entity, this))) return false;
        EventBus.emit(AppEvents.ITEM_TAKEN, { targetId: entity.id, itemKey });
        return true;
    }

    /**
     * Item Master IQ, the faint half: an ally's HELD Reviver Seed revives it
     * as the leader's bag seed revives the leader — at once, with no prompt,
     * and nothing spent from the bag. The emptied hand is persisted the way
     * `useHeldItemIfNeeded` does it. A stuck seed cannot be used (doc 30 §1.4).
     */
    private reviveFromHeldSeed(ally: DungeonEntity): boolean {
        if (!ally.isAlly || ally.stats.hp > 0 || ally.heldItemSticky || !iqItemMaster(ally)) return false;
        // Klutz: it will not eat a seed it is holding (`held-item-gate.ts`).
        if (heldItemSilenced(ally)) return false;
        const itemKey = ally.heldItem;
        const def = itemKey ? getItemDef(itemKey) : undefined;
        if (!itemKey || def?.effect.kind !== 'revive') return false;
        ally.heldItem = null;
        this.applyRevive(ally, def.effect.full === true);
        this.addMessage(REVIVED, { item: def.name, name: who(ally) });
        EventBus.emit(AppEvents.ITEM_TAKEN, { targetId: ally.id, itemKey });
        this.store.syncEntities(this.snapshotEntities());
        this.onAllyRevived?.(ally);
        return true;
    }

    /**
     * Reviser Seed (a lookalike, doc 06 §3.12, #6643), the faint half Item
     * Master gives a held Reviver Seed, answered the Reviser's way: the
     * revive line, then the ally bursts out laughing and faints again. It
     * stays fainted, and the seed in its hand becomes a Plain Seed (held,
     * not stuck), persisted through `ITEM_GIVEN` like any new item in a hand.
     *
     * The same guards as `reviveFromHeldSeed`: an ally with Item Master, a
     * seed that is not stuck, and no Klutz (`workingHeldItem`). The seed is
     * a `lookalike` effect, never a `revive`, so the real revive path, the
     * leader's intercept and the bag's prompt all keep refusing it.
     */
    private reviseFromHeldSeed(ally: DungeonEntity): boolean {
        if (!ally.isAlly || ally.stats.hp > 0 || ally.heldItemSticky || !iqItemMaster(ally)) return false;
        const itemKey = workingHeldItem(ally);
        const def = itemKey ? getItemDef(itemKey) : undefined;
        if (def?.effect.kind !== 'lookalike' || def.effect.variant !== 'reviser') return false;
        const name = who(ally);
        this.addMessage(LOOKALIKE_LOG.reviser.revived, { name, item: def.name });
        this.addMessage(LOOKALIKE_LOG.reviser.laughing, { name });
        ally.heldItem = PLAIN_SEED_ITEM_ID;
        ally.heldItemSticky = false;
        this.addMessage(LOOKALIKE_LOG.reviser.plain, {
            item: def.name,
            result: getItemDef(PLAIN_SEED_ITEM_ID)?.name ?? PLAIN_SEED_ITEM_ID,
        });
        EventBus.emit(AppEvents.ITEM_GIVEN, { targetId: ally.id, itemKey: PLAIN_SEED_ITEM_ID, returnedItemKey: null });
        return true;
    }

    /**
     * Collector IQ (`iqCollector`): a foe the holder knocked out may leave a
     * tier-1 deposit box where it fell. Only the KO'ing Pokémon's own client
     * rolls it: a local KO here through `defeatEntity` (a teammate's KO
     * arrives with their mirror as the killer, and the floor host never
     * rolls for one), and our own KO the floor host resolved and ordered
     * back (a non-host's strike, the host's own throw) through
     * `settleOwnOrderedKill`. So one screen rolls and `scatterItem`'s
     * `ITEM_DROPPED` replicates the box to the party. Nothing is drawn for a
     * killer without the skill, so the seeded stream is untouched for them.
     */
    private rollCollectorDrop(killer: DungeonEntity | undefined, at: GridPosition): boolean {
        if (!killer || killer.isRemotePeer || !(killer.isPlayer || killer.isAlly) || !iqCollector(killer)) return false;
        if (gameplayRng() >= COLLECTOR_BOX_DROP_CHANCE) return false;
        this.leaveBox(pick(COLLECTOR_BOXES), at);
        return true;
    }

    /**
     * The Treasure Box (doc 88 §5, EX-4b): any foe our side knocked out may
     * leave one, at the chance the scene set (`setTreasureBoxChance`).
     * Rolled by the same one client as `rollCollectorDrop`, for the reasons
     * given there. The KO'ing Pokémon's own `boxDropUp` item raises the
     * chance (EX-4c, `exclusiveBoxDropScalar`), never the number of draws.
     * Nothing is drawn at 0, or for a knockout that is not ours. Returns
     * whether the roll was won, as `rollCollectorDrop` does. The box
     * remembers `foe`, the species that fell, in its item id (EX-4d); that
     * takes no draw.
     */
    private rollTreasureBoxDrop(killer: DungeonEntity | undefined, at: GridPosition, foe: string): boolean {
        if (this.treasureBoxChance <= 0) return false;
        if (!killer || killer.isRemotePeer || !(killer.isPlayer || killer.isAlly)) return false;
        const dropChance = Math.min(1, this.treasureBoxChance * exclusiveBoxDropScalar(killer.stats));
        if (!chance(dropChance)) return false;
        this.leaveBox(treasureBoxLeftBy(foe), at);
        return true;
    }

    /**
     * The Poké a `pokeDropUp` item brings (doc 88 §8 EX-6g): one of the
     * floor's ordinary piles, held to one stack as Pay Day's is, from a foe
     * its holder knocked out. EoS's rule: on the runs whose foes leave
     * Treasure Boxes, and only when this one left no box. Rolled by the same
     * one client as the boxes, whose `ITEM_DROPPED` tells the party. Nothing
     * is drawn for a killer without the item.
     */
    private rollPokeDrop(killer: DungeonEntity | undefined, at: GridPosition): void {
        if (this.treasureBoxChance <= 0) return;
        if (!killer || killer.isRemotePeer || !(killer.isPlayer || killer.isAlly)) return;
        const item = exclusiveItemOfKind(killer.stats, 'pokeDropUp');
        if (!item || !chance(BALANCE.exclusiveItems.pokeDropChance)) return;
        const amount = payDayPile(() => this.dungeonState.rollMoneyPile(gameplayRng));
        if (!this.scatterItem(POKE_MONEY_ITEM_ID, at, false, amount, true)) return;
        this.addMessage('dungeon.log.item.exclusive-poke', { name: who(killer), item, amount });
    }

    /**
     * What one knockout may leave: the boxes, and the Poké of the killer's
     * bag item when no box came. Collector rolls first, so its draws are the
     * ones it always took; when both boxes land, `scatterItem` puts the
     * second on the next free tile.
     */
    private rollFoeDrops(killer: DungeonEntity | undefined, at: GridPosition, foe: string): void {
        const collected = this.rollCollectorDrop(killer, at);
        const boxed = this.rollTreasureBoxDrop(killer, at, foe);
        if (!collected && !boxed) this.rollPokeDrop(killer, at);
    }

    /** Lay a box a fallen foe left, and say so. */
    private leaveBox(box: string, at: GridPosition): void {
        if (!this.scatterItem(box, at, false, 1, true)) return;
        // "The Nifty Box fell to the ground." — the line a thrown item's
        // landing prints, said here of the box the foe left.
        this.addMessage('dungeon.log.item.throw-landed', { item: getItemDef(box)?.name ?? box });
    }

    private getSortedEnemies(): DungeonEntity[] {
        const playerPos = this.playerAdapter.position;
        return [...this.enemies].sort((a, b) => {
            return manhattan(a.position, playerPos) - manhattan(b.position, playerPos);
        });
    }

    /**
     * A body's HP and statuses as the HUD shows them: an area move's later
     * target keeps what it had until its hit lands (doc 07 §3.5).
     */
    private shownVitals(entity: DungeonEntity): ShownVitals {
        return (
            this.areaHits.shown(entity.id) ?? { hp: entity.stats.hp, statuses: entity.statuses ?? [], stages: entity.stats }
        );
    }

    /**
     * A stage change the resolver applied: its arrows pop now, or, on an area
     * move's later target, when that hit lands (doc 07 §3.5). The body's
     * persistent arrows wait with them, reading its stages as the screen
     * shows them until then.
     */
    showStatStageChange(target: DungeonEntity, changes: Record<string, number>): void {
        const arrows = { ...changes };
        if (!this.areaHits.hold(() => target.showStatStageChange?.(arrows))) {
            target.showStatStageChange?.(changes);
            return;
        }
        this.heldStages.add(target);
        target.showStatStages?.(this.areaHits.shown(target.id)?.stages ?? null);
    }

    /** A hit landed: each held body's arrows read the next one's stages, or the live ones once none is left. */
    private syncHeldStages(): void {
        for (const body of this.heldStages) {
            const shown = this.areaHits.shown(body.id);
            body.showStatStages?.(shown?.stages ?? null);
            if (!shown) this.heldStages.delete(body);
        }
    }

    private snapshotEntities(): DungeonEntitySnapshot[] {
        const snapshots: DungeonEntitySnapshot[] = [];

        // Player
        const player = this.shownVitals(this.playerAdapter);
        snapshots.push({
            id: this.playerAdapter.id,
            speciesName: this.playerAdapter.speciesName,
            ...(this.playerAdapter.nickname ? { nickname: this.playerAdapter.nickname } : {}),
            pokemonId: this.playerAdapter.pokemonId,
            position: { ...this.playerAdapter.position },
            direction: this.playerAdapter.direction,
            stats: { ...this.playerAdapter.stats, hp: player.hp },
            moves: [...this.playerAdapter.moves],
            moveSlots: this.withRankPoints(
                this.annotateFriendlyFire(this.ppTracker.getMoveSlotsForEntity(this.playerAdapter.id)),
                this.playerAdapter,
            ),
            isPlayer: true,
            isAlly: false,
            isShiny: this.playerAdapter.isShiny === true,
            ...(this.playerAdapter.looks ? { looks: this.playerAdapter.looks } : {}),
            megaForme: this.playerAdapter.megaForme,
            ...(this.playerAdapter.formeSpecies ? { formeSpecies: this.playerAdapter.formeSpecies } : {}),
            statuses: player.statuses.map(s => ({ ...s })),
            heldItem: this.playerAdapter.heldItem ?? null,
            heldItemSticky: this.playerAdapter.heldItemSticky === true,
            ...this.gasOver(this.playerAdapter),
            ...this.mapRevealsOf(this.playerAdapter),
        });

        // Enemies
        for (const enemy of this.enemies) {
            const shown = this.shownVitals(enemy);
            if (shown.hp <= 0) continue;
            snapshots.push({
                id: enemy.id,
                speciesName: enemy.speciesName,
                pokemonId: enemy.pokemonId,
                position: { ...enemy.position },
                direction: enemy.direction,
                stats: { ...enemy.stats, hp: shown.hp },
                moves: [...enemy.moves],
                moveSlots: this.ppTracker.getMoveSlotsForEntity(enemy.id),
                isPlayer: false,
                isAlly: enemy.isAlly,
                isShiny: enemy.isShiny === true,
                statuses: shown.statuses.map(s => ({ ...s })),
            });
        }

        // Party allies + escorts live only in the entity grid, not in
        // this.enemies — without this loop the HUD never sees ally vitals.
        // Remote-peer mirrors stay out: teammates already render as ghosts
        // and live in the presence sidebar, not the ally HUD.
        const snapshotted = new Set(snapshots.map(s => s.id));
        for (const ally of this.entityGrid.getAllAllies()) {
            const shown = this.shownVitals(ally);
            if (snapshotted.has(ally.id) || shown.hp <= 0 || ally.isRemotePeer) continue;
            snapshots.push({
                id: ally.id,
                speciesName: ally.speciesName,
                ...(ally.nickname ? { nickname: ally.nickname } : {}),
                ...(ally.isRosterMember ? { isRosterMember: true } : {}),
                pokemonId: ally.pokemonId,
                position: { ...ally.position },
                direction: ally.direction,
                stats: { ...ally.stats, hp: shown.hp },
                moves: [...ally.moves],
                moveSlots: this.withRankPoints(this.withLinkFlags(this.ppTracker.getMoveSlotsForEntity(ally.id), ally.id), ally),
                isPlayer: false,
                isAlly: true,
                isShiny: ally.isShiny === true,
                ...(ally.looks ? { looks: ally.looks } : {}),
                megaForme: ally.megaForme,
                ...(ally.formeSpecies ? { formeSpecies: ally.formeSpecies } : {}),
                statuses: shown.statuses.map(s => ({ ...s })),
                heldItem: ally.heldItem ?? null,
                heldItemSticky: ally.heldItemSticky === true,
                ...this.gasOver(ally),
                ...this.mapRevealsOf(ally),
            });
        }

        return snapshots;
    }

    /** The floor's Neutralizing Gas, for a team body's snapshot: a move card under one shows no converted type. */
    private gasOver({ neutralizingGas }: DungeonEntity): Pick<DungeonEntitySnapshot, 'neutralizingGas'> {
        return neutralizingGas ? { neutralizingGas } : {};
    }

    /** Frisk, for a team body's snapshot: nothing at all when its ability shows nothing. */
    private mapRevealsOf(entity: DungeonEntity): Pick<DungeonEntitySnapshot, 'mapReveals'> {
        const mapReveals = abilityMapReveals(entity);
        return mapReveals.length > 0 ? { mapReveals } : {};
    }

    /**
     * Where the round loop is, for `loopDiagnostics()` and nothing else: no
     * game rule reads either field. `stage` is the last point the loop
     * passed (overwritten as it goes); `awaiting` is every await it is
     * inside right now that can hold a round with no bound of its own — a
     * faint tween, a damage flash, an ally's turn, a prompt. A round that
     * never ends then names the await it is stuck in, and for how long
     * (e2e tutorial-skip, 2026-10-17: the leader's prompt stopped coming
     * back mid-fight, with nothing on screen to say why).
     *
     * `trace` is where the time of the round so far went: a round of many
     * short steps is long, not stuck, and only their list tells which.
     */
    private stage: { label: string; since: number } = { label: 'not-started', since: performance.now() };
    private readonly awaiting: { label: string; since: number }[] = [];
    private readonly trace = new RoundTrace();
    /** How fast the partner phase under way plays its hits; the player's own time is left out. */
    private readonly partnerPace = new PartnerPhasePace(() => {
        this.samplePlayerWait();
        return this.trace.now();
    });

    private atStage(label: string): void {
        this.stage = { label, since: performance.now() };
        this.trace.atStage(label);
    }

    /**
     * Track one await for `loopDiagnostics()`. Returns the SAME promise, so
     * the awaiting code takes no extra microtask and the round's ordering is
     * exactly what it was untracked. The work is STARTED in here, once it is
     * on the list: what it awaits before its first pause is then inside it.
     */
    private tracked<T>(label: string, start: () => Promise<T>): Promise<T> {
        const entry = { label, since: performance.now() };
        this.awaiting.push(entry);
        const step = this.trace.enter(label);
        const done = () => {
            const at = this.awaiting.indexOf(entry);
            if (at >= 0) this.awaiting.splice(at, 1);
            this.trace.leave(step);
        };
        let work: Promise<T>;
        try {
            work = start();
        } catch (error) {
            done();
            throw error;
        }
        work.then(done, done);
        return work;
    }

    /**
     * A round has run `BALANCE.roundHoldReportMs` past the leader's action,
     * and again each time it passes that: whoever listens says what held it
     * (`loopDiagnostics`). Time spent waiting on the player is not counted
     * (`waitsOnPlayer`), nor is the round reported while it is.
     */
    onRoundHeld?: () => void;
    /** Whether the game waits on the player: a question inside the round, a dialog, a scene. Unset = never. */
    waitsOnPlayer?: () => boolean;
    private roundMenuTimer: ReturnType<typeof setTimeout> | undefined;
    private roundReportTimer: ReturnType<typeof setTimeout> | undefined;

    /** Look at `waitsOnPlayer` now: the scene calls this every frame, so a question is timed from open to close. */
    samplePlayerWait(): void {
        this.trace.waitOnPlayer(this.waitsOnPlayer?.() === true);
    }

    /** Time the round from the leader's action to the next prompt; nothing here moves the round. */
    private watchRound(): void {
        this.endRoundWatch();
        if (!this.running) return;
        this.samplePlayerWait();
        this.trace.begin();
        let due = BALANCE.roundHoldReportMs;
        const look = () => {
            this.samplePlayerWait();
            const left = due - this.trace.roundMs();
            if (this.trace.waitingOnPlayer || left >= 1) {
                this.roundReportTimer = setTimeout(look, Math.max(left, ROUND_LOOK_AGAIN_MS));
                return;
            }
            due = this.trace.roundMs() + BALANCE.roundHoldReportMs;
            this.roundReportTimer = setTimeout(look, BALANCE.roundHoldReportMs);
            this.onRoundHeld?.();
        };
        this.roundMenuTimer = setTimeout(() => this.store.setRoundHeld?.(true), BALANCE.roundHoldMenuMs);
        this.roundReportTimer = setTimeout(look, BALANCE.roundHoldReportMs);
    }

    private endRoundWatch(): void {
        clearTimeout(this.roundMenuTimer);
        clearTimeout(this.roundReportTimer);
        this.trace.end();
        if (this.store.roundHeld?.()) this.store.setRoundHeld(false);
    }

    /** A copy of the loop's state, for a probe that has stopped getting prompts. */
    loopDiagnostics() {
        const now = performance.now();
        const body = (entity: DungeonEntity) => ({
            id: entity.id, species: entity.speciesName, hp: entity.stats.hp, maxHp: entity.stats.maxHp,
            position: { ...entity.position },
            statuses: (entity.statuses ?? []).map(status => ({ type: status.type, turnsLeft: status.turnsLeft })),
            ...(entity.midStep ? { midStep: true } : {}),
            ...(entity.isPassive ? { passive: true } : {}),
        });
        return {
            running: this.running, halted: this.halted,
            phase: this.getPhase(), turn: this.getTurnNumber(),
            promptOpen: this.playerAdapter.promptOpen, acceptsActions: this.playerAcceptsActions(),
            stage: { label: this.stage.label, ms: Math.round(now - this.stage.since) },
            awaiting: this.awaiting.map(entry => ({ label: entry.label, ms: Math.round(now - entry.since) })),
            round: this.trace.report(),
            speedSlot: this.playerSpeedSlot,
            pendingExternalTicks: this.pendingExternalTicks.length,
            pacing: this.getPacingReport(),
            leader: { ...body(this.playerAdapter), charging: this.playerAdapter.stats.charging ?? null },
            allies: this.entityGrid.getAllAllies().map(body),
            enemies: this.enemies.map(body),
        };
    }

    /** `phase` turns 'player', and `onPlayerPhase` claims it before any prompt opens. */
    private beginPlayerPhase(): void {
        // Neutralizing Gas: a body that came onto the floor by no door of
        // the engine's (a teammate's mirror) or stood up again is settled
        // once a round.
        this.announceNeutralizingGas();
        // The world round a carried step completed is still that step's.
        this.leaderVacated = this.carriedLeaderStep?.vacated ?? null;
        this.store.setPhase('player');
        this.onPlayerPhase?.();
    }

    private yieldFrame(): Promise<void> {
        return new Promise(resolve => requestAnimationFrame(() => resolve()));
    }

    private delayMs(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Park on the closed co-op turn gate until something the loop acts on
     * changes (doc 51 §1): the gate opens (`externalTurnGateOpened` — the
     * host's reply, or the replay that closed input finishing), a world round
     * is queued (`requestExternalTick`), or the engine halts. The bound only
     * backs up a wake that never came; the loop re-reads every branch on
     * return, so waking early is always safe.
     */
    private async waitForTurnGate(): Promise<void> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const woken = new Promise<void>(resolve => {
            this.wakeTurnGate = resolve;
            timer = setTimeout(resolve, BALANCE.turnGateWakeBoundMs);
        });
        try {
            await Promise.race([woken, this.externalTurnGateOpened?.() ?? woken]);
        } finally {
            clearTimeout(timer);
            this.wakeTurnGate = null;
        }
    }

    /**
     * UI-animation awaits must never wedge the turn loop: a stalled tween
     * or dropped completion callback costs a skipped animation, not the
     * run (the warp-trap input freeze was exactly this class of hang).
     *
     * Hitting the bound is silent to the player by design — that is the
     * point of the bound — so it is counted here instead. `getPacingReport()`
     * is how the pacing probe sees the freeze the bound just absorbed.
     *
     * A replay far behind the host waits for none of them (`replayFarBehind`).
     */
    private async awaitAnimation(
        p: Promise<unknown> | undefined,
        label: AnimationAwaitLabel,
        timeoutMs = ANIMATION_BOUND_MS,
    ): Promise<void> {
        if (!p) return;
        if (this.replayFarBehind?.()) {
            // Nobody waits, so nobody hears it fail either (as past the bound).
            p.catch(() => undefined);
            return;
        }
        this.animationAwaits++;
        const stalled = Symbol('stalled');
        const step = this.trace.enter(label);
        try {
            const outcome = await Promise.race([p, this.delayMs(timeoutMs).then(() => stalled)]);
            if (outcome === stalled) {
                this.animationStalls.set(label, (this.animationStalls.get(label) ?? 0) + 1);
            }
        } finally {
            this.trace.leave(step);
        }
    }

    /**
     * Round mode: see the leader's committed step to its landing, or hand it
     * to the world round it completed (`carriedLeaderStep`).
     *
     * A round queued before he lands (already queued at the commit, as a
     * lone host's is, or arriving mid-step when a teammate's action
     * completes it) takes the step into its movement batch, so the round's
     * partners walk WITH him, the way a solo round's do. A round still open
     * when he lands is left alone: nothing moves on a round nobody has
     * completed. A puppet always waits the walk out here, since it has no
     * ally phase and replays its world on the host's word.
     */
    private async landOrCarryLeaderStep(walk: Promise<unknown>): Promise<void> {
        let landed = false;
        const step = walk.then(() => {
            landed = true;
        });
        if (this.isPuppet()) {
            await this.awaitAnimation(step, 'mp-player-move');
            return;
        }
        const roundQueued = new Promise<void>(resolve => {
            this.wakeOnRoundQueued = resolve;
            if (this.pendingExternalTicks.length > 0) resolve();
        });
        try {
            await this.awaitAnimation(Promise.race([step, roundQueued]), 'mp-player-move');
        } finally {
            this.wakeOnRoundQueued = null;
        }
        if (!landed && this.running && this.pendingExternalTicks.length > 0) {
            this.carriedLeaderStep = { walk: step, vacated: this.leaderVacated };
        }
    }

    /**
     * Animation stalls absorbed so far (cumulative for the engine's life —
     * callers that care about a window diff two snapshots).
     */
    getPacingReport(): TurnPacingReport {
        let stalls = 0;
        const stallsByLabel: Partial<Record<AnimationAwaitLabel, number>> = {};
        for (const [label, n] of this.animationStalls) {
            stalls += n;
            stallsByLabel[label] = n;
        }
        return { awaits: this.animationAwaits, stalls, stallsByLabel, boundMs: ANIMATION_BOUND_MS };
    }

    /**
     * Is the leader's action channel live — i.e. would a `submitAction` right
     * now be honoured rather than dropped? See `PlayerEntityAdapter.acceptsActions`
     * for why the store's `phase` cannot answer this.
     */
    playerAcceptsActions(): boolean {
        return this.playerAdapter.acceptsActions;
    }

    /**
     * Is the leader at an open action prompt right now? Narrower than
     * `playerAcceptsActions`, which stays true between prompts (an action
     * submitted then is parked for the next one) and so cannot tell a probe
     * that the round has finished and the next player phase has begun.
     */
    playerPromptOpen(): boolean {
        return this.playerAdapter.promptOpen;
    }

    // TurnEngineContext implementation
    getEntityAt(pos: GridPosition): DungeonEntity | undefined {
        return this.entityGrid.getAt(pos);
    }

    canMoveTo(entity: DungeonEntity, pos: GridPosition): boolean {
        // Ingrain (doc 30 §1.1, G4c) or a hold (immobilized: Bind, Sand
        // Tomb, Spider Web …): no walking. Asked here rather than at the step
        // sites because this is what the AI's pathing, the wander, the follow
        // and the confusion redirect all already ask — the leader's own step
        // is gated by the matching hook in DungeonPlayer, which owns that
        // input. Attacking is untouched, so a held enemy still hits what is
        // in reach (`STATUS_ACTIONS`).
        if (walkBlocker(entity)) return false;
        if (!this.isWalkableFor(entity, pos) && !this.breaksInto(entity, pos)) return false;
        if (!movementCornersClear(entity.position, pos, movementWallBlocker(entity, this))) return false;

        // No step ends on a mission client (2026-07-15): characters never
        // share a tile, so rescues trigger from an ADJACENT tile instead of
        // by walking over the client (tile-interaction-handler). A party
        // ally with no shorter way steps past one onto the tile beyond
        // (`EnemyAI.stepPastClient`); wild Pokémon go round.
        const tile = this.dungeonState.getTileStateAt(pos.x, pos.y);
        if (tile?.hasMissionClient) return false;
        // A Secret Bazaar keeper is solid for the same reason (doc 30
        // §1.3.2) — you are served across the counter, never from behind it.
        if (tile?.hasBazaarStall) return false;

        // Check if another entity occupies the tile. A party ally may still
        // step onto the calm shopkeeper: the commit trades the two
        // (`commitStep`), exactly as the leader's own walk past him does —
        // as long as he could stand where the ally stands (not a Water-type
        // ally's pool).
        const occupant = this.entityGrid.getAt(pos);
        if (occupant && occupant.id !== entity.id) {
            return (
                swapsPastShopkeeper(entity, occupant) &&
                this.isWalkableFor(occupant, entity.position)
            );
        }

        return true;
    }

    getTurnNumber(): number {
        return this.store.turnNumber();
    }

    getPhase(): TurnPhase {
        return this.store.phase();
    }

    addMessage(key: string | LogLine, params?: LogParams): void {
        const line = typeof key === 'string' ? logLine(key, params) : key;
        // The wire's copy goes now; the log's waits for an area move's
        // later target to land (doc 07 §3.5).
        this.strikeLog?.push(line);
        if (this.areaHits.holdLine(line)) return;
        this.store.addMessage(key, params);
    }

    /**
     * A line the scene prints for something a hit did (an escort or an
     * outlaw falling). It lands with that hit (doc 07 §3.5): after the
     * hit's own lines, so it never reads above the faint it follows, and
     * held with an area move's later target like them. Never on the
     * strike's wire copy: the scene's own lines never were, and the other
     * screens print theirs.
     */
    addLocalMessage(key: string, params?: LogParams): void {
        const line = logLine(key, params);
        if (this.targetHitLines) this.targetHitLines.push(line);
        else this.printLocalLine(line);
    }

    /**
     * Run `fn` once the blow resolving now has resolved every target and this
     * target's hit has landed on screen, behind its lines: a held hit's own
     * landing, else right after the synchronous resolution. Outside a blow it
     * runs on the next microtask.
     */
    afterHitLands(fn: () => void): void {
        if (!this.areaHits.hold(fn)) queueMicrotask(fn);
    }

    private printLocalLine(line: LogLine): void {
        if (!this.areaHits.holdLine(line)) this.store.addMessage(line);
    }

    /** An area move's target `index` is about to be hit: from the second on, hold what it shows. */
    beginTargetHit(index: number): void {
        this.flushTargetHitLines();
        this.areaHits.beginHit(index, this.everyoneOnFloor());
        this.targetHitLines = [];
    }

    /**
     * Target `index` resolved: inside a mirrored strike, its log lines end
     * here, and the scene's lines about it follow the hit's own.
     */
    endTargetHit(_index: number, _target: DungeonEntity, result: CombatResult): void {
        if (this.strikeLog && this.strikeLogEnds) this.strikeLogEnds.set(result, this.strikeLog.length);
        this.flushTargetHitLines();
    }

    private flushTargetHitLines(): void {
        const lines = this.targetHitLines ?? [];
        this.targetHitLines = null;
        for (const line of lines) this.printLocalLine(line);
    }

    hitStaggerMs(): number {
        return this.areaHits.staggerMs();
    }

    hitPace(): number {
        return this.areaHits.hitPace();
    }

    isWalkable(pos: GridPosition): boolean {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        return !!tile && tile.type !== 0;
    }

    /**
     * Type-based walkability (PMD terrain rules): water tiles need Water/
     * airborne/Ghost, lava needs Fire/airborne/Ghost, walls need Ghost.
     * Which liquid a dungeon's secondary tiles are is set by the scene
     * (fire-themed → lava, everything else → water).
     *
     * Two STATUSES reach terrain, both through `statusTraversal`: Exposed
     * (doc 30 §1.1, G4d), a Ghost that has been seen stops phasing through
     * walls (only `walls` moves; it keeps its water and its lava), and Slip
     * (the Slip Seed, doc 06 §3.12) lets its holder onto water, never lava
     * or a chasm. They are applied over the traversal rather than written
     * into `stats.traversal`, because that field is memoized off species
     * and ability and is meant to outlive any one floor — a status must
     * never be able to bake itself into it. The scene's check on the
     * leader's own step reads the same function.
     *
     * An Absolute Mover's walls are solid here (no `breakable` is passed to
     * `canEnterTile`): it breaks a wall rather than standing in one, so
     * sight lines, room checks and attack reach treat rock as rock for it.
     * Its STEPS are `breaksInto`'s (`canMoveTo`, an ally's pursuit).
     */
    isWalkableFor(entity: DungeonEntity, pos: GridPosition): boolean {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        if (!tile) return false;
        return canEnterTile(
            tile.type,
            statusTraversal(entity),
            this.secondaryTerrain,
            false,
            tile.impassable,
        );
    }

    setSecondaryTerrain(kind: SecondaryTerrainKind): void {
        this.secondaryTerrain = kind;
    }

    /**
     * What a tile IS and whether the leader may stand on it — the e2e read
     * behind `__pmdTestApi.tileAt()` (doc 30 §1.3). A probe that only looks
     * at the sprite cannot tell water from a blue floor variant, and one
     * that recomputes traversal itself is asserting against its own copy of
     * the rule rather than the engine's.
     */
    describeTile(pos: GridPosition): {
        x: number;
        y: number;
        /** DmaType: 0 wall, 1 secondary, 2 floor. */
        type: number;
        /** 'water' | 'lava' | 'chasm' when `type` is 1, else null. */
        terrain: SecondaryTerrainKind | null;
        walkableForLeader: boolean;
    } | null {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        if (!tile) return null;
        return {
            x: pos.x,
            y: pos.y,
            type: tile.type,
            terrain: tile.type === 1 ? this.secondaryTerrain : null,
            walkableForLeader: this.isWalkableFor(this.playerAdapter, pos),
        };
    }

    /**
     * Unclaimed floor loot, as THIS client sees it. Every peer keeps its own
     * copy of the floor's items (only the claim ledger is shared), so this
     * is what a two-client duplication probe compares — see
     * `__pmdTestApi.floorItems()`.
     */
    floorItems(): { x: number; y: number; itemKey: string; count: number }[] {
        return this.dungeonState.getItemLocations();
    }

    /** The mission clients standing on this floor (`__pmdTestApi.missionClients()`). */
    missionClients(): { x: number; y: number; missionId: string; kind: 'rescue' | 'deliver' }[] {
        return this.dungeonState.getMissionClientLocations();
    }

    /**
     * This client's traps, revealed or not — the twin of `floorItems` and
     * for the same reason. A trap that sprang, revealed or was SMASHED on
     * one screen and not another is invisible from inside one browser; two
     * tabs comparing this is what shows it (`__pmdTestApi.floorTraps()`).
     */
    trapLocations(): { x: number; y: number; trapType: string; revealed: boolean }[] {
        return this.dungeonState
            .getTrapLocations()
            .sort((a, b) => a.x - b.x || a.y - b.y);
    }

    /**
     * Where the remote-teammate mirrors stand (doc 10 §2).
     *
     * `RemotePeerEntity` is a sprite-less grid marker: it occupies a tile,
     * blocks a step and stops a thrown item, but `snapshotEntities` keeps it
     * OUT of the store's entity list on purpose — so nothing outside the
     * engine can see the one object most likely to be in a probe's way. A
     * two-client probe needs it to aim a throw down a clear line and to path
     * around whoever is standing in the corridor.
     */
    peerMirrors(): { id: string; x: number; y: number }[] {
        return this.entityGrid
            .getAllAllies()
            .filter(ally => ally.isRemotePeer)
            .map(ally => ({ id: ally.id, x: ally.position.x, y: ally.position.y }));
    }

    /**
     * TurnEngineContext: Toxic Debris (#6486, part 11) lays a seen trap on
     * `at`. Only on a solo floor: a laid trap is not in the floor's seed and
     * has no party wire field (Toxic Spikes the move is not offered for the
     * same reason), so on a party floor one screen would hold a trap the
     * others never see. Only on plain floor (`DmaType.FLOOR`) that holds no trap,
     * item, stairs, shop carpet, Bazaar stall or mission client, as a
     * generated trap never shares a tile with one. The scene draws it off
     * `TRAP_REVEALED`.
     */
    layAbilityTrap(at: GridPosition, trapType: string): boolean {
        if (this.puppetEnemyPhase !== undefined) return false;
        if (this.dataManager.getTileAt(at.x, at.y)?.type !== DmaType.FLOOR) return false;
        const state = this.dungeonState.getTileStateAt(at.x, at.y);
        if (state?.hasTrap || state?.hasBazaarStall || state?.hasMissionClient || tileRefusesFloorItem(state)) return false;
        if (this.dungeonState.isShopTileAt(at.x, at.y)) return false;
        this.dungeonState.setTrapAt(at.x, at.y, trapType, true);
        EventBus.emit(AppEvents.TRAP_REVEALED, { x: at.x, y: at.y, trapType });
        return true;
    }

    /** A trap occupies this tile — drives the Trap Avoider IQ ally-pathing skill. */
    hasTrapAt(pos: GridPosition): boolean {
        return !!this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasTrap;
    }

    /**
     * A hazard occupies this tile: a trap, not a boon tile (`trapIsHazard`,
     * so a Wonder Tile answers false). Drives Trap Avoider, trailing and
     * coasting; `hasTrapAt` still decides whether a step fires the tile.
     */
    hasTrapHazardAt(pos: GridPosition): boolean {
        const trap = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasTrap;
        return !!trap && trapIsHazard(trap.trapType);
    }

    /** A revealed hazard occupies this tile (never a Wonder Tile): partners route around it by default. */
    hasRevealedTrapAt(pos: GridPosition): boolean {
        const trap = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasTrap;
        return !!trap?.revealed && trapIsHazard(trap.trapType);
    }

    /** Unsprung Monster House tile — drives the House Avoider IQ ally-pathing skill. */
    isArmedMonsterHouseAt(pos: GridPosition): boolean {
        return this.dungeonState.monsterHouseArmed() && this.dungeonState.isMonsterHouseAt(pos.x, pos.y);
    }

    /** Water the leader could cast into, orthogonally beside it (doc 27 §2.3). */
    fishWaterBeside(): boolean {
        return waterBeside(
            (x, y) => this.dataManager.getTileAt(x, y)?.type,
            this.playerAdapter.position,
            this.secondaryTerrain,
        );
    }

    /** This tile is lava — drives the Lava Evader IQ ally-pathing skill. */
    isLavaAt(pos: GridPosition): boolean {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        return !!tile && isLavaTile(tile.type, this.secondaryTerrain);
    }

    // ─── Traps (doc 30 §1.2) ───

    /**
     * Run a sprung trap's effect and carry out the parts of it that need the
     * board (blasts, summons, the floor below). Returns true when the run has
     * to stop right here — the leader fell through a Pitfall, or was felled.
     *
     * This is the ONE trap resolution path: the leader's step, the leader's
     * speed sub-round step, and every enemy/ally step all come through here,
     * so a trap can never mean two different things depending on who stood
     * on it.
     *
     * `hiddenTrap` says nobody could see the trap when it was stepped on.
     * All it changes is that the damage does not turn a calm shopkeeper
     * (`ENTITY_DAMAGED.hiddenTrap`).
     */
    private async resolveTrap(
        entity: DungeonEntity,
        trapType: string,
        pos: GridPosition,
        hiddenTrap = false,
    ): Promise<boolean> {
        // The spring plays before the effect lands (`onTrapSpring`).
        await this.awaitAnimation(
            this.onTrapSpring?.({ at: { x: pos.x, y: pos.y }, trapType, entityId: entity.id }),
            'trap-spring',
        );
        const result = this.trapHandler.applyTrapEffect(trapType, entity, this);

        // MP (doc 30 §1.2): tell the floor, BEFORE the board effects below —
        // three of them can end this method early (a Pitfall, a blast, the
        // leader going down), and a trap that killed somebody is exactly the
        // one the rest of the party most needs to see on its floor.
        this.onTrapResolved?.({
            at: { x: pos.x, y: pos.y },
            trapType,
            entityId: entity.id,
            status: result.status,
            boosts: result.boosts,
        });
        // After the report, before the board effects: a Summon Trap's last
        // spring says it is spent, then the Pokémon it called arrive.
        this.spendTrapUse(pos);

        // Trip trap: the knocked-out stack lands on the floor. Nothing
        // consumed `droppedItemKey` before 2026-07-27, so the item was
        // announced and then deleted outright. The leader's stack came out
        // of the bag (`TrapEffectHandler.trip`); an ally's or a foe's out of
        // a hand, which no co-op refund pays back (#6482).
        if (result.droppedItemKey) {
            const foes = isEnemy(entity) && !this.carriesGoods.has(entity);
            this.scatterItem(result.droppedItemKey, entity.position, entity.isPlayer, 1, foes);
        }
        if (result.warp) this.warpEntity(entity);
        if (result.damage) {
            if (await this.applyTrapDamage(entity, result.damage, trapDisplayName(trapType), hiddenTrap)) return true;
        }
        if (
            result.blast &&
            (await this.applyTrapBlast(pos, result.blast, trapDisplayName(trapType), hiddenTrap))
        ) {
            return true;
        }
        if (result.alarm) await this.ringTrapAlarm(pos);
        if (result.grudge) this.layGrudge(result.grudge, entity);
        if (result.summon) await this.summonFromTrap(pos, result.summon);
        if (result.pitfall && this.applyPitfall(entity)) return true;

        this.store.syncEntities(this.snapshotEntities());
        return false;
    }

    /**
     * Count this spring against the trap's use limit, and take a spent trap
     * off the floor (owner 2026-12-02: a Summon Trap "only works 1 or twice
     * and that's it", `BALANCE.trapSummonUses`).
     *
     * The tile's OWN trap is what is counted, so a Random Trap that fired a
     * summon stays a Random Trap with nothing spent. A trap without a limit
     * is not counted at all (`DungeonStateManager.useTrap` answers null).
     *
     * In a party this is the stepper's own count. The spring is already on
     * its way to the host as a `trapSprung` report, the floor reducer counts
     * the same spring to the same limit (`FloorTrapState.uses`), and every
     * other client takes the trap off its floor from that ledger, so no
     * second report is sent from here.
     *
     * (`?.` on the state's own method: spec harnesses hand this engine a
     * partial dungeon state, the same tolerance the shop reads keep.)
     */
    private spendTrapUse(pos: GridPosition): void {
        const used = this.dungeonState.useTrap?.(pos.x, pos.y);
        if (!used?.spent) return;
        this.addMessage('dungeon.log.trap.spent', { trap: trapDisplayName(used.trapType) });
        EventBus.emit(AppEvents.TRAP_SPENT, { x: pos.x, y: pos.y, trapType: used.trapType });
    }

    /**
     * Grudge Trap (doc 30 §1.2): mark a whole side of the floor spiteful.
     *
     * The flag does nothing until one of them falls — `defeatEntity` reads it
     * and drains the killing move. Reinforcements that spawn AFTER the trap
     * went off are not cursed, deliberately: the trap is an event, not a
     * property of the floor, and a floor-wide latch would mean a Monster
     * House sprung twenty turns later cost you your whole moveset.
     *
     * MP: applied to the LOCAL board only. Enemies are host-authoritative
     * mirrors (doc 10 §2) and nothing broadcasts a trap's outcome, so a
     * grudge an enemy sprang on the host does not reach a puppet's copies.
     * The case that matters — you springing it, you paying for your own kills
     * out of your own PP — is entirely local and always right.
     */
    private layGrudge(scope: 'foes' | 'stepperFoes', stepper: DungeonEntity): void {
        const stepperIsTeam = stepper.isPlayer || stepper.isAlly;
        const curseTheTeam = scope === 'stepperFoes' && !stepperIsTeam;
        const victims: DungeonEntity[] = curseTheTeam
            ? [this.playerAdapter, ...this.getAllAllies()]
            : this.getAllEnemies();
        let cursed = 0;
        for (const victim of victims) {
            if (victim.isRemotePeer || victim.isDecoy || victim.stats.hp <= 0) continue;
            victim.stats.grudge = true;
            cursed++;
        }
        this.addMessage(
            cursed === 0
                ? 'dungeon.log.trap.grudge-none'
                : curseTheTeam
                  ? 'dungeon.log.trap.grudge-team'
                  : 'dungeon.log.trap.grudge-foes',
        );
    }

    /**
     * Grudge's price, paid at the moment a cursed Pokémon falls: the move
     * that killed it loses all its PP (doc 30 §1.2).
     *
     * `killingMove` is absent for everything that is not a cast move — the
     * regular attack, a thrown Gravelrock, trap damage, a status tick — and
     * every one of those is correctly free: there is no PP slot to empty.
     * That is EoS's rule too, and it is what makes the trap a tax on your
     * moveset rather than on your turn.
     */
    private collectGrudge(defeated: DungeonEntity, killer?: DungeonEntity, killingMove?: string): void {
        if (!defeated.stats.grudge || !killer || !killingMove) return;
        const slot = this.ppTracker
            .getMoveSlotsForEntity(killer.id)
            ?.find(s => s.name === killingMove);
        if (!slot) return;
        this.ppTracker.drainPP(killer.id, killingMove);
        this.addMessage('dungeon.log.trap.grudge-drained', {
            name: who(defeated),
            killer: who(killer),
            move: killingMove,
        });
    }

    /**
     * Trap damage on one entity. Returns true when the run is over — the
     * LEADER went down (the same contract handlePlayerDown has everywhere),
     * or a body the trap felled took the leader or the last foe with it.
     * Enemy HP reconciles to the MP host through the usual ENTITY_DAMAGED /
     * ENTITY_DEFEATED reports, so a trap kill replicates like any other.
     */
    private async applyTrapDamage(
        target: DungeonEntity,
        amount: number,
        trapName: DamageSourceName = DEFEAT_SOURCE.trap,
        hiddenTrap = false,
    ): Promise<boolean> {
        if (target.stats.hp <= 0 || target.isRemotePeer) return false;
        const damage = Math.max(1, Math.round(amount));
        this.recordFatalDamage(target, { source: trapName, damage });
        target.stats.hp = Math.max(0, target.stats.hp - damage);
        this.addMessage('dungeon.log.combat.took-damage-plain', {
            name: who(target),
            damage,
        });
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage,
            remainingHp: target.stats.hp,
            ...(hiddenTrap ? { hiddenTrap } : {}),
        });
        this.restorePpFromDamage(target);
        CombatResolver.enrageUnreported(target, this);
        await target.playDamageFlash?.();
        if (target.stats.hp > 0) return false;

        if (target.isPlayer) return !(await this.handlePlayerDown());
        this.addMessage(FAINTED, { name: who(target) });
        EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: target.id, defeatedBy: 'trap' });
        // The one defeat pipeline: an ally's Reviver Seed prompt, the
        // holder's Aftermath (which can fell the leader beside it).
        await this.defeatEntity(target, undefined, undefined, false, hiddenTrap);
        return !this.running;
    }

    /** Self-Destruct / Explosion: everything standing in the blast square. */
    private async applyTrapBlast(
        center: GridPosition,
        blast: { radius: number; fraction: number; min: number },
        trapName = 'Explosion Trap',
        hiddenTrap = false,
    ): Promise<boolean> {
        const caught: DungeonEntity[] = [];
        for (let dx = -blast.radius; dx <= blast.radius; dx++) {
            for (let dy = -blast.radius; dy <= blast.radius; dy++) {
                const victim = this.getEntityAt({ x: center.x + dx, y: center.y + dy });
                if (victim && victim.stats.hp > 0 && !caught.includes(victim)) {
                    caught.push(victim);
                }
            }
        }
        for (const victim of caught) {
            // A share of the victim's OWN max HP: the same blast has to mean
            // something to a level-5 starter and to a level-60 one.
            const share = Math.max(blast.min, Math.round(victim.stats.maxHp * blast.fraction));
            // A mirror's hit is its owner's, so nothing is said of it here.
            const damage = victim.isRemotePeer
                ? share
                : shieldedBlast(victim, share, (key, params) => this.addMessage(key, params));
            if (await this.applyTrapDamage(victim, damage, trapName, hiddenTrap)) return true;
        }
        return false;
    }

    /**
     * Trigger trap: it rings the floor. An armed Monster House springs (the
     * scene pours the wave in, host/solo); with no house to spring, the noise
     * draws a summon instead, so the trap is never a dud.
     */
    private async ringTrapAlarm(pos: GridPosition): Promise<void> {
        if (this.dungeonState.monsterHouseArmed()) {
            this.dungeonState.springMonsterHouse();
            this.addMessage('dungeon.log.tile.monster-house');
            EventBus.emit(AppEvents.MONSTER_HOUSE_TRIGGERED, { x: pos.x, y: pos.y });
            return;
        }
        await this.summonFromTrap(pos, { count: 1 });
    }

    /**
     * Summon / Pokémon traps: put new enemies on the board around `pos`.
     * `fromItems` consumes the nearest floor items and spawns ON their tiles
     * (the item "turns into" the Pokémon); otherwise they crowd in around the
     * victim. Host-only, and announced like a reinforcement so a party's
     * puppets receive the same mobs (doc 10 §2).
     *
     * Two bounds, both pinned in `summon-trap.spec.ts`:
     *  - the floor's enemy cap (`BALANCE.maxEnemiesAfterReinforcements`)
     *    holds for a summon exactly as it does for a reinforcement, so a
     *    trap sprung on a full floor calls nothing ("nothing appeared");
     *  - nothing is summoned ONTO a trap: not the tile that just sprang
     *    (its stepper may have left it, and a spent trap is no longer in
     *    the tile state to be seen), and not any other trap in the square.
     *    The Pokémon Trap's bodies stand where the items were instead.
     */
    private async summonFromTrap(
        pos: GridPosition,
        summon: { count: number; fromItems?: boolean },
    ): Promise<void> {
        if (this.isPuppet()) return;
        const scene = this.spawnerScene;
        const tiles = this.spawnerTiles;
        const loader = this.spawnerLoader;
        const pool = this.spawnerPool;
        if (!scene || !tiles || !loader || !pool?.length) return;

        const itemTiles = summon.fromItems
            ? this.dungeonState
                  .getItemLocations()
                  .sort((a, b) => manhattan(a, pos) - manhattan(b, pos))
                  .slice(0, summon.count)
            : [];
        // radius 0 = spawn ON the item's tile; 2 = crowd in around the victim
        const targets = summon.fromItems
            ? itemTiles.map(tile => ({ at: { x: tile.x, y: tile.y }, radius: 0, item: tile }))
            : Array.from({ length: summon.count }, () => ({
                  at: pos,
                  radius: 2,
                  item: undefined,
              }));

        let spawned = 0;
        const consumed: { x: number; y: number; itemKey: string; count: number }[] = [];
        // One bound for the whole summon, not one a body.
        const artBy = spawnArtDeadline();
        for (const target of targets) {
            if (this.enemies.length >= BALANCE.maxEnemiesAfterReinforcements) break;
            const enemy = await this.tracked('trap-summon', () => EnemySpawner.spawnEnemyNear(
                scene,
                tiles,
                this.entityGrid,
                loader,
                pool,
                target.at,
                target.radius,
                this.enemies.length,
                this.spawnerOptions,
                target.item
                    ? undefined
                    : tile => (tile.x === pos.x && tile.y === pos.y) || this.hasTrapAt(tile),
                artBy,
            ));
            if (this.halted) {
                enemy?.destroy();
                return;
            }
            if (!enemy || !this.addEnemy(enemy)) continue;
            spawned++;
            // The item is consumed by the Pokémon it became. NOT reported as
            // a pick-up: that path credits missions ("that looks like the
            // requested item"), and nobody picked anything up.
            if (target.item) {
                this.dungeonState.pickUpItem(target.item.x, target.item.y);
                consumed.push(target.item);
            }
            this.onReinforcementSpawned?.(enemy);
        }
        if (consumed.length > 0) {
            EventBus.emit(AppEvents.FLOOR_ITEMS_CONSUMED, { tiles: consumed, cause: 'reinforcement' });
        }
        if (spawned === 0) this.addMessage('dungeon.log.trap.nothing-appeared');
    }

    /**
     * Party floors: the leader is done with this floor but the party is not
     * (the stairs vote is open), so this engine still has shared rounds to
     * play. Stopping here refused every round until the vote closed, up to
     * ten seconds of them, and each refusal was a desync: a host who fell
     * down a Pitfall left the whole floor with nobody to order it.
     */
    private waitsOffTheBoard(): boolean {
        return !this.halted && this.mpRoundMode?.() === true && this.mpFloorDone?.() === true;
    }

    /**
     * Pitfall trap: the leader (and the party with them) drops to the next
     * floor. A plain mob falls out of this floor entirely; anything with a
     * story job on it — a boss, an outlaw, an escort, an ally — scrambles
     * back out, because dropping one down a hole would silently fail the
     * mission it belongs to. So does the leader while the stairs are shut
     * (`stairsGuard`): such a floor lays no Pitfall, but a Random Trap can
     * still turn out to be one. Returns true when the turn loop must stop.
     */
    private applyPitfall(entity: DungeonEntity): boolean {
        if (entity.isPlayer && !this.stairsGuard?.()) {
            const floor = this.store.floorNumber() + 1;
            EventBus.emit(AppEvents.FLOOR_ADVANCED, { floor, fell: true });
            return true;
        }
        if (!entity.id.startsWith('enemy-')) {
            this.addMessage('dungeon.log.trap.scrambled-out', { name: who(entity) });
            return false;
        }
        EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: entity.id, defeatedBy: 'trap' });
        this.removeEntity(entity);
        return false;
    }

    /**
     * Trap roll for an entity that just finished a step. Enemies and allies
     * go through the SAME tile handler the leader does — until 2026-09-14 it
     * returned early for anything that wasn't the player, so a floor's traps
     * were a hazard to exactly one of its occupants (doc 30 §1.2).
     */
    private async checkEntityTrap(entity: DungeonEntity, pos: GridPosition): Promise<void> {
        this.wildPickUp(entity, pos);
        const tileResult = this.tileHandler.checkTile(entity, pos, this);
        if (tileResult.type !== 'trap' || !tileResult.trapType) return;
        await this.resolveTrap(entity, tileResult.trapType, pos, tileResult.hiddenTrap);
    }

    /**
     * Steps taken this batch that landed on a trap tile, resolved once the
     * walk tweens are done (see drainTrapSteps). Queued at grid-commit time
     * and drained in order at one fixed point in the round, so every trap
     * roll draws from the seeded stream in the same sequence on every peer
     * (doc 10 §2) — the combat golden depends on nothing else moving.
     */
    private readonly pendingTrapSteps: {
        entity: DungeonEntity;
        pos: GridPosition;
        trapType?: string;
    }[] = [];

    private queueTrapStep(
        entity: DungeonEntity,
        pos: GridPosition,
        opts?: { trapType: string },
    ): void {
        // Cheap gate: the overwhelming majority of steps are onto bare floor.
        // The tile check also runs for an ally that will take what lies on
        // the tile or is buried in it (`allyPicksUpAt`), and
        // for a wild stepping onto a floor item it will pick up
        // (`wildPicksUpAt`).
        if (
            !opts &&
            !this.hasTrapAt(pos) &&
            !this.tileHandler.allyPicksUpAt(entity, pos, this) &&
            !this.wildPicksUpAt(entity, pos)
        ) {
            return;
        }
        this.pendingTrapSteps.push({ entity, pos: { ...pos }, trapType: opts?.trapType });
    }

    /** Spring every queued trap, skipping steppers that have since left. */
    private async drainTrapSteps(): Promise<void> {
        while (this.pendingTrapSteps.length > 0) {
            const step = this.pendingTrapSteps.shift()!;
            if (!this.running) continue;
            if (step.entity.stats.hp <= 0) continue;
            // Felled, warped or removed between the commit and here
            if (
                step.entity !== this.playerAdapter &&
                this.entityGrid.getAt(step.pos) !== step.entity
            ) {
                continue;
            }
            if (step.trapType) {
                const halt = await this.resolveTrap(step.entity, step.trapType, step.pos);
                if (halt && !this.waitsOffTheBoard()) this.running = false;
                continue;
            }
            await this.checkEntityTrap(step.entity, step.pos);
        }
    }

    /**
     * Would `entity` pick up the floor item on `pos` by finishing a step
     * there (`wild-pickup.ts`)? Only on the floor's authority: a puppet's
     * foes are the host's, and the host's claim retires the tile here.
     */
    private wildPicksUpAt(entity: DungeonEntity, pos: GridPosition): boolean {
        return (
            !this.isPuppet() &&
            wildMayPickUp(entity) &&
            wildTakesFloorItem(this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem)
        );
    }

    /**
     * A wild that ended its step on a floor item picks it up and holds it
     * (Explorers of Sky, `wild-pickup.ts`; owner 2026-12-19). The item's
     * passive effect is the holder's from now on, as a thief's is
     * (`takeItemByAbility`), and it comes back down where the holder faints
     * (`dropCarriedItem`).
     *
     * Said and heard only when the leader can see the tile: a wild picking
     * something up across the map is a silent change on the floor, as its
     * walk over a trap is (`enemySpringsTrap`). The tile leaves every
     * teammate's floor either way, through the scene's party claim on
     * `FLOOR_ITEMS_CONSUMED`; `unseen-pickup` keeps that claim quiet. No
     * draws.
     */
    private wildPickUp(entity: DungeonEntity, pos: GridPosition): void {
        if (!this.wildPicksUpAt(entity, pos)) return;
        const item = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem;
        if (!item || !this.dungeonState.pickUpItem(pos.x, pos.y)) return;
        if (this.floorItemIsGoods?.(pos)) this.carriesGoods.add(entity);
        const { itemKey, count } = item;
        entity.heldItem = itemKey;
        entity.heldItemSticky = false;
        this.applyHeldStatBonuses(entity, itemKey, 1);
        const seen = this.leaderSees(pos);
        if (seen) {
            this.addMessage('dungeon.log.item.wild-picked-up', { name: who(entity), item: indefiniteItem(itemKey) });
        }
        EventBus.emit(AppEvents.FLOOR_ITEMS_CONSUMED, {
            tiles: [{ x: pos.x, y: pos.y, itemKey, count }],
            byWild: true,
            cause: seen ? 'pickup' : 'unseen-pickup',
        });
    }

    /**
     * Can the leader see `pos` right now? The Z-targeting rule
     * (`canTarget`): the darkness mask first, then adjacency, the same
     * room, or a clear line within `BALANCE.zTargetSight`.
     */
    private leaderSees(pos: GridPosition): boolean {
        return canTarget(this.playerAdapter.position, pos, {
            isWalkable: p => this.isWalkable(p),
            roomIndexAt: p => this.getRoomIndex(p),
            area: this.visibleArea(),
        });
    }

    /**
     * What the tile a step ended on does to the body (EoS
     * `ActivateTerrainEffects`): lava burns a non-Fire crosser, and water
     * washes a burn off anyone, a floater included (`curesBurnOnTile`). Run
     * for the leader's step, every enemy step and every ally step (its own,
     * or the leader's swap into its tile). No draws: the cure is not a roll.
     */
    private applyTerrainHazard(entity: DungeonEntity, pos: GridPosition): void {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        if (!tile) return;
        if (burnsOnTile(tile.type, traversalOf(entity.stats), this.secondaryTerrain)) {
            this.applyStatusToEntity(entity, 'burn');
        } else if (curesBurnOnTile(tile.type, this.secondaryTerrain)) {
            this.statusEngine.cure(entity, 'burn', (key, params) => this.addMessage(key, params));
        }
    }

    getRoomIndex(pos: GridPosition): number {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        return tile?.roomIndex ?? 0xff;
    }

    /**
     * Take an entity off the board. `keepBody` leaves its sprite up for the
     * caller to faint and destroy later — a teammate's kill, whose strike
     * has not reached its hit on this screen yet (doc 51 §2).
     */
    removeEntity(entity: DungeonEntity, opts: { keepBody?: boolean } = {}): void {
        // Asked before the removal: a body taken off twice (a second report
        // of one faint) rallies its Retaliate teammates once.
        const onBoard = this.entityGrid.getById(entity.id) === entity || this.enemies.includes(entity);
        this.entityGrid.remove(entity);
        // The leader only leaves the BOARD. Its body outlives the faint: in
        // a party it goes down as a spectator and a teammate's seed stands
        // it back up (`reviveDownedPlayer`, doc 10 §5). Dropping its PP
        // slots here (the combat KO's `defeatEntity` reaches this, the
        // upkeep deaths do not) revived it with no moves at all until the
        // next floor re-registered them (Discord report 2026-12-04), and
        // `destroy` unhooked its walk checks for the rest of the floor.
        // Solo, the faint ends the run, so nothing reads either afterwards.
        if (entity === this.playerAdapter) return;
        this.ppTracker.removeEntity(entity.id);
        this.regularOnlyMarks.delete(entity.id);
        const wasEnemy = this.enemies.includes(entity);
        this.enemies = this.enemies.filter(e => e.id !== entity.id);
        // Whatever took it off the board (a strike, its own recoil, a poison
        // tick, a teammate player's KO, a pitfall), what it held stays here.
        if (wasEnemy) this.dropCarriedItem(entity, entity.position);
        // A Neutralizing Gas holder that left: the others' abilities are back
        // before anyone answers the faint (Receiver, Soul-Heart).
        this.announceNeutralizingGas();
        if (onBoard) this.rallyRetaliators(entity);
        if (onBoard) this.answerFaint(entity);
        if (!opts.keepBody) entity.destroy();
        if (wasEnemy) this.onEnemyLeftBoard?.(entity);
        this.checkAnnihilationVictory();
    }

    /**
     * Retaliate (`retaliate.ts`): a teammate that FAINTED (a walk-off, a
     * recruit or a cleared board leaves at HP above 0) sharply raises the
     * Attack of everyone on its side who knows the move. Every faint that
     * leaves the board passes here or the enemy phase's dead-sweep.
     *
     * The leader is not among the fallen: its faint ends a solo run, and in
     * a party it goes down as a spectator beside teammates whose bodies are
     * their own clients'. A puppet raises no enemy: the floor host owns
     * enemy stages, as it owns their HP.
     */
    private rallyRetaliators(fallen: DungeonEntity): void {
        if (fallen.stats.hp > 0 || fallen.isDecoy || fallen.isRemotePeer) return;
        const enemySide = isEnemy(fallen);
        if (enemySide && this.isPuppet()) return;
        const team = enemySide ? this.enemies : [this.playerAdapter, ...this.entityGrid.getAllAllies()];
        const lines: LogLine[] = [];
        for (const mate of retaliators(fallen, team)) {
            CombatResolver.applyStatStageDeltas(mate, { ...RETALIATE_ATTACK_DELTA }, lines, this);
        }
        for (const line of lines) this.addMessage(line);
    }

    /**
     * Neutralizing Gas (pmd-ability-effects.ts, "Neutralizing Gas"): this
     * floor's cloud, the bodies on it that hold the ability. One object for
     * the floor, handed to each body on it (`settleNeutralizingGas`), so
     * the state is this engine's and never a module's.
     */
    private readonly gasCloud: { holders: readonly DungeonEntity[] } = { holders: [] };

    /** The gas's line has been said, and no settle since found it off. */
    private gasAnnounced = false;

    /**
     * Neutralizing Gas: name the floor's holders in its cloud and hand the
     * cloud to every body on the floor, both sides, a party member's mirror
     * and a fainted body still on the board included (`activeAbilities`
     * reads it). Returns the first holder whose gas is on, or undefined.
     * Public for the scene, which reads the floor's weather abilities before
     * `run` begins. Prints nothing; no draws.
     */
    settleNeutralizingGas(): DungeonEntity | undefined {
        const bodies = new Set<DungeonEntity>([this.playerAdapter, ...this.entityGrid.getAllAllies(), ...this.enemies]);
        this.gasCloud.holders = [...bodies].filter(holdsNeutralizingGas);
        for (const body of bodies) body.neutralizingGas = this.gasCloud;
        return this.gasCloud.holders.find(emitsNeutralizingGas);
    }

    /**
     * `settleNeutralizingGas`, and its line once each time the gas comes on.
     * `say` false (a leader switch, the same floor) marks it said without
     * printing. No draws.
     */
    private announceNeutralizingGas(say = true): void {
        const holder = this.settleNeutralizingGas();
        if (!holder) {
            this.gasAnnounced = false;
            return;
        }
        if (this.gasAnnounced) return;
        this.gasAnnounced = true;
        if (!say) return;
        this.addMessage('dungeon.log.ability.neutralizing-gas', {
            name: who(holder),
            ability: abilityNamed(holder, 'suppressOtherAbilities'),
        });
    }

    /**
     * How many bodies on each side have fainted on this floor (Supreme
     * Overlord, #6486 part 9). The engine is rebuilt for every floor, so
     * these start at 0 on each. `team` is the leader's side, a party
     * member's body included; `foes` the other.
     */
    private readonly faintedOnFloor = { team: 0, foes: 0 };

    /** TurnEngineContext: Supreme Overlord's count for `entity`'s side (`faintedOnFloor`). */
    faintedTeammates(entity: DungeonEntity): number {
        return this.faintedOnFloor[onPlayerTeam(entity) ? 'team' : 'foes'];
    }

    /**
     * A body that FAINTED left the board (#6486, part 9): its side's tally
     * for Supreme Overlord, and Soul-Heart's rise on every other body on the
     * floor. Read where Retaliate's rally is, so it hears every faint that
     * leaves the board: our own KOs, a teammate's on a party floor
     * (`removeReplicatedEnemy`), the upkeep deaths. The leader's fall never
     * comes here (`removeEntity` returns first), so neither counts it. A
     * puppet raises no enemy (the floor host owns enemy stages); a host
     * tells its party what landed on one, as a move's change is told.
     */
    private answerFaint(fallen: DungeonEntity): void {
        if (fallen.stats.hp > 0 || fallen.isDecoy || fallen.isRemotePeer) return;
        this.faintedOnFloor[onPlayerTeam(fallen) ? 'team' : 'foes']++;
        const puppet = this.isPuppet();
        const bodies: DungeonEntity[] = [this.playerAdapter, ...this.entityGrid.getAllAllies(), ...this.enemies];
        for (const holder of bodies) {
            if (holder.isRemotePeer || holder.isDecoy) continue;
            const foe = isEnemy(holder);
            if (foe && puppet) continue;
            // Receiver (#6486, part 17): a teammate in reach fell, so the
            // holder takes its ability, through the one door.
            const received = abilityInheritedOnFaint(holder, fallen);
            if (received && this.changeAbilities([{ body: holder, ability: received.copied }])) {
                this.addMessage('dungeon.log.ability.received', {
                    name: who(holder),
                    ability: received.ability,
                    source: who(fallen),
                    copied: received.copied,
                });
            }
            for (const change of abilityFaintStages(holder, fallen)) {
                const landed = CombatResolver.applyAbilityStages(
                    this,
                    holder,
                    change.stages,
                    logLine('dungeon.log.ability.faint-stats', { name: who(holder), ability: change.ability }),
                );
                if (foe && Object.keys(landed).length > 0) this.onEnemyEffectApplied?.(holder.id, [], landed);
            }
        }
    }

    /**
     * TurnEngineContext: Moxie, Chilling Neigh, Grim Neigh and Beast Boost
     * (#6486, part 9). `knocker`'s strike knocked `defeated` out: each of
     * its knockout abilities raises a stat through the stage path. Called
     * by the faint handler (`defeatEntity`) for our own strikes, and by
     * `resolvePartyStrike` for a party member's, whose mirror carries the
     * rise back to its owner in the strike's `self`. A puppet raises no
     * enemy; a host tells its party what landed on one. No draw.
     */
    creditKnockout(knocker: DungeonEntity, defeated: DungeonEntity): void {
        const foe = isEnemy(knocker) && !knocker.isRemotePeer;
        if (foe && this.isPuppet()) return;
        for (const change of abilityKnockoutStages(knocker, defeated)) {
            const landed = CombatResolver.applyAbilityStages(
                this,
                knocker,
                change.stages,
                logLine('dungeon.log.ability.knockout-stats', { name: who(knocker), ability: change.ability }),
            );
            if (foe && Object.keys(landed).length > 0) this.onEnemyEffectApplied?.(knocker.id, [], landed);
        }
    }

    /** Read live replicas for the two-browser probe, independent of UI snapshots. */
    debugEnemyStates(): { id: string; x: number; y: number; hp: number }[] {
        return this.enemies.map(enemy => ({
            id: enemy.id, x: enemy.position.x, y: enemy.position.y, hp: enemy.stats.hp,
        }));
    }

    /**
     * KO every wild Pokémon on the board through the ordinary faint
     * (`__pmdTestApi.defeatEnemies`): the faint line, `ENTITY_DEFEATED` as
     * the leader's kill, then the removal. Unlike `debugClearEnemies`, a
     * party hears it the way it hears any kill (the scene reports it to the
     * floor host, which orders `enemyDefeated`), and the last one runs the
     * annihilation check. For a probe whose subject is what happens AFTER a
     * fight (a boss floor's outro on two clients), not the fight itself.
     */
    debugDefeatEnemies(): number {
        const live = this.enemies.filter(enemy => enemy.stats.hp > 0);
        for (const enemy of live) {
            enemy.stats.hp = 0;
            this.addMessage(FAINTED, { name: who(enemy) });
            EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: enemy.id, defeatedBy: this.playerAdapter.id });
            this.removeEntity(enemy);
        }
        return live.length;
    }

    /**
     * Take every wild Pokemon off the floor (`__pmdTestApi.clearEnemies`,
     * doc 11) — `placeDebugTrap`'s opposite number.
     *
     * For the probes whose subject is the PARTY: an ally left on its tile by
     * "Wait there" is alone with whatever the generator rolled, and a Pansage
     * wandering into it is not a variable those probes measure — it is the
     * reason the measurement gets thrown away (the partner faints, or spends
     * the turns it was supposed to walk swinging at something). A floor with
     * nothing hostile on it is the only way to ask "did the ally follow?" and
     * get an answer about the ally.
     *
     * Goes through `removeEntity`, so it is the kill path's own teardown —
     * grid, PP tracking and sprite — and not a second one that could drift.
     * Returns how many it removed.
     */
    debugClearEnemies(keep: readonly string[] = []): number {
        const live = this.enemies.filter(enemy => !keep.includes(enemy.id));
        for (const enemy of live) this.removeEntity(enemy);
        return live.length;
    }

    /**
     * Dev tools → Dungeon → "Defeat every enemy on this floor" (R79: a
     * legendary the leader is too low to beat). Unlike `debugClearEnemies`
     * this is the PLAY path: each enemy faints through `defeatEntity`,
     * credited to the leader, so the log line, EXP, the recruit roll, the
     * box drops and the boss annihilation check (and its outro) run
     * as they would for a blow that landed. `ENTITY_DEFEATED` goes out
     * first, as a landed blow sends it, so a floor host's kills reach
     * every guest as ordinary ordered `enemyDefeated`s.
     *
     * The calm Kecleon shopkeeper is spared: he is no one's opponent until
     * the shop turns hostile, and in play only an attack makes him one.
     *
     * A fight that stands someone up when its board empties (a boss fought
     * in phases, `BossDef.phases`: the next forme rises on the fallen one's
     * tile) is resolved WHOLE (owner playtest 2026-11-29, Deoxys at Meteor
     * Cave): `next` names what is being stood up once a round has fallen,
     * and once it stands, it falls the same way. Each phase falls through
     * the real defeat, so EXP, the log and a party's kills are a real win's,
     * and only the last fall reaches the annihilation hook, once.
     *
     * The caller asks only on the leader's open prompt (`devAction`), and
     * the prompt is held for the whole sequence so a key pressed while the
     * faints play cannot slip an action in between them. A puppet does
     * nothing: a guest's kill of a host-owned enemy is a desync of its own.
     * Returns how many fell.
     */
    async debugDefeatAllEnemies(opts: DebugDefeatOptions = {}): Promise<number> {
        if (this.isPuppet() || !this.running) return 0;
        const killer = this.playerAdapter;
        const release = this.playerAdapter.holdPrompt();
        let felled = 0;
        try {
            for (let round = 0; round < DEBUG_DEFEAT_MAX_ROUNDS && this.running; round++) {
                const targets = this.debugDefeatTargets();
                if (round > 0 && targets.length === 0) break;
                for (const enemy of targets) {
                    // A boss falling ends the run; a recruit or a dead-sweep may
                    // already have taken this one off the board.
                    if (!this.running) break;
                    if (!this.enemies.includes(enemy)) continue;
                    enemy.stats.hp = 0;
                    this.addMessage(FAINTED, { name: who(enemy) });
                    EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: enemy.id, defeatedBy: killer.id });
                    await this.defeatEntity(enemy, killer);
                    felled++;
                }
                const standing = this.running ? opts.next?.() : null;
                if (!standing) break;
                await standing;
            }
        } finally {
            release?.();
            if (this.running) this.store.syncEntities(this.snapshotEntities());
        }
        return felled;
    }

    /**
     * What `debugDefeatAllEnemies` would fell: every enemy but the calm
     * shopkeeper, and nothing once the engine has stopped (a cleared boss
     * room, a floor on its way out).
     */
    debugDefeatTargets(): DungeonEntity[] {
        if (!this.running) return [];
        return this.enemies.filter(enemy => !isCalmShopkeeper(enemy));
    }

    /**
     * Stand one wild Pokémon on `pos` (`__pmdTestApi.stageEnemy`): the
     * combat probe's "both players beside one enemy" (doc 55 §6.1), which a
     * walk cannot set up reliably while the enemy's own AI keeps moving it.
     *
     * Floor host or solo only. The move is announced exactly as
     * `warpEntity` announces a warped enemy, so every puppet's copy lands on
     * the same tile. A puppet refuses, because a local move there is a
     * desync of the probe's own making. A wall or an occupied tile refuses
     * too. Returns whether the enemy moved.
     */
    debugStageEnemy(enemyId: string, pos: GridPosition): boolean {
        if (this.isPuppet()) return false;
        const enemy = this.getAllEnemies().find(e => e.id === enemyId);
        if (!enemy || !this.isWalkable(pos) || !this.isWalkableFor(enemy, pos)) return false;
        if (this.getEntityAt(pos)) return false;
        const from = { ...enemy.position };
        enemy.position = { ...pos };
        this.entityGrid.moveEntity(enemy, from, pos);
        this.onEnemyActed?.(enemy, {
            type: 'move',
            direction: enemy.direction,
            targetPosition: { ...pos },
        });
        this.store.syncEntities(this.snapshotEntities());
        return true;
    }

    /**
     * Fire the boss annihilation-victory once the last enemy leaves the board.
     * Called from removeEntity AND the enemy-phase dead-sweep, so EVERY kill
     * path ends the run — not just the combat/thrown-item ones that route
     * through removeEntity. (A boss felled by Counter/Aftermath recoil or a
     * status/weather DoT is cleared by the sweep, which used to skip this check
     * and leave the run hanging in an empty boss room.)
     */
    private checkAnnihilationVictory(): void {
        if (this.annihilationVictory && this.running && this.enemies.length === 0) {
            if (this.annihilationGate && !this.annihilationGate()) return;
            // Stop first so no phase runs (or unlocks input) under the hook
            this.stop();
            this.gatherKnockedLoose();
            const commitClear = () => {
                this.addMessage('dungeon.log.floor.conquered');
                this.store.setEndReason('clear');
            };
            if (this.onAnnihilationVictory) {
                void Promise.resolve(this.onAnnihilationVictory()).then(result => {
                    if (result !== 'continue') commitClear();
                });
            } else {
                commitClear();
            }
        }
    }

    canEntityUseMove(entityId: string, moveName: string): boolean {
        if (this.isMoveSealed(entityId, moveName)) return false;
        if (this.isMoveBlockedByCategory(entityId, moveName)) return false;
        if (this.isMoveLockedOut(entityId, moveName)) return false;
        return this.ppTracker.canUseMove(entityId, moveName);
    }

    /**
     * Shut by a Torment or a Disable (doc 30 §1.1, G4c), or a Heal Block on
     * a heal move (dungeon moves 2/2) — the same ONE gate
     * Taunt already folds into, for the same reason: the AI's move scoring,
     * the ranged and setup pickers, the menu's greying and the player's own
     * cast all ask it, so neither state needs a branch anywhere else. A
     * move the player switched off for an AI ally (`isMoveSwitchedOff`)
     * folds in here too, for the same reason.
     *
     * Deliberately NOT `stats.sealedMoves`: that array is Seal's (the Seal
     * Trap and the bag's sealing items), the move menu's one "sealed" marker
     * means that, and the array has no per-move clock — a Disable expiring would have to guess whether the
     * trap had also sealed the same move, and would eventually free one it
     * never shut. Two states, two clocks, one gate.
     */
    private isMoveLockedOut(entityId: string, moveName: string): boolean {
        const entity = this.getEntitiesById(entityId);
        if (!entity) return false;
        if (this.switchedOffFor(entity, moveName)) return true;
        const reason = this.moveLockReason(entity, moveName);
        return reason !== null && reason !== 'encore';
    }

    /**
     * Switched off by the player for this ally's AI (`ally-move-switch.ts`,
     * ground menu → Party → Moves): one more reason in the gate above, read
     * from the run-scoped store by roster id. Only for the player's own AI
     * allies (`takesMoveSwitches`), so a Pokemon the player controls, a
     * foe, a peer's mirror and an escort all read false. Deliberately not a
     * `MoveLockReason`: that union is what the LEADER's menus say about a
     * slot, and the leader is never bound by this.
     */
    isMoveSwitchedOff(entityId: string, moveName: string): boolean {
        const entity = this.getEntitiesById(entityId);
        return !!entity && this.switchedOffFor(entity, moveName);
    }

    private switchedOffFor(entity: DungeonEntity, moveName: string): boolean {
        return takesMoveSwitches(entity) && this.store.isAllyMoveOff(entity.id, moveName);
    }

    /**
     * Which status shuts this move for this body, or null — the one answer
     * the engine's gate and the menus' graying both read, so a slot the menu
     * draws open is never one the cast refuses (dungeon moves 2/2: before
     * this a Taunted leader only learned from the log). In the order a
     * player can do something about: the category states first, then the
     * named-move ones (Blood Moon's and Gigaton Hammer's own repeat lockout
     * beside Torment, and Gorilla Tactics' hold on the first move used), then Heal Block (dungeon moves 2/2: a status move the
     * dex flags as healing), then Throat Chop (doc 83 §3.11: a move the dex
     * flags as sound, damaging or not), then Encore — which never refuses a cast, it
     * rewrites it (`applyEncore`), so it grays every slot but the locked one
     * and is left out of `canEntityUseMove`.
     */
    moveLockReason(entity: DungeonEntity, moveName: string): MoveLockReason | null {
        const category = this.categoryRefusal(entity, moveName);
        if (category === 'dungeon.log.move.taunted') return 'taunt';
        if (category !== null) return 'terrified';
        if (tormentBlocksMove(entity, moveName)) return 'torment';
        if (repeatLockoutBlocksMove(entity, moveName)) return 'repeatLockout';
        if ((firstMoveLock(entity) ?? moveName) !== moveName) return 'firstMoveOnly';
        if (disabledMove(entity) === moveName) return 'disable';
        if (isHealBlocked(entity) && isHealBlockedMove(moveName)) return 'healBlock';
        if (isThroatChopped(entity) && isSoundMove(moveName)) return 'throatChop';
        const locked = encoredMove(entity);
        if (locked && locked !== moveName) return 'encore';
        return null;
    }

    /** Shut by a Seal Trap (doc 30 §1.2) or a sealing bag item (doc 88 §8 EX-6b): binds the AI and the leader alike. */
    private isMoveSealed(entityId: string, moveName: string): boolean {
        const entity = this.getEntitiesById(entityId);
        return entity?.stats.sealedMoves?.includes(moveName) === true;
    }

    /**
     * The line that turns `entity`'s cast of `moveName` away (a seal, or a
     * state that shuts the move), or null when it may go off. The leader's
     * casts ask it, and so does everybody's two-turn release: a move shut
     * between its two turns does not go off and its charge is spent, for the
     * leader, a guest, a partner, a wild Pokémon and a boss alike (doc 83
     * §3.8). An AI body's other casts never get this far, because its choice
     * already asked `canEntityUseMove`. A move the player switched off for a
     * partner is not a refusal: that is what its AI may pick, not a state.
     */
    private castRefusal(entity: DungeonEntity, moveName: string): { key: string; params: LogParams } | null {
        if (this.isMoveSealed(entity.id, moveName)) {
            return { key: 'dungeon.log.move.sealed', params: { move: moveName } };
        }
        const key = this.lockRefusalKey(entity, moveName);
        return key ? { key, params: { name: who(entity), move: moveName } } : null;
    }

    /** `castRefusal` for a two-turn release, said in the log. False for any other action. */
    private releaseRefused(entity: DungeonEntity, action: EntityAction): boolean {
        const shut = action.chargedRelease && action.moveName ? this.castRefusal(entity, action.moveName) : null;
        if (shut) this.addMessage(shut.key, shut.params);
        return shut !== null;
    }

    /**
     * The line a cast prints when a status refuses it, by
     * `moveLockReason`, or null. Encore is not a refusal: `applyEncore` has
     * already rewritten the cast to the locked move by the time it gets here.
     */
    private lockRefusalKey(entity: DungeonEntity, moveName: string): string | null {
        switch (this.moveLockReason(entity, moveName)) {
            case 'taunt':
                return 'dungeon.log.move.taunted';
            case 'terrified':
                return 'dungeon.log.status.terrified.blocked';
            case 'torment':
                return 'dungeon.log.move.tormented';
            case 'repeatLockout':
                return 'dungeon.log.move.repeat-locked';
            case 'firstMoveOnly':
                return 'dungeon.log.move.first-move-only';
            case 'disable':
                return 'dungeon.log.move.disabled';
            case 'healBlock':
                return 'dungeon.log.move.heal-blocked';
            case 'throatChop':
                return 'dungeon.log.move.throat-chopped';
            default:
                return null;
        }
    }

    /**
     * Shut by a Taunt (G4b) or a Terrified (G4d) — the two states that judge
     * a move by its CATEGORY, and exact inverses of each other: Taunt keeps
     * only the damaging moves, Terrified only the status ones.
     *
     * Folded into `canEntityUseMove` rather than checked at the cast sites,
     * because that one gate is already what the AI's move scoring, the ranged
     * and setup pickers, the menu's greying and the player's own cast all ask
     * — so both reach every one of them without a branch in any of them.
     *
     * The regular attack carries no move name and never reaches here. For
     * Taunt that is the rule (it shuts your options, never your swing); for
     * Terrified it is the opposite, so the swing is refused in the combat
     * resolver, the one place it exists.
     */
    private isMoveBlockedByCategory(entityId: string, moveName: string): boolean {
        const entity = this.getEntitiesById(entityId);
        return !!entity && this.categoryRefusal(entity, moveName) !== null;
    }

    /**
     * WHICH of the two category states refuses this move, as the log key that
     * says so — or null when neither does.
     *
     * The gate above wants a boolean and the leader's cast path wants the
     * reason, so the reason is the primitive and the boolean is derived from
     * it. Taunt is tested first because the two can both be up at once and it
     * is the one with a cure; between them they can silence a Pokémon
     * completely, which is correct — it is two states, and each is
     * answerable on its own.
     */
    private categoryRefusal(entity: DungeonEntity, moveName: string): string | null {
        let category: string | undefined;
        try {
            category = getPMDMove(moveName).category;
        } catch {
            return null;
        }
        if (tauntBlocksMove(entity, category)) return 'dungeon.log.move.taunted';
        if (terrifiedBlocksMove(entity, category)) return 'dungeon.log.status.terrified.blocked';
        return null;
    }

    /**
     * Encore (doc 30 §1.1, G4b): rewrite a decided action into the move the
     * holder is locked into. Applied to the DECIDED action rather than at
     * decision time, so it catches the AI, the player's menu and an ally
     * alike through the one call each of them already makes.
     *
     * The REGULAR attack is deliberately exempt: Encore takes your choice of
     * move away, it never takes the swing away. That is the same rule as
     * `lastMoveUsed` not recording a regular attack, and the two halves have
     * to agree — otherwise an Encore could lock a Pokémon into "spacebar",
     * which is not a move it has.
     *
     * Out of PP on the locked move is NOT handled here: it is Struggle, and
     * `mustStruggle` is where the engine already decides that.
     */
    private applyEncore(entity: DungeonEntity, action: EntityAction): EntityAction {
        const locked = this.encoreRewrite(entity, action);
        if (!locked) return action;
        this.addMessage('dungeon.log.move.encored', { name: who(entity), move: locked });
        return { ...action, moveName: locked };
    }

    /** The move an Encore turns this attack into, or null when it leaves it alone. */
    private encoreRewrite(entity: DungeonEntity, action: EntityAction): string | null {
        if (action.type !== 'attack' || action.chargedRelease || !action.moveName) return null;
        const locked = encoredMove(entity);
        if (!locked || action.moveName === locked) return null;
        return this.canEntityUseMove(entity.id, locked) ? locked : null;
    }

    /** `ask` with the leader facing the way `action` aims, then facing as before. */
    private aimedAs(action: EntityAction, ask: () => boolean): boolean {
        const leader = this.playerAdapter;
        const facing = leader.direction;
        if (action.direction) leader.direction = action.direction;
        const answer = ask();
        leader.direction = facing;
        return answer;
    }

    /** Would this throw hand an item to a teammate player while our goods are closed (`goodsClosed`)? */
    private throwGivesToTeammate(action: EntityAction): boolean {
        const { itemKey } = action;
        if (action.type !== 'throwItem' || !itemKey || action.synthetic) return false;
        return this.aimedAs(action, () => this.itemHandler.throwGivesToTeammate(itemKey, this.playerAdapter, this));
    }

    /**
     * Does the leader's attack or throw reach the calm shopkeeper and nobody
     * else (owner 2026-12-29)? Asked of the move it will really use: an
     * Encore's, or the regular attack when there is nothing left to cast. A
     * confused swing the floor host aims (`deferredSwing`) has no direction
     * to ask about yet.
     */
    private aimedAtShopkeeper(action: EntityAction): boolean {
        const leader = this.playerAdapter;
        if (action.synthetic || action.deferredSwing) return false;
        if (!this.enemies.some(enemy => enemy.stats.hp > 0 && isCalmShopkeeper(enemy))) return false;
        if (action.type === 'throwItem' && action.itemKey) {
            return this.aimedAs(action, () => this.itemHandler.throwStopsAtShopkeeper(action.itemKey ?? '', leader, this));
        }
        if (action.type !== 'attack') return false;
        const move = action.moveName && !this.mustStruggle(leader, action)
            ? (this.encoreRewrite(leader, action) ?? action.moveName)
            : REGULAR_ATTACK_MOVE;
        return aimedOnlyAtCalmShopkeeper(leader, move, action.direction ?? leader.direction, this);
    }

    /**
     * Has this entity run out of options and have to Struggle?
     *
     * Normally that is "no slot has PP left". Under an Encore it is both
     * narrower and stricter: the lock IS the only move available, so a lock
     * with nothing behind it is no move at all — a full bag of other options
     * doesn't help, because the Encore won't let go of them. Mainline says
     * Struggle there, and so does this.
     */
    private mustStruggle(entity: DungeonEntity, action: EntityAction): boolean {
        if (action.chargedRelease) return false;
        const locked = encoredMove(entity);
        if (locked) return !this.canEntityUseMove(entity.id, locked);
        return !this.ppTracker.hasAnyUsableMove(entity.id);
    }

    /**
     * Stand a decoy next to `owner` (Substitute / Decoy Maker, doc 30 §1.1).
     * Synchronous by necessity — combat resolution can't await — so the body
     * takes the grid immediately and the sprite is attached when the atlas
     * arrives. Returns null when there is no free adjacent tile or the owner
     * already has one up; the resolver turns that into "...but it failed!".
     */
    spawnDecoy(owner: DungeonEntity): DungeonEntity | null {
        const ownerIsTeam = owner.isPlayer || owner.isAlly;
        const spot = this.findAdjacentFreeTileFor(owner);
        if (!spot) return null;
        const decoy = new DecoyEntity(
            `decoy-${owner.id}-${this.store.turnNumber()}`,
            ownerIsTeam,
            spot,
            owner.stats.level,
        );
        if (!this.entityGrid.add(decoy)) {
            decoy.destroy();
            return null;
        }
        void this.attachDecoySprite(decoy);
        this.store.syncEntities(this.snapshotEntities());
        return decoy;
    }

    /** A free walkable neighbour of `entity`, preferring the tile it faces. */
    private findAdjacentFreeTileFor(entity: DungeonEntity): GridPosition | null {
        const facing = dirToDelta(entity.direction);
        const offsets = [
            facing,
            ...Object.values(DIRECTION_OFFSETS as Record<string, GridPosition>),
        ];
        for (const offset of offsets) {
            const pos = { x: entity.position.x + offset.x, y: entity.position.y + offset.y };
            if (!this.isWalkable(pos)) continue;
            if (this.entityGrid.getAt(pos)) continue;
            return pos;
        }
        return null;
    }

    /**
     * Give a standing decoy the Substitute doll. Fire-and-forget: the decoy
     * is already functional, so a slow or failed CDN costs the art and
     * nothing else. Needs the spawner context (scene + loader), which a
     * headless spec never has — there the decoy is simply invisible.
     */
    private async attachDecoySprite(decoy: DecoyEntity): Promise<void> {
        const scene = this.spawnerScene;
        const loader = this.spawnerLoader;
        if (!scene || !loader) return;
        try {
            const manager = await loader.loadPokemon(
                scene,
                DecoyEntity.SPRITE_ID,
                DecoyEntity.SPECIES,
                { animations: DECOY_ANIMATIONS },
            );
            if (manager) decoy.attachSprite(new PMDAnimationDriver(scene, manager));
        } catch {
            /* no art; the decoy still stands and still soaks hits */
        }
    }

    getWeather(): string | null {
        return this.store.currentWeather?.() ?? null;
    }

    /** The floor conditions standing on this floor (dungeon moves 2/2). */
    getFloorConditions(): readonly FloorConditionType[] {
        return this.store.floorConditions?.().map(condition => condition.type) ?? [];
    }

    setDungeonLevel(level: number): void {
        this.dungeonLevel = level;
    }

    setAnnihilationVictory(enabled: boolean): void {
        this.annihilationVictory = enabled;
    }

    /**
     * Who may END a fight by annihilation. Null (the default) is this
     * engine alone. In a party a guest's board empties off the host's
     * ordered kills, and a board that empties for any other reason (a
     * roster repair, a lost spawn) is a split, not a win: the boss floor
     * sets a gate that holds the victory until the floor host's stream has
     * ordered the outro (`scene-sync.ts`, owner report 2026-11-28). A held
     * check is not lost: `recheckAnnihilation` runs it again once the gate
     * may have opened.
     */
    setAnnihilationGate(gate: (() => boolean) | null): void {
        this.annihilationGate = gate;
    }

    /** Run the annihilation check now: the gate opened, or a running engine started with no enemies left. */
    recheckAnnihilation(): void {
        this.checkAnnihilationVictory();
    }

    /** No-XP mode (the Marowak Dojo). Off by default — a run always levels. */
    private xpDisabled = false;
    /** Authored story-floor reward level; never changes combat stats or moves. */
    private experienceYieldLevel?: number;

    setExperienceYieldLevel(level: number | undefined): void {
        if (level !== undefined && (!Number.isInteger(level) || level < 1 || level > 100)) {
            throw new Error('Experience yield level must be an integer from 1 to 100');
        }
        this.experienceYieldLevel = level;
    }

    /**
     * The share of EoS's award this floor's kills pay
     * (`DungeonRunService.expLadderScale`: the opening, the tutorial and the
     * Pit). Unset pays the main games' formula (`BALANCE.expFormula`).
     */
    private experienceLadderScale?: number;

    setExperienceLadderScale(scale: number | undefined): void {
        if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0)) {
            throw new Error('Experience ladder scale must be a positive number');
        }
        this.experienceLadderScale = scale;
    }

    /**
     * The catch-up this floor's kills pay a member below the foe's level
     * (`BALANCE.pitExp.catchUp`, through `DungeonRunService.expCatchUp`):
     * the Pit's alone. Unset pays the award as it stands.
     */
    private experienceCatchUpRule?: ExperienceCatchUp;

    setExperienceCatchUp(rule: ExperienceCatchUp | undefined): void {
        if (
            rule !== undefined &&
            (!Number.isFinite(rule.levelsPerDoubling) || rule.levelsPerDoubling <= 0 ||
                !Number.isFinite(rule.maxMultiplier) || rule.maxMultiplier < 1)
        ) {
            throw new Error('Experience catch-up needs a positive doubling step and a multiplier cap of at least 1');
        }
        this.experienceCatchUpRule = rule;
    }
    /** No-belly mode (the Marowak Dojo). Off by default. */
    private bellyDisabled = false;

    setXpDisabled(disabled: boolean): void {
        this.xpDisabled = disabled;
    }

    setBellyDisabled(disabled: boolean): void {
        this.bellyDisabled = disabled;
    }

    /**
     * No Pickup grab on floor entry (`applyFloorEntryPickup`), and no ally
     * pickup by Item Gatherer (`allyLeavesFloorItem`). Off by default; the
     * tutorial turns it on, because its floor loot is the leader's lesson
     * and a Meowth partner took the Apple before the leader's first step
     * (owner playtest 2026-10-17).
     */
    private floorEntryPickupDisabled = false;

    setFloorEntryPickupDisabled(disabled: boolean): void {
        this.floorEntryPickupDisabled = disabled;
    }

    /**
     * The chance a wild sings Perish Song as it faints (`faint-song.ts`):
     * `BALANCE.pitFaintPerishSongChance` in the Pit of 104 Trials, set by
     * the scene. 0 by default, which draws nothing.
     */
    private faintSongChance = 0;

    setFaintSongChance(songChance: number): void {
        this.faintSongChance = Number.isFinite(songChance) && songChance > 0 ? Math.min(1, songChance) : 0;
    }

    /**
     * The chance a foe our side knocks out leaves a Treasure Box
     * (`rollTreasureBoxDrop`): `BALANCE.exclusiveItems.treasureBoxDropChance`
     * on an expedition, set by the scene. 0 by default, which draws nothing.
     */
    private treasureBoxChance = 0;

    setTreasureBoxChance(dropChance: number): void {
        this.treasureBoxChance = Number.isFinite(dropChance) && dropChance > 0 ? Math.min(1, dropChance) : 0;
    }

    /**
     * The week's omen the run is played under (doc 95 §1.3, RM-2), or null
     * outside a Weekly Trial or before the first omen week. Set by the scene
     * as each floor starts (`DungeonRunService.seededModifier`). Each omen
     * is a guarded branch on this value where its effect runs: Trawl in the
     * floor-entry sequence (`applyTrawl`), and Hallucination's revealed
     * layout beside it (`revealFloorMap`). Hallucination's guises are the
     * spawner's (`SpawnOptions.hallucination`, which the scene sets).
     */
    private seededModifierId: SeededModifierId | null = null;

    setSeededModifier(modifier: SeededModifierId | null): void {
        this.seededModifierId = modifier;
    }

    /** The run's omen (`setSeededModifier`), or null. */
    seededModifier(): SeededModifierId | null {
        return this.seededModifierId;
    }

    /** Whether Power Construct acts on this run (`powerConstructPlays`). Set by the scene as each floor starts. */
    private powerConstruct = true;

    setPowerConstruct(plays: boolean): void {
        this.powerConstruct = plays;
    }

    /** Well rested's max-belly bonus (doc 58 §4.2, item 5). 0 = not rested. */
    private restedBellyBonus = 0;
    /**
     * One-shot: start this floor with the belly full at the raised max, when
     * there is a raise (Well rested or a café meal) to fill.
     */
    private fillBellyOnEntry = false;

    /**
     * This engine picks up a floor already in play rather than entering one
     * (a leader switch, player report 2026-12-03): the floor-scoped party
     * state the stairs would clear (a Seal Trap's seal, a Grudge) stays.
     */
    continueFloor(): void {
        this.continuesFloor = true;
    }

    private continuesFloor = false;

    /**
     * The seal and the Grudge end with their floor, and so does a Blood Moon
     * or Gigaton Hammer's repeat lockout (doc 83 §3.8): the stairs are a new
     * fight, as a switch-out is in the main series, so the move is open on
     * arrival. Only a lockout move's record is forgotten; any other last move
     * stays for Encore, Torment and Copycat to read. A leader switch rebuilds
     * the engine on the SAME floor, so it is no cure: its party keeps what
     * the floor did to it (`continueFloor`).
     */
    private clearFloorScopedPartyState(): void {
        if (this.continuesFloor) return;
        this.knockedLoose = [];
        for (const body of [this.playerAdapter, ...this.entityGrid.getAllAllies()]) {
            body.stats.sealedMoves = undefined;
            body.stats.grudge = undefined;
            const last = body.stats.lastMoveUsed;
            if (last && getMoveMechanics(last).repeatLockout) body.stats.lastMoveUsed = undefined;
        }
    }

    /**
     * The run's Well rested bonus, set on every floor's engine. `fillBelly`
     * is for a fresh run's first floor only — a resume or a later floor
     * keeps the belly it has. A fill with no bonus at all does nothing.
     */
    setRestedBellyBonus(bonus: number, fillBelly = false): void {
        this.restedBellyBonus = bonus;
        this.fillBellyOnEntry = fillBelly;
    }

    /**
     * Max belly the run's apples raised so far (the run store's
     * `maxBellyRaise`, owner 2026-12-06), set on every floor's engine as
     * Well rested is. 0 by default, which is what the combat goldens run.
     */
    private maxBellyRaise = 0;

    setMaxBellyRaise(raise: number): void {
        this.maxBellyRaise = raise;
    }

    /**
     * The run's move rank ledger (doc 87 §3.4, `DungeonRunService.moveRankLedger`),
     * set on every floor's engine as Well rested is. Null (the default, and
     * a dojo bout's or a spar's) earns nothing, so the combat goldens and
     * every engine a spec builds run as before.
     */
    private moveRankLedger: MoveRankLedger | null = null;

    setMoveRankLedger(ledger: MoveRankLedger | null): void {
        this.moveRankLedger = ledger;
    }

    /**
     * One-shot: start this floor with the belly full at its max, raise or
     * not. A run another team rescued resumes fed (`applyResumedVitals`):
     * the SOS snapshot may have been taken starving. The belly is per client
     * and no wire carries it, so this touches nobody else's.
     */
    fillBellyOnFloorEntry(): void {
        this.fullBellyOnEntry = true;
    }

    private fullBellyOnEntry = false;

    /**
     * The Zosma café meal on this floor (doc 75 §4.3), set on every floor's
     * engine, or `null` (the default): every number as without one, which is
     * what the combat goldens run. Owner-local only: the player's max belly
     * (`bellyBonus`, the whole run), the belly clock (`hearty`) and the
     * player's own EXP award (`bright`); never combat, which is the floor
     * host's.
     */
    private cafeMeal: CafeMealEffect | null = null;

    setCafeMeal(meal: CafeMealEffect | null): void {
        this.cafeMeal = meal;
    }

    /**
     * Turns this floor will tolerate before the wind ejects the team
     * (doc 30 §1.3). 0 — or anything ≤ 0 — means the floor has no clock:
     * that is the boss arena (it ends by annihilation and has no stairs to
     * run for) and the dojo mat (a bout already has `dojoTurnLimitRounds`,
     * and two limits on one fight is two ways to lose it).
     */
    private floorTurnLimit: number = BALANCE.floorTurnLimit;

    setFloorTurnLimit(limit: number): void {
        this.floorTurnLimit = limit;
    }

    getFloorTurnLimit(): number {
        return this.floorTurnLimit;
    }

    /** Turns spent on this floor — quicksaved, and carried across rebuilds. */
    getTurnsOnFloor(): number {
        return this.turnsOnFloor;
    }

    /**
     * Restore the floor clock (doc 30 §1.3). Two callers, both of them cases
     * where the engine is rebuilt but the FLOOR is not: a mid-floor leader
     * swap, and a quicksave resume. A floor advance never calls it — the new
     * engine starts at zero, which is the reset.
     */
    setTurnsOnFloor(turns: number): void {
        this.turnsOnFloor = Math.max(0, Math.floor(turns));
    }

    /**
     * The floor's own clock (doc 30 §1.3). Three warnings on the way down and
     * then the wind, which ends the run as a COLLAPSE — the same ending a
     * leader faint produces, so the money/item cut, `settleCollapse` and SOS
     * eligibility all apply unchanged, except in a raid: the end carries the
     * cause `'wind'`, and a raid kicked out by it settles as a walk-out
     * (`isRaidKick`, owner dec7 2026-12-06). Returns false when the run ended.
     *
     * Thresholds are tested for EQUALITY, not `<=`: the clock moves by
     * exactly one per shared world phase, so each warning is crossed exactly
     * once per floor with no "already warned" flag to reset — which is what
     * lets a mid-floor engine rebuild and a resume restore the counter and
     * nothing else.
     */
    private checkFloorClock(): boolean {
        if (this.floorTurnLimit <= 0) return true;
        const remaining = this.floorTurnLimit - this.turnsOnFloor;
        const warning = BALANCE.floorWindWarnings.find(w => w.turnsLeft === remaining);
        if (warning) this.announceFloorClock(warning.key);
        if (remaining > 0) return true;
        // The eject is the host's to order (doc 10 §2). A puppet's clock says
        // the same thing at the same round, but only one client gets to end
        // the run — the rest follow the host's `windEjected` into
        // applyWindEject().
        if (this.isPuppet()) return true;
        this.onFloorWindEject?.();
        this.applyWindEject();
        return false;
    }

    /** Log line + the brief HUD banner, from one i18n key. */
    private announceFloorClock(key: string): void {
        this.addMessage(key);
        this.store.showFloorBanner(key);
    }

    /**
     * Settle the wind eject. Public because in a party the HOST decides and
     * every peer applies it here, off the replicated `windEjected` event.
     * Idempotent: a duplicate event on a stopped engine is a no-op.
     */
    applyWindEject(): void {
        if (!this.running) return;
        this.announceFloorClock('story.dungeon.wind.blew-out');
        // A collapse, marked as the wind's: the settlement tells a kick from
        // a faint by it (a raid's kick pays no faint penalty).
        this.store.setEndReason('defeat', null, 'wind');
        this.stop();
    }

    /** TurnEngineContext: also read by the combat resolver's Joy Ribbon path. */
    isXpDisabled(): boolean {
        return this.xpDisabled;
    }

    getDungeonLevel(): number {
        return this.dungeonLevel;
    }

    /** Set from the run's dungeon (dungeon.scene); Hidden Power reads it. */
    setDungeonId(id: string | undefined): void {
        this.dungeonId = id;
        this.store.setDungeonId?.(id);
    }

    getDungeonId(): string | undefined {
        return this.dungeonId;
    }

    /**
     * Party tactic for the ally AI. MUST live on the engine class: the ally
     * phase passes the engine itself as context, and with this only on the
     * withClaimedPositions wrapper the optional-chained call silently read
     * undefined — the 'fall back' tactic never fired outside speed
     * sub-rounds (2026-07-22 bug).
     */
    getAllyTactic(entityId: string): AllyTactic {
        return this.store.allyTacticFor(entityId);
    }

    private fatalDamage: FatalDamage | null = null;

    /** The blow that put the leader down, for a run that ends some turns after it (a party that fell together). */
    get leaderBlow(): FatalDamage | null {
        return this.fatalDamage;
    }

    recordFatalDamage(target: DungeonEntity, hit: DamageSource): void {
        if (!target.isPlayer || target.stats.hp <= 0 || hit.damage < target.stats.hp) return;
        this.fatalDamage = {
            ...hit,
            hpBefore: target.stats.hp,
            maxHp: target.stats.maxHp,
            statuses: (target.statuses ?? []).map(status => status.type),
        };
    }

    addDamageTrace(trace: DamageTrace): void {
        this.store.addDamageTrace(trace);
    }

    /** TurnEngineContext: the team cures' half (`StatusEngine.cureAfflictions`). */
    cureAfflictions(target: DungeonEntity, addMessage?: AddMessage): StatusType[] {
        return this.statusEngine.cureAfflictions(
            target,
            addMessage ?? ((key, params) => this.addMessage(key, params)),
        );
    }

    /** TurnEngineContext: a replicated cure, one status by name. */
    cureStatusOnEntity(target: DungeonEntity, status: StatusType, quiet = false): boolean {
        return this.statusEngine.cure(target, status, quiet ? undefined : (key, params) => this.addMessage(key, params));
    }

    /**
     * TurnEngineContext: Belly Drum's price. The Belly is the TEAM's — one
     * number in the store — so the leader and a local ally both pay from it;
     * a wild Pokémon, a peer's mirror or an escort carries none here.
     */
    payBelly(entity: DungeonEntity, keep: number): 'paid' | 'short' | 'none' {
        const local =
            entity === this.playerAdapter ||
            (entity.isAlly && !entity.isRemotePeer && !entity.isDecoy && !entity.id.startsWith('escort-'));
        if (!local) return 'none';
        const belly = this.store.belly();
        if (belly <= keep) return 'short';
        this.store.depleteBelly(belly - keep);
        return 'paid';
    }

    applyStatusToEntity(
        target: DungeonEntity,
        status: StatusType,
        source?: DungeonEntity,
        data?: EntityStatus['data'],
        options?: ApplyStatusOptions,
    ): boolean {
        // Exposed (G4d) takes a Ghost's walls away, so it must never land on
        // one that is standing INSIDE a wall: the tile it occupies is not
        // re-validated by anything, but every step out of it would be, and a
        // Ghost sealed in solid rock has no legal move for the rest of the
        // floor. Refused out loud with the table's own "unaffected" line —
        // the board question lives here because `StatusEngine` has no grid.
        if (status === 'exposed' && !this.isWalkable(target.position)) {
            this.addMessage(statusUnaffectedMessage(target));
            return false;
        }
        // Electric and Misty Terrain (dungeon moves 2/2) keep the grounded
        // awake, and clear of every major status. A board question, so here
        // beside Exposed's rather than in `StatusEngine`.
        if (terrainBlocksStatus(target, status, STATUS_META[status].major, this.getFloorConditions())) {
            this.addMessage(statusUnaffectedMessage(target));
            return false;
        }
        const applied = this.statusEngine.apply(
            target,
            status,
            (key, params) => this.addMessage(key, params),
            source,
            data,
            options,
        );
        if (applied) {
            // Paralysis lands with the GBA bolt on it (doc 30 §3.3, A5).
            // Here rather than inside StatusEngine because that module has
            // to stay Phaser-free — see `StatusMeta.beam`. An area move's
            // later target gets it when that hit lands.
            const at = { ...target.position };
            if (!this.areaHits.hold(() => emitStatusBeam(statusBeamKey(status), at))) {
                emitStatusBeam(statusBeamKey(status), at);
            }
            this.applySynchronize(target, status);
            this.store.syncEntities(this.snapshotEntities());
        }
        return applied;
    }

    notifyEntityDamaged(target: DungeonEntity, moveType?: string): void {
        this.statusEngine.onDamaged(
            target,
            (key, params) => this.addMessage(key, params),
            moveType,
        );
    }

    /**
     * Synchronize ability: when `source` contracts burn/poison/badPoison/
     * paralysis, mirror it to adjacent foes (deterministic, no RNG). Applied one
     * level deep (via the raw StatusEngine) to avoid a chain-recursion loop.
     */
    private applySynchronize(source: DungeonEntity, status: StatusType): void {
        if (!hasAbilityMechanic(source, 'synchronize')) return;
        if (status !== 'burn' && status !== 'poison' && status !== 'badPoison' && status !== 'paralysis') {
            return;
        }
        const sourceIsTeam = source.isPlayer || source.isAlly;
        for (const d of ROW_MAJOR_OFFSETS) {
            const foe = this.getEntityAt({ x: source.position.x + d.x, y: source.position.y + d.y });
            if (!foe || foe.stats.hp <= 0 || foe.isRemotePeer) continue;
            if ((foe.isPlayer || foe.isAlly) === sourceIsTeam) continue; // same side
            if (this.statusEngine.apply(foe, status, (key, params) => this.addMessage(key, params))) {
                const at = { ...foe.position };
                if (!this.areaHits.hold(() => emitStatusBeam(statusBeamKey(status), at))) {
                    emitStatusBeam(statusBeamKey(status), at);
                }
            }
        }
    }

    /**
     * Aftermath ability: when the holder faints, a small explosion damages
     * adjacent entities (deterministic). Enemy-side HP changes reconcile via the
     * periodic state hash, like other host-side ability effects (doc 10).
     *
     * Returns the blast's damage, or 0 when nothing went off. The floor host
     * runs it for a teammate's KO (doc 55 ticket 6) with `say` writing into
     * that strike's outcome log and `spares` keeping player-side bodies out:
     * those are their owners' to hurt, and the attacker's share rides the
     * outcome's `self`. The number returned is the blast's own, before a
     * body's bag item shields it (`shieldedBlast`).
     */
    applyAftermath(
        defeated: DungeonEntity,
        opts: {
            say?: (key: string, params?: LogParams) => void;
            spares?: (entity: DungeonEntity) => boolean;
            /** Collects every body the blast took to 0 HP, for the caller to faint. */
            felled?: DungeonEntity[];
            /** A trap nobody could see felled the holder, so its blast is that trap's too. */
            hiddenTrap?: boolean;
        } = {},
    ): number {
        if (!hasAbilityMechanic(defeated, 'faintExplode')) return 0;
        const say = opts.say ?? ((key: string, params?: LogParams) => this.addMessage(key, params));
        // Damp: its line promises Aftermath does not go off while a holder
        // is on the floor. Same guard the Self-Destruct moves
        // get in the resolver, asked of the same floor roster.
        const damp = abilitySuppressesExplosions(this.everyoneOnFloor());
        if (damp) {
            say('dungeon.log.ability.prevents-explosions', {
                name: who(damp),
                ability: abilityNamed(damp, 'suppressExplosions'),
            });
            return 0;
        }
        const dmg = Math.max(1, Math.round(defeated.stats.maxHp * 0.25));
        let hit = false;
        for (const d of ROW_MAJOR_OFFSETS) {
            const e = this.getEntityAt({ x: defeated.position.x + d.x, y: defeated.position.y + d.y });
            if (!e || e.stats.hp <= 0 || e.id === defeated.id || e.isRemotePeer) continue;
            if (opts.spares?.(e)) continue;
            const taken = shieldedBlast(e, dmg, say);
            this.recordFatalDamage(e, { source: defeated.speciesName, move: 'Aftermath', damage: taken });
            e.stats.hp = Math.max(0, e.stats.hp - taken);
            if (e.stats.hp <= 0) opts.felled?.push(e);
            hit = true;
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: e.id,
                damage: taken,
                remainingHp: e.stats.hp,
                ...(opts.hiddenTrap ? { hiddenTrap: true } : {}),
            });
            this.restorePpFromDamage(e);
            CombatResolver.enrageUnreported(e, this);
            // An enemy the blast felled faints through `defeatEntity`'s blast
            // settle with no killer, which reports nothing: the defeat goes
            // out here, so a party removes it through the ordered
            // `enemyDefeated`. Nobody's kill, whoever held the ability: the
            // settle pays a solo player nothing for it, so the party's
            // roster stays empty too.
            if (e.stats.hp <= 0 && isEnemy(e) && !e.isDecoy) {
                EventBus.emit(AppEvents.ENTITY_DEFEATED, { entityId: e.id, defeatedBy: UNCREDITED_DEFEAT.aftermath });
            }
        }
        if (hit) {
            say('dungeon.log.ability.aftermath', { name: who(defeated) });
        }
        return dmg;
    }

    getAllEnemies(): DungeonEntity[] {
        return this.enemies.filter(e => e.stats.hp > 0);
    }

    /**
     * An enemy still on the board, by id, at ANY HP. `getAllEnemies` hides
     * a 0-HP body, and a teammate's KO reaches us as its HP first and its
     * defeat report second (doc 55 §1.3) — so the code that faints, logs
     * and pays for that KO has to find a body the HP filter already hides.
     */
    findEnemyBody(id: string): DungeonEntity | undefined {
        return this.enemies.find(e => e.id === id);
    }

    /** The team leader — see `TurnEngineContext.getTeamLeader` for why. */
    getTeamLeader(): DungeonEntity | undefined {
        return this.playerAdapter;
    }

    /**
     * The bag items that work as a floor begins (doc 88 §8 EX-6e): Jirachi's
     * Wish Mantle and Heatran's Searing Ring fill the holder's HP
     * (`floorFullHeal`), then Celebi's Chrono Veil gives PP back to each of
     * its moves (`floorPpRestore`), after Deep Breather, Explorers of Sky's
     * order. A parked run that comes back to a floor it had already walked
     * is no new floor (its clock is past zero, `setTurnsOnFloor`), so Rest
     * and resume is no free heal. This client's own bodies only. No draws.
     */
    private applyFloorEntryItems(): void {
        if (this.turnsOnFloor > 0) return;
        const team = this.ownTeamStanding();
        for (const body of team) {
            const mantle = exclusiveItemOfKind(body.stats, 'floorFullHeal');
            if (mantle !== undefined) this.healByItem(body, mantle, body.stats.maxHp);
        }
        for (const body of team) {
            const veil = exclusiveAmountOfKind(body.stats, 'floorPpRestore');
            if (!veil || !this.isMissingPp(body.id)) continue;
            this.ppTracker.restoreEachPP(body.id, veil.amount);
            this.addMessage('dungeon.log.item.exclusive-floor-pp', {
                name: who(body),
                item: veil.name,
                amount: veil.amount,
            });
        }
    }

    /**
     * Pickup: an empty-handed teammate picks up an item when a floor begins
     * (its line in pmd-ability-effects.ts). It takes one that is already ON the
     * floor — the nearest unlooted tile — rather than conjuring one, which is
     * both closer to what the ability is (a scavenger, not a vending machine)
     * and the only version that cannot inflate a run's loot.
     *
     * ALLIES only. The leader is excluded on purpose: the leader's pockets
     * are the Treasure Bag, so "pick it up" for them is the ordinary walk-over
     * pickup with its bag-full rules and its mission credit, and a silent
     * floor-entry grab would route around both.
     *
     * Deterministic (nearest tile, ties broken by the scan order the state
     * already returns) so it draws nothing from the seeded stream, and local:
     * a puppet's own allies are its own to equip. The one draw is a bag
     * item's (`applyFullHandsPickup`), never without one.
     *
     * The find is held like any other item: its stat bonus counts, and
     * `ITEM_GIVEN` saves it, before `FLOOR_ITEMS_CONSUMED` asks a party for
     * the tile. A refusal can come back inside that call, and the hand it
     * empties (`losePickupFind`) must be the later write.
     */
    private applyFloorEntryPickup(): void {
        if (this.floorEntryPickupDisabled) return;
        // One event for the whole floor entry, so two allies with Pickup
        // make one pickup sound rather than two on the same frame.
        const taken: { x: number; y: number; itemKey: string; count: number; holderId?: string }[] = [];
        for (const ally of this.entityGrid.getAllAllies()) {
            if (ally.isRemotePeer || !abilityPicksUpOnFloorEntry(ally)) continue;
            if (ally.heldItem) {
                const found = this.applyFullHandsPickup(ally);
                if (found) taken.push(found);
                continue;
            }
            const nearest = this.nearestPickupItem(ally);
            if (!nearest) continue;
            this.dungeonState.pickUpItem(nearest.x, nearest.y);
            ally.heldItem = nearest.itemKey;
            ally.heldItemSticky = false;
            this.applyHeldStatBonuses(ally, nearest.itemKey, 1);
            EventBus.emit(AppEvents.ITEM_GIVEN, { targetId: ally.id, itemKey: nearest.itemKey, returnedItemKey: null });
            taken.push({ ...nearest, holderId: ally.id });
            this.addMessage('dungeon.log.ability.pickup', {
                name: who(ally),
                item: indefiniteItem(nearest.itemKey),
            });
        }
        if (taken.length > 0) {
            EventBus.emit(AppEvents.FLOOR_ITEMS_CONSUMED, { tiles: taken, cause: 'pickup' });
        }
        // Honey Gather (#6486, part 13): the same bodies, after Pickup, so a
        // body holding both finds a Nectar only if Pickup left its hands
        // empty. It takes nothing off the floor, and draws only for a holder
        // with empty hands.
        for (const ally of this.entityGrid.getAllAllies()) {
            if (ally.isRemotePeer || ally.isDecoy || ally.heldItem || ally.stats.hp <= 0) continue;
            const find = abilityFloorEntryFind(ally);
            if (!find || !getItemDef(find.item) || !chance(find.chance)) continue;
            ally.heldItem = find.item;
            this.applyHeldStatBonuses(ally, find.item, 1);
            this.addMessage('dungeon.log.ability.honey-gather', {
                name: who(ally),
                ability: find.ability,
                item: indefiniteItem(find.item),
            });
            EventBus.emit(AppEvents.ITEM_GIVEN, { targetId: ally.id, itemKey: find.item, returnedItemKey: null });
        }
    }

    /**
     * The item Pickup takes for `ally`: the nearest one lying on the floor,
     * less what a walk-over has its own rules for (Poké piles, Kecleon's
     * wares, a request's item) and what the party's rules refuse us.
     */
    private nearestPickupItem(ally: DungeonEntity): { x: number; y: number; itemKey: string; count: number } | undefined {
        return this.dungeonState
            .getItemLocations()
            .filter(item => {
                const lying = this.dungeonState.getTileStateAt(item.x, item.y)?.hasItem;
                return item.itemKey !== POKE_MONEY_ITEM_ID && lying?.shopPrice === undefined
                    && lying?.missionId === undefined && !lying?.request
                    && !this.floorItemRefusal?.(item);
            })
            .sort((a, b) => manhattan(a, ally.position) - manhattan(b, ally.position))[0];
    }

    /**
     * The party refused the tile an ally's Pickup took `itemKey` from: it
     * leaves that ally's hand, with its stat bonus, and the scene saves the
     * empty slot (`ITEM_TAKEN`). False when the hand no longer holds it (the
     * leader took it into the bag before the answer came).
     */
    losePickupFind(holderId: string, itemKey: string): boolean {
        const holder = this.partyMember(holderId);
        if (!holder || holder.heldItem !== itemKey) return false;
        this.applyHeldStatBonuses(holder, itemKey, -1);
        holder.heldItem = null;
        holder.heldItemSticky = false;
        EventBus.emit(AppEvents.ITEM_TAKEN, { targetId: holderId, itemKey });
        this.store.syncEntities(this.snapshotEntities());
        return true;
    }

    /**
     * Pickup with full hands (doc 88 §8 EX-6d, `pickupUp`): Aipom's Revenge
     * Ruff and Zigzagoon's Merry Scarf let a holder that already carries
     * something pick up the nearest item too, on a chance, into the Treasure
     * Bag. Empty hands always find something, so this is the only case left
     * for "more often". It takes and leaves what empty hands do
     * (`nearestPickupItem`). Draws once, and only for a holder of the item
     * with something to take and room for it.
     */
    private applyFullHandsPickup(ally: DungeonEntity): { x: number; y: number; itemKey: string; count: number } | null {
        if (exclusiveItemOfKind(ally.stats, 'pickupUp') === undefined) return null;
        const nearest = this.nearestPickupItem(ally);
        if (!nearest || !this.store.hasRoomFor(nearest.itemKey, nearest.count)) return null;
        if (!chance(BALANCE.exclusiveItems.pickupFullHandsChance)) return null;
        this.dungeonState.pickUpItem(nearest.x, nearest.y);
        this.store.addToInventory(nearest.itemKey, nearest.count);
        this.addMessage('dungeon.log.item.exclusive-pickup', {
            name: who(ally),
            item: indefiniteItem(nearest.itemKey),
        });
        return nearest;
    }

    /**
     * Trawl, a Weekly Trial omen (doc 95 §4): as a floor begins, every item
     * lying on it (`DungeonStateManager.takeLyingItems`) comes to the leader,
     * who keeps one or none. The rest are gone. After Pickup and Honey
     * Gather, so an ally's find is its own and this offers what is left.
     *
     * The kept item goes in the bag. With no room for it, it lies at the
     * leader's feet and the ordinary full-bag prompt asks: a swap leaves the
     * dropped stack there, and "leave it" leaves the item there, to walk
     * back onto. No draws, and only on arrival: the caller skips it on a
     * floor already in play, and what turns up later lies where it lands.
     */
    private async applyTrawl(): Promise<void> {
        if (!this.onTrawlPick) return;
        const items = this.dungeonState.takeLyingItems();
        if (items.length === 0) return;
        const at = { ...this.playerAdapter.position };
        // The HUD behind the prompt shows this floor's team, not the last one's.
        this.store.syncEntities(this.snapshotEntities());
        await this.awaitAnimation(this.onTrawlGather?.(items, at), 'trawl-gather');
        if (!this.running) return;
        const index = await this.onTrawlPick(items);
        if (!this.running) return;
        const kept = index === null ? undefined : items[index];
        this.onPlayerInput?.({ kind: 'choice', prompt: 'trawl', keep: kept?.itemKey ?? null });
        if (!kept) {
            this.addMessage('dungeon.log.trawl.kept-none');
            return;
        }
        const { itemKey, count } = kept;
        if (this.store.addToInventory(itemKey, count)) {
            this.addMessage('dungeon.log.trawl.kept', { item: indefiniteItem(itemKey) });
            EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: at.x, y: at.y, itemKey, count });
            return;
        }
        // Never null in play: the floor's items have just been taken, so only
        // stairs and Poké piles can hold a tile around the leader.
        const feet = this.freeFloorItemTile(at);
        if (!feet) {
            this.sayLeftForFullBag(getItemDef(itemKey)?.name ?? itemKey, 'step');
            return;
        }
        this.dungeonState.setItemAt(feet.x, feet.y, itemKey, count);
        EventBus.emit(AppEvents.ITEM_DROPPED, { x: feet.x, y: feet.y, itemKey, count, spawned: true });
        await this.handleFullBag(itemKey, feet, count, undefined, 'trawl');
    }

    /**
     * Screen Cleaner: when one of `arrivals` holds it (everyone, as a floor
     * begins; a late spawn, as it lands), Reflect and Light Screen end on
     * every Pokémon on the floor, both sides. One line names the holder,
     * and only when a screen actually came down. A teammate's mirror is
     * left to its own client, which sees the same arrival. No draws.
     */
    private applyScreenCleaner(arrivals: readonly DungeonEntity[]): void {
        const cleaner = arrivals.find(body => body.stats.hp > 0 && abilityClearsScreensOnFloorEntry(body));
        if (!cleaner) return;
        let cleared = false;
        for (const body of this.everyoneOnFloor()) {
            if (body.isRemotePeer) continue;
            for (const screen of SCREEN_CLEANER_CLEARS) {
                if (this.statusEngine.cure(body, screen)) cleared = true;
            }
        }
        if (cleared) {
            this.addMessage('dungeon.log.ability.screens-cleared', {
                name: who(cleaner),
                ability: abilityNamed(cleaner, 'floorEntryClearScreens'),
            });
        }
    }

    /**
     * The terrain setters (#6486, part 16: the four Surges, Hadron Engine):
     * as a solo floor begins, the terrain the bodies on it lay
     * (`floorEntryTerrain`) covers it for the rest of the floor, replacing
     * none, since a floor begins bare. Once a floor, as the weather setters
     * are, so a late spawn lays none. Never on a party floor: a floor's
     * terrain has no wire field, and each screen lays one from the casts it
     * sees. No draws.
     */
    private applyFloorEntryTerrain(): void {
        if (this.puppetEnemyPhase !== undefined) return;
        const laid = floorEntryTerrain(this.everyoneOnFloor());
        if (!laid) return;
        this.store.setFloorCondition(laid.terrain, null, [...TERRAINS]);
        this.addMessage('dungeon.log.ability.entry-stats', { name: who(laid.holder), ability: laid.ability });
        this.addMessage('dungeon.log.weather.condition.began', { condition: floorConditionLabel(laid.terrain) });
    }

    /**
     * TurnEngineContext: Sand Spit and Seed Sower (#6486, part 16). A sky is
     * started only on the game that owns it (solo, or the floor host, whose
     * `FloorWeather` sends the change to the party), for
     * `BALANCE.damagingWeatherTurns`, as an arrival's damaging sky lasts. A
     * terrain is laid only on a solo floor, for the move's turns
     * (`BALANCE.floorConditionTurns`), replacing any other. Nothing changes,
     * and nothing is said, when the floor already has it. No draws.
     */
    setFieldByAbility(holder: DungeonEntity, field: AbilityField, ability: string): boolean {
        if ('weather' in field) {
            if (this.followsHostWeather() || this.getWeather() === field.weather) return false;
            this.store.setWeather(field.weather, BALANCE.damagingWeatherTurns);
            this.addMessage('dungeon.log.ability.hit-stats', { name: who(holder), ability });
            this.addMessage(SKY_STARTED_KEYS[field.weather], { weather: field.weather });
            return true;
        }
        if (this.puppetEnemyPhase !== undefined) return false;
        if (activeTerrain(this.getFloorConditions()) === field.terrain) return false;
        this.store.setFloorCondition(field.terrain, BALANCE.floorConditionTurns[field.terrain], [...TERRAINS]);
        this.addMessage('dungeon.log.ability.hit-stats', { name: who(holder), ability });
        this.addMessage('dungeon.log.weather.condition.began', { condition: floorConditionLabel(field.terrain) });
        return true;
    }

    /**
     * The abilities that act as their holder arrives on a floor (#6486, part
     * 10; pmd-ability-effects.ts, "Floor entry and travel speed"): everyone,
     * as a floor begins, or a late spawn as it lands. Slow Start lays its
     * tagged slow, Intrepid Sword and Dauntless Shield raise a stage, a team
     * Speed Boost raises travel speed a level, and Supersweet Syrup takes a
     * stage of evasion off each foe in its reach.
     *
     * Only the bodies this client owns are changed: its leader and local
     * allies, and the enemies on the floor's authority (solo, or the floor
     * host, which tells its party what landed on an enemy, as a move's
     * change is told). A Syrup holder is looked for among every arrival, a
     * party member's mirror included, so a teammate's Syrup reaches the
     * host's foes, as Hospitality's heal reaches this leader. No draws.
     */
    private applyFloorEntryAbilities(arrivals: readonly DungeonEntity[]): void {
        const puppet = this.isPuppet();
        const owned = (body: DungeonEntity): boolean =>
            !body.isRemotePeer && !body.isDecoy && body.stats.hp > 0 && !(puppet && isEnemy(body));
        const tell = (body: DungeonEntity, landed: Record<string, number>): void => {
            if (isEnemy(body) && Object.keys(landed).length > 0) this.onEnemyEffectApplied?.(body.id, [], landed);
        };
        for (const holder of arrivals) {
            if (!owned(holder)) continue;
            // Trace (#6486, part 17): first, so a copied entry ability (an
            // Intrepid Sword) takes effect below with the rest.
            this.applyTrace(holder);
            // Schooling, Shields Down, Tera Shift (#6486, part 18): the
            // main series' switch-in. `changeForme` refuses a foe.
            this.applyFormeAbility(holder, 'floorEntry');
            // Disguise, Ice Face, Gulp Missile (#6486, part 19): a new floor
            // is a new shield and an empty mouth (the stairs cleared the
            // state, `statsAfterRebuild`), so a team body takes its own form
            // back. Illusion: a team body puts its guise on again.
            this.applyAbilityStateForme(holder);
            if (!isEnemy(holder)) {
                holder.stats.illusion = teamIllusionGuise(holder, this.illusionTeam());
                // Speed Boost is the team's (as its turn clock is,
                // `tickSpeedBoost`): the first level as it walks in.
                this.applySpeedBoostOnArrival(holder);
            }
            for (const change of abilityFloorEntryStages(holder)) {
                const landed = CombatResolver.applyAbilityStages(
                    this,
                    holder,
                    change.stages,
                    logLine('dungeon.log.ability.entry-stats', { name: who(holder), ability: change.ability }),
                );
                tell(holder, landed);
            }
            // Slow Start: the slow is the holder's own, on its own clock and
            // tagged with the ability. An enemy's is the floor authority's
            // business alone: its speed is only read where its turns are run.
            const slow = abilityFloorEntrySlow(holder);
            if (slow && addTimedTravelSpeed(holder.stats, -1, slow.turns, slow.ability) !== 0) {
                this.addMessage('dungeon.log.ability.slow-start', { name: who(holder), ability: slow.ability });
            }
        }
        // Supersweet Syrup: only an arrival holds it, and it reaches whoever
        // stands near it, so a late spawn reaches the bodies already there.
        for (const target of this.everyoneOnFloor()) {
            if (!owned(target)) continue;
            const syrup = abilityFloorEntryFoeDrop(target, arrivals);
            if (!syrup) continue;
            const landed = CombatResolver.applyAbilityStages(
                this,
                target,
                syrup.stages,
                logLine('dungeon.log.ability.syrup', {
                    name: who(target),
                    source: who(syrup.holder),
                    ability: syrup.ability,
                }),
                syrup.holder,
            );
            tell(target, landed);
        }
        this.applyCommander(arrivals, owned, tell);
    }

    /**
     * Commander (#6486, part 21): a Dondozo near a holder on its side, once a
     * floor, when either of the two is among the arrivals. The holder is
     * looked for among the teammates' mirrors too (`teammateArrived`).
     */
    private applyCommander(
        arrivals: readonly DungeonEntity[],
        owned: (body: DungeonEntity) => boolean,
        tell: (body: DungeonEntity, landed: Record<string, number>) => void,
    ): void {
        const arrived = new Set(arrivals.map(body => body.id));
        const bodies = this.getFloorBodies();
        for (const partner of this.everyoneOnFloor()) {
            if (!owned(partner) || partner.stats.commanded) continue;
            const command = abilityCommandedPartner(partner, bodies);
            if (!command || !(arrived.has(partner.id) || arrived.has(command.holder.id))) continue;
            partner.stats.commanded = true;
            const landed = CombatResolver.applyAbilityStages(
                this,
                partner,
                command.stages,
                logLine('dungeon.log.ability.commander', {
                    name: who(partner),
                    source: who(command.holder),
                    ability: command.ability,
                }),
                command.holder,
            );
            tell(partner, landed);
        }
    }

    /**
     * Trace (#6486, part 17): an arriving `holder` copies the ability of
     * the nearest foe on the floor (`abilityTraceCopy`), through
     * `changeAbilities`. True when it did. No draws.
     */
    private applyTrace(holder: DungeonEntity): boolean {
        // Every body standing on the floor, a party member's mirror included.
        const copy = abilityTraceCopy(holder, this.getFloorBodies());
        if (!copy || !this.changeAbilities([{ body: holder, ability: copy.copied }])) return false;
        this.addMessage('dungeon.log.ability.traced', {
            name: who(holder),
            ability: copy.ability,
            target: who(copy.from),
            copied: copy.copied,
        });
        return true;
    }

    /**
     * Regenerator (#6486, part 7): the bodies leaving the fight get back a
     * share of their maximum HP. `'team'` is the stairs (or a pitfall): the
     * leader and every living local ally, called by the scene just before
     * it captures the party's carry, so the healed HP goes down with them.
     * `'leader'` is a leader handing over the lead (`switchDungeonLeader`'s
     * `leaderStepsDown`), before that carry is captured too. A shared floor's
     * escort is the floor host's, carried by FloorSync, so it is left out
     * there, as `captureCarryOver` leaves it out. Heal Block stops it. No
     * draws. Returns how many bodies it healed.
     */
    regenerateOnLeaving(scope: 'team' | 'leader'): number {
        const shared = this.mpRoundMode?.() === true;
        const leaving =
            scope === 'leader'
                ? [this.playerAdapter]
                : [this.playerAdapter, ...this.getAllAllies().filter(ally => !(shared && ally.id.startsWith('escort-')))];
        // Zero to Hero (#6486, part 18): leaving the fight is the main
        // series' switching out, so it takes its Hero Form for good here.
        for (const body of leaving) this.applyFormeAbility(body, 'leavingFloor');
        let healed = 0;
        for (const body of leaving) {
            const stats = body.stats;
            if (stats.hp <= 0 || stats.hp >= stats.maxHp) continue;
            const regen = abilityLeaveHeal(body);
            if (!regen || isHealBlocked(body)) continue;
            const amount = Math.min(stats.maxHp - stats.hp, Math.max(1, Math.floor(stats.maxHp * regen.fraction)));
            stats.hp += amount;
            healed++;
            this.addMessage('dungeon.log.ability.regenerator', {
                name: who(body),
                ability: regen.ability,
                amount,
            });
        }
        if (healed > 0) this.store.syncEntities(this.snapshotEntities());
        return healed;
    }

    /**
     * Hospitality: as a floor begins, each body near a teammate that holds
     * it gets back a share of its maximum HP, once whatever the number of
     * hosts. Only the bodies this client owns are healed (its leader and
     * local allies, and the enemies on the floor's authority), so a party
     * member's host heals this leader here, where its HP lives. Heal Block
     * stops it. No draws.
     */
    private applyHospitality(): void {
        this.hostGuests([this.playerAdapter, ...this.getAllAllies(), ...(this.isPuppet() ? [] : this.getAllEnemies())]);
    }

    /** Hospitality for each of `guests`, all bodies this client owns, from a holder among `bodies`. */
    private hostGuests(guests: readonly DungeonEntity[], bodies: readonly DungeonEntity[] = this.getFloorBodies()): void {
        let healed = false;
        for (const guest of guests) {
            if (guest.stats.hp <= 0 || guest.stats.hp >= guest.stats.maxHp || isHealBlocked(guest)) continue;
            const host = abilityTeamHost(guest, bodies);
            if (!host) continue;
            const amount = Math.min(
                guest.stats.maxHp - guest.stats.hp,
                Math.max(1, Math.floor(guest.stats.maxHp * host.fraction)),
            );
            guest.stats.hp += amount;
            healed = true;
            this.addMessage('dungeon.log.ability.healed-teammate', {
                name: who(guest),
                source: who(host.holder),
                ability: host.ability,
                amount,
            });
        }
        if (healed) this.store.syncEntities(this.snapshotEntities());
    }

    /** The teammate players whose arrival on this floor was answered (`teammateArrived`). */
    private readonly teammatesMet = new Set<string>();
    /** Our leader had its one Hospitality of this floor. */
    private leaderHosted = false;

    /**
     * MP: a teammate player's mirror stands on this floor. Mirrors are built
     * from presence, after `run` has gone through the floor-entry abilities,
     * so what a teammate's Pokémon does to ours as it arrives happens here,
     * the first time each is seen: its Hospitality heals our leader, once a
     * floor, and its Commander orders our Dondozo. Only our own leader
     * changes, and only this screen says so, as with Healer: every other
     * body is its owner's, who sees the same arrival. The reach is the
     * abilities' own, from where the two stand. No draws.
     */
    teammateArrived(mirror: DungeonEntity): void {
        if (this.teammatesMet.has(mirror.id) || isEnemy(mirror)) return;
        this.teammatesMet.add(mirror.id);
        const leader = this.playerAdapter;
        if (!this.leaderHosted) {
            const before = leader.stats.hp;
            this.hostGuests([leader], [leader, mirror]);
            this.leaderHosted = leader.stats.hp > before;
        }
        this.applyCommander([mirror], body => body === leader && leader.stats.hp > 0, () => undefined);
    }

    /**
     * TurnEngineContext: everyone standing on the floor, both sides, a party
     * member's mirror included and decoys out. What the team abilities read
     * for the teammates near a holder (`teammatesNear`).
     */
    getFloorBodies(): DungeonEntity[] {
        return [this.playerAdapter, ...this.entityGrid.getAllAllies(), ...this.entityGrid.getAllEnemies()].filter(
            body => body.stats.hp > 0,
        );
    }

    /**
     * Stakeout (#6486, part 14): the turn each body arrived where it stands,
     * by id. A body that arrives in the world phase, after every swing of
     * its turn, arrived for the next one. The engine is rebuilt for each
     * floor, so this starts empty on each.
     */
    private readonly arrivedOnTurn = new Map<string, number>();

    /**
     * `bodies` arrived where they stand now: as the floor began, turning up
     * partway through (`addEnemy`), or warped (`warpEntity`). Kept only while
     * a Stakeout holder is on the floor, the one reader. No draws.
     */
    private noteArrivals(bodies: readonly DungeonEntity[]): void {
        if (bodies.length === 0 || !this.everyoneOnFloor().some(abilityStakesOut)) return;
        const turn = this.store.turnNumber() + (this.store.phase() === 'world' ? 1 : 0);
        for (const body of bodies) this.arrivedOnTurn.set(body.id, turn);
    }

    /** TurnEngineContext: did `entity` arrive where it stands this turn (Stakeout, `noteArrivals`)? */
    arrivedThisTurn(entity: DungeonEntity): boolean {
        return this.arrivedOnTurn.get(entity.id) === this.store.turnNumber();
    }

    /** TurnEngineContext: `entity` used a move or the regular attack this turn (Core Enforcer). */
    noteActed(entity: DungeonEntity): void {
        this.actedThisTurn.add(entity.id);
    }

    /** TurnEngineContext: has `entity` used a move or the regular attack this turn (Core Enforcer)? */
    hasActedThisTurn(entity: DungeonEntity): boolean {
        return this.actedThisTurn.has(entity.id);
    }

    /**
     * Alluring Voice and Burning Jealousy (doc 83 §3.11, #7114): the turn
     * each body's stats last rose, by id. "This turn" is one round of the
     * loop, the turn counter's: the leader's action, the partners', the
     * foes' (speed sub-rounds included) and the world phase. A raise in the
     * world phase (Speed Boost) is on the turn that is ending, so no move
     * after it reads it. Keyed by turn, so a new round needs no clearing;
     * the engine is rebuilt for each floor, so this starts empty on each.
     */
    private readonly statsRoseOnTurn = new Map<string, number>();

    /** TurnEngineContext: a raise just landed on `entity` (`noteStageRaises`). No draws. */
    noteStatsRose(entity: DungeonEntity): void {
        this.statsRoseOnTurn.set(entity.id, this.store.turnNumber());
    }

    /** TurnEngineContext: did one of `entity`'s stats rise this turn (`noteStatsRose`)? */
    statsRoseThisTurn(entity: DungeonEntity): boolean {
        return this.statsRoseOnTurn.get(entity.id) === this.store.turnNumber();
    }

    /** Everybody on the floor, both sides (Damp's presence check, Bad Dreams). */
    private everyoneOnFloor(): DungeonEntity[] {
        return [this.playerAdapter, ...this.getAllAllies(), ...this.getAllEnemies()];
    }

    /**
     * Pressure: the attacker pays extra PP for having struck the holder.
     * Spending past empty is a no-op — `deductPP` refuses at 0 — so a move
     * cast on its last point simply costs what was left.
     */
    spendExtraPp(entity: DungeonEntity, moveName: string, amount: number): void {
        for (let i = 0; i < amount; i++) {
            if (!this.ppTracker.deductPP(entity.id, moveName)) break;
        }
    }

    /**
     * Trump Card's PP read. A teammate's mirror has no tracker here: its
     * owner's PP arrives on the strike's sheet (`RemotePeerEntity.movePp`).
     */
    movePpFraction(entity: DungeonEntity, moveName: string): number | undefined {
        if (entity.isRemotePeer) return (entity as RemotePeerEntity).movePpFraction?.(moveName);
        const slot = this.ppTracker.getMoveSlotsForEntity(entity.id)?.find(s => s.name === moveName);
        return slot && slot.maxPp > 0 ? slot.currentPp / slot.maxPp : undefined;
    }

    /**
     * Bad Dreams: every sleeper within reach of a holder bleeds each world
     * tick. Run over the WHOLE floor rather than the party, because the
     * holder is as likely to be the Darkrai you are fighting as the one you
     * recruited — and it deliberately hurts anyone asleep, the holder's own
     * side included, which is what its line says ("on either side").
     *
     * G4d gave it a second half, and the two divide the work cleanly rather
     * than stacking: an ordinary sleeper in range is turned INTO a Nightmare
     * (doc 30 §1.1 names the ability as one of that state's two producers),
     * and a Pokémon already having one is skipped, because the nightmare's
     * own bleed is now doing exactly the job this aura used to do. Only the
     * sleepers it cannot convert — the ones a boss cap or an immunity
     * refused — keep taking the flat aura damage, so nobody is ever billed
     * twice and nobody escapes by being unconvertible.
     *
     * Deterministic (no RNG, a flat number, a fixed radius), so it costs the
     * seeded stream nothing. Host-authoritative for enemies by construction:
     * this runs in the world phase, which a puppet does not drive.
     */
    private applySleepAuras(): void {
        const floor = this.everyoneOnFloor().filter(e => e.stats.hp > 0);
        const holders = floor
            .map(holder => ({ holder, aura: abilitySleepAura(holder) }))
            .filter((h): h is { holder: DungeonEntity; aura: { damage: number; radius: number } } =>
                h.aura !== undefined,
            );
        if (holders.length === 0) return;

        for (const { holder, aura } of holders) {
            for (const victim of floor) {
                if (
                    victim.id === holder.id ||
                    victim.stats.hp <= 0 ||
                    victim.isRemotePeer ||
                    !countsAsAsleep(victim) ||
                    chebyshev(holder.position, victim.position) > aura.radius
                ) {
                    continue;
                }
                // Already dreaming: its own bleed is this aura's damage, and
                // billing it again would double what the ability is worth.
                if (hasStatus(victim, 'nightmare')) continue;
                // Turn the sleep into the nightmare it deserves. Success is
                // the whole effect for this tick — the flat damage below is
                // only for a sleeper the state could not be laid on. A
                // Comatose holder has no sleep to turn (it only counts as
                // asleep), and its ability refuses the nightmare anyway, so
                // it goes straight to the flat damage without a refusal line
                // every tick.
                if (isAsleep(victim) && this.applyStatusToEntity(victim, 'nightmare', holder)) continue;
                this.recordFatalDamage(victim, {
                    source: holder.speciesName,
                    move: 'Bad Dreams',
                    damage: aura.damage,
                });
                victim.stats.hp = Math.max(0, victim.stats.hp - aura.damage);
                this.addMessage('dungeon.log.ability.bad-dreams', {
                    name: who(victim),
                    source: who(holder),
                    ability: abilityNamed(holder, 'sleepAura'),
                });
                CombatResolver.enrageUnreported(victim, this);
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: victim.id,
                    damage: aura.damage,
                    remainingHp: victim.stats.hp,
                });
                if (victim.stats.hp <= 0) {
                    EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                        entityId: victim.id,
                        defeatedBy: holder.id,
                    });
                }
            }
        }
    }

    /** Living local allies — remote-peer mirrors are owner-authoritative. */
    getAllAllies(): DungeonEntity[] {
        return this.entityGrid
            .getAllAllies()
            .filter(a => a.stats.hp > 0 && !a.isRemotePeer && !a.isPlayer);
    }

    /**
     * Everyone still standing, both sides — the bodies of the `floor` RANGE
     * (Perish Song and the floor-team heals). Composed from the two side
     * accessors plus the leader rather than read off the grid directly, so
     * the decoy and remote-peer exclusions they already make hold here too.
     */
    getAllCombatants(): DungeonEntity[] {
        const all = [this.playerAdapter as DungeonEntity, ...this.getAllAllies(), ...this.getAllEnemies()];
        return all.filter(e => e.stats.hp > 0);
    }

    warpEntity(entity: DungeonEntity): boolean {
        // Suction Cups nullifies warp effects — here as well as at the trap
        // tile, so a Warp Seed or a Warp Orb reads the same as a Warp Trap.
        // Returning false is the existing "it did not move" answer, which
        // every caller already prints honestly.
        if (abilityResistsWarp(entity)) return false;
        // Ingrain anchors against every displacement this game has — Warp
        // Trap, Gust Trap, Warp Orb, Warp Seed, the warp-foes orb — because
        // all of them come through here. Returning false is already the
        // "there was nowhere to put it" answer every caller handles.
        if (isRooted(entity)) {
            this.addMessage('dungeon.log.status.ingrain.anchored', {
                name: who(entity),
            });
            return false;
        }
        const pos = this.findRandomWalkableTile(entity);
        if (!pos) return false;
        this.relocateEntity(entity, pos, false);
        this.noteArrivals([entity]);
        return true;
    }

    /**
     * TurnEngineContext: stand `entity` on one chosen tile (Beat Up's
     * summons, a Fling's landing). The anchors `warpEntity` honours hold
     * here too, and a wall or a body already on the tile refuses.
     */
    placeEntity(entity: DungeonEntity, pos: GridPosition, opts: { quiet?: boolean } = {}): boolean {
        if (abilityResistsWarp(entity)) return false;
        if (isRooted(entity)) {
            this.addMessage('dungeon.log.status.ingrain.anchored', {
                name: who(entity),
            });
            return false;
        }
        if (!this.isWalkable(pos) || !this.isWalkableFor(entity, pos) || this.getEntityAt(pos)) {
            return false;
        }
        this.relocateEntity(entity, pos, opts.quiet === true);
        return true;
    }

    /** TurnEngineContext: where a team member may be set down (`cutOffFromStairs`); undefined for a foe. */
    footingFor(entity: DungeonEntity): ((pos: GridPosition) => boolean) | undefined {
        if (isEnemy(entity) || entity.isDecoy) return undefined;
        const cutOff = cutOffFromStairs({
            floor: this.dataManager,
            width: FLOOR_WIDTH,
            stairs: this.dungeonState.getStairLocations(),
            canWalk: (x, y) => this.isWalkableFor(entity, { x, y }),
        });
        return pos => !cutOff(pos.x, pos.y);
    }

    /** Whether the leader could cross this floor's water, lava or chasm when its last turn began. */
    private leaderCrossed = false;

    /**
     * The leader's way over this floor's water, lava or chasm can end while
     * it is out there: a revive wipes Slip, Invisible takes its slot, a Mega
     * that flew loses its stone. The turn after, a leader with no way back to
     * the stairs is set down on the shore (`setDownIfCutOff`). Exposed is not
     * asked about: it takes a Ghost's walls for a few turns, not its water.
     */
    private watchLeaderCrossing(): void {
        // Down, or off the board at the stairs: a revive picks its own tile.
        if (this.playerAdapter.stats.hp <= 0 || this.mpFloorDone?.()) return;
        const crosses = statusTraversal(this.playerAdapter)[this.secondaryTerrain];
        const lost = this.leaderCrossed && !crosses;
        this.leaderCrossed = crosses;
        if (lost) this.setDownIfCutOff();
    }

    /**
     * Stand the leader on the nearest free ground the stairs can be walked to
     * from (a warp's own landing ground) when there is no way there from its
     * tile. Nothing moves otherwise, nor on a floor with no stairs. Not a
     * warp anybody cast, so no anchor holds against it, and no draws. Also
     * asked by the scene once a leader switch has put somebody else in the
     * lead. Returns whether it moved.
     */
    setDownIfCutOff(): boolean {
        const leader = this.playerAdapter;
        if (leader.stats.hp <= 0 || this.footingFor(leader)?.(leader.position) !== false) return false;
        const landing = this.warpLandingRegion(FLOOR_WIDTH);
        const at = landing && nearestStandableTile(
            leader.position,
            (x, y) => landing.has(x, y) && !this.getEntityAt({ x, y }) && !this.dungeonState.getTileStateAt(x, y)?.hasBazaarStall,
            FLOOR_WIDTH,
        );
        if (!at) return false;
        this.relocateEntity(leader, at, false);
        this.noteArrivals([leader]);
        return true;
    }

    /** What `teamWay` is asked of: the leader, its own partners, and all they know and carry. */
    private teamWayInput(): TeamWayInput {
        return {
            leader: this.playerAdapter,
            // Never a mission's client or a story's guest: neither can lead
            // the team down, and a teammate player answers for itself.
            mates: this.entityGrid.getAllAllies().filter(ally =>
                ally.isRosterMember === true && !ally.isDecoy && !ally.isRemotePeer && ally.stats.hp > 0),
            matesMayLead: !this.store.leaderSwitchLocked(),
            bag: this.store.inventory().filter(stack => !stack.sticky),
            stairs: this.dungeonState.getStairLocations(),
            seenTraps: this.dungeonState.getTrapLocations().filter(trap => trap.revealed),
            secondary: this.secondaryTerrain,
            tileAt: (x, y) => this.dataManager.getTileAt(x, y),
            ppOf: (body, move) =>
                this.ppTracker.getMoveSlotsForEntity(body.id)?.find(slot => slot.name === move)?.currentPp ?? 0,
            fizzles: (body, move) => explosionFizzles(body, move, this),
        };
    }

    /** What can still get this team to the stairs, or `none` (Unstuck's last step, `team-way.ts`). */
    teamWay(): TeamWay {
        return teamWay(this.teamWayInput());
    }

    /**
     * Where Unstuck sets the leader down: the nearest free ground it can walk
     * to the stairs from as it is. Null while anything gives the team a way,
     * and on a floor with no stairs. Never on the stairs themselves or on an
     * item, so it hands out neither. No draws.
     */
    ashoreTile(): GridPosition | null {
        const leader = this.playerAdapter;
        const input = this.teamWayInput();
        if (leader.stats.hp <= 0 || teamWay(input).kind !== 'none') return null;
        return nearestWayAshore(
            wayFloor(input, lastingTraversal(leader)),
            leader.position,
            input.stairs,
            (x, y) => {
                const state = this.dungeonState.getTileStateAt(x, y);
                return this.dataManager.getTileAt(x, y)?.type === DmaType.FLOOR && !this.getEntityAt({ x, y }) &&
                    !state?.hasBazaarStall && !tileRefusesFloorItem(state);
            },
            FLOOR_WIDTH,
        );
    }

    /**
     * Unstuck sets the leader down on `at`, by its own turn in a solo run and
     * by the floor host's order in a party. Like `setDownIfCutOff` it is no
     * warp anybody cast, so no anchor holds against it.
     */
    bringAshore(at: GridPosition): void {
        this.relocateEntity(this.playerAdapter, at, false);
        this.noteArrivals([this.playerAdapter]);
        this.addMessage('dungeon.log.unstuck.ashore', { name: who(this.playerAdapter) });
    }

    /**
     * TurnEngineContext: Volt Switch's trade (`CombatResolver`'s
     * `switchWithTeammateBehind`, which has judged the pair). Solo, the two
     * trade tiles now and walk once the swing is over. On a shared floor a
     * player's tile is the floor host's to order: our own leader's trade
     * with a teammate player is recorded for the strike's `swapWith`, and
     * the only bodies traded here are the host's own wild Pokémon, which it
     * announces like any step. Anything else there (an escort, our leader
     * with one) is refused rather than moved on one screen.
     */
    swapTeammates(user: DungeonEntity, mate: DungeonEntity): boolean {
        if (user.isRemotePeer || mate.isRemotePeer) {
            if (user !== this.playerAdapter || !mate.isRemotePeer) return false;
            if (this.strikeLog === null || this.strikeSwap !== null || this.partySwapsOrdered?.() !== true) return false;
            this.strikeSwap = (mate as RemotePeerEntity).peerId;
            return true;
        }
        if (this.mpRoundMode?.() === true && (this.isPuppet() || !isEnemy(user) || !isEnemy(mate))) return false;
        const from = { ...user.position };
        const to = { ...mate.position };
        this.entityGrid.swapEntities(user, mate);
        if (user === this.playerAdapter || mate === this.playerAdapter) {
            this.store.setOnShopCarpet(this.dungeonState.isShopTileAt(this.playerAdapter.position.x, this.playerAdapter.position.y));
            this.markTilesAroundPlayer(this.playerAdapter.position);
        }
        this.store.syncEntities(this.snapshotEntities());
        this.swapWalks.push(() => {
            this.walkSwapped(user, from, to);
            this.walkSwapped(mate, to, from);
        });
        return true;
    }

    /**
     * TurnEngineContext: a move switched `body`'s forme (`CombatResolver`'s
     * `switchBattleForme`; Relic Song). The same body in the new forme:
     * `reformStats` moves the species' share of each stat, the types and the
     * ability, and keeps everything earned on top. `formeSpecies` records
     * it, absent again once the body is back in its base forme. Only the
     * leader or one of our own allies: a teammate player's mirror is its
     * owner's to change, and an enemy keeps its forme (nothing redraws a
     * foe yet). Draws nothing. An ability's forme comes through here too
     * (#6486, part 18: Schooling, Stance Change and the rest); `quiet` is
     * Hunger Switch's flip, which prints no line and is no party cue.
     */
    changeForme(body: DungeonEntity, formeSpecies: string, quiet = false): boolean {
        if (body.isRemotePeer || body.isDecoy || isEnemy(body) || body.stats.hp <= 0) return false;
        const from = body.formeSpecies ?? body.speciesName;
        if (sameSpeciesName(from, formeSpecies)) return false;
        body.stats = reformStats(body.stats, from, formeSpecies);
        body.formeSpecies = sameSpeciesName(formeSpecies, body.speciesName) ? undefined : formeSpecies;
        if (!quiet) {
            this.addMessage(formeChangeLine(who(body), formeSpecies));
        }
        this.store.syncEntities(this.snapshotEntities());
        this.onFormeChanged?.(body, quiet);
        return true;
    }

    /**
     * What a team member holds has just changed (a give, a take, a drop): the
     * forme its item gives it comes or goes with it (`heldFormeTarget`, doc
     * 109: Origin Dialga while it holds its Adamant Crystal). The scene asks
     * from its `ITEM_GIVEN` and `ITEM_TAKEN` handlers, which every way a hand
     * changes raises. No turn, no draws. True when it changed.
     */
    applyHeldForme(memberId: string): boolean {
        const body = this.partyMember(memberId);
        const forme = body && heldFormeTarget({ species: body.speciesName, formeSpecies: body.formeSpecies, heldItem: body.heldItem });
        return !!forme && this.changeForme(body, forme);
    }

    /**
     * Disguise, Ice Face, Gulp Missile (#6486, part 19): `body` re-formed to
     * the forme its shield or catch calls for now (`abilityStateForme`),
     * quietly: the line that changed the state has been printed. Only a
     * team body changes (`changeForme`). No draws.
     */
    private applyAbilityStateForme(body: DungeonEntity): void {
        const forme = abilityStateForme(body);
        if (forme) this.changeForme(body, forme, true);
    }

    /**
     * Ice Face (#6486, part 19): at the end of `body`'s turn under the sky
     * its spent shield comes back in (hail), the shield is up again and a
     * team body takes its Ice Face back. A wild holder's is restored where
     * the floor's authority runs its turn (`restoreEnemyShields`). No draws.
     */
    private restoreAbilityShield(body: DungeonEntity, weather: string | null | undefined): void {
        const restored = abilityShieldRestores(body, weather);
        if (!restored) return;
        body.stats.shieldBroken = undefined;
        this.addMessage('dungeon.log.ability.shield-restored', { name: who(body), ability: restored.ability });
        this.changeForme(body, restored.forme, true);
    }

    /**
     * Ice Face on the wild side (#6486, part 19): every enemy whose spent
     * shield the floor's sky restores gets it back, on the floor's
     * authority (a solo game, or the floor host). A puppet's copy stays as
     * the host's hits left it, and the next hit the host resolves reads the
     * host's. No draws.
     */
    private restoreEnemyShields(): void {
        if (this.isPuppet()) return;
        const weather = this.getWeather();
        for (const enemy of this.enemies) {
            if (enemy.stats.hp > 0) this.restoreAbilityShield(enemy, weather);
        }
    }

    /**
     * Illusion (#6486, part 19): the team a holder on our side takes its
     * guise from, in team order: our leader, our own allies, then the other
     * players' bodies by peer id, so every client of a party agrees on who
     * is last.
     */
    private illusionTeam(): DungeonEntity[] {
        const allies = this.entityGrid.getAllAllies();
        const peers = allies
            .filter(ally => ally.isRemotePeer && !isEnemy(ally))
            .sort((a, b) => String((a as { peerId?: string }).peerId).localeCompare(String((b as { peerId?: string }).peerId)));
        return [this.playerAdapter, ...allies.filter(ally => !ally.isRemotePeer && !ally.isDecoy), ...peers];
    }

    /**
     * Illusion (#6486, part 19; `TurnEngineContext.dropIllusion`): `body`'s
     * guise is gone, and the scene redraws it as itself. The resolver has
     * printed the line. No draws.
     */
    dropIllusion(body: DungeonEntity): void {
        if (!body.stats.illusion) return;
        body.stats.illusion = undefined;
        this.store.syncEntities(this.snapshotEntities());
        this.onIllusionDropped?.(body);
    }

    /**
     * Formes that change mid-floor (#6486, part 18): the forme `body`'s
     * ability switches it to at `moment`, made through `changeForme`.
     * True when it changed. No draws.
     */
    private applyFormeAbility(body: DungeonEntity, moment: FormeAbilityMoment): boolean {
        const change = abilityFormeAt(body, moment);
        if (change?.ability === 'Power Construct' && !this.powerConstruct) return false;
        return change !== null && this.changeForme(body, change.forme, change.quiet);
    }

    /** Play the walks `swapTeammates` queued, once the strike's swing is over. */
    private playSwapWalks(): void {
        const walks = this.swapWalks;
        this.swapWalks = [];
        for (const walk of walks) walk();
    }

    /**
     * One half of a Volt Switch trade, drawn: the leader walks under the
     * order (a warp flight when it cannot, `displaceWalkTo`), anybody else
     * walks on its own tween chain. A wild Pokémon's step is announced to the
     * party, and an escort's, as every displacement of theirs is.
     */
    private walkSwapped(entity: DungeonEntity, from: GridPosition, to: GridPosition): void {
        if (entity.stats.hp <= 0) return;
        const direction = deltaToDir(to.x - from.x, to.y - from.y);
        if (entity === this.playerAdapter) {
            this.playerAdapter.displaceWalkTo(to);
            return;
        }
        this.queueReplicatedMoveAnim(entity, { direction, to: { ...to } });
        this.announceEscortMove(entity, to, direction);
        if (isEnemy(entity) && !this.isPuppet()) {
            this.onEnemyActed?.(entity, { type: 'move', direction, targetPosition: { ...to } });
        }
    }

    /**
     * The displacement every warp and placement shares: grid, sprite, the
     * shop's theft rule, escort and enemy announcements, the store sync.
     */
    private relocateEntity(entity: DungeonEntity, pos: GridPosition, quiet: boolean): void {
        const oldPos = { ...entity.position };
        // Purple columns at both ends (doc 30 §3.3): a Warp Trap or a Warp
        // Orb is a teleport nobody watched happen, so the two pillars are
        // the only thing that connects the tile you vanished from to the
        // one you reappeared on.
        if (!quiet) {
            emitColumn('warp-departure', { at: oldPos });
            emitColumn('warp-arrival', { at: pos });
        }
        if (entity === this.playerAdapter) {
            // Warping out of the shop with unpaid wares is theft (doc 30
            // §1.3): a Warp Trap or a Warp Orb is the one exit Kecleon
            // cannot stop you at, which is exactly why it counts.
            if (
                this.dungeonState.isShopTileAt(oldPos.x, oldPos.y) &&
                !this.dungeonState.isShopTileAt(pos.x, pos.y)
            ) {
                commitShopTheft(this.store, (key, params) => this.addMessage(key, params));
            }
            this.store.setOnShopCarpet(this.dungeonState.isShopTileAt(pos.x, pos.y));
            // The player's sprite/camera must snap with the grid position
            this.playerAdapter.warpTo(pos);
            this.markTilesAroundPlayer(pos);
            // A floor host may still strike the tile we left (`leaderWarped`).
            this.leaderWarped = true;
        } else if (entity.warpTo) {
            // Every other body's sprite lands with it too. Setting only
            // `position` left a warped foe's sprite on the tile it left while
            // the grid had it somewhere else: an enemy you could not see
            // hitting you, and one you could see that was not there (player
            // reports 2026-12-05 and 2026-12-06). On a floor host a thrown
            // seed's displacement is drawn again at the landing
            // (`drawDisplacement`), which finds the sprite already there.
            entity.warpTo(pos);
        } else {
            entity.position = pos;
        }
        // `claimStep`: a teammate's mirror a sample behind yields the tile
        // (only a tile the floor host picked can have one on it).
        this.entityGrid.claimStep(entity, oldPos, pos);
        this.announceEscortMove(entity, pos, entity.direction);
        // Warped enemies leave the enemy phase's replication path — announce
        // the displacement so puppet clients don't keep a stale position
        if (isEnemy(entity) && !this.isPuppet()) {
            this.onEnemyActed?.(entity, {
                type: 'move',
                direction: entity.direction,
                targetPosition: pos,
            });
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /** MP host (doc 10 §2): serialize resolved combat outcomes for the wire. */
    private buildReplicatedHits(results: CombatResult[]): ReplicatedHit[] {
        return replicatedHitsFromResults(results, {
            entityById: id => this.getEntitiesById(id),
            localPeerId: this.localPeerId?.(),
        });
    }

    /**
     * Cosmetic walk tweens for host-ordered enemy steps, one chain per enemy
     * so a second step never races the first one's tween. See
     * `applyReplicatedEnemyMove` for why they are NOT awaited by the caller.
     */
    private readonly replicatedMoveAnims = new Map<string, Promise<void>>();
    /** Times each body was stood on its tile instead of walked there (`replayFarBehind`). */
    private readonly replicatedMoveSnaps = new Map<string, number>();

    /**
     * MP puppet client (doc 10 §2): replay a host-ordered enemy step.
     *
     * Returns VOID, deliberately. The grid commit is the whole state change —
     * `executeMove` only tweens a sprite the grid has already moved — and the
     * host commits its entire mover batch synchronously before animating any
     * of it (see the enemy phase in `processTurn`). This used to `await` the
     * tween, and FloorSyncService blocks its ordered queue on whatever a
     * replay hands back (`waitForEffect` → `drainWork`), so the puppet applied
     * ONE enemy step per walk animation — reducer state included. Measured
     * with `scripts/mp-two-clients.mjs` on 2026-09-21: the host broadcast a
     * round's four movers inside 2ms and the puppet finished applying them
     * 1.2s later, leaving three enemies a tile behind on the puppet's screen
     * for most of a second every round. That is the owner's "sometimes I would
     * see an enemy that my friend wouldn't" — an enemy one tile back is behind
     * a wall or out of the room — and it was invisible to the drift back-stop
     * in `DungeonScene.reconcileReplicatedEnemies`, because the SHARED state
     * the back-stop compares against was stuck in the same queue.
     *
     * Do not make this await again to "keep the walk in step": the step is
     * already in step (the grid moved), and the round does not wait for
     * anyone's animation on the host either.
     */
    applyReplicatedEnemyMove(enemyId: string, to: GridPosition, direction: Direction8): void {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return;
        this.rouseEnemy(enemy);
        const voltSwitched = this.voltSwitchers.delete(enemyId);
        const oldPos = { ...enemy.position };
        const isKeeper = enemyId === KECLEON_SHOPKEEPER_ID;
        // On the host this is only ever a trade somebody made with him
        // (`swap`), and he holds still for his next turn after one.
        if (isKeeper) this.shopkeeperSwapped = true;
        // Already there: our own walk past the shopkeeper traded him onto
        // this tile, and the host's order for his half is only catching up.
        // A second walk to where he stands would restart the tween in place.
        if (oldPos.x === to.x && oldPos.y === to.y && this.entityGrid.isIndexed(enemy)) return;
        // The shopkeeper's ordered step onto one of OUR OWN allies: its trade
        // with him was refused (the host re-asserted his tile), or a step of
        // his landed where an ally the host cannot see is standing. His tile
        // is the host's; the ally, local to this client, takes the one he
        // left — a trade, as the swap itself was.
        const occupant = this.entityGrid.getAt(to);
        if (
            isKeeper &&
            occupant &&
            occupant !== enemy &&
            isWalkingPartyAlly(occupant) &&
            this.entityGrid.isIndexed(enemy) &&
            chebyshev(oldPos, to) === 1
        ) {
            this.entityGrid.swapEntities(enemy, occupant);
            this.store.syncEntities(this.snapshotEntities());
            this.queueReplicatedMoveAnim(enemy, { direction, to: { ...to } });
            this.queueReplicatedMoveAnim(occupant, { direction: deltaToDir(oldPos.x - to.x, oldPos.y - to.y), to: oldPos });
            return;
        }
        // Volt Switch between two wild Pokémon (`swapTeammates`): the host
        // orders the user's half first, a step onto its partner's tile, and
        // it arrives with the partner still standing there. That is the
        // trade; the partner's own order then finds it already home. Only
        // the step right behind a replayed Volt Switch trades: any other
        // step onto a body keeps waiting for the tile, as before.
        if (
            voltSwitched &&
            occupant &&
            occupant !== enemy &&
            isEnemy(occupant) &&
            !occupant.isPassive &&
            !occupant.isDecoy &&
            occupant.stats.hp > 0 &&
            this.entityGrid.isIndexed(enemy) &&
            chebyshev(oldPos, to) === 1
        ) {
            this.entityGrid.swapEntities(enemy, occupant);
            this.store.syncEntities(this.snapshotEntities());
            this.queueReplicatedMoveAnim(enemy, { direction, to: { ...to } });
            this.queueReplicatedMoveAnim(occupant, { direction: deltaToDir(oldPos.x - to.x, oldPos.y - to.y), to: oldPos });
            return;
        }
        // `claimStep`, not `moveEntity`: a stale teammate mirror standing on
        // the destination used to silently veto the host's step, and the
        // drift back-stop refuses occupied tiles too, so the enemy stayed a
        // tile behind for as long as the mirror did.
        if (!this.entityGrid.claimStep(enemy, oldPos, to)) {
            // A real body holds the tile (our own player, mid-rollback). The
            // step is NOT faked into the sprite — an animation to a tile the
            // entity is not on is the grid/screen split this method exists to
            // avoid; `reconcileReplicatedEnemies` lands it once the tile frees.
            return;
        }
        this.store.syncEntities(this.snapshotEntities());
        this.queueReplicatedMoveAnim(enemy, { direction, to });
    }

    /**
     * MP, off the floor host: a host-resolved item moved this enemy (a thrown
     * Warp Seed, doc 55 ticket 8). The grid takes it NOW, so the ordered
     * events behind it find the enemy where the host has it; the body is the
     * caller's to draw there when the throw lands. Returns the enemy when it
     * moved.
     */
    displaceReplicatedEnemy(enemyId: string, to: GridPosition): DungeonEntity | undefined {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return undefined;
        const from = { ...enemy.position };
        if (from.x === to.x && from.y === to.y) return enemy;
        if (!this.entityGrid.claimStep(enemy, from, to)) return undefined;
        this.store.syncEntities(this.snapshotEntities());
        return enemy;
    }

    /** Replay a host-ordered escort step on a puppet client. */
    applyReplicatedEscortMove(escortId: string, to: GridPosition, direction: Direction8): void {
        const escort = this.entityGrid.getAllAllies().find(a => a.id === escortId);
        if (!escort || !escortId.startsWith('escort-') || escort.stats.hp <= 0) return;
        const oldPos = { ...escort.position };
        if (!this.entityGrid.claimStep(escort, oldPos, to)) return;
        this.store.syncEntities(this.snapshotEntities());
        this.queueReplicatedMoveAnim(escort, { direction, to });
    }

    /**
     * Clamp a shared escort replica to the host's live HP. The HP is applied
     * now; its number waits `visualDelayMs`, for the strike that caused it
     * to land on this screen (doc 55 §4.5).
     */
    setReplicatedEscortHp(escortId: string, hp: number, visualDelayMs = 0): void {
        const escort = this.entityGrid.getAllAllies().find(a => a.id === escortId);
        if (!escort || !escortId.startsWith('escort-')) return;
        const nextHp = Math.max(0, Math.min(escort.stats.maxHp, Math.floor(hp)));
        const damage = Math.max(0, escort.stats.hp - nextHp);
        escort.stats.hp = nextHp;
        if (damage > 0) {
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: escortId,
                damage,
                remainingHp: nextHp,
                visualDelayMs: Math.max(0, visualDelayMs),
                replicated: true,
            });
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /** Remove an escort after the host's ordered defeat event. */
    defeatReplicatedEscort(escortId: string): void {
        const escort = this.entityGrid.getAllAllies().find(a => a.id === escortId);
        if (!escort || !escortId.startsWith('escort-')) return;
        escort.stats.hp = 0;
        this.removeEntity(escort);
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * A mission escort whose job is done leaves the floor on its feet, so
     * nothing answers a faint (Retaliate, Soul-Heart, the faint tally). Its HP
     * is zeroed only once it is off the board: that is what a round already
     * holding the body reads before it lets it act. Returns the tile it left.
     */
    sendEscortHome(escortId: string): GridPosition | undefined {
        return escortId.startsWith('escort-') ? this.walkOff(escortId) : undefined;
    }

    /**
     * One of the player's own members goes home (`send-home.ts`): off the
     * board on its feet, as a client is, and what the bag gave the team for it
     * goes with it. Nothing is told to a party: a member of ours is on this
     * screen alone (`coop-allies.ts`). Returns the tile it left.
     */
    sendAllyHome(allyId: string): GridPosition | undefined {
        const at = this.entityGrid.getAllAllies().some(ally => ally.id === allyId && ally.isRosterMember === true)
            ? this.walkOff(allyId)
            : undefined;
        if (at) {
            this.syncExclusiveGrants();
            this.store.syncEntities(this.snapshotEntities());
        }
        return at;
    }

    private walkOff(allyId: string): GridPosition | undefined {
        const ally = this.entityGrid.getAllAllies().find(a => a.id === allyId);
        if (!ally) return undefined;
        const at = { ...ally.position };
        this.removeEntity(ally);
        ally.stats.hp = 0;
        this.store.syncEntities(this.snapshotEntities());
        return at;
    }

    private announceEscortMove(entity: DungeonEntity, to: GridPosition, direction?: Direction8): void {
        if (entity.isAlly && entity.id.startsWith('escort-') && !this.isPuppet()) {
            this.onEscortMoved?.(entity, { ...to }, direction ?? entity.direction);
        }
    }

    /**
     * Chain one enemy's walk tweens. Two steps for the same enemy can be
     * drained in a single batch (a speed sub-round, or a burst after a
     * stall), and both tweens target the same sprite — started together they
     * fight, and the loser drags the sprite back across the tile.
     *
     * Fire-and-forget by design: the caller has already committed the grid,
     * and the queued tween is reached through `replicatedMoveAnims`, never a
     * returned promise. The chain swallows its own rejection.
     */
    private queueReplicatedMoveAnim(body: DungeonEntity, step: { direction: Direction8; to: GridPosition }): void {
        const enemyId = body.id;
        // Far behind the host, nobody watches this walk: stand the body on its
        // tile. A chain of old walks played out after the catch-up would have
        // it trail its own grid tile for seconds.
        if (body.warpTo && this.replayFarBehind?.()) {
            this.replicatedMoveAnims.delete(enemyId);
            this.replicatedMoveSnaps.set(enemyId, (this.replicatedMoveSnaps.get(enemyId) ?? 0) + 1);
            body.warpTo({ ...step.to }, step.direction);
            return;
        }
        const snaps = this.replicatedMoveSnaps.get(enemyId);
        const run = (): Promise<void> =>
            // A walk still waiting its turn when the body was snapped past it is not walked.
            this.replicatedMoveSnaps.get(enemyId) === snaps
                ? body.executeAction({ type: 'move', direction: step.direction, targetPosition: step.to }, this)
                : Promise.resolve();
        const prev = this.replicatedMoveAnims.get(enemyId);
        let started: Promise<void>;
        if (prev) {
            started = prev.then(run);
        } else {
            // Nothing in flight for this enemy → start the tween NOW, in the
            // same tick as the grid commit. Deferring it even to a microtask
            // would leave the sprite a tile behind the board for a frame.
            try {
                started = run();
            } catch {
                started = Promise.resolve();
            }
        }
        const chained = started.catch(() => undefined);
        this.replicatedMoveAnims.set(enemyId, chained);
        void chained.then(() => {
            // Only the tail clears the slot — an entry replaced while we were
            // in flight belongs to a later step that is still animating.
            if (this.replicatedMoveAnims.get(enemyId) === chained) {
                this.replicatedMoveAnims.delete(enemyId);
            }
        });
    }

    /** Network delivery may bunch several strikes together; animate in wire order. */
    private replicatedEnemyAttackQueue: Promise<void> = Promise.resolve();

    /**
     * Our leader was warped (or placed) and has not stepped since. On a
     * shared floor our own warp's tile is picked on OUR board: a Warp Seed or
     * a Teleport the host resolved comes back as `self.warp`
     * (`applyOwnStrikeSelf`), and the host learns where we landed only from
     * our next presence. Until then it can resolve a foe's strike against
     * its copy of us on the tile we left (player report 2026-12-06: the
     * enemy's move still hit after a Warp Seed). `replayEnemyAttack` reads
     * this to re-check such a hit against where we stand.
     */
    private leaderWarped = false;

    /**
     * A host-resolved foe's hit on our own leader, aimed at a tile we have
     * warped off: by our board the move cannot reach where we stand now.
     * Only asked after a warp, so an ordinary hit is never second-guessed
     * over a lagging copy of the board.
     */
    private aimedAtTileWeLeft(enemy: DungeonEntity, moveName: string): boolean {
        if (!this.leaderWarped) return false;
        return !RangeResolver.findTargetsInRange(enemy, moveName, this).includes(this.playerAdapter);
    }

    /**
     * MP puppet client (doc 10 §2): replay a host-ordered enemy attack by
     * applying the HOST-resolved hits verbatim — no local targeting,
     * accuracy, damage, or crit rolls. Real damage/status/boosts land only
     * on the hit that names OUR peer id (our own player); teammate hits
     * render cosmetically (presence re-syncs their HP), enemy-target hits
     * nudge the local copy until the authoritative enemyHpSet arrives.
     * Re-rolling combat locally here was the root cause of per-screen
     * damage/target divergence (different crits, different targets).
     */
    async applyReplicatedEnemyAttack(
        enemyId: string,
        direction: Direction8,
        moveName?: string,
        hits?: ReplicatedHit[],
        end?: ShotEnd,
    ): Promise<void> {
        // Now, not when the replay runs: the trade's steps are ordered right
        // behind this attack and may be applied before its replay starts.
        if (moveName !== undefined && getMoveMechanics(moveName).swapsBehind) this.voltSwitchers.add(enemyId);
        const replay = this.replicatedEnemyAttackQueue.then(() =>
            this.replayEnemyAttack(enemyId, direction, moveName, hits, end),
        );
        // A rejected replay is still reported to its caller, but must not
        // permanently poison the queue for subsequent host events.
        this.replicatedEnemyAttackQueue = replay.catch(() => undefined);
        await replay;
    }

    private async replayEnemyAttack(
        enemyId: string,
        direction: Direction8,
        moveName?: string,
        hits?: ReplicatedHit[],
        end?: ShotEnd,
    ): Promise<void> {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return;
        // The walk tween runs off the ordered queue now, so a strike can
        // arrive while this enemy is still sliding into the tile it struck
        // from. Let the step land first — same order the host used (its
        // mover batch is awaited before any attacker swings).
        await this.awaitAnimation(this.replicatedMoveAnims.get(enemyId), 'puppet-enemy-walk');
        this.rouseEnemy(enemy);
        const action: EntityAction = { type: 'attack', direction, moveName };
        const animDone = enemy.executeAction(action, this);
        const hitDelay = enemy.getAttackHitDelayMs?.() ?? 0;
        if (hitDelay > 0 && !this.replayFarBehind?.()) await this.delayMs(hitDelay);
        // No move named is the regular attack: the host's wild draw swings it
        // (`EnemyAI.eosMoveDraw`), and it is never the enemy's first move.
        const resolvedMove = moveName ?? REGULAR_ATTACK_MOVE;
        // Kept here too, so a teammate promoted to host knows what it has cast.
        if (moveName) noteMoveUsed(enemy, moveName);
        let results: CombatResult[];
        let landed: Promise<void> | undefined;
        if (hits !== undefined) {
            // The host resolved an area move's targets in this order, so they
            // land one at a time here as on its screen (doc 55 §4.5): the
            // state now, what each later hit shows at its stagger.
            // Facing is the host's order; the re-check reads it, and a strike
            // with no move named is the regular attack, not the first move.
            enemy.direction = direction;
            const missesUs = this.aimedAtTileWeLeft(enemy, moveName ?? REGULAR_ATTACK_MOVE);
            this.areaHits.beginStrike();
            try {
                results = this.applyReplicatedHits(enemy, resolvedMove, hits, missesUs);
                // Drawn to where the host's own strike ended, when there is
                // no body here to draw it to: it reached nobody, or us on the
                // tile we warped off, and not all the way to where we are now.
                if (end) {
                    for (const result of results) {
                        if (!result.targetPosition) result.shotEnd = end;
                        else if (missesUs && result.targetId === this.playerAdapter.id) {
                            result.targetPosition = { x: end.x, y: end.y };
                        }
                    }
                }
            } catch (error) {
                this.areaHits.abortStrike();
                throw error;
            }
            landed = this.areaHits.endStrike(results);
        } else {
            // Legacy host without hit payloads (mid-rollout mixed
            // versions): fall back to the old local re-resolution
            results = CombatResolver.resolve(enemy, action, this);
        }
        this.emitParticleForCombat(results, resolvedMove, direction);
        await this.tracked(
            'damage-flash',
            () => this.awaitAnimation(this.playDamageFlashes(results, landed), 'puppet-damage-flash'),
        );
        // The host's strike, as the host's own enemy phase tells it
        // (`playCombatStrikes`): after its flashes, before its faints. The
        // results are the host's hits, so a story crew's tell (`crew-tells.ts`)
        // says the same line here as on the host's screen.
        this.onEnemyStruck?.(enemy, results);
        await this.tracked('defeat', () => this.handleDefeatedEntities(results, enemy, moveName));
        // Enemy weather moves flip the floor weather on puppets too (the
        // host flipped its copy inside its own enemy phase)
        if (moveName !== undefined) this.checkWeatherMove(moveName);
        await this.awaitAnimation(animDone, 'puppet-enemy-attack');
        enemy.returnToIdle?.();
        if (this.playerAdapter.stats.hp <= 0) {
            await this.handlePlayerDown();
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Map wire hits to local entities and apply them (puppet side). Hit `j`
     * is the host's `j`th target, and is held for its stagger like a local
     * area move's (`AreaHitPlayback`, inside the caller's bracket).
     */
    private applyReplicatedHits(
        enemy: DungeonEntity,
        moveName: string,
        hits: ReplicatedHit[],
        /** The strike was aimed at a tile our leader warped off (`aimedAtTileWeLeft`). */
        missesUs = false,
    ): CombatResult[] {
        const selfPeerId = this.localPeerId?.();
        const results: CombatResult[] = [];
        for (const [hitIndex, wireHit] of hits.entries()) {
            let hit = wireHit;
            let target: DungeonEntity | undefined;
            let real = false;
            if (hit.targetPeerId && hit.targetPeerId === selfPeerId) {
                target = this.playerAdapter;
                real = true;
                // Our body is ours to apply (doc 10 §2 owner authority): a
                // hit on a tile we are no longer on lands as a miss, and our
                // next presence puts the host's copy of us right.
                if (missesUs) hit = { ...hit, miss: true, damage: 0 };
            } else if (hit.targetPeerId) {
                target = this.entityGrid
                    .getAllAllies()
                    .find(
                        a =>
                            a.isRemotePeer &&
                            (a as { peerId?: string }).peerId === hit.targetPeerId,
                    );
            } else if (hit.targetEnemyId) {
                target = this.enemies.find(e => e.id === hit.targetEnemyId);
            } else if (hit.targetEscortId) {
                target = this.entityGrid
                    .getAllAllies()
                    .find(a => a.id === hit.targetEscortId && a.id.startsWith('escort-'));
            }
            this.areaHits.beginHit(hitIndex, this.everyoneOnFloor());
            const result = CombatResolver.applyReplicatedHit(enemy, target, moveName, hit, real, this);
            result.hitIndex = hitIndex;
            results.push(result);
        }
        if (results.length === 0) {
            // Whiff: still render the swing/projectile fizzle
            results.push(
                CombatResolver.applyReplicatedHit(
                    enemy,
                    undefined,
                    moveName,
                    { damage: 0 },
                    false,
                    this,
                ),
            );
        }
        return results;
    }

    /** MP: our combat put effects on enemies — report per affected enemy. */
    private reportEnemyEffects(results: CombatResult[]): void {
        if (!this.onEnemyEffectApplied) return;
        for (const result of results) {
            if (!result.targetId || !result.hit) continue;
            const target = this.getEntitiesById(result.targetId);
            if (!target || target.isPlayer || target.isAlly) continue;
            const status = result.statusApplied ?? [];
            const boosts = result.boostDeltas ?? {};
            if (status.length === 0 && Object.keys(boosts).length === 0) continue;
            this.onEnemyEffectApplied(target.id, status, boosts);
        }
    }

    /**
     * A member's move slots with `linkedToNext` set on each slot that
     * chains into the next (doc 30 §1.6): the leader's and a partner's
     * alike, since the ground menu draws and edits either one's chain.
     */
    private withLinkFlags(slots: MoveSlotSnapshot[] | undefined, entityId: string): MoveSlotSnapshot[] | undefined {
        if (!slots) return slots;
        const links = this.getMoveLinks(entityId);
        return slots.map((slot, index) => (links[index] ? { ...slot, linkedToNext: true } : slot));
    }

    /**
     * A team body's move slots with the team's rank points on each
     * (`MoveSlotSnapshot.rankPoints`, doc 87 §7): the move lists' rank chip
     * and exp bar. Only a body carrying the team's ranks, on a run with a
     * ledger, the same bodies `earnsMoveRank` lets earn; every other slot
     * is returned as it was, and reads as "no rank on this list".
     */
    private withRankPoints(slots: MoveSlotSnapshot[] | undefined, body: DungeonEntity): MoveSlotSnapshot[] | undefined {
        const ledger = this.moveRankLedger;
        if (!slots || !ledger || !body.moveRanks || body.isRemotePeer || body.isDecoy) return slots;
        return slots.map(slot => ({ ...slot, rankPoints: ledger.points(slot.name) }));
    }

    /**
     * Tag the leader's move slots with their friendly-fire risk so the move
     * wheel and ground menu can warn before a Surf lands on the partner.
     * `hitsAllies` is pure move data; `alliesInBlast` is the live answer for
     * the leader's current tile and facing (needs the grid + room flood,
     * which is why it's computed here and not in the UI).
     *
     * The blast resolution only runs for the handful of moves that CAN hit
     * your own side, so a normal moveset costs nothing per sync.
     */
    private annotateFriendlyFire(slots?: MoveSlotSnapshot[]): MoveSlotSnapshot[] | undefined {
        const sealed = this.playerAdapter.stats.sealedMoves ?? [];
        // Link flags ride the same annotation pass (doc 30 §1.6): the slots
        // are the only thing the HUD is handed, so the chain has to be on
        // them or no chooser can draw it.
        return this.withLinkFlags(slots, this.playerAdapter.id)?.map(slot => {
            if (sealed.includes(slot.name)) slot = { ...slot, sealed: true };
            const lockedBy = this.moveLockReason(this.playerAdapter, slot.name);
            if (lockedBy) slot = { ...slot, lockedBy };
            if (!hitsAllySide(slot.name)) return slot;
            let move;
            try {
                move = getPMDMove(slot.name);
            } catch {
                return slot;
            }
            // Tiles, not findTargetsInRange: this runs on every entity sync,
            // and that path logs a line per call.
            const tiles = RangeResolver.getTargetTiles(
                this.playerAdapter.position,
                this.playerAdapter.direction,
                move.range,
                // The resolver's reach, so a leader inside a wall counts the
                // teammate beside it in the rock.
                pos => this.isWalkable(pos) || this.isWalkableFor(this.playerAdapter, pos),
                passesWallCorner(move),
                pos => this.getRoomIndex(pos),
                // ...and its terrain read, where a line stops (`LINE_RANGES`).
                pos => this.isWalkable(pos),
            );
            let inBlast = 0;
            for (const tile of tiles) {
                const occupant = this.getEntityAt(tile);
                if (
                    occupant &&
                    occupant.id !== this.playerAdapter.id &&
                    occupant.stats.hp > 0 &&
                    !isEnemy(occupant)
                ) {
                    inBlast++;
                }
            }
            return { ...slot, hitsAllies: true, alliesInBlast: inBlast };
        });
    }

    /**
     * MP (doc 10 §2): our own move landed on another player's mirror.
     * Locally that mirror is cosmetic — presence re-clamps it a tick later —
     * so what it did only becomes real if the OWNING client applies it.
     * Report the whole hit, serialized as a strike's hits are, and let them,
     * exactly like a thrown supportive item (PEER_ITEM_HIT). On a co-op
     * floor the strike itself carries it (`submitHostStrike`), and the
     * report ends in `FloorSyncService.reportAttackHitPeer`.
     *
     * Enemy-side attackers are skipped: an enemy hitting a peer is already
     * host-resolved and replicated through `enemyActed.hits`, and reporting
     * it here would double-apply.
     */
    private reportPeerFriendlyFire(
        attacker: DungeonEntity,
        results: CombatResult[],
        moveName?: string,
    ): void {
        if (attacker.isRemotePeer || isEnemy(attacker)) return;
        for (const result of results) {
            if (!result.hit || !result.targetId) continue;
            const target = this.getEntitiesById(result.targetId);
            if (!target?.isRemotePeer) continue;
            const [hit] = this.buildReplicatedHits([result]);
            if (!hit || !hitDoesAnything(hit)) continue;
            EventBus.emit(AppEvents.PEER_ATTACK_HIT, { peerEntityId: target.id, moveName, hit });
        }
    }

    /**
     * A teammate's attack landed on US (their confusion, or their room-wide
     * move). They resolved it on their client and reported the numbers — we
     * apply them verbatim, never re-rolling targeting or damage, exactly
     * like a host-replicated enemy hit.
     *
     * `timing` is for a hit the floor host resolved (`strikeResolved`, doc 55
     * §4.5): our body takes it now, and what it shows (the number, the
     * blink, its status, the HUD's HP) waits `leadMs`, the attacker's hit
     * frame on this screen, then its flight and the stagger of its place
     * `index` among the swing's hits, like any area hit. Its lines are the
     * event's own log, which the scene prints as the hit lands (`logTo`), so
     * applying it here prints none of them. A Reviver Seed it spends is
     * ours alone, and still says so.
     */
    async applyPeerAttackOnSelf(
        byPeerId: string,
        hit: ReplicatedHit,
        moveName?: string,
        timing?: { index: number; leadMs: number },
    ): Promise<void> {
        if (this.playerAdapter.stats.hp <= 0) return;
        const attacker = this.getEntitiesById(`peer-${byPeerId}`) ?? this.playerAdapter;
        const index = timing?.index ?? 0;
        const leadMs = timing?.leadMs ?? 0;
        // One swing's hit on us never lands the swing before's early: it
        // lands after it anyway.
        this.areaHits.beginStrike(false);
        let result: CombatResult;
        try {
            this.areaHits.beginHit(index, this.everyoneOnFloor(), leadMs);
            const context = timing
                ? capturingContext(this, () => ({
                      addMessage: () => undefined,
                      tryReviverIntercept: target => this.tryReviverIntercept(target),
                  }))
                : this;
            result = CombatResolver.applyReplicatedHit(
                attacker,
                this.playerAdapter,
                moveName ?? 'Tackle',
                hit,
                true,
                context,
            );
            result.hitIndex = index;
        } catch (error) {
            this.areaHits.abortStrike();
            throw error;
        }
        const results = [result];
        const landed = this.areaHits.endStrike(results);
        await this.tracked(
            'damage-flash',
            // The lead is a wait for the attacker's swing, not a stall: a later
            // swing of a multi-hit can be seconds out.
            () => this.awaitAnimation(
                this.playDamageFlashes(results, landed, leadMs), 'puppet-damage-flash', leadMs + ANIMATION_BOUND_MS,
            ),
        );
        if (this.playerAdapter.stats.hp <= 0) {
            await this.handlePlayerDown();
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * What the floor host's resolution of OUR strike did to our own body —
     * recoil, a drain, a self boost, Rest (doc 55 §4.1: the host resolves it,
     * the owner applies it). Its lines are already in the strike's log, which
     * every screen prints, so nothing here prints a second copy (a forme
     * change's line is the one exception: it is ours to print); the number,
     * the blink and the stat arrows still play. A down it causes is the
     * attack turn's to settle (`executeHostStrike`).
     */
    applyOwnStrikeSelf(self: PeerSelfEffect): void {
        const adapter = this.playerAdapter;
        if (adapter.stats.hp <= 0) return;
        const damage = Math.max(0, Math.round(self.damage ?? 0));
        if (damage > 0) {
            this.recordFatalDamage(adapter, { source: adapter.speciesName, move: 'Recoil', damage });
            adapter.stats.hp = Math.max(0, adapter.stats.hp - damage);
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: adapter.id,
                damage,
                remainingHp: adapter.stats.hp,
                replicated: true,
            });
            void adapter.playDamageFlash?.();
        }
        const heal = Math.max(0, Math.round(self.heal ?? 0));
        if (heal > 0 && adapter.stats.hp > 0) {
            adapter.stats.hp = Math.min(adapter.stats.maxHp, adapter.stats.hp + heal);
        }
        for (const status of self.status ?? []) {
            if (this.statusEngine.apply(adapter, status as StatusType)) {
                emitStatusBeam(statusBeamKey(status as StatusType), adapter.position);
            }
        }
        if (self.boosts && Object.keys(self.boosts).length > 0) {
            CombatResolver.applyStatStageDeltas(adapter, self.boosts, []);
        }
        // The host noted a raise on its mirror as it resolved, and says so;
        // this is our own record, which our next strike's sheet reads. Read
        // off the flag, never off `boosts`: a Psych Up copy or a Spectral
        // Thief steal moves stages up and is no raise (doc 83 §3.11), and a
        // raise the same strike took back again nets to nothing there.
        if (self.statsRose) this.noteStatsRose(adapter);
        if (self.stockpile !== undefined) adapter.stats.stockpile = self.stockpile;
        if (self.lastMoveFailed !== undefined) adapter.stats.lastMoveFailed = self.lastMoveFailed || undefined;
        // Dungeon moves 1/2: what lives only on this client — the cures of
        // a Refresh or a Take Heart, the team's Belly after a Belly Drum, a
        // Grudge's flag, and Teleport's tile, picked on this board.
        for (const status of self.cured ?? []) this.statusEngine.cure(adapter, status as StatusType);
        if (self.belly !== undefined) {
            const belly = this.store.belly();
            if (self.belly < belly) this.store.depleteBelly(belly - self.belly);
        }
        if (self.grudge) adapter.stats.grudge = true;
        // Only a move we have: what the host's copy sealed (doc 88 §8 EX-6b).
        const sealed = (self.sealed ?? []).filter(move => adapter.moves.includes(move));
        if (sealed.length > 0) adapter.stats.sealedMoves = [...new Set([...(adapter.stats.sealedMoves ?? []), ...sealed])];
        if (self.warp) this.warpEntity(adapter);
        // Relic Song, host-recorded (`resolvePartyStrike`): the forme the
        // host's resolution left us in. Re-formed here as our own cast would
        // have done it, its line on OUR log (the strike's log never carries
        // it) and the party told by the scene's `formeChange` cue. One of
        // our own species' formes only, and never on a body that fell.
        if (self.forme && adapter.stats.hp > 0 && isBattleFormeOf(adapter.speciesName, self.forme)) {
            this.changeForme(adapter, self.forme);
        }
        // Mummy, Lingering Aroma, Wandering Spirit (#6486, part 17): the
        // ability the host's resolution left us holding for the floor. Its
        // line is already in the strike's log; the door tells the party.
        if (self.ability && self.ability !== adapter.stats.abilityOverride) {
            this.changeAbilities([{ body: adapter, ability: self.ability }]);
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * The last committed player move locally swapped with something the
     * floor host keeps a position for — a peer mirror or the shopkeeper —
     * so its move intent must carry `swap: true`.
     */
    private lastMoveSwapped = false;

    consumeLastMoveSwap(): boolean {
        const swapped = this.lastMoveSwapped;
        this.lastMoveSwapped = false;
        return swapped;
    }

    /**
     * Undo our own optimistic walk past the shopkeeper: the host refused it
     * (the shop turned hostile in between, or its view of us was stale), so
     * we are being sent back to `at` — the tile our swap put him on. Trades
     * the two back and walks him home; the caller warps the leader's sprite.
     * Returns false when he is not the one standing there. Not gated on his
     * being calm: a theft that raced the swap is exactly one way here.
     */
    swapBackShopkeeper(at: GridPosition): boolean {
        const keeper = this.entityGrid.getAt(at);
        if (!keeper || keeper.id !== KECLEON_SHOPKEEPER_ID) return false;
        const back = { ...this.playerAdapter.position };
        if (!this.entityGrid.isIndexed(this.playerAdapter) || chebyshev(back, at) !== 1) {
            return false;
        }
        this.entityGrid.swapEntities(this.playerAdapter, keeper);
        this.store.syncEntities(this.snapshotEntities());
        this.queueReplicatedMoveAnim(keeper, { direction: deltaToDir(back.x - at.x, back.y - at.y), to: back });
        return true;
    }

    /**
     * Probe/debug: lay a floor item near the leader and report the tile.
     * `placeTrap`'s item twin, and deliberately SILENT — it emits no
     * `ITEM_DROPPED`, so in a party it replicates nothing. That is what the
     * two-client harness needs to stand in for the seeded spawn: both
     * clients place the same item on the same tile, exactly as generation
     * would have, and the claim race that follows is the thing under test.
     */
    debugPlaceFloorItem(itemKey: string, dx = 0, dy = 0, count = 1): GridPosition | null {
        if (!getItemDef(itemKey)) return null;
        const pos = this.playerAdapter.position;
        const at = { x: pos.x + dx, y: pos.y + dy };
        if (dx !== 0 || dy !== 0) {
            if (!this.isWalkable(at)) return null;
        }
        this.dungeonState.setItemAt(at.x, at.y, itemKey, count);
        return at;
    }

    /**
     * Probe/debug: lay an ordinary staircase (the floor's way down, neither
     * hidden nor sealed) on the tile `dx`/`dy` from the leader, and report
     * the tile (`__pmdTestApi.placeStairs`, #5511 part 4).
     *
     * For the two-client stairs spec: a generated floor's exit is wherever
     * the seed put it, and walking a leader there measures the route, not
     * the prompt. One step onto this tile is the real step, through the real
     * tile handler and stairs prompt. Local only, like `debugPlaceFloorItem`:
     * stairs are not shared floor state, and a party's vote carries only the
     * floor number, so each client lays its own beside its own leader.
     *
     * Refused (null) on the leader's own tile, on a tile the leader cannot
     * enter, and on one somebody stands on: a step there would be a turn to
     * face them, never the stairs.
     */
    debugPlaceStairs(dx: number, dy: number): GridPosition | null {
        if (dx === 0 && dy === 0) return null;
        const pos = this.playerAdapter.position;
        const at = { x: pos.x + dx, y: pos.y + dy };
        if (!this.isWalkableFor(this.playerAdapter, at) || this.entityGrid.getAt(at)) return null;
        this.dungeonState.setStairsAt(at.x, at.y);
        return at;
    }

    /**
     * Probe/debug: take what is on a tile through the REAL tile handler —
     * same pickup, same `ITEM_PICKED_UP`, same multiplayer claim as walking
     * onto it. `dx`/`dy` are relative to the leader and default to its own
     * tile. Returns the item taken, or null if there was nothing to take.
     *
     * The tile is an argument (rather than always the leader's feet) for the
     * two-client item scenario: two players cannot stand on the same square,
     * so racing them for one item any other way means steering both of them
     * across the floor — which measures the pathfinder, not the claim.
     */
    debugTakeFloorItem(dx = 0, dy = 0): string | null {
        const pos = this.playerAdapter.position;
        const at = { x: pos.x + dx, y: pos.y + dy };
        // Items only. `checkTile` also resolves stairs and traps, and this
        // is addressed at a tile the leader is not standing on — springing
        // something across the room is not what any caller asked for.
        const item = this.dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
        if (!item || item.pickedUp) return null;
        // A staircase under the item rides along on `result.stairs`, and is
        // ignored: this takes the item and nothing else, so it never leaves
        // the floor (the handler itself no longer can).
        const result = this.tileHandler.checkTile(this.playerAdapter, at, this);
        return result.type === 'item' ? result.itemKey ?? null : null;
    }

    /**
     * Probe/debug: put a bag item on the floor through the REAL scatter path
     * (the one the Trip trap uses) — so it walks outward for a free tile,
     * emits `ITEM_DROPPED`, and replicates to the party like any other drop.
     */
    debugDropFloorItem(itemKey: string): boolean {
        if (this.store.looseCount(itemKey) < 1) return false;
        this.store.removeFromInventory(itemKey, 1);
        this.scatterItem(itemKey, this.playerAdapter.position, true);
        return true;
    }

    /** Probe/debug: throw NOW through the real handler (skips the prompt). */
    async debugThrowItem(itemKey: string, direction?: Direction8): Promise<boolean> {
        if (direction) this.playerAdapter.direction = direction;
        return this.itemHandler.throwItem(itemKey, this.playerAdapter, this);
    }

    /**
     * Probe/debug: go down HERE, through the real faint path — what
     * `mp-two-clients.mjs --revive` needs to put a body on the floor for its
     * teammate to find (doc 10 §5).
     *
     * Deliberately the real `handlePlayerDown`, not an `hp = 0` poke: the
     * Reviver-Seed intercept, taking the body off the grid and the spectator
     * branch are exactly what the co-op revive is built on top of, and a
     * probe that skipped them would be testing a state the game cannot
     * actually reach. Reports whether we are in fact down (a bag with a seed
     * in it stands straight back up, which is the honest answer).
     */
    async debugDownSelf(): Promise<boolean> {
        if (this.playerAdapter.stats.hp <= 0) return true;
        this.playerAdapter.stats.hp = 0;
        await this.handlePlayerDown();
        this.store.syncEntities(this.snapshotEntities());
        return this.playerAdapter.stats.hp <= 0;
    }

    /**
     * MP: a teammate threw us an item that does nothing on hit (an Apple, a
     * Gummi) — we CATCH it (doc 06 §3.6, owner 2026-09-25). It is already on
     * our floor at `at` (the replicated drop); this is the pickup, through
     * the same `ITEM_PICKED_UP` and so the same host claim as walking onto
     * it, which is what keeps it in exactly one bag. Nothing is eaten.
     *
     * A full bag, a KO, the daily limit on goods from other players or a
     * tile that no longer holds that item (somebody got there first) leaves
     * it where it is: on the floor, pickable by anyone, never lost. Returns
     * whether we caught it.
     */
    catchThrownItem(at: GridPosition, itemKey: string, count = 1): boolean {
        const item = this.dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
        if (
            !item ||
            item.pickedUp ||
            item.itemKey !== itemKey ||
            item.shopPrice !== undefined ||
            this.playerAdapter.stats.hp <= 0
        ) {
            return false;
        }
        const refusal = this.floorItemRefusal?.(at);
        if (refusal) {
            this.addMessage(refusal);
            return false;
        }
        const name = getItemDef(itemKey)?.name ?? itemKey;
        if (!this.store.addToInventory(itemKey, count)) {
            this.addMessage('dungeon.log.item.catch-bag-full', { item: name, ...this.bagFill() });
            return false;
        }
        this.dungeonState.pickUpItem(at.x, at.y);
        this.addMessage('dungeon.log.item.throw-caught', {
            name: who(this.playerAdapter),
            item: name,
        });
        EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: at.x, y: at.y, itemKey, count });
        return true;
    }

    /** MP: a teammate's thrown supportive item lands on OUR player (doc 06 §3.6). */
    async applyPeerThrownItem(itemKey: string): Promise<boolean> {
        const applied = await this.itemHandler.applyPeerThrownItem(
            itemKey,
            this.playerAdapter,
            this.withClaimedPositions(new Set()),
        );
        // HUD/status chips read the store snapshot — publish the cure
        if (applied) this.store.syncEntities(this.snapshotEntities());
        return applied;
    }

    /**
     * MP: replay a peer-inflicted enemy status/stage effect on our copy.
     *
     * `quiet` is a host-resolved strike's (doc 55 §4.5): its lines are in the
     * event's own log, which every screen prints with the hit, so applying
     * the effect here prints nothing — the host's screen printed each once.
     *
     * `showInMs` is when that hit lands on this screen (`landStrikeHit`: the
     * attacker's hit frame, the flight and an area move's stagger). The
     * effect applies now; its status beam and icons, its stat arrows and
     * the badge row's stages wait until then, held like an area hit's
     * (`AreaHitPlayback`, doc 55 §4.5).
     */
    applyReplicatedEnemyEffect(
        enemyId: string,
        status: string[],
        boosts: Record<string, number>,
        opts: { quiet?: boolean; showInMs?: number } = {},
    ): void {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return;
        const showInMs = opts.showInMs ?? 0;
        if (showInMs > 0) {
            // One hit of its own, after whatever is still waiting.
            this.areaHits.beginStrike(false);
            this.areaHits.beginHit(0, this.everyoneOnFloor(), showInMs);
        }
        try {
            for (const statusName of status) {
                if (!opts.quiet) {
                    this.applyStatusToEntity(enemy, statusName as StatusType);
                } else if (this.statusEngine.apply(enemy, statusName as StatusType)) {
                    const at = { ...enemy.position };
                    if (!this.areaHits.hold(() => emitStatusBeam(statusBeamKey(statusName as StatusType), at))) {
                        emitStatusBeam(statusBeamKey(statusName as StatusType), at);
                    }
                }
            }
            if (Object.keys(boosts).length > 0) {
                const messages: LogLine[] = [];
                CombatResolver.applyStatStageDeltas(enemy, boosts, messages, this);
                if (!opts.quiet) for (const msg of messages) this.addMessage(msg);
            }
        } catch (error) {
            if (showInMs > 0) this.areaHits.abortStrike();
            throw error;
        }
        if (showInMs > 0) void this.areaHits.endStrike([]);
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * MP: the floor host's copy of this enemy lost these statuses
     * (`onEnemyStatusesEnded`) — ours drops them too, with the line the
     * host's screen printed when each ran out. One we no longer hold (a
     * strike's `cured` already took it off) is skipped and says nothing.
     */
    endReplicatedEnemyStatuses(enemyId: string, statuses: string[]): void {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return;
        let ended = false;
        for (const statusName of statuses) {
            if (this.statusEngine.cure(enemy, statusName as StatusType, (key, params) => this.addMessage(key, params))) {
                ended = true;
            }
        }
        if (ended) this.store.syncEntities(this.snapshotEntities());
    }

    /** `StatusEngine.onRemoved`: the floor host remembers what came off an enemy. */
    private noteEnemyStatusEnded(entity: DungeonEntity, type: StatusType): void {
        if (!this.onEnemyStatusesEnded || this.isPuppet() || !this.enemies.includes(entity)) return;
        let ended = this.endedEnemyStatuses.get(entity.id);
        if (!ended) this.endedEnemyStatuses.set(entity.id, (ended = new Set()));
        ended.add(type);
    }

    /**
     * Round end on the floor host: tell every other copy what came off each
     * living enemy. Only what the enemy STILL lacks — a sleep that woke on a
     * hit and was put back by the next one is held, and saying it ended
     * would wake the other copies out of a sleep the host's is in.
     */
    private reportEndedEnemyStatuses(): void {
        if (this.endedEnemyStatuses.size === 0) return;
        const ended = [...this.endedEnemyStatuses];
        this.endedEnemyStatuses.clear();
        if (this.isPuppet()) return;
        for (const [enemyId, types] of ended) {
            const enemy = this.enemies.find(e => e.id === enemyId);
            if (!enemy || enemy.stats.hp <= 0) continue;
            const gone = [...types].filter(type => !hasStatus(enemy, type));
            if (gone.length > 0) this.onEnemyStatusesEnded?.(enemyId, gone);
        }
    }

    /**
     * MP: the rest of a host-resolved hit on our copy of an enemy (doc 55
     * ticket 8): the statuses it took off (`cured`, a thrown Lum Berry) and
     * the level it left the body at (`levelAfter`, a thrown Doom Seed) —
     * the executor's own writes, so our copy ends where the host's did.
     * Silent: the event's log carries the lines. Applied now, so the ordered
     * events behind it (a defeat's award reads the level) find it; the status
     * row is NOT redrawn here — the caller redraws it when the hit lands.
     * Call before `setReplicatedEnemyHp`: a level up moves the max HP the
     * clamp reads. Returns whether a status came off.
     */
    applyReplicatedEnemyChange(
        enemyId: string,
        change: Pick<ReplicatedHit, 'cured' | 'levelAfter'>,
    ): boolean {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return false;
        let cured = false;
        for (const statusName of change.cured ?? []) {
            if (this.statusEngine.cure(enemy, statusName as StatusType, undefined, { redraw: false })) cured = true;
        }
        const level = change.levelAfter;
        if (level !== undefined && level !== enemy.stats.level) {
            // A capped body's level only moves when the seed ends its cap.
            if (isLevelCapped(enemy.stats)) delete enemy.stats.levelCap;
            if (level > enemy.stats.level) applyLevelUps(enemy.stats, enemy.speciesName, level);
            else enemy.stats.level = level;
            enemy.stats.xp = xpForLevel(level);
        }
        this.store.syncEntities(this.snapshotEntities());
        return cured;
    }

    /** MP: replayed/mirrored moves still flip the floor weather locally. */
    applyWeatherMove(moveName: string): void {
        this.checkWeatherMove(moveName);
    }

    /**
     * MP: clamp a local enemy copy to the host's authoritative HP. The HP is
     * applied now; its damage number waits `visualDelayMs` — the teammate's
     * strike that caused it still has to land on this screen (doc 51 §2).
     */
    setReplicatedEnemyHp(enemyId: string, hp: number, visualDelayMs = 0, label?: number): void {
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return;
        const clamped = Math.max(0, Math.min(enemy.stats.maxHp, hp));
        // Floating damage number for a hit this client didn't resolve
        // (host's or another peer's attack, DoT ticks): the authoritative
        // clamp IS the damage report. The attacker's own client already
        // subtracted optimistically, so its delta is 0 — no double number.
        // A host-resolved strike passes its hit's own damage as `label`
        // instead (doc 55 §5.5): the number every screen shows is the hit,
        // never what was left of the target.
        const delta = label ?? enemy.stats.hp - clamped;
        enemy.stats.hp = clamped;
        if (clamped > 0 && clamped < enemy.stats.maxHp) this.rouseEnemy(enemy);
        if (delta > 0) {
            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: enemyId,
                damage: delta,
                remainingHp: clamped,
                visualDelayMs,
                replicated: true,
            });
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * MP spectator revive (doc 10 §5): a teammate's Reviver Seed (or the
     * team advancing a floor) stands the downed player back up. Re-adds
     * them to the grid — the enemy-attack faint path removed them.
     *
     * `refillBelly` is the seed's half: a Reviver Seed revive fills the
     * Belly to max, as Explorers of Sky's does (`ApplyDamage` sets
     * `belly = max_belly` on every revive, pret/pmd-sky
     * `src/overlay_29_02308FBC.c`), so a teammate who starved is not
     * starved again on their next turn. Only the teammate-seed revive
     * (`DungeonScene.handleCoopRevive`) passes it; waking up on a new
     * floor spends no seed and refills nothing.
     */
    reviveDownedPlayer(hp: number, opts: { refillBelly?: boolean } = {}): void {
        const adapter = this.playerAdapter;
        adapter.stats.hp = Math.max(1, Math.min(adapter.stats.maxHp, Math.floor(hp)));
        this.leaderDownSettled = false;
        this.statusEngine.clearAll(adapter);
        if (opts.refillBelly) this.refillBellyOnRevive();
        // Any revive brings moves back too — a revived body with dry PP
        // could only Struggle (2026-07-21). Teammate-seed / floor-advance
        // revives use the plain-seed half restore.
        this.ppTracker.restorePPFraction(adapter.id, 0.5);
        const occupant = this.entityGrid.getAt(adapter.position);
        if (occupant !== adapter) {
            // Stand up on the NEAREST free, walkable tile (the tile we fell
            // on counts). Somebody may have walked onto it while we lay
            // there, which is the whole point of a dead player not reserving
            // one; and the tile may not be floor at all on this build of the
            // floor (owner, 2026-12-02: a rescued pair both stood inside a
            // wall). `findNearestFreeTile` checks both.
            const pos = this.findNearestFreeTile(adapter, adapter.position);
            if (pos) {
                if (pos.x !== adapter.position.x || pos.y !== adapter.position.y) adapter.warpTo(pos);
                this.entityGrid.add(adapter);
            } else if (!occupant) {
                // Nothing standable nearby: back on our own tile, as before.
                this.entityGrid.add(adapter);
            }
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Closest standable, unoccupied tile to `from` (the tile itself counts),
     * and for a team member one it can walk to the stairs from (`footingFor`)
     * while there is one in reach.
     *
     * Deliberately a deterministic ring walk and NOT `findRandomWalkableTile`:
     * a revive happens on ONE client while the rest of the party plays on, and
     * every `randInt` it drew would advance that client's seeded gameplay
     * stream past everyone else's (rng.ts — one draw per call, determinism).
     * Expanding chebyshev rings in a fixed scan order, so two clients asked
     * the same question of the same board also get the same answer.
     */
    private findNearestFreeTile(
        entity: DungeonEntity,
        from: GridPosition,
        maxRadius = 8,
    ): GridPosition | null {
        const free = (x: number, y: number) =>
            this.isWalkableFor(entity, { x, y }) &&
            // Warping INTO a wall strands non-ghosts watching a ghost
            // arrive; keep revives on open tiles for everyone.
            this.isWalkable({ x, y }) &&
            !this.getEntityAt({ x, y });
        const holds = this.footingFor(entity);
        return (
            (holds && nearestStandableTile(from, (x, y) => free(x, y) && holds({ x, y }), maxRadius)) ??
            nearestStandableTile(from, free, maxRadius)
        );
    }

    /** A new spar game restores the local fighter; peers restore their own copies. */
    resetSparCombatant(): void {
        const adapter = this.playerAdapter;
        const stats = adapter.stats;
        stats.statStages = { ...DEFAULT_PMD_STAT_STAGES };
        resetTravelSpeed(stats, permanentTravelSpeed(stats));
        stats.charging = undefined;
        stats.lastDamageTaken = undefined;
        stats.hitsTaken = undefined;
        stats.movesUsed = undefined;
        stats.practiceSwinger = undefined;
        stats.berryBoosted = undefined;
        stats.waryRetreat = undefined;
        stats.sealedMoves = undefined;
        stats.grudge = undefined;
        stats.protectGuard = undefined;
        stats.statusRecovery = undefined;
        stats.lastMoveUsed = undefined;
        stats.lastMoveFailed = undefined;
        this.fatalDamage = null;
        this.mercyEndureUsed = false;
        this.speedTurn = null;
        this.playerSpeedSlot = null;
        this.partnerStepsOwed = false;
        this.extraStepTaken = false;
        this.attackedInSpeedSlot = false;
        this.quickEarned.clear();
        this.quickSpent.clear();
        this.dancedThisTurn.clear();
        this.actedThisTurn.clear();
        this.statsRoseOnTurn.clear();
        this.holdLeaderSlot = false;
        this.playerAttackedThisTurn = false;
        this.regenCounters.delete(adapter.id);
        this.speedBoostCounters.delete(adapter.id);
        this.ppTracker.restoreAllPP(adapter.id);
        // Also reinsert a KO'd fighter into the grid and refresh the HUD.
        this.reviveDownedPlayer(stats.maxHp);
    }

    /**
     * Which reviver seed the bag would spend next: the plain seed goes
     * first (half PP), the Max Reviver Seed (full PP) only when no plain
     * one is left — spending the premium seed first was a waste.
     */
    private nextReviverSeed(): { itemKey: string; name: string; full: boolean } | null {
        const has = (key: string) =>
            this.store.inventory().some(i => i.itemKey === key && i.count > 0);
        if (has('reviver_seed')) {
            return { itemKey: 'reviver_seed', name: 'Reviver Seed', full: false };
        }
        if (has('max_reviver_seed')) {
            return { itemKey: 'max_reviver_seed', name: 'Max Reviver Seed', full: true };
        }
        return null;
    }

    /** Full HP + status clear + the seed's PP restore (half or all). */
    private applyRevive(target: DungeonEntity, fullPp: boolean): void {
        target.stats.hp = target.stats.maxHp;
        if (target.isPlayer) {
            this.fatalDamage = null;
            this.leaderDownSettled = false;
        }
        this.statusEngine.clearAll(target);
        if (fullPp) {
            this.ppTracker.restoreAllPP(target.id);
        } else {
            this.ppTracker.restorePPFraction(target.id, 0.5);
        }
    }

    /**
     * A Reviver Seed revive of the leader fills the team's Belly to max
     * (Explorers of Sky: `ApplyDamage` sets `belly = max_belly` on the
     * revive, pret/pmd-sky `src/overlay_29_02308FBC.c`). Without it a
     * leader who starved stood up at full HP on an empty Belly and starved
     * again on the next personal tick. The Belly is the team's (the store's),
     * so an ally's revive does not call this: allies have none of their own.
     */
    private refillBellyOnRevive(): void {
        this.store.restoreBelly(this.store.maxBelly());
    }

    /** Reviver Seed intercept (doc 06 §3.4): consumed before any faint.
     *  LEADER-ONLY since 2026-07-18 — ally faints route through the async
     *  defeat pipeline, which ASKS before spending a seed on an ally. */
    tryReviverIntercept(target: DungeonEntity): boolean {
        if (!target.isPlayer) return false;
        const seed = this.nextReviverSeed();
        if (!seed) return false;
        this.store.removeFromInventory(seed.itemKey, 1, { used: true });
        this.applyRevive(target, seed.full);
        this.refillBellyOnRevive();
        this.addMessage(REVIVED, { item: seed.name, name: who(target) });
        this.store.syncEntities(this.snapshotEntities());
        return true;
    }

    /** Mercy rule (doc 01): once per floor — engines are per-floor, so a
     *  plain flag resets on every floor rebuild. */
    private mercyEndureUsed = false;
    tryMercyEndure(): boolean {
        if (this.mercyEndureUsed) return false;
        this.mercyEndureUsed = true;
        return true;
    }

    /**
     * Confusion roll (doc 07 §1): 50% chance the committed action flails in a
     * random direction. Shared by the AI path (`redirectIfConfused`) and the
     * leader's own input path, which asks BEFORE its sprite commits. The roll
     * itself is `confusion-roll.ts`, which the party host resolves with too.
     */
    private rollConfusedDirection(
        entity: DungeonEntity,
        kind: 'move' | 'attack',
    ): Direction8 | 'hold' | null {
        return rollConfusedDirection(entity, kind, {
            confusionRoll: e => this.statusEngine.confusionRoll(e),
            getEntityAt: pos => this.getEntityAt(pos),
            addMessage: (key, params) => this.addMessage(key, params),
        });
    }

    /**
     * Confusion on a THROW (`TurnEngineContext.confusedThrowDirection`): EoS
     * sends a confused Pokémon's thrown item off in a random direction. The
     * same roll a step takes (`confusionRedirectChance`, then one `pick`),
     * so a throw draws exactly what a confused step would.
     */
    confusedThrowDirection(entity: DungeonEntity): Direction8 | null {
        const dir = this.rollConfusedDirection(entity, 'move');
        return dir === 'hold' ? null : dir;
    }

    /**
     * The leader's confusion hook (wired into DungeonPlayer via the adapter).
     * The leader's step and swing animate straight off the keypress, so the
     * roll has to happen there rather than here — otherwise the sprite walks
     * one way while the grid moves another.
     */
    private readonly playerConfusionRedirect: ConfusionRedirect = (kind, intended) => {
        const dir = this.rollConfusedDirection(this.playerAdapter, kind);
        if (dir === null || dir === 'hold') return dir;
        // A redirect into a wall (or a blocked diagonal) is a canon wasted
        // turn, not a free re-roll — the caller spends the turn holding.
        if (kind === 'move') {
            const off = DIRECTION_OFFSETS[dir];
            const target = {
                x: this.playerAdapter.position.x + off.x,
                y: this.playerAdapter.position.y + off.y,
            };
            if (!this.canMoveTo(this.playerAdapter, target)) return 'hold';
        }
        return dir === intended ? null : dir;
    };

    /**
     * Confusion redirect for AI-driven entities (allies, enemies, escorts).
     * The leader is exempt here: `playerConfusionRedirect` already rolled for
     * it at input time, and rolling twice would double-punish confusion.
     *
     * `board` is what the body decided on. Foes decide in turn and step
     * together, so theirs also refuses a tile another foe has claimed this
     * round: a stumble onto one was refused by the grid but walked on screen,
     * and moves passed through the foe drawn there (player report 2026-12-29).
     */
    private redirectIfConfused(
        entity: DungeonEntity,
        action: EntityAction,
        board: Pick<TurnEngineContext, 'canMoveTo'> = this,
    ): EntityAction {
        if (action.type !== 'attack' && action.type !== 'move') return action;
        if (entity.isPlayer) return action;
        // A foe in the middle of a charge releases it this turn instead of
        // what it decided, along the aim it holds: nothing to send astray.
        if (heldAim(entity)) return action;

        const dir = this.rollConfusedDirection(entity, action.type);
        if (dir === null) return action;
        if (dir === 'hold') return { type: 'wait' };

        if (action.type === 'attack') {
            entity.direction = dir;
            return { ...action, direction: dir, confused: true };
        }

        const offset = DIRECTION_OFFSETS[dir];
        const targetPosition = {
            x: entity.position.x + offset.x,
            y: entity.position.y + offset.y,
        };
        if (board.canMoveTo(entity, targetPosition)) {
            return { type: 'move', direction: dir, targetPosition, confused: true };
        }
        return { type: 'wait' };
    }

    isRunning(): boolean {
        return this.playerAdapter.isRunMode;
    }

    /**
     * How long a grid step should take this round (grid-walk.ts).
     *
     * NOT the length of a follower's walk tween. That is the whole of
     * grid-walk.ts's header: a follower covers its OWN distance at the shared
     * pace, and sizing its tween from the leader's remaining step instead
     * (2026-09-20, reverted the same day) gave a speed that changed every
     * round — shake, blur, and rounds that stopped converting presses on a
     * slow box. Anything that starts reading this for a WALK is reintroducing
     * that; `grid-walk.spec.ts` feeds an absurd 337 here so it fails loudly.
     *
     * What is left is the round-length question for callers that have no
     * distance of their own. When the leader is not stepping — he swung, used
     * an item, or an MP world tick is driving the round — there is nothing to
     * match, and a step is one orthogonal tile at the shared pace.
     */
    /**
     * The leader's step in flight, for `followerWalkPlan` (grid-walk.ts); null
     * when he is not stepping.
     *
     * Null on a co-op floor, with one exception. There partners and enemies
     * move on the shared world round, and every other walk is a replay of a
     * step the floor host ordered (`queueReplicatedMoveAnim`), arriving
     * whenever the network delivers it. Entering one of those partway
     * through a step the local leader happens to be taking would jump a body
     * that was never part of that step. The exception is the world round
     * the leader's step completed while it was still in flight
     * (`carriedLeaderStep`): that round's movers walk WITH the step, as on a
     * solo floor, and the step is theirs to match.
     */
    /** The tile the leader walked off this round (`leaderVacatedTile`). */
    private leaderVacated: GridPosition | null = null;

    /**
     * Where the leader stood before this round's step, for the partner that
     * trails him (`EnemyAI.trailLeader`). Null when he did not walk, and on
     * a co-op floor, where partners move on the shared world round: the tile
     * a player left some rounds ago is not a place to send one.
     * The world round a carried step completed is the exception, as for
     * `leaderStep`: that step is this round's.
     */
    leaderVacatedTile(): GridPosition | null {
        if (this.mpRoundMode?.() && !this.carriedLeaderStep) return null;
        return this.leaderVacated;
    }

    /** A step of the leader's the partners have not had their turn on yet (`leaderWalked`). */
    private leaderWalkedSinceAllies = false;

    /**
     * Did the leader walk, as far as the partner now deciding is concerned?
     * On a co-op floor his step and the shared round the partners move on
     * are two passes of the loop, so the flag carries it from one to the
     * other; on a solo floor the tile he left also covers a fast partner's
     * extra turns, which come before his next step.
     */
    leaderWalked(): boolean {
        return this.leaderWalkedSinceAllies || this.leaderVacatedTile() !== null;
    }

    /** The leader's walked route on this floor (`leaderRoute`), oldest first. */
    private readonly leaderRouteTiles: GridPosition[] = [];

    /**
     * The tiles the leader walked off on this floor, oldest first, for the
     * partner that lost him (`EnemyAI.leashStep`). Unlike
     * `leaderVacatedTile` it is kept on a co-op floor too: it is a route to
     * walk, not a tile this round's step frees, and where he stood some
     * rounds ago still leads to him. An engine is built per floor, so a new
     * floor starts with none.
     */
    leaderRoute(): readonly GridPosition[] {
        return this.leaderRouteTiles;
    }

    /** Each shared escort's pick of the teammate it follows (`followTargetFor`). */
    private readonly escortFollowTargets = new EscortFollowTargets(EnemyAI);

    /**
     * The teammate a shared mission escort follows (`followTargetFor`): on
     * the co-op floor host only, in round mode, while a teammate's mirror
     * stands on the floor. A puppet never decides an escort's step (it
     * replays `escortMoved`), and a solo floor, a spar or a partner gets
     * undefined, which is the leader as before.
     */
    followTargetFor(entity: DungeonEntity): DungeonEntity | undefined {
        if (!entity.isAlly || !entity.id.startsWith('escort-')) return undefined;
        if (this.mpRoundMode?.() !== true || this.isPuppet()) return undefined;
        const mates = this.entityGrid
            .getAllAllies()
            .filter(ally => ally.isRemotePeer && this.entityGrid.isIndexed(ally));
        if (mates.length === 0) return undefined;
        return this.escortFollowTargets.targetFor(entity, this, this.playerAdapter, mates);
    }

    leaderStep(): LeaderStep | null {
        if (this.mpRoundMode?.() && !this.carriedLeaderStep) return null;
        return this.playerAdapter.currentStep?.() ?? null;
    }

    /** The leader's landing frame drawn past his tile, for the partner landing with him. Null on a co-op floor, as `leaderStep` is. */
    leaderOvershoot(): { carryMs: number; tile: GridPosition } | null {
        if (this.mpRoundMode?.()) return null;
        return this.playerAdapter.landingOvershoot?.() ?? null;
    }

    stepDurationMs(): number {
        const running = this.isRunning();
        const remaining = this.playerAdapter.remainingStepDurationMs?.() ?? 0;
        if (remaining <= 0) return defaultStepDurationMs(running);
        return clampStepDurationMs(remaining, running);
    }

    getEntitiesById(id: string): DungeonEntity | undefined {
        if (id === this.playerAdapter.id) return this.playerAdapter;
        return (
            this.enemies.find(e => e.id === id) ??
            // Allies too — else a KO'd partner is never found by
            // handleDefeatedEntities and haunts the floor as a ghost
            this.entityGrid.getAllAllies().find(a => a.id === id) ??
            // ...and the grid for everything that is on the board without
            // being on either roster: decoys. Without this a felled decoy is
            // never resolved by handleDefeatedEntities and stands at 0 HP
            // forever, soaking every swing aimed at it — a permanent wall
            // rather than the one-fight bait it is meant to be.
            this.entityGrid.getById(id)
        );
    }

    /** Rooms already fully revealed this floor (avoid per-step rescans). */
    private revealedRooms = new Set<number>();

    /**
     * What the leader can see from `pos` on a dark floor (doc 30 §1.3), or
     * null on a floor with no darkness to apply. Built here rather than
     * passed in: the engine already holds the two things the state needs —
     * the store's floor flags and the tile data's room indices.
     */
    visibleArea(pos?: GridPosition): VisibleArea | null {
        // Optional calls, like `isMpPuppet?.()` beside them: the engine is
        // built over a duck-typed store in a dozen specs, and a floor flag
        // that did not exist yesterday must read as "no darkness" there
        // rather than throw into the walk loop.
        const darkness = this.store.floorDarkness?.() ?? 'none';
        // Blinker (doc 30 §1.1, G4d): the leader's own blindness overrides
        // the FLOOR's darkness in both directions — it darkens a lit floor,
        // and it survives a Luminous Orb, because the lamp is on and the eyes
        // are shut. It is deliberately the leader's status and nobody else's:
        // `visibleTiles` takes a single viewer position because the party
        // sees what the leader sees, so a blinded ally has nothing to hide.
        const blinded = isBlinded(this.playerAdapter);
        // Dropeye (the Dropeye Seed, doc 06 §3.12) is the same kind of rule,
        // milder: the hallway box everywhere, the lit room gone, a lit or
        // undarkened floor darkened. It too is the leader's alone.
        const dropeye = hasDropeye(this.playerAdapter);
        if (!blinded && !dropeye && (darkness === 'none' || this.store.floorLit?.())) return null;
        const terrain = this.store.terrainData();
        if (!terrain) return null;
        return visibleTiles(
            {
                darkness,
                blinded,
                dropeye,
                lit: this.store.floorLit?.(),
                width: terrain.length,
                height: terrain[0]?.length ?? 0,
                roomIndexAt: (x, y) => this.dataManager.getTileAt(x, y)?.roomIndex ?? 0xff,
            },
            pos ?? this.playerAdapter.position,
        );
    }

    private markTilesAroundPlayer(pos?: GridPosition): void {
        pos = pos ?? this.playerAdapter.position;

        // A dark floor remembers exactly what it SHOWED you: the minimap is
        // fed the same set the mask erases, so "the map knows a room you
        // walked past in the dark" cannot happen (doc 30 §1.3).
        const area = this.visibleArea(pos);
        if (area && !area.unlimited) {
            this.store.markExplored(
                [...area.tiles].map(key => {
                    const [x, y] = key.split(',').map(Number);
                    return { x, y };
                }),
            );
            this.revealAdjacentHiddenStairs(pos);
            this.syncMinimapPois();
            return;
        }

        const explored: { x: number; y: number }[] = [];
        for (let dx = -5; dx <= 5; dx++) {
            for (let dy = -5; dy <= 5; dy++) {
                explored.push({ x: pos.x + dx, y: pos.y + dy });
            }
        }

        // Entering a ROOM reveals the whole room at once (PMD rule), plus
        // its one-tile wall ring so the minimap can outline it.
        const room = this.dataManager.getTileAt(pos.x, pos.y)?.roomIndex ?? 0xff;
        if (room < 0xf0 && !this.revealedRooms.has(room)) {
            this.revealedRooms.add(room);
            const terrain = this.store.terrainData();
            if (terrain) {
                for (let x = 0; x < terrain.length; x++) {
                    for (let y = 0; y < terrain[x].length; y++) {
                        if ((this.dataManager.getTileAt(x, y)?.roomIndex ?? 0xff) !== room) {
                            continue;
                        }
                        for (let dx = -1; dx <= 1; dx++) {
                            for (let dy = -1; dy <= 1; dy++) {
                                explored.push({ x: x + dx, y: y + dy });
                            }
                        }
                    }
                }
            }
        }
        this.store.markExplored(explored);
        this.revealAdjacentHiddenStairs(pos);
        this.syncMinimapPois();
    }

    /**
     * Re-read the minimap's markers from the floor state now. The leader's
     * step does this on its own; an item change that is not a step (a
     * teammate's drop or claim, a joiner's ledger, a pickup from the ground
     * menu) calls this, or the map would show the old floor until the next
     * step.
     */
    refreshMinimap(): void {
        this.syncMinimapPois();
    }

    /** Show the bodies on the board now: one that came between turns is on the HUD without waiting for the next. */
    refreshEntities(): void {
        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * Stairs + live floor items + seen traps + buried items + unfound traps
     * for the minimap (cheap; runs per step). A hidden staircase joins the map the moment it has been
     * SEEN and stays there — the PMD promise that the minimap never forgets.
     *
     * Traps join it the moment the floor gives one up, by any of the routes
     * that set `revealed`: a foot on the plate, Trap Seer or Trap Avoider
     * sensing it, or a floater drifting over one. Nothing SYNCS these — the
     * reveal already replicates through the floor state (doc 10 §2.1), and
     * the markers are derived from it here on every peer independently.
     *
     * `kind: 'tile'` rows are filtered out: a Wonder Tile is born revealed,
     * so it would put a permanent marker on the map from floor build, and
     * this marker means "a hazard was found here". A boon sharing the hazard
     * symbol would be worse than no marker at all.
     */
    private syncMinimapPois(): void {
        const hazards = this.dungeonState.getTrapLocations().filter(t => trapDef(t.trapType)?.kind !== 'tile');
        this.store.setMinimapPois(
            this.dungeonState
                .getStairLocations()
                .filter(s => !s.hidden || s.seen)
                .map(s => ({ x: s.x, y: s.y, hidden: s.hidden })),
            this.minimapItems(),
            hazards.filter(t => t.revealed).map(t => ({ x: t.x, y: t.y, trapType: t.trapType })),
            // Every buried item, unfiltered: whether the map may SHOW one is
            // the minimap's `shows('buried', …)`, which only X-Ray Specs
            // open. One dug out or taken leaves this list on the next sync.
            this.dungeonState.getBuriedItemLocations().map(b => ({ x: b.x, y: b.y })),
            // Every hazard nobody has found, the same way: only the Goggle
            // Specs' `traps` reveal draws one (doc 06 §3.14).
            hazards.filter(t => !t.revealed).map(t => ({ x: t.x, y: t.y })),
        );
    }

    /**
     * Every item lying on the floor, for the minimap, unfiltered like the
     * rest: whether the map may SHOW one is its `shows('items', …)`. The
     * ones that would give a surprise away are marked, and Frisk leaves
     * those out (owner 2026-12-29): an item in a Monster House nobody has
     * set off, in a room no walker reaches the stairs from (the flood a
     * warp lands by, read off the live floor, so a wall broken open lets it
     * out), or in a detour room (a sealed chamber).
     */
    private minimapItems(): MinimapItem[] {
        const items = this.dungeonState.getItemLocations();
        if (items.length === 0) return [];
        const detour = this.dungeonState.isDetourRoom();
        const open = this.warpLandingRegion(FLOOR_WIDTH);
        return items.map(({ x, y }) =>
            detour || this.isArmedMonsterHouseAt({ x, y }) || (open && !open.has(x, y)) ? { x, y, surprise: true } : { x, y },
        );
    }

    /**
     * A hidden staircase is invisible until the leader is standing next to
     * it (doc 30 §1.3) — chebyshev 1, the same "you'd have to be on top of
     * it" range PMD uses. Stair Sensor (anyone on the team) short-circuits
     * this at floor entry.
     */
    private revealAdjacentHiddenStairs(pos: GridPosition): void {
        for (const stair of this.dungeonState.getStairLocations()) {
            if (!stair.hidden || stair.seen) continue;
            if (chebyshev(stair, pos) > 1) continue;
            if (this.dungeonState.revealHiddenStairs(stair.x, stair.y)) {
                this.addMessage('dungeon.log.stairs.hidden-revealed');
                EventBus.emit(AppEvents.HIDDEN_STAIRS_REVEALED, { x: stair.x, y: stair.y });
            }
        }
    }

    /**
     * Ask the player whether to take the hidden staircase. Returns true when
     * they accepted and the floor is being left — the caller stops the turn
     * loop exactly as it does for the real stairs. Declining costs nothing
     * and leaves them standing on a now-visible staircase.
     */
    /** Stair Sensor / Map Surveyor: the hidden staircase is on the map too. */
    private revealAllHiddenStairs(): void {
        for (const stair of this.dungeonState.getStairLocations()) {
            if (this.dungeonState.revealHiddenStairs(stair.x, stair.y)) {
                this.addMessage('dungeon.log.stairs.hidden-sensed');
                EventBus.emit(AppEvents.HIDDEN_STAIRS_REVEALED, { x: stair.x, y: stair.y });
            }
        }
    }

    /** A walk-up Talk is open (`talkTo`): a second press waits for it. */
    private talking = false;

    /**
     * Talk to the client or the Secret Bazaar keeper on `at`, from the
     * leader's tile beside it (the walk-up prompt, owner 2026-12-02). The
     * same conversation a step up to them starts, asked again, and no turn
     * spent: talking is not an action. Only at the leader's own prompt, so
     * it never lands in the middle of a round. False when nothing was said.
     */
    async talkTo(at: GridPosition): Promise<boolean> {
        if (this.talking || this.askingStairs || this.halted || this.store.phase() !== 'player' || !this.playerAdapter.promptOpen) {
            return false;
        }
        const result = this.tileHandler.talkTo(this.playerAdapter.position, at, this);
        if (!result) return false;
        this.talking = true;
        try {
            if (result.delivery) await this.offerDelivery(result.delivery);
            if (result.stallKind) await this.visitBazaarStall(result.stallKind);
        } finally {
            this.talking = false;
        }
        return true;
    }

    /** A re-asked stairs question is open (`offerStairs`): a second press waits for it. */
    private askingStairs = false;

    /**
     * What the staircase the leader stands on would ask now, or null: off
     * the stairs, on a sealed one with no Key. The walk-up prompt and the
     * ground menu's Stairs row read it, so neither offers a question
     * `offerStairs` would refuse.
     */
    stairsOfferHere(): StairsOffer['kind'] | null {
        return this.stairsOffer()?.kind ?? null;
    }

    /**
     * The staircase `offerStairs` would ask about, and whether it is BESIDE
     * the leader rather than under them: the one under the leader first,
     * else the floor's exit on a neighboring tile while a teammate's body
     * stands on it (ticket stairs-prompt-party). A teammate who answered
     * Cancel stays on the stairs as a live combatant, the floor host refuses
     * a step onto a teammate's tile and a swap needs both players, so an
     * idle teammate there would otherwise leave the party no way off the
     * floor. From beside, the question and its answer are the same ones;
     * only the leader stays on their own tile. The detours are never offered
     * from beside: neither is the only way on. Nothing is offered while the
     * stairs are shut (`stairsGuard`).
     */
    stairsOffer(): (StairsOffer & { readonly beside: boolean }) | null {
        if (this.stairsGuard?.()) return null;
        const here = this.playerAdapter.position;
        const under = this.tileHandler.standingStairsOffer(here);
        if (under) return { ...under, beside: false };
        for (const offset of ALL_OFFSETS) {
            const at = { x: here.x + offset.x, y: here.y + offset.y };
            if (this.tileHandler.standingStairsOffer(at)?.kind !== 'plain') continue;
            if (this.entityGrid.getAt(at)?.isRemotePeer) return { kind: 'plain', at, beside: true };
        }
        return null;
    }

    /**
     * Ask the staircase's question again from where the leader stands
     * (#5511 part 2, EoS: the stairs menu opens from the stairs). After a
     * Cancel the only way to be asked was to step off and back on, two
     * turns, and in a fight a real cost. The SAME question the step asks
     * (`resolveStairsStep`): "leave anyway?" while a job is open, else
     * Proceed / Cancel, and the hidden and sealed staircases their own
     * offers. Asking is not an action, so no turn is spent either way.
     *
     * Only at the leader's own prompt, never mid-round, never while a talk
     * or another stairs question is open. True when the floor is being
     * left. In a party it also asks about the floor's exit from a tile
     * beside it while a teammate stands on it (`stairsOffer`): Proceed
     * leaves by that staircase, and the stairs wait begins where the leader
     * stands.
     *
     * A Proceed lands while the loop is parked in `waitForAction`, which
     * would otherwise go on waiting for an action on a floor already left.
     * The prompt is closed the way `suspendRounds` closes one: a synthetic
     * wait. On a party floor the stairs wait has begun (`mpFloorDone`), and
     * in round mode a synthetic wait with no world round queued is not a
     * round, so the loop goes round to the stairs-wait idle exactly as the
     * step's `continue` does. Anywhere else the loop is stopped first, so
     * the woken prompt breaks it as the step's `break` does, and the
     * advance tears the engine down.
     */
    async offerStairs(): Promise<boolean> {
        if (this.askingStairs || this.talking || this.halted || !this.running) return false;
        if (this.store.phase() !== 'player' || !this.playerAdapter.promptOpen) return false;
        const offer = this.stairsOffer();
        if (!offer) return false;
        this.askingStairs = true;
        let left: boolean;
        try {
            left = await this.resolveStairsStep(offer);
        } finally {
            this.askingStairs = false;
        }
        if (!left) return false;
        this.store.syncEntities(this.snapshotEntities());
        if (!(this.mpRoundMode?.() && this.mpFloorDone?.())) this.running = false;
        this.playerAdapter.tickIdleWait?.();
        return true;
    }

    /**
     * "Give <item> to <client>?" (doc 05 deliver jobs). The tile handler
     * found the client and proved the item is loose in the bag; the answer
     * and the one-copy spend are `resolveDelivery`'s, so the handler that
     * owns the client's tile is the one that clears it.
     */
    private async offerDelivery(offer: DeliveryOffer): Promise<void> {
        let give = true;
        if (this.onDeliveryOffer) {
            give = await this.onDeliveryOffer(offer);
            this.onPlayerInput?.({ kind: 'choice', prompt: 'delivery', answer: give });
        }
        this.tileHandler.resolveDelivery(offer, give, this);
    }

    /**
     * The leader's step reached a staircase (#5511): ask whatever that
     * staircase asks, and take it on a yes. True when the floor is being
     * left (FLOOR_ADVANCED or a detour's event is already out), which ends
     * the step's turn loop; false when the leader stays on the tile, the
     * step spent.
     *
     * The plain staircase reads the open-job question LIVE, here, rather
     * than off the tile handler's result: the item that was on the stairs
     * may be the quest item itself, and a full-bag swap picks it up only
     * after the handler has returned.
     *
     * Shut stairs (`stairsGuard`) ask nothing: the log says who has to fall
     * first, and the step is spent. The floor banner says it too, because on
     * a phone on its side the resting log is folded to an icon.
     */
    private async resolveStairsStep(offer: StairsOffer): Promise<boolean> {
        const guard = this.stairsGuard?.();
        if (guard) {
            this.addMessage('dungeon.log.stairs.shut', { name: guard });
            this.store.showFloorBanner('dungeon.log.stairs.shut', { name: guard.name });
            return false;
        }
        switch (offer.kind) {
            case 'hidden':
                return this.offerHiddenStairs();
            case 'sealed':
                return this.offerSealedStairs(offer.at);
            case 'plain':
                // A job still open asks ONE question, "leave anyway?", and
                // never the plain Proceed / Cancel on top of it.
                if (this.floorMissionPending?.()) return this.offerLeaveUnfinishedMission(offer.at);
                return this.offerPlainStairs(offer.at);
        }
    }

    /**
     * "Proceed / Cancel" on the floor's own staircase. A no costs nothing:
     * no FLOOR_ADVANCED (so no party stairs vote), no shop-theft commit, and
     * the leader stays on the stairs with the step spent, free to walk off
     * and back, which asks again. Unwired leaves at once.
     */
    private async offerPlainStairs(at: GridPosition): Promise<boolean> {
        if (this.onConfirmStairs) {
            const answer = await this.onConfirmStairs();
            this.onPlayerInput?.({ kind: 'choice', prompt: 'stairs', answer });
            if (this.withdrawn(answer)) return false;
            if (!answer) {
                this.addMessage('dungeon.log.stairs.stayed');
                return false;
            }
        }
        this.tileHandler.leaveByStairs(at, this);
        return true;
    }

    /**
     * A question about leaving that the floor took away before it was
     * answered (ticket stairs-prompt-party): the scene answered null (the
     * party's stairs vote resolved, or the floor was rebuilt, while it was
     * open), or this engine was halted while it waited, which is the floor
     * going without it. Nothing leaves and nothing is said: a "stayed" line
     * on the floor the party is leaving would be false, and a late Proceed
     * on the next floor would propose a vote there at once and skip it.
     */
    private withdrawn(answer: LeaveAnswer): boolean {
        return answer === null || this.halted;
    }

    /**
     * The floor's exit with a job on it still open: ask, then leave by the
     * tile handler's own `leaveByStairs` on a yes. A no costs nothing — the
     * step onto the stairs is spent and the leader stays on them, free to
     * walk off and back, which asks again.
     */
    private async offerLeaveUnfinishedMission(at?: GridPosition): Promise<boolean> {
        if (!at || !(await this.confirmLeavingUnfinishedMission())) return false;
        this.tileHandler.leaveByStairs(at, this);
        return true;
    }

    /**
     * True when the floor may be left: nothing pending, no prompt wired, or
     * the player said "leave anyway". The detours ask it too, after their
     * own offer — a secret room comes back out onto the NEXT floor, so a
     * job left here is just as left behind.
     */
    private async confirmLeavingUnfinishedMission(): Promise<boolean> {
        if (!this.floorMissionPending?.() || !this.onLeaveUnfinishedMission) return true;
        const answer = await this.onLeaveUnfinishedMission();
        this.onPlayerInput?.({ kind: 'choice', prompt: 'leave-mission', answer });
        if (this.withdrawn(answer)) return false;
        if (answer) return true;
        this.addMessage('dungeon.log.stairs.mission-stayed');
        return false;
    }

    private async offerHiddenStairs(): Promise<boolean> {
        if (!this.onHiddenStairs) return false;
        const answer = await this.onHiddenStairs();
        this.onPlayerInput?.({ kind: 'choice', prompt: 'hidden-stairs', answer });
        if (this.withdrawn(answer)) return false;
        if (!answer) {
            this.addMessage('dungeon.log.stairs.hidden-declined');
            return false;
        }
        if (!(await this.confirmLeavingUnfinishedMission())) return false;
        // Leaving by the hidden staircase is still leaving with the goods.
        // Committed HERE rather than in the tile handler (where the real
        // stairs commit it) because the offer can be declined, and a
        // staircase you said no to is not a floor you left.
        commitShopTheft(this.store, (key, params) => this.addMessage(key, params));
        EventBus.emit(AppEvents.HIDDEN_STAIRS_TAKEN, { floor: this.store.floorNumber() });
        return true;
    }

    /**
     * Step up to a Secret Bazaar counter (doc 30 §1.3.2). Returns true when
     * the run is over, which is Shedinja's whole trade.
     *
     * The HP sync and the escape handling are HERE and not in the scene
     * because they are not the bazaar's: a paid heal moves HP and every
     * other HP change in this engine is followed by `syncEntities`, and
     * ending a run by walking out with unpaid wares is theft, which the
     * Escape Orb's own branch already spells out. One rule, one place.
     */
    private async visitBazaarStall(kind: KeeperKind): Promise<boolean> {
        const offer = await this.onBazaarStall?.(kind);
        // The floor was torn down while the counter was open (a party's stairs
        // vote resolved, the run ended): nothing of it is synced onto the next.
        if (this.halted) return true;
        // The input log is a seeded run's, which has no rest floor (doc 97 §1).
        if (offer !== undefined && kind !== 'tutor' && kind !== 'restock') this.onPlayerInput?.({ kind: 'choice', prompt: 'bazaar', stall: kind, offer });
        this.store.syncEntities(this.snapshotEntities());
        if (this.store.endReason() !== 'escape') return false;
        commitShopTheft(this.store, (key, params) => this.addMessage(key, params));
        this.onRunEscaped?.();
        this.stop();
        return true;
    }

    /**
     * Ask whether to spend the Key on this sealed staircase (doc 30 §1.3.3).
     *
     * The Key leaves the bag HERE and only here, on acceptance — the tile
     * handler has already proved there is one, and taking it on the step
     * would charge a player for walking over a door and saying no. The order
     * inside matters for the same reason the hidden staircase's does: the
     * lock turns, then the theft is committed, then the floor is left.
     */
    private async offerSealedStairs(at?: GridPosition): Promise<boolean> {
        if (!this.onSealedStairs) return false;
        const answer = await this.onSealedStairs();
        this.onPlayerInput?.({ kind: 'choice', prompt: 'sealed-stairs', answer });
        if (this.withdrawn(answer)) return false;
        if (!answer) {
            this.addMessage('dungeon.log.stairs.sealed-declined');
            return false;
        }
        // Asked before the Key leaves the bag: staying must cost nothing.
        if (!(await this.confirmLeavingUnfinishedMission())) return false;
        if (this.store.removeFromInventory(SEALED_KEY_ITEM_ID, 1) <= 0) {
            // Something spent the last Key between the step and the answer
            // (a full-bag swap, a Sticky trap conversion). Refusing here is
            // the only honest outcome — the alternative is a free chamber.
            this.addMessage('dungeon.log.stairs.key-gone');
            return false;
        }
        if (at) this.dungeonState.unsealStairsAt(at.x, at.y);
        this.addMessage('dungeon.log.stairs.key-turned');
        commitShopTheft(this.store, (key, params) => this.addMessage(key, params));
        EventBus.emit(AppEvents.SEALED_STAIRS_TAKEN, { floor: this.store.floorNumber() });
        return true;
    }

    /**
     * Exploration IQ skills applied once when a floor starts (doc 16). All
     * owner-local — minimap reveal + info messages, no RNG, no wire traffic.
     * Map Surveyor and Stair Sensor work from any living member of the local
     * team (#5821), so switching the leader neither adds nor takes them away;
     * Acute Sniffer is still the leader's. Map Surveyor subsumes Stair Sensor
     * (the stairs are already revealed by the full-floor reveal).
     */
    private applyFloorEntryIqSkills(): void {
        this.revealedRooms.clear();
        this.syncMinimapPois();
        const leader = this.playerAdapter;
        const team = [leader, ...this.entityGrid.getAllAllies()];
        const surveyor = iqTeamMapSurveyor(team);
        const sensor = iqTeamStairSensor(team);
        if (surveyor) {
            const terrain = this.store.terrainData();
            if (terrain) {
                this.store.markExplored(wholeFloorTiles(terrain));
                this.addMessage('dungeon.log.iq.map-surveyor');
            }
        } else if (sensor) {
            const stairs = this.dungeonState.getStairLocations();
            if (stairs.length > 0) {
                this.store.markExplored(stairs.map(s => ({ x: s.x, y: s.y })));
                this.addMessage('dungeon.log.iq.stair-sensor');
            }
        }
        // Either skill finds the hidden staircase too (doc 30 §1.3): Stair
        // Sensor by name, Map Surveyor because it subsumes it. Run outside
        // the if/else so the reveal doesn't depend on which one fired.
        if (surveyor || sensor) {
            this.revealAllHiddenStairs();
            this.syncMinimapPois();
        }
        if (iqAcuteSniffer(leader)) {
            // A nose smells through walls: buried items count too (decided
            // with the X-Ray Specs' buried marker), under the same lines.
            const count =
                this.dungeonState.getItemLocations().length +
                this.dungeonState.getBuriedItemLocations().length;
            this.addMessage(
                count === 0
                    ? logLine('dungeon.log.iq.acute-sniffer-none')
                    : logLine(
                          count === 1
                              ? 'dungeon.log.iq.acute-sniffer-one'
                              : 'dungeon.log.iq.acute-sniffer-many',
                          { count },
                      ),
            );
        }
    }

    private checkWeatherMove(moveName: string): void {
        // A party guest says it here and takes the sky from the host's
        // `weatherSet`, which follows the same cast (`weatherFromHost`).
        const ownsSky = !this.followsHostWeather();
        const weatherType = WEATHER_SETTING_MOVES[moveName];
        if (weatherType) {
            if (ownsSky) this.store.setWeather(weatherType, 10);
            this.addMessage('dungeon.log.weather.changed', { weather: weatherType });
        }
        // Defog (EoS) blows a Fog off the floor, cast at anybody or nobody.
        if (moveName === DEFOG_MOVE && this.getWeather() === 'fog') {
            if (ownsSky) this.store.clearWeather();
            this.addMessage('dungeon.log.weather.fog-cleared');
        }
        this.checkFloorConditionMove(moveName);
    }

    /**
     * Dungeon moves 2/2: lay the floor condition a move names, on the same
     * paths the weather moves take (every screen on a shared floor runs this
     * for every cast it sees). A room already standing ENDS instead (Gates to
     * Infinity); a terrain replaces any other terrain, and Ice
     * Spinner and Steel Roller end it.
     */
    private checkFloorConditionMove(moveName: string): void {
        // Ice Spinner and Steel Roller (main series, in no Mystery Dungeon
        // game) end the terrain, on the same cast-level path as the moves that
        // lay one.
        if (TERRAIN_ENDING_MOVES.has(moveName)) {
            const terrain = activeTerrain(this.getFloorConditions());
            if (terrain) {
                this.store.clearFloorCondition(terrain);
                this.addMessage('dungeon.log.weather.condition.ended', { condition: floorConditionLabel(terrain) });
            }
            return;
        }
        const condition = FLOOR_CONDITION_MOVES[moveName];
        if (!condition) return;
        if (TOGGLED_CONDITIONS.has(condition) && this.getFloorConditions().includes(condition)) {
            this.store.clearFloorCondition(condition);
            this.addMessage('dungeon.log.weather.condition.ended', { condition: floorConditionLabel(condition) });
            return;
        }
        this.store.setFloorCondition(
            condition,
            BALANCE.floorConditionTurns[condition],
            TERRAINS.has(condition) ? [...TERRAINS] : [],
        );
        this.addMessage('dungeon.log.weather.condition.began', { condition: floorConditionLabel(condition) });
    }

    /**
     * The wild Pokémon asleep since the floor began (`wild-sleep.ts`): one
     * wakes when a team member stands on any of the eight tiles around it,
     * or when anything has taken HP off it (they are laid at full HP, so
     * sand, a trap and a Leech Seed all count, as they do in Explorers of
     * Sky). Asked as the foes decide, so one that wakes acts this turn. The
     * whole party counts, teammates' mirrors included. Draws nothing.
     */
    private rouseWildSleepers(): void {
        const sleepers = this.enemies.filter(enemy => enemy.stats.hp > 0 && sleepsUntilRoused(enemy));
        if (sleepers.length === 0) return;
        const team = [this.playerAdapter, ...this.entityGrid.getAllAllies()].filter(body => body.stats.hp > 0);
        for (const enemy of sleepers) {
            if (enemy.stats.hp < enemy.stats.maxHp || team.some(body => chebyshev(body.position, enemy.position) <= 1)) {
                this.rouseEnemy(enemy);
            }
        }
    }

    /**
     * Wake one, with its line. A follower calls it too, for a sleeper the
     * host has just moved, swung or hurt: a client that built this floor
     * late laid it asleep long after the host's woke.
     */
    private rouseEnemy(enemy: DungeonEntity): void {
        this.statusEngine.rouse(enemy, (key, params) => this.addMessage(key, params));
    }

    /**
     * `standing`: bodies that keep their tiles while `enemies` decide (a
     * speed sub-round's slower foes). Their tiles are claimed like the
     * deciders' own; the normal round passes none, so nothing changes there.
     */
    private async decideEnemyActions(
        enemies: DungeonEntity[],
        standing: readonly DungeonEntity[] = [],
    ): Promise<FoeDecision[]> {
        this.rouseWildSleepers();
        const claimed = new Set<string>();

        // Pre-claim all current enemy positions
        for (const enemy of [...standing, ...enemies]) {
            claimed.add(`${enemy.position.x},${enemy.position.y}`);
        }

        const enemyActions: FoeDecision[] = [];

        for (const enemy of enemies) {
            if (!this.running) break;

            // Remove own claim so it can "leave" its current tile
            const ownKey = `${enemy.position.x},${enemy.position.y}`;
            claimed.delete(ownKey);

            // Pass context with claimed positions
            const claimedContext = this.withClaimedPositions(claimed);
            let action: EntityAction = { type: 'wait' };
            // One asleep since the floor began: nobody has come near it, so no
            // line a turn for a Pokémon that may be on the other side of the
            // floor.
            if (!sleepsUntilRoused(enemy) && this.canTakeTurn(enemy)) {
                try {
                    action = this.redirectIfConfused(
                        enemy,
                        await enemy.waitForAction(claimedContext),
                        claimedContext,
                    );
                } catch (error) {
                    // One broken decision must never wedge the whole run —
                    // the entity sits the turn out instead.
                    console.error(`[TurnEngine] ${enemy.speciesName} AI failed`, error);
                    action = { type: 'wait' };
                }
            }
            enemyActions.push({ enemy, action, oldPos: { ...enemy.position } });

            // Claim the target position (or re-claim current if not moving)
            if (action.type === 'move' && action.targetPosition) {
                claimed.add(`${action.targetPosition.x},${action.targetPosition.y}`);
            } else {
                claimed.add(ownKey);
            }
        }

        return enemyActions;
    }

    private withClaimedPositions(claimed: Set<string>): TurnEngineContext {
        return {
            leaderVacatedTile: () => this.leaderVacatedTile(),
            leaderWalked: () => this.leaderWalked(),
            leaderRoute: () => this.leaderRoute(),
            followTargetFor: entity => this.followTargetFor(entity),
            getEntityAt: pos => this.getEntityAt(pos),
            canMoveTo: (entity, pos) => {
                if (claimed.has(`${pos.x},${pos.y}`)) return false;
                return this.canMoveTo(entity, pos);
            },
            isWalkable: pos => this.isWalkable(pos),
            isWalkableFor: (entity, pos) => this.isWalkableFor(entity, pos),
            breaksInto: (entity, pos) => this.breaksInto(entity, pos),
            hasTrapAt: pos => this.hasTrapAt(pos),
            hasTrapHazardAt: pos => this.hasTrapHazardAt(pos),
            hasRevealedTrapAt: pos => this.hasRevealedTrapAt(pos),
            isLavaAt: pos => this.isLavaAt(pos),
            isArmedMonsterHouseAt: pos => this.isArmedMonsterHouseAt(pos),
            reportEnemyItemEffect: (enemyId, statuses) =>
                this.onEnemyEffectApplied?.(enemyId, statuses, {}),
            reportEnemyBoosts: (enemyId, boosts) => this.onEnemyEffectApplied?.(enemyId, [], boosts),
            isMpPuppet: () => this.isPuppet(),
            partyFloor: () => this.puppetEnemyPhase !== undefined,
            trapsSpring: () => this.trapsSpring(),
            getTurnNumber: () => this.getTurnNumber(),
            getPhase: () => this.getPhase(),
            addMessage: (key, params) => this.addMessage(key, params),
            removeEntity: entity => this.removeEntity(entity),
            canEntityUseMove: (entityId, moveName) => this.canEntityUseMove(entityId, moveName),
            getWeather: () => this.getWeather(),
            getFloorConditions: () => this.getFloorConditions(),
            getEntitiesById: id => this.getEntitiesById(id),
            isRunning: () => this.isRunning(),
            stepDurationMs: () => this.stepDurationMs(),
            leaderStep: () => this.leaderStep(),
            leaderOvershoot: () => this.leaderOvershoot(),
            getRoomIndex: pos => this.getRoomIndex(pos),
            getDungeonLevel: () => this.getDungeonLevel(),
            getDungeonId: () => this.getDungeonId(),
            getAllyTactic: (entityId: string) => this.getAllyTactic(entityId),
            isMoveSwitchedOff: (entityId: string, moveName: string) =>
                this.isMoveSwitchedOff(entityId, moveName),
            addDamageTrace: trace => this.addDamageTrace(trace),
            recordFatalDamage: (target, hit) => this.recordFatalDamage(target, hit),
            applyStatusToEntity: (target, status, source, data, options) =>
                this.applyStatusToEntity(target, status, source, data, options),
            cureAfflictions: (target, addMessage) => this.cureAfflictions(target, addMessage),
            cureStatusOnEntity: (target, status, quiet) => this.cureStatusOnEntity(target, status, quiet),
            payBelly: (entity, keep) => this.payBelly(entity, keep),
            spawnDecoy: owner => this.spawnDecoy(owner),
            notifyEntityDamaged: (target, moveType) => this.notifyEntityDamaged(target, moveType),
            restorePpFromDamage: body => this.restorePpFromDamage(body),
            getAllEnemies: () => this.getAllEnemies(),
            getAllCombatants: () => this.getAllCombatants(),
            getFloorBodies: () => this.getFloorBodies(),
            layAbilityTrap: (at, trapType) => this.layAbilityTrap(at, trapType),
            takeItemByAbility: (taker, loser, ability) => this.takeItemByAbility(taker, loser, ability),
            moveHeldItem: (effect, user, target) => this.moveHeldItem(effect, user, target),
            setFieldByAbility: (holder, field, ability) => this.setFieldByAbility(holder, field, ability),
            fetchMissedThrow: (itemKey, thrower, at) => this.fetchMissedThrow(itemKey, thrower, at),
            wallDropTile: (from, dropper) => this.wallDropTile(from, dropper),
            warpEntity: entity => this.warpEntity(entity),
            placeEntity: (entity, pos, opts) => this.placeEntity(entity, pos, opts),
            footingFor: entity => this.footingFor(entity),
            swapTeammates: (user, mate) => this.swapTeammates(user, mate),
            changeForme: (body, formeSpecies, quiet) => this.changeForme(body, formeSpecies, quiet),
            dropIllusion: body => this.dropIllusion(body),
            tryReviverIntercept: target => this.tryReviverIntercept(target),
            promptMoveReplace: (entity, newMove) => this.promptMoveReplace(entity, newMove),
            learnLevelUpMoves: (entity, oldLevel, newLevel) =>
                this.learnLevelUpMoves(entity, oldLevel, newLevel),
            moveTaught: entity => this.onMoveTaught?.(entity),
            eatDoughSeed: () => this.onDoughSeedEaten?.() ?? false,
            stageRosterTeach: (entity, move) =>
                this.onStageRosterTeach ? this.onStageRosterTeach(entity, move) : Promise.resolve(true),
        };
    }

    private emitParticleForCombat(
        results: CombatResult[],
        moveName?: string,
        attackerDir?: Direction8,
        pace = 1,
    ): void {
        emitStrikeSfx(strikeSfxAtPace(strikeSfxFromResults(results), pace), moveName);
        emitMoveVfx(vfxHitsFromResults(results), attackerDir, pace);
    }

    /**
     * `areaHitsLanded` is set for a strike whose hits are held
     * (`AreaHitPlayback.endStrike`): each later target's flash then waits
     * its stagger too, after `leadMs` (`AreaHitPlayback.beginHit`'s), and the
     * strike waits for the last hit. `pace` is the strike's
     * (`partner-pace.ts`); `leadMs` is another screen's swing and never is.
     */
    private async playDamageFlashes(
        results: CombatResult[],
        areaHitsLanded?: Promise<void>,
        leadMs = 0,
        pace = 1,
    ): Promise<void> {
        const flashPromises: Promise<void>[] = areaHitsLanded ? [areaHitsLanded] : [];
        for (const result of results) {
            if (!result.hit || result.damage <= 0 || !result.targetId) continue;
            const target = this.getEntitiesById(result.targetId);
            if (!target?.playDamageFlash) continue;

            // Melee/special/status: flash immediately (we're already at
            // hitFrame). Projectile: wait out the travel time so the flash
            // lands with the particle (shared impactDelayMs — the same
            // clock delays damage numbers and the hit sfx).
            const delayMs =
                resultImpactDelayMs(result) / pace +
                (areaHitsLanded ? leadMs + aoeHitStaggerMs(result.hitIndex ?? 0, 1 / pace) : 0);

            const entity = target;
            flashPromises.push(
                delayMs > 0
                    ? new Promise<void>(resolve => setTimeout(resolve, delayMs)).then(() =>
                          entity.playDamageFlash!(pace),
                      )
                    : entity.playDamageFlash!(pace),
            );
        }
        if (flashPromises.length > 0) {
            await Promise.all(flashPromises);
        }
    }

    private async handleDefeatedEntities(
        results: CombatResult[],
        killer?: DungeonEntity,
        killingMove?: string,
    ): Promise<void> {
        const faints = this.strikeFaints(results);
        for (const result of results) {
            if (!result.targetDefeated || !result.targetId) continue;
            const defeated = this.getEntitiesById(result.targetId);
            if (!defeated) continue;
            await this.defeatEntity(defeated, killer, killingMove, true, false, faints);
        }
    }

    /**
     * The foes `results` felled, to faint together (`strike-faints.ts`).
     * Undefined for fewer than two, and for a replay far behind the host,
     * which waits for no faint. Partners are not in it: a Reviver Seed may
     * yet stand one back up.
     */
    private strikeFaints(results: readonly CombatResult[]): StrikeFaints<DungeonEntity> | undefined {
        if (this.replayFarBehind?.()) return undefined;
        const felled = new Set(results.filter(result => result.targetDefeated).map(result => result.targetId));
        const foes = [...felled].flatMap(id => this.enemies.find(enemy => enemy.id === id) ?? [])
            .filter(foe => foe.stats.hp <= 0 && !foe.isDecoy && !foe.isRemotePeer);
        if (foes.length < 2) return undefined;
        return new StrikeFaints(
            foes,
            { now: () => performance.now(), delay: ms => this.delayMs(ms) },
            foe => this.enemies.includes(foe) ? foe.playFaint?.(this.partnerPace.rate()) : undefined,
            () => aoeHitStaggerMs(1, 1 / this.partnerPace.rate()),
        );
    }

    /**
     * The one faint handler's sweep: every body still standing at 0 HP goes
     * down through the pipeline its kind owns. The leader through
     * `handlePlayerDown` (the seed, the spectator down, the end of the
     * run), a local ally or a wild through `defeatEntity` (the ally's seed
     * prompt, Aftermath, the faint, the removal, the annihilation check).
     *
     * For the faints nothing answered where they happened: an attacker
     * felled by its own recoil, Rough Skin or Iron Barbs, a body that
     * shared a Destiny Bond, the leader caught by the Aftermath of a foe a
     * PARTNER felled. Each of those used to wait for whichever check came
     * next, and a solo leader with no enemy left to swing at it met none:
     * it stood in the dungeon at 0 HP, idling on the spectator branch of a
     * party it was not in (Discord, 2026-12-06).
     *
     * Remote-peer mirrors are their owners' to faint. On a party floor a
     * wild at 0 HP may be a teammate's KO whose ordered defeat has not
     * reached us yet (doc 55 §1.3), and that report owns the body's faint,
     * so it only leaves the board here, as before. Returns false when the
     * run ended.
     */
    private async settleFaints(): Promise<boolean> {
        if (this.playerAdapter.stats.hp <= 0) {
            if (!(await this.tracked('player-down', () => this.handlePlayerDown()))) return false;
        }
        for (const ally of this.entityGrid.getAllAllies()) {
            if (!this.running) return false;
            if (ally.stats.hp > 0 || ally.isRemotePeer) continue;
            ally.stats.hp = 0;
            this.addMessage(FAINTED, { name: who(ally) });
            await this.defeatEntity(ally);
        }
        const partyFloor = this.puppetEnemyPhase !== undefined;
        for (const enemy of [...this.enemies]) {
            if (!this.running) return false;
            if (enemy.stats.hp > 0 || !this.enemies.includes(enemy)) continue;
            enemy.stats.hp = 0;
            if (partyFloor) this.removeEntity(enemy);
            else await this.defeatEntity(enemy);
        }
        return this.running;
    }

    /**
     * The bodies a fallen holder's Aftermath took down with it, down the
     * same road as every other faint. The blast used to set their HP to 0
     * and stop: a foe stood on at 0 HP until a sweep took it off without a
     * faint, and the LEADER, felled by the foe it had just knocked out,
     * fainted on screen and stayed in the dungeon.
     */
    private async settleBlastFaints(felled: readonly DungeonEntity[], hiddenTrap: boolean): Promise<void> {
        for (const body of felled) {
            if (body.stats.hp > 0 || body.isRemotePeer) continue;
            if (body === this.playerAdapter) {
                await this.tracked('player-down', () => this.handlePlayerDown());
                continue;
            }
            if (!this.running) return;
            body.stats.hp = 0;
            this.addMessage(FAINTED, { name: who(body) });
            await this.defeatEntity(body, undefined, undefined, false, hiddenTrap);
        }
    }

    /**
     * The full single-entity defeat pipeline: XP, Aftermath, faint animation,
     * removal (which triggers the annihilation-victory check), then leader-KO
     * recruitment. Shared by combat (handleDefeatedEntities) AND thrown-item
     * kills (item-use-handler) so a boss felled by a Gravelrock ends the run
     * exactly like one felled by a move — the earlier gap that left a 0-HP boss
     * lingering in `this.enemies`, so the victory never fired and the room hung.
     *
     * `killingMove` is the CAST move that landed the blow, when there was one
     * — the Grudge Trap's only reader (see `collectGrudge`). Callers that
     * kill with something that has no PP slot (a thrown item, the regular
     * attack) leave it undefined rather than inventing a name.
     */
    async defeatEntity(
        defeated: DungeonEntity,
        killer?: DungeonEntity,
        killingMove?: string,
        /**
         * The blow was `killer`'s strike, a move or its regular attack
         * (`handleDefeatedEntities`): what Moxie and its kin answer. A
         * thrown item, a trap or the floor's clock is not one.
         */
        byStrike = false,
        /** A trap nobody could see felled it (`resolveTrap`). */
        hiddenTrap = false,
        /** The faints of every foe the same strike felled, when it felled several. */
        faints?: StrikeFaints<DungeonEntity>,
    ): Promise<void> {
        // Remote-peer mirrors never die locally — the owning client is
        // authoritative for its own faint (doc 10 §5)
        if (defeated.isRemotePeer) return;

        // A knocked-down decoy just leaves: no XP (it was never alive), no
        // Reviver Seed prompt (it is not an ally), no recruit roll (nothing
        // to recruit), no Aftermath. Ahead of every one of those on purpose
        // — a decoy that paid out EXP would make Substitute a farm.
        if (defeated.isDecoy) {
            this.addMessage('dungeon.log.combat.destroyed', { name: who(defeated) });
            this.removeEntity(defeated);
            return;
        }

        // Item Master IQ: an ally's own held Reviver Seed goes first, and
        // asks nothing — it is the ally's to use.
        if (this.reviveFromHeldSeed(defeated)) return;
        // A held Reviser Seed "revives" it, and it faints again laughing:
        // it stays down, so the bag's seed is not offered for that faint.
        const laughedOff = this.reviseFromHeldSeed(defeated);

        // Ally faint + a Reviver Seed in the bag: ASK before spending it
        // (the leader's own faint still auto-consumes, sync path). Solo-only
        // by construction — party runs are leader-only (doc 10 §1).
        if (
            !laughedOff &&
            defeated.isAlly &&
            defeated.stats.hp <= 0 &&
            this.onConfirmAllyRevive &&
            this.nextReviverSeed() !== null
        ) {
            const ask = this.onConfirmAllyRevive;
            const useIt = await this.tracked('ally-revive-prompt', () => ask(defeated));
            this.onPlayerInput?.({ kind: 'choice', prompt: 'ally-revive', answer: useIt });
            const seed = useIt ? this.nextReviverSeed() : null;
            if (seed) {
                this.store.removeFromInventory(seed.itemKey, 1, { used: true });
                this.applyRevive(defeated, seed.full);
                this.addMessage(REVIVED, { item: seed.name, name: who(defeated) });
                this.store.syncEntities(this.snapshotEntities());
                this.onAllyRevived?.(defeated);
                return;
            }
        }
        // A partner on its feet is not defeated. The way here with HP is a
        // SECOND report of the same faint: Bodyguard folds every cornered
        // target of a spread move onto the one guard, so a strike can fell
        // it twice — and the first report may just have spent a seed
        // standing it back up. Falling through ran the faint on the partner
        // the seed revived (owner 2026-09-23: seed gone, partner down).
        if (defeated.isAlly && defeated.stats.hp > 0) return;
        // Double-defeat guard: an enemy already removed from the board is done
        // (e.g. a thrown-item kill landing after combat already felled it).
        const wasEnemy = isEnemy(defeated);
        if (wasEnemy && !this.enemies.includes(defeated)) return;

        // The Grudge Trap collects here and nowhere else: after the revive
        // branch (a Reviver Seed means nothing fell) and after the
        // double-defeat guard, so one body can only take one move with it.
        this.collectGrudge(defeated, killer, killingMove);
        // Moxie, Chilling Neigh, Grim Neigh, Beast Boost (#6486, part 9):
        // here, past the revives and the double-defeat guard, so one faint
        // earns one rise.
        if (byStrike && killer) this.creditKnockout(killer, defeated);

        if (killer && (killer.isPlayer || killer.isAlly)) {
            await this.tracked('experience', () => this.awardExperience(defeated));
        }

        const recruitCandidate = {
            species: defeated.speciesName,
            level: defeated.stats.level,
            moves: [...defeated.moves],
            position: { ...defeated.position },
            isBoss: !!defeated.isBoss,
            isEnemy: wasEnemy,
            shiny: defeated.isShiny === true,
            ...(defeated.spotSeed !== undefined ? { spotSeed: defeated.spotSeed } : {}),
            gender: genderOf(defeated),
            ...(defeated.isShiny && defeated.coatDraw !== undefined
                ? { coat: { floor: this.store.floorNumber(), draw: defeated.coatDraw } }
                : {}),
        };

        // Aftermath explodes on the fallen holder before it's removed.
        const blasted: DungeonEntity[] = [];
        this.applyAftermath(defeated, { felled: blasted, hiddenTrap });
        // The Pit's faint song (`faint-song.ts`): 0 everywhere else, and
        // then nothing is drawn.
        rollFaintSong(defeated, this.faintSongChance, this);

        if (defeated.playFaint) {
            // Bounded: the fade runs on the scene's clock, and one that never
            // ended held the round for good (Sentry PMD-ONLINE-HK, -HH). The
            // body is off the board below either way.
            // Felled with others, it may be falling already; its bound runs
            // from its own start, so faints that never end cost one bound.
            await this.tracked(`faint:${defeated.id}`, () => {
                const together = faints?.of(defeated);
                if (!together) return this.awaitAnimation(defeated.playFaint?.(this.partnerPace.rate()), 'faint');
                const since = together.startedAt();
                const spent = since === null ? 0 : performance.now() - since;
                return this.awaitAnimation(together.played, 'faint', Math.max(0, ANIMATION_BOUND_MS - spent));
            });
        }
        // What it held comes back down where it fell (`dropCarriedItem`).
        this.removeEntity(defeated);
        // Pay Day's pile, before the recruit roll so a recruit that takes
        // the fallen tile leaves the pile next door, not under itself.
        if (byStrike) this.dropPayDayMoney(defeated, killer, killingMove, recruitCandidate);
        // What the blast felled goes down now, before the recruit roll: a
        // solo leader who fell to it has ended the run, and the roll asks
        // nothing of a run that is over.
        await this.settleBlastFaints(blasted, hiddenTrap);

        // Wild recruitment triggers only on the LEADER's KO (doc 03 §3),
        // rolled after removal so the recruit can take the fallen tile. A
        // KO the floor host resolved for us settles in `settleOwnOrderedKill`.
        if (killer?.isPlayer && recruitCandidate.isEnemy && !recruitCandidate.isBoss) {
            await this.tracked('recruit', () => this.tryWildRecruit(recruitCandidate));
        } else if (recruitCandidate.coat) {
            this.onRecruitPassed?.(recruitCandidate.coat);
        }

        // The boxes a foe may leave: after the recruit roll, so that roll
        // draws exactly what it always did. A boss already pays its own drop
        // at the clear.
        if (recruitCandidate.isEnemy && !recruitCandidate.isBoss && this.running) {
            this.rollFoeDrops(killer, recruitCandidate.position, recruitCandidate.species);
        }
    }

    /**
     * Our own KO, settled by the floor host's ordered `enemyDefeated`
     * rather than by `defeatEntity` (doc 55 §4.4): a non-host's strikes
     * resolve on the host (`strikesViaHost`), and the host's own thrown
     * items come back the same way (`ownThrowKills`). The body is already
     * off the board and its faint has played (`DungeonScene.takeTeammateKill`),
     * so what is left is what `defeatEntity` does after the removal, in its
     * order: the wild recruit roll (recruitment.ts NETCODE: the KO'ing
     * player's own, on their own client), then the boxes (`rollFoeDrops`),
     * with the local leader as the killer. A boss rolls neither, as there.
     *
     * Only the scene calls this, once per enemy per floor, and only for a
     * kill the host credited to us (a trap or status kill has an empty
     * roster and never gets here). The recruit is still gated by
     * `onWildRecruit` and `onlyShiniesJoin` alone, so the dojo and seeded
     * runs offer none, and the Pit only a shiny.
     */
    async settleOwnOrderedKill(candidate: {
        species: string;
        level: number;
        moves: string[];
        position: GridPosition;
        isBoss: boolean;
        shiny: boolean;
        /** The fallen wild Spinda's spot seed: the recruit keeps it. */
        spotSeed?: number;
        /** The gender it was drawn in: the recruit keeps it. */
        gender?: 'M' | 'F' | null;
        coat?: ShinyCoat;
    }): Promise<void> {
        if (candidate.isBoss) return;
        await this.tracked('recruit', () => this.tryWildRecruit(candidate));
        if (this.running) this.rollFoeDrops(this.playerAdapter, candidate.position, candidate.species);
    }

    /** The local leader's recruit bonuses as they stand right now. */
    leaderRecruitMods(): RecruitModifiers {
        return {
            rankBonus: this.recruitRankBonus,
            itemBonus: heldBonuses(this.playerAdapter)?.recruitBonus ?? 0,
            iqBonus: iqFastFriendBonus(this.playerAdapter),
        };
    }

    private async tryWildRecruit(candidate: RecruitCandidate): Promise<void> {
        if (!this.onWildRecruit) return;
        if (!this.running) return; // annihilation victory already ended the run
        if (this.onlyShiniesJoin) {
            if (candidate.shiny && candidate.coat) await this.offerRecruit(candidate);
            return;
        }

        const species = getPMDSpecies(candidate.species);
        const bst = species
            ? Object.values(species.baseStats).reduce((sum, v) => sum + v, 0)
            : 300;
        // EoS recruit rate: authored table for gen 1-4, BST/evolution-stage
        // fallback for gen 5+ (species not in the table). Owner-authoritative —
        // the local killer's private roster (see recruitment.ts NETCODE note).
        const chance = wildRecruitChance(
            species?.id ?? '',
            bst,
            this.playerAdapter.stats.level,
            PMD_RECRUIT_DATA,
            { hasPrevo: species?.hasPrevo ?? false },
            // All read now, off the local leader: this roll is the local
            // player's own (recruitment.ts NETCODE), so it uses their rank,
            // their leader's held item and their leader's IQ — nobody else's.
            this.leaderRecruitMods(),
        );
        // A shiny always asks (owner, 2026-12-06, #5810): no reroll by
        // fainting and being rescued on the same seed. The draw is still
        // spent, so the stream after a shiny KO is the one it always was.
        const roll = gameplayRng();
        if (!candidate.shiny && (roll >= chance || !this.plainWildsMayJoin())) return;
        await this.offerRecruit(candidate);
    }

    /**
     * A beaten wild asks to join: the line, the question (`onWildRecruit`)
     * and what the answer does to the board. Draws nothing. Called past the
     * roll above, and by the scene for a shiny whose question was still open
     * when the run was parked (`DungeonScene.askOpenRecruits`).
     */
    async offerRecruit(candidate: RecruitCandidate): Promise<void> {
        if (!this.onWildRecruit) return;
        // After the draw, so a full roster spends exactly what one with room does.
        if ((await this.hasRecruitRoom?.()) ?? true) {
            this.addMessage(
                logLine(
                    candidate.shiny
                        ? 'dungeon.log.recruit.offer-shiny'
                        : 'dungeon.log.recruit.offer',
                    // Not anyone's yet: the beaten wild asks (doc 69 §5.1)
                    { name: entityRef('neutral', candidate.species) },
                ),
            );
        }
        const placement = await this.onWildRecruit(candidate);
        if (placement === 'party') {
            this.addMessage('dungeon.log.recruit.joined', { name: entityRef('ally', candidate.species) });
            // A pink column on the tile the new teammate stood up on
            // (doc 30 §3.3) — the recruit takes the fallen wild's tile, so
            // this is the same square the KO just played on.
            emitColumn('recruit-joined', { at: candidate.position });
            // On a party floor the recruit joins the roster with no body
            // (doc 51 §3 E), so whoever stands on that tile is somebody
            // else — only a fresh, untracked ally gets its PP set up.
            const recruit = this.entityGrid.getAt(candidate.position);
            if (recruit?.isAlly && !recruit.isRemotePeer && !this.ppTracker.getMoveSlotsForEntity(recruit.id)) {
                // The bag first, so a recruit it helps starts at the raised maximum.
                this.syncExclusiveGrants();
                this.ppTracker.initEntity(
                    recruit.id,
                    recruit.moves,
                    iqMultitalentBonus(recruit),
                    moveRankPpBonuses(recruit),
                    itemPpBonus(recruit),
                );
            }
        } else if (placement === 'storage') {
            this.addMessage('dungeon.log.recruit.stored', { name: entityRef('neutral', candidate.species) });
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    /** The leader's current down has been settled (`handlePlayerDown`). */
    private leaderDownSettled = false;

    /**
     * Leader faint (doc 03 §4, revised 2026-07-28).
     *
     * The leader going down ENDS THE RUN — the classic PMD rule. A Reviver
     * Seed is the only thing that saves it in single player; in a party you
     * instead go down as a spectator and a teammate can revive you.
     *
     * It used to promote the next living ally to leader ("Bulbasaur took the
     * lead!"), which had two problems: it isn't the PMD rule (your partner
     * fainting is a setback; YOU fainting is the run), and the promotion went
     * through switchPokemon → initTurnSystem, which re-ran the enemy spawner
     * and visibly reset the floor — enemies back at full HP on their original
     * spawn tiles, mid-fight.
     *
     * Returns true when the run continues (seed intercept, or MP spectator).
     *
     * Settles a down ONCE. Every faint source may now ask (`settleFaints`
     * after each phase, the attack turn's own check, the blast settle in
     * `defeatEntity`), so a second ask about the same down answers what
     * the first decided without saying it again: the run is over, or we
     * lie as a spectator. A revive clears it (`applyRevive`,
     * `reviveDownedPlayer`).
     */
    private async handlePlayerDown(): Promise<boolean> {
        if (this.leaderDownSettled) return this.running;
        if (this.tryReviverIntercept(this.playerAdapter)) return true;

        this.leaderDownSettled = true;
        this.playerAdapter.stats.hp = 0;
        this.playerAdapter.playFaintSpin?.();
        // Death leaves the board (owner report 2026-09-21). The combat
        // defeat pipeline already takes the body off the grid, but the
        // upkeep deaths — starvation, DoT, weather, a trap — reach here
        // without going through it, and a corpse left in the index reserves
        // its tile: a teammate walking over it could not have their MIRROR
        // placed here, so their ghost and the entity enemies swing at drift
        // apart. `remove` is idempotent, so doing it for every path is safe.
        this.entityGrid.remove(this.playerAdapter);
        if (this.mpSpectatorDown?.()) {
            // Teammates still standing: we go DOWN, not out. The engine
            // keeps running (the player-phase idles while hp is 0) so
            // the world stays watchable until a revive.
            this.statusEngine.clearAll(this.playerAdapter);
            this.addMessage('dungeon.log.party.leader-down');
            this.store.syncEntities(this.snapshotEntities());
            return true;
        }

        this.addMessage('dungeon.log.party.leader-defeated');
        this.store.syncEntities(this.snapshotEntities());
        if (this.fatalDamage) this.store.setEndReason('defeat', this.fatalDamage);
        else this.store.setEndReason('defeat');
        this.stop();
        return false;
    }

    /**
     * The regular-only EXP ledger for this floor's enemies, by id
     * (`regular-only-exp.ts`, owner 2026-12-07): the HP the latest regular
     * hit left each on while nothing else has hurt it, or `'mixed'`. Cleared
     * with the roster (`setEnemies`) and per body as it leaves the board.
     */
    private readonly regularOnlyMarks = new Map<string, RegularOnlyMark>();

    /**
     * One resolved strike, for the regular-only ledger. A regular attack
     * (no `moveName`) by the leader or a partner, an Extra or Quick Striker
     * repeat of one included, notes each enemy it hurt; anything else that
     * landed on an enemy (a move's damage, status or stages, an enemy's own
     * swing at another) marks it mixed. A miss, a guard and a no-effect hit
     * leave the mark as it was.
     */
    private noteStrikeForExp(
        attacker: DungeonEntity,
        action: EntityAction,
        results: readonly CombatResult[],
    ): void {
        const regular =
            !action.moveName && (attacker.isPlayer || attacker.isAlly) && !attacker.isRemotePeer;
        if (!regular) {
            this.markMixedDamage(results);
            return;
        }
        for (const result of results) {
            if (!result.hit || result.damage <= 0 || !result.targetId) continue;
            const target = this.getEntitiesById(result.targetId);
            if (!target || !isEnemy(target)) continue;
            this.regularOnlyMarks.set(
                target.id,
                noteRegularHit(
                    this.regularOnlyMarks.get(target.id),
                    result.damage,
                    target.stats.hp,
                    target.stats.maxHp,
                ),
            );
        }
    }

    /** Every enemy these results LANDED on is no longer regular-only. */
    private markMixedDamage(results: readonly CombatResult[]): void {
        for (const result of results) {
            if (!result.targetId || !landedOnTarget(result)) continue;
            const target = this.getEntitiesById(result.targetId);
            if (target && isEnemy(target)) this.regularOnlyMarks.set(target.id, MIXED_DAMAGE);
        }
    }

    /**
     * Was `defeated` felled by regular attacks alone? On a party floor the
     * floor host's ledger says (`partyRegularOnlyKill`); alone, ours.
     */
    private felledByRegularOnly(defeated: DungeonEntity): boolean {
        if (this.partyRegularOnlyKill) return this.partyRegularOnlyKill(defeated.id);
        return felledByRegularOnly(this.regularOnlyMarks.get(defeated.id));
    }

    /**
     * XP on OUR kill, EoS's share rule: every member of the team takes its
     * whole award, whoever landed the blow (doc 01 "EXP", doc 03 §5) —
     * `BALANCE.regularOnlyExpScale` of it for a foe regular attacks alone
     * felled. Level-ups recompute stats and learn level-up moves.
     */
    private async awardExperience(defeated: DungeonEntity): Promise<void> {
        if (defeated.isPlayer || defeated.isAlly) return;
        await this.grantPartyExperience(
            { speciesName: defeated.speciesName, level: defeated.stats.level, expFactor: defeated.stats.strength?.exp },
            this.xpParticipantCount?.(defeated.id) ?? 1,
            this.felledByRegularOnly(defeated),
        );
    }

    /**
     * XP on a TEAMMATE's kill (owner report 2026-09-21: "it should be shared
     * among party members … unless the player wasn't involved in the combat
     * at all"). The host froze the roster of everyone who was in combat
     * range of that enemy while it lived and fanned it out with the ordered
     * `enemyDefeated`; a client that finds itself on the list pays its own
     * team here, through the same path its own kills use — so the moves,
     * the stat gains, the level-up line and the fanfare are the real ones.
     *
     * Our team is paid exactly as on a local kill: every member the whole
     * award (EoS's rule, doc 01 "EXP"). `regularOnly` is the floor host's
     * frozen verdict on the kill (`enemyDefeated.regularOnly`): true pays
     * `BALANCE.regularOnlyExpScale` of it.
     */
    async awardSharedExperience(
        defeated: FoeWorth,
        participants = 1,
        regularOnly = false,
    ): Promise<void> {
        if (!this.running) return;
        await this.grantPartyExperience(defeated, participants, regularOnly);
    }

    /**
     * The one XP payout. `participants` is how many human teams the award is
     * shared between — read only by BALANCE.multiplayerXpShare. `regularOnly`:
     * the foe fell to regular attacks alone, which pays
     * `BALANCE.regularOnlyExpScale` of the award (owner 2026-12-07).
     */
    private async grantPartyExperience(
        felled: FoeWorth,
        participants = 1,
        regularOnly = false,
    ): Promise<void> {
        // Dojo bouts award nothing (dojo-config): the party on the mat is a
        // set of level-capped copies that are thrown away at the door, so
        // levelling them would be a lie told with a real level-up jingle.
        if (this.isXpDisabled()) return;
        const defeated = this.partyFoeWorth ? this.partyFoeWorth(felled) : felled;
        if (!defeated) return;

        const shares =
            BALANCE.multiplayerXpShare === 'split' ? Math.max(1, Math.floor(participants)) : 1;
        const scale = regularOnly ? BALANCE.regularOnlyExpScale : 1;
        const party: DungeonEntity[] = [this.playerAdapter, ...this.entityGrid.getAllAllies()];
        for (const member of party) {
            // A body that is down earns nothing, including from a fight it
            // was in before it fell — the fainted-player rule is the older
            // one and it stays (the roster keeps their name; this is what
            // declines to spend it).
            if (member.stats.hp <= 0) continue;
            if (member.isRemotePeer) continue; // teammates earn XP on their own client
            // Every member its own whole award (doc 01 "EXP"), read at its
            // REAL total (a capped body's banked one): the main games'
            // formula weighs that level against the foe's, and a share of
            // EoS's award is converted at it.
            const foeLevel = this.experienceYieldLevel ?? defeated.level;
            const levelBefore = bankedLevel(member.stats);
            const heldXp = xpTotal(member.stats.level, member.stats.xp);
            // The Pit's catch-up (`BALANCE.pitExp`): a member below the
            // foe's level, by its REAL level, is paid more the further it
            // trails, so a level-5 entrant keeps near the floor's ramp. It
            // scales EoS's award, as the ladder share does, before the
            // conversion onto this game's curve. So does what the foe is
            // worth on a floor with a strength of its own, the Pit's alone.
            const catchUp = this.experienceCatchUpRule
                ? experienceCatchUp(foeLevel, levelBefore, this.experienceCatchUpRule)
                : 1;
            const total = xpYield(
                defeated.speciesName,
                foeLevel,
                heldXp,
                this.experienceLadderScale === undefined ? undefined : this.experienceLadderScale * catchUp * (defeated.expFactor ?? 1),
            );
            // Exp. Elite is the one IQ skill that boosts the yield, ×1.1
            // (`iqXpMultiplier`); Exp. Go-Getter only steers ally targeting.
            // A bright café meal is the player's own (doc 75 §4.3): the
            // larger of it and Exp. Elite, never both.
            const xpMult = member.isPlayer
                ? cafeMealXpMultiplier(iqXpMultiplier(member), this.cafeMeal?.buff ?? null)
                : iqXpMultiplier(member);
            // The bag's share comes on top of either (doc 88 §8 EX-6g): EoS
            // adds each bonus to the plain award (`AddExpSpecial`).
            const bagShare = exclusiveXpScalar(member.stats) - 1;
            const gained = Math.max(1, Math.round((total * (xpMult + bagShare) * scale) / shares));

            member.stats.xp = heldXp + gained;
            // Every party member's share lands in the log, not just the
            // leader's — an ally's share was invisible before — with
            // what is left to the next REAL level (Discord request
            // 2026-12-05), the same reading as the HUD's EXP bar.
            const toNext = xpToNextLevel(member.stats.level, member.stats.xp);
            this.addMessage(
                toNext ? 'dungeon.log.exp.gained-next' : 'dungeon.log.exp.gained',
                toNext
                    ? { name: who(member), amount: gained, remaining: toNext.remaining, level: toNext.next }
                    : { name: who(member), amount: gained },
            );

            // First-clear cap (doc 02 §3.1): the XP is the real Pokémon's and
            // stays banked; the body keeps fighting at the cap. The log still
            // says when the real level rises, and the moves of every real
            // level crossed are offered now, keep-4 prompt and all: the
            // moveset is the player's own under the cap, and a level whose
            // moves waited for town was a level whose moves were skipped
            // (Discord pass dec7, owner 2026-12-06).
            if (isLevelCapped(member.stats)) {
                const levelAfter = bankedLevel(member.stats);
                if (levelAfter > levelBefore) {
                    this.addMessage('dungeon.log.exp.level-up-banked', {
                        name: who(member),
                        level: levelAfter,
                    });
                    await this.learnLevelUpMoves(member, levelBefore, levelAfter);
                }
                continue;
            }

            const newLevel = levelForXp(member.stats.xp);
            if (newLevel > member.stats.level) {
                const oldLevel = member.stats.level;
                const { result, summary } = applyLevelUpsWithSummary(member, newLevel);
                this.addMessage('dungeon.log.exp.level-up', {
                    name: who(member),
                    level: result.newLevel,
                    hp: result.hpGained,
                });
                // Our own team only (remote peers were skipped above): the
                // HUD's level-up panel. Local, never sent to the party.
                if (summary) EventBus.emit(AppEvents.LEVEL_UP, summary);
                await this.learnLevelUpMoves(member, oldLevel, newLevel);
            }
        }

        this.store.syncEntities(this.snapshotEntities());
    }

    /**
     * The shared learnset walk (`learnLevelUpMoves`, `move-learn.ts`) with this engine's
     * PP tracker, log, keep-4 dialog and the leader's move links. The XP
     * path and a level-raising item (`TurnEngineContext.learnLevelUpMoves`)
     * both come through here, so a level learns the same moves however it
     * was gained. Public, and on the class rather than only on the
     * `withClaimedPositions` wrapper: the player's item use passes the
     * engine itself as the context (see `getAllyTactic`).
     */
    learnLevelUpMoves(
        entity: DungeonEntity,
        oldLevel: number,
        newLevel: number,
    ): Promise<void> {
        return learnLevelUpMoves(entity, oldLevel, newLevel, {
            ppTracker: this.ppTracker,
            addMessage: (key, params) => this.addMessage(key, params),
            promptMoveReplace: (learner, newMove) =>
                this.tracked('move-replace-prompt', () => this.promptMoveReplace(learner, newMove)),
            // A new slot arrives unlinked (doc 30 §1.6): joining the chain
            // that happened to end above it would link two moves the player
            // never chose to link.
            onMoveAppended: learner => {
                const links = this.moveLinksById.get(learner.id);
                if (links && this.holdsMoveLinks(learner)) {
                    this.moveLinksById.set(learner.id, linksAfterAppend(learner.moves, links));
                }
            },
        });
    }
}

/** Two species names alike the loose way a roster spells them ('Meloetta', ' meloetta'). */
function sameSpeciesName(a: string, b: string): boolean {
    const id = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return id(a) === id(b);
}

/** The item a link spends, by its registry name, for the log. */
function linkBoxName(): string {
    return getItemDef(LINK_BOX_ITEM_ID)?.name ?? 'Link Box';
}
