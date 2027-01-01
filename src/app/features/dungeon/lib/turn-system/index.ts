export type { TurnPhase, EntityActionType, EntityAction, EntityStats, DungeonEntity, TurnEngineContext, DungeonEntitySnapshot, MoveSlotSnapshot, MoveLockReason, EntityStatus, DamageTrace, FoeStrength, FoeWorth, SwingGate } from './entity-types';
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
    statusTraversal,
} from './status-engine';
export type { StatusTickEnv } from './status-engine';
export { genderOf, isOppositeGender, wildFemale } from './gender';
export { DecoyEntity } from './decoy-entity';
export {
    abilityBlocksStatus,
    abilityAbsorbs,
    abilityBlocksCrit,
    abilitySurvivesOHKO,
    abilityAccuracyStageBonus,
    resolveDefenderOnHit,
    resolveFloorWeatherSetter,
    resolveWeatherVerdicts,
    weatherSetterVerdicts,
} from './ability-engine';
export type { AbilityHitHooks, AbilityAbsorb, FloorWeatherSet } from './ability-engine';
export { EntityGrid } from './entity-grid';
export { PlayerEntityAdapter } from './player-entity-adapter';
export { EnemyEntity } from './enemy-entity';
export {
    RemotePeerEntity,
    applyPeerPresenceToMirror,
    megaEvolveMirror,
    reformMirror,
    peerPresenceStatStages,
    peerPresenceStatuses,
} from './remote-peer-entity';
export type { PeerMirrorPresence } from './remote-peer-entity';
export { EnemyAI } from './enemy-ai';
export { EnemySpawner, captureEnemyCarry, drawnSpotSeed, spawnArtDeadline, spawnMovesetFor, wildSpawnLook, wildSpotSeed } from './enemy-spawner';
export { drawnSpecies, holdsIllusion, impostorGuise, speciesHoldsIllusion, teamIllusionGuise, wildIllusionGuise } from './illusion';
export type { IllusionGuise } from './entity-types';
export type { SpawnOptions, EnemyCarry } from './enemy-spawner';
export { DungeonTurnStore } from './dungeon-turn.store';
export type {
    DungeonTurnState,
    InventoryItem,
    StatusEffect,
    WeatherType,
    WeatherState,
    DungeonEndReason,
    DungeonEndCause,
    MinimapItem,
    MinimapStair,
    MinimapTrap,
    MapWalkRequest,
    DownedTeammate,
    StandingTeammate,
} from './dungeon-turn.store';
export { bellyWarningLevel } from './belly-warning';
// The engine's CLASS is not re-exported, only its type: the dungeon HUD
// imports this barrel at boot, and esbuild puts a file in a chunk by static
// reachability, so a value re-export here kept turn-engine.ts (~90 KB) on the
// boot path after the dungeon scene went lazy (#4924). The scene, its one
// constructor, imports it from './turn-engine' directly.
export type { TurnEngine, HostStrikeRequest, HostStrikeTicket, PlayerStrike } from './turn-engine';
export { CombatResolver } from './combat-resolver';
export type { CombatResult } from './combat-resolver';
export { DungeonPathfinder } from './dungeon-pathfinder';
export { RangeResolver } from './range-resolver';
export {
    createEntityStats,
    createFoeStats,
    createRosterStats,
    setIqSkillsOff,
    reformStats,
    ownFormeVitals,
    createKecleonStats,
    createOutlawStats,
    outlawLevel,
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
export { canEnterTile, traversalFor, traversalOf, burnsOnTile, curesBurnOnTile } from './terrain-traversal';
export type { SecondaryTerrainKind, TerrainTraversal } from './terrain-traversal';
export { waterBeside } from './fishable-water';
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
export { allyMoveSwitchKey, takesMoveSwitches } from './ally-move-switch';
export { SEND_HOME_REFUSAL_KEYS, canSendHome, fieldsRosterTeam } from './send-home';
export type { SendHomeRefusal } from './send-home';
export type { MoveSwitchSubject } from './ally-move-switch';
export {
    captureBoard,
    carriedForme,
    carriedMega,
    leaderSwitchRefusal,
    leaderSwitchRefusalKey,
    repointPartyCarry,
    putInHand,
    statsAfterRebuild,
    switchDungeonLeader,
    townEntryForme,
} from './leader-switch';
export type {
    BoardCarry,
    LeaderSwitchHost,
    LeaderSwitchRefusal,
    LeaderSwitchRequest,
    PartyCarry,
    SwitchCandidate,
} from './leader-switch';
export { heldTakeRefusal, heldTakeRefusalLogLine } from './held-item-take';
export type { HeldTakeLineContext, HeldTakeRefusal, HeldTakeRequest } from './held-item-take';
