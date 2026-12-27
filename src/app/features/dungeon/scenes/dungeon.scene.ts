import { wheelReachesCamera } from '../lib/wheel-target';
import { bossRewardPaidFlag, firstClearRpPaidFlag } from '../lib/boss-story-reward';
import { carriedItemCounts, dropFloorGains, type ItemHolder } from '../lib/floor-gains';
import type { InventoryItem } from '../lib/turn-system/dungeon-turn.store';
import { TutorialSkipControlsService, TutorialSkipTerminal } from '../../story/services/tutorial-skip-controls.service';
import type { TutorialSkipSettlement } from '../../../core/services/database/database.service';
import { buildMemoryRoom, type MemoryRoom } from '../lib/tutorial/memory-room';
import { TutorialMemoryRoom } from './tutorial-memory-room';
import type { BossArenaBackdrop } from '../lib/boss/boss-arena-backdrop';
import type { Tile } from '../../../shared/lib/floor-generator';
import { TUTORIAL_FLOOR, TUTORIAL_JOURNAL_CHOICE_KEYS, TUTORIAL_RUN_OPEN_FLAG, tutorialCast } from '../../story/config/tutorial.config';
import {
    planTutorialFloor,
    tutorialFloorProperties,
    type TutorialFloorPlan,
} from '../lib/tutorial/tutorial-floor';
import { TutorialCoach, tipFocus, tutorialTipLine, type TipSprintBinding } from '../lib/tutorial/tutorial-coach';
import type { TipFocus, TutorialSnapshot } from '../lib/tutorial/tutorial-coach';
import { spotBody, TutorialTipStaging } from './tutorial-tip-staging';
import { DANGER_RANGE_TILES } from '../../multiplayer/lib/floor-state';
import { partyStrikeSeed } from '../lib/turn-system/party-strike-resolver';
import { combatSheetOf } from '../lib/turn-system/combat-sheet';
import { applyCombatSheet } from '../lib/turn-system/remote-peer-entity';
import { hitLogGroups, isSupportHit } from '../lib/turn-system/replicated-hits';
import { DecoyEntity } from '../lib/turn-system/decoy-entity';
import { shieldedBlast } from '../lib/turn-system/explosion-blast';
import { reconcileDecoys, standingDecoys } from './decoy-sync';
import type { DecoyState } from '../../multiplayer/lib/protocol';
import {
    buildSealedFighter,
    sealCombatSheet,
    sealPresence,
} from '../lib/turn-system/sealed-fighter';
import type { SealDeclaration } from '../../multiplayer/lib/dojo-seal';
import { overheadStackFor } from '../../multiplayer/lib/chat/overhead-stack';
import { AppearanceService } from '../../../core/services/appearance/appearance.service';
import { formatAccessoryLook } from '../../../shared/config/accessories.config';
import {
    DungeonFloorEntryService,
    type DungeonLoadRecoveryActions,
} from '../../../core/services/scene/dungeon-floor-entry.service';
import { waitOrSkip } from '../../../core/boot/retry-with-backoff';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../core/scenes/base/scene-load-visit';
import { CutsceneLoadingCueService } from '../../../core/services/scene/cutscene-loading-cue.service';
import { keeperSceneAnimations, warmPortraitsBounded } from './cutscene-assets';
import { cutsceneActorBody, facingMemory, heroBody, liveEntityBody } from './floor-staging';
import type { FloorStage } from './floor-staging';
import Phaser from 'phaser';
import type { GameObjects } from 'phaser';
import { ACQUISITION_CATALOG_VERSION, acquisitionDungeon, acquisitionEligibility, type AcquisitionRunGrant, type AcquisitionSlotGrant, type RunLoadout } from '@singularity/pmd-contracts';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { FANFARE_PATHS } from '../../../shared/config/sfx-paths.config';
import { storyRun } from '../../story/config/story-runs.config';
import { storyQuestClientVariant } from '../../story/config/story-quests';
import { AppEvents, EventBus } from '../../../shared/events';
import type { EventMap } from '../../../shared/events';
import {
    DungeonGenerator,
    floorHasHiddenStairs,
} from '../lib/dungeon-generator/dungeon-generator';
import { DungeonDebugger } from '../lib/dungeon-debugger';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { DungeonPlayer } from '../lib/dungeon-player/dungeon-player';
import { REST_STOP_LINES, type RestWatch } from '../lib/dungeon-player/rest-hold';
import { entityName, who } from '../lib/turn-system/log-ref';
import { isCalmShopkeeper } from '../lib/turn-system/entity-queries';
import { SimpleDungeonRenderer } from '../lib/dungeon-renderer/simple-dungeon-renderer';
import { applyPartyWallBreak, applyWallBreak } from '../lib/wall-break/apply-wall-break';
import { DungeonObjectManager } from '../lib/dungeon-object-manager/dungeon-object-manager';
import { DungeonItemManager } from '../lib/dungeon-item-manager/dungeon-item-manager';
import { DungeonStateManager } from '../lib/dungeon-state';
import { isKeptForLeader } from '../lib/ally-pickup';
import { runFloorLootKey } from '../lib/run-loot-key';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { enableDungeonYSort } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { viewTurnOf } from '../../../shared/lib/pokemon-sprite/view-turn';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { StorySayService } from '../../story/services/story-say.service';
import { HANDBOOK } from '../../../core/services/handbook/handbook';
import { DialogDungeonGeneratorComponent } from '../ui/dialog/dialog-dungeon-generator/dialog-dungeon-generator.component';
import { openSpriteViewer } from '../../dev-tools/services/open-sprite-viewer';
import { inject, signal } from '@angular/core';
import { MenuControllerService } from '../../../core/services/menu/menu-controller.service';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { Scenes } from '../../../shared/enums/scenes';
import type { DungeonGenerationResult } from '../../../shared/types/dungeon-generation';
import { AssetService } from '../../../core/services/asset.service';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../shared/types/grid';
import { allPokemonList, availablePokemon } from '../../../shared/config/pokemon.config';
import { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { DungeonLoaderService, TILESET_STAND_IN, type TilesetChoice } from '../lib/dungeon-renderer/dungeon-loader.service';
import { ITEM_CONFIGS, itemConfigOf } from '../../../shared/types/dungeon-item-types';
import { ParticleLoaderService } from '../lib/particle/particle-loader.service';
import { playParticleEvent } from '../lib/particle/play-particle-event';
import { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import { provideBadgeSheets } from '../lib/badges/badge-sheets';
import { nameplateIfPlaceholder } from '../lib/badges/species-nameplate';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { prepareFaintSpin, startFaintSpin } from '../../../shared/lib/pokemon-sprite/faint-spin';
import { HUD_LOG_COVER_MAX, hudBarFollowOffsetY, hudLogFrameCover } from '../../../shared/lib/rendering/hud-bar-framing';
import { followDungeonLeader } from '../../../shared/lib/rendering/camera-pixel-grid';
import { followRestCenter } from '../../../shared/lib/rendering/follow-handback';
import { roomCameraBounds, sameWorldRect, type WorldRect } from '../../../shared/lib/rendering/room-camera-bounds';
import { arenaFillZoom } from '../lib/boss/boss-arena-framing';
import { isLaterBossFormeId } from '../lib/boss/boss-phases';
import { isLaterBossWaveId } from '../lib/boss/boss-waves';
import { BeamRenderer } from '../lib/sheets/beam-renderer.service';
import {
    emitColumn,
    fadeSpriteForColumn,
    resolveBeamGeometry,
} from '../lib/sheets/column-vfx';
import {
    EntityGrid,
    PlayerEntityAdapter,
    EnemySpawner,
    spawnArtDeadline,
    spawnMovesetFor,
    wildSpotSeed,
    DungeonTurnStore,
    EnemyEntity,
    RemotePeerEntity,
    applyPeerPresenceToMirror,
    megaEvolveMirror,
    captureEnemyCarry,
    createEntityStats,
    createFoeStats,
    createRosterStats,
    setIqSkillsOff,
    reformStats,
    createKecleonStats,
    createOutlawStats,
    outlawLevel,
    addCombatBonus,
    getDefaultMoveset,
    canEnterTile,
    statusTraversal,
    resolveWeatherVerdicts,
    weatherSetterVerdicts,
    hasStatus,
    bellyWarningLevel,
} from '../lib/turn-system';
// Directly, not through the barrel: see the note there (#4924).
import { TurnEngine, type LeaveAnswer } from '../lib/turn-system/turn-engine';
import { applyResumedVitals, entrySaveVitals, resumedFloorClock } from '../lib/run-resume/resumed-vitals';
import { parkedStoryGuest, resumedStoryGuestCarry, resumedStoryGuestRecord } from '../lib/run-resume/parked-story-guest';
import type {
    EntityStats,
    FoeStrength,
    FoeWorth,
    GridPosition,
    LogLine,
    LogParams,
    MapWalkRequest,
    SecondaryTerrainKind,
    WeatherType,
} from '../lib/turn-system';
import {
    captureBoard,
    carriedForme,
    carriedMega,
    isReplicatedEnemyId,
    logLine,
    leaderSwitchRefusalKey,
    repointPartyCarry,
    putInHand,
    statsAfterRebuild,
    switchDungeonLeader,
    townEntryForme,
    drawnSpotSeed,
    wildIllusionGuise,
    impostorGuise,
} from '../lib/turn-system';
import type {
    BoardCarry,
    LeaderSwitchHost,
    PartyCarry,
    SwitchCandidate,
} from '../lib/turn-system';
import type {
    DungeonEntity,
    EnemyCarry,
    HostStrikeRequest,
    HostStrikeTicket,
    PlayerStrike,
    SwingGate,
} from '../lib/turn-system';
import type {
    CombatSheet,
    FloorEventBody,
    FloorIntent,
    PeerDisplacement,
    PeerItemFlight,
    PeerHit,
    PeerSelfEffect,
    PeerStrikeTiming,
    ReplicatedHit,
    StrikeRefusal,
    TrapOutcome,
} from '../../multiplayer/lib/protocol';
import type { HostStrikeOutcome, HostThrowOutcome } from '../../multiplayer/lib/floor-host';
import {
    thrownItemRestingAt,
    type HostThrowRequest,
    type HostThrowSettlement,
    type HostThrowTicket,
    type LocalThrowCue,
} from '../lib/turn-system/item-use-handler';
import {
    bankedLevel,
    bossDropItem,
    firstClearEntrant,
    firstClearItem,
    firstClearLevelCap,
    firstClearRp,
    normalizeMoveLinks,
    pausedPitTeam,
    pitCopyOf as makePitCopy,
    ppAfterTm,
    rankForRp,
    relearnableMoves,
    runCopyMoveLinks,
    teachMoveFromTm,
    type CappedRosterEntry,
} from '../lib/progression';
import { shopTheftRpPenalty } from '../../../shared/lib/rank/rank-engine';
import { canZoomDungeon, getItemDef, isEggItem, POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID } from '../../../shared/config/item-registry';
import { heldBonuses, workingHeldItem } from '../lib/turn-system/held-item-gate';
import { collapseStacks } from '../../../shared/lib/items/item-stacking';
import { indefiniteItem } from '../../../shared/lib/items/indefinite-item';
import { itemNameLine, itemNameText } from '../../../shared/lib/items/item-name';
import { isTradeable } from '../../../shared/lib/items/item-trade';
import { CarriedBag, type CarryOutcome, carryCustodyFor, restoredRunBag, stockDojoBag, stockSeededKit } from './carry-bag';
import { isSeededWeek, seededCopyOf, seededPresetEntry, seededPresetId } from '../lib/seeded-run';
import { seededEndOf } from '../lib/seeded-entry';
import { seededSealBanked, seededSealBefore } from '../lib/seeded-reward-lines';
import { seededOmenArrivalLine } from '../lib/seeded-omen';
import { SeededAttemptsService } from '../services/seeded-attempts.service';
import { SeededInputRecorder } from '../lib/seeded-input-log/seeded-input-recorder';
import { keepSeededLog, keptSeededLog } from '../lib/seeded-input-log/seeded-log-store';
import type { PlayerInput } from '../lib/turn-system/player-input';
import {
    seededWeeklyBest,
    type SeededCheckpoint,
    type SeededResult,
} from '../../../shared/lib/records/seeded-records';
import {
    SeededResultDialogComponent,
    type SeededResultData,
} from '../ui/dialog/seeded-result-dialog/seeded-result-dialog.component';
import {
    DungeonLoadRecovery,
    dungeonEntryKind,
    savedRunIdFor,
    type DungeonEntryKind,
    type DungeonLoadRecoveryHost,
} from './dungeon-load-recovery';
import { allyRevivePrompt } from './ally-revive-prompt';
import { mayFieldLocalAllies } from './coop-allies';
import { resolveHostedStrike, type StrikeIntent } from './host-strike';
import { deliverPrompt } from './deliver-prompt';
import { DUNGEON_FISHING } from '../../../core/services/fishing/dungeon-fishing';
import { FloorFishing, type FloorFishingHost } from './dungeon-fishing';
import { leaveMissionPrompt } from './leave-mission-prompt';
import { confirmStairs } from './stairs-prompt';
import { runMayHaveShortcuts, shortcutAtStairs, storySceneFloors, type ShortcutOffer, type ShortcutWord } from '../lib/rescue-shortcut/rescue-shortcut';
import { askShortcut } from '../ui/dialog/shortcut-dialog/shortcut-dialog.component';
import { PitMiniBoss, type PitMiniBossHost } from './pit-mini-boss';
import { askPitMiniBoss } from './pit-mini-boss-ask';
import {
    tutorialSettlement,
    applyCollapseItemLoss,
    unstickReturnedRows,
    clearMoney,
    initialExpeditionResults,
    missionCredits,
    isRaidKick,
    withItems,
    RAID_KICK_HEADING_KEY,
} from './expedition-settlement';
import { freshSeed, gameplayRng, gameplaySeedForFloor, randInt, resetGameplayRng, seedGameplayRng, withSeededRng } from '../../../shared/lib/util/rng';
import { missionVariantOf, type Mission, type SeededModifierId, type SeededSeal } from '@singularity/pmd-contracts';
import {
    deliveryItemsLeftHome,
    mayStageMissionItem,
    ownsRunMission,
    runMissionsFromPlan,
    runMissionsFromShared,
} from '../../../shared/lib/mission-ledger/run-missions';
import type { DeliveryLeftAt, RunMission } from '../../../shared/lib/mission-ledger/run-missions';
import {
    isRunObjectiveDone,
    unfinishedFloorObjectives,
} from '../../../shared/lib/mission-ledger/run-missions';
import { isTreasureHunt, missionForPickup } from '../../../shared/lib/mission-ledger/mission-status';
import { TreasureHunts } from '../lib/missions/treasure-hunts';
import { JobEvidence } from '../lib/missions/job-evidence';
import { partyFoeWorth, wildFoes, type FloorFoe } from '../lib/party-foe-worth';
import type { PmdMissionDoc, PmdRunPartyMember, PmdRunState, PmdRunStoryGuest } from '../../../core/services/database/database.service';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { darknessForFloor, dungeonName, getDungeonById, missionFloorFor, weatherPoolFor } from '../../../shared/config/dungeon-registry';
import { descentFloorNote } from '../../story/config/story-descents.config';
import { DungeonActionService } from '../services/dungeon-action.service';
import { DungeonFishingSpotService } from '../services/dungeon-fishing-spot.service';
import { UnstuckService } from '../services/unstuck.service';
import { MpEventLogService } from '../../multiplayer/services/mp-event-log.service';
import {
    runUnstuck,
    type UnstuckFloor,
    type UnstuckLeader,
    type UnstuckReport,
} from '../lib/turn-system/unstuck';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { RunResume } from '../services/dungeon-run.service';
import { MusicService, type PlayOptions } from '../../../core/services/music/music.service';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { AmbienceService } from '../../../core/services/ambience/ambience.service';
import { PopulationService } from '../../multiplayer/services/population.service';
import { PickupSfxCue } from '../lib/pickup-sfx-cue';
import { PICKUP_SFX } from '../../../shared/config/pickup-sfx.config';
import { throwSfxFor } from '../../../shared/config/throw-sfx.config';
import { GRAYPATCH_REVEAL_SFX } from '../../../shared/config/graypatch-sfx.config';
import { SHINY_SIGHTING_SFX } from '../config/shiny-sighting-sfx.config';
import { ShinySightings } from '../lib/shiny-sighting';
import { recordShiniesHeard, shinyHeardName } from '../lib/shiny-heard-record';
import { playShinySparkle } from '../lib/shiny-sparkle';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { CutsceneStage } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import type { CutsceneAnimationDecl } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { emitMoveVfx, emitStrikeSfx } from '../lib/turn-system/combat-vfx';
import {
    AttackTimeline,
    aoeHitStaggerMs,
    type ScheduledStrike,
} from '../lib/turn-system/attack-timeline';
import type { MoveVfxHit } from '../lib/turn-system/combat-vfx';
import {
    assignArenaSlots,
    assignSpawnTiles,
    escortSpawnTile,
    nearestStandableTile,
    reservedSpawnTiles,
} from '../../multiplayer/lib/mp-spawn';
import { isGroundAt, spawnRingWalkable, standableNear } from '../lib/party-tiles';
import { heldBackCopy, heldBackVitals, waitingCarry, type HeldBackAlly } from '../lib/held-back';
import { bodyIdOf, memberIdOf, renameHeldBack, renameKey, renameTeamMember, teamByMember } from '../lib/team-ids';
import { bossCrowd, entrantPeers, spawnRankIds } from '../../multiplayer/lib/run-entrants';
import type { EscortLiveState, FloorSimState, ShopDebtEntry } from '../../multiplayer/lib/floor-state';
import { ownDefeat, participantsFor, regularOnlyKill } from '../../multiplayer/lib/floor-state';
import { isEmptyRepair, planEnemyRosterRepair } from '../../multiplayer/lib/enemy-roster';
import type { SharedEnemyRoster } from '../../multiplayer/lib/enemy-roster';
import { mplog, sid } from '../../multiplayer/lib/mp-debug';
import { recallParty } from '../../../shared/lib/net/remembered-party';
import {
    BOSS_BATTLE_BGM,
    MONSTER_HOUSE_BGM,
    bgmForFloor,
} from '../../../shared/config/music-registry';
import {
    applyScreenFlash,
    type ScreenFlashPreset,
} from '../../../shared/lib/rendering/screen-flash';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { ALLY_SPAWN_OFFSETS, DIRECTION_OFFSETS, chebyshev, isAdjacent } from '../../../shared/lib/grid/grid-util';
import { animateItemThrow, itemThrowArcs, itemThrowFlightMs, whirlThrower } from '../lib/item-throw-animation';
import type { ItemThrowVisual } from '../lib/item-throw-animation';
import { animateTrapSpring } from '../lib/trap-spring-animation';
import { animateTrawlGather } from '../lib/trawl-gather-animation';
import { itemThrowPath } from '../lib/turn-system/item-throw-path';
import { bossCutsceneCast } from './boss-cutscene';
import type { BossEncounterState, CutsceneActor } from './boss-cutscene';
import { GraypatchRoom } from './graypatch-room';
import { FloorEncounter } from './floor-encounter';
import { floorExit, storyObjectRoom, storyObjectTiles } from '../lib/story-floor-placement';
import { contentsShinyRoll } from '../lib/floor-contents';
import { floorWildSleepPercent } from '../lib/wild-sleep';
import { STATUS_META } from '../lib/turn-system/status-engine';
import { BADGE_CATEGORY } from '../lib/badges/status-badge-icons';
import type { StoryObjectRoom } from '../lib/story-floor-placement';
import type { FloorActor, FloorEncounterHost } from './floor-encounter';
import { readKeeperConditions, WITNESSED_SKIP_OPTIONS, WITNESSED_SKIP_PROMPT_KEY } from './keeper-scene';
import type { KeeperLine } from './keeper-scene';
import type { FloorEncounterDef } from '../../story/config/story-floor-encounters.config';
import { CHAT_SELF } from '../../multiplayer/lib/chat/chat-protocol';
import { GraypatchWash } from '../../story/lib/graypatch-wash';
import { descentSilence, NO_DESCENT_SILENCE, type DescentSilence } from '../lib/descent-silence';
import {
    WeatherOverlayLayer,
    ensureWeatherTexture,
} from '../lib/weather/weather-overlay';
import { canTarget, cutsSight, DarknessLayer, isVisible } from '../lib/visibility';
import { StoryStateService } from '../../story/services/story-state.service';
import { StoryDirectorService } from '../../story/services/story-director.service';
import { STORY_GUESTS, storyGuestFor, storyGuestLoadAnimations, storyGuestOnFloor, type StoryGuestBeat, type StoryGuestDef } from './story-guests';
import { playStoryGuestBeats, type StoryGuestStage } from './story-guest-staging';
import type { DueStoryBeat } from '../../story/lib/story-director';
import type { StoryMomentKind } from '../../story/lib/campaign';
import { StoryScript } from '../../story/lib/story-script';
import { TranslationService } from '@singularity/ngx-utils';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { ProgressionService } from '../../story/services/progression.service';
import { PartyGoodsService } from '../../../core/services/party-goods/party-goods.service';
import { runLootKey } from '../../../core/services/save/run-loot-round';
import { SaveService } from '../../../core/services/save/save.service';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { withMemberIds } from '../../../core/services/save/member-ids';
import { CraftingService } from '../../../core/services/craft-bench/crafting.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { HomeDeedsService } from '../../home/services/home-deeds.service';
import { haulFor, haulGrantId } from '../../../shared/lib/material-haul/material-haul';
import { SyncService } from '../../../core/services/sync/sync.service';
import { MoveWaitNoticeService } from '../../multiplayer/services/move-wait-notice.service';
import { PitGateWaitService } from '../../multiplayer/services/pit-gate-wait.service';
import { PartyVoteService } from '../../multiplayer/services/party-vote.service';
import { PartySceneWaitService } from '../../multiplayer/services/party-scene-wait.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { DojoSessionService } from '../../multiplayer/services/dojo-session.service';
import type {
    PartyEscapePayload,
    PeerPresence,
    StairsVotePayload,
} from '../../multiplayer/services/party-session.service';
import { isPresenceSlug } from '../../multiplayer/lib/parse';
import {
    shouldFollowEscape,
    partyFooting,
    PartyDropMemory,
    type PartyFooting,
    StrandedDownWatch,
    teammateStillStanding,
} from '../lib/coop-downed-exit';
import { RequestLeaveOffer, type RequestLeaveKind } from '../lib/request-leave-offer';
import { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import type { FloorAdoption, ReplicatedTrap } from '../../multiplayer/services/floor-sync.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL, PIT_ID, pitShinyJoinLevel } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import { DOJO_TRAP_POOL, dojoHeadCount } from '../../../shared/config/dojo/dojo.config';
import type { DojoBout } from '../../../shared/config/dojo/dojo.config';
import { buildDojoArena } from '../lib/dojo/dojo-arena-builder';
import type { DojoArena } from '../lib/dojo/dojo-arena-builder';
import { buildSecretRoom } from '../lib/secret-room/secret-room-builder';
import type { SecretRoom } from '../lib/secret-room/secret-room-builder';
import { buildRestFloor } from '../lib/secret-room/rest-floor-builder';
import {
    arenaCameraRect,
    arenaZoom,
    buildPitMiniArena,
    type ArenaCovers,
    type ArenaOverhead,
    type PitMiniArena,
} from '../lib/boss/pit-mini-arena';
import { exclusiveChamberItems, exclusiveChamberTiles } from '../lib/secret-room/exclusive-chamber';
import { buildSecretBazaar } from '../lib/secret-room/secret-bazaar-builder';
import type { BazaarStallPlacement } from '../lib/secret-room/secret-bazaar-builder';
import {
    DETOUR_WIRE_CODE,
    detourFromWireCode,
    floorHasSealedStairs,
    hiddenStairsDestination,
    sealedChamberShape,
} from '../../../shared/lib/dungeon-detour/dungeon-detour';
import type { DungeonDetour } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { shinyRosterId, type BossMet, type RunMet, type ShinyMet } from '../../../shared/lib/boss-taken/boss-taken';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { bazaarRowsSold, sharedFloorTaken, takenInRoom, withBazaarRowsSold, withTakenInRoom } from '../../../shared/lib/floor-taken/floor-taken';
import type { FloorTaken } from '../../../shared/lib/floor-taken/floor-taken';
import { pitOrderToPark, withPitOrder } from '../../../shared/lib/pit-order/pit-order';
import { applyBazaarOffer, bazaarSheet } from '../lib/secret-bazaar';
import type { BazaarMember, BazaarParty } from '../lib/secret-bazaar';
import { bazaarStall, bazaarWares } from '../config/secret-bazaar.config';
import type { KeeperKind } from '../config/secret-bazaar.config';
import { chamberTreasure } from '../../../shared/lib/items/deposit-box';
import { PitPartyWait } from './pit-party-wait';
import { ShortcutParty, type OwnShortcut } from './shortcut-party';
import { PitRestockCounter } from './pit-restock-counter';
import { PitTutorCounter } from './pit-tutor-counter';
import type { TutorMember } from '../lib/progression/pit-tutor';
import { SecretBazaarDialogComponent } from '../ui/dialog/secret-bazaar-dialog/secret-bazaar-dialog.component';
import { secondaryTerrainFor } from '../config/secondary-terrain.config';
import { applyLevelSync } from '../lib/dojo/level-sync';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { CARRIED_EGG } from '../../../core/services/town-ledger/carried-egg';
import { EggWalk, eggWalkBag } from '../lib/egg-walk/egg-walk';
import type { DojoTicketCredit } from '../../../core/services/town-ledger/town-records.service';
import { sparOutcome } from '../../../shared/lib/records/dojo-tickets';
import { DojoResultsDialogComponent } from '../ui/dialog/dojo-results-dialog/dojo-results-dialog.component';
import type { DojoResultsData } from '../ui/dialog/dojo-results-dialog/dojo-results-dialog.component';
import { ExpeditionResultsDialogComponent } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import type { PmdPitPartyMember } from '../../../core/services/database/database.service';
import {
    handsAtResume,
    hasOwnHand,
    ownHandItems,
    vitalsWithHands,
    vitalsWithoutHands,
    withLiveHands,
    withOwnHand,
    withOwnHands,
} from '../../../core/services/save/parked-hands';
import { createSpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import { createDamageNumber, floatDamageNumber } from '../lib/damage-number';
import { entityRef, translateLine } from '../../../shared/lib/log-line/log-line';
import { PIT_BOSS_SHOUT_KEY, shoutShake } from '../lib/boss/pit-boss-shout';
import { ChatBubbleManager, resolveBubbleAnchor } from '../../multiplayer/lib/chat/chat-bubbles';
import { renderScaleOf } from '../../../shared/lib/canvas-text/device-pixel-canvas';
import { canvasTextScaleOf, cssPxPerGamePx, screenTextSize } from '../../../shared/lib/canvas-text/screen-text-size';
import { chatBubbleAnchor, raisedPoint, type OverheadPoint } from '../../multiplayer/lib/chat/bubble-anchor';
import { TurnClockLayer, visibleTurnClocks } from '../../multiplayer/lib/turn-clock';
import { getEmoteDef } from '../../../shared/config/emotes/emote-registry';
import type { EmoteStage } from '../../multiplayer/lib/chat/emote-stage';
import { createSceneEmoteStage } from '../../multiplayer/lib/emote/scene-emote-stage';
import { ChatService } from '../../multiplayer/services/chat.service';
import { HeldInputService } from '../../../core/services/input/held-input.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { keyName } from '../../../shared/lib/controls-labels/controls-labels';
import { WalkUpPrompt } from '../../../shared/lib/walk-up-prompt/walk-up-prompt';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { deltaToDir, dirToDelta, rotateStepQuarterTurns } from '../../../shared/lib/grid/grid-util';
import { dungeonTalkReach, facedTarget, isStairsSpot, stairsSpot, talkMove, talkSpot } from './dungeon-talk-prompt';
import type { DungeonTalkTarget } from './dungeon-talk-prompt';
import type { BossArena } from '../lib/boss/boss-arena-builder';
import { bossReceiptAsk, isPitReceiptFloor, nextPitReceiptFloor, pitMiniReceiptAsk } from '../lib/boss/boss-receipt';
import { BALANCE, getSecondaryTerrainDensity } from '../../../shared/config/balance.config';
import { cafeMealEffect, parkedCafeMeal } from '../../../shared/lib/cafe-meal/cafe-meal';
import { parkedBerryGuards } from '../../../shared/lib/berry-guards/berry-guards';
import { parkedMoveRankPoints, type MoveRankLedger } from '../lib/progression/move-rank-ledger';
import { CAFE_MEAL_KEYS } from '../../../shared/config/cafe/cafe-meals.config';
import { emotePortraitIcon } from '../../multiplayer/lib/emote/emote-portrait';
import {
    KECLEON_SPECIES,
    KECLEON_SHOPKEEPER_ID,
    isKecleonShopEnemy,
    KECLEON_SPRITE_ID,
    SHOP_CARPET_TEXTURE,
    SHOP_CARPET_TINT,
    isPurpleStall,
} from '../../../shared/config/shops/kecleon-shop.config';
import { commitShopTheft, putBackShopItems } from '../lib/kecleon-shop';
import { NO_FLOOR_BOOSTS } from '../../../shared/lib/items/exclusive-floor-boosts';
import { extraFoeSites, isDoughSeed, layBonusWonderTile, layDoughSeedPiles, layShopWares, sealedStairsSite } from '../lib/floor-dressing';
import { LOOKALIKE_LOG } from '../../../shared/config/lookalike-log.config';
import type { ShopCheckoutChoice } from '../lib/kecleon-shop';
import {
    KecleonCheckoutDialogComponent,
    KecleonSellDialogComponent,
} from '../ui/dialog/kecleon-counter-dialog/kecleon-counter-dialog.component';
import type { KecleonSellOffer } from '../ui/dialog/kecleon-counter-dialog/kecleon-counter-dialog.component';
import {
    TRAP_TEXTURE_LOADS,
    trapBandForDl,
    trapBlocksWayOut,
    trapObjectKey,
    trapPoolForBand,
} from '../../../shared/config/trap-table';
import {
    CUTSCENE_WALK_ANIMATIONS,
    DECOY_ANIMATIONS,
    DUNGEON_ACTOR_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
    animationsForMoves,
} from '../../../shared/config/sprite-animation-sets';
import {
    drawnSpriteId,
    getPMDSpriteInfo,
    getPMDMove,
    pmdGenerations,
    getPMDSpecies,
    iqGroupFor,
    clampIq,
    megaFormeByName,
    battleFormeDisplayName,
} from '../../../shared/lib/pokemon-data';
import {
    drawsMegaArt,
    inBodyForme,
    megaFormeFor,
    spriteVariantFor,
    spriteVariantKey,
} from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { portraitLooksOf } from '../../../shared/lib/portraits/species-portrait';
import { leaderSpeciesName } from '../lib/dungeon-player/leader-species-name';
import type { MegaForme } from '../../../shared/lib/pokemon-data';
import { megaFloorHint, type MegaHintKind, type MegaHintLeader } from '../lib/mega-floor-hint';
import { PeerMegaWatch } from '../lib/peer-mega-watch';
import { MegaGlows, playMegaBurst, type MegaGlowWant, type MegaLookBody } from '../lib/mega-look';
import { GraphicsSettingsService } from '../../../core/services/graphics/graphics-settings.service';
import { pickMissionTile, type MissionTileFloor } from '../lib/missions/mission-tile';
import { outlawRoom, type OutlawRoom } from '../lib/missions/outlaw-room';
import { isPitMiniBossId } from '../lib/pit-mini-boss';
import { missionObjectiveLabel } from '../lib/missions/mission-objective-label';
import { StoryTextDialogComponent } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { StoryTextData, StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { MoveReplaceDialogComponent } from '../ui/dialog/move-replace-dialog/move-replace-dialog.component';
import type { MoveReplaceData } from '../ui/dialog/move-replace-dialog/move-replace-dialog.component';
import { ItemSwapDialogComponent } from '../ui/dialog/item-swap-dialog/item-swap-dialog.component';
import type { ItemSwapData } from '../ui/dialog/item-swap-dialog/item-swap-dialog.component';
import { TrawlPickDialogComponent } from '../ui/dialog/trawl-pick-dialog/trawl-pick-dialog.component';
import type { TrawlPickData } from '../ui/dialog/trawl-pick-dialog/trawl-pick-dialog.component';
import { DatabaseService } from '../../../core/services/database/database.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import type { AcquisitionAnswer } from '../../../core/services/registry/registry.service';
import { askRunGrant } from '../lib/run-grant-retry';
import { runGrantAsk, type RunGrantAsk } from '../lib/run-grant-entry';
import { runItemRows } from '../../../shared/lib/items/run-item-rows';
import { PIT_MINI_BOSS_DRAW, RECRUIT_ASK_MOVES_MAX, type PmdRecruitAsk, type ShinyCoat } from '../../../shared/lib/recruit-ask/recruit-ask';
import { entryOverParked, returnParkedGoods } from '../lib/run-resume/parked-run-guard';
import { acquisitionRefusalKey } from '../../../shared/lib/registry/acquisition-grant';
import { newIdempotencyKey } from '../../../shared/lib/registry/registry-queue';
import { newRecruitId, type RecruitJoin } from '../../../shared/lib/registry/waiting-receipts';
import { RecruitReceiptsService, type ReceiptWanted } from '../../../core/services/registry/recruit-receipts.service';
import { RegisterListService } from '../services/register-list/register-list.service';
import { within } from '../../../shared/lib/util/within';
import { pageVisibleForMs } from '../../../shared/lib/util/page-visible';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { RescueService, rescueCodeFrom, rescueJobIdFrom, rescueJobToMission } from '../services/rescue.service';
import { rescueRewardGone, rescuesToRecheck } from '../lib/rescue-reward/rescue-reward-gone';
import { RescueConfirmService } from '../services/rescue-confirm.service';
import { offerRescueReclaim } from '../services/rescue-reclaim';
import { RescueCodeService } from '../services/rescue-code.service';
import { SosWalletReturnService } from '../services/sos-wallet-return.service';
import { RescueCodeDialogComponent } from '../ui/dialog/rescue-code-dialog/rescue-code-dialog.component';
import {
    RescueOfferDialogComponent,
    type RescueOfferData,
    type RescueOfferResult,
} from '../ui/dialog/rescue-offer-dialog/rescue-offer-dialog.component';
import { askBoardSos } from '../ui/dialog/sos-post-dialog/sos-post-dialog.component';
import { RescueOfferEscrowService, takeOneFromBag } from '../../../core/services/save/rescue-offer-escrow.service';
import type { RescueCodeDialogData } from '../ui/dialog/rescue-code-dialog/rescue-code-dialog.component';
import { TestApiHooks } from '../../dev-tools/services/test-api-hooks.service';
import { firstValueFrom, type Subscription } from 'rxjs';
import type { DialogRef } from '@angular/cdk/dialog';
import type { DojoMatchResult } from '../../multiplayer/lib/dojo-match';
import { SparResultDialogComponent } from '../../multiplayer/ui/dialog/spar-result-dialog/spar-result-dialog.component';
import type {
    SparResultChoice,
    SparResultData,
} from '../../multiplayer/ui/dialog/spar-result-dialog/spar-result-dialog.component';
import { devFlag } from '../../../shared/lib/util/debug-query';
import type { DungeonDevAction, DungeonDevRefusal } from '../services/dungeon-dev-actions';
import { DEV_TOOLS } from '../../../core/services/dev-state/dev-tools';
import { uprightRestZoom } from '../../../core/services/touch-device/upright-layout';
import { UprightLayoutService } from '../../../core/services/touch-device/upright-layout.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { PhoneLayoutService } from '../services/phone-layout/phone-layout.service';
import { BossFloor, type BossFloorHost, type BossGroupMember } from './boss-floor';
import { PartyPresence, dungeonPresenceStatus, isKnownSpecies, type PartyPresenceHost } from './party-presence';
import { FloorWeather, teamWeatherAbilities, type FloorWeatherHost } from './floor-weather';
import { STORY_DIALOG_BACKDROP } from './story-dialog-backdrop';
import { DungeonPointerWalk, pickupTally, pinchingOnCanvas, type PointerWalkHost } from './dungeon-pointer-walk';
import { BufferedActionCancel, bufferedCancelLine } from '../lib/turn-system/buffered-action-cancel';

/**
 * Gold wash over the ordinary Stairs_Down sprite for a revealed hidden
 * staircase (doc 30 §1.3) — the same gold the minimap marks it with, and
 * the reason this needs no second texture off the CDN.
 */
const HIDDEN_STAIRS_TINT = 0xffcc33;
/** The text size every chat bubble on the floor asks for, a Pit boss's shout included. */
const CHAT_BUBBLE_TEXT_WORLD_PX = 8;

/**
 * The sealed staircase's own art and its fallback (doc 30 §1.3.3).
 *
 * `objects/Locked_Stairs.None.png` is a staircase with a padlock drawn on
 * it, so unlike the hidden staircase this one does NOT reuse Stairs_Down —
 * a tint cannot say "you need a Key". The tint is only the 404 path: every
 * object texture load in this scene is tolerant, and a staircase you cannot
 * see at all would be worse than one in the wrong colour.
 */
const SEALED_STAIRS_TEXTURE = 'Locked_Stairs.None';
const SEALED_STAIRS_TINT = 0x8899aa;

/**
 * The stand-in for a peer whose name we never learned. A nested log line,
 * not a string, so "A teammate revived you!" is one sentence in one
 * language (doc 30 §1.7).
 */
const A_TEAMMATE = logLine('dungeon.log.party.a-teammate');

/** A wild our leader beat, as its question to join names it (`DungeonScene.recruitAskOf`). */
type BeatenFoe = Pick<PmdRecruitAsk, 'species' | 'level' | 'moves' | 'spotSeed'> & { position: GridPosition };

/** One of our strikes waiting on the floor host (`DungeonScene.ownStrikes`). */
interface OwnStrike {
    request: HostStrikeRequest;
    /** Our predicted swing on the attack timeline; absent when deferred. */
    swing?: ScheduledStrike;
    /** Where the host swung us, off its answer (`HostStrikeTicket.swungTo`). */
    swungTo?: Direction8;
    /** Ends the attack turn: true once the outcome is drawn, false if lost. */
    settle(landed: boolean): void;
}

/** A host-resolved strike, as it arrives (`FloorSyncService.onStrikeResolved`). */
type ResolvedStrikeEvent = Extract<FloorEventBody, { kind: 'strikeResolved' }>;

/** An item outcome the floor host ordered (`FloorSyncService.onItemUsed`). */
type UsedItemEvent = Extract<FloorEventBody, { kind: 'itemUsed' }>;
type PeerThrewEvent = Extract<FloorEventBody, { kind: 'peerThrew' }>;

/** What a roster write from the floor may change (`SaveService.updateRosterEntry`). */
type RosterPatch = Parameters<SaveService['updateRosterEntry']>[1];

/**
 * A Pit copy's TM, as its roster member agreed to it (`stageRosterTeach`):
 * the moves it had when asked, the moves it will have, and the one forgotten.
 */
interface StagedRosterTeach {
    move: string;
    from: readonly string[];
    moves: string[];
    forgot: string | null;
}

/** What was taken on one floor, as a parked run's row holds it. */
type FloorLedger = Pick<PmdRunState, 'floorNumber' | 'lootedTiles' | 'trapUses'>;

/**
 * Whether the manifest that came back has no art of this Mega's own (#7348).
 * Only a manifest in hand can say so: a load that threw or found nothing is
 * a network fault, not "no sprite drawn yet".
 */
function lacksMegaArt(manager: PokemonSpriteManager, coat: SpriteVariant): boolean {
    const manifest = manager.getManifest();
    return manifest !== null && coat.mega !== undefined
        && !drawsMegaArt(manifest, { mega: coat.mega, shiny: coat.shiny === true });
}

export class DungeonScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);

    /**
     * A CDN path as a URL (`AssetService`), public for the story staging
     * kit: a Keeper scene's painted black (`story-backdrops.ts`) loads on
     * the scene it is handed, as `DistrictScene.assetUrl` does.
     */
    assetUrl(path: string): string {
        return this.assetService.getAssetUrl(path);
    }

    private readonly dialogService = inject(DialogService);
    /** The video preset, for the Mega glow's Low form (`mega-look.ts`). */
    private readonly graphicsSettings = inject(GraphicsSettingsService);
    private readonly storySay = inject(StorySayService);
    private readonly tutorialSkip = inject(TutorialSkipControlsService);
    private readonly journal = inject(HANDBOOK);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly dungeonLoader = inject(DungeonLoaderService);

    background!: GameObjects.Image;
    private objectManager!: DungeonObjectManager;
    private itemManager!: DungeonItemManager;

    /**
     * Break the wall at `at` on this floor: the tiles the renderer drew it
     * from, the renderer (and so the turn engine's walkability) and the
     * store's terrain (`applyWallBreak`), then the floor's items. In a party
     * the break goes to the host as well (`reportWallBreak`), from inside the
     * step's commit, so it is on the wire before the step's own `move`.
     */
    private breakWallAt(at: GridPosition): void {
        const renderer = this.dungeonRenderer;
        const tiles = renderer?.renderedTiles();
        if (!renderer || !tiles) return;
        if (!applyWallBreak({ tiles, renderer, store: this.dungeonTurnStore }, at)) return;
        this.redrawFloorItems();
        if (this.session.isActive()) this.floorSync.reportWallBreak(at);
    }

    /**
     * A wall the party broke, as the floor learned it: a teammate's ordered
     * `wallBroken`, or a snapshot's list (a late joiner, a rejoin, a host
     * change). The wall opens and its buried item comes out onto the ground
     * (`applyPartyWallBreak`); both are no-ops for a wall already open here,
     * our own break's echo included. The host's enemy AI paths over it from
     * here, since walkability is the renderer's data manager.
     */
    private openPartyWalls(walls: readonly GridPosition[]): void {
        const renderer = this.dungeonRenderer;
        const tiles = renderer?.renderedTiles();
        if (!renderer || !tiles) return;
        let changed = false;
        for (const at of walls) {
            const targets = { tiles, renderer, store: this.dungeonTurnStore, items: this.dungeonState };
            if (applyPartyWallBreak(targets, at)) changed = true;
        }
        if (!changed) return;
        this.redrawFloorItems();
    }

    /**
     * Bring the floor's item sprites and the minimap's item markers to the
     * tile state after any item change: the sprites diff against it
     * (`DungeonItemManager.renderItems`), and the minimap is re-read at once
     * rather than at the leader's next step, which a teammate's drop or
     * claim never is. Item sprites are a function of the state; nothing
     * takes one down by tile, or an item could show that the minimap and
     * pickup (both reading the state) know nothing of (Discord report,
     * 2026-12-07; `floor-item-sprites.spec.ts`).
     */
    private redrawFloorItems(): void {
        this.itemManager?.renderItems(this.dungeonState.getItemLocations());
        this.turnEngine?.refreshMinimap();
    }

    /** Dev-only tile-grid overlay — created only behind the debug-tools gate. */
    private dungeonDebugger?: DungeonDebugger;
    private dungeonGenerationResult!: DungeonGenerationResult;
    private dungeonRenderer!: SimpleDungeonRenderer;
    private player?: DungeonPlayer;

    shopCheckoutInputDiagnostics(target?: { x: number; y: number }) {
        return {
            player: this.player?.shopCheckoutInputDiagnostics(target) ?? null,
            inputOwners: {
                floorEntry: this.floorEntry.card() !== null,
                groundMenu: this.dungeonTurnStore.groundMenuOpen(),
                moveWheel: this.dungeonTurnStore.moveWheelOpen(),
                dialog: this.dialogService.hasOpenDialogs(), chat: this.chat.inputCaptured(),
            },
        };
    }

    private pokemonManagers = new Map<string, PokemonSpriteManager>();
    /**
     * The managers this scene CONSTRUCTED (the onPreload manifest prefetch),
     * as opposed to the ones `PokemonLoaderService` handed it and still
     * owns. Only ours are ours to destroy on the next visit.
     */
    private ownedManagers: PokemonSpriteManager[] = [];
    /**
     * The leader's padded DEX number: who it is, as an ally's `pokemonId` is.
     * A leader switch, its coat and its portrait go by it. What it is drawn
     * as is `drawnSpriteId` of it, asked at each load, because a species with
     * no sprite (Tranquill) is drawn as the Substitute doll.
     */
    private currentPokemonId = '0001'; // Bulbasaur
    /**
     * The manager the leader is DRAWN with — its own coat (shiny, mega).
     * Every rebuild of the leader's sprite (a floor advance, the boss floor,
     * a dungeon switch) builds from this, never from `pokemonManagers`: that
     * map holds base coats only, so a shiny or mega leader is not in it at
     * all (#555), and the old read handed the new floor's player an
     * undefined manager — the floor-2 crash (owner report 2026-09-30).
     * Set wherever a leader's sprite is built: `onCreate`,
     * `rebuildLeaderSprite`, `megaEvolveLeader`, `redrawLeaderCoat`, each
     * through `holdLeaderSprite`, which records the coat beside it.
     */
    private leaderManager?: PokemonSpriteManager;
    /**
     * The coat `leaderManager` was asked for (`spriteVariantKey` of
     * `leaderSpriteVariant()` at the time), or undefined before the first
     * leader sprite. `initTurnSystem` compares it with the coat the body it
     * just built wants (`matchLeaderCoat`), so a sprite held across a
     * rebuild can never show a forme the body is not in.
     */
    private leaderCoatKey?: string;

    private particleLoader = inject(ParticleLoaderService);
    private sheetLoader = inject(SheetLoaderService);
    private beamRenderer = inject(BeamRenderer);
    private readonly dungeonTurnStore = inject(DungeonTurnStore);
    private readonly dungeonActionService = inject(DungeonActionService);
    private readonly dungeonFishing = inject(DUNGEON_FISHING);
    private readonly fishingSpot = inject(DungeonFishingSpotService);
    private readonly run = inject(DungeonRunService);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly saveService = inject(SaveService);
    private readonly rosterIdentity = inject(RosterIdentityService);
    /** Stops hearing the register's new ids (`followRosterIds`). */
    private rosterIds?: Subscription;
    private readonly partyGoods = inject(PartyGoodsService);
    private readonly appearance = inject(AppearanceService);
    private releaseAppearance?: () => void;
    private readonly grants = inject(ItemGrantService);
    /** The player's Egg, walked while a bag this run answers for holds it (`eggWalkBag`). */
    private readonly carriedEgg = inject(CARRIED_EGG);
    /** This run's Egg walk: built at a fresh entry, written at each floor change and the run's end. */
    private eggWalk?: EggWalk;
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly crafting = inject(CraftingService);
    private readonly syncService = inject(SyncService);
    private readonly session = inject(PartySessionService);
    /** The fighters a spar's start froze (`sealedSeat`, doc 62 §10.6 lane 6). */
    private readonly dojo = inject(DojoSessionService);
    private readonly floorSync = inject(FloorSyncService);
    private readonly partyVote = inject(PartyVoteService);
    private readonly sceneWait = inject(PartySceneWaitService);
    private readonly db = inject(DatabaseService);
    private readonly reloadPage = inject(PAGE_RELOAD);
    private readonly unstuck = inject(UnstuckService);
    private readonly eventLog = inject(MpEventLogService);
    /** Takes this scene's Unstuck runner back down (`onShutdown`). */
    private unregisterUnstuck?: () => void;
    /**
     * An Unstuck resync is adopting the host's floor. Unstuck never moves
     * the character, so the cold-join step off a shared tile is skipped
     * for it (`adoptSharedFloor`).
     */
    private unstuckResyncing = false;
    /**
     * The engine whose floor already spent its one automatic resync
     * (`recoverFromDesync`): a second desync on the same floor asks the
     * player instead. Keyed on the engine because one is built per floor.
     */
    private desyncResyncedEngine?: TurnEngine;
    /** The rejoin offer is up (`offerDesyncRejoin`); never two at once. */
    private desyncRejoinOpen = false;
    private readonly auth = inject(PmdAuthService);
    private readonly rescue = inject(RescueService);
    private readonly rescueCodes = inject(RescueCodeService);
    private readonly sosWallet = inject(SosWalletReturnService);
    private readonly rescueConfirm = inject(RescueConfirmService);
    private readonly rescueOffers = inject(RescueOfferEscrowService);
    private readonly testApi = inject(TestApiHooks);
    private readonly debugTools = inject(DEV_TOOLS);
    private readonly uprightLayout = inject(UprightLayoutService);
    /**
     * True from RETURN_TO_HUB until the settlement's results are up (or it
     * returned without any). The settlement awaits its save writes, and on a
     * slow machine that outlasted the scene ledger replay's quiet window: the
     * replay put the real save back and left the floor under a settlement
     * still running, whose results then opened over the square and held the
     * walker (the deploy runner, 2026-11-30). The replay reads this and waits.
     */
    private _settlingRun = false;
    get settlingRun(): boolean {
        return this._settlingRun;
    }
    /** Which of this save's runs on its seed this one is (`settleLootRound`). */
    private runLootRound = 1;

    /** A scene ledger replay's parked save: its boss outro is reached by `defeatAll` (see `devAction`). */
    private readonly parkedSave = inject(StoryDevStateService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly seededAttempts = inject(SeededAttemptsService);
    /**
     * A recorded seeded attempt's input log (doc 87 §5.3, SR-6), across its
     * floors: the scene is reused for every floor, the engine is not.
     */
    private seededRecorder: SeededInputRecorder | null = null;
    /**
     * The deepest seal the week's rewarded attempt has been told it banked
     * (doc 87 §10.2), and whose attempt that is. Null in any other run.
     */
    private seededSeals: { readonly attemptKey: string; banked: SeededSeal } | null = null;
    /** This entry picked a seeded attempt up from its record (a reload): its first floor is a resume. */
    private seededResumedEntry = false;
    private readonly musicService = inject(MusicService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly phoneLayout = inject(PhoneLayoutService);
    private readonly battleSfx = inject(BattleSfxService);
    /** The place's ambient bed: a Keeper scene's `ambience` (`KeeperSceneSpec`). */
    private readonly placeSound = inject(AmbienceService);
    /** Players playing now: the sky of wells' online pulses (`BossFloorHost.population`). */
    private readonly population = inject(PopulationService);
    /** The pickup sound: ours, an ally's Pickup, a teammate's (once each). */
    private readonly pickupSfx = new PickupSfxCue(sound =>
        void this.battleSfx.play(sound.key, { volume: sound.volume }),
    );
    private readonly portraitLoader = inject(PortraitLoaderService);
    /** "Loading scene…" while a boss cutscene waits on its assets. */
    private readonly cutsceneCue = inject(CutsceneLoadingCueService);
    private readonly storyState = inject(StoryStateService);
    private readonly storyDirector = inject(StoryDirectorService);
    private readonly guildRegistry = inject(RegistryService);
    private readonly recruitReceipts = inject(RecruitReceiptsService);
    private readonly registerList = inject(RegisterListService);
    private readonly trans = inject(TranslationService);
    /** The pack's word for a bare key, for `dungeonName`. */
    private readonly nameText = (key: string): string => String(this.trans.instant(key));

    private readonly chat = inject(ChatService);
    private readonly heldInput = inject(HeldInputService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly moveWaitNotice = inject(MoveWaitNoticeService);
    private readonly pitGate = inject(PitGateWaitService);
    private readonly inputBindings = inject(InputBindingsService);
    private readonly talkAnnouncer = inject(LiveAnnouncer);
    /** A Monster House is live and owns the BGM (doc 30 §1.7). */
    private monsterHouseAmbush = false;
    /** How many of this ambush's wave have been dropped in — their stagger. */
    private monsterHouseDropIndex = 0;
    /** The wave is still loading its sprites: the room is empty, not clear. */
    private monsterHousePouring = false;
    /** `time.now` when the ambush began — the puppet's grace window. */
    private monsterHouseAmbushAt = 0;
    /** The floor `buildDungeon` last laid out — what the entry card names. */
    private builtFloorNumber = 1;
    /**
     * The floor being built is the one the party is setting off onto — this
     * visit's first, on a live start rather than a join in progress. Spawn
     * ranks count the whole party there and only the run's entrants after
     * it (`spawnRankIds`). Set per visit: the scene instance is reused.
     */
    private openingFloor = true;
    private readonly floorEntry = inject(DungeonFloorEntryService);
    /** Each floor lifts the loading curtain once it is staged (`revealFloor`), not `create`. */
    protected override readonly liftsOwnCurtain = true;
    private lastReportedPos = { x: -1, y: -1 };
    /** Revives already sent / fallen-teammate hints shown (per floor). */
    private revivesSent = new Set<string>();
    /** Down with nobody left standing to come back for us (doc 10 §5). */
    private readonly strandedWatch = new StrandedDownWatch();
    /** Teammates who dropped while standing, held for (doc 10 §5, rule 3). Per run, never per floor. */
    private readonly partyDrops = new PartyDropMemory();
    /**
     * "Leave the dungeon?" after a finished request (owner 2026-12-10).
     * Lazy, like `foundMissionItems`: the scene specs build the scene with
     * `Object.create`, which runs no field initializer.
     */
    private requestLeaveOffer?: RequestLeaveOffer;
    private get requestLeave(): RequestLeaveOffer {
        return (this.requestLeaveOffer ??= new RequestLeaveOffer());
    }
    /** The open question's own close, to take it away when the run ends under it. */
    private requestLeaveClose?: () => void;
    /** This run ended on the request question's Leave: its results say so. */
    private leftAfterRequest = false;
    /**
     * The rescues of this run found with their reward item gone at a stairs
     * (`recheckRescueReward`), by mission id, so each is said once.
     */
    private rescueRewardChecked?: { runId: string; gone: Set<string> };
    private fallenHinted = new Set<string>();
    /**
     * Seeds spent on a revive the host has not answered yet: body peer id →
     * the item key to put back if it refuses (doc 10 §5). Cleared by
     * `peerRevived` (it worked), or refunded by `reviveRejected`, by a
     * verdict-less retirement that leaves the body down, or by the floor
     * ending first (`refundRevive`).
     */
    private pendingRevives = new Map<string, string>();
    /** Sprite-less teammate grid mirrors (doc 10 §2), keyed by peer id. */
    private peerMirrors = new Map<string, RemotePeerEntity>();
    /**
     * Enemies a `strikeResolved` already logged as fainted (`landStrikeHit`),
     * and when (scene time) that hit lands: the faint waits for it.
     */
    private strikeFaints = new Map<string, number>();
    /**
     * Our strikes the floor host has not answered yet (doc 55 §4.4), by seq:
     * the swing we predicted for each, and how to finish its turn.
     */
    private readonly ownStrikes = new Map<number, OwnStrike>();
    /**
     * Our throws the floor host has not answered yet (doc 55 ticket 8), by
     * seq: how to finish each one's turn.
     */
    private readonly ownThrows = new Map<number, (settled: HostThrowSettlement) => void>();
    /**
     * Teammates' thrown items reported on the floor before their flight
     * landed HERE, by tile (`landPeerDrop`): each is put down at the landing,
     * unless somebody snatched it or a ledger sync settled it first.
     */
    private readonly dropsInFlight = new Map<string, { cancelled: boolean }>();
    private sparResultDialog?: DialogRef<SparResultChoice, SparResultDialogComponent>;
    /** Seeded (pre-rank-offset) spawn tile — MP peer-roster seeding needs it. */
    private mpSeededSpawn: { x: number; y: number } | null = null;
    /**
     * The forme the leader Mega Evolved into this run (`megaEvolveLeader`),
     * or undefined. THE one answer to "is the leader Mega": the body is
     * built from it (`resolveLeaderMega`: stats, types, ability, and
     * `megaForme`, which the combat sheet and presence send) and the sprite
     * is drawn from it (`leaderSpriteVariant`). It rides across floor
     * rebuilds; a new scene visit (a fresh run, a resumed parked run) and
     * the stone coming off clear it (player report 2026-12-04: a re-entered
     * dungeon drew the last run's Mega sprite over a base-forme body,
     * because the coat was read before the reset). A Mega is its member's
     * for the expedition (owner, 2026-12-20): a leader switch hands the old
     * leader's to it as an ally (`PartyCarry.megaForme`) and sets this from
     * the promoted member's carry (`carriedMega`), Mega or not.
     */
    private leaderMega?: MegaForme;
    /**
     * The forme a move switched the leader into this run (Relic Song:
     * 'Meloetta-Pirouette'), or undefined for its base forme. The body is
     * built in it (`resolveLeaderForme`: `formeSpecies` and the stats a
     * fresh build starts from) and the sprite drawn in it
     * (`leaderSpriteVariant`). Like `leaderMega` it rides across floor
     * rebuilds; a new scene visit or a fresh run sets it back to the forme
     * chosen in town (`townEntryForme`, the roster's `forme`); unlike a
     * Mega it is the member's own, so a leader switch takes the promoted
     * member's (`PartyCarry.formeSpecies`) and the old leader keeps its own
     * as an ally. A battle state: a switch mid-run is never written to
     * the roster.
     */
    private leaderForme?: string;
    /**
     * The coat a Spinda leader the sprite viewer swapped in wears ("Use as
     * leader", dev only): the variant and the spot seed picked there. It
     * wins over the roster entry's own coat (`leaderSpriteVariant`) while the
     * leader is that species, floor after floor. The next swap, a leader
     * switch and a new visit drop it. Never saved, never sent.
     */
    private devLeaderCoat?: { pokemonId: string; coat: SpriteVariant };
    /** The Mega Evolution hints this run already gave (`megaFloorHint`; reset on a fresh run). */
    private readonly megaHintsShown = new Set<MegaHintKind>();
    /** Teammates' Megas as presence last showed them, so one that ends is told here too. */
    private peerMegaWatchState?: PeerMegaWatch;
    private get peerMegaWatch(): PeerMegaWatch {
        return (this.peerMegaWatchState ??= new PeerMegaWatch());
    }
    /** The Mega glows on this floor (`mega-look.ts`), behind `BALANCE.megaLook.enabled`. */
    private megaGlowsState?: MegaGlows;
    /** Consecutive ticks our sprite disagreed with the shared state. */
    private selfDriftStrikes = 0;
    /** Last locally committed step — self-drift checks wait out the echo. */
    private lastMoveCommitAt = 0;
    /** Host: last enemy HP broadcast per id — our strikes and onRoundCompleted diff against it. */
    private lastEnemyHpSync = new Map<string, number>();
    /**
     * Completions reached between two floors' ledgers (an escort's arrival, a
     * treasure carried off), reported after the next one starts.
     */
    private pendingEscortCompletions: string[] = [];
    /** Scene time the last host-resolved action's lines print here (`noteStrikeLog`). */
    private strikeLogAt?: number;
    /** Puppet: consecutive drift ticks per enemy before the resync snap. */
    private enemyDriftStrikes = new Map<string, number>();
    /**
     * Enemy ids whose body is loading right now (`placeSharedEnemy`). The
     * `enemyReinforced` event and the roster repair both ask for the same
     * body, and the second must not build a twin while the first awaits.
     */
    private readonly enemyBodiesLoading = new Set<string>();
    /** Enemy id → when a body that failed to load may be asked for again. */
    private readonly enemyBodyRetryAt = new Map<string, number>();
    /** One roster repair at a time; the next tick re-plans the rest. */
    private enemyRepairRunning = false;
    /** Puppet: shared escort position drift before the resync snap. */
    private escortDriftStrikes = new Map<string, number>();
    private escortsLoading = new WeakMap<EntityGrid, Map<string, Promise<void>>>();
    /**
     * Enemies whose EXP this client has already banked — our own kills
     * (paid by the engine's local award) and teammates' kills we took a cut
     * of. A defeat reaches us twice on purpose: once as the ordered event,
     * again in any host snapshot that lists it, and the second one must not
     * pay us a second time.
     */
    private creditedDefeats = new Set<string>();
    /**
     * Our own ordered kills whose recruit roll and Collector box were
     * settled (`ownOrderedKill`): a second delivery of the same
     * `enemyDefeated` must not roll again.
     */
    private ownKillsSettled = new Set<string>();
    /**
     * Teammates' strikes on this screen's clock (doc 51 §2): each swing,
     * its particles and sound, and the damage numbers and faints it causes,
     * at the attacker's offsets from the moment the swing starts here.
     */
    private readonly attackTimeline = new AttackTimeline(
        {
            now: () => this.time.now,
            after: (delayMs, run) => this.time.delayedCall(delayMs, run),
        },
        BALANCE.peerStrikeMaxLagMs,
    );
    /**
     * Enemies a teammate felled, off the board already and waiting for the
     * strike that did it to land here before they faint. The damage number
     * that lands with it finds its body here.
     */
    private readonly faintingEnemies = new Map<string, DungeonEntity>();

    /** Last published leader level, including levels gained from items. */
    private lastCueLevel?: number;

    /** Chat bubbles over the local player + same-floor ghosts (doc 23 §2). */
    private chatBubbles?: ChatBubbleManager;
    /** Co-op turn countdowns over waited-on players ('self' | peerId). */
    private turnClocks?: TurnClockLayer;
    /** Performs the three emote kinds over the same speakers (doc 23 §11). */
    private emoteStage?: EmoteStage;
    /** Lazy shared stage for cutscene-only sprites (one spawn ritual). */
    private cutsceneStage?: CutsceneStage;
    /** True while OUR boss intro plays — live ghosts hide behind stand-ins. */
    private bossIntroActive = false;
    /**
     * True while ANY scripted cutscene owns our input (boss intro or outro).
     * The round auto-pass reads it: a watcher who is also in combat range
     * counts as engaged, so without passing they'd hold the party's round
     * until the 60s AFK backstop — every round, for the whole cutscene.
     *
     * Writing it also mirrors it into `DungeonTurnStore.cutsceneActive`,
     * which is how the screen-space chat widget knows to get out of the way
     * (doc 23 §4). A getter/setter rather than N call sites: the four places
     * that flip this are already paired try/finally, and a fifth one that
     * forgot the mirror would read as "chat sat over the boss intro again".
     */
    private _cutsceneActive = false;
    private get cutsceneActive(): boolean {
        return this._cutsceneActive;
    }

    private set cutsceneActive(active: boolean) {
        this._cutsceneActive = active;
        this.dungeonTurnStore.setCutsceneActive(active);
    }

    /** The saved roster leader driving species/level/xp/moves this run. */
    private leaderEntry?: PmdRosterEntry;
    /** Pit-resume copy snapshot, captured pre-consume (see onPreload). */
    private pitResumeParty: RunResume['pitParty'] | null = null;
    /**
     * The first-clear level cap (doc 02 §3.1), latched once per scene entry
     * from THIS client's clear record and the party host's; null = none. Latched rather than read
     * live because the clear is recorded while the capped run is closing.
     * Every party body over it enters as `firstClearEntrant`'s copy.
     */
    private firstClearCap: number | null = null;
    /** Roster entries backing the active allies, by the id each one's body stands under (`team-ids.ts`). */
    private allyRoster = new Map<string, PmdRosterEntry>();
    /**
     * What a TM spent on a Pit copy teaches the roster member it copies,
     * by roster id: asked before the disc goes (`stageRosterTeach`),
     * written once it has (`persistPitTaughtMove`).
     */
    private readonly stagedRosterTeach = new Map<string, StagedRosterTeach>();
    /**
     * Quicksaved party vitals to re-apply after spawn (doc 09 §1 resume);
     * `rescued` when another team rescued the run (`RunResume.rescued`).
     * `storyGuest` is the guest the resume stands with (bug #7010), for the
     * entry save, which runs before the guest has spawned.
     */
    private pendingVitalsRestore: {
        party: PmdRunPartyMember[];
        rescued: boolean;
        storyGuest?: PmdRunStoryGuest | null;
    } | null = null;
    /**
     * Active wait-for-party stair vote (doc 10 §3), null outside a window.
     * `endsAt` is when OUR copy of its timer fires (`Date.now()` clock), for
     * the stairs prompt's countdown.
     */
    private stairsVote: {
        floor: number;
        ready: Set<string>;
        endsAt: number;
        timer?: ReturnType<typeof setTimeout>;
    } | null = null;
    /**
     * The open question about leaving the floor (the stairs prompt, the
     * detours' offers, "leave anyway?"), at most one: the engine asks one at
     * a time. Held so the floor can take it away (ticket
     * stairs-prompt-party): nothing else closes a dialog on a floor change,
     * and an answer given after the party left would act on the NEXT floor.
     * `floorBuild` is the build it was asked on (`leavingQuestionBuild`).
     */
    private leavingQuestion: {
        readonly ref: { close(answer?: boolean): void };
        readonly floorBuild: number;
        withdrawn: boolean;
    } | null = null;
    /**
     * Counts the floor teardowns (`cleanupTurnSystem`): a question about
     * leaving answered under an older count is dropped.
     */
    private leavingQuestionBuild = 0;
    /**
     * The shortcut just taken at the stairs of floor `from` (doc 105), held
     * between that answer and `advanceFloor`. It goes with any question about
     * leaving that is taken away, and with the floor.
     */
    private shortcutPending?: { readonly from: number; readonly landing: number };
    /**
     * True while WE personally stand on the stairs waiting for the party
     * (doc 10 §5, 2026-07-15). We're done with the floor: off the combat
     * grid (untargetable), auto-waiting rounds — enemies can't chip us for
     * the whole vote window anymore.
     */
    private waitingAtStairs = false;
    /**
     * One object per visit of this scene, replaced at `onInit` and at
     * `onShutdown`. A floor advance holds the one it started under across
     * its fade: a scene shut down (or restarted) while it waited is no
     * longer that visit, and the advance stops (PMD-ONLINE 7878969271).
     */
    private sceneVisit = {};
    /** This visit's bus handlers are wired (`wireEventHandlers`). */
    private eventHandlersWired = false;
    /**
     * How this visit's run came in (`dungeon-load-recovery.ts`), read in
     * `onPreload` before the resume is consumed: what Return to town does
     * when the entry build fails.
     */
    private loadEntryKind: DungeonEntryKind = 'fresh';
    /** The kind Try again carries into the visit it restarts (`DungeonLoadRecovery.retry`). */
    private retryEntryKind?: DungeonEntryKind;
    /** Ally stats carried across floor rebuilds (fainted allies drop out). */
    private allyCarry = new Map<string, PartyCarry>();
    /** Allies on the run with no body on this floor, by entity id (`holdBack`). */
    private heldBack?: Map<string, HeldBackAlly>;
    /**
     * A party floor's escort clients whose sprite would not load here. The
     * shared ledger still lists them (`floorEscortSnapshots`), so nobody's
     * client loses one: a guest's copy is built again off the host's state,
     * and all of them walk on to the next floor.
     */
    private bodilessEscorts?: EscortLiveState[];
    /**
     * Opens the shared floor on a floor that was built solo
     * (`handEscortToParty`). Absent on one built in a party, whose build
     * opened it, and once it has run.
     */
    private openPartyFloor?: () => void;

    /** The HUD bar's cover while it was last open (`hudBarFramingCover`). */
    private hudBarOpenCover = 0;
    /** `hudLogFramingCover`'s, likewise. */
    private hudLogOpenCover = 0;
    /** The HP bar's, likewise (`arenaCovers`). */
    private hudTopOpenCover = 0;
    /** The camera of the mini boss's arena being stood in: how long its shout has to fit, how tall it is, and the zoom's ease. */
    private arenaView?: { shoutUntil: number; head?: number; ease?: { from: number; to: number; at: number } };
    /** The Pit boss whose shout is up, for the bubble that follows it. */
    private shouter?: { key: string; sprite: () => Phaser.GameObjects.Sprite | null };
    private bossArena?: BossArena;
    private bossBackdrop?: BossArenaBackdrop;

    /** Snapshot the live owner and rendered leader without returning Phaser objects. */
    bossArenaAmbienceObservation() {
        const backdrop = this.bossBackdrop?.observation();
        if (!backdrop) return null;
        const sprite = this.player?.sprite;
        const actors = sprite ? [{ name: sprite.name, x: sprite.x, y: sprite.y,
            scaleX: sprite.scaleX, scaleY: sprite.scaleY, depth: sprite.depth, visible: sprite.visible, crop: null }] : [];
        return { ...backdrop, actors };
    }
    /** The Marowak Dojo's symmetric mat while a bout plays (dojo-config). */
    private dojoArena?: DojoArena;
    /**
     * The fighter walked off a solo maze (Rest) rather than being beaten.
     * A forfeit reads as a defeat on screen but pays no loss ticket — see
     * `finishDojoBout`. Cleared there, the bout's one exit.
     */
    private dojoWalkedOut = false;
    /**
     * `seed:game` of the last spar game this client was paid for, so a
     * repeated `matchEnded` callback can never pay the same game twice.
     */
    private sparPaidGame: string | null = null;
    /**
     * The hand-built detour floor while it plays (doc 30 §1.3) — the
     * treasure room, the Secret Bazaar or a sealed chamber; all three are
     * one rectangular room with an exit staircase, so all three are a
     * `SecretRoom`. Set on the build, cleared when its exit staircase
     * advances the run. A Pit rest floor (doc 97 §2) is one too, on a floor
     * number of its own (`onRestFloor`), and so is a mini boss's arena
     * (`onMiniBossFloor`).
     */
    private secretRoom?: SecretRoom;
    /**
     * What was taken on the last built floor, kept while the team stands in
     * a room no resume builds: a detour, or the boss arena. A run parked in
     * either comes back on the floor before it, so that floor's ledger is
     * the one to park (`parkedRow`). Absent on every other floor. Static,
     * and off the instance, as `treasures` is.
     */
    private static readonly floorBehind = new WeakMap<DungeonScene, FloorLedger>();
    /** The camera bounds `frameBoundedRoom` last set; absent while unbounded. */
    private detourRoomBounds?: WorldRect;
    /**
     * This run's acquisition run (doc 28 §3.1.9 step 1), asked in the
     * background on the run's fresh entry and tagged with the run instance
     * it was asked for. `grant` stays null until a grant lands, and for good
     * after a miss (kept in `missed`): a recruit offered before then is
     * local, as one offered offline is. Lives on the scene, not the save: a
     * resume opens a run of its own (§3.1.4), under the number the parked
     * run keeps (`DungeonRunService.numberKey`).
     */
    private acquisitionRun: {
        runId: string;
        /** As it was asked: a receipt that has no key for it yet asks it again. */
        ask: RunGrantAsk;
        grant: AcquisitionRunGrant | null;
        missed?: AcquisitionAnswer<AcquisitionRunGrant>;
    } | null = null;
    /** Refusal lines already put in this run's log, so a cap says so once. */
    private acquisitionRefusalsSaid = new Set<string>();
    /**
     * The bag this run instance carried in, as its run grant sends it
     * (`runGrantAsk`, #6247): what a Rest and leave counts its loot from.
     * Kept for a run that asks no grant too (the Pit, a raid, a story run),
     * whose Rest uploads its bag all the same. Null before the first floor.
     */
    private carriedInLoadout: RunLoadout | null = null;
    /** The Pit relearner's counter on a rest floor (doc 97 §3), built on the first walk up to him. */
    private pitTutor?: PitTutorCounter;
    /** Kangaskhan's restock there (doc 104 §6), built on the first walk up to her. */
    private pitRestock?: PitRestockCounter;
    /** The party waiting for an open move decision (doc 97 §5.1), once this scene needs it (`moveWait`). */
    private pitWait?: PitPartyWait;
    /** The party being asked about a shortcut (doc 105 §7), once this scene needs it (`shortcutQuestion`). */
    private partyShortcut?: ShortcutParty;
    /** The bazaar's keepers while one is the detour (doc 30 §1.3.2), or a rest floor's one or two. */
    private bazaarStalls: BazaarStallPlacement[] = [];
    /** Stall keeper sprites, torn down with the floor. */
    private bazaarStallSprites: { destroy(): void }[] = [];
    /**
     * WHICH detour the next floor build is, if any. Latched between
     * accepting the offer (or a teammate's vote proposal carrying it) and
     * `advanceFloor`, so the party enters the detour together or not at all.
     *
     * A kind rather than three booleans: every destination shares the whole
     * machinery and differs by one builder call (`secret-room/
     * dungeon-detour.ts`).
     */
    private detourPending?: DungeonDetour;
    /** The detour room this build is (its wire code), 0 the floor itself: they share a number (`PartyExit.from`). */
    private exitPlace = 0;
    /**
     * Intro (cutscene or classic) already shown for this boss-floor visit.
     * Mid-fight rebuilds (leader-faint cascade → switchPokemon) must NOT
     * replay it or respawn fresh bosses.
     */
    private bossIntroDone = false;
    /** Built on first use — see `bossFloor`. */
    private bossFloorController?: BossFloor;

    /**
     * The boss floor (`boss-floor.ts`, doc 03 §1). Lazy rather than built in
     * the constructor, so a stand-in made with `Object.create(DungeonScene
     * .prototype)` gets a real controller over its own fields — which is how
     * the specs reach it.
     */
    private get bossFloor(): BossFloor {
        return (this.bossFloorController ??= new BossFloor(DungeonScene.bossFloorHost(this)));
    }

    /** Built on first use — see `floorEncounter`. */
    private floorEncounterController?: FloorEncounter;

    /**
     * Mid-run story encounters (`floor-encounter.ts`, doc 70 §8.1): lazy for
     * the same reason as `bossFloor`.
     */
    private get floorEncounter(): FloorEncounter {
        return (this.floorEncounterController ??= new FloorEncounter(DungeonScene.floorEncounterHost(this)));
    }

    /** Built by the first floor one guards — see `pit-mini-boss.ts` (doc 103 §2). */
    private pitMiniBoss?: PitMiniBoss;

    /** Built on first use — see `floorWeather`. */
    private floorWeatherController?: FloorWeather;

    /**
     * The bag this run carried in, until a saved run or the settlement holds
     * it (#6007). Made by the first carry: with none made, nothing left home.
     */
    private carriedBagCustody?: CarriedBag;
    private get carriedBag(): CarriedBag {
        return (this.carriedBagCustody ??= new CarriedBag({
            giveBack: (rows, returnId) => this.saveService.returnLootToBag(rows, `carry:${returnId}`),
            report: (where, error) => this.crashReports.reportRejection(where)(error),
        }));
    }

    /**
     * The floor's weather on arrival, and in a party on every screen
     * (`floor-weather.ts`): lazy for the same reason as `bossFloor`.
     */
    private get floorWeather(): FloorWeather {
        return (this.floorWeatherController ??= new FloorWeather(DungeonScene.floorWeatherHost(this)));
    }

    /** What the floor's weather borrows: live reads, as `bossFloorHost`. */
    private static floorWeatherHost(scene: DungeonScene): FloorWeatherHost {
        return {
            store: scene.dungeonTurnStore,
            // A rest floor has no weather, so no teammate's ability brings any
            party: () => (scene.session.isActive() && !scene.onRestFloor() ? scene.floorSync : null),
            boardVerdicts: () => scene.floorWeatherBoardVerdicts(),
        };
    }

    /** Built on first use: see `floorFishing`. */
    private floorFishingController?: FloorFishing;

    /**
     * Fishing in the floor's water (`dungeon-fishing.ts`, doc 27 §2.3): lazy
     * for the same reason as `bossFloor`.
     */
    private get floorFishing(): FloorFishing {
        return (this.floorFishingController ??= new FloorFishing(DungeonScene.floorFishingHost(this)));
    }

    /** What fishing borrows: live reads, as `bossFloorHost`. */
    private static floorFishingHost(scene: DungeonScene): FloorFishingHost {
        return {
            fishing: scene.dungeonFishing,
            run: {
                isPit: () => scene.run.isPit(),
                isDojo: () => scene.run.isDojo(),
                isTutorial: () => scene.run.isTutorial?.() === true,
                isSeeded: () => scene.run.isSeeded?.() === true,
                dungeonId: () => scene.run.dungeon()?.id ?? '',
                floorSeed: floor => scene.run.floorSeed(floor),
            },
            selfId: scene.session.selfId,
            floorNumber: () => scene.dungeonTurnStore.floorNumber(),
            turnNumber: () => scene.dungeonTurnStore.turnNumber(),
            waterBeside: () => scene.turnEngine?.fishWaterBeside() === true,
            say: (key, params) => scene.dungeonTurnStore.addMessage(key, params),
            report: (where, error) => scene.crashReports.reportRejection(where)(error),
        };
    }

    /** Built on first use — see `partyPresence`. */
    private partyPresenceController?: PartyPresence;

    /**
     * Teammates' ghosts, wait markers and badge rows (`party-presence.ts`,
     * doc 10 §2): lazy for the same reason as `bossFloor`.
     */
    private get partyPresence(): PartyPresence {
        return (this.partyPresenceController ??= new PartyPresence(DungeonScene.partyPresenceHost(this)));
    }

    /** What party presence borrows: live reads, as `bossFloorHost`. */
    private static partyPresenceHost(scene: DungeonScene): PartyPresenceHost {
        return {
            get stage() { return scene; },
            get pokemonLoader() { return scene.pokemonLoader; },
            get particleLoader() { return scene.particleLoader; },
            get session() { return scene.session; },
            get floorSync() { return scene.floorSync; },
            get selfSprite() { return scene.player?.sprite; },
            get dungeonActive() { return scene.dungeonTurnStore.dungeonActive(); },
            get bossIntroActive() { return scene.bossIntroActive; },
            peerSampledAt: (tileX, tileY) => scene.checkPeerMonsterHouse(tileX, tileY),
        };
    }

    /** What a floor encounter borrows: live reads, as `bossFloorHost`. */
    private static floorEncounterHost(scene: DungeonScene): FloorEncounterHost {
        return {
            dungeonId: () => {
                const run = scene.run;
                if (!run.isActive() || run.isPit() || run.isRaid() || run.isSeeded?.() || run.isDojo() || run.isTutorial?.() || run.isStoryRun()) {
                    return null;
                }
                return run.dungeon()?.id ?? null;
            },
            floor: () => scene.dungeonTurnStore.floorNumber(),
            runInstanceId: () => scene.run.runInstanceId(),
            partyStory: () => scene.run.partyStory(),
            partyActive: () => scene.session.isActive(),
            storyTally: floor => scene.run.storyTally(floor),
            settleFloorBeat: beat => scene.run.settleFloorBeat(beat),
            playedBeat: beat => scene.storyDirector.playedBeat(beat),
            dueOnOwnSave: async beat => (await scene.storyDirector.dueBeat(beat)) !== null,
            readConditions: spec =>
                readKeeperConditions(
                    spec,
                    {
                        getChoice: id => scene.storyState.getChoice(id),
                        hasBeat: beat => scene.storyState.hasBeat(beat),
                        // Tyranitar beside the team at the Lost and Found (`{ guest }`).
                        guestWithTeam: flag =>
                            storyGuestOnFloor(flag, scene.run.dungeon()?.id, scene.entityGrid?.getAllAllies() ?? []) !== null,
                    },
                    id => scene.progress.isCleared(id),
                ),
            witnessed: beat => scene.storyDirector.witnessed(beat),
            hasWitnessed: beat => scene.storyState.hasWitnessed(beat),
            askSkip: () => scene.askFloorEncounterSkip(),
            pickTile: () => scene.floorEncounterTile(),
            roomIndexAt: pos => scene.roomIndexAt(pos),
            leaderAt: () => scene.player?.currentGridPosition ?? null,
            canSpeak: () => scene.dungeonTurnStore.phase() === 'player' && !scene.isDungeonInputCaptured(),
            board: () => scene.turnEngine,
            enemyPosition: id => {
                const enemy = scene.turnEngine?.getAllEnemies().find(e => e.id === id);
                return enemy && enemy.stats.hp > 0 ? { ...enemy.position } : null;
            },
            spawnBound: (def, id, tile) => scene.spawnFloorEncounterEnemy(def, id, tile),
            spawnSleeper: (def, tile) => scene.spawnFloorEncounterActor(def, tile),
            say: (def, lines) => scene.sayFloorEncounter(def, lines),
            floorStage: () => scene.floorEncounterStage(),
            holdInput: held => {
                scene.cutsceneActive = held;
            },
            partnerWave: async () => {
                const ally = scene.entityGrid?.getAllAllies().find(a => !a.isRemotePeer);
                if (!ally) return;
                await new CutsceneDirector(scene).emote(
                    { x: tileToWorld(ally.position.x), y: tileToWorld(ally.position.y) },
                    '👋',
                    900,
                );
            },
            holdMusic: (held, track) => {
                if (held && track) {
                    void scene.musicService.play(track, { fadeInMs: 700, crossfadeMs: 700 });
                    return;
                }
                if (held) {
                    void scene.musicService.stop(600);
                    return;
                }
                scene.playFloorBgm({ fadeInMs: 900, crossfadeMs: 900 });
            },
            wait: ms => new Promise(resolve => scene.time.delayedCall(ms, () => resolve())),
            reportError: error => scene.crashReports.reportRejection('dungeon/floor-encounter')(error),
        };
    }

    /** What the Pit's mini boss borrows: live reads, as `bossFloorHost`. */
    private static pitMiniBossHost(scene: DungeonScene): PitMiniBossHost {
        const store = scene.dungeonTurnStore;
        return {
            get stage() { return scene; },
            get pokemonLoader() { return scene.pokemonLoader; },
            board: () => scene.turnEngine,
            floor: () => store.floorNumber(),
            dungeonLevel: () => scene.run.dl(),
            runSeed: () => scene.run.runSeed(),
            coatSalt: () => scene.run.coatSalt() ?? 0,
            crowd: () => bossCrowd(
                scene.entityGrid?.getAllAllies().filter(ally => !ally.isRemotePeer).length ?? 0,
                scene.session.isActive() ? scene.session.peers() : null,
            ),
            strength: () => scene.floorStrength,
            partyRoster: () => (scene.session.isActive() ? scene.floorSync.sharedEnemyRoster() : null),
            tile: () => scene.miniArena()?.boss ?? null,
            drawStairs: () => scene.placeStairSprites(),
            running: () => scene.run.isActive() && store.dungeonActive() && store.endReason() === null,
            alreadyDown: () => scene.bossTaken(),
            markDown: () => scene.run.noteBossTaken(store.floorNumber()),
            keepItem: (itemId, qty) => {
                if (!store.addToInventory(itemId, qty)) return false;
                // Carried as if the team had arrived with it: the save written
                // now keeps it, where a floor's own finds wait for the stairs
                // (`floor-gains.ts`).
                const arrival = store.floorArrivalItems();
                if (arrival) store.markFloorArrival({ ...arrival, [itemId]: (arrival[itemId] ?? 0) + qty });
                scene.pickupSfx.pickedUp(itemId);
                return true;
            },
            // Into what the run carries: the save written now holds it beside
            // the mark, which is its receipt
            earn: poke => store.earnRunMoney(poke),
            oweItem: (id, itemId, qty) => {
                scene.grants.grant({ id, itemId, qty, source: 'boss' })
                    .catch(scene.crashReports.reportRejection('dungeon/pit-mini-boss-item'));
            },
            recruitMods: () => {
                const { rankBonus, itemBonus } = scene.turnEngine?.leaderRecruitMods() ?? {};
                return { rankBonus, itemBonus };
            },
            openAsk: ask => scene.run.openRecruitAsk(ask, true),
            raiseAsk: () => scene.askCaughtUpRecruits(),
            park: () => {
                // The row first, whole: the items, the Poké, the mark and an
                // open question to join in one write.
                // Then the mark that outlives it, of the floor it fell on: a
                // party can be a floor further by the time the row is down.
                const boss = scene.bossMet();
                scene.quicksaveRun()
                    .then(() => (boss ? scene.saveService.noteBossTaken(boss, true) : undefined))
                    .catch(scene.crashReports.reportRejection('dungeon/pit-mini-boss'));
            },
            say: (key, params) => store.addMessage(key, params),
            shout: (species, id) => scene.shoutPitBoss(species, id, () => scene.miniBossSprite()),
        };
    }

    /**
     * What the boss floor borrows, as live getters: every read is the
     * scene's field as it stands, never a copy taken at construction. Static
     * so the getters can close over the scene without aliasing `this`.
     */
    private static bossFloorHost(scene: DungeonScene): BossFloorHost {
        return {
            get stage() { return scene; },
            get run() { return scene.run; },
            get session() { return scene.session; },
            get floorSync() { return scene.floorSync; },
            get partyVote() { return scene.partyVote; },
            get saveService() { return scene.saveService; },
            get progress() { return scene.progress; },
            get grants() { return scene.grants; },
            get guildRegistry() { return scene.guildRegistry; },
            get registerList() { return scene.registerList; },
            get dialogService() { return scene.dialogService; },
            get storySay() { return scene.storySay; },
            get storyState() { return scene.storyState; },
            get storyDirector() { return scene.storyDirector; },
            get trans() { return scene.trans; },
            get dungeonTurnStore() { return scene.dungeonTurnStore; },
            get musicService() { return scene.musicService; },
            get battleSfx() { return scene.battleSfx; },
            get placeSound() { return scene.placeSound; },
            get population() { return scene.population; },
            get uiSettings() { return scene.uiSettings; },
            get phoneLayout() { return scene.phoneLayout; },
            get assetService() { return scene.assetService; },
            get pokemonLoader() { return scene.pokemonLoader; },
            get cutsceneCue() { return scene.cutsceneCue; },
            get dungeonLoader() { return scene.dungeonLoader; },
            get sheetLoader() { return scene.sheetLoader; },
            get testApi() { return scene.testApi; },
            get crashReports() { return scene.crashReports; },
            get logger() { return scene.logger; },
            get sceneWait() { return scene.sceneWait; },

            get turnEngine() { return scene.turnEngine; },
            get entityGrid() { return scene.entityGrid; },
            get player() { return scene.player; },
            get playerAdapter() { return scene.playerAdapter; },
            get leaderEntry() { return scene.leaderEntry; },
            get currentPokemonId() { return scene.currentPokemonId; },
            get currentMapName() { return scene.currentMapName; },
            get dungeonState() { return scene.dungeonState; },
            get itemManager() { return scene.itemManager; },
            get objectManager() { return scene.objectManager; },
            get ghostSprites() { return scene.partyPresence.ghosts; },
            get cutsceneStage() { return scene.cutsceneStage; },
            get enemies() { return scene.enemies; },
            set enemies(value) { scene.enemies = value; },
            get dungeonRenderer() { return scene.dungeonRenderer; },
            set dungeonRenderer(value) { scene.dungeonRenderer = value; },
            get bossArena() { return scene.bossArena; },
            set bossArena(value) { scene.bossArena = value; },
            get bossBackdrop() { return scene.bossBackdrop; },
            set bossBackdrop(value) { scene.bossBackdrop = value; },
            get bossIntroDone() { return scene.bossIntroDone; },
            set bossIntroDone(value) { scene.bossIntroDone = value; },
            get bossCarry() { return scene.bossCarry; },
            set bossCarry(value) { scene.bossCarry = value; },
            get enemyCarry() { return scene.enemyCarry; },
            set enemyCarry(value) { scene.enemyCarry = value; },
            get bossIntroActive() { return scene.bossIntroActive; },
            set bossIntroActive(value) { scene.bossIntroActive = value; },
            get cutsceneActive() { return scene.cutsceneActive; },
            set cutsceneActive(value) { scene.cutsceneActive = value; },
            get builtFloorNumber() { return scene.builtFloorNumber; },
            set builtFloorNumber(value) { scene.builtFloorNumber = value; },
            get openingFloor() { return scene.openingFloor; },
            set openingFloor(value) { scene.openingFloor = value; },
            get secretRoom() { return scene.secretRoom; },
            set secretRoom(value) { scene.secretRoom = value; },
            get mpSeededSpawn() { return scene.mpSeededSpawn; },
            set mpSeededSpawn(value) { scene.mpSeededSpawn = value; },
            get lastReportedPos() { return scene.lastReportedPos; },
            set lastReportedPos(value) { scene.lastReportedPos = value; },

            fadeToBlack: async ms => { await scene.fadeToBlack(ms); },
            beginFloorEntry: floor => scene.beginFloorEntry(floor),
            captureCarryOver: () => scene.captureCarryOver(),
            cleanupTurnSystem: (preserveMissionItemClaims, preserveBossBackdrop) =>
                scene.cleanupTurnSystem(preserveMissionItemClaims, preserveBossBackdrop),
            carryTreasuresOut: () => void DungeonScene.treasures(scene).leftFloor(),
            clearBazaarStalls: () => scene.clearBazaarStalls(),
            bossArenaAmbienceObservation: () => scene.bossArenaAmbienceObservation(),
            resolveMpSpawn: (x, y) => scene.resolveMpSpawn(x, y),
            mpSpawnAssignments: (x, y) => scene.mpSpawnAssignments(x, y),
            spawnLeader: (x, y) => scene.spawnLeader(x, y),
            followLeader: () => scene.followLeader(),
            leaderFollowCenter: (zoom, bounds) => scene.leaderFollowCenter(zoom, bounds),
            initTurnSystem: (x, y, freshEntry) => scene.initTurnSystem(x, y, freshEntry),
            shoutPitBoss: (species, body) => scene.shoutPitBoss(species, 'boss-lone', () => body?.sprite ?? null),
            advanceFloor: () => scene.advanceFloor(),
            seedFloorSyncEnemies: () => scene.seedFloorSyncEnemies(),
            noteBossTaken: (taken, member) => scene.noteBossTaken(taken, member),
            joinBossOnce: (recruit, member) => scene.joinBossOnce(recruit, member),
            bossReceipt: (boss, member) => scene.bossReceiptWanted(boss, member)?.ask,
            bossTaken: slot => scene.bossTaken(slot),
            sayNoAccount: async () => { if (BALANCE.recruitReceipts) await scene.registerList.sayNoAccount(); },
            sayPrizeRegisters: species => scene.sayPrizeRegisters(species),
            refreshLeaderSwitchLock: () => scene.refreshLeaderSwitchLock(),
            resyncPlayerGrid: from => scene.resyncPlayerGrid(from),
            preloadCutscenePortraits: dexNos => scene.preloadCutscenePortraits(dexNos),
            prewarmCutscene: assets => scene.prewarmCutscene(assets),
            declareCutsceneAnimations: decl => scene.declareCutsceneAnimations(decl),
            spawnCutsceneActor: (species, pos, variant) => scene.spawnCutsceneActor(species, pos, variant),
            buildDungeonStoryScript: () => scene.buildDungeonStoryScript(),
            raiseDungeonMoment: kind => scene.raiseDungeonMoment(kind),
            setGraypatch: on => scene.setGraypatch(on),
            healGraypatch: ms => scene.healGraypatch(ms),
            leaveSceneToTown: () => scene.leaveSceneToTown(),
            floorStage: () => scene.floorEncounterStage(),
        };
    }

    /** Read-only debug snapshot; callers cannot mutate the live encounter. */
    bossEncounter(): BossEncounterState | null {
        return this.bossFloor.encounterSnapshot();
    }

    /**
     * The party's story scene on this floor as THIS client holds it
     * (`scene-sync.ts`), for `__pmdTestApi.partyScene()`: our phase and the
     * host's ordered one, who leads, the actors on the board and on the
     * cutscene stage, whether our prompt is open, and the waiting notice.
     */
    partyScene() {
        return {
            ...this.bossFloor.sceneSnapshot(),
            cutsceneActive: this.cutsceneActive,
            stageActors: this.cutsceneStage?.actorFrames().length ?? 0,
            enemies: (this.turnEngine?.getAllEnemies() ?? []).map(enemy => enemy.id).sort(),
            playerAcceptsActions: this.turnEngine?.playerAcceptsActions() ?? false,
            endReason: this.dungeonTurnStore.endReason(),
            waiting: this.sceneWait.notice(),
        };
    }
    /** Live boss HP/positions captured across a mid-fight floor rebuild. */
    private bossCarry: { id: string; position: GridPosition; hp: number }[] | null = null;
    /**
     * Live regular enemies captured before a mid-run turn-system rebuild, so
     * the floor is RESTORED rather than re-spawned (bossCarry's counterpart).
     */
    private enemyCarry: EnemyCarry[] | null = null;
    /** This floor's spawn table, for what a foe may pay in a party (`floorFoes`). */
    private floorWilds: readonly FloorFoe[] = [];
    /** What this floor makes of its wild Pokémon (`DungeonRunService.foeStrengthOn`). */
    private floorStrength?: FoeStrength;
    /** This floor's story mini-boss, once it was asked for (`spawnFloorEncounterEnemy`). */
    private storyFoe?: FloorFoe;
    /** Accepted missions targeting the active dungeon (doc 05). */
    /** doc === null ⇒ a teammate's shared mission (we render/spawn it but
     *  never write its save state — completion is the owner's). */
    private activeMissions: RunMission<PmdMissionDoc>[] = [];
    /** Shared (non-owned) missions we've seen completed this run. */
    private sharedMissionsDone = new Set<string>();
    private rescueVisit = {};
    private pendingRescueCompletions = new Map<string, Promise<void>>();
    /** Find-item evidence carried by this run; a final collapse clears it. */
    private foundMissionItems = new Set<string>();
    /** This run resumed a parked or frozen one, so its bag is that run's. */
    private runResumed = false;
    /** Each scene's clients' boxes (#7152). Through `treasures`, never read directly. */
    private static readonly treasureHunts = new WeakMap<DungeonScene, TreasureHunts<PmdMissionDoc>>();
    /** Static, and off the instance: the scene specs settle runs on stand-ins with neither methods nor fields. */
    private static treasures(scene: DungeonScene): TreasureHunts<PmdMissionDoc> {
        const known = DungeonScene.treasureHunts.get(scene);
        if (known) return known;
        const treasures = new TreasureHunts<PmdMissionDoc>({
            missions: () => scene.activeMissions ?? [],
            found: () => (scene.foundMissionItems ??= new Set<string>()),
            bagHolds: itemKey => scene.dungeonTurnStore.inventory().some(i => i.itemKey === itemKey && i.count > 0),
            takeFromBag: itemKey => scene.dungeonTurnStore.takeMissionItem(itemKey),
            keepInBag: itemKeys => scene.dungeonTurnStore.setClientBoxes(itemKeys),
            teammateHolds: missionId => {
                const holder = scene.settledMissionItemClaims?.get(missionId)?.recipientPeerId;
                return holder !== undefined && holder !== scene.session.selfId;
            },
            say: (key, params) => scene.dungeonTurnStore.addMessage(key, params),
            complete: missionId => scene.saveService.completeMission(missionId, { found: true })
                .catch(scene.crashReports.reportRejection('dungeon/treasure-out')),
            writeFound: (missionId, found) => scene.saveService.updateMissionProgress(missionId, { found })
                .catch(scene.crashReports.reportRejection('dungeon/treasure-mark')),
            markDone: missionId => scene.markMissionObjectiveDone(missionId),
            refreshTracker: () => scene.publishMissionObjectives(),
            askToLeave: missionId => scene.requestLeave.queue('done', missionId),
            tellParty: (missionId, leaving) => {
                if (!scene.session.isActive()) return;
                if (leaving) scene.floorSync.reportMissionCompleted(missionId);
                else (scene.pendingEscortCompletions ??= []).push(missionId);
            },
        });
        DungeonScene.treasureHunts.set(scene, treasures);
        return treasures;
    }
    /** What each scene's game has seen of its jobs in a party (doc 100 §4.8). Through `jobs`, never read directly. */
    private static readonly jobEvidence = new WeakMap<DungeonScene, JobEvidence>();
    /** Static, and off the instance, as `treasures` is. */
    private static jobs(scene: DungeonScene): JobEvidence {
        const known = DungeonScene.jobEvidence.get(scene);
        if (known) return known;
        const jobs = new JobEvidence({
            floor: () => scene.dungeonTurnStore.floorNumber(),
            inDetour: () => !!scene.secretRoom,
            missionFloor: mission => scene.missionFloor(mission),
            clientTile: missionId => scene.missionClientTiles?.get(missionId),
            memberTiles: () => scene.floorSync.memberTiles(),
            foeFell: enemyId => scene.floorSync.isEnemyDefeatedShared(enemyId),
            foeStands: enemyId =>
                scene.attackerStands(enemyId.slice('outlaw-'.length)) ||
                scene.floorSync.enemyStates()[enemyId] !== undefined,
            escortStands: missionId => scene.guardedClient(missionId) !== undefined,
            boxHolder: missionId => {
                const holder = scene.settledMissionItemClaims?.get(missionId)?.recipientPeerId;
                return holder === scene.session.selfId ? undefined : holder;
            },
        });
        DungeonScene.jobEvidence.set(scene, jobs);
        return jobs;
    }
    /** Last quest recipient applied per mission (snapshot/replay dedupe). */
    private settledMissionItemClaims = new Map<
        string,
        {
            recipientPeerId: string;
            ownerPending: boolean;
            recipientUnavailable: boolean;
            needsCopy: boolean;
        }
    >();
    /**
     * Items a deliver job on this run wants that did not come along, and
     * where the player's copy was left instead: the home bag (no room) or
     * storage (`warnDeliveriesLeftHome`).
     */
    private deliveryItemsLeftAt = new Map<string, DeliveryLeftAt>();
    /** Mission-client sprites to destroy on floor teardown, by mission id. */
    private missionClientSprites = new Map<
        string,
        { destroy(): void; warpAway?(): void }
    >();
    /** Tile half of each client, so an ordered peer completion removes it too. */
    private missionClientTiles = new Map<string, GridPosition>();
    /** Owner-routed find-item instances placed on this floor. */
    private missionItemTiles = new Map<
        string,
        { at: GridPosition; itemKey: string; ownerPeerIds: string[] }
    >();
    /**
     * Every objective THIS floor build actually staged (client, outlaw,
     * quest item) — what the stairs ask about (`unfinishedFloorObjectives`).
     * Torn down with the floor (`clearFloorMissionStaging`).
     */
    private floorObjectiveIds = new Set<string>();
    /**
     * Player stats/moves carried across floor rebuilds (stages reset per
     * floor; a leader switch's `board` keeps them, `statsAfterRebuild`).
     */
    private carryOver?: PartyCarry;
    /**
     * Turns already spent on THIS floor, waiting for the engine being built
     * (doc 30 §1.3). Set by a mid-floor rebuild and by a quicksave resume —
     * the two cases where the engine restarts but the floor does not.
     * Undefined on a floor advance, which is how the clock resets.
     */
    private turnsOnFloorCarry?: number;
    /**
     * A fresh run's first floor starts the belly full at the max Well rested
     * (doc 58 §4.2, item 5) or a café meal (doc 75 §4.3) raised. Handed to
     * that floor's engine, then spent.
     */
    private fillRestedBelly = false;
    /**
     * A run another team rescued resumes with the belly full at its max
     * (`RunResume.rescued`). Handed to the resumed floor's engine, then spent.
     */
    private fillRescuedBelly = false;

    currentMapName = 'DeepDuskForest1';
    /**
     * The tileset this visit wears, decided once by `onPreload` and awaited
     * by `onCreate` before the first floor builds. Phaser never awaits an
     * async preload (`BaseScene.preload`), so `onCreate` starts at the
     * preload's first await. When it read `currentMapName` straight away it
     * built a story run on its OWN tileset before the CDN check could swap
     * in the stand-in, and the Back Lanes, whose atlas is not uploaded,
     * threw "Tileset not found" on every entry (player report 2026-11-10).
     */
    private visitTileset?: Promise<string>;
    private dungeonState!: DungeonStateManager;

    // Turn system
    private entityGrid?: EntityGrid;
    private turnEngine?: TurnEngine;
    private playerAdapter?: PlayerEntityAdapter;
    private enemies: EnemyEntity[] = [];
    /** Left-click / tap to walk, the right button held to face (#4540). One per visit. */
    private pointerWalk?: DungeonPointerWalk;
    /** Any other input cancels a buffered action (owner 2026-12-06). One per visit. */
    private bufferCancel?: BufferedActionCancel;
    /** The walk-up prompt over clients and keepers (`dungeon-talk-prompt.ts`), one per visit. */
    private talkPrompt?: WalkUpPrompt;

    /** `this.time.now` of the last refused-zoom line, for its cooldown. */
    private zoomRefusedAt = -Infinity;

    /** `zoomUnlocked()`'s last answer from a leader's hand, for a floor being built. */
    private zoomWasUnlocked = false;

    constructor() {
        super(Scenes.Dungeon);
    }

    override async onPreload() {
        // Active main-quest run drives the tileset (doc 02); fallback = debug map.
        // The floor the visit opens on picks it: a resume or a cold join deep
        // in a long dungeon lands in its deeper section (#7034).
        this.currentMapName = this.run.floorTileset(this.run.peekResumeFloor() ?? 1) ?? this.currentMapName;
        // Started before any await: `onCreate` awaits the same answer.
        const tileset = (this.visitTileset = this.chooseVisitTileset(this.currentMapName));
        // A visit restarted while this preload waited (Try again on a hung
        // build) is no longer this one: nothing below writes over the new one.
        const visit = this.sceneVisit;
        // This visit's floor items get this visit's manager, made before the
        // first await. `onCreate` starts at that await and builds floor 1;
        // when the manager was made after the leader read below, a repeat
        // visit (the tileset already cached) drew floor 1's items with the
        // LAST visit's manager, which was then replaced. Every sprite and
        // stack count it drew had no owner: a pickup took the new manager's
        // copy and left that one, and no floor change ever cleared it
        // (Discord "Phantom Items" 2026-12-12, "funny lil tile bug"
        // 2026-12-13).
        this.beginItemManagerVisit();

        // Read before the build consumes the resume. Try again keeps the
        // kind the run's first visit had: a fresh entry rebuilt on its saved
        // run is still one the player can back out of entirely.
        this.loadEntryKind = this.retryEntryKind ?? dungeonEntryKind(this.run);
        this.retryEntryKind = undefined;
        this.beginFloorEntry(this.run.peekResumeFloor() ?? 1, this.entryRecovery());
        // A cold join lands on a floor the party is already fighting on:
        // who came along was settled floors ago.
        this.openingFloor = !this.run.isJoiningInProgress();

        // Pit resume: capture the copies' snapshot BEFORE anything consumes
        // the resume payload (initTurnSystem does, ahead of ally spawns)
        // A seeded attempt's checkpoint carries its copies in the same slot
        // (SR-3, `seededResumeOf`), so a reload rebuilds them the same way.
        const parkedTeam = this.run.isPit() || this.run.isSeeded?.() ? this.run.peekPitParty() : null;
        this.pitResumeParty = parkedTeam ? withMemberIds(parkedTeam, id => DungeonScene.presentId(this, id)) : null;

        const mapName = await tileset;
        if (this.sceneVisit !== visit) return;
        this.currentMapName = mapName;

        // Latched before the roster read, so a failed read never leaves the
        // previous visit's cap standing.
        const firstClearCap = await this.resolveFirstClearCap();
        if (this.sceneVisit !== visit) return;
        this.firstClearCap = firstClearCap;
        // Not awaited: only the boss floor needs the answer.
        this.bossFloor.beginRun();

        // A run built again from its own row without passing town (Try again):
        // the roster goes back to the row's hands before anyone reads them.
        // From town they are back already (`DistrictScene`).
        if (this.run.resumesLiveHands?.()) {
            await this.saveService.settleParkedHands()
                .catch(this.crashReports.reportRejection('dungeon/settle-parked-hands'));
            if (this.sceneVisit !== visit) return;
        }

        // The saved leader decides which sprite/species the player runs as
        try {
            const leader = await this.saveService.getLeader();
            if (this.sceneVisit !== visit) return;
            this.leaderEntry = leader;
            if (this.leaderEntry && this.run.isPit()) {
                // Pit runs play on a level-5 COPY (plain object, not the
                // frozen RxDB doc) — real progression is never touched;
                // persistLeader is gated off in pit mode, and the quicksave
                // keeps the copies' own levels (`pitPartyToSave`)
                const copy = await this.pitLeaderOf(this.leaderEntry);
                if (this.sceneVisit !== visit) return;
                this.leaderEntry = copy;
            }
            if (this.leaderEntry && this.run.isSeeded?.()) {
                // A seeded run's leader (doc 87 §4.1): the week's preset
                // leader, or a copy of your own at the synced level. Never
                // the roster doc, so no write can reach the real member.
                const copy = await this.seededLeaderOf(this.leaderEntry);
                if (this.sceneVisit !== visit) return;
                this.leaderEntry = copy;
            }
            if (this.leaderEntry && this.run.isDojo()) {
                // Same shape in the dojo: a level-capped copy (dojo-config).
                // `dojoLevelCap()` is null on the open mat — nothing to clamp.
                this.leaderEntry = this.dojoCopyOf(this.leaderEntry, this.run.dojoLevelCap());
            }
            if (this.leaderEntry) {
                // A dungeon not cleared yet: over the cap, the leader enters
                // at it (a no-op when there is no cap or it is under it).
                this.leaderEntry = firstClearEntrant(this.leaderEntry, this.firstClearCap);
                // The register may have named it since it was read
                this.leaderEntry = DungeonScene.underPresentId(this, this.leaderEntry);
            }
            if (this.leaderEntry) {
                this.currentPokemonId = String(this.leaderEntry.dexNo).padStart(4, '0');
                // The forme chosen in town, before `onCreate` draws the
                // leader, so floor 1's first sprite is already in its art
                // (`initTurnSystem`'s fresh entry sets the same value).
                this.leaderForme = townEntryForme(this.leaderEntry);
            }
            // Teammates draw our body from presence, which reads the town's
            // leader off the save: a resumed Pit run's may be another.
            this.session.setRunLeader?.(this.run.isPit() && this.pitResumeParty ? (this.leaderEntry ?? null) : null);
        } catch {
            /* fresh install without a roster — keep the debug default */
        }

        // 1) queue items/objects first (the manager itself is made above,
        // before the first await: `beginItemManagerVisit`)
        this.itemManager.preloadItemTextures();
        this.particleLoader.preloadManifest(this);
        // icon/objects/bg/beam registries (doc 30 §3) — the seam every other
        // asset ticket loads from; 404-tolerant, so an un-uploaded category
        // just stays empty.
        this.sheetLoader.preloadManifests(this);
        this.load.image(
            'Stairs_Down.None',
            this.assetService.getAssetUrl('objects/Stairs_Down.None.png'),
        );

        // Kecleon's carpet marker (doc 30 §1.3). 404-tolerant like every
        // other object texture: the tinted wash under it is what guarantees
        // the room reads as a shop even if the tile never resolves.
        this.load.image(
            SHOP_CARPET_TEXTURE,
            this.assetService.getAssetUrl(`objects/${SHOP_CARPET_TEXTURE}.png`),
        );

        // The sealed staircase (doc 30 §1.3.3), 404-tolerant the same way —
        // `placeStairSprites` falls back to a tinted Stairs_Down.
        this.load.image(
            SEALED_STAIRS_TEXTURE,
            this.assetService.getAssetUrl(`objects/${SEALED_STAIRS_TEXTURE}.png`),
        );

        // Trap/tile textures, derived from the trap table (doc 30 §1.2) —
        // never a literal list again: the five hand-written names here were
        // exactly why a sixth trap could not be laid.
        for (const load of TRAP_TEXTURE_LOADS) {
            const url = this.assetService.getAssetUrl(load.file);
            if (load.sheet) {
                this.load.spritesheet(load.key, url, {
                    frameWidth: load.sheet.frameWidth,
                    frameHeight: load.sheet.frameHeight,
                });
            } else {
                this.load.image(load.key, url);
            }
        }

        // 2) the scene's base-coat manager cache (prefetched under ?debug only)
        this.resetSpriteCache();

        // Dungeon-only fanfares. The UI blips (textSpeak/menu*) used to be
        // re-loaded here too, which made them audible ONLY in the dungeon —
        // they now come from the preloader's game-global queueUiSfx().
        this.load.audio('fanfareItem', this.assetService.getAssetUrl(FANFARE_PATHS.item));
        this.load.audio('fanfareFloor', this.assetService.getAssetUrl(FANFARE_PATHS.newArea));

        // 3) finally queue + START tileset load (this starts the single loader pass)
        await this.loadVisitTilesets();
    }

    /**
     * A fresh item manager for this visit, the last visit's retired first.
     * Called at the head of `onPreload`, before anything awaits, so that no
     * floor build of this visit can draw with another visit's manager. The
     * old manager's sprites went with the scene's display list at shutdown;
     * destroying it only drops its hold on them.
     */
    private beginItemManagerVisit(): void {
        this.itemManager?.destroy();
        this.itemManager = this.injectableService.createInjectableClass(DungeonItemManager, [this]);
    }

    /**
     * The visit's tileset, with the last stand-in (`TILESET_STAND_IN`)
     * beside it in the same loader pass: a floor whose own tileset will not
     * load then finds one already in the cache, rather than a second request
     * on the link that just failed the first (Sentry PMD-ONLINE-8D). The
     * stand-in is never freed (`DungeonLoaderService.unload`), so after a
     * session's first dungeon this asks the CDN for nothing more.
     */
    private loadVisitTilesets(): Promise<unknown> {
        const names = new Set([this.currentMapName, TILESET_STAND_IN]);
        return Promise.all([...names].map(name => this.dungeonLoader.load(this, name)));
    }

    /**
     * A story run's own tileset may not be on the CDN yet: it wears the one
     * it names as its stand-in (`StoryRunDef.fallbackTileset`) rather than
     * fail the build. Any other run wears `own` without a request, and one
     * whose tileset will not load gets a stand-in at the build
     * (`tilesetStandIns`), said once there.
     *
     * Wearing the stand-in is said once a session (R73): the player sees
     * another dungeon's walls, and nothing told anyone the art was missing.
     * `captureDegradation` dedupes on the message, which names the run, the
     * missing tileset and the stand-in.
     */
    private async chooseVisitTileset(own: string): Promise<string> {
        const runId = this.run.dungeon()?.id;
        const fallback = storyRun(runId)?.fallbackTileset;
        if (!fallback || (await this.dungeonLoader.exists(own))) return own;
        this.crashReports.captureDegradation(
            'dungeon/tileset-stand-in',
            `Story run ${runId} wore its stand-in tileset ${fallback}: ${own} is not on the CDN`,
            { 'run.id': runId ?? '', 'tileset.missing': own, 'tileset.standIn': fallback },
        );
        return fallback;
    }

    /**
     * Who wears a floor whose own tileset will not load, in order: the story
     * run's named stand-in, a tileset already in the texture cache (at a
     * floor change, the floor being left: no request at all), then
     * `TILESET_STAND_IN`. `loadOrStandIn` skips the one that failed.
     */
    private tilesetStandIns(): string[] {
        const storyFallback = storyRun(this.run.dungeon()?.id)?.fallbackTileset;
        return [
            ...(storyFallback ? [storyFallback] : []),
            ...this.dungeonLoader.loadedNames(),
            TILESET_STAND_IN,
        ];
    }

    /**
     * A floor built on a stand-in is said once a session per pair, as
     * `chooseVisitTileset`'s is: `captureDegradation` dedupes on the message,
     * which names the tileset that failed and the one worn instead.
     */
    private reportTilesetStandIn(missing: string, standIn: string): void {
        const runId = this.run.dungeon()?.id ?? '';
        this.crashReports.captureDegradation(
            'dungeon/tileset-stand-in',
            `Tileset ${missing} did not load; the floor was built on ${standIn}`,
            { 'run.id': runId, 'tileset.missing': missing, 'tileset.standIn': standIn },
        );
    }

    override onInit() {
        this.sceneVisit = {};
        DungeonScene.followRosterIds(this);
        this.eventHandlersWired = false;
        // The scene object is reused across visits, and `onCreate` draws the
        // leader before `initTurnSystem` runs its fresh-entry reset, so the
        // last run's Mega has to be gone by here, or the new run's sprite is
        // built in it (player report 2026-12-04).
        this.leaderMega = undefined;
        this.leaderForme = undefined;
        this.devLeaderCoat = undefined;
        this.megaHintsShown.clear();
        this.peerMegaWatch.clear();
        this.rescueVisit = {};
        this.pendingRescueCompletions = new Map();
        // The last visit's jobs too. A Save & leave ends a visit without
        // settling them, and the Pit, a raid and a bout never load their own:
        // a run resumed there went on paying the jobs of the dungeon before.
        this.activeMissions = [];
        this.sharedMissionsDone = new Set();
        this.foundMissionItems = new Set();
        this.settledMissionItemClaims = new Map();
    }

    override async onCreate() {
        // Pokémon and standing props sort by their feet (dungeon-depth.ts).
        // First, before any driver builds a body.
        enableDungeonYSort(this);
        // The tab menu's Unstuck exists while this scene does.
        this.unregisterUnstuck = this.unstuck.register(() => this.runUnstuck());

        // Hold the floor invisible until entities are spawned — the tilemap
        // renders synchronously in buildDungeon, several awaits before
        // enemies/allies exist (visible pop-in otherwise). Camera alpha so
        // not even the first frame leaks; revealed after initTurnSystem.
        this.cameras.main.setAlpha(0);

        // Tile-grid + coordinate-hover dev tool: built behind the developer
        // gate, drawn only while Dev tools → Dungeon → Tile grid is on (its
        // hotkey is backtick; it used to sit on 'D', which is now WASD
        // movement — pressing right toggled a red grid over the floor)
        if (this.debugTools.canUseDevTools()) {
            this.dungeonDebugger = new DungeonDebugger(this, this.logger, this.debugTools);
            this.onFrame('update', () => this.dungeonDebugger?.sync());
        }
        this.objectManager = new DungeonObjectManager(this);
        this.dungeonState = new DungeonStateManager();

        // Build the initial dungeon with whatever is loaded now (a quicksave
        // resume seeds the saved floor's layout instead of floor 1), on the
        // tileset the preload chose (`visitTileset`)
        // A build that hung and was given up (Try again restarts the scene)
        // stops at its next await rather than landing on the new visit: the
        // cancellation is a quiet end of this create, never a failure.
        const stillThisVisit = this.visitCheck();
        if (this.visitTileset) {
            const mapName = await this.visitTileset;
            stillThisVisit();
            this.currentMapName = mapName;
        }
        await this.buildDungeon(this.currentMapName, this.run.peekResumeFloor(), true);
        stillThisVisit();

        // The leader's coat (shiny, and mega once evolved this run) has its
        // own loader cache key, so a leader in anything but the base coat
        // bypasses the pre-built base-species managers below.
        const leaderVariant = this.leaderSpriteVariant();
        const baseCoat = spriteVariantKey(leaderVariant) === '';

        // Sprite eviction at the hub↔dungeon boundary. It runs on ENTRY,
        // not on the way out: a Phaser transition starts the incoming scene
        // BEFORE the outgoing one shuts down, so an exit-side sweep would
        // reach into a scene that had already begun loading its own cast
        // and destroy a manager it was about to draw with. Here, nothing of
        // this run is loaded yet and everything still cached belongs to the
        // square — the leader excepted, which is about to be asked for
        // again and is the most expensive sprite of the handoff.
        this.pokemonLoader.unloadAllExcept([drawnSpriteId(this.currentPokemonId)]);

        // Create (or lazy-load) the initial Pokémon. A load that fails still builds the player: the driver draws a
        // fallback (sprite-fallback.ts), and input and turns never wait on
        // art. Returning here used to leave a floor with no leader at all.
        const leaderSprite = await this.loadInitialLeader(leaderVariant, baseCoat);
        stillThisVisit();
        this.holdLeaderSprite(leaderSprite, leaderVariant);
        this.particleLoader.initFromCache(this);
        this.sheetLoader.initFromCache(this);
        // Entities build their own badge rigs (doc 30 §3.1, A2) and are
        // constructed in a dozen places that have no injector — this is the
        // one scene-scoped handoff of the loader they all read.
        provideBadgeSheets(this, this.sheetLoader);
        // A foe may be asleep on arrival (`wild-sleep.ts`), and its badge has
        // to be there with it. Asked for now, ahead of the spawns: a sheet
        // lands with the loader's whole batch, and the one after them is the
        // floor's spawn pool, seconds long on a cold cache.
        if (this.run.isActive() && floorWildSleepPercent(this.run.dl()) > 0) {
            void this.sheetLoader.ensureLoaded(this, BADGE_CATEGORY, STATUS_META.sleep.icon, BALANCE.statusBadgeFlashFps, 0);
        }

        // Spawn player at the generated spawn — in MP, offset by party rank
        // so teammates never stack on one tile (they're solid to each other,
        // and a peer sharing our tile never gets a grid mirror). A dojo bout
        // has no generated floor: the entrant takes the mat's west slot 0,
        // and the opponents the east ones.
        const seededSpawn = this.dojoArena
            ? { ...this.dojoArena.westSpawns[0] }
            : this.builtFloorSpawn();
        this.mpSeededSpawn = seededSpawn;
        const { x: spawnX, y: spawnY } = this.resolveMpSpawn(seededSpawn.x, seededSpawn.y);

        this.spawnLeader(spawnX, spawnY);

        // Camera. `followDungeonLeader` carries the follow parameters AND the
        // screen-pixel scroll grid — read camera-pixel-grid.ts before adding
        // a `startFollow` of your own here (a raw one silently puts the
        // camera back on the world-pixel grid, which is the walk judder).
        this.followLeader();
        this.cameras.main.setZoom(this.dungeonBaseZoom());
        this.zoomWasUnlocked = false;

        // Click or tap to walk, the right button held to face (#4540); bound
        // to each leader in `initTurnSystem`.
        this.pointerWalk?.dispose();
        this.pointerWalk = new DungeonPointerWalk(this, this.pointerWalkHost());
        this.pointerWalk.install();
        // Any other input cancels a buffered action (owner 2026-12-06), and a
        // press on the field that does is not also a click walk. Every
        // player cancel (this, Esc, pad B, the HUD chip) is said in the log.
        this.bufferCancel?.dispose();
        this.bufferCancel = new BufferedActionCancel(this.dungeonActionService, {
            onPressCancel: event => {
                if (event.target === this.game.canvas) this.pointerWalk?.swallowBufferCancelPress();
            },
            onCancelled: action => this.dungeonTurnStore.addMessage(bufferedCancelLine(action)),
        });
        this.bufferCancel.install();
        // Then a tile picked on the minimap (owner 2026-12-04), after the tick.
        this.onFrame('update', () => {
            this.pointerWalk?.tick();
            this.bufferCancel?.tick();
            this.takeMapWalk();
        });
        this.installTalkPrompt(prefersReducedMotion());

        // Mouse wheel zoom — gated (doc 06 §3.8). Both routes below ask
        // `zoomUnlocked()`, which is the ONE predicate; neither reads the
        // switch or the held item itself.
        this.input.on('wheel', (pointer: Phaser.Input.Pointer, _go: any, _dx: any, dy: number) => {
            // Only a wheel over the canvas is the camera's: the log and
            // Quick Chat scroll, and never earn the refusal (owner 2026-11-03).
            if (!wheelReachesCamera(pointer?.event, this.game.canvas)) return;
            // A boss scene owns the zoom while it frames its cast.
            if (this.bossFloor.bossScene) return;
            if (!this.zoomUnlocked()) {
                this.refuseDungeonZoom();
                return;
            }
            const cam = this.cameras.main;
            const { min, max, step } = BALANCE.dungeonZoom;
            cam.setZoom(Phaser.Math.Clamp(dy < 0 ? cam.zoom + step : cam.zoom - step, min, max));
        });

        // Pinch zoom — the touch counterpart of the wheel (same bounds, but
        // continuous). Reads the two touch pointers each frame, and counts
        // them only when both came down on the canvas: Phaser also makes
        // pointers of fingers on DOM controls over the game.
        //
        // The locked branch does two things the wheel's early return cannot.
        // It answers a pinch out loud (a two-finger gesture that silently
        // does nothing is the dead control doc 29 §3.2 argues against), and
        // it pins the camera back to `base` — because the Specs can LEAVE the
        // leader's hand mid-floor (given to an ally, swapped in the ground
        // menu, carried off by a leader switch) and a view that stayed pulled
        // out after the item went is the gate leaking.
        let pinchPrevDist = 0;
        this.onFrame('update', () => {
            // …and the pin-back below would undo its framing every frame.
            if (this.bossFloor.bossScene) {
                pinchPrevDist = 0;
                return;
            }
            const cam = this.cameras.main;
            const p1 = this.input.pointer1;
            const p2 = this.input.pointer2;
            // Two fingers on the FIELD: a thumb on a HUD control is not a
            // pinch (pinchingOnCanvas says why).
            const pinching = pinchingOnCanvas(this.input, this.game.canvas);

            if (!this.zoomUnlocked()) {
                pinchPrevDist = 0;
                if (pinching) this.refuseDungeonZoom();
                const rest = this.dungeonRestZoom();
                if (cam.zoom !== rest) cam.setZoom(rest);
                return;
            }

            if (!pinching) {
                pinchPrevDist = 0;
                return;
            }
            const dist = Phaser.Math.Distance.Between(p1!.x, p1!.y, p2!.x, p2!.y);
            if (pinchPrevDist > 0 && dist > 0) {
                const { min, max } = BALANCE.dungeonZoom;
                cam.setZoom(Phaser.Math.Clamp(cam.zoom * (dist / pinchPrevDist), min, max));
            }
            pinchPrevDist = dist;
        });

        // The pickup sounds, fetched now so the first pickup is on time.
        for (const { key } of Object.values(PICKUP_SFX)) this.battleSfx.preload(key);

        // Turn system setup
        await this.initTurnSystem(spawnX, spawnY);
        // A build superseded inside it returns quietly (`superseded()`)
        stillThisVisit();

        this.announceFloorEntry();
        // A choice the gate closed for somebody who was away: they, and the
        // party that left at once, read it here, the town's chat being gone.
        for (const line of this.run.isPit?.() ? this.pitGate.takeClosed() : []) this.dungeonTurnStore.addMessage(line);

        // Wired already when the turns started; a build that ended before
        // that (a boss passed without a fight) still needs its way home.
        this.wireEventHandlers();

        // Party presence sync + ghost reconciliation (throttled)
        this.onFrame('update', () => this.syncPartyPresence());
        // The Mega glow on a body whose Mega has no sprite (off until approved)
        this.onFrame('update', () => this.syncMegaGlows());

        // Chat bubbles (doc 23 §2): over our own sprite and same-floor
        // ghosts. postupdate glue keeps them on the 160ms glide tweens;
        // cleanupTurnSystem destroys them (floor advance AND shutdown).
        const reducedMotion = prefersReducedMotion();
        // …or a boss of the Pit, shouting (`shoutPitBoss`)
        const speaker = (key: string) => {
            if (key === this.shouter?.key) {
                const body = this.shouter.sprite();
                return body?.scene ? body : undefined;
            }
            return key === 'self' ? this.player?.sprite : this.partyPresence.ghosts.get(key)?.sprite;
        };
        this.chatBubbles = new ChatBubbleManager(this, (text, iconKey, maxWidthPx) =>
            createSpeechBubble(this, text, {
                maxWidthPx,
                // Read at CREATE time, not build time: the dungeon camera is
                // the one the player can pinch (1..10), and the raster rule
                // is only exact for the zoom the bubble was rasterised at.
                zoom: this.cameras.main.zoom,
                textSizeWorldPx: CHAT_BUBBLE_TEXT_WORLD_PX,
                depth: 61,
                reducedMotion,
                // Portrait reactions (doc 23 §11.1). A key the scene has not
                // loaded simply falls back to the text.
                ...(iconKey
                    ? { icon: emotePortraitIcon(iconKey) }
                    : {}),
            }),
            key => {
                const sprite = speaker(key);
                return sprite?.visible ? overheadStackFor(sprite) : null;
            },
        );
        // Just over the speaker's own drawn head (bubble-anchor.ts), which
        // also keeps it still when Idle's taller frame swaps in for Walk's.
        const bubbleAnchor = (key: string): OverheadPoint | null => {
            const sprite = speaker(key);
            return sprite?.visible ? chatBubbleAnchor(sprite) : null;
        };
        // Emotes (doc 23 §11.3) ride the same speakers and the same bubbles.
        this.emoteStage = createSceneEmoteStage({
            scene: this,
            bubbles: this.chatBubbles,
            portraits: this.portraitLoader,
            particles: this.particleLoader,
            reducedMotion,
            speaker: key => {
                // 'self' is our own body; anything else is a same-floor
                // ghost. A peer's emote can only ever reach THEIR ghost —
                // MP-1 and §11.5's 2.2.2 in one line.
                const driver =
                    key === 'self' ? this.player?.driver : this.partyPresence.ghosts.get(key)?.driver;
                return {
                    driver: driver ?? null,
                    head: bubbleAnchor(key),
                    spriteId: driver?.spriteId ?? null,
                    coat: driver?.portraitCoat,
                    // The MANIFEST, not what has loaded — see the accessor's
                    // own comment in pmd-animation-driver.ts.
                    hasAnimation: name => driver?.hasAnimationInManifest?.(name) ?? false,
                };
            },
        });
        this.onBus(AppEvents.CHAT_BUBBLE, ({ speakerId, text, emoteId, announce }) => {
            // A3-5c: any emote of ours is the wave the dreaming star waits for
            if (speakerId === CHAT_SELF && emoteId) this.floorEncounterController?.noteLocalEmote();
            if (!text || !this.chatBubbles || !this.scene.isActive()) return;
            // Speaker not on this floor (hub, other floor) — log line only
            if (!bubbleAnchor(speakerId)) return;
            const def = emoteId ? getEmoteDef(emoteId) : undefined;
            // An emote is PERFORMED (doc 23 §11.3), and announced, since it
            // is no chat line (owner 2026-12-03); everything else bubbles.
            if (def) {
                this.emoteStage?.perform(speakerId, def, text);
                if (announce) void this.talkAnnouncer.announce(announce, 'polite');
            } else this.chatBubbles.show(speakerId, text);
            this.chatBubbles.updatePositions(bubbleAnchor);
        });
        this.onFrame('postupdate', () => this.chatBubbles?.updatePositions(bubbleAnchor));

        // Co-op turn clock (owner report 2026-09-30): over whoever the round
        // is waiting on, once their turn has run past the grace. The same
        // crisp bubble and the same head anchor as chat, stacked over a chat
        // bubble when one is up. Depth 60 keeps it under a new chat bubble.
        this.turnClocks = new TurnClockLayer(text =>
            createSpeechBubble(this, text, {
                zoom: this.cameras.main.zoom,
                textSizeWorldPx: 8,
                depth: 60,
                // Rebuilt every second: a pop each time would be a flicker
                reducedMotion: true,
            }),
        );
        this.onFrame('postupdate', () => this.updateTurnClocks(bubbleAnchor));

        // A1-5 graypatch room: cheap per-frame room-transition poll
        this.onFrame('update', () => {
            if (this.graypatch && this.player) {
                this.graypatch.update(this.player.currentGridPosition);
            }
            // The tutorial memory room's soft wash, while the leader is in
            // the child's room (presentation only, same per-frame poll)
            const memoryLayout = this.tutorialMemoryLayout;
            if (this.tutorialMemoryRoom && memoryLayout && this.player) {
                const childRoom = this.roomIndexAt(memoryLayout.childAt);
                this.tutorialMemoryRoom.trackLeader(
                    childRoom < 0xf0 && this.roomIndexAt(this.player.currentGridPosition) === childRoom,
                );
            }
            // No-op unless an ambush is live, and O(enemies) when it is
            this.pollMonsterHouseCleared();
            // No-op unless the party reported a job of ours we could not confirm
            this.settleDoubtedJobs();
            // No-op unless a story encounter is staged on this floor
            this.floorEncounter.poll();
            // No-op unless a mini boss guards this Pit floor (doc 103 §2)
            this.pitMiniBoss?.poll();
            // No-op unless a Hiding floor's walk is open (doc 71 §15 item 7)
            this.bossFloor.pollHiding(() => !this.isDungeonInputCaptured() && !!this.player && !this.player.isMidStep);
            // The engine asks these first, as each player phase begins
            // (`onPlayerPhase`); this frame poll is for a phase already open
            // when a tip queues or the last dialog closes.
            this.pollTutorialMoments();
            this.pollRequestLeaveOffer();
        });

        // Weather overlay (doc 17). Built once per scene visit — floor
        // advances reuse it, because the store nulls `weather` in
        // resetForNewFloor and the poll below fades the old sky out and the
        // new one in for free. The store's signal is POLLED rather than
        // subscribed: a Phaser scene is not an injection context, and
        // reading a signal is cheaper than the effect() plumbing would be.
        this.weatherOverlay = new WeatherOverlayLayer({
            scene: this,
            reducedMotion,
            ensureTexture: spec => ensureWeatherTexture(this, spec, { sheets: this.sheetLoader }),
        });
        this.onFrame('update', (_time: number, delta: number) => {
            // A party floor's sky travels from its host, the frame it changes.
            this.floorWeather.tick();
            const overlay = this.weatherOverlay;
            if (!overlay) return;
            const weather = this.dungeonTurnStore.currentWeather();
            if (weather !== overlay.current()) void overlay.apply(weather);
            overlay.update(delta);
        });

        // Darkness (doc 30 §1.3), in the same poll and for the same reason a
        // scene is not an injection context. The mask redraws only when the
        // visible SET changed, so an undarkened floor pays two signal reads a
        // frame and a dark one pays one render-texture pass per step.
        this.onFrame('update', () => this.syncDarknessLayer());

        // A wild shiny on this floor is heard at once (owner 2026-12-25), and
        // its first sight (owner 2026-12-06) is the sparkle, the sound and
        // the log line. One pass over the enemies a frame on a floor with no
        // unseen shiny, which is nearly every floor.
        this.onFrame('update', () => this.watchShinySightings());

        // A detour room's (or a boss painting's) framing follows the zoom and
        // the viewport.
        this.onFrame('update', () => {
            this.frameBoundedRoom();
            this.frameHudBar();
        });
    }

    /** Mirror committed player actions into the floor protocol (doc 10 §2). */
    private mirrorActionToParty(action: {
        type: string;
        direction?: string;
        moveName?: string;
        itemKey?: string;
        targetPosition?: { x: number; y: number };
    }): void {
        if (!this.session.isActive() || !this.playerAdapter) return;
        // Parked on the stairs and the floor has agreed (`peerAtStairs`): we
        // are out of the round, so the idle "wait" the engine emits every
        // 350ms while it sits us aside says nothing the host can use. It used
        // to be the ONLY thing keeping the party's rounds moving — hence one
        // round-trip of latency per round, and a 60s backstop whenever one
        // went missing — and with the protocol rule in place it is just wire
        // traffic, ~85 messages for a full 30s vote window.
        if (
            action.type === 'wait' &&
            this.floorSync.isAtStairsShared(this.session.selfId)
        ) {
            return;
        }
        // Live travel speed (doc 10 §3), reported RAW: the host turns it into
        // an actions-per-round allowance in `clampAllowance`, which is the one
        // place that decision belongs. Clamping it to [1,2] here threw the
        // half-speed level away before it ever reached the wire, so a peer
        // slowed by a Slow Trap or a String Shot looked exactly like a peer at
        // normal speed — and the same clamp would have hidden any level the
        // host later learns to use.
        const spd = this.playerAdapter.stats.travelSpeed ?? 1;
        if (action.type === 'attack') {
            // Refused before any strike resolved (a seal, no PP): nothing to
            // draw, but the turn is still spent — and the swing still played
            this.submitAttack({
                action,
                vfx: [],
                sfx: {},
                hitDelayMs: 0,
                animMs: Math.round(this.playerAdapter.getAttackAnimMs()),
                followUp: false,
            }, spd);
        } else if (action.type === 'throwItem' && action.itemKey) {
            // A throw that flew is on the wire from its whirl
            // (`announceOwnThrow`, or `sendOwnThrow` for the host's to
            // resolve). One that never left the bag (an Embargo) still
            // spent the turn, and there is nothing for peers to replay.
            this.floorSync.submitIntent({ kind: 'wait', spd });
        } else if (action.type === 'wait') {
            this.floorSync.submitIntent({ kind: 'wait', spd });
        } else if (action.type === 'useItem' || action.type === 'giveItem' || action.type === 'placeItem') {
            // Items consume the turn — represent them as a wait on the wire.
            // A placed stack goes out before it as its own `dropItem`
            // (`onItemDropped`), which is what a teammate picks up.
            this.floorSync.submitIntent({ kind: 'wait', spd });
        } else if (action.type === 'megaEvolve') {
            // Mega Evolving costs the turn (`turn-engine.ts`), so it spends
            // the round as a plain wait, as a take does. The transform itself
            // goes out beside it as the `megaEvolve` cue (`megaEvolveLeader`),
            // which spends nothing: without this a peer got a free turn.
            this.floorSync.submitIntent({ kind: 'wait', spd });
        } else if (action.type === 'fish') {
            // A cast spends the turn as a plain wait too. The catch is this
            // player's own roster, so there is nothing for peers to replay
            // (doc 27 §2.3).
            this.floorSync.submitIntent({ kind: 'wait', spd });
        } else if (action.type === 'takeItem') {
            // A take spends the turn the same way, and goes out as the same
            // plain wait — deliberately NOT a new `peerCue` (ticket #3111).
            // Cue intents are numbered and retried, and an older host's
            // `parseIntentEnvelope` drops a cue it does not know without
            // acking it, which would stall every later action of ours.
            // Teammates see the emptied held slot through the combat sheet.
            this.floorSync.submitIntent({ kind: 'wait', spd });
        } else if (action.type === 'move' && action.targetPosition) {
            // Per committed STEP — the presence tick (100ms, latest-pos only)
            // used to swallow held movement into one intent, so 3 fast steps
            // counted as one round action and desynced turn accounting
            const to = { x: action.targetPosition.x, y: action.targetPosition.y };
            this.lastReportedPos = { ...to };
            this.lastMoveCommitAt = Date.now();
            this.floorSync.reportMove(
                to,
                this.roomIndexAt(to),
                spd,
                this.turnEngine?.consumeLastMoveSwap() || undefined,
            );
        }
    }

    /**
     * One of our strikes, at its hit frame (doc 51 §1), resolved by our own
     * engine: the floor host's on a co-op floor, which goes out as its
     * `strikeResolved` (doc 55 ticket 6), or either seat's on a spar, which
     * goes out as the `attack` (doc 25). A co-op non-host never gets here:
     * its strikes go to the host at decision time (`sendOwnStrike`). The
     * strike's other reports (a spar's hit on the other seat) were held by
     * FloorSync while it resolved (`onPlayerStrikeResolving`), and follow it
     * out from here.
     */
    private mirrorStrikeToParty(strike: PlayerStrike): void {
        try {
            if (!this.session.isActive() || !this.playerAdapter) return;
            const spd = this.playerAdapter.stats.travelSpeed ?? 1;
            if (this.floorSync.hostResolvesCombat()) this.submitHostStrike(strike, spd);
            else this.submitAttack(strike, spd);
        } finally {
            this.floorSync.releaseStrikeReports();
        }
    }

    /** One ordered item outcome, including the owner's self effect. */
    private renderUsedItem(item: UsedItemEvent, hosting: boolean): Promise<void> | void {
        if (item.action === 'throw') {
            this.renderThrownItem(item, hosting);
            return;
        }
        const own = item.peerId === this.session.selfId;
        for (const hit of item.hits ?? []) {
            if (hit.targetEnemyId) this.landStrikeHit(item.peerId, hit.targetEnemyId, hit, hosting);
        }
        if (own && item.self) {
            const self = item.self;
            // Status duration belongs to the item's stream too; replaying a
            // self-status must not draw from the host's enemy-AI stream.
            withSeededRng(partyStrikeSeed(this.run.floorSeed(this.dungeonTurnStore.floorNumber()), item.peerId, item.seq),
                () => this.turnEngine?.applyOwnStrikeSelf(self));
        }
        // A cue-only use already printed its detailed owner-local log.
        if (!own || item.self !== undefined) {
            for (const line of item.log) this.dungeonTurnStore.addMessage(line);
        }
        const def = getItemDef(item.itemKey);
        // A teammate ate a Dough Seed (#6643): our copy of the next floor
        // lays the same extra Poké piles as theirs. Our own was armed as we
        // ate it.
        if (!own && isDoughSeed(item.itemKey)) {
            this.run.armDoughSeed(this.dungeonTurnStore.floorNumber());
        }
        const ghost = this.partyPresence.ghosts.get(item.peerId);
        if (!own && ghost && def) {
            ghost.driver.playNamed(['food', 'berry', 'seed', 'drink'].includes(def.category) ? 'Eat' : 'Special0', ghost.direction);
        }
        const sprite = own ? this.player?.sprite : ghost?.sprite;
        if (def?.particle && sprite && (!own || item.self !== undefined)) {
            const center = sprite.getCenter();
            return playParticleEvent(this, this.particleLoader, { key: def.particle, mode: 'once' }, { x: center.x, y: center.y });
        }
        return undefined;
    }

    /**
     * FLOOR HOST, host-combat floor (doc 55 ticket 6): our strike goes out
     * as the same ONE ordered outcome a teammate's does — `strikeResolved`,
     * then its KOs — in place of the `peerActed` and per-enemy HP we used
     * to send. Its hits on teammates ride it too, whole (a heal, a cure, a
     * stat change, a shield, friendly fire), and each one's owner applies
     * them (`renderResolvedStrike`), as they do from a guest's strike:
     * `reportAttackHitPeer` sends nothing beside it. What it did to our own
     * leader is already on this body, and stays off.
     */
    private submitHostStrike(strike: PlayerStrike, spd: number): void {
        const adapter = this.playerAdapter!;
        const hits = strike.hits.filter(hit => hit.targetPeerId === undefined || hit.targetPeerId !== this.session.selfId);
        for (const hit of hits) {
            const id = hit.targetEnemyId ?? hit.targetEscortId;
            if (id !== undefined && hit.hpAfter !== undefined) this.lastEnemyHpSync.set(id, hit.hpAfter);
        }
        this.floorSync.submitHostStrike({
            moveName: strike.action.moveName ?? 'Tackle',
            // Our own Struggle goes out as the regular attack, as a guest's
            // does (`strike.struggle`), so no screen sets the weather of the
            // move it picked; for EXP it is still a move (owner 2026-12-07).
            regular: strike.action.moveName === undefined && strike.struggle !== true,
            direction: strike.action.direction ?? adapter.direction,
            at: { ...adapter.position },
            spd,
            strikes: [{
                vfx: strike.vfx,
                ...(Object.keys(strike.sfx).length > 0 ? { sfx: strike.sfx } : {}),
                hits,
            }],
            log: strike.log,
            defeats: hits.flatMap(hit => (hit.fainted && hit.targetEnemyId ? [hit.targetEnemyId] : [])),
            hitDelayMs: strike.hitDelayMs,
            animMs: strike.animMs,
            followUp: strike.followUp,
            ...(strike.swapWith !== undefined ? { swapWith: strike.swapWith } : {}),
        });
    }

    /**
     * Our own move landed on another player's mirror. The mirror is
     * cosmetic, so the owner applies the hit: from our strike's own
     * `strikeResolved` on a co-op floor (`submitHostStrike`), from this
     * report on a spar.
     */
    private reportPeerHit({ peerEntityId, moveName, hit }: EventMap[typeof AppEvents.PEER_ATTACK_HIT]): void {
        if (!this.session.isActive()) return;
        this.floorSync.reportAttackHitPeer(
            peerEntityId.replace(/^peer-/, ''),
            // Sparring (doc 25 §6): our SPEED stat decides where this hit
            // lands in the round's flush order.
            { ...hit, speed: this.playerAdapter?.stats.speed },
            moveName,
        );
    }

    /**
     * Another player's move on us, reported by itself (a spar's): resolved on
     * their client against their cosmetic mirror of us, so only WE can make
     * it real (doc 10 §2 owner authority). A heal, a cure or a raise caught
     * nobody in a blast: the hit's own lines say what it did.
     */
    private takePeerHit(targetPeerId: string, byPeerId: string, hit: PeerHit, moveName?: string): Promise<void> | void {
        if (targetPeerId !== this.session.selfId) return;
        if (!isSupportHit({ ...hit, targetPeerId })) {
            this.dungeonTurnStore.addMessage('dungeon.log.party.peer-friendly-fire', {
                name: this.session.peers().find(p => p.peerId === byPeerId)?.name ?? A_TEAMMATE,
                move: moveName ?? logLine('dungeon.log.party.plain-attack'),
            });
        }
        return this.turnEngine?.applyPeerAttackOnSelf(byPeerId, hit, moveName);
    }

    private submitAttack(
        strike: Pick<PlayerStrike, 'vfx' | 'sfx' | 'hitDelayMs' | 'animMs' | 'followUp'> & {
            action: { direction?: string; moveName?: string };
        },
        spd: number,
    ): void {
        const { action, vfx, followUp } = strike;
        this.floorSync.submitIntent({
            kind: 'attack',
            // Menu-picked moves carry no direction — use the live facing
            // (the same one the local CombatResolver aims with)
            direction: action.direction ?? this.playerAdapter!.direction,
            moveName: action.moveName ?? 'Tackle',
            spd,
            // Resolved VFX geometry: observers replay the same particles at
            // the same tiles (no ghost dependency)
            vfx: vfx.length > 0 ? vfx : undefined,
            // The swing's shape and its sounds: every observer runs this
            // strike on the same timeline we just did (doc 51 §2)
            hitDelayMs: strike.hitDelayMs,
            animMs: strike.animMs,
            sfx: strike.sfx,
            ...(followUp ? { followUp } : {}),
        });
    }

    /**
     * Anti-drift rollback (doc 10 §4): warp the local player to the host's
     * authoritative tile — grid + sprite + camera together (the warpTo
     * pattern; mutating the position alone silently desyncs the sprite).
     */
    private rollbackPlayerTo(target: GridPosition, message?: LogLine): boolean {
        if (this.cutsceneActive) return false;
        if (!this.playerAdapter || !this.entityGrid) return false;
        // The tile came from somewhere else (the host's copy, a remembered
        // spot): never stand inside a wall of THIS floor (owner 2026-12-02),
        // nor in water or lava the leader cannot enter (#6099). The nearest
        // free ground the stairs can be walked to from instead, and the host
        // hears it, so the party's copy follows.
        const at = this.standableNear(target);
        if (!at) return false;
        const corrected = at.x !== target.x || at.y !== target.y;
        const from = { ...this.playerAdapter.position };
        if (from.x === at.x && from.y === at.y) return true;
        // Commit occupancy first. Warping first mutates the adapter's position,
        // so a refused grid move leaves the sprite at `at` while the spatial
        // index still owns `from` — exactly the split rollback is meant to fix.
        // A stale teammate mirror yields the authoritative tile; a real body
        // does not, and the caller retries without ever stacking entities.
        // The one real body that trades back is the shopkeeper our own
        // refused walk past him put there (owner 2026-10-05).
        if (
            !this.turnEngine?.swapBackShopkeeper(at) &&
            !this.entityGrid.claimStep(this.playerAdapter, from, { ...at })
        ) {
            return false;
        }
        this.playerAdapter.warpTo({ ...at });
        this.lastReportedPos = { ...at };
        if (corrected && this.session.isActive() && this.floorSync.isSyncing()) {
            this.floorSync.reportMove({ ...at }, this.roomIndexAt(at));
        }
        if (message) this.dungeonTurnStore.addMessage(message);
        return true;
    }

    /**
     * `at` when the leader can stand there on this build (no wall, and
     * liquid only by its own traversal), else the nearest free ground the
     * stairs can be walked to from (`standableNear`, `lib/party-tiles.ts`);
     * null when none is near.
     */
    private standableNear(at: GridPosition): GridPosition | null {
        const data = this.dungeonRenderer?.getDataManager();
        if (!data) return { ...at };
        const engine = this.turnEngine;
        const leader = this.playerAdapter;
        return standableNear(at, {
            floor: data,
            width: this.floorWidth(),
            stairs: this.dungeonState.getStairLocations(),
            canEnter: (x, y) => {
                const tile = data.getTileAt(x, y);
                if (!tile || tile.type === 0) return false;
                return engine && leader
                    ? engine.isWalkableFor(leader, { x, y })
                    : isGroundAt(data, x, y);
            },
            free: (x, y) => {
                const occupant = this.entityGrid?.getAt({ x, y });
                return !occupant || occupant === leader;
            },
        });
    }

    /** The built floor's width in tiles, the bound of a stairs flood. */
    private floorWidth(): number {
        return (
            this.last(this.dungeonGenerationResult?.generationSteps)?.dungeon_data.list_tiles
                // the standard PMD floor, as `TurnEngine.findRandomWalkableTile` reads it
                .length ?? 56
        );
    }

    /**
     * A host-ordered enemy step owns its destination over our unacknowledged
     * local walk. The floor reducer has already applied the enemy event when
     * this runs, so a different shared self tile proves the body on `to` is
     * optimistic. Roll it back now instead of making enemy reconciliation
     * wait for the later moveRejected event (or the multi-second drift path).
     */
    private yieldOptimisticPlayerTile(to: GridPosition): void {
        if (!this.playerAdapter || !this.entityGrid) return;
        if (this.entityGrid.getAt(to) !== this.playerAdapter) return;
        const shared = this.floorSync.selfSharedPos();
        if (!shared || (shared.x === to.x && shared.y === to.y)) return;
        this.rollbackPlayerTo(shared, logLine('dungeon.log.party.lost-tile-race'));
    }

    /**
     * Our half of a PMD swap (doc 10 §3.1): we and a teammate walked into
     * each other and the host moved us into the tile they vacated. That
     * is one step, and it plays as one — `DungeonPlayer.displaceWalkTo`, the
     * follower's own walk — where it used to go through `rollbackPlayerTo`
     * and its warp flight, which is the teammates-"teleporting" of the
     * 2026-09-22 owner report. The rollback stays what it is for a
     * `moveRejected`, a race the host refused.
     *
     * Grid, sprite and camera still move together: the walk fixes the grid
     * position on entry (the warpTo rule) and only the sprite travels. The
     * teammate's mirror is still indexed on the tile we are walking INTO —
     * their presence cannot move it while we hold their destination — so the
     * step is a `claimStep`: the mirror yields and parks on our old tile,
     * which is exactly where the swap put them.
     *
     * When the body cannot walk right now (mid-step, mid-swing, a warp in
     * flight, too far to cover in one step) the old warp path runs.
     */
    private displacePlayerTo(at: GridPosition, message?: LogLine): void {
        if (this.cutsceneActive) return;
        if (!this.playerAdapter || !this.entityGrid) return;
        const from = { ...this.playerAdapter.position };
        if (from.x === at.x && from.y === at.y) return;
        if (!this.player?.displaceWalkTo(at.x, at.y)) {
            this.rollbackPlayerTo(at, message);
            return;
        }
        this.entityGrid.claimStep(this.playerAdapter, from, { ...at });
        this.lastReportedPos = { ...at };
        if (message) this.dungeonTurnStore.addMessage(message);
    }

    /**
     * We walked into a teammate PLAYER and bumped (owner 2026-11-06): a swap
     * between two players is mutual, so the step is refused like a wall and
     * our turn is not spent. The walk still goes to the host, as an offer:
     * if they walk back into us this round it orders the swap for both of
     * us (`FloorHost.offerSwap`). Said once per press, beside the bump.
     */
    private bumpIntoTeammate(teammate: DungeonEntity, at: GridPosition): void {
        if (!this.session.isActive() || !this.playerAdapter) return;
        const spd = this.playerAdapter.stats.travelSpeed ?? 1;
        this.floorSync.offerSwap({ x: at.x, y: at.y }, this.roomIndexAt(at), spd);
        const peerId = [...this.peerMirrors].find(([, mirror]) => mirror === teammate)?.[0];
        const name = this.session.peers().find(p => p.peerId === peerId)?.name;
        this.dungeonTurnStore.addMessage('dungeon.log.party.swap-bump', { name: name ?? A_TEAMMATE });
    }

    /**
     * The host ordered a put-back: the wares lie on Kecleon's shelf again, on
     * every floor. The returner laid its own at once, but may have lost them
     * since: until this event the ledger still calls the ware theirs, so
     * picking it up again is refused as spent, and a snapshot retires it.
     */
    private layReturnedWares(peerId: string, items: readonly ShopDebtEntry[]): void {
        for (const { at, itemKey, count, price } of items) {
            if (peerId === this.session.selfId && !this.ownReturnIsMissing(at)) continue;
            this.dungeonState.setShopItemAt(at.x, at.y, itemKey, count, price);
            EventBus.emit(AppEvents.ITEM_DROPPED, {
                x: at.x,
                y: at.y,
                itemKey,
                count,
                replicated: true,
                shopReturn: true,
            });
        }
    }

    /**
     * Did the ware we put back on `at` vanish from our floor? Not when
     * something lies there, nor when we took it again: still held, or
     * already settled with that newer claim on its way to the host.
     */
    private ownReturnIsMissing(at: GridPosition): boolean {
        const lying = this.dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
        if (lying && !lying.pickedUp) return false;
        const held = this.dungeonTurnStore.unpaidItems().some(({ from }) => from.x === at.x && from.y === at.y);
        return !held && !this.floorSync.claimQueued(at);
    }

    /**
     * We lost the race for an item we had already picked up
     * (`onClaimRejected`): it goes back out of the run's money, the ally's
     * hand or the bag, and off our floor, whoever won it.
     */
    private loseClaim(at: GridPosition, itemKey: string, count: number, holderId?: string): void {
        // Poké piles were banked into run money on pickup — refund
        // the money, not the bag, or racing a pile duplicates it
        if (itemKey === POKE_MONEY_ITEM_ID) {
            this.dungeonTurnStore.earnRunMoney(-count);
            this.dungeonTurnStore.addMessage('dungeon.log.party.lost-poke-race');
        } else {
            this.dungeonTurnStore.addMessage('dungeon.log.party.lost-item-race');
            this.giveUpPickup(at, itemKey, count, holderId);
        }
        // Whoever won it, the tile is spent — clear it here too, or
        // we walk back onto our own stale copy and try again
        this.retireClaimedTile(at.x, at.y);
    }

    /**
     * Take a refused item back out of where its pickup put it: the hand of
     * the ally whose Pickup found it (`holderId`), else the bag. A find the
     * leader took from that hand before the answer came is in the bag.
     */
    private giveUpPickup(at: GridPosition, itemKey: string, count: number, holderId?: string): void {
        if (holderId !== undefined && this.turnEngine?.losePickupFind(holderId, itemKey)) return;
        // A lost race on a SHOP ware also drops the hold, or the party would
        // owe Kecleon for an item it never got (doc 30 §1.3).
        this.dungeonTurnStore.releaseUnpaid(itemKey, { x: at.x, y: at.y });
        // A hand holds one, whatever the stack it was found in.
        this.dungeonTurnStore.removeFromInventory(itemKey, holderId === undefined ? count : 1);
        for (const [missionId, item] of this.missionItemTiles ?? []) {
            if (item.at.x === at.x && item.at.y === at.y) DungeonScene.treasures(this).refused(missionId);
        }
    }

    /**
     * Undo a pickup the host refused for distance (`onClaimOutOfReach`): what
     * went into the bag, an ally's hand or the run's money comes out, and the
     * item lies on its tile again for whoever walks to it. `kept` false: it
     * was a blast's or a trap's, and nothing of ours to give back.
     */
    private undoPickup(at: GridPosition, itemKey: string, count: number, kept: boolean, holderId?: string): void {
        if (kept && itemKey === POKE_MONEY_ITEM_ID) {
            this.dungeonTurnStore.earnRunMoney(-count);
        } else if (kept) {
            this.giveUpPickup(at, itemKey, count, holderId);
        }
        if (kept) this.dungeonTurnStore.addMessage('dungeon.log.party.claim-out-of-reach');
        if (this.dungeonState.putItemBack(at.x, at.y)) this.redrawFloorItems();
    }

    /**
     * A floor item on this tile has been claimed — by a teammate, or by us
     * and then refused. Either way it is spent for good, so take it off our
     * own floor and re-render, exactly as a local pickup does.
     *
     * Every client keeps its own copy of the floor's items; the claim list
     * is the only shared fact about them. Leaving our copy standing after
     * the claim is what let one object be banked twice: the tile kept
     * offering itself, and for an item the thrower had MATERIALISED on its
     * own floor (a thrown gift, doc 06 §3.6) the second bank had no
     * matching refusal to undo it until the host started rejecting out
     * loud. Retiring the tile means the second pickup never starts.
     */
    private retireClaimedTile(x: number, y: number): void {
        if (!this.dungeonState.retireClaimedItem(x, y)) return;
        this.redrawFloorItems();
    }

    /**
     * Self-position drift back-stop (doc 10 §4): the enemy/ghost reconcilers
     * cover everyone EXCEPT our own player — a lost move intent (or a missed
     * rejection) leaves our sprite somewhere the shared state never agreed
     * to. When we've been quiet long enough that every echo must have landed
     * and the shared state STILL disagrees for several consecutive ticks,
     * snap to it.
     */
    private reconcileSelfPosition(): void {
        if (this.cutsceneActive) {
            this.selfDriftStrikes = 0;
            return;
        }
        if (!this.floorSync.isSyncing() || !this.playerAdapter) return;
        // Off the grid while waiting on the stairs — nothing to reconcile,
        // and a warp/moveEntity would fight the intentional removal
        if (this.waitingAtStairs) return;
        if (this.player?.isMidStep) {
            this.selfDriftStrikes = 0;
            return;
        }
        if (Date.now() - this.lastMoveCommitAt < 1500) {
            this.selfDriftStrikes = 0;
            return;
        }
        const shared = this.floorSync.selfSharedPos();
        if (
            !shared ||
            (shared.x === this.playerAdapter.position.x &&
                shared.y === this.playerAdapter.position.y)
        ) {
            this.selfDriftStrikes = 0;
            return;
        }
        this.selfDriftStrikes++;
        // First heal (~500ms of stable disagreement): positions are
        // self-reported, so a lost move packet is fixed by re-announcing
        // where we really stand — no rubber-banding for the player
        if (this.selfDriftStrikes === 5) {
            const pos = this.playerAdapter.position;
            this.floorSync.reportMove({ x: pos.x, y: pos.y }, this.roomIndexAt(pos));
            return;
        }
        // Last resort (~1.5s): the re-report didn't take either (contested
        // tile, repeated rejection) — the shared state wins, snap to it
        if (this.selfDriftStrikes < 15) return;
        this.selfDriftStrikes = 0;
        // Never snap onto a tile someone else holds locally — retry next tick
        const occupant = this.entityGrid?.getAt(shared);
        if (occupant && occupant !== this.playerAdapter) return;
        this.rollbackPlayerTo(shared);
    }

    /** Broadcast our floor/HP/position and mirror same-floor peers as ghosts. */
    private syncPartyPresence(): void {
        if (!this.session.isActive()) return;
        // The hold is over: the next refused action says so again.
        if (this.actionHeldNoted && !this.actionsHeld()) this.actionHeldNoted = false;
        // Per-frame (not throttled): markers must track sprites smoothly
        this.partyPresence.frame();
        if (!this.partyPresence.tickDue(Date.now())) return;

        const adapter = this.playerAdapter;
        if (adapter) {
            if (this.lastCueLevel !== undefined && adapter.stats.level > this.lastCueLevel) {
                this.floorSync.submitIntent({ kind: 'peerCue', cue: 'levelUp', level: adapter.stats.level });
            }
            this.lastCueLevel = adapter.stats.level;
            this.session.updateLocalStatus({
                ...dungeonPresenceStatus(adapter, {
                    dungeonId: this.partyDungeonId(),
                    floor: this.dungeonTurnStore.floorNumber(),
                    midStep: !!this.player?.isMidStep,
                }),
                // Our team's weather abilities: the floor host settles the
                // sky from every team's (floor-weather.ts).
                wab: teamWeatherAbilities(weatherSetterVerdicts(this.ownTeamBodies())),
            });
            this.checkStrandedDown();
            if (BALANCE.rescueShortcuts.enabled) this.shareJobsForShortcuts();
            this.handEscortToParty();
            if (this.floorSync.isCatchingUp()) return;
            this.syncFloorProtocol(adapter.position);
            if (adapter.stats.hp > 0) {
                this.tryReviveFallenTeammate(adapter.position);
            }
        }
        if (this.floorSync.isCatchingUp()) return;
        this.reconcileGhosts();
        // The minimap's teammate markers track them from here (doc 10 §5): the
        // notice publishes a fall the instant the faint is ordered, and this
        // keeps both lists honest afterwards — a step, a revive, a disconnect,
        // or a body whose last reported tile arrives a sample late.
        this.publishTeammates();
        this.reconcileReplicatedEnemies();
        void this.reconcileReplicatedEscorts();
        this.reconcileSelfPosition();
    }

    /**
     * Puppet drift back-stop (doc 10 §4): events missed around the floor-join
     * window (or a skipped application) leave an enemy a step out of place
     * forever — the reducer state is authoritative, so any mismatch that
     * survives two consecutive ticks (~400ms, i.e. not an in-flight glide)
     * snaps the local copy to it.
     */
    private reconcileReplicatedEnemies(): void {
        if (this.floorSync.isHosting() || !this.turnEngine || !this.entityGrid) return;
        // WHO first (doc 51 §3), then where: this loop only moves bodies
        // that exist, so a missing, extra or wrong-species enemy is the
        // repair's to settle.
        const roster = this.floorSync.sharedEnemyRoster();
        // Life before bodies: a copy the host's HP stands back up is not
        // one for the repair to build a second time.
        if (roster && this.floorSync.strikesViaHost()) this.takeHostEnemyVitals(roster);
        if (roster) void this.repairEnemyRoster(roster);
        const states = this.floorSync.enemyStates();
        for (const [id, live] of Object.entries(states)) {
            const enemy = this.enemies.find(e => e.id === id);
            if (!enemy || enemy.stats.hp <= 0) {
                this.enemyDriftStrikes.delete(id);
                continue;
            }
            const posKnown = live.pos.x >= 0;
            const posMatches =
                !posKnown ||
                (enemy.position.x === live.pos.x && enemy.position.y === live.pos.y);
            const dirMatches = !live.dir || enemy.direction === live.dir;
            if (posMatches && dirMatches) {
                this.enemyDriftStrikes.delete(id);
                if (live.hp >= 0 && enemy.stats.hp !== live.hp) {
                    enemy.stats.hp = Math.min(enemy.stats.maxHp, live.hp);
                }
                continue;
            }
            const strikes = (this.enemyDriftStrikes.get(id) ?? 0) + 1;
            if (strikes < 2) {
                this.enemyDriftStrikes.set(id, strikes);
                continue;
            }
            this.enemyDriftStrikes.delete(id);
            if (posMatches) {
                // Facing-only drift: snap the pose in place
                enemy.warpTo({ ...enemy.position }, live.dir as Direction8);
            } else {
                // A teammate mirror yields the tile (EntityGrid.claimStep);
                // a real body keeps it and we retry next tick.
                if (!this.entityGrid.claimStep(enemy, { ...enemy.position }, { ...live.pos })) {
                    continue;
                }
                enemy.warpTo({ ...live.pos }, live.dir as Direction8);
            }
            if (live.hp >= 0) enemy.stats.hp = Math.min(enemy.stats.maxHp, live.hp);
        }
    }

    /**
     * Host-combat floor, non-host (doc 55 §4.6): the floor host's word on
     * every enemy's HP and life is final, so each local copy that disagrees
     * takes it on the reconcile tick — a living one its HP, and one that
     * died here while the host still has it standing gets back up. Nothing
     * else can heal that split: `setReplicatedEnemyHp` ignores a dead copy,
     * and the drift loop below only touches living ones.
     *
     * A body the host has at 0 HP but not yet defeated is left alone: its
     * defeat is ordered right behind that HP, and that path faints it. A body
     * missing altogether is the roster repair's to build.
     */
    private takeHostEnemyVitals(roster: SharedEnemyRoster): void {
        const engine = this.turnEngine;
        if (!engine) return;
        const defeated = new Set(roster.defeated);
        let revived = false;
        for (const [id, live] of Object.entries(roster.enemies)) {
            if (live.hp <= 0 || defeated.has(id) || this.faintingEnemies.has(id)) continue;
            const enemy = engine.findEnemyBody(id);
            if (!enemy) continue;
            const hp = Math.min(enemy.stats.maxHp, live.hp);
            if (enemy.stats.hp === hp) continue;
            if (enemy.stats.hp <= 0) {
                mplog('resync', `${id} is down here but standing on the host at ${hp} HP — taking the host's`);
                revived = true;
            }
            enemy.stats.hp = hp;
        }
        if (revived) this.enemies = engine.getAllEnemies() as EnemyEntity[];
    }

    /** Keep shared mission escorts on the host's live position and HP. */
    private async reconcileReplicatedEscorts(
        adopted?: Readonly<Record<string, EscortLiveState>>,
    ): Promise<void> {
        if (this.floorSync.isHosting() || !this.turnEngine || !this.entityGrid) return;
        const states = adopted ?? this.floorSync.escortStates();
        for (const [id, live] of Object.entries(states)) {
            let escort = this.entityGrid.getAllAllies().find(ally => ally.id === id);
            if (live.defeated || live.hp <= 0) {
                if (escort) this.turnEngine.defeatReplicatedEscort(id);
                this.escortDriftStrikes.delete(id);
                continue;
            }
            if (!escort) {
                await this.spawnReplicatedEscort(live);
                escort = this.entityGrid.getAllAllies().find(ally => ally.id === id);
                if (!escort) continue;
            }
            if (escort.stats.hp !== live.hp) this.turnEngine.setReplicatedEscortHp(id, live.hp);
            const posMatches = escort.position.x === live.pos.x && escort.position.y === live.pos.y;
            const dirMatches = escort.direction === live.dir;
            if (posMatches && dirMatches) {
                this.escortDriftStrikes.delete(id);
                continue;
            }
            const strikes = (this.escortDriftStrikes.get(id) ?? 0) + 1;
            if (strikes < 2) {
                this.escortDriftStrikes.set(id, strikes);
                continue;
            }
            this.escortDriftStrikes.delete(id);
            if (!posMatches && !this.entityGrid.claimStep(escort, { ...escort.position }, { ...live.pos })) {
                continue;
            }
            (escort as EnemyEntity).warpTo({ ...live.pos }, live.dir as Direction8);
        }
    }

    private async spawnReplicatedEscort(live: EscortLiveState): Promise<void> {
        const grid = this.entityGrid;
        const engine = this.turnEngine;
        const floor = this.dungeonTurnStore.floorNumber();
        if (!grid || !engine) return;
        let gridLoads = this.escortsLoading.get(grid);
        if (gridLoads?.has(live.escortId)) return;
        if (!gridLoads) {
            gridLoads = new Map();
            this.escortsLoading.set(grid, gridLoads);
        }
        const pending = (async () => {
            const sprite = getPMDSpriteInfo(live.species);
            const moves = await getDefaultMoveset(live.species, live.level);
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                sprite.spriteId,
                live.species,
                { animations: animationsForMoves(moves) },
            );
            if (
                !manager || this.entityGrid !== grid || this.turnEngine !== engine ||
                this.dungeonTurnStore.floorNumber() !== floor
            ) return;
            if (grid.getAllAllies().some(ally => ally.id === live.escortId)) return;
            // The authoritative entry can disappear while sprite assets are
            // loading (for example, the escort faints before a floor change).
            // Never fall back to the stale pre-await snapshot: it could revive
            // that escort on the newly built floor.
            const current = this.floorSync.escortStates()[live.escortId];
            if (!current) return;
            if (current.defeated || current.hp <= 0) return;
            // A real body on its tile keeps it, and the next tick asks again.
            // Checked before the body is built: one the grid refuses is on no
            // list, so its sprite would stand there until the run ends.
            const occupant = grid.getAt(current.pos);
            if (occupant && !occupant.isRemotePeer) return;
            const stats = createEntityStats(live.species, live.level);
            stats.maxHp = current.maxHp;
            stats.hp = Math.max(1, Math.min(current.maxHp, current.hp));
            const escort = new EnemyEntity(
                live.escortId,
                live.species,
                sprite.spriteId,
                { ...current.pos },
                this,
                new PMDAnimationDriver(this, manager),
                stats,
                moves,
            );
            escort.isAlly = true;
            escort.direction = current.dir as Direction8;
            // The tile may be taken by now: no second figure on it (#7741).
            if (grid.claim(escort)) engine.refreshEntities();
            else escort.destroy();
        })();
        gridLoads.set(live.escortId, pending);
        try {
            await pending;
        } finally {
            if (gridLoads.get(live.escortId) === pending) {
                gridLoads.delete(live.escortId);
            }
        }
    }

    /** Position/room reporting, once per presence tick. */
    private syncFloorProtocol(pos: GridPosition): void {
        // Scripted walks are presentation, never movement intents or automatic
        // combat passes. A reader must not advance the host's enemy round.
        // A Hiding floor's walk is the party walking for real: its steps report.
        if (this.cutsceneActive || (this.bossArena && !this.bossIntroDone && !this.bossFloor.hidingWalkOpen())) return;
        // Heal the two-hosts join race before anything relies on isHosting()
        this.floorSync.reevaluateHost();
        const roomIndex = this.roomIndexAt(pos);
        // Fallback position report — steps report themselves per commit in
        // mirrorActionToParty; this covers warps/traps/revives. Mid-step is
        // excluded so the tick can't double-report a step whose commit
        // landed before its onPlayerActionCommitted fired.
        if (
            !this.player?.isMidStep &&
            (pos.x !== this.lastReportedPos.x || pos.y !== this.lastReportedPos.y)
        ) {
            this.lastReportedPos = { ...pos };
            this.floorSync.reportMove({ x: pos.x, y: pos.y }, roomIndex);
        }

        // Round lockstep (doc 10 §3): a player who can't act right now —
        // downed awaiting revive, waiting on the stairs, or watching a
        // scripted cutscene — auto-passes so the party's rounds never stall
        // on them. The cutscene case was the gap: `timeoutRound` exempted
        // watchers from the AFK drop but they still COUNTED as engaged, so a
        // watcher in combat range held the round hostage for the full 60s
        // backstop, every round, while their teammates were mid-fight.
        //
        // The stairs case is now a PROTOCOL rule (`peerAtStairs`): once the
        // host has ordered it we gate nobody, so passing is pointless — and
        // worse than pointless, since an unengaged peer's turn gate is always
        // open and this tick would fire a `wait` intent every 100ms forever.
        // The auto-pass still covers the window before that echo lands.
        const stairsPending =
            this.waitingAtStairs && !this.floorSync.isAtStairsShared(this.session.selfId);
        if (
            this.playerAdapter &&
            (this.playerAdapter.stats.hp <= 0 || stairsPending || this.cutsceneActive) &&
            this.floorSync.myTurn()
        ) {
            this.floorSync.submitIntent({ kind: 'wait' });
        }
    }

    /**
     * In-session co-op revive, reviver side (doc 10 §5): standing on a
     * fallen teammate's tile with a Reviver Seed in the bag spends it and
     * sends the revive through the floor host.
     */
    private tryReviveFallenTeammate(myPos: GridPosition): void {
        // A revived teammate can fall again on the same floor: forget the
        // seed we already spent on them (and the hint we already gave) the
        // moment they are back up, or the second rescue is impossible.
        for (const peerId of [...this.revivesSent]) {
            if (!this.floorSync.isDownedShared(peerId)) this.revivesSent.delete(peerId);
        }
        for (const peerId of [...this.fallenHinted]) {
            if (!this.floorSync.isDownedShared(peerId)) this.fallenHinted.delete(peerId);
        }
        const fallen = this.session
            .peersOnFloor(this.dungeonTurnStore.floorNumber())
            .find(p => p.hp <= 0 && p.maxHp > 0 && p.x === myPos.x && p.y === myPos.y);
        if (!fallen || this.revivesSent.has(fallen.peerId)) return;
        // Spend nothing until the HOST agrees they are down: presence can
        // show hp<=0 a beat before the ordered `peerFainted` lands, and the
        // host refuses a revive for someone it does not yet have on the
        // downed list — which would burn the seed for nothing.
        if (!this.floorSync.isDownedShared(fallen.peerId)) return;
        // Plain seed spends first; the premium Max Reviver Seed only as a
        // fallback (same order as the engine's own faint intercept)
        const seedKey = ['reviver_seed', 'max_reviver_seed'].find(key =>
            this.dungeonTurnStore.inventory().some(i => i.itemKey === key && i.count > 0),
        );
        if (!seedKey) {
            if (!this.fallenHinted.has(fallen.peerId)) {
                this.fallenHinted.add(fallen.peerId);
                this.dungeonTurnStore.addMessage('dungeon.log.party.peer-fallen', {
                    name: fallen.name,
                });
            }
            return;
        }
        this.dungeonTurnStore.removeFromInventory(seedKey, 1);
        this.dungeonTurnStore.addMessage('dungeon.log.party.peer-revive-sent', {
            item: indefiniteItem(seedKey),
            name: fallen.name,
        });
        this.sendTeammateRevive(fallen.peerId, seedKey);
    }

    /**
     * Ask the host to stand a teammate back up, and REMEMBER that we paid for
     * it (doc 10 §5). The seed is already out of the bag by the time this runs
     * — whichever of the three ways it left (stepping onto the body, the bag's
     * picker, a throw onto the tile) — so this is the one place that knows a
     * refund is owed until the host answers.
     *
     * The ledger is keyed by the BODY, not by the seed: two seeds cannot be
     * in flight for the same teammate (`revivesSent` is the same set the
     * step-on path has always used), so one entry per peer is exactly right.
     */
    private sendTeammateRevive(peerId: string, seedKey: string): void {
        this.revivesSent.add(peerId);
        this.pendingRevives.set(peerId, seedKey);
        // Not even queued (no floor, or a desync, which drops every intent):
        // nothing will ever answer it, so the seed comes back now.
        if (!this.floorSync.reviveTeammate(peerId)) this.refundRevive(peerId, 'unanswered');
    }

    /**
     * A revive we paid for is not going to happen — put the seed back
     * (owner's Q3 answer, doc 39 §2.12 and §3.1, as re-decided for an
     * outbox that keeps a given-up intent: doc 55 §4.6), so a seed is never
     * spent on a revive that did not happen:
     *
     * - `refused`: the host said no (`reviveRejected`, nobody down under that
     *   id), or we could see locally that there was nothing to aim at.
     * - `unanswered`: the request never got a verdict, and never will. It
     *   could not be queued; a snapshot covered its seq and still has the
     *   body down (`onReviveUnanswered`); or the floor ended with it still
     *   in the outbox (`refundUnansweredRevives`, at the next floor build).
     *
     * Never on a local timer while the intent is still in the outbox: doc
     * 39's resend is what turns a slow intent into a delivered one, and an
     * outbox that gives up keeps the intent and resends it once the host's
     * snapshot lands (`sweepIntentOutbox`). A refund then would hand the seed
     * back to a player whose late `peerRevived` still lands, which is a
     * duplicated item and the worse of the two bugs.
     */
    private refundRevive(peerId: string, why: 'refused' | 'unanswered' = 'refused'): void {
        const seedKey = this.pendingRevives.get(peerId);
        if (!seedKey) return;
        this.pendingRevives.delete(peerId);
        this.revivesSent.delete(peerId);
        this.putSeedBack(peerId, seedKey, why);
    }

    /**
     * The floor changed with revives still waiting on the host (doc 10 §5):
     * the floor they were for is gone, and the outbox with it, so none of
     * them can be answered now. Each seed goes back, with its line.
     */
    private refundUnansweredRevives(): void {
        for (const peerId of [...this.pendingRevives.keys()]) this.refundRevive(peerId, 'unanswered');
    }

    /**
     * The one place a spent revive seed goes back in the bag, and says so.
     * Separate from the ledger above because a spend we refuse LOCALLY (see
     * the PEER_REVIVE_REQUEST listener) must not touch an entry that belongs
     * to an intent still waiting on the host.
     */
    private putSeedBack(peerId: string, seedKey: string, why: 'refused' | 'unanswered' = 'refused'): void {
        const name =
            this.session.peers().find(p => p.peerId === peerId)?.name ?? A_TEAMMATE;
        const item = itemConfigOf(seedKey)?.name ?? seedKey;
        // A bag that filled up while the seed was in flight can refuse it
        // back. Say so rather than dropping it into nothing.
        const back = this.dungeonTurnStore.addToInventory(seedKey, 1, { returned: true });
        const key = why === 'unanswered'
            ? back ? 'story.party.log.revive-unanswered' : 'story.party.log.revive-unanswered-full'
            : back ? 'dungeon.log.party.revive-refunded' : 'dungeon.log.party.revive-refund-full';
        this.dungeonTurnStore.addMessage(key, { item, name });
    }

    /**
     * An item hit the floor (full-bag swap, Trip trap, a throw's landing or
     * hand-off) — re-render, and in a party tell everyone else, or the stack
     * would exist on our client alone and nobody could pick it up (doc 10
     * §2).
     *
     * A drop that left OUR bag (`fromBag`) is owed back if the floor host
     * never gets it (doc 39 §3.1 step 11, #6482): one that could not even be
     * queued is refunded here, one still in the outbox when the floor ends
     * by `refundUnsentItems`. A hand-off that was not queued sends no cue.
     */
    private onItemDropped(data: EventMap[typeof AppEvents.ITEM_DROPPED]): void {
        this.redrawFloorItems();
        // The partners leave it where the leader put it (Item Gatherer).
        if (data.fromBag) this.dungeonState.markPutDown(data.x, data.y);
        if (!this.session.isActive() || data.replicated || data.shopReturn) return;
        // What a trade refuses cannot change hands on the floor either (doc
        // 100 §4.8): it stays on ours, and no other game hears of it.
        if (!data.spawned && !isTradeable(data.itemKey)) {
            this.dungeonState.markOwnItem(data.x, data.y);
            if (this.session.peersOnFloor(this.dungeonTurnStore.floorNumber()).length > 0) {
                this.dungeonTurnStore.addMessage('dungeon.log.mp.own-floor', {
                    item: getItemDef(data.itemKey)?.name ?? data.itemKey,
                });
            }
            return;
        }
        const catcher = data.catcherEntityId?.replace(/^peer-/, '');
        const count = data.count ?? 1;
        const queued = this.floorSync.reportItemDropped(
            { x: data.x, y: data.y },
            data.itemKey,
            count,
            catcher,
            data.fromBag === true,
            data.spawned === true,
        );
        if (!queued) {
            if (data.fromBag) this.refundUnqueuedDrop({ x: data.x, y: data.y }, data.itemKey, count);
            return;
        }
        // A throw a teammate caught is a hand-off (doc 55 §4.8).
        if (catcher) {
            this.floorSync.submitIntent({ kind: 'peerCue', cue: 'give', itemKey: data.itemKey, targetPeerId: catcher });
        }
    }

    /**
     * Why we may not take what lies on `at` (doc 100 §4.8): it is another
     * player's goods and today's limit has no room for the whole stack. Null
     * for everything else: the floor's loot, our own drop, a quest item.
     */
    private floorItemRefusal(at: GridPosition): LogLine | null {
        if (!this.session.isActive() || this.dungeonState.ownItemAt(at.x, at.y)) return null;
        const goods = this.floorSync.othersGoodsAt(at);
        if (!goods) return null;
        const room = Math.max(0, this.partyGoods.room() - this.floorSync.othersGoodsPending());
        if (goods.count <= room) return null;
        const item = getItemDef(goods.itemKey)?.name ?? goods.itemKey;
        return room === 0
            ? logLine('dungeon.log.mp.goods-limit', { item, max: BALANCE.partyGoods.itemsPerDay })
            : logLine('dungeon.log.mp.goods-limit-room', { item, count: goods.count, room });
    }

    /** Is what lies on `at` the leader's to pick up, not an ally's with Item Gatherer (`ally-pickup.ts`)? */
    private keepsForLeader(at: GridPosition, itemKey: string): boolean {
        return isKeptForLeader(at, itemKey, {
            seeded: this.run.isSeeded?.() === true,
            jobs: this.activeMissions.map(entry => ({ mission: entry.mission, done: DungeonScene.jobDone(this, entry) })),
            party: this.session.isActive() && this.playerAdapter
                ? {
                    leaderAt: this.playerAdapter.position,
                    leaderDown: this.floorSync.isSelfDowned(),
                    reach: this.floorSync.isHosting() ? Infinity : this.session.throwReach(),
                }
                : null,
        });
    }

    /**
     * Put a party item on `at`. An item only our floor holds may lie there,
     * which no other game can know: it moves to the nearest free tile (or
     * back into the bag) rather than vanish under the newcomer.
     */
    private layPartyItem(at: GridPosition, lay: () => void): void {
        const own = this.dungeonState.ownItemAt(at.x, at.y);
        lay();
        if (!own) return;
        const moved = this.turnEngine?.layHostedItem(own.itemKey, at, own.count);
        if (moved) this.dungeonState.markOwnItem(moved.x, moved.y);
        else this.dungeonTurnStore.addToInventory(own.itemKey, own.count, { returned: true });
    }

    /**
     * A thrown supportive item struck a teammate mirror — route the real
     * effect to its owner (doc 10 §2 owner authority). A hit that carries
     * the item (`fromBag`) and could not even be queued (no floor, or a
     * desync) will never reach the host, so the item comes back now (#6482).
     */
    private onPeerItemHit(data: EventMap[typeof AppEvents.PEER_ITEM_HIT]): void {
        if (!this.session.isActive()) return;
        const peerId = data.peerEntityId.replace(/^peer-/, '');
        const owed = data.fromBag === true;
        if (!this.floorSync.reportItemHitPeer(peerId, data.itemKey, owed) && owed) {
            this.refundOwedItem(data.itemKey, 1);
        }
    }

    /**
     * An item that left our bag on an intent the floor host never received
     * comes back (doc 39 §3.1 step 11; owner 2026-12-15, #6482), with one
     * line: `mp.refunded`, or `mp.refund-full` when the bag cannot take it
     * and it is lost. Only for an intent that could not be queued or was
     * still in the outbox when the floor ended. Never at the outbox's
     * give-up or on a strike outcome timeout: a given-up intent is resent,
     * and one that arrives late would make this refund a duplicate.
     */
    private refundOwedItem(itemKey: string, count: number): boolean {
        const item = itemConfigOf(itemKey)?.name ?? itemKey;
        const back = this.dungeonTurnStore.addToInventory(itemKey, count, { returned: true });
        this.dungeonTurnStore.addMessage(back ? 'dungeon.log.mp.refunded' : 'dungeon.log.mp.refund-full', { item });
        return back;
    }

    /**
     * A drop out of our bag that could not even be queued (no floor, or a
     * desync): nobody else will ever have it, so it comes back now. Off
     * our own floor FIRST, which is not cosmetic: `reconcileFloorItems`
     * never removes a local item the ledger lacks, and the floor host grants
     * a claim on a tile with no ledger entry, so a copy left lying would be
     * picked up again and saved to the bag at the run's end. A bag that
     * cannot take it back leaves it lying where it fell, unannounced, for
     * the pickup that still works.
     */
    private refundUnqueuedDrop(at: GridPosition, itemKey: string, count: number): void {
        if (!this.owedDropLying(at, itemKey) || !this.dungeonTurnStore.hasRoomFor(itemKey, count, { returned: true })) return;
        this.takeOwedDropOffFloor(at);
        this.refundOwedItem(itemKey, count);
    }

    /** An unclaimed drop of `itemKey` still lies at `at` on our board. */
    private owedDropLying(at: GridPosition, itemKey: string): boolean {
        const lying = this.dungeonState?.getTileStateAt(at.x, at.y)?.hasItem;
        return !!lying && !lying.pickedUp && lying.itemKey === itemKey;
    }

    private takeOwedDropOffFloor(at: GridPosition): void {
        this.dungeonState.pickUpItem(at.x, at.y);
        this.redrawFloorItems();
    }

    /**
     * The floor (or this build of it) is ending: every item still in the
     * outbox, its intent never received by the floor host, comes back
     * (`FloorSyncService.takeUnsentItems`, which hands each one over once).
     * Called just before `stopFloor`, and earlier where the bag is saved
     * before the teardown (the run's settlement, a Rest).
     *
     * A drop is owed only while it still lies on our board: one that is
     * gone was picked up again, by us (no teammate's copy of the floor ever
     * had it), so it is in the bag already. `sameFloor` (a mid-floor
     * rebuild) keeps this board, so a refunded drop is taken off it first,
     * for `refundUnqueuedDrop`'s reason, and a drop the bag cannot take
     * stays lying there unannounced. Any other end takes the board with it,
     * so a full bag loses the item, and says so.
     */
    private refundUnsentItems(sameFloor = false): void {
        for (const owed of this.floorSync.takeUnsentItems()) {
            if (owed.at) {
                if (!this.owedDropLying(owed.at, owed.itemKey)) continue;
                if (sameFloor) {
                    if (!this.dungeonTurnStore.hasRoomFor(owed.itemKey, owed.count, { returned: true })) continue;
                    this.takeOwedDropOffFloor(owed.at);
                }
            }
            this.refundOwedItem(owed.itemKey, owed.count);
        }
    }

    /**
     * The teammate-down notice (owner, 2026-09-21: "team mate is down
     * notice"). Nothing used to tell the party a player had fallen —
     * `onPeerFainted` had no subscriber at all — so the owner died out of
     * their friend's sight and was never asked to help.
     *
     * Three surfaces, one event: the keyed log line, a held HUD banner, and
     * the minimap marker (published from the presence tick, which also keeps
     * it on the tile the body is actually on). The party rail's chip rides
     * the shared `downed` list directly.
     *
     * Co-op only. An arena KO is doc 25's narration — the rail says "is out"
     * on the seat line there, and "your teammate is down!" is the wrong thing
     * to say about an opponent you just knocked over.
     */
    private announceTeammateDown(peerId: string): void {
        if (peerId === this.session.selfId) return; // our own KO has its own line
        if (this.floorSync.match()) return;
        const peerName = this.session.peers().find(p => p.peerId === peerId)?.name;
        const floor = this.dungeonTurnStore.floorNumber();
        // The log line takes a NESTED LogLine for the unknown case (doc 30
        // §1.7); the banner is resolved by an Angular overlay that takes flat
        // params only, so the nameless case is its own key rather than a
        // pre-translated word smuggled in as one.
        this.dungeonTurnStore.addMessage('dungeon.log.party.peer-down', {
            name: peerName ?? A_TEAMMATE,
            floor,
        });
        this.dungeonTurnStore.showFloorBanner(
            peerName ? 'story.party.peer-down-banner' : 'story.party.peer-down-banner-unnamed',
            peerName ? { name: peerName, floor } : { floor },
        );
        this.publishTeammates();
    }

    /**
     * Publish this floor's teammates for the HUD (doc 10 §5): the fallen, for
     * the minimap marker and the bag's revive picker, and the ones on their
     * feet, for the minimap alone.
     *
     * Host-ordered `downed` decides WHO (presence alone shows hp<=0 a beat
     * early, and a seed spent on that beat is refused); presence decides
     * WHERE, because the tile a body lies on is its owner's last reported
     * position and nothing else in shared state carries it.
     *
     * Standing is everybody else in the party who is in this dungeon. In an
     * arena it is the fighters on our own side still in the match: where an
     * opponent stands is not ours to be told.
     */
    private publishTeammates(): void {
        if (!this.session.isActive() || !this.floorSync.isSyncing()) {
            this.dungeonTurnStore.setDownedTeammates([]);
            this.dungeonTurnStore.setStandingTeammates([]);
            return;
        }
        const onFloor = this.session.peersOnFloor(this.dungeonTurnStore.floorNumber());
        const here = this.partyDungeonId();
        const match = this.floorSync.match();
        const onOurSide = (peerId: string) =>
            !match ||
            (match.seats.includes(peerId) && this.floorSync.isTeammate(peerId) && !this.floorSync.isEliminated(peerId));
        this.dungeonTurnStore.setDownedTeammates(
            onFloor
                .filter(p => this.floorSync.isDownedShared(p.peerId))
                .map(p => ({ peerId: p.peerId, name: p.name, x: p.x, y: p.y })),
        );
        this.dungeonTurnStore.setStandingTeammates(
            onFloor
                .filter(p => !this.floorSync.isDownedShared(p.peerId) && onOurSide(p.peerId))
                .filter(p => !p.dungeonId || p.dungeonId === here)
                .map(p => ({ peerId: p.peerId, x: p.x, y: p.y })),
        );
    }

    /**
     * MP spectator revive (doc 10 §5): the team reaching a new floor brings
     * its fallen back at 1 HP. No seed is spent, so the Belly is left as it
     * was (only a seed revive refills it, `handleCoopRevive`).
     */
    private wakeDownedOnNewFloor(): void {
        const adapter = this.playerAdapter;
        if (!adapter || !this.turnEngine) return;
        if (this.session.isActive() && adapter.stats.hp <= 0) {
            this.turnEngine.reviveDownedPlayer(1);
            this.dungeonTurnStore.addMessage('dungeon.log.party.woke-on-new-floor');
        }
    }

    /** Fallen side: cancel the defeat and rejoin the floor at 50% HP (§5). */
    private handleCoopRevive(byPeerId: string): void {
        const adapter = this.playerAdapter;
        if (!adapter || adapter.stats.hp > 0 || !this.turnEngine) return;

        // Spectator-down model (doc 10 §5): the engine kept running while
        // we were down — the revive just stands us back up mid-loop, on the
        // nearest free tile when our own was taken while we lay there.
        // A seed revive refills the Belly (Explorers of Sky), so a teammate
        // who starved is not starved again next turn.
        this.turnEngine.reviveDownedPlayer(Math.floor(adapter.stats.maxHp / 2), { refillBelly: true });
        const rescuer = this.session.peers().find(p => p.peerId === byPeerId);
        this.dungeonTurnStore.addMessage('dungeon.log.party.revived-by', {
            name: rescuer?.name ?? A_TEAMMATE,
        });
        this.rejoinFloorAfterRevive();
    }

    /**
     * Back on our feet: put the party's view of us back where the body
     * actually stood up (`reviveDownedPlayer` may have shifted us off an
     * occupied tile) and publish our restored HP without waiting out the
     * presence throttle — the teammates standing over us are still holding
     * a downed mirror and a 0-HP ghost until both of those land.
     *
     * The shared roster itself is already repaired: `peerRevived` cleared us
     * from `downed`, so we gate the round again from the host's event, not
     * from this report.
     */
    private rejoinFloorAfterRevive(): void {
        const adapter = this.playerAdapter;
        if (!adapter || !this.floorSync.isSyncing()) return;
        // No `spd`: this is a position announcement like the drift repair's,
        // not a step — standing back up is not the revived player's turn.
        this.floorSync.reportMove({ ...adapter.position }, this.roomIndexAt(adapter.position));
        this.partyPresence.publishSoon();
    }

    private roomIndexAt(pos: GridPosition): number {
        return this.dungeonRenderer?.getDataManager().getTileAt(pos.x, pos.y)?.roomIndex ?? 0xff;
    }

    /** Ghosts first, then the grid mirrors, from one read of who is on the floor. */
    private reconcileGhosts(): void {
        const onFloor = this.session.peersOnFloor(this.dungeonTurnStore.floorNumber());
        this.partyPresence.reconcile(onFloor);
        this.reconcilePeerMirrors(onFloor, new Set(onFloor.map(p => p.peerId)));
        this.tellEndedPeerMegas(onFloor);
    }

    /**
     * A teammate's Mega ended on their screen (its stone came off): the same
     * line here, read off presence (`PeerMegaWatch`), in the sample that
     * redraws their ghost and re-forms their mirror, so the form ends for
     * the whole party at once.
     */
    private tellEndedPeerMegas(onFloor: readonly { peerId: string; species: string; mega?: string }[]): void {
        for (const end of this.peerMegaWatch.observe(onFloor)) {
            this.dungeonTurnStore.addMessage('dungeon.log.combat.mega-ended', {
                name: this.peerName(end.peerId),
                forme: end.forme,
            });
        }
    }

    /**
     * Teammate grid mirrors (doc 10 §2): sprite-less entities at each peer's
     * tile so enemy AI can target them and pathing treats them as solid.
     * Downed peers (hp<=0) drop off the grid — enemies ignore them and the
     * reviver can step onto their tile.
     */
    private reconcilePeerMirrors(
        onFloor: {
            peerId: string;
            species: string;
            hp: number;
            maxHp: number;
            x: number;
            y: number;
            dir?: string;
            level?: number;
            st?: string;
            stg?: string;
            atStairs?: number;
            atk?: number;
            def?: number;
            spa?: number;
            spd?: number;
            mega?: string;
        }[],
        present: Set<string>,
    ): void {
        if (!this.entityGrid) return;
        // A peer is off the combat grid when downed OR waiting on the stairs
        // (done with the floor) — enemies ignore them either way.
        // `isDownedShared` is the HOST-ORDERED half: presence is a 100ms
        // sample each client takes on its own clock, so leaning on it alone
        // meant the tile a teammate fell on stayed solid here for a beat
        // after the host had already freed it for everyone.
        const outOfPlay = (p?: { peerId: string; hp: number; atStairs?: number }) =>
            !!p &&
            (p.hp <= 0 ||
                p.atStairs === 1 ||
                this.floorSync.isDownedShared(p.peerId) ||
                this.floorSync.isAtStairsShared(p.peerId));
        for (const [peerId, mirror] of this.peerMirrors) {
            const peer = onFloor.find(p => p.peerId === peerId);
            if (!present.has(peerId) || outOfPlay(peer)) {
                this.entityGrid.remove(mirror);
                this.peerMirrors.delete(peerId);
            }
        }
        for (const peer of onFloor) {
            if (outOfPlay(peer)) continue;
            // Presence owns appearance, HP and transient animation, but the
            // ordered floor stream owns collision. A presence sample can be
            // ahead of its move intent (or behind its echo); letting that
            // sample move the marker lets host AI step onto a peer whose
            // committed tile the reducer already knows.
            const to = this.floorSync.peerSharedPos(peer.peerId) ?? {
                x: peer.x,
                y: peer.y,
            };
            let mirror = this.peerMirrors.get(peer.peerId);
            // A mirror that is no longer indexed on its own tile yielded it
            // to a stronger claim (EntityGrid.claim/claimStep) and has to be
            // re-derived from this sample rather than left as a ghost —
            // invisible to `getAt`, so everything walks through it, and still
            // holding a slot in `peerMirrors` so nothing rebuilds it.
            if (mirror && !this.entityGrid.isIndexed(mirror)) {
                this.entityGrid.remove(mirror); // also out of the entity list
                this.peerMirrors.delete(peer.peerId);
                mirror = undefined;
            }
            // An arena seat fights as the declaration its start froze, never
            // as presence describes it, and a seat with none is not fought.
            const sealed = this.sealedSeat(peer.peerId);
            if (sealed === null) {
                if (mirror) {
                    this.entityGrid.remove(mirror);
                    this.peerMirrors.delete(peer.peerId);
                }
                continue;
            }
            if (
                mirror &&
                !sealed &&
                mirror.speciesName !== peer.species &&
                isKnownSpecies(peer.species)
            ) {
                // Identity arrived after the mirror spawned — rebuild it so
                // host-side combat resolves against the peer's real stats
                this.entityGrid.remove(mirror);
                this.peerMirrors.delete(peer.peerId);
                mirror = undefined;
            }
            if (!mirror) {
                // Never displace whoever holds the tile — retry next tick
                if (this.entityGrid.getAt(to)) continue;
                mirror = sealed
                    ? buildSealedFighter(peer.peerId, sealed, this.sealedFighterCap(), to)
                    : new RemotePeerEntity(peer.peerId, peer.species, peer.level ?? 5, to);
                this.entityGrid.add(mirror);
                this.peerMirrors.set(peer.peerId, mirror);
            } else if (mirror.position.x !== to.x || mirror.position.y !== to.y) {
                this.reconcileCommittedPeerPosition(peer.peerId, to);
            }
            applyPeerPresenceToMirror(mirror, sealed ? sealPresence(peer, sealed, this.sealedFighterCap()) : peer);
            // Sparring (doc 25 §4): point the mirror at its seat. Re-applied
            // on every presence tick alongside the stats, so a mirror rebuilt
            // mid-match (species arriving late) never comes back friendly.
            // In co-op both sides read undefined and the mirror stays an ally.
            mirror.setSparringTeams(
                this.floorSync.isSparringFloor()
                    ? this.floorSync.teamFor(peer.peerId)
                    : undefined,
                this.floorSync.isSparringFloor() ? this.floorSync.myTeam() : undefined,
            );
            this.turnEngine?.teammateArrived(mirror);
        }
    }

    /** Move a collision mirror from the ordered floor position stream. */
    private reconcileCommittedPeerPosition(peerId: string, to: GridPosition): void {
        const mirror = this.peerMirrors.get(peerId);
        if (!mirror || !this.entityGrid?.isIndexed(mirror)) return;
        if (mirror.position.x === to.x && mirror.position.y === to.y) return;
        // Another stale peer mirror yields; a player/enemy body keeps the
        // tile and the next ordered/presence reconciliation retries.
        this.entityGrid.claimStep(mirror, { ...mirror.position }, { ...to });
    }

    /**
     * A party formed on a floor built solo: the floor's shared state was
     * never opened, so no teammate could be told of the escort client, and
     * the next floor sent it back to town. With one on the run, the state is
     * opened on the floor as it stands. We host it (`alreadyPlayed`), a
     * teammate who walks in adopts it as any cold joiner does, and the
     * client is carried down the stairs as every party's is.
     *
     * Asked on every presence tick, and opened at the leader's own prompt,
     * where no round is half played (`TurnEngine.atTurnPrompt`). `leaving`
     * is the last chance, as this floor is left or rebuilt.
     *
     * Personal partners stay until the stairs, as on a floor built in a
     * party nobody had joined yet.
     */
    private handEscortToParty(leaving = false): void {
        const open = this.openPartyFloor;
        if (!open || !this.session.isActive() || !this.run.isActive() || this.waitingAtStairs) return;
        const held = [...(this.heldBack?.keys() ?? [])].filter(id => id.startsWith('escort-'));
        if (held.length === 0 && !this.entityGrid?.getAllAllies().some(ally =>
            ally.id.startsWith('escort-') && ally.stats.hp > 0)) return;
        // Presence finds a floor by its number alone: a teammate out in
        // another dungeon on the same number is no part of this one.
        const here = this.partyDungeonId();
        if (this.session.peersOnFloor(this.dungeonTurnStore.floorNumber())
            .some(peer => peer.dungeonId && peer.dungeonId !== here)) return;

        // What a teammate needs to build this floor, and to carry the client
        // on from it: the run's open jobs, in our order, and what was taken
        // here. Told from the first tick, since one may ask before the prompt.
        this.shareOpenJobs();
        const { floorNumber, ...taken } = DungeonScene.floorLedger(this);
        this.run.setFloorTaken(floorNumber, sharedFloorTaken(taken));
        if (!leaving && (this.cutsceneActive || !this.turnEngine?.atTurnPrompt())) return;

        for (const id of held) this.listHeldEscort(id);
        // The wiring forgets every mirror for a fresh grid, and this one is not.
        for (const mirror of this.peerMirrors.values()) this.entityGrid?.remove(mirror);
        this.openPartyFloor = undefined;
        open();
    }

    /** Whoever joins a run set out on alone is told its jobs still to be done. */
    private shareOpenJobs(): void {
        this.run.shareMissions(this.activeMissions
            .filter(entry => !isRunObjectiveDone(entry, this.sharedMissionsDone, new Set()))
            .map(entry => entry.mission));
    }

    /**
     * A run set out on alone that a teammate joins: they find its shortcuts by
     * its jobs (doc 105 §7), so those are told, client on the run or none. On
     * every presence tick, because a job done since is not one of them.
     */
    private shareJobsForShortcuts(): void {
        if (this.run.shortcutWord() && !this.run.missionPlan() && !this.run.isFollowingParty()) this.shareOpenJobs();
    }

    /** A client waiting out this floor with no body (`holdBack`) is listed as a party's is: `bodilessEscorts`. */
    private listHeldEscort(escortId: string): void {
        const mission = this.activeMissions.find(entry => `escort-${entry.mission.id}` === escortId)?.mission;
        const pos = this.partyEscortTile(new Set());
        if (!mission || !pos) return;
        const stats = this.heldBack?.get(escortId)?.carry?.stats ?? createEntityStats(
            mission.client,
            Math.max(1, this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber()) - 2),
        );
        (this.bodilessEscorts ??= []).push({
            escortId,
            missionId: mission.id,
            species: mission.client,
            level: stats.level,
            pos,
            dir: 'down',
            hp: stats.hp,
            maxHp: stats.maxHp,
        });
        this.heldBack?.delete(escortId);
    }

    /**
     * Start arbitration only once arena tiles, spawns and local vitals exist.
     * `alreadyPlayed` is a floor this client has been out on alone
     * (`handEscortToParty`): only we stand on it, where we are now.
     */
    private startMultiplayerFloor(alreadyPlayed = false): void {
        // One-shot, consumed on the FIRST floor this run builds: it describes
        // the arrival (we followed a party that was already underground), not
        // the run. Every floor after this one is entered with the party.
        const joiningInProgress = this.run.consumeJoiningInProgress();
        this.floorSync.startFloor(
            this.dungeonTurnStore.floorNumber(),
            this.run.sparring() ?? undefined,
            {
                joiningInProgress,
                ...(alreadyPlayed ? { alreadyPlayed } : {}),
                place: this.exitPlace,
                missionIds: this.activeMissions?.map(entry => entry.mission.id) ?? [],
                escorts: this.floorEscortSnapshots(),
                missionItems: [...(this.missionItemTiles ?? [])].map(
                    ([missionId, item]) => ({ missionId, ...item }),
                ),
            },
        );
        // A guest builds the missing body off the host's state in a moment
        // (`reconcileReplicatedEscorts`); the host has no such second try.
        // One held back on a floor built solo was said when it was.
        if (this.floorSync.isHosting() && !alreadyPlayed) {
            for (const escort of this.bodilessEscorts ?? []) this.sayFellBehind(escort.species);
        }
        this.floorSync.seedFloorShop(
            this.dungeonState.getShopTiles().flatMap(at => {
                const item = this.dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
                if (!item || item.pickedUp || item.shopPrice === undefined) return [];
                return [{
                    at,
                    itemKey: item.itemKey,
                    count: item.count,
                    price: item.shopPrice,
                }];
            }),
        );
        this.floorSync.onMissionCompleted = (missionId, byPeerId) => this.partySaysJobDone(missionId, byPeerId);
        // A teammate answered Leave to a finished request's question: their
        // run is over, ours goes on (owner 2026-12-10).
        this.floorSync.onPeerLeftRun = peerId => {
            const name = this.session.peers().find(p => p.peerId === peerId)?.name;
            this.dungeonTurnStore.addMessage('dungeon.log.party.left-run', { name: name ?? A_TEAMMATE });
        };
        // Round lockstep roster: every expected party member is seeded
        // at their deterministic spawn tile BEFORE anyone can act, so a
        // fast-loading client can't advance rounds solo while teammates
        // are still in the scene transition (the join-race desync).
        // Peers who never arrive are swept out by presence in seconds.
        if (alreadyPlayed && this.playerAdapter) {
            const pos = { ...this.playerAdapter.position };
            this.floorSync.seedExpectedPeers([
                { peerId: this.session.selfId, pos, roomIndex: this.roomIndexAt(pos) },
            ]);
        } else if (this.mpSeededSpawn) {
            const assignments = this.mpSpawnAssignments(
                this.mpSeededSpawn.x,
                this.mpSeededSpawn.y,
            );
            this.floorSync.seedExpectedPeers(
                [...assignments.entries()].map(([peerId, pos]) => ({
                    peerId,
                    pos,
                    roomIndex: this.roomIndexAt(pos),
                })),
            );
        }
        this.seedFloorSyncEnemies();
        // Sparring (doc 25 §5): the host validates a KO against HP it can
        // see, and presence never carries our OWN entry — so hand it the
        // live pair straight from the engine.
        this.floorSync.selfVitals = () => ({
            hp: this.playerAdapter?.stats.hp ?? 0,
            maxHp: this.playerAdapter?.stats.maxHp ?? 0,
        });
        this.floorSync.onMatchEnded = (result, game) => void this.showSparResult(result, game);
        this.floorSync.onMatchRestarted = () => this.restartSparGame();
        // Cold join (doc 10 §2): the host handed us the floor the party is
        // actually standing on, not the one the seed alone would build.
        this.floorSync.onFloorAdopted = (state, reason) => this.adoptSharedFloor(state, reason);
        this.floorSync.onPartyExit = () => {
            this.moveWait().review();
            this.shortcutQuestion().review();
        };
        this.floorSync.onMoveWaitNote = (peerId, note) => this.moveWait().hear(peerId, note);
        this.pitWait?.floorStarted();
        this.partyShortcut?.floorStarted();
        // The party's story scene, as the floor host orders it (scene-sync.ts).
        this.floorSync.onScenePhase = scene => this.bossFloor.onSharedScene(scene);
        // The floor's sky is the host's (floor-weather.ts): ours goes out if
        // we host, and theirs is taken if we do not.
        this.floorSync.onWeatherSynced = (weather, announce) => this.floorWeather.adopt(weather, announce);
        this.floorWeather.goLive();
        for (const missionId of this.pendingEscortCompletions.splice(0)) {
            this.floorSync.reportMissionCompleted(missionId);
        }
    }

    private floorEscortSnapshots(): EscortLiveState[] {
        const standing = (this.entityGrid?.getAllAllies() ?? [])
            .filter(ally => ally.id.startsWith('escort-') && ally.stats.hp > 0)
            .map(ally => ({
                escortId: ally.id,
                missionId: ally.id.slice('escort-'.length),
                species: ally.speciesName,
                level: ally.stats.level,
                pos: { ...ally.position },
                dir: ally.direction,
                hp: ally.stats.hp,
                maxHp: ally.stats.maxHp,
            }));
        return [...standing, ...(this.bodilessEscorts ?? [])];
    }

    private leaveSparArena(): void {
        // Forfeiting can synchronously produce a verdict; don't reopen results on exit.
        this.floorSync.onMatchEnded = undefined;
        this.floorSync.forfeitMatch();
        this.run.endRun();
        this.cleanupTurnSystem();
        this.dojoArena = undefined;
        this.dungeonTurnStore.endDungeon();
        this.changeScene();
    }

    /**
     * The opener called this match off before it began (doc 39 §2.11 part
     * 3): a seat never received the start. Leave the mat WITHOUT the
     * forfeit `leaveSparArena` submits — an abort is not a forfeit, not a
     * draw and not a loss, so nothing about this match may reach a result.
     */
    abortSparArena(): void {
        if (!this.run.sparring()) return;
        this.floorSync.onMatchEnded = undefined;
        this.closeSparResult();
        this.run.endRun();
        this.cleanupTurnSystem();
        this.dojoArena = undefined;
        this.dungeonTurnStore.endDungeon();
        this.changeScene();
    }

    /**
     * Sparring result (doc 25 §6). Offered to everyone — fighters and
     * spectators alike — but only the host can actually open the next game
     * of a series, so only the host is shown Rematch.
     */
    private async showSparResult(result: DojoMatchResult, game: number): Promise<void> {
        const match = this.floorSync.match();
        if (!match) return;
        this.closeSparResult();
        // The sheet opens NOW and the payout line fills in when the write
        // lands, so a restart that arrives meanwhile still finds a sheet to
        // dismiss.
        const tickets = signal<DojoTicketCredit | undefined>(undefined);
        void this.paySparGame(result, game).then(credit => tickets.set(credit));
        const ref = this.dialogService.open<
            SparResultDialogComponent,
            SparResultData,
            SparResultChoice
        >(SparResultDialogComponent, {
            disableClose: true,
            data: {
                result,
                match,
                myTeam: this.floorSync.myTeam(),
                canRematch: this.floorSync.isHosting(),
                tickets: tickets.asReadonly(),
            },
        });
        this.sparResultDialog = ref;
        const choice = await firstValueFrom(ref.closed);
        // A host restart or scene teardown dismisses this sheet on peers.
        // Its pending continuation must not interpret that as leaving the arena.
        if (this.sparResultDialog !== ref) return;
        this.sparResultDialog = undefined;
        if (choice === 'rematch') this.floorSync.requestRematch();
        else if (this.run.sparring()) this.leaveSparArena();
    }

    /**
     * Pay one spar game from OUR side (owner's call, 2026-09-28): a win
     * `dojoTicketsPerWin`, a loss or a draw `dojoTicketsPerLoss`, all under
     * the one daily cap the mazes earn into, and the game counts on our spar
     * record (wins, losses, draws). Every client pays only itself —
     * tickets are a local ledger — and a spectator fought nothing, so is
     * paid nothing. The forfeiter is never here: `leaveSparArena` drops this
     * callback before it forfeits, so walking out pays nothing, as in a maze.
     */
    private async paySparGame(
        result: DojoMatchResult,
        game: number,
    ): Promise<DojoTicketCredit | undefined> {
        const spar = this.run.sparring();
        if (!spar || this.floorSync.isSpectator()) return undefined;
        const key = `${spar.seed}:${game}`;
        if (this.sparPaidGame === key) return undefined;
        this.sparPaidGame = key;
        try {
            return await this.townRecords.recordSparOutcome(
                sparOutcome(result.winnerTeam, this.floorSync.myTeam()),
            );
        } catch (error) {
            // A failed write must not hold the result sheet shut.
            this.crashReports.reportRejection('dungeon/dojo-spar-record')(error);
            return undefined;
        }
    }

    private closeSparResult(): void {
        const ref = this.sparResultDialog;
        this.sparResultDialog = undefined;
        ref?.close();
    }

    private restartSparGame(): void {
        if (!this.floorSync.isSpectator()) this.turnEngine?.resetSparCombatant();
        this.closeSparResult();
        // Publish restored vitals/statuses on the next frame, without the
        // normal presence throttle delaying the other clients' mirrors.
        this.partyPresence.publishSoon();
    }

    /** The floor's party presence and its grid mirrors, torn down together. */
    private destroyGhosts(): void {
        this.partyPresence.destroy();
        for (const mirror of this.peerMirrors.values()) {
            this.entityGrid?.remove(mirror);
        }
        this.peerMirrors.clear();
    }

    /**
     * The co-op turn clock (owner report 2026-09-30), per frame so it rides
     * the glide tweens like a chat bubble. `FloorSyncService.turnClocks` is
     * empty in solo and with one player standing, so this draws nothing
     * there.
     */
    private updateTurnClocks(head: (key: string) => OverheadPoint | null): void {
        if (!this.turnClocks) return;
        const views =
            this.floorSync.isSyncing() && this.dungeonTurnStore.dungeonActive()
                ? visibleTurnClocks(this.floorSync.turnClocks(), Date.now())
                : [];
        this.turnClocks.sync(
            views.map(v => ({
                key: v.peerId === this.session.selfId ? 'self' : v.peerId,
                seconds: v.seconds,
            })),
            key => {
                const at = head(key);
                if (!at) return null;
                // Above a chat bubble the speaker already has up, not over it
                const chat = this.chatBubbles?.extentOf(key);
                return chat ? raisedPoint(at, chat.height + 1) : at;
            },
        );
    }

    /**
     * `sameFloor`: a rebuild on the floor the party is still standing on
     * (`rebuildLeaderSprite`), not an arrival. Whatever a floor does once,
     * when the party walks in, is left alone then: the weather roll, the
     * mission staging, the story beats and room, the guest's heal and the
     * engine's floor-entry effects (`TurnEngine.continueFloor`). Each of
     * those ran again on a leader switch until 2026-12-04.
     */
    private async initTurnSystem(
        _playerSpawnX: number,
        _playerSpawnY: number,
        freshEntry = true,
        sameFloor = false,
    ): Promise<void> {
        if (!this.player) return;

        this.releaseAppearance?.();
        if (this.leaderEntry) {
            const player = this.player;
            // The look with its nudges (parent #7316): drawn on the leader and
            // sent in presence as one look string, so a teammate's ghost of
            // this leader wears them too (`party-presence.ts`).
            this.releaseAppearance = await this.appearance.bind(this, this.leaderEntry.id, (ids, fit) => {
                player.driver?.setAccessories?.(ids, fit);
                this.session.updateLocalStatus({ accessories: formatAccessoryLook(ids, fit) });
            });
        } else {
            this.session.updateLocalStatus({ accessories: '' });
        }

        // Ground menu (Esc / START) owns arrows, d-pad, and A while open —
        // the player must not walk or attack underneath it.
        // Ground menu OR any open DOM dialog OR a focused chat input owns
        // input (doc 10 input worlds): typing never walks the player
        this.player.isUiCaptured = () => this.isDungeonInputCaptured();
        // The HUD toolbar's Face-in-place toggle (doc 69 §3 [E]); then the
        // right button held and the click walk's hooks (#4540)
        this.player.isFaceToggled = () => this.dungeonTurnStore.faceInPlaceToggled();
        this.pointerWalk?.bind(this.player);
        // The Egg's walk (doc 91 §2.2): the leader's own landed steps, read
        // live so a fresh entry's new walk hears them.
        this.player.onStepCounted = () => this.eggWalk?.step();
        // Ⓐ / Space facing a client or a keeper talks to them (walk-up prompt)
        this.player.talkInstead = facing => this.talkFacing(facing);
        // PMD's run: hold Sprint (Shift / pad Ⓑ, remappable in Controls).
        this.player.sprintHeld = pad => this.heldInput.isHeld(INPUT_ACTIONS.SPRINT, pad);
        // …which stops on arriving beside a wall with a buried item, as
        // Explorers of Sky's dash does (`run-stop.ts`). Read live: a wall
        // dug open holds no buried item any more.
        this.player.runStopAt = tile => this.dungeonState.hasBuriedItemAt(tile.x, tile.y);

        /** The visit opens in the boss arena: a party's, or the Pit trial our own run was parked in. */
        let joinsArena = false;
        // Only a fresh entry resets floor/belly/inventory — floor advances keep them
        if (freshEntry) {
            this.tutorialReturn = undefined;
            // A new run walks its Egg from what the record says; whatever the
            // last one still held is written first.
            void this.eggWalk?.flush().catch(this.crashReports.reportRejection('dungeon/egg-walk'));
            this.eggWalk = this.newEggWalk();
            // A new run must not inherit carry state from the previous one
            this.carryOver = undefined;
            // …nor a resume's vitals or floor clock that a failed build never
            // applied: the entry save (`carryBagIn`) writes these two
            this.pendingVitalsRestore = null;
            this.turnsOnFloorCarry = undefined;
            this.allyCarry.clear();
            this.heldBack?.clear();
            this.storyGuestHealed.clear();
            // Mega is a per-run battle state — a fresh/resumed run starts
            // un-evolved (the leader re-megas in battle). Floor advances
            // (freshEntry=false) keep it, so the mega rides across floors.
            this.leaderMega = undefined;
            // So is a move's forme (Relic Song), except that a run starts in
            // the forme chosen in town (`townEntryForme`: the roster's
            // `forme`, the base when the move is forgotten). Floor advances
            // keep whatever the run switched it to, so a later floor never
            // goes back to the town choice.
            this.leaderForme = this.leaderEntry ? townEntryForme(this.leaderEntry) : undefined;
            this.megaHintsShown.clear();
            this.peerMegaWatch.clear();
            // The name heads the hub's "Last Expedition" page once this run
            // closes (`DungeonRunService.recordLastRun`); a dojo bout has no
            // def and no name.
            // Nothing saved under this run's id is written over unread: the
            // same run comes back through its resume, another run's bag goes
            // home first (`guardSavedRun`).
            const stillThisVisit = this.visitCheck();
            const savedRunNote = await this.guardSavedRun();
            if (savedRunNote === 'refused') {
                stillThisVisit();
                // Back to the square as from a failed resume, which writes
                // nothing: a fresh entry's way out unpacks and clears the
                // row, and the save here may be another account's by now.
                new DungeonLoadRecovery('resumed', DungeonScene.loadRecoveryHost(this)).actions().exit();
                throw new SceneLoadCancelled();
            }
            this.dungeonTurnStore.startDungeon(this.runDungeonName() ?? null);
            if (savedRunNote) this.dungeonTurnStore.addMessage('dungeon.log.floor.parked-returned', savedRunNote);
            const resume = this.run.consumeResume();
            this.runResumed = resume !== null;
            joinsArena = this.run.consumeArenaArrival?.() === true;
            // The scene outlives a visit: no box of the last run's is in this bag
            DungeonScene.treasures(this).reset();
            this.seededResumedEntry = resume !== null && this.run.isSeeded?.() === true;
            if (resume) {
                // Quicksave resume (doc 05 §4): the saved floor, belly and
                // run bag, stack for stack. The home bag joins it below.
                this.dungeonTurnStore.resumeRunState(
                    resume.floor,
                    resume.belly,
                    restoredRunBag(resume.inventory),
                    resume.turnCount ?? 0,
                    resume.money ?? 0,
                    // The arena has no shop: a row from an ordinary floor of its number may
                    !joinsArena && (resume.shopHostile ?? false),
                    resume.shopTheftValue ?? 0,
                );
                // The apples' max-belly raise is the run's, so it comes back
                // before the floor's `setMaxBelly` clamps the saved belly.
                this.dungeonTurnStore.restoreMaxBellyRaise(resume.maxBellyRaise ?? 0);
                // The floor's clock is part of the floor, so a resume picks
                // it back up where the park left it (doc 30 §1.3) — resting
                // at turn 990 and coming back to a fresh 1000 would make the
                // expedition board the way out of the wind.
                // …unless another team rescued it: then the clock starts
                // again, or a team the wind felled is blown out on its
                // first turn back (`resumedFloorClock`).
                const rescued = resume.rescued === true;
                this.turnsOnFloorCarry = resumedFloorClock(resume.turnsOnFloor, rescued);
                // The story guest standing at the park (bug #7010) is put in
                // the ally carry, so this floor's `spawnStoryGuest` finds it
                // carried, under every rule it has (solo, its beat, the
                // Keeper's room).
                const storyGuest = await this.resumedStoryGuest(resume);
                const guestCarry = resumedStoryGuestCarry(storyGuest, { rescued });
                if (storyGuest && guestCarry) this.allyCarry.set(storyGuest.id, guestCarry);
                this.pendingVitalsRestore = resume.party || storyGuest
                    ? { party: withMemberIds(resume.party ?? [], id => DungeonScene.presentId(this, id)), rescued, storyGuest }
                    : null;
                this.fillRescuedBelly = rescued;
                // Taken on the floor behind the arena, not in it
                if (joinsArena) this.standBeyond(resume);
                else this.markFloorTaken(resume);
                this.dungeonTurnStore.addMessage('dungeon.log.floor.resumed', {
                    floor: resume.floor,
                });
            } else {
                // Teammate-resume follow (doc 10 §2): no quicksave of our
                // own — only the floor number syncs; bag/belly stay ours
                const joinFloor = this.run.consumeJoinFloor();
                if (joinFloor && joinFloor > 1) {
                    this.dungeonTurnStore.jumpToFloor(joinFloor);
                    this.dungeonTurnStore.addMessage('dungeon.log.floor.joined', {
                        floor: joinFloor,
                    });
                }
                // A teammate's resume: what the party had taken there is gone
                // from our copy of the floor too (`RunStartPayload.floorTaken`).
                const floor = this.dungeonTurnStore.floorNumber();
                const taken = this.run.floorTakenOn?.(joinsArena ? this.run.floorBehindArena(floor) : floor);
                if (joinsArena) this.standBeyond(taken ?? {});
                else if (taken) this.markFloorTaken(taken);
            }
            await this.settleEntryRecruits();
            // Well rested (doc 58 §4.2, item 5): an expedition spends the
            // stamp here, a resume keeps the bonus it was parked with.
            const restedBonus = await this.run.takeRestedBellyBonus();
            if (!resume && restedBonus > 0) {
                this.dungeonTurnStore.addMessage('dungeon.log.rested', { bonus: restedBonus });
            }
            // A Zosma café meal (doc 75 §4.3) takes the same path: spent
            // here, its buff running from this floor; a resume keeps the
            // floors it was parked with. Said once, on the run's first floor.
            const meal = cafeMealEffect(await this.run.takeCafeMeal(this.dungeonTurnStore.floorNumber()));
            if (!resume && meal?.buff) {
                this.dungeonTurnStore.addMessage(CAFE_MEAL_KEYS[meal.buff].log, {
                    bonus: meal.bellyBonus,
                    floors: BALANCE.cafeMeal.floors,
                });
            }
            // Carry the persisted bag into the run (doc 08 §3/§4) — the
            // items MOVE with the team, under the rank's slot cap
            // (`stockRunBag`). A resume carries it too, on top of the parked
            // bag: what was taken out of storage while the run was parked
            // comes along. The Pit's resume leaves it in town while bag limits
            // are on (`carryCustodyFor`). A dojo bout takes no bag (and never resumes): a
            // fixed kit, or on the open mat a COPY that is never written
            // back (`stockDojoBag`).
            // A seeded run leaves the bag in town (doc 87 §4.1): the run
            // starts from its fixed kit, and the home bag is never read.
            if (this.run.isDojo()) {
                this.dojoWalkedOut = false;
                await stockDojoBag(this.saveService, this.dungeonTurnStore, this.run);
            } else if (this.run.isSeeded?.()) {
                // A resumed attempt's bag is the checkpoint's (SR-3): the kit
                // went in once, on the attempt's first floor.
                if (!resume) stockSeededKit(this.dungeonTurnStore, this.run.seededKit());
            } else {
                await this.settleLootRound(resume !== null);
                await this.carryBagIn();
            }
            this.fillRestedBelly = !resume && (restedBonus > 0 || (meal?.bellyBonus ?? 0) > 0);
            // The team's move rank points (doc 87 §5), read once a run and
            // before the first body is built: every roster Pokémon fights
            // at the team's rank from its first floor.
            await DungeonScene.loadMoveRanks(this);
            // Fresh run, resume or join alike: one run grant per run
            // instance, never awaited here — the floor builds either way.
            this.openAcquisitionRun();
            if (!resume) this.sayNoRunNumber();
        }
        // Each new floor sends the receipts that still wait (doc 28 §3.1.16).
        if (BALANCE.recruitReceipts) this.recruitReceipts.nudge();

        const bossFloor = this.inBossArena();
        /** The bout on the mat, or null outside the dojo (dojo-config). */
        const dojoBout = this.dojoArena ? this.run.dojoBout() : null;

        // Looping dungeon BGM: one track for the whole dungeon, or for each
        // deeper section that has its own (`bgmForFloor`, #7034). play()
        // no-ops when the track is already running, so per-floor rebuilds
        // don't restart it. A story descent's deep floors lose
        // their color, then this music (doc 71 §8, `descent-silence.ts`).
        const runDef = this.run.dungeon();
        this.applyDescentWash(bossFloor);
        if (runDef && !bossFloor) {
            this.playFloorBgm({ crossfadeMs: 500 });
        }
        // Full cinematic boss interaction (every dungeon guardian, same
        // script with its own portrait/sprite). In a party each client
        // plays its own copy near-simultaneously (the stairs vote lands
        // everyone within seconds); teammates appear as staged stand-ins
        // while their live ghosts hide behind the inCutscene flag.
        const cinematicBoss = bossFloor && !!runDef;

        // Create entity grid and register player
        this.entityGrid = new EntityGrid();
        this.bodilessEscorts = [];
        const pokemonCfg = availablePokemon.find(p => p.id === this.currentPokemonId);
        const leaderMegaForme = this.resolveLeaderMega();
        const leaderForme = this.resolveLeaderForme();
        // This build's own leader. Any await below can hand the scene to a
        // teardown (`cleanupTurnSystem` clears `playerAdapter`: a run ending,
        // a leader switch, the stairs) or to a newer build with its own
        // leader. Read after an await, `this.playerAdapter` is then nothing
        // or somebody else's (PMD-ONLINE-2Z, "reading 'stats'" of undefined),
        // so this build reads `adapter`, and stops once `superseded()`: the
        // floor belongs to the teardown or the newer build from there.
        const adapter = new PlayerEntityAdapter(
            this.player,
            this.leaderEntry?.species ?? pokemonCfg?.name ?? 'Unknown',
            this.currentPokemonId,
            this.leaderEntry?.level ?? 5,
            this.dungeonActionService,
            // Mega (or a move's forme, Relic Song's Pirouette): fight with
            // that species' stats/types/ability while the display name
            // stays the base species
            leaderMegaForme?.megaSpecies ?? leaderForme,
        );
        this.playerAdapter = adapter;
        const superseded = (): boolean => this.playerAdapter !== adapter;
        adapter.megaForme = leaderMegaForme?.forme;
        adapter.formeSpecies = leaderForme;
        adapter.nickname = this.leaderEntry?.nickname;
        // Its face's coat, arrived form and look, for the HUD.
        adapter.isShiny = this.leaderEntry?.shiny === true;
        adapter.looks = this.leaderEntry ? portraitLooksOf(this.leaderEntry) : undefined;
        // The sprite in hand may be one built before this body (a floor
        // advance and a dungeon switch keep it): redrawn when its coat is
        // not the one this body's forme wants.
        this.matchLeaderCoat(adapter);
        if (this.leaderEntry && freshEntry) {
            adapter.stats = createRosterStats(
                this.leaderEntry,
                leaderMegaForme?.megaSpecies ?? leaderForme,
            );
        } else if (this.leaderEntry && this.leaderEntry.xp > 0) {
            adapter.stats.xp = this.leaderEntry.xp;
            const levelCap = (this.leaderEntry as CappedRosterEntry).levelCap;
            if (levelCap !== undefined) adapter.stats.levelCap = levelCap;
        }
        adapter.heldItem = this.leaderEntry?.heldItem ?? null;
        // Stickiness rides in from the roster entry (doc 30 §1.4), so a
        // stuck scarf is still stuck after a floor rebuild and after a
        // parked run is resumed.
        adapter.heldItemSticky = this.leaderEntry?.heldItemSticky === true;
        this.applyHeldBonuses(adapter);
        let carriedPlayerPp: number[] | undefined;
        let carriedMoveLinks: boolean[] | undefined;
        /** A leader switch: the same floor goes on, so the party is kept as it stood. */
        let continuesFloor = sameFloor;
        if (this.carryOver) {
            // Carry stats/XP/moves across the floor rebuild; stages reset
            // per floor, and a leader switch keeps them (`statsAfterRebuild`)
            adapter.stats = statsAfterRebuild(this.carryOver);
            const board = this.carryOver.board;
            if (board) {
                continuesFloor = true;
                adapter.statuses = structuredClone(board.statuses);
                adapter.direction = board.direction;
                // What it held as it stood: the roster can lag the live slot
                // (an equip is written unawaited, and a seeded run's never),
                // and the carried stats hold the live item's bonus
                if (board.held) {
                    adapter.heldItem = board.held.item;
                    adapter.heldItemSticky = board.held.sticky;
                }
                // Badges and stage arrows on the rebuilt sprite
                adapter.updateStatusIndicator(adapter.statuses);
            }
            adapter.moves = [...this.carryOver.moves];
            this.player.defaultMoveName = adapter.moves[0] ?? 'Tackle';
            carriedPlayerPp = this.carryOver.pp;
            carriedMoveLinks = this.carryOver.moveLinks;
            this.carryOver = undefined;
        } else if (this.leaderEntry && this.leaderEntry.moves.length > 0) {
            adapter.moves = [...this.leaderEntry.moves];
            this.player.defaultMoveName = adapter.moves[0] ?? 'Tackle';
        } else {
            await adapter.initMoves();
            // The moveset is a data load: the floor can be torn down under it
            if (superseded()) return;
        }
        // IQ (doc 16): plumb the roster's IQ + resolved group onto the entity
        // so IQ-skill effects can fire. Brick Tough's +10 max HP applies once on
        // a fresh dungeon entry; a floor-advance carry-over already includes it.
        adapter.stats.iq = this.leaderEntry?.iq ?? 0;
        // Gender (doc 16) rides along for the one mechanic that reads it:
        // Infatuation (doc 30 §1.1). A roster member's gender was rolled
        // once at recruitment and persisted; absent (genderless, or a
        // pre-gender save) falls through to the deterministic per-id
        // derivation in `gender.ts`, same as a wild spawn.
        adapter.stats.gender = this.leaderEntry?.gender;
        adapter.stats.iqGroup = iqGroupFor(
            this.leaderEntry?.dexNo ?? 0,
            getPMDSpecies(adapter.speciesName)?.eggGroups ?? [],
        );
        // The skills switched off at the team desk (owner 2026-12-10) are
        // read from the roster on every floor, so the entry is the one word.
        setIqSkillsOff(adapter.stats, this.leaderEntry?.iqSkillsOff);
        // The team's move ranks (doc 87 §4), before the engine sizes its PP
        adapter.moveRanks = DungeonScene.teamMoveRanks(this);
        adapter.wireEntityGrid(
            this.entityGrid,
            (x, y) => !!this.dungeonState.getTileStateAt(x, y)?.hasBazaarStall,
        );
        this.entityGrid.add(adapter);

        // The leader's party, up to two more (doc 03 §4)
        await this.spawnPartyAllies(freshEntry, continuesFloor);

        // Tiles: boss floors use the fixed arena, dojo bouts the symmetric
        // mat, the hidden-stairs detour its treasure room, everything else
        // the PIGO output
        const tiles = bossFloor
            ? this.bossArena!.tiles
            : (this.dojoArena?.tiles ??
              this.secretRoom?.tiles ??
              this.last(this.dungeonGenerationResult.generationSteps)!.dungeon_data.list_tiles);

        // Registry-driven pool + per-floor level; debug pool in free-roam mode.
        // The pool awaits the on-demand spawn tables (#4924), under the curtain.
        const runActive = this.run.isActive();
        const enemyPool = runActive
            ? await this.run.buildEnemyPool(this.dungeonTurnStore.floorNumber())
            : availablePokemon.filter(p => p.id !== '0000' && p.id !== this.currentPokemonId);
        const floorLevel = this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber());
        const spawnOptions = runActive
            ? {
                  levelMin: floorLevel,
                  levelMax: floorLevel,
                  // The floor below a Pit rest floor holds that floor's foes too
                  extraTiles: this.restFloorFoeTiles(tiles),
                  // Lets the spawner fit an EoS table's absolute level to THIS
                  // dungeon's curve instead of spawning it verbatim
                  dungeonLevel: this.run.dl(),
                  floorNumber: this.dungeonTurnStore.floorNumber(),
                  totalFloors: this.run.totalFloors(),
                  // A share of the floor's mobs live in its river/lava/chasm,
                  // drawn only from species that can (doc 30 §1.3)
                  secondaryTerrain: secondaryTerrainFor(this.run.floorTileset(this.dungeonTurnStore.floorNumber())),
                  // Each wild Pokémon rolls EoS's random moveset on its own
                  // stream off the floor's layout seed (`wild-moveset.ts`):
                  // the same on every client and every visit, salt or none.
                  movesetSeed: this.run.floorSeed(this.dungeonTurnStore.floorNumber()),
                  // The Hallucination omen (doc 95 §3): every wild Pokémon
                  // wears a guise off this floor's table.
                  hallucination: this.seededModifier() === 'hallucination',
                  // Some of the floor's wild Pokémon are asleep when the
                  // team arrives (`wild-sleep.ts`).
                  sleepPercent: floorWildSleepPercent(this.run.dl()),
                  strength: this.run.foeStrengthOn(this.dungeonTurnStore.floorNumber(), enemyPool),
                  // Every run but an authored one rolls its own shiny coats
                  // on the seed's roster (`floor-contents.ts`, owner
                  // 2026-12-06 and 2026-12-10), on the coat salt a resume
                  // keeps, less the shinies already knocked out here
                  // (owner 2026-12-19).
                  ...(this.run.contentsSalt() !== null
                      ? {
                            shinyRoll: contentsShinyRoll(this.run.floorCoatSeed(this.dungeonTurnStore.floorNumber()), {
                                taken: new Set(this.run.coatsTakenOn(this.dungeonTurnStore.floorNumber())),
                            }),
                        }
                      : {}),
              }
            : undefined;

        // The player's egg item bindings, for the bag hook (doc 88 §3, doc 91
        // §6). A save that cannot answer binds nothing: its egg items help
        // nobody this floor, and every other exclusive item still works.
        const exclusiveBindings = await this.carriedEgg.itemBindings().catch(() => []);

        // The allies, the enemy pool and the bindings are loads too
        if (superseded()) return;
        this.floorWilds = wildFoes(enemyPool, spawnOptions);
        this.floorStrength = spawnOptions?.strength;
        this.storyFoe = undefined;

        /**
         * A spawn's bodies, or null when the floor went while their sprites
         * loaded. Those bodies are on no board then, and no teardown knows
         * them, so they go here; and `this.enemies` is the newer build's.
         */
        const keepSpawns = (spawned: EnemyEntity[]): EnemyEntity[] | null => {
            if (!superseded()) return spawned;
            for (const enemy of spawned) enemy.destroy();
            return null;
        };

        // Create the turn engine before spawning so boss spawns can use it
        this.turnEngine = new TurnEngine(
            this.dungeonTurnStore,
            this.entityGrid,
            this.dungeonRenderer.getDataManager(),
            adapter,
            this.dungeonState,
        );
        if (continuesFloor) this.turnEngine.continueFloor();
        // The bag's exclusive items (doc 88 §3, EX-1b): every dungeon floor
        // and boss floor, escort clients included, but never a dojo bout or
        // a spar, whose fighters are the ruleset's. In a party the other
        // players' sets come in and ours goes out on the party channel
        // (EX-1e); solo the session has no sets and keeps ours for later.
        this.turnEngine.setExclusiveBag(
            this.run.isDojo()
                ? null
                : {
                      bindings: exclusiveBindings,
                      member: body => this.exclusiveMember(body),
                      party: () => this.session.runExclusiveSets(),
                      publish: (set, leader) => this.session.publishExclusiveSet(set, leader),
                  },
        );
        // Move ranks (doc 87 §3.4): the run's ledger earns on this engine,
        // and a floor the party just walked onto earns its per-floor share
        // afresh (a leader switch is the same floor, so it does not).
        const moveRanks = DungeonScene.moveRankLedger(this);
        if (moveRanks && !continuesFloor) moveRanks.startFloor();
        this.turnEngine.setMoveRankLedger(moveRanks);

        // Floor-carried PP into the fresh engine's tracker (run() applies
        // these over its full-PP init — the same hook resumes use)
        if (carriedPlayerPp) {
            this.turnEngine.setPpRestore(adapter.id, carriedPlayerPp);
        }
        // Move links (doc 30 §1.6) travel the same two roads PP does: across
        // a floor rebuild from the carry-over, and into a fresh run from the
        // roster entry. Normalised on the way in, so a save whose moveset has
        // since shrunk (or a `maxLinkedMoves` the owner has turned down)
        // arrives as a legal chain rather than an index into nothing.
        // In the Pit the leader fights with a COPY's moves: its roster
        // links reach the copy only when the copy's moves are the roster's
        // own (`runCopyMoveLinks`).
        // Every party member holds its OWN links (owner, 2026-12-06), so a
        // leader switch moves nothing: each member's carry holds the links
        // it stood with (`captureCarryOver`), and `repointPartyCarry` trades
        // the carries, links and all, between the two roles.
        const entryLinks = this.leaderEntry && (this.run.isPit() || this.run.isSeeded?.())
            ? runCopyMoveLinks(this.leaderEntry, adapter.moves)
            : this.leaderEntry?.moveLinks;
        this.turnEngine.setMoveLinks(
            adapter.id,
            normalizeMoveLinks(adapter.moves, carriedMoveLinks ?? entryLinks),
        );
        for (const [allyId, carry] of this.allyCarry) {
            if (carry.pp) this.turnEngine.setPpRestore(bodyIdOf(this.allyRoster, allyId), carry.pp);
        }
        // A partner's links: its carry's across a rebuild, else its roster
        // entry's, which for a Pit or dojo body is the copy's own
        // (`pitCopyOf` already cleared them when the moveset was rebuilt).
        for (const ally of this.entityGrid.getAllAllies()) {
            const entry = this.allyRoster.get(ally.id);
            if (!entry) continue;
            this.turnEngine.setMoveLinks(
                ally.id,
                normalizeMoveLinks(ally.moves, this.allyCarry.get(entry.id)?.moveLinks ?? entry.moveLinks),
            );
        }
        // Belly is per client and no wire carries it: in a party run the
        // rested bonus is this player's own (doc 58 §4.2)
        this.turnEngine.setRestedBellyBonus(this.run.restedBellyBonus(), this.fillRestedBelly);
        // …and so is the max belly the run's apples raised (owner 2026-12-06)
        this.turnEngine.setMaxBellyRaise(this.dungeonTurnStore.maxBellyRaise());
        // What a kill pays belongs to the run: a share of EoS's award in the
        // opening, the tutorial and the Pit, the main games' formula elsewhere
        this.turnEngine.setExperienceLadderScale(this.run.expLadderScale());
        // …and the Pit pays an entrant below its foes' level more
        // (`BALANCE.pitExp`, owner 2026-12-19)
        this.turnEngine.setExperienceCatchUp(this.run.expCatchUp());
        this.fillRestedBelly = false;
        if (this.fillRescuedBelly) this.turnEngine.fillBellyOnFloorEntry();
        this.fillRescuedBelly = false;
        // …and so is a café meal: its belly bonus all run, its buff while
        // its floors last (doc 75 §4.3)
        this.turnEngine.setCafeMeal(cafeMealEffect(this.run.cafeMealOn(this.dungeonTurnStore.floorNumber())));
        // e2e status/state hooks reach the live engine through the test api
        this.testApi.registerTurnEngine(this.turnEngine);
        this.lastCueLevel = adapter.stats.level;
        // In-battle mega evolution (2026-07-16): the "Mega Evolve" ground-menu
        // action routes here; the transform costs the turn (engine handles it)
        this.turnEngine.onMegaEvolve = () => this.megaEvolveLeader();
        // Absolute Mover (`breaksWalls`): the leader's step onto a breakable
        // wall. The engine has spent the belly and dug any buried item out
        // onto the tile; the wall becomes ground everywhere it lives, and the
        // items are redrawn so a dug-out one shows if the bag cannot take it.
        this.turnEngine.onWallBroken = at => this.breakWallAt(at);
        if (runActive) {
            this.turnEngine.setDungeonLevel(this.run.dl());
        }
        // Hidden Power's type and power are the dungeon's (pmd-move-power.ts).
        this.turnEngine.setDungeonId(this.run.dungeon()?.id);

        // Type-based terrain (PMD rules): which liquid — or hole — a
        // floor's secondary tiles are is a property of the tileset it wears
        // (secondary-terrain.config), the run's own one rather than a
        // stand-in, so a party agrees. One policy drives the engine
        // (enemies/allies) and the player's own move validation.
        const secondaryKind: SecondaryTerrainKind = secondaryTerrainFor(
            this.run.floorTileset(this.dungeonTurnStore.floorNumber()),
        );
        this.turnEngine.setSecondaryTerrain(secondaryKind);
        this.player.setTerrainPolicy((tileType, breakable, impassable) =>
            // `adapter`, never `this.playerAdapter`: the body outlives a
            // teardown (a leader switch, the results), and a step tried in
            // that gap read the stats of no leader at all
            // `statusTraversal`, the engine's own read: a Slipped leader
            // steps onto water and an Exposed Ghost leader into no wall,
            // exactly as `isWalkableFor` lets its allies and foes.
            canEnterTile(tileType, statusTraversal(adapter), secondaryKind, breakable, impassable),
        );

        if (bossFloor) {
            this.turnEngine.setAnnihilationVictory(true);
            // In a party only the floor host's stream ends the fight: a
            // guest's board that empties early is held until the host has
            // ordered the outro (owner report 2026-11-28, scene-sync.ts).
            // A `phases` boss (owner R82): a forme's fall with another to
            // come stands the next one up instead of ending the fight. A
            // descent crew in waves (doc 71 A4-5c): each wave's fall stands
            // the next on its tile, and its line holds the fight open.
            this.turnEngine.setAnnihilationGate(
                () => !this.bossFloor.holdForNextForme() && !this.bossFloor.holdForNextWave() && this.bossFloor.mayEndFight(),
            );
            this.turnEngine.onEnemyLeftBoard = enemy => this.bossFloor.waveLeftBoard(enemy);
            if (this.run.isPit()) {
                // Pit arenas award the shiny and descend — never a clear
                this.turnEngine.onAnnihilationVictory = () => this.bossFloor.handlePitBossVictory();
            } else if (cinematicBoss) {
                this.turnEngine.onAnnihilationVictory = () => this.bossFloor.runBossOutroCinematic();
            }
            if (cinematicBoss && !this.bossIntroDone) {
                // The swarm spawns at the END of the intro cutscene instead
                this.enemies = [];
                // Its cast and portraits start loading now, beside the floor.
                this.bossFloor.prewarmBossIntro();
            } else {
                // Fresh spawn, or a mid-fight rebuild (leader-faint cascade)
                // restoring the surviving bosses' HP and positions
                const bosses = keepSpawns(await this.bossFloor.spawnBosses(this.bossCarry ?? undefined));
                if (!bosses) return;
                this.enemies = bosses;
                // No reinforcements on a boss floor — spawner context not set
                this.bossFloor.armBossScript(enemyPool, spawnOptions);
            }
            this.bossCarry = null;
        } else if (this.dojoArena) {
            // The bout's authored team, on the mat's east slots. No spawner
            // context: a dojo bout has no reinforcements — the fight is
            // exactly the fighters both sides walked in with.
            this.turnEngine.setAnnihilationVictory(!!dojoBout);
            this.turnEngine.setXpDisabled(true);
            this.turnEngine.setBellyDisabled(true);
            const opponents = keepSpawns(dojoBout ? await this.spawnDojoOpponents(dojoBout) : []);
            if (!opponents) return;
            this.enemies = opponents;
        } else if (this.onMiniBossFloor()) {
            // The mini boss alone (`PitMiniBoss.arm`, below), and no spawner
            // context: nobody else comes. A leader switch carries it over.
            const carried = this.enemyCarry && keepSpawns(await EnemySpawner.respawnCarried(
                this,
                this.entityGrid,
                this.pokemonLoader,
                this.enemyCarry,
            ));
            if (this.enemyCarry && !carried) return;
            this.enemies = carried ?? [];
            this.enemyCarry = null;
        } else if (this.secretRoom) {
            // The secret room is the one safe room in the game (doc 30
            // §1.3): nothing is spawned and no spawner context is set, so
            // reinforcements never arrive either.
            this.enemies = [];
            this.enemyCarry = null;
            if (!this.run.isTutorial?.() && !continuesFloor) this.dungeonTurnStore.addMessage(
                this.onRestFloor()
                    ? 'dungeon.log.floor.rest-floor'
                    : this.bazaarStalls.length > 0
                      ? 'dungeon.log.floor.bazaar-lede'
                      : 'dungeon.log.floor.quiet-room',
            );
        } else if (this.run.isTutorial?.()) {
            const tutorialEnemies = keepSpawns(await this.spawnTutorialEnemies(tiles));
            if (!tutorialEnemies) return;
            this.enemies = tutorialEnemies;
        } else if (this.enemyCarry) {
            // Same floor, rebuilt mid-run: restore, never re-roll (a fresh
            // spawnEnemies would put every enemy back at full HP on its
            // original tile — the floor visibly resetting mid-fight)
            const carried = keepSpawns(await EnemySpawner.respawnCarried(
                this,
                this.entityGrid,
                this.pokemonLoader,
                this.enemyCarry,
            ));
            if (!carried) return;
            this.enemies = carried;
            this.enemyCarry = null;
            this.turnEngine.setSpawnerContext(
                this,
                tiles,
                this.pokemonLoader,
                enemyPool,
                spawnOptions,
            );
        } else {
            const spawned = keepSpawns(await EnemySpawner.spawnEnemies(
                this,
                tiles,
                this.entityGrid,
                this.pokemonLoader,
                enemyPool,
                spawnOptions,
                this.partySpawnReservation(),
            ));
            if (!spawned) return;
            this.enemies = spawned;
            // Fetched now, so the sound lands with its line at the first
            // prompt (`watchShinySightings`)
            if (this.enemies.some(e => e.isShiny)) this.battleSfx.preload(SHINY_SIGHTING_SFX.key);
            this.turnEngine.setSpawnerContext(
                this,
                tiles,
                this.pokemonLoader,
                enemyPool,
                spawnOptions,
            );
        }
        this.turnEngine.setEnemies(this.enemies);
        // A new floor: nothing on it has been seen or heard. A rebuild of the SAME
        // floor (a leader switch, a faint cascade) keeps what was, so a shiny
        // the party already met does not announce itself twice.
        if (!continuesFloor) this.shinySightings.reset();

        // Seed the leader-switch lock for this floor (pit/dojo copies, an MP
        // party) so the ground menu greys the entry out before the player
        // ever opens it, not on the press.
        this.refreshLeaderSwitchLock();

        // The floor's own clock (doc 30 §1.3). A boss arena and a dojo mat
        // get no clock at all: the arena ends by annihilation and has no
        // stairs to run for, and a bout is already bounded by its ruleset's
        // turnLimit — the wind on top of that would be a second way to lose
        // a fight that already has one. Nor a rest floor (doc 97 §2.1): the
        // belly is what ends a stay there. Everywhere else it is EoS's 1000,
        // and the Pit's shorter sprint, a mini boss's arena included: it has
        // stairs, and nobody else on it to disturb a rest after the fight.
        //
        // Set AFTER the spawn branch on purpose: setSpawnerContext restarts
        // the clock, so a carried count has to land on the far side of it.
        this.turnEngine.setFloorTurnLimit(
            bossFloor || this.dojoArena || this.run.isTutorial?.() || this.onRestFloor()
                ? 0
                : this.run.isPit() || this.run.isSeeded?.()
                  ? BALANCE.pitFloorTurnLimit
                  : BALANCE.floorTurnLimit,
        );
        if (this.turnsOnFloorCarry !== undefined) {
            this.turnEngine.setTurnsOnFloor(this.turnsOnFloorCarry);
            this.turnsOnFloorCarry = undefined;
        }

        // A1-5 first-graypatch (doc 15): d3 f3, once per profile. Floor
        // entry only: the room, and the floor's story encounter, are the
        // floor's, and re-arming them on a switch tore both down (a switch
        // made inside the patch even played its exit).
        if (!continuesFloor) {
            await this.maybeArmGraypatch(bossFloor, { x: _playerSpawnX, y: _playerSpawnY });
            if (superseded()) return;
        }
        // The Pit's mini boss before the stairs of its arena (doc 103 §2)
        if (this.onMiniBossFloor()) {
            this.pitMiniBoss ??= new PitMiniBoss(DungeonScene.pitMiniBossHost(this));
            await this.pitMiniBoss.arm(enemyPool.map(entry => entry.name), continuesFloor);
            if (superseded()) return;
            // Framed for its shout before the curtain lifts, by the stairs only
            if (!continuesFloor) this.arenaView = { shoutUntil: !freshEntry && this.pitMiniBoss.body() ? Infinity : 0 };
        }

        // Z-targeting: enemies the player can currently see. The rule itself
        // is `canTarget` (visibility/target-sight.ts) — the darkness mask
        // first, then the 2026-07-21 sight union it was lifted out of. The
        // scene's job here is only to say what a wall is and where the rooms
        // are; that split is what made the rule assertable in a spec.
        this.player.getVisibleEnemies = () => this.visibleEnemies().map(e => ({ id: e.id, x: e.position.x, y: e.position.y }));
        // Wait held (Sprint + attack, `rest-hold.ts`): what the rest watches,
        // and the line when the game ends it rather than the player.
        this.player.restWatch = () => this.restWatch();
        this.player.onRestStopped = reason => {
            if (this.playerAdapter) {
                this.dungeonTurnStore.addMessage(REST_STOP_LINES[reason], { name: who(this.playerAdapter) });
            }
        };
        // A held walk or sprint stops when the belly crosses a warning line,
        // and starving each step needs a fresh press (#5509,
        // `hunger-stop.ts`). The warning itself is the engine's line; this
        // one says why the walk stopped.
        this.player.bellyWarning = () => bellyWarningLevel(this.dungeonTurnStore.belly());
        this.player.onHungerStop = level => {
            if (this.playerAdapter) {
                this.dungeonTurnStore.addMessage(
                    level >= 3 ? 'dungeon.log.belly.walk-starving' : 'dungeon.log.belly.walk-stopped',
                    { name: who(this.playerAdapter) },
                );
            }
        };

        // Every question about leaving the floor (#5511, doc 30 §1.3).
        this.wireLeavingQuestions(this.turnEngine);

        // A Secret Bazaar counter (doc 30 §1.3.2). The sheet, the purchase
        // and every price live in `secret-bazaar.ts`; this opens the dialog
        // and puts what came back into the log.
        this.turnEngine.onBazaarStall = async kind => this.openBazaarStall(kind);

        // The trap spring (doc 30 §1.2): the trap pops on its tile and plays
        // its burst, and the engine holds the effect until the beat is over.
        this.turnEngine.onTrapSpring = spring => this.playTrapSpring(spring);

        // Deliver jobs (doc 05): stepping up to the client with their item
        // loose in the bag asks before anything leaves it. The engine spends
        // the one copy on a yes; a no leaves the client waiting.
        this.turnEngine.onDeliveryOffer = async offer =>
            this.dialogService.confirm(
                deliverPrompt(offer, (key, params) => {
                    const value = this.trans.instant(key, params);
                    return typeof value === 'string' ? value : key;
                }),
                STORY_DIALOG_BACKDROP,
            );

        // Reviver Seed on a fainted ALLY: the player decides — an auto-spent
        // seed on a sacrificial Bidoof was a real economy grief. Focus opens
        // on "Save it" (see `allyRevivePrompt`).
        this.turnEngine.onConfirmAllyRevive = async ally =>
            this.dialogService.confirm(
                allyRevivePrompt(entityName(ally), (key, params) => this.promptText(key, params)),
                STORY_DIALOG_BACKDROP,
            );
        this.turnEngine.onAllyRevived = ally => this.escortRevived(ally);

        // Dojo: recruitment off — a recruit would write the REAL roster from
        // inside a mode that must never touch progression, and the cast are
        // sparring partners who live in town, not wild pokemon to be
        // collected. The Pit is off too, but for a shiny, which goes to
        // storage (`offerWildRecruit`; owner 2026-12-25).
        this.turnEngine.onlyShiniesJoin = this.run.isPit();
        this.turnEngine.onWildRecruit =
            this.run.isDojo() || this.run.isTutorial?.()
                ? undefined
                : async recruit => this.offerWildRecruit(recruit);
        // A seeded run recruits nothing either (doc 87 §4.1): nothing persists.
        if (this.run.isSeeded?.()) this.turnEngine.onWildRecruit = undefined;
        this.turnEngine.onRecruitPassed = coat => this.closeRecruitAsk(coat);
        // Fish, beside water (doc 27 §2.3), on the runs that recruit. Not
        // awaited: the row waits for the rod's read, the floor does not.
        void this.floorFishing.beginFloor(continuesFloor);
        this.turnEngine.onFish = () => this.floorFishing.cast();
        this.turnEngine.hasRecruitRoom = () => this.saveService.canAddToRoster();
        // The Pit of 104 Trials only: a fainting wild very rarely sings
        // Perish Song (owner 2026-12-10, `faint-song.ts`).
        this.turnEngine.setFaintSongChance(this.run.isPit() ? BALANCE.pitFaintPerishSongChance : 0);
        // A foe may leave a Treasure Box (doc 88 §5, EX-4b) on an expedition
        // only, the test `chamberExclusives` uses.
        this.turnEngine.setTreasureBoxChance(
            this.run.isActive() && this.run.capRunKind() === 'expedition'
                ? BALANCE.exclusiveItems.treasureBoxDropChance
                : 0,
        );
        // The week's omen (doc 95 §1.3, RM-2): the Weekly Trial's run
        // modifier, handed to the engine as one value. Null everywhere else.
        this.turnEngine.setSeededModifier(this.seededModifier());
        this.turnEngine.keepsForLeader = (at, itemKey) => this.keepsForLeader(at, itemKey);

        // Build terrain data for minimap (2D array of terrain_type)
        const terrainData: number[][] = [];
        for (let x = 0; x < tiles.length; x++) {
            terrainData[x] = [];
            for (let y = 0; y < tiles[x].length; y++) {
                terrainData[x][y] = tiles[x][y].terrain_flags.terrain_type;
            }
        }
        this.dungeonTurnStore.setTerrainData(terrainData);

        // Darkness (doc 30 §1.3). Declared per floor build, from the registry
        // — which today says `none` for all 104 (the mechanic ships OFF, doc
        // 30 §5). Never on a boss arena, a dojo mat or a secret room: all
        // three are single rooms you are meant to read at a glance, and a
        // fight whose opponent is off-screen is a different fight. (A lit
        // room is lit whole anyway, so this is belt and braces — but it is
        // also what stops a one-room floor from mounting a mask at all.)
        this.dungeonTurnStore.setFloorDarkness(
            bossFloor || this.dojoArena || this.secretRoom || this.run.isTutorial?.()
                ? 'none'
                : darknessForFloor(this.run.dungeon(), this.dungeonTurnStore.floorNumber()),
        );

        // Lock player input until turn engine grants it
        this.player.turnLocked = true;

        // Rank recruit bonus (doc 04) on wild rolls — the leader's held item
        // is read by the engine at roll time, not here; bag cap follows the
        // rank tier (doc 04)
        try {
            const profile = await this.saveService.getProfile();
            const tier = rankForRp(profile.rankPoints);
            this.turnEngine.recruitRankBonus = tier.recruitBonus;
            this.dungeonTurnStore.setBagCap(tier.bagSlots);
        } catch {
            /* fresh profile */
        }

        // A story guest the team brought down the stairs walks into the
        // Keeper's room with it (`story-guests.ts`): the carry only, since
        // a boss floor is never a guest's first. The missions below are no
        // boss floor's, so it is spawned here rather than with them.
        if (runActive && bossFloor && !this.run.isPit() && !this.run.isRaid()) {
            // Joined in the arena: the run's jobs, which every other member
            // read on its first floor, are still to be paid at its end.
            if (freshEntry) await this.loadActiveMissions();
            await this.spawnStoryGuest(this.dungeonTurnStore.floorNumber(), { bossFloor: true });
        }

        // Mission objectives on this floor (doc 05 §1) — the pit has none
        // (missions reference registry dungeons); weather still rolls.
        // Raids are excluded for the opposite reason: they DO carry a
        // registry id (the dungeon they're skinned as), so without this gate
        // a Sky Tower mission's client would spawn inside the Rayquaza raid
        // and be completable without ever entering Sky Tower.
        // A dojo bout is excluded wholesale: no missions (there is no
        // dungeon to complete one in) and no weather (the mat is indoors,
        // and a sandstorm would break the symmetry the arena promises).
        if (runActive && !bossFloor && !this.dojoArena && !this.run.isTutorial?.()) {
            // A seeded run wears registry skins as the Pit does, and keeps
            // no mission's credit (doc 87 §4.1): none are staged in one.
            if (!this.run.isPit() && !this.run.isRaid() && !this.run.isSeeded?.()) {
                if (freshEntry) {
                    await this.loadActiveMissions();
                }
                if (continuesFloor) {
                    // Same floor: the clients and quest items are still where
                    // they were staged, and the outlaw came back in the enemy
                    // carry. Staging again put a second outlaw on the floor at
                    // full HP, moved every client and laid the quest item
                    // twice (again even after the job was done). Only the
                    // walkers, who are bodies, are stood up again.
                    await this.spawnEscortClients(this.dungeonTurnStore.floorNumber(), { sameFloor: true });
                    await this.spawnStoryGuest(this.dungeonTurnStore.floorNumber(), { sameFloor: true });
                } else {
                    await this.spawnMissionObjectives();
                }
            }
            // Kecleon behind his counter (doc 30 §1.3) — after the missions,
            // so he never takes the tile a client was placed on, and before
            // the weather roll, which draws from the seeded stream (he does
            // not: his tile is the sorted door list's first free entry).
            await this.spawnShopkeeper();
            // The bazaar's keepers, for the same reason and in the same
            // place: a mid-floor rebuild tears every sprite down, and the
            // counters would otherwise still open off invisible keepers
            // (doc 30 §1.3.2). Both are idempotent.
            await this.spawnBazaarKeepers();
            // The sky is the floor's, rolled once on arrival: a switch rolled
            // it again (a fresh storm, or a new one over the old). A rest
            // floor has none, a weather ability's included.
            if (!continuesFloor && !this.onRestFloor()) this.rollFloorWeather();
        }
        // The profile, the guest, the missions and the keepers are loads
        if (superseded()) return;

        // What the team carries as it arrives: the baseline a Save & leave
        // measures this floor's gains against (`floor-gains.ts`). A rebuild
        // of the floor the team stands on keeps the arrival it had.
        if (!continuesFloor) {
            this.dungeonTurnStore.markFloorArrival(
                carriedItemCounts(this.dungeonTurnStore.inventory(), DungeonScene.teamItemHolders(this)),
            );
        }

        // Floor-granular quicksave (doc 05 §4): refresh-resume + rescue
        // lifecycle. The Pit saves too, its level-5 copies as they stand
        // (`pitParty`), so a reload or an update mid-run comes back to the
        // same copies and the same bag rather than fresh level-5 ones and an
        // empty one (Discord, 2026-12-10: two players lost both on Pit floor
        // 8 to a "Reload now"). No dojo quicksave: a bout's copies are its
        // ruleset's, and a bout that could be parked would let a losing
        // fighter walk out and come back fresh.
        // No seeded quicksave either (doc 87 §4.1): it keeps nothing, so
        // nothing of it is parked (`quicksaveRun`).
        if (runActive && !this.run.isDojo() && !this.run.isTutorial?.() && !this.run.isSeeded?.()) {
            void this.quicksaveRun().catch(
                this.crashReports.reportRejection('dungeon/quicksave'),
            );
        }
        // A seeded attempt keeps its place in the save instead (SR-3): the
        // floor as it stood on arrival, written into the one-attempt record
        // (`seeded-records.ts`), so a reload resumes it rather than spending
        // the day's attempt. Its clock starts with its first floor.
        if (runActive && this.run.isSeeded?.()) {
            // The week's omen, named in the log as the run begins (doc 95
            // §1.4): on the entry's first floor, which is floor 1, or the
            // floor a reload picks the attempt up on, so a returning player
            // is told again. Not on the floors after it, and not on a
            // rebuild of the floor the team stands on (a leader switch).
            const omen = this.seededModifier();
            if (omen && freshEntry && !continuesFloor) {
                this.dungeonTurnStore.addMessage(seededOmenArrivalLine(omen));
            }
            this.run.startSeededClock();
            void this.checkpointSeededAttempt().catch(
                this.crashReports.reportRejection('dungeon/seeded-checkpoint'),
            );
            // A recorded attempt (doc 87 §5.2, SR-5) reports the floor too, as
            // it comes up: the server stamps its own receipt, which is the
            // board's time. Nobody waits on it. A resume reports its floor
            // again, which the server answers with the first receipt.
            const attemptKey = this.run.seededAttemptKey?.();
            if (attemptKey) {
                this.reportSeededFloor(attemptKey, this.dungeonTurnStore.floorNumber());
                // Its input log (SR-6): the floor marked, the log kept as it
                // stands on arrival, and every command from here heard.
                this.turnEngine.onPlayerInput = this.recordSeededArrival(attemptKey, this.dungeonTurnStore.floorNumber());
            }
        }

        // Keep-4 move learning (doc 03 §5): ask which move to forget
        this.turnEngine.onMoveReplacePrompt = (entity, newMove) =>
            this.promptMoveReplace(entity, newMove, entity.moves);

        // A Dough Seed eaten on our side arms the next floor's extra Poké
        this.turnEngine.onDoughSeedEaten = () => this.run.armDoughSeed(this.dungeonTurnStore.floorNumber());

        // A TM's move is the roster's the moment the disc is spent
        this.turnEngine.onMoveTaught = entity => {
            void this.persistTaughtMove(entity).catch(
                this.crashReports.reportRejection('dungeon/persist-taught-move'),
            );
        };
        // A move switched a party body's forme (Relic Song): its art follows
        this.turnEngine.onFormeChanged = (body, quiet) => this.redrawBattleForme(body, quiet);
        this.turnEngine.onIllusionDropped = body => this.redrawDroppedIllusion(body);
        // An ability swap (#6486, part 17: Mummy, Trace and the rest): the
        // leader's new ability goes to the party in presence (`ab`) now, so
        // the host's mirror holds it for the next enemy hit.
        this.turnEngine.onAbilityChanged = body => {
            if (body === this.playerAdapter && this.session.isActive()) this.partyPresence.publishSoon();
        };
        // …and in the Pit, where the body is a copy, its roster member is
        // asked too, before the disc is spent
        this.turnEngine.onStageRosterTeach = (entity, move) => this.stageRosterTeach(entity, move);

        // Full-bag swap/leave prompt (doc 06 §3.1)
        this.turnEngine.onFullBagPrompt = async (itemKey, source) => {
            // Sticky stacks can't be traded away (doc 30 §1.4), so they
            // never reach the prompt — but the index carried alongside is
            // the stack's real position in the bag, not its position here.
            const bag = this.dungeonTurnStore
                .inventory()
                .map((i, index) => ({
                    index,
                    itemKey: i.itemKey,
                    count: i.count,
                    sticky: i.sticky === true,
                }))
                .filter(row => !row.sticky);
            const ref = this.dialogService.open<
                ItemSwapDialogComponent,
                ItemSwapData,
                number | null
            >(ItemSwapDialogComponent, {
                data: {
                    newItemKey: itemKey,
                    newItem: indefiniteItem(itemKey),
                    trawled: source === 'trawl',
                    bag,
                    used: this.dungeonTurnStore.inventorySlots(),
                    max: this.dungeonTurnStore.bagCap(),
                },
                // The role lives on the CDK container, not the frame
                role: 'alertdialog',
                disableClose: true,
            });
            const swapped = await firstValueFrom(ref.closed);
            return swapped ?? null;
        };

        // The Trawl omen (doc 95 §4): the floor's items fly to the leader,
        // then the player picks the one to keep.
        this.turnEngine.onTrawlGather = (items, to) => {
            this.redrawFloorItems();
            return animateTrawlGather(this, items, to, { reducedMotion: prefersReducedMotion() });
        };
        this.turnEngine.onTrawlPick = async items => {
            const ref = this.dialogService.open<TrawlPickDialogComponent, TrawlPickData, number | null>(
                TrawlPickDialogComponent,
                { data: { items }, disableClose: true },
                // It opens unasked, under whatever the player was pressing.
                { prompt: true },
            );
            return (await firstValueFrom(ref.closed)) ?? null;
        };

        // Kecleon's pay-up sheet (doc 30 §1.3). Dismissing the dialog is a
        // put-back, never a free walk-out: theft has to be chosen.
        this.turnEngine.onShopCheckoutPrompt = async sheet => {
            this.turnEngine?.recordShopCheckoutBoundary('scene-prompt-enter');
            const ref = this.dialogService.open<
                KecleonCheckoutDialogComponent,
                typeof sheet,
                ShopCheckoutChoice
            >(KecleonCheckoutDialogComponent, {
                data: sheet,
                role: 'alertdialog',
                disableClose: true,
            });
            this.turnEngine?.recordShopCheckoutBoundary('scene-dialog-opened');
            const choice = await firstValueFrom(ref.closed);
            return choice ?? 'put-back';
        };

        // Kecleon's offer for a bag item laid on the carpet.
        this.turnEngine.onShopSellPrompt = async offer => {
            const ref = this.dialogService.open<
                KecleonSellDialogComponent,
                KecleonSellOffer,
                boolean
            >(KecleonSellDialogComponent, { data: offer, role: 'alertdialog', disableClose: true });
            const accepted = await firstValueFrom(ref.closed);
            return accepted === true;
        };
        this.turnEngine.setShopDungeonLevel(this.run.isActive() ? this.run.dl() : 1);

        // Multiplayer floor sync (doc 10 §2): arbitration + combat lock.
        // Now in a party; on a floor built solo, if one forms while an
        // escort client is along (`handEscortToParty`).
        const openPartyFloor = (engine: TurnEngine, alreadyPlayed: boolean): void => {
            this.startMultiplayerFloor(alreadyPlayed);
            // A teammate robbed the stall (or we did, and the host ordered
            // it): every client agrees the brothers are hostile from here
            this.floorSync.onShopTurnedHostile = byPeerId => {
                if (byPeerId !== this.session.selfId) {
                    this.dungeonTurnStore.addMessage('dungeon.log.shop.thief');
                }
                // One robbery turns every outstanding hold into theft. Each
                // owner banks only their own value; direct store mutation
                // avoids echoing a second theft intent back to the host.
                if (this.dungeonTurnStore.unpaidItems().length > 0) {
                    this.dungeonTurnStore.commitShopTheft();
                }
                void this.turnShopHostile();
            };
            engine.onShopDebtSettled = (action, items) => {
                this.floorSync.reportKecleonCheckout(
                    action,
                    items.map(item => ({ ...item.from })),
                );
            };
            this.floorSync.onShopDebtSettled = (peerId, action, items) => {
                if (action === 'returned') this.layReturnedWares(peerId, items);
            };
            this.floorSync.onClaimRejected = (at, itemKey, count, holderId) =>
                this.loseClaim(at, itemKey, count, holderId);
            // Too far away, and nobody has it: the pickup is undone and the
            // item lies where it did (doc 100 §4.8).
            this.floorSync.onClaimOutOfReach = (at, itemKey, count, kept, holderId) =>
                this.undoPickup(at, itemKey, count, kept, holderId);
            // A teammate claimed a floor item: it is gone from THIS floor
            // too. Without this the item stayed on our screen, pickable,
            // and every step onto it re-banked and re-refunded it — and for
            // a THROWN item, which the thrower materialised on its own
            // floor, an un-refunded pickup was a duplicate (2026-09-21).
            this.floorSync.onPeerClaimedItem = at => this.retireClaimedTile(at.x, at.y);
            // Optimistic-move rollback (doc 10 §4): our step lost the
            // same-tile race — snap back to the host's authoritative tile
            this.floorSync.onMoveRejected = at => {
                this.rollbackPlayerTo({ ...at }, logLine('dungeon.log.party.lost-tile-race'));
            };
            // PMD teammate swap (doc 10 §3.1): we and a teammate walked
            // into each other and the host moved us into their tile. A walk,
            // not a warp: see displacePlayerTo. A MUTUAL swap was our turn,
            // so the prompt our bump left open closes; the loop opens it
            // again at once if the round still owes us an action.
            this.floorSync.onSwapped = (at, mutual) => {
                // A free trade is Volt Switch's: its strike's log said who swapped.
                this.displacePlayerTo({ ...at }, mutual ? logLine('dungeon.log.party.swapped') : undefined);
                if (mutual) this.playerAdapter?.tickIdleWait();
            };
            adapter.onTeammateBump = (teammate, at) => this.bumpIntoTeammate(teammate, at);
            engine.externalTurnGate = () =>
                this.floorSync.myTurn() && !this.bossFloor.bossReadersActive();
            engine.externalTurnGateOpened = async () => {
                await this.floorSync.whenMyTurn();
                await this.bossFloor.waitForBossReaders();
            };
            engine.onPlayerActionCommitted = action =>
                this.mirrorActionToParty(action);
            engine.onLocalThrow = cue => this.announceOwnThrow(cue);
            engine.onPlayerStrikeResolving = () => this.floorSync.holdStrikeReports();
            engine.onPlayerStrikeHit = strike => this.mirrorStrikeToParty(strike);
            // Host-authoritative combat, as a non-host (doc 55 §4.4): our
            // strikes go to the floor host at decision time, and their
            // outcome comes back as its `strikeResolved` (or a refusal).
            engine.strikesViaHost = () =>
                this.session.isActive() && this.floorSync.strikesViaHost();
            engine.onHostStrike = strike => this.sendOwnStrike(strike);
            engine.partySwapsOrdered = () => this.floorSync.hostResolvesCombat();
            engine.configurePartyItems((itemKey, user, resolve) => {
                const sent = this.floorSync.submitItem({
                    kind: 'useItem', itemKey, spd: user.stats.travelSpeed ?? 1,
                    ...(resolve ? { sheet: combatSheetOf(user) } : {}),
                });
                if (!sent) this.floorSync.onItemRefused?.(itemKey);
            }, () => this.session.isActive() && (this.floorSync.hostResolvesCombat() || this.floorSync.strikesViaHost()),
            // A throw at anything the host owns (doc 55 ticket 8).
            request => this.sendOwnThrow(request));
            this.floorSync.onThrowIntent = (from, seq, intent) => this.resolveThrow(from, seq, intent);
            this.floorSync.onThrowRefused = (seq, reason) => this.loseOwnThrow(seq, reason);
            this.floorSync.onItemRefused = itemKey => this.dungeonTurnStore.addMessage('dungeon.log.item.used-nothing', {
                name: this.playerAdapter ? entityName(this.playerAdapter) : '', item: getItemDef(itemKey)?.name ?? itemKey,
            });
            this.floorSync.onItemIntent = (from, seq, intent) => {
                const at = this.floorSync.peerSharedPos(from);
                const source = from === this.session.selfId ? this.playerAdapter : this.peerMirrors.get(from);
                if (!at || !this.turnEngine || !this.floorSync.hostResolvesCombat()) return 'sheet';
                const sent = intent.sheet ?? (source ? combatSheetOf(source) : undefined);
                const sheet = sent && this.foldablePeerSheet(from, sent);
                const species = sheet?.species ?? source?.speciesName;
                if (!sheet || !isKnownSpecies(species)) return 'sheet';
                // A detached body prevents a host's self effect being applied
                // once by resolution and again when its itemUsed comes back.
                const mirror = this.itemUserBody(from, species!, sheet, at, source);
                return engine.resolvePartyItemUse(mirror, intent.itemKey,
                    this.run.floorSeed(this.dungeonTurnStore.floorNumber()), seq, !!intent.sheet);
            };
            this.floorSync.onItemUsed = (item, hosting) => this.renderUsedItem(item, hosting);
            this.floorSync.onOwnStrikeResolved = strike => this.landOwnStrike(strike);
            this.floorSync.onStrikeRefused = (seq, reason) => this.loseOwnStrike(seq, reason);
            adapter.setSwingGate(() => this.swingGate());
            // Moves, waits and items meet the swing's gate (doc 55 §4.6): an
            // action the floor would drop is refused at input, not spent.
            if (this.player) {
                this.player.actionsHeld = () => this.actionsHeld();
                this.player.onActionHeld = () => this.noteActionHeld();
            }
            this.dungeonActionService.setInputGate(() => this.refuseHeldAction());
            this.floorSync.onRevived = byPeerId => this.handleCoopRevive(byPeerId);
            // Somebody is down (doc 10 §5) — tell the party, mark the body.
            this.floorSync.onPeerFainted = peerId => {
                this.playGhostPose(peerId, 'Faint', true);
                this.announceTeammateDown(peerId);
            };
            // They are up. Close the ledger only when it was OUR seed that
            // did it: two teammates can race to the same body, and the loser
            // still has a `reviveRejected` coming that owes them a refund —
            // clearing on anybody's revive would swallow it and the seed with
            // it.
            this.floorSync.onPeerRevived = (peerId, byPeerId) => {
                if (byPeerId === this.session.selfId) this.pendingRevives.delete(peerId);
                this.publishTeammates();
            };
            this.floorSync.onReviveRejected = peerId => this.refundRevive(peerId);
            // A snapshot covered our revive's seq without its verdict: the
            // snapshot's downed list decides (doc 55 §4.6).
            this.floorSync.onReviveUnanswered = (peerId, stillDown) => {
                if (stillDown) this.refundRevive(peerId, 'unanswered');
                else this.pendingRevives.delete(peerId);
            };
            // Decoys (doc 55 §4.12): the host's board is the source, and its
            // list reaches everybody else on the events that can change it.
            this.floorSync.hostDecoys = () => standingDecoys(this.entityGrid);
            this.floorSync.onDecoysSynced = decoys => this.syncDecoys(decoys);
            // Thrown supportive items (doc 06 §3.6): the target owner
            // applies the real effect; everyone else just narrates
            this.floorSync.onPeerItemApplied = (targetPeerId, byPeerId, itemKey) => {
                const itemName = itemConfigOf(itemKey)?.name ?? itemKey;
                const by =
                    this.session.peers().find(p => p.peerId === byPeerId)?.name ?? A_TEAMMATE;
                if (targetPeerId === this.session.selfId) {
                    return this.turnEngine?.applyPeerThrownItem(itemKey).then(applied => {
                        // Our own Bug Bite's meal names itself (`HostStrikeOutcome.fed`).
                        if (applied && byPeerId !== targetPeerId) {
                            this.dungeonTurnStore.addMessage('dungeon.log.party.peer-item-hit', {
                                name: by,
                                item: itemName,
                            });
                        }
                    });
                } else if (byPeerId === this.session.selfId) {
                    // Our throw connected for real on the owner's side
                    this.dungeonTurnStore.addMessage('dungeon.log.party.peer-item-landed', {
                        item: itemName,
                    });
                }
                return undefined;
            };

            this.floorSync.onPeerAttackApplied = (targetPeerId, byPeerId, hit, moveName) =>
                this.takePeerHit(targetPeerId, byPeerId, hit, moveName);
            // Enemy lifecycle replication (doc 10 §2): the host announces
            // reinforcements; every peer mirrors ordered kills. Who spawns is
            // `puppetEnemyPhase` below, read live every turn, so a mid-floor
            // host migration hands the reinforcement clock over with it.
            engine.onReinforcementSpawned = enemy =>
                this.floorSync.hostAnnounceReinforcement(
                    enemy.id,
                    enemy.speciesName,
                    enemy.stats.level,
                    { ...enemy.position },
                    enemy.isShiny === true,
                    (enemy as EnemyEntity).coatDraw,
                );
            // A teammate's kill: bank our share BEFORE the body leaves the
            // sim — the award reads the species and level off our own copy
            // of the enemy, which is the one thing in this that never
            // crossed the wire.
            this.floorSync.onEnemyDefeated = (enemyId, byPeerId, participants) =>
                this.takeTeammateKill(enemyId, byPeerId, participants);
            // Only BALANCE.multiplayerXpShare 'split' reads this.
            engine.xpParticipantCount = enemyId =>
                Math.max(1, this.floorSync.defeatParticipants(enemyId).length);
            // Half EXP for a foe regular attacks alone felled (owner
            // 2026-12-07) is the floor host's call: its ledger saw every
            // teammate's strike, ours only our own. Our own kill reads its
            // verdict too (already frozen: a host's own strike orders inline).
            engine.partyRegularOnlyKill = enemyId => this.floorSync.regularOnlyKill(enemyId);
            // …and no foe pays more than this floor could hold (doc 100 §4.8):
            // the host names the foes, and a host may change mid-floor.
            engine.partyFoeWorth = foe => this.foeWorthHere(foe);
            // Floor turn limit (doc 30 §1.3): the counter is the shared floor
            // clock, so every client reaches the limit on the same round —
            // but only the host ORDERS the eject, and the rest settle their
            // own collapse when that ordered event arrives.
            engine.onFloorWindEject = () => this.floorSync.hostAnnounceWindEject();
            this.floorSync.onWindEjected = () => this.turnEngine?.applyWindEject();
            // Per-step tile triggers for teammates (doc 10 §2): ordered and
            // gap-free, so a Monster House can't be walked over unnoticed
            this.floorSync.onPeerStepped = (peerId, to) => {
                // Move the collision marker from the ordered event immediately.
                // Waiting for presence here leaves the host's next enemy phase
                // pathing against a stale peer tile.
                this.reconcileCommittedPeerPosition(peerId, to);
                this.checkPeerMonsterHouse(to.x, to.y);
                DungeonScene.jobs(this).memberStepped(to, this.missionClientTiles.keys());
                // …and the ghost walks it, one tile per step (doc 55 §4.9)
                this.partyPresence.ghosts.get(peerId)?.steps.push(to);
            };
            // A teammate's item hit the floor — materialize it here too.
            //
            // The host ORDERED this drop, so it is the truth about that tile
            // and overwrites whatever we still had there. The old version
            // bailed out if our copy of the tile still held an item, which
            // silently swallowed the commonest drop there is: a full-bag
            // SWAP puts the new stack down on the very tile it just took one
            // from, and until the claim reached us that tile still looked
            // occupied. That is the "dropping items not synced… player host
            // doesn't see it" half of the 2026-09-21 owner report, and it
            // was a symptom of the claim never arriving, not of the drop.
            this.floorSync.onPeerItemDropped = (at, itemKey, count, catchIt, byPeerId) =>
                this.landPeerDrop(at, itemKey, count, catchIt, byPeerId);
            // Goods from other players: the day's limit is asked before a
            // pickup, and the pickup is counted once the host has granted it
            // (doc 100 §4.8).
            engine.floorItemRefusal = at => this.floorItemRefusal(at);
            engine.floorItemIsGoods = at => this.floorSync.playerGoodsAt(at) !== null;
            engine.floorItemIsOthers = at => this.floorSync.othersGoodsAt(at) !== null;
            this.floorSync.onGoodsTaken = goods =>
                void this.partyGoods.record([goods]).catch(this.crashReports.reportRejection('dungeon/received-goods'));
            void this.partyGoods.refresh().catch(this.crashReports.reportRejection('dungeon/received-goods-read'));
            // Somebody else got there first (SNATCH, owner ruling
            // 2026-09-21). Take the item off our floor whether or not we
            // were racing for it — `onClaimRejected` above handles the bag
            // and the message when we WERE, and says nothing when we were
            // just a bystander watching a teammate pick something up.
            this.floorSync.onItemSnatched = at => {
                this.cancelDropInFlight(at);
                this.removeFloorItemAt(at.x, at.y);
            };
            // A teammate's pickup sounds here too (owner 2026-10-27).
            this.floorSync.onPeerPickedUp = itemKey => this.pickupSfx.pickedUp(itemKey);
            // A wholesale ledger sync: our first snapshot as a mid-floor
            // joiner, or a heal after a desync. Make our floor say what the
            // shared one says — no more, no less.
            this.floorSync.onFloorItemsSynced = ledger => this.reconcileFloorItems(ledger);
            this.floorSync.onMissionItemClaimed = (
                missionId,
                claimantPeerId,
                recipientPeerId,
                itemKey,
                count,
                ownerPending,
                recipientUnavailable,
            ) => this.settleMissionItemClaim(
                missionId,
                claimantPeerId,
                recipientPeerId,
                itemKey,
                count,
                ownerPending,
                recipientUnavailable,
            );
            // Traps (doc 30 §1.2). Our own sim resolves one → report it; a
            // teammate's → make our floor agree. Without this half the floor
            // disagreed about which traps were visible, and — the part a
            // player walks into — about which were still there at all.
            engine.onTrapResolved = report =>
                this.reportResolvedTrap(report, 'sprung');
            this.floorSync.onTrapResolved = trap => this.applyReplicatedTrap(trap);
            this.floorSync.onFloorTrapsSynced = ledger => this.reconcileFloorTraps(ledger);
            // Broken walls (Absolute Mover): ours goes out from `breakWallAt`
            // (the engine's `onWallBroken`), a teammate's opens here, and a
            // snapshot's list opens every one the party broke before we came.
            this.floorSync.onWallBroken = at => this.openPartyWalls([at]);
            this.floorSync.onFloorWallsSynced = walls => this.openPartyWalls(walls);
            // …and enemies (doc 51 §3): an adopted snapshot fixed the
            // reducer's roster, and this makes the bodies on screen follow.
            this.floorSync.onEnemiesAdopted = roster => void this.repairEnemyRoster(roster);
            this.floorSync.onEnemyReinforced = spawn =>
                this.spawnReplicatedReinforcement(spawn);
            // Host-authoritative enemy replication (doc 10 §2 upgrade): only
            // the host runs enemy AI; everyone else replays its ordered
            // actions, so positions/facing/moves match on every screen.
            // Callbacks (not booleans) so a mid-floor host migration flips
            // the roles live.
            engine.puppetEnemyPhase = () => !this.floorSync.isHosting();
            engine.replayFarBehind = () => this.floorSync.isFarBehind();
            // …and the sky is the host's too (floor-weather.ts): a guest's
            // weather move says what it did, and the host's word changes it.
            engine.weatherFromHost = () => !this.floorSync.isHosting();
            engine.localPeerId = () => this.session.selfId;
            engine.mpSpectatorDown = () => this.goDownNotOut();
            // An escape on our feet carries the floor's fallen out (doc 10 §5)
            engine.onRunEscaped = () => this.carryFallenOut();
            // Waiting on the stairs = done with the floor: idle safely aside
            engine.mpFloorDone = () =>
                this.waitingAtStairs || this.floorSync.isSpectator() ||
                this.floorSync.isEliminated(this.session.selfId);
            engine.onEnemyActed = (enemy, action, hits) => {
                if (!this.floorSync.isHosting()) return;
                if (action.type === 'move' && action.targetPosition) {
                    this.floorSync.hostAnnounceEnemyAction(
                        enemy.id,
                        'move',
                        action.direction ?? enemy.direction,
                        { ...action.targetPosition },
                    );
                } else if (action.type === 'attack') {
                    // Announced AFTER host-side resolution: the event carries
                    // the authoritative outcome (targets/damage/effects) and
                    // the attacker's tile, so puppets replay — never re-roll
                    this.floorSync.hostAnnounceEnemyAction(
                        enemy.id,
                        'attack',
                        action.direction ?? enemy.direction,
                        undefined,
                        action.moveName,
                        { ...enemy.position },
                        hits ?? [],
                    );
                    this.syncHostEscortHitResults(hits ?? []);
                }
            };
            engine.onEscortMoved = (escort, to, direction) => {
                if (this.floorSync.isHosting()) {
                    this.floorSync.hostAnnounceEscortMove(escort.id, to, direction);
                }
            };
            engine.onRoundCompleted = () => this.broadcastEnemyHpDiffs();
            // An ally walked past the calm shopkeeper: the host orders his half
            engine.onShopkeeperSwapped = (from, to) =>
                this.floorSync.reportShopkeeperSwap(from, to);
            this.floorSync.onEnemyActed = act => this.applyReplicatedEnemyAction(act);
            this.floorSync.onEnemyHpSet = (enemyId, hp, byPeerId) =>
                this.applyReplicatedEnemyHp(enemyId, hp, byPeerId);
            this.floorSync.onEscortMoved = (escortId, to, direction) =>
                this.turnEngine?.applyReplicatedEscortMove(escortId, to, direction as Direction8);
            this.floorSync.onEscortHpSet = (escortId, hp) => {
                this.lastEnemyHpSync.set(escortId, hp);
                this.turnEngine?.setReplicatedEscortHp(escortId, hp);
            };
            this.floorSync.onEscortDefeated = escortId => {
                this.turnEngine?.defeatReplicatedEscort(escortId);
                this.sayEscortFallen(escortId, (...line) => this.dungeonTurnStore.addMessage(...line));
            };
            // The host's seed stood it back up: stand our copy up from the
            // shared state the event just wrote.
            this.floorSync.onEscortRevived = escortId => {
                DungeonScene.jobs(this).escortRose(escortId.slice('escort-'.length));
                this.dungeonTurnStore.addMessage('dungeon.log.mission.escort-revived');
                void this.reconcileReplicatedEscorts();
            };
            // Player-inflicted enemy statuses/stat drops (doc 10 §2.1):
            // report ours, replay everyone else's — stat stages feed damage
            // calc, so every copy of an enemy must carry the same debuffs
            engine.onEnemyEffectApplied = (enemyId, status, boosts) =>
                this.floorSync.reportEnemyEffect(enemyId, status, boosts);
            this.floorSync.onEnemyEffect = e => {
                this.turnEngine?.applyReplicatedEnemyEffect(
                    e.enemyId,
                    e.status ?? [],
                    e.boosts ?? {},
                );
                if (e.ended) this.turnEngine?.endReplicatedEnemyStatuses(e.enemyId, e.ended);
            };
            // …and the host's own expiries: only its engine ticks an enemy's
            // statuses, so a sleep or a hold it wore off has to be sent.
            engine.onEnemyStatusesEnded = (enemyId, statuses) =>
                this.floorSync.hostEndEnemyStatuses(enemyId, statuses);
            this.floorSync.onEnemyDamageIntent = (enemyId, damage, fromPeerId) =>
                this.applyTeammateEnemyDamage(enemyId, damage, fromPeerId);
            // Host-authoritative combat (doc 55 §4.3): a teammate's strike is
            // resolved HERE, on our engine, and comes back to every screen —
            // ours included — as one ordered `strikeResolved`.
            this.floorSync.onStrikeIntent = (fromPeerId, seq, intent) =>
                this.resolveTeammateStrike(fromPeerId, seq, intent);
            this.floorSync.onStrikeResolved = (strike, hosting) =>
                this.renderResolvedStrike(strike, hosting);
            this.floorSync.onEscortDamageIntent = (escortId, damage) => {
                if (!this.floorSync.isHosting()) return;
                const escort = this.entityGrid?.getAllAllies().find(ally => ally.id === escortId);
                if (!escort || !escortId.startsWith('escort-') || escort.stats.hp <= 0) return;
                escort.stats.hp = Math.max(0, escort.stats.hp - damage);
                this.lastEnemyHpSync.set(escortId, escort.stats.hp);
                this.floorSync.hostSetEscortHp(escortId, escort.stats.hp);
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: escortId,
                    damage,
                    remainingHp: escort.stats.hp,
                    visualDelayMs: 0,
                    replicated: true,
                });
                if (escort.stats.hp === 0) {
                    EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                        entityId: escortId,
                        defeatedBy: 'party',
                    });
                    this.turnEngine?.defeatReplicatedEscort(escortId);
                }
            };
            this.floorSync.onPeerHit = (peerId, hit, delayMs) =>
                this.afterMs(delayMs, () => this.renderGhostHit(peerId, hit));
            this.floorSync.onPeerCue = cue => this.renderPeerCue(cue);
            this.floorSync.onPeerThrew = t => this.renderPeerThrow(t);
            this.floorSync.onPeerActed = act => this.renderPeerAttack(act);
            // Round lockstep (doc 10 §3): every client runs exactly ONE
            // world tick per completed round — the host's tick simulates
            // enemy AI and broadcasts it; puppets replay those events.
            engine.mpRoundMode = () => this.session.isActive();
            engine.mpSelfEngaged = () => this.floorSync.isSelfEngaged();
            const roundEngine = engine;
            const roundPlayer = adapter;
            this.floorSync.onReplayPending = () => { roundPlayer.tickIdleWait(); };
            this.floorSync.onRoundAdvanced = (round, engaged) =>
                roundEngine.requestExternalTick(round, engaged).catch(error => {
                    // Defeat/victory can end the run inside the world phase.
                    // Teardown cancels remaining ticks; it is not a desync.
                    if (this.dungeonTurnStore.dungeonActive()) throw error;
                });
            // An adopted floor replaces the round counter; without this the
            // host's next round reads as a gap, the engine halts, and our
            // turn can never be taken again (owner report 2026-09-30). The
            // floor may already be past round 0 by the time we get here (a
            // cold join's snapshot, a partner's free steps while we loaded):
            // those rounds had no tick here either, so start from where the
            // floor is, not from 0.
            this.floorSync.onRoundRebased = round => roundEngine.rebaseExternalRound(round);
            roundEngine.rebaseExternalRound(this.floorSync.round());
            // Co-op turn timeout (owner report 2026-09-30): the host skipped
            // somebody's turn. The log is the lasting record, next to the
            // clock that counted it down.
            this.floorSync.onTurnTimedOut = peerId => {
                if (peerId === this.session.selfId) {
                    this.dungeonTurnStore.addMessage('dungeon.log.party.turn-timed-out-self');
                    this.onOwnTurnTimedOut();
                    return;
                }
                const name = this.session.peers().find(p => p.peerId === peerId)?.name;
                this.dungeonTurnStore.addMessage('dungeon.log.party.turn-timed-out', {
                    name: name ?? A_TEAMMATE,
                });
            };
            this.floorSync.onRecoveryChanged = recovering => {
                this.dungeonTurnStore.addMessage(
                    recovering
                        ? 'dungeon.log.mp.recovering'
                        : 'dungeon.log.mp.recovered',
                );
            };
            // Delivery gave up on one of our actions (doc 39 §2.12, Q2). The
            // sidebar's chip says "Reconnecting…" while it lasts; this line
            // is what is still there to read once it has gone.
            this.floorSync.onIntentGiveUp = () => {
                this.dungeonTurnStore.addMessage('dungeon.log.mp.reconnecting');
            };
            // A desync is never a silent freeze (owner playtest 2026-10-06).
            // The engine is NOT halted any more — a halted engine locks input
            // for good, and only a reload brought it back. FloorSync has
            // already closed the turn gate; the open prompt closes here, the
            // floor resyncs once, and the player is asked to rejoin if that
            // cannot fix it.
            this.floorSync.onDesync = (_reason, line) => {
                roundPlayer.tickIdleWait();
                // The player's words, resolved at render (the technical
                // reason is on the console and in the co-op report).
                this.dungeonTurnStore.addMessage('dungeon.log.mp.desync', { reason: line });
                void this.recoverFromDesync(roundEngine);
            };
            this.floorSync.engineDiagnostics = () => roundEngine.roundDiagnostics();
            this.lastEnemyHpSync.clear();
            this.enemyDriftStrikes.clear();
            this.enemyBodyRetryAt.clear();
            this.creditedDefeats.clear();
            this.ownKillsSettled.clear();
            this.faintingEnemies.clear();
            this.strikeFaints.clear();
            this.dropOwnStrikes();
            this.dropOwnThrows();
            this.peerMirrors.clear(); // fresh grid per floor build
            this.wireStairsVote();
            // An escaping teammate carries our body out with them (doc 10 §5)
            this.session.onPartyEscape = (payload, fromPeerId) =>
                this.followPartyEscape(payload, fromPeerId);
            this.strandedWatch.reset();
            this.lastReportedPos = { x: -1, y: -1 };
            this.selfDriftStrikes = 0;
            this.lastMoveCommitAt = Date.now(); // floor build = quiet-window reset
            this.waitingAtStairs = false; // fresh floor = live combatant again
            // A seed still in flight when the floor changed is never going to
            // be answered: the outbox went with the old floor. It comes back
            // (doc 10 §5), with a line saying why.
            this.refundUnansweredRevives();
            this.revivesSent.clear();
            this.fallenHinted.clear();
        };
        const builtEngine = this.turnEngine;
        this.openPartyFloor = undefined;
        if (this.session.isActive()) openPartyFloor(builtEngine, false);
        else this.openPartyFloor = () => openPartyFloor(builtEngine, true);

        // A parked hostile floor rebuilds its keeper and pursuit too. Wait
        // until multiplayer reinforcement callbacks are wired before spawning.
        if (freshEntry && this.dungeonTurnStore.shopHostile()) {
            await this.turnShopHostile();
        }

        // Reveal only after all local floor assets/entities are staged, before
        // either gameplay or a boss cinematic can run behind the curtain.
        if (!await this.revealFloor()) return; // scene shutdown cancelled the entry
        if (superseded()) return;
        // A party that came by the stairs; one that resumes or joins the
        // floor has been told already.
        if (!freshEntry && !continuesFloor && this.onMiniBossFloor()) this.pitMiniBoss?.greet();

        // Boss floors open with the scripted interaction (doc 03 §1) —
        // exactly once per visit: mid-fight rebuilds skip straight to combat
        const bossArrival = bossFloor && !this.bossIntroDone;
        if (bossFloor && !this.bossIntroDone) {
            if (cinematicBoss) {
                // Not awaited: the director's read must not hold the curtain.
                // The answer is only needed when the guardian falls. A
                // Hiding floor's walk asked once already (a same-floor rebuild).
                if (!this.bossFloor.hidingWalkOpen()) this.bossFloor.askStoryBeat();
                const engine = this.turnEngine;
                if (joinsArena && await this.bossFloor.joinFight(enemyPool, spawnOptions)) {
                    // The party's fight is on: straight into it, no intro.
                    if (this.turnEngine !== engine || !this.scene.isActive()) return;
                    this.bossIntroDone = true;
                } else if (await this.bossFloor.hidingFloorDue()) {
                    // A Hiding floor (doc 71 §15 item 7): no boss on the board
                    // yet. The turn loop starts below and the party walks the
                    // peeks; the intro plays on the live floor at the last one.
                    if (this.turnEngine !== engine || !this.scene.isActive()) return;
                    this.bossFloor.beginHiding(engine, () => this.runHiddenBossIntro(enemyPool, spawnOptions, engine));
                } else {
                    await this.bossFloor.runBossIntroCinematic(enemyPool, spawnOptions);
                    // The scene shut down under the intro (its run cancelled,
                    // `cutscene-run.ts`), and its shutdown already reset the
                    // floor: nothing of this visit goes on, and the next visit's
                    // boss floor plays its own intro.
                    if (this.turnEngine !== engine || !this.scene.isActive()) return;
                    this.bossIntroDone = true;
                }
            } else {
                this.musicService.play(BOSS_BATTLE_BGM, { crossfadeMs: 400 });
                await this.bossFloor.showBossIntro();
                this.bossIntroDone = true;
            }
        }

        // The intro is the longest wait of all, and only the cinematic's
        // branch checked what it came back to (the plain intro did not)
        if (superseded()) return;
        if (this.bossFloor.bossPassedWithoutFight) return;
        // The boss floor's sky (doc 02 §2): no roll from the dungeon's pool,
        // but the weather abilities work here as on any floor, once the boss
        // and the team stand on it: the cinematic's swarm spawns at the end
        // of the intro. Only on the arrival, never a mid-fight rebuild.
        if (bossArrival && !this.run.isTutorial?.()) this.floorWeather.arrive(null);

        // The bag's exclusive items go on the fresh spawn first, so a saved HP
        // is read against the max HP it was saved under (doc 88 §3).
        this.turnEngine.syncExclusiveGrants();
        // Resumed runs re-apply saved party HP/PP over the fresh spawn (doc 09 §1)
        this.applySavedVitals();

        this.wakeDownedOnNewFloor();

        // Fire-and-forget: the turn loop runs until dungeon ends. A throw
        // inside it used to be an unhandled rejection: the engine halted,
        // input stayed locked and nothing said why (owner playtest
        // 2026-10-06, where the ad-blocked Sentry loader saw nothing either).
        this.registerTutorialSkip();
        // A tutorial tip or the memory room takes input as the player phase
        // begins, before the prompt opens (`TurnEngine.onPlayerPhase`).
        this.turnEngine.onPlayerPhase = () => {
            this.pollTutorialMoments();
            this.pollRequestLeaveOffer();
        };
        // A shiny whose question was still open when the run was parked asks
        // again, once the floor is up, and so does one of ours that the
        // party's floor told us of while ours was going up. Alone, before the
        // first turn; in a party the round goes on around the question, as it
        // does for a kill.
        const engine = this.turnEngine;
        if (this.run.hasUnaskedRecruits?.()) {
            engine.onFloorReady = async () => {
                const answered = this.askOpenRecruits();
                if (this.mayFieldLocalAllies()) await answered;
            };
        }
        engine.onRoundHeld = () => this.reportHeldRound(engine);
        // What a floor does as it begins (Pickup, Honey Gather) runs inside
        // this call, before it returns: its events need their listeners now.
        this.wireEventHandlers();
        engine.run().catch(error => {
            this.crashReports.reportRejection('dungeon/turn-loop')(error);
            if (this.turnEngine === engine && this.session.isActive()) {
                this.dungeonTurnStore.addMessage('dungeon.log.mp.desync', { reason: String(error) });
                this.offerDesyncRejoin();
            }
        });
        // A guest who reached the fight after the host's stream had already
        // seen every guardian fall stands on an empty board: nothing would
        // ever remove an enemy to run the check, so it runs now (and holds
        // until the host's outro, `mayEndFight`).
        if (bossFloor && this.session.isActive() && !this.floorSync.isHosting()) engine.recheckAnnihilation();
    }

    /**
     * A Hiding floor's last peek is reached (doc 71 §15 item 7): the boss
     * intro, on the live floor this time. The turn loop has been running
     * since the floor opened, so the prompt is held while it plays, as any
     * scene on a live floor holds it. A guest's empty board is checked as
     * the arrival's is, once its fight is on.
     */
    private async runHiddenBossIntro(
        enemyPool: Parameters<BossFloor['runBossIntroCinematic']>[0],
        spawnOptions: Parameters<BossFloor['runBossIntroCinematic']>[1],
        engine: TurnEngine,
    ): Promise<void> {
        if (this.turnEngine !== engine || !this.scene.isActive()) return;
        const release = this.playerAdapter?.holdPrompt();
        try {
            await this.bossFloor.runBossIntroCinematic(enemyPool, spawnOptions);
        } finally {
            release?.();
        }
        if (this.turnEngine !== engine || !this.scene.isActive()) return;
        this.bossIntroDone = true;
        if (this.bossFloor.bossPassedWithoutFight) return;
        if (this.session.isActive() && !this.floorSync.isHosting()) engine.recheckAnnihilation();
    }

    /**
     * The floor desynced (owner playtest 2026-10-06). The first time on a
     * floor, resync from the host — the cold join's heal, the thing a reload
     * did when the player had to find that out for themselves. If it
     * cannot (no answer in time, or a second desync on the same floor),
     * offer the rejoin.
     *
     * A HALTED engine is left alone: it is either a floor being torn down
     * (the run loop ended for the stairs and a round landed before the next
     * floor was built), or a turn loop that threw, which `run().catch`
     * already offered the rejoin for. Neither is fixed by a snapshot.
     */
    private async recoverFromDesync(engine: TurnEngine): Promise<void> {
        if (engine.isHalted() || this.turnEngine !== engine) return;
        if (this.desyncResyncedEngine === engine) {
            this.offerDesyncRejoin();
            return;
        }
        this.desyncResyncedEngine = engine;
        const healed = await this.floorSync.resync();
        if (this.turnEngine !== engine) return;
        if (healed) {
            this.dungeonTurnStore.addMessage('dungeon.log.mp.resynced');
            return;
        }
        this.offerDesyncRejoin();
    }

    /**
     * The tab menu's Unstuck (co-op ticket 2026-10-06): `runUnstuck`'s
     * three steps against this floor — the buffer and the input locks, the
     * turn gate, the resync — then one line in the combat log, one entry in
     * the multiplayer event log with the state it found, and the same entry
     * as the co-op report's "last Unstuck". Solo play gets the first step.
     */
    private async runUnstuck(): Promise<UnstuckReport> {
        const adapter = this.playerAdapter;
        const actions = this.dungeonActionService;
        const leader: UnstuckLeader = {
            dropBufferedAction: () => actions.clearBuffered(),
            releaseInputLocks: () => adapter?.releaseInputLocks() ?? { walker: false, turnLock: false },
            get promptOpen() {
                return adapter?.promptOpen ?? false;
            },
            buffered: () => actions.buffered(),
        };
        const coop = this.session.isActive() && this.floorSync.isSyncing();
        const floor: UnstuckFloor | null = coop
            ? {
                  selfId: this.session.selfId,
                  roundDiagnostics: () => this.floorSync.roundDiagnostics(),
                  reopenTurnGate: () => this.floorSync.reopenTurnGate(),
                  resync: async () => {
                      this.unstuckResyncing = true;
                      try {
                          return await this.floorSync.resync();
                      } finally {
                          this.unstuckResyncing = false;
                      }
                  },
                  names: peerIds =>
                      peerIds
                          .map(peerId =>
                              this.session.peers().find(peer => peer.peerId === peerId)?.name ??
                              String(this.trans.instant('dungeon.log.party.a-teammate')),
                          )
                          .join(', '),
              }
            : null;
        const report = await runUnstuck({
            leader,
            engine: this.turnEngine ?? null,
            floor,
            // A released gate wakes the loop in a microtask; a resumed prompt
            // can sit behind one animation frame (`yieldFrame`).
            settle: () => new Promise(resolve => setTimeout(resolve, BALANCE.unstuckSettleMs)),
        });
        this.dungeonTurnStore.addMessage(report.line);
        this.eventLog.system('party', 'unstuck', { detail: report.detail });
        if (coop) this.floorSync.noteUnstuck(report.detail);
        return report;
    }

    /**
     * Tell the player the floor went out of sync and offer the one thing
     * that always fixed it: Rejoin reloads the page, which rejoins the
     * remembered party and resumes the run on the floor the party is on
     * (`PartyRejoinService`, the hub's follow). "Not now" leaves the floor
     * paused and says how to come back to it.
     */
    private offerDesyncRejoin(): void {
        if (this.desyncRejoinOpen) return;
        this.desyncRejoinOpen = true;
        void this.dialogService
            .confirm(
                {
                    title: this.trans.instant('story.party.desync.title'),
                    body: this.trans.instant('story.party.desync.body'),
                    confirmLabel: this.trans.instant('story.party.desync.rejoin'),
                    cancelLabel: this.trans.instant('story.party.desync.not-now'),
                },
                STORY_DIALOG_BACKDROP,
            )
            .then(rejoin => {
                this.desyncRejoinOpen = false;
                if (rejoin) {
                    this.reloadPage();
                    return;
                }
                this.dungeonTurnStore.addMessage('dungeon.log.mp.rejoin-hint');
            });
    }

    /** Re-apply quicksaved party vitals to the freshly spawned entities. */
    private applySavedVitals(): void {
        const saved = this.pendingVitalsRestore;
        if (!saved || !this.turnEngine) return;
        this.pendingVitalsRestore = null;
        for (const vitals of saved.party) {
            const entity =
                this.leaderEntry && vitals.rosterId === this.leaderEntry.id
                    ? this.playerAdapter
                    : this.entityGrid?.getAllAllies().find(a => a.id === bodyIdOf(this.allyRoster, vitals.rosterId));
            if (!entity) continue;
            const pp = applyResumedVitals(entity.stats, vitals, saved.rescued);
            if (pp) this.turnEngine.setPpRestore(entity.id, pp);
            if (!saved.rescued) this.turnEngine.restoreBerryGuards(entity, vitals.guards);
        }
        // The story guest came back through the ally carry, which holds no status.
        const guest = saved.storyGuest;
        const guestBody = guest && this.entityGrid?.getAllAllies().find(a => a.id === guest.id);
        if (guestBody && !saved.rescued) this.turnEngine.restoreBerryGuards(guestBody, guest.guards);
    }

    /** Party vitals for the floor-granular quicksave (doc 09 §1 runState). */
    private snapshotPartyVitals(): PmdRunPartyMember[] {
        const party: PmdRunPartyMember[] = [];
        if (this.leaderEntry && this.playerAdapter) {
            party.push({
                rosterId: this.leaderEntry.id,
                hp: this.playerAdapter.stats.hp,
                maxHp: this.playerAdapter.stats.maxHp,
                // Empty pp = fully rested (floor-start snapshots pre-date PP tracking)
                pp: this.turnEngine?.getPpSnapshot(this.playerAdapter.id) ?? [],
                ...parkedBerryGuards(this.playerAdapter.statuses),
            });
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            if (!this.allyRoster.has(ally.id)) continue;
            party.push({
                rosterId: memberIdOf(this.allyRoster, ally.id),
                hp: ally.stats.hp,
                maxHp: ally.stats.maxHp,
                pp: this.turnEngine?.getPpSnapshot(ally.id) ?? [],
                ...parkedBerryGuards(ally.statuses),
            });
        }
        for (const held of this.heldBack?.values() ?? []) {
            const vitals = heldBackVitals(held);
            if (vitals) party.push(vitals);
        }
        return party;
    }

    /**
     * The story guest standing with the team, for a park (bug #7010): the
     * guest of `dungeonId` on its feet, or null (`parkedStoryGuest`). Static,
     * as `teamItemHolders` is, so the scene doubles the save specs drive the
     * park writers with need none of it.
     */
    private static storyGuestAtPark(scene: DungeonScene, dungeonId: string): PmdRunStoryGuest | null {
        // A guest held back from this floor (`holdBack`) is still with the team.
        const waiting = [...(scene.heldBack ?? [])].flatMap(([id, held]) =>
            held.carry ? [{ id, stats: held.carry.stats, moves: held.carry.moves }] : []);
        const waitingCarryOf = (id: string) => scene.heldBack?.get(id)?.carry;
        return parkedStoryGuest(
            dungeonId,
            [...(scene.entityGrid?.getAllAllies() ?? []), ...waiting],
            id => waitingCarryOf(id)?.pp ?? scene.turnEngine?.getPpSnapshot(id),
            id => waitingCarryOf(id)?.moveLinks ?? scene.turnEngine?.getMoveLinks(id),
        );
    }

    /**
     * The story guest a resumed run stands with (bug #7010): the row's record,
     * or for a row parked before it, the guest its flag and beat say came
     * along (`resumedStoryGuestRecord`). Only where a guest can walk at all:
     * no story run, bout, Pit, raid or seeded run fields one.
     */
    private async resumedStoryGuest(resume: RunResume): Promise<PmdRunStoryGuest | null> {
        if (this.run.isStoryRun?.() || this.run.isDojo() || this.run.isPit() || this.run.isRaid() || this.run.isSeeded?.()) {
            return null;
        }
        return resumedStoryGuestRecord(resume, this.run.dungeon()?.id, {
            flagSet: flag => this.saveService.getStoryFlag(flag),
            beatDue: async beat => (await this.storyDirector.dueBeat(beat)) !== null,
            joinLevel: (guest, floor) => Math.max(1, this.run.enemyLevelFor(floor) - guest.levelsUnder),
            movesAt: (species, level) => getDefaultMoveset(species, level),
        });
    }

    /**
     * Floor weather (doc 02 §2): seeded roll from the dungeon's weather pool,
     * which the floor's weather abilities override (`floor-weather.ts`).
     * Uses gameplayRng so seeded runs replay the same skies on every peer.
     *
     * Solo, a weather ability on the floor settles the sky before any draw,
     * as it always has. In a party EVERY screen draws the roll, whatever the
     * abilities: they belong to every team on the floor, which only the floor
     * host hears, so a screen that skipped the draw on its own team's ability
     * would put the shared stream out of step. The host then settles the sky
     * from the roll and every team's abilities, and sends it.
     */
    private rollFloorWeather(): void {
        const dungeon = this.run.dungeon();
        if (!dungeon) return;
        if (!this.session.isActive() && resolveWeatherVerdicts(this.floorWeatherBoardVerdicts()) !== undefined) {
            this.floorWeather.arrive(null);
            return;
        }
        const pool = weatherPoolFor(dungeon);
        let roll: WeatherType | null = null;
        if (pool.length > 0 && gameplayRng() < BALANCE.floorWeatherChance) {
            roll = pool[Math.floor(gameplayRng() * pool.length)];
        }
        this.floorWeather.arrive(roll);
    }

    /**
     * This board's own team and the enemies, as the floor's weather reads
     * them. Neutralizing Gas is settled first: the arrival's sky is read
     * before the turn engine's `run` settles it, and a suppressed body's
     * Drizzle brings no rain.
     */
    private floorWeatherBoardVerdicts() {
        this.turnEngine?.settleNeutralizingGas();
        return weatherSetterVerdicts([...this.ownTeamBodies(), ...(this.turnEngine?.getAllEnemies() ?? [])]);
    }

    /**
     * The leader and this screen's own allies (a party's escorts and story
     * guests too), never a teammate's mirror: what this screen's presence
     * tells the party about its team (`wab`).
     */
    private ownTeamBodies(): (DungeonEntity | undefined)[] {
        return [
            this.playerAdapter,
            ...(this.turnEngine?.getAllAllies() ?? []).filter(ally => !ally.isRemotePeer),
        ];
    }


    /**
     * Throw visual (doc 06 §3.6): the item sprite arcs (or darts, for
     * piercing spikes) from the thrower to the landing tile.
     */
    /**
     * Floating damage number (doc 07 UX): "-X" pops above the hit entity's
     * head, drifts upward and fades out over ~1s — the chat log keeps the
     * exact record, this is the at-a-glance read.
     */
    /** Damage numbers stacked per entity: multi-hits step up, never overlap. */
    private readonly activeDamageLabels = new Map<string, number>();

    private showDamageNumber(entityId: string, damage: number, visualDelayMs = 0): void {
        if (damage <= 0 || !this.turnEngine) return;
        if (visualDelayMs > 0) {
            // Projectile travel time (impactDelayMs): the number appears on
            // impact, not when the calc resolved at the attacker's hitFrame
            this.time.delayedCall(visualDelayMs, () =>
                this.showDamageNumber(entityId, damage, 0),
            );
            return;
        }
        // A teammate's KO takes the body off the board before its strike
        // lands here; the number that lands with it still has somewhere to go
        const entity = this.turnEngine.getEntitiesById(entityId) ?? this.faintingEnemies.get(entityId);
        const ghost = entityId.startsWith('peer-') ? this.partyPresence.ghosts.get(entityId.slice(5)) : undefined;
        if (!entity && !ghost) return;
        const tile = DungeonConfig.TILE.TILE_SIZE;
        // Stack concurrent numbers upward — overlapping copies at random
        // offsets read as blurry duplicates
        const stacked = this.activeDamageLabels.get(entityId) ?? 0;
        this.activeDamageLabels.set(entityId, stacked + 1);
        const x = ghost?.sprite.x ?? tileToWorld(entity!.position.x);
        // Red when our side is hurt, white for enemies taking hits
        const friendly = !!ghost || entity!.isPlayer || entity!.isAlly;
        // Held to the number's own readable floor (`DAMAGE_NUMBER.minCssPx`,
        // above the one every other canvas label keeps) and re-rastered as
        // the camera zooms. The look, the pop and the float are shared with
        // the Colosseum (`damage-number.ts`).
        const label = createDamageNumber(this, this.cameras.main.zoom, x, damage, friendly).setDepth(10_001);
        const baseY = (ghost ? ghost.sprite.y - tile / 2 : entity!.position.y * tile) - 2;
        floatDamageNumber(
            this,
            label,
            baseY,
            stacked,
            () => {
                label.destroy();
                const left = (this.activeDamageLabels.get(entityId) ?? 1) - 1;
                if (left <= 0) this.activeDamageLabels.delete(entityId);
                else this.activeDamageLabels.set(entityId, left);
            },
            {
                reducedMotion: prefersReducedMotion(),
                stand: { pivot: { x, y: baseY + 2 + tile / 2 }, rotation: () => -viewTurnOf(this).radians || 0 },
            },
        );
    }

    private playThrowTween(
        data: ItemThrowVisual,
        opts: { whirl?: boolean } = {},
    ): Promise<void> {
        const player = this.player;
        const thrower = opts.whirl !== false && player && this.playerAdapter
            ? { direction: this.playerAdapter.direction, face: (dir: Direction8) => player.face(dir) }
            : undefined;
        return animateItemThrow(this, data, thrower, {
            reducedMotion: prefersReducedMotion(),
            // The item leaves the hand: its sound, on every screen that
            // draws the flight (our own throw, a teammate's, the host's).
            onLaunch: () => {
                const sound = throwSfxFor(itemThrowArcs(data));
                void this.battleSfx.play(sound.key, { volume: sound.volume });
            },
        });
    }

    /** Floor 5's stairs lead to the fixed boss arena (doc 03 §1). */
    private async performFloorAdvance(): Promise<void> {
        // The arena has no stairs: only its fight, or its Pit trial, ends it.
        if (this.inBossArena()) return;
        // The Egg's steps are written as the floor changes (doc 91 §2.2).
        void this.eggWalk?.flush().catch(this.crashReports.reportRejection('dungeon/egg-walk'));
        // Regenerator: the team leaving by the stairs (or a pitfall) heals
        // before its carry is captured, so the HP goes down with it. The
        // last floor of a seeded run (`run.floors`: the daily's 50th, the
        // weekly's 99th) leaves for nowhere: the run ends there.
        const endsRun = this.run.isActive() && this.run.endsSeededRun?.(this.dungeonTurnStore.floorNumber()) === true;
        if (!endsRun) this.turnEngine?.regenerateOnLeaving('team');
        this.leaveGuardedClients();
        if (this.run.isTutorial?.()) {
            await this.advanceFloor();
            return;
        }
        void this.battleSfx.play('DUN_Stairs_Down');
        // The hidden staircase does not advance the expedition — it steps
        // sideways into the secret room and comes back out onto the floor
        // the run was always going to reach next (doc 30 §1.3). So the boss
        // hand-off is deferred until the detour is over.
        if (this.detourPending) {
            await this.advanceFloor();
            return;
        }
        // The last floor's stairs end a seeded run (doc 87 §4.1): no arena,
        // no floor below, the run cleared.
        if (endsRun) {
            this.dungeonTurnStore.addMessage('dungeon.log.seeded.reached-end');
            this.dungeonTurnStore.setEndReason('clear');
            this.turnEngine?.stop();
            return;
        }
        // From any floor at or past the last regular one: a party that got past
        // the arena (player report 2026-12-24) is led back to it.
        if (this.run.isActive() && this.run.stairsLeadToBoss(this.dungeonTurnStore.floorNumber())) {
            // Read before the arena replaces the floor's state. A Pit resumes
            // on the arena's own number, so it has no floor behind.
            if (this.run.isPit()) DungeonScene.floorBehind.delete(this);
            else {
                const behind = DungeonScene.floorLedger(this);
                DungeonScene.floorBehind.set(this, behind);
                // …and for whoever joins the party in the arena
                this.run.setFloorTaken?.(behind.floorNumber, sharedFloorTaken(behind));
            }
            await this.bossFloor.enterBossFloor();
        } else {
            await this.advanceFloor();
        }
    }

    // ─── Questions about leaving the floor (#5511, doc 10 §3, doc 30 §1.3) ───

    /**
     * The engine's questions about leaving the floor: the stairs prompt,
     * the hidden and sealed staircases' offers and "leave anyway?" with a
     * job still open. Every one goes through `askAboutLeaving`, so the
     * floor can take it away.
     */
    private wireLeavingQuestions(engine: TurnEngine): void {
        // The floor's own staircase (#5511): "Proceed to the next floor?",
        // asked after anything on the stairs was picked up, solo and in a
        // party alike (ticket stairs-prompt-party). In a party, Cancel sends
        // nothing and Proceed proposes (or joins) the stairs vote on
        // FLOOR_ADVANCED; with a vote open the note gives its countdown.
        const plain = () => confirmStairs({
            voteSecondsLeft: () => this.stairsVoteSecondsLeft(),
            confirm: data => this.askAboutLeaving(data),
            t: (key, params) => this.promptText(key, params),
        });
        engine.onConfirmStairs = async () => (this.mayFindShortcut() ? this.askWithShortcut(plain) : plain());

        // Hidden staircase (doc 30 §1.3): stepping on it OFFERS the detour,
        // it never takes it. Declining costs nothing and leaves the (now
        // visible) staircase where it stands.
        engine.onHiddenStairs = async () =>
            this.askAboutLeaving({
                title: this.promptText('story.dungeon.hiddenStairs.title'),
                body: this.promptText('story.dungeon.hiddenStairs.body'),
                confirmLabel: this.promptText('story.dungeon.hiddenStairs.confirm'),
                cancelLabel: this.promptText('story.dungeon.leaveMission.stay'),
            });

        // Sealed staircase (doc 30 §1.3.3): the tile handler has already
        // proved a Key is in the bag, so this is the spend prompt and
        // nothing more. The engine takes the Key on a yes, never here —
        // one owner for the one irreversible step.
        engine.onSealedStairs = async () => {
            const sealedKey = {
                item: itemNameText(SEALED_KEY_ITEM_ID, (key, params) => this.promptText(key, params)),
            };
            return this.askAboutLeaving({
                title: this.promptText('story.dungeon.sealedStairs.title'),
                body: this.promptText('story.dungeon.sealedStairs.body', sealedKey),
                confirmLabel: this.promptText('story.dungeon.sealedStairs.confirm', sealedKey),
                cancelLabel: this.promptText('story.dungeon.sealedStairs.cancel', sealedKey),
                defaultTo: 'cancel',
            });
        };

        // A job on this floor still open (owner 2026-10-05): every way off
        // the floor — the exit, and the two detours after their own offer —
        // asks "leave anyway?" first. Whoever steps on the stairs is asked,
        // host or not, BEFORE a party's stairs vote is proposed: the vote
        // starts on FLOOR_ADVANCED, which a "stay" never emits.
        engine.floorMissionPending = () =>
            this.unfinishedFloorMissions().length > 0;
        engine.onLeaveUnfinishedMission = async () =>
            this.askAboutLeaving(
                leaveMissionPrompt(this.unfinishedFloorMissions(), (key, params) => {
                    const value = this.trans.instant(key, params);
                    return typeof value === 'string' ? value : key;
                }),
            );
    }

    /**
     * Ask one question about leaving the floor, held so the floor can take
     * it away (`withdrawLeavingQuestion`). Resolves the player's answer, or
     * null when the question was withdrawn or the floor it was asked on has
     * been torn down since: a late Proceed must never emit FLOOR_ADVANCED on
     * the NEXT floor, which would propose a stairs vote there at once and
     * take the party past a floor.
     */
    private async askAboutLeaving(data: ConfirmData): Promise<LeaveAnswer> {
        return this.holdLeavingQuestion(() => this.dialogService.ask(data, STORY_DIALOG_BACKDROP));
    }

    /** `askAboutLeaving`, for whichever dialog `open` puts up. `ref.close(false)` answers it "stay". */
    private async holdLeavingQuestion<A>(
        open: () => { readonly ref: { close(answer?: boolean): void }; readonly answer: Promise<A> },
    ): Promise<A | null> {
        this.withdrawLeavingQuestion();
        const asking = open();
        const question = { ref: asking.ref, floorBuild: this.leavingQuestionBuild, withdrawn: false };
        this.leavingQuestion = question;
        const answer = await asking.answer;
        if (this.leavingQuestion === question) this.leavingQuestion = null;
        if (question.withdrawn || question.floorBuild !== this.leavingQuestionBuild) return null;
        return answer;
    }

    /**
     * Take the open question about leaving away, unanswered: the stairs
     * vote resolved (the party is going whatever it says) or the floor is
     * being torn down. Its answer comes back null, which the engine neither
     * acts on nor logs. A shortcut taken and not yet walked goes with it.
     */
    private withdrawLeavingQuestion(): void {
        this.shortcutPending = undefined;
        const question = this.leavingQuestion;
        if (!question) return;
        this.leavingQuestion = null;
        question.withdrawn = true;
        question.ref.close();
    }

    /**
     * Can the stairs of this floor have a shortcut at all (doc 105)? Not in a
     * detour room, which shares the number of the floor it left. In a party
     * only while it can go together (§7): every member's build takes one, all
     * who are in the dungeon stand on this floor, nobody has opened the stairs
     * vote, and nobody said no here before. Without an await, so everybody
     * else is asked at once, as ever.
     */
    private mayFindShortcut(): boolean {
        if (!BALANCE.rescueShortcuts.enabled || !this.run.isActive() || this.exitPlace) return false;
        if (!this.session.isActive()) return true;
        const floor = this.dungeonTurnStore.floorNumber();
        return this.session.supportsShortcuts()
            && this.session.supportsPartyVotes()
            && !this.stairsVote
            && this.shortcutQuestion().mayAsk()
            && this.dungeonMembers().every(peer => peer.floor === floor);
    }

    /** The teammates in this dungeon, on whichever floor. One whose build names no dungeon counts. */
    private dungeonMembers(): PeerPresence[] {
        const here = this.partyDungeonId();
        return this.session.peersIn('dungeon').filter(peer => !peer.dungeonId || peer.dungeonId === here);
    }

    /**
     * The question on the floor's own stairs when they may have a shortcut
     * (doc 105 §5): with one, its three answers instead of `plain`. "Stay
     * here" keeps it: the next step onto the stairs works out the same one.
     */
    private async askWithShortcut(plain: () => Promise<LeaveAnswer>): Promise<LeaveAnswer> {
        const build = this.leavingQuestionBuild;
        const offer = await this.shortcutHere();
        if (build !== this.leavingQuestionBuild) return null;
        // Read again: somebody may have joined since, or opened the stairs vote
        if (!offer || !this.mayFindShortcut()) return plain();
        const answer = await this.holdLeavingQuestion(() => askShortcut(this.dialogService, offer));
        if (answer === null) return null;
        if (answer !== 'shortcut') return answer === 'stairs';
        if (!this.mayFindShortcut()) return plain();
        this.shortcutPending = { from: offer.stairsFloor, landing: offer.landing };
        return true;
    }

    /** The shortcut at this floor's stairs, or null. A save that cannot be read has none. */
    private async shortcutHere(): Promise<ShortcutOffer | null> {
        try {
            return await this.runHasShortcuts() ? this.workOutShortcut() : null;
        } catch (error) {
            this.crashReports.reportRejection('dungeon/shortcut-offer')(error);
            return null;
        }
    }

    /** May this member have shortcuts on this run at all (doc 105 §3)? */
    private async runHasShortcuts(): Promise<boolean> {
        const def = this.run.dungeon();
        if (!def) return false;
        await this.progress.whenLoaded();
        return runMayHaveShortcuts({
            kind: this.run.capRunKind(),
            storyDescent: this.run.descent() !== null,
            cleared: this.progress.isCleared(def.id),
            hostFirstClear: this.run.hostFirstClear(),
        }) && await this.settleShortcutWord() !== null;
    }

    private workOutShortcut(): ShortcutOffer | null {
        const def = this.run.dungeon();
        const word = this.run.shortcutWord();
        if (!def || !word) return null;
        return shortcutAtStairs({
            stairsFloor: this.dungeonTurnStore.floorNumber(),
            rankTier: word.rankTier,
            jobs: this.activeMissions.map(entry => ({ mission: entry.mission, done: DungeonScene.jobDone(this, entry) })),
            storyFloors: storySceneFloors(word.storyBeats, def.id),
            dungeonFloors: def.floors,
            skippedFloors: this.run.floorsSkipped(),
            lastLandingFloor: this.run.shortcutLanding(),
        });
    }

    /**
     * What the run's shortcuts are worked out from. A party's starter and its
     * followers have it from the run start; a player who set out alone is
     * their own word, settled as the run's jobs load, so whoever joins later
     * is told the same.
     */
    private async settleShortcutWord(): Promise<ShortcutWord | null> {
        const def = this.run.dungeon();
        const told = this.run.shortcutWord();
        if (told !== undefined || !def) return told ?? null;
        const runId = this.run.runInstanceId();
        const [profile, storyBeats] = await Promise.all([this.saveService.getProfile(), this.storyDirector.floorBeatsAt(def.id)]);
        if (this.run.runInstanceId() === runId && this.run.shortcutWord() === undefined) {
            this.run.setShortcutWord({ rankTier: rankForRp(profile.rankPoints).tier, storyBeats });
        }
        return this.run.shortcutWord() ?? null;
    }

    /** The party's question about a shortcut (doc 105 §7), and its way there. */
    private shortcutQuestion(): ShortcutParty {
        this.partyShortcut ??= new ShortcutParty({
            vote: this.partyVote,
            sync: this.floorSync,
            active: () => this.session.isActive(),
            selfId: () => this.session.selfId,
            runId: () => this.run.runInstanceId(),
            floor: () => this.dungeonTurnStore.floorNumber(),
            members: () => this.dungeonMembers().map(peer => peer.peerId),
            down: () => (this.playerAdapter?.stats.hp ?? 1) <= 0,
            stairsVoteOpen: () => this.stairsVote !== null,
            own: () => this.ownShortcut(),
            ask: (byPeerId, landing) => this.askPartyShortcut(byPeerId, landing),
            say: (key, params) => this.dungeonTurnStore.addMessage(key, params),
            takeStairs: () => this.takeStairsInstead(),
            // Not inside the floor event that said so: leaving tears its queue down.
            leave: landing => queueMicrotask(() => void this.leaveWithParty(landing)),
            disagrees: ({ floor, landing, own }) => this.crashReports.captureDegradation(
                'dungeon/shortcut-disagree',
                'A party member works out another shortcut than the one it was asked about',
                { floor: String(floor), landing: String(landing), own: String(own) },
            ),
        });
        return this.partyShortcut;
    }

    private async ownShortcut(): Promise<OwnShortcut> {
        try {
            const mayHave = !this.exitPlace && await this.runHasShortcuts();
            return { mayHave, landing: mayHave ? this.workOutShortcut()?.landing ?? null : null };
        } catch (error) {
            this.crashReports.reportRejection('dungeon/shortcut-offer')(error);
            return { mayHave: false, landing: null };
        }
    }

    /**
     * A teammate found a shortcut: do we come along (doc 105 §10)? Focus opens
     * on the no, which is also what silence says. Our own question about these
     * stairs, if one is open, gives way to it.
     */
    private askPartyShortcut(byPeerId: string, landing: number): { ref: { close(): void }; answer: Promise<boolean> } {
        this.withdrawLeavingQuestion();
        const name = this.session.peers().find(peer => peer.peerId === byPeerId)?.name
            ?? translateLine(A_TEAMMATE, (key, params) => this.promptText(key, params));
        const { ref, answer } = this.dialogService.ask({
            title: this.promptText('story.dungeon.shortcut.party.title'),
            body: this.promptText('story.dungeon.shortcut.party.body', {
                name, floor: landing, count: landing - this.dungeonTurnStore.floorNumber() - 1,
            }),
            note: this.promptText('story.dungeon.shortcut.party.note', { seconds: Math.round(BALANCE.partyVoteTimeoutMs / 1000) }),
            confirmLabel: this.promptText('story.dungeon.shortcut.party.yes'),
            cancelLabel: this.promptText('story.dungeon.shortcut.party.no'),
            defaultTo: 'cancel',
        }, STORY_DIALOG_BACKDROP);
        return { ref: { close: () => ref.close(false) }, answer };
    }

    /**
     * The party said no: the ordinary stairs vote (doc 105 §7), opened on every
     * screen at once, so it runs even if the player who asked has left. Whoever
     * stands on the stairs is ready, and tells the others.
     */
    private takeStairsInstead(): void {
        if (this.waitingAtStairs || !this.session.isActive()) {
            void this.leaveFloorByStairs().catch(this.crashReports.reportRejection('dungeon/shortcut-refused'));
            return;
        }
        if (this.stairsVote) return;
        const floor = this.dungeonTurnStore.floorNumber();
        this.openTeammateStairsVote(floor, this.session.peersOnFloor(floor).filter(peer => peer.atStairs === 1).map(peer => peer.peerId));
    }

    /**
     * This player leaves the floor with a shortcut in hand, or while the party
     * is being asked about one: they wait on the stairs for the answer. False
     * for the ordinary way down.
     */
    private waitForShortcutAnswer(landing?: number): boolean {
        const asked = this.partyShortcut?.deciding() === true;
        if (!asked && (landing === undefined || !this.session.isActive() || this.stairsVote || this.dungeonMembers().length === 0)) return false;
        this.shortcutPending = undefined;
        // Before the wait: the teammates here have the question to take the floor in
        this.handEscortToParty(true);
        this.enterStairsWait();
        if (landing !== undefined) this.shortcutQuestion().propose(landing);
        return true;
    }

    /** The landing floor of the shortcut taken on this floor, once. */
    private takeShortcut(): number | undefined {
        const taken = this.shortcutPending;
        this.shortcutPending = undefined;
        return taken?.from === this.dungeonTurnStore.floorNumber() ? taken.landing : undefined;
    }

    /**
     * Our own co-op turn clock ran out (`FloorHost.timeoutRound`). An open
     * question about leaving is answered Cancel, the answer that costs
     * nothing and never splits the party: the engine awaits it inside the
     * step that reached the stairs, before that step is mirrored, so the
     * round waited on us until the host's clock gave up on it, and the
     * prompt left standing would keep this engine on the floor's old round.
     */
    private onOwnTurnTimedOut(): void {
        const question = this.leavingQuestion;
        if (!question) return;
        this.leavingQuestion = null;
        question.ref.close(false);
    }

    /** Seconds left on THIS floor's stairs vote, undefined while none is open. */
    private stairsVoteSecondsLeft(): number | undefined {
        const vote = this.stairsVote;
        if (!vote || vote.floor !== this.dungeonTurnStore.floorNumber()) return undefined;
        // Over, and the party waits for a move decision: no countdown to give.
        if (this.pitWait?.holding()) return undefined;
        return (vote.endsAt - Date.now()) / 1000;
    }

    // ─── Stair vote (doc 10 §3): wait-for-party window before advancing ───

    /** Stair vote (doc 10 §3): teammates' proposals and readiness land here, and their question about a shortcut. */
    private wireStairsVote(): void {
        this.partyVote.onQuestion = (voteId, option, fromPeerId) => {
            if (option === 'yes') this.shortcutQuestion().hear(voteId, fromPeerId);
        };
        this.session.onStairsVote = (payload, fromPeerId) =>
            this.joinTeammateStairsVote(payload, fromPeerId);
        this.session.onStairsReady = (payload, fromPeerId) => {
            if (this.stairsVote && payload.floor === this.stairsVote.floor) {
                this.markStairsReady(fromPeerId);
            }
        };
    }

    /**
     * FLOOR_ADVANCED: the stairs (or a pitfall). In a party, stairs open a
     * wait-for-party window first (doc 10 §3).
     */
    private async leaveFloorByStairs(): Promise<void> {
        if (this.waitForShortcutAnswer(this.shortcutPending?.landing)) return;
        if (this.maybeStartStairsVote()) return;
        await this.performFloorAdvance();
    }

    /**
     * A detour taken (the hidden or sealed staircase, doc 30 §1.3): latch
     * where the next build goes, and ride the stairs vote like the exit.
     * A vote already open keeps the destination it was proposed with, so
     * taking a detour then joins it as ready and never sends this client
     * somewhere the rest of the party is not going (ticket
     * stairs-prompt-party: a vote ends with the whole party on the SAME next
     * floor). So does one taken while the party is asked about a shortcut.
     */
    private async leaveByDetour(destination: DungeonDetour): Promise<void> {
        if (this.waitForShortcutAnswer()) return;
        if (!this.stairsVote) this.detourPending = destination;
        if (this.maybeStartStairsVote(this.detourPending)) return;
        await this.performFloorAdvance();
    }

    /** A teammate opened (or joined) the stair vote for a floor. */
    private joinTeammateStairsVote(payload: StairsVotePayload, fromPeerId: string): void {
        const floor = this.dungeonTurnStore.floorNumber();
        if (payload.floor !== floor) return;
        // A member who rebuilt this number as an ordinary floor (a build from
        // before `RunStartPayload.arena`) may find stairs on it. They are not
        // the arena's: following them left the fight (2026-12-24).
        if (this.inBossArena()) return;
        if (this.stairsVote) {
            this.markStairsReady(fromPeerId);
            return;
        }
        // A teammate took a staircase that is not the floor's exit
        // (doc 30 §1.3): the whole party detours, so latch the
        // DESTINATION here too — which room it is rides the message,
        // because a peer who knew only "not the exit" would build
        // the wrong one.
        this.detourPending = detourFromWireCode(payload.secret);
        this.partyShortcut?.stairsTaken();
        this.openTeammateStairsVote(floor, [fromPeerId]);
    }

    /** Our copy of a stairs vote we did not start, with who is on the stairs already. */
    private openTeammateStairsVote(floor: number, ready: readonly string[]): void {
        this.stairsVote = { floor, ready: new Set(ready), endsAt: Date.now() + BALANCE.stairsVoteMs };
        this.dungeonTurnStore.addMessage(
            this.detourPending
                ? 'dungeon.log.party.detour-vote'
                : 'dungeon.log.party.stairs-vote',
            { seconds: Math.round(BALANCE.stairsVoteMs / 1000) },
        );
        // The proposer was asked on their own stairs; the rest of
        // the party is told here. A log line, not a dialog: the
        // vote's timer moves the party on whatever we answer, so a
        // "stay?" here would be a question with no real choice.
        if (this.unfinishedFloorMissions().length > 0) {
            this.dungeonTurnStore.addMessage('dungeon.log.party.stairs-vote-mission');
        }
        this.stairsVote.timer = setTimeout(
            () => void this.resolveStairsVote(),
            BALANCE.stairsVoteMs,
        );
        // A downed spectator can't walk to the stairs — count them
        // ready at once so they never anchor the stairs wait
        if (this.playerAdapter && this.playerAdapter.stats.hp <= 0) {
            this.followStairsVoteDowned();
        }
    }

    /**
     * A downed player follows the party down at once, no prompt — arrival
     * revives at 1 HP (doc 55 §3.5). Ready in the party's tally AND in our
     * own: `markStairsReady` counts us among the participants, so telling
     * only the others left this client waiting out the full vote window.
     * The party is told first, because resolving tears the vote down.
     */
    private followStairsVoteDowned(): void {
        const vote = this.stairsVote;
        if (!vote || vote.floor !== this.dungeonTurnStore.floorNumber()) return;
        this.session.signalStairsReady(vote.floor);
        this.markStairsReady(this.session.selfId);
    }

    /**
     * Leaving by the stairs with party members on the floor opens (or joins)
     * the `BALANCE.stairsVoteMs` vote instead of advancing at once. Returns
     * true when the vote owns the advance; false = single-player / alone,
     * advance immediately. Reached only by a Proceed (FLOOR_ADVANCED and the
     * detours' events): a Cancel never gets here, so it proposes nothing,
     * presents nothing and keeps the player a live combatant.
     */
    private maybeStartStairsVote(detour?: DungeonDetour): boolean {
        if (!this.session.isActive() || !this.run.isActive()) {
            return false;
        }
        const floor = this.dungeonTurnStore.floorNumber();
        if (this.session.peersOnFloor(floor).length === 0) return false;
        // Before the wait: the teammates here have the vote to take the floor in
        this.handEscortToParty(true);

        // We stepped onto the stairs — we're committed to leaving this floor
        this.enterStairsWait();

        if (this.stairsVote) {
            this.markStairsReady(this.session.selfId);
            this.session.signalStairsReady(floor);
            return true;
        }
        this.stairsVote = { floor, ready: new Set([this.session.selfId]), endsAt: Date.now() + BALANCE.stairsVoteMs };
        this.session.proposeStairsVote(floor, detour ? DETOUR_WIRE_CODE[detour] : 0);
        this.dungeonTurnStore.addMessage('dungeon.log.party.waiting-at-stairs', {
            seconds: Math.round(BALANCE.stairsVoteMs / 1000),
        });
        this.stairsVote.timer = setTimeout(
            () => void this.resolveStairsVote(),
            BALANCE.stairsVoteMs,
        );
        return true;
    }

    /**
     * Commit to the floor exit (doc 10 §5): drop off the combat grid so
     * enemies can't target us while we wait, broadcast the stairs flag so
     * teammates drop our mirror too, and auto-wait rounds (the engine
     * idles us via mpFloorDone). The floor rebuild on advance re-adds a
     * fresh adapter, so there's nothing to undo.
     */
    private enterStairsWait(): void {
        if (this.waitingAtStairs) return;
        this.waitingAtStairs = true;
        if (this.playerAdapter && this.entityGrid) {
            this.entityGrid.remove(this.playerAdapter);
        }
        this.session.updateLocalStatus({ atStairs: 1 });
        // …and the half the FLOOR has to agree on: until the host orders
        // `peerAtStairs` we still count as a live round participant, so the
        // teammate who is mid-fight waits out the 60s AFK backstop for every
        // round of the vote window (owner report 2026-09-22).
        this.floorSync.reportStairsWait(true);
    }

    private markStairsReady(peerId: string): void {
        const vote = this.stairsVote;
        if (!vote) return;
        vote.ready.add(peerId);
        const participants = [
            this.session.selfId,
            ...this.session.peersOnFloor(vote.floor).map(p => p.peerId),
        ];
        if (participants.every(id => vote.ready.has(id))) {
            void this.resolveStairsVote();
        }
    }

    /**
     * Vote over (all ready or its timer ran out): the whole party moves on
     * together. In the Pit it goes on the floor host's word, which waits for
     * an open move decision (doc 97 §5.1, `PitPartyWait`); the vote stays
     * open until then, so another player at the stairs joins it.
     */
    private async resolveStairsVote(): Promise<void> {
        const vote = this.stairsVote;
        if (!vote) return;
        if (vote.timer) clearTimeout(vote.timer);
        if (this.moveWait().hold(this.detourPending ? DETOUR_WIRE_CODE[this.detourPending] : 0)) return;
        await this.leaveWithParty();
    }

    /** This floor's wait for open move decisions (doc 97 §5.1). */
    private moveWait(): PitPartyWait {
        this.pitWait ??= new PitPartyWait({
            sync: this.floorSync,
            applies: () => this.session.isActive() && this.run.isPit?.() === true,
            selfId: () => this.session.selfId,
            nameOf: peerId => this.session.peers().find(peer => peer.peerId === peerId)?.name ?? A_TEAMMATE,
            say: line => this.dungeonTurnStore.addMessage(line),
            showChooser: line => this.moveWaitNotice.show(line),
            idleMs: () => this.inputDevice.idleMs(),
            // Not inside the floor event that said so: leaving tears its queue down.
            leave: secret => queueMicrotask(() => {
                this.detourPending = detourFromWireCode(secret);
                void this.leaveWithParty();
            }),
        });
        return this.pitWait;
    }

    /** The party is going, from this floor, now: by the stairs, or down a shortcut to `landing`. */
    private async leaveWithParty(landing?: number): Promise<void> {
        if (this.stairsVote?.timer) clearTimeout(this.stairsVote.timer);
        this.stairsVote = null;
        // The party is going: a question about leaving still open here is
        // moot, and its answer would land on the next floor (ticket
        // stairs-prompt-party).
        this.withdrawLeavingQuestion();
        // So is a move decision, the Pit's counter included: an order not yet
        // paid for is dropped, and a move nobody answered for is not learned.
        this.pitWait?.withdrawAll();
        this.pitTutor?.withdraw();
        this.pitRestock?.withdraw();
        // A vote that outlived the scene (left the run, a disconnect back
        // to town) has no floor to leave: the camera, the board and the
        // party wiring went with the shutdown (PMD-ONLINE 7878969271,
        // "reading 'fadeEffect'" of undefined in fadeToBlack).
        if (!this.scene.isActive()) return;
        // Reset before the rebuild so the fresh floor's presence isn't
        // still flagged atStairs (the new adapter is a live combatant)
        this.waitingAtStairs = false;
        this.session.updateLocalStatus({ atStairs: 0 });
        if (landing === undefined) this.dungeonTurnStore.addMessage('dungeon.log.party.onward');
        else {
            this.detourPending = undefined;
            this.shortcutPending = { from: this.dungeonTurnStore.floorNumber(), landing };
        }
        await this.performFloorAdvance();
    }

    /**
     * The floor (or this build of it) is going: whatever question about
     * leaving it was asked on it is withdrawn, the Pit's counters closed, and
     * any answer still on its way is dropped.
     */
    private retireLeavingQuestion(): void {
        this.leavingQuestionBuild++;
        this.withdrawLeavingQuestion();
        this.pitTutor?.withdraw();
        this.pitRestock?.withdraw();
    }

    private clearStairsVote(): void {
        if (this.stairsVote?.timer) clearTimeout(this.stairsVote.timer);
        this.stairsVote = null;
        if (this.waitingAtStairs) {
            this.waitingAtStairs = false;
            // Presence resets on the next floor build's status push; clear
            // the flag now so a resumed-but-not-advanced state reads right
            if (this.session.isActive()) this.session.updateLocalStatus({ atStairs: 0 });
            // Same for the shared half — this runs BEFORE stopFloor, so the
            // party learns we are off the stairs rather than inferring it
            // from a peer that simply went quiet.
            this.floorSync.reportStairsWait(false);
        }
    }

    /**
     * Take the floor's turn system down. `preserveBossBackdrop` keeps a boss
     * arena's painting (and the tile map it hides, hidden) for a teardown
     * that stays on the same arena: a leader rebuild, or a run that ends
     * there and leaves the scene (results, Rest), whose shutdown retires it.
     * A new floor never preserves it.
     *
     * `sameFloor` is a mid-floor rebuild (`rebuildLeaderSprite`: a leader
     * switch, the faint cascade, a species swap). It keeps what the FLOOR
     * owns and only the floor build draws: Kecleon's carpet (owner report
     * 2026-12-04: a switch left the wares lying on bare ground, since
     * `stockKecleonShop` is the one place it is drawn) and the mission
     * staging (the clients standing where they were placed and the quest
     * items lying where they were laid), which `initTurnSystem` leaves as
     * they are on a same-floor rebuild. Everything with a body still goes,
     * and comes back from its carry.
     */
    private cleanupTurnSystem(
        preserveMissionItemClaims = false,
        preserveBossBackdrop = false,
        sameFloor = false,
    ): void {
        if (!preserveBossBackdrop) {
            this.bossBackdrop?.destroy();
            this.bossBackdrop = undefined;
            this.testApi.registerBossArenaAmbienceReader(undefined);
        }
        // Giratina's turned, inverted arena ends with its floor, and so does
        // a crew member's chain (Chime's); a same-floor rebuild keeps both,
        // and they read the rebuilt board (and the arena its leader).
        if (!sameFloor) {
            this.bossFloorController?.dropInvertedArena();
            this.bossFloorController?.dropFightChain();
        }
        this.closeSparResult();
        this.openPartyFloor = undefined;
        this.retireLeavingQuestion();
        this.clearStairsVote();
        this.pitWait?.stop(sameFloor);
        this.partyShortcut?.stop(sameFloor);
        // Read before `stopFloor` clears the outbox they are still in.
        this.refundUnsentItems(sameFloor);
        this.floorSync.stopFloor(preserveMissionItemClaims);
        // Bubble anchors (ghosts + player) die with the floor — the bubbles
        // must die with them, and never leak across scene visits (doc 23 §2)
        this.chatBubbles?.destroyAll();
        this.turnClocks?.destroyAll();
        // The stage holds the bubble manager and resolves speakers against
        // maps this teardown is about to empty; drop it with them.
        this.emoteStage = undefined;
        this.destroyGhosts();
        // The engine's enemy list is authoritative: it gains reinforcements
        // and gets reassigned on kills, so this.enemies is a stale spawn-time
        // snapshot — destroying only it leaks late-spawned sprites into the
        // next floor (idle ghosts stuck inside the new layout's walls)
        // Both lists hide a body at 0 HP, whose defeat may never come now, so
        // the board's own bodies go too, and the ones already off it that
        // wait for the strike that felled them (`removeReplicatedEnemy`).
        const liveEnemies = new Set([
            ...(this.turnEngine?.getAllEnemies() ?? []),
            ...this.enemies,
            ...(this.entityGrid?.getAllEnemies() ?? []),
            ...(this.faintingEnemies?.values() ?? []),
        ]);
        // halt, not stop: floor advances must keep the store's dungeonActive
        // true or the next engine's run() loop exits before unlocking input
        this.turnEngine?.halt();
        this.turnEngine = undefined;
        this.testApi.registerTurnEngine(undefined);
        this.playerAdapter?.destroy();
        this.playerAdapter = undefined;
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            ally.destroy();
        }
        for (const enemy of liveEnemies) {
            enemy.destroy();
        }
        // Decoys are on neither roster by design (EntityGrid keeps them out
        // of both accessors, doc 30 §1.1 G4b), so they need their own sweep
        // or their sprites outlive the floor they were cast on.
        for (const decoy of this.entityGrid?.getAllDecoys() ?? []) {
            decoy.destroy();
        }
        this.enemies = [];
        this.faintingEnemies?.clear();
        this.shopkeeper = undefined;
        this.shopHostilityApplied = false;
        if (!sameFloor) {
            this.clearShopCarpet();
            this.clearFloorMissionStaging();
        }
        // The bazaar's keepers are sprites, not entities, so the sweep above
        // never reaches them (doc 30 §1.3.2). Sprites only: this also runs
        // for a MID-FLOOR rebuild, which re-stages the same bazaar.
        this.clearBazaarStallSprites();
        this.entityGrid?.clear();
        this.entityGrid = undefined;
    }

    /**
     * Take this floor's mission staging down with the floor (owner
     * 2026-10-05). The client sprites are bare scene objects, not entities,
     * so no other sweep reaches them: until this ran here they stood on
     * every later floor — the boss arena included — at the pixel position
     * they had on this one, inside a wall as often as not. Their solid
     * tiles go too, and so do the quest-item coordinates, which the next
     * floor's party sync would otherwise seed onto a floor where they mean
     * nothing (`startMultiplayerFloor` hands `missionItemTiles` to the
     * shared item ledger, and the boss floor never restages it).
     *
     * Also runs for a MID-floor rebuild, which restages through
     * `spawnMissionObjectives` exactly as it always did — what changes is
     * that the old client no longer stays behind beside the new one.
     *
     * `onBuiltFloor` false = the tile state may already be ANOTHER floor's
     * (a build), so the coordinates are forgotten without being cleared.
     */
    private clearFloorMissionStaging(onBuiltFloor = true): void {
        if (onBuiltFloor) {
            for (const tile of this.missionClientTiles?.values() ?? []) {
                this.dungeonState?.clearMissionClient(tile.x, tile.y);
            }
        }
        DungeonScene.jobs(this).resetFloor();
        for (const sprite of this.missionClientSprites?.values() ?? []) sprite.destroy();
        this.missionClientSprites?.clear();
        this.missionClientTiles?.clear();
        this.missionItemTiles?.clear();
        this.floorObjectiveIds?.clear();
    }

    /**
     * This floor's staged objectives that are still open (see the stairs). A
     * bodyguard job is one only while its attacker and its client both stand:
     * with the client down, the attempt is over and there is nothing to stay
     * for. Read off the bodies, so a mid-floor joiner's floor asks too.
     */
    private unfinishedFloorMissions(): Mission[] {
        const staged = new Set(this.floorObjectiveIds ?? []);
        for (const { mission } of this.activeMissions ?? []) {
            if (missionVariantOf(mission) !== 'bodyguard') continue;
            if (this.attackerStands(mission.id) && this.guardedClient(mission.id)) staged.add(mission.id);
            else staged.delete(mission.id);
        }
        // A client's box that is not in the bag is still to be fetched.
        const found = new Set(this.foundMissionItems ?? []);
        for (const missionId of [...found]) {
            if (DungeonScene.treasures(this).leftOnFloor(missionId)) found.delete(missionId);
        }
        return unfinishedFloorObjectives(
            this.activeMissions ?? [],
            staged,
            this.sharedMissionsDone ?? new Set(),
            found,
        );
    }

    /**
     * Whether the dungeon camera will zoom right now (doc 06 §3.8).
     *
     * Every zoom route in this scene asks this and nothing else — the wheel,
     * the pinch, and the per-frame pin-back. The decision itself lives in
     * `canZoomDungeon()` next to the switch it reads, so there is exactly one
     * place to look and exactly one boolean to flip.
     *
     * The held item is looked up LIVE rather than cached at floor build: the
     * leader's hand changes mid-floor (a give, a ground-menu swap, a leader
     * switch), and `playerAdapter` does not exist at all until
     * `initTurnSystem` runs — which is after the camera is wired, so a cached
     * answer would also be wrong for the first frames of every floor.
     *
     * Between floors (and in a leader switch) there is no leader to ask: the
     * last one's answer stands until the next is built. Read as an empty
     * hand, that gap put the camera back to its resting zoom on every
     * stairs, Specs or no Specs (Discord 2026-12-24).
     */
    private zoomUnlocked(): boolean {
        if (this.playerAdapter) this.zoomWasUnlocked = canZoomDungeon(workingHeldItem(this.playerAdapter));
        return this.zoomWasUnlocked || canZoomDungeon(null);
    }

    /**
     * The world rect the camera is bounded to: the detour room, a mini boss's
     * arena (`arenaCameraRect`), or the boss
     * arena's painting while no boss scene holds the camera. Null: unbounded.
     */
    private boundedRoom(): WorldRect | null {
        const arena = this.miniArena();
        if (arena) {
            const { height, zoom } = this.cameras.main;
            const leader = this.player?.sprite?.y ?? 0;
            const covers = this.arenaCovers();
            // The log over its foot counts as the bar does, and the row under the leader with it.
            const log = this.hudLogFramingCover();
            const bar = log > 0 ? Math.max(covers.bar, log + (DungeonConfig.TILE.TILE_SIZE * zoom) / height) : covers.bar;
            return arenaCameraRect(arena, this.arenaOverhead(arena, zoom), height / zoom, { ...covers, bar }, leader + DungeonConfig.TILE.TILE_SIZE / 2);
        }
        const room = this.secretRoom;
        if (room) {
            const side = DungeonConfig.TILE.TILE_SIZE;
            return { x: 0, y: 0, width: room.width * side, height: room.height * side };
        }
        const painted = this.bossBackdrop?.paintedRect() ?? null;
        return painted && !this.bossFloor.bossScene ? painted : null;
    }

    /**
     * The zoom a camera without the Specs rests at: `dungeonZoom.base`, or on
     * a painted boss arena the zoom at which the view fits inside the
     * painting (`arenaFillZoom`), so a wide game shows no padding, or in a
     * mini boss's the one that shows it all between the bars (`arenaZoom`).
     */
    private dungeonRestZoom(): number {
        const arena = this.miniArena();
        if (arena) return this.arenaRestZoom(arena);
        const painted = this.bossBackdrop?.paintedRect();
        if (!painted || this.secretRoom) return this.dungeonBaseZoom();
        const camera = this.cameras.main;
        return arenaFillZoom(painted, { width: camera.width, height: camera.height }, this.dungeonBaseZoom());
    }

    /** `dungeonZoom.base`, or for a picture taller than wide the one that shows no more of the floor than the phone does sideways. */
    private dungeonBaseZoom(): number {
        const { width, height } = this.cameras.main;
        return uprightRestZoom({ width, height }, () => this.uprightLayout.sideways(), BALANCE.dungeonZoom.base, DungeonConfig.TILE.TILE_SIZE);
    }

    /** A mini boss's arena at rest: `arenaZoom` with its shout up, then without, eased between the two. */
    private arenaRestZoom(arena: PitMiniArena): number {
        const now = this.time?.now ?? 0;
        const target = arenaZoom(arena, zoom => this.arenaOverhead(arena, zoom), this.cameras.main.height, this.arenaCovers(), this.dungeonBaseZoom());
        const view = (this.arenaView ??= { shoutUntil: 0 });
        const eased = (): number => {
            const { ease } = view;
            if (!ease) return target;
            const share = Math.min(1, (now - ease.at) / BALANCE.pitArenaCamera.zoomEaseMs);
            return ease.from + (ease.to - ease.from) * share * (2 - share);
        };
        if (!view.ease || view.shoutUntil === Infinity || prefersReducedMotion()) view.ease = { from: target, to: target, at: now };
        else if (view.ease.to !== target) view.ease = { from: eased(), to: target, at: now };
        return eased();
    }

    /** What stands over the mini boss at `zoom`: its body, its name, and its shout while that is due or up. */
    private arenaOverhead(arena: PitMiniArena, zoom: number): ArenaOverhead {
        const size = DungeonConfig.TILE.TILE_SIZE;
        const sprite = this.miniBossSprite();
        const top = sprite ? resolveBubbleAnchor(() => chatBubbleAnchor(sprite))?.y : undefined;
        const post = this.arenaView?.head;
        // Measured once, on its post: it leaves it for the fight
        const head = post ?? Math.max(0, arena.boss.y * size - (top ?? arena.boss.y * size));
        if (post === undefined && top !== undefined && this.arenaView) this.arenaView.head = head;
        // What the raster draws, which on a phone is coarser than what is asked
        const cssPx = (cssPxPerGamePx(this.game) ?? 0) * zoom || null;
        const line = (requestedWorldPx: number) => {
            const drawn = screenTextSize({
                requestedWorldPx,
                cssPxPerWorldPx: cssPx,
                textScale: canvasTextScaleOf(this.game),
                devicePxPerWorldPx: zoom * renderScaleOf(this.game).x,
            });
            return { height: cssPx && drawn.cssPx ? drawn.cssPx / cssPx : drawn.sizeWorldPx, unit: drawn.unit };
        };
        const gap = BALANCE.overheadStackGapPx;
        const shouting = (this.arenaView?.shoutUntil ?? 0) > (this.time?.now ?? 0);
        const name = line(BALANCE.speciesNameplateWorldPx).height;
        const shout = line(CHAT_BUBBLE_TEXT_WORLD_PX);
        // The game font's line is 0.625 of its glyph box, and a name has its
        // outline round that. A bubble has the line's ink, its padding and tail.
        return { head, labels: name + gap + (shouting ? shout.height * 0.625 + 10 * shout.unit + gap : 0) };
    }

    /** The HUD's two bars over a mini boss's arena, as shares of the view: the open ones while a scene folds them. */
    private arenaCovers(): ArenaCovers {
        const bar = this.hudBarFramingCover();
        if (!this.dungeonTurnStore.cutsceneActive()) this.hudTopOpenCover = this.dungeonTurnStore.hudTopCover?.() ?? 0;
        return { top: this.hudTopOpenCover, bar };
    }

    /** The mini boss's sprite while it stands. */
    private miniBossSprite(): Phaser.GameObjects.Sprite | null {
        const body = this.pitMiniBoss?.body();
        return body instanceof EnemyEntity ? body.drawnSprite() : null;
    }

    /**
     * A boss of the Pit says the bosses' line (`pit-boss-shout.ts`), in the log
     * and over its head. It holds up nothing: the bubble goes by itself.
     */
    private shoutPitBoss(species: string, key: string, sprite: () => Phaser.GameObjects.Sprite | null): void {
        if (!BALANCE.pitMiniBoss.enabled || !this.run.isPit()) return;
        this.dungeonTurnStore.addMessage('dungeon.log.boss.shout', { name: entityRef('foe', species), line: logLine(PIT_BOSS_SHOUT_KEY) });
        const since = this.time.now;
        const { holdMs } = BALANCE.pitBossShout;
        if (this.arenaView) this.arenaView.shoutUntil = since + holdMs;
        if (!sprite()) return;
        this.shouter = { key, sprite };
        this.chatBubbles?.show(key, this.promptText(PIT_BOSS_SHOUT_KEY, {}), {
            lifetimeMs: holdMs,
            // One line, whatever the zoom: the bubble holds it to the view
            maxWidthPx: this.cameras.main.width,
            ...(prefersReducedMotion() ? {} : { offset: () => shoutShake(this.time.now - since) }),
        });
    }

    /**
     * Point the camera at the current leader — the ONE way this scene does
     * it, on every path that builds a new `DungeonPlayer` (floor entry, floor
     * advance, boss arena, a new dungeon, and the two in `DungeonPlayer`
     * itself: a leader switch's `swapVisual` and a warp landing).
     *
     * A bare `startFollow` is what this replaces: it re-arms Phaser's
     * world-pixel scroll floor and drops the screen-pixel grid this camera
     * needs (camera-pixel-grid.ts — that is the ally/leader walk judder, with
     * the per-frame measurements). No-ops before the player exists.
     */
    private followLeader(): void {
        // Bounds first: `startFollow` lands the scroll inside whatever bounds
        // are set, and the previous floor's room would clamp this one.
        this.frameBoundedRoom();
        // The HUD bar's offset too, at this zoom: `followDungeonLeader`
        // keeps the camera's offset through the re-arm, so the snap lands
        // where the follow rests and no later frame has to slide it there.
        this.frameHudBar();
        if (!this.player?.sprite) return;
        followDungeonLeader(this.cameras.main, this.player.sprite, BALANCE.dungeonCameraLerp);
    }

    /**
     * Where the follow will hold the view's center on the leader
     * (`followRestCenter`: the HUD bar's offset at `zoom`, and the bounds
     * the follow is clamped to), the point a staged return pan ends on so
     * the follow takes over without a jump. `bounds: false` leaves the clamp
     * to the caller (a boss scene, whose bounds are lifted while it holds
     * the camera and clamps to the painting itself). Null without a leader.
     */
    private leaderFollowCenter(zoom?: number, bounds = true): { x: number; y: number } | null {
        const sprite = this.player?.sprite;
        const camera = this.cameras.main;
        if (!sprite?.active || !camera) return null;
        return followRestCenter(
            {
                scrollX: camera.scrollX, scrollY: camera.scrollY,
                width: camera.width, height: camera.height,
                originX: camera.originX, originY: camera.originY,
                followOffset: this.hudBarOffset(zoom ?? camera.zoom),
                useBounds: bounds && camera.useBounds,
                clampX: x => camera.clampX(x),
                clampY: y => camera.clampY(y),
            },
            sprite,
        );
    }

    /**
     * Follow the leader above the HUD's bottom bar (doc 69 §12 risk 1): the
     * camera's vertical offset is half the height the bar covers, so the
     * leader stands in the middle of what is left. Framing only.
     *
     * Phaser keeps the offset in board directions, so under a turned view
     * (`view-turn.ts`) it is turned back with it: left as it was, the half
     * turn of Giratina's arena held the leader down behind the bar.
     */
    private frameHudBar(): void {
        const camera = this.cameras.main;
        if (!camera?.followOffset) return;
        const { x, y } = this.hudBarOffset(camera.zoom);
        if (camera.followOffset.x !== x) camera.followOffset.x = x;
        if (camera.followOffset.y !== y) camera.followOffset.y = y;
    }

    /** The follow's offset for the HUD bar at `zoom`, in the board's directions. */
    private hudBarOffset(zoom: number): { x: number; y: number } {
        const { height } = this.cameras.main;
        const bar = this.hudBarFramingCover();
        const cover = hudLogFrameCover(bar, this.hudLogFramingCover(), height, zoom * DungeonConfig.TILE.TILE_SIZE);
        const up = hudBarFollowOffsetY(cover, height, zoom, HUD_LOG_COVER_MAX);
        // A mini boss's arena is stood in the lane beside the floor pill too
        const lane = this.miniArena() ? this.dungeonTurnStore.hudTopLane() : 0;
        const { dx, dy } = rotateStepQuarterTurns(Math.round((lane * this.cameras.main.width) / zoom), up, -viewTurnOf(this).quarters);
        return { x: dx, y: dy };
    }

    /**
     * The HUD bar's cover the follow frames the leader around: the live one,
     * or, while a scene folds the bar under its story box (a cover of 0), the
     * cover it had open, which is what it opens back to when the scene ends.
     * Both the follow's offset (`frameHudBar`) and the point a hand-back
     * lands on (`leaderFollowCenter`) read this, so a scene's release, the
     * re-armed follow and the reopened bar all agree: read live, the release
     * landed on the leader's own center and the follow slid half the bar's
     * height once the bar came back, a second move after the one into Mew's
     * fight (owner playtest 2026-11-29).
     */
    private hudBarFramingCover(): number {
        const store = this.dungeonTurnStore;
        if (!store.cutsceneActive()) this.hudBarOpenCover = store.hudBarCover();
        return this.hudBarOpenCover;
    }

    /**
     * The same for the log on the picture of a phone held upright: the leader
     * stands clear of its two lines, and of its panel while that is open. A
     * scene puts the log away, and it comes back when the scene ends.
     */
    private hudLogFramingCover(): number {
        const store = this.dungeonTurnStore;
        if (!store.cutsceneActive()) this.hudLogOpenCover = store.hudLogCover?.() ?? 0;
        return this.hudLogOpenCover;
    }

    /**
     * Bound the camera to the detour room (`roomCameraBounds`), or to a boss
     * arena's painting (boss-arena-framing.ts), or lift the bounds once the
     * floor is neither. Run on every follow and every frame, because the
     * bounds depend on the zoom and the viewport, and both can change
     * mid-floor. Only a changed rect is written.
     *
     * On an arena it also holds a zoom-locked camera at the arena's fill zoom
     * (`dungeonRestZoom`), and lets go of both while a boss scene holds the
     * camera: its framing has to show everyone who speaks, and a bound would
     * clamp a speaker under the story box (`BossSceneCamera` keeps it inside
     * the painting itself where that costs nobody their place on screen).
     */
    private frameBoundedRoom(): void {
        const camera = this.cameras.main;
        const room = this.boundedRoom();
        if (!room) {
            if (this.detourRoomBounds) camera.removeBounds();
            this.detourRoomBounds = undefined;
            return;
        }
        if (!this.secretRoom && !this.zoomUnlocked()) {
            const rest = this.dungeonRestZoom();
            if (camera.zoom !== rest) camera.setZoom(rest);
        }
        const { width, height, zoom } = camera;
        const foot = this.miniArena() ? 0 : (this.hudLogFramingCover() * height) / zoom;
        const bounds = roomCameraBounds(room, { width, height, zoom }, foot);
        if (sameWorldRect(bounds, this.detourRoomBounds)) return;
        this.detourRoomBounds = bounds;
        camera.setBounds(bounds.x, bounds.y, bounds.width, bounds.height);
    }

    /**
     * Say why the zoom did nothing.
     *
     * An input that is silently dropped is indistinguishable from a bug, and
     * this one removes an ability players had until 2026-09-20 — so the
     * refusal names the item that restores it. It goes through the HUD's
     * floor banner, which is `role="status"` and i18n-keyed, so it is spoken
     * politely rather than flashed only in colour.
     *
     * Throttled by `dungeonZoomRefusalCooldownMs`: a wheel arrives in bursts
     * and a pinch fires every frame, and each call bumps the banner's `seq`.
     */
    private refuseDungeonZoom(): void {
        const now = this.time?.now ?? 0;
        if (now - this.zoomRefusedAt < BALANCE.dungeonZoomRefusalCooldownMs) return;
        this.zoomRefusedAt = now;
        this.dungeonTurnStore.showFloorBanner('story.dungeon.specs.zoom-locked');
    }

    /**
     * `setupEventHandlers`, once a visit, before the first floor's turns
     * start. It used to run after `initTurnSystem`, so whatever an ability
     * did as floor 1 began went unheard: an ally's Pickup left its item
     * drawn on an empty tile and unclaimed in a party, and a Honey Gather
     * find was not saved (player report 2026-12-25).
     */
    private wireEventHandlers(): void {
        if (this.eventHandlersWired) return;
        this.eventHandlersWired = true;
        this.setupEventHandlers();
    }

    private setupEventHandlers() {
        // Debug hotkeys: bound only under the developer flag (dev builds must
        // play like prod unless the tools are explicitly asked for), and each
        // press asks its Dev tools switch, which is off by default and reads
        // the full gate (an admin under the flag) at press time, so a grant
        // that lands after this floor was built still counts. The same
        // actions are buttons in the hub (`devAction`), switch or no switch.
        // (The dev server's build opens the gate with no flag, so it binds too.)
        const devHotkeys = devFlag() || this.debugTools.canUseDevTools();
        const debugPress = (id: 'generatorKey' | 'floorSkipKeys'): boolean =>
            this.debugTools.isOn(id) && !this.dialogService.hasOpenDialogs();

        // ESC: for players it opens the ground menu (as START does — the
        // ground-menu component owns that binding); with "Generator on ESC"
        // on, the dungeon-generator dialog instead.
        if (devHotkeys) {
            this.input.keyboard?.on('keydown-ESC', () => {
                // Never stack on an already-open dialog (ESC both closes CDK
                // dialogs and reaches Phaser — without the guard one press
                // closed the old dialog AND opened a fresh generator)
                if (!debugPress('generatorKey')) return;
                this.openDungeonGenerator();
            });
        }

        // V: the sprite viewer, the one sprite tool (it replaced the old
        // species picker, which sat on O with the offset overlay, so one
        // press did both). It opens a tool and changes nothing on the floor,
        // so it needs the gate and no switch, like F3.
        if (devHotkeys) {
            this.input.keyboard?.on('keydown-V', () => {
                if (!this.debugTools.canUseDevTools() || this.dialogService.hasOpenDialogs()) return;
                this.devAction('spriteViewer');
            });
        }

        // Debug floor-skip hotkeys (testing boss cutscenes without the
        // grind): N = next floor, G = jump straight to the boss floor.
        if (devHotkeys) {
            this.input.keyboard?.on('keydown-N', () => {
                if (!debugPress('floorSkipKeys')) return;
                this.devAction('nextFloor');
            });
            this.input.keyboard?.on('keydown-G', () => {
                if (!debugPress('floorSkipKeys')) return;
                this.devAction('bossFloor');
            });
        }

        this.onBus(AppEvents.DUNGEON_GENERATED, data => {
            this.dungeonGenerationResult = data.dungeon;
            const steps = data.dungeon.generationSteps;
            const lastStep = this.last(steps)!;
            this.dungeonRenderer?.renderTiles(lastStep?.dungeon_data.list_tiles || []);
        });

        this.onBus(AppEvents.POKEMON_CHANGED, async data => {
            if (data.spots !== undefined) {
                await this.swapSpottedLeader(data.pokemonId, data.variantId, data.spots);
                return;
            }
            this.devLeaderCoat = undefined;
            await this.switchPokemon(data.pokemonId);
            if (data.variantId) {
                const mgr = this.pokemonManagers.get(data.pokemonId);
                if (mgr) await mgr.switchVariant(data.variantId);
            }
        });

        // NEW: dungeon switch requests from dialog
        this.onBus(AppEvents.DUNGEON_CHANGED, async (data: { mapName: string }) => {
            if (!data?.mapName || data.mapName === this.currentMapName) return;
            await this.switchDungeon(data.mapName);
        });

        // Dungeon mechanic events
        this.onBus(AppEvents.ITEM_PICKED_UP, data => {
            // From state, never by tile: the state is what the minimap and
            // the next pickup read, and a swap has already laid the dropped
            // stack on this tile.
            this.redrawFloorItems();
            if (this.tutorialCoach) {
                this.tutorialPickupAt[data.itemKey] = { x: data.x, y: data.y };
                this.tutorialCoach.pickedUp(data.itemKey);
            }
            // At the step, not at the host's verdict: a pickup that waited a
            // round trip would not feel like one. A lost race is rare and
            // its rollback says so in the log.
            this.pickupSfx.pickedUp(data.itemKey);
        });

        // Held-item equips persist to the roster docs (doc 06 §3.5), so
        // they survive floor rebuilds and the trip home
        this.onBus(AppEvents.ITEM_GIVEN, data => {
            // A hand-off shows on every screen (doc 55 §4.8): a cue, which
            // costs nothing — the give already spent the turn.
            if (this.session.isActive() && data.targetId === 'player') {
                this.floorSync.submitIntent({ kind: 'peerCue', cue: 'give', itemKey: data.itemKey });
            }
            // An equip always arrives CLEAN: the engine refuses to swap a
            // stuck item out, so the only item that can land here is one the
            // bag was free to spend (doc 30 §1.4). Writing the flag off
            // explicitly keeps the roster entry and the live entity agreeing
            // about a slot that just changed hands.
            //
            // Never written in a seeded run (doc 87 §4.1): its kit came from
            // nowhere and its team are copies, so a write would hand a real
            // roster member an item the save never had. Nor in a dojo bout
            // (doc 25 §5), whose entrants are copies too: a bout has no bag
            // to give from, but an Item Master entrant's held Reviser Seed
            // turns into a Plain Seed there (doc 06 §3.12), and the real
            // roster member keeps its Reviser Seed.
            const persist = !(this.run.isDojo() || !!this.run.isSeeded?.());
            if (data.targetId === 'player') {
                if (this.leaderEntry) {
                    // RxDB docs are frozen — clone, never mutate in place
                    this.leaderEntry = {
                        ...this.leaderEntry,
                        heldItem: data.itemKey,
                        heldItemSticky: false,
                    };
                    if (persist) this.saveHeldSlot(this.leaderEntry.id, data.itemKey);
                }
                this.endMegaIfStoneGone(data.targetId);
                return;
            }
            if (this.allyRoster.has(data.targetId)) {
                if (persist) this.saveHeldSlot(memberIdOf(this.allyRoster, data.targetId), data.itemKey);
                this.endMegaIfStoneGone(data.targetId);
            }
        });

        // A take empties the held slot (ticket #3111), and so does an Item
        // Master ally eating what it held (IQ) and a Trip Trap shaking an
        // ally's item onto the floor (#5850), persisted at once like the
        // equip above. Load-bearing: the item is in the bag, eaten or on the
        // floor now, and a roster entry still naming it would hand it out
        // again on every floor rebuild and collapse. Nothing goes on the wire
        // here (see `mirrorActionToParty`).
        //
        // Not written in a dojo bout (doc 25 §5), for the reason the sticky
        // flag below is not: the entrants are copies, the bag is never
        // written back, and the arena lays its own Trip Traps, so a write
        // here would take a real item off the roster for a bout that
        // promised to cost nothing. The copy's own slot still empties.
        this.onBus(AppEvents.ITEM_TAKEN, data => {
            // A seeded run (doc 87 §4.1) writes nothing home either.
            const persist = !(this.run.isDojo() || !!this.run.isSeeded?.());
            if (data.targetId === 'player') {
                if (this.leaderEntry) {
                    // RxDB docs are frozen — clone, never mutate in place
                    this.leaderEntry = { ...this.leaderEntry, heldItem: null, heldItemSticky: false };
                    if (persist) this.saveHeldSlot(this.leaderEntry.id, null);
                }
                this.endMegaIfStoneGone(data.targetId);
                return;
            }
            if (this.allyRoster.has(data.targetId)) {
                if (persist) this.saveHeldSlot(memberIdOf(this.allyRoster, data.targetId), null);
                this.endMegaIfStoneGone(data.targetId);
            }
        });

        // A held item got stuck (Sticky Trap) or came unstuck (Cleanse Orb):
        // persisted the same instant, for the same reason as the equip above
        // — it is what makes stickiness survive a reload and a collapse
        // without any run-end path having to carry it (doc 30 §1.4).
        //
        // Gated on `isDojo` (doc 25 §5), unlike the equip: the arena lays its
        // own traps (`BALANCE.dojoArenaTrapChance`), so without this a bout
        // could glue a scarf onto a real roster Pokémon with no player action
        // at all — a permanent cost out of the mode that promised to cost
        // nothing. The bout's copies stay stuck for the rest of the fight;
        // the roster never hears about it.
        this.onBus(AppEvents.HELD_ITEM_STICKY, data => {
            // A seeded run's bodies are copies too (doc 87 §4.1).
            if ((this.run.isDojo() || !!this.run.isSeeded?.())) return;
            if (data.targetId === 'player') {
                if (this.leaderEntry) {
                    this.leaderEntry = { ...this.leaderEntry, heldItemSticky: data.sticky };
                    if (!hasOwnHand(this.pitResumeParty, this.leaderEntry.id)) void this.saveService.updateRosterEntry(this.leaderEntry.id, {
                        heldItemSticky: data.sticky,
                    });
                }
                return;
            }
            const memberId = memberIdOf(this.allyRoster, data.targetId);
            if (this.allyRoster.has(data.targetId) && !hasOwnHand(this.pitResumeParty, memberId)) {
                void this.saveService.updateRosterEntry(memberId, {
                    heldItemSticky: data.sticky,
                });
            }
        });

        // Vitamins persist their permanent boost to the roster (doc 06 §4),
        // like held-item equips above — enemies/wilds resolve to nothing
        // A seeded run keeps no boost (doc 87 §4.1): its team are copies.
        this.onBus(AppEvents.ITEM_STAT_BOOST, data => {
            if (this.run.isSeeded?.()) return;
            const rosterId = this.rosterIdFor(data.entityId);
            if (!rosterId) return;
            void this.saveService.applyStatBoost(rosterId, data.stat, data.amount);
        });

        // Gummis eaten mid-run raise IQ too (doc 16): persist the
        // type-derived gain and reflect it on the live entity so IQ-skill
        // thresholds crossed mid-run take effect immediately
        // Not in a seeded run, for the vitamins' reason above: the gain is
        // the save's answer, and a seeded run writes nothing to it.
        this.onBus(AppEvents.ITEM_IQ_GAIN, async data => {
            if (this.run.isSeeded?.()) return;
            const rosterId = this.rosterIdFor(data.entityId);
            if (!rosterId) return;
            const gain = await this.saveService.applyGummiIq(rosterId, data.itemKey);
            if (gain <= 0) return;
            const entity =
                data.entityId === 'player'
                    ? this.playerAdapter
                    : this.entityGrid?.getById(data.entityId);
            if (entity) {
                entity.stats.iq = clampIq((entity.stats.iq ?? 0) + gain);
                this.dungeonTurnStore.addMessage('dungeon.log.iq.rose', {
                    name: entityName(entity),
                    amount: gain,
                });
            }
            if (data.entityId === 'player' && this.leaderEntry) {
                // RxDB docs are frozen — clone, never mutate in place
                this.leaderEntry = {
                    ...this.leaderEntry,
                    iq: clampIq((this.leaderEntry.iq ?? 0) + gain),
                };
            }
        });

        // An item hit the floor: `onItemDropped`.
        this.onBus(AppEvents.ITEM_DROPPED, data => this.onItemDropped(data));

        // Arc/pierce throw visual (doc 06 §3.6)
        this.onBus(AppEvents.ITEM_THROWN, data => {
            const animation = this.playThrowTween(data);
            data.animate?.(animation);
        });

        // Combat audio cues (sound/battle rip): move use + hit/miss outcome
        this.onBus(AppEvents.PLAY_BATTLE_SFX, data => {
            if (data.kind === 'use' && data.moveName) this.battleSfx.playMove(data.moveName);
            else if (data.kind === 'hit') this.battleSfx.playHit(data.effectiveness);
            else if (data.kind === 'miss') this.battleSfx.playMiss();
            else if (data.kind === 'critical') this.battleSfx.playCritical();
        });

        this.onBus(AppEvents.TRAP_TRIGGERED, data => {
            this.drawTrap(data.x, data.y, data.trapType);
        });

        // A trap SEEN but not sprung (Trap Seer, Trap Avoider, a floater, the
        // leader's regular attack) draws exactly like a sprung one. Until 2026-09-14 only the sprung
        // ones drew, so the skill revealed an invisible, inert tile.
        //
        // The fail-to-trigger outcome travels in a party (doc 30 §1.2): a
        // trap only half the party can see is a trap only half the party can
        // route around. `TRAP_TRIGGERED` deliberately does NOT report here —
        // it fires before the effect resolves, so the sprung report rides
        // the engine's `onTrapResolved` and carries the outcome with it.
        this.onBus(AppEvents.TRAP_REVEALED, data => {
            this.drawTrap(data.x, data.y, data.trapType);
            this.reportResolvedTrap(
                { at: { x: data.x, y: data.y }, trapType: data.trapType },
                'revealed',
            );
        });

        // Trap Buster smashed one: the tile is empty now, so the sprite goes.
        // The one outcome that takes a trap OFF the floor, which makes it the
        // one a teammate can physically walk into if it doesn't travel.
        this.onBus(AppEvents.TRAP_DESTROYED, data => {
            this.objectManager?.removeObject(data.x, data.y);
            this.reportResolvedTrap(
                { at: { x: data.x, y: data.y }, trapType: data.trapType },
                'smashed',
            );
        });

        // A Summon Trap sprang for the last time (`BALANCE.trapSummonUses`):
        // it is off the tile state already, so the sprite goes too. Nothing
        // is reported from here: the spring that spent it went out as an
        // ordinary `sprung` report, and the shared ledger counts it to the
        // same limit for everyone else (`applyReplicatedTrap`).
        this.onBus(AppEvents.TRAP_SPENT, data => {
            this.objectManager?.removeObject(data.x, data.y);
        });

        // Floor items an ally's Pickup took, a wild picked up, the Pokémon
        // trap ate or a blast destroyed: re-render, and in a party claim the
        // tiles so the stack vanishes for everyone (doc 10 §2). Only a
        // pickup sounds like one, here and on every teammate's screen
        // (`consumed` rides the claim); a wild's out of the leader's sight
        // (`unseen-pickup`) stays quiet.
        this.onBus(AppEvents.FLOOR_ITEMS_CONSUMED, data => {
            this.redrawFloorItems();
            const consumed = data.cause !== 'pickup';
            if (!consumed && data.tiles[0]) this.pickupSfx.pickedUp(data.tiles[0].itemKey);
            if (this.session.isActive()) {
                for (const tile of data.tiles) {
                    if (tile.own) continue;
                    this.floorSync.claimItem({ x: tile.x, y: tile.y }, tile.itemKey, tile.count, undefined, {
                        consumed,
                        // An ally of ours holds it now, so it was received
                        kept: data.cause === 'pickup' && !data.byWild,
                        holderId: tile.holderId,
                    });
                }
            }
        });

        this.onBus(AppEvents.FLOOR_ADVANCED, () => this.leaveFloorByStairs());

        // A hidden staircase came into view — draw it (gold), in place.
        this.onBus(AppEvents.HIDDEN_STAIRS_REVEALED, data => {
            const sprite = this.objectManager?.placeStairs(data.x, data.y, 'down');
            sprite?.setTint(HIDDEN_STAIRS_TINT);
        });

        // The player took it: the NEXT build is the treasure room OR the
        // Secret Bazaar, and which one is a pure function of the floor seed
        // (doc 30 §1.3.2) so a party cannot disagree about it. Rides the
        // same stairs vote as the real staircase so a party detours as one
        // (the proposal carries the destination — see maybeStartStairsVote).
        this.onBus(AppEvents.HIDDEN_STAIRS_TAKEN, () =>
            this.leaveByDetour(hiddenStairsDestination(this.detourSeed())));

        // The Key turned (doc 30 §1.3.3) — the chamber behind the seal is
        // the next build. Same latch, same vote, same one-floor detour.
        this.onBus(AppEvents.SEALED_STAIRS_TAKEN, () => this.leaveByDetour('chamber'));

        // Rest (doc 05 §4 extension): park the run on the expedition board
        // and head home. Loot from the floors already left stays IN the
        // parked run; what was gained on this one stays behind (below,
        // `floor-gains.ts`), unlike an SOS freeze, which keeps it all.
        this.onBus(AppEvents.SUSPEND_RUN, async () => {
            if (!this.run.isActive()) return;
            if (this.run.isTutorial?.()) {
                this.leaveDebugRun();
                return;
            }
            // You cannot Rest mid-bout: parking a dojo fight would write run
            // state (forbidden) and would let a losing fighter walk out and
            // come back at full HP, which is the one thing a belt must mean
            // you did not do. Leaving the mat forfeits — same door, no save.
            if (this.run.sparring()) {
                this.leaveSparArena();
                return;
            }
            // A seeded run never parks (doc 87 §4.1): Rest gives the attempt
            // up, which ends it as a walk-out (`finishSeededRun`). The ground
            // menu asked first. Reason first, then stop, as the dojo's below.
            if (this.run.isSeeded?.()) {
                this.dungeonTurnStore.setEndReason('escape');
                this.turnEngine?.stop();
                return;
            }
            if (this.run.isDojo()) {
                this.dojoWalkedOut = true;
                // Same order the engine's own defeat uses: set the reason,
                // THEN stop — stopping first would leave the fight running
                // under the defeat screen, so a forfeit could be un-forfeited
                // by fighting on and winning.
                this.dungeonTurnStore.setEndReason('defeat');
                this.turnEngine?.stop();
                return;
            }
            // Kecleon collects his wares before you park the run (doc 30
            // §1.3): the quicksave carries the bag but not the unpaid
            // ledger, so a Rest with held goods would hand them over free.
            // He takes them back rather than calling it theft — you never
            // left the floor.
            if (this.dungeonTurnStore.unpaidItems().length > 0) {
                putBackShopItems(this.dungeonTurnStore, this.dungeonState);
                this.dungeonTurnStore.addMessage('dungeon.log.shop.reclaimed');
            }
            void this.persistLeader().catch(
                this.crashReports.reportRejection('dungeon/persist-leader'),
            );
            // A Rest walks the team home, and leaving a dungeon frees every
            // stuck item (owner, 2026-12-04; doc 30 §1.4): the parked bag
            // and the team's held items alike.
            this.dungeonTurnStore.cleanseStickyItems();
            // A client's box goes back to its floor first, also one a frozen
            // run brought back, which is no gain of this floor's.
            await DungeonScene.treasures(this).giveBack();
            // Save & leave keeps nothing the team gained on THIS floor
            // (owner ruling 2026-12-09/10, `floor-gains.ts`): the resume
            // rerolls the floor's items and Kecleon's wares, so a found,
            // bought or stolen item parked here could be farmed. The bag
            // goes back to the floor's arrival, less what was used, and a
            // found item handed to a teammate to hold leaves its slot.
            const gains = dropFloorGains(
                this.dungeonTurnStore.floorArrivalItems(),
                this.dungeonTurnStore.inventory(),
                DungeonScene.teamItemHolders(this),
            );
            if (gains.leftBehind.length > 0) this.dungeonTurnStore.restoreInventory(gains.inventory);
            for (const rosterId of gains.emptyHeldOf) {
                const body = rosterId === this.leaderEntry?.id
                    ? this.playerAdapter
                    : this.entityGrid?.getAllAllies().find(ally => ally.id === bodyIdOf(this.allyRoster, rosterId));
                const dropped = body?.heldItem;
                if (body) {
                    body.heldItem = null;
                    body.heldItemSticky = false;
                }
                if (rosterId === this.leaderEntry?.id) {
                    // RxDB docs are frozen — clone, never mutate in place
                    this.leaderEntry = { ...this.leaderEntry, heldItem: null, heldItemSticky: false };
                }
                // The roster's slot too, the Pit's included: its bodies are
                // copies, but `ITEM_GIVEN` wrote the find to the real member.
                if (dropped && !hasOwnHand(this.pitResumeParty, rosterId)) {
                    await this.saveService.emptyHeldSlot(rosterId, dropped)
                        .catch(this.crashReports.reportRejection('dungeon/rest-floor-gains'));
                }
            }
            // The parked bag holds what never reached the floor host (#6482);
            // `cleanupTurnSystem` below would refund it after the park.
            this.refundUnsentItems();
            const parked = await this.quicksaveRun(undefined, true);
            // From here on the roster says what the team holds, in the copy
            // of the run sent up below too (`parked-hands.ts`).
            await this.saveService.settleParkedHands()
                .catch(this.crashReports.reportRejection('dungeon/settle-parked-hands'));
            await this.saveService.unstickAll()
                .catch(this.crashReports.reportRejection('dungeon/unstick-on-rest'));
            // The one full save upload a Rest adds, and it is this exit's
            // push, not a second one: retried when it does not land, while
            // the parked run stays on this device whatever the cloud does
            // (`SyncService.pushSuspendedRun`, owner 2026-12-09). The parked
            // run rides it (#6247): floor, belly, loot and bag, kept by the
            // server so the next load anywhere can offer to rejoin it.
            const restedDef = this.run.dungeon();
            void this.syncService.pushSuspendedRun(parked && restedDef
                ? {
                    dungeonId: savedRunIdFor(this.run, restedDef),
                    runKey: this.acquisitionRun?.grant?.runKey ?? null,
                    carriedIn: this.carriedInLoadout,
                }
                : undefined);
            this.run.endRun();
            // A Rest on a boss arena fades out from the arena, never its
            // tile map: shutdown retires the painting (see `returnToHub`).
            this.cleanupTurnSystem(false, true);
            this.dungeonTurnStore.endDungeon();
            this.changeScene();
        });

        // Mid-dungeon leader switch (doc 30 §1.5). The guard runs AGAIN here:
        // the menu greyed the row out on the board as it was when the page
        // opened, and an enemy can have stepped in beside us since.
        this.onBus(AppEvents.SWITCH_DUNGEON_LEADER, async ({ allyId }) => {
            const refusal = await switchDungeonLeader(this.leaderSwitchHost(), allyId);
            if (refusal) {
                this.dungeonTurnStore.addMessage(leaderSwitchRefusalKey(refusal));
            }
        });

        // Move linking (doc 30 §1.6): the ground menu asks, the engine owns
        // the flags and re-validates the ask. Arranging a chain costs no
        // turn, so nothing is submitted to the action service here.
        // A partner's links are arranged the same way (owner 2026-12-06):
        // the ask names it, and no name means the leader.
        this.onBus(AppEvents.TOGGLE_MOVE_LINK, ({ index, memberId }) =>
            this.arrangeMoves(memberId, (engine, id) => engine.toggleMoveLink(index, id)));

        // Reordering (owner 2026-12-04): the same split, and free the same way.
        this.onBus(AppEvents.MOVE_MOVE_SLOT, ({ index, step, memberId }) =>
            this.arrangeMoves(memberId, (engine, id) => engine.moveMoveSlot(index, step, id)));

        // Linking any two moves (owner 2026-12-10): a join can reorder.
        this.onBus(AppEvents.LINK_MOVES, ({ first, second, memberId }) =>
            this.arrangeMoves(memberId, (engine, id) => engine.linkMoves(first, second, id)));

        // Called off the prototype rather than as `this.returnToHub()`:
        // loot-return.spec and shop-resume.spec drive this handler with a
        // plain-object scene that carries only what the settlement reads.
        this.onBus(AppEvents.RETURN_TO_HUB, () => {
            this._settlingRun = true;
            return DungeonScene.prototype.returnToHub.call(this).finally(() => {
                this._settlingRun = false;
            });
        });

        // Mission objective events (doc 05 §1)
        // MP non-host damage sync (doc 10 §2): on a puppet client every local
        // enemy-damage event is player-originated (attacks, throws — enemy
        // AI, status and weather ticks are host-side), so report it all for
        // the host to apply to the authoritative copy.
        this.onBus(AppEvents.ENTITY_DAMAGED, data => {
            // Ghosts use the ordered hit on every client, including the host.
            if (!data.entityId.startsWith('peer-')) {
                this.showDamageNumber(data.entityId, data.damage, data.visualDelayMs ?? 0);
            }
            // Swinging at the shopkeeper is its own kind of robbery (EoS):
            // he stops minding the counter and the brothers come running.
            // Only for a hit WE resolved: a replicated one was reported as an
            // assault by whoever did resolve it (the attacker, or the floor
            // host's `strikeResolved`), and a second report here would name
            // the wrong thief and print the line twice. Nor for the blast of
            // a trap nobody could see (owner 2026-12-24); one the player
            // could see still counts.
            if (
                BALANCE.kecleonAggro.onDamage &&
                !data.replicated &&
                !data.hiddenTrap &&
                data.damage > 0 &&
                this.shopkeeper?.isPassive &&
                data.entityId === this.shopkeeper.id
            ) {
                this.dungeonTurnStore.addMessage('dungeon.log.shop.thief');
                EventBus.emit(AppEvents.KECLEON_THEFT, { value: 0 });
            }
            if (
                this.session.isActive() &&
                !this.floorSync.isHosting() &&
                !data.replicated &&
                data.damage > 0 &&
                isReplicatedEnemyId(data.entityId)
            ) {
                this.floorSync.reportEnemyDamage(data.entityId, data.damage);
            }
            if (
                this.session.isActive() &&
                !data.replicated &&
                data.damage > 0 &&
                data.entityId.startsWith('escort-')
            ) {
                if (this.floorSync.isHosting()) {
                    const escort = this.entityGrid?.getAllAllies().find(ally => ally.id === data.entityId);
                    // Enemy attacks are replayed from their exact ReplicatedHit
                    // payload. Sending escortHpSet here would arrive first and
                    // make a puppet subtract the same hit twice. The host emits
                    // the absolute clamp after enemyActed has been broadcast.
                    if (escort && this.dungeonTurnStore.phase() !== 'enemy') {
                        this.lastEnemyHpSync.set(data.entityId, escort.stats.hp);
                        this.floorSync.hostSetEscortHp(data.entityId, escort.stats.hp);
                    }
                } else {
                    this.floorSync.reportEscortDamage(data.entityId, data.damage);
                }
            }
        });

        this.onBus(AppEvents.ENTITY_DEFEATED, data => {
            // A shiny knocked out stays gone after a resume (owner 2026-12-19)
            this.noteShinyKnockedOut(data.entityId, data.defeatedBy === this.playerAdapter?.id);
            // Enemy lifecycle sync (doc 10 §2): our sim's KO is first-claim
            // arbitrated by the host so the enemy dies on every screen
            if (this.session.isActive() && isReplicatedEnemyId(data.entityId)) {
                // Our own kill already paid us through the engine's local
                // award — the ordered echo and any later snapshot must not
                // pay for it twice.
                this.creditedDefeats.add(data.entityId);
                // Did the TEAM earn this one? A trap, a Destiny Bond, one
                // enemy's Explosion taking another with it — none of those
                // pay a solo player either, and the party's EXP fan-out
                // hangs off this flag, so it must not pay one here.
                const byPlayer = this.wasPlayerKill(data.defeatedBy);
                // The sequenced floor outbox retains this report until the
                // host's ordered delivery watermark acknowledges it.
                this.floorSync.reportEnemyDefeated(data.entityId, byPlayer);
            }
            // Its line lands with the hit that caused it: an area move's
            // later target prints after its own hit (doc 07 §3.5).
            const say = (...line: [key: string, params?: LogParams]) =>
                this.turnEngine ? this.turnEngine.addLocalMessage(...line) : this.dungeonTurnStore.addMessage(...line);
            if (data.entityId.startsWith('escort-')) {
                if (!this.session.isActive()) {
                    this.sayEscortFallen(data.entityId, say);
                } else if (this.floorSync.isHosting()) {
                    this.sayEscortFallen(data.entityId, say);
                    // An enemy attack's ordered hit packet comes first; its
                    // onEnemyActed callback follows with the HP clamp and KO.
                    if (this.dungeonTurnStore.phase() !== 'enemy') {
                        this.floorSync.hostDefeatEscort(data.entityId);
                    }
                }
                return;
            }
            if (!data.entityId.startsWith('outlaw-')) return;
            const missionId = data.entityId.slice('outlaw-'.length);
            // A bodyguard job's attacker is no outlaw: it has its own line.
            if (!this.guardJob(missionId)) say('dungeon.log.mission.outlaw-defeated');
            this.settleOutlawDefeat(missionId);
        });

        this.onBus(AppEvents.MISSION_CLIENT_REACHED, data => {
            if (!data.satisfied) return;
            if (this.session.isActive()) {
                DungeonScene.jobs(this).clientReached(data.missionId);
                this.floorSync.reportMissionCompleted(data.missionId);
                return;
            }
            this.settleMissionCompletion(data.missionId);
        });

        // Unpaid wares left the shop (doc 30 §1.3). Our own client turns the
        // brothers hostile immediately — the thief should never get a quiet
        // floor while an intent round-trips — and in a party the intent goes
        // out so the HOST spawns one authoritative posse for everyone.
        this.onBus(AppEvents.KECLEON_THEFT, data => {
            // A theft committed as the run ENDS (Escape Orb, the run-end
            // catch-all) is bookkeeping, not a fight: the rank penalty still
            // lands, but there is nobody left on the floor to hunt and the
            // hub's own BGM is two frames away.
            if (this.dungeonTurnStore.endReason() !== null) {
                if (this.session.isActive()) {
                    this.floorSync.reportKecleonTheft(data.value > 0 ? 'unpaid' : 'assault');
                }
                this.dungeonTurnStore.setShopHostile(true);
                return;
            }
            if (this.session.isActive()) {
                this.floorSync.reportKecleonTheft(data.value > 0 ? 'unpaid' : 'assault');
                // The host's own theft is ordered back to it through
                // shopTurnedHostile, so only a puppet acts locally here.
                if (this.floorSync.isHosting()) return;
                void this.turnShopHostile();
                return;
            }
            void this.turnShopHostile();
        });

        this.onBus(AppEvents.MONSTER_HOUSE_TRIGGERED, () => {
            // Presentation runs on EVERY client (doc 30 §1.7) — the flash
            // and ambush track announce the house to host and puppets alike.
            this.beginMonsterHouseAmbush();
            // Host/solo pours the wave; MP puppets receive the spawns via
            // the enemyReinforced replication path instead
            if (!this.session.isActive() || this.floorSync.isHosting()) {
                void this.springMonsterHouse();
            }
        });

        // The turn system owns no camera; apply its flashes with the
        // player's reduced-motion preference here.
        this.onBus(AppEvents.SCREEN_FLASH, data => this.flashCamera(data.preset));

        this.onBus(AppEvents.PEER_ATTACK_HIT, data => this.reportPeerHit(data));

        this.onBus(AppEvents.PEER_ITEM_HIT, data => this.onPeerItemHit(data));

        this.onBus(AppEvents.PEER_REVIVE_REQUEST, data => {
            // A Reviver Seed was spent on a fallen teammate from the bag's
            // picker or thrown onto their tile (doc 10 §5). The item handler
            // took it out of the bag and said so in the log; the intent and
            // the refund are ours, because only the scene can reach the host.
            //
            // The local pre-checks below refuse the ones the host would: a
            // body that is already up (or never was, on our copy of the
            // shared state), a seed we have already spent on this body, and
            // OUR OWN KO — a downed player takes no actions, and the host
            // drops their intents rather than answering them, so a spend
            // there would never get its refusal event back.
            if (
                !this.session.isActive() ||
                !this.floorSync.isDownedShared(data.peerId) ||
                this.floorSync.isSelfDowned() ||
                this.revivesSent.has(data.peerId)
            ) {
                this.putSeedBack(data.peerId, data.itemKey);
                return;
            }
            this.sendTeammateRevive(data.peerId, data.itemKey);
        });

        this.onBus(AppEvents.ITEM_PICKED_UP, data => this.onItemPickedUp(data));

        this.onBus(AppEvents.PLAY_ANIMATION, data => {
            if (!this.player?.sprite) return;
            if (data.direction)
                (this.player as any).animationDriver?.setDirection?.(data.direction);
            this.player.useMove(data.animationName);
        });

        // One handler for the app's single move-VFX channel; the scene owns
        // only the anchor (see playParticleEvent).
        this.onBus(AppEvents.PLAY_PARTICLE, data => {
            const sprite = this.player?.sprite;
            if (!sprite) return;
            const center = sprite.getCenter();
            void playParticleEvent(
                this,
                this.particleLoader,
                data,
                { x: center.x, y: center.y },
                {
                    // Probes assert on what RENDERED, not what was requested
                    onResolved: (requested, keys, usedFallback) =>
                        this.testApi.noteParticleResolved(requested, keys, usedFallback),
                },
            );
        });

        // Beams (doc 30 §3.3). Tile geometry only, exactly like the peer VFX
        // replay — an observer renders a teammate's beam from the event
        // alone, with no dependency on our sprites existing on their client.
        this.onBus(AppEvents.PLAY_BEAM, data => {
            // Optional geometry (A5): no `to` anchors on our own player, no
            // `from` means the column shaft above it — resolveBeamGeometry
            // is the one place those rules live.
            const geometry = resolveBeamGeometry(data, () => this.player?.currentGridPosition);
            if (!geometry) return;
            void this.beamRenderer.play(this, geometry.from, geometry.to, data.key, {
                fps: data.fps,
                holdMs: data.holdMs,
                flashFrame: data.flashFrame,
            });
        });
    }

    /**
     * RETURN_TO_HUB: the run is over, settle it and leave. Spar and dojo
     * bouts exit by their own doors; an expedition pays out (or loses) its
     * money, loot and missions, parks or clears its run, shows the results
     * and changes scene. The arithmetic lives in `expedition-settlement.ts`;
     * every write and await here is in the order the save depends on.
     */
    private async returnToHub(): Promise<void> {
        // endRun clears tutorial mode before scene shutdown; late duplicate
        // events must not fall through into ordinary expedition settlement.
        if (this.tutorialTerminal?.skipped || (this.tutorialReturn && !this.run.isActive())) return;
        if (this.run.isTutorial?.()) {
            const controller = this.tutorialCoachAbort;
            if (!controller || controller.signal.aborted || !this.run.isActive()) return;
            const seed = this.run.runSeed();
            // Duplicate return events join this visit's one additive settlement.
            if (this.tutorialReturn?.controller === controller && this.tutorialReturn.seed === seed) {
                await this.tutorialReturn.promise;
                return;
            }
            const terminal = this.tutorialTerminal ??= new TutorialSkipTerminal();
            if (terminal.pending) await terminal.wait();
            if (terminal.skipped || this.tutorialCoachAbort !== controller || controller.signal.aborted) return;
            // Only this synchronous winner may start ordinary additive credits.
            if (!terminal.claimNormal() && !this.tutorialFoundReturn) return;
            this.tutorialFoundReturn = false;
            const promise = this.settleTutorialReturn(controller, seed);
            this.tutorialReturn = { controller, seed, promise };
            await promise;
            return;
        }
        if (this.run.sparring()) {
            this.leaveSparArena();
            return;
        }
        // A dojo bout leaves by its own door: none of the expedition
        // settlement below applies to it (no money, no RP, no clear
        // record, no loot, no parked run), and running any of it would
        // be exactly the write the mode exists to forbid.
        const dojoBout = this.run.dojoBout();
        if (dojoBout) {
            await this.finishDojoBout(dojoBout);
            return;
        }
        // A seeded run settles nothing for the same reason (doc 87 §4.1).
        // Its Egg still walked (doc 91 §2.2: every dungeon counts).
        if (this.run.isSeeded?.()) {
            await this.eggWalk?.flush().catch(this.crashReports.reportRejection('dungeon/egg-walk'));
            await this.finishSeededRun();
            return;
        }
        const rescueVisit = this.rescueVisit;
        const rescueSeed = this.run.runSeed();
        // The Egg's steps are written as the run ends (doc 91 §2.2), and
        // before the settlement moves the bag that carried it. The visit is
        // taken first: one replaced during the write is not this return's.
        if (this.eggWalk) {
            await this.eggWalk.flush().catch(this.crashReports.reportRejection('dungeon/egg-walk'));
            if (this.rescueVisit !== rescueVisit || this.run.runSeed() !== rescueSeed) return;
        }
        while (this.pendingRescueCompletions?.size) {
            await Promise.all(this.pendingRescueCompletions.values());
            if (this.rescueVisit !== rescueVisit || this.run.runSeed() !== rescueSeed) return;
        }
        void this.persistLeader().catch(
            this.crashReports.reportRejection('dungeon/persist-leader'),
        );
        const def = this.run.dungeon();
        // A raid the wind kicked the team out of settles as a walk-out, never
        // with the faint penalty (`isRaidKick`, owner dec7 2026-12-06). A
        // Rest (Save & leave) never reaches here: it parks the run whole.
        const raidKick = isRaidKick(
            this.dungeonTurnStore.endReason(),
            this.dungeonTurnStore.endCause(),
            () => this.run.isRaid(),
        );
        const endReason = raidKick ? 'escape' : this.dungeonTurnStore.endReason();
        // Settle held wares before an SOS can snapshot the run. A rescued
        // team still carries the theft into its eventual live exit; an
        // abandoned collapse remains exempt from the rank penalty below.
        commitShopTheft(this.dungeonTurnStore, (key, params) =>
            this.dungeonTurnStore.addMessage(key, params),
        );
        // Items whose intents never reached the floor host come back BEFORE
        // the bag is read (#6482): `cleanupTurnSystem` would refund them
        // too, but only after the settlement had banked the bag without them.
        this.refundUnsentItems();
        // A client's box leaves the bag before the bag is read too (#7152):
        // a live exit carries it out, which completes its job, and one held
        // for an absent owner is nobody's here to bring home.
        const treasures = DungeonScene.treasures(this);
        const treasuresSettled = endReason === 'defeat' ? treasures.giveBack('helped') : treasures.leftFloor(true);
        // Stacks fold back into saved rows here (doc 30 §1.4): the bag
        // that walked out as slots is stored as "how many, how many of
        // them stuck".
        let inventory = collapseStacks(this.dungeonTurnStore.inventory());
        // The settlement answers for the run bag from here: home, the bank
        // or a frozen run. A carry still held is not returned twice.
        this.carriedBagCustody?.release();
        let runFrozen = false;
        // End-of-run credits, filled by the branches below and shown
        // BEFORE the hub transition so it never races the hub's own
        // dialog queue (expedition board, story cutscenes)
        const results = initialExpeditionResults(def, this.run.isPit(), this.nameText);
        if (raidKick) results.headingKey = RAID_KICK_HEADING_KEY;
        // However the run ended: read before the run is over and forgets them (doc 105 §8)
        if (BALANCE.rescueShortcuts.enabled) results.floorsSkipped = this.run.floorsSkipped();
        // Left on a finished request's Leave: a live exit, so the bag and
        // the run's Poké come home as from an Escape Orb, under its own words.
        if (this.leftAfterRequest && endReason === 'escape') {
            results.headingKey = 'story.results.heading.request-done';
            results.subheadingKey = 'story.results.subheading.request-done';
        }
        this.leftAfterRequest = false;
        // "How the dungeon was cleared": party end-state, captured
        // BEFORE cleanupTurnSystem tears the entities down
        results.party = this.collectPartySummary();
        // What a run pays once per SAVE is paid here with its own receipt,
        // before the clear is recorded: a page that closes in between resumes
        // a run that still owes the rest of it. What it pays once per RUN
        // goes under the mark that the run is over (`settleRunBag`, below).
        // The boss's story reward rode in the run money (owner 2026-12-06:
        // first clear only, `boss-story-reward.ts`). A story run records no
        // clear, so this flag is its only record. A run that never built its
        // boss floor paid none.
        const storyReward = Math.min(this.bossFloorController?.storyRewardPaid ?? 0, this.dungeonTurnStore.runMoney());
        let storyPaid = 0;
        if (def && endReason !== 'defeat' && storyReward > 0) {
            results.storyReward = storyReward;
            // Not paid here, it stays in the run money and is banked with it
            await this.saveService.claimStoryReward(bossRewardPaidFlag(def.id), storyReward, 0)
                .then(() => { storyPaid = storyReward; })
                .catch(this.crashReports.reportRejection('dungeon/boss-reward-paid'));
        }
        let clearPay = 0;
        let clearRecorded: Promise<void> | undefined;
        if (def && endReason === 'clear') {
            // Revisit status must be read BEFORE the clear is recorded
            const revisit = this.progress.isCleared(def.id);
            // A raid def wears the SOURCE dungeon's id and index (that's
            // how it borrows the tileset and spawn table), so none of the
            // story-progress bookkeeping may run for one: it would mark
            // Sky Tower cleared and pay its first-clear rewards every
            // time someone ran the Rayquaza raid. Raids have exactly one
            // reward, and it is the legendary.
            // A story run (doc 68 §1.2, the back-lanes chase) is no registry
            // dungeon either: its own id, no clear to record and no
            // first-clear ceremony. Its one reward is the story beat.
            const isRaid = this.run.isRaid() || this.run.isStoryRun?.() === true;
            if (!revisit && !isRaid) {
                results.firstClear = true;
                // First clear grants a little RP (doc 04) — ceremony in the hub
                const rp = firstClearRp(this.run.dl());
                await this.saveService.claimStoryReward(firstClearRpPaidFlag(def.id), 0, rp)
                    .then(award => { if (award.claimed) results.rpEarned = rp; })
                    .catch(this.crashReports.reportRejection('dungeon/first-clear-rp'));
                // …plus the first-clear item (doc 03 §1 victory rewards)
                const clearReward = firstClearItem(this.run.dl(), def.index);
                results.clearItem = clearReward;
                await this.grants.grant({
                    id: `clear:${def.id}`,
                    itemId: clearReward.itemId,
                    qty: clearReward.qty,
                    source: 'clear',
                });
            }
            if (!isRaid) {
                // Clear AND re-evaluate the web (doc 21 §2): a clear is
                // the commonest reason a gate flips, and the results
                // dialog is one keypress from the gate that shows it.
                //
                // The run ref rides along for the unlock audit ledger
                // (owner 2026-09-21): a clear with no run behind it is one
                // of the shapes the server's check names, and this is the
                // only place that knows which run won it.
                //
                // `party` is the run's latch, not a read of `peers()`: a
                // guest may clear a dungeon their own save has not opened,
                // and still did when the link dropped before the boss fell.
                // A solo run leaves it out, which the contract reads as solo.
                clearRecorded = this.progression.recordClear(def, {
                    dungeonId: def.id,
                    floor: this.dungeonTurnStore.floorNumber(),
                    seed: String(this.run.runSeed()),
                    ...(this.run.partyRun() ? { party: true } : {}),
                }).catch(this.crashReports.reportRejection('dungeon/record-clear'));
            }
            // Every clear, a raid's and a story run's too, brings the green
            // Kecleon counter a small free food delivery (owner 2026-12-04,
            // `food-restock.ts`). The run seed seeds it and makes a second
            // write for this run a no-op.
            void this.townRecords
                .recordFoodRestock(this.run.runSeed())
                .catch(this.crashReports.reportRejection('dungeon/food-restock'));
            // A full clear moves Jirachi's Week (owner 2026-12-06, #5705):
            // the next day plays on the next game day or after a clear,
            // whichever comes first. Every clear counts, a raid's, a story
            // run's, a repeat's and one made in someone else's party (doc 68
            // §3.8), but not the Pit, which has no end. This branch is the
            // only place a full clear is known. Awaited (it never throws) so
            // the square entered next already sees the stamp.
            if (!this.run.isPit()) {
                const generation = this.db.saveGeneration, account = this.auth.accountVersion;
                await this.storyDirector.recordFullClear(
                    () => this.db.saveGeneration === generation && this.auth.accountVersion === account,
                );
            }
            // Victory rewards (doc 03 §1): money scales with dungeon level
            clearPay = clearMoney(this.run.dl());
            // Boss drop (doc 03 §1): EVERY boss defeat pays out a
            // consumable — repeatable, unlike the first-clear item
            // Both victory items go through the grant ledger and are
            // AWAITED (2026-09-12): this is a teardown on its way to the
            // results dialog, so it is not a place a make-room panel may
            // open — the rows are written here and delivered at the next
            // safe point (hub entry). Awaited rather than voided because
            // the whole value of the ledger is that the row exists
            // before the scene changes under it.
            if (!this.run.isPit()) {
                if (!this.bossFloor.bossPassedWithoutFight) {
                    // A seed only on the boss's first defeat (owner
                    // 2026-11-04). A raid or story run (`isRaid` above)
                    // pays no first-clear rewards, so it is never one.
                    const bossDrop = bossDropItem(this.run.dl(), gameplayRng(), !revisit && !isRaid);
                    results.bossDrop = bossDrop;
                    // Repeatable, so the run seed is what makes it once-per-run
                    // rather than once-ever (the boss stands on the last floor).
                    await this.grants.grant({
                        id: `boss:${def.id}:${this.run.runSeed()}`,
                        itemId: bossDrop.itemId,
                        qty: bossDrop.qty,
                        source: 'boss',
                    });
                }
                // The biome haul (doc 53 §2.1): crafting materials themed
                // on where the run went. Its own stream off the run seed,
                // never `gameplayRng`, so it cannot move the boss drop above
                // or any floor. Every co-op member rolls the same haul into
                // their own save, with a personal unknown-recipe roll;
                // nothing is sent. Once per run per
                // material, like the boss drop.
                const runSeed = this.run.runSeed();
                const known = await this.crafting.load();
                // Floors walked, not the floor's number: a shortcut's are not (doc 105 §8)
                const floors = this.run.floorsWalked(this.dungeonTurnStore.floorNumber());
                const haul = haulFor(def.themeTags, floors, runSeed, def.id, known);
                results.haul = haul.materials;
                if (haul.scroll) {
                    const learned = await this.crafting.learn([haul.scroll]);
                    results.haulScroll = learned[0];
                }
                for (const entry of haul.materials) {
                    await this.grants.grant({
                        id: haulGrantId(def.id, runSeed, entry.itemId),
                        itemId: entry.itemId,
                        qty: entry.qty,
                        source: 'haul',
                    });
                }
            }
            if (isRaid) {
                await this.bossFloor.maybeClaimRaidReward(def);
            } else if (
                // A plain boss asks on a revisit only; a shiny one on this
                // player's first clear too, since the next run rolls a new
                // coat (owner 2026-12-23, doc 03 §2). In a group boss only
                // the shiny ones ask, on either. A Pit trial pays its
                // shiny itself (`handlePitBossVictory`).
                (revisit || this.bossFloor.guardianShiny) &&
                !this.run.isPit() &&
                !this.bossFloor.bossPassedWithoutFight
            ) {
                await this.bossFloor.maybeRecruitBoss(def);
            }
        } else if (endReason === 'defeat') {
            // The player may post an SOS and freeze the run instead — to
            // the board signed in, as a shareable CODE otherwise (doc 16
            // tier 3).
            // No pit rescues: rescuers can't reconstruct level-5 copies.
            // No raid rescues either: the job would name the dungeon the
            // raid borrowed its skin from, sending rescuers to a normal
            // expedition that has no downed team in it.
            // No dojo rescues: a bout is not a place anyone can be sent
            // to, and its def is not in the registry — nothing on the
            // other side could name the mat, let alone rebuild it.
            runFrozen =
                def && !this.run.isPit() && !this.run.isRaid() && !this.run.isDojo() && !this.run.isTutorial?.() && !this.run.isStoryRun?.()
                    ? await this.maybePostRescue(def)
                    : false;
            results.outcome = runFrozen ? 'sos' : 'collapse';
            if (runFrozen) {
                await treasures.frozen();
            } else {
                // The client's box is lost whole, before the bag's own cut
                if (treasures.carrying) {
                    await treasures.giveBack();
                    inventory = collapseStacks(this.dungeonTurnStore.inventory());
                }
                // Collapse loses a fraction of carried items (doc 03 §4)
                const loss = applyCollapseItemLoss(inventory);
                inventory = loss.inventory;
                results.lootLostQty = loss.lostQty;
                // A carried Egg goes like any item (doc 91 §2.4, Q1 B), named on its own line.
                if (loss.eggLost) results.eggLost = true;
            }
        }
        // A final collapse loses the quest item and its evidence. SOS
        // freezes retain both in the parked run for the eventual exit.
        if (endReason === 'defeat' && !runFrozen) {
            for (const { doc, mission } of this.activeMissions) {
                if (
                    doc?.status === 'accepted' &&
                    mission.type === 'find-item' &&
                    this.foundMissionItems?.has(mission.id)
                ) {
                    await this.saveService.updateMissionProgress(mission.id, { found: false });
                }
            }
        }
        // find-item missions complete on ANY exit except a collapse (doc
        // 05 §1) — awaited so the credits below see the final statuses.
        // Plan-item evidence may survive a parked run, but the collapse
        // branch above removes it before another attempt can inherit it.
        // A treasure hunt was settled above, by the box and not the mark.
        await treasuresSettled;
        if (endReason !== 'defeat') {
            const fresh = await this.saveService.getMissions();
            for (const { doc, mission } of this.activeMissions) {
                if (mission.type !== 'find-item' || doc?.status !== 'accepted' || isTreasureHunt(mission)) continue;
                if (
                    this.foundMissionItems?.has(mission.id) ||
                    fresh.find(m => m.id === mission.id)?.progress['found']
                ) {
                    await this.saveService.completeMission(mission.id, { found: true });
                }
            }
        }
        // Shared callbacks can arrive while ordinary clear loot is being settled.
        while (this.pendingRescueCompletions?.size) {
            await Promise.all(this.pendingRescueCompletions.values());
            if (this.rescueVisit !== rescueVisit || this.run.runSeed() !== rescueSeed) return;
        }
        // Mission credits: whatever this run's carried missions finished
        const carriedIds = new Set(
            this.activeMissions.filter(({ doc }) => doc).map(({ doc }) => doc!.id),
        );
        const missionDocs = await this.saveService.getMissions();
        Object.assign(results, missionCredits(missionDocs, carriedIds));
        this.activeMissions = [];
        this.foundMissionItems?.clear();
        this.settledMissionItemClaims?.clear();
        for (const sprite of this.missionClientSprites.values()) sprite.destroy();
        this.missionClientSprites.clear();
        this.missionClientTiles?.clear();
        const stolenValue = this.dungeonTurnStore.shopTheftValue();
        // A collapse is its own punishment: the haul is gone with the
        // team, so there is nothing to have got away with.
        if (stolenValue > 0 && endReason !== 'defeat') results.stolenValue = stolenValue;
        // Run-locked money settles with the run: credited on a live
        // exit, LOST with the collapse (it was carried), frozen runs
        // keep it in the quicksave for the rescue
        const runMoney = this.dungeonTurnStore.runMoney();
        if (!runFrozen) {
            if (endReason === 'defeat') results.moneyLost += runMoney;
            else results.moneyEarned = clearPay + runMoney;
        }
        const pay = {
            money: endReason === 'defeat' ? 0 : clearPay + runMoney - storyPaid,
            stolenValue: results.stolenValue ?? 0,
        };
        // Once the run is marked as over nothing can record its clear again
        await clearRecorded;
        if (runFrozen) {
            // Awaiting rescue: loot stays in the frozen run, not the bag.
            // It is still in the dungeon, so it keeps its stickiness until
            // that run's own exit.
        } else {
            // Leaving the dungeon frees every stuck item (owner, 2026-12-04;
            // doc 30 §1.4), whatever the way out: a clear, an escape or a
            // collapse. The held items are freed with the save below.
            inventory = unstickReturnedRows(inventory);
            // Only THIS activity's parked run — others stay on the board.
            // Must match the id quicksaveRun parked under, or the run state
            // outlives the run and blocks the next entry. With an id, the
            // parked run is marked as over before the bag moves and is gone
            // with the last of it (`SaveService.settleRunBag`): a page that
            // closes on the way finishes the return, and never resumes. The
            // run's Poké, a theft's rank points and a collapse's share of the
            // purse go under the same mark, each once.
            // The Pit's team as it ended: what a copy with no roster member
            // holds goes to storage with this (`parked-hands.ts`).
            const pitTeam = this.run.isPit() ? this.pitPartyToSave(false) : {};
            const parkedId = this.run.isPit() ? PIT_ID : this.run.isRaid() ? RAID_ID : def?.id;
            const settle = async (to: 'bag' | 'storage') => {
                if (parkedId === undefined) {
                    if (to === 'storage') results.moneyLost += await this.applyCollapsePenalty();
                    else await this.saveService.earnMoney(pay.money);
                    if (pay.stolenValue > 0) results.rpLost = await this.saveService.penalizeRp(shopTheftRpPenalty(pay.stolenValue));
                    return null;
                }
                const settled = await this.saveService.settleRunBag({
                    dungeonId: parkedId,
                    runSeed: this.run.runSeed(),
                    floorNumber: this.dungeonTurnStore.floorNumber(),
                    belly: this.dungeonTurnStore.belly(),
                    ...pitTeam,
                }, inventory, { to, round: this.runLootRound, pay });
                results.moneyLost += settled.moneyLost;
                if (pay.stolenValue > 0) results.rpLost = settled.rpLost;
                return settled;
            };
            if (endReason === 'defeat') {
                // A collapse doesn't hand the haul back: what survived the
                // loss cut is banked, not carried (anti-duplication rule).
                if (!(await settle('storage'))) {
                    for (const entry of inventory) {
                        await this.saveService.bankToStorage(entry.itemId, entry.qty);
                    }
                }
                results.lootBanked = withItems(inventory, ownHandItems(pitTeam));
            } else {
                // Walked out alive: the bag you carried in comes home as a
                // BAG (2026-07-28). Entering moves the home bag into the
                // run, so banking it all to storage emptied the player's
                // bag on every clear. Only the overspill goes to storage.
                // The run keys the overflow grants: a haul repeats where a
                // mission reward does not, so without it a second
                // expedition's surplus would collide with the first's. Its
                // seed alone would not do: a seed can be played again.
                const split = (await settle('bag')) ?? await this.saveService.returnLootToBag(
                    inventory,
                    runLootKey('run', this.run.runSeed(), this.runLootRound),
                );
                results.lootBanked = split.toBag;
                results.lootStored = split.toStorage;
                results.lootOwed = split.owed;
            }
        }
        // Nothing comes home stuck (owner, 2026-12-04): the team's held
        // items, and any stuck count the save still holds from before this
        // rule. A frozen run's own bag is untouched (see above). A failed
        // write is reported, never a reason to withhold the results.
        await this.saveService.unstickAll()
            .catch(this.crashReports.reportRejection('dungeon/unstick-on-exit'));
        // Checkpoint sync (doc 09 §2) — validated no-op until login lands
        void this.syncService.pushSnapshot();
        this.run.endRun();
        // The boss arena's painting stays up behind the results and through
        // the fade out (owner playtest 2026-11-29: Zapdos's "Dungeon
        // cleared!" opened over the arena's bare tile map, which the
        // painting had hidden since the floor was built). Retiring it here
        // put those tiles back on screen for the rest of the visit; the
        // scene's shutdown retires it now, after the last frame is drawn.
        this.cleanupTurnSystem(false, true);
        // A story scene's own heading over its clear (the Act 4 farewell,
        // `KeeperSceneSpec.results`), solo and in a party alike: every
        // client that played the scene asked for it.
        const storyHeading = this.bossFloorController?.resultsHeading;
        if (results.outcome === 'clear' && storyHeading) {
            results.headingKey = storyHeading.headingKey;
            if (storyHeading.subheadingKey) results.subheadingKey = storyHeading.subheadingKey;
        }
        // Who joined and can be registered is read while the results are up,
        // and offered once they are closed (doc 28 §3.1.17).
        const registering = BALANCE.recruitReceipts ? this.registerList.prepare() : Promise.resolve(false);
        const registerNext = signal(false);
        void registering.then(offered => registerNext.set(offered));
        const ref = this.dialogService.open<
            ExpeditionResultsDialogComponent,
            ExpeditionResultsData
        >(ExpeditionResultsDialogComponent, { data: { ...results, registerNext }, ...STORY_DIALOG_BACKDROP });
        // Every write of the settlement has landed and its results are up.
        this._settlingRun = false;
        await firstValueFrom(ref.closed);
        // Not read in time: the town opens it.
        if (await within(registering, BALANCE.registerListWaitMs, false)) await this.registerList.offer();
        this.changeScene();
    }

    /**
     * Rebuild the scene's base-coat manager cache for a new visit.
     *
     * The map is rebuilt, not added to. The scene instance outlives a visit
     * (transitions keep it registered), so entries from the last run are
     * still in here — and eviction may since have destroyed the ones the
     * loader service owned, which `initialize()` would then read an
     * already-removed manifest through. Ours go back to Phaser first; the
     * service's are re-fetched on demand. Behind the debug-tools gate the prototype
     * roster is prefetched into it again.
     */
    private resetSpriteCache(): void {
        for (const owned of this.ownedManagers) owned.destroy();
        this.ownedManagers = [];
        this.pokemonManagers.clear();
        if (this.debugTools.canUseDevTools()) this.preloadDebugRoster();
    }

    /**
     * Prefetch base-coat manifests for the prototype species list
     * (`availablePokemon`), so the P selector and the free-roam enemy pool
     * swap instantly. Debug-tools gate only: no player can reach either, and a
     * production floor build used to queue all ten manifests for nothing.
     * The leader never depends on it — `loadInitialLeader` asks the loader
     * for anything this did not build.
     *
     * Scoped to the combatant set: these are only ever initialised by
     * becoming the leader (or a leader swap), and an unscoped one would
     * quietly load the full 35-animation manifest out from under
     * leaderAnimations() for exactly these species.
     */
    private preloadDebugRoster(): void {
        for (const cfg of availablePokemon) {
            const mgr = new PokemonSpriteManager(this, cfg.id, {
                resolveUrl: r => this.assetService.getAssetUrl(r),
                animations: DUNGEON_ACTOR_ANIMATIONS,
            });
            mgr.preloadManifest();
            this.ownedManagers.push(mgr);
            this.pokemonManagers.set(cfg.id, mgr);
        }
    }

    /**
     * The floor-1 leader's manager: the prefetched base coat when
     * `preloadDebugRoster` built one, otherwise (every production run, and
     * any non-base coat) a fresh load through `PokemonLoaderService`.
     * Undefined only when that load fails, and the driver then draws the
     * fallback sprite.
     */
    private async loadInitialLeader(
        variant: SpriteVariant,
        baseCoat: boolean,
    ): Promise<PokemonSpriteManager | undefined> {
        const spriteId = drawnSpriteId(this.currentPokemonId);
        const prefetched = baseCoat ? this.pokemonManagers.get(spriteId) : undefined;
        if (prefetched) {
            try {
                await prefetched.initialize();
                // The preloaded manager carries the generic combatant scope, not
                // this leader's moves — widen it in place rather than asking the
                // loader for a second, wider manager the sprites aren't bound to.
                await prefetched.loadAnimations(this.leaderAnimations());
            } catch {
                /* manifest 404: the manager reports it (`fault()`), the driver falls back */
            }
            return prefetched;
        }
        const leaderName =
            this.leaderEntry?.species ??
            availablePokemon.find(p => p.id === this.currentPokemonId)?.name ??
            'Bulbasaur';
        const loaded = await this.pokemonLoader.loadPokemon(this, spriteId, leaderName, {
            ...variant,
            animations: this.leaderAnimations(),
        });
        if (loaded && baseCoat) this.pokemonManagers.set(spriteId, loaded);
        return loaded;
    }

    /**
     * A Dev tools button pressed while this floor is up (or its hotkey):
     * `nextFloor` (N), `bossFloor` (G), `generator` (ESC), `spriteViewer`
     * (V) and `defeatAll` (no hotkey). Behind the developer gate; resolves
     * to why it did nothing, or null when it acted.
     *
     * `defeatAll` alone also acts on a Team Log scene ledger replay
     * (`StoryDevStateService.replaying`): a boss scene replays "on its arena
     * without a fight", so the replay presses it on the leader's first turn
     * and the real outro plays. The run is on a throwaway save the replay
     * puts back whole, so the win and its clear never reach the player's.
     */
    devAction(action: DungeonDevAction): DungeonDevRefusal | null {
        const replayWin = action === 'defeatAll' && this.parkedSave.replaying();
        if (!replayWin && !this.debugTools.canUseDevTools()) return 'gate';
        switch (action) {
            case 'nextFloor':
            case 'bossFloor': {
                if (!this.run.isActive()) return 'no-run';
                if (this.run.onBossFloor()) return 'boss-floor';
                if (action === 'nextFloor') {
                    void this.performFloorAdvance();
                    return null;
                }
                // Land like the legit path: stairs on the LAST regular
                // floor — enterBossFloor's advanceFloor() then puts the
                // arena at floors+1, same as playing through
                const def = this.run.dungeon();
                if (def) this.dungeonTurnStore.jumpToFloor(def.floors);
                void this.bossFloor.enterBossFloor();
                return null;
            }
            case 'generator':
                this.openDungeonGenerator();
                return null;
            case 'spriteViewer':
                this.openSpriteViewerHere();
                return null;
            case 'defeatAll':
                return this.defeatAllHere();
        }
    }

    /**
     * Dev tools → Dungeon → "Defeat every enemy on this floor" (R79). In a
     * party only the floor's host may press it: the host owns every enemy,
     * so its defeats replicate as ordinary kills, while a guest's would be
     * a local desync. It acts on the leader's open prompt only, the one
     * moment no strike or enemy turn is in flight.
     *
     * A boss fought in phases is felled whole, every forme in turn, its
     * forme-change lines only with the Boss phase scenes switch on
     * (`BossFloor.resolveWholeFightForDev`, owner playtest 2026-11-29).
     */
    private defeatAllHere(): DungeonDevRefusal | null {
        const engine = this.turnEngine;
        if (!this.run.isActive() || !engine) return 'no-run';
        if (this.session.isActive() && !this.floorSync.isHosting()) return 'party-guest';
        if (engine.getPhase() !== 'player' || !engine.playerPromptOpen()) return 'not-your-turn';
        if (engine.debugDefeatTargets().length === 0) return 'no-enemies';
        void this.bossFloor
            .resolveWholeFightForDev(this.debugTools.isOn('bossPhaseScenes'), next => engine.debugDefeatAllEnemies({ next }))
            .catch(this.crashReports.reportRejection('dungeon/dev-defeat-all'));
        return null;
    }

    private openDungeonGenerator(): void {
        this.dialogService.open(
            DialogDungeonGeneratorComponent,
            { data: { dungeon: this.dungeonGenerationResult } },
            // Legacy screen-space dialog: sized in real px, pre-dates the
            // canvas-follow zoom — scaling pushes it off-screen
            { scaled: false },
        );
    }

    /**
     * The sprite viewer (Dev tools → Pokémon), the one sprite tool: the old
     * `?debug` Pokémon picker it replaced swapped the leader, played
     * animations and particles on it and changed the tileset, and the
     * viewer's "Use as leader" and its live panel do each of those now.
     */
    private openSpriteViewerHere(): void {
        void openSpriteViewer(this.dialogService, this.debugTools);
    }

    /**
     * The sprite viewer's swap for a species with a spot pattern: the seed is
     * part of the coat, so it is loaded as one (`devLeaderCoat`) and the
     * leader is rebuilt even when it already is that species.
     */
    private async swapSpottedLeader(pokemonId: string, variantId: string, seed: number | null): Promise<void> {
        const coat: SpriteVariant = { variantId, ...(seed === null ? {} : { spots: seed }) };
        if (pokemonId === this.currentPokemonId && spriteVariantKey(coat) === this.leaderCoatKey) return;
        this.devLeaderCoat = { pokemonId, coat };
        await this.rebuildLeaderSprite(pokemonId);
    }

    private async switchPokemon(pokemonId: string): Promise<void> {
        if (pokemonId === this.currentPokemonId) return;
        await this.rebuildLeaderSprite(pokemonId);
    }

    /**
     * Rebuild the input-driven sprite as `pokemonId` and re-stage the floor
     * around it. This is the dungeon's counterpart to the hub's
     * `refreshLeaderSprite`, and the three invariants a leader change has to
     * leave behind all fall out of it: the new `DungeonPlayer` IS the input
     * target, `followLeader()` re-points the camera at its sprite (the old
     * one is destroyed), and `initTurnSystem` re-syncs the entity snapshot the
     * HUD reads.
     *
     * `at` moves the rebuilt leader to another tile — a leader SWITCH takes
     * over where the promoted ally was standing, whereas the debug species
     * swap stays put.
     *
     * `captureCarry` is false when the caller has already snapshotted and
     * RE-KEYED the party (see `leaderSwitchHost`): re-capturing there would
     * overwrite the promoted member's carry with the old leader's.
     */
    private async rebuildLeaderSprite(
        pokemonId: string,
        opts: { at?: GridPosition; captureCarry?: boolean } = {},
    ): Promise<void> {
        // Mid-run swaps (leader switch, selector) must keep the run: carry the
        // adapter's live stats/moves and re-init with freshEntry=false, or
        // startDungeon() wipes floor/belly/inventory back to a B1F fresh entry
        const midRun = this.dungeonTurnStore.dungeonActive();
        if (midRun) this.handEscortToParty(true);
        if (midRun && this.session.isActive()) this.floorSync.hostCarryEscorts();
        if (midRun && opts.captureCarry !== false) this.captureCarryOver();

        // Same reason the enemies are carried below: the floor did not
        // change, so its clock must not restart (doc 30 §1.3). Without this
        // a leader swap was a free 1000 turns.
        if (midRun) this.turnsOnFloorCarry = this.turnEngine?.getTurnsOnFloor();

        // Mid-fight swap: carry the surviving enemies so the rebuild doesn't
        // reset the floor. Bosses keep their own carry (they respawn from the
        // arena definition); everything else is restored verbatim.
        if (midRun && this.turnEngine) {
            const live = this.turnEngine.getAllEnemies();
            if (this.run.onBossFloor()) {
                this.bossCarry = live
                    .filter(e => e.id.startsWith('boss-'))
                    .map(e => ({ id: e.id, position: { ...e.position }, hp: e.stats.hp }));
            } else {
                this.enemyCarry = captureEnemyCarry(live);
            }
        }

        // The decoys standing on the board (Substitute, Decoy Maker). They
        // are on neither roster, so no carry above holds them, and the
        // teardown below destroys them with every other body.
        const decoys = midRun ? standingDecoys(this.entityGrid) : [];

        // A leader swap keeps the same floor, its painting, its carpet and
        // its mission staging (`cleanupTurnSystem`'s `sameFloor`).
        this.cleanupTurnSystem(true, true, midRun);

        const startX = opts.at?.x ?? this.player?.currentGridPosition.x ?? 0;
        const startY = opts.at?.y ?? this.player?.currentGridPosition.y ?? 0;

        // The promoted leader's own coat. The two caches below hold base
        // coats only, so anything else goes straight to the loader.
        const variant = this.leaderSpriteVariant(pokemonId);
        const baseCoat = spriteVariantKey(variant) === '';

        // The caches and the load go by what it is drawn as, never by who it is.
        const spriteId = drawnSpriteId(pokemonId);

        // 1) try scene cache
        let newManager = baseCoat ? this.pokemonManagers.get(spriteId) : undefined;

        // 2) try loader cache (lazy-loaded by dialog)
        if (!newManager && baseCoat) {
            const loaded = this.pokemonLoader.getLoadedPokemon(spriteId);
            if (loaded?.manager) {
                newManager = loaded.manager;
                if (newManager instanceof PokemonSpriteManager) {
                    this.pokemonManagers.set(spriteId, newManager);
                }
            }
        }

        // 3) last resort: create & load fresh. The turn system is already
        // torn down, so a failed load must still rebuild the leader — with
        // the fallback sprite — or the run is left with no one to control.
        const cfg = newManager ? undefined : allPokemonList.find(p => p.id === pokemonId);
        if (cfg) {
            // The roster leader's own species name, as `loadInitialLeader`
            // passes: the loader reads a sprite form off the name when the
            // coat names none, and a dex list's name for the number is not
            // the Pokémon the player has (Decidueye vs Decidueye-Hisui).
            const name = leaderSpeciesName(this.leaderEntry, pokemonId) ?? cfg.name;
            newManager = await this.pokemonLoader.loadPokemon(this, spriteId, name, {
                ...variant,
                animations: this.leaderAnimations(),
            });
            if (newManager && baseCoat) this.pokemonManagers.set(spriteId, newManager);
        }

        if (newManager && !newManager.getCurrentVariant()) {
            await newManager.initialize().catch(() => undefined);
        }

        this.player?.destroy();
        this.currentPokemonId = pokemonId;
        this.holdLeaderSprite(newManager, variant);
        this.spawnLeader(startX, startY);
        this.followLeader();

        // Re-initialize turn system with new player
        await this.initTurnSystem(startX, startY, !midRun, midRun);
        // The board's decoys back on their tiles, with the HP they had left.
        if (decoys.length > 0 && this.turnEngine) this.syncDecoys(decoys);
    }

    /**
     * What a held Wait watches (`RestWatch`): the leader's HP, hits and
     * statuses, and the foes in view. A calm shopkeeper coming into view is
     * not an enemy appearing.
     */
    private restWatch(): RestWatch {
        const leader = this.playerAdapter;
        return {
            hp: leader?.stats.hp ?? 0,
            maxHp: leader?.stats.maxHp ?? 0,
            hits: this.player?.hitsTaken ?? 0,
            statuses: (leader?.statuses ?? []).map(status => status.type),
            visibleFoes: this.visibleEnemies()
                .filter(foe => !isCalmShopkeeper(foe))
                .map(foe => foe.id),
        };
    }

    /** Which shiny foes have been heard, and seen, on this floor (`shiny-sighting.ts`). */
    private readonly shinySightings = new ShinySightings();

    /** When the shiny sound last started (`this.time.now`), for `chimeShiny`. */
    private shinyChimedAt = -Infinity;

    /**
     * Each frame: a shiny foe (a wild one or a boss) the leader can see for
     * the first time on this floor gets its cue. "Can see" is
     * `visibleEnemies()`, Z-targeting's own rule, so the line never names a
     * Pokémon you could not have targeted. Only asked while an unseen shiny
     * is on the floor at all, and only at the leader's prompt: never under
     * the floor card's hold or a cutscene, where nobody would see the
     * sparkle. A shiny that walks into view on the enemies' turn is announced
     * the moment the prompt comes back. A boss is held until its intro is
     * over (`bossIntroDone`), so a shiny guardian is announced as the fight
     * opens, not under its own cutscene or the plain intro's story box. A mini
     * boss of the Pit has no intro.
     *
     * A wild shiny the leader cannot see yet is heard instead, the first
     * frame it is on the floor (owner 2026-12-25, `hearShinies`).
     */
    private watchShinySightings(): void {
        if (!this.player || !this.turnEngine) return;
        const onBoard = this.boardEnemies();
        if (!this.shinySightings.anyUnseen(onBoard)) return;
        if (!this.turnEngine.playerAcceptsActions()) return;
        const revealed = this.visibleEnemies().filter(foe => foe.isBoss !== true || this.bossIntroDone || isPitMiniBossId(foe.id));
        for (const shiny of this.shinySightings.sight(revealed)) {
            this.announceShinySighting(shiny);
        }
        this.hearShinies(onBoard);
    }

    /**
     * The wild shinies that just came to be on this floor, out of the
     * leader's sight: the sound and one line, however many came at once.
     * Neither says who or where. One already in view had its first sight
     * this same frame, so it is only recorded. In a party each client hears
     * the shiny flag its floor already has from the host; nothing is sent. A
     * reload of the floor stays quiet about the ones the page before it cued
     * (`shiny-heard-record.ts`).
     */
    private hearShinies(onBoard: readonly EnemyEntity[]): void {
        const onFloor = this.shinySightings.hear(onBoard);
        if (onFloor.length === 0) return;
        const fresh = recordShiniesHeard(
            { runSeed: this.run.runSeed(), coatSalt: this.run.coatSalt(), floor: this.dungeonTurnStore.floorNumber() },
            onFloor.map(shinyHeardName),
        );
        if (!onFloor.some(foe => fresh.includes(shinyHeardName(foe)) && !this.shinySightings.hasSeen(foe.id))) return;
        this.dungeonTurnStore.addMessage('dungeon.log.floor.shiny-nearby');
        this.chimeShiny();
    }

    /** The shiny sound, unless it is still ringing: a shiny heard and then seen in one moment chimes once. */
    private chimeShiny(): void {
        const now = this.time.now;
        if (now - this.shinyChimedAt < SHINY_SIGHTING_SFX.lengthMs) return;
        this.shinyChimedAt = now;
        void this.battleSfx.play(SHINY_SIGHTING_SFX.key, { volume: SHINY_SIGHTING_SFX.volume });
    }

    /**
     * The cue itself: local presentation only (nothing on the wire; every
     * client cues off its own leader). The log line and the sound are the
     * same in any view; the sparkle is the 2D floor's, still under reduced
     * motion.
     */
    private announceShinySighting(shiny: EnemyEntity): void {
        this.dungeonTurnStore.addMessage('dungeon.log.floor.shiny-sighted', { name: who(shiny) });
        this.chimeShiny();
        void playShinySparkle(
            this,
            () => (shiny.stats.hp > 0 ? shiny.cinematicTarget() : null),
            prefersReducedMotion(),
        );
    }

    /**
     * The living enemies on the board, off the engine: solo, `this.enemies`
     * is the list the floor began with once one of them has been knocked out
     * (the engine makes a new one), so a later spawn is missing from it.
     */
    private boardEnemies(): EnemyEntity[] {
        return (this.turnEngine?.getAllEnemies() ?? []) as EnemyEntity[];
    }

    /** The enemies the leader can see: Z-targeting's rule, and what stops a click walk. */
    private visibleEnemies(): EnemyEntity[] {
        const player = this.player;
        if (!player) return [];
        const playerPos = player.currentGridPosition;
        const deps = {
            isWalkable: (pos: GridPosition) => {
                const tile = this.dungeonRenderer?.getDataManager().getTileAt(pos.x, pos.y);
                return !!tile && tile.type !== 0;
            },
            roomIndexAt: (pos: GridPosition) => this.roomIndexAt(pos),
            area: this.turnEngine?.visibleArea(playerPos) ?? null,
        };
        return this.boardEnemies()
            .filter(e => !e.isAlly)
            .filter(e => canTarget(playerPos, e.position, deps));
    }

    // ─── the walk-up prompt (owner 2026-12-02, `dungeon-talk-prompt.ts`) ───

    /**
     * Once per visit, beside the click walk: the `!` over each client and
     * keeper, the clickable `[E] Talk to …` near one, and the Talk key. The
     * key is heard through Phaser's keyboard, which hands it over on the
     * next game step, so a walk it starts is not the one the click walk's
     * own "any key stops a walk" listener just canceled.
     *
     * The staircase under the leader is a spot too (#5511 part 2): `[E] Use
     * the stairs` asks its question again. The same frame keeps the ground
     * menu's Stairs row in step (`DungeonActionService.stairsHere`), and the
     * row reaches `offerStairsHere` through the service. Its Fish row is kept
     * the same way (`DungeonFishingSpotService.here`).
     */
    private installTalkPrompt(reducedMotion: boolean): void {
        this.talkPrompt?.destroy();
        const prompt = new WalkUpPrompt(this, {
            promptText: label => {
                const buttons = this.inputBindings.buttonsFor(INPUT_ACTIONS.DUNGEON_TALK);
                // No pad button by default: Ⓐ facing them is the pad's Talk.
                return this.inputDevice.worldPrompt(
                    label,
                    this.inputBindings.keysFor(INPUT_ACTIONS.DUNGEON_TALK),
                    buttons.length > 0 ? buttons : [LibGamepadButton.A],
                );
            },
            onUse: spot => (isStairsSpot(spot.key) ? this.offerStairsHere() : this.talkToTarget(spot.key)),
            announce: spot => void this.talkAnnouncer.announce(spot.label, 'polite'),
            depth: 60,
            reducedMotion,
        });
        this.talkPrompt = prompt;
        this.dungeonActionService.setStairsOffer(() => this.offerStairsHere());
        const known = this.pointerWalkHost().floor;
        const reach = dungeonTalkReach(at => known.isKnown(at.x, at.y));
        this.onFrame('update', () => {
            if (this.talkPrompt !== prompt) return;
            const pos = this.player?.currentGridPosition;
            const stairsHere = this.stairsAskable();
            this.dungeonActionService.setStairsHere(stairsHere);
            this.fishingSpot.setHere(this.floorFishing.hereNow());
            const hidden = !this.player || !this.run.isActive() || !!this.bossFloor.bossScene ||
                this.isDungeonInputCaptured();
            const label = (species: string) => this.trans.instant('story.town.talkTo', { name: species }) as string;
            const spots = hidden ? [] : this.talkTargets().map(target => talkSpot(target, label(target.species)));
            // On the engine's tile, so the reach (0) waits for the sprite to
            // land there; beside a teammate on the exit, on the stairs (reach 1).
            const stairs = !hidden && stairsHere ? this.turnEngine?.stairsOffer() : null;
            if (stairs) {
                spots.push(stairsSpot(stairs.at, this.trans.instant('dungeon.hud.stairs_prompt') as string, stairs.beside));
            }
            prompt.update(pos ? { x: tileToWorld(pos.x), y: tileToWorld(pos.y) } : null, spots, reach, hidden);
        });
        this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
            if (this.talkPrompt !== prompt || event.repeat || this.isDungeonInputCaptured()) return;
            if (this.inputBindings.actionFor(event, [INPUT_ACTIONS.DUNGEON_TALK]) !== INPUT_ACTIONS.DUNGEON_TALK) return;
            prompt.use();
        });
    }

    /**
     * Would the staircase under the leader ask its question now (#5511 part
     * 2)? A live floor that is not a boss's scene or a cutscene, a leader
     * not already waiting on the stairs (or down, or watching), and a
     * staircase the engine would ask about (`stairsOfferHere`: not a sealed
     * one without a Key, and in a party also the exit beside the leader
     * with a teammate standing on it). Input capture is the walk-up prompt's
     * own rule, not this one: the ground menu's row is read while the menu
     * is open.
     */
    private stairsAskable(): boolean {
        const engine = this.turnEngine;
        if (!engine || !this.player || !this.run.isActive() || this.bossFloor.bossScene || this.cutsceneActive) return false;
        if (this.waitingAtStairs || engine.mpFloorDone?.()) return false;
        return engine.stairsOfferHere() !== null;
    }

    /**
     * Ask the staircase's question again from where the leader stands: the
     * walk-up prompt (E, a press on it, Ⓐ at nobody) and the ground menu's
     * Stairs row, which closed itself first. No turn is spent; the engine
     * refuses anywhere but the leader's own prompt.
     */
    private offerStairsHere(): void {
        if (!this.stairsAskable() || this.dialogService.hasOpenDialogs()) return;
        void this.turnEngine?.offerStairs().catch(this.crashReports.reportRejection('dungeon/stairs'));
    }

    /** Everyone on this floor who talks when walked up to: mission clients and bazaar keepers. */
    private talkTargets(): DungeonTalkTarget[] {
        const targets: DungeonTalkTarget[] = [];
        for (const [missionId, at] of this.missionClientTiles) {
            const client = this.dungeonState?.getTileStateAt(at.x, at.y)?.hasMissionClient;
            if (client?.missionId === missionId) targets.push({ key: `client:${missionId}`, at, species: client.species });
        }
        for (const stall of this.bazaarStalls) {
            targets.push({ key: `bazaar:${stall.kind}`, at: { x: stall.x, y: stall.y }, species: stall.species });
        }
        return targets;
    }

    /** Talk (the key, or a press on the prompt): from beside them, talk; from farther, walk the last step. */
    private talkToTarget(key: string): void {
        const target = this.talkTargets().find(entry => entry.key === key);
        const player = this.player;
        const pos = player?.currentGridPosition;
        if (!target || !player || !pos || this.isDungeonInputCaptured()) return;
        if (talkMove(pos, target.at) === 'walk') {
            this.pointerWalk?.walkBeside(target.at);
            return;
        }
        player.faceToward(deltaToDir(target.at.x - pos.x, target.at.y - pos.y));
        void this.turnEngine?.talkTo(target.at).catch(this.crashReports.reportRejection('dungeon/talk'));
    }

    /**
     * `DungeonPlayer.talkInstead`: an attack press (Ⓐ, Space, the touch
     * deck's A) facing a client or a keeper talks to them, and so does one
     * at nobody while the prompt names somebody, which is what the prompt's
     * `[Ⓐ]` promises from two tiles away. A body on the faced tile (a foe,
     * a teammate) still takes the swing.
     */
    private talkFacing(facing: Direction8): boolean {
        const pos = this.player?.currentGridPosition;
        if (!pos || !this.turnEngine) return false;
        const target = facedTarget(pos, facing, this.talkTargets());
        if (target) {
            void this.turnEngine.talkTo(target.at).catch(this.crashReports.reportRejection('dungeon/talk'));
            return true;
        }
        const prompted = this.talkPrompt?.prompted;
        if (!prompted) return false;
        const delta = dirToDelta(facing);
        const faced = { x: pos.x + delta.x, y: pos.y + delta.y };
        // Beside the exit with a teammate on it, Ⓐ at that teammate is the
        // prompt's `[Ⓐ] Use the stairs`, not a swing at them.
        const stairs = isStairsSpot(prompted.key) ? this.turnEngine.stairsOffer() : null;
        const facingStairs = stairs?.beside === true && stairs.at.x === faced.x && stairs.at.y === faced.y;
        const body = this.entityGrid?.getAt(faced);
        if (body && body !== this.playerAdapter && !facingStairs) return false;
        // On the stairs the prompt's `[Ⓐ] Use the stairs` is the pad's way to
        // ask again, as its `[Ⓐ] Talk to …` is for a client.
        if (isStairsSpot(prompted.key)) this.offerStairsHere();
        else this.talkToTarget(prompted.key);
        return true;
    }

    /** What the click walk asks of the floor (`DungeonPointerWalk`). */
    private pointerWalkHost(): PointerWalkHost {
        let explored: { tiles: readonly string[]; keys: Set<string> } | null = null;
        const tile = (x: number, y: number) => this.dungeonState?.getTileStateAt(x, y);
        return {
            blockedBy: () => {
                if (!this.player || !this.run.isActive() || this.cutsceneActive || this.bossFloor.bossScene) return 'floor';
                return this.isDungeonInputCaptured() ? 'menu' : null;
            },
            floor: {
                isKnown: (x, y) => {
                    const tiles = this.dungeonTurnStore.exploredTiles();
                    if (explored?.tiles !== tiles) explored = { tiles, keys: new Set(tiles) };
                    return explored.keys.has(`${x},${y}`);
                },
                knownTrapAt: (x, y) => tile(x, y)?.hasTrap?.revealed === true,
                isStairs: (x, y) => {
                    const stairs = tile(x, y)?.hasStairs;
                    return !!stairs && (!stairs.hidden || stairs.seen);
                },
                occupantAt: (x, y) => {
                    // Somebody you only talk to: a click walks up beside them
                    // (and the step beside them starts the talk).
                    if (tile(x, y)?.hasMissionClient || tile(x, y)?.hasBazaarStall) return true;
                    const body = this.entityGrid?.getAt({ x, y });
                    if (!body || body === this.playerAdapter || body.isPlayer) return false;
                    // An enemy the leader cannot see is nobody to walk up to.
                    const foe = this.enemies.find(e => e === body);
                    return !foe || foe.isAlly || this.visibleEnemies().includes(foe);
                },
            },
            snapshot: () => ({
                visibleEnemyIds: this.visibleEnemies().map(e => e.id),
                leaderHp: this.dungeonTurnStore.playerEntity()?.stats.hp ?? 0,
                pickupTally: pickupTally(this.dungeonTurnStore.inventory(), this.dungeonTurnStore.runMoney()),
                // The sprite's tile, not the engine's: a landed step is heard
                // here before the engine has committed it.
                onStairs: (() => {
                    const at = this.player?.currentGridPosition;
                    return !!at && !!tile(at.x, at.y)?.hasStairs;
                })(),
                knownTraps: this.dungeonTurnStore.minimapTraps().length,
                bellyWarning: bellyWarningLevel(this.dungeonTurnStore.belly()),
            }),
            levelUpDismissible: () => this.dungeonTurnStore.levelUpDismissible(),
        };
    }

    /**
     * Start the walk the minimap asked for (`DungeonTurnStore.requestMapWalk`),
     * one frame after the ask. Input counts as captured while an ask waits
     * (`isDungeonInputCaptured`), so through that frame the leader's own pad
     * poll takes the Ⓐ that picked the tile as held and never swings with it.
     */
    private takeMapWalk(): void {
        const request = this.dungeonTurnStore.mapWalkRequest();
        if (!request) return;
        if (request !== this.mapWalkSeen) {
            this.mapWalkSeen = request;
            return;
        }
        this.dungeonTurnStore.takeMapWalkRequest();
        this.pointerWalk?.walkToMapTile({ x: request.x, y: request.y });
    }

    /** The minimap ask `takeMapWalk` has held for a frame. */
    private mapWalkSeen: MapWalkRequest | null = null;

    private isDungeonInputCaptured(): boolean {
        return this.cutsceneActive || this.floorEntry.card() !== null ||
            this.dungeonTurnStore.mapWalkRequest() !== null ||
            this.dungeonTurnStore.groundMenuOpen() ||
            this.dungeonTurnStore.moveWheelOpen() ||
            this.dungeonTurnStore.hudFocusActive() ||
            this.tutorialSpeaking ||
            this.dialogService.hasOpenDialogs() ||
            this.chat.inputCaptured();
    }

    /** Authored floor and coach belong to this scene visit, never a worker singleton. */
    private tutorialTerminal?: TutorialSkipTerminal;
    private tutorialTerminalRun?: string;
    private tutorialFoundReturn = false;
    private disposeTutorialSkip?: () => void;
    private tutorialVisitActive?: () => boolean;

    /** Snapshot only the paused, actually owned tutorial bodies; never quest rewards. */
    private captureTutorialSkip(): TutorialSkipSettlement {
        if (!this.run.isActive() || !this.run.isTutorial() || !this.leaderEntry || !this.playerAdapter || !this.turnEngine)
            throw new Error('Tutorial bodies are not ready');
        const members: TutorialSkipSettlement['members'] = [{
            id: this.leaderEntry.id, level: bankedLevel(this.playerAdapter.stats), xp: this.playerAdapter.stats.xp ?? 0,
            moves: [...this.playerAdapter.moves], pp: this.turnEngine.getPpSnapshot(this.playerAdapter.id),
            moveLinks: this.turnEngine.getMoveLinks(),
        }];
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            if (!this.allyRoster.has(ally.id)) throw new Error('Tutorial ally has no owned roster entry');
            members.push({ id: memberIdOf(this.allyRoster, ally.id), level: bankedLevel(ally.stats), xp: ally.stats.xp ?? 0,
                moves: [...ally.moves], pp: this.turnEngine.getPpSnapshot(ally.id),
                moveLinks: this.turnEngine.getMoveLinks(ally.id) });
        }
        return { id: crypto.randomUUID(), runInstanceId: this.run.runInstanceId(),
            money: this.dungeonTurnStore.runMoney(), members,
            // A skip leaves the dungeon too, so the goods come home unstuck
            // (doc 30 §1.4); the held items are freed when the skip settles.
            goods: unstickReturnedRows(collapseStacks(this.dungeonTurnStore.inventory())),
        };
    }

    private registerTutorialSkip(): void {
        this.disposeTutorialSkip?.(); this.disposeTutorialSkip = undefined;
        if (!this.run.isTutorial?.() || !this.run.isActive()) {
            this.tutorialTerminal = undefined; this.tutorialTerminalRun = undefined;
            this.tutorialVisitActive = undefined; this.tutorialFoundReturn = false;
            return;
        }
        const runId = this.run.runInstanceId(), player = this.player, engine = this.turnEngine, adapter = this.playerAdapter;
        if (!player || !engine || !adapter) return;
        if (this.tutorialTerminalRun !== runId) {
            this.tutorialTerminalRun = runId; this.tutorialTerminal = new TutorialSkipTerminal(); this.tutorialFoundReturn = false;
        }
        const terminal = this.tutorialTerminal!;
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const ownsVisit = () => this.tutorialTerminal === terminal && this.player === player && (terminal.skipped ? !this.run.isActive() : this.turnEngine === engine && this.playerAdapter === adapter && this.run.runInstanceId() === runId && this.run.isTutorial()) &&
            this.scene.isActive() && this.db.saveGeneration === generation && this.auth.accountVersion === account &&
            this.auth.isSignedIn() === signedIn;
        const current = () => ownsVisit() && !(this.session.isActive() && this.session.hasCompany());
        this.tutorialVisitActive = current;
        const eligible = () => current() && terminal.available && this.run.isActive() && this.run.isTutorial() &&
            this.run.runInstanceId() === runId && !this.tutorialChildFound;
        let wasLocked = false, wasCutscene = false, prepared = false;
        let releasePrompt: (() => void) | undefined;
        const freeze = () => {
            if (!prepared) { wasLocked = player.turnLocked; wasCutscene = this.cutsceneActive; prepared = true; }
            // An already-open prompt is held immediately below; preserving
            // its original physical lock lets release resume that exact wait.
            if (!adapter.promptOpen) player.turnLocked = true;
            this.cutsceneActive = true;
        };
        this.disposeTutorialSkip = this.tutorialSkip.register({ scene: this, isActive: current, eligible,
            prepare: signal => {
                if (!eligible() || signal.aborted) return Promise.resolve(false);
                freeze();
                return new Promise<boolean>(resolve => {
                    const finish = (result: boolean) => {
                        stopChecking(); signal.removeEventListener('abort', abort); resolve(result);
                    };
                    const abort = () => finish(false);
                    const check = () => {
                        if (!eligible() || signal.aborted) { finish(false); return; }
                        // `phase` alone includes automatic sleep/charging/movement.
                        // Coach/memory dialogues run independently of the engine.
                        if (adapter.promptOpen && this.dungeonTurnStore.phase() === 'player') {
                            releasePrompt = adapter.holdPrompt();
                            if (releasePrompt) finish(true);
                        }
                    };
                    const stopChecking = this.onFrame('update', check); signal.addEventListener('abort', abort, { once: true }); check();
                });
            },
            admit: () => {
                if (!eligible() || !adapter.promptOpen || this.dungeonTurnStore.phase() !== 'player') return false;
                releasePrompt ??= adapter.holdPrompt();
                if (!releasePrompt || !terminal.claimSkip()) return false;
                freeze(); return true;
            },
            capture: () => this.captureTutorialSkip(),
            restore: () => {
                terminal.restore();
                const held = !!releasePrompt;
                releasePrompt?.(); releasePrompt = undefined;
                if (prepared && ownsVisit()) {
                    // A finished automatic turn may have opened a NEW prompt;
                    // its genuine unlocked state supersedes the old turn lock.
                    if (!held && !adapter.promptOpen) player.turnLocked = wasLocked;
                    this.cutsceneActive = wasCutscene; prepared = false;
                }
            },
            retire: () => {
                const ownsBody = ownsVisit();
                terminal.commitSkip();
                if (!ownsBody) return;
                this.clearTutorialCoach();
                // The captured engine and run cannot keep earning a second haul.
                this.cleanupTurnSystem();
                if (this.run.runInstanceId() === runId && this.run.isTutorial()) this.run.endRun();
                this.dungeonTurnStore.endDungeon();
            },
            routeHome: async () => {
                if (!current()) return;
                const target = await this.ensureCampScene();
                if (current()) this.transitionToKey(target);
            },
        });
    }

    private tutorialPlan: TutorialFloorPlan | null = null;
    private tutorialCoach: TutorialCoach | null = null;
    private tutorialObservedTurn: number | null = null;
    private tutorialSpeaking = false;
    /** Where each item key was last picked up on this tutorial floor: a pickup tip's subject. */
    private tutorialPickupAt: Record<string, GridPosition> = {};
    private tutorialCoachAbort?: AbortController;
    private tutorialMemoryRoom?: TutorialMemoryRoom;
    private tutorialMemoryLayout?: MemoryRoom;
    private tutorialChildFound = false;
    private tutorialReturn?: { controller: AbortController; seed: number; promise: Promise<void> };

    /** Keep earned levels/moves and the haul, without expedition bonuses or losses. */
    private async settleTutorialReturn(controller: AbortController, seed: number): Promise<void> {
        const visitActive = this.tutorialVisitActive;
        const live = () => this.tutorialCoachAbort === controller && !controller.signal.aborted &&
            this.run.isActive() && !!this.run.isTutorial?.() && this.run.runSeed() === seed &&
            (!visitActive || visitActive());
        if (!live()) return;
        const settlement = tutorialSettlement(
            unstickReturnedRows(collapseStacks(this.dungeonTurnStore.inventory())),
            this.dungeonTurnStore.runMoney(),
            this.dungeonTurnStore.endReason(),
        );
        await this.persistLeader(live);
        if (!live()) return;
        await this.saveService.returnLootToBag(settlement.inventory, `tutorial:${seed}`, live);
        if (!live()) return;
        // The way home frees what a Sticky Trap glued on (doc 30 §1.4).
        await this.saveService.unstickAll(live);
        if (!live()) return;
        if (settlement.moneyEarned > 0) await this.saveService.earnMoney(settlement.moneyEarned, live);
        if (!live()) return;
        // The haul is in the save: a beach that owes the plea after this is
        // a faint or an escape, not a reload that lost the floor.
        await this.saveService.setStoryFlag(TUTORIAL_RUN_OPEN_FLAG, false);
        if (!live()) return;
        // Found: the rescue is settled at home, where the family thanks the
        // team and hands over the reward (`PlotScene`), so the plot is
        // granted here and the team walks straight onto it. A grant that did
        // not land sends them by the square, which grants it again and sends
        // them on. Not found (fainted, or left): back to the beach, where the
        // parent asks again.
        const home = this.tutorialChildFound && await this.grantTutorialHome(live);
        if (!live()) return;
        this.run.endRun();
        this.cleanupTurnSystem();
        this.dungeonTurnStore.endDungeon();
        if (home) void this.transitionTo(Scenes.Plot);
        else if (this.tutorialChildFound) this.changeScene();
        else void this.transitionTo(Scenes.BeachIntro);
    }

    /** The tutorial's plot (`HomeDeedsService.grantTutorialPlot`): true once the home is owned. */
    private async grantTutorialHome(live: () => boolean): Promise<boolean> {
        try {
            await this.homeDeeds.grantTutorialPlot(live);
            if (!live()) return false;
            return (await this.saveService.getHomeIfOwned(live))?.tier !== undefined;
        } catch (error) {
            this.crashReports.reportRejection('dungeon/tutorial-plot')(error);
            return false;
        }
    }


    /** End only this visit's coach/dialog; an old continuation cannot unlock a new visit. */
    private clearTutorialCoach(): void {
        this.tutorialMemoryRoom?.destroy();
        this.tutorialMemoryRoom = undefined;
        this.tutorialMemoryLayout = undefined;
        this.tutorialCoachAbort?.abort();
        this.tutorialCoachAbort = undefined;
        this.tutorialCoach = null;
        this.tutorialPlan = null;
        this.tutorialSpeaking = false;
        this.tutorialObservedTurn = null;
        this.tutorialPickupAt = {};
    }

    tutorialState() {
        return { floor: this.builtFloorNumber, childFound: this.tutorialChildFound, plan: this.tutorialPlan, firedTips: this.tutorialCoach?.firedTips() ?? [] };
    }

    /**
     * A round that will not end (Discord 2026-12-24, five minutes): what it
     * is waiting on, on the console and in the crash reports, once a session
     * per await (`captureDegradation` dedupes on the message, which the
     * player's own bug report carries too). Not while the game waits on the
     * player or plays a scene, nor until the page has been on screen for the
     * whole of `roundHoldReportMs`: a background tab draws no frames, so a
     * round it stopped is still open when the player comes back, and ends
     * then. One that is really stuck is reported at the next pass.
     */
    private reportHeldRound(engine: TurnEngine): void {
        if (this.turnEngine !== engine || this.cutsceneActive || this.tutorialSpeaking ||
            this.dialogService.hasOpenDialogs() || pageVisibleForMs() < BALANCE.roundHoldReportMs) return;
        const loop = engine.loopDiagnostics();
        // Labels without the ids after their colon, so one await is one message.
        const held = [loop.stage, ...loop.awaiting].map(({ label }) => label.split(':')[0]).join(' > ');
        console.warn(`[turn] a round is held at ${held}`, loop);
        // As text: the crash report cuts a nested list down to "[Object]".
        const awaiting = loop.awaiting.map(({ label, ms }) => `${label} ${ms}ms`).join(' > ');
        this.crashReports.captureDegradation(
            'dungeon/round-held', `A dungeon round is held at ${held}`, {}, 'warning', { loop, awaiting, clock: this.clockDiagnostics() },
        );
    }

    /**
     * Everything that decides whether the leader gets a prompt, in one read:
     * the engine's loop (`TurnEngine.loopDiagnostics`: its stage and the
     * awaits it is inside), who holds input, the tutorial coach, and the
     * game's own clock. A frame-starved loop runs Phaser time slow, which
     * stretches every Phaser-timed await the round makes. Read through
     * `__pmdTestApi.turnDiagnostics()`; e2e `takeTurn` throws it when the
     * prompt stops coming back. Copies only.
     */
    turnDiagnostics() {
        return {
            engine: this.turnEngine?.loopDiagnostics() ?? null,
            input: {
                ...this.shopCheckoutInputDiagnostics().inputOwners,
                cutscene: this.cutsceneActive, tutorialSpeaking: this.tutorialSpeaking,
                captured: this.isDungeonInputCaptured(),
            },
            walker: this.player?.shopCheckoutInputDiagnostics() ?? null,
            tutorial: this.run.isTutorial?.() ? {
                floor: this.builtFloorNumber, childFound: this.tutorialChildFound,
                firedTips: this.tutorialCoach?.firedTips() ?? [], observedTurn: this.tutorialObservedTurn,
            } : null,
            clock: this.clockDiagnostics(),
            log: this.dungeonTurnStore.messages().slice(-8).map(line => ({ turn: line.turn, key: line.key })),
        };
    }

    /** The game's own clock: whether frames are drawn, and whether the scene's time moves with them. */
    private clockDiagnostics() {
        const loop = this.game.loop;
        return {
            sceneTimeMs: Math.round(this.time.now), timeScale: this.time.timeScale,
            actualFps: Math.round(loop.actualFps), deltaMs: Math.round(loop.delta), inFocus: loop.inFocus,
            scenePaused: this.sys.isPaused(), tweensPaused: this.tweens.paused,
        };
    }

    private async armTutorialMemoryRoom(): Promise<void> {
        const layout = this.tutorialMemoryLayout;
        const controller = this.tutorialCoachAbort;
        const visitActive = this.tutorialVisitActive;
        if (!layout || !controller) return;
        // Face the child, so the partner's tile reads as behind the leader.
        this.player?.face('right');
        const script = await this.buildDungeonStoryScript();
        const live = () => !controller.signal.aborted && this.tutorialCoachAbort === controller &&
            this.run.isActive() && !!this.run.isTutorial?.() && (!visitActive || visitActive());
        if (!live()) return;
        this.cutsceneStage ??= new CutsceneStage(this, this.pokemonLoader);
        this.battleSfx.preload(GRAYPATCH_REVEAL_SFX.key);
        this.tutorialMemoryRoom = new TutorialMemoryRoom({
            scene: this, stage: this.cutsceneStage, script, child: tutorialCast().child,
            revealCue: () => this.playGraypatchReveal(),
            takeMark: at => this.walkLeaderToMark(at),
            say: async lines => {
                if (!live()) return;
                const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
                    data: { ...{ lines, tutorialSkip: this.tutorialSkip.action } }, disableClose: true, ...STORY_DIALOG_BACKDROP,
                });
                const close = () => ref.close();
                controller.signal.addEventListener('abort', close, { once: true });
                try {
                    await firstValueFrom(ref.closed, { defaultValue: undefined });
                } finally {
                    controller.signal.removeEventListener('abort', close);
                }
            },
            onFound: async () => {
                if (!live()) return;
                const terminal = this.tutorialTerminal ??= new TutorialSkipTerminal();
                if (terminal.pending) await terminal.wait();
                if (!live() || !terminal.claimNormal()) return;
                this.tutorialFoundReturn = true;
                const generation = this.db.saveGeneration;
                const found = await this.db.withSaveMutation(generation, live, owned => this.saveService.mutateProfile(current => owned() ? {
                    patch: { storyFlags: { ...current.storyFlags, 'tutorial-child-found': true } }, result: true,
                } : { patch: {}, result: false }));
                if (!found) return;
                if (!live()) return;
                this.tutorialChildFound = true;
                this.dungeonTurnStore.setEndReason('clear');
                await this.returnToHub();
            },
        }, layout);
        await this.tutorialMemoryRoom.start();
    }

    /**
     * The tutorial's two ways of taking the prompt away: the memory room's
     * approach and the coach's tip. Each claims input synchronously
     * (`tutorialSpeaking`) before its first await, so asked as a player
     * phase begins, a due one holds input before the prompt ever opens.
     */
    private pollTutorialMoments(): void {
        void this.pollTutorialMemoryRoom().catch(this.crashReports.reportRejection('dungeon/tutorial-memory'));
        void this.pollTutorialCoach().catch(this.crashReports.reportRejection('dungeon/tutorial-coach'));
    }

    /**
     * The memory room's scripted walk: the leader to `at` (one tile from the
     * child) before the first line, the boss floors' cinematic walk and the
     * same grid resync after it. Only a straight walk across the open room,
     * onto a free tile, from three tiles or nearer; otherwise (a reload left
     * the leader elsewhere, the partner stands there) the leader stays put.
     * Reduce motion stands it there at once.
     */
    private async walkLeaderToMark(at: GridPosition): Promise<GridPosition> {
        const player = this.player;
        const room = this.tutorialMemoryLayout;
        if (!player || !room) return at;
        const from = { ...player.currentGridPosition };
        const far = Math.max(Math.abs(at.x - from.x), Math.abs(at.y - from.y));
        const straight = from.x === at.x || from.y === at.y || Math.abs(at.x - from.x) === Math.abs(at.y - from.y);
        if (far === 0 || far > 3 || !straight) return from;
        const taken = this.entityGrid?.getAt(at);
        const tile = this.dungeonRenderer?.getDataManager().getTileAt(at.x, at.y);
        if (!tile || tile.type === 0 || (taken && taken !== this.playerAdapter)) return from;
        try {
            if (prefersReducedMotion()) {
                player.cinematicStandAt(at.x, at.y, deltaToDir(Math.sign(at.x - from.x), Math.sign(at.y - from.y)));
            } else {
                await player.cinematicWalkTo(at.x, at.y);
            }
        } finally {
            this.resyncPlayerGrid(from);
        }
        return { ...player.currentGridPosition };
    }

    private async pollTutorialMemoryRoom(): Promise<void> {
        const room = this.tutorialMemoryRoom;
        const layout = this.tutorialMemoryLayout;
        const controller = this.tutorialCoachAbort;
        const pos = this.player?.currentGridPosition;
        if (!room || !layout || !controller || controller.signal.aborted || !pos ||
            !this.run.isActive() || this.tutorialSpeaking || this.isDungeonInputCaptured() ||
            this.dungeonTurnStore.phase() !== 'player') return;
        this.tutorialSpeaking = true;
        this.cutsceneActive = true;
        try {
            await room.update(pos);
        } finally {
            if (this.tutorialCoachAbort === controller && !this.tutorialTerminal?.skipped) {
                this.tutorialSpeaking = false;
                this.cutsceneActive = false;
            }
        }
    }

    private applyTutorialFloor(tiles: Tile[][], spawn: GridPosition, seed: number): void {
        this.clearTutorialCoach();
        this.tutorialCoachAbort = new AbortController();
        const stairs = this.dungeonState.getStairLocations()[0];
        this.tutorialPlan = planTutorialFloor(tiles, spawn, stairs, seed, TUTORIAL_FLOOR);
        this.tutorialCoach = new TutorialCoach();
        this.tutorialObservedTurn = null;
        this.tutorialSpeaking = false;
        // PIGO can leave a guaranteed item even at density zero. Retire
        // generated loot before publishing the authored recipe to the renderer.
        this.dungeonState.clearFloorItems();
        for (const { pos, itemId } of this.tutorialPlan.items) {
            this.dungeonState.setItemAt(pos.x, pos.y, itemId);
        }
    }

    private async spawnTutorialEnemies(tiles: Tile[][]): Promise<EnemyEntity[]> {
        this.turnEngine!.setExperienceYieldLevel(BALANCE.tutorialExperienceLevel);
        // Every authored item is the leader's to walk onto: the lesson tips
        // fire on the leader's pickup (TutorialCoach.pickedUp), so a Pickup
        // partner may not take one on entry.
        this.turnEngine!.setFloorEntryPickupDisabled(true);
        // This floor's grid, held across the loads: `this.entityGrid` read
        // after an await may be a teardown's undefined, which the spawner
        // called `getAt` on (PMD-ONLINE-AG). Bodies spawned before the floor
        // went are returned, and the caller's `keepSpawns` destroys them.
        const grid = this.entityGrid!;
        if (this.enemyCarry) {
            const carried = await EnemySpawner.respawnCarried(this, grid, this.pokemonLoader, this.enemyCarry);
            this.enemyCarry = null;
            return carried;
        }
        const enemies: EnemyEntity[] = [];
        for (const { pos, species, level } of this.tutorialPlan?.enemies ?? []) {
            if (this.entityGrid !== grid) break;
            const enemy = await EnemySpawner.spawnEnemyNear(
                this, tiles, grid, this.pokemonLoader,
                [{ id: getPMDSpriteInfo(species).spriteId, name: species }],
                pos, 0, enemies.length, { levelMin: level, levelMax: level },
                undefined,
                // The floor is still being built, no turn waits: a file's whole budget.
                spawnArtDeadline(BALANCE.spriteRequestTimeoutMs),
            );
            if (enemy) {
                grid.add(enemy);
                enemies.push(enemy);
            }
        }
        return enemies;
    }

    private async pollTutorialCoach(): Promise<void> {
        const coach = this.tutorialCoach;
        const player = this.playerAdapter;
        if (!this.run.isTutorial?.() || !this.run.isActive() || !coach || !player || this.tutorialSpeaking ||
            this.dungeonTurnStore.phase() !== 'player') return;
        const turn = this.dungeonTurnStore.turnNumber();
        if (turn === this.tutorialObservedTurn) return;
        this.tutorialObservedTurn = turn;
        const stairs = this.dungeonState.getStairLocations()[0];
        const living = this.enemies.filter(enemy => enemy.stats.hp > 0);
        const facing = DIRECTION_OFFSETS[player.direction];
        const faced = (pos: GridPosition) =>
            pos.x === player.position.x + facing.x && pos.y === player.position.y + facing.y;
        // The nearest living enemy, and between equals one the leader does not face.
        const nearestEnemy = living.reduce<EnemyEntity | null>((best, enemy) => {
            if (!best) return enemy;
            const d = chebyshev(enemy.position, player.position) - chebyshev(best.position, player.position);
            return d < 0 || (d === 0 && faced(best.position) && !faced(enemy.position)) ? enemy : best;
        }, null);
        const snapshot: TutorialSnapshot = {
            turn, leaderLevel: player.stats.level,
            enemiesNear: living.filter(enemy => chebyshev(enemy.position, player.position) <= DANGER_RANGE_TILES).length,
            unfacedEnemyBeside: living.some(enemy => isAdjacent(enemy.position, player.position) && !faced(enemy.position)),
            belly: this.dungeonTurnStore.belly(), bellyMax: this.dungeonTurnStore.maxBelly(),
            hpRatio: player.stats.hp / player.stats.maxHp,
            floor: this.dungeonTurnStore.floorNumber(),
            onStairsRoom: !!stairs && this.roomIndexAt(player.position) === this.roomIndexAt(stairs),
            nearestEnemy: nearestEnemy ? { ...nearestEnemy.position } : null,
            stairs: stairs ? { x: stairs.x, y: stairs.y } : null,
            lastPickupAt: { ...this.tutorialPickupAt },
        };
        coach.observe(snapshot);
        const tip = coach.next();
        if (!tip) return;
        const controller = this.tutorialCoachAbort;
        if (!controller || controller.signal.aborted) return;
        const seed = this.run.runSeed();
        const visitActive = this.tutorialVisitActive;
        const ownsTip = () => !controller.signal.aborted && this.tutorialCoach === coach &&
            this.tutorialCoachAbort === controller && this.run.runSeed() === seed;
        const live = () => ownsTip() && this.run.isActive() && this.run.isTutorial() && (!visitActive || visitActive());
        this.tutorialSpeaking = true;
        let close: (() => void) | undefined;
        let staging: TutorialTipStaging | null = null;
        try {
            const script = await this.buildDungeonStoryScript();
            if (!live()) return;
            const focus = tipFocus(tip, snapshot);
            staging = this.tutorialTipStaging(focus);
            if (staging) {
                await staging.before(focus, live);
                if (!live()) return;
            }
            // The device is read as the line opens, so it names what is in the player's hands now.
            // The wait tip names the player's own Sprint binding, remapped or
            // not; no other tip reads it.
            const { key, params } = tutorialTipLine(
                tip,
                this.inputDevice.device(),
                this.inputDevice.padFamily(),
                tip === 'wait' ? this.sprintBindingForTip() : {},
            );
            const line = script.partner(key, 'Normal', params);
            if (tip === 'journal') line.choice = {
                id: 'tutorial-journal',
                options: [
                    { key: 'keep-going', label: String(this.trans.instant(TUTORIAL_JOURNAL_CHOICE_KEYS['keep-going'])) },
                    { key: 'read', label: String(this.trans.instant(TUTORIAL_JOURNAL_CHOICE_KEYS.read)) },
                ],
            };
            const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData, StoryTextResult>(StoryTextDialogComponent, {
                data: { ...{ lines: [line], tutorialSkip: this.tutorialSkip.action } },
                disableClose: true,
                ...STORY_DIALOG_BACKDROP,
            });
            close = () => ref.close();
            controller.signal.addEventListener('abort', close, { once: true });
            const result = await firstValueFrom(ref.closed, { defaultValue: undefined });
            if (!live()) return;
            if (staging) {
                await staging.after(live);
                if (!live()) return;
            }
            if (tip === 'journal' && result?.['tutorial-journal'] === 'read') {
                await this.journal.openJournal('recruitment');
                if (!live()) return;
            }
        } finally {
            if (close) controller.signal.removeEventListener('abort', close);
            // A tip that ended early (the run left it, the journal threw)
            // still gives its own visit the camera back; a retired one's
            // camera is the next visit's.
            if (staging && ownsTip()) staging.release();
            if (ownsTip()) this.tutorialSpeaking = false;
        }
    }

    /**
     * A tip's staging (`tutorial-tip-staging.ts`), or null when it plays as a
     * bare box: no local Partner on the floor (a party run fields none), or
     * a skip that is pending or taken, since nothing is staged under it.
     */
    private tutorialTipStaging(focus: TipFocus): TutorialTipStaging | null {
        const terminal = this.tutorialTerminal;
        if (terminal && !terminal.available) return null;
        const stage = this.floorEncounterStage();
        if (!stage?.partner()) return null;
        const tile = focus.tile;
        return new TutorialTipStaging(stage, () => (tile ? spotBody(tile) : stage.hero()));
    }

    /**
     * The entry tile of the floor just built: the hand-built room's own, or
     * the generator's. A rest floor can be the first floor of a visit (a
     * reload on it), where the generator has laid nothing at all.
     */
    private builtFloorSpawn(): GridPosition {
        if (this.secretRoom) return { ...this.secretRoom.spawn };
        // …or the boss arena's, joined with a party already in it
        if (this.bossArena) return { ...this.bossArena.playerSpawn };
        const info = this.last(this.dungeonGenerationResult.generationSteps)!.dungeon_generation_info;
        return { x: info.player_spawn_x, y: info.player_spawn_y };
    }

    /** Standing in the boss arena: the run says so, and the arena is what was built. */
    private inBossArena(): boolean {
        return !!this.bossArena && this.run.isActive() && this.run.onBossFloor();
    }

    /**
     * Standing on a Pit rest floor (doc 97 §2). The room as well as the
     * number: a rest floor's number is never a detour's, but the store still
     * names the floor being left while the next one is built.
     */
    private onRestFloor(): boolean {
        return !!this.secretRoom && this.run.isRestFloor?.(this.dungeonTurnStore.floorNumber()) === true;
    }

    /** The arena of the Pit's mini boss, while it is what was built (doc 103 §2.1). */
    private miniArena(): PitMiniArena | null {
        return this.secretRoom && 'boss' in this.secretRoom ? (this.secretRoom as PitMiniArena) : null;
    }

    /** Standing in a mini boss's arena. The room as well as the number, as `onRestFloor`. */
    private onMiniBossFloor(): boolean {
        return !!this.miniArena() && this.run.isMiniBossFloor?.(this.dungeonTurnStore.floorNumber()) === true;
    }

    /**
     * The tileset a floor is built on: its own, or a stand-in. When nothing
     * loads (the network dropped while the floor was loading; read from the
     * error reports 2026-12-23, "Tileset not found: MtThunder, and no
     * stand-in loaded") it is asked for again after a short wait, and then
     * the card asks the player (`floorWouldNotLoad`). A visit that ended
     * meanwhile ends the build quietly (`SceneLoadCancelled`): its load was
     * cut off by the scene going, which is not a tileset that failed.
     */
    private async floorTileset(mapName: string, entry: boolean): Promise<TilesetChoice> {
        const stillThisVisit = this.visitCheck();
        let asked = false;
        for (;;) {
            const startedAt = performance.now();
            for (const waitMs of [0, ...BALANCE.sceneLoading.tilesetRetryDelaysMs]) {
                if (waitMs > 0) {
                    if (performance.now() - startedAt + waitMs > BALANCE.sceneLoading.timeLimitMs) break;
                    await waitOrSkip(waitMs);
                    stillThisVisit();
                }
                const tileset = await this.dungeonLoader.loadOrStandIn(this, mapName, this.tilesetStandIns());
                stillThisVisit();
                if (!tileset) continue;
                if (asked) this.floorEntry.endRetry();
                return tileset;
            }
            await this.floorWouldNotLoad(mapName, entry);
            stillThisVisit();
            asked = true;
        }
    }

    /**
     * No tileset at all for this floor: said once a session, and the loading
     * card offers Try again.
     *
     * Entering a run, the card already holds that run's own Try again and
     * Return to town (`entryRecovery`, #6007), which start the visit over
     * from the saved run: it is stalled, and this build ends. Anywhere else
     * (the stairs, a dojo bout, the tutorial) the build waits where it is
     * and resolves on Try again, so the run, its bag and its floor number
     * are exactly what they were. At the stairs Return to town leaves the
     * run saved as its last quicksave has it, like a resumed run's.
     */
    private async floorWouldNotLoad(mapName: string, entry: boolean): Promise<void> {
        this.crashReports.captureDegradation(
            'dungeon/tileset-missing',
            `Tileset ${mapName} did not load, and no stand-in did`,
            { 'run.id': this.run.dungeon()?.id ?? '', 'tileset.missing': mapName },
        );
        const ownRecovery = this.run.isActive() && !this.run.isDojo() && !this.run.isTutorial?.();
        if (entry && ownRecovery) {
            this.floorEntry.fail();
            throw new SceneLoadCancelled();
        }
        // A slow failure outlasts the stairs' card, which the time limit
        // takes away: the floor's name comes back with the question.
        if (!entry && !this.floorEntry.card()) this.beginFloorEntry(this.builtFloorNumber);
        const exit = ownRecovery
            ? new DungeonLoadRecovery('resumed', DungeonScene.loadRecoveryHost(this)).actions().exit
            : undefined;
        const visit = new SceneLoadVisit(this);
        try {
            await visit.wait(this.floorEntry.untilRetried(exit));
        } finally {
            visit.close();
        }
    }

    /**
     * Build or rebuild a dungeon using a given tileset. `entry`: the visit's
     * first floor, built by `onCreate`.
     */
    private async buildDungeon(mapName: string, floorNumber = 1, entry = false) {
        // What the floor card announces — the store is still on the PREVIOUS
        // floor at this point (advanceFloor moves it after the rebuild).
        this.builtFloorNumber = floorNumber;
        // A party found in the boss arena is joined there, and a Pit run parked
        // on a trial it is still owed comes back to it; every other floor
        // built here is no arena, whatever the floor before it (or the last
        // visit's: Phaser reuses the scene instance) was.
        const intoArena = entry && this.run.arrivesInArena?.() === true;
        this.bossArena = undefined;
        if (!intoArena) this.run.leaveBossFloor?.();
        // A guest scene timed for the floor being left never plays (its timer
        // went with the old build, and `sayStoryGuestLines` stops off its floor).
        this.storyGuestScenePending = false;
        this.clearTutorialCoach();
        const tutorial = this.run.isTutorial?.() && floorNumber === 1;
        // Ensure tileset is loaded. One that will not (a 404, a failed or
        // timed-out request) is worn by a stand-in, so the floor still
        // builds (iPhone audit F5); when nothing loads at all the player is
        // asked to try again.
        const tileset = await this.floorTileset(mapName, entry);
        if (tileset.standInFor) {
            this.reportTilesetStandIn(tileset.standInFor, tileset.mapName);
            mapName = tileset.mapName;
        }

        // A dojo bout replaces PIGO generation outright — one symmetric mat,
        // no stairs, no items, no monster house (dojo-arena-builder).
        if (this.run.isDojo()) {
            this.buildDojoFloor(mapName);
            return;
        }
        // Phaser reuses the scene INSTANCE across entries, so a mat left
        // over from the last bout would otherwise be handed to the next
        // expedition's turn system (which reads `dojoArena?.tiles` first).
        this.dojoArena = undefined;
        this.secretRoom = undefined;
        DungeonScene.floorBehind.delete(this);
        this.exitPlace = 0;
        this.clearBazaarStalls();

        if (intoArena) {
            this.currentMapName = mapName;
            await this.bossFloor.raiseArena(floorNumber);
            this.dungeonLoader.unloadAllExcept(this, this.currentMapName);
            return;
        }

        if (this.run.isTutorial?.() && floorNumber === 2) {
            await this.buildDetourFloor(mapName, floorNumber, 'room');
            return;
        }
        if (tutorial) this.tutorialChildFound = false;

        // A one-floor detour (doc 30 §1.3): the treasure room, the Secret
        // Bazaar or a sealed chamber, between this floor and the next.
        // Consumes the latch so a second build on the same floor number is
        // an ordinary floor again.
        if (this.detourPending) {
            const detour = this.detourPending;
            this.detourPending = undefined;
            this.exitPlace = DETOUR_WIRE_CODE[detour];
            // Read before the room replaces the floor's state
            DungeonScene.floorBehind.set(this, DungeonScene.floorLedger(this));
            await this.buildDetourFloor(mapName, floorNumber, detour);
            return;
        }

        // A Pit rest floor (doc 97 §2): the floor itself is the room.
        if (this.run.isRestFloor?.(floorNumber)) {
            await this.buildRestFloor(mapName, floorNumber);
            return;
        }
        // …and a mini boss's is its arena (doc 103 §2.1).
        if (this.run.isMiniBossFloor?.(floorNumber)) {
            await this.buildMiniBossFloor(mapName, floorNumber);
            return;
        }

        // Seeded runs are fully deterministic per floor (doc 10 §2):
        // layout AND every gameplay roll replay from the same run seed,
        // except the floor's items and shiny coats, which every run rolls
        // off its CONTENTS seed, under a salt of its own
        // (`floor-contents.ts`, owner 2026-12-06 and 2026-12-10); without a
        // salt (an authored run) that is the floor seed itself.
        const seeded = this.run.isActive();
        const floorSeed = seeded ? this.run.floorSeed(floorNumber) : undefined;
        const contentsSeed = seeded ? this.run.floorContentsSeed(floorNumber) : undefined;
        if (floorSeed !== undefined) {
            seedGameplayRng(gameplaySeedForFloor(floorSeed));
        } else {
            resetGameplayRng();
        }
        // Trap identities derive from (salt, tile) so every client reveals
        // identical traps; unseeded free-roam keeps them unpredictable. The
        // pool is weighted by dungeon level (doc 30 §1.2 / doc 02): early
        // floors lay nuisances, deep ones lay the traps that end runs. Boss
        // arenas and the Pit are untouched by this — the arena builder never
        // sets a salt, and the Pit rides its own DL like any other run.
        this.dungeonState.setTrapSalt(
            floorSeed ?? freshSeed(),
            trapPoolForBand(
                trapBandForDl(
                    this.run.isActive() ? this.run.dl() : 1,
                    BALANCE.trapBandMidDl,
                    BALANCE.trapBandLateDl,
                ),
            ),
        );

        // (Re)generate dungeon data — registry runs scale the floor footprint
        // to the dungeon level (small early maps); free-roam keeps full size.
        // Reachability-guarded: layouts whose stairs a grounded leader can't
        // walk to (split by water/lava) regenerate deterministically.
        // Hidden staircase (doc 30 §1.3): a seeded per-floor roll, so every
        // peer's copy of the floor has one in the same place or none at all.
        // Never on a floor whose stairs already lead somewhere special — the
        // boss run-in is the floor's own event.
        // What the team's exclusive items raise (doc 88 §8, EX-6d) is the
        // run's, settled at its start, so every screen builds this floor.
        const boosts = this.run.floorBoosts?.() ?? NO_FLOOR_BOOSTS;
        const hiddenStairs =
            seeded && !tutorial &&
            !this.run.stairsLeadToBoss(floorNumber) &&
            floorHasHiddenStairs(floorSeed, boosts.hiddenStairs === true);
        // The salt above is already armed, so the generator can ask which
        // trap tiles would warp the walker off the only way to the stairs
        // and move those (player report 2026-12-03).
        const generated = DungeonGenerator.generateReachableFloor({
            storeAllSteps: false,
            seed: floorSeed,
            hiddenStairs,
            kecleonShopBoost: boosts.kecleonShop === true,
            trapBlocksWay: (x, y) => trapBlocksWayOut(this.dungeonState.trapTypeAt(x, y)),
            ...(tutorial ? { floorProperties: tutorialFloorProperties() } :
                seeded
                  ? {
                        dungeonLevel: this.run.dl(),
                        floorProfileId: this.run.floorProfileId(),
                        floorNumber,
                        dungeon: this.run.dungeon(),
                    }
                  : {}),
        });
        if (generated.attempts > 1 || generated.carved) {
            this.logger.info(
                `[Dungeon] floor ${floorNumber}: stairs unreachable, ` +
                    (generated.carved
                        ? `carved a corridor after ${generated.attempts} attempts`
                        : `regenerated (attempt ${generated.attempts})`),
            );
        }
        if (generated.movedTraps.length > 0) {
            this.logger.info(
                `[Dungeon] floor ${floorNumber}: moved ${generated.movedTraps.length} ` +
                    'trap(s) off the only way to the stairs',
            );
        }
        this.dungeonGenerationResult = generated.result;
        const steps = this.dungeonGenerationResult.generationSteps;
        const lastStep = this.last(steps)!;
        // (Re)create renderer with the correct atlas key
        if (this.dungeonRenderer) this.dungeonRenderer.destroy();
        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
            mapName,
            this.dungeonLoader.atlasKey(mapName),
        );

        this.dungeonRenderer.renderTiles(lastStep.dungeon_data.list_tiles);

        // Rebuild state + objects. The hidden staircase can only be told
        // from the real one by the generation info (both tiles carry
        // f_stairs), so it is passed in rather than sniffed off the tile.
        // A pile's worth climbs a little per floor below B1F; the Pit's DL
        // already climbs with its floors, so it counts no depth on top.
        this.dungeonState.setMoneyLevel(
            this.run.isActive() ? this.run.dl() : 1,
            this.run.isPit() || this.run.isSeeded?.() ? 1 : floorNumber,
        );
        const hiddenAt = lastStep.dungeon_generation_info;
        // The loot pool's key, from the same run and floor as the piles.
        const lootKey = runFloorLootKey(this.run, floorNumber);
        this.dungeonState.processGenerationResult(
            lastStep.dungeon_data.list_tiles,
            lootKey,
            hiddenStairs && hiddenAt.hidden_stairs_spawn_x >= 0
                ? { x: hiddenAt.hidden_stairs_spawn_x, y: hiddenAt.hidden_stairs_spawn_y }
                : undefined,
        );
        // The state is the new floor's from here, so the last floor's item
        // sprites go now, not after the item art below has loaded: drawn
        // over the new floor, they were items nothing could pick up or map.
        this.itemManager?.clear();
        // A salted visit (every run but an authored one) rolls its own
        // items onto the same tiles, on a stream of its own: the pass above
        // has already spent the gameplay stream on the seed's items, so the
        // wild Pokémon rolled on it next are the seed's (owner 2026-12-06).
        if (seeded && !tutorial && contentsSeed !== undefined && this.run.contentsSalt() !== null) {
            this.dungeonState.rerollFloorItems(contentsSeed, lootKey);
        }
        // Buried items (in walls), on their own stream off the contents seed,
        // so the gameplay stream above is spent exactly as before. Regular
        // seeded floors only: the tutorial buries nothing, and free roam has
        // no seed every peer shares.
        if (seeded && !tutorial && contentsSeed !== undefined) {
            this.dungeonState.buryItems(lastStep.dungeon_data.list_tiles, contentsSeed);
        }

        // Kecleon's stall (doc 30 §1.3): the generator has been marking the
        // room all along — this is where the floor finally reads the flag.
        // Before the item manager renders, so the wares are drawn with the
        // rest of the floor's items rather than in a second pass.
        // The bonus Wonder Tile (`BALANCE.wonderTileFloorChance`) before the
        // stall and the seal, the order the floor fingerprint lays it in:
        // its tile is read off the generator's flags alone, and the seal
        // then keeps off it as it keeps off every trap.
        if (!tutorial) this.layBonusWonderTile(floorNumber, lastStep.dungeon_data.list_tiles, {
            x: hiddenAt.player_spawn_x, y: hiddenAt.player_spawn_y,
        });

        if (tutorial) {
            this.activeMissions = [];
            this.applyTutorialFloor(lastStep.dungeon_data.list_tiles, {
                x: hiddenAt.player_spawn_x, y: hiddenAt.player_spawn_y,
            }, floorSeed!);
        } else {
            this.stockKecleonShop(floorNumber);
        }

        // The sealed staircase (doc 30 §1.3.3), after the stall for the same
        // reason: it needs to know which tiles the carpet and the floor's
        // items have already taken.
        if (!tutorial) this.placeSealedStairs(floorNumber);

        // A Dough Seed eaten on an earlier floor (#6643): extra Poké piles,
        // last, on tiles nothing above has taken, so the rest of the floor
        // is laid exactly as it would be without one.
        if (!tutorial) this.layDoughSeedPiles(floorNumber, lastStep.dungeon_data.list_tiles, {
            x: hiddenAt.player_spawn_x, y: hiddenAt.player_spawn_y,
        });

        if (this.itemManager) {
            await this.itemManager.ensureItemTexturesLoaded(this.dungeonState.getItemLocations().map(loc => loc.itemKey));
            this.itemManager.clear();
            console.info(
                '[Items] exists?',
                Object.values(ITEM_CONFIGS).map(c => ({
                    key: c.texture,
                    ok: this.textures.exists(c.texture),
                })),
            );
            this.itemManager.renderItems(this.dungeonState.getItemLocations());
        }

        // placeStairSprites clears the object manager first, so the trap
        // redraw has to follow it — not the other way round.
        this.placeStairSprites();
        this.drawVisibleTraps();

        this.currentMapName = mapName;
        // Optionally free memory from other tilesets
        this.dungeonLoader.unloadAllExcept(this, this.currentMapName);
    }

    /**
     * Draw the floor's staircases. A hidden one is drawn ONLY once it has
     * been seen (doc 30 §1.3) and in gold, so it never reads as the exit —
     * the tint is the whole distinction, which is why it reuses
     * Stairs_Down rather than asking the CDN for a second texture.
     *
     * A SEALED one (doc 30 §1.3.3) is the exception that gets its own art:
     * `Locked_Stairs.None` is a staircase with a lock drawn on it, and a
     * tint could not say "you need a Key" the way a padlock does. It falls
     * back to a tinted Stairs_Down if the texture has not resolved, because
     * a staircase you cannot see is worse than one in the wrong colour.
     */
    private placeStairSprites(): void {
        if (!this.objectManager) return;
        this.objectManager.clear();
        for (const stair of this.dungeonState.getStairLocations()) {
            if (stair.hidden && !stair.seen) continue;
            // Shut under a standing mini boss: the same locked staircase
            const shut = stair.sealed || (this.onMiniBossFloor() && this.pitMiniBoss?.stands());
            if (shut && this.textures.exists(SEALED_STAIRS_TEXTURE)) {
                this.objectManager.createObjectFromConfig(stair.x, stair.y, 'stairs_sealed');
                continue;
            }
            const sprite = this.objectManager.placeStairs(stair.x, stair.y, stair.direction);
            if (stair.hidden) sprite?.setTint(HIDDEN_STAIRS_TINT);
            else if (shut) sprite?.setTint(SEALED_STAIRS_TINT);
        }
    }

    /**
     * The seed a detour is built from: this floor's, or the floor NUMBER in
     * free-roam (which has no run seed at all — the same fallback
     * `stockKecleonShop` uses, and for the same reason). Where the hidden
     * stairs lead and the room's shape stay the seed's on a rescue visit or
     * a resume; what lies in it rolls on `detourContentsSeed`.
     */
    private detourSeed(): number {
        const floor = this.dungeonTurnStore.floorNumber();
        return this.run.isActive() ? this.run.floorSeed(floor) : floor;
    }

    /**
     * The seed a detour's items, chamber box and Secret Bazaar shelves roll
     * from: the floor's contents seed, under this visit's salt
     * (`floor-contents.ts`, owner 2026-12-06 and 2026-12-10).
     */
    private detourContentsSeed(): number {
        const floor = this.dungeonTurnStore.floorNumber();
        return this.run.isActive() ? this.run.floorContentsSeed(floor) : floor;
    }

    /**
     * One extra Wonder Tile on a seeded share of floors (owner 2026-12-04:
     * more of them, never one on every floor). The roll and the tile are
     * pure in the floor seed and the layout (`layBonusWonderTile`), so every
     * peer and every rebuild of the floor lays it on the same tile, and a
     * trap ledger entry for that tile means the same thing everywhere.
     *
     * Not on a boss floor, a dojo mat or a detour floor, the same places the
     * seal stays out of: each builds its own room.
     */
    private layBonusWonderTile(
        floorNumber: number,
        listTiles: Tile[][],
        spawn: GridPosition,
    ): void {
        if (this.secretRoom || this.dojoArena || this.run.onBossFloor() || this.run.isDojo()) return;
        const seed = this.run.isActive() ? this.run.floorSeed(floorNumber) : floorNumber;
        layBonusWonderTile(listTiles, this.dungeonState, seed, spawn);
    }

    /**
     * A Dough Seed's extra Poké piles (#6643), when one was eaten on an
     * earlier floor of this run (`DungeonRunService.takeDoughSeed`), by us
     * or a teammate. Never on a boss floor, a dojo mat or a detour floor:
     * those leave the seed armed for the next ordinary floor. The seed is
     * spent here, so the piles land once. Every peer builds the floor from
     * the same seed and so lays the same piles.
     */
    private layDoughSeedPiles(floorNumber: number, listTiles: Tile[][], spawn: GridPosition): void {
        if (this.secretRoom || this.dojoArena || this.run.onBossFloor() || this.run.isDojo()) return;
        if (!this.run.takeDoughSeed(floorNumber)) return;
        const seed = this.run.isActive() ? this.run.floorSeed(floorNumber) : floorNumber;
        if (layDoughSeedPiles(listTiles, this.dungeonState, seed, spawn).length > 0) {
            this.dungeonTurnStore.addMessage(LOOKALIKE_LOG.dough.nextFloor);
        }
    }

    /**
     * The exclusive items this floor's sealed chamber always holds (doc 88
     * §5.1, `exclusive-chamber.ts`). Only a registry dungeon entered as
     * itself has any, the test `stockKecleonShop` uses for its themed stalls.
     */
    private chamberExclusives(floorNumber: number): string[] {
        if (!this.run.isActive() || this.run.capRunKind() !== 'expedition') return [];
        const dungeonId = this.run.dungeon()?.id;
        return dungeonId ? exclusiveChamberItems(dungeonId, floorNumber) : [];
    }

    /**
     * Give this floor a sealed staircase if its seed says so (doc 30
     * §1.3.3), or if its chamber holds an exclusive item (doc 88 §5.1): a
     * second, VISIBLE way down that only a Key opens, and behind it a
     * chamber with a deposit box in it.
     *
     * Placed on a walkable room tile rather than by the generator, which
     * only ever marks one exit — the same thing `forceKecleonShop` does for
     * a carpet, and for the same reason. The tile is chosen by the floor
     * seed's own hash, never a gameplay draw, so every peer's copy of the
     * floor locks the same tile however many rolls their client has spent.
     *
     * No sealed staircase on a boss floor, a dojo mat, or a detour floor:
     * none of those is a place with two ways out, and all three build their
     * own room.
     */
    private placeSealedStairs(floorNumber: number): void {
        if (this.secretRoom || this.dojoArena || this.run.onBossFloor() || this.run.isDojo()) return;
        const seed = this.run.isActive() ? this.run.floorSeed(floorNumber) : floorNumber;
        if (!floorHasSealedStairs(seed) && this.chamberExclusives(floorNumber).length === 0) return;

        // A floor that was RESUMED already carries its seal in tile state;
        // re-rolling would move it (`sealStairsAt` is idempotent, the tile
        // choice is not).
        if (this.dungeonState.getStairLocations().some(stair => stair.sealed)) return;

        const listTiles = this.last(this.dungeonGenerationResult?.generationSteps)?.dungeon_data
            .list_tiles;
        if (!listTiles) return;
        // Never on top of something that already owns the tile, and never in
        // a Monster House; the same tile on every client (`floor-dressing.ts`).
        const at = sealedStairsSite(listTiles, this.dungeonState, seed);
        if (!at) return;
        this.dungeonState.sealStairsAt(at.x, at.y);
        this.dungeonTurnStore.addMessage('dungeon.log.stairs.sealed-somewhere');
    }

    /**
     * Build the one-floor detour a staircase that is not the exit leads to
     * (doc 30 §1.3): the treasure room (G2), the Secret Bazaar (§1.3.2) or a
     * sealed chamber (§1.3.3).
     *
     * Mirrors `buildDojoFloor`: a hand-built room replaces PIGO output
     * outright, and the builder OWNS the rng stream while it runs, so the
     * floor's own gameplay stream is seeded AFTER it.
     */
    private async buildDetourFloor(
        mapName: string,
        floorNumber: number,
        detour: DungeonDetour,
    ): Promise<void> {
        this.dojoArena = undefined;
        this.clearBazaarStalls();
        const seed = this.run.isActive() ? this.run.floorSeed(floorNumber) : floorNumber;
        // What lies in the room is this visit's own (`floor-contents.ts`);
        // its shape and its tiles are the seed's.
        const contentsSeed = this.run.isActive() ? this.run.floorContentsSeed(floorNumber) : floorNumber;
        if (this.run.isTutorial?.()) {
            this.tutorialMemoryLayout = buildMemoryRoom(seed);
            this.secretRoom = this.tutorialMemoryLayout;
            this.tutorialCoachAbort = new AbortController();
            this.bazaarStalls = [];
        } else if (detour === 'bazaar') {
            const bazaar = buildSecretBazaar(seed);
            this.secretRoom = bazaar;
            this.bazaarStalls = bazaar.stalls;
        } else {
            this.secretRoom = buildSecretRoom(
                seed,
                detour === 'chamber' ? sealedChamberShape() : undefined,
            );
            this.bazaarStalls = [];
        }

        const dungeonLevel = this.layHandBuiltRoom(mapName, floorNumber, this.secretRoom);
        this.dungeonState.markDetourRoom();

        // The chamber's whole point: one deposit box, always, on the tile
        // the builder set aside for it (doc 30 §1.3.4). Named rather than
        // rolled — the Key bought this, and a Key that bought an Oran Berry
        // would be the feature not working. The dungeon level picks which
        // tier-2 box it is (the box cannot remember its floor once bagged).
        if (detour === 'chamber' && this.secretRoom.treasure) {
            const box = chamberTreasure(contentsSeed, dungeonLevel);
            this.dungeonState.setItemAt(
                this.secretRoom.treasure.x,
                this.secretRoom.treasure.y,
                box,
            );
        }
        // Beside it, the exclusive items this floor's chamber always holds
        // (doc 88 §5.1): the dungeon's and the floor's, on no seed at all.
        if (detour === 'chamber') {
            const exclusives = this.chamberExclusives(floorNumber);
            exclusiveChamberTiles(this.secretRoom, exclusives.length).forEach((at, i) =>
                this.dungeonState.setItemAt(at.x, at.y, exclusives[i]),
            );
        }

        // What this run already took in here before an SOS (owner
        // 2026-12-23), last: over the rolled items and the planted ones.
        this.dungeonState.markLooted(takenInRoom(DungeonScene.floorBehind.get(this)?.lootedTiles ?? [], detour));

        this.standKeepers();
        await this.dressHandBuiltRoom(mapName);
    }

    /** The keepers stand in tile state BEFORE the item render, so nothing is drawn under one of them. */
    private standKeepers(): void {
        for (const stall of this.bazaarStalls) {
            this.dungeonState.setBazaarStall(stall.x, stall.y, {
                kind: stall.kind,
                species: stall.species,
            });
        }
    }

    /**
     * Build a Pit rest floor (doc 97 §2, `rest-floor-builder.ts`): a detour's
     * room on a floor number of its own, with nothing lying in it and
     * Electivire at his counter, a bazaar keeper in all but his sheet
     * (`openPitTutor`). On a restock floor (`isRestockFloor`) Kangaskhan
     * stands beside him (`openPitRestock`).
     */
    private async buildRestFloor(mapName: string, floorNumber: number): Promise<void> {
        const room = buildRestFloor(this.run.floorSeed(floorNumber), this.run.isRestockFloor?.(floorNumber) === true);
        this.secretRoom = room;
        this.bazaarStalls = room.restocker ? [room.keeper, room.restocker] : [room.keeper];
        this.layHandBuiltRoom(mapName, floorNumber, room);
        this.standKeepers();
        await this.dressHandBuiltRoom(mapName);
    }

    /**
     * Build the arena of a Pit mini boss (doc 103 §2.1, `pit-mini-arena.ts`)
     * in the tileset the floors above it wore, with that dungeon's water, lava
     * or chasm where a floor this deep has any. The mini boss stands up with
     * the turn system.
     */
    private async buildMiniBossFloor(mapName: string, floorNumber: number): Promise<void> {
        const room = buildPitMiniArena(this.run.floorSeed(floorNumber), {
            pools: getSecondaryTerrainDensity(this.run.dl()) > 0,
        });
        this.secretRoom = room;
        this.arenaView = undefined;
        this.layHandBuiltRoom(mapName, floorNumber, room);
        await this.dressHandBuiltRoom(mapName);
    }

    /**
     * Lay a hand-built room (a detour's, or a rest floor's) as the floor: the
     * gameplay stream, the traps' salt, the renderer and the floor's state
     * with whatever its item tiles roll. Returns the dungeon level it was
     * laid at. `dressHandBuiltRoom` finishes it, once the caller has put in
     * what it plants by name.
     */
    private layHandBuiltRoom(mapName: string, floorNumber: number, room: SecretRoom): number {
        const floorSeed = this.run.floorSeed(floorNumber) ^ 0x53c7e7;
        seedGameplayRng(gameplaySeedForFloor(floorSeed));
        this.dungeonState.setTrapSalt(floorSeed);

        if (this.dungeonRenderer) this.dungeonRenderer.destroy();
        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
            mapName,
            this.dungeonLoader.atlasKey(mapName),
        );
        this.dungeonRenderer.renderTiles(room.tiles);
        const dungeonLevel = this.run.isActive() ? this.run.dl() : 1;
        // The chamber lies off the floor whose seal it opened, so its piles
        // are worth that floor's, and its loot is that floor's pool.
        this.dungeonState.setMoneyLevel(dungeonLevel, this.run.isPit() || this.run.isSeeded?.() ? 1 : floorNumber);
        const lootKey = runFloorLootKey(this.run, floorNumber);
        this.dungeonState.processGenerationResult(room.tiles, lootKey);
        // The last floor's item sprites go with its state, before the art wait.
        this.itemManager?.clear();
        if (this.run.isActive() && this.run.contentsSalt() !== null && !this.run.isTutorial?.()) {
            this.dungeonState.rerollFloorItems(this.run.floorContentsSeed(floorNumber), lootKey);
        }
        return dungeonLevel;
    }

    /** The hand-built room's items and stairs drawn, and the last tileset let go. */
    private async dressHandBuiltRoom(mapName: string): Promise<void> {
        if (this.itemManager) {
            await this.itemManager.ensureItemTexturesLoaded(this.dungeonState.getItemLocations().map(loc => loc.itemKey));
            this.itemManager.clear();
            this.itemManager.renderItems(this.dungeonState.getItemLocations());
        }
        this.placeStairSprites();

        this.currentMapName = mapName;
        this.dungeonLoader.unloadAllExcept(this, this.currentMapName);
    }

    /**
     * Stand the five keepers up (doc 30 §1.3.2).
     *
     * Sprites and tile state, never entities: a keeper takes no turn, has no
     * HP and cannot be attacked, which is what `hasMissionClient` already
     * models for the one other character in a dungeon you only ever talk to.
     * Loaded with `HUB_STATION_ANIMATIONS` — one Idle each, the narrowest
     * set there is, because standing behind a counter is all any of them
     * ever does (CLAUDE.md: never ask for a FULL variant).
     */
    private async spawnBazaarKeepers(): Promise<void> {
        if (this.bazaarStallSprites.length > 0) return;
        for (const stall of this.bazaarStalls) {
            try {
                const sprite = getPMDSpriteInfo(stall.species);
                const manager = await this.pokemonLoader.loadPokemon(
                    this,
                    sprite.spriteId,
                    stall.species,
                    { animations: HUB_STATION_ANIMATIONS },
                );
                if (!manager) continue;
                const driver = new PMDAnimationDriver(this, manager);
                const sprites = driver.initSprites(tileToWorld(stall.x), tileToWorld(stall.y));
                driver.ensureAnimations();
                driver.setIdle('down');
                this.bazaarStallSprites.push({
                    destroy: () => {
                        sprites.sprite.destroy();
                        sprites.shadow.destroy();
                    },
                });
            } catch {
                /* sprite hiccup — the counter still opens from the tile */
            }
        }
    }

    /**
     * Drop the keeper SPRITES but keep who stands where — a mid-floor
     * rebuild (leader switch, faint cascade) destroys every sprite on the
     * floor and then re-stages it, and the bazaar has to come back.
     */
    private clearBazaarStallSprites(): void {
        for (const sprite of this.bazaarStallSprites) sprite.destroy();
        this.bazaarStallSprites = [];
    }

    /** The floor is gone: the keepers with it. */
    private clearBazaarStalls(): void {
        this.clearBazaarStallSprites();
        this.bazaarStalls = [];
    }

    /**
     * Open one of the five counters (doc 30 §1.3.2) and apply whatever was
     * bought.
     *
     * The split is deliberate and it is the same one the Kecleon counter
     * uses: what is on offer and what buying it DOES are pure functions in
     * `secret-bazaar.ts`, so both are testable without a scene; this reads
     * the live party, opens the sheet, and owns the two things only a scene
     * can own — the dialog and ending the run.
     *
     * Resolves to the offer taken, null for a stall left without one, and
     * undefined when no sheet opened (`TurnEngine.onBazaarStall`).
     *
     * Resolved entirely on the buyer's client, even in a party. Nothing here
     * spawns an entity or writes shared floor state: a heal touches the
     * buyer's own party, a purchase their own bag and run money, and the
     * shelf every peer sees comes from the floor's contents seed either way
     * (the floor seed, unless a rescue visit or a resume restocked it).
     */
    private async openBazaarStall(kind: KeeperKind): Promise<string | null | undefined> {
        if (kind === 'tutor') return this.openPitTutor();
        if (kind === 'restock') return this.openPitRestock();
        const stall = bazaarStall(kind);
        if (!stall || !this.playerAdapter) return undefined;
        // The wallet as the save holds it now, as Kecleon's sheet reads it
        // (`DungeonTurnStore.rereadWallet`).
        await this.dungeonTurnStore.rereadWallet();
        if (!this.playerAdapter) return undefined;
        const seed = this.detourContentsSeed();
        const dl = this.run.isActive() ? this.run.dl() : 1;
        if (stall.key === 'wares') this.shortenBazaarShelf(seed, dl);
        // Leader first, then the allies who are still standing: a paid heal
        // (HP and every move's PP, which the turn engine's PP tracker holds)
        // must not spend itself on a fainted ally the Reviver Seed prompt
        // owns.
        const party: BazaarParty = {
            members: [
                this.playerAdapter as BazaarMember,
                ...this.enemies.filter(e => e.isAlly && e.stats.hp > 0),
            ],
            pp: {
                missing: id => this.turnEngine?.isMissingPp(id) ?? false,
                refill: id => this.turnEngine?.restoreAllPp(id),
            },
            belly: this.dungeonTurnStore.belly(),
            maxBelly: this.dungeonTurnStore.maxBelly(),
        };

        const sheet = bazaarSheet(
            stall.key,
            stall.species,
            this.dungeonTurnStore,
            party,
            seed,
            dl,
        );
        const ref = this.dialogService.open<
            SecretBazaarDialogComponent,
            typeof sheet,
            string | null
        >(SecretBazaarDialogComponent, { data: sheet, role: 'alertdialog' });
        // Leaving the stall is the frame's X or Escape (#3392): no offer
        // taken, nothing spent, so either close is the old "Leave the stall".
        const chosen = await firstValueFrom(ref.closed);
        if (!chosen) return null;

        const result = applyBazaarOffer(
            stall.key,
            chosen,
            this.dungeonTurnStore,
            party,
            seed,
            dl,
        );
        for (const message of result.messages) this.dungeonTurnStore.addMessage(message);
        // The offer taken is the player's command whether or not the keeper
        // could fill it, as an answer at Kecleon's checkout is.
        if (!result.ok) return chosen;

        // Shedinja's door out is the ONE thing a keeper sells that ends the
        // run. Set the reason and nothing else, exactly as the Escape Orb's
        // handler does — the engine's own branch commits any shop debt,
        // halts the loop and closes the store (`visitBazaarStall`), and two
        // callers doing that would be two owners of a run's last step.
        if (result.escaped) this.dungeonTurnStore.setEndReason('escape');
        return chosen;
    }

    /**
     * Ursaring's shelf was bought from before an SOS: as many of its rows are
     * sold out again (`bazaarRowsSold`). By count, as Kecleon's wares go: the
     * resume rolled the shelf anew. Read as the counter opens, because the
     * store's own list starts empty once the room is built.
     */
    private shortenBazaarShelf(seed: number, dl: number): void {
        const sold = this.dungeonTurnStore.bazaarWaresSold();
        const owed = bazaarRowsSold(DungeonScene.floorBehind.get(this)?.lootedTiles ?? []) - sold.length;
        if (owed <= 0) return;
        bazaarWares(seed, dl)
            .filter(ware => !sold.includes(ware.itemKey))
            .slice(0, owed)
            .forEach(ware => this.dungeonTurnStore.markBazaarWareSold(ware.itemKey));
    }

    /**
     * The Pit relearner's counter on a rest floor (doc 97 §3,
     * `PitTutorCounter`). The run is parked at once, so a reload never brings
     * back the Poké without the move or the move without the Poké, and the
     * roster is never written: the move is the run copy's.
     */
    private openPitTutor(): Promise<string | null | undefined> {
        this.pitTutor ??= new PitTutorCounter({
            store: this.dungeonTurnStore,
            run: this.run,
            dialogs: this.dialogService,
            engine: () => this.turnEngine,
            // The bodies a park snapshots (`snapshotPitParty`): never a teammate's or an escort
            members: () => [this.playerAdapter, ...(this.entityGrid?.getAllAllies() ?? []).filter(ally => this.allyRoster.has(ally.id))]
                .filter((body): body is TutorMember => !!body && body.stats.hp > 0),
            bought: () => {
                this.quicksaveRun().catch(this.crashReports.reportRejection('dungeon/pit-tutor'));
                if (this.session.isActive()) this.partyPresence.publishSoon();
            },
        });
        const counter = this.pitTutor;
        return this.moveWait().decide(() => counter.open(), () => counter.withdraw());
    }

    /**
     * Kangaskhan's restock (doc 104 §6, `PitRestockCounter`). The party waits
     * for it as it does for a move, but not while she only says that this
     * player's is used: there is nothing left to choose.
     */
    private async openPitRestock(): Promise<undefined> {
        this.pitRestock ??= new PitRestockCounter({
            save: this.saveService,
            store: this.dungeonTurnStore,
            run: this.run,
            dialogs: this.dialogService,
            keptBag: () => DungeonScene.keptBag(this),
            parkRun: () => this.quicksaveRun(),
            report: this.crashReports.reportRejection('dungeon/pit-restock'),
        });
        const counter = this.pitRestock;
        if (!this.run.restockOpen(this.dungeonTurnStore.floorNumber())) await counter.sayUsed();
        else await this.moveWait().decide(() => counter.open(), () => counter.withdraw(), true);
        return undefined;
    }

    /**
     * Lay a known trap relative to the leader (`__pmdTestApi.placeTrap`,
     * doc 11) so a probe can walk onto a trap of its choosing instead of
     * wandering a floor hoping to find one. Returns the tile it landed on.
     */
    placeDebugTrap(trapType: string, dx = 0, dy = 0): { x: number; y: number } | null {
        const at = this.player?.currentGridPosition;
        if (!at) return null;
        const pos = { x: at.x + dx, y: at.y + dy };
        this.dungeonState.setTrapAt(pos.x, pos.y, trapType);
        return pos;
    }

    /** Is a trap/object sprite drawn on this tile? (probe assert). */
    trapSpriteAt(x: number, y: number): boolean {
        return this.objectManager?.hasObjectAt(x, y) ?? false;
    }

    /**
     * A move of `type` that the LIVE particle manifest has no sheet for, so
     * swinging it exercises the type fallback (doc 30 §1.7, and
     * `__pmdTestApi.sheetlessMove`).
     *
     * Asked of the running game rather than hard-coded, because the set of
     * such moves is the whole point of the fallback and it SHRINKS on
     * purpose: #221 authored 137 real particleKeys and took Fire Punch —
     * which `move-vfx-and-floor-card.spec.ts` had named since #81 — out of
     * the set, so the probe was asserting that a move with a sheet used a
     * fallback. It had nothing to do with the host's load. Returns null when
     * the type has no unauthored move left, which is the one honest answer
     * to "show me the fallback" at that point.
     *
     * Melee-and-damaging only: the spec swings at empty air and reads what
     * burst on the tile, which a Status move does not do; and a type with a
     * BEAM fallback (Electric) draws a bolt INSTEAD of the burst, so its
     * moves would resolve nothing here.
     */
    debugSheetlessMove(
        type: string,
    ): { move: string; key: string; fallbackKey: string } | null {
        for (const entry of pmdGenerations.get(9).moves) {
            if (entry.type !== type || entry.category === 'Status') continue;
            const move = getPMDMove(entry.name);
            const { particleKey, particleFallbackKey } = move;
            if (
                !particleKey ||
                !particleFallbackKey ||
                move.beamKey ||
                move.beamFallbackKey ||
                move.animationType !== 'melee'
            )
                continue;
            const resolved = this.particleLoader.resolveKeysWithFallback(
                particleKey,
                particleFallbackKey,
            );
            if (resolved.usedFallback) {
                return { move: move.name, key: particleKey, fallbackKey: particleFallbackKey };
            }
        }
        return null;
    }

    /**
     * One trap spring on its tile (`trap-spring-animation.ts`), as the
     * engine's `onTrapSpring`: the beat it holds the effect for, or
     * undefined when the leader cannot see the tile (darkness, or off
     * camera), so an enemy springing a trap out of sight costs no time.
     *
     * `TRAP_TRIGGERED` has normally drawn the sprite already (a Wonder Tile
     * was drawn with the floor); drawing it again is a no-op, and makes
     * sure the trap is on screen for the one moment it must be.
     */
    private playTrapSpring(spring: { at: GridPosition; trapType: string }): Promise<void> | undefined {
        if (!this.canSeeTile(spring.at)) return undefined;
        this.drawTrap(spring.at.x, spring.at.y, spring.trapType);
        return animateTrapSpring(this, spring, {
            sprite: this.objectManager?.getObjectAt(spring.at.x, spring.at.y),
            reducedMotion: prefersReducedMotion(),
        });
    }

    /** Is this tile on camera and, on a dark floor, inside the leader's sight? */
    private canSeeTile(at: GridPosition): boolean {
        if (!this.cameras.main.worldView.contains(tileToWorld(at.x), tileToWorld(at.y))) return false;
        const viewer = this.player?.currentGridPosition;
        const area = this.turnEngine?.visibleArea(viewer) ?? null;
        return !area || isVisible(area, at.x, at.y);
    }

    /**
     * Draw one trap/tile sprite. The ONE place a trap becomes visible —
     * sprung, sensed, or laid as permanent scenery (a Wonder Tile).
     */
    private drawTrap(x: number, y: number, trapType: string): void {
        // Once is enough: a sprung trap stays on the floor and springs again
        // (doc 30 §1.2), so TRAP_TRIGGERED can arrive repeatedly for the same
        // tile. `createObjectFromConfig` overwrites its own index entry, so a
        // second create there would orphan the first sprite — visible as a
        // thickening trap and invisible to the floor teardown's `clear()`.
        if (this.objectManager?.hasObjectAt(x, y)) return;
        this.objectManager?.createObjectFromConfig(x, y, trapObjectKey(trapType));
    }

    /**
     * MP (doc 30 §1.2): tell the floor what a trap just did here.
     *
     * Solo is a no-op, and so is a trap we are REPLAYING — `applyReplicatedTrap`
     * reveals and clears tiles directly rather than through the EventBus, so
     * a teammate's trap can never bounce back out as a report of our own.
     *
     * The resolved status/stage effect only travels for a SHARED target: an
     * enemy is one board with many copies, so a debuff that lands on the
     * host's copy has to land on every other. A player's is theirs alone
     * (doc 10 §2.1 bucket 2) — their own client is the one that resolved it,
     * and presence carries the HP half — so nothing about it goes on the
     * wire beyond who it happened to.
     */
    private reportResolvedTrap(
        report: {
            at: GridPosition;
            trapType: string;
            entityId?: string;
            status?: string[];
            boosts?: Record<string, number>;
        },
        outcome: TrapOutcome,
    ): void {
        if (!this.session.isActive()) return;
        const entityId = report.entityId;
        const sharedEnemy = entityId !== undefined && isReplicatedEnemyId(entityId);
        this.floorSync.reportTrap({
            at: { x: report.at.x, y: report.at.y },
            trapType: report.trapType,
            outcome,
            targetPeerId: entityId === 'player' ? this.session.selfId : undefined,
            targetEnemyId: sharedEnemy ? entityId : undefined,
            status: sharedEnemy ? report.status : undefined,
            boosts: sharedEnemy ? report.boosts : undefined,
        });
    }

    /**
     * A teammate's floor resolved a trap — make ours agree (doc 30 §1.2).
     *
     * Three things happen, in the order a player reads them: the tile
     * becomes known (so it draws, joins the minimap, and Trap Avoider routes
     * around it), the sprite appears or — for a smash — goes away with the
     * trap, and a shared ENEMY takes the effect the reporter actually landed.
     *
     * Deliberately NOT here: HP. Trap damage on an enemy already reaches us
     * through the one damage path there is (`enemyHpSet` from the host,
     * `damageEnemy` from a peer), and a second one would take the bite
     * twice. Nor does anything land on a PLAYER: a trap fires on the body
     * that stepped on it, that body's own client resolved it, and a remote
     * teammate here is a cosmetic mirror (`applyTrapDamage` refuses one).
     */
    private applyReplicatedTrap(trap: ReplicatedTrap): void {
        const { x, y } = trap.at;
        if (trap.outcome === 'smashed' || trap.ledger?.gone) {
            // Gone for good — off the tile state, not merely off the screen,
            // or we would still spring a trap that no longer exists. Smashed,
            // or SPENT: this spring was a Summon Trap's last, by the floor's
            // own count (`FloorTrapState.uses`). The count is taken first, so
            // a trap a TEAMMATE spent is in our quicksave as spent too
            // (`getTrapUses`) and does not come back armed on a resume.
            this.recordSpentTrap(x, y, trap.ledger?.uses);
            this.dungeonState.clearTrap(x, y);
            this.objectManager?.removeObject(x, y);
        } else {
            // A trap the floor generated for itself: revealing it locally is
            // all it takes, since identity is a pure function of the seed and
            // the tile (authority bucket 1). `revealTrap` returns null when
            // this client has no trap there at all — nothing to draw then.
            if (this.dungeonState.revealTrap(x, y)) this.drawTrap(x, y, trap.trapType);
            this.adoptTrapUses(x, y, trap.ledger?.uses);
            // On the map now, not at our next step.
            this.turnEngine?.refreshMinimap();
            // A teammate's spring plays here too, as a cosmetic: nothing on
            // this screen waits for it. Its report leaves after the beat on
            // the stepper's screen, so it lands here as the effect does there.
            // Not for a trap this spring spent (its sprite just went).
            if (trap.outcome === 'sprung' && this.objectManager?.hasObjectAt(x, y)) {
                void this.playTrapSpring(trap);
            }
        }
        if (!trap.targetEnemyId) return;
        const status = trap.status ?? [];
        const boosts = trap.boosts ?? {};
        if (status.length === 0 && Object.keys(boosts).length === 0) return;
        this.turnEngine?.applyReplicatedEnemyEffect(trap.targetEnemyId, status, boosts);
    }

    /**
     * Make our floor agree with the shared TRAP ledger — the joiner's first
     * snapshot, or a heal after a desync. `reconcileFloorItems`' twin: the
     * traps themselves are seeded and identical everywhere, so the ledger
     * only carries what the party has walked onto since.
     */
    private reconcileFloorTraps(
        ledger: { at: GridPosition; trap: { trapType: string; gone?: boolean; uses?: number } }[],
    ): void {
        for (const entry of ledger) {
            const { x, y } = entry.at;
            if (entry.trap.gone) {
                this.recordSpentTrap(x, y, entry.trap.uses);
                this.dungeonState.clearTrap(x, y);
                this.objectManager?.removeObject(x, y);
                continue;
            }
            if (this.dungeonState.revealTrap(x, y)) this.drawTrap(x, y, entry.trap.trapType);
            this.adoptTrapUses(x, y, entry.trap.uses);
        }
    }

    /**
     * Take the floor's count of a trap's uses (the Summon Trap,
     * `BALANCE.trapSummonUses`) over our own, when it is the higher one.
     *
     * Our own springs are counted by our own engine as they happen, and a
     * teammate's reach us here. A count that has reached the limit by the
     * floor's reckoning spends the trap on this client as well, which is the
     * case of two players each springing it once before either heard of the
     * other's.
     */
    private adoptTrapUses(x: number, y: number, uses: number | undefined): void {
        if (!uses) return;
        if (this.dungeonState.syncTrapUses(x, y, uses)?.spent) {
            this.objectManager?.removeObject(x, y);
        }
    }

    /**
     * Before a trap the floor calls gone is cleared from our tile: keep its
     * use count, when it has one. `clearTrap` alone forgets it, and the
     * quicksave reads the count off the tile state (`getTrapUses`), so a
     * Summon Trap a teammate spent would have been armed again on a floor
     * resumed from our own save. A smashed trap carries no count and is
     * left to `clearTrap`.
     */
    private recordSpentTrap(x: number, y: number, uses: number | undefined): void {
        if (uses) this.dungeonState.syncTrapUses(x, y, uses);
    }

    /**
     * Tiles that are visible from the moment the floor is built: the Wonder
     * Tile is scenery, not an ambush, and a resumed floor also re-draws the
     * traps this run already found.
     */
    private drawVisibleTraps(): void {
        for (const trap of this.dungeonState.getTrapLocations()) {
            if (!trap.revealed) continue;
            this.drawTrap(trap.x, trap.y, trap.trapType);
        }
    }

    // ─── Kecleon shop (doc 30 §1.3) ───

    /** Carpet wash + marker per shop tile, torn down with the floor. */
    private shopCarpetSprites: {
        at: GridPosition;
        wash: Phaser.GameObjects.GameObject;
        marker?: Phaser.GameObjects.GameObject;
    }[] = [];
    /** The shopkeeper while he is still minding the counter. */
    private shopkeeper?: EnemyEntity;
    /** Separate from the ledger flag: committing theft sets that before its MP event arrives. */
    private shopHostilityApplied = false;
    /** This floor's stall is the purple brother's (seeded, and always on a TM stall). */
    private shopIsPurple = false;

    /**
     * Stock the floor's shop, if it has one: clear the free loot the
     * generator dropped on the carpet, lay 4–8 priced wares on it (3–5
     * evolution items on an evolution stall, 2–4 discs on a TM stall), and
     * draw the carpet. Stock, prices and placement are pure functions of the
     * floor's contents seed (`kecleon-shop.config.ts`,
     * `evolution-stall.config.ts`, `tm-stall.config.ts`; a rescue run or
     * a resume restocks, `floor-contents.ts`) — no rng draws here, so a
     * party whose clients rebuild the floor at different moments still reads
     * one shelf, and a mid-floor rebuild doesn't reroll the shop.
     */
    private stockKecleonShop(floorNumber: number): void {
        this.clearShopCarpet();
        this.shopIsPurple = false;
        if (!this.dungeonState.hasKecleonShop()) return;
        // No stalls on a boss floor or a dojo mat: neither is a place with a
        // shopkeeper in it, and both build their own arena anyway.
        if (this.run.onBossFloor() || this.run.isDojo()) return;

        // Free-roam has no run seed to speak of — the floor number is a
        // stable enough shelf for a debug floor nobody replays.
        const floorSeed = this.run.isActive() ? this.run.floorContentsSeed(floorNumber) : floorNumber;
        const dungeonLevel = this.run.isActive() ? this.run.dl() : 1;
        this.shopIsPurple = isPurpleStall(floorSeed);

        // On a dungeon with evolution stalls (owner 2026-12-04), some floors'
        // stall sells evolution items instead, and deep enough down some sell
        // TMs (`tm-stall.config.ts`, 2026-12-10). Only a registry dungeon
        // entered as itself has them: a pit, raid, dojo, story or debug
        // floor has no row, so it passes no dungeon.
        const dungeonId =
            this.run.isActive() && this.run.capRunKind() === 'expedition' ? (this.run.dungeon()?.id ?? null) : null;
        const { band, tm } = layShopWares(this.dungeonState, floorSeed, dungeonLevel, dungeonId);
        // A TM stall is the purple brother's, as the square's TM counter is.
        if (tm) this.shopIsPurple = true;
        this.drawShopCarpet();
        this.dungeonTurnStore.addMessage(
            band
                ? 'dungeon.log.floor.evolution-shop-here'
                : tm
                  ? 'dungeon.log.floor.tm-shop-here'
                  : 'dungeon.log.floor.shop-here',
        );
    }

    /**
     * The carpet: a tinted wash per tile with the `Tile_Shop` marker on top
     * when the texture resolved. The wash is not decoration — it is what
     * makes the pay-up boundary legible, and it cannot 404.
     */
    private drawShopCarpet(): void {
        const size = DungeonConfig.TILE.TILE_SIZE;
        const hasMarker = this.textures.exists(SHOP_CARPET_TEXTURE);
        const tiles = this.dungeonState.getShopTiles();
        const middle = (tile: { x: number; y: number }) => ({ x: (tile.x + 0.5) * size, y: (tile.y + 0.5) * size });
        // Every wash first, then every marker. At one depth the draw order is
        // the creation order, and Phaser 4 draws a rectangle and a sprite
        // through different batch handlers, flushing at each switch: made
        // in pairs, a shop of N tiles cost about 2N draw calls every frame
        // (phones slowed on shop floors, #chat 2026-12-06). Grouped, it is two.
        const washes = tiles.map(tile => {
            const at = middle(tile);
            return this.add.rectangle(at.x, at.y, size, size, SHOP_CARPET_TINT, 0.22).setDepth(0);
        });
        tiles.forEach((tile, index) => {
            const at = middle(tile);
            const marker = hasMarker
                ? this.add.sprite(at.x, at.y, SHOP_CARPET_TEXTURE).setOrigin(0.5).setAlpha(0.85).setDepth(0)
                : undefined;
            this.shopCarpetSprites.push({ at: { x: tile.x, y: tile.y }, wash: washes[index], marker });
        });
    }

    private clearShopCarpet(): void {
        for (const { wash, marker } of this.shopCarpetSprites) {
            wash.destroy();
            marker?.destroy();
        }
        this.shopCarpetSprites = [];
    }

    /**
     * The carpet as drawn (`__pmdTestApi.shopCarpet()`): the shop's tiles,
     * and the tiles under a wash that is still alive on this scene's display
     * list. A torn-down wash is destroyed, so it drops out of `drawn` while
     * the tile stays in `tiles`, which is the owner's 2026-12-04 report.
     */
    shopCarpetReport(): { tiles: GridPosition[]; drawn: GridPosition[] } {
        const drawn = this.shopCarpetSprites
            .filter(({ wash }) => wash.active && this.children.exists(wash))
            .map(({ at }) => ({ ...at }));
        return { tiles: this.dungeonState.getShopTiles(), drawn };
    }

    /**
     * Kecleon himself, in the doorway of his own shop (EoS): a passive
     * entity — solid, targetable, and taking no turn — until the brothers
     * turn (`isPassive`, turn-engine). Loaded with the full combatant
     * animation set for his own moveset, because he may well end up using it.
     */
    private async spawnShopkeeper(): Promise<void> {
        if (this.shopkeeper) return;
        const engine = this.turnEngine;
        if (!this.entityGrid || !engine) return;
        const carried = engine.getAllEnemies().find(e => e.id === KECLEON_SHOPKEEPER_ID);
        if (carried) {
            this.shopkeeper = carried as EnemyEntity;
            this.shopHostilityApplied = this.dungeonTurnStore.shopHostile();
            return;
        }
        if (!this.dungeonState.hasKecleonShop()) return;

        const door = this.dungeonState
            .getShopDoorTiles()
            .find(tile => !this.entityGrid?.getAt(tile));
        if (!door) return;

        const level = BALANCE.kecleonStats.level;
        try {
            const moves = await getDefaultMoveset(KECLEON_SPECIES, level);
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                KECLEON_SPRITE_ID,
                KECLEON_SPECIES,
                { shiny: this.shopIsPurple, animations: animationsForMoves(moves) },
            );
            // The floor can go while his sprite loads
            if (!manager || this.turnEngine !== engine) return;
            const driver = new PMDAnimationDriver(this, manager);
            const shopkeeper = new EnemyEntity(
                KECLEON_SHOPKEEPER_ID,
                KECLEON_SPECIES,
                KECLEON_SPRITE_ID,
                { ...door },
                this,
                driver,
                createKecleonStats(),
                moves,
            );
            // A same-floor rebuild must not calm an already provoked shop.
            shopkeeper.isPassive = !this.dungeonTurnStore.shopHostile();
            // Where he goes back to after a walk past him (owner 2026-10-05)
            shopkeeper.shopPost = { ...door };
            if (!engine.addEnemy(shopkeeper)) return;
            this.shopkeeper = shopkeeper;
            this.enemies = engine.getAllEnemies() as EnemyEntity[];
        } catch {
            /* sprite hiccup — the carpet and its prices still work */
        }
    }

    /**
     * Stand a shop around the leader (`__pmdTestApi.forceKecleonShop`, doc
     * 11): the generator lays one on ~20% of floors, and a probe needs one
     * on floor 1. Same code path as a generated stall from `markShopRoom`
     * on — seeded stock, priced wares, carpet, shopkeeper.
     */
    async forceKecleonShop(radius = 1): Promise<{
        tiles: { x: number; y: number }[];
        wares: { x: number; y: number; itemKey: string; price: number }[];
        keeper: { x: number; y: number } | null;
    } | null> {
        const at = this.player?.currentGridPosition;
        const listTiles = this.last(this.dungeonGenerationResult?.generationSteps)?.dungeon_data
            .list_tiles;
        if (!at || !listTiles) return null;

        // Walkable tiles around the leader, minus the tile they stand on —
        // the carpet has to be somewhere they can step ONTO (and off).
        const carpet: { x: number; y: number }[] = [];
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                const x = at.x + dx;
                const y = at.y + dy;
                if (x === at.x && y === at.y) continue;
                if (listTiles[x]?.[y]?.terrain_flags.terrain_type !== 1) continue;
                if (this.dungeonState.getTileStateAt(x, y)?.hasStairs) continue;
                carpet.push({ x, y });
            }
        }
        if (carpet.length === 0) return null;

        this.dungeonState.markShopRoom(carpet, listTiles);
        this.stockKecleonShop(this.dungeonTurnStore.floorNumber());
        this.redrawFloorItems();
        await this.spawnShopkeeper();

        const wares = this.dungeonState
            .getShopTiles()
            .map(tile => ({ tile, state: this.dungeonState.getTileStateAt(tile.x, tile.y) }))
            .filter(entry => entry.state?.hasItem && !entry.state.hasItem.pickedUp)
            .map(entry => ({
                x: entry.tile.x,
                y: entry.tile.y,
                itemKey: entry.state!.hasItem!.itemKey,
                price: entry.state!.hasItem!.shopPrice ?? 0,
            }));
        return {
            tiles: this.dungeonState.getShopTiles(),
            wares,
            keeper: this.shopkeeper ? { ...this.shopkeeper.position } : null,
        };
    }

    /**
     * Force a Monster House around the leader (`?debug` / e2e), the exact
     * counterpart of `forceKecleonShop` above.
     *
     * The generator rolls a house on about one floor in twenty (the dungeon's
     * own `EOS_MONSTER_HOUSE_CHANCES`, else `BALANCE.floorHazardsByDL`, and
     * none at all in many dungeons) and refuses one on any floor that already has a Kecleon shop. Until generator 18 it built
     * none at all (every floor was a "fixed" one), which is why 35 floors
     * walked with a Trigger trap under the leader never met one. Nothing
     * here fakes the ambush — the tiles are marked and then the ORDINARY
     * trigger event is raised, so every client runs its real handler (flash,
     * BGM, banner, wave, drop-in).
     */
    forceMonsterHouse(radius = 2): { tiles: { x: number; y: number }[] } | null {
        const at = this.player?.currentGridPosition;
        const listTiles = this.last(this.dungeonGenerationResult?.generationSteps)?.dungeon_data
            .list_tiles;
        if (!at || !listTiles) return null;

        const room: { x: number; y: number }[] = [];
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                const x = at.x + dx;
                const y = at.y + dy;
                if (listTiles[x]?.[y]?.terrain_flags.terrain_type !== 1) continue;
                if (this.dungeonState.getTileStateAt(x, y)?.hasStairs) continue;
                room.push({ x, y });
            }
        }
        if (!room.length) return null;

        this.dungeonState.markMonsterHouse(room);
        this.dungeonState.springMonsterHouse();
        this.dungeonTurnStore.addMessage('dungeon.log.tile.monster-house');
        EventBus.emit(AppEvents.MONSTER_HOUSE_TRIGGERED, { x: at.x, y: at.y });
        return { tiles: room };
    }

    /**
     * Theft (doc 30 §1.3): every Kecleon on the floor turns, 3–6 more arrive
     * with the same high-level stats and double speed as the keeper, the BGM
     * switches to the boss track, and the log has already said "Thief!".
     *
     * Host/solo pours the wave; a puppet's theft rides the `kecleonTheft`
     * intent so the HOST spawns it and every client sees the same Kecleons
     * (the same authority split as a Monster House).
     */
    private async turnShopHostile(): Promise<void> {
        if (this.shopHostilityApplied) return;
        this.shopHostilityApplied = true;
        this.dungeonTurnStore.setShopHostile(true);
        if (this.shopkeeper) this.shopkeeper.isPassive = false;
        this.musicService.play(BOSS_BATTLE_BGM, { crossfadeMs: 400 });
        if (this.session.isActive() && !this.floorSync.isHosting()) return;
        await this.spawnKecleonPosse();
    }

    /** The pursuit: extra Kecleons, levelled and quickened (BALANCE knobs). */
    private async spawnKecleonPosse(): Promise<void> {
        const engine = this.turnEngine;
        if (!engine || !this.entityGrid) return;
        const { min, max } = BALANCE.kecleonTheftWave;
        const count = min + randInt(max - min + 1);
        const level = BALANCE.kecleonStats.level;
        const moves = await getDefaultMoveset(KECLEON_SPECIES, level);
        const manager = await this.pokemonLoader.loadPokemon(
            this,
            KECLEON_SPRITE_ID,
            KECLEON_SPECIES,
            { shiny: this.shopIsPurple, animations: animationsForMoves(moves) },
        );
        // The floor can go while their sprite loads
        if (!manager || this.turnEngine !== engine) return;

        for (let i = 0; i < count; i++) {
            const at = this.findFreeMissionTile();
            if (!at) break;
            const stats = createKecleonStats();
            const kecleon = new EnemyEntity(
                `kecleon-thief-hunter-${i}-${this.dungeonTurnStore.turnNumber()}`,
                KECLEON_SPECIES,
                KECLEON_SPRITE_ID,
                at,
                this,
                new PMDAnimationDriver(this, manager),
                stats,
                [...moves],
            );
            if (!engine.addEnemy(kecleon)) continue;
            // Same replication path as any other late spawn (doc 10 §2)
            this.turnEngine?.onReinforcementSpawned?.(kecleon);
        }
        this.enemies = engine.getAllEnemies() as EnemyEntity[];
    }

    /**
     * Lay the dojo mat (dojo-config): the symmetric arena instead of a
     * generated floor. Ordering mirrors buildDungeon's — the arena builder
     * OWNS the rng stream while it runs (it re-seeds per attempt), so the
     * floor's own gameplay stream is seeded AFTER it, never before.
     */
    private buildDojoFloor(mapName: string): void {
        this.secretRoom = undefined;
        this.clearBazaarStalls();
        const bout = this.run.dojoBout();
        const headCount = this.run.sparring()?.seats.length ?? (bout ? dojoHeadCount(bout) : 2);
        this.dojoArena = buildDojoArena(this.run.runSeed(), headCount, this.run.dojoArenaRules());

        const floorSeed = this.run.floorSeed(1);
        seedGameplayRng(gameplaySeedForFloor(floorSeed));
        // Restricted trap pool: a bagless, bellyless bout has no answer to a
        // Hunger trap and no lesson in a Warp one.
        this.dungeonState.setTrapSalt(floorSeed, DOJO_TRAP_POOL);

        if (this.dungeonRenderer) this.dungeonRenderer.destroy();
        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
            mapName,
            this.dungeonLoader.atlasKey(mapName),
        );
        this.dungeonRenderer.renderTiles(this.dojoArena.tiles);
        this.dungeonState.setMoneyLevel(1);
        // The mat lays no items, and the dojo's DL is a ruleset's level cap,
        // not a loot band, so it takes the neutral key.
        this.dungeonState.processGenerationResult(this.dojoArena.tiles, NEUTRAL_LOOT_KEY);
        // Nothing to pick up and nowhere to go: the mat carries traps and
        // fighters, and that is the whole inventory of the room.
        this.itemManager?.clear();
        this.objectManager?.clear();

        this.currentMapName = mapName;
        this.dungeonLoader.unloadAllExcept(this, this.currentMapName);
    }

    private last<T>(arr: T[] | undefined | null): T | undefined {
        return arr && arr.length ? arr[arr.length - 1] : undefined;
    }

    /**
     * Snapshot the party's stats/moves so floor rebuilds don't wipe progress.
     *
     * `board` is the leader switch's (player report 2026-12-03): it adds each
     * member's tile, facing and statuses, and keeps its stat stages through
     * the rebuild, because the floor and the moment both go on. A floor
     * advance passes nothing, and its stages and statuses reset as before.
     */
    private captureCarryOver(opts: { board?: boolean } = {}): void {
        if (!this.playerAdapter) return;
        this.carryOver = {
            ...(opts.board ? { board: captureBoard(this.playerAdapter) } : {}),
            stats: { ...this.playerAdapter.stats },
            // The forme those stats are in. A Mega is the member's for the
            // expedition (owner, 2026-12-20): a leader switch hands this
            // carry to the old leader as an ally, which stays Mega
            // (`carriedMega`).
            ...(this.playerAdapter.megaForme ? { megaForme: this.playerAdapter.megaForme } : {}),
            // A move's forme (Relic Song) is the member's own: it rides with
            // the carry, to the next floor or to whoever this body becomes.
            ...(this.playerAdapter.formeSpecies ? { formeSpecies: this.playerAdapter.formeSpecies } : {}),
            moves: [...this.playerAdapter.moves],
            // PP carries across floors — each floor builds a FRESH engine +
            // PPTracker, and without this snapshot every floor advance
            // silently refilled all PP (only statuses should reset)
            pp: this.turnEngine?.getPpSnapshot(this.playerAdapter.id),
            moveLinks: this.turnEngine?.getMoveLinks(),
        };
        this.allyCarry.clear();
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            // Multiplayer escorts carry through FloorSync's shared ledger;
            // copying them into the solo carry map would let local state win.
            // One the ledger never listed (the party was opened on this very
            // floor, after it was built) has no other carry than this one.
            if (this.session.isActive() && ally.id.startsWith('escort-') && this.floorSync.escortStates()[ally.id]) {
                continue;
            }
            // Fainted allies sit out the rest of the run (PMD rule)
            if (ally.stats.hp > 0) {
                // By roster id: the next floor looks its members up by it
                this.allyCarry.set(memberIdOf(this.allyRoster, ally.id), {
                    ...(opts.board ? { board: captureBoard(ally) } : {}),
                    stats: { ...ally.stats },
                    // Its Mega rides with it, as the leader's does: to the
                    // next floor, or to the lead after a switch (owner,
                    // 2026-12-20). The stats above are already in it.
                    ...(ally.megaForme ? { megaForme: ally.megaForme } : {}),
                    ...(ally.formeSpecies ? { formeSpecies: ally.formeSpecies } : {}),
                    moves: [...ally.moves],
                    held: { item: ally.heldItem ?? null, sticky: ally.heldItemSticky === true },
                    pp: this.turnEngine?.getPpSnapshot(ally.id),
                    // Its own links (doc 30 §1.6): a partner's chain, and the
                    // old leader's after a switch, survive the rebuild.
                    moveLinks: this.turnEngine?.getMoveLinks(ally.id),
                });
            }
        }
        // Whoever had no body on this floor is still on the run.
        for (const [id, held] of this.heldBack ?? []) {
            if (held.carry && !this.allyCarry.has(id)) this.allyCarry.set(id, held.carry);
        }
    }

    /**
     * An ally that could not be put on this floor waits for the next one
     * instead of leaving the run (player report 2026-12-24), and the log
     * says so: once a floor, so not again when a leader switch rebuilds it.
     */
    private holdBack(id: string, ally: HeldBackAlly, sameFloor: boolean): void {
        this.heldBack ??= new Map();
        const said = sameFloor && this.heldBack.has(id);
        this.heldBack.set(id, { ...ally, carry: waitingCarry(ally.carry) });
        if (!said) this.sayFellBehind(ally.name);
    }

    private sayFellBehind(name: string): void {
        this.dungeonTurnStore.addMessage('dungeon.log.party.fell-behind', { name });
    }

    /**
     * A party formed while this player was out with partners: from the next
     * floor on the run is leader-only (`mayFieldLocalAllies`), and the log
     * says where they went. `lastFloor` is the roster entries that stood on
     * the floor just left.
     */
    private sayPartnersWentHome(lastFloor: ReadonlyMap<string, PmdRosterEntry>): void {
        if (this.mayFieldLocalAllies()) return;
        for (const id of new Set([...this.allyCarry.keys(), ...(this.heldBack?.keys() ?? [])])) {
            const entry = lastFloor.get(id) ?? this.heldBack?.get(id)?.entry;
            if (!entry) continue;
            this.allyCarry.delete(id);
            this.heldBack?.delete(id);
            this.sayWentHome(entry.nickname ?? entry.species);
        }
    }

    private sayWentHome(name: string): void {
        this.dungeonTurnStore.addMessage('dungeon.log.party.went-home', { name });
    }

    /** Spawn the saved party (slots 1-2) around the leader. */
    private async spawnPartyAllies(freshEntry: boolean, sameFloor = false): Promise<void> {
        // This floor's grid. Every await below can hand the scene to a
        // teardown (`cleanupTurnSystem` sets `entityGrid` to undefined: the
        // stairs, a run ending, a leader switch) or a newer build with its
        // own grid, and TypeScript keeps the check above narrowed across an
        // await, so the loop asks again (PMD-ONLINE-AG, "reading 'getAt'" of
        // undefined; the same race as PMD-ONLINE-2Z's `playerAdapter`).
        const grid = this.entityGrid;
        if (!grid || !this.playerAdapter) return;
        const lastFloor = teamByMember(this.allyRoster);
        this.allyRoster.clear();
        if (!freshEntry) this.sayPartnersWentHome(lastFloor);
        // Party runs are leader-only (doc 10 §1): each player brings just
        // their leader; personal partners/recruits stay home. Also the
        // precondition for host-authoritative enemy sync — local-only ally
        // entities would diverge every client's simulation. The whole party
        // and not the run's entrants (doc 50 §7a.5): a member still reading
        // Follow / Stay in town, or rejoining later, can walk in at any time,
        // and allies already on the floor could not be taken back. Latched
        // for the run (doc 51 §3 E): a floor built during a link blip, with
        // `peers()` briefly empty, is still a party floor.
        if (!this.mayFieldLocalAllies()) return;
        let party = (await this.saveService.getParty()).filter(m => m.partySlot > 0);
        if (this.run.isSeeded?.()) {
            // A seeded team (doc 87 §4.1): the week's preset partners, or
            // copies of your own at the synced level.
            party = await this.seededPartners(party);
        }
        if (this.run.isPit()) {
            // Everyone descends as a level-5 copy (pit-config); the real
            // entries are never written mid-pit (persistLeader gated).
            // A resumed pit run brings back the copies in its snapshot and
            // no others, whoever partners in town now — allies who fainted
            // before the Rest stay out.
            if (this.pitResumeParty) {
                const roster = await this.saveService.getRoster();
                // Read after the roster, so both name a member alike (`followRosterIds`)
                party = pausedPitTeam(this.pitResumeParty, roster).slice(1);
            }
            party = await Promise.all(party.map(m => this.pitCopyOf(m)));
        }
        const dojoBout = this.run.dojoBout();
        if (dojoBout) {
            // Your real team walks onto the mat — as level-capped copies
            // (dojo-config), so the belt measures the team, not the grind.
            const levelCap = this.run.dojoLevelCap();
            party = party.map(m => this.dojoCopyOf(m, levelCap));
        }
        // First-clear cap (doc 02 §3.1) — the same rule the leader took.
        party = party.map(m => firstClearEntrant(m, this.firstClearCap));
        for (const read of party) {
            // The register may have named it since the team was read
            const member = DungeonScene.underPresentId(this, read);
            // Mid-run rebuilds (floor advance, leader swap): only allies that
            // survived the previous floor return — fainted allies sit out the
            // rest of the run (PMD rule) and revive on the next fresh entry.
            // (Gate on freshEntry, NOT on carryOver/allyCarry contents: with
            // every ally fainted allyCarry is empty, which used to slip dead
            // allies back in at full HP.) One held back from the last floor
            // never fainted, and may have no carry yet (`holdBack`).
            if (!freshEntry && !this.allyCarry.has(member.id) && !this.heldBack?.has(member.id)) {
                continue;
            }
            if (this.entityGrid !== grid || !this.playerAdapter) return;
            // A leader switch puts everyone back on their own tile: the old
            // leader where it stood, a third member where it stood.
            const stood = this.allyCarry.get(member.id)?.board?.position;
            const pos = stood && !grid.getAt(stood)
                ? { ...stood }
                : this.allySpawnTile(this.playerAdapter.position);
            const spawned = pos !== null && await this.spawnAllyEntity(member, pos);
            // Torn down meanwhile: this build has nobody to place any more.
            if (this.entityGrid !== grid) return;
            if (spawned) {
                this.heldBack?.delete(member.id);
            } else {
                this.holdBack(member.id, {
                    name: member.nickname ?? member.species,
                    entry: member,
                    carry: this.allyCarry.get(member.id),
                }, sameFloor);
            }
        }
    }

    /**
     * Where the next ally walks in: the tutorial memory room's partner tile
     * while it is free (one behind the leader, who faces the child), else
     * the first free neighbour. That neighbour is the tile below the
     * leader, where a sprite taller than its tile overlaps the leader's.
     * With no free neighbour, the closest tile past them (`freeTileNear`).
     */
    private allySpawnTile(leader: GridPosition): GridPosition | null {
        const behind = this.tutorialMemoryLayout?.partnerAt;
        if (behind && !this.entityGrid?.getAt(behind)) return { ...behind };
        return this.freeTileNear(leader);
    }

    /**
     * A wild Pokémon asks to join (`TurnEngine.onWildRecruit`, doc 03 §3).
     *
     * The offer is always the local one: the species, level and floor coat
     * this screen showed. Only once the player says yes does an online
     * expedition, solo or party, ask the Guild Register for this recruit's
     * slot, and with a grant the recruit is written and redeemed from the
     * identity the register authored (doc 28 §3.1.9, §3.1.10). So a refusal
     * asks the server nothing and spends no slot (owner, 2026-12-09, #6029).
     * Everything else (offline, signed out, refused, too slow, a wild shown
     * shiny) is today's local recruit, unsealed. A granted rare coat on a
     * plain wild is revealed as it joins, in the log and with the shiny cue.
     *
     * On a party floor the slot is this account's alone, asked under this
     * client's own run and bearer, exactly as the floor host would ask for
     * its own: nothing here reads or sends over the party link.
     *
     * A yes is written at once, before anything is asked of the server, so a
     * page that closes while the answer is on its way has the Pokémon; a
     * grant then gives the entry its identity. A shiny's question stays on
     * the parked run from its knockout until it is answered here
     * (`recruitAsks`), and it joins this save once (`SaveService.joinShiny`).
     *
     * In the Pit only a shiny gets here (`TurnEngine.onlyShiniesJoin`). It
     * joins at its dungeon's level (`pitShinyRecruit`), which the question
     * names, and goes to storage: the team down there is level-5 copies.
     */
    private async offerWildRecruit(beaten: {
        species: string;
        level: number;
        moves: string[];
        position: GridPosition;
        shiny?: boolean;
        /** A wild Spinda's spot seed (`DungeonEntity.spotSeed`): the recruit keeps its spots. */
        spotSeed?: number;
        /** Which shiny of the run it is; absent for a plain wild, or a shiny no coat draw names. */
        coat?: ShinyCoat;
    }): Promise<'party' | 'storage' | null> {
        const inPit = this.run.isPit();
        const recruit = inPit ? await this.pitShinyRecruit(beaten) : beaten;
        const met = this.shinyMet(recruit.coat);
        const answered = (): void => {
            if (recruit.coat) this.closeRecruitAsk(recruit.coat);
        };
        // This very one joined already, on another visit to this run.
        if (met && (await this.saveService.wasShinyTaken(met))) {
            answered();
            return null;
        }
        // Roster cap (doc 28 §4): asked BEFORE the offer, so a full
        // roster never turns into a Pokémon that agreed to join and then
        // vanished, and before the slot, so it never spends one. The
        // refusal names the remedy — Set free at the team desk — and the
        // wild Pokémon simply stays wild, a shiny too (owner, 2026-12-22,
        // doc 93 §5.3).
        if (!(await this.saveService.canAddToRoster())) {
            this.dungeonTurnStore.addMessage(
                'story.register.cap.wild',
                { species: recruit.species, cap: BALANCE.rosterCap },
            );
            answered();
            return null;
        }
        const visit = recruit.coat && this.run.runInstanceId();
        // The player decides (PMD rule) — declining leaves the wild
        // pokemon where it fell and costs nothing: no request is made, so
        // no registration slot is spent (#6029).
        const accepted = await this.dialogService.confirm(
            this.wildRecruitPrompt(recruit),
            STORY_DIALOG_BACKDROP,
        );
        if (!accepted) {
            // A dialog the end of the visit closed (a Rest) is no answer:
            // the parked run still holds the question.
            if (visit !== undefined && this.run.isActive() && this.run.runInstanceId() === visit) answered();
            this.dungeonTurnStore.addMessage('dungeon.log.recruit.declined', {
                name: recruit.species,
            });
            return null;
        }
        // Accepted: on the roster before anything else.
        const joined = BALANCE.recruitReceipts
            ? await this.joinKept(met, recruit, inPit)
            : met
            ? await this.joinShiny(met, recruit, inPit)
            : await this.saveService.addToRoster(recruit.species, recruit.level, {
                  moves: recruit.moves,
                  shiny: recruit.shiny === true,
                  ...(recruit.spotSeed !== undefined ? { spotSeed: recruit.spotSeed } : {}),
                  ...(inPit ? { toStorage: true } : {}),
                  origin: 'wild',
              });
        if (!joined) return null;
        // Only now is the slot asked (§3.1.9 step 4).
        const grant = BALANCE.recruitReceipts ? null : await this.askRecruitSlot(recruit);
        const entry = grant ? await this.joinGrantedRecruit(grant, recruit, joined.id) : joined;
        if (!entry) return null;
        const placement = await this.placeWildRecruit(entry, recruit.position);
        // A rare coat the register granted to a wild that was plain on the
        // floor: the offer never showed it, so the log says so in words. The
        // sound and sparkle below are not enough on their own.
        if (entry.shiny === true && recruit.shiny !== true) {
            this.dungeonTurnStore.addMessage('dungeon.log.recruit.sparkle', {
                name: recruit.species,
            });
        }
        // A shiny that joined is celebrated as it was found (owner
        // 2026-12-06): the sparkle off its body where it stood up, and the
        // sound either way. The coat is the entry's: the floor coat, or a
        // rare coat the grant brought.
        if (entry.shiny === true) this.cueShinyRecruit(placement === 'party' ? recruit.position : null);
        if (BALANCE.recruitReceipts) await this.registerList.sayNoAccount();
        return placement;
    }

    /** A shiny of the Pit as it joins: at its dungeon's level (`pitShinyJoinLevel`), with that level's moves. */
    private async pitShinyRecruit<T extends { species: string; level: number; moves: string[]; coat?: ShinyCoat }>(beaten: T): Promise<T> {
        const level = pitShinyJoinLevel(beaten.coat?.floor ?? this.dungeonTurnStore.floorNumber(), beaten.level);
        return level === beaten.level ? beaten : { ...beaten, level, moves: await getDefaultMoveset(beaten.species, level) };
    }

    /**
     * The shiny the player said yes to, written once whichever page or tab
     * asked, then marked as joined and its question closed, in that order: a
     * page that closes in between finds it on the roster and does not ask
     * again (`askOpenRecruits`). Null when it joined before and has left.
     */
    private async joinShiny(
        met: ShinyMet,
        recruit: { species: string; level: number; moves: string[]; spotSeed?: number },
        toStorage: boolean,
    ): Promise<PmdRosterEntry | null> {
        const entry = await this.saveService.joinShiny(met, recruit, toStorage);
        await this.settleJoinedShiny(met);
        return entry;
    }

    /**
     * With receipts on: the yes is kept whole, and a shiny's mark with it,
     * before the Pokémon is written (`RecruitReceiptsService.join`). Then its
     * question comes off the run. Null when that shiny joined before.
     */
    private async joinKept(
        met: ShinyMet | null,
        recruit: { species: string; level: number; moves: string[]; shiny?: boolean; spotSeed?: number; coat?: ShinyCoat },
        toStorage: boolean,
    ): Promise<PmdRosterEntry | null> {
        const { species, level, moves, spotSeed } = recruit;
        const joined = await this.recruitReceipts.join({
            id: met ? shinyRosterId(met, species) : newRecruitId(species),
            join: {
                species,
                level,
                moves,
                ...(recruit.shiny === true ? { shiny: true } : {}),
                ...(spotSeed !== undefined ? { spotSeed } : {}),
                ...(toStorage ? { toStorage } : {}),
                origin: 'wild',
            },
            ...(met ? { shiny: met } : {}),
        }, this.receiptWanted(recruit));
        if (recruit.coat) this.closeRecruitAsk(recruit.coat);
        return typeof joined === 'string' ? null : joined;
    }

    /** What a wild one's receipt is asked with, or undefined where the register files none (doc 28 §3.1.16). */
    private receiptWanted({ species, shiny, coat }: { species: string; shiny?: boolean; coat?: ShinyCoat }): ReceiptWanted | undefined {
        const open = this.acquisitionRun;
        if (this.secretRoom || !this.mayAskAcquisition() || !open || open.runId !== this.run.runInstanceId()) return undefined;
        // A shiny is filed by its draw under the run's number, or not at all
        if (shiny === true && (!coat || !open.ask.numberKey)) return undefined;
        const floor = coat?.floor ?? this.dungeonTurnStore.floorNumber();
        const { eligible } = acquisitionEligibility({
            catalogVersion: ACQUISITION_CATALOG_VERSION,
            dungeonId: open.ask.dungeonId,
            floor,
            species,
        });
        if (!eligible) return undefined;
        return {
            run: open.ask,
            // The gender is the kept one's (`KeptRecruitsStore.keep`)
            ask: { kind: 'wild', floor, species, gender: null, ...(shiny === true && coat ? { coatDraw: coat.draw } : {}) },
        };
    }

    /** The same for this floor's boss, or its Pit trial's prize. One the save has no name for is not kept, so it gets none. */
    private bossReceiptWanted({ species, shiny }: Pick<RecruitJoin, 'species' | 'shiny'>, member?: BossGroupMember): ReceiptWanted | undefined {
        const open = this.acquisitionRun;
        if (!open || open.runId !== this.run.runInstanceId() || !this.bossMet(member?.slot)) return undefined;
        const ask = bossReceiptAsk(open.ask, {
            species,
            shiny: shiny === true,
            floor: this.dungeonTurnStore.floorNumber(),
            slot: member?.slot ?? 0,
        });
        return ask ? { run: open.ask, ask } : undefined;
    }

    /** The same for the Pit's mini boss `met`, on whichever floor it fell. */
    private miniBossReceiptWanted({ floor }: ShinyMet, { species, shiny }: Pick<RecruitJoin, 'species' | 'shiny'>): ReceiptWanted | undefined {
        const open = this.acquisitionRun;
        if (!open || open.runId !== this.run.runInstanceId()) return undefined;
        const ask = pitMiniReceiptAsk(open.ask, { species, shiny: shiny === true, floor });
        return ask ? { run: open.ask, ask } : undefined;
    }

    /** That shiny is this save's: say so on the save, then take its question off the run. */
    private async settleJoinedShiny(met: ShinyMet): Promise<void> {
        await this.saveService.noteShinyTaken(met)
            .then(() => this.closeRecruitAsk(met))
            .catch(this.crashReports.reportRejection('dungeon/shiny-joined'));
    }

    /**
     * Ask for every beaten shiny whose question this visit has not put yet:
     * one the run was parked with unanswered, or one of our own knockouts
     * that only a catch-up told us of (`adoptSharedFloor`). And for a mini
     * boss of the Pit, whose question only ever comes this way. The same Pokémon,
     * on the tile it fell on when that is this floor and still free,
     * otherwise beside the leader. One that did join before the page closed
     * is settled without a word.
     */
    private async askOpenRecruits(): Promise<void> {
        try {
            for (const ask of this.run.takeUnaskedRecruits()) {
                const { species, level, moves, spotSeed, floor, draw } = ask;
                const met = this.shinyMet(ask);
                if (met && (await this.saveService.hasShinyJoined(met, species))) {
                    await this.settleJoinedShiny(met);
                    continue;
                }
                if (!this.turnEngine || !this.run.isActive()) return;
                if (draw === PIT_MINI_BOSS_DRAW) {
                    if (met) await this.askMiniBoss(met, ask);
                    continue;
                }
                await this.turnEngine.offerRecruit({
                    species,
                    level,
                    moves: [...moves],
                    position: this.openAskTile(ask),
                    shiny: true,
                    ...(spotSeed !== undefined ? { spotSeed } : {}),
                    coat: { floor, draw },
                });
            }
        } catch (error) {
            this.crashReports.reportRejection('dungeon/open-recruit')(error);
        }
    }

    /** A mini boss of the Pit asks to join: a boss's question, not a wild's (`pit-mini-boss-ask.ts`). */
    private askMiniBoss(met: ShinyMet, ask: PmdRecruitAsk): Promise<void> {
        const visit = this.run.runInstanceId();
        return askPitMiniBoss({
            saveService: this.saveService,
            dialogService: this.dialogService,
            dungeonTurnStore: this.dungeonTurnStore,
            trans: this.trans,
            registerList: this.registerList,
            inParty: () => this.session.isActive() && entrantPeers(this.session.peers()).length > 0,
            sameVisit: () => this.run.isActive() && this.run.runInstanceId() === visit,
            close: () => this.closeRecruitAsk(met),
            receipt: boss => this.miniBossReceiptWanted(met, boss)?.ask,
            joinOnce: async (id, recruit) => {
                if (!BALANCE.recruitReceipts) return false;
                await this.recruitReceipts.join({ id, join: recruit, shiny: met }, this.miniBossReceiptWanted(met, recruit));
                return true;
            },
            sayNoAccount: async () => { if (BALANCE.recruitReceipts) await this.registerList.sayNoAccount(); },
            settle: () => this.settleJoinedShiny(met),
        }, met, ask);
    }

    private openAskTile({ floor, x, y }: PmdRecruitAsk): GridPosition {
        const fell = { x, y };
        const here = floor === this.dungeonTurnStore.floorNumber() && !this.secretRoom && !this.inBossArena();
        if (here && this.ringWalkable()(x, y) && !this.entityGrid?.getAt(fell)) return fell;
        const leader = this.playerAdapter?.position ?? fell;
        return this.freeTileNear(leader) ?? leader;
    }

    /** Where a recruit that said yes goes: a body on this floor, or the party or storage for later. */
    private async placeWildRecruit(entry: PmdRosterEntry, position: GridPosition): Promise<'party' | 'storage'> {
        // A party floor holds no local-only ally (doc 51 §3 E): the roster
        // write above is ours alone (recruitment.ts), but a body on the
        // floor would fight and take tiles on this screen only. The
        // recruit keeps its party slot and walks in on the next solo run.
        if (entry.partySlot > 0 && !this.mayFieldLocalAllies()) return 'party';
        if (entry.partySlot > 0 && this.entityGrid) {
            const spawned = await this.spawnAllyEntity(entry, position);
            if (spawned) {
                await this.noteTeammateJoined(entry.id);
                return 'party';
            }
            // Couldn't materialize the sprite — demote to storage
            await this.saveService.updateRosterEntry(entry.id, { partySlot: -1 });
            return 'storage';
        }
        return entry.partySlot > 0 ? 'party' : 'storage';
    }

    /**
     * One joined the team on this floor, after the floor's save: the parked
     * row learns of it, holding what it came with, so a reload puts its slot
     * back like the others' (`parked-hands.ts`).
     */
    private async noteTeammateJoined(rosterId: string): Promise<void> {
        const id = this.parkedRowId();
        const joined = DungeonScene.handsToSave(this).find(member => member.rosterId === rosterId);
        if (id === null || !joined) return;
        await this.db.noteRunTeammate(id, this.run.runSeed(), joined)
            .catch(this.crashReports.reportRejection('dungeon/teammate-joined'));
    }

    /**
     * A shiny recruit's cue: the shiny sound, and the sparkle off the new
     * teammate's body when one stood up at `at` (null: it went to the party
     * for later or to storage, so there is no body to sparkle off). Local
     * presentation; still under reduced motion (`shiny-sparkle.ts`).
     */
    private cueShinyRecruit(at: GridPosition | null): void {
        void this.battleSfx.play(SHINY_SIGHTING_SFX.key, { volume: SHINY_SIGHTING_SFX.volume });
        const body = at ? (this.entityGrid?.getAt(at) as EnemyEntity | undefined) : undefined;
        if (!body?.isAlly || typeof body.cinematicTarget !== 'function') return;
        void playShinySparkle(
            this,
            () => (body.stats.hp > 0 ? body.cinematicTarget() : null),
            prefersReducedMotion(),
        );
    }

    /**
     * The recruit offer (`DialogService.confirm`): always the local one, the
     * floor coat and the species and level the wild showed. The register's
     * slot is asked only after a yes (`offerWildRecruit`), so nothing it
     * might grant can be shown here. Its note says whether this one can be
     * registered after the run, by the rule its receipt is asked under
     * (`receiptWanted`), and the places left today.
     */
    private wildRecruitPrompt(recruit: { species: string; level: number; shiny?: boolean; coat?: ShinyCoat }): ConfirmData {
        const shiny = recruit.shiny === true;
        const params = { name: recruit.species, level: recruit.level };
        const t = (key: string): string => {
            const value = this.trans.instant(key, params);
            return typeof value === 'string' ? value : key;
        };
        return {
            title: t(shiny ? 'story.dungeon.recruit.title-shiny' : 'story.dungeon.recruit.title'),
            body: t(shiny ? 'story.dungeon.recruit.body-shiny' : 'story.dungeon.recruit.body'),
            note: BALANCE.recruitReceipts ? this.registerList.askLine(this.receiptWanted(recruit)?.ask) : undefined,
            confirmLabel: t('story.dungeon.recruit.accept'),
            cancelLabel: t('story.dungeon.recruit.decline'),
        };
    }

    /**
     * Ask the Guild Register for this recruit's slot (§3.1.9 step 4), once
     * the player has accepted the offer, or null for a local recruit. A
     * refused offer never comes here, so it spends no slot. Never asked for a wild shown shiny (decision
     * C1: it keeps its floor coat, unsealed — on a party floor that coat
     * may be a peer's word, `enemyReinforced`, and it seals nothing either
     * way), outside an expedition, in a detour room, or before the run
     * grant has landed. A refusal puts its keyed line in the log, once per
     * run.
     */
    private async askRecruitSlot(recruit: {
        species: string;
        shiny?: boolean;
    }): Promise<AcquisitionSlotGrant | null> {
        if (recruit.shiny === true || this.secretRoom || !this.mayAskAcquisition()) return null;
        const open = this.acquisitionRun;
        if (!open || open.runId !== this.run.runInstanceId()) return null;
        if (!open.grant) {
            if (open.missed) this.sayAcquisitionRefusal(open.missed);
            return null;
        }
        const answer = await this.guildRegistry.requestSlot({
            run: open.grant,
            floor: this.dungeonTurnStore.floorNumber(),
            species: recruit.species,
            requestKey: newIdempotencyKey(),
        });
        if (answer.ok) return answer.grant;
        this.sayAcquisitionRefusal(answer);
        return null;
    }

    /**
     * The player said yes to a granted offer: queue, give the entry already
     * on the roster (`localId`) the reserved id and the granted identity,
     * redeem (`acceptGrant`). The recruit is caught whatever the redemption
     * says. Should the call itself fail, the entry on the roster is the one
     * that joins: the granted one, unsealed, or still the local one. Null
     * only when the player set it free meanwhile.
     */
    private async joinGrantedRecruit(
        grant: AcquisitionSlotGrant,
        recruit: { level: number; moves: string[]; spotSeed?: number },
        localId: string,
    ): Promise<PmdRosterEntry | null> {
        try {
            return (await this.guildRegistry.acceptGrant(grant, {
                level: recruit.level,
                moves: recruit.moves,
                ...(recruit.spotSeed !== undefined ? { spotSeed: recruit.spotSeed } : {}),
                replaces: localId,
            })).entry;
        } catch (error) {
            this.crashReports.reportRejection('dungeon/recruit-redeem')(error);
            const roster = await this.saveService.getRoster();
            return roster.find(row => row.id === grant.acquisitionKey) ?? roster.find(row => row.id === localId) ?? null;
        }
    }

    /**
     * Expeditions only (§3.1.9 step 1): no raid, Pit, dojo, tutorial or
     * free-roam. A party run asks like a solo one (§3.1.10): per account,
     * and the floor host no differently from anyone else.
     */
    private mayAskAcquisition(): boolean {
        return this.run.isActive() && this.run.capRunKind() === 'expedition';
    }

    /**
     * Ask for this run's acquisition run (§3.1.5 call 1) in the background,
     * on the run's fresh entry (a resume and a party join included), after
     * the home bag is carried in. Its Idempotency-Key is minted once, here,
     * for this run instance. A miss is kept so the first recruit can say why.
     *
     * The ask carries the bag the run carried in (#6247, `runGrantAsk`, whose
     * header lists the entries that ask none and why), so the bag is on the
     * server from the entry on, with no request of its own. Every kind asks
     * (job 9023): a story descent, the Pit, a raid or a dojo bout opens a
     * loadout-only run, whose grant only links a Rest's upload to its entry
     * (`runKey`); recruit slots stay an expedition's (`mayAskAcquisition`),
     * and a refusal of such a run is never said in the log.
     *
     * A party run (§3.1.10) sends its shared run id as `partyRunId`, the
     * audit link between the members' own runs and nothing more. Late
     * joiners and rejoiners come through here on their own entry, so their
     * pace clock starts then. The id goes only in its uuid form: a starter
     * that sent none is `legacy-<runSeed>` here, and the shared seed is
     * never sent (it would look like evidence, and it is not).
     */
    private openAcquisitionRun(): void {
        this.acquisitionRefusalsSaid.clear();
        this.acquisitionRun = null;
        const bag = this.dungeonTurnStore.inventory();
        this.carriedInLoadout = runItemRows(bag);
        const def = this.run.isActive() ? this.run.dungeon() : null;
        const planned = runGrantAsk({
            // The activity the run parks under: the Pit's and a raid's own
            // id for their loadout-only runs, the dungeon's otherwise.
            dungeonId: def ? savedRunIdFor(this.run, def) : undefined,
            kind: this.run.capRunKind(),
            runInstanceId: this.run.runInstanceId(),
            partyRun: !this.mayFieldLocalAllies(),
            bag,
            numberKey: this.run.numberKey?.() ?? null,
            pitOrder: this.run.pitOrder?.(),
            requestKey: newIdempotencyKey(),
        });
        if ('skip' in planned) return;
        // One key for the run, and the same request on every retry
        // (`askRunGrant`): a run that got no answer asks again while it
        // lasts, its loadout with it.
        const ask = planned.ask;
        const open: NonNullable<DungeonScene['acquisitionRun']> = {
            runId: this.run.runInstanceId(),
            ask,
            grant: null,
        };
        this.acquisitionRun = open;
        void askRunGrant(() => this.guildRegistry.requestRunGrant(ask), {
            waits: BALANCE.acquisitionRunRetryMs,
            alive: () => this.acquisitionRun === open && this.run.runInstanceId() === open.runId,
            onMiss: miss => {
                open.missed = miss;
            },
        })
            .then(answer => {
                if (!answer) return;
                if (answer.ok) {
                    open.grant = answer.grant;
                    if (BALANCE.recruitReceipts) {
                        this.recruitReceipts.runOpened(ask.requestKey, answer.grant.runKey);
                        void this.registerList.readPlaces();
                    }
                } else open.missed = answer;
            })
            .catch(this.crashReports.reportRejection('dungeon/acquisition-run'));
    }

    /**
     * A signed-in player's run that has no number says at its start what that
     * means for the Pokémon that join on it (doc 28 §3.1.17): the register
     * was out of reach, or the party's host has no account. An expedition
     * says it of its shinies, the Pit of its prizes.
     */
    private sayNoRunNumber(): void {
        if (!BALANCE.recruitReceipts || !this.auth.isSignedIn() || this.run.numberKey() !== null) return;
        const id = this.run.dungeon()?.id;
        const hostSignedOut = this.run.starterSignedOut();
        if (this.run.isActive() && this.run.capRunKind() === 'pit') {
            this.dungeonTurnStore.addMessage(
                hostSignedOut ? 'story.register.run.pit-host-signed-out' : 'story.register.run.pit-no-number',
            );
        } else if (this.mayAskAcquisition() && id && acquisitionDungeon(id)) {
            this.dungeonTurnStore.addMessage(
                hostSignedOut ? 'story.register.run.host-signed-out' : 'story.register.run.no-number',
            );
        }
    }

    /**
     * A Pit trial's prize says whether it can be registered, and if not, the
     * next one that can (doc 103 §7). Nothing where none of the run's can:
     * its start said why (`sayNoRunNumber`).
     */
    private sayPrizeRegisters(name: string): void {
        if (!BALANCE.recruitReceipts || !this.auth.isSignedIn() || this.run.numberKey() === null) return;
        const floor = this.dungeonTurnStore.floorNumber();
        if (isPitReceiptFloor(floor)) this.dungeonTurnStore.addMessage('dungeon.log.recruit.trial-registers', { name });
        else this.dungeonTurnStore.addMessage('dungeon.log.recruit.trial-unregistered', { name, floor: nextPitReceiptFloor(floor) });
    }

    /**
     * A refused run or slot says so in the log, in the Register's words
     * (`story.register.acquisition.*`), once per code per run. Only a
     * server's refusal: offline, timed out or signed out stays quiet, as
     * play did before the protocol.
     */
    private sayAcquisitionRefusal(answer: AcquisitionAnswer<unknown>): void {
        if (answer.ok || answer.reason !== 'refused') return;
        const key = acquisitionRefusalKey(answer.code);
        if (this.acquisitionRefusalsSaid.has(key)) return;
        this.acquisitionRefusalsSaid.add(key);
        this.dungeonTurnStore.addMessage(key);
    }

    /**
     * The one door for a local ally's body on this floor — the saved party
     * and a wild recruit alike (`coop-allies.ts`).
     */
    private mayFieldLocalAllies(): boolean {
        // A seeded run is solo by rule (doc 87 §4.1): never a party run, so
        // its own team walks in whoever else is in the room.
        if (this.run.isSeeded?.()) return true;
        return mayFieldLocalAllies({
            partyRun: this.run.partyRun(),
            sessionActive: this.session.isActive(),
            peerCount: this.session.peers().length,
        });
    }

    private async spawnAllyEntity(
        read: PmdRosterEntry,
        position: GridPosition,
    ): Promise<boolean> {
        let entry = read;
        // Read again after the loads below, as in `spawnPartyAllies`.
        const grid = this.entityGrid;
        if (!grid) return false;
        // Who it is; `drawnSpriteId` below is what it is drawn as. A partner
        // with no sprite of its own (Tranquill) walks in as the Substitute
        // doll: asked for under its own number, the load found no manifest
        // and it never joined the run (player report 2026-12-24).
        const pokemonId = String(entry.dexNo).padStart(4, '0');
        const carry = this.allyCarry.get(entry.id);
        // Only the LEADER Mega Evolves, but a Mega stays on its member for the
        // expedition (owner, 2026-12-20): an ally that Mega Evolved while it
        // led, or the Mega leader a switch just stood down, comes back Mega,
        // from its carry (`carriedMega`), across the stairs and through a
        // switch alike. An ally that never led spawns in its base form,
        // whatever it holds. A fresh run has no carry, so everyone starts
        // base. Co-op teammates are peers, each their own leader.
        // An ally's own moves decide its animation set the same way an
        // enemy's do, so they are resolved BEFORE the sprite: the carried
        // set first (it survives a floor change), then the roster entry's,
        // then the species default.
        const moves = carry
            ? [...carry.moves]
            : entry.moves.length > 0
              ? [...entry.moves]
              : await getDefaultMoveset(entry.species, entry.level);
        // The forme a move switched it into this run (Relic Song), carried
        // with it: its stats already are, and its sprite is drawn in it.
        // With no carry (the run's first floor) it is the forme chosen in
        // town, its stats built in it below.
        const forme = carry ? carriedForme(entry, carry) : townEntryForme(entry);
        const mega = carry ? carriedMega(entry, carry) : undefined;
        const manager = await this.pokemonLoader.loadPokemon(this, drawnSpriteId(pokemonId), entry.species, {
            ...spriteVariantFor(inBodyForme(entry, forme)),
            ...(mega ? { mega: mega.forme } : {}),
            animations: animationsForMoves(moves),
        });
        if (!manager) return false;

        // A carry's stats are already in the forme it was built in, a Mega
        // included (`carriedMega` above names it for the body and coat).
        const stats = carry ? statsAfterRebuild(carry) : createRosterStats(entry, forme);
        // IQ (doc 16) — allies get their own IQ skills too; Brick Tough once.
        stats.iq = entry.iq ?? 0;
        stats.iqGroup = iqGroupFor(entry.dexNo, getPMDSpecies(entry.species)?.eggGroups ?? []);
        setIqSkillsOff(stats, entry.iqSkillsOff);
        // Roster gender for Infatuation (see the leader's copy of this line).
        stats.gender = entry.gender;
        // What it wears, nudges and all (parent #7316).
        const look = await this.appearance.getLook(entry.id);
        // The floor went while the sprite loaded: this ally is nobody's now.
        if (this.entityGrid !== grid) return false;
        // Nor may it stand under an id the register replaced meanwhile.
        entry = DungeonScene.underPresentId(this, entry);
        // The tile was picked BEFORE the sprite load above — anything else
        // spawning in that window could have taken it. Re-check now, right
        // before the placement, so the ally never lands on an occupied tile.
        let spot = position;
        if (grid.getAt(spot)) {
            const free = this.freeTileNear(this.playerAdapter?.position ?? spot);
            if (!free) return false;
            spot = free;
        }

        // Its number rides along, as the leader's does (`leaderDriver`): a
        // doll's emote bubble still shows the partner's own face.
        const driver = new PMDAnimationDriver(this, manager, pokemonId);
        driver.setAccessories(look.ids, look.fit);
        const ally = new EnemyEntity(
            entry.id,
            entry.species,
            pokemonId,
            { ...spot },
            this,
            driver,
            stats,
            moves,
        );
        ally.isAlly = true;
        ally.isRosterMember = true;
        ally.isShiny = entry.shiny === true;
        ally.looks = portraitLooksOf(entry);
        ally.formeSpecies = forme;
        ally.megaForme = mega?.forme;
        ally.nickname = entry.nickname;
        // What it left the last floor with (`PartyCarry.held`), else what it
        // brought from home.
        putInHand(ally, carry?.held ?? { item: entry.heldItem ?? null, sticky: entry.heldItemSticky === true });
        // A roster Pokémon fights with, and earns, the team's move ranks (doc 87 §4)
        ally.moveRanks = DungeonScene.teamMoveRanks(this);
        // A carry's stats are the live ones, which already hold the held
        // item's bonus: adding it again stacked a band's +10 on every floor
        // and every leader switch. Only a fresh body gets it here, which is
        // what the leader has always done (its carry replaces its stats).
        if (!carry) this.applyHeldBonuses(ally);
        if (carry?.board) this.restoreBoardState(ally, carry.board);
        if (!grid.add(ally)) {
            ally.destroy();
            return false;
        }
        this.allyRoster.set(entry.id, entry);
        return true;
    }

    // ─── Mid-dungeon leader switch (doc 30 §1.5) ───

    /**
     * The scene's half of the switch guard, pushed into the store so the
     * ground menu can grey the entry out on the same facts. Three reasons
     * only this side knows about:
     *  - a cutscene (boss intro/outro) owns the floor;
     *  - pit and dojo entrants are discarded COPIES, so promoting one would
     *    reorder the real roster on behalf of a Pokemon that isn't there;
     *  - an MP session with peers: party runs are leader-only (doc 10 §1),
     *    so the only other party sprites are peer mirrors, never ours.
     */
    private refreshLeaderSwitchLock(): void {
        this.dungeonTurnStore.setLeaderSwitchLocked(
            this.cutsceneActive ||
                this.bossIntroActive ||
                this.run.isPit() ||
                this.run.isSeeded?.() ||
                this.run.isDojo() ||
                (this.session.isActive() && this.session.peers().length > 0),
        );
    }

    /**
     * The seven steps of a switch, bound to this scene (`leader-switch.ts`
     * owns the order and the refusals; this owns the machinery).
     */
    private leaderSwitchHost(): LeaderSwitchHost {
        return {
            request: (allyId: string) => {
                this.refreshLeaderSwitchLock();
                const candidates: SwitchCandidate[] = (this.entityGrid?.getAllAllies() ?? [])
                    // Party members only: an escort is a protected NPC and a
                    // peer mirror belongs to another client's input.
                    .filter(ally => !ally.isRemotePeer && this.allyRoster.has(ally.id))
                    .map(ally => ({
                        id: ally.id,
                        speciesName: ally.speciesName,
                        ...(ally.nickname ? { nickname: ally.nickname } : {}),
                        pokemonId: ally.pokemonId,
                        tile: { ...ally.position },
                        fainted: ally.stats.hp <= 0,
                    }));
                return {
                    candidates,
                    allyId,
                    dungeonActive: this.dungeonTurnStore.dungeonActive(),
                    playerTurn: this.dungeonTurnStore.isPlayerTurn(),
                    canSwitchLeader: this.dungeonTurnStore.canSwitchLeader(),
                    locked: this.dungeonTurnStore.leaderSwitchLocked(),
                };
            },
            // Regenerator: the old leader heals as it hands over the lead,
            // before `captureParty` writes its carry.
            leaderStepsDown: () => {
                this.turnEngine?.regenerateOnLeaving('leader');
            },
            captureParty: () => this.captureCarryOver({ board: true }),
            repointCarry: (allyId: string) => {
                const promoted = repointPartyCarry(
                    this.carryOver,
                    this.allyCarry,
                    memberIdOf(this.allyRoster, allyId),
                    this.leaderEntry?.id,
                );
                if (!promoted) return false;
                this.carryOver = promoted;
                return true;
            },
            promoteInRoster: async (allyId: string) => {
                // The roster is what run-end persistence writes through, so
                // it has to move BEFORE the rebuild: spawnPartyAllies reads
                // `partySlot > 0`, which is how the old leader comes back as
                // an ally and the new one stops being spawned as one.
                await this.saveService.setLeader(memberIdOf(this.allyRoster, allyId));
                const promoted = await this.saveService.getLeader();
                // A Mega is its member's for the expedition (owner,
                // 2026-12-20): the promoted member leads as the Mega it was
                // as an ally (its carry, repointed to the leader's slot, is
                // already in that forme), and the old leader keeps its own
                // as an ally. Mega Evolving stays the leader's own act.
                this.leaderMega =
                    promoted && this.carryOver ? carriedMega(promoted, this.carryOver) : undefined;
                // A move's forme is the member's own: the promoted member
                // leads in the forme it stood in (its carry, repointed to the
                // leader's slot), and the old leader keeps its own as an ally.
                this.leaderForme = this.carryOver?.formeSpecies;
                this.devLeaderCoat = undefined;
                // The save hands back the REAL entry; the run goes on under
                // the cap it entered with (the carried stats already are).
                this.leaderEntry = promoted
                    ? firstClearEntrant(promoted, this.firstClearCap)
                    : this.leaderEntry;
                // Presence describes the leader, and only `loadLocalIdentity`
                // ever writes its species — the 100ms status beat below cannot
                // (see `updateLocalStatus`'s allowlist). Without this, peers
                // whose mirror of us survives the switch keep the old sprite.
                await this.session.reannounceIdentity();
            },
            rebuildLeader: async (pokemonId: string, at: GridPosition) => {
                await this.rebuildLeaderSprite(pokemonId, { at, captureCarry: false });
            },
            resetTargeting: () => this.player?.resetTargeting(),
            announce: (candidate: SwitchCandidate) => {
                this.dungeonTurnStore.addMessage(
                    'story.party.switch.done',
                    { name: entityName(candidate) },
                );
            },
        };
    }

    /** Map an in-dungeon entity id to its roster id: the leader entity is
     *  'player'; allies carry their roster id. Enemies/wilds → undefined. */
    private rosterIdFor(entityId: string): string | undefined {
        if (entityId === 'player') return this.leaderEntry?.id;
        return this.allyRoster.get(entityId)?.id;
    }

    /**
     * The Guild Register can name a member anew while the run is on: the hub
     * asks and does not wait (`syncPending`), and the player may have set out
     * by the time the receipt lands. Its entry is under the new id from then
     * on (`SaveService.adoptRegisteredId`), so all this visit holds by the old
     * one follows; its body stands on under the id it came with (`team-ids.ts`).
     *
     * Static, as `teamItemHolders` is, so the scene doubles the specs drive
     * need none of it (nor the service: hence the `?.`).
     */
    private static followRosterIds(scene: DungeonScene): void {
        scene.rosterIds?.unsubscribe();
        scene.rosterIds = scene.rosterIdentity?.renames.subscribe(({ from, to }) => {
            const idOf = (id: string) => (id === from ? to : id);
            if (scene.leaderEntry?.id === from) scene.leaderEntry = { ...scene.leaderEntry, id: to };
            renameTeamMember(scene.allyRoster, from, to);
            renameKey(scene.allyCarry, from, to);
            renameHeldBack(scene.heldBack, from, to);
            renameKey(scene.stagedRosterTeach, from, to);
            if (scene.pitResumeParty) scene.pitResumeParty = withMemberIds(scene.pitResumeParty, idOf);
            const vitals = scene.pendingVitalsRestore;
            if (vitals) scene.pendingVitalsRestore = { ...vitals, party: withMemberIds(vitals.party, idOf) };
        });
    }

    /** The id a roster member goes by now, given one read before an await. */
    private static presentId(scene: DungeonScene, id: string): string {
        return scene.rosterIdentity?.currentId(id) ?? id;
    }

    /** An entry read before an await, under the id its member goes by now. */
    private static underPresentId<T extends PmdRosterEntry>(scene: DungeonScene, entry: T): T {
        const id = DungeonScene.presentId(scene, entry.id);
        return id === entry.id ? entry : { ...entry, id };
    }

    /**
     * A leader switch puts a party body back as it stood (`BoardCarry`):
     * facing the way it faced, holding what it held, with its statuses,
     * their badges and its stage arrows (the rig reads live stats).
     */
    private restoreBoardState(body: EnemyEntity, board: BoardCarry): void {
        body.statuses = structuredClone(board.statuses);
        putInHand(body, board.held);
        body.warpTo(body.position, board.direction);
        body.updateStatusIndicator(body.statuses);
    }

    /** Flat held-item stat bonuses (Power Band etc., doc 06 §3.5), never a Klutz holder's. */
    /**
     * Who a team body is to the bag hook (`ExclusiveBagSource.member`): the
     * leader and a roster ally by roster id (an ally's body id IS its roster
     * id), anyone else (a story guest, a fresh recruit) as nobody's.
     *
     * A party run's escort client is left out (doc 88 §11.3, still so after
     * EX-1e brought the party's sets in): its max HP crosses floors in the
     * shared carry (`floorSync.carriedEscort`) without the record of what the
     * bag gave it, so a grant would be added again on every floor.
     */
    private exclusiveMember(body: DungeonEntity): { rosterId: string | null } | null {
        if (body.isPlayer) return { rosterId: this.leaderEntry?.id ?? null };
        if (this.allyRoster.has(body.id)) return { rosterId: memberIdOf(this.allyRoster, body.id) };
        if (body.id.startsWith('escort-') && this.session.isActive()) return null;
        return { rosterId: null };
    }

    private applyHeldBonuses(entity: { heldItem?: string | null; stats: EntityStats }): void {
        const held = heldBonuses(entity);
        if (!held) return;
        entity.stats.atk += held.atk ?? 0;
        entity.stats.def += held.def ?? 0;
        entity.stats.spAtk += held.spAtk ?? 0;
        entity.stats.spDef += held.spDef ?? 0;
        addCombatBonus(entity.stats, 'atk', held.atk ?? 0);
        addCombatBonus(entity.stats, 'def', held.def ?? 0);
        addCombatBonus(entity.stats, 'spAtk', held.spAtk ?? 0);
        addCombatBonus(entity.stats, 'spDef', held.spDef ?? 0);
    }

    /** A free ground tile beside `center` (never water, lava or a chasm, #6099). */
    private findAdjacentFreeTile(center: GridPosition): GridPosition | null {
        const data = this.dungeonRenderer.getDataManager();
        for (const { x: dx, y: dy } of ALLY_SPAWN_OFFSETS) {
            const pos = { x: center.x + dx, y: center.y + dy };
            if (isGroundAt(data, pos.x, pos.y) && !this.entityGrid?.getAt(pos)) {
                return pos;
            }
        }
        return null;
    }

    /**
     * Where an ally walks in beside `center`: a free neighbour, else the
     * closest free ground a walker reaches from there (`escortSpawnTile`'s
     * search). A corridor or a stairs tile at the water's edge has too few
     * neighbours for a whole team (player report 2026-12-24). Null when all
     * the ground joined to `center` is taken.
     */
    private freeTileNear(center: GridPosition): GridPosition | null {
        const grid = this.entityGrid;
        return this.findAdjacentFreeTile(center)
            ?? escortSpawnTile(center, [], this.ringWalkable(), (x, y) => !grid?.getAt({ x, y }));
    }

    /** A teammate's KO was ordered first — mirror the removal (doc 10 §2). */
    /**
     * Cold join (doc 10 §2): we built this floor from the shared run seed a
     * moment ago and the host has just handed us what the party actually
     * sees. The reducer half is already applied — this settles the half that
     * lives in the SCENE, in the order a late arrival needs it:
     *
     * - enemies the party already killed are removed rather than left for us
     *   to fight alone,
     * - reinforcements poured in before we arrived (a robbed shop's wave)
     *   are spawned,
     * - we step off any tile a teammate is standing on, because our spawn
     *   ring was computed from a party roster the others no longer share —
     *   our peer id changed when the page reloaded,
     * - and we tell the host where we are, since it has never heard from us.
     *
     * A HANDOVER (doc 51 §3 B) lands here too: we hosted, or followed, a
     * stream the rightful host never saw, and took its floor instead. The
     * same settling applies, except the remembered spot — that belongs to a
     * reload, and a player who never left the floor is standing where they
     * mean to be.
     *
     * Enemy POSITIONS and HP are deliberately not touched here: every one of
     * them is already in the adopted state, and `reconcileReplicatedEnemies`
     * is the one place that snaps a local copy to it. Neither are ITEMS:
     * `FloorSyncService.adoptSnapshot` hands the same snapshot's claim
     * ledger to `reconcileFloorItems` first, which is the one path that
     * settles both halves of it — what the party took, and what it dropped.
     */
    private adoptSharedFloor(state: FloorSimState, reason: FloorAdoption): void {
        if (state.shopHostile) void this.turnShopHostile();
        if (reason === 'cold-join') this.pitMiniBoss?.arrivedLate(state.defeatedEnemies);
        // Completions caught up on, not watched: no question for them.
        for (const missionId of state.completedMissions ?? []) {
            this.partySaysJobDone(missionId, undefined, false);
        }
        for (const enemyId of state.defeatedEnemies) {
            // Before the body goes, and for one that never stood here at all
            this.catchUpOnKnockout(state, enemyId);
            // At any HP: a body zeroed by its KO's HP waits here for a
            // defeat report this snapshot is standing in for
            const enemy = this.turnEngine?.findEnemyBody(enemyId);
            if (!enemy) continue;
            // Upstream has no acks (doc 10 §4): a defeat event that never
            // reached us would otherwise cost us the EXP of a fight we were
            // in, permanently. The snapshot carries the frozen roster, so
            // the kills we slept through still pay here — exactly once,
            // `creditedDefeats` sees to that.
            this.creditSharedDefeat(
                enemyId,
                participantsFor(state, enemyId),
                regularOnlyKill(state.enemyRegularOnly, enemyId),
            );
            enemy.stats.hp = 0;
            this.turnEngine?.removeEntity(enemy);
        }
        this.enemies = (this.turnEngine?.getAllEnemies() ?? []) as EnemyEntity[];
        for (const spawn of state.reinforcements) {
            if (state.defeatedEnemies.includes(spawn.enemyId)) continue;
            if (this.enemies.some(e => e.id === spawn.enemyId)) continue;
            void this.spawnReplicatedReinforcement({
                enemyId: spawn.enemyId,
                species: spawn.species,
                level: spawn.level,
                at: { ...spawn.at },
                shiny: spawn.shiny === true,
                coatDraw: spawn.coatDraw,
            });
        }
        void this.reconcileReplicatedEscorts(state.escorts ?? {});
        if (reason === 'cold-join') this.takeRememberedSpot(state);
        if (!this.unstuckResyncing) this.stepOffOccupiedSpawn(state);
        const pos = this.playerAdapter?.position;
        if (pos) this.floorSync.reportMove({ x: pos.x, y: pos.y }, this.roomIndexAt(pos));
        this.dungeonTurnStore.addMessage('dungeon.log.party.caught-up');
        this.askCaughtUpRecruits();
    }

    /**
     * A knockout the party's floor lists. A shiny is recorded as knocked out,
     * whoever landed it (`noteShinyKnockedOut`), and one that was our own, as
     * this page or as the one before a reload, has its question opened: its
     * ordered report, which would have asked, is never coming.
     */
    private catchUpOnKnockout(state: FloorSimState, enemyId: string): void {
        const ours = ownDefeat(state, enemyId, [this.session.selfId, ...(recallParty()?.peerIds ?? [])]);
        const engine = this.turnEngine;
        const unplaced = ours && !engine?.findEnemyBody(enemyId) ? this.floorSync.announcedReinforcement(enemyId) : undefined;
        if (!unplaced?.shiny) {
            this.noteShinyKnockedOut(enemyId, ours, { caughtUp: true });
            return;
        }
        // A reinforcement that never stood on this page: who it was is the
        // host's announcement, and its moves are rolled as its body's are.
        const { species, level, at } = unplaced;
        const seeded = this.sharedSpawnSeed();
        void this.sharedEnemyMoves(species, level, enemyId, seeded)
            .then(moves => {
                if (this.turnEngine !== engine) return;
                const spotSeed = wildSpotSeed(species, enemyId, seeded);
                const foe = { species, level, moves, position: at, ...(spotSeed !== undefined ? { spotSeed } : {}) };
                this.noteShinyKnockedOut(enemyId, true, { caughtUp: true, foe });
                this.askCaughtUpRecruits();
            })
            .catch(this.crashReports.reportRejection('dungeon/caught-up-shiny'));
    }

    /** Raise what catching up opened, on a floor that is up; the floor build raises it on one that is not yet. */
    private askCaughtUpRecruits(): void {
        if (this.run.hasUnaskedRecruits() && this.turnEngine?.isLive()) void this.askOpenRecruits();
    }

    /**
     * "Try to put you back where you were" (owner, 2026-09-21).
     *
     * An AIM, not a promise, and it is checked three ways before it is
     * honoured: the remembered floor has to be the floor we actually landed
     * on (the party may have descended while we were away), the tile has to
     * still be walkable, and nobody may be standing on it. Anything else and
     * we keep the shared spawn — being a room away is a far smaller problem
     * than being inside a wall.
     */
    private takeRememberedSpot(state: FloorSimState): void {
        const spot = recallParty()?.spot;
        if (!spot || spot.floor !== state.floor) return;
        const tile = this.dungeonRenderer.getDataManager().getTileAt(spot.x, spot.y);
        if (!tile || tile.type === 0) return;
        if (Object.values(state.peers).some(p => p.pos.x === spot.x && p.pos.y === spot.y)) return;
        const occupant = this.entityGrid?.getAt({ x: spot.x, y: spot.y });
        if (occupant && occupant !== this.playerAdapter) return;
        this.rollbackPlayerTo({ x: spot.x, y: spot.y });
    }

    /**
     * Take a free tile if a teammate already holds ours (cold join).
     *
     * `assignSpawnTiles` is deterministic given the same party, and after a
     * reload it is NOT the same party: our peer id is new, so our rank in
     * the ring moved and the tile it gave us may be one a teammate has been
     * standing on for ten rounds. Stepping aside here beats letting the host
     * reject our first move — that rollback would snap us onto the tile we
     * were trying to leave.
     *
     * The search is the spawn ring's own BFS, so it stays inside the room we
     * arrived in instead of wandering.
     */
    private stepOffOccupiedSpawn(state: FloorSimState): void {
        const adapter = this.playerAdapter;
        if (!adapter || !this.entityGrid) return;
        const taken = new Set(
            Object.values(state.peers)
                .filter(p => p.peerId !== this.session.selfId)
                .map(p => `${p.pos.x},${p.pos.y}`),
        );
        const here = { ...adapter.position };
        const occupied = (x: number, y: number) => {
            if (taken.has(`${x},${y}`)) return true;
            const entity = this.entityGrid?.getAt({ x, y });
            return !!entity && entity !== adapter;
        };
        if (!occupied(here.x, here.y)) return;
        const data = this.dungeonRenderer.getDataManager();
        // Two ranks: rank 0 is the tile we are on, rank 1 the first free ring
        // tile — exactly the "somebody else has my spawn" case this handles.
        const free = assignSpawnTiles(
            ['a', 'b'],
            here,
            (x, y) => isGroundAt(data, x, y) && !occupied(x, y),
        ).get('b');
        if (!free || (free.x === here.x && free.y === here.y)) return;
        this.rollbackPlayerTo(free);
    }

    /**
     * Did one of OUR bodies land this kill — the leader, or an ally?
     *
     * The same question `defeatEntity` asks before it pays a local award
     * (`killer.isPlayer || killer.isAlly`), asked from the defeat EVENT so
     * the party's fan-out can ask it too. Everything else — a trap, a
     * Destiny Bond, an enemy's Explosion catching its neighbour, a status,
     * the weather or an Aftermath splash (`UNCREDITED_DEFEAT`) — earns the
     * team nothing here exactly as it earns a solo player nothing.
     */
    private wasPlayerKill(defeatedBy: string): boolean {
        if (!defeatedBy) return false;
        if (defeatedBy === this.playerAdapter?.id) return true;
        return this.entityGrid?.getAllAllies().some(ally => ally.id === defeatedBy) === true;
    }

    /**
     * Our leader fell in co-op. True = down, not out: we spectate (and wait
     * for a revive) instead of collapsing the run.
     *
     * Down-not-out (doc 10 §5): while any teammate still stands in the
     * dungeon, our faint spectates instead of collapsing. In a spar it is
     * ALWAYS down-not-out: losing a match must never collapse a team or end
     * a run (doc 25 §5) — you sit the rest of the game out and watch, then
     * walk away exactly as you arrived.
     */
    private goDownNotOut(): boolean {
        if (!this.session.isActive()) return false;
        // Death leaves the board and leaves the round, arena or co-op
        // (owner report 2026-09-21): the host orders it so our corpse stops
        // reserving a corridor tile and stops being waited on for a turn we
        // can no longer take. Reported before the verdict below, because the
        // party we are about to spectate needs the floor unblocked either way.
        this.floorSync.reportSelfFainted();
        if (this.floorSync.isSparringFloor()) return true;
        // Host-ordered downs count before presence HP (#5850): a teammate
        // who fell a heartbeat before us still reads as standing in their
        // last sample, and spectating on that left the party lying down
        // together with nobody to revive anyone.
        const footing = this.partyFootingNow(Date.now());
        // A vote already open for this floor: we follow the party down. A
        // microtask, so the engine finishes our faint (its log line, the
        // entity sync) before the vote can resolve under it.
        if (footing === 'standing' && this.stairsVote) queueMicrotask(() => this.followStairsVoteDowned());
        // …and down a shortcut it is being asked about (doc 105 §7).
        if (footing === 'standing') queueMicrotask(() => this.partyShortcut?.wentDown());
        // A teammate who dropped on their feet a moment ago may come back
        // and revive us (Discord report 2026-12-15): we spectate, and the
        // strand watch holds the run for them (`checkStrandedDown`).
        return footing === 'standing' || footing === 'awaitingReturn';
    }

    /**
     * Who is left to come back for us, after the drop memory has seen this
     * sample of the party (`PartyDropMemory`): the one reading the faint's
     * verdict and the strand watch share.
     */
    private partyFootingNow(now: number): PartyFooting {
        const peers = this.session.peers();
        const isDownedShared = (id: string) => this.floorSync.isDownedShared(id);
        this.partyDrops.observe(now, this.run.runInstanceId(), peers, isDownedShared);
        return partyFooting(peers, isDownedShared, this.partyDrops.awaitingReturn(now));
    }

    /**
     * The run's dungeon as presence names it: the `dungeonId` our heartbeat
     * carries, and the one a `pEscape` is matched on. The session drops a
     * field its parser would refuse, so this does the same.
     */
    private partyDungeonId(): string {
        const id = this.run.describeForParty(1)?.dungeonId ?? this.run.dungeon()?.id ?? '';
        return isPresenceSlug(id) ? id : '';
    }

    /**
     * Our leader is down on a co-op floor: a spectator waiting on a revive
     * (doc 10 §5). Never a spar seat, whose KO is the arena's to settle.
     */
    private isCoopDowned(): boolean {
        const adapter = this.playerAdapter;
        return (
            !!adapter &&
            adapter.stats.hp <= 0 &&
            this.session.isActive() &&
            !this.floorSync.isSparringFloor()
        );
    }

    /** The run is still going here: nothing has ended it on this client yet. */
    private runStillOpen(): boolean {
        return (
            !!this.turnEngine &&
            this.run.isActive() &&
            this.dungeonTurnStore.endReason() === null
        );
    }

    /**
     * We escaped (Escape Orb, a bazaar walk-out) on our own feet
     * (`TurnEngine.onRunEscaped`): tell the party, so whoever lies down on this floor leaves with us rather than
     * being left there with nobody to revive them (`coop-downed-exit.ts`).
     */
    private carryFallenOut(): void {
        if (!this.session.isActive() || this.run.sparring()) return;
        if (!this.playerAdapter || this.playerAdapter.stats.hp <= 0) return;
        this.session.announcePartyEscape({
            floor: this.dungeonTurnStore.floorNumber(),
            dungeon: this.partyDungeonId(),
        });
    }

    /** A teammate escaped from our floor while we lay down: we go with them. */
    private followPartyEscape(payload: PartyEscapePayload, fromPeerId: string): void {
        const follow = shouldFollowEscape(payload, {
            downed: this.isCoopDowned(),
            runOpen: this.runStillOpen(),
            floor: this.dungeonTurnStore.floorNumber(),
            dungeon: this.partyDungeonId(),
        });
        if (!follow) return;
        const escaper = this.session.peers().find(p => p.peerId === fromPeerId);
        this.dungeonTurnStore.addMessage('dungeon.log.party.carried-out', {
            name: escaper?.name ?? A_TEAMMATE,
        });
        // Reason first, then stop: the engine's own escape order.
        this.dungeonTurnStore.setEndReason('escape');
        this.turnEngine?.stop();
    }

    /**
     * Open "Leave the dungeon?" when a finished request is waiting on it and
     * the player is free to answer: their phase (or down in a party, waiting
     * on a revive), with nothing else holding input. Asked from the engine's
     * `onPlayerPhase` and every frame, like the tutorial's moments. A run
     * that ended under the question takes it away.
     */
    private pollRequestLeaveOffer(): void {
        // Every frame: nothing to read unless a question waits or is open.
        const offer = this.requestLeave;
        if (!offer.pending && !offer.asking) return;
        const runOpen = this.requestLeaveRunOpen();
        if (!runOpen) {
            this.withdrawRequestLeave();
            return;
        }
        if (!offer.pending) return;
        const kind = offer.take({
            runOpen,
            canAsk:
                (this.dungeonTurnStore.phase() === 'player' || this.isCoopDowned()) &&
                !this.isDungeonInputCaptured(),
        });
        if (kind) {
            void this.askRequestLeave(kind)
                .catch(this.crashReports.reportRejection('dungeon/request-leave'));
        }
    }

    private async askRequestLeave(kind: RequestLeaveKind): Promise<void> {
        const runId = this.run.runInstanceId();
        // A rescue whose reward item another rescuer took (#6019): its own
        // words, Continue or Leave, and the same live exit on Leave.
        const rewardGone = kind === 'reward-gone';
        const { ref, answer } = this.dialogService.ask(
            {
                title: this.promptText(rewardGone
                    ? 'story.dungeon.rescue-reward-gone.title'
                    : 'story.dungeon.request-leave.title'),
                body: this.promptText(
                    rewardGone
                        ? 'story.dungeon.rescue-reward-gone.body'
                        : kind === 'found'
                            ? 'story.dungeon.request-leave.body-found'
                            : 'story.dungeon.request-leave.body-done',
                ),
                // In a party the answer is this player's alone (owner
                // 2026-12-10): no vote, and nobody else's run changes.
                note: this.session.isActive()
                    ? this.promptText('story.dungeon.request-leave.party-note')
                    : undefined,
                confirmLabel: this.promptText(rewardGone
                    ? 'story.dungeon.rescue-reward-gone.leave'
                    : 'story.dungeon.request-leave.leave'),
                cancelLabel: this.promptText(rewardGone
                    ? 'story.dungeon.rescue-reward-gone.continue'
                    : 'story.dungeon.request-leave.stay'),
                // It opens mid-play and cannot be undone: a press that reaches
                // it unread keeps the team exploring.
                defaultTo: 'cancel',
            },
            STORY_DIALOG_BACKDROP,
        );
        const close = () => ref.close(false);
        this.requestLeaveClose = close;
        try {
            const leave = await answer;
            if (leave && this.run.runInstanceId() === runId) this.leaveAfterRequest(kind);
        } finally {
            if (this.requestLeaveClose === close) {
                this.requestLeaveClose = undefined;
                this.requestLeave.closed();
            }
        }
    }

    /**
     * The run is still there to leave. Not `runStillOpen`, which also wants
     * an engine: a floor change rebuilds it, and a question queued as the
     * next floor is staged (an escort reaching its floor) must survive that.
     */
    private requestLeaveRunOpen(): boolean {
        return this.run.isActive() && this.dungeonTurnStore.endReason() === null && !this._settlingRun;
    }

    /** Take the question away (the run ended under it, the scene went). */
    private withdrawRequestLeave(): void {
        const close = this.requestLeaveClose;
        this.requestLeaveClose = undefined;
        this.requestLeave.reset();
        close?.();
    }

    /**
     * Leave on a finished request: a live exit for THIS player, as an Escape
     * Orb's, so the bag and the run's Poké come home and a found item's
     * request completes. In a party the host takes us off the floor at once
     * (`leaveRun`) and everyone else plays on. A teammate lying down is
     * carried out only when nobody is left standing to revive them, since
     * they would otherwise be stranded (`checkStrandedDown`).
     *
     * Leaving on a rescue whose reward is gone (`reward-gone`) is the same
     * exit with nothing finished: the plain escape heading and its own log
     * line, not the request-done ones. The claim is kept, as the
     * entrance's Leave keeps it (#6297).
     */
    private leaveAfterRequest(kind: RequestLeaveKind = 'done'): void {
        if (!this.requestLeaveRunOpen()) return;
        const rewardGone = kind === 'reward-gone';
        this.leftAfterRequest = !rewardGone;
        if (this.session.isActive() && !this.run.sparring()) {
            this.floorSync.reportLeftRun();
            const othersStanding = teammateStillStanding(
                this.session.peers(),
                id => this.floorSync.isDownedShared(id),
            );
            if (!othersStanding) this.carryFallenOut();
        }
        this.dungeonTurnStore.addMessage(rewardGone
            ? 'dungeon.log.rescue.reward-gone-leaving'
            : 'dungeon.log.mission.leaving');
        // Reason first, then stop: the engine's own escape order.
        this.dungeonTurnStore.setEndReason('escape');
        this.turnEngine?.stop();
    }

    /**
     * Down, and nobody is left standing in the dungeon to come back for us:
     * the normal defeat and its rescue offer, on a host and a non-host
     * alike. At once when the host has ordered the whole party down (a
     * party that fell together, #5850), after the grace when only presence
     * says so (an escaper on an older build, a last teammate who collapsed,
     * quit or dropped).
     *
     * A teammate who DROPPED on their feet holds it instead, for
     * `BALANCE.coopReconnectGraceMs` from the drop (`awaitingReturn`, one log
     * line when the hold starts); the run ends as above only when that runs
     * out with nobody back on their feet. Sampled standing or down, so a drop
     * before our own faint is remembered too.
     */
    private checkStrandedDown(): void {
        const now = Date.now();
        const downed = this.isCoopDowned() && this.runStillOpen();
        const footing = this.partyFootingNow(now);
        if (this.strandedWatch.takeHoldNotice(downed, footing)) {
            this.dungeonTurnStore.addMessage('dungeon.log.party.awaiting-return', {
                name: this.partyDrops.lastDroppedName(now) ?? A_TEAMMATE,
                minutes: Math.round(BALANCE.coopReconnectGraceMs / 60_000),
            });
        }
        if (!this.strandedWatch.observe(now, downed, downed ? footing : 'standing')) return;
        this.dungeonTurnStore.addMessage('dungeon.log.party.stranded');
        this.dungeonTurnStore.setEndReason('defeat');
        this.turnEngine?.stop();
    }

    /** The host's HP for an enemy, which a non-host takes as its own. */
    private applyReplicatedEnemyHp(enemyId: string, hp: number, byPeerId?: string): void {
        this.lastEnemyHpSync.set(enemyId, hp);
        // The HP is ours at once; the number waits for the strike
        // that caused it to land on this screen (doc 51 §2)
        const at = this.enemies.find(e => e.id === enemyId)?.position;
        this.turnEngine?.setReplicatedEnemyHp(
            enemyId,
            hp,
            this.attackTimeline.outcomeDelayMs(byPeerId, at),
        );
    }

    /** FLOOR HOST: a teammate's hit on an enemy, which we make authoritative. */
    private applyTeammateEnemyDamage(enemyId: string, damage: number, fromPeerId: string): void {
        if (!this.floorSync.isHosting() || !this.turnEngine) return;
        const enemy = this.enemies.find(e => e.id === enemyId);
        if (!enemy || enemy.stats.hp <= 0) return;
        enemy.stats.hp = Math.max(0, enemy.stats.hp - damage);
        this.lastEnemyHpSync.set(enemyId, enemy.stats.hp);
        this.floorSync.hostSetEnemyHp(enemyId, enemy.stats.hp, fromPeerId);
        // The host sees the teammate's hit as a floating number
        // too (its own enemyHpSet event is host-authored — the
        // puppet-side delta emit never runs here), at that
        // teammate's hit on this screen, not on arrival (doc 51 §2)
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: enemyId,
            damage,
            remainingHp: enemy.stats.hp,
            visualDelayMs: this.attackTimeline.outcomeDelayMs(fromPeerId, enemy.position),
            replicated: true,
        });
    }

    /**
     * FLOOR HOST, host-combat floor (doc 55 §4.3): a teammate's `strike`,
     * resolved on our engine against our copies (`resolveHostedStrike`),
     * then the parts of a KO the resolver leaves to the engine's own defeat
     * pipeline, which a teammate's kill never runs here: the escort lost,
     * Aftermath, and a Pay Day pile (`payDay`, laid on our board and carried
     * out as `outcome.drops`). `FloorHost` orders the rest (the EXP roster,
     * the shop, the outlaw, the drops) from the outcome.
     */
    private resolveTeammateStrike(
        fromPeerId: string,
        seq: number,
        intent: StrikeIntent,
    ): HostStrikeOutcome | StrikeRefusal {
        const engine = this.turnEngine;
        // A spar keeps its owner-authoritative hits (doc 25): no host combat.
        if (!engine || !this.floorSync.hostResolvesCombat()) return 'sheet';
        const outcome = resolveHostedStrike(
            {
                engine,
                floorSeed: this.run.floorSeed(this.dungeonTurnStore.floorNumber()),
                localPeerId: this.session.selfId,
                runCap: this.runLevelCap(),
                sharedPos: peerId => this.floorSync.peerSharedPos(peerId),
                mirrorAt: (peerId, at, sheet) => this.strikeMirror(peerId, at, sheet),
                sealSheet: (peerId, sheet) => this.foldablePeerSheet(peerId, sheet),
                bystanders: peerId => [
                    ...(this.playerAdapter ? [this.playerAdapter] : []),
                    ...[...this.peerMirrors].filter(([id]) => id !== peerId).map(([, mirror]) => mirror),
                ],
                note: message => mplog('host', message),
                // A teammate's Pay Day KO: the pile lands on our board here
                // and goes to the party as our own `itemDropped`.
                payDay: {
                    body: enemyId => engine.findEnemyBody(enemyId),
                    rollPile: () => this.dungeonState.rollMoneyPile(gameplayRng),
                    lay: (itemKey, at, count) => engine.layHostedItem(itemKey, at, count),
                },
                // What it took off a wild, knocked loose, or let fall.
                heldItems: {
                    moved: () => engine.takeHostedItems(),
                    fallen: enemyId => engine.dropCarriedForPeer(enemyId),
                },
            },
            fromPeerId,
            seq,
            intent,
        );
        if (typeof outcome === 'string') {
            mplog('host', `strike #${seq} from ${sid(fromPeerId)} refused: ${outcome}`);
            return outcome;
        }
        this.settleTeammateKos(fromPeerId, outcome.strikes.flatMap(strike => strike.hits), outcome);
        return outcome;
    }

    /** The KO side effects `resolveTeammateStrike` and `resolveThrow` own (see there). */
    private settleTeammateKos(
        fromPeerId: string,
        hits: readonly ReplicatedHit[],
        outcome: { defeats: readonly string[]; log: LogLine[]; self?: PeerSelfEffect },
    ): void {
        const engine = this.turnEngine!;
        const mirror = this.peerMirrors.get(fromPeerId);
        for (const hit of hits) {
            if (!hit.fainted || !hit.targetEscortId) continue;
            this.sayEscortFallen(hit.targetEscortId, (...line) => this.dungeonTurnStore.addMessage(...line));
            engine.defeatReplicatedEscort(hit.targetEscortId);
        }
        for (const enemyId of outcome.defeats) {
            const enemy = engine.findEnemyBody(enemyId);
            if (!enemy) continue;
            let said = false;
            const blast = engine.applyAftermath(enemy, {
                say: (key, params) => {
                    said ||= key === 'dungeon.log.ability.aftermath';
                    outcome.log.push(logLine(key, params));
                },
                spares: body => body.isPlayer === true || body.isAlly === true,
            });
            // The attacker is a mirror, which the blast passes over: its
            // share is its owner's to take, through `self`.
            if (blast > 0 && mirror && chebyshev(mirror.position, enemy.position) === 1) {
                const taken = shieldedBlast(mirror, blast, (key, params) => outcome.log.push(logLine(key, params)));
                outcome.self = { ...outcome.self, damage: (outcome.self?.damage ?? 0) + taken };
                if (!said) outcome.log.push(logLine('dungeon.log.ability.aftermath', { name: enemy.speciesName }));
            }
        }
    }

    /**
     * The mirror a teammate's strike resolves from, on its ordered tile. One
     * presence has not built yet is built from the sheet, the way the
     * presence reconcile would (it adopts it on its next tick).
     */
    private strikeMirror(peerId: string, at: GridPosition, sheet: CombatSheet): RemotePeerEntity | undefined {
        const grid = this.entityGrid;
        if (!grid) return undefined;
        const mirror = this.peerMirrors.get(peerId);
        if (mirror && grid.isIndexed(mirror)) {
            this.reconcileCommittedPeerPosition(peerId, at);
            return mirror;
        }
        if (mirror) {
            grid.remove(mirror);
            this.peerMirrors.delete(peerId);
        }
        if (!isKnownSpecies(sheet.species) || grid.getAt(at)) return undefined;
        const built = this.detachedPeerBody(peerId, sheet.species!, sheet, at);
        grid.add(built);
        this.peerMirrors.set(peerId, built);
        return built;
    }

    /**
     * The run's one first-clear cap (doc 55 §4.7) that a teammate's sheet is
     * clamped to: the dungeon's, while any member of the run has not cleared
     * it (`hostFirstClear`), and none once every member has. A member's own
     * cap (a late joiner, §5.2) rides their sheet's `levelCap`.
     */
    private runLevelCap(): number | undefined {
        return (
            firstClearLevelCap(this.run.dungeon(), {
                kind: this.run.capRunKind(),
                cleared: true,
                hostFirstClear: this.run.hostFirstClear(),
            }) ?? undefined
        );
    }

    /**
     * The fighter an arena SEAT fights as (doc 62 §10.6 lane 6): the
     * declaration its seal verified, frozen when the start was sent or
     * entered (`DojoSessionService.frozenFighters`). `undefined` for anybody
     * who is not a seat of this spar (co-op, solo, a spectator), so nothing
     * about them changes; `null` for a seat the start froze nobody for,
     * which is not fought (unreachable: such a start never reaches the mat).
     */
    private sealedSeat(peerId: string): SealDeclaration | null | undefined {
        const spar = this.run.sparring();
        if (!spar?.seats.includes(peerId)) return undefined;
        return this.dojo.frozenFighters(spar.seed)?.[peerId] ?? null;
    }

    /** A sealed fighter's level ceiling: the ruleset's level sync, and the run's cap. */
    private sealedFighterCap(): number | undefined {
        const caps = [this.run.dojoLevelCap(), this.runLevelCap()].filter(
            (cap): cap is number => cap !== null && cap !== undefined,
        );
        return caps.length > 0 ? Math.min(...caps) : undefined;
    }

    /**
     * The sheet a teammate's body may fold (`applyCombatSheet`): as sent off
     * an arena; sealed to the declaration for an arena seat
     * (`sealCombatSheet`), so a sheet never exceeds it; null for a seat with
     * no frozen fighter.
     */
    private foldablePeerSheet(peerId: string, sheet: CombatSheet): CombatSheet | null {
        const sealed = this.sealedSeat(peerId);
        if (sealed === undefined) return sheet;
        return sealed && sealCombatSheet(sheet, sealed, this.sealedFighterCap());
    }

    /**
     * A teammate's body before its sheet folds on: an arena seat's from its
     * declaration (`buildSealedFighter`), anybody else's from the sheet's
     * species and level.
     */
    private detachedPeerBody(
        peerId: string,
        species: string,
        sheet: CombatSheet,
        at: GridPosition,
    ): RemotePeerEntity {
        const sealed = this.sealedSeat(peerId);
        return sealed
            ? buildSealedFighter(peerId, sealed, this.sealedFighterCap(), at)
            : new RemotePeerEntity(peerId, species, sheet.level ?? BALANCE.starterLevel, { ...at });
    }

    /**
     * The detached body a hosted item use resolves on: `source` (our leader,
     * or a teammate's mirror) as its sheet says it is. What the bag gives it
     * is on `source` and not in the sheet, so the record comes along (doc 88
     * §8 EX-6e: a Berry's extra HP).
     */
    private itemUserBody(
        peerId: string,
        species: string,
        sheet: CombatSheet,
        at: GridPosition,
        source: DungeonEntity | undefined,
    ): RemotePeerEntity {
        const body = this.detachedPeerBody(peerId, species, sheet, at);
        body.stats.exclusiveGrant = source?.stats.exclusiveGrant;
        applyCombatSheet(body, sheet, this.runLevelCap());
        body.direction = source?.direction ?? 'down';
        return body;
    }

    /**
     * A strike the floor host resolved (doc 55 §4.5), on every screen — the
     * host's included, for a teammate's strike, and the attacker's own
     * (`own`, §4.4). Each swing runs on the attacker's timeline
     * (`renderPeerAttack`): swing, particles and sound at its hit, and at the
     * hit (+ flight) the number, which is the HIT's damage on every screen
     * (§5.5), never what was left of the target, and the target's blink.
     *
     * An area move's hits land one at a time, in the host's order (#3268):
     * hit `j` of a swing shows `aoeHitStaggerMs(j)` after the swing's first,
     * and never before the hit ahead of it (`landings`). Each hit's own log
     * lines (`ReplicatedHit.logTo`) print as it lands, and the rest of the
     * log, the tail, with the last; an event without the field (an older
     * host) prints its log as one block with the last swing's hit.
     *
     * Off the host this also applies the outcome to our copies: each hit's
     * HP after, its statuses and stages, quietly — the lines are the event's
     * own log, printed once. The host's engine already did all of that.
     * All of it lands on arrival; only what is drawn and printed waits, so
     * the state the floor hash reads never does.
     * A hit on OUR leader is ours to take (owner authority), wherever we are.
     *
     * On the attacker's own screen the first swing is the one it predicted:
     * already playing, particles drawn at its hit frame, so only its sound
     * and outcome are left to land — at `max(hit frame, arrival)`. Swings
     * 2…n (a multi-hit's, a chain's, Extra Striker's) and a confused
     * leader's every swing play on the leader from the event. The self
     * effects land with the log's tail. Returns, for the attacker, when the
     * last of it is drawn; for anybody else, the hits on us still to apply.
     */
    private renderResolvedStrike(
        strike: ResolvedStrikeEvent,
        hosting: boolean,
        own?: OwnStrike,
    ): Promise<void> | void {
        const engine = this.turnEngine;
        if (!engine) return;
        const timing = {
            hitDelayMs: strike.hitDelayMs,
            animMs: strike.animMs,
        };
        const onUs: Promise<void>[] = [];
        let lastSwing = own?.swing;
        // When each hit lands on this screen, in wire order.
        const landings: number[] = [];
        let landsInMs = 0;
        for (const [index, swing] of strike.strikes.entries()) {
            if (!own) {
                this.renderPeerAttack({
                    peerId: strike.peerId,
                    direction: strike.direction,
                    moveName: strike.moveName,
                    vfx: swing.vfx,
                    sfx: swing.sfx,
                    ...timing,
                });
            } else if (index === 0 && own.swing) {
                const sfx = swing.sfx ?? {};
                this.afterMs(this.attackTimeline.outcomeDelayMs(strike.peerId), () =>
                    emitStrikeSfx(sfx, strike.moveName),
                );
            } else {
                lastSwing = this.swingLeader(strike, swing);
            }
            for (const [place, hit] of swing.hits.entries()) {
                const stagger = aoeHitStaggerMs(place);
                landsInMs = Math.max(
                    landsInMs,
                    this.attackTimeline.outcomeDelayMs(strike.peerId, this.hitTargetTile(hit)) + stagger,
                );
                landings.push(landsInMs);
                if (hit.targetEnemyId !== undefined) {
                    this.landStrikeHit(strike.peerId, hit.targetEnemyId, hit, hosting, landsInMs);
                } else if (hit.targetEscortId !== undefined && hit.hpAfter !== undefined) {
                    this.lastEnemyHpSync.set(hit.targetEscortId, hit.hpAfter);
                    if (!hosting) engine.setReplicatedEscortHp(hit.targetEscortId, hit.hpAfter, landsInMs);
                } else if (hit.targetPeerId === this.session.selfId && !hit.miss) {
                    // Our body plays its own flight: it waits for the hit frame.
                    onUs.push(engine.applyPeerAttackOnSelf(strike.peerId, hit, strike.moveName, {
                        index: place,
                        leadMs: this.attackTimeline.hitInMs(strike.peerId) + stagger,
                    }));
                }
            }
        }
        const logInMs = this.attackTimeline.outcomeDelayMs(strike.peerId);
        const groups = hitLogGroups(strike.strikes.flatMap(swing => swing.hits), strike.log);
        const print = (lines: readonly LogLine[]) => {
            for (const line of lines) this.dungeonTurnStore.addMessage(line);
        };
        groups?.perHit.forEach((lines, at) => {
            if (lines.length > 0) this.afterMs(landings[at] ?? logInMs, () => print(lines));
        });
        const tailInMs = groups ? Math.max(logInMs, landings[landings.length - 1] ?? 0) : logInMs;
        this.noteStrikeLog(tailInMs);
        this.afterMs(tailInMs, () => {
            print(groups ? groups.tail : strike.log);
            if (own) this.takeOwnStrikeSelf(strike, own.request.action);
        });
        if (own) {
            const doneInMs = Math.max(tailInMs, (lastSwing?.endAt ?? 0) - this.time.now);
            return new Promise<void>(resolve => this.afterMs(doneInMs, resolve));
        }
        if (onUs.length === 0) return;
        return Promise.all(onUs).then(() => undefined);
    }

    /**
     * The tile a host-resolved hit lands on, on this screen, for its flight:
     * an enemy's or an escort's body, or our leader. Undefined for anybody
     * else, whose hit then waits the strike's slowest flight.
     */
    private hitTargetTile(hit: ReplicatedHit): GridPosition | undefined {
        if (hit.targetEnemyId !== undefined) return this.turnEngine?.findEnemyBody(hit.targetEnemyId)?.position;
        if (hit.targetEscortId !== undefined) {
            return this.entityGrid?.getAllAllies().find(ally => ally.id === hit.targetEscortId)?.position;
        }
        return hit.targetPeerId === this.session.selfId ? this.playerAdapter?.position : undefined;
    }

    /** A host-resolved action's lines print on this screen in `inMs` (`strikeLogAt`). */
    private noteStrikeLog(inMs: number): void {
        if (inMs > 0) this.strikeLogAt = this.time.now + inMs;
    }

    /** Run `fn` in `ms` on the scene clock, or now. */
    private afterMs(ms: number, fn: () => void): void {
        if (ms > 0) this.time.delayedCall(ms, fn);
        else fn();
    }

    /**
     * One swing of our own host-resolved strike that we did not predict
     * (`renderResolvedStrike`), on the leader, on our timeline: it follows
     * the swing before it the way a teammate's ghost would.
     */
    private swingLeader(
        strike: ResolvedStrikeEvent,
        swing: ResolvedStrikeEvent['strikes'][number],
    ): ScheduledStrike {
        const dir = (strike.direction || this.playerAdapter?.direction || 'down') as Direction8;
        return this.attackTimeline.strike(
            strike.peerId,
            { hitDelayMs: strike.hitDelayMs ?? 0, animMs: strike.animMs ?? 0 },
            {
                swing: () => this.playerAdapter?.playResolvedSwing(dir, strike.moveName),
                hit: () => {
                    emitStrikeSfx(swing.sfx ?? {}, strike.moveName);
                    emitMoveVfx(swing.vfx, dir);
                },
                idle: () => undefined,
            },
            { vfx: swing.vfx },
        );
    }

    /**
     * Our own body's part of our host-resolved strike (doc 55 §4.1): what it
     * did to us, which is ours to apply, and the charge a two-turn move left
     * us holding — the host's resolver keeps that on its mirror, and our own
     * engine is what fires the release next turn. The rank points the
     * strike earned are ours too (doc 87 §6), from the `action` we sent and
     * the host's word on which of its moves hurt a foe.
     */
    private takeOwnStrikeSelf(strike: ResolvedStrikeEvent, action: HostStrikeRequest['action']): void {
        const adapter = this.playerAdapter;
        if (!adapter || !this.turnEngine) return;
        if (strike.self) this.turnEngine.applyOwnStrikeSelf(strike.self);
        this.turnEngine.earnHostStrikeRanks(action, strike.foeHurtBy);
        // Bide's wait is a charge too, under its own line; its store starts
        // empty here, because the hits that fill it land on THIS body.
        const biding = strike.log.some(line => line.key === 'dungeon.log.combat.bide-storing');
        if (biding || strike.log.some(line => line.key === 'dungeon.log.combat.charging')) {
            adapter.stats.charging = {
                moveName: strike.moveName,
                direction: (strike.direction || adapter.direction) as Direction8,
            };
        }
        if (biding) adapter.stats.lastDamageTaken = { ...adapter.stats.lastDamageTaken, bide: 0 };
    }

    /**
     * One hit of a host-resolved strike or thrown item on an enemy
     * (`renderResolvedStrike`, `renderThrownItem`): the number and the blink
     * at the hit (+ flight) on this screen, or at `landsInMs` when the
     * caller places it (an area move's later hit). Off the host, our copy
     * takes the hit's outcome now — a cure and a level first (a level up
     * moves the max HP the HP clamp reads), then the HP, then what it
     * inflicted — and the status row a cure changed is redrawn when the hit
     * lands.
     */
    private landStrikeHit(
        peerId: string,
        enemyId: string,
        hit: ReplicatedHit,
        hosting: boolean,
        landsInMs?: number,
    ): void {
        const engine = this.turnEngine!;
        const enemy = engine.findEnemyBody(enemyId);
        const inMs = landsInMs ?? this.attackTimeline.outcomeDelayMs(peerId, enemy?.position);
        // The strike's log says it fainted; the defeat that follows need not.
        if (hit.fainted) this.strikeFaints.set(enemyId, this.time.now + inMs);
        if (hit.hpAfter !== undefined) this.lastEnemyHpSync.set(enemyId, hit.hpAfter);
        const damage = hit.miss ? 0 : hit.damage;
        if (enemy && damage > 0) this.afterMs(inMs, () => void enemy.playDamageFlash?.());
        if (!hosting) {
            const cured = (hit.cured?.length || hit.levelAfter !== undefined) &&
                engine.applyReplicatedEnemyChange(enemyId, hit);
            if (hit.hpAfter !== undefined) engine.setReplicatedEnemyHp(enemyId, hit.hpAfter, inMs, damage);
            if (hit.status?.length || (hit.boosts && Object.keys(hit.boosts).length > 0)) {
                engine.applyReplicatedEnemyEffect(enemyId, hit.status ?? [], hit.boosts ?? {}, {
                    quiet: true,
                    showInMs: inMs,
                });
            }
            if (cured && enemy) this.afterMs(inMs, () => enemy.updateStatusIndicator?.(enemy.statuses ?? []));
            return;
        }
        if (!enemy || damage <= 0) return;
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: enemyId,
            damage,
            remainingHp: Math.max(0, enemy.stats.hp),
            visualDelayMs: inMs,
            replicated: true,
        });
    }

    /**
     * Would the floor drop an action of ours right now (doc 55 §4.6,
     * `FloorSyncService.dropsActions`)? Then every action is refused at
     * input — a step, a swing, a wait, an item — so nothing is spent here
     * and lost on the way to the host. Never in solo.
     */
    private actionsHeld(): boolean {
        return this.session.isActive() && this.floorSync.dropsActions();
    }

    /** The scrollback line for a refused action has been printed this hold. */
    private actionHeldNoted = false;

    /**
     * Say once per hold why the action did nothing (a held key asks every
     * frame). The hold ending re-arms it.
     */
    private noteActionHeld(): void {
        if (this.actionHeldNoted) return;
        this.actionHeldNoted = true;
        this.dungeonTurnStore.addMessage('story.party.log.action-held');
    }

    /** `DungeonActionService`'s gate: true refuses the menu pick (and says why). */
    private refuseHeldAction(): boolean {
        if (!this.actionsHeld()) {
            this.actionHeldNoted = false;
            return false;
        }
        this.noteActionHeld();
        return true;
    }

    /**
     * Make our board's decoys the host's (doc 55 §4.12): `reconcileDecoys`
     * on the grid, then the Substitute doll on each new one — late, as the
     * engine's own decoys get it, and on a body that still works without.
     */
    private syncDecoys(decoys: readonly DecoyState[]): void {
        const grid = this.entityGrid;
        if (!grid) return;
        const { spawned } = reconcileDecoys(grid, decoys);
        for (const decoy of spawned) void this.attachDecoyDoll(decoy, grid);
    }

    private async attachDecoyDoll(decoy: DecoyEntity, grid: EntityGrid): Promise<void> {
        try {
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                DecoyEntity.SPRITE_ID,
                DecoyEntity.SPECIES,
                { animations: DECOY_ANIMATIONS },
            );
            // Fallen, or the floor changed, while the atlas was in flight.
            if (!manager || this.entityGrid !== grid || grid.getById(decoy.id) !== decoy) return;
            decoy.attachSprite(new PMDAnimationDriver(this, manager));
        } catch {
            /* no art; the decoy still stands, blocks the tile and draws aim */
        }
    }

    /**
     * May the leader swing now (`SwingGate`, doc 55 §4.4)? On any co-op floor
     * a swing is refused while the floor would drop it (`actionsHeld`, the
     * same gate a step, a wait and an item meet). Past that, only a non-host
     * on a host-combat floor is asked anything but yes: a strike sent while
     * the floor replays would wait behind it, so the swing is refused; and a
     * confused swing's direction is the host's roll, so it waits for the
     * outcome.
     */
    private swingGate(): SwingGate {
        if (!this.session.isActive()) return 'swing';
        if (this.actionsHeld()) return 'refuse';
        if (!this.floorSync.strikesViaHost()) return 'swing';
        if (this.floorSync.isCatchingUp()) return 'refuse';
        return this.playerAdapter && hasStatus(this.playerAdapter, 'confusion') ? 'defer' : 'swing';
    }

    /**
     * Send one of our strikes to the floor host (doc 55 §4.4,
     * `TurnEngine.onHostStrike`). Its swing goes on our attack timeline from
     * now, so the outcome lands at `max(hit frame, arrival)` (+ flight) the
     * way a teammate's does on our screen. Null when it could not be sent.
     */
    private sendOwnStrike(request: HostStrikeRequest): HostStrikeTicket | null {
        const adapter = this.playerAdapter;
        if (!adapter) return null;
        const { action } = request;
        const seq = this.floorSync.submitStrike({
            kind: 'strike',
            ...(action.moveName ? { moveName: action.moveName } : {}),
            ...(request.struggle ? { struggle: true as const } : {}),
            ...(request.paidMoves ? { paidMoves: request.paidMoves } : {}),
            direction: action.direction ?? adapter.direction,
            spd: adapter.stats.travelSpeed ?? 1,
            sheet: request.sheet,
            hitDelayMs: request.hitDelayMs,
            animMs: request.animMs,
        });
        if (seq === null) return null;
        mplog('turn', `strike #${seq} sent${request.deferred ? ' (confused: the host rolls the swing)' : ''}`);
        const swing = request.deferred
            ? undefined
            : this.attackTimeline.strike(
                  this.session.selfId,
                  { hitDelayMs: request.hitDelayMs, animMs: request.animMs },
                  // The engine plays this one: the swing is already on the
                  // leader and its particles are the engine's to draw.
                  { swing: () => undefined, hit: () => undefined, idle: () => undefined },
                  { vfx: request.vfx },
              );
        let own: OwnStrike | undefined;
        const settled = new Promise<boolean>(settle => {
            own = { request, swing, settle };
            this.ownStrikes.set(seq, own);
        });
        this.time.delayedCall(BALANCE.strikeOutcomeTimeoutMs, () => this.loseOwnStrike(seq, 'timeout'));
        return { settled, swungTo: () => own?.swungTo };
    }

    /**
     * The floor host's answer to one of our strikes (doc 55 §4.4): draw it
     * onto the swing we predicted, and end the turn once it is drawn. One we
     * stopped waiting for is still the floor's outcome — every copy takes it
     * — so it is drawn the way any other screen draws it.
     */
    private landOwnStrike(strike: ResolvedStrikeEvent): void {
        const pending = this.ownStrikes.get(strike.seq);
        this.ownStrikes.delete(strike.seq);
        if (!pending) {
            mplog('turn', `strike #${strike.seq} answered after we stopped waiting`);
            void this.renderResolvedStrike(strike, false);
            return;
        }
        // No swing at all is Nontraitor holding a confused attack.
        if (strike.strikes.length > 0) pending.swungTo = strike.direction as Direction8;
        const drawn = this.renderResolvedStrike(strike, false, pending);
        void Promise.resolve(drawn).then(() => pending.settle(true));
    }

    /**
     * One of our strikes will not be answered: refused, or the host never
     * said (`BALANCE.strikeOutcomeTimeoutMs`). The swing ends with no
     * number, the log says the move did not go through, and the turn gate
     * opens (doc 55 §4.4).
     */
    private loseOwnStrike(seq: number, reason: StrikeRefusal | 'timeout'): void {
        const pending = this.ownStrikes.get(seq);
        if (!pending) return;
        this.ownStrikes.delete(seq);
        if (reason === 'timeout') this.floorSync.abandonStrike(seq);
        mplog('turn', `strike #${seq} lost: ${reason}`);
        this.dungeonTurnStore.addMessage('dungeon.log.party.strike-lost', {
            name: this.playerAdapter ? entityName(this.playerAdapter) : '',
        });
        pending.settle(false);
    }

    /** A floor ends under our unanswered strikes: their turns end, unlanded. */
    private dropOwnStrikes(): void {
        const pending = [...this.ownStrikes.values()];
        this.ownStrikes.clear();
        for (const strike of pending) strike.settle(false);
    }

    /** …and under our unanswered throws (doc 55 ticket 8). */
    private dropOwnThrows(): void {
        const pending = [...this.ownThrows.values()];
        this.ownThrows.clear();
        for (const settle of pending) settle('lost');
    }

    /**
     * Send one of our throws to the floor host (doc 55 ticket 8,
     * `ItemUseHandler.sendThrow`) — the floor host's own included, which its
     * `FloorSyncService` resolves inline, before this returns. Only the throw
     * itself is predicted: the whirl plays on the leader now, on our attack
     * timeline, and the flight waits for the host's geometry
     * (`renderThrownItem`). Null when it could not be sent.
     */
    private sendOwnThrow(request: HostThrowRequest): HostThrowTicket | null {
        const adapter = this.playerAdapter;
        const player = this.player;
        if (!adapter) return null;
        this.attackTimeline.strike(
            this.session.selfId,
            { hitDelayMs: request.hitDelayMs, animMs: request.hitDelayMs },
            {
                swing: () => {
                    if (!player) return;
                    whirlThrower(
                        this,
                        { direction: request.direction, face: dir => player.face(dir) },
                        { reducedMotion: prefersReducedMotion() },
                    );
                },
                hit: () => undefined,
                idle: () => undefined,
            },
        );
        let settle!: (settled: HostThrowSettlement) => void;
        const settled = new Promise<HostThrowSettlement>(resolve => (settle = resolve));
        // Registered as it is numbered: on the floor host the outcome comes
        // back inside this call.
        const seq = this.floorSync.submitThrow(
            {
                kind: 'throwItem',
                direction: request.direction,
                itemKey: request.itemKey,
                spd: adapter.stats.travelSpeed ?? 1,
                sheet: combatSheetOf(request.thrower),
                hitDelayMs: request.hitDelayMs,
                animMs: request.hitDelayMs,
            },
            numbered => this.ownThrows.set(numbered, settle),
        );
        if (seq === null) return null;
        mplog('turn', `throw #${seq} sent`);
        this.time.delayedCall(BALANCE.strikeOutcomeTimeoutMs, () => this.loseOwnThrow(seq, 'timeout'));
        return { settled };
    }

    /**
     * One of our throws will not be answered: refused (the item comes back),
     * or the host never said (`BALANCE.strikeOutcomeTimeoutMs`). The handler
     * says the throw did not go through, and the turn ends.
     */
    private loseOwnThrow(seq: number, reason: StrikeRefusal | 'timeout'): void {
        const settle = this.ownThrows.get(seq);
        if (!settle) return;
        this.ownThrows.delete(seq);
        if (reason === 'timeout') this.floorSync.abandonStrike(seq);
        mplog('turn', `throw #${seq} lost: ${reason}`);
        settle(reason === 'timeout' ? 'lost' : 'refused');
    }

    /**
     * FLOOR HOST: a thrown item that carries its thrower's sheet (doc 55
     * ticket 8) — a teammate's, or our own — resolved on our engine. The
     * sheet is folded onto a DETACHED mirror on the thrower's ordered tile,
     * facing the way it threw: the board's own mirror (or our leader) stays
     * as it is, so nothing of the thrower's body is written twice. The
     * resolution is `TurnEngine.resolvePartyThrow`, on the action's stream.
     * A fallen enemy's Aftermath, and an escort's fall, are settled here as
     * they are for a strike (`settleTeammateKos`).
     */
    private resolveThrow(
        from: string,
        seq: number,
        intent: Extract<FloorIntent, { kind: 'throwItem' }>,
    ): HostThrowOutcome | StrikeRefusal {
        const engine = this.turnEngine;
        const sheet = intent.sheet && this.foldablePeerSheet(from, intent.sheet);
        const at = this.floorSync.peerSharedPos(from);
        if (!engine || !sheet || !at || !this.floorSync.hostResolvesCombat()) return 'sheet';
        const source = from === this.session.selfId ? this.playerAdapter : this.peerMirrors.get(from);
        const species = sheet.species ?? source?.speciesName;
        if (!isKnownSpecies(species) || !getPMDSpecies(species!)) return 'sheet';
        const mirror = this.detachedPeerBody(from, species!, sheet, at);
        const fold = applyCombatSheet(mirror, sheet, this.runLevelCap());
        if (fold.clamped) {
            mplog('host', `throw #${seq} from ${sid(from)}: Lv ${fold.sentLevel} resolved at the cap, Lv ${fold.level}`);
        }
        mirror.direction = intent.direction as Direction8;
        const resolution = engine.resolvePartyThrow(
            mirror, intent.itemKey, this.run.floorSeed(this.dungeonTurnStore.floorNumber()), seq,
        );
        const outcome: HostThrowOutcome = {
            direction: intent.direction,
            at: { ...at },
            flight: resolution.flight,
            hits: resolution.hits,
            log: resolution.log,
            defeats: resolution.defeats,
        };
        this.settleTeammateKos(from, outcome.hits, outcome);
        return outcome;
    }

    /**
     * A thrown item the floor host resolved (doc 55 ticket 8), on every
     * screen — the thrower's, the host's and every observer's — from the
     * ONE `itemUsed`. On the thrower's attack timeline: a teammate's ghost
     * turns and throws (our own leader whirled when we threw), the item flies
     * the host's flight when the throw lets go, and at its landing every hit
     * lands — the number (the hit's damage), the blink, statuses, stages, a
     * warp — with the log, and the faint that the ordered `enemyDefeated`
     * brings. Off the host the hits also land on our copies: HP after, the
     * effects quietly, and a displaced enemy on its new tile at once (so
     * the ordered events behind it find it there), drawn there at the
     * landing.
     *
     * The thrower also puts down a throw that met nothing on the host's
     * board (`thrownItemRestingAt`), and its turn ends at the landing.
     */
    private renderThrownItem(item: UsedItemEvent, hosting: boolean): void {
        const engine = this.turnEngine;
        if (!engine) return;
        const own = item.peerId === this.session.selfId;
        const settle = own ? this.ownThrows.get(item.seq) : undefined;
        if (own) this.ownThrows.delete(item.seq);
        const launchMs = item.hitDelayMs ?? 0;
        // Our own leader whirled when we threw (`sendOwnThrow`).
        if (!own) this.swingThrowingGhost(item.peerId, item.direction, launchMs);
        this.flyThrownItem(item.peerId, item.itemKey, item.flight,
            item.flight?.impactMs ?? Math.max(0, (item.impactMs ?? 0) - launchMs),
            this.thrownItemHitTiles(item.hits ?? []));
        const landInMs = this.attackTimeline.outcomeDelayMs(item.peerId);
        const warp = getItemDef(item.itemKey)?.effect.kind === 'warp';
        for (const hit of item.hits ?? []) {
            if (hit.targetEnemyId !== undefined) {
                const moved = hit.displacement && !hosting
                    ? engine.displaceReplicatedEnemy(hit.targetEnemyId, hit.displacement.to)
                    : undefined;
                this.landStrikeHit(item.peerId, hit.targetEnemyId, hit, hosting);
                const displaced = hit.displacement;
                if (displaced && (hosting || moved)) {
                    const enemyId = hit.targetEnemyId;
                    this.afterMs(landInMs, () => this.drawDisplacement(enemyId, displaced, warp && !hosting));
                }
            } else if (hit.targetEscortId !== undefined && hit.hpAfter !== undefined) {
                this.lastEnemyHpSync.set(hit.targetEscortId, hit.hpAfter);
                if (!hosting) engine.setReplicatedEscortHp(hit.targetEscortId, hit.hpAfter);
            }
        }
        const resting = own ? thrownItemRestingAt(item) : undefined;
        this.noteStrikeLog(landInMs);
        this.afterMs(landInMs, () => {
            for (const line of item.log) this.dungeonTurnStore.addMessage(line);
            if (own && item.self) {
                const self = item.self;
                withSeededRng(partyStrikeSeed(this.run.floorSeed(this.dungeonTurnStore.floorNumber()), item.peerId, item.seq),
                    () => this.turnEngine?.applyOwnStrikeSelf(self));
            }
            if (resting) {
                this.dungeonState.setItemAt(resting.x, resting.y, item.itemKey, 1);
                // It left our bag when the throw was sent (`throwViaHost`).
                EventBus.emit(AppEvents.ITEM_DROPPED, { ...resting, itemKey: item.itemKey, fromBag: true });
            }
            settle?.('drawn');
        });
    }

    /**
     * A host-resolved item moved an enemy (a thrown Warp Seed): its body is
     * drawn on the new tile at the landing, between the warp's two columns
     * where it was one. The floor host's own copy moved, sprite and columns
     * with it, when it resolved (`TurnEngine.relocateEntity`), so there this
     * finds the sprite already on the tile.
     */
    private drawDisplacement(enemyId: string, displaced: PeerDisplacement, columns: boolean): void {
        const enemy = this.turnEngine?.findEnemyBody(enemyId);
        if (!enemy || enemy.position.x !== displaced.to.x || enemy.position.y !== displaced.to.y) return;
        if (columns) {
            emitColumn('warp-departure', { at: displaced.from });
            emitColumn('warp-arrival', { at: displaced.to });
        }
        enemy.warpTo?.({ ...displaced.to });
    }

    /**
     * An ordered kill: a teammate's, or our own that the floor host resolved
     * (a non-host's strike, doc 55 §4.4, or the host's own throw). Bank our
     * share BEFORE the body leaves the sim — the award reads the species and
     * level off our own copy of the enemy, which is the one thing in this
     * that never crossed the wire.
     *
     * Our OWN credited kill also settles what a local KO settles after the
     * faint: the wild recruit roll and the boxes a foe may leave
     * (`TurnEngine.settleOwnOrderedKill`, recruitment.ts NETCODE). The
     * candidate is read off our copy of the enemy here, before
     * `removeReplicatedEnemy` takes it off the board, and offered once the
     * faint has played, as solo does. A teammate's kill is theirs to roll.
     */
    private takeTeammateKill(
        enemyId: string,
        byPeerId: string | undefined,
        participants: readonly string[],
    ): void {
        this.creditSharedDefeat(enemyId, participants, this.floorSync.regularOnlyKill(enemyId));
        const ownKill = this.ownOrderedKill(enemyId, byPeerId, participants);
        // Whoever landed it, the shiny is gone from this run's floor too: our
        // own parked row must not stand it up again (owner 2026-12-23).
        this.noteShinyKnockedOut(enemyId, ownKill !== undefined);
        // An empty roster is the host saying nobody earned it (a trap, a
        // status or the weather, an Aftermath splash): it just fainted.
        this.removeReplicatedEnemy(enemyId, byPeerId, {
            teamKill: participants.length > 0,
            afterFaint: ownKill && (() => {
                void this.turnEngine?.settleOwnOrderedKill(ownKill)
                    .catch(this.crashReports.reportRejection('dungeon/own-ordered-kill'));
            }),
        });
    }

    /**
     * The recruit candidate of an ordered kill that is OURS to settle, or
     * undefined: the host credited it to us (`byPeerId`) and its frozen roster
     * has us on it (an empty roster is a trap, a status, the weather or an
     * Aftermath splash, which no solo player recruits from either), our copy
     * of the enemy is still on the board (at any HP: the KO's HP landed
     * first), and it was not settled already. `ownKillsSettled` makes it
     * once per enemy per floor. The snapshot back-stop never comes here: it
     * opens a shiny's question (`catchUpOnKnockout`) and rolls nothing.
     */
    private ownOrderedKill(
        enemyId: string,
        byPeerId: string | undefined,
        participants: readonly string[],
    ): Parameters<TurnEngine['settleOwnOrderedKill']>[0] | undefined {
        if (byPeerId !== this.session.selfId || !participants.includes(this.session.selfId)) return undefined;
        if (this.ownKillsSettled.has(enemyId)) return undefined;
        const enemy = this.turnEngine?.findEnemyBody(enemyId);
        // A decoy is nobody's kill: it neither joins nor leaves a box.
        if (!enemy || enemy.isDecoy) return undefined;
        this.ownKillsSettled.add(enemyId);
        return {
            species: enemy.speciesName,
            level: enemy.stats.level,
            moves: [...enemy.moves],
            position: { ...enemy.position },
            isBoss: !!enemy.isBoss,
            shiny: enemy.isShiny === true,
            ...(enemy.spotSeed !== undefined ? { spotSeed: enemy.spotSeed } : {}),
            ...(enemy.isShiny && enemy.coatDraw !== undefined
                ? { coat: { floor: this.dungeonTurnStore.floorNumber(), draw: enemy.coatDraw } }
                : {}),
        };
    }

    /**
     * EXP fan-out (owner report 2026-09-21). A teammate landed the kill; if
     * the host's frozen roster says we were in that fight, our team is paid
     * for it here, on our own client, through the engine's normal award —
     * so a level-up gained on a teammate's kill learns its moves, gains its
     * stats, prints its line and plays its fanfare like any other.
     *
     * Three things make it safe to call from more than one place, which it
     * is (the ordered event, and the snapshot back-stop for a client that
     * missed it):
     *  - `creditedDefeats` makes it exactly-once per enemy per floor,
     *  - a kill we are not in the roster of pays nothing at all,
     *  - and it needs our own live copy of the enemy for the species/level,
     *    so it has to run before that copy is removed.
     *
     * `regularOnly` is the host's frozen verdict (`enemyDefeated.regularOnly`):
     * the foe fell to regular attacks alone, which pays the reduced share.
     */
    private creditSharedDefeat(
        enemyId: string,
        participants: readonly string[],
        regularOnly: boolean,
    ): void {
        if (!participants.includes(this.session.selfId)) return;
        if (this.creditedDefeats.has(enemyId)) return;
        // By id at any HP: the KO's HP reached us first (doc 55 §1.3)
        const enemy = this.turnEngine?.findEnemyBody(enemyId);
        if (!enemy) return;
        this.creditedDefeats.add(enemyId);
        void this.turnEngine?.awardSharedExperience(
            { speciesName: enemy.speciesName, level: enemy.stats.level, expFactor: enemy.stats.strength?.exp },
            participants.length,
            regularOnly,
        );
    }

    /**
     * Every kind of foe this floor can hold, each at the highest level it can
     * stand at here: the spawn table, this floor's outlaws, a Kecleon shop's
     * own, a story mini-boss, and on a boss floor the fight's bodies (with
     * the table only where the boss calls for help). A detour or rest room
     * holds none of them, and a mini boss's arena only the mini boss.
     */
    private floorFoes(): FloorFoe[] {
        const floor = this.dungeonTurnStore.floorNumber();
        const foes: FloorFoe[] = [];
        if (this.bossArena) {
            const level = this.run.bossLevel();
            for (const species of this.bossFloor.fightSpecies()) foes.push({ species, level });
            if (this.bossFloor.callsForHelp()) foes.push(...this.floorWilds);
            return foes;
        }
        if (this.secretRoom) {
            const miniBoss = this.onMiniBossFloor() ? this.pitMiniBoss?.foe() : null;
            return miniBoss ? [miniBoss] : foes;
        }
        foes.push(...this.floorWilds);
        const level = outlawLevel(this.run.enemyLevelFor(floor));
        for (const { mission } of this.activeMissions) {
            if (!mission.target || this.missionFloor(mission) !== floor) continue;
            if (mission.type === 'defeat-outlaw' || missionVariantOf(mission) === 'bodyguard') {
                foes.push({ species: mission.target, level });
            }
        }
        if (this.dungeonState.hasKecleonShop()) {
            foes.push({ species: KECLEON_SPECIES, level: BALANCE.kecleonStats.level });
        }
        if (this.storyFoe) foes.push(this.storyFoe);
        return foes;
    }

    /** What a felled foe pays as on this party floor, or null (`partyFoeWorth`). */
    private foeWorthHere(foe: FoeWorth): FoeWorth | null {
        const worth = partyFoeWorth(foe, this.floorFoes());
        if (worth?.level !== foe.level) {
            mplog('event', `${foe.speciesName} Lv${foe.level} pays as ${worth ? `Lv${worth.level}` : 'nothing'} on this floor`);
        }
        return worth;
    }

    /**
     * A teammate's KO. The enemy leaves the board NOW — the shared roster
     * already says it is gone, so nothing here may target it, path around
     * it or wait on its turn — but the body stays up until the strike that
     * felled it reaches its hit on this screen, then faints the way our own
     * kills do (doc 51 §2). It used to vanish on arrival, before the swing.
     */
    private removeReplicatedEnemy(
        enemyId: string,
        byPeerId?: string,
        /** `afterFaint` runs once the faint has played and the body is gone. */
        opts: { teamKill?: boolean; afterFaint?: () => void } = {},
    ): void {
        const engine = this.turnEngine;
        // At any HP — the KO's `enemyHpSet(0)` lands before this report, on
        // the host's own strikes and on a teammate's alike (doc 55 §1.3)
        const enemy = engine?.findEnemyBody(enemyId);
        if (!engine || !enemy) return;
        // An area move's later target faints after its own hit, not its swing's first.
        const hitLandsAt = this.strikeFaints.get(enemyId);
        const faintInMs = Math.max(
            this.attackTimeline.outcomeDelayMs(byPeerId, enemy.position),
            hitLandsAt === undefined ? 0 : hitLandsAt - this.time.now,
        );
        enemy.stats.hp = 0;
        engine.removeEntity(enemy, { keepBody: true });
        this.enemies = engine.getAllEnemies() as EnemyEntity[];
        this.faintingEnemies.set(enemyId, enemy);
        // A host-resolved strike's own log already said it fainted.
        const announced = this.strikeFaints.delete(enemyId);
        const faint = () => {
            if (!announced && opts.teamKill === false) {
                this.dungeonTurnStore.addMessage('dungeon.log.combat.fainted', { name: who(enemy) });
            } else if (!announced) {
                this.dungeonTurnStore.addMessage('dungeon.log.party.peer-defeated', {
                    name: enemy.speciesName,
                });
            }
            void Promise.resolve(enemy.playFaint?.()).finally(() => {
                this.faintingEnemies.delete(enemyId);
                enemy.destroy();
                opts.afterFaint?.();
            });
        };
        if (faintInMs > 0) this.time.delayedCall(faintInMs, faint);
        else faint();
    }

    private renderGhostHit(peerId: string, hit: ReplicatedHit): void {
        if (peerId === this.session.selfId || hit.miss) return;
        const ghost = this.partyPresence.ghosts.get(peerId);
        if (!ghost) return;
        if (hit.damage > 0) {
            this.showDamageNumber(`peer-${peerId}`, hit.damage);
            prepareFaintSpin(ghost.driver);
            ghost.blinking = !prefersReducedMotion();
            if (ghost.blinking) this.tweens.add({
                targets: ghost.sprite,
                alpha: 0,
                duration: BALANCE.statusBadgeFadeMs,
                yoyo: true,
                onComplete: () => {
                    ghost.blinking = false;
                    if (!ghost.fainting && this.floorSync.isDownedShared(peerId)) ghost.sprite.setAlpha(0.25);
                },
            });
        }
        const rig = this.partyPresence.statusRigs.get(peerId);
        for (const status of hit.status ?? []) rig?.showStatusApplied(status);
        if (hit.boosts) rig?.showStatStageChange(hit.boosts);
    }

    private playGhostPose(peerId: string, pose: string, faint = false): void {
        if (peerId === this.session.selfId) return;
        const ghost = this.partyPresence.ghosts.get(peerId);
        if (!ghost) return;
        ghost.swinging = true;
        ghost.fainting = faint;
        if (faint) {
            // Match the local enemy's faint: spin, hurt, collapse, then leave
            // a dim body for the revive. No species-specific Faint sheet needed.
            const alive = () => this.partyPresence.ghosts.get(peerId) === ghost;
            const { scaleX, scaleY } = ghost.sprite;
            ghost.sprite.setAlpha(0.55);
            const collapse = () => {
                if (!alive()) return;
                ghost.driver.playNamed('Hurt', ghost.direction);
                this.tweens.add({
                    targets: ghost.sprite,
                    alpha: 0,
                    scaleX: prefersReducedMotion() ? scaleX : scaleX / 2,
                    scaleY: prefersReducedMotion() ? scaleY : scaleY / 2,
                    duration: BALANCE.statStageArrowMs,
                    onComplete: () => {
                        if (!alive()) return;
                        ghost.swinging = false;
                        ghost.fainting = false;
                        ghost.sprite.setScale(scaleX, scaleY).setAlpha(0.25);
                    },
                });
            };
            const spin = startFaintSpin(ghost.driver, {
                facing: ghost.direction,
                wait: ms => new Promise(resolve => this.time.delayedCall(ms, resolve)),
                alive,
            });
            if (spin) void spin.then(collapse);
            else collapse();
            return;
        }
        ghost.driver.playNamed(pose, ghost.direction);
        this.afterMs(ghost.driver.getAnimDurationMs(pose) || BALANCE.statStageArrowMs, () => {
            if (this.partyPresence.ghosts.get(peerId) !== ghost) return;
            ghost.swinging = false;
            ghost.fainting = false;
            ghost.driver.setIdle(ghost.direction);
        });
    }

    /** A teammate's name for the log, or "a teammate" when we never learned it. */
    private peerName(peerId: string): string | LogLine {
        return this.session.peers().find(peer => peer.peerId === peerId)?.name ?? A_TEAMMATE;
    }

    /**
     * A teammate handed an item on (doc 55 §4.8): to a teammate who caught
     * it — us, possibly — or into their own hand. The pass's flight already
     * played as their throw; this is the line that says who got what, and
     * the giver's pose.
     */
    private renderGiveCue(cue: Extract<FloorEventBody, { kind: 'peerCue' }>, name: string | LogLine): void {
        const item = getItemDef(cue.itemKey ?? '')?.name ?? cue.itemKey ?? '';
        if (cue.targetPeerId) {
            const target = cue.targetPeerId === this.session.selfId
                ? (this.playerAdapter ? entityName(this.playerAdapter) : A_TEAMMATE)
                : this.peerName(cue.targetPeerId);
            this.dungeonTurnStore.addMessage('dungeon.log.party.peer-gave', { name, item, target });
        } else {
            this.dungeonTurnStore.addMessage('dungeon.log.party.peer-holds', { name, item });
        }
    }

    private renderPeerCue(cue: Extract<FloorEventBody, { kind: 'peerCue' }>): void {
        if (cue.peerId === this.session.selfId) return;
        // A pass to a teammate already threw on the ghost (its `peerThrew`)
        if (cue.cue !== 'give' || !cue.targetPeerId) {
            this.playGhostPose(cue.peerId, cue.cue === 'eat' ? 'Eat' : 'Special0');
        }
        const ghost = this.partyPresence.ghosts.get(cue.peerId);
        if (ghost && cue.cue !== 'eat' && cue.cue !== 'give') {
            this.tweens.add({
                targets: ghost.sprite, alpha: 1, yoyo: true,
                duration: BALANCE.statusBadgeFadeMs,
            });
        }
        const name = this.peerName(cue.peerId);
        if (cue.cue === 'give') {
            this.renderGiveCue(cue, name);
        } else if (cue.cue === 'levelUp') {
            this.dungeonTurnStore.addMessage('dungeon.log.party.peer-level-up', { name, level: cue.level ?? 1 });
            EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'hit', effectiveness: 1.4 });
        } else if (cue.cue === 'megaEvolve') {
            // Their mirror takes the forme now, before the enemy phase of the
            // round this cue's turn spends (`megaEvolveMirror`); presence
            // follows with the ghost's art. An arena seat fights as its seal
            // says, which presence holds it to (`sealPresence`).
            const mirror = this.peerMirrors.get(cue.peerId);
            if (mirror && cue.forme && this.sealedSeat(cue.peerId) === undefined) megaEvolveMirror(mirror, cue.forme);
            this.playMegaBurstOn(() => {
                const sprite = this.partyPresence.ghosts.get(cue.peerId)?.sprite;
                return sprite?.scene ? sprite : null;
            });
            this.dungeonTurnStore.addMessage('dungeon.log.combat.mega-evolved', { name, forme: cue.forme ?? '' });
            EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'hit', effectiveness: 1.4 });
        } else if (cue.cue === 'formeChange') {
            // A teammate's Relic Song: the line their own screen printed
            // (`TurnEngine.changeForme`). The cue's `forme` is a species
            // name; a forme this build does not know reads as sent.
            const forme = cue.forme ?? '';
            this.dungeonTurnStore.addMessage('dungeon.log.combat.forme-changed', {
                name,
                forme: battleFormeDisplayName(forme) ?? forme,
            });
        }
    }

    /**
     * A teammate's throw that met nothing the floor host owns (`peerThrew`):
     * the same three beats as a host-resolved one — the throw on their ghost,
     * the flight when it lets go, the landing — along the flight the thrower
     * sent. Visual only: the thrower reports where the item came to rest
     * (`itemDropped`), and that waits for this landing (`landPeerDrop`).
     *
     * A thrower too old to send its flight is replayed the way it always
     * was: from their tile, along our own board's path, at once.
     */
    private renderPeerThrow(t: PeerThrewEvent): void {
        const flight = t.flight ?? this.guessPeerThrowFlight(t);
        if (!flight) return;
        const launchMs = t.hitDelayMs ?? 0;
        this.swingThrowingGhost(t.peerId, t.direction, launchMs);
        this.flyThrownItem(t.peerId, t.itemKey, flight, flight.impactMs ?? itemThrowFlightMs(flight.from, flight.to));
    }

    /**
     * Where a host-resolved throw's impact bursts go (`ItemThrowVisual.hits`):
     * the tile each body it reached stood on when it was hit (a knocked-away
     * body's `displacement.from`), read before the hits land. A miss is not a
     * hit, and a body this screen cannot place (`hitTargetTile`) is skipped.
     */
    private thrownItemHitTiles(hits: readonly ReplicatedHit[]): GridPosition[] {
        const tiles: GridPosition[] = [];
        for (const hit of hits) {
            if (hit.miss) continue;
            const at = hit.displacement?.from ?? this.hitTargetTile(hit);
            if (at) tiles.push({ x: at.x, y: at.y });
        }
        return tiles;
    }

    /** An older thrower's flight: from their tile, with our board's wall/arc rules. */
    private guessPeerThrowFlight(t: PeerThrewEvent): PeerItemFlight | undefined {
        const engine = this.turnEngine;
        const peer = this.session
            .peersOnFloor(this.dungeonTurnStore.floorNumber())
            .find(p => p.peerId === t.peerId);
        const def = getItemDef(t.itemKey);
        if (!engine || !peer || !def) return undefined;
        const from = { x: peer.x, y: peer.y };
        const { landing } = itemThrowPath(def, from, t.direction as Direction8, `peer-${t.peerId}`, engine);
        return { from, to: landing, pierce: def.throwable?.pierce ?? false };
    }

    /**
     * A teammate's throw, beat one, on their attack timeline: their ghost
     * turns and throws when its walk (and any swing before) is done, and
     * holds the item for `launchMs` — the thrower's whirl.
     */
    private swingThrowingGhost(peerId: string, direction: string | undefined, launchMs: number): void {
        const ghost = this.partyPresence.ghosts.get(peerId);
        const dir = (direction || ghost?.direction || 'down') as Direction8;
        this.attackTimeline.strike(
            peerId,
            { hitDelayMs: launchMs, animMs: launchMs },
            {
                swing: () => {
                    if (!ghost) return;
                    ghost.direction = dir;
                    this.playGhostPose(peerId, 'Throw');
                },
                hit: () => undefined,
                idle: () => undefined,
            },
            { startDelayMs: ghost?.steps.drainsInMs() ?? 0 },
        );
    }

    /**
     * A throw's flight, behind the swing that lets it go: the item leaves
     * the thrower's tile then and lands `flightMs` later — which is when the
     * thrower's `outcomeDelayMs` says its hits, and its drop, are drawn.
     */
    private flyThrownItem(
        peerId: string,
        itemKey: string,
        flight: PeerItemFlight | undefined,
        flightMs: number,
        hits?: GridPosition[],
    ): void {
        this.attackTimeline.strike(
            peerId,
            { hitDelayMs: flightMs, animMs: flightMs },
            {
                swing: () => {
                    if (!flight) return;
                    void this.playThrowTween(
                        { itemKey, from: flight.from, to: flight.to, pierce: flight.pierce, hits },
                        { whirl: false },
                    );
                },
                hit: () => undefined,
                idle: () => undefined,
            },
        );
    }

    /**
     * Our throw met nothing the floor host owns (the floor, a wall, a catch,
     * a body), and its whirl is starting: it goes on the wire NOW, with the
     * flight it takes and the whirl's length, as the turn's mirror. Sent at
     * the turn's commit it trailed the drop we report at our own landing,
     * and teammates saw the item appear on the floor with no throw at all
     * (owner playtest 2026-10-06).
     */
    private announceOwnThrow(cue: LocalThrowCue): boolean {
        if (!this.session.isActive() || !this.playerAdapter) return false;
        this.floorSync.reportThrow(cue.direction, cue.itemKey, this.playerAdapter.stats.travelSpeed ?? 1, {
            flight: cue.flight,
            hitDelayMs: cue.hitDelayMs,
        });
        return true;
    }

    /**
     * A teammate's item on the floor (doc 10 §2). One they THREW is reported
     * at their own landing, and ours can be later — their ghost was still
     * walking, or the throw reached us late — so it is put down when the
     * throw lands HERE (`outcomeDelayMs`), never while it is still in the
     * air. Anything else they drop has no swing in progress and lands at
     * once.
     */
    private landPeerDrop(at: GridPosition, itemKey: string, count: number, catchIt: boolean, byPeerId: string): void {
        const land = () => {
            this.layPartyItem(at, () => this.dungeonState.setItemAt(at.x, at.y, itemKey, count));
            EventBus.emit(AppEvents.ITEM_DROPPED, {
                x: at.x,
                y: at.y,
                itemKey,
                count,
                replicated: true,
            });
            // …thrown to US (doc 06 §3.6): catch it. A pickup, not a
            // meal — the claim it makes is what keeps it in one bag. A
            // downed player's intents are dropped unanswered, so a body
            // catches nothing and the item waits on the floor.
            if (catchIt && !this.floorSync.isSelfDowned()) {
                this.turnEngine?.catchThrownItem(at, itemKey, count);
            }
        };
        const waitMs = this.attackTimeline.outcomeDelayMs(byPeerId);
        if (waitMs <= 0) {
            land();
            return;
        }
        const tile = `${at.x},${at.y}`;
        const floor = this.dungeonTurnStore.floorNumber();
        const pending = { cancelled: false };
        this.dropsInFlight.set(tile, pending);
        this.afterMs(waitMs, () => {
            if (this.dropsInFlight.get(tile) === pending) this.dropsInFlight.delete(tile);
            if (pending.cancelled || floor !== this.dungeonTurnStore.floorNumber()) return;
            land();
        });
    }

    /** Somebody took a thrown item before it landed here: it never lands. */
    private cancelDropInFlight(at: GridPosition): void {
        const tile = `${at.x},${at.y}`;
        const pending = this.dropsInFlight.get(tile);
        if (!pending) return;
        pending.cancelled = true;
        this.dropsInFlight.delete(tile);
    }

    /**
     * A teammate's strike, sent at their hit frame (doc 51 §1) — replay it
     * on the attacker's own timeline (doc 51 §2): swing now (or when their
     * previous swing or walk glide ends), particles and sound at their hit
     * delay, idle when their animation would end. The damage and KO that
     * follow it on the wire wait for the same hit (`outcomeDelayMs`).
     * Visual only: damage flows through the enemy-damage intent.
     */
    private renderPeerAttack(act: {
        peerId: string;
        direction: string;
        moveName?: string;
        vfx?: MoveVfxHit[];
    } & PeerStrikeTiming): void {
        // Weather moves change the floor for EVERYONE — apply the flip even
        // when the caster's ghost isn't visible on this screen
        if (act.moveName) this.turnEngine?.applyWeatherMove(act.moveName);
        const ghost = this.partyPresence.ghosts.get(act.peerId);
        const dir = (act.direction || ghost?.direction || 'down') as Direction8;
        // A ghost still walking its queued steps swings when it gets there,
        // rather than never (the old walking gate dropped the swing)
        const walkLeft = ghost?.steps.drainsInMs() ?? 0;
        const vfx = act.vfx ?? [];
        this.attackTimeline.strike(
            act.peerId,
            { hitDelayMs: act.hitDelayMs ?? 0, animMs: act.animMs ?? 0 },
            {
                swing: () => this.swingGhost(act.peerId, dir, act.moveName),
                // The particles need no ghost: a teammate's move VFX renders
                // even while their ghost is loading or being rebuilt
                hit: () => {
                    emitStrikeSfx(act.sfx ?? {}, act.moveName);
                    emitMoveVfx(vfx, dir);
                },
                idle: () => this.settleGhost(act.peerId),
            },
            { vfx, startDelayMs: walkLeft },
        );
    }

    /** The swing beat of a teammate's strike, on whichever ghost is up now. */
    private swingGhost(peerId: string, dir: Direction8, moveName?: string): void {
        const ghost = this.partyPresence.ghosts.get(peerId);
        if (!ghost) return;
        const move = moveName ? getPMDMove(moveName) : undefined;
        const anim = move ? ghost.driver.resolveAttackAnim(move.animationType, moveName, dir) : 'Attack';
        ghost.walking = false;
        ghost.swinging = true;
        ghost.direction = dir;
        if (anim === 'Attack') ghost.driver.playAttack(dir);
        else ghost.driver.playNamed(anim, dir);
    }

    /** The swing is over: back to idle unless presence has them walking. */
    private settleGhost(peerId: string): void {
        const ghost = this.partyPresence.ghosts.get(peerId);
        if (!ghost) return;
        ghost.swinging = false;
        if (!ghost.walking) ghost.driver.setIdle(ghost.direction);
    }

    /**
     * Puppet client: replay one host-ordered enemy action (doc 10 §2).
     *
     * A MOVE returns nothing on purpose, so FloorSyncService's ordered queue
     * keeps draining: the step has already been committed to the grid, and
     * only its walk tween is still outstanding. An ATTACK returns its promise
     * — that one really does change the world (damage, status, faints) and
     * the next event must not be applied over the top of it.
     */
    private applyReplicatedEnemyAction(act: {
        enemyId: string;
        action: 'move' | 'attack';
        direction: string;
        to?: { x: number; y: number };
        moveName?: string;
        at?: { x: number; y: number };
        hits?: ReplicatedHit[];
        swap?: boolean;
    }): Promise<void> | void {
        const engine = this.turnEngine;
        // The host replays only the shopkeeper's trades (`swap`): its own sim
        // ordered them without taking them (owner 2026-10-05).
        if (!engine || (this.floorSync.isHosting() && !act.swap)) return;
        const dir = (act.direction || 'down') as Direction8;
        if (act.action === 'move' && act.to) {
            this.yieldOptimisticPlayerTile(act.to);
            engine.applyReplicatedEnemyMove(act.enemyId, { ...act.to }, dir);
            return;
        }
        if (act.action === 'attack') {
            return engine.applyReplicatedEnemyAttack(act.enemyId, dir, act.moveName, act.hits);
        }
    }

    /**
     * MP (doc 10 §2): publish the deterministic enemy spawn into the shared
     * reducer state so every enemy has an authoritative position from turn
     * zero — snapshots and drift reconciliation can then repair join-race
     * divergence even for enemies that never move.
     */
    private seedFloorSyncEnemies(): void {
        // A cinematic has not decided whether this floor will fight yet.
        if (this.bossFloor.bossPassedWithoutFight || (this.bossArena && !this.bossIntroDone && this.enemies.length === 0)) return;
        if (!this.session.isActive()) return;
        this.floorSync.seedFloorEnemies(
            this.enemies
                .filter(e => e.stats.hp > 0)
                .map(e => ({
                    enemyId: e.id,
                    pos: { ...e.position },
                    dir: e.direction,
                    species: e.speciesName,
                    level: e.stats.level,
                    shiny: e.isShiny === true,
                    ...(e.coatDraw !== undefined ? { coatDraw: e.coatDraw } : {}),
                })),
        );
    }

    /** Pour the Monster House wave in (host/solo; engine replicates via reinforcement hook). */
    /**
     * A TEAMMATE stepped onto a Monster House tile. Every client marks and
     * messages it (the room is deterministic, so this is cosmetic timing);
     * only the host actually pours the wave, which replicates back to
     * everyone through enemyReinforced.
     */
    private checkPeerMonsterHouse(tileX: number, tileY: number): void {
        if (!this.dungeonState.monsterHouseArmed()) return;
        if (!this.dungeonState.isMonsterHouseAt(tileX, tileY)) return;
        this.dungeonState.springMonsterHouse();
        this.dungeonTurnStore.addMessage('dungeon.log.tile.monster-house');
        this.beginMonsterHouseAmbush();
        if (this.floorSync.isHosting()) void this.springMonsterHouse();
    }

    /**
     * Take a floor item off this client's board and redraw. Silent and
     * idempotent on purpose: it is called for every claim we did not win,
     * including plenty of tiles we never looked at, and the narration (if
     * any) belongs to whoever lost a race for it.
     */
    private removeFloorItemAt(tileX: number, tileY: number): void {
        if (!this.dungeonState.retireClaimedItem(tileX, tileY)) return;
        this.redrawFloorItems();
    }

    /**
     * Make our floor agree with the shared item ledger (doc 10 §2, SNATCH
     * ruling 2026-09-21).
     *
     * Every client generates the same items from the shared run seed, so
     * the ledger only has to carry the DIFFERENCES: the tiles somebody has
     * claimed, and the tiles somebody has dropped onto. Walking it is what
     * lets a mid-floor joiner see exactly the items still unclaimed, and
     * what heals a client whose own claim intent was lost — the one
     * divergence the ordered event stream can never repair by itself.
     */
    private reconcileFloorItems(
        ledger: {
            at: GridPosition;
            item: {
                itemKey: string;
                count: number;
                by?: string;
                missionId?: string;
                shopPrice?: number;
            };
        }[],
    ): void {
        if (ledger.length === 0) return;
        // The ledger is the whole truth, a throw still in the air included.
        for (const pending of this.dropsInFlight.values()) pending.cancelled = true;
        this.dropsInFlight.clear();
        for (const { at, item } of ledger) {
            if (item.by !== undefined) {
                this.dungeonState.retireClaimedItem(at.x, at.y);
                continue;
            }
            // Still free: a drop we may never have heard about. Re-lay it.
            const existing = this.dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
            if (
                existing &&
                !existing.pickedUp &&
                existing.itemKey === item.itemKey &&
                existing.shopPrice === item.shopPrice &&
                existing.missionId === item.missionId
            ) {
                continue;
            }
            this.layPartyItem(at, () => {
                if (item.shopPrice !== undefined) {
                    this.dungeonState.setShopItemAt(at.x, at.y, item.itemKey, item.count, item.shopPrice);
                } else {
                    this.dungeonState.setItemAt(at.x, at.y, item.itemKey, item.count, item.missionId);
                }
            });
        }
        this.redrawFloorItems();
    }

    /**
     * The ambush presentation (doc 30 §1.7): flash, and the floor's
     * looping track crossfades to EoS's Monster House theme.
     *
     * The music is `MusicService` (HTMLAudio) and deliberately not a Phaser
     * sound — `BaseScene.cleanupScene()` calls `sound.stopAll()` on every
     * transition, which is exactly why BGM lives outside Phaser at all.
     */
    private beginMonsterHouseAmbush(): void {
        if (this.monsterHouseAmbush) return;
        this.monsterHouseAmbush = true;
        this.monsterHouseDropIndex = 0;
        this.monsterHouseAmbushAt = this.time?.now ?? 0;
        this.flashCamera('monsterHouse');
        this.musicService.play(MONSTER_HOUSE_BGM, { crossfadeMs: 300 });
        // The flash is suppressed under reduced motion and the track is
        // suppressed by a muted tab, so neither can be the only signal
        // (WCAG 1.2.1 / 1.4.1). The banner is the one that always fires: an
        // i18n key, held across the top, in a polite live region.
        this.dungeonTurnStore.showFloorBanner('story.dungeon.monsterHouse.banner');
    }

    /**
     * Back to the floor's own track once the house is done with you.
     *
     * "Done" is the room being empty AND nothing alive within
     * `monsterHouseCalmRadius` of the leader: emptiness alone would cut the
     * music the instant the pack chased you into the corridor. A boss floor
     * and a Kecleon hunt own the BGM for their own reasons, so neither is
     * overwritten here.
     */
    private endMonsterHouseAmbush(): void {
        if (!this.monsterHouseAmbush) return;
        this.monsterHouseAmbush = false;
        if (!this.run.dungeon() || this.musicService.current() !== MONSTER_HOUSE_BGM) return;
        this.playFloorBgm({ crossfadeMs: 600 });
    }

    /** Per-frame while an ambush is live — cheap, and only then. */
    private pollMonsterHouseCleared(): void {
        if (!this.monsterHouseAmbush) return;
        // An ambush whose wave has not landed yet is not a cleared one.
        //
        // `springMonsterHouseWave` awaits a sprite load per member — 1.8s on
        // a warm CDN, longer on a cold one — and this poll runs every frame
        // in between. Without these two guards it found an empty room on the
        // very first frame and ended the ambush before a single Pokémon
        // existed: the Monster House theme played for one frame, and
        // `dropInAmbusher` (which refuses once the ambush is over) then
        // dropped nobody. Measured 2026-09-20 with `forceMonsterHouse` on a
        // floor the probe had emptied first, which is exactly the shape of a
        // player meeting a house alone in a corner of the floor.
        if (this.monsterHousePouring) return;
        // A puppet pours nothing — its wave arrives over the wire — so it
        // gets a flat grace window instead.
        if ((this.time?.now ?? 0) - this.monsterHouseAmbushAt < BALANCE.monsterHouseMinAmbushMs) {
            return;
        }
        const leader = this.player?.currentGridPosition;
        const live = (this.turnEngine?.getAllEnemies() ?? []).filter(e => e.stats.hp > 0);
        const stillOnUs = live.some(
            e =>
                this.dungeonState.isMonsterHouseAt(e.position.x, e.position.y) ||
                (!!leader && chebyshev(e.position, leader) <= BALANCE.monsterHouseCalmRadius),
        );
        if (!stillOnUs) this.endMonsterHouseAmbush();
    }

    /**
     * Flash the dungeon camera unless the player has asked for less motion.
     */
    private flashCamera(preset: ScreenFlashPreset): void {
        applyScreenFlash(this.cameras?.main, preset, this.uiSettings.reduceMotion());
    }

    /**
     * Drop one arriving ambusher into the room (doc 30 §1.7).
     *
     * Gated on the house tile rather than the enemy id: the replication path
     * this also runs from (`spawnReplicatedReinforcement`) carries ordinary
     * 55-turn reinforcements too, and an id prefix is exactly the kind of
     * check that silently stops matching when a spawner is renamed.
     *
     * The index is a per-ambush counter, so host and puppets stagger the
     * same wave in the same order — and it consumes no RNG, so this cannot
     * desync anything (doc 10 §2).
     */
    private dropInAmbusher(enemy: EnemyEntity): void {
        if (!this.monsterHouseAmbush) return;
        if (!this.dungeonState.isMonsterHouseAt(enemy.position.x, enemy.position.y)) return;
        enemy.playSpawnDropIn({
            index: this.monsterHouseDropIndex++,
            reducedMotion: this.uiSettings.reduceMotion(),
        });
    }

    private async springMonsterHouse(): Promise<void> {
        if (!this.turnEngine) return;
        // Held for the whole await: `pollMonsterHouseCleared` must not read
        // the still-empty room as a cleared one (see its comment).
        this.monsterHousePouring = true;
        try {
            const before = new Set(this.turnEngine.getAllEnemies().map(e => e.id));
            await this.turnEngine.springMonsterHouseWave(this.dungeonState.getMonsterHouseTiles());
            for (const enemy of this.turnEngine.getAllEnemies() as EnemyEntity[]) {
                if (!before.has(enemy.id)) this.dropInAmbusher(enemy);
            }
            // Resync the scene's list (the engine owns the live array); MP
            // registration already happened per-spawn via the reinforcement hook
            this.enemies = this.turnEngine.getAllEnemies() as EnemyEntity[];
        } finally {
            this.monsterHousePouring = false;
        }
    }

    /**
     * Host: broadcast authoritative HP for every enemy that changed this
     * round. Our own strikes already sent theirs at the hit frame
     * (`mirrorStrikeToParty`); this is the back-stop for everything else —
     * status and weather ticks, regen, an enemy hitting an enemy.
     */
    private broadcastEnemyHpDiffs(): void {
        if (!this.session.isActive() || !this.floorSync.isHosting()) return;
        for (const enemy of this.enemies) {
            if (this.lastEnemyHpSync.get(enemy.id) !== enemy.stats.hp) {
                this.lastEnemyHpSync.set(enemy.id, enemy.stats.hp);
                this.floorSync.hostSetEnemyHp(enemy.id, enemy.stats.hp);
            }
        }
        for (const escort of this.entityGrid?.getAllAllies() ?? []) {
            if (!escort.id.startsWith('escort-')) continue;
            if (this.lastEnemyHpSync.get(escort.id) !== escort.stats.hp) {
                this.lastEnemyHpSync.set(escort.id, escort.stats.hp);
                this.floorSync.hostSetEscortHp(escort.id, escort.stats.hp);
            }
        }
    }

    /**
     * Enemy attacks already carry the exact escort damage for puppet replay.
     * Follow that hit event with an absolute HP clamp, then the KO event, so
     * snapshots/hashes agree without applying the same damage twice.
     */
    private syncHostEscortHitResults(hits: readonly ReplicatedHit[]): void {
        if (!this.session.isActive() || !this.floorSync.isHosting()) return;
        const escortIds = new Set(
            hits.filter(hit => hit.targetEscortId && !hit.miss && (hit.damage > 0 || (hit.heal ?? 0) > 0))
                .map(hit => hit.targetEscortId!),
        );
        for (const escortId of escortIds) {
            const shared = this.floorSync.escortStates()[escortId];
            if (!shared) continue;
            const local = this.entityGrid?.getAllAllies().find(ally => ally.id === escortId);
            const damage = hits
                .filter(hit => hit.targetEscortId === escortId && !hit.miss)
                .reduce((total, hit) => total + hit.damage, 0);
            const healing = hits
                .filter(hit => hit.targetEscortId === escortId && !hit.miss)
                .reduce((total, hit) => total + (hit.heal ?? 0), 0);
            const hp = local?.stats.hp ?? Math.max(0, Math.min(shared.maxHp, shared.hp - damage + healing));
            this.lastEnemyHpSync.set(escortId, hp);
            this.floorSync.hostSetEscortHp(escortId, hp);
            if (hp <= 0) this.floorSync.hostDefeatEscort(escortId);
        }
    }

    /** The host spawned a reinforcement — replicate the exact enemy (doc 10 §2). */
    private async spawnReplicatedReinforcement(spawn: {
        enemyId: string;
        species: string;
        level: number;
        at: { x: number; y: number };
        shiny?: boolean;
        coatDraw?: number;
    }): Promise<void> {
        const enemy = await this.placeSharedEnemy({ ...spawn, shiny: spawn.shiny === true });
        if (!enemy) return;
        // A puppet's Monster House wave arrives down THIS path, so the
        // ambush has to read the same here as it does on the host.
        this.dropInAmbusher(enemy);
        this.dungeonTurnStore.addMessage('dungeon.log.floor.reinforcement');
    }

    /**
     * Make this client's enemy BODIES match the shared roster (doc 51 §3):
     * spawn what it names and we lack, re-species what disagrees, and only
     * then remove what it lacks. That order is load-bearing: a removal runs
     * the annihilation check, so removing first could "win" a boss floor in
     * the gap before the right bodies arrive.
     *
     * Runs on snapshot adoption (`onEnemiesAdopted`) and from the drift
     * tick, one pass at a time; whatever changed while a pass awaited is
     * the next tick's plan. The host never plans anything.
     */
    private async repairEnemyRoster(roster: SharedEnemyRoster): Promise<void> {
        const engine = this.turnEngine;
        if (roster.hosting || !engine || !this.entityGrid || this.enemyRepairRunning) return;
        // A boss floor spawns its swarm at the END of the intro, on every
        // screen at its own pace: until ours has, an empty roster here is the
        // staging, not a split.
        if (this.bossArena && !this.bossIntroDone) return;
        // Only the hostile ids the host replicates, on BOTH sides: a body
        // outside that set on one side must not read as missing on the other.
        const local = (engine.getAllEnemies() as EnemyEntity[])
            .filter(enemy => isReplicatedEnemyId(enemy.id))
            .map(enemy => ({ id: enemy.id, species: enemy.speciesName, shiny: enemy.isShiny === true }));
        const plan = planEnemyRosterRepair(local, {
            ...roster,
            enemies: Object.fromEntries(
                Object.entries(roster.enemies).filter(([id]) => isReplicatedEnemyId(id)),
            ),
            // Nothing of ours kills on our board but a trap (doc 55 §4.6),
            // and `placeSharedEnemy` holds off while that report is in our
            // outbox: a body gone here that the host still has standing is
            // wrongly dead.
            defeated: roster.defeated,
        });
        if (isEmptyRepair(plan)) return;
        mplog(
            'resync',
            `enemy roster repair: spawn [${plan.spawn.map(e => e.enemyId).join(',')}]` +
                ` respecies [${plan.respecies.map(e => e.enemyId).join(',')}]` +
                ` remove [${plan.remove.join(',')}]`,
        );
        this.enemyRepairRunning = true;
        try {
            await Promise.all(
                [...plan.spawn, ...plan.respecies].map(live =>
                    this.placeSharedEnemy({
                        enemyId: live.enemyId,
                        species: live.species,
                        level: live.level,
                        shiny: live.shiny,
                        coatDraw: live.coatDraw,
                        at: { ...live.pos },
                        dir: live.dir,
                        hp: live.hp,
                    }),
                ),
            );
            if (this.turnEngine !== engine) return;
            for (const enemyId of plan.remove) {
                const enemy = engine.getAllEnemies().find(e => e.id === enemyId);
                // Re-read: a reinforcement may have named it while we awaited.
                if (!enemy || this.floorSync.sharedEnemyRoster()?.enemies[enemyId]) continue;
                // A boss's later forme (or a crew's later wave) stood here
                // from the same defeat the host's stands up from; a roster
                // that does not name it yet is behind, and removing it would
                // stand the one after it.
                if (isLaterBossFormeId(enemyId) || isLaterBossWaveId(enemyId)) continue;
                this.enemyDriftStrikes.delete(enemyId);
                enemy.stats.hp = 0;
                engine.removeEntity(enemy);
            }
            this.enemies = engine.getAllEnemies() as EnemyEntity[];
        } finally {
            this.enemyRepairRunning = false;
        }
    }

    /** What the host rolled this floor's bodies on, or undefined off a run. */
    private sharedSpawnSeed(): { movesetSeed: number; hallucination: boolean } | undefined {
        if (!this.run.isActive()) return undefined;
        return {
            movesetSeed: this.run.floorSeed(this.dungeonTurnStore.floorNumber()),
            hallucination: this.seededModifier() === 'hallucination',
        };
    }

    /**
     * The moves of a body the shared roster names, the host's own: it rolled
     * them off this floor's seed and this id. A mission outlaw is no wild:
     * it is what `spawnOutlaw` staged. Nor is the Pit's mini boss, which has
     * its level-up moves (`pit-mini-boss.ts`).
     */
    private sharedEnemyMoves(
        species: string,
        level: number,
        enemyId: string,
        seeded: { movesetSeed: number } | undefined,
    ): Promise<string[]> {
        return enemyId.startsWith('outlaw-') || isPitMiniBossId(enemyId)
            ? getDefaultMoveset(species, level)
            : spawnMovesetFor(species, level, enemyId, seeded);
    }

    /**
     * Build and place one body the shared roster names: a host-announced
     * reinforcement, or the roster repair's spawn or re-species. A local
     * body under the same id with another species or shininess is REPLACED
     * (`TurnEngine.replaceEnemy`); one that already matches is left alone.
     *
     * Placement goes through `addReplicatedEnemy`, so a tile a real body
     * holds costs the copy its tile, not its existence (doc 51 §3 C). Null
     * when nothing was placed — a failed sprite load, a floor torn down
     * under the await — and that is never final: the shared roster still
     * names the enemy, so the repair's next tick plans it again.
     */
    private async placeSharedEnemy(spawn: {
        enemyId: string;
        species: string;
        level: number;
        at: { x: number; y: number };
        shiny: boolean;
        /** The host's coat draw for a shiny (`EnemyEntity.coatDraw`), so its knockout is recorded here too. */
        coatDraw?: number;
        dir?: string;
        /** Shared HP; -1 (or absent) keeps the fresh body's full HP. */
        hp?: number;
    }): Promise<EnemyEntity | null> {
        const engine = this.turnEngine;
        if (!engine || !this.entityGrid) return null;
        const matches = (): boolean =>
            engine.getAllEnemies().some(
                e => e.id === spawn.enemyId &&
                    e.speciesName === spawn.species &&
                    (e as EnemyEntity).isShiny === spawn.shiny,
            );
        if (matches() || this.enemyBodiesLoading.has(spawn.enemyId)) return null;
        if ((this.enemyBodyRetryAt.get(spawn.enemyId) ?? 0) > Date.now()) return null;
        this.enemyBodiesLoading.add(spawn.enemyId);
        try {
            const sprite = getPMDSpriteInfo(spawn.species);
            const seeded = this.sharedSpawnSeed();
            // Same order as the host's own spawn path: moveset first, because
            // it names the animations this enemy can play.
            const outlaw = spawn.enemyId.startsWith('outlaw-');
            const moves = await this.sharedEnemyMoves(spawn.species, spawn.level, spawn.enemyId, seeded);
            const shopEnemy = isKecleonShopEnemy(spawn.enemyId);
            const miniBossStats = this.pitMiniBoss?.statsFor(spawn.enemyId, spawn.species, spawn.level);
            const stats = shopEnemy
                ? createKecleonStats()
                : outlaw
                  ? this.outlawStats(spawn.enemyId, spawn.species, spawn.level)
                  : (miniBossStats ?? createFoeStats(
                        spawn.species,
                        spawn.level,
                        spawn.enemyId.startsWith('boss-') ? this.run.guardianStrength() : this.floorStrength,
                    ));
            if (spawn.hp !== undefined && spawn.hp >= 0) stats.hp = Math.min(stats.maxHp, spawn.hp);
            // Illusion (#6486, part 19): the same guise the host's body wears,
            // off the same seed, id and spawn table (`wildSpawnLook`).
            if (!shopEnemy && !outlaw && !miniBossStats) {
                const worn = wildIllusionGuise(spawn.species, engine.spawnPool(), seeded?.movesetSeed, spawn.enemyId, seeded?.hallucination);
                if (worn) stats.illusion = worn;
            }
            // A hit that takes HP ends a guise for good, and the roster says
            // nothing of guises: a body that comes back hurt comes back as itself.
            if (stats.hp < stats.maxHp) delete stats.illusion;
            const guise = stats.illusion;
            // A Spinda's spots (doc 94 §7): the host's seed, derived from the
            // same floor seed and id (`wildSpotSeed`), so none rides the wire.
            const spotSeed = wildSpotSeed(spawn.species, spawn.enemyId, seeded);
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                guise ? getPMDSpriteInfo(guise.species).spriteId : sprite.spriteId,
                guise ? guise.species : spawn.species,
                { shiny: spawn.shiny, spots: drawnSpotSeed(guise?.species ?? spawn.species, spotSeed), animations: animationsForMoves(moves) },
            );
            if (!manager) {
                this.enemyBodyRetryAt.set(spawn.enemyId, Date.now() + BALANCE.enemyBodyRetryMs);
                return null;
            }
            // The floor can move on under the load: a rebuild, a kill that
            // landed meanwhile, or the other caller placing it first.
            if (this.turnEngine !== engine || matches()) return null;
            // A kill of ours the host has not answered yet is pending, not
            // missing, and only the report still in our outbox says so (a
            // trap's kill: strikes and throws are the host's). Once the host
            // has it, its roster is the answer.
            if (
                this.floorSync.defeatReportPending(spawn.enemyId) ||
                this.floorSync.sharedEnemyRoster()?.defeated.includes(spawn.enemyId)
            ) {
                return null;
            }
            // At any HP: a 0-HP body under this id is replaced too, never
            // left standing beside the new one.
            const previous = engine.findEnemyBody(spawn.enemyId) as EnemyEntity | undefined;
            // An unknown shared tile (-1) re-species a body where it stands.
            const at = spawn.at.x >= 0 ? { ...spawn.at } : previous ? { ...previous.position } : null;
            if (!at) return null;
            const driver = new PMDAnimationDriver(this, manager);
            const enemy = new EnemyEntity(
                spawn.enemyId,
                spawn.species,
                sprite.spriteId,
                at,
                this,
                driver,
                stats,
                moves,
            );
            enemy.isShiny = spawn.shiny;
            if (miniBossStats) this.pitMiniBoss?.dress(enemy);
            if (spawn.coatDraw !== undefined) enemy.coatDraw = spawn.coatDraw;
            if (spotSeed !== undefined) enemy.spotSeed = spotSeed;
            if (spawn.enemyId === KECLEON_SHOPKEEPER_ID) {
                enemy.isPassive = !this.dungeonTurnStore.shopHostile();
            }
            const placed = previous
                ? engine.replaceEnemy(previous, enemy)
                : engine.addReplicatedEnemy(enemy);
            if (!placed) {
                // No free tile within reach of the host's: ask again later.
                this.enemyBodyRetryAt.set(spawn.enemyId, Date.now() + BALANCE.enemyBodyRetryMs);
                return null;
            }
            if (spawn.enemyId === KECLEON_SHOPKEEPER_ID) this.shopkeeper = enemy;
            if (spawn.dir) enemy.warpTo({ ...enemy.position }, spawn.dir as Direction8);
            this.enemyDriftStrikes.delete(spawn.enemyId);
            this.enemies = engine.getAllEnemies() as EnemyEntity[];
            return enemy;
        } catch (err) {
            // A sprite hiccup. Not lost: the shared roster still names this
            // enemy, and the roster repair plans it again next tick.
            mplog('resync', `could not place ${spawn.enemyId} (${spawn.species})`, err);
            this.enemyBodyRetryAt.set(spawn.enemyId, Date.now() + BALANCE.enemyBodyRetryMs);
            return null;
        } finally {
            this.enemyBodiesLoading.delete(spawn.enemyId);
        }
    }

    /** The run bag as a save of the run holds it: without this floor's gains (`floor-gains.ts`) or a client's box. */
    private static keptBag(scene: DungeonScene): InventoryItem[] {
        return dropFloorGains(
            scene.dungeonTurnStore.floorArrivalItems(),
            DungeonScene.treasures(scene).bagWithout(scene.dungeonTurnStore.inventory()),
            DungeonScene.teamItemHolders(scene),
        ).inventory;
    }

    /**
     * The team's held slots, for the floor-gains count (`floor-gains.ts`):
     * the leader under its roster id, and this player's own partners (not a
     * teammate's). Static, so the scene doubles the specs drive the Rest
     * handler with need none of it.
     */
    private static teamItemHolders(scene: DungeonScene): ItemHolder[] {
        const holders: ItemHolder[] = [];
        if (scene.leaderEntry && scene.playerAdapter) {
            holders.push({ rosterId: scene.leaderEntry.id, heldItem: scene.playerAdapter.heldItem ?? null });
        }
        for (const ally of scene.entityGrid?.getAllAllies() ?? []) {
            if (scene.allyRoster.has(ally.id)) holders.push({ rosterId: memberIdOf(scene.allyRoster, ally.id), heldItem: ally.heldItem ?? null });
        }
        return holders;
    }

    /**
     * A wild shiny was knocked out (owner 2026-12-19, epic #85). A resume
     * keeps the floor's coats (`floor-contents.ts`), so without this a shiny
     * recruited, Rested and resumed, or recruited before a reload, would
     * stand up again for a second recruit. Its coat draw is spent on the
     * run (`noteCoatTaken`, which the next park records) and, at once, on
     * the parked row this floor's entry save wrote, which is what a reload
     * resumes from. A body with no draw (a boss, a plain wild, an authored
     * floor) records nothing.
     *
     * On a party floor every member records it, whoever landed the kill
     * (owner 2026-12-23): our own through `ENTITY_DEFEATED`, any other
     * through the ordered kill (`takeTeammateKill`) or the snapshot that
     * stood in for it (`adoptSharedFloor`).
     *
     * `ours`: our leader's own kill, so this shiny is about to ask to join.
     * Its question is written with the mark, in one write, and stays until
     * it is answered (`offerWildRecruit`): a reload before that asks again
     * instead of losing both.
     *
     * `caughtUp`: the kill is read off the party's floor, not heard of as it
     * happened, so no faint raises the question (`askCaughtUpRecruits`). A
     * shiny this run already has down as knocked out was asked about then,
     * and a floor taken twice lists it twice: it opens nothing. `foe` stands
     * in for a body that never stood here.
     */
    private noteShinyKnockedOut(
        entityId: string,
        ours = false,
        { caughtUp = false, foe }: { caughtUp?: boolean; foe?: BeatenFoe } = {},
    ): void {
        const draw = this.shinyCoatDraw(entityId);
        if (draw === undefined) return;
        const floor = this.dungeonTurnStore.floorNumber();
        const heardOf = caughtUp && this.run.coatsTakenOn(floor).includes(draw);
        this.run.noteCoatTaken(floor, draw);
        const ask = ours && !heardOf ? this.recruitAskOf(foe ?? this.beatenFoe(entityId), { floor, draw }) : null;
        if (ask) this.run.openRecruitAsk(ask, caughtUp);
        const id = this.parkedRowId();
        if (id === null) return;
        this.db
            .noteRunCoatTaken(id, this.run.runSeed(), floor, draw, ...(ask ? [ask] : []))
            .catch(this.crashReports.reportRejection('dungeon/coat-taken'));
    }

    /** A body we beat, as its question names it, or null for one that never joins (a boss, a decoy). */
    private beatenFoe(entityId: string): BeatenFoe | null {
        const foe = this.turnEngine?.findEnemyBody(entityId);
        if (!foe || foe.isBoss || foe.isDecoy) return null;
        const { speciesName: species, stats, moves, position, spotSeed } = foe;
        return { species, level: stats.level, moves, position, ...(spotSeed !== undefined ? { spotSeed } : {}) };
    }

    /** The question a shiny our leader just beat is about to ask, or null where nobody recruits. */
    private recruitAskOf(foe: BeatenFoe | null, coat: ShinyCoat): PmdRecruitAsk | null {
        if (!foe || !this.turnEngine?.onWildRecruit) return null;
        const { species, level, moves, position: { x, y }, spotSeed } = foe;
        return {
            ...coat,
            species,
            level: Math.min(MAX_LEVEL, level),
            moves: moves.slice(0, RECRUIT_ASK_MOVES_MAX),
            x,
            y,
            ...(spotSeed !== undefined ? { spotSeed } : {}),
        };
    }

    /** That shiny's question is settled: off the run, and off the row a reload resumes from. */
    private closeRecruitAsk({ floor, draw }: ShinyCoat): void {
        this.run.closeRecruitAsk({ floor, draw });
        const id = this.parkedRowId();
        if (id === null) return;
        this.db
            .closeRunRecruitAsk(id, this.run.runSeed(), { floor, draw })
            .catch(this.crashReports.reportRejection('dungeon/recruit-answered'));
    }

    /** This run as the save names it, or null on one that never parks. */
    private runMet(): RunMet | null {
        const dungeonId = this.parkedRowId();
        return dungeonId === null ? null : { dungeonId, runSeed: this.run.runSeed(), coatSalt: this.run.coatSalt?.() ?? 0 };
    }

    /**
     * What an earlier page left of the team's recruits, settled before the
     * team walks in: one that was taking its granted identity as the page
     * closed is one Pokémon again, and the run's shinies that already joined
     * this save come back plain, also when no parked row of ours says so any
     * more. A read that fails is reported and never keeps the floor from
     * building.
     */
    private async settleEntryRecruits(): Promise<void> {
        try {
            await this.guildRegistry.settleReplacedRecruits();
            const run = this.runMet();
            if (run) this.run.setShiniesJoined(await this.saveService.shiniesTaken(run));
        } catch (error) {
            this.crashReports.reportRejection('dungeon/recruit-settle')(error);
        }
    }

    /** One shiny of this run as the save names it. */
    private shinyMet(coat: ShinyCoat | undefined): ShinyMet | null {
        const run = coat && this.runMet();
        return run ? { ...run, floor: coat.floor, draw: coat.draw } : null;
    }

    /**
     * The coat draw of a shiny on this floor, or undefined. Read off the
     * body at ANY HP (`findEnemyBody`): a knockout is reported once its HP is
     * zero, and `getAllEnemies` lists only the living. One the host announced
     * and this screen never placed (killed while its sprite loaded, or before
     * we joined) is read off that announcement.
     */
    private shinyCoatDraw(enemyId: string): number | undefined {
        const foe = this.turnEngine?.findEnemyBody(enemyId) as EnemyEntity | undefined;
        if (foe) return foe.isShiny ? foe.coatDraw : undefined;
        if (!this.session.isActive()) return undefined;
        const announced = this.floorSync.announcedReinforcement(enemyId);
        return announced?.shiny ? announced.coatDraw : undefined;
    }

    /**
     * The rebuilt floor rolled its items from the seed again, and laid every
     * trap with all its uses. Take off it what the run already looted, so
     * nothing respawns; a Summon Trap already spent stays spent, and one
     * sprung once comes back seen, with one use left.
     */
    private markFloorTaken(taken: Partial<FloorTaken>): void {
        if (taken.lootedTiles?.length) {
            this.dungeonState.markLooted(taken.lootedTiles);
            this.redrawFloorItems();
        }
        if (taken.trapUses) {
            this.dungeonState.restoreTrapUses(taken.trapUses);
            this.drawVisibleTraps();
        }
    }

    /**
     * We join a party in the boss arena, so the floor a park comes back on is
     * one this client did not stand on: what was taken there, as our own row
     * or the party told it, for the park to keep (`floorBehind`). The Pit
     * parks on the arena's own number and has no floor behind.
     */
    private standBeyond(taken: Partial<FloorTaken>): void {
        if (this.run.isPit()) return;
        DungeonScene.floorBehind.set(this, {
            floorNumber: this.run.floorBehindArena(this.dungeonTurnStore.floorNumber()),
            lootedTiles: taken.lootedTiles ?? [],
            trapUses: taken.trapUses ?? {},
        });
    }

    /** The id this run is parked under, or null for a run that never parks (`quicksaveRun`). */
    private parkedRowId(): string | null {
        const def = this.run.dungeon();
        if (!def || this.run.isTutorial?.() || this.run.isSeeded?.()) return null;
        return savedRunIdFor(this.run, def);
    }

    /**
     * This floor's boss is joining this save, or its Pit trial is paying it
     * (`BossFloor.payBossOnce`): on the run, for the next park, and on the
     * parked row, which a reload resumes from, and on the save, which
     * outlives the row (`boss-taken.ts`). Rejects when either could not be
     * written, so nothing is handed over unrecorded.
     *
     * `member` is one shiny of a group boss. The run and its row hold one
     * mark a floor, so they take it only with the last of the group's
     * shinies; the save's mark names each.
     */
    private async noteBossTaken(taken: boolean, member?: BossGroupMember): Promise<void> {
        const floor = this.dungeonTurnStore.floorNumber();
        const wholeFloor = member === undefined || member.last;
        if (wholeFloor) this.run.noteBossTaken(floor, taken);
        const id = this.parkedRowId();
        if (id === null) return;
        if (wholeFloor) await this.db.noteRunBossTaken(id, this.run.runSeed(), floor, taken);
        const boss = this.bossMet(member?.slot);
        if (boss) await this.saveService.noteBossTaken(boss, taken);
    }

    /**
     * With receipts on: this floor's boss or trial prize, kept whole in the
     * write that marks it on the save, then written, then marked on the run
     * and its parked row as `noteBossTaken` does. False where the switch is
     * off, or the save has no name for this boss.
     */
    private async joinBossOnce(recruit: RecruitJoin, member?: BossGroupMember): Promise<boolean> {
        const boss = BALANCE.recruitReceipts ? this.bossMet(member?.slot) : null;
        if (!boss) return false;
        await this.recruitReceipts.join({ id: newRecruitId(recruit.species), join: recruit, boss }, this.bossReceiptWanted(recruit, member));
        // The save's mark already says it: a row that cannot is only behind.
        await this.noteBossTaken(true, member).catch(this.crashReports.reportRejection('dungeon/boss-taken'));
        return true;
    }

    /**
     * Did this floor's boss already join this save on this run, or its Pit
     * trial already pay it? The run's own word covers a resume; the save's
     * covers a guest who gave its parked run up and follows the host back in.
     * `slot` asks about one member of a group boss.
     */
    private async bossTaken(slot?: number): Promise<boolean> {
        if (this.run.bossTakenOn(this.dungeonTurnStore.floorNumber())) return true;
        const boss = this.bossMet(slot);
        return boss !== null && await this.saveService.wasBossTaken(boss);
    }

    /** This floor's boss as the save names it. Null on a run that never parks, or that no salt tells from another of its seed. */
    private bossMet(slot?: number): BossMet | null {
        const dungeonId = this.parkedRowId();
        const coatSalt = dungeonId === null ? null : this.run.coatSalt();
        if (dungeonId === null || coatSalt === null) return null;
        return { dungeonId, runSeed: this.run.runSeed(), coatSalt, floor: this.dungeonTurnStore.floorNumber(), ...(slot === undefined ? {} : { slot }) };
    }

    /**
     * What was taken on the floor a run parked here comes back on: this
     * floor, or the one behind a detour or the boss arena (`floorBehind`).
     * In a detour room it also names what was taken in there: the floor's
     * stairs lead back to it (`floor-taken.ts`).
     */
    private static floorLedger(scene: DungeonScene): FloorLedger {
        const behind = DungeonScene.floorBehind.get(scene);
        if (!behind) {
            return {
                floorNumber: scene.dungeonTurnStore.floorNumber(),
                lootedTiles: scene.dungeonState.getLootedTiles(),
                trapUses: scene.dungeonState.getTrapUses(),
            };
        }
        const room = scene.secretRoom ? detourFromWireCode(scene.exitPlace) : undefined;
        if (!room) return behind;
        const taken = withTakenInRoom(behind.lootedTiles ?? [], room, scene.dungeonState.getLootedTiles());
        if (room !== 'bazaar') return { ...behind, lootedTiles: taken };
        // The counter may not have been opened on this visit yet
        const sold = Math.max(bazaarRowsSold(taken), scene.dungeonTurnStore.bazaarWaresSold().length);
        return { ...behind, lootedTiles: withBazaarRowsSold(taken, sold) };
    }

    /**
     * What every park of a run saves alike: a Rest, the entry save, and both
     * SOS freezes. One builder, because a park replaces the whole row: a
     * field one of them left out was gone for that run. An SOS wrote no
     * looted tiles, trap uses or money until 2026-12-23, so a rescued team
     * found the items it had taken laid out again and its Poké gone. What
     * differs stays with the caller: the bag, the status and the rescue's own
     * fields.
     *
     * `entry`: the entry save (`carryBagIn`) runs before the floor's leader
     * and engine exist, so it brings the resume's own values. Static, and off
     * the instance: the scene specs park runs on stand-ins.
     */
    private static parkedRow(
        scene: DungeonScene,
        def: DungeonDef,
        entry?: { party: PmdRunPartyMember[]; turnsOnFloor: number; storyGuest: PmdRunStoryGuest | null },
    ) {
        const { run, dungeonTurnStore: store } = scene;
        const { floorNumber: resumesOn, ...taken } = DungeonScene.floorLedger(scene);
        const floorNumber = store.floorNumber();
        return {
            dungeonId: def.id,
            runSeed: run.runSeed(),
            // Its public seed and how the layout seed came from it (doc 87
            // §9.2.3), so a resume never asks the server again.
            ...run.seedRecord?.(),
            floorNumber,
            belly: store.belly(),
            party: entry ? entry.party : scene.snapshotPartyVitals(),
            turnCount: store.turnNumber(),
            // The floor's own clock (doc 30 §1.3) — Rest parks mid-floor, so
            // without this the wind would be resettable from the hub
            turnsOnFloor: entry ? entry.turnsOnFloor : (scene.turnEngine?.getTurnsOnFloor() ?? 0),
            shopHostile: store.shopHostile(),
            shopTheftValue: store.shopTheftValue(),
            restedBellyBonus: run.restedBellyBonus(),
            maxBellyRaise: store.maxBellyRaise(),
            // The café meal a parked run keeps (doc 75 §4.3): its buff's floors left here
            ...parkedCafeMeal(run.cafeMealOn(floorNumber)),
            // The descent this run is (doc 68 §3.9), so a resume replays it
            // rather than asking the director again (`parkedDescentBeat`).
            storyDescentBeat: run.descent?.()?.beat ?? null,
            // The story guest standing with the team (bug #7010): a resume
            // spawns it again from this. The entry save's is the resume's.
            storyGuest: entry ? entry.storyGuest : DungeonScene.storyGuestAtPark(scene, def.id),
            // The floors' shiny coats and the ones knocked out here (owner
            // 2026-12-19), so the resume stands the same shinies up.
            ...run.coatRecord?.(resumesOn),
            // The floors its shortcuts skipped (doc 105 §8), so a resume goes on counting them
            ...run.shortcutRecord?.(),
            // Resume rebuilds this floor from the seed: without the looted
            // ledger every park and resume respawned the items already taken,
            // and without the trap uses a spent Summon Trap was armed again.
            ...taken,
            // Mid-run money stays run-locked while parked (no bank runs)
            money: store.runMoney(),
        };
    }

    /**
     * Snapshot the run at a floor boundary (doc 05 §4 quicksave).
     *
     * A story run parks too (R73), under its own id (`def.id`, never a
     * registry dungeon's), so a reload comes back to the SAME run: the
     * square offers it first on the expedition board and resumes it through
     * `launchStoryRun`. Nothing else attaches to it: a story run carries no
     * mission, posts no SOS (`endRun`'s defeat) and records no clear.
     *
     * `leaving`: the player chose Save & leave, so the wallet stays with the
     * run (`saveLeftRun`). Every other save leaves the wallet alone.
     */
    private async quicksaveRun(entry?: {
        party: PmdRunPartyMember[];
        turnsOnFloor: number;
        storyGuest: PmdRunStoryGuest | null;
    }, leaving = false): Promise<boolean> {
        // A seeded run parks nothing (doc 87 §4.1): its def is a borrowed
        // segment skin, so a row saved under it would sit on that dungeon's
        // own parked run.
        if (this.run.isTutorial?.() || this.run.isSeeded?.()) return false;
        const def = this.run.dungeon();
        if (!def) return false;
        const isPit = this.run.isPit();
        const raidWeek = this.run.raidWeekKey();
        const row: Omit<PmdRunState, 'id' | 'updatedAt'> = {
            ...DungeonScene.parkedRow(this, def, entry),
            // What the team holds goes with this bag (`parked-hands.ts`); the Pit says it on its copies
            ...(isPit ? {} : { party: entry ? vitalsWithoutHands(entry.party) : DungeonScene.handsToSave(this) }),
            dungeonId: savedRunIdFor(this.run, def),
            // Without this floor's gains (`floor-gains.ts`): a reload resumes
            // the floor rerolled, just as a Save & leave does, so a save
            // written mid-floor (a move learned, a TM) must not park them
            // either. The live bag keeps them until the stairs.
            // …nor a client's box, which the resumed floor lays out again
            inventory: DungeonScene.keptBag(this).map(i => ({ itemKey: i.itemKey, count: i.count, sticky: i.sticky === true })),
            // Rank points earned since the last bank (doc 87 §5), so a reload
            // loses none. An SOS freeze carries none: the run's end banked them.
            ...parkedMoveRankPoints(DungeonScene.moveRankLedger(this)),
            status: 'active',
            rescueJobId: null,
            ...(isPit
                ? { mode: 'pit' as const, pitOrder: pitOrderToPark(this.run.pitOrder?.() ?? {}), ...this.pitPartyToSave(entry !== undefined) }
                : {}),
            // Stamped so a resume can tell a stale raid from a live one — the
            // schedule rotates weekly and the parked boss may no longer exist.
            ...(raidWeek ? { raidWeekKey: raidWeek } : {}),
        };
        await (leaving ? DungeonScene.saveLeftRun(this, row) : this.db.saveRunState(row));
        if (DungeonScene.treasures(this).carrying) await DungeonScene.treasures(this).parked();
        // A saved run holds the bag now, the carried rows included
        this.carriedBagCustody?.release();
        return true;
    }

    /**
     * Save & leave's own save (owner 2026-12-27): the whole wallet stays with
     * the run, as with an SOS (`save/sos-wallet.ts`). What an earlier step
     * left halfway is finished first, so this leave gets receipts of its own.
     * A wallet that could not follow is moved by the hub's next look at the
     * run, so a failure there is reported and never undoes the save. Static,
     * as `parkedRow` is.
     */
    private static async saveLeftRun(scene: DungeonScene, row: Omit<PmdRunState, 'id' | 'updatedAt'>): Promise<void> {
        const account = scene.auth.accountVersion;
        const hold = () => scene.saveService.holdSosWallets(() => scene.auth.accountVersion === account)
            .catch(scene.crashReports.reportRejection('dungeon/left-wallet'));
        await hold();
        await scene.db.saveRunState(row, true);
        await hold();
    }

    /**
     * The backstop before a fresh entry's first save (`entryOverParked`,
     * Discord report 2026-12-09). A build that reaches the entry save with
     * no resume armed while a row is saved under the run's id would write
     * this run's bag over that row's, and the row's whole bag with it. The
     * gate resumes a run parked in the dungeon it opens, and a party follow
     * asks first, so nothing here should ever act; it is the one place every
     * way in passes, so it holds the rule for a way in that slips.
     *
     * - The same run (same seed): its resume is armed again from the row, so
     *   it comes back as saved. A party follower's floor is the party's, not
     *   the row's, so a follower takes the next branch instead.
     * - Another run, or a follower's own: its bag goes to the home bag
     *   (overspill to storage), its Poké to the wallet, and the row is
     *   cleared, in that order. The carry that follows brings that bag into
     *   this run. Returns what to say in the log; null when nothing came back.
     * - `'refused'`: the save changed hands while the same run's wallet was
     *   handed back. The run is not armed and must not be entered; null would
     *   start it afresh, and its entry save would write over the row.
     *
     * A run armed to be resumed gets the wallet it holds back here, unless the
     * square already did it: every kind comes through this door, the Pit, the
     * raid and a story run too.
     *
     * A run that was already played out, with its bag still on the way home
     * when the page closed, is finished first (`finishBagReturns`). One armed
     * to be resumed is over, so it is `'refused'`, and so is any entry while
     * that bag cannot be brought home: the entry save would write over it.
     *
     * Any other read or write that fails is reported and leaves the row as it was.
     */
    private async guardSavedRun(): Promise<{ count: number } | 'refused' | null> {
        if (!this.run.isActive() || this.run.isDojo() || this.run.isTutorial?.() || this.run.isSeeded?.()) return null;
        const def = this.run.dungeon();
        if (!def) return null;
        const id = savedRunIdFor(this.run, def);
        try {
            if (await this.saveService.finishBagReturns(id) && this.run.hasResume()) return 'refused';
        } catch (error) {
            this.crashReports.reportRejection('dungeon/finish-bag-return')(error);
            return 'refused';
        }
        try {
            const saved = await this.db.getRunState(id);
            if (!saved) return null;
            if (this.run.hasResume()) return (await this.walletHandedBack(saved)) ? null : 'refused';
            const decision = entryOverParked(saved, this.run.runSeed());
            if (decision === 'none') return null;
            if (decision === 'adopt' && !this.run.isFollowingParty()) {
                // A way back in like the board's, so the wallet it holds
                // comes out the same way (`save/sos-wallet.ts`).
                if (!(await this.walletHandedBack(saved))) return 'refused';
                this.run.resumeSaved(saved);
                return null;
            }
            const { items } = await returnParkedGoods(saved, {
                returnParkedItems: parked => this.saveService.returnParkedItems(parked, 'bag'),
                creditParkedRunMoney: parked => this.saveService.creditParkedRunMoney(parked),
                clearRunState: dungeonId => this.db.clearRunState(dungeonId),
            });
            return items > 0 ? { count: items } : null;
        } catch (error) {
            this.crashReports.reportRejection('dungeon/saved-run-guard')(error);
            return null;
        }
    }

    /** The wallet a saved run holds is the player's again (`SosWalletReturnService`). False: the run must not be entered. */
    private async walletHandedBack(saved: PmdRunState): Promise<boolean> {
        if (!saved.walletAtCollapse) return true;
        return this.sosWallet.handBack(saved).catch((error: unknown) => {
            this.crashReports.reportRejection('dungeon/wallet-back')(error);
            return false;
        });
    }

    /**
     * Which of this save's runs on its seed this is, before the run can owe
     * anything (`run-loot-round.ts`): what it owes at the end is then never
     * taken for an earlier run's. Before the entry save, whose row says when a
     * resumed run was last saved. A read or write that fails is reported, and
     * the run is taken for its seed's first.
     */
    private async settleLootRound(resumed: boolean): Promise<void> {
        this.runLootRound = 1;
        const def = this.run.dungeon();
        if (!def || !this.run.isActive() || this.run.isTutorial?.()) return;
        const activityId = savedRunIdFor(this.run, def);
        try {
            const savedAt = resumed ? ((await this.db.getRunState(activityId))?.updatedAt ?? '') : null;
            this.runLootRound = await this.saveService.runLootRound({ activityId, runSeed: this.run.runSeed(), savedAt });
        } catch (error) {
            this.crashReports.reportRejection('dungeon/loot-round')(error);
        }
    }

    /**
     * The run's first floor carries the home bag in, and the run (the Pit
     * too) is saved straight after, the save awaited, before any other
     * await of the build (#6007: `CarriedBag`). A failed save sends the
     * carry home and the run goes on without it.
     */
    private async carryBagIn(): Promise<CarryOutcome> {
        return this.carriedBag.carryIn(
            this.saveService,
            this.dungeonTurnStore,
            carryCustodyFor(this.run, this.runResumed),
            () => this.quicksaveRun(entrySaveVitals(this.pendingVitalsRestore, this.turnsOnFloorCarry)),
        );
    }

    /** An ordinary run's vitals for a save of it in play, each with what the member holds. Static, as `teamItemHolders` is. */
    private static handsToSave(scene: DungeonScene): PmdRunPartyMember[] {
        const waiting = [...(scene.heldBack?.values() ?? [])].flatMap(({ entry, carry }) =>
            (entry && carry ? [{ rosterId: entry.id, heldItem: carry.held ? carry.held.item : entry.heldItem }] : []));
        return vitalsWithHands(scene.snapshotPartyVitals(), [...DungeonScene.teamItemHolders(scene), ...waiting]);
    }

    /**
     * What a team member holds changed: its roster slot says so at once. A
     * Pit copy whose member left the roster has no slot, and one of that id
     * that came back since is another's hand: the copy keeps its own word.
     */
    private saveHeldSlot(rosterId: string, heldItem: string | null): void {
        if (this.pitResumeParty && hasOwnHand(this.pitResumeParty, rosterId)) {
            this.pitResumeParty = withOwnHand(this.pitResumeParty, rosterId, heldItem);
            return;
        }
        void this.saveService.updateRosterEntry(rosterId, { heldItem, heldItemSticky: false });
    }

    /**
     * The Pit copies a quicksave writes. The entry save (`carryBagIn`) runs
     * before this floor's leader and allies are built, when the only copies
     * there are the resume's: it writes those back as they came, and on a
     * run's first floor none, so every member comes back as a fresh copy.
     * A snapshot of no bodies there would have saved an empty party, and the
     * next resume would have rebuilt everyone at level 5 again.
     *
     * The leader's row names the order the run's dungeons come in too (doc 106
     * §5.3), for a game that does not read the parked row's own
     * (`PmdRunState.pitOrder`), which the entry save has from the start.
     */
    private pitPartyToSave(entrySave: boolean): { pitParty?: PmdPitPartyMember[] } {
        const order = this.run.pitOrder?.() ?? {};
        if (!entrySave) {
            const pitParty = this.snapshotPitParty();
            // What the run has bought of the relearner, on the leader's row
            const tutorMoves = this.run.tutorMovesBought?.() ?? 0;
            if (pitParty[0] && tutorMoves > 0) pitParty[0].tutorMoves = tutorMoves;
            // …and its last refill from storage, beside the bag it went into
            const restockFloor = this.run.restockedFloor?.() ?? 0;
            if (pitParty[0] && restockFloor > 0) pitParty[0].restockFloor = restockFloor;
            return { pitParty: withPitOrder(withLiveHands(withOwnHands(pitParty, this.pitResumeParty)), order) };
        }
        return this.pitResumeParty ? { pitParty: withPitOrder(this.pitResumeParty, order) } : {};
    }

    /**
     * The pit party's full in-run identity (levels/moves/xp of the level-5
     * COPIES) — a pit resume rebuilds the copies from this, never from the
     * real roster.
     */
    private snapshotPitParty(): PmdPitPartyMember[] {
        const members: PmdPitPartyMember[] = [];
        if (this.leaderEntry && this.playerAdapter) {
            members.push({
                rosterId: this.leaderEntry.id,
                species: this.leaderEntry.species,
                dexNo: this.leaderEntry.dexNo,
                level: this.playerAdapter.stats.level,
                xp: this.playerAdapter.stats.xp ?? 0,
                moves: [...this.playerAdapter.moves],
                // The copy's own links, made in this run: a resume chains
                // them again, and the roster's stay out of it (run-copy.ts)
                ...(this.turnEngine ? { moveLinks: this.turnEngine.getMoveLinks() } : {}),
                heldItem: this.playerAdapter.heldItem ?? null,
            });
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            const entry = this.allyRoster.get(ally.id);
            if (!entry) continue;
            members.push({
                rosterId: entry.id,
                species: entry.species,
                dexNo: entry.dexNo,
                level: ally.stats.level,
                xp: ally.stats.xp ?? 0,
                moves: [...ally.moves],
                // A partner's copy keeps the links made on it this run too
                ...(this.turnEngine ? { moveLinks: this.turnEngine.getMoveLinks(ally.id) } : {}),
                heldItem: ally.heldItem ?? null,
            });
        }
        for (const held of this.heldBack?.values() ?? []) {
            const copy = heldBackCopy(held);
            if (copy) members.push(copy);
        }
        return members;
    }

    /**
     * Collapse choice (doc 05 §4): an SOS instead of eating the penalty.
     * Returns true when the run froze awaiting rescue.
     *
     * Two ways out, and the offer is made either way (doc 16 tier 3). Signed
     * in, the SOS goes to the BOARD and any player can claim it. Signed out
     * — or online and the post failed — it goes out as a shareable CODE the
     * player reads to a friend, who regenerates the identical dungeon from
     * the identical seed. The code path is why this no longer refuses a
     * signed-out player outright: an account is a way to be rescued, not the
     * only one.
     *
     * A board post hands out the code TOO (#5694 item 5), so the player can
     * give it to a friend directly rather than wait for a stranger. Whichever
     * answers first wins: a friend's all-clear takes the board job down
     * before the run thaws (`RescueCodeService.redeemAokCode`).
     */
    private async maybePostRescue(def: DungeonDef): Promise<boolean> {
        const online = this.auth.isSignedIn();
        const floor = this.dungeonTurnStore.floorNumber();
        const say = (key: string, params?: Record<string, string>) => String(this.trans.instant(key, params));
        const where = { floor: String(floor), dungeon: dungeonName(this.nameText, def) };
        // Everything the freeze takes and an Abandon loses: the wallet and
        // what the run found. With none, or a wallet that cannot be read,
        // the prompt names no amount.
        const wallet = await this.saveService.getProfile().then(profile => profile.money, () => null);
        const poke = wallet === null ? 0 : wallet + this.dungeonTurnStore.runMoney();
        const held = { ...where, money: String(poke) };
        // Signed in, the board prompt also asks who may answer (Friends
        // only, #5810). Signed out, the body says why the SOS will be a code
        // and not a board post, at the one moment it matters (owner
        // 2026-12-02); a code has no board to narrow, so no Friends only.
        const sos = online
            ? await askBoardSos(this.dialogService, {
                  body: poke > 0 ? say('story.rescue.sos.body-board-held', held) : say('story.rescue.sos.body-board', where),
              })
            : (await this.dialogService.confirm({
                  title: say('story.rescue.sos.title'),
                  body: poke > 0 ? say('story.rescue.sos.body-guest-held', held) : say('story.rescue.sos.body-guest', where),
                  confirmLabel: say('story.rescue.sos.code'),
                  cancelLabel: say('story.rescue.sos.abandon'),
              }))
              ? { friendsOnly: false }
              : null;
        if (!sos) return false;

        // The thank-you offer (owner 2026-12-02): board SOSes only, since a
        // code has no server to carry an item to a rescuer. Nothing moves
        // until the board has taken the post.
        const offer = online ? await this.pickRescueOffer() : null;
        const posted = online
            ? await this.rescue.post({
                  dungeonId: def.id,
                  dungeonIndex: def.index,
                  // The floor the team fell on; the service holds it to what the board takes
                  floor,
                  seed: String(this.run.runSeed() >>> 0),
                  teamName: (await this.saveService.getProfile()).teamName,
                  leaderSpecies: this.leaderEntry?.species ?? 'Unknown',
                  ...(offer ? { rewardItemId: offer.itemId } : {}),
                  ...(sos.friendsOnly ? { friendsOnly: true } : {}),
              })
            : null;
        if (posted?.kind !== 'posted') {
            // A 409 `rescue-post-limit` is the board saying no, not the board
            // being down, so the code dialog says which (`postLimit`).
            return this.freezeWithRescueCode(def, floor, online, posted?.kind === 'post-limit');
        }
        const job = posted.job;
        // The same code a board-free SOS gets. Null for a dungeon a code
        // cannot name, and then the board post stands on its own.
        const code = this.rescueCodes.sosCodeFor(
            { dungeonId: def.id, floorNumber: floor, runSeed: this.run.runSeed(), ...this.run.seedRecord?.() },
            this.leaderEntry?.species,
        );

        const inventory = this.dungeonTurnStore.inventory()
            .map(i => ({ itemKey: i.itemKey, count: i.count }));
        // A bag offer is set aside IN the freeze: the copy leaves the bag and
        // becomes the escrow in the one write. A storage offer crosses two
        // documents, so the escrow service moves it after (with receipts).
        const fromBag = offer?.from === 'bag' ? takeOneFromBag(inventory, offer.itemId) : null;

        // Freeze the run: loot intact, no penalty, continue offered on rescue
        await this.freezeForRescue({
            ...DungeonScene.parkedRow(this, def),
            inventory: fromBag ?? inventory,
            status: 'awaiting-rescue',
            rescueJobId: job.id,
            rescueRewardItem: fromBag && offer ? offer.itemId : null,
            rescueCode: code,
        });
        if (offer && !fromBag) {
            const account = this.auth.accountVersion;
            const frozen = await this.db.getRunState(def.id);
            const escrowed = frozen
                ? await this.rescueOffers.setOffer(frozen, offer, () => this.auth.accountVersion === account)
                : 'no-sos';
            if (escrowed !== 'offered') this.dungeonTurnStore.addMessage('dungeon.log.rescue.offer-failed');
        }
        if (offer) {
            this.dungeonTurnStore.addMessage('dungeon.log.rescue.offered', { item: getItemDef(offer.itemId)?.name ?? offer.itemId });
        }
        if (code) await this.showRescueCode(code, 'story.rescue.code.board-posted');
        return true;
    }

    /**
     * Park the run awaiting rescue, and the whole wallet with it (owner
     * 2026-12-23, `save/sos-wallet.ts`). The row is the SOS: a wallet that
     * could not follow is moved by the hub's next look at the run, so a
     * failure there is reported and never undoes the freeze.
     */
    private async freezeForRescue(row: Omit<PmdRunState, 'id' | 'updatedAt'>): Promise<void> {
        await this.db.saveRunState(row);
        const account = this.auth.accountVersion;
        await this.saveService.holdSosWallets(() => this.auth.accountVersion === account)
            .catch(this.crashReports.reportRejection('dungeon/sos-wallet'));
    }

    /**
     * "Offer a thank-you?" before a board SOS goes up: one item from the
     * carried bag or from storage, or none. Skipped when there is nothing a
     * rescue can carry.
     */
    private async pickRescueOffer(): Promise<RescueOfferResult> {
        // A client's box is not the player's to give away.
        const inventory = DungeonScene.treasures(this).bagWithout(this.dungeonTurnStore.inventory())
            .map(i => ({ itemKey: i.itemKey, count: i.count, ...(i.sticky ? { sticky: true } : {}) }));
        const options = await this.rescueOffers.options(inventory);
        if (options.length === 0) return null;
        const ref = this.dialogService.open<RescueOfferDialogComponent, RescueOfferData, RescueOfferResult>(
            RescueOfferDialogComponent,
            { data: { options }, disableClose: true },
        );
        return (await firstValueFrom(ref.closed)) ?? null;
    }

    /**
     * A code rescue reached its marker: there is no server to tell, so the
     * rescuer is handed an ALL-CLEAR code to send back (doc 16 tier 3).
     *
     * It goes to the outbox rather than into a dialog here — this fires
     * mid-floor, which is the worst moment to ask anyone to copy twenty
     * letters, and the run still has to be walked out of. The log line says
     * where to find it.
     */
    private mintAokCode(sosCode: string): void {
        const reading = this.rescueCodes.read(sosCode);
        if (!reading.ok) return;
        const aok = this.rescueCodes.aokCodeFor(reading.code, this.leaderEntry?.species);
        if (!aok) return;
        this.rescueCodes.rememberAok({
            code: aok,
            dungeonId: reading.dungeon.id,
            floor: reading.code.floor,
            rescued: reading.speciesName,
        });
        this.dungeonTurnStore.addMessage('dungeon.log.rescue.aok-minted');
    }

    /**
     * The board-free SOS (doc 16 tier 3): freeze the run and hand the player
     * a code instead of a job row.
     *
     * The code says everything a rescuer needs — dungeon, floor, seed, who
     * fell — so nothing about this run has to exist on a server for someone
     * else to walk the identical floors. `rescueJobId` stays null and
     * `rescueCode` holds the code, which is how the hub tells "waiting on a
     * friend" from "the board lost my job" when it next looks (see
     * `resolveRescueStatus`).
     */
    private async freezeWithRescueCode(
        def: DungeonDef,
        floor: number,
        triedBoard: boolean,
        postLimit = false,
    ): Promise<boolean> {
        const code = this.rescueCodes.sosCodeFor(
            { dungeonId: def.id, floorNumber: floor, runSeed: this.run.runSeed(), ...this.run.seedRecord?.() },
            this.leaderEntry?.species,
        );
        if (!code) {
            // Not a dungeon a code can name (a bout, a borrowed skin) — the
            // collapse stands, exactly as it did before codes existed.
            this.dungeonTurnStore.addMessage('dungeon.log.rescue.sos-failed');
            return false;
        }

        await this.freezeForRescue({
            ...DungeonScene.parkedRow(this, def),
            inventory: this.dungeonTurnStore
                .inventory()
                .map(i => ({ itemKey: i.itemKey, count: i.count })),
            status: 'awaiting-rescue',
            rescueJobId: null,
            rescueRewardItem: null,
            rescueCode: code,
        });

        // The Rescue Post's cap (api-time's 409 `rescue-post-limit`: 3 calls
        // open at once, 10 a day). The server does not tell a poster how
        // many they have left, so this is said when it refuses.
        await this.showRescueCode(
            code,
            postLimit ? 'story.rescue.post-limit' : triedBoard ? 'story.rescue.code.board-down' : 'story.rescue.code.body',
        );
        return true;
    }

    /** Hand the player their SOS code, with `bodyKey` saying why and what to do with it. */
    private async showRescueCode(code: string, bodyKey: string): Promise<void> {
        const ref = this.dialogService.open<RescueCodeDialogComponent, RescueCodeDialogData>(
            RescueCodeDialogComponent,
            {
                data: {
                    show: {
                        code,
                        title: String(this.trans.instant('story.rescue.code.title')),
                        body: String(this.trans.instant(bodyKey)),
                    },
                },
            },
        );
        await firstValueFrom(ref.closed);
    }

    /** Team collapse penalty (doc 03 §4): the money half. The item half is
     *  `applyCollapseItemLoss`, called right after this in `returnToHub`.
     *  Returns the money lost so the results dialog can credit it. */
    private async applyCollapsePenalty(): Promise<number> {
        // The balance the cut is computed from and the debit are one
        // mutation — the quicksave that runs alongside a collapse is the
        // interleaving that made pmdProfile conflict on CI.
        return this.saveService.mutateProfile(current => {
            const moneyLost = Math.floor(current.money * BALANCE.collapseMoneyLossPct);
            return moneyLost > 0
                ? { patch: { money: current.money - moneyLost }, result: moneyLost }
                : { patch: {}, result: 0 };
        });
    }

    /**
     * The leader's mega forme it is ELIGIBLE for (held stone, or Rayquaza
     * knowing Dragon Ascent). Eligibility ≠ active — the transform happens
     * in battle via the "Mega Evolve" action; once active this run,
     * `leaderMega` keeps it applied across floor rebuilds.
     */
    private leaderMegaEligibility(): MegaForme | undefined {
        const entry = this.leaderEntry;
        const live = this.playerAdapter;
        if (!entry || !live) return megaFormeFor(entry, 'evolved');
        // What the leader holds and knows NOW, which is what the ground
        // menu's row reads (`canMega`, off the store's snapshot of this
        // body). The roster entry can lag both: a carried board's held slot,
        // a move learned this run. Reading the entry here offered the row
        // and then spent the turn doing nothing (player report 2026-12-03).
        return megaFormeFor({ ...entry, heldItem: live.heldItem ?? null, moves: live.moves }, 'evolved');
    }

    /**
     * The forme to BUILD the leader with: the one it Mega Evolved into this
     * run (`leaderMega`), while that is still its own species' forme.
     * Stored, never re-derived from the roster entry, which can lag the
     * live body (a move learned this run): a re-derive could come back
     * empty on the next floor while the Mega sprite stayed drawn.
     */
    private resolveLeaderMega(): MegaForme | undefined {
        const mega = this.leaderMega;
        const entry = this.leaderEntry;
        if (!mega || !entry) return undefined;
        // Its own species' forme, matched the dex's loose way (a roster
        // spelling may differ in case or spacing).
        return megaFormeByName(entry.species, mega.forme)?.megaSpecies === mega.megaSpecies ? mega : undefined;
    }

    /**
     * The coat the leader's sprite is built in: the roster entry's shiny
     * (and arrival form), plus `resolveLeaderMega`'s forme, the same one
     * the body's stats, types and ability are built from, so the two
     * cannot disagree. A debug species swap (`pokemonId` no longer the
     * roster leader's) wears the base coat, or the one picked in the sprite
     * viewer for a Spinda (`devLeaderCoat`).
     */
    private leaderSpriteVariant(pokemonId = this.currentPokemonId): SpriteVariant {
        if (this.devLeaderCoat?.pokemonId === pokemonId) return this.devLeaderCoat.coat;
        const entry = this.leaderEntry;
        if (!entry || String(entry.dexNo).padStart(4, '0') !== pokemonId) return {};
        const mega = this.resolveLeaderMega();
        // A move's forme draws in that forme's art: Meloetta-Pirouette is
        // form 0001 (`speciesFormVariant`).
        const forme = this.resolveLeaderForme();
        const coat = spriteVariantFor(inBodyForme(entry, forme), 'never');
        return { ...coat, ...(mega ? { mega: mega.forme } : {}) };
    }

    /**
     * The forme a move switched the leader into this run (`leaderForme`),
     * while that is still one of its own species' formes (a debug species
     * swap or a switch to another member leaves it behind), else undefined:
     * the base forme.
     */
    private resolveLeaderForme(): string | undefined {
        const forme = this.leaderForme;
        const entry = this.leaderEntry;
        if (!forme || !entry) return undefined;
        return carriedForme(entry, { formeSpecies: forme });
    }

    /**
     * A move switched a party body's forme (`TurnEngine.onFormeChanged`,
     * Relic Song): the engine has re-formed its numbers; this redraws its
     * sprite in the forme's art and, for the leader, keeps the forme for
     * the rest of the run (`leaderForme`). An ally's rides in its carry
     * (`captureCarryOver`). A foe never gets here (the engine refuses one).
     * In a party the leader's change goes out as the `formeChange` cue, so
     * every teammate prints its line (`renderPeerCue`); the ghost's art and
     * the host's mirror follow presence `fm` and the next combat sheet. An
     * ability changes a forme the same way (#6486, part 18); a `quiet` one
     * (Hunger Switch's flip every turn) sends no cue, since it has no line.
     */
    private redrawBattleForme(body: DungeonEntity, quiet = false): void {
        const leader = this.playerAdapter;
        if (leader && body === leader) {
            this.leaderForme = leader.formeSpecies;
            this.redrawLeaderCoat(leader).catch(this.crashReports.reportRejection('dungeon/leader-forme'));
            if (this.session.isActive()) {
                if (!quiet) {
                    this.floorSync.submitIntent({
                        kind: 'peerCue',
                        cue: 'formeChange',
                        forme: leader.formeSpecies ?? leader.speciesName,
                    });
                }
                // Teammates redraw the ghost off presence: send it now.
                this.partyPresence.publishSoon();
            }
            return;
        }
        if (body instanceof EnemyEntity && body.isAlly) {
            this.redrawAllyForme(body).catch(this.crashReports.reportRejection('dungeon/ally-forme'));
        }
    }

    /**
     * Illusion (#6486, part 19): `body`'s guise is gone. A foe is redrawn as
     * itself (its own species, coat and forme). Our own team was never
     * drawn in a guise on our screen, so our leader only tells the party,
     * whose ghosts of it follow presence `il`. Another player's body is its
     * ghost, which its owner's presence redraws.
     */
    private redrawDroppedIllusion(body: DungeonEntity): void {
        if (body === this.playerAdapter) {
            if (this.session.isActive()) this.partyPresence.publishSoon();
            return;
        }
        if (!(body instanceof EnemyEntity) || body.isAlly) return;
        const enemy = body;
        this.pokemonLoader
            .loadPokemon(this, enemy.pokemonId, enemy.speciesName, {
                shiny: enemy.isShiny === true,
                // A Spinda the Hallucination omen disguised shows its own spots.
                spots: enemy.spotSeed,
                animations: animationsForMoves(enemy.moves),
            })
            .then(manager => {
                if (!manager || enemy.stats.illusion || enemy.stats.hp <= 0) return;
                if (this.entityGrid?.getById(enemy.id) !== enemy) return;
                enemy.swapVisual(new PMDAnimationDriver(this, manager, enemy.pokemonId));
                enemy.updateStatusIndicator(enemy.statuses ?? []);
            })
            .catch(this.crashReports.reportRejection('dungeon/illusion-drop'));
    }

    /**
     * An ally's sprite redrawn in the forme its body is in now. Its coat is
     * its roster entry's (shiny, arrival form) in that forme, plus its Mega
     * while it is one (`EnemyEntity.megaForme`: a Mega stays on its member
     * for the expedition, owner 2026-12-20); a recruit or escort with no
     * entry wears its own shiny flag. Also how a Mega ally whose stone came
     * off goes back to its base coat (`endMegaIfStoneGone`). Left alone when
     * the load fails, the body left the floor, or it changed forme or Mega
     * again meanwhile (the later redraw wins).
     */
    private async redrawAllyForme(ally: EnemyEntity): Promise<void> {
        const forme = ally.formeSpecies;
        const mega = ally.megaForme;
        const entry = this.allyRoster.get(ally.id);
        const source = entry ?? { species: ally.speciesName, shiny: ally.isShiny === true };
        let manager: PokemonSpriteManager | undefined;
        try {
            manager = await this.pokemonLoader.loadPokemon(this, drawnSpriteId(ally.pokemonId), ally.speciesName, {
                ...spriteVariantFor(inBodyForme(source, forme)),
                ...(mega ? { mega } : {}),
                animations: animationsForMoves(ally.moves),
            });
        } catch {
            return; // the old art stays drawn; the body is already in its forme
        }
        if (!manager || ally.formeSpecies !== forme || ally.megaForme !== mega || ally.stats.hp <= 0) return;
        if (this.entityGrid?.getById(ally.id) !== ally) return;
        ally.swapVisual(new PMDAnimationDriver(this, manager, ally.pokemonId));
        ally.updateStatusIndicator(ally.statuses ?? []);
    }

    /**
     * Give back the sheets of Pokémon this floor did not ask for: the last
     * floors' wild ones (`PokemonLoaderService.sweepStretch`). The leader's
     * caches and the cutscene stage hold theirs across floors, so those stay.
     */
    private freeLeftSprites(): void {
        this.pokemonLoader.sweepStretch(this, new Set([
            ...(this.leaderManager ? [this.leaderManager] : []),
            ...this.pokemonManagers.values(),
            ...(this.cutsceneStage?.heldManagers() ?? []),
        ]));
    }

    /** Hold `manager` as the leader's sprite, drawn in `coat`. */
    private holdLeaderSprite(manager: PokemonSpriteManager | undefined, coat: SpriteVariant): void {
        this.leaderManager = manager;
        this.leaderCoatKey = spriteVariantKey(coat);
    }

    /**
     * The sprite in hand against the body just built: when the coat the
     * body's forme wants is not the one the sprite was drawn in, redraw it.
     * A sprite nobody has drawn yet (no `leaderCoatKey`) is the build's
     * own to make.
     */
    private matchLeaderCoat(adapter: PlayerEntityAdapter): void {
        if (this.leaderCoatKey === undefined) return;
        if (spriteVariantKey(this.leaderSpriteVariant()) === this.leaderCoatKey) return;
        this.redrawLeaderCoat(adapter).catch(this.crashReports.reportRejection('dungeon/leader-coat'));
    }

    /**
     * A driver for the leader's sprite, in the coat `leaderManager` holds —
     * the ONE way the leader's `DungeonPlayer` gets its visual. The species
     * id rides along so a leader whose load came back empty still names
     * itself in the fallback's breadcrumb and base-coat retry.
     */
    private leaderDriver(): PMDAnimationDriver {
        return new PMDAnimationDriver(this, this.leaderManager, this.currentPokemonId);
    }

    /** Build the input-driven leader at a tile, drawn by `leaderDriver()`. */
    private spawnLeader(x: number, y: number): DungeonPlayer {
        this.player = new DungeonPlayer(
            this,
            x,
            y,
            this.dungeonRenderer.getDataManager(),
            this.logger,
            this.leaderDriver(),
            this.debugTools.canUseDevTools() ? this.debugTools : null,
        );
        return this.player;
    }

    /**
     * What the leader's sprite has to be able to play: the shared combatant
     * set plus whatever its own moves can name.
     *
     * The live adapter's moveset wins once the run is under way — a move
     * learned on floor 4 is in it and not in the roster entry the run
     * started from. Before the adapter exists the roster entry is all there
     * is, and a leader with no moveset at all falls back to the shared set,
     * which is the wide answer, not a narrow guess.
     */
    private leaderAnimations(): readonly string[] {
        // A pending carry is the most current moveset there is: a floor
        // rebuild — and a leader SWITCH, which repoints the carry at the
        // promoted member first — has already snapshotted whoever is about
        // to be drawn, while `playerAdapter` still describes the one being
        // replaced. Asking the adapter first loaded the OLD leader's
        // animation set for the new leader's sprite.
        return animationsForMoves(
            this.carryOver?.moves ?? this.playerAdapter?.moves ?? this.leaderEntry?.moves,
        );
    }

    /** The player's Sprint binding as the tutorial's wait tip names it (`TipSprintBinding`). */
    private sprintBindingForTip(): TipSprintBinding {
        const sprintKey = this.inputBindings.keysFor(INPUT_ACTIONS.SPRINT)[0];
        return {
            key: sprintKey ? keyName(sprintKey, (k, p) => String(this.trans.instant(k, p))) : undefined,
            button: this.inputBindings.buttonsFor(INPUT_ACTIONS.SPRINT)[0],
        };
    }

    /**
     * The bodies that wear a Mega with no sprite of its own this frame: the
     * leader, a party ally that is Mega (it Mega Evolved while it led), and
     * a teammate's ghost (its coat from presence `mega`). Each one's own
     * sprite says so (`megaWithoutArt`, off the sheet it was built from), so
     * a floor change, a leader switch, a ghost rebuilt on a reconnect or a
     * late join, and a Mega that ends all follow without a hook of their
     * own. Nothing at all while `BALANCE.megaLook.enabled` is off.
     */
    private syncMegaGlows(): void {
        if (!BALANCE.megaLook.enabled) return;
        const wanted: MegaGlowWant[] = [];
        const leader = this.player;
        if (leader?.sprite?.scene && this.playerAdapter?.megaForme && leader.driver?.megaWithoutArt?.()) {
            wanted.push({ key: 'leader', body: leader.sprite });
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            if (!(ally instanceof EnemyEntity) || !ally.megaWithoutArt()) continue;
            const body = ally.megaLookBody();
            if (body) wanted.push({ key: `ally:${ally.id}`, body });
        }
        if (this.session.isActive()) {
            for (const [peerId, ghost] of this.partyPresence.ghosts) {
                if (ghost.sprite.scene && ghost.driver.megaWithoutArt()) wanted.push({ key: `peer:${peerId}`, body: ghost.sprite });
            }
        }
        this.megaGlowsState ??= new MegaGlows(this, () => {
            const preset = this.graphicsSettings.preset();
            return preset === 'low' || preset === 'software';
        });
        this.megaGlowsState.sync(wanted, this.time.now, prefersReducedMotion());
    }

    /** The Mega Evolution burst on `target`'s body (`mega-look.ts`), when the look is on. */
    private playMegaBurstOn(target: () => MegaLookBody | null): void {
        if (!BALANCE.megaLook.enabled) return;
        void playMegaBurst(this, target, prefersReducedMotion());
    }

    /**
     * The floor start's Mega Evolution hint (player report 2026-12-03),
     * read off the leader as the floor was just built
     * (`announceFloorEntry`): "can Mega Evolve, open the menu" while it
     * could and has not, or whose stone it holds when the stone is another
     * species'. Once of each per run (`megaHintsShown`), through the log
     * like every floor line, so the announcer reads it.
     */
    private giveMegaHint(leader: MegaHintLeader): void {
        const hint = megaFloorHint(leader, this.megaHintsShown);
        if (!hint) return;
        this.megaHintsShown.add(hint.kind);
        this.dungeonTurnStore.addMessage(hint.line);
    }

    /**
     * In-battle mega evolution (2026-07-16): the "Mega Evolve" action. Live
     * in-place transform — recompute stats from the mega species (keeping
     * the current HP fraction, XP, and stat stages), swap types/ability and
     * the sprite variant, and flag it active so it rides across floors.
     */
    private async megaEvolveLeader(): Promise<void> {
        const adapter = this.playerAdapter;
        if (!adapter || adapter.megaForme || !this.player) return;
        const forme = this.leaderMegaEligibility();
        if (!forme) {
            // The turn is already spent (a buffered press whose stone came
            // off meanwhile): say why nothing happened.
            this.dungeonTurnStore.addMessage('dungeon.log.combat.mega-failed', { name: entityName(adapter) });
            return;
        }

        this.leaderMega = forme;

        // Swap the visual to the mega variant (falls back to base art if the
        // CDN lacks the mega sprite). The coat reads `leaderMega`, the forme
        // just resolved off the live body; a debug species swap keeps its
        // base coat.
        const coat = this.leaderSpriteVariant();
        // The turn waits for the art `megaSpriteHoldMs` at most: this is
        // awaited inside the round, and a slow download held it for as long
        // as it took (Sentry PMD-ONLINE-HM). Past that the body transforms
        // in its old art, and `drawLateMega` swaps the new one in.
        let late = false;
        let keepsBaseLook = false;
        try {
            const load = this.pokemonLoader.loadPokemon(
                this,
                drawnSpriteId(this.currentPokemonId),
                adapter.speciesName,
                { ...coat, animations: this.leaderAnimations() },
            );
            const answer = await within(load.then(manager => ({ manager })), BALANCE.megaSpriteHoldMs, null);
            late = answer === null;
            const drawn = answer?.manager;
            if (drawn) {
                // Held for the next floor's rebuild too, or the mega rode
                // across floors in its stats and not in its sprite.
                this.holdLeaderSprite(drawn, coat);
                this.player.swapVisual(this.leaderDriver());
                keepsBaseLook = lacksMegaArt(drawn, coat);
            }
        } catch {
            /* keep the base sprite; stats still transform */
        }

        // The same body in its Mega forme (`reformStats`): the species'
        // share of each stat becomes the Mega's, and everything earned on top
        // of it stays — HP's fraction, XP, a level cap (doc 02 §3.1), stat
        // stages, vitamins, IQ and its stat skills, gender. A fresh build of
        // the Mega species used to drop the last four, and a Mega that ends
        // (`endMegaIfStoneGone`) gives back exactly what it had before.
        adapter.stats = reformStats(adapter.stats, adapter.speciesName, forme.megaSpecies);
        adapter.megaForme = forme.forme;
        // The badge rig was glued to the sprite `swapVisual` just replaced;
        // this is what rebuilds it on the new one. Without it a mega that is
        // still asleep — or still at -2 Defence — carries no indicator until
        // the next status event happens to rebuild the rig.
        adapter.updateStatusIndicator(adapter.statuses ?? []);

        this.playMegaBurstOn(() => (this.player?.sprite?.scene ? this.player.sprite : null));
        if (this.session.isActive()) {
            this.floorSync.submitIntent({ kind: 'peerCue', cue: 'megaEvolve', forme: forme.displayName });
            // Teammates redraw the ghost and re-form its mirror off presence: send it now.
            this.partyPresence.publishSoon();
        }
        EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'hit', effectiveness: 1.4 });
        this.dungeonTurnStore.addMessage('dungeon.log.combat.mega-evolved', {
            name: entityName(adapter),
            forme: forme.displayName,
        });
        if (keepsBaseLook) this.sayMegaKeepsLook(adapter, forme);
        if (late) this.drawLateMega(adapter, forme).catch(this.crashReports.reportRejection('dungeon/mega-late'));
    }

    /**
     * The Mega art the turn stopped waiting for, drawn when it comes. The
     * loader hands back the request already under way, and
     * `redrawLeaderCoat` leaves the sprite alone when the floor, the leader
     * or its forme changed meanwhile.
     */
    private async drawLateMega(adapter: PlayerEntityAdapter, forme: MegaForme): Promise<void> {
        const coat = this.leaderSpriteVariant();
        const drawn = await this.redrawLeaderCoat(adapter);
        if (drawn && lacksMegaArt(drawn, coat)) this.sayMegaKeepsLook(adapter, forme);
    }

    /**
     * The Mega with no sprite of its own (Mega Charizard Y, Mega Scizor)
     * draws its base species on purpose (`pickSpriteVariant`), so the log
     * says why its look did not change (owner, 2026-12-20, #7348). Ours
     * only: a peer's `megaEvolve` cue never gets here.
     */
    private sayMegaKeepsLook(adapter: PlayerEntityAdapter, forme: MegaForme): void {
        this.dungeonTurnStore.addMessage('dungeon.log.combat.mega-no-art', {
            name: entityName(adapter),
            forme: forme.displayName,
            species: getPMDSpecies(forme.baseSpecies)?.name ?? forme.baseSpecies,
        });
    }

    /**
     * A Mega's held item just changed (a give, a take, a held item eaten):
     * when what it holds now no longer makes that Mega, the Mega form ends
     * at once (player report 2026-12-04: swapping the stone for another
     * item kept the form, and its stats, until the next floor). The held
     * stone is the "mode switch" `pmd-mega.ts` describes, reversible, so the
     * stone coming off is the switch turning off; refusing the swap instead
     * would make the item menu lie about a slot that is free.
     *
     * The forme kept is the one the body may Mega Evolve into
     * (`'evolved'`: Rayquaza knowing Dragon Ascent keeps it, whatever it
     * holds). A Charizard swapping Charizardite X for Y ends Mega X too, and
     * may Mega Evolve again once it leads. A Mega stays on its member for
     * the expedition (owner, 2026-12-20), so a party ally can be one (it
     * Mega Evolved while it led), and its stone coming off ends its Mega
     * the same way: what it holds and knows on the board, over its roster
     * entry.
     *
     * Stats, types and ability change here, before the engine reads the
     * body again; the sprite follows when its load comes back. Presence and
     * the combat sheet read `megaForme`, so teammates see the base forme
     * from the next frame.
     */
    private endMegaIfStoneGone(targetId: string): void {
        if (this.allyRoster.has(targetId)) {
            this.endAllyMegaIfStoneGone(targetId);
            return;
        }
        const leader = this.playerAdapter;
        if (!leader || targetId !== leader.id) return;
        const entry = this.leaderEntry;
        if (!leader.megaForme || !entry) return;
        const holder = { ...entry, heldItem: leader.heldItem ?? null, moves: leader.moves };
        if (megaFormeFor(holder, 'evolved')?.forme === leader.megaForme) return;
        this.leaderMega = undefined;
        this.revertMegaBody(leader, leader.speciesName);
        this.redrawLeaderCoat(leader).catch(this.crashReports.reportRejection('dungeon/mega-end'));
        // Teammates end it off presence (`PeerMegaWatch`): send it now.
        if (this.session.isActive()) this.partyPresence.publishSoon();
    }

    /** `endMegaIfStoneGone` for a party ally: its body and its sprite back in the base forme. */
    private endAllyMegaIfStoneGone(allyId: string): void {
        const entry = this.allyRoster.get(allyId);
        const body = this.entityGrid?.getById(allyId);
        if (!entry || !(body instanceof EnemyEntity) || !body.megaForme) return;
        const holder = { ...entry, heldItem: body.heldItem ?? null, moves: body.moves };
        if (megaFormeFor(holder, 'evolved')?.forme === body.megaForme) return;
        this.revertMegaBody(body, body.speciesName);
        this.redrawAllyForme(body).catch(this.crashReports.reportRejection('dungeon/ally-mega-end'));
    }

    /** The numbers half of a Mega's end: base stats, types and ability, and the log line. */
    private revertMegaBody(body: DungeonEntity, baseSpecies: string): void {
        const forme = body.megaForme ? megaFormeByName(baseSpecies, body.megaForme) : undefined;
        body.megaForme = undefined;
        if (forme) body.stats = reformStats(body.stats, forme.megaSpecies, baseSpecies);
        body.updateStatusIndicator?.(body.statuses ?? []);
        this.dungeonTurnStore.addMessage('dungeon.log.combat.mega-ended', {
            name: entityName(body),
            forme: forme?.displayName ?? baseSpecies,
        });
    }

    /**
     * The leader's sprite redrawn in the coat its body's forme wants now
     * (`leaderSpriteVariant`): the base coat after a Mega ends, or whatever
     * `matchLeaderCoat` found the sprite in hand disagreeing with. Left
     * alone when the floor moved on, or the wanted coat changed, meanwhile.
     * Resolves with the sprite it drew, if it drew one.
     */
    private async redrawLeaderCoat(adapter: PlayerEntityAdapter): Promise<PokemonSpriteManager | undefined> {
        const coat = this.leaderSpriteVariant();
        const wanted = spriteVariantKey(coat);
        let manager: PokemonSpriteManager | undefined;
        try {
            manager = await this.pokemonLoader.loadPokemon(this, drawnSpriteId(this.currentPokemonId), adapter.speciesName, {
                ...coat,
                animations: this.leaderAnimations(),
            });
        } catch {
            return undefined; // the old art stays drawn; the body is already in its forme
        }
        if (!manager || this.playerAdapter !== adapter || !this.player) return undefined;
        if (spriteVariantKey(this.leaderSpriteVariant()) !== wanted) return undefined;
        this.holdLeaderSprite(manager, coat);
        this.player.swapVisual(this.leaderDriver());
        adapter.updateStatusIndicator(adapter.statuses ?? []);
        return manager;
    }

    /** Load this run's missions — the shared (starter's) list in a party,
     *  else my own accepted missions for the dungeon. The shared list is
     *  canonical ORDER on every client, keeping mission spawns' seeded-rng
     *  draws aligned across the party (doc 10 §2). */
    private async loadActiveMissions(): Promise<void> {
        const def = this.run.dungeon();
        this.activeMissions = [];
        this.sharedMissionsDone.clear();
        this.withdrawRequestLeave();
        this.leftAfterRequest = false;
        this.foundMissionItems?.clear();
        this.settledMissionItemClaims?.clear();
        DungeonScene.jobs(this).resetRun();
        if (!def) {
            this.publishMissionObjectives();
            return;
        }
        if (BALANCE.rescueShortcuts.enabled && this.run.capRunKind() === 'expedition') {
            void this.settleShortcutWord().catch(this.crashReports.reportRejection('dungeon/shortcut-word'));
        }
        const docs = await this.saveService.getMissions();
        const plan = this.run.missionPlan();
        if (plan) {
            this.activeMissions = runMissionsFromPlan(
                plan,
                docs,
                def.id,
            );
            this.restoreFoundMissionItems();
            this.publishMissionObjectives();
            await this.warnDeliveriesLeftHome();
            return;
        }
        const shared = this.run.consumeSharedMissions();
        if (shared) {
            this.activeMissions = runMissionsFromShared(shared, docs, def.id);
            // …and ours to pass on, if a later joiner asks us and not the starter
            this.run.shareMissions?.(shared);
        } else {
            for (const doc of docs) {
                if (doc.status !== 'accepted') continue;
                const mission = doc.missionJson as unknown as Mission;
                if (mission.dungeonId === def.id) {
                    this.activeMissions.push({ doc, mission });
                }
            }
        }
        this.restoreFoundMissionItems();
        this.publishMissionObjectives();
        await this.warnDeliveriesLeftHome();
    }

    /** Restore parked-run find evidence from the accepted ledger. */
    private restoreFoundMissionItems(): void {
        void DungeonScene.treasures(this).restore(this.runResumed);
        for (const { doc, mission } of this.activeMissions) {
            if (
                mission.type === 'find-item' &&
                !isTreasureHunt(mission) &&
                doc?.status === 'accepted' &&
                doc.progress['found']
            ) {
                (this.foundMissionItems ??= new Set<string>()).add(mission.id);
            }
        }
    }

    /**
     * A deliver job whose item did not come along cannot be finished on this
     * run — only what the bag carried in is there (`carryBagIntoRun`). Say
     * so on the way in rather than five floors down, and flag the client so
     * its own line says where the item is: still in the home bag, which had
     * no room for it, or in Kangaskhan storage. Runs after the carry, so the
     * home bag read here is what the carry left behind.
     */
    private async warnDeliveriesLeftHome(): Promise<void> {
        this.deliveryItemsLeftAt = new Map();
        const [bag, storage] = await Promise.all([
            this.saveService.getBag().catch(() => []),
            this.saveService.getStorage().catch(() => []),
        ]);
        const left = deliveryItemsLeftHome(
            this.activeMissions.map(({ mission }) => mission),
            itemKey => this.dungeonTurnStore.looseCount(itemKey),
            { bag, storage },
        );
        for (const { mission, at } of left) {
            this.deliveryItemsLeftAt.set(mission.target!, at);
            this.dungeonTurnStore.addMessage(
                at === 'bag'
                    ? 'dungeon.log.mission.deliver-left-in-bag'
                    : 'dungeon.log.mission.deliver-in-storage',
                { name: mission.client, item: indefiniteItem(mission.target!) },
            );
        }
    }

    /** Is this job of the run settled? A client's box is only done with once it is off the floor. */
    private static jobDone(scene: DungeonScene, entry: RunMission<PmdMissionDoc>): boolean {
        const found = isTreasureHunt(entry.mission) ? undefined : scene.foundMissionItems;
        return isRunObjectiveDone(entry, scene.sharedMissionsDone, found ?? new Set());
    }

    /** HUD job tracker (doc 05): this run's objectives, human-readable. */
    private publishMissionObjectives(): void {
        this.dungeonTurnStore.setMissionObjectives(
            this.activeMissions.map(entry => ({
                label: this.missionObjectiveLabel(entry.mission),
                done: DungeonScene.jobDone(this, entry),
            })),
        );
    }

    /** The leader, or an ally for the team, picked an item up: its party claim, and any find-item job it satisfies. */
    private onItemPickedUp(data: EventMap[typeof AppEvents.ITEM_PICKED_UP]): void {
        const tagged = data.missionId
            ? this.activeMissions.find(entry => entry.mission.id === data.missionId)
            : undefined;
        const treasure = tagged !== undefined && isTreasureHunt(tagged.mission);
        // A solo run's client's box is tagged on this floor alone. Its
        // player can be in a party all the same (one joined mid-run), whose
        // ledger knows the tile only as an ordinary item.
        const ownTag = treasure && !tagged.ownerPeerIds?.length;
        // Before the claim, which a tile already spent refuses on the spot
        if (treasure) DungeonScene.treasures(this).received(tagged.mission.id, data.itemKey);
        // MP first-claim arbitration (doc 10 §2): optimistic + rollback
        if (this.session.isActive() && !data.own) {
            this.floorSync.claimItem(
                { x: data.x, y: data.y },
                data.itemKey,
                data.count,
                ownTag ? undefined : data.missionId,
                { kept: true },
            );
        }
        // Owner-routed plan items settle only after the host confirms
        // the exact physical instance. Solo has no arbitration step.
        if (data.missionId) {
            if (ownTag || !this.session.isActive()) {
                this.recordFoundMissionItem(data.missionId, data.itemKey);
            }
            return;
        }
        // ONE pickup satisfies ONE job (owner, 2026-09-23): the oldest
        // of ours still wanting this item. It used to mark every
        // same-item job in the dungeon found, so two Mt. Thunder jobs
        // were both paid for one item. The scene's copy of the doc is
        // updated at once, so a second pickup this turn picks the next.
        const satisfied = missionForPickup(
            // Owner-aware plan jobs are tied to their staged physical
            // instance; an ordinary berry cannot satisfy one while
            // leaving its quest berry free to become extra loot.
            this.activeMissions.filter(entry => !(entry.ownerPeerIds?.length)),
            data.itemKey,
        );
        // The same record as a tagged quest item's, "Leave the
        // dungeon?" included. A solo find-item's is staged untagged, so
        // this is the path every solo find-item takes; it used to write
        // the evidence here by hand and never ask (Discord 2026-12-19).
        if (satisfied) this.recordFoundMissionItem(satisfied.mission.id, data.itemKey);
    }

    /** Record exact find-item evidence; terminal collapse removes it again. */
    private recordFoundMissionItem(missionId: string, itemKey: string): void {
        if (this.foundMissionItems?.has(missionId)) return;
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        if (
            !entry ||
            entry.mission.type !== 'find-item' ||
            entry.mission.target !== itemKey
        ) {
            return;
        }
        (this.foundMissionItems ??= new Set<string>()).add(missionId);
        const treasure = isTreasureHunt(entry.mission);
        if (entry.doc?.status === 'accepted') {
            entry.doc = {
                ...entry.doc,
                progress: { ...entry.doc.progress, found: true },
            };
            if (treasure) {
                // Not written yet: no parked run keeps the box, except a
                // frozen one, which writes its own mark (`treasure-hunts.ts`).
                this.dungeonTurnStore.addMessage('dungeon.log.mission.treasure-found', { item: itemNameLine(itemKey) });
            } else {
                this.dungeonTurnStore.addMessage('dungeon.log.mission.item-found');
                // Durable across a parked/resumed run. A terminal collapse
                // clears it below, so only carrying the item to a live exit pays.
                void this.saveService.updateMissionProgress(missionId, { found: true });
            }
        }
        this.publishMissionObjectives();
        // A client's box has only to leave this floor, and asks once it has.
        if (treasure) return;
        // The item has to leave the dungeon alive to count, so its question
        // says that rather than promising the reward.
        this.requestLeave.queue('found');
    }

    /**
     * Apply the host's quest-item verdict. A helper's optimistic bag copy is
     * removed and the selected real owner receives that same single copy.
     * Receiving the transfer and recording mission credit both require this
     * device's accepted doc; a helper may only retain a pending physical copy.
     */
    private settleMissionItemClaim(
        missionId: string,
        claimantPeerId: string,
        recipientPeerId: string,
        itemKey: string,
        count: number,
        ownerPending = false,
        recipientUnavailable = false,
    ): void {
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        if (
            !entry ||
            entry.mission.type !== 'find-item' ||
            entry.mission.target !== itemKey
        ) {
            return;
        }
        const previous = this.settledMissionItemClaims?.get(missionId);
        if (
            previous?.recipientPeerId === recipientPeerId &&
            previous.ownerPending === ownerPending &&
            previous.recipientUnavailable === recipientUnavailable
        ) {
            return;
        }
        const selfId = this.session.selfId;
        const owned = entry.doc?.status === 'accepted';
        const alreadyFound = this.foundMissionItems?.has(missionId) === true;
        (this.settledMissionItemClaims ??= new Map()).set(missionId, {
            recipientPeerId,
            ownerPending,
            recipientUnavailable,
            needsCopy: ownerPending || (recipientUnavailable && owned && !alreadyFound),
        });
        const previouslyHeld = previous?.recipientPeerId === selfId;
        if (
            recipientPeerId !== selfId &&
            (previouslyHeld || (previous === undefined && claimantPeerId === selfId))
        ) {
            if (isTreasureHunt(entry.mission)) DungeonScene.treasures(this).handedOver(missionId);
            else this.dungeonTurnStore.removeFromInventory(itemKey, count);
        }
        if (
            recipientPeerId === selfId &&
            claimantPeerId !== selfId &&
            owned &&
            !previouslyHeld &&
            (!alreadyFound || previous?.needsCopy === true)
        ) {
            this.dungeonTurnStore.receiveMissionItem(itemKey, count);
            if (isTreasureHunt(entry.mission)) DungeonScene.treasures(this).received(missionId, itemKey);
        }
        // This device's accepted ledger is the final ownership proof after
        // Trystero assigns it a new peer id. Until that request is ordered,
        // the helper continues holding the sole physical copy.
        if (
            (ownerPending || recipientUnavailable) &&
            owned &&
            recipientPeerId !== selfId
        ) {
            this.floorSync.adoptMissionItem(missionId);
        }
        if (!alreadyFound) this.recordFoundMissionItem(missionId, itemKey);
    }

    /** A completion landed mid-run — tick the tracker line off. */
    private markMissionObjectiveDone(missionId: string): void {
        const entry = this.activeMissions.find(({ mission }) => mission.id === missionId);
        if (entry?.doc) entry.doc = { ...entry.doc, status: 'completed' };
        else if (entry) this.sharedMissionsDone.add(missionId);
        this.publishMissionObjectives();
    }

    private async acknowledgeRescue(missionId: string, jobId: number, offerLeave = true): Promise<void> {
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        const visit = this.rescueVisit;
        const seed = this.run.runSeed();
        const live = () => this.rescueVisit === visit && this.run.runSeed() === seed &&
            !!entry && this.activeMissions.includes(entry) && this.ownsMission(missionId);
        // Through the confirmer, which keeps asking in the background when
        // the board says it is too soon, so the rescued team is home about a
        // minute after the claim whatever this rescuer does next.
        const result = await this.rescueConfirm.confirm(jobId);
        if (!live() || !entry) return;
        // The line said after "Rescue complete!" when the server has not
        // confirmed it yet: the confirmer keeps asking, and the job is
        // turned in for the rescuer back in town.
        let pendingNote: string | null = null;
        if (result.kind === 'unavailable') {
            // No answer (offline, signed out, a timeout, a server fault): the
            // team WAS reached, and the marker is already gone from the floor,
            // so the rescue is recorded here as a too-soon one is. It used to
            // stay accepted with "Try again" in the log, and nothing on the
            // floor could be tried again (Discord 2026-12-10, user 2354). The
            // confirmer keeps asking in the background, the square turns it
            // in when it is confirmed, and the board's Turn in asks again and
            // settles a refusal in words.
            pendingNote = 'dungeon.log.rescue.unavailable';
        } else if (result.kind === 'refused') {
            // Under a minute after the claim (`rescue-too-soon`): the server
            // keeps the claim, so the team is reached, and the confirmer's
            // background retry confirms it a minute or so from now.
            if (result.code === 'rescue-too-soon') {
                pendingNote = 'dungeon.log.rescue.too-soon';
            } else {
                // A lapsed claim on a job still open is claimed again rather
                // than abandoned: the rescuer who claimed yesterday did reach
                // the team.
                const outcome = result.code === 'claim-expired'
                    ? await offerRescueReclaim({
                        rescue: this.rescue,
                        dialogs: this.dialogService,
                        jobId,
                        teamName: entry.mission.client,
                        t: (key, params) => String(this.trans.instant(key, params)),
                        alive: live,
                        dialogConfig: STORY_DIALOG_BACKDROP,
                    })
                    : 'gone';
                if (outcome === 'stale' || !live()) return;
                if (outcome === 'unavailable') {
                    // Nothing is decided, and the team WAS reached: recorded
                    // like any other unconfirmed rescue, for the board's Turn
                    // in to claim again. It used to stay accepted with the
                    // marker gone, so the whole run had to be made again.
                    pendingNote = 'dungeon.log.rescue.reclaim-unavailable';
                } else if (outcome === 'reclaimed') {
                    pendingNote = 'dungeon.log.rescue.reclaimed';
                    // A fresh claim is too new to confirm: this starts the
                    // confirmer's background retry for it.
                    void this.rescueConfirm.reclaimed(jobId)
                        .catch(this.crashReports.reportRejection('dungeon/rescue-reconfirm'));
                } else {
                    this.dungeonTurnStore.addMessage(result.code === 'rescue-withdrawn'
                        ? 'dungeon.log.rescue.rescue-withdrawn'
                        : outcome === 'gone' ? 'dungeon.log.rescue.claim-taken' : 'dungeon.log.rescue.claim-expired');
                    await this.saveService.abandonMission(missionId);
                    if (!live()) return;
                    this.activeMissions = this.activeMissions.filter(candidate => candidate !== entry);
                    this.publishMissionObjectives();
                    return;
                }
            }
        }
        const completed = await this.saveService.completeMission(missionId, { reached: true });
        if (!live()) return;
        if (!completed) {
            const saved = (await this.saveService.getMissions()).find(doc => doc.id === missionId);
            if (!live() || saved?.status !== 'completed') return;
        }
        this.markMissionObjectiveDone(missionId);
        if (!pendingNote) this.dungeonTurnStore.addMessage('dungeon.log.mission.complete');
        this.dungeonTurnStore.addMessage('dungeon.log.mission.rescue-complete');
        if (pendingNote) this.dungeonTurnStore.addMessage(pendingNote);
        const at = this.player?.currentGridPosition;
        if (at) emitColumn('rescue-arrival', { at });
        // Asked only once the rescue is recorded (confirmed, or kept while
        // the confirmer asks on): a claim another team won, or a withdrawn
        // job, is no finished request to go home on.
        if (offerLeave) this.requestLeave.queue('done', missionId);
    }

    /**
     * The party's word that a job is done: the host's ordered completion, or
     * one in a floor we adopted. A job of ours is settled only when our own
     * game's floor shows it done (`JobEvidence`, doc 100 §4.8), since settling
     * it writes our save and reports a rescue. One it cannot confirm changes
     * nothing here, its client included, and `settleDoubtedJobs` asks again.
     */
    private partySaysJobDone(missionId: string, byPeerId?: string, offerLeave = true): void {
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        if (!entry) return;
        const jobs = DungeonScene.jobs(this);
        if (entry.doc?.status === 'accepted' && !jobs.showsDone(entry.mission, byPeerId)) {
            mplog('event', `job ${missionId} reported done, not seen done here: still open`);
            jobs.doubt({ missionId, byPeerId });
            return;
        }
        jobs.settled(missionId);
        // A completion caught up on asks nothing, so it takes the plain path.
        if (entry.mission.type === 'escort' && offerLeave) this.settleEscortCompletion(missionId);
        else this.settleMissionCompletion(missionId, offerLeave);
    }

    /** Settle each reported job of ours that our floor has come to show done. */
    private settleDoubtedJobs(): void {
        const open = (missionId: string) => this.activeMissions.find(
            ({ doc, mission }) => mission.id === missionId && doc?.status === 'accepted')?.mission;
        for (const { missionId, byPeerId } of DungeonScene.jobs(this).confirmed(open)) {
            this.partySaysJobDone(missionId, byPeerId);
        }
    }

    /**
     * Apply one ordered completion to the physical floor and owner ledger.
     * `offerLeave` asks "Leave the dungeon?" once it is settled; a floor
     * adopted with the completion already in it does not.
     */
    private settleMissionCompletion(missionId: string, offerLeave = true): void {
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        if (!entry) return;
        if (entry.doc ? entry.doc.status !== 'accepted' : this.sharedMissionsDone.has(missionId)) {
            return;
        }

        const tile = this.missionClientTiles.get(missionId);
        if (tile) this.dungeonState.clearMissionClient(tile.x, tile.y);
        this.missionClientTiles.delete(missionId);
        const sprite = this.missionClientSprites.get(missionId);
        if (sprite?.warpAway) sprite.warpAway();
        else sprite?.destroy();
        this.missionClientSprites.delete(missionId);
        // A bodyguard job caught up on from an adopted floor: its client left.
        if (this.guardJob(missionId)) this.sendClientHome(missionId);

        const owned = this.ownsMission(missionId);
        const jobId = rescueJobIdFrom(missionId);
        if (owned && jobId !== null) {
            const pending = (this.pendingRescueCompletions ??= new Map());
            if (pending.has(missionId)) return;
            const completion = this.acknowledgeRescue(missionId, jobId, offerLeave)
                .catch(this.crashReports.reportRejection('dungeon/rescue-completion'))
                .finally(() => { if (pending.get(missionId) === completion) pending.delete(missionId); });
            pending.set(missionId, completion);
            return;
        }
        if (owned && isTreasureHunt(entry.mission)) {
            // A co-owner carried the one box out (`TreasureHunts.leftFloor`).
            this.dungeonTurnStore.addMessage('dungeon.log.mission.treasure-out', { name: entry.mission.client });
            void this.saveService.completeMission(missionId, { found: true });
        } else if (owned) {
            this.dungeonTurnStore.addMessage('dungeon.log.mission.complete');
            void this.saveService.completeMission(
                missionId,
                entry.mission.type === 'defeat-outlaw' ? { defeated: true } : { reached: true },
            );
        } else {
            this.dungeonTurnStore.addMessage('dungeon.log.mission.peer-complete');
        }
        this.markMissionObjectiveDone(missionId);

        const rescueJobId = rescueJobIdFrom(missionId);
        const rescueCode = rescueCodeFrom(missionId);
        if ((rescueJobId !== null || rescueCode) && owned) {
            this.dungeonTurnStore.addMessage('dungeon.log.mission.rescue-complete');
            const at = this.player?.currentGridPosition;
            if (at) emitColumn('rescue-arrival', { at });
            if (rescueCode) this.mintAokCode(rescueCode);
        }
        if (offerLeave) this.requestLeave.queue('done', missionId);
    }

    /**
     * An outlaw fell. In a party the host orders the completion for everyone
     * (`onMissionCompleted`); solo it is settled here, and either way it ends
     * in "Leave the dungeon?". A bodyguard job's attacker comes here too, and
     * goes to `attackerDown` once the blow that felled it has landed.
     */
    private settleOutlawDefeat(missionId: string): void {
        if (this.guardJob(missionId)) {
            this.afterHitLands(() => this.attackerDown(missionId));
            return;
        }
        if (this.session.isActive()) {
            this.floorSync.reportMissionCompleted(missionId);
            return;
        }
        // Not awaited (a bus handler), but not fire-and-forget either:
        // the write rides SaveService's mission queue, so a claim at the
        // board is ordered after it and a late one cannot undo a claim.
        if (this.ownsMission(missionId)) {
            void this.saveService.completeMission(missionId, { defeated: true });
        }
        this.markMissionObjectiveDone(missionId);
        this.requestLeave.queue('done', missionId);
    }

    /** The bodyguard job (#7152) `missionId` names on this run, or undefined for any other. */
    private guardJob(missionId: string): Mission | undefined {
        const mission = this.activeMissions?.find(entry => entry.mission.id === missionId)?.mission;
        return mission && missionVariantOf(mission) === 'bodyguard' ? mission : undefined;
    }

    /** A job's escort client, while it stands on this floor. */
    private guardedClient(missionId: string): DungeonEntity | undefined {
        return this.entityGrid?.getAllAllies().find(ally => ally.id === `escort-${missionId}` && ally.stats.hp > 0);
    }

    /** Is a bodyguard job's attacker on this floor and on its feet? */
    private attackerStands(missionId: string): boolean {
        return (this.turnEngine?.getAllEnemies() ?? this.enemies ?? []).some(
            enemy => enemy.id === `outlaw-${missionId}` && enemy.stats.hp > 0,
        );
    }

    /**
     * A bodyguard job's attacker fell: the job is done if the client stands.
     * Asked once the whole blow has resolved (`afterHitLands`), so a client
     * the same blow felled counts as fallen whichever was hit first. In a
     * party the host orders the completion and refuses it for a client it has
     * down; the host's own copy of the client is the party's, so it does not
     * ask itself, while a guest whose copy is missing still reports.
     */
    private attackerDown(missionId: string): void {
        const job = this.guardJob(missionId);
        if (!job) return;
        const stands = this.guardedClient(missionId) !== undefined;
        const party = this.session.isActive();
        if (!stands && (!party || this.floorSync.isHosting())) return;
        if (stands) {
            this.dungeonTurnStore.addMessage('dungeon.log.mission.attacker-defeated', {
                target: job.target ?? '',
                name: job.client,
            });
        }
        if (party) this.floorSync.reportMissionCompleted(missionId);
        else this.settleEscortCompletion(missionId);
    }

    /**
     * An escort client fell. A bodyguard job's says the attempt is over (it
     * stays accepted, for another run), and nothing once the job is done: in
     * a party the client can be hit in the moment before it leaves.
     */
    private sayEscortFallen(escortId: string, say: (key: string, params?: LogParams) => void): void {
        const missionId = escortId.slice('escort-'.length);
        DungeonScene.jobs(this).escortFell(missionId);
        const job = this.guardJob(missionId);
        if (!job) say('dungeon.log.mission.escort-fallen');
        else if (!this.missionDone(missionId)) say('dungeon.log.mission.guard-failed', { name: job.client });
    }

    /** Has this run's `missionId` been settled, ours or a teammate's? */
    private missionDone(missionId: string): boolean {
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        return entry !== undefined && isRunObjectiveDone(entry, this.sharedMissionsDone, new Set());
    }

    /**
     * The team is leaving the floor. A bodyguard job staged on it whose client
     * still stands was not finished, so the attacker is still there: the
     * client does not follow (`spawnEscortClients`) and the attempt is over.
     * Said here rather than on the next floor, which may be the boss's and
     * stage no mission.
     */
    private leaveGuardedClients(): void {
        for (const { mission } of this.activeMissions ?? []) {
            if (missionVariantOf(mission) !== 'bodyguard' || this.missionDone(mission.id)) continue;
            if (this.missionFloor(mission) !== this.dungeonTurnStore.floorNumber()) continue;
            if (!this.guardedClient(mission.id)) continue;
            this.dungeonTurnStore.addMessage('dungeon.log.mission.guard-failed', { name: mission.client });
        }
    }

    /** A bodyguard job is done: its client warps off the floor. */
    private sendClientHome(missionId: string): void {
        const at = this.turnEngine?.sendEscortHome(`escort-${missionId}`);
        if (at) emitColumn('warp-departure', { at });
    }

    /** Run `fn` when the blow resolving now has resolved and landed (`TurnEngine.afterHitLands`). */
    private afterHitLands(fn: () => void): void {
        if (this.turnEngine) this.turnEngine.afterHitLands(fn);
        else queueMicrotask(fn);
    }

    /**
     * Settle an escort's shared arrival; only the mission owner writes the
     * ledger. A bodyguard job settles here too, once its attacker is down (or
     * could not be placed). Its client is standing on the floor, so its lines
     * and its leaving wait for the blow, and the blow's own log, to land here.
     */
    private settleEscortCompletion(missionId: string): void {
        const entry = this.activeMissions.find(candidate => candidate.mission.id === missionId);
        if (!entry || entry.mission.type !== 'escort') return;
        if (entry.doc ? entry.doc.status !== 'accepted' : this.sharedMissionsDone.has(missionId)) return;
        const farewell = () => {
            this.dungeonTurnStore.addMessage('dungeon.log.mission.escort-arrived', {
                name: entry.mission.client,
            });
            this.dungeonTurnStore.addMessage('dungeon.log.mission.escort-complete');
        };
        if (this.guardJob(missionId)) {
            this.afterHitLands(() => {
                const logInMs = this.strikeLogAt === undefined ? 0 : this.strikeLogAt - this.time.now;
                this.afterMs(logInMs, () => {
                    farewell();
                    this.sendClientHome(missionId);
                });
            });
        } else {
            farewell();
        }
        if (this.ownsMission(missionId)) {
            void this.saveService.completeMission(missionId, { escorted: true });
        }
        this.markMissionObjectiveDone(missionId);
        this.requestLeave.queue('done', missionId);
    }

    /** Save writes are the mission OWNER's job (doc 10 §2 owner authority). */
    private ownsMission(missionId: string): boolean {
        return ownsRunMission(this.activeMissions, missionId);
    }

    /**
     * The floor this job's objective is staged on: its `targetFloor`, pulled
     * back to the job dungeon's last regular floor when the dungeon is
     * shorter than that (`missionFloorFor`).
     */
    private missionFloor(m: Mission): number {
        const def = getDungeonById(m.dungeonId);
        return def ? missionFloorFor(m.targetFloor, def.floors) : m.targetFloor;
    }

    private missionObjectiveLabel(m: Mission): string {
        return missionObjectiveLabel(m, this.missionFloor(m), (key, params) => this.promptText(key, params));
    }

    /** Spawn outlaws / clients / mission items on the target floor (doc 05 §1). */
    private async spawnMissionObjectives(): Promise<void> {
        // Floor coordinates belong to this build only. A completion replay
        // must never clear the old floor’s tile on the new floor. (The
        // floor teardown already did this; a build that skipped it must
        // still never inherit another floor's staging.)
        this.clearFloorMissionStaging(false);
        const floor = this.dungeonTurnStore.floorNumber();

        // Escorts join as fragile allies on floor 1 and must survive to the
        // target floor (doc 05 §1); respawned from carry-over between floors
        await this.spawnEscortClients(floor);
        // A story guest walks with the team the same way (doc 68 §1.1)
        await this.spawnStoryGuest(floor);

        // A detour room (doc 30 §1.3) keeps the floor NUMBER of the floor it
        // was entered from, so `targetFloor` alone would restage that
        // floor's client in here — and at a tile drawn from that floor's
        // generation, which is a wall of this one. Its exit leads to the
        // NEXT floor, so the job it would stage is already behind the
        // party. The escort above still comes along: it walks WITH you.
        if (this.secretRoom) return;

        const outlawTiles = new Set<string>();
        for (const entry of this.activeMissions) {
            const { mission } = entry;
            if (this.missionFloor(mission) !== floor) continue;
            if (mission.type === 'escort') {
                // The client is handled above; a bodyguard job's attacker is here.
                if (missionVariantOf(mission) === 'bodyguard') await this.stageAttacker(mission, outlawTiles);
                continue;
            }

            if (mission.type === 'defeat-outlaw' && mission.target) {
                if (await this.spawnOutlaw(mission, outlawTiles)) this.floorObjectiveIds.add(mission.id);
            } else if (mission.type === 'rescue' && mission.target) {
                if (await this.spawnMissionClient(mission, 'rescue', mission.target)) {
                    this.floorObjectiveIds.add(mission.id);
                }
            } else if (mission.type === 'deliver-item' && mission.target) {
                if (
                    await this.spawnMissionClient(
                        mission,
                        'deliver',
                        mission.client,
                        mission.target,
                    )
                ) {
                    this.floorObjectiveIds.add(mission.id);
                }
            } else if (mission.type === 'find-item' && mission.target) {
                // The tile is drawn either way, ALWAYS: findFreeMissionTile
                // consumes seeded draws, and the floor weather roll right after
                // this reads the same stream — skipping the draw would hand two
                // party clients different skies. Only the placement is gated.
                const pos = this.findFreeMissionTile();
                const treasure = isTreasureHunt(mission);
                if (treasure && DungeonScene.treasures(this).carries(mission.id) && !this.session.isActive()) {
                    // A rescued run still has the client's box: no second one.
                    // (A party lays it out for everybody, so its floors stay
                    // one floor, and `TreasureHunts.received` refuses ours.)
                    this.floorObjectiveIds.add(mission.id);
                } else if (pos && mayStageMissionItem(entry)) {
                    // A plan objective is seeded into the shared claim ledger
                    // below. The legacy starter-list bridge lacks owner data,
                    // so only its local owner stages the untagged old shape.
                    // A client's box is always tagged, solo too: no other box
                    // of its kind may answer the job.
                    const ownerPeerIds = entry.ownerPeerIds ?? [];
                    const shared = ownerPeerIds.length > 0;
                    const missionId = shared || treasure ? mission.id : undefined;
                    this.dungeonState.setItemAt(pos.x, pos.y, mission.target, 1, missionId);
                    if (missionId === undefined) this.dungeonState.markRequestItem(pos.x, pos.y);
                    this.floorObjectiveIds.add(mission.id);
                    if (shared) {
                        (this.missionItemTiles ??= new Map()).set(mission.id, {
                            at: { ...pos },
                            itemKey: mission.target,
                            ownerPeerIds: [...ownerPeerIds],
                        });
                    }
                    this.redrawFloorItems();
                }
            }
        }
    }

    /**
     * A mission outlaw's stats, with what its special job adds (#7152): a
     * thief runs from the team (`EntityStats.runsFromFoes`), an impostor
     * wears a guise off this floor's spawn table until a hit takes HP
     * (`impostorGuise`). `spawnOutlaw` and the roster repair
     * (`placeSharedEnemy`) both ask here, so every client's copy is the same
     * body with nothing on the wire. Draws nothing from the gameplay stream.
     */
    private outlawStats(enemyId: string, species: string, level: number): EntityStats {
        const stats = createOutlawStats(species, level);
        const mission = this.activeMissions.find(entry => `outlaw-${entry.mission.id}` === enemyId)?.mission;
        const variant = mission && missionVariantOf(mission);
        if (variant === 'thief') stats.runsFromFoes = true;
        if (variant === 'impostor') {
            const floorSeed = this.run.floorSeed(this.dungeonTurnStore.floorNumber());
            const guise = impostorGuise(species, this.turnEngine?.spawnPool() ?? [], floorSeed, enemyId);
            if (guise) stats.illusion = guise;
        }
        return stats;
    }

    /**
     * The room a monster house outlaw waits in (`outlawRoom`), armed as this
     * floor's Monster House unless the generator already built one; null for
     * any other outlaw, and when no room fits. Marked before the outlaw's
     * sprite loads, so a slow load never leaves this client's room unarmed.
     */
    private armOutlawRoom(mission: Mission, drawn: GridPosition, taken: ReadonlySet<string>): OutlawRoom | null {
        if (missionVariantOf(mission) !== 'monster-house') return null;
        const room = outlawRoom({
            ...this.missionFloorTiles(),
            drawn,
            house: this.dungeonState.getMonsterHouseTiles(),
            taken,
        });
        if (room && !this.dungeonState.hasMonsterHouse()) this.dungeonState.markMonsterHouse(room.tiles);
        return room;
    }

    /**
     * A bodyguard job's floor (#7152): its attacker, staged as an outlaw is,
     * under the same `outlaw-<missionId>` id, so a party replicates it as one.
     * One that cannot be placed completes the job on arrival, as a plain
     * escort's does, so it is never stuck. With no client here (it fell on
     * the way down, or a joiner's has not been sent yet) there is nobody to
     * attack, but the tile is drawn all the same: it comes off the seeded
     * stream every client of a party reads the floor's sky from.
     */
    private async stageAttacker(mission: Mission, outlawTiles: Set<string>): Promise<void> {
        if (!this.guardedClient(mission.id)) {
            this.findFreeMissionTile();
            return;
        }
        if (await this.spawnOutlaw(mission, outlawTiles)) this.floorObjectiveIds.add(mission.id);
        else this.arriveWithEscort(mission.id);
    }

    /**
     * An escort job is done on arrival. A party reports it once the floor's
     * ledger has started, and its ordered arrival and a solo one are the same
     * settlement, "Leave the dungeon?" included.
     */
    private arriveWithEscort(missionId: string): void {
        if (this.session.isActive()) {
            DungeonScene.jobs(this).escortArrived(missionId);
            this.pendingEscortCompletions.push(missionId);
        } else {
            this.settleEscortCompletion(missionId);
        }
    }

    /**
     * True when the outlaw is on the floor. `outlawTiles` holds where this
     * floor's outlaws were staged so far, and takes this one's tile.
     */
    private async spawnOutlaw(mission: Mission, outlawTiles: Set<string>): Promise<boolean> {
        const grid = this.entityGrid;
        if (!grid || !mission.target) return false;
        const drawn = this.findFreeMissionTile();
        if (!drawn) return false;
        const room = this.armOutlawRoom(mission, drawn, outlawTiles);
        const pos = room ? { ...room.at } : drawn;
        outlawTiles.add(`${pos.x},${pos.y}`);
        const sprite = getPMDSpriteInfo(mission.target);

        // Outlaws run a few levels over the floor, capped, with a slight stat edge (doc 05 §1)
        const level = outlawLevel(this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber()));
        const moves = await getDefaultMoveset(mission.target, level);
        const enemyId = `outlaw-${mission.id}`;
        const stats = this.outlawStats(enemyId, mission.target, level);
        const guise = stats.illusion;
        const manager = await this.pokemonLoader.loadPokemon(
            this,
            guise ? getPMDSpriteInfo(guise.species).spriteId : sprite.spriteId,
            guise ? guise.species : mission.target,
            { animations: animationsForMoves(moves) },
        );
        // The floor can go while its sprite loads
        if (!manager || this.entityGrid !== grid) return false;

        const driver = new PMDAnimationDriver(this, manager);
        const outlaw = new EnemyEntity(
            enemyId,
            mission.target,
            sprite.spriteId,
            pos,
            this,
            driver,
            stats,
            moves,
        );
        // Refused, it would be a figure nobody could hit
        if (!grid.claim(outlaw)) {
            outlaw.destroy();
            return false;
        }
        this.enemies.push(outlaw);
        this.turnEngine?.setEnemies(this.enemies);
        if (missionVariantOf(mission) === 'bodyguard') {
            this.dungeonTurnStore.addMessage('dungeon.log.mission.attacker-here', {
                target: mission.target,
                name: mission.client,
            });
            return true;
        }
        // Names the wanted species, never the guise. An impostor with
        // nobody to pass for, or a gang with no room to wait in, is
        // announced as the ordinary outlaw it is.
        const line = stats.runsFromFoes
            ? 'dungeon.log.mission.thief-here'
            : guise
              ? 'dungeon.log.mission.impostor-here'
              : room
                ? 'dungeon.log.mission.gang-here'
                : 'dungeon.log.mission.outlaw-here';
        this.dungeonTurnStore.addMessage(line, { target: mission.target });
        return true;
    }

    private async spawnMissionClient(
        mission: Mission,
        kind: 'rescue' | 'deliver',
        species: string,
        wants?: string,
    ): Promise<boolean> {
        const pos = this.findFreeMissionTile();
        if (!pos) return false;
        const placed = { ...pos };
        this.dungeonState.setMissionClient(pos.x, pos.y, {
            missionId: mission.id,
            species,
            kind,
            wants,
            leftAt: wants ? this.deliveryItemsLeftAt.get(wants) : undefined,
        });
        this.missionClientTiles.set(mission.id, placed);
        try {
            const sprite = getPMDSpriteInfo(species);
            // A deliver client who is one particular Pokémon wears its own
            // coat (the purple Kecleon brother, `StoryQuestDef.clientVariant`).
            const coat = kind === 'deliver' ? storyQuestClientVariant(mission) : undefined;
            const manager = await this.pokemonLoader.loadPokemon(this, sprite.spriteId, species, coat);
            // The floor went (or the client was rescued) while the sprite
            // loaded: drawing it now would stand it on whatever floor is
            // here instead — the very ghost `clearFloorMissionStaging` ends.
            if (this.missionClientTiles.get(mission.id) !== placed) return true;
            if (manager) {
                const driver = new PMDAnimationDriver(this, manager);
                const sprites = driver.initSprites(tileToWorld(pos.x), tileToWorld(pos.y));
                driver.ensureAnimations();
                driver.setIdle('down');
                this.missionClientSprites.set(mission.id, {
                    destroy: () => {
                        sprites.sprite.destroy();
                        sprites.shadow.destroy();
                    },
                    // Rescue badge warp-out: rise + shrink + fade, then gone
                    warpAway: () => {
                        sprites.shadow.destroy();
                        this.tweens.add({
                            targets: sprites.sprite,
                            y: sprites.sprite.y - DungeonConfig.TILE.TILE_SIZE,
                            scale: 0,
                            alpha: 0,
                            duration: 450,
                            ease: 'Cubic.easeIn',
                            onComplete: () => sprites.sprite.destroy(),
                        });
                    },
                });
            }
        } catch {
            /* tile state alone still completes the mission */
        }
        return true;
    }

    /**
     * Escort lifecycle (doc 05 §1). The client walks as an ally (same brain,
     * fragile natural stats), carries across floors via allyCarry, completes
     * on reaching the target floor alive, and fails the run's attempt when
     * it faints (the mission stays accepted for a retry).
     *
     * A bodyguard job's client (#7152) is placed on its target floor as on any
     * other, for `stageAttacker`, and goes no further than that floor: not
     * into a detour off it and not down its stairs (`leaveGuardedClients`).
     */
    private async spawnEscortClients(floor: number, opts: { sameFloor?: boolean } = {}): Promise<void> {
        // Asked again after each escort's loads, as in `spawnPartyAllies`.
        const grid = this.entityGrid;
        if (!grid || !this.playerAdapter) return;
        const multiplayer = this.session.isActive();
        const reserved = new Set<string>();
        for (const { mission } of this.activeMissions) {
            if (mission.type !== 'escort') continue;
            const escortId = `escort-${mission.id}`;

            // Fainted mid-run (not in carry-over) → this attempt failed
            const sharedCarry = multiplayer ? this.floorSync.carriedEscort(escortId) : null;
            // Our own carry is a solo floor's. In a party of one it still
            // counts where the ledger has none: the party was opened after
            // the last floor was built (`captureCarryOver`).
            const ownCarry = !multiplayer || (!sharedCarry && this.session.peers().length === 0);
            const localCarry = ownCarry ? this.allyCarry.get(escortId) : undefined;
            // Held back from the last floor, it is carried like any other,
            // with or without a carry of its own yet (`holdBack`).
            const carried = localCarry ?? sharedCarry ?? (ownCarry ? this.heldBack?.get(escortId) : undefined);
            // Teammates came in on a floor the ledger never covered: this
            // client's own copy would be a body on one screen only.
            if (multiplayer && !carried && this.allyCarry.delete(escortId)) {
                this.sayWentHome(mission.client);
                continue;
            }
            // Off floor 1, or on any floor across a leader switch, only a
            // carried escort walks on: one that fainted stays down (floor 1
            // stood it up again, fresh, on every switch). A teammate walking
            // in on floor 1 waits for the host's: a client that has gained
            // levels, or fallen, is not the fresh one.
            const joining = this.run.isJoiningInProgress?.() === true;
            if ((floor > 1 || opts.sameFloor || joining) && !carried) {
                continue;
            }

            // Reached the destination floor alive → mission complete, unless
            // the client still has an attacker to be guarded from
            const guard = missionVariantOf(mission) === 'bodyguard';
            const guarding = guard && floor === this.missionFloor(mission) && !this.secretRoom;
            if (floor >= this.missionFloor(mission) && !guarding) {
                if (floor > 1 && carried) {
                    if (!guard) this.arriveWithEscort(mission.id);
                    this.allyCarry.delete(escortId);
                    this.heldBack?.delete(escortId);
                }
                continue;
            }
            // A guarded client that cannot be stood on its floor has arrived
            // all the same. Not on a rebuild: the attacker is already there.
            // Any other waits for the next floor (`holdBack`).
            const unplaced = () => {
                if (guarding && carried && !opts.sameFloor) {
                    this.arriveWithEscort(mission.id);
                    return;
                }
                this.holdBack(escortId, { name: mission.client, carry: localCarry }, opts.sameFloor === true);
            };

            if (this.entityGrid !== grid || !this.playerAdapter) return;
            // A leader switch stands it back where it stood (`board`).
            const stood = localCarry?.board?.position;
            const pos = stood && !grid.getAt(stood)
                ? { ...stood }
                : multiplayer
                  ? this.partyEscortTile(reserved)
                  : this.freeTileNear(this.playerAdapter.position);
            if (!pos) {
                unplaced();
                continue;
            }
            reserved.add(`${pos.x},${pos.y}`);
            const spriteInfo = getPMDSpriteInfo(mission.client);

            // Fragile: a few levels under the floor curve, no carry inflation
            const level = sharedCarry?.level ?? localCarry?.stats.level ?? Math.max(
                1,
                this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber()) - 2,
            );
            // Moveset before sprite — it names the animation set (see spawnAllyEntity).
            const moves = localCarry
                ? [...localCarry.moves]
                : await getDefaultMoveset(mission.client, level);
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                spriteInfo.spriteId,
                mission.client,
                { animations: animationsForMoves(moves) },
            );
            if (this.entityGrid !== grid) return;
            if (!manager && (!multiplayer || (guarding && carried))) {
                unplaced();
                continue;
            }

            // The floor-scoped reset, except across a switch (`statsAfterRebuild`).
            const stats = localCarry
                ? statsAfterRebuild(localCarry)
                : createEntityStats(mission.client, level);
            if (sharedCarry) {
                stats.maxHp = sharedCarry.maxHp;
                stats.hp = Math.max(1, Math.min(sharedCarry.maxHp, sharedCarry.hp));
            }
            // The party's shared state keeps it (`bodilessEscorts`).
            const leaveBodiless = () => void (this.bodilessEscorts ??= []).push({
                escortId,
                missionId: mission.id,
                species: mission.client,
                level,
                pos: { ...pos },
                dir: sharedCarry?.dir ?? 'down',
                hp: stats.hp,
                maxHp: stats.maxHp,
            });
            if (!manager) {
                leaveBodiless();
                continue;
            }

            const driver = new PMDAnimationDriver(this, manager);
            const escort = new EnemyEntity(
                escortId,
                mission.client,
                spriteInfo.spriteId,
                pos,
                this,
                driver,
                stats,
                moves,
            );
            escort.isAlly = true;
            if (sharedCarry?.dir) escort.direction = sharedCarry.dir as Direction8;
            putInHand(escort, localCarry?.held);
            if (localCarry?.board) this.restoreBoardState(escort, localCarry.board);
            // The tile was free before the load above; a body it is refused
            // now would be on no list, and nothing would ever take it down.
            if (!grid.claim(escort)) {
                escort.destroy();
                if (!multiplayer || (guarding && carried)) unplaced();
                else leaveBodiless();
                continue;
            }
            this.heldBack?.delete(escortId);
            if (!localCarry && !sharedCarry && !guarding) {
                this.dungeonTurnStore.addMessage('dungeon.log.mission.escort-start', {
                    name: mission.client,
                    floor: this.missionFloor(mission),
                });
            }
        }
    }

    /**
     * A party escort's tile on this floor: beside the party's seeded spawn,
     * off every party member's spawn tile (`escortSpawnTile`), the same tile
     * on every client. With all the ground joined to the spawn taken, it is
     * the closest free ground anywhere on the floor, by a fixed scan, so
     * still the same tile on every client: a party has no way to agree that
     * its escort waits outside. A floor built without a seeded spawn (none
     * today) falls back to the solo rule, beside our own leader.
     */
    private partyEscortTile(taken: ReadonlySet<string>): GridPosition | null {
        const seed = this.mpSeededSpawn;
        const grid = this.entityGrid;
        if (!seed || !grid) {
            return this.playerAdapter ? this.freeTileNear(this.playerAdapter.position) : null;
        }
        const party = [...this.mpSpawnAssignments(seed.x, seed.y).values()];
        const ground = this.ringWalkable();
        const free = (x: number, y: number) => !taken.has(`${x},${y}`) && !grid.getAt({ x, y });
        return escortSpawnTile(seed, party, ground, free) ?? nearestStandableTile(
            seed,
            (x, y) => ground(x, y) && free(x, y) && !party.some(at => at.x === x && at.y === y),
            Math.max(DungeonConfig.TILE.PATCHED.FLOOR_MAX_X, DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y),
        );
    }

    /**
     * A Reviver Seed stood a fainted escort back up (`TurnEngine.onAllyRevived`;
     * owner 2026-12-06: a revived client counts as alive and comes along).
     * The faint was already said ("the mission failed for this run") and, in
     * a party, already ordered as `escortDefeated` before the seed question
     * was answered, so both are taken back here. Solo needs nothing more: a
     * living escort is in the next floor's `allyCarry`. A party carries
     * through the shared ledger, so the host orders the revive for it and
     * for every teammate's copy. Only the host's engine simulates the escort
     * (a puppet's copy is replayed), so a puppet never gets here for one.
     */
    private escortRevived(ally: DungeonEntity): void {
        if (!ally.id.startsWith('escort-')) return;
        // The same channel as the faint's line, so it can never print first.
        this.turnEngine?.addLocalMessage('dungeon.log.mission.escort-revived');
        if (this.session.isActive() && this.floorSync.isHosting()) {
            this.floorSync.hostReviveEscort(ally.id, ally.stats.hp);
        }
        // A bodyguard job's client felled by the blow that felled its
        // attacker: on its feet again, it has nothing left to be guarded from.
        const missionId = ally.id.slice('escort-'.length);
        DungeonScene.jobs(this).escortRose(missionId);
        if (this.guardJob(missionId) && this.floorObjectiveIds.has(missionId) && !this.attackerStands(missionId)) {
            this.attackerDown(missionId);
        }
    }

    /**
     * A story guest (`story-guests.ts`): Chime on Northern Range while
     * Latios is due, Tyranitar on the Paths and down the Chasm. The escort path without a mission: fresh on floor 1
     * with its join lines, then carried by the solo ally carry; one that
     * fainted is not respawned.
     */
    private async spawnStoryGuest(
        floor: number,
        opts: { bossFloor?: boolean; sameFloor?: boolean } = {},
    ): Promise<void> {
        if (!this.entityGrid || !this.playerAdapter) return;
        if (this.run.isStoryRun?.() || this.run.isDojo()) return;
        const dungeonId = this.run.dungeon()?.id;
        const due = new Set<string>();
        for (const guest of STORY_GUESTS) {
            if (guest.dungeonId === dungeonId && (await this.storyDirector.dueBeat(guest.beat))) due.add(guest.beat);
        }
        const solo = !this.session.isActive() && this.mayFieldLocalAllies();
        const pick = storyGuestFor({
            dungeonId,
            floor,
            bossFloor: opts.bossFloor,
            solo,
            beatDue: beat => due.has(beat),
            carried: id => this.allyCarry.has(id) || this.heldBack?.has(id) === true,
        });
        if (!solo) {
            // A party opened with a guest along: it walks solo runs only.
            for (const guest of STORY_GUESTS) {
                const came = this.allyCarry.delete(guest.id);
                const waited = this.heldBack?.delete(guest.id) === true;
                if (came || waited) this.sayWentHome(guest.species);
            }
        }
        if (!pick || !this.entityGrid || !this.playerAdapter) return;
        const { guest } = pick;
        const grid = this.entityGrid;
        const carry = this.allyCarry.get(guest.id);
        // Held back since the floor it was to join on, it joins now.
        const joins = pick.mode === 'join' || !carry;
        const holdBack = () => this.holdBack(guest.id, { name: guest.species, carry }, opts.sameFloor === true);
        const stood = carry?.board?.position;
        const pos = stood && !this.entityGrid.getAt(stood)
            ? { ...stood }
            : this.freeTileNear(this.playerAdapter.position);
        if (!pos) {
            holdBack();
            return;
        }
        const spriteInfo = getPMDSpriteInfo(guest.species);
        const level =
            carry?.stats.level ??
            Math.max(1, this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber()) - guest.levelsUnder);
        const moves = carry ? [...carry.moves] : await getDefaultMoveset(guest.species, level);
        // Its moves' set and every one-shot its scenes play (`storyGuestAnimations`).
        const manager = await this.pokemonLoader.loadPokemon(this, spriteInfo.spriteId, guest.species, {
            animations: storyGuestLoadAnimations(guest, moves),
        });
        if (this.entityGrid !== grid) return;
        if (!manager) {
            holdBack();
            return;
        }
        const stats = carry ? statsAfterRebuild(carry) : createEntityStats(guest.species, level);
        const entity = new EnemyEntity(
            guest.id,
            guest.species,
            spriteInfo.spriteId,
            pos,
            this,
            new PMDAnimationDriver(this, manager),
            stats,
            moves,
        );
        entity.isAlly = true;
        putInHand(entity, carry?.held);
        if (carry?.board) this.restoreBoardState(entity, carry.board);
        grid.add(entity);
        this.heldBack?.delete(guest.id);
        // Its own move links (doc 30 §1.6), across the stairs or a park.
        if (carry?.moveLinks) this.turnEngine?.setMoveLinks(entity.id, normalizeMoveLinks(moves, carry.moveLinks));
        // Its heal is a floor's, and a switch is no new floor: it healed the
        // whole party again on every one.
        if (opts.sameFloor) return;
        if (!joins && guest.support?.kind === 'heal-per-floor') {
            await this.storyGuestHeal(guest);
            return;
        }
        if (!joins) return;
        await this.saveService.setStoryFlag(guest.flag);
        // The join lines wait for the floor to finish building (never
        // stall a floor build on a dialog the player has to advance).
        this.playStoryGuestSceneSoon(guest, guest.joinLines);
    }

    /**
     * A story guest's scene is due or playing on this floor: the floor is not
     * yet the leader's (`floorLiveForDebug`), so a story-browser jump waits it
     * out on floor 1 as a player would, rather than carrying Chime's "Wait for
     * me!" down into the Keeper's room.
     */
    private storyGuestScenePending = false;

    /** A guest scene, played once the floor has finished building. */
    private playStoryGuestSceneSoon(guest: StoryGuestDef, beats: readonly StoryGuestBeat[]): void {
        this.storyGuestScenePending = true;
        this.time.delayedCall(700, () => {
            if (!this.scene.isActive()) {
                this.storyGuestScenePending = false;
                return;
            }
            void this.sayStoryGuestLines(guest, beats)
                .catch(this.crashReports.reportRejection('dungeon/story-guest'))
                .finally(() => {
                    this.storyGuestScenePending = false;
                });
        });
    }

    /**
     * A healing guest (Jirachi, doc 68 A2-4c) wakes on each new floor and
     * heals the team to full; the first time, it says so (once a run).
     */
    private readonly storyGuestHealed = new Set<string>();

    private async storyGuestHeal(guest: StoryGuestDef): Promise<void> {
        const support = guest.support;
        if (!support || !this.playerAdapter || !this.entityGrid) return;
        const party = [this.playerAdapter, ...this.entityGrid.getAllAllies()];
        for (const member of party) {
            const amount = member.stats.maxHp - member.stats.hp;
            if (member.stats.hp <= 0 || amount <= 0) continue;
            member.stats.hp = member.stats.maxHp;
            this.dungeonTurnStore.addMessage('dungeon.log.combat.recovered', { name: entityName(member), amount });
        }
        if (this.storyGuestHealed.has(guest.id)) return;
        this.storyGuestHealed.add(guest.id);
        this.playStoryGuestSceneSoon(guest, support.firstHeal);
    }

    /**
     * A guest scene (`story-guest-staging.ts`): its lines in story boxes, and
     * the directions between them on the live floor. It stops once the
     * floor it began on is gone.
     */
    private async sayStoryGuestLines(guest: StoryGuestDef, beats: readonly StoryGuestBeat[]): Promise<void> {
        const script = await this.buildDungeonStoryScript();
        const speaker = script.as({ species: guest.species, dexNo: guest.dexNo, name: guest.name });
        const player = this.player;
        const floor = this.dungeonTurnStore.floorNumber();
        const live = () => this.scene.isActive() && this.player === player && this.dungeonTurnStore.floorNumber() === floor;
        if (!live()) return;
        const held = this.cutsceneActive;
        await playStoryGuestBeats(beats, {
            stage: this.storyGuestStage(guest),
            live,
            holdInput: on => {
                this.cutsceneActive = on || held;
            },
            say: async joinLines => {
                const lines = joinLines.map(line =>
                    line.who === 'guest'
                        ? speaker(line.key, line.emotion)
                        : line.who === 'partner'
                          ? script.partner(line.key, line.emotion)
                          : script.hero(line.key, line.emotion),
                );
                const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
                    data: { lines },
                    disableClose: true,
                    ...STORY_DIALOG_BACKDROP,
                });
                await firstValueFrom(ref.closed);
            },
        });
    }

    /** The live floor as a guest scene stages it: the floor encounters' stage, the guest's own body, and a sparkle. */
    private storyGuestStage(guest: StoryGuestDef): StoryGuestStage | null {
        const stage = this.floorEncounterStage();
        if (!stage) return null;
        const sparkles = new CutsceneDirector(this);
        return {
            hero: () => stage.hero(),
            partner: () => stage.partner(),
            guest: () => {
                const ally = this.entityGrid?.getAllAllies().find(a => a.id === guest.id && a.stats.hp > 0) as EnemyEntity | undefined;
                return ally && typeof ally.cinematicTarget === 'function' ? liveEntityBody(ally) : null;
            },
            director: stage.director,
            camera: () => stage.camera(),
            reducedMotion: () => stage.reducedMotion(),
            reframe: () => stage.reframe(),
            followCenter: () => stage.followCenter?.() ?? null,
            sparkle: at => sparkles.sparkle(at),
        };
    }

    /**
     * MP spawn separation (players can't share a tile): every client ranks
     * the party by peer id and takes its rank-th tile in a deterministic BFS
     * ring around the seeded spawn — no coordination needed, every client
     * computes the same assignment from the same inputs.
     */
    private resolveMpSpawn(x: number, y: number): { x: number; y: number } {
        if (!this.session.isActive()) return { x, y };
        return this.mpSpawnAssignments(x, y).get(this.session.selfId) ?? { x, y };
    }

    /**
     * Deterministic spawn tile for EVERY party member: rank the party by
     * sorted peer id; rank 0 takes the seeded tile, rank k takes the k-th
     * tile of a fixed-order BFS ring around it. Identical on all clients,
     * so it also seeds the round roster with expected peer positions.
     *
     * Authored rooms override the ring with their own formation: the dojo
     * mat by seat, the boss arena by `partySpawns` (rank 0 keeps
     * `playerSpawn`, so a solo entry lands exactly where it always did).
     */
    private mpSpawnAssignments(x: number, y: number): Map<string, { x: number; y: number }> {
        // The run's entrants, not the party (doc 50 §7a.5) — except on the
        // floor the party sets off onto, where nobody knows yet who is
        // coming (`spawnRankIds` says why).
        const ids = spawnRankIds(this.session.selfId, this.session.peers(), this.openingFloor);
        const data = this.dungeonRenderer.getDataManager();
        const spar = this.run.sparring();
        const arena = this.dojoArena;
        const bossArena = this.bossArena;
        if (!spar && bossArena && this.run.onBossFloor()) {
            return assignArenaSlots(ids, bossArena.partySpawns, spawnRingWalkable(data));
        }
        if (spar && arena) {
            const assignments = new Map<string, { x: number; y: number }>();
            const sideSize = spar.ruleset.mode === '2v2' ? 2 : 1;
            spar.seats.forEach((id, index) => {
                const side = Math.floor(index / sideSize) % 2;
                const slot = Math.floor(index / (sideSize * 2)) * sideSize + index % sideSize;
                const spawns = side === 0 ? arena.westSpawns : arena.eastSpawns;
                assignments.set(id, { ...spawns[slot] });
            });
            const occupied = new Set([...assignments.values()].map(pos => `${pos.x},${pos.y}`));
            const spectators = assignSpawnTiles(
                ids.filter(id => !assignments.has(id)),
                { x: Math.floor(arena.width / 2), y: 1 },
                (tx, ty) => isGroundAt(data, tx, ty) && !occupied.has(`${tx},${ty}`),
            );
            return new Map([...assignments, ...spectators]);
        }
        // A mini boss's arena: nobody starts between the party and the boss
        const ground = this.ringWalkable();
        const entrance = this.miniArena()?.spawn.y ?? 0;
        return assignSpawnTiles(ids, { x, y }, (tx, ty) => ty >= entrance && ground(tx, ty));
    }

    /**
     * What a spawn ring may stand on: ground of the built floor, never water,
     * lava or a chasm (`spawnRingWalkable`, `lib/party-tiles.ts`, says why
     * it is the same for every member).
     */
    private ringWalkable(): (x: number, y: number) => boolean {
        return spawnRingWalkable(this.dungeonRenderer.getDataManager());
    }

    /**
     * Tiles for the foes a Pit rest floor left to this one (`pitFoeScale`,
     * `extraFoeSites`): none on any other floor. Off the floor seed and the
     * seeded entrance, so every client of a party stands them on the same.
     */
    private restFloorFoeTiles(tiles: Tile[][]): GridPosition[] {
        const floor = this.dungeonTurnStore.floorNumber();
        const scale = this.run.foeScaleOn?.(floor) ?? 1;
        if (scale <= 1 || !this.mpSeededSpawn) return [];
        return extraFoeSites(tiles, this.run.floorSeed(floor), this.mpSeededSpawn, scale);
    }

    /**
     * The spawn slots a party floor's opening roster skips — the seeded tile
     * and a full party's ring around it (`reservedSpawnTiles`), the same set
     * on every client whoever has arrived, so every client names and rolls
     * the same enemies (doc 51 §3 A). Every floor build sets `mpSeededSpawn`
     * before `initTurnSystem`, the cold join and the Pit resume included.
     *
     * Undefined solo, where the spawner keeps its occupancy filter. "Party"
     * is the local-ally door's answer (`mayFieldLocalAllies`), latch and all:
     * the two must agree on what a party floor is.
     */
    private partySpawnReservation(): ReadonlySet<string> | undefined {
        if (this.mayFieldLocalAllies() || !this.mpSeededSpawn) return undefined;
        return reservedSpawnTiles(this.mpSeededSpawn, this.ringWalkable());
    }

    /**
     * Deterministic walkable, feature-free tile away from the SEEDED spawn.
     * Seeded rng + shared anchors only (no per-client entity probe, no
     * local player position): with the shared mission list, every party
     * client picks the IDENTICAL tile for each objective (doc 10 §2) —
     * Math.random here was why teammates never saw each other's outlaws.
     */
    /** `pickMissionTile` on this floor: ground the team can walk to from the stairs. */
    private findFreeMissionTile(reserved?: ReadonlySet<string>): GridPosition | null {
        return pickMissionTile({ ...this.missionFloorTiles(), reserved });
    }

    /** This floor as a job's staging reads it: the same on every client. */
    private missionFloorTiles(): Omit<MissionTileFloor, 'reserved'> {
        return {
            tiles: this.last(this.dungeonGenerationResult.generationSteps)!.dungeon_data.list_tiles,
            anchor: this.mpSeededSpawn ?? this.playerAdapter?.position ?? { x: 0, y: 0 },
            stairs: this.dungeonState.getStairLocations(),
            tileState: (x, y) => this.dungeonState.getTileStateAt(x, y),
        };
    }

    /**
     * Level-5 pit copy of a roster entry (`pitCopyOf` in
     * `progression/run-copy.ts`): the player's own moves and links when the
     * species could know every one of them by level 5 (the relearner's stock,
     * owner 2026-12-19), else a fresh level-5 moveset with no links; or a
     * parked run's copy with the links it made in the run.
     */
    private pitCopyOf(entry: PmdRosterEntry): Promise<PmdRosterEntry> {
        const parked = this.pitResumeParty?.find(m => m.rosterId === entry.id);
        return makePitCopy(entry, parked, getDefaultMoveset, PIT_ENTRY_LEVEL, relearnableMoves);
    }

    /**
     * The Pit's leader: a resumed run's own, first in its snapshot, even
     * when another leads in town now (`pausedPitTeam`); on a fresh run a
     * copy of `entry`, the town's leader. A resumed team holds what its
     * members hold in town now (`handsAtResume`), and it is read here for
     * all of them.
     */
    private async pitLeaderOf(entry: PmdRosterEntry): Promise<PmdRosterEntry> {
        const parked = this.pitResumeParty;
        if (!parked?.length) return this.pitCopyOf(entry);
        const visit = this.sceneVisit;
        const roster = await this.saveService.getRoster();
        const team = handsAtResume(withMemberIds(parked, id => DungeonScene.presentId(this, id)), roster);
        // The partners and the entry save read it from here (not once another visit has its own)
        if (this.sceneVisit === visit) this.pitResumeParty = team;
        return this.pitCopyOf(pausedPitTeam(team, roster)[0]);
    }

    /**
     * A seeded run's leader (doc 87 §4.1, `seeded-run.ts`): a Weekly Trial's
     * preset leader, whoever leads at home, or the Daily Descent's copy of
     * your own leader at `BALANCE.seededRunEntryLevel`.
     */
    private async seededLeaderOf(entry: PmdRosterEntry): Promise<PmdRosterEntry> {
        const run = this.run.seededRun();
        // A resumed attempt (SR-3): the checkpoint's leader, first in its team.
        const parkedLeader = this.pitResumeParty?.[0];
        if (run && isSeededWeek(run)) {
            const parked = parkedLeader?.rosterId === seededPresetId(0) ? parkedLeader : undefined;
            return seededPresetEntry(run.preset.team[0], 0, parked);
        }
        // The daily's leader is the one the attempt began with, even when
        // another leads at home now; gone from the roster, today's leader.
        let own = entry;
        if (parkedLeader && parkedLeader.rosterId !== entry.id) {
            const roster = await this.saveService.getRoster();
            own = roster.find(member => member.id === DungeonScene.presentId(this, parkedLeader.rosterId)) ?? entry;
        }
        const parked = this.pitResumeParty?.find(member => member.rosterId === own.id);
        return seededCopyOf(own, getDefaultMoveset, parked);
    }

    /**
     * A seeded run's partners: the week's preset ones, or copies of `own`.
     * A resumed attempt (SR-3) brings back the partners its checkpoint
     * holds and no others, as they stood: one who fainted before it sits
     * out, and the daily's are the attempt's own, whoever partners at home
     * now.
     */
    private async seededPartners(own: PmdRosterEntry[]): Promise<PmdRosterEntry[]> {
        const run = this.run.seededRun();
        const parked = this.pitResumeParty;
        if (run && isSeededWeek(run)) {
            return run.preset.team
                .slice(1)
                .map((member, i) => ({ member, slot: i + 1 }))
                .filter(({ slot }) => !parked || parked.some(p => p.rosterId === seededPresetId(slot)))
                .map(({ member, slot }) =>
                    seededPresetEntry(member, slot, parked?.find(p => p.rosterId === seededPresetId(slot))),
                );
        }
        if (!parked) return Promise.all(own.map(member => seededCopyOf(member, getDefaultMoveset)));
        const roster = await this.saveService.getRoster();
        const team = withMemberIds(parked, id => DungeonScene.presentId(this, id));
        const leaderId = team[0]?.rosterId;
        const partners = team
            .filter(member => member.rosterId !== leaderId)
            .flatMap(member => {
                const entry = roster.find(row => row.id === member.rosterId);
                return entry ? [{ entry, member }] : [];
            });
        return Promise.all(partners.map(({ entry, member }) => seededCopyOf(entry, getDefaultMoveset, member)));
    }

    /**
     * Write the floor just reached into the seeded attempt's record (SR-3,
     * `TownRecordsService.checkpointSeededAttempt`): the floor, the bag and
     * vitals as they stood on arrival, the copies' levels and moves, the
     * turns and the time. Read before the first await: the floor can go.
     */
    private async checkpointSeededAttempt(): Promise<void> {
        const run = this.run.seededRun();
        if (!run) return;
        const checkpoint: SeededCheckpoint = {
            floor: this.dungeonTurnStore.floorNumber(),
            belly: this.dungeonTurnStore.belly(),
            inventory: this.dungeonTurnStore
                .inventory()
                .map(stack => ({ itemKey: stack.itemKey, count: stack.count, ...(stack.sticky ? { sticky: true } : {}) })),
            party: this.snapshotPartyVitals(),
            team: this.snapshotPitParty(),
            turnCount: this.dungeonTurnStore.turnNumber(),
            maxBellyRaise: this.dungeonTurnStore.maxBellyRaise(),
            money: this.dungeonTurnStore.runMoney(),
        };
        await this.townRecords.checkpointSeededAttempt(run.mode, run.key, checkpoint, this.run.seededElapsedMs());
    }

    /**
     * A dojo entrant: a COPY of a roster member, clamped to the ruleset's
     * level cap (`null` = the open mat, nothing clamped). Under the cap
     * nothing changes but the object identity; over it, the copy drops to
     * the cap and keeps everything else it is — its own four moves above
     * all, because what the mat measures is the team you built.
     * The copy is thrown away at the door; `persistLeader` is gated.
     *
     * The rule itself lives in `dojo/level-sync.ts`, because the briefing
     * the player reads before stepping onto the mat is derived from the
     * SAME function — a preview that can drift from the party it previews
     * would teach a rule the bout then breaks.
     */
    private dojoCopyOf(entry: PmdRosterEntry, levelCap: number | null): PmdRosterEntry {
        return applyLevelSync(entry, levelCap);
    }

    /**
     * This run's first-clear cap (doc 02 §3.1), from THIS client's own clear
     * record and, in a party, the host's (owner, 2026-10-05). A host on a
     * first clear caps everyone — a veteran following a newcomer host enters
     * capped too, as the run start's `hostFirstClear` said. A host who HAS
     * cleared it leaves each member to their own record, so a veteran host
     * helping a newcomer plays uncapped and the newcomer does not. The floor
     * host sees a capped body through presence like any other stat.
     */
    private async resolveFirstClearCap(): Promise<number | null> {
        const def = this.run.dungeon();
        if (!def) return null;
        let cleared: boolean;
        try {
            await this.progress.whenLoaded();
            cleared = this.progress.isCleared(def.id);
        } catch {
            // No record to read is no record of a clear — but refusing to
            // enter over it would be worse than an uncapped run, so it reads
            // as cleared. The host's word does not need our record.
            cleared = true;
        }
        return firstClearLevelCap(def, {
            kind: this.run.capRunKind(),
            cleared,
            hostFirstClear: this.run.hostFirstClear(),
        });
    }

    /**
     * The bout's authored team, on the mat's EAST spawn slots — the mirror
     * of the entrant's west ones, which is the whole fairness promise of
     * dojo-arena-builder made concrete. Opponents are ordinary enemies (not
     * bosses): no HP multiplier, no boss AI, no shiny roll. A dojo teaches
     * the game's real numbers or it teaches nothing.
     */
    private async spawnDojoOpponents(bout: DojoBout): Promise<EnemyEntity[]> {
        const arena = this.dojoArena;
        if (!arena || !this.entityGrid) return [];
        // null on the open mat: the cast then fights at its authored levels,
        // which is what the ladder's numbers were written to be anyway.
        const levelCap = this.run.dojoLevelCap();

        const opponents: EnemyEntity[] = [];
        for (let i = 0; i < bout.team.length; i++) {
            const member = bout.team[i];
            const slot = arena.eastSpawns[i % arena.eastSpawns.length];
            const sprite = getPMDSpriteInfo(member.species);

            const level = levelCap === null ? member.level : Math.min(member.level, levelCap);
            // The bout's authored moveset (or the species default) names the
            // animation set, so it is resolved before the sprite loads.
            const moves = member.moves
                ? [...member.moves]
                : await getDefaultMoveset(member.species, level);
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                sprite.spriteId,
                member.species,
                { animations: animationsForMoves(moves) },
            );
            if (!manager) continue;

            const driver = new PMDAnimationDriver(this, manager);
            const opponent = new EnemyEntity(
                `dojo-${bout.id}-${i}`,
                member.species,
                sprite.spriteId,
                { ...slot },
                this,
                driver,
                createEntityStats(member.species, level),
                moves,
            );
            opponent.direction = 'left';
            this.entityGrid.add(opponent);
            opponents.push(opponent);
        }
        return opponents;
    }

    /**
     * Auto-save checkpoint (doc 09 §1): party level/xp/moves/pp back to the
     * roster.
     *
     * Every value is read BEFORE the first write is awaited. The floor
     * advance calls this unawaited and tears the board down on its next line
     * (`cleanupTurnSystem`), so an ally read after the leader's write found
     * no grid and was never written: an ally's levels, XP and moves from a
     * floor reached the roster only if it was still standing at the run's end.
     */
    private async persistLeader(owned?: () => boolean): Promise<void> {
        if (owned && !owned()) return;
        // Move rank points bank wherever experience does, the Pit's too
        // (doc 87 §4, §5). Taken before the first await, so the quicksave
        // that follows a Rest or a floor advance never carries them again.
        const rankBank = DungeonScene.bankMoveRanks(this);
        // Pit runs never write progression back (level-5 copies, pit-config)
        if (this.run.isPit()) return rankBank ?? undefined;
        // A seeded run takes no levels home (doc 87 §4.1): its team is
        // synced copies or a week's preset, and has no ledger to bank.
        if (this.run.isSeeded?.()) return rankBank ?? undefined;
        // Dojo bouts never write progression back either (dojo-config), and
        // for a stronger reason: the entrant IS a discarded copy, so a write
        // here would push a level-capped stat block over the real member.
        if (this.run.isDojo()) return;
        const writes: [string, RosterPatch][] = [];
        if (this.leaderEntry && this.playerAdapter) {
            const pp = this.turnEngine?.getPpSnapshot(this.playerAdapter.id);
            // Links are edited from the ground menu mid-run (doc 30 §1.6), so
            // they persist alongside the moves they belong to — a chain the
            // player arranged on B2F is still arranged next time they enter.
            const moveLinks = this.turnEngine?.getMoveLinks();
            writes.push([this.leaderEntry.id, {
                // `bankedLevel`, never `stats.level`: a first-clear-capped
                // body fights at the cap, and the roster keeps its REAL level
                // plus whatever XP it banked (doc 02 §3.1).
                level: bankedLevel(this.playerAdapter.stats),
                xp: this.playerAdapter.stats.xp ?? 0,
                moves: [...this.playerAdapter.moves],
                ...(pp ? { pp } : {}),
                ...(moveLinks ? { moveLinks } : {}),
            }]);
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            if (!this.allyRoster.has(ally.id)) continue;
            const pp = this.turnEngine?.getPpSnapshot(ally.id);
            // A partner's links are its own and edited the same way
            const moveLinks = this.turnEngine?.getMoveLinks(ally.id);
            writes.push([memberIdOf(this.allyRoster, ally.id), {
                level: bankedLevel(ally.stats),
                xp: ally.stats.xp ?? 0,
                moves: [...ally.moves],
                ...(pp ? { pp } : {}),
                ...(moveLinks ? { moveLinks } : {}),
            }]);
        }
        for (const [id, patch] of writes) {
            if (owned && !owned()) return;
            await (owned
                ? this.saveService.updateRosterEntry(id, patch, owned)
                : this.saveService.updateRosterEntry(id, patch));
        }
        if (rankBank) await rankBank;
    }

    // Move ranks (doc 87 §4, §5). Static, as `teamItemHolders` is, so the
    // scene doubles the specs drive `persistLeader` and the ally spawn with
    // need none of it: a double with no run holds no ledger.

    /** The run's move rank ledger, or null (no run, a dojo bout, a spar). */
    private static moveRankLedger(scene: DungeonScene): MoveRankLedger | null {
        return scene.run?.moveRankLedger?.() ?? null;
    }

    /**
     * Read the team's banked move rank points into the run's ledger, once a
     * run. A read that fails is reported, and the run goes on at rank 1
     * rather than not at all.
     */
    private static async loadMoveRanks(scene: DungeonScene): Promise<void> {
        const ledger = DungeonScene.moveRankLedger(scene);
        if (!ledger || ledger.loaded) return;
        try {
            ledger.loadBanked(await scene.saveService.moveRankPoints());
        } catch (error) {
            scene.crashReports.reportRejection('dungeon/load-move-ranks')(error);
        }
    }

    /** The team's move ranks for a roster body; undefined in a dojo bout or a spar. */
    private static teamMoveRanks(scene: DungeonScene): Readonly<Record<string, number>> | undefined {
        return DungeonScene.moveRankLedger(scene)?.ranks();
    }

    /**
     * Fold the run's unbanked move rank points into the profile. The points
     * leave the ledger at once (`takeUnbanked`); a write that fails puts
     * them back, unbanked, so the next bank or quicksave carries them, and
     * is reported. Never rejects. Null, and no promise at all, when there
     * is nothing to bank, so a run that earned nothing saves on the same
     * beats as before.
     */
    private static bankMoveRanks(scene: DungeonScene): Promise<void> | null {
        const ledger = DungeonScene.moveRankLedger(scene);
        const taken = ledger?.takeUnbanked();
        if (!ledger || !taken) return null;
        return scene.saveService.bankMoveRankPoints(taken).catch((error: unknown) => {
            ledger.returnUnbanked(taken);
            scene.crashReports.reportRejection('dungeon/bank-move-ranks')(error);
        });
    }

    /**
     * The ground menu links or reorders a member's moves (the leader's with
     * no `memberId`), and what it changed is the roster's at once, as a
     * taught move is (`persistTaughtMove`). It used to wait for a checkpoint
     * (`persistLeader`), which reads the bodies on the board: a member that
     * fainted before the stairs lost its links and the Link Box spent on them
     * (player report 2026-12-24), and so did a reload mid-floor.
     */
    private arrangeMoves(memberId: string | undefined, arrange: (engine: TurnEngine, id: string) => void): void {
        const engine = this.turnEngine;
        const leader = this.playerAdapter;
        const id = memberId ?? leader?.id;
        const body = id === undefined ? undefined : engine?.getEntitiesById(id);
        if (!engine || !body) return;
        const arranged = () => JSON.stringify([body.moves, engine.getMoveLinks(body.id)]);
        const before = arranged();
        arrange(engine, body.id);
        if (arranged() === before) return;
        // The quick-attack binding follows slot 1, as on floor entry
        if (body === leader && this.player) this.player.defaultMoveName = body.moves[0] ?? 'Tackle';
        void this.persistTaughtMove(body).catch(this.crashReports.reportRejection('dungeon/persist-move-links'));
    }

    /**
     * A TM taught on the floor is the roster's at once (player report
     * 2026-12-04: "my Calm mind TM that i used didnt save"), written the way
     * the relearner and the town's item use write one: the moves, the links
     * normalized against them, and the live PP. It used to wait for a
     * checkpoint (`persistLeader`), so a reload mid-floor resumed the
     * floor-start quicksave without the move, and a partner's move reached
     * the roster only if the partner was still standing at the run's end.
     *
     * The run is then quicksaved, as Rest parks it: the parked bag no longer
     * holds the disc and the parked PP lines up with the new moveset. A
     * reload would otherwise resume a bag that still held the TM over a
     * roster that already knew its move.
     *
     * A dojo body is a copy and writes nothing (`persistLeader`). A Pit
     * body is a copy too, and writes what its roster member agreed to
     * before the disc went (`persistPitTaughtMove`).
     * Everything is read before the first await: the floor can go meanwhile.
     */
    private async persistTaughtMove(entity: DungeonEntity): Promise<void> {
        if (this.run.isDojo() || this.run.isSeeded?.()) return;
        if (this.run.isPit()) return this.persistPitTaughtMove(entity);
        const rosterId = this.rosterIdFor(entity.id);
        if (!rosterId) return;
        const moves = [...entity.moves];
        const pp = this.turnEngine?.getPpSnapshot(entity.id);
        // Every member's links are the engine's (they can be edited
        // mid-run), kept on their gaps by the in-place replace and trimmed
        // by `normalizeMoveLinks`, as the relearner does. The roster row's
        // stand in only when the floor has no engine.
        const links = this.turnEngine
            ? this.turnEngine.getMoveLinks(entity.id)
            : entity.id === this.playerAdapter?.id
              ? this.leaderEntry?.moveLinks
              : this.allyRoster.get(entity.id)?.moveLinks;
        await this.saveService.updateRosterEntry(rosterId, {
            moves,
            moveLinks: normalizeMoveLinks(moves, links),
            ...(pp ? { pp } : {}),
        });
        if (this.run.isActive() && !this.run.isTutorial?.()) await this.quicksaveRun();
    }

    /**
     * The keep-4 prompt (doc 03 §5) over `currentMoves`: the body's own, or
     * (`home`) the roster member's a Pit copy stands in for. Resolves with
     * the move to forget, or null to learn nothing.
     */
    private async promptMoveReplace(
        entity: DungeonEntity,
        newMove: string,
        currentMoves: readonly string[],
        home = false,
    ): Promise<string | null> {
        const ref = this.dialogService.open<
            MoveReplaceDialogComponent,
            MoveReplaceData,
            string | null
        >(MoveReplaceDialogComponent, {
            data: {
                // The dialog's words name the Pokémon: its nickname, else the species.
                speciesName: entityName(entity),
                newMove,
                currentMoves: [...currentMoves],
                ...(home ? { home } : {}),
            },
            // The role lives on the CDK container, not the frame
            role: 'alertdialog',
            disableClose: true,
        });
        const answer = () => firstValueFrom(ref.closed);
        // On a Pit floor the party waits for it (doc 97 §5.1).
        const forgotten = this.run.isPit?.()
            ? await this.moveWait().decide(answer, () => ref.close(null))
            : await answer();
        return forgotten ?? null;
    }

    /**
     * The roster's side of a TM taught to a Pit copy (player report
     * 2026-12-05: "TM Rock Slide vanished from Mudkip"). A Pit copy is
     * thrown away at the door and nothing writes it back (`persistLeader`),
     * so a disc spent on one used to teach the run and nothing else.
     *
     * Now the roster member the copy stands in for learns the move too, by
     * the town's rule (`teachMoveFromTm`): if it already knows the move, or
     * cannot learn it, nothing is asked; a free slot takes it; a full set
     * asks which of its OWN moves to forget, in the keep-4 prompt saying so
     * (`home`). Keeping them all keeps the disc too, since nothing has been
     * spent yet (false). The answer is staged here and written once the
     * disc is gone (`persistPitTaughtMove`).
     *
     * Outside the Pit this asks nothing: the body is the roster member
     * itself, or a dojo copy, which keeps nothing by design.
     */
    private async stageRosterTeach(entity: DungeonEntity, move: string): Promise<boolean> {
        if (!this.run.isPit()) return true;
        const rosterId = this.rosterIdFor(entity.id);
        if (!rosterId) return true;
        this.stagedRosterTeach.delete(rosterId);
        const home = (await this.saveService.getRoster()).find(entry => entry.id === DungeonScene.presentId(this, rosterId));
        if (!home) return true;
        const from = [...home.moves];
        const outcome = await teachMoveFromTm(
            { speciesName: home.species, moves: from },
            move,
            () => this.promptMoveReplace(entity, move, from, true),
        );
        if (outcome.kind === 'kept') return false;
        if (outcome.kind === 'learned') {
            this.stagedRosterTeach.set(DungeonScene.presentId(this, rosterId), { move, from, moves: outcome.moves, forgot: outcome.forgot });
        }
        return true;
    }

    /**
     * A TM taught a Pit copy, its disc spent: what `stageRosterTeach`
     * staged goes to the roster member the way the town's item use writes a
     * TM (the moves, the links kept on their gaps, the PP via `ppAfterTm`),
     * unless that member's moves changed in between. The run is then
     * quicksaved, as `persistTaughtMove` does, so a parked Pit run resumes
     * over the spent bag and the copy's new moveset.
     */
    private async persistPitTaughtMove(entity: DungeonEntity): Promise<void> {
        const name = who(entity);
        const rosterId = this.rosterIdFor(entity.id);
        const staged = rosterId ? this.stagedRosterTeach.get(rosterId) : undefined;
        if (rosterId) this.stagedRosterTeach.delete(rosterId);
        if (rosterId && staged) {
            const home = (await this.saveService.getRoster()).find(entry => entry.id === DungeonScene.presentId(this, rosterId));
            const unchanged = home !== undefined
                && home.moves.length === staged.from.length
                && home.moves.every((m, i) => m === staged.from[i]);
            if (home && unchanged) {
                const forgotIndex = staged.forgot ? home.moves.indexOf(staged.forgot) : -1;
                const pp = ppAfterTm(home.pp, forgotIndex, getPMDMove(staged.move).pp);
                await this.saveService.updateRosterEntry(rosterId, {
                    moves: staged.moves,
                    moveLinks: normalizeMoveLinks(staged.moves, home.moveLinks),
                    ...(pp ? { pp } : {}),
                });
                this.dungeonTurnStore.addMessage('dungeon.log.item.tm-kept-home', { name, move: staged.move });
            }
        }
        if (this.run.isActive()) await this.quicksaveRun();
    }

    /** Advance to the next floor (same tileset, new layout), or to the one a shortcut comes out on. */
    private async advanceFloor(): Promise<void> {
        // A scene already shut down has no camera to fade and no floor to
        // leave; one shut down (or restarted) during the fade is another
        // visit's from then on, so the advance stops there too.
        const visit = this.sceneVisit;
        this.openingFloor = false;
        // Before the teardown, which drops it
        const shortcutTo = this.takeShortcut();
        // Fade to black BEFORE tearing down, and stay black through the
        // rebuild — otherwise the new tilemap is visible while entities
        // are still loading (pop-in). Revealed after initTurnSystem.
        const faded = await this.fadeToBlack(prefersReducedMotion()
            ? BALANCE.floorEntryReducedFadeMs
            : BALANCE.floorEntryFadeOutMs);
        if (!faded || this.sceneVisit !== visit) return;
        this.pokemonLoader.beginStretch();

        void this.persistLeader().catch(
            this.crashReports.reportRejection('dungeon/persist-leader'),
        );
        this.handEscortToParty(true);
        this.floorSync.hostCarryEscorts();
        this.captureCarryOver();
        // Clean up turn system
        this.cleanupTurnSystem(true);
        // …which hands back what the party never heard of: the bag is final
        // now, so a client's box in it is off its floor (#7152).
        void DungeonScene.treasures(this).leftFloor();

        this.player?.destroy();

        // A detour keeps the floor NUMBER (the treasure room, the bazaar and
        // a sealed chamber all sit between floor N and floor N+1; none of
        // them IS floor N+1), so the store is not advanced for it and the
        // exit staircase then makes the ordinary N → N+1 step the run was
        // owed. Latched before the build, which consumes `detourPending`.
        const toSecretRoom = this.detourPending !== undefined;
        // Pit: the next floor may cross into a new 5-floor segment — the
        // run re-skins (tileset + spawn table) via pitAdvanceTo
        const floorLeft = this.dungeonTurnStore.floorNumber();
        const nextFloor = toSecretRoom ? floorLeft : shortcutTo ?? floorLeft + 1;
        if ((this.run.isPit() || this.run.isSeeded?.()) && !toSecretRoom) {
            // A seeded run re-skins the same way, by its own segment order.
            if (this.run.isSeeded?.()) this.run.seededAdvanceTo(nextFloor);
            else this.run.pitAdvanceTo(nextFloor);
            const segmentMap = this.run.dungeon()?.tileset;
            if (segmentMap && segmentMap !== this.currentMapName) {
                this.currentMapName = segmentMap;
                this.dungeonTurnStore.addMessage('dungeon.log.floor.pit-shift', {
                    dungeon: this.runDungeonName() ?? '',
                });
            }
        } else if (!toSecretRoom) {
            // A long dungeon's deeper section (#7034): the stairs into it
            // change the tileset. Compared with the floor being LEFT's own
            // tileset, not the one worn, so a floor on a stand-in does not
            // ask the CDN again for the tileset that just failed.
            const sectionMap = this.run.floorTileset(nextFloor);
            const leftMap = this.run.floorTileset(floorLeft);
            if (sectionMap && sectionMap !== leftMap) this.currentMapName = sectionMap;
        }

        this.beginFloorEntry(nextFloor);

        // Rebuild dungeon with same tileset (seeded by the NEXT floor number)
        try {
            await this.buildDungeon(this.currentMapName, nextFloor);
        } catch (error) {
            // The scene went while the floor loaded (Return to town): there
            // is no floor to arrive on.
            if (error instanceof SceneLoadCancelled) return;
            throw error;
        }

        // Advance floor in store — not for the detour (see `toSecretRoom`)
        if (!toSecretRoom) this.dungeonTurnStore.advanceFloor(nextFloor);
        // Before the new floor's quicksave, which parks it
        const skipped = nextFloor - floorLeft - 1;
        if (skipped > 0) this.run.noteShortcut(floorLeft, nextFloor);
        this.dungeonTurnStore.resetForNewFloor();

        // New spawn from new generation — refresh the MP ring around THIS
        // floor's seeded tile (stale floor-1 assignments stacked everyone on
        // one tile and same-tile arbitration teleported the loser)
        const seededSpawn = this.builtFloorSpawn();
        this.mpSeededSpawn = seededSpawn;
        const { x: spawnX, y: spawnY } = this.resolveMpSpawn(seededSpawn.x, seededSpawn.y);

        this.spawnLeader(spawnX, spawnY);
        this.followLeader();

        // Re-initialize turn system
        await this.initTurnSystem(spawnX, spawnY, false);
        // The way out of a side room leads back to the same wild Pokémon.
        if (!toSecretRoom && this.sceneVisit === visit) this.freeLeftSprites();

        if (this.tutorialMemoryLayout) await this.armTutorialMemoryRoom();
        this.announceFloorEntry();
        if (skipped > 0) {
            this.dungeonTurnStore.addMessage('dungeon.log.stairs.shortcut-landed', { floor: nextFloor, count: skipped });
        }
        // Not awaited: the read is bounded, and only ever costs time.
        void this.recheckRescueReward()
            .catch(this.crashReports.reportRejection('dungeon/rescue-reward-recheck'));
    }

    /**
     * At each stairs, re-read the run's claimed rescue and say ONCE when
     * another rescuer already took its reward item (a shared SOS, #6019).
     * The entrance asked the same before floor 1 (#6297,
     * `HubWorldScene.claimedRescueSeed`); the save upload cannot bring the
     * news mid-run, because it never runs during floor play
     * (`SyncService.armCheckpoint`).
     *
     * Only this device's accepted BOARD rescue in this dungeon that still
     * promises an item is read (`rescuesToRecheck`), and only when signed
     * in. When the answer says the reward is gone, the mission is rewritten
     * at once to points only, on the save and on the floor, so turn-in and
     * every later check (a stairs, the next entry) see no promised item:
     * that rewrite, whatever the player answers, is what makes it once per
     * rescue. An answer for a run that ended or changed is dropped. The
     * reward itself stays the server's call at turn-in (`rewardWon`); a
     * missed, failed or late read only costs time.
     */
    private async recheckRescueReward(): Promise<void> {
        if (!this.auth.isSignedIn() || !this.run.isActive()) return;
        const runId = this.run.runInstanceId();
        if (this.rescueRewardChecked?.runId !== runId) {
            this.rescueRewardChecked = { runId, gone: new Set() };
        }
        const checked = this.rescueRewardChecked;
        const dungeonId = this.run.dungeon()?.id;
        if (rescuesToRecheck(this.activeMissions, dungeonId, checked.gone).length === 0) return;
        const mine = await this.rescue.listMine();
        if (this.run.runInstanceId() !== runId || !this.requestLeaveRunOpen()) return;
        // Picked again on the answer: the floor's list as it stands now.
        for (const { entry, jobId } of rescuesToRecheck(this.activeMissions, dungeonId, checked.gone)) {
            const job = mine.find(candidate => candidate.id === jobId);
            if (!job || !rescueRewardGone(entry.mission, job)) continue;
            const mission = rescueJobToMission(job);
            entry.mission = mission;
            if (entry.doc) {
                entry.doc = { ...entry.doc, missionJson: mission as unknown as Record<string, unknown> };
            }
            checked.gone.add(mission.id);
            this.requestLeave.queue('reward-gone', mission.id);
            await this.saveService.refreshAcceptedMission(mission);
        }
    }

    /**
     * Lift the curtain over a staged floor. Resolves false when a scene
     * shutdown cancelled the title card's hold.
     *
     * Two curtains can be down here: the camera's alpha (zeroed in
     * `onCreate`) and the camera's fade effect, which `advanceFloor` leaves
     * holding black (`fadeToBlack`). A floor under the loading curtain (its
     * title card, or the plain curtain a dojo bout or the tutorial walked in
     * under) clears both when the curtain lifts. A floor without one (a
     * dojo bout's or the tutorial's next floor) has to lift the fade itself: the tutorial's memory room once restored
     * only the alpha, so it was built, walkable and drawn on the minimap,
     * under a black screen (owner playtest, 2026-10-17).
     */
    private async revealFloor(): Promise<boolean> {
        const camera = this.cameras.main;
        if (this.floorEntry.card()) {
            return this.floorEntry.reveal(() => {
                camera.fadeEffect.reset();
                camera.setAlpha(1);
            });
        }
        camera.setAlpha(1);
        const fade = camera.fadeEffect;
        // A fade-out still running or finished is what the stairs left
        // down; fade back in over the card's own fade time. A fade-in, or
        // no fade at all (a first entry), is left alone.
        if (fade.direction && (fade.isRunning || fade.isComplete)) {
            camera.fadeIn(prefersReducedMotion()
                ? BALANCE.floorEntryReducedFadeMs
                : BALANCE.floorEntryFadeInMs);
        }
        return true;
    }

    /** The run's dungeon by name in the player's language; null with no def (a dojo bout). */
    private runDungeonName(): string | null {
        const def = this.run.dungeon();
        return def ? dungeonName(this.nameText, def) : null;
    }

    /**
     * `recovery` is the entry build's way out (`entryRecovery`), passed only
     * by `onPreload`. Dojo bouts and the tutorial keep the handoff's plain
     * card (Main menu), whose Retry the handoff took back.
     */
    private beginFloorEntry(floor: number, recovery?: DungeonLoadRecoveryActions): void {
        // The last floor's sky stays behind with it.
        this.floorWeather.reset();
        if (this.run.isDojo() || this.run.isTutorial?.()) return;
        // A guest's story credit is its share of the run's floors (doc 68 §3.8).
        this.run.notePresentOnFloor?.(floor);
        this.floorEntry.begin(
            this.runDungeonName() ?? this.currentMapName,
            floor,
            this.run.dungeon()?.id,
            recovery,
        );
    }

    /**
     * Try again and Return to town for this visit's entry build (#6007): a
     * build that throws after the carry, or hangs past the time limit,
     * stalls the floor card with both instead of Main menu alone. Undefined
     * with no run to recover (free roam).
     */
    private entryRecovery(): DungeonLoadRecoveryActions | undefined {
        if (!this.run.isActive()) return undefined;
        return new DungeonLoadRecovery(this.loadEntryKind, DungeonScene.loadRecoveryHost(this)).actions();
    }

    /** What `DungeonLoadRecovery` reads and writes through. */
    private static loadRecoveryHost(scene: DungeonScene): DungeonLoadRecoveryHost {
        return {
            savedRunId: () => {
                const def = scene.run.dungeon();
                // A seeded run parks nothing, so it has no row to read back.
                if (scene.run.isSeeded?.()) return null;
                return def ? savedRunIdFor(scene.run, def) : null;
            },
            runSeed: () => scene.run.runSeed(),
            getRunState: id => scene.db.getRunState(id),
            settleBag: async (saved, rows) => scene.saveService.settleRunBag(saved, rows, {
                to: 'bag',
                round: await scene.saveService.runLootRound({ activityId: saved.dungeonId, runSeed: saved.runSeed, savedAt: saved.updatedAt }),
            }),
            settleCarry: () => scene.carriedBagCustody?.returnUnsaved() ?? Promise.resolve(),
            resumeSaved: state => scene.run.resumeSaved(state),
            restart: kind => {
                scene.retryEntryKind = kind;
                if (!scene.restartVisit({})) {
                    scene.retryEntryKind = undefined;
                    scene.floorEntry.fail();
                }
            },
            stallAgain: () => scene.floorEntry.fail(),
            endRun: () => scene.run.endRun(),
            toTown: () => scene.changeScene(),
            report: (where, error) => scene.crashReports.reportRejection(where)(error),
        };
    }

    /**
     * A check that throws `SceneLoadCancelled` once this visit is over (the
     * scene restarted or shut down since it was made): what a build calls
     * after each await so a superseded one ends quietly.
     */
    private visitCheck(): () => void {
        const visit = this.sceneVisit;
        return () => {
            if (this.sceneVisit !== visit) throw new SceneLoadCancelled();
        };
    }

    /**
     * Announce the ready floor once through the HUD message log.
     *
     * The floor number comes off `builtFloorNumber`, not the store: a floor
     * advance builds the layout BEFORE `advanceFloor()` moves the store on,
     * so reading the store here would card the floor you just left.
     *
     * A fresh floor also cannot inherit the last one's ambush, so the
     * Monster House flag is cleared on the same beat.
     */
    private announceFloorEntry(): void {
        this.monsterHouseAmbush = false;
        this.monsterHousePouring = false;
        // The party materialises in a column of white light (doc 30 §3.3).
        // Here rather than in advanceFloor because this is the ONE beat both
        // ways onto a floor share — the first entry (create) and every
        // staircase after it — and a column that only played on advances
        // would make walking into a dungeon the odd one out.
        this.playArrivalColumns();
        // A dojo bout is one mat, not a depth — nothing to announce.
        if (!(this.dojoArena || this.run.dojoBout() || this.run.isTutorial?.())) {
            EventBus.emit(AppEvents.FLOOR_CARD, {
                dungeonName: this.runDungeonName() ?? this.currentMapName,
                floor: this.builtFloorNumber,
            });
        }
        // After the floor's own line, so the log reads "Tiny Woods, B1F",
        // then what the leader can do on it. Not on a scripted tutorial
        // floor, whose every line is the lesson's.
        if (this.playerAdapter && !this.run.isTutorial?.()) this.giveMegaHint(this.playerAdapter);
        // A rest floor says so over the field too (doc 97 §2.1): the log's
        // line is a strip a player walking in may not read.
        if (this.onRestFloor()) this.dungeonTurnStore.showFloorBanner('story.dungeon.rest-floor.banner');
    }

    /**
     * The leader and every ally rise out of a `Column_White` on the tile
     * they landed on (doc 30 §3.3, A5).
     *
     * Only the leader's sprite takes the 0→1 fade: an `EnemyEntity` keeps
     * its sprite private (allies are EnemyEntities with `isAlly`), and
     * widening that for a cosmetic would be the wrong trade. The columns
     * land on their tiles either way, which is the part that says the party
     * arrived together.
     *
     * Remote-peer mirrors are deliberately skipped — `getAllAllies` filters
     * them — because a teammate materialising is THEIR client's event to
     * play, and it reaches us on the beam channel like every other peer VFX.
     */
    private playArrivalColumns(): void {
        const leaderTile = this.player?.currentGridPosition;
        if (leaderTile) {
            emitColumn('dungeon-entry', { at: leaderTile });
            fadeSpriteForColumn(this, this.player?.sprite, 'dungeon-entry');
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            if (ally.isRemotePeer) continue;
            emitColumn('dungeon-entry', { at: ally.position });
        }
    }

    /**
     * Awaitable fade-out; the black overlay persists until the next fadeIn.
     * False when there was no camera to fade: the scene is shut down
     * (PMD-ONLINE 7878969271), and a caller has no floor to leave.
     */
    private fadeToBlack(ms: number): Promise<boolean> {
        return new Promise(resolve => {
            const cam = this.cameras.main;
            if (!cam) {
                resolve(false);
                return;
            }
            // fadeOut() does NOT force-restart: if the previous floor's
            // fadeIn is still running (back-to-back stair hits), the call
            // is swallowed and the completion event never fires — reset
            // first, and back the event with a timer so a missed event can
            // never wedge the floor advance.
            cam.fadeEffect.reset();
            const fallback = setTimeout(() => resolve(true), ms + 250);
            cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
                clearTimeout(fallback);
                resolve(true);
            });
            cam.fadeOut(ms, 0, 0, 0);
        });
    }

    /**
     * Keyed say-pipeline for dungeon cutscenes, cast by `bossCutsceneCast`
     * from the party in this run — a swapped leader is who the boss cutscene
     * shows. Read from this client's own save, so in a shared boss room each
     * client casts its own leader.
     */
    private async buildDungeonStoryScript(): Promise<StoryScript> {
        const cast = await this.storyState.cast();
        const dexNo = this.leaderEntry?.dexNo ?? (parseInt(this.currentPokemonId, 10) || 1);
        const stand = {
            rosterId: this.leaderEntry?.id ?? 'leader',
            species: this.leaderEntry?.species ?? 'Pokémon',
            dexNo,
            name: this.leaderEntry?.species ?? 'You',
        };
        return new StoryScript(this.trans, bossCutsceneCast(cast, stand), await this.storyState.storyParams());
    }

    // ─── The descent's silence (doc 71 §8) ───

    /** The whole-view wash a story descent's deep floor wears (`descent-silence.ts`). */
    private descentWash?: GraypatchWash;

    /**
     * What this floor has lost to the descent: nothing on the Keeper's floor
     * (its own scene and music), off a story descent, or in another dungeon.
     * Local presentation only; a party's clients all hold the same descent.
     */
    private floorSilence(): DescentSilence {
        const def = this.run.dungeon();
        if (!def || !this.run.isActive() || this.run.onBossFloor()) return NO_DESCENT_SILENCE;
        return descentSilence(def.id, this.dungeonTurnStore.floorNumber(), !!this.run.descent());
    }

    /**
     * Put this floor's wash up, from its first frame, or take the last
     * floor's down. Built afresh each floor: a floor build may rebuild the
     * camera's filters, and a stale wash would hold filters nobody draws.
     */
    private applyDescentWash(bossFloor: boolean): void {
        this.descentWash?.destroy();
        this.descentWash = undefined;
        const silence = bossFloor ? NO_DESCENT_SILENCE : this.floorSilence();
        if (silence.wash <= 0) return;
        const wash = new GraypatchWash(this);
        this.descentWash = wash;
        void wash.wash(silence.wash, 0);
    }

    /**
     * The floor's own track, or none on a floor the descent has silenced.
     * Every return to the floor's music goes through here (a floor encounter
     * letting go of it, a Monster House calming down), so nothing brings
     * the track back on a silent floor.
     */
    private playFloorBgm(opts: PlayOptions): void {
        const def = this.run.dungeon();
        if (!def) return;
        if (!this.floorSilence().music) {
            if (this.musicService.current() !== null) void this.musicService.stop(BALANCE.descentMusicFadeMs);
            return;
        }
        const floorTileset = this.run.floorTileset(this.dungeonTurnStore.floorNumber());
        void this.musicService.play(bgmForFloor(def, floorTileset ?? def.tileset), opts);
    }

    // ─── Graypatch treatment (doc 15 A1-9 arena-tint fallback until P1.6) ───

    private graypatchArena?: GraypatchWash;

    /** A1-5 first-graypatch room controller (armed only on d3 f3, once). */
    private graypatch?: GraypatchRoom;
    /** The room the armed patch chose (`graypatchArmed`). */
    private graypatchPlacement: StoryObjectRoom | null = null;
    /** The room and tile the last floor encounter pick chose (`floorEncounterPlaced`). */
    private floorEncounterPlacement: (StoryObjectRoom & { tile: GridPosition }) | null = null;

    /** The floor's sky, drawn (doc 17). Built in onCreate, polled in update. */
    private weatherOverlay?: WeatherOverlayLayer;

    /**
     * The floor's darkness, drawn (doc 30 §1.3). Built per floor because its
     * render texture is sized to that floor; polled in the same update tick
     * as the weather, and a no-op on the 104 dungeons that ship undarkened.
     */
    private darknessLayer?: DarknessLayer;

    /**
     * Mount (or take down) the darkness mask for the floor just built. The
     * store already holds the level — this only decides whether there is a
     * texture to erase holes in.
     */
    /** The floor the live mask was sized for — `${w}x${h}`, or null. */
    private darknessBuiltFor: string | null = null;

    /**
     * Keep the mask in step with the store, per frame. Built lazily rather
     * than on floor build so the ONE thing that decides whether a floor is
     * dark is the store signal: a floor that becomes dark mid-run (the
     * owner's `__pmdTestApi.setFloorDarkness`, and whatever turns it on for
     * real later) mounts a mask without a floor rebuild, and a floor that
     * stops being dark takes its render texture down with it.
     */
    private syncDarknessLayer(): void {
        const terrain = this.dungeonTurnStore.terrainData();
        // Two ways to need a mask, and the second is about the POKÉMON rather
        // than the floor: Blinker (doc 30 §1.1, G4d) cuts the leader's sight
        // to one tile on a floor with no darkness at all, and Dropeye (the
        // Dropeye Seed, doc 06 §3.12) to the hallway box, so the mask has to
        // mount for either and come down again when it wears off
        // (`cutsSight`). Read off the leader's snapshot for the same reason
        // the minimap reads it there — the party sees what the leader sees,
        // so nobody else's blindness can mount one. Still a store signal
        // either way, which is what keeps "is there a mask" answerable
        // without a floor rebuild.
        const eyesCut = cutsSight(this.dungeonTurnStore.entities().find(e => e.isPlayer)?.statuses);
        const dark = eyesCut || this.dungeonTurnStore.floorDarkness() !== 'none';
        const size = terrain ? `${terrain.length}x${terrain[0]?.length ?? 0}` : null;

        if (!dark || !terrain || !size) {
            if (this.darknessLayer) {
                this.darknessLayer.destroy();
                this.darknessLayer = undefined;
                this.darknessBuiltFor = null;
            }
            return;
        }
        if (!this.darknessLayer || this.darknessBuiltFor !== size) {
            this.darknessLayer?.destroy();
            this.darknessLayer = new DarknessLayer({
                scene: this,
                width: terrain.length,
                height: terrain[0]?.length ?? 0,
            });
            this.darknessBuiltFor = size;
        }

        const player = this.player;
        if (!player) return;
        const viewer = player.currentGridPosition;
        this.darknessLayer.update(this.turnEngine?.visibleArea(viewer) ?? null, viewer);
    }

    /**
     * Arm the first-graypatch beat (doc 15 A1-5) when this floor is Mt.
     * Thunder B3F on a real run and the beat hasn't been seen. Purely local
     * presentation + a local beat — party members each meet their own.
     */
    /** The run and floor the last descent note was said for, so a rebuild never says it twice. */
    private descentNoted = '';

    /**
     * A story descent's Keeper floor says the stairs keep going, roped off,
     * and how far the story went; free play on a dungeon's halfway floor
     * says where the team is, and the King's Table feeds them (doc 68 §3.9,
     * doc 71 §1, `story-descents.config.ts`).
     */
    private sayDescentFloor(bossFloor: boolean): void {
        // Expeditions only, gated as the graypatch room is below: a raid
        // borrows a dungeon's id, and the pit, the dojo and the tutorial are
        // not the dungeon's own floors.
        if (!this.run.isActive() || this.run.isPit() || this.run.isRaid() || this.run.isSeeded?.() || this.run.isDojo() || this.run.isTutorial?.()) return;
        const def = this.run.dungeon();
        if (!def) return;
        const floor = this.dungeonTurnStore.floorNumber();
        const note = descentFloorNote(def, this.run.descent?.() ?? null, floor, bossFloor);
        if (!note) return;
        const noted = `${this.run.runInstanceId()}:${floor}`;
        if (this.descentNoted === noted) return;
        this.descentNoted = noted;
        this.dungeonTurnStore.addMessage(note.key, note.params);
        if (note.feast) this.dungeonTurnStore.restoreBelly(this.dungeonTurnStore.maxBelly());
    }

    private async maybeArmGraypatch(bossFloor: boolean, spawn: GridPosition): Promise<void> {
        // Took the stairs from inside the patch (it is the stairs' room): the
        // exit line and the beat still belong to this run, on the new floor
        // A floor encounter belongs to the floor it was staged on
        this.floorEncounter.clear();
        const leaving = this.graypatch;
        this.graypatch = undefined;
        this.sayDescentFloor(bossFloor);
        if (leaving?.inside) {
            leaving.leaveFloor().catch(this.crashReports.reportRejection('dungeon/graypatch-leave-floor'));
        } else {
            leaving?.destroy();
        }
        // Raids borrow a dungeon's id, so gate them out alongside the pit —
        // a raid skinned as Mt. Thunder must not arm an Act 1 story room.
        // The dojo is out for the plainer reason that it is not a dungeon.
        if (
            bossFloor ||
            !this.run.isActive() ||
            this.run.isPit() ||
            this.run.isRaid() ||
            this.run.isSeeded?.() ||
            this.run.isDojo() || this.run.isTutorial?.()
        ) {
            return;
        }
        // The director decides whether this floor is the beat's home (Mt.
        // Thunder B3F) and whether it has played; this is the one beat a
        // floor can hold today.
        const due = await this.raiseDungeonMoment('floor-enter');
        // A mid-run story encounter (doc 70 §8.1): solo, the beat this floor
        // was handed; in a party, the starter's word (`floorEncounterBeat`).
        await this.floorEncounter.arm(due?.beat.id ?? null);
        if (due?.beat.id !== 'act1.first-graypatch') return;

        // The stairs' room, the one every player heading down walks through
        // (owner playtest 2026-11-03, R81), even when the leader starts in it
        const placement = this.storyObjectPlacement(spawn);
        if (!placement) return;
        const room = placement.room;
        console.debug(`[Graypatch] armed on room ${room} (A1-5)${placement.spawnRoom ? ', the spawn room' : ''}`);
        this.battleSfx.preload(GRAYPATCH_REVEAL_SFX.key);

        const patch: GraypatchRoom = new GraypatchRoom(
            {
                scene: this,
                roomIndexAt: pos => this.roomIndexAt(pos),
                // The CUT is the point (doc 15): no fade
                stopMusic: () => void this.musicService.stop(0),
                resumeMusic: () => this.playFloorBgm({ fadeInMs: 900 }),
                emotePartner: () => {
                    const ally = this.entityGrid?.getAllAllies()[0];
                    if (!ally) return;
                    const director = new CutsceneDirector(this);
                    void director.emote(
                        {
                            x: tileToWorld(ally.position.x),
                            y: tileToWorld(ally.position.y),
                        },
                        '…',
                        900,
                    );
                },
                revealCue: () => this.playGraypatchReveal(),
                onExited: async () => {
                    const script = await this.buildDungeonStoryScript();
                    const ref = this.dialogService.open<
                        StoryTextDialogComponent,
                        StoryTextData
                    >(StoryTextDialogComponent, {
                        data: { lines: [script.partner('story.act1.graypatch.1')] },
                        disableClose: true,
                        ...STORY_DIALOG_BACKDROP,
                    });
                    await firstValueFrom(ref.closed);
                    await this.storyDirector.played(due);
                    if (this.graypatch === patch) this.graypatch = undefined;
                },
            },
            room,
            placement.spawnRoom ? spawn : null,
        );
        this.graypatch = patch;
        this.graypatchPlacement = placement;
    }

    /**
     * The room a story object stands in on this floor (`storyObjectRoom`,
     * R81): the room of the generator's real exit, never the first entry of
     * the stair list (which can be the hidden or the sealed staircase).
     */
    private storyObjectPlacement(spawn: GridPosition): StoryObjectRoom | null {
        return storyObjectRoom(
            pos => this.roomIndexAt(pos),
            spawn,
            { width: DungeonConfig.TILE.PATCHED.FLOOR_MAX_X, height: DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y },
            this.floorExitTile(),
        );
    }

    /** The floor's real exit, from the generator (`floorExit`). */
    private floorExitTile(): GridPosition | null {
        const steps = this.dungeonGenerationResult?.generationSteps;
        const info = steps ? this.last(steps)?.dungeon_generation_info : undefined;
        return floorExit(info, this.dungeonState.getStairLocations());
    }

    /**
     * Where a floor encounter stands (`storyObjectTiles`): a plain tile of
     * the stairs' room nearest the stairs, read off the generator's tiles
     * and what the floor seed placed (the sealed stair, the shop), never off
     * this client's entities, so every client of a party picks the same one.
     * The party's opening tiles and the ring around them are left out, for
     * the floor whose stairs share the spawn room. Only if something local
     * stands on that tile anyway (a carried enemy on a rebuilt floor) does
     * the next one in the same order take it.
     */
    private floorEncounterTile(): GridPosition | null {
        const steps = this.dungeonGenerationResult?.generationSteps;
        const last = steps ? this.last(steps) : undefined;
        const info = last?.dungeon_generation_info;
        if (!last || !info || this.secretRoom) return null;
        const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };
        const placement = this.storyObjectPlacement(spawn);
        if (!placement) return null;
        const claimed = new Set<string>();
        for (const at of [...this.dungeonState.getStairLocations(), ...this.dungeonState.getShopTiles(), ...this.dungeonState.getShopDoorTiles()]) {
            claimed.add(`${at.x},${at.y}`);
        }
        const seed = this.mpSeededSpawn ?? spawn;
        // A full party's ring whoever has arrived, as the enemy spawn reserves it
        const party = [spawn, ...[...reservedSpawnTiles(seed, this.ringWalkable())].map(at => {
            const [x, y] = at.split(',').map(Number);
            return { x, y };
        })];
        const tiles = storyObjectTiles(last.dungeon_data.list_tiles, placement.room, placement.stairsRoom ? this.floorExitTile() : null, {
            claimed,
            party,
        });
        const tile = tiles.find(at => !this.entityGrid?.getAt(at)) ?? null;
        this.floorEncounterPlacement = tile ? { ...placement, tile } : null;
        return tile;
    }

    /**
     * A mochi-bound mini-boss (doc 70 §8.1): a story enemy with a fixed id,
     * a few levels over the floor and tougher (BALANCE.storyMiniBoss*), never
     * recruited (`isBoss`). Built from the floor alone, so every client of a
     * party stands up the same body. A same-floor rebuild adopts the carried
     * one, as the shopkeeper does.
     */
    private async spawnFloorEncounterEnemy(def: FloorEncounterDef, id: string, tile: GridPosition): Promise<boolean> {
        const engine = this.turnEngine;
        if (!engine || !this.entityGrid) return false;
        const level = Math.min(100, this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber()) + BALANCE.storyMiniBossLevelBonus);
        this.storyFoe = { species: def.species, level };
        const carried = engine.getAllEnemies().find(e => e.id === id);
        if (carried) {
            carried.isBoss = true;
            if (carried instanceof EnemyEntity) carried.showNameplate();
            return true;
        }
        const moves = await getDefaultMoveset(def.species, level);
        const sprite = getPMDSpriteInfo(def.species);
        // Its fight set, plus every one-shot its scene's `{ anim }` names on
        // it, so a direction never loads the sprite whole.
        const scene = this.declareFloorEncounterAnimations(def);
        const manager = await this.pokemonLoader.loadPokemon(this, sprite.spriteId, def.species, {
            animations: [...new Set([...animationsForMoves(moves), ...scene.keeper])],
        });
        if (!manager || this.turnEngine !== engine) return false;
        const stats = createEntityStats(def.species, level);
        stats.maxHp = Math.round(stats.maxHp * BALANCE.storyMiniBossHpMultiplier);
        stats.hp = stats.maxHp;
        const enemy = new EnemyEntity(id, def.species, sprite.spriteId, { ...tile }, this, new PMDAnimationDriver(this, manager), stats, moves);
        enemy.isBoss = true;
        enemy.showNameplate();
        if (!engine.addEnemy(enemy)) {
            enemy.destroy();
            return false;
        }
        this.enemies = engine.getAllEnemies() as EnemyEntity[];
        return true;
    }

    /**
     * Declare what a floor encounter's scene plays (`keeperSceneAnimations`):
     * the display actors' sets on the cutscene stage (the sleeper, the scene
     * body, a freed mini-boss's stand-in), and the hero's and the Partner's
     * one-shots on their own sprites. Starts the loads and waits for none.
     * Returns the Keeper's whole set, for the live mini-boss's own load.
     */
    private declareFloorEncounterAnimations(def: FloorEncounterDef): { keeper: readonly string[] } {
        const needs = keeperSceneAnimations(def.scene, def.species);
        // A species with no sprite stands as the placeholder (owner R7); the
        // loader skips the names the placeholder does not have.
        this.declareCutsceneAnimations(needs.stage, 'Floor encounter animation declaration failed');
        if (needs.hero.length) void this.player?.preloadAnimations(needs.hero);
        if (needs.partner.length) void this.floorEncounterPartner()?.preloadAnimations(needs.partner);
        return { keeper: needs.stage.find(need => need.species === def.species)?.animations ?? [] };
    }

    /**
     * A floor encounter's display-only actor (the sleeper, a `scene` body, a
     * freed mini-boss's outro stand-in), declared for its scene's one-shots,
     * with the body the scene's directions move.
     */
    private async spawnFloorEncounterActor(def: FloorEncounterDef, tile: GridPosition): Promise<FloorActor | null> {
        this.declareFloorEncounterAnimations(def);
        const actor = await this.spawnCutsceneActor(def.species, tile);
        if (!actor) return null;
        const facing = facingMemory();
        const wait = (ms: number) => new Promise<void>(resolve => this.time.delayedCall(ms, () => resolve()));
        return {
            destroy: () => actor.destroy(),
            body: () => cutsceneActorBody(this, wait, actor, facing),
        };
    }

    /**
     * The local Partner on this floor, as the floor encounter stages it: the
     * first ally that is neither a teammate's ghost nor a story guest (a
     * guest's scene names it `guest`, and it may outlast a fainted Partner).
     */
    private floorEncounterPartner(): EnemyEntity | null {
        const ally = this.entityGrid
            ?.getAllAllies()
            .find(a => !a.isRemotePeer && !STORY_GUESTS.some(guest => guest.id === a.id)) as EnemyEntity | undefined;
        return ally && typeof ally.cinematicTarget === 'function' ? ally : null;
    }

    /**
     * The live floor as a floor encounter's directions see it
     * (`floor-staging.ts`): the leader, the local Partner and the bound
     * mini-boss as the engine's own bodies (none of them walks there), and
     * the camera back on the leader after a pan.
     */
    private floorEncounterStage(): FloorStage | null {
        const player = this.player;
        if (!player) return null;
        const director = new CutsceneDirector(this, {
            onFlash: () => void this.battleSfx.play('EVT_Battle_Flash'),
            onExclaim: () => void this.battleSfx.play('EVT_Emote_Exclaim_Surprised'),
        });
        return {
            hero: () => (this.player === player ? heroBody(player) : null),
            partner: () => {
                const ally = this.floorEncounterPartner();
                return ally ? liveEntityBody(ally) : null;
            },
            enemy: id => {
                const enemy = this.turnEngine?.getAllEnemies().find(e => e.id === id && e.stats.hp > 0) as EnemyEntity | undefined;
                return enemy && typeof enemy.cinematicTarget === 'function' ? liveEntityBody(enemy) : null;
            },
            director,
            camera: () => this.cameras.main,
            reducedMotion: () => this.uiSettings.reduceMotion(),
            reframe: () => this.followLeader(),
            followCenter: () => this.leaderFollowCenter(),
            sfx: key => void this.battleSfx.play(key),
        };
    }

    /** A floor encounter's lines as story boxes, holding the input while they are up. */
    /**
     * Watch-or-skip before a floor scene this save witnessed early (doc 68
     * §3.8): the Keeper scene's own question (`WITNESSED_SKIP_PROMPT_KEY`)
     * in a story box, the input held while it is open. True to skip.
     */
    private async askFloorEncounterSkip(): Promise<boolean> {
        const script = await this.buildDungeonStoryScript();
        const id = 'witnessed-skip';
        const line = script.choice(id, WITNESSED_SKIP_PROMPT_KEY, [...WITNESSED_SKIP_OPTIONS]);
        const held = this.cutsceneActive;
        this.cutsceneActive = true;
        try {
            const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData, StoryTextResult>(StoryTextDialogComponent, {
                data: { lines: [line] },
                disableClose: true,
                ...STORY_DIALOG_BACKDROP,
            });
            const result = await firstValueFrom(ref.closed, { defaultValue: undefined });
            return result?.[id] === 'skip';
        } finally {
            this.cutsceneActive = held;
        }
    }

    private async sayFloorEncounter(def: FloorEncounterDef, lines: readonly KeeperLine[]): Promise<void> {
        if (lines.length === 0) return;
        const script = await this.buildDungeonStoryScript();
        const speaker = { species: def.species, dexNo: def.dexNo, name: def.scene.keeperName ?? def.species };
        const story = lines.map(line => {
            const emotion = line.emotion ?? 'Normal';
            switch (line.who) {
                case 'hero':
                    return script.hero(line.key, emotion);
                case 'partner':
                    return script.partner(line.key, emotion);
                case 'narrator':
                    return script.narrator(line.key);
                default:
                    return script.as(speaker)(line.key, emotion);
            }
        });
        // A block that stages between its boxes already holds the input
        // (`holdInput`), and keeps it held after this box closes.
        const held = this.cutsceneActive;
        this.cutsceneActive = true;
        try {
            const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
                data: { lines: story },
                disableClose: true,
                ...STORY_DIALOG_BACKDROP,
            });
            await firstValueFrom(ref.closed);
        } finally {
            this.cutsceneActive = held;
        }
    }

    /**
     * Whole-arena desaturation (Lugia's arena, A1-9): a real grayscale camera
     * filter + cool vignette (`GraypatchWash`), set at once and lerped away
     * by the heal. Falls back to the old flat gray wash without WebGL.
     */
    private setGraypatch(on: boolean): void {
        if (!on) {
            this.graypatchArena?.destroy();
            this.graypatchArena = undefined;
            return;
        }
        if (this.graypatchArena) return;
        // The heal is a cutscene away: fetch its cue now, so it lands on time
        this.battleSfx.preload(GRAYPATCH_REVEAL_SFX.key);
        this.graypatchArena = new GraypatchWash(this, { revealCue: () => this.playGraypatchReveal() });
        void this.graypatchArena.wash(1, 0);
    }

    /**
     * The graypatch reveal cue (owner R10), for every heal on this floor:
     * Lugia's and Latios's arenas (`healGraypatch`), the A1-5 room and the
     * tutorial's memory room. Local presentation, like the wash itself.
     */
    private playGraypatchReveal(): void {
        void this.battleSfx.play(GRAYPATCH_REVEAL_SFX.key, { volume: GRAYPATCH_REVEAL_SFX.volume });
    }

    private async healGraypatch(ms: number): Promise<void> {
        const wash = this.graypatchArena;
        if (!wash) return;
        await wash.heal(ms);
        if (this.graypatchArena === wash) this.setGraypatch(false);
    }

    /**
     * The graypatch wash on screen right now — the arena's, else the A1-5
     * room's — for `dungeon-stage-diagnostics.ts`.
     */
    get graypatchWash(): GraypatchWash | undefined {
        return this.graypatchArena ?? this.graypatch?.wash ?? this.tutorialMemoryRoom?.roomWash;
    }

    /**
     * Warm every dialogue portrait (all emotions) of the given speakers and
     * wait for them at most `BALANCE.cutsceneAssets.portraitWaitMs`
     * (`warmPortraitsBounded`). Through the portrait service's own parallel
     * fetches, never this scene's Phaser loader: its COMPLETE waits for the
     * whole queue, the floor's enemy sprites included, and on a slow link
     * that held the boss intro for well over a minute (playtest 2026-11-04).
     * A wait past the cue's threshold shows "Loading scene…".
     */
    private async preloadCutscenePortraits(dexNos: number[]): Promise<void> {
        const outcome = await this.cutsceneCue.track(warmPortraitsBounded(this.portraitLoader, dexNos));
        if (outcome === 'timeout') this.logger.debug('Cutscene portraits still loading; the scene plays on', { dexNos });
    }

    /**
     * Start a coming cutscene's downloads now and wait for none of them
     * (`BossFloor.prewarmBossIntro`, while the floor stages): the cast's
     * sprites, declared for the walk set `spawnCutsceneActor` asks for, so
     * its later calls join these loads, and the speakers' portraits. Never
     * throws.
     */
    private prewarmCutscene(assets: {
        species?: readonly string[];
        dexNos?: readonly number[];
        animations?: CutsceneAnimationDecl;
    }): void {
        const decl = [
            ...(assets.species ?? []).map(species => ({ species, animations: CUTSCENE_WALK_ANIMATIONS })),
            ...(assets.animations ?? []),
        ];
        if (decl.length) this.declareCutsceneAnimations(decl, 'Cutscene sprite prewarm failed');
        if (assets.dexNos?.length) void this.portraitLoader.preloadPortraitsFor([...assets.dexNos]);
    }

    /**
     * Declare a scene's animations on the cutscene stage (`ensureLoaded`),
     * waiting for none: the declaration is recorded at once, so the scene's
     * later `spawnCutsceneActor` calls load every name in it (a Keeper
     * scene's `{ anim }` one-shots, `keeperSceneAnimations`). Never throws.
     */
    private declareCutsceneAnimations(decl: CutsceneAnimationDecl, failure = 'Cutscene animation declaration failed'): void {
        this.cutsceneStage ??= new CutsceneStage(this, this.pokemonLoader);
        void this.cutsceneStage.ensureLoaded(decl).catch(error => this.logger.warn(failure, error));
    }

    /**
     * Close out a dojo bout (dojo-config) — the mode's ONE write path, and
     * the shortest exit in the scene by a wide margin.
     *
     * What a won bout writes: the dojo's own records (belt, clear count,
     * tickets under the shared daily cap) and, on a first clear, the prize
     * item. What a loss writes: `dojoTicketsPerLoss` under the same cap and
     * nothing else (owner's call, 2026-09-28). A forfeit — walking out by
     * Rest — writes nothing: it is not a loss, or a loss would cost one
     * click and farm the cap faster than winning. What NONE of them writes,
     * ever: roster levels/XP/moves/PP, recruits, bag, storage, money, RP,
     * dungeon clears, run state. The party that walks out is the party that
     * walked in, at full health — because the fighters on the mat were
     * discarded copies and the real entries were never touched.
     */
    /**
     * The end of a seeded run (doc 87 §4.1): the results, and nothing
     * written. Its team, kit, Poké and loot stay in the run; no clear, no
     * first clear, no missions, no penalty and no parked run, because the
     * run kept nothing and staked nothing. The record a phase 1 run does
     * keep (`townRecords`, the result screen) is SR-3's.
     */
    /**
     * The week's omen this run is played under (doc 95 §1.3, RM-2): the
     * Weekly Trial's run modifier as `DungeonRunService.seededModifier`
     * reads it, or null in every other run. The scene's one read of it; the
     * engine gets the same value (`TurnEngine.setSeededModifier`).
     */
    private seededModifier(): SeededModifierId | null {
        return this.run.seededModifier?.() ?? null;
    }

    /**
     * A recorded seeded attempt reached `floor` (doc 87 §5.3, SR-6): mark it
     * in the attempt's input log, keep the log on the device as it stands on
     * arrival (what a reload on this floor reopens), and hand back what the
     * engine calls for each command it accepts. The first floor of an entry
     * that resumed the attempt reopens the kept copy (`SeededInputRecorder`).
     */
    private recordSeededArrival(attemptKey: string, floor: number): (input: PlayerInput) => void {
        const resumed = this.seededResumedEntry;
        this.seededResumedEntry = false;
        if (this.seededRecorder?.attemptKey !== attemptKey) this.seededRecorder = new SeededInputRecorder(attemptKey);
        const recorder = this.seededRecorder;
        recorder.arrive(floor, resumed, resumed ? keptSeededLog(attemptKey) : null);
        keepSeededLog(attemptKey, recorder.log());
        return input => recorder.hear(input);
    }

    /**
     * Report `floor` to the server, waiting on nothing. In the week's
     * rewarded attempt an accepted floor that reaches a seal says so in the
     * log, with what now waits at the Post (doc 87 §10.2): the seal is kept
     * from here on, whatever happens below. A floor the server did not take
     * says nothing, and the next one it takes names the seal instead.
     */
    private reportSeededFloor(attemptKey: string, floor: number): void {
        const accepted = this.seededAttempts.checkpoint(attemptKey, floor);
        if (!this.run.seededRewarded?.()) return;
        // A reload comes back with the seals above its floor already told.
        if (this.seededSeals?.attemptKey !== attemptKey) this.seededSeals = { attemptKey, banked: seededSealBefore(floor) };
        const seals = this.seededSeals;
        void accepted
            .then(held => {
                // An answer after the run ended has no log to speak in.
                if (!held || this.run.seededAttemptKey?.() !== attemptKey) return;
                const reached = seededSealBanked(floor, seals.banked);
                if (!reached) return;
                seals.banked = reached.seal;
                this.dungeonTurnStore.addMessage(reached.line);
            })
            .catch(this.crashReports.reportRejection('dungeon/seeded-seal'));
    }

    private async finishSeededRun(): Promise<void> {
        const run = this.run.seededRun();
        // Everything read before the run ends: its end, the deepest floor
        // (the last one's, `run.floors`, on a clear), the turns, the time and
        // the team, leader first.
        const attemptKey = this.run.seededAttemptKey?.() ?? null;
        let result: SeededResult = {
            key: run?.key ?? '',
            floor: this.dungeonTurnStore.floorNumber(),
            turns: this.dungeonTurnStore.turnNumber(),
            elapsedMs: this.run.seededElapsedMs(),
            end: seededEndOf(this.dungeonTurnStore.endReason()),
            team: this.snapshotPitParty().map(member => member.species),
            at: new Date().toISOString(),
            // A recorded attempt's end is owed to the server from here on
            // (SR-5): written as pending, so a reload before the answer
            // still sends it (`SeededAttemptsService.sendPendingEnds`).
            ...(attemptKey ? { recording: { attemptKey, state: 'pending' as const } } : {}),
            ...(this.run.seededRewarded?.() ? { rewarded: true as const } : {}),
        };
        // The whole input log (SR-6), kept before the end goes: the end, and
        // a resend of it after a reload, carry it (`SeededAttemptsService.end`).
        if (attemptKey && this.seededRecorder?.attemptKey === attemptKey) keepSeededLog(attemptKey, this.seededRecorder.log());
        this.seededRecorder = null;
        this.seededSeals = null;
        this.carriedBagCustody?.release();
        this.run.endRun();
        this.cleanupTurnSystem();
        // The one record a seeded run keeps (SR-3): written before the
        // screen, so a reload on it still finds the day spent.
        let best: SeededResult | null = null;
        if (run && result.key) {
            try {
                let record = await this.townRecords.finishSeededAttempt(run.mode, result);
                if (attemptKey) {
                    // The end, waited on once (bounded): the screen then says
                    // whether the server recorded it, and with what time.
                    const recording = await this.seededAttempts.end(attemptKey, result);
                    result = { ...result, recording };
                    if (recording.state !== 'pending') record = await this.townRecords.settleSeededEnd(run.mode, recording);
                }
                best = run.mode === 'weekly' ? seededWeeklyBest(record, result.key) : null;
            } catch (error) {
                this.crashReports.reportRejection('dungeon/seeded-finish')(error);
            }
        }
        const ref = this.dialogService.open<SeededResultDialogComponent, SeededResultData>(SeededResultDialogComponent, {
            data: {
                mode: run?.mode ?? 'daily',
                result,
                best,
                presetId: run && isSeededWeek(run) ? run.preset.id : null,
                board: this.seededAttempts.boardOffered(),
            },
            ...STORY_DIALOG_BACKDROP,
        });
        this._settlingRun = false;
        await firstValueFrom(ref.closed);
        this.changeScene();
    }

    private async finishDojoBout(bout: DojoBout): Promise<void> {
        const won = this.dungeonTurnStore.endReason() === 'clear';
        const walkedOut = this.dojoWalkedOut;
        this.dojoWalkedOut = false;
        // The open mat is off the record by construction: no sync means the
        // win says nothing about the fighter, so it pays no belt, no ticket
        // and no first-clear prize. Read BEFORE endRun() clears the mode.
        const unrestricted = this.run.dojoUnrestricted();
        const results: DojoResultsData = {
            boutId: bout.id,
            belt: bout.belt,
            ruleset: bout.ruleset,
            won,
            unrestricted,
            ticketsEarned: 0,
            ticketsCapped: 0,
            beltEarned: null,
            firstClear: false,
            party: this.collectPartySummary(),
        };

        if (won && !unrestricted) {
            try {
                const credit = await this.townRecords.recordDojoWin(bout);
                results.ticketsEarned = credit.ticketsEarned;
                results.ticketsCapped = credit.ticketsCapped;
                results.beltEarned = credit.beltEarned;
                results.firstClear = credit.firstClear;
                if (credit.firstClearItem) {
                    results.firstClearItem = credit.firstClearItem;
                    // Queued, not pushed: the dojo results dialog opens two
                    // statements below, so this is not a place to interrupt.
                    // `credit.firstClear` is already the once-ever bound; the
                    // grant id mirrors it so a re-credit cannot double the prize.
                    await this.grants.grant({
                        id: `dojo:${bout.id}:first-clear`,
                        itemId: credit.firstClearItem.itemId,
                        qty: credit.firstClearItem.qty,
                        source: 'dojo',
                    });
                }
            } catch (error) {
                // A records write that fails must not strand the player in
                // an ended bout — the fight happened, the door still opens.
                this.crashReports.reportRejection('dungeon/dojo-bout-record')(error);
            }
        } else if (!won && !unrestricted && !walkedOut) {
            try {
                const credit = await this.townRecords.recordDojoOutcome('loss');
                results.ticketsEarned = credit.ticketsEarned;
                results.ticketsCapped = credit.ticketsCapped;
            } catch (error) {
                this.crashReports.reportRejection('dungeon/dojo-bout-record')(error);
            }
        }

        void this.syncService.pushSnapshot();
        this.run.endRun();
        this.cleanupTurnSystem();
        this.dojoArena = undefined;
        const ref = this.dialogService.open<DojoResultsDialogComponent, DojoResultsData>(
            DojoResultsDialogComponent,
            { data: results, ...STORY_DIALOG_BACKDROP },
        );
        await firstValueFrom(ref.closed);
        this.changeScene();
    }

    /**
     * Party end-state for the results dialog: each member's stats, held
     * item, and which stats are boosted (vitamins + held-item flats) so
     * the dialog can highlight them.
     */
    private collectPartySummary(): NonNullable<ExpeditionResultsData['party']> {
        const summarize = (
            entity: { speciesName: string; nickname?: string; stats: EntityStats; heldItem?: string | null },
            statBoosts?: Partial<Record<string, number>>,
        ) => {
            const held = heldBonuses(entity);
            const boosted = new Set<string>();
            for (const key of ['atk', 'def', 'spAtk', 'spDef', 'speed'] as const) {
                if ((statBoosts?.[key] ?? 0) > 0) boosted.add(key);
            }
            if ((held?.atk ?? 0) > 0) boosted.add('atk');
            if ((held?.def ?? 0) > 0) boosted.add('def');
            if ((held?.spAtk ?? 0) > 0) boosted.add('spAtk');
            if ((held?.spDef ?? 0) > 0) boosted.add('spDef');
            return {
                species: entity.speciesName,
                name: entityName(entity),
                level: entity.stats.level,
                hp: Math.max(0, entity.stats.hp),
                maxHp: entity.stats.maxHp,
                heldItem: entity.heldItem ?? null,
                stats: {
                    atk: entity.stats.atk,
                    spAtk: entity.stats.spAtk,
                    def: entity.stats.def,
                    spDef: entity.stats.spDef,
                    speed: entity.stats.speed,
                },
                boostedKeys: [...boosted],
            };
        };

        const party: NonNullable<ExpeditionResultsData['party']> = [];
        if (this.playerAdapter) {
            party.push(summarize(this.playerAdapter, this.leaderEntry?.statBoosts));
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            party.push(summarize(ally, this.allyRoster.get(ally.id)?.statBoosts));
        }
        return party;
    }

    /**
     * Raise a dungeon story moment (doc 35 §2.1) and keep only a beat whose
     * HOME this is. The director also offers beats as pushes (Act 1's boss
     * beats declare `pushAt: ['boss-floor']`, the graypatch room
     * `['floor-enter']`), but a pushed Mewtwo in Tiny Woods or a graypatch
     * room on B1F is nothing this scene can play — the beat IS that floor —
     * so a push is left unplayed, exactly as nothing played there before.
     */
    private async raiseDungeonMoment(kind: StoryMomentKind): Promise<DueStoryBeat | null> {
        const dungeonId = this.run.dungeon()?.id;
        if (!dungeonId) return null;
        const { due } = await this.storyDirector.moment({
            kind,
            where: dungeonId,
            floor: this.dungeonTurnStore.floorNumber(),
        });
        return due?.delivery === 'home' ? due : null;
    }

    /** Fix the entity grid's position index after a scripted (tweened) walk. */
    private resyncPlayerGrid(from: GridPosition): void {
        if (this.entityGrid && this.playerAdapter) {
            this.entityGrid.moveEntity(this.playerAdapter, from, {
                ...this.playerAdapter.position,
            });
        }
    }

    /** A display-only Pokémon actor (no turn-system entity), facing down. */
    /** Grid-tile adapter over the one shared spawn ritual (CutsceneStage).
     *
     *  Every actor this scene stages — the lone boss of a walk-in, a peer's
     *  stand-in flanking it — stands still or walks to a tile, so the cast
     *  is declared for Idle+Walk rather than loaded whole. The boss is also
     *  loaded as a COMBATANT with its move-derived set; those are separate
     *  managers with separate scopes, and Phaser's loader skips the atlases
     *  the two have in common. */
    private async spawnCutsceneActor(
        species: string,
        pos: GridPosition,
        variant?: SpriteVariant,
    ): Promise<CutsceneActor | null> {
        this.cutsceneStage ??= new CutsceneStage(this, this.pokemonLoader);
        await this.cutsceneStage.ensureLoaded([
            { species, animations: CUTSCENE_WALK_ANIMATIONS },
        ]);
        const actor = await this.cutsceneStage.spawn(
            species,
            { x: tileToWorld(pos.x), y: tileToWorld(pos.y) },
            { variant },
        );
        // A species with no sprite stands as the placeholder: its name goes
        // over it (owner R7), and leaves with the body.
        if (actor) nameplateIfPlaceholder(this, actor.sprite, species);
        return actor;
    }

    /** Switch dungeon: load tiles, rebuild, respawn at new spawn */
    private async switchDungeon(mapName: string) {
        // Clean up turn system before destroying player
        this.cleanupTurnSystem(true);

        // Destroy old player so their sprites are not bound to removed textures
        this.player?.destroy();

        try {
            await this.buildDungeon(mapName);
        } catch (error) {
            if (error instanceof SceneLoadCancelled) return;
            throw error;
        }

        // New spawn from new generation — refresh the MP ring around THIS
        // floor's seeded tile (stale floor-1 assignments stacked everyone on
        // one tile and same-tile arbitration teleported the loser)
        const steps = this.dungeonGenerationResult.generationSteps;
        const lastStep = this.last(steps)!;
        const seededSpawn = {
            x: lastStep.dungeon_generation_info.player_spawn_x,
            y: lastStep.dungeon_generation_info.player_spawn_y,
        };
        this.mpSeededSpawn = seededSpawn;
        const { x: spawnX, y: spawnY } = this.resolveMpSpawn(seededSpawn.x, seededSpawn.y);

        this.spawnLeader(spawnX, spawnY);
        this.followLeader();

        // Re-initialize turn system with new dungeon
        await this.initTurnSystem(spawnX, spawnY);
    }

    /**
     * A run's Egg walk (doc 91 §2.2): it counts while this run's bag holds
     * the Egg, or, in the daily and the week's rewarded attempt, while the
     * town bag does (`eggWalkBag`). Its one line is the log's "Your Egg
     * moved!" (§9).
     */
    private newEggWalk(): EggWalk {
        return new EggWalk(this.carriedEgg, {
            carrying: () => eggWalkBag({
                seeded: this.run.seededRun?.()?.mode ?? null,
                rewarded: this.run.seededRewarded?.() === true,
                eggInRunBag: this.dungeonTurnStore.inventory().some(slot => isEggItem(slot.itemKey) && slot.count > 0),
            }),
            moved: () => this.dungeonTurnStore.addMessage('dungeon.log.egg.moved'),
            failed: this.crashReports.reportRejection('dungeon/egg-walk'),
        });
    }

    protected override onShutdown(): void {
        this.sceneVisit = {};
        this.rosterIds?.unsubscribe();
        this.rosterIds = undefined;
        // The party session outlives this scene; a teammate's stair vote
        // must not land on it (it would open a vote, and a timer, here)
        this.session.onStairsVote = undefined;
        this.session.onStairsReady = undefined;
        this.partyVote.onQuestion = undefined;
        this.partyShortcut?.stop();
        this.session.onPartyEscape = undefined;
        this.withdrawRequestLeave();
        this.dungeonActionService.setInputGate(null);
        this.dungeonActionService.setStairsOffer(null);
        this.fishingSpot.setHere(false);
        // A run left another way (a Rest, a reload's teardown) keeps the
        // Egg's steps too.
        void this.eggWalk?.flush().catch(this.crashReports.reportRejection('dungeon/egg-walk'));
        this.pointerWalk?.dispose();
        this.pointerWalk = undefined;
        this.bufferCancel?.dispose();
        this.bufferCancel = undefined;
        this.talkPrompt?.destroy();
        this.talkPrompt = undefined;
        this.disposeTutorialSkip?.(); this.disposeTutorialSkip = undefined;
        this.rescueVisit = {};
        this.clearTutorialCoach();
        if (this.cutsceneActive && !this.tutorialTerminal?.skipped) this.storySay.close();
        this.session.updateLocalStatus({ inCutscene: 0 });
        this.cutsceneActive = false;
        this.bossIntroActive = false;
        this.bossFloor.abortChoice();
        this.unregisterUnstuck?.();
        this.unregisterUnstuck = undefined;
        this.floorEntry.clear();
        this.cutsceneCue.clear();
        this.cutsceneStage?.destroyAll();
        this.cutsceneStage = undefined;
        this.bossFloor.shutdown();
        this.floorEncounterController?.clear();
        this.bossIntroDone = false;
        this.bossCarry = null;
        this.enemyCarry = null; // a new floor never restores the old one's mobs
        this.setGraypatch(false);
        this.weatherOverlay?.destroy();
        this.weatherOverlay = undefined;
        this.darknessLayer?.destroy();
        this.darknessLayer = undefined;
        this.darknessBuiltFor = null;
        this.cleanupTurnSystem();
        // A carry no saved run or settlement holds goes home (#6007): an
        // entry save that never landed, or wrote nothing
        void this.carriedBagCustody?.returnUnsaved().catch(this.crashReports.reportRejection('dungeon/carry-return'));
        // cleanupTurnSystem only halts the loop; leaving the scene ends the run
        this.dungeonTurnStore.endDungeon();
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
        // Every listener registered through onBus() goes with BaseScene's
        // shutdown (the old hand-maintained list drifted: ENTITY_DAMAGED
        // leaked one).
        //
        // The tileset is NOT freed here. The next visit may wear it again
        // (Tiny Woods, run, return, re-enter), and freeing it on the way out
        // made that visit fetch it again, on a slow link into "Tileset not
        // found" (Sentry PMD-ONLINE-8D), and removed it under sprites still
        // drawing it (PMD-ONLINE-BJ). The next floor build frees whatever it
        // does not wear (`unloadAllExcept`), once its own floor is up.
    }

    /**
     * Drop the run on the floor and stand back in the square
     * (`__pmdTestApi.leaveDungeon`) — the shared-page reset between two e2e
     * tests (`e2e/helpers/fixtures.ts`).
     *
     * The same three lines Rest uses (`AppEvents.REST_RUN` above), minus its
     * three writes: no `persistLeader`, no `quicksaveRun`, no snapshot push.
     * That is the whole point of a separate hook. A reset that parked the run
     * would leave a quicksave under this dungeon's id, and the NEXT test to
     * enter the same dungeon would be resumed into the parked expedition by
     * `launchRun` instead of starting the floor it asked for — the failure
     * would land in a spec that never mentioned the one that caused it.
     */
    /**
     * A party scene waited on another player past its bound and the player
     * pressed Return to town (`PartySceneWaitService`). The Rest door: the
     * run is parked with its bag, and this session never follows the party
     * back into it (`DungeonRunService.leftThisSession`).
     */
    leaveSceneToTown(): void {
        if (!this.run.isActive()) return;
        this.cutsceneActive = false;
        EventBus.emit(AppEvents.SUSPEND_RUN, {});
    }

    leaveDebugRun(): void {
        // Dropped on the floor, its bag with it: the reset wipes the save next
        this.carriedBagCustody?.release();
        this.run.endRun();
        this.cleanupTurnSystem();
        this.dungeonTurnStore.endDungeon();
        this.changeScene();
    }

    /**
     * Is the floor LIVE for a debug floor jump (`StoryDevService.
     * enterDungeonFloor`): built as `floor`, when one is named, with the
     * engine at the leader's prompt?
     *
     * The prompt is the fact to wait on, not the store's phase. The store
     * reads `dungeonActive` and `phase === 'player'` from `startDungeon`
     * on, which is early in `initTurnSystem`, through the whole floor-card
     * hold (`BALANCE.floorCardHoldMs`), while `wireEventHandlers`, which
     * wires `FLOOR_ADVANCED`, runs only as the turns start. A
     * `FLOOR_ADVANCED` raised in that window had no listener: the store said
     * floor 2 and the scene stood on floor 1, and the story browser's A1-5
     * (the graypatch room, Mt. Thunder floor 3) played nothing (2026-11-01).
     * The engine opens the prompt from `run()`, the last call of
     * `initTurnSystem`, so a poll that sees it open sees the handlers wired.
     *
     * A story guest's scene (Chime's join, Jirachi's first heal) holds the
     * floor too, from the moment it is timed: the prompt is open in the 700ms
     * before it, and a jump taken there left the join's box up on the floor
     * the jump went to, the Keeper's room included (2026-11-29).
     */
    floorLiveForDebug(floor?: number): boolean {
        if (floor !== undefined && this.builtFloorNumber !== floor) return false;
        if (this.storyGuestScenePending) return false;
        return this.turnEngine?.playerAcceptsActions() ?? false;
    }

    /**
     * The A1-5 graypatch room armed on this floor, with the room it chose and
     * whether that is the stairs' room and the spawn room
     * (`__pmdTestApi.dungeonState().graypatchArmed`); false when none is.
     */
    get graypatchArmed(): false | StoryObjectRoom {
        return this.graypatch && this.graypatchPlacement ? { ...this.graypatchPlacement } : false;
    }

    /** Where this floor's story encounter was placed, if one was (`__pmdTestApi.dungeonState().floorEncounter`). */
    get floorEncounterPlaced(): (StoryObjectRoom & { tile: GridPosition; beat: string; phase: string }) | null {
        const current = this.floorEncounter.current();
        const placement = this.floorEncounterPlacement;
        return current && placement ? { ...placement, tile: { ...placement.tile }, ...current } : null;
    }

    changeScene() {
        // `from` tells the square this is an expedition coming home, which is
        // what it plays the white arrival column on (doc 30 §3.3, A5) — the
        // same flag the plot already uses for its own return spawn.
        this.transitionToKey(Scenes.HubWorld, { from: 'dungeon' });
    }

    /** A prompt's line in the player's language; the key itself when the pack has none. */
    private promptText(key: string, params?: Record<string, unknown>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
