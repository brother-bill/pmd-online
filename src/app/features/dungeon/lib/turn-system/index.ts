export type { TurnPhase, EntityActionType, EntityAction, EntityStats, DungeonEntity, TurnEngineContext, DungeonEntitySnapshot, MoveSlotSnapshot, MoveLockReason, EntityStatus, DamageTrace, SwingGate } from './entity-types';
export type { TurnMessage } from '../../../../shared/types/turn-message';
export type { StatusType } from '../../../../shared/types/status';
export type { GridPosition } from '../../../../shared/types/grid';
export { REPLICATED_ENEMY_ID_PREFIXES, isReplicatedEnemyId } from './entity-types';
export type { LogLine, LogParams, AddMessage, LogEntityRef, LogSide, LogTone } from '../../../../shared/lib/log-line/log-line';
export { logLine, toLogLine, translateLine, entityRef, isEntityRef } from '../../../../shared/lib/log-line/log-line';
export { LOG_TONES, toneOf, segmentLine, type LogSegment } from '../../../../shared/lib/log-tone/log-tone';
export {
    StatusEngine,
    STATUS_META,
    hasStatus,
    hasAfflictingStatus,
    isMoveProof,
    screenScalarFor,
    mistBlocksStatDrop,
    statusData,
    tauntBlocksMove,
    encoredMove,
    mapDexStatus,
} from './status-engine';
export type { StatusTickEnv } from './status-engine';
export { genderOf, isOppositeGender } from './gender';
export { DecoyEntity } from './decoy-entity';
export {
    abilityBlocksStatus,
    abilityAbsorbs,
    abilityBlocksCrit,
    abilitySurvivesOHKO,
    abilityAccuracyStageBonus,
    resolveDefenderOnHit,
    resolveFloorWeatherSetter,
} from './ability-engine';
export type { AbilityHitHooks, AbilityAbsorb, FloorWeatherSet } from './ability-engine';
export { EntityGrid } from './entity-grid';
export { PlayerEntityAdapter } from './player-entity-adapter';
export { EnemyEntity } from './enemy-entity';
export {
    RemotePeerEntity,
    applyPeerPresenceToMirror,
    peerPresenceStatStages,
    peerPresenceStatuses,
} from './remote-peer-entity';
export type { PeerMirrorPresence } from './remote-peer-entity';
export { EnemyAI } from './enemy-ai';
export { EnemySpawner, captureEnemyCarry } from './enemy-spawner';
export type { SpawnOptions, EnemyCarry } from './enemy-spawner';
export { DungeonTurnStore } from './dungeon-turn.store';
export type {
    DungeonTurnState,
    InventoryItem,
    StatusEffect,
    WeatherType,
    WeatherState,
    DungeonEndReason,
    MinimapStair,
    MinimapTrap,
    DownedTeammate,
} from './dungeon-turn.store';
export { TurnEngine } from './turn-engine';
export type { HostStrikeRequest, HostStrikeTicket, PlayerStrike } from './turn-engine';
export { CombatResolver } from './combat-resolver';
export type { CombatResult } from './combat-resolver';
export { DungeonPathfinder } from './dungeon-pathfinder';
export { RangeResolver } from './range-resolver';
export {
    createEntityStats,
    createRosterStats,
    createKecleonStats,
    applyPermanentBoosts,
    getDefaultMoveset,
    getBossMoveset,
    addCombatBonus,
} from './entity-stats-factory';
export {
    DAMAGING_WEATHER,
    isDamagingWeather,
    weatherChipImmune,
    weatherSightRange,
} from './weather-rules';
export { canEnterTile, traversalFor, traversalOf, burnsOnTile } from './terrain-traversal';
export type { SecondaryTerrainKind, TerrainTraversal } from './terrain-traversal';
export { TileInteractionHandler, TrapType } from './tile-interaction-handler';
export { TrapEffectHandler } from './trap-effect-handler';
export { ItemUseHandler } from './item-use-handler';
export { PPTracker } from './pp-tracker';
export type { MoveSlot } from './pp-tracker';
export {
    ALLY_TACTICS,
    DEFAULT_ALLY_TACTIC,
    allyTacticHintKey,
    allyTacticLabelKey,
    allyTacticRules,
    isAllyTactic,
} from './ally-tactics';
export type { AllyTactic, AllyTacticRules } from './ally-tactics';
export {
    leaderSwitchRefusal,
    leaderSwitchRefusalKey,
    repointPartyCarry,
    switchDungeonLeader,
} from './leader-switch';
export type {
    LeaderSwitchHost,
    LeaderSwitchRefusal,
    LeaderSwitchRequest,
    PartyCarry,
    SwitchCandidate,
} from './leader-switch';
export { heldTakeRefusal, heldTakeRefusalLogLine } from './held-item-take';
export type { HeldTakeLineContext, HeldTakeRefusal, HeldTakeRequest } from './held-item-take';
