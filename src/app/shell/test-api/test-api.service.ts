import { MapPreviewStateService } from '../../core/services/dev-state/map-preview-state.service';
import { cameraShade } from '../../features/home/scenes/camera-shade';
import { CraftingService } from '../../core/services/craft-bench/crafting.service';
import { WorldMapService } from '../../features/town/services/world-map.service';
import { StoryDevStateService } from '../../core/services/dev-state/story-dev-state.service';
import { SceneLedgerStageService } from '../../features/town/services/story-stage/scene-ledger-stage.service';
import { TranslateService } from '@ngx-translate/core';
import { gameScenePackRegistries } from '../../features/player-stories/lib/pack-registries';
import { readAndValidateScenePack } from '../../features/player-stories/lib/validate-pack';
import { ScenePackPlayerService } from '../../features/player-stories/services/scene-pack-player.service';
import { StoryDevService } from '../../features/dev-tools/services/story-dev/story-dev.service';
import { dungeonStageSnapshot } from './dungeon-stage-diagnostics';
import { liveWalker, type SceneWalker } from './live-walker';
import { traceWalker, type TracedScene, type WalkerTraceRow } from './walker-trace-hooks';
import { readDungeonTileClientPoint, type DungeonPointerScene } from './dungeon-pointer-hooks';
import { readWalkerPace, readWorldClientPoint, type PacedWalker } from './walker-pace-hooks';
import { isPeerCardScene, readPeerScreenPoint, readPlayerCard } from './player-card-hooks';
import { PlayerCardService } from '../../features/town/services/player-card/player-card.service';
import type { Direction8 } from '../../shared/types/grid';
import type { WaterProposalOptions } from '../../features/town/scenes/district/ambience/authoring/water-proposal';
import type { BaseScene } from '../../core/scenes/base/base.scene';
import { Injectable, Injector, inject, isDevMode } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { environment } from '../../../environments/environment';
import { TranslationService } from '@singularity/ngx-utils';
import type { Scene } from 'phaser';
import type { BossEncounterState } from '../../features/dungeon/scenes/boss-cutscene';
import type { StoryObjectRoom } from '../../features/dungeon/lib/story-floor-placement';
import { observeResetLifecycle } from './reset-lifecycle-diagnostics';
import { StadiumSpriteDiagnostics, evictStadiumTestSprites, stadiumSpeciesLoads } from './stadium-sprite-diagnostics';
import { liveZoneWaterTextures, observeZoneWater } from './zone-water-observation';
import { observeTimeOfDay } from './time-of-day-observation';
import { observeZoneNight } from './zone-night-observation';
import { PokemonLoaderService } from '../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { ResetLifecycleOwner } from './reset-lifecycle-diagnostics';
import { PhaserLoopPark } from '../../shared/lib/rendering/phaser-park';
import type { BeamRenderer } from '../../features/dungeon/lib/sheets/beam-renderer.service';
import { dailyJobsFor } from '@singularity/pmd-contracts';
import type { Mission, PmdSaveBlob } from '@singularity/pmd-contracts';
// Import the store file directly — the turn-system barrel pulls Phaser in,
// which breaks jsdom unit suites that (transitively) import AppComponent.
import { DungeonTurnStore } from '../../features/dungeon/lib/turn-system/dungeon-turn.store';
import type { WeatherType } from '../../features/dungeon/lib/turn-system/dungeon-turn.store';
import type { EntityAction } from '../../features/dungeon/lib/turn-system/entity-types';
import type { TurnMessage } from '../../shared/types/turn-message';
import type { StatusType } from '../../shared/types/status';
import { translateLine } from '../../shared/lib/log-line/log-line';
import type { EventBus as EventBusType } from '../../shared/events/event-bus';
import type { AppEvents as AppEventsType } from '../../shared/events/event-types';
// Same rule as the store above: reach into the FILES, not the turn-system
// barrel (which pulls Phaser in and breaks the jsdom unit suites).
import { isAllyTactic } from '../../features/dungeon/lib/turn-system/ally-tactics';
import { leaderSwitchRefusal } from '../../features/dungeon/lib/turn-system/leader-switch';
import type { TurnEngine } from '../../features/dungeon/lib/turn-system/turn-engine';
import { SaveService } from '../../core/services/save/save.service';
import { ItemGrantService } from '../../core/services/grant/item-grant.service';
import { ProgressService } from '../../core/services/progress/progress.service';
import { ProgressionService } from '../../features/story/services/progression.service';
import { forgetQuizLength, quizResumeStorage } from '../../features/story/scenes/personality-quiz/quiz-sitting';
import { StoryStateService } from '../../features/story/services/story-state.service';
import { TutorialSkipControlsService } from '../../features/story/services/tutorial-skip-controls.service';
import { DungeonRunService } from '../../features/dungeon/services/dungeon-run.service';
import { DUNGEON_REGISTRY, getDungeonById, getDungeonByIndex } from '../../shared/config/dungeon-registry';
import type { DarknessLevel } from '../../shared/config/dungeon-registry';
import { sceneHasHubMenu } from '../../shared/config/scene-registry';
import type { PresenceLocation } from '../../shared/config/scene-registry';
import { DatabaseService } from '../../core/services/database/database.service';
import { SaveDatabaseClosedService } from '../../core/services/database/save-database-closed';
import type { PmdRunState } from '../../core/services/database/database.service';
import { AssetService } from '../../core/services/asset.service';
import { AudioGraphService } from '../../core/services/audio-graph/audio-graph.service';
import { AudioSettingsService } from '../../core/services/audio-settings/audio-settings.service';
import { AmbienceService } from '../../core/services/ambience/ambience.service';
import { MUSIC_BASE_VOLUME, MusicService } from '../../core/services/music/music.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { QuickSlotsService } from '../../features/dungeon/services/quick-slots/quick-slots.service';
import { districtTextureLedger, pokemonSheetsHeld, textureBudgetReport, textureRows } from '../../shared/lib/rendering/district-texture-budget';
import { frontDoorResidentBytes } from '../../core/boot/front-door-textures';
import { spriteLoadMeter } from '../../shared/lib/sprites/sprite-load-meter';
import { ACCESSORIES, parseAccessoryIds } from '../../shared/config/accessories.config';
import { BALANCE } from '../../shared/config/balance.config';
import { AppearanceService } from '../../core/services/appearance/appearance.service';
import type { IDungeonAnimationDriver } from '../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { SceneService } from '../../core/services/scene/scene.service';
import { TitleVideoService } from '../../core/services/title-video/title-video.service';
import { Scenes } from '../../shared/enums/scenes';
import { DungeonConfig } from '../../shared/lib/floor-generator/tile-config';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../core/services/town-menu/hub-menu.service';
import { KecleonShopDialogComponent } from '../../features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { WaresMenuDialogComponent } from '../../features/town/ui/dialog/wares-shop-dialog/wares-menu-dialog.component';
import { StorageDialogComponent } from '../../features/town/ui/dialog/storage-dialog/storage-dialog.component';
import { PitMovesDialogComponent } from '../../features/dungeon/ui/dialog/pit-moves-dialog/pit-moves-dialog.component';
import { PitTutorDialogComponent } from '../../features/dungeon/ui/dialog/pit-tutor-dialog/pit-tutor-dialog.component';
import { MoveRelearnerDialogComponent } from '../../features/town/ui/dialog/move-relearner-dialog/move-relearner-dialog.component';
import { TeamManagementDialogComponent } from '../../features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component';
import { BulletinBoardDialogComponent } from '../../features/town/ui/dialog/bulletin-board-dialog/bulletin-board-dialog.component';
import { PersianBankDialogComponent } from '../../features/town/ui/dialog/persian-bank-dialog/persian-bank-dialog.component';
import { AppraisalDialogComponent } from '../../features/town/ui/dialog/appraisal-dialog/appraisal-dialog.component';
import { SwapShopDialogComponent } from '../../features/town/ui/dialog/swap-shop-dialog/swap-shop-dialog.component';
import { PartyDialogComponent } from '../../features/multiplayer/ui/dialog/party-dialog/party-dialog.component';
import { TRADE_POST_AUTO_FOCUS, TradePostDialogComponent } from '../../features/town/ui/dialog/trade-post-dialog/trade-post-dialog.component';
import { DojoDialogComponent } from '../../features/town/ui/dialog/dojo-dialog/dojo-dialog.component';
import { TableDialogComponent } from '../../features/town/ui/dialog/table-dialog/table-dialog.component';
import { RpsDialogComponent } from '../../features/town/ui/dialog/rps-dialog/rps-dialog.component';
import { HomeVisitDialogComponent } from '../../features/home/ui/dialog/home-visit-dialog/home-visit-dialog.component';
import { FriendAreasDialogComponent } from '../../features/town/ui/dialog/friend-areas-dialog/friend-areas-dialog.component';
import type { FriendAreasMode } from '../../core/dialogs/friend-areas.dialog';
import { CREDITS_ROLL_DIALOG } from '../../core/dialogs/credits-roll.dialog';
import { MOVE_REPLACE_DIALOG } from '../../core/dialogs/move-replace.dialog';
import { CampsService } from '../../features/home/services/camps.service';
import { isFriendAreaSlug } from '../../shared/lib/camp-housing/camps.config';
import type { RosterOrigin } from '../../core/services/database/database.service';
import { StoryTextDialogComponent } from '../../features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { HomeResidentsDialogComponent } from '../../features/home/ui/dialog/home-residents-dialog/home-residents-dialog.component';
import { HomeService } from '../../features/home/services/home.service';
import { HomeVisitStore } from '../../features/home/services/home-visit.store';
import { GardenService } from '../../features/home/services/garden.service';
import { HomeEditorStore } from '../../features/home/services/home-editor.store';
import { CAMP_PICKED_FLAG, HomeTerrainService } from '../../features/home/services/home-terrain.service';
import { HomeDeedsService } from '../../features/home/services/home-deeds.service';
import { isCampId } from '../../shared/config/terrain-registry';
import { getHouse } from '../../shared/config/home/house-registry';
import { resolveRoomEffects } from '../../features/home/lib/room-effects';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { ALL_INPUT_ACTIONS } from '../../shared/config/input-bindings.config';
import type { InputAction } from '../../shared/config/input-bindings.config';
import { FishingService } from '../../features/fishing/services/fishing.service';
import { PondOverlayService } from '../../features/fishing/services/pond-overlay.service';
import { Home3dOverlayService } from '../../features/home/services/home-3d-overlay.service';
import { Home3dWalkService } from '../../features/home/services/home-3d-walk.service';
import { HomeRendererPreferenceService } from '../../features/home/services/home-renderer-preference.service';
import { Camp3dWalkService } from '../../features/home/services/camp-3d-walk.service';
import { View3dHandoverService } from '../../features/home/services/view-3d-handover.service';
import { SceneLoadingService } from '../../core/services/scene/scene-loading.service';
import { View2dOnlyService } from '../../features/home/services/view-2d-only.service';
import { CampRendererPreferenceService } from '../../features/home/services/camp-renderer-preference.service';
import { FISHING_JUNK } from '../../shared/config/fishing/fishing.config';
import { COLOSSEUM_RENDERER_STORAGE_KEY } from '../../features/colosseum/config/colosseum-3d.config';
import { RhythmService } from '../../features/rhythm/services/rhythm.service';
import type { RhythmLane } from '../../features/rhythm/config/rhythm.config';
import { TeamLogDialogComponent } from '../../features/story/ui/dialog/team-log-dialog/team-log-dialog.component';
import { CasinoDialogComponent } from '../../features/town/ui/dialog/casino-dialog/casino-dialog.component';
import { ExpeditionResultsDialogComponent } from '../../features/dungeon/ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { RestaurantLobbyDialogComponent } from '../../features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component';
import { STORY_DIALOG_BACKDROP } from '../../features/dungeon/scenes/story-dialog-backdrop';
import { HANDBOOK } from '../../core/services/handbook/handbook';
import { SAMPLE_CREDITS_ROLL, SAMPLE_MOVE_REPLACE, SAMPLE_PIT_TUTOR, SAMPLE_RUN_RESULTS, isAuditDialog, sampleCafeLobbyData } from './audit-dialogs';
import { FloorSyncService } from '../../features/multiplayer/services/floor-sync.service';
import { DungeonActionService } from '../../features/dungeon/services/dungeon-action.service';
import { ChatService } from '../../features/multiplayer/services/chat.service';
import { PartySessionService, type TestIceServers, type TestIntentLoss } from '../../features/multiplayer/services/party-session.service';
import { MpEventLogService } from '../../features/multiplayer/services/mp-event-log.service';
import { PartyRejoinService } from '../../features/multiplayer/services/party-rejoin.service';
import { WorldConfigService } from '../../features/multiplayer/services/world-config.service';
import { SquarePaintingService } from '../../features/town/services/square-painting.service';
import { StoryDirectorService } from '../../features/story/services/story-director.service';
import type { SquareWeather } from '../../features/story/lib/square-weather';
import { ColosseumGateService } from '../../features/colosseum/services/colosseum-gate.service';
import { ColosseumRunService } from '../../features/colosseum/services/colosseum-run.service';
import { Colosseum3dViewService } from '../../features/colosseum/services/colosseum-3d-view.service';
import { ColosseumSpeedService } from '../../features/colosseum/services/colosseum-speed.service';
import { isConsumableId } from '../../features/colosseum/lib/colosseum-consumables';
import type { SquareTestChoice } from '../../features/town/services/square-painting.service';
import { RegistryService } from '../../core/services/registry/registry.service';
import { PmdReadService } from '../../core/services/pmd-read/pmd-read.service';
import { WARES_STOCK_PATH } from '../../features/town/services/wares-stock.service';
import { SavePushedEvents } from '../../core/services/sync/save-pushed';
import { SyncService } from '../../core/services/sync/sync.service';
import { DojoSessionService } from '../../features/multiplayer/services/dojo-session.service';
import type { RemotePeerEntity } from '../../features/dungeon/lib/turn-system/remote-peer-entity';
import { TradeLedgerService } from '../../features/multiplayer/services/trade-ledger.service';
import { TradePromptService } from '../../features/multiplayer/services/trade-prompt.service';
import { TradeSessionService } from '../../features/multiplayer/services/trade-session.service';
import { RescueThanksService } from '../../features/dungeon/services/rescue-thanks.service';
import type { TradeMessageKind, TradeRow } from '../../features/multiplayer/lib/trade-protocol';
import { partyTagMark } from '../../features/multiplayer/config/party-tag.config';
import { EmoteService } from '../../features/multiplayer/services/emote.service';
import { HubChatterService } from '../../features/story/services/hub-chatter.service';
import { findQuickChatGroup, quickChatKey } from '../../features/multiplayer/config/quick-chat.config';
import { DailyCycleService } from '../../core/services/daily-cycle/daily-cycle.service';
import { ServerClock } from '../../core/services/clock/server-clock.service';
import { TownRecordsService } from '../../core/services/town-ledger/town-records.service';
import { FeatureGateService } from '../../features/town/services/feature-gate.service';
import { AssetGalleryService } from '../../features/dev-tools/services/gallery/asset-gallery.service';
import type { MaterialAuditCapture, MaterialAuditSession } from '../../features/dev-tools/services/material-audit-session';
import { ModelPrefetchService } from '../../core/services/graphics/model-prefetch.service';
import type {
    GalleryKind,
    GalleryVerdict,
} from '../../shared/lib/gallery/asset-gallery';
import {
    hasScreenPixelGrid,
    installScreenPixelGrid,
    removeScreenPixelGrid,
    type PixelGridCamera,
} from '../../shared/lib/rendering/camera-pixel-grid';
import { traceFollowFrame, type FollowTraceFrame, type TracedCamera } from '../../shared/lib/rendering/follow-handback';
import {
    projectToScreenPx,
    signFlips,
} from '../../shared/lib/rendering/camera-jitter-model';
import { TEAM_NAMED_FLAG } from '../../shared/lib/team/team-name';
import type { BossArenaAmbienceReader, TestApiHookSink } from '../../features/dev-tools/services/test-api-hooks.service';

/** One damage number a screen drew (`CombatTrace.labels`). */
export interface CombatTraceLabel {
    entityId: string;
    damage: number;
    /** When the number appeared on screen, epoch ms. */
    at: number;
}

/** What `__pmdTestApi.combatTrace()` answers (doc 55 §6.1). */
export interface CombatTrace {
    labels: CombatTraceLabel[];
    log: string[];
    enemies: { id: string; hp: number; alive: boolean }[];
}

/** A floor's labels kept for `combatTrace` — far more than one fight draws. */
const COMBAT_TRACE_MAX_LABELS = 500;

/** One actor in a `cameraSample` — world position AND where it renders. */
interface CameraSampleActor {
    id: string;
    species: string;
    x: number;
    y: number;
    screenX: number;
    screenY: number;
}

/** What `__pmdTestApi.cameraSample()` answers. */
interface CameraSample {
    scrollX: number;
    scrollY: number;
    zoom: number;
    /** Is the camera on the screen-pixel scroll grid (camera-pixel-grid.ts)? */
    screenPixelGrid: boolean;
    x: number;
    y: number;
    screenX: number;
    screenY: number;
    allies: CameraSampleActor[];
}

/** What `__pmdTestApi.renderJitter()` answers. */
interface RenderJitterReport {
    zoom: number;
    screenPixelGrid: boolean;
    /** Per-frame camera scroll delta, in SCREEN px. */
    camera: number[];
    /** Per-frame leader screen-x delta. */
    leader: number[];
    /** Direction reversals in the leader series — the jitter figure. */
    flips: number;
    allies: { id: string; species: string; deltas: number[]; flips: number }[];
}

/**
 * What `__pmdTestApi.cameraFly()` takes. Points are WORLD px and name the
 * centre of the view, not its top-left scroll.
 */
interface CameraFlyOptions {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    /** Zoom at the END of the flight. Defaults to the camera's current zoom. */
    zoom?: number;
    /** Zoom at the START. Defaults to the camera's current zoom. */
    fromZoom?: number;
    ms: number;
    /** Any Phaser ease name. */
    ease?: string;
    /**
     * Hand the camera back to whatever it was following, at the zoom it had,
     * once the flight lands. On by default; off leaves it parked where the
     * flight ended (a still for the flip-book).
     */
    refollow?: boolean;
}

/** A staged peer's keys at the lake (doc 108 §5), only the ones the caller gave. */
function lakeKeysOf(peer: { fl?: number; fc?: string; fcs?: number }): { fl?: number; fc?: string; fcs?: number } {
    return {
        ...(peer.fl === undefined ? {} : { fl: peer.fl }),
        ...(peer.fc === undefined ? {} : { fc: peer.fc }),
        ...(peer.fcs === undefined ? {} : { fcs: peer.fcs }),
    };
}

/**
 * Every name a display object can be found by in the scene census.
 *
 * `texture.key` is the obvious one and is what a Sprite or an Image
 * answers. A **TileSprite does not**: it renders through a canvas texture
 * it creates for itself, so its `texture.key` is a fresh UUID and the art
 * it was built from is on `displayTexture` (Phaser's `TileSprite#setFrame`
 * reads the same field). A weather overlay is a TileSprite, which is why
 * the plain key lookup could not see one. `name` is the last resort, for
 * objects a probe labels deliberately.
 */
function sceneObjectKeys(object: unknown): string[] {
    const o = object as {
        texture?: { key?: string };
        displayTexture?: { key?: string };
        name?: string;
    };
    return [o.texture?.key, o.displayTexture?.key, o.name].filter(
        (k): k is string => typeof k === 'string' && k.length > 0,
    );
}

/**
 * Town stations e2e can open directly — the same components and data the
 * scene that owns each one opens. The pond is here by name only: it is a
 * full-view overlay rather than a dialog (owner playtest 2026-09-27), so
 * `openHubStation('pond')` puts up `PondOverlayService` instead.
 *
 * Deliberately NOT keyed by map. Doc 32 §3 moved `megashop`, `dojo`, `yard`
 * and `rps` onto the Guild Grounds and `pond` and `post` onto the Landing,
 * and every one of them opens the identical dialog there; `team` went north
 * with them and came back to the square with the owner's 2026-09-15 playtest,
 * and `post` went on to the Pelipper Post Office behind the Guild Grounds'
 * Pelipper door (doc 87 §2), without this table noticing any trip. `post`
 * opens the Post on the Market, as the postmaster does; the sorter's opening
 * counter is `openDistrictStation('sorter')` in the post office itself. It is the DIALOG, not the counter,
 * so a move costs it nothing. What it cannot do — and never could — is prove
 * the station is walkable, which is what the per-map reach specs are for.
 */
const HUB_STATION_DIALOGS: Record<
    | 'appraisal' | 'bank' | 'board' | 'casino' | 'dojo' | 'log' | 'megashop' | 'party'
    | 'post' | 'rps' | 'shop' | 'storage' | 'swapshop' | 'team' | 'tmshop' | 'waresmenu' | 'wareshop' | 'yard',
    { component: Parameters<DialogService['open']>[0]; data?: unknown; autoFocus?: string }
> = {
    shop: { component: KecleonShopDialogComponent },
    tmshop: { component: KecleonShopDialogComponent, data: { kind: 'tms' } },
    megashop: { component: KecleonShopDialogComponent, data: { kind: 'megas' } },
    // Sudowoodo's Wares (doc 22 §5.2 / doc 31 §4 D1; the Kecleon cousin's
    // until the owner's 2026-10-13 move, on the square until his stall moved
    // to the player's base on 2026-11-21: the plot's `wares` walk-up) —
    // category shelves, so a probe opens it to assert the tab strip, not
    // just a buy.
    wareshop: { component: KecleonShopDialogComponent, data: { kind: 'wares' } },
    /** What he asks first where the packs are on: quick shop, Workshop, or the shop to walk round. */
    waresmenu: { component: WaresMenuDialogComponent },
    storage: { component: StorageDialogComponent },
    team: { component: TeamManagementDialogComponent },
    board: { component: BulletinBoardDialogComponent },
    bank: { component: PersianBankDialogComponent },
    /** Xatu's appraisal (doc 30 §1.3.4): opens the deposit boxes in the bag. */
    appraisal: { component: AppraisalDialogComponent },
    /** Croagunk's Swap Shop (doc 88 §5, EX-2): exclusive items swapped for rarer ones. */
    swapshop: { component: SwapShopDialogComponent },
    party: { component: PartyDialogComponent },
    post: { component: TradePostDialogComponent, autoFocus: TRADE_POST_AUTO_FOCUS },
    dojo: { component: DojoDialogComponent },
    // Play Yard (doc 26): no `data`, so it opens on the table picker — the
    // same surface the yard's notice board opens.
    yard: { component: TableDialogComponent },
    // The hand game (doc 21 §4). Opened with no `data`, so it mints its own
    // seed and reads today's tell — the same set the station opens.
    rps: { component: RpsDialogComponent },
    /** The Team Log (doc 19): Charter page e2e opens it DOM-only. */
    log: { component: TeamLogDialogComponent },
    /**
     * Meowth's casino (doc 34): blackjack, the paid coin toss and the free
     * Daily Dig, one tab each. Opened on the blackjack tab — a probe
     * switches tabs by clicking the strip, the way a player does.
     */
    casino: { component: CasinoDialogComponent },
};

/**
 * Dev-only e2e hook (design doc 11 §1): `window.__pmdTestApi` exposes game
 * state so Playwright asserts real state instead of pixel-guessing, plus a
 * few setup shortcuts (e.g. completing the quiz without 16 clicks).
 * Installed in dev and e2e builds always; in production only behind the
 * debug-tools gate (an admin under `?debug`, the same gate as the floor-skip
 * hotkeys). Saves are client-authoritative, so this exposes nothing a
 * console user couldn't already edit in IndexedDB by hand.
 *
 * **A lazy chunk (audit PMD-06).** Nothing on the boot path imports this
 * file: `DebugToolsService.installTestApi` decides the gate and `import()`s
 * it, then attaches it to `TestApiHooks`, which is what the scenes report
 * to. `test-api-chunk.spec.ts` fails a static import from anywhere else.
 */
@Injectable({ providedIn: 'root' })
export class TestApiService implements TestApiHookSink {
    private readonly store = inject(DungeonTurnStore);
    /**
     * The store keeps log lines as `dungeon.log.*` key + params (doc 30
     * §1.7); probes read PROSE, so resolve them here in the active language
     * rather than leaking raw keys into e2e assertions.
     */
    private readonly trans = inject(TranslationService);
    private readonly titleVideo = inject(TitleVideoService);
    private readonly save = inject(SaveService);
    private readonly crafting = inject(CraftingService);
    private readonly appearance = inject(AppearanceService);
    private readonly grants = inject(ItemGrantService);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly storyState = inject(StoryStateService);
    private readonly tutorialSkip = inject(TutorialSkipControlsService);
    /** `offerTutorialSkip`'s stand-in registration, while it stands. */
    private disposeOfferedSkip?: () => void;
    private readonly run = inject(DungeonRunService);
    private readonly db = inject(DatabaseService);
    private readonly closedSave = inject(SaveDatabaseClosedService);
    private readonly assets = inject(AssetService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly camps = inject(CampsService);
    private readonly homes = inject(HomeService);
    private readonly homeVisits = inject(HomeVisitStore);
    private readonly homeEditor = inject(HomeEditorStore);
    private readonly terrains = inject(HomeTerrainService);
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly garden = inject(GardenService);
    private readonly bindings = inject(InputBindingsService);
    private readonly floorSync = inject(FloorSyncService);
    private readonly session = inject(PartySessionService);
    private readonly mpEventLog = inject(MpEventLogService);
    private readonly rejoin = inject(PartyRejoinService);
    private readonly actionService = inject(DungeonActionService);
    private readonly fishing = inject(FishingService);
    private readonly pond = inject(PondOverlayService);
    private readonly home3dOverlay = inject(Home3dOverlayService);
    private readonly home3dWalk = inject(Home3dWalkService);
    private readonly homeRenderer = inject(HomeRendererPreferenceService);
    private readonly camp3dWalk = inject(Camp3dWalkService);
    private readonly view3dHandover = inject(View3dHandoverService);
    private readonly sceneLoading = inject(SceneLoadingService);
    private readonly campRenderer = inject(CampRendererPreferenceService);
    private readonly view2d = inject(View2dOnlyService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly worldMap = inject(WorldMapService);
    private readonly handbook = inject(HANDBOOK);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly rhythm = inject(RhythmService);
    private readonly chat = inject(ChatService);
    private readonly emotes = inject(EmoteService);
    private readonly chatter = inject(HubChatterService);
    private readonly dailyCycle = inject(DailyCycleService);
    private readonly serverClock = inject(ServerClock);
    private readonly townRecords = inject(TownRecordsService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly gallery = inject(AssetGalleryService);
    private readonly modelPrefetch = inject(ModelPrefetchService);
    private readonly audioSettings = inject(AudioSettingsService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly quickSlots = inject(QuickSlotsService);
    private readonly audioGraph = inject(AudioGraphService);
    private readonly ambience = inject(AmbienceService);
    private readonly musicPlayer = inject(MusicService);
    private readonly worldConfig = inject(WorldConfigService);
    private readonly squarePainting = inject(SquarePaintingService);
    private readonly storyDirector = inject(StoryDirectorService);
    private readonly colosseumGate = inject(ColosseumGateService);
    private readonly colosseumRun = inject(ColosseumRunService);
    private readonly colosseumView = inject(Colosseum3dViewService);
    private readonly colosseumSpeedChoice = inject(ColosseumSpeedService);
    private readonly registry = inject(RegistryService);
    private readonly reads = inject(PmdReadService);
    private readonly dojo = inject(DojoSessionService);
    private readonly playerCard = inject(PlayerCardService);
    /**
     * Resolves the trade services at the first trade hook, never at install:
     * `PhaserGameComponent` builds `TradePromptService`, and its constructor
     * is the trade's boot call (`start()`, doc 54 §9 TR-5). A debug build
     * must not move that call earlier than the shipped one makes it.
     */
    private readonly injector = inject(Injector);
    /** Incoming trade kinds `tradeDropIncoming` is discarding. */
    private readonly tradeDropKinds = new Set<TradeMessageKind>();
    private tradeDropInstalled = false;

    /**
     * Live turn engine, registered by the dungeon scene while a run plays
     * (through `TestApiHooks`, which replays it when this attaches).
     */
    private turnEngine?: TurnEngine;
    private bossArenaAmbienceReader?: BossArenaAmbienceReader;

    /** Rolling VFX/damage event logs (probe instrumentation; capped). */
    private readonly particleEvents: object[] = [];
    private readonly damageEvents: object[] = [];
    /**
     * The damage numbers this screen drew on the current floor, for
     * `combatTrace` (doc 55 §6.1). Emptied when a floor's engine registers.
     */
    private readonly combatLabels: CombatTraceLabel[] = [];
    /**
     * The store's last log line when the current floor began (null: the log
     * was empty). The log is per RUN, so the floor's lines are the ones after
     * it, and a log that no longer holds it was reset by a new run.
     */
    private combatLogAfter: TurnMessage | null = null;
    /** Whether `install()` ran — the gate for push-based log entries. */
    private logsInstalled = false;
    private shopDiagnosticsInstalled = false;
    /** `installHooks` ran — a production build's gate can open only once. */
    private hooksInstalled = false;

    registerTurnEngine(engine: TurnEngine | undefined): void {
        this.turnEngine = engine;
        if (this.shopDiagnosticsInstalled) engine?.enableShopCheckoutDiagnostics?.();
        // `initTurnSystem` registers once per floor, so this is where "the
        // current floor" begins for `combatTrace`.
        if (engine) {
            this.combatLabels.length = 0;
            const messages = this.store.messages();
            this.combatLogAfter = messages[messages.length - 1] ?? null;
        }
    }

    registerBossArenaAmbienceReader(reader: BossArenaAmbienceReader | undefined): void {
        this.bossArenaAmbienceReader = reader;
    }

    /**
     * What one client drew, logged and believes about this floor's fight
     * (`__pmdTestApi.combatTrace`, doc 55 §6.1). A two-client probe reads it
     * on both screens and compares, which is the only way to see that two
     * screens disagree about one hit.
     */
    combatTrace(): CombatTrace {
        const messages = this.store.messages();
        const start = this.combatLogAfter ? messages.indexOf(this.combatLogAfter) + 1 : 0;
        return {
            labels: this.combatLabels.map(label => ({ ...label })),
            log: messages
                .slice(start)
                .map(m => translateLine(m, (k, p) => String(this.trans.instant(k, p)))),
            // The engine's own list, NOT `getAllEnemies()`: that filters
            // `hp > 0`, and a body left standing at 0 HP (doc 55 §1.3) is
            // exactly what a probe has to be able to see.
            enemies: (this.turnEngine?.debugEnemyStates() ?? []).map(e => ({
                id: e.id,
                hp: e.hp,
                alive: e.hp > 0,
            })),
        };
    }

    /**
     * Record a damage number as the dungeon scene draws it: `data.damage`
     * exactly, nothing for a hit of 0 (`showDamageNumber` draws none), and
     * stamped with when it appears, which is `visualDelayMs` after the event.
     */
    private noteCombatLabel(data: { entityId: string; damage: number; visualDelayMs?: number }): void {
        if (data.damage <= 0) return;
        this.combatLabels.push({
            entityId: data.entityId,
            damage: data.damage,
            at: Date.now() + (data.visualDelayMs ?? 0),
        });
        if (this.combatLabels.length > COMBAT_TRACE_MAX_LABELS) this.combatLabels.shift();
    }

    /**
     * Discard incoming trade messages of `kinds` on THIS page, after the
     * party room has parsed them and before `TradeSessionService` sees them:
     * a message lost in transit, on demand. `[]` lets everything through
     * again, and so does a reload (the set lives in the page).
     *
     * It wraps the party session's `onTradeMessage`, which the trade session
     * sets in its constructor, so the trade session is resolved first: a
     * trade session built afterwards would overwrite the wrapper.
     */
    private dropIncomingTrade(kinds: readonly TradeMessageKind[]): TradeMessageKind[] {
        this.injector.get(TradeSessionService);
        if (!this.tradeDropInstalled) {
            const inner = this.session.onTradeMessage;
            this.session.onTradeMessage = (message, from) => {
                if (this.tradeDropKinds.has(message.k)) return;
                inner?.(message, from);
            };
            this.tradeDropInstalled = true;
        }
        this.tradeDropKinds.clear();
        for (const kind of kinds) this.tradeDropKinds.add(kind);
        return [...this.tradeDropKinds];
    }

    /**
     * The persisted half of `resetGame` — every write, and nothing that
     * needs a frame.
     *
     * Split out because the caller runs it with Phaser's loop asleep and a
     * `finally` that wakes it: a `try` block that is one call is a `try`
     * block nobody can accidentally add a `waitFor` to.
     *
     * Order matters twice over. The save is wiped BEFORE the stores that
     * cache it are refreshed, or they cache the save that is about to
     * vanish. And the beats are re-stamped HERE rather than by the caller a
     * CDP round trip later: the square reacts to the save, so between a
     * `resetStory` that un-spends `act1.awakening` and a `markStoryBeat`
     * that spends it again there is a window in which the scene can decide
     * to play the awakening — which then owns the input for the length of a
     * cutscene, in a test that asked for none.
     */
    /**
     * Walk an in-flight cutscene to its end, a line at a time.
     *
     * There is no abort: a cutscene is an await chain — `runStoryScene` →
     * `sayStory` → the managed story box — and the only thing that advances
     * it is the box closing. So this closes it, repeatedly, and each close
     * resolves the `say()` the script is sitting on. Its `finally` then gives
     * the walker its input back, restores the camera and puts the station
     * sitters back, which is why this is better than tearing the scene down
     * underneath it.
     *
     * Runs with Phaser's loop AWAKE (see the caller): a script's staging
     * beats are Phaser timers and tweens, and they cannot resolve on a parked
     * loop.
     *
     * Bounded by lines rather than by seconds; the longest authored beat is
     * well inside this. Exhaustion explicitly fails the reset so the fixture
     * can reboot the page; it must never advertise an unsettled scene as ready.
     */
    /**
     * The starter `resetGame` last stamped — what decides whether the live
     * scene is still drawing the right leader. Null before the first reset,
     * so the first one rebuilds; that is correct, not a rounding error, since
     * the page was booted by a different code path.
     */
    private lastStarterSpecies: string | null = null;

    private async endAnyCutscene(expectedScene?: Scenes): Promise<void> {
        interface Owner extends ResetLifecycleOwner {
            cutsceneActive?: boolean;
            debugLifecyclePending?: boolean;
            settleDebugLifecycle?: () => Promise<void>;
            scene?: { key: string };
            game?: { scene?: { scenes?: Owner[] } };
        }
        const current = () => this.scenes.getCurrentScene() as unknown as Owner | undefined;
        // SceneService publishes the incoming scene before outgoing async
        // work ends. Registered visits retain ownership after that handoff.
        const owners = () => current()?.game?.scene?.scenes ?? (current() ? [current()!] : []);
        const live = () => {
            const scene = current();
            return owners().some(owner => owner.cutsceneActive === true || owner.debugLifecyclePending === true) ||
                (expectedScene !== undefined && scene?.scene?.key !== expectedScene);
        };
        let line = 0;
        const closeLine = () => {
            if (++line > 400) throw new Error('Could not settle reset lifecycle after 400 yields');
            this.dialogs.closeAll();
        };
        const diagnostics = observeResetLifecycle(owners, message => console.info(message),
            owner => this.injector.get(PokemonLoaderService).debugLoadSnapshots(owner));
        try {
            while (live()) {
                const owner = owners().find(owner => owner.debugLifecyclePending);
                if (owner?.debugLifecyclePending && owner.settleDebugLifecycle) {
                    // Await the captured owner, even if a transition publishes a
                    // different scene. Only real dialog drains spend the budget;
                    // asset, IndexedDB and rejoin latency are owned promises.
                    diagnostics.record('await owner', owner);
                    const dialogLayer = this.injector.get(Dialog);
                    let timer: ReturnType<typeof setTimeout> | undefined;
                    let rejectDrain!: (error: unknown) => void;
                    const drain = new Promise<never>((_resolve, reject) => { rejectDrain = reject; });
                    const scheduleDrain = () => {
                        if (timer !== undefined) return;
                        // CDK emits during open(), before DialogService finishes
                        // registering the ref. Close on the next task as before.
                        timer = setTimeout(() => {
                            timer = undefined;
                            try {
                                if (dialogLayer.openDialogs.length) closeLine();
                            } catch (error) { rejectDrain(error); }
                        }, 0);
                    };
                    const opened = dialogLayer.afterOpened.subscribe(scheduleDrain);
                    if (dialogLayer.openDialogs.length) scheduleDrain();
                    try {
                        await Promise.race([owner.settleDebugLifecycle(), drain]);
                    } finally {
                        opened.unsubscribe();
                        clearTimeout(timer);
                    }
                } else {
                    // Unowned cutscenes or a transition that never publishes its
                    // destination still fail with the existing bounded diagnostic.
                    closeLine();
                    await new Promise(resolve => setTimeout(resolve, 0));
                }
            }
            for (const owner of owners()) {
                diagnostics.record('final settlement', owner);
                await owner.settleDebugLifecycle?.();
            }
        } finally { diagnostics.close(); }
    }

    private async resetPersistedState(opts?: {
        starter?: { nature: string; species: string } | null;
        beats?: readonly string[];
    }): Promise<void> {
        await this.db.clearRunState();
        await this.save.resetSave();
        // The hub's "Last Expedition" slot lives in localStorage, outside
        // the save, so the wipe above does not reach it (DungeonRunService).
        this.run.clearLastRunLog();
        // So is a first-run quiz's length in progress, in this tab's session
        // storage: a test that left the quiz mid-sitting would hand the next
        // test's quiz its length, with no choice asked (quiz-sitting.ts).
        forgetQuizLength(quizResumeStorage());
        // `ProgressService` publishes the cleared set as SIGNALS. They follow
        // the doc through a live query now, so the wipe above does reach
        // them — but on the stream's schedule, and this reset is awaited by
        // a spec that reads the square's Team Alakazam gate
        // (`progress.isCleared('tiny-woods')`) next. A gate still reading the
        // previous test's clears opened the next test on a cutscene that
        // owned its input (`guild-grounds-round-trip`, "the walker never got
        // its input back"). `reset()` writes the fresh doc and publishes it
        // before it resolves.
        await this.progress.reset();
        await this.storyState.resetStory();
        for (const beat of opts?.beats ?? []) await this.storyState.markBeat(beat);
        // Its camp is picked: the window that asks would cover every spec's
        // first walk home. `oweCampPick` puts the question back.
        await this.save.setStoryFlag(CAMP_PICKED_FLAG);
        // Learn what those beats teach now: the hub's "Learned: …" notice would
        // otherwise cover the next test's view and take its first Escape.
        await this.crafting.learnTaught();
        if (opts?.starter) {
            await this.save.completeQuiz(opts.starter.nature, opts.starter.species);
        }
        // The square's one-time team-name prompt is answered, as the boot's
        // `completeQuiz` hook answers it: a reset that walks home would
        // otherwise open a dialog over the next test's square.
        await this.save.setStoryFlag(TEAM_NAMED_FLAG);
        await this.progression.refresh();
        // The Charter's rows as a SIGNAL (chat's gate reads it): the square
        // only re-evaluates on entry, and a reset that leaves the player
        // standing in it would hand the next test the previous save's gates.
        await this.featureGates.refresh();
    }

    /**
     * One unrounded render sample: the camera, the leader and every living
     * local ally, in world AND screen space.
     *
     * A method rather than an inline hook because `renderJitter` below takes
     * one of these per animation frame and diffs consecutive pairs — two
     * samplers would be two definitions of "where is it", which is the bug
     * class this whole probe exists to measure.
     */
    /**
     * `__pmdTestApi.cameraFly` — a tween on the main camera's centre and
     * zoom, with the follow parked for the flight.
     *
     * Zoom is interpolated geometrically (a constant RATIO per frame): a
     * linear zoom from 1 to 3 does most of its visible change in the first
     * third and then crawls, which reads as a lurch on film.
     */
    private cameraFly(opts: CameraFlyOptions): Promise<boolean> {
        const scene = this.scenes.getCurrentScene();
        const cam = scene?.cameras?.main;
        if (!scene || !cam) return Promise.resolve(false);
        // Phaser keeps the follow target private; the flight has to give it back.
        const follow = (cam as unknown as { _follow: Parameters<typeof cam.startFollow>[0] | null })
            ._follow;
        const lerp = { x: cam.lerp.x, y: cam.lerp.y };
        const homeZoom = cam.zoom;
        const fromZoom = opts.fromZoom ?? cam.zoom;
        const toZoom = opts.zoom ?? fromZoom;
        const place = (t: number) => {
            cam.setZoom(fromZoom * Math.pow(toZoom / fromZoom, t));
            cam.centerOn(
                opts.fromX + (opts.toX - opts.fromX) * t,
                opts.fromY + (opts.toY - opts.fromY) * t,
            );
        };
        cam.stopFollow();
        place(0);
        return new Promise(resolve => {
            scene.tweens.addCounter({
                from: 0,
                to: 1,
                duration: Math.max(0, opts.ms),
                ease: opts.ease ?? 'Sine.easeInOut',
                onUpdate: tween => place(tween.getValue() ?? 1),
                onComplete: () => {
                    place(1);
                    if (opts.refollow !== false && follow) {
                        cam.setZoom(homeZoom);
                        cam.startFollow(follow, cam.roundPixels, lerp.x, lerp.y);
                    }
                    resolve(true);
                },
            });
        });
    }

    private loadersBusy(): {
        scene: string;
        state: number;
        queued: string[];
        inflight: string[];
        processing: number;
    }[] {
        const game = this.scenes.getCurrentScene()?.game;
        if (!game) return [];
        return game.scene
            .getScenes(true)
            .filter(
                s =>
                    s.load.isLoading() ||
                    s.load.list.size > 0 ||
                    s.load.inflight.size > 0 ||
                    s.load.queue.size > 0,
            )
            .map(s => ({
                scene: s.scene.key,
                state: s.load.state,
                queued: Array.from(s.load.list, f => f.key),
                inflight: Array.from(s.load.inflight, f => f.key),
                processing: s.load.queue.size,
            }));
    }

    /**
     * Where this floor put its story objects (R81): the armed graypatch room
     * and the staged floor encounter, each with its room and whether that is
     * the stairs' room and the spawn room. Copies, so a caller cannot reach
     * into the scene.
     */
    private storyObjectDiagnostics(): {
        graypatchArmed: false | StoryObjectRoom;
        floorEncounter: (StoryObjectRoom & { tile: { x: number; y: number }; beat: string; phase: string }) | null;
    } {
        const scene = this.scenes.getCurrentScene() as unknown as
            | {
                  graypatchArmed?: false | StoryObjectRoom;
                  floorEncounterPlaced?: (StoryObjectRoom & { tile: { x: number; y: number }; beat: string; phase: string }) | null;
              }
            | undefined;
        const patch = scene?.graypatchArmed;
        const encounter = scene?.floorEncounterPlaced;
        return {
            graypatchArmed: patch ? { room: patch.room, stairsRoom: patch.stairsRoom, spawnRoom: patch.spawnRoom } : false,
            floorEncounter: encounter ? { ...encounter, tile: { ...encounter.tile } } : null,
        };
    }

    /** The live dungeon scene's leader (`DungeonScene.player`), or null off a dungeon floor. */
    private liveDungeonLeader(): { readonly direction: Direction8 } | null {
        const scene = this.scenes.getCurrentScene() as unknown as
            | { scene?: { key?: string }; player?: { direction: Direction8; sprite?: { isDestroyed?: boolean } } }
            | undefined;
        if (scene?.scene?.key !== Scenes.Dungeon) return null;
        const player = scene.player;
        return player && !player.sprite?.isDestroyed ? player : null;
    }

    /** The running `startCameraTrace`: its frames and how to stop it. */
    private cameraTraceRun: { frames: FollowTraceFrame[]; stop: () => void } | null = null;
    /** What `watchLiveBodySheets` saw on the scene it watched. */
    private liveBodySheets: { scene: string; frames: number; dead: string[]; shutdown: boolean } | null = null;

    private startCameraTrace(maxFrames: number): boolean {
        this.takeCameraTrace();
        const scene = this.scenes.getCurrentScene();
        const cam = scene?.cameras?.main as unknown as TracedCamera | undefined;
        if (!scene || !cam) return false;
        const frames: FollowTraceFrame[] = [];
        const record = () => {
            if (frames.length < maxFrames) frames.push(traceFollowFrame(cam));
        };
        // Phaser.Core.Events.POST_RENDER, by name: this chunk imports Phaser for types only.
        scene.game.events.on('postrender', record);
        this.cameraTraceRun = { frames, stop: () => scene.game.events.off('postrender', record) };
        return true;
    }

    private takeCameraTrace(): FollowTraceFrame[] {
        const trace = this.cameraTraceRun;
        this.cameraTraceRun = null;
        trace?.stop();
        return trace?.frames ?? [];
    }

    private cameraSample(): CameraSample | null {
        const scene = this.scenes.getCurrentScene() as unknown as {
            cameras?: {
                main?: {
                    scrollX: number;
                    scrollY: number;
                    zoom: number;
                    renderRoundPixels?: boolean;
                };
            };
            player?: { sprite?: { x: number; y: number } };
        };
        const cam = scene?.cameras?.main;
        const sprite = scene?.player?.sprite;
        if (!cam || !sprite) return null;
        // Phaser only snaps quads when the zoom is integral; mirror that, so
        // a sample taken at a pinched zoom is not silently rounded here.
        const round = cam.renderRoundPixels !== false;
        const project = (x: number, y: number) => ({
            screenX: projectToScreenPx(x, cam.scrollX, cam.zoom, round),
            screenY: projectToScreenPx(y, cam.scrollY, cam.zoom, round),
        });
        return {
            scrollX: cam.scrollX,
            scrollY: cam.scrollY,
            zoom: cam.zoom,
            screenPixelGrid: hasScreenPixelGrid(cam as unknown as PixelGridCamera),
            x: sprite.x,
            y: sprite.y,
            ...project(sprite.x, sprite.y),
            allies: (this.turnEngine?.getAllAllies() ?? [])
                .map(ally => {
                    // Entities carry their sprite, but `DungeonEntity` does
                    // not declare one (a remote-peer mirror has none).
                    const s = (ally as unknown as { sprite?: { x: number; y: number } }).sprite;
                    return s
                        ? {
                              id: ally.id,
                              species: ally.speciesName,
                              x: s.x,
                              y: s.y,
                              ...project(s.x, s.y),
                          }
                        : null;
                })
                .filter((a): a is CameraSampleActor => !!a),
        };
    }

    /**
     * The lazily-imported EventBus, kept so the hooks below can EMIT on it
     * (the leader switch is a scene-side event, doc 30 §1.5). Undefined
     * until `installEventLogs` resolves — a probe that fires in that window
     * gets a no-op rather than a crash.
     */
    private bus?: typeof EventBusType;
    private busEvents?: typeof AppEventsType;

    /**
     * What a PLAY_PARTICLE actually RESOLVED to (doc 30 §1.7).
     *
     * The emitted payload only says what was asked for; whether the manifest
     * had that sheet — and so whether the move's type fallback stood in — is
     * decided in the scene. A probe asserting "this swing was not invisible"
     * needs the answer, not the question, so the scene reports it here and it
     * rides the same rolling log under `event: 'particle-resolved'`.
     */
    noteParticleResolved(key: string, resolved: string[], usedFallback: boolean): void {
        // Same gate as every other log here: production without ?debug does
        // not pay an allocation per rendered particle.
        if (!this.logsInstalled) return;
        this.particleEvents.push({
            at: Date.now(),
            event: 'particle-resolved',
            key,
            resolved,
            usedFallback,
        });
        if (this.particleEvents.length > 100) this.particleEvents.shift();
    }

    /** Wire the rolling event logs (EventBus pulls Phaser in — lazy). */
    private async installEventLogs(): Promise<void> {
        const { EventBus } = await import('../../shared/events/event-bus');
        const { AppEvents } = await import('../../shared/events/event-types');
        this.bus = EventBus;
        this.busEvents = AppEvents;
        this.logsInstalled = true;
        EventBus.on(AppEvents.PLAY_PARTICLE, data => {
            this.particleEvents.push({ at: Date.now(), event: 'particle', ...data });
            if (this.particleEvents.length > 100) this.particleEvents.shift();
        });
        // Beams share the particle log: probes assert "this client rendered
        // the VFX", and which registry the art came from is not the point.
        // `event` tells the two apart for a probe that does care.
        EventBus.on(AppEvents.PLAY_BEAM, data => {
            this.particleEvents.push({ at: Date.now(), event: 'beam', ...data });
            if (this.particleEvents.length > 100) this.particleEvents.shift();
        });
        EventBus.on(AppEvents.ENTITY_DAMAGED, data => {
            this.damageEvents.push({ at: Date.now(), ...data });
            if (this.damageEvents.length > 100) this.damageEvents.shift();
            this.noteCombatLabel(data);
        });
    }

    /**
     * Put `window.__pmdTestApi` up. The GATE is not decided here: this file
     * is loaded at all only once `DebugToolsService.installTestApi` has
     * decided it (a dev or e2e build, or an admin under `?debug`), so by the
     * time this runs the answer is yes. Installs once.
     */
    install(): void {
        if (this.hooksInstalled) return;
        this.installHooks();
    }

    private installHooks(): void {
        let clearWaterProposal = () => undefined as void;
        let stadiumSprites: StadiumSpriteDiagnostics | undefined;
        let walkerTraceStop: (() => WalkerTraceRow[]) | undefined;
        let materialAudit: MaterialAuditSession | undefined;
        let materialAuditGrades = true;

        this.hooksInstalled = true;
        this.shopDiagnosticsInstalled = true;
        this.turnEngine?.enableShopCheckoutDiagnostics?.();
        // The sprite meter rides the same gate — it is instrumentation, and
        // it costs a Map insert per queued file, so production without
        // ?debug does not pay for it. A dev or e2e build has already switched
        // it on synchronously at app construction, before this chunk loaded
        // (`DebugToolsService.installTestApi`), so the first scene entry is
        // measured; in production this is where the admin's grant turns it on.
        spriteLoadMeter.install(true);
        void this.installEventLogs();

        (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = {
            stadiumSpritesStart: () => {
                if (!isDevMode() && !environment.debugHooks) return false;
                stadiumSprites?.stop();
                const game = this.scenes.getCurrentScene()?.game;
                if (!game) throw new Error('No Phaser game');
                stadiumSprites = new StadiumSpriteDiagnostics(game);
                return true;
            },
            stadiumSprites: () => (isDevMode() || environment.debugHooks) ? stadiumSprites?.report() ?? null : null,
            stadiumSpritesStop: () => {
                stadiumSprites?.stop();
                stadiumSprites = undefined;
            },
            stadiumSpritesEvict: () => {
                if (!isDevMode() && !environment.debugHooks) return false;
                const game = this.scenes.getCurrentScene()?.game;
                if (!game) throw new Error('No Phaser game');
                const loader = this.injector.get(PokemonLoaderService);
                return evictStadiumTestSprites(game, id => loader.unloadPokemon(id));
            },
            /** One species' loads in the Stadium this visit (`stadiumSpeciesLoads`); null outside it. */
            stadiumSpeciesLoads: (dexNo: string) => {
                if (!isDevMode() && !environment.debugHooks) return null;
                const club = this.scenes.getCurrentScene()?.game.scene.getScenes(true)
                    .find(scene => scene.scene.key === 'ClubScene') as (Scene & { debugLifecycleVisit?: number }) | undefined;
                if (!club) return null;
                return stadiumSpeciesLoads(club, this.injector.get(PokemonLoaderService).debugLoadSnapshots(club), dexNo);
            },
            // ─── read: live dungeon state ───
            bossArenaAmbience: () => {
                if (!isDevMode() && !environment.debugHooks) return null;
                const snapshot = this.bossArenaAmbienceReader?.();
                if (!snapshot) return null;
                return {
                    ...snapshot,
                    presentation: snapshot.presentation ? {
                        ...snapshot.presentation, origin: { ...snapshot.presentation.origin },
                        crop: snapshot.presentation.crop ? { ...snapshot.presentation.crop } : null,
                    } : null,
                    objects: snapshot.objects.map(object => ({ ...object, crop: object.crop ? { ...object.crop } : null })),
                    actors: snapshot.actors.map(actor => ({ ...actor, crop: actor.crop ? { ...actor.crop } : null })),
                    ambience: snapshot.ambience ? { ...snapshot.ambience, issues: [...snapshot.ambience.issues] } : null,
                };
            },
            dungeonState: () => ({
                dungeonActive: this.store.dungeonActive(),
                floorNumber: this.store.floorNumber(),
                // The A1-5 graypatch room armed on this floor, with the room
                // it chose and whether that is the stairs' room and the spawn
                // room (`DungeonScene.graypatchArmed`, R81); false when none
                // is armed or off a floor.
                graypatchArmed: this.storyObjectDiagnostics().graypatchArmed,
                // This floor's mid-run story encounter: beat, phase, room and
                // tile (`DungeonScene.floorEncounterPlaced`); null when none.
                floorEncounter: this.storyObjectDiagnostics().floorEncounter,
                turnNumber: this.store.turnNumber(),
                phase: this.store.phase(),
                endReason: this.store.endReason(),
                belly: this.store.belly(),
                inventory: this.store.inventory(),
                messages: this.store
                    .messages()
                    .slice(-10)
                    .map(m => translateLine(m, (k, p) => String(this.trans.instant(k, p)))),
                player: this.store.playerEntity() ?? null,
                // The way the leader's sprite faces RIGHT NOW. `player.direction`
                // is the store's snapshot, synced at turn boundaries, so a
                // face-in-place turn (Z / C / R, or the right mouse button
                // held, #4540) spends no turn and leaves it behind; this reads
                // `DungeonPlayer.direction`. Null off a dungeon floor.
                leaderFacing: this.liveDungeonLeader()?.direction ?? null,
                allies: this.store
                    .entities()
                    .filter(e => e.isAlly && !e.isPlayer)
                    .map(e => ({
                        id: e.id,
                        species: e.speciesName,
                        x: e.position.x,
                        y: e.position.y,
                        hp: e.stats.hp,
                        // Standing order (doc 30 §1.5) — the probe reads the
                        // tile it drove the ally to, and this says why.
                        tactic: this.store.allyTacticFor(e.id),
                    })),
                enemyCount: this.store.enemyCount(),
                bossCount: this.turnEngine?.getAllEnemies().filter(e => e.isBoss).length ?? 0,
                enemies: this.store
                    .entities()
                    .filter(e => !e.isPlayer && !e.isAlly)
                    .map(e => ({
                        id: e.id,
                        x: e.position.x,
                        y: e.position.y,
                        hp: e.stats.hp,
                    })),
                weather: this.store.currentWeather(),
            }),
            /** Read-only checkout/input evidence from the current floor, including peer mirrors. */
            shopCheckoutDiagnostics: (target?: { x: number; y: number }) => ({
                engine: this.turnEngine?.shopCheckoutDiagnostics(target) ?? null,
                scene: (this.scenes.getCurrentScene() as unknown as {
                    shopCheckoutInputDiagnostics?: (target?: { x: number; y: number }) => unknown;
                })?.shopCheckoutInputDiagnostics?.(target) ?? null,
            }),
            /**
             * Animation stalls the turn loop absorbed (TurnPacingReport).
             * The pacing probe diffs two snapshots of this instead of timing
             * rounds with a stopwatch — a stall is a property of the code, a
             * wall-clock round is a property of the host's spare CPU.
             * Null when no run is live.
             */
            turnPacing: () => this.turnEngine?.getPacingReport() ?? null,
            /** The floor the camera shows, in tiles, and its zoom (`scripts/capture-dungeon-upright.cjs`). */
            dungeonView: () => {
                const scene = this.scenes.getCurrentScene();
                if (scene?.scene.key !== Scenes.Dungeon) return null;
                const { width, height, zoom } = scene.cameras.main;
                const tile = zoom * DungeonConfig.TILE.TILE_SIZE;
                return { across: width / tile, down: height / tile, zoom };
            },
            /**
             * Is the floor LIVE — will `useMove`/`waitTurn` reach the round
             * loop, or be dropped on the floor?
             *
             * The gate every dungeon probe actually wants, and the one the
             * store cannot give it. `dungeonState().phase` reads 'player'
             * from the moment `startDungeon()` runs, which is before the
             * scene has built a turn engine; `dungeonActive` and
             * `floorNumber` flip mid-`advanceFloor`, while the engine is
             * still being rebuilt. This is true only once the engine's own
             * loop has reached the leader's prompt and taken up its action
             * subscription (`PlayerEntityAdapter.acceptsActions`), and false
             * again the moment a floor advance locks input.
             *
             * Two races it retires, both of which read as "the probe is
             * flaky" and neither of which is:
             *  - a move submitted into a Subject with no subscriber yet
             *    (`move-vfx-and-floor-card`: the swing simply never happened);
             *  - a second `advanceFloor()` issued into a rebuild that has
             *    already bumped the store's floor number, which re-enters the
             *    scene's advance and skips the floor the probe is waiting for
             *    (`pit-mode`, under `--workers=4`).
             */
            playerPromptReady: () => this.turnEngine?.playerAcceptsActions() ?? false,
            /**
             * Is the leader at an OPEN action prompt — the engine waiting on
             * this player's next action right now?
             *
             * `playerPromptReady()` cannot say that: it stays true between
             * prompts (an action submitted then is parked for the next one),
             * including while the leader's own action is still resolving and
             * `phase` still reads 'player'. A probe that read "ready" there
             * and pressed again spent a turn it never saw, and a tutorial tip
             * (claimed as the NEXT player phase begins, before this opens)
             * then took the prompt out from under its following press
             * (tutorial-skip, 2026-10-17). False outside a run.
             */
            playerPromptOpen: () => this.turnEngine?.playerPromptOpen() ?? false,
            /**
             * The live floor tile at (x, y): its DmaType, which secondary
             * terrain this dungeon runs, and whether the LEADER may stand
             * there (doc 30 §1.3). Reads the engine's own predicate, so a
             * probe asserts the shipped rule rather than a copy of it.
             * Null outside a run, or off the grid.
             */
            tileAt: (x: number, y: number) =>
                this.turnEngine?.describeTile({ x, y }) ?? null,
            /**
             * Client px of tile (x, y)'s centre through the live dungeon
             * camera and the canvas's box: where a real `page.mouse` press
             * lands on that tile (#4540, `dungeon-click-walk.spec.ts`). Also
             * says whether the tile is explored (a click walk crosses only
             * those) and whether the canvas is topmost there (a HUD panel
             * would take the press). Null off a dungeon floor, off the grid,
             * or outside the camera's view. Maths: `dungeon-pointer-hooks.ts`.
             */
            dungeonTileClientPoint: (x: number, y: number) => {
                const scene = this.scenes.getCurrentScene();
                if (scene?.scene.key !== Scenes.Dungeon || !this.turnEngine?.describeTile({ x, y })) return null;
                const explored = this.store.exploredTiles().includes(`${x},${y}`);
                return readDungeonTileClientPoint(scene as unknown as DungeonPointerScene, { x, y }, explored);
            },
            /** Same, for wherever the leader is standing right now. */
            tileUnderPlayer: () => {
                const player = this.store.playerEntity();
                if (!player) return null;
                return this.turnEngine?.describeTile(player.position) ?? null;
            },
            /** This floor's staircases, incl. the hidden one and whether it's been seen. */
            stairs: () => this.store.minimapStairs(),
            /**
             * The traps this floor has already given up — exactly the set the
             * minimap draws a cross on (doc 30 §1.2). A probe can assert that
             * an untripped trap is absent from it, which is the half of the
             * rule a screenshot cannot show.
             */
            seenTraps: () => this.store.minimapTraps(),
            /**
             * The floor's own clock (doc 30 §1.3): turns spent on this floor
             * and the limit in force (0 = none — a boss arena or a dojo mat).
             * `setTurnsOnFloor` winds it forward so a probe can reach the
             * wind in one step instead of a thousand. Null outside a run.
             */
            floorClock: () =>
                this.turnEngine
                    ? {
                          turnsOnFloor: this.turnEngine.getTurnsOnFloor(),
                          limit: this.turnEngine.getFloorTurnLimit(),
                      }
                    : null,
            setTurnsOnFloor: (turns: number) => this.turnEngine?.setTurnsOnFloor(turns),
            /**
             * Force the floor's sky (doc 17) — the overlay polls this store
             * signal, so setting it here is exactly what a weather move or a
             * seeded floor roll does. `turns` defaults to an ambient floor's
             * lifetime; pass a small number to watch it expire.
             */
            setWeather: (type: WeatherType, turns = 999) => this.store.setWeather(type, turns),
            clearWeather: () => this.store.clearWeather(),
            /**
             * Set the leader's belly (#5509): the hunger lines, the HUD's
             * low-belly state and the held walk's hunger stop, without
             * walking hundreds of turns to reach them. The engine's own
             * warning line still comes from its next personal tick.
             */
            setBelly: (belly: number) => {
                const now = this.store.belly();
                if (belly < now) this.store.depleteBelly(now - belly);
                else this.store.restoreBelly(belly - now);
            },
            /**
             * Force this floor's DARKNESS (doc 30 §1.3). The registry ships
             * every dungeon undarkened while the mechanic is parked with the
             * owner (doc 30 §5), so this is how you SEE it: the mask, the
             * minimap's memory and Z-targeting all read the same store
             * signal a registry row would have set on floor build.
             *
             * Takes effect immediately: the scene polls this signal and
             * mounts (or takes down) the mask on the next frame, and
             * targeting and exploration follow on the next step.
             */
            setFloorDarkness: (level: DarknessLevel) => this.store.setFloorDarkness(level),
            /** What the leader can currently see — the darkness probe's read. */
            visibility: () => {
                const area = this.turnEngine?.visibleArea() ?? null;
                return {
                    darkness: this.store.floorDarkness(),
                    lit: this.store.floorLit(),
                    masked: !!area && !area.unlimited,
                    radius: area?.radius ?? 0,
                    room: area?.room ?? null,
                    visibleTiles: area && !area.unlimited ? area.tiles.size : null,
                };
            },
            runState: () => ({
                dungeonId: this.run.dungeon()?.id ?? null,
                onBossFloor: this.run.onBossFloor(),
                runSeed: this.run.isActive() ? this.run.runSeed() : null,
                isPit: this.run.isPit(),
            }),

            /** The boss runtime's current dialogue step and agreed outcome. */
            bossEncounter: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    bossEncounter?: () => BossEncounterState | null;
                } | undefined;
                return scene?.bossEncounter?.() ?? null;
            },

            /**
             * The party's story scene on a boss floor (`scene-sync.ts`): this
             * client's phase, the host's ordered one, the actors on the board
             * and the cutscene stage, and the waiting notice. Null off a floor.
             * Two clients compare these (`boss-scene-party.spec.ts`).
             */
            partyScene: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    partyScene?: () => unknown;
                } | undefined;
                return scene?.partyScene?.() ?? null;
            },

            /** Active Phaser scene key (e.g. 'HubWorldScene') — routing asserts. */
            currentScene: () => this.scenes.getCurrentScene()?.scene.key ?? null,

            /**
             * The live scene's NEXT `transitionTo` fails the way a request it
             * waits on can: `'reject'` answers an error (a chunk or scene
             * request that came back 504), `'hang'` never answers. Once; the
             * scene's own method is back for the call after. What a road out
             * does then is the subject (`runDeparture`, owner prod
             * 2026-11-28: the camp stayed black). False with no scene.
             */
            breakNextHandoff: (mode: 'reject' | 'hang'): boolean => {
                const scene = this.scenes.getCurrentScene() as unknown as
                    | { transitionTo?: (...args: unknown[]) => Promise<void> }
                    | undefined;
                if (typeof scene?.transitionTo !== 'function') return false;
                scene.transitionTo = () => {
                    delete scene.transitionTo;
                    return mode === 'reject'
                        ? Promise.reject(new Error('Handoff failed (test API): 504 Gateway Timeout'))
                        : new Promise<void>(() => undefined);
                };
                return true;
            },

            /**
             * The Esc / START menu: is it up, and would Escape open it now?
             * `canOpen` is the component's own gate (the scene has the menu,
             * no dialog is open, the scene's veto is quiet) and is false
             * while the menu is up. Escape TOGGLES, so a spec waits on
             * `canOpen` and presses once: pressing again because the menu
             * had not painted within a second closed it on a slow runner
             * (`e2e/helpers/hub-menu.ts`).
             */
            hubMenu: () => {
                const open = this.hubMenu.open();
                const key = this.scenes.getCurrentScene()?.scene.key;
                return {
                    open,
                    canOpen:
                        !open &&
                        sceneHasHubMenu(key) &&
                        !this.dialogs.hasOpenDialogs() &&
                        this.hubMenu.sceneAllows(),
                };
            },

            // ─── party orders + leader switch (doc 30 §1.5) ───
            /**
             * Give an ally a standing order, exactly as the ground menu
             * does. Returns false for an unknown tactic rather than writing
             * junk the AI would silently read as the default.
             */
            setAllyTactic: (allyId: string, tactic: string): boolean => {
                if (!isAllyTactic(tactic)) return false;
                this.store.setAllyTactic(allyId, tactic);
                return true;
            },
            /**
             * Ask for a mid-dungeon leader switch. Returns the refusal (the
             * SAME string the menu greys the row out on) or null when the
             * request was sent — the swap itself is async in the scene, so
             * poll `dungeonState().player` for the new leader.
             */
            switchLeader: (allyId: string): string | null => {
                const refusal = leaderSwitchRefusal({
                    candidates: this.store
                        .entities()
                        .filter(e => e.isAlly && !e.isPlayer)
                        .map(e => ({
                            id: e.id,
                            speciesName: e.speciesName,
                            pokemonId: e.pokemonId,
                            tile: e.position,
                            fainted: e.stats.hp <= 0,
                        })),
                    allyId,
                    dungeonActive: this.store.dungeonActive(),
                    playerTurn: this.store.isPlayerTurn(),
                    canSwitchLeader: this.store.canSwitchLeader(),
                    locked: this.store.leaderSwitchLocked(),
                });
                if (refusal) return refusal;
                this.bus?.emit(this.busEvents!.SWITCH_DUNGEON_LEADER, { allyId });
                return null;
            },

            /**
             * Exact world position of the local player in the active scene
             * (hub or dungeon) — for picking StagePoint/waypoint coords:
             * walk to the spot, then `__pmdTestApi.playerPos()`. Null until
             * this visit's walker exists (`liveWalker`).
             */
            playerPos: () => {
                const scene = this.scenes.getCurrentScene() as unknown as { player?: SceneWalker };
                const sprite = liveWalker(scene?.player)?.sprite;
                return sprite ? { x: Math.round(sprite.x), y: Math.round(sprite.y) } : null;
            },

            /**
             * The way the live scene's walker faces ('down', 'up-left', …),
             * or null until this visit's walker exists: what a held right
             * button over a 3D walk view turns (owner 2026-11-21).
             */
            playerFacing: () => {
                const scene = this.scenes.getCurrentScene() as unknown as { player?: SceneWalker };
                return liveWalker(scene?.player)?.direction ?? null;
            },

            /**
             * Stand the live scene's walker on a world point without walking
             * there: `Body.reset`, as `DistrictScene.standOnDebugSpawn` does,
             * so the velocity goes too and the feet box follows next frame.
             * For a spec whose subject starts at a point (the club's doorway,
             * `stadium-exit`) rather than the walk to it; a route that has to
             * be walkable is `src/testing/station-reach.ts`'s to prove. False
             * with no walker body.
             */
            /**
             * Whether the live walker meets the map's walls: the scene's
             * player collider still belongs to a physics world, joins THIS
             * visit's walker sprite and an obstacles group with bodies in
             * it. A walk aimed at walls (`helpers/stall-alcove.ts`) reports it
             * when the walls did not stop the walker. Null with no walker.
             */
            walkerCollision: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: SceneWalker;
                    playerCollider?: { world?: unknown; object1?: unknown; object2?: unknown };
                    obstacles?: { getLength?: () => number };
                } | undefined;
                const sprite = liveWalker(scene?.player)?.sprite;
                if (!sprite) return null;
                const collider = scene?.playerCollider;
                const obstacles = scene?.obstacles;
                const walls = obstacles?.getLength?.() ?? 0;
                const attached = !!collider?.world && collider.object1 === sprite && collider.object2 === obstacles;
                return { attached, walls, ready: attached && walls > 0 };
            },

            /**
             * Record the live walker's sprite and body every physics step
             * and postupdate until `traceWalkerStop()` (`walker-trace-hooks.ts`):
             * what a walk that went through a wall did between its start and
             * its end. False with no scene; a second start replaces the first.
             */
            traceWalkerStart: () => {
                walkerTraceStop?.();
                const scene = this.scenes.getCurrentScene() as unknown as TracedScene | undefined;
                if (!scene) return false;
                walkerTraceStop = traceWalker(scene);
                return true;
            },
            traceWalkerStop: (): WalkerTraceRow[] => {
                const rows = walkerTraceStop?.() ?? [];
                walkerTraceStop = undefined;
                return rows;
            },

            placeWalker: (x: number, y: number) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: { sprite?: { body?: { reset?: (x: number, y: number) => void } | null } };
                };
                const body = scene?.player?.sprite?.body;
                if (!body?.reset) return false;
                body.reset(x, y);
                return true;
            },

            /**
             * How fast the live scene's walker is going this frame, in body
             * widths a second as well as world px (`walker-pace-hooks.ts`),
             * so the square's pace and the Stadium's compare (owner
             * 2026-11-26, movement parity). Null with no walker body.
             */
            walkerPace: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: PacedWalker;
                    cameras?: { main?: { zoom: number } };
                };
                return readWalkerPace(scene?.player, scene?.cameras?.main?.zoom ?? 1);
            },

            /**
             * Where on the page a world point of the live scene is, through
             * its main camera (`readWorldClientPoint`): what a real
             * `page.mouse` click or touch on that spot takes. `onCanvas` says
             * the canvas is on top there. Null off the camera's viewport.
             */
            worldClientPoint: (x: number, y: number) => {
                const scene = this.scenes.getCurrentScene();
                return scene ? readWorldClientPoint(scene as unknown as DungeonPointerScene, { x, y }) : null;
            },

            /**
             * The walker's sprite, its FRAME and its Arcade body, together.
             *
             * The three numbers that disagreed in the Articuno/Kecleon bug
             * (`shared/class/walker-body.ts`): the walk-up prompt measures
             * from the sprite, the body decides where you can stand, and the
             * offset that ties them used to assume a 32×32 frame. A probe
             * that only reads `playerPos()` cannot see the gap at all — so
             * this hands over the body's own centre, and `bodyOffsetPx` is
             * how far it has drifted from the sprite it belongs to (0, and
             * `feetDy` 8, on every frame size).
             *
             * Null off an outdoor map or before the atlas lands.
             */
            walkerBody: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: {
                        currentPokemonId?: string;
                        sprite?: {
                            texture?: { key: string };
                            x: number;
                            y: number;
                            displayOriginX: number;
                            displayOriginY: number;
                            frame?: { realWidth?: number; realHeight?: number };
                            body?: {
                                x: number;
                                y: number;
                                width: number;
                                height: number;
                                offset: { x: number; y: number };
                            };
                        };
                    };
                };
                const sprite = scene?.player?.sprite;
                const body = sprite?.body;
                if (!sprite || !body) return null;
                const centre = { x: body.x + body.width / 2, y: body.y + body.height / 2 };
                return {
                    pokemonId: scene.player?.currentPokemonId,
                    textureKey: sprite.texture?.key,
                    sprite: { x: sprite.x, y: sprite.y },
                    frame: {
                        w: sprite.frame?.realWidth ?? 0,
                        h: sprite.frame?.realHeight ?? 0,
                        originX: sprite.displayOriginX,
                        originY: sprite.displayOriginY,
                    },
                    body: { ...centre, w: body.width, h: body.height, offset: { ...body.offset } },
                    /** Body centre minus sprite x — the drift, in px. */
                    bodyOffsetPx: centre.x - sprite.x,
                    /** Body centre minus sprite y — 8 for a feet box on `y`. */
                    feetDy: centre.y - sprite.y,
                };
            },

            /** Scene-local clothing proof. [] removes it; no save or presence writes. */
            previewAccessories: (ids: readonly string[]) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: { driver?: IDungeonAnimationDriver };
                };
                return scene?.player?.driver?.setAccessories?.(ids) ?? [];
            },
            /**
             * The wardrobe for real: the leader's SAVED accessories, the
             * write the wardrobe dialog makes (`AppearanceService.set`).
             *
             * `previewAccessories` above cannot answer the multiplayer
             * question at all — it pushes ids straight at one scene's driver,
             * so it survives neither a scene change nor a reload and is never
             * broadcast. Every client dresses its ghosts off PRESENCE, and
             * presence is written from the bind on a saved value, so a probe
             * that wants to know whether a hat reaches the other player has to
             * put it on the way a player does (owner 2026-09-22; the
             * `--stadium` scenario in `scripts/mp-two-clients.mjs`).
             *
             * Returns the ids the catalogue accepted — unknown ones and a
             * second hat are dropped, exactly as they are on the wire.
             */
            equipAccessories: async (ids: readonly string[]): Promise<string[]> => {
                const leader = await this.save.getLeader();
                if (!leader) return [];
                return this.appearance.set(leader.id, ids);
            },
            accessoryCatalog: () => ACCESSORIES.map(({ id, slot, anchor }) => ({ id, slot, anchor })),
            /**
             * What the leader wears now, read back from both places a look
             * lands (Edit look, #4561): the walker's own body in the current
             * scene (`walker`, null off a map with one) and our presence row,
             * which is what every other player dresses our ghost from.
             */
            wornAccessories: (): { walker: string[] | null; presence: string[] } => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: { driver?: { getAccessories?: () => string[] } };
                };
                return {
                    walker: scene?.player?.driver?.getAccessories?.() ?? null,
                    presence: parseAccessoryIds(this.session.localPresence().accessories),
                };
            },

            /**
             * The game clock, as the simulation sees it.
             *
             * `simSecondsPerSecond` is the number that matters: the world's
             * own delta times the frames it gets, i.e. how many seconds the
             * simulation is told have passed per second that really does. 1
             * means a held key covers the ground it should; 0.2 is the slow
             * motion Phaser's unfocused/cool-down clamp used to put a
             * software renderer into, and the reason a walk probe on a GitHub
             * runner crept 3px a step (see `game-clock.ts`). A walk helper
             * that gives up prints this, so "the route is blocked" and "the
             * clock is wrong" never look alike again.
             *
             * Both averages, deliberately: `actualFps` is Phaser's own EMA and
             * `delta` is smoothed over ten frames, so the product is steady
             * enough to read, where raw-delta-over-delta for one frame is
             * noise (a frame that ran long divided by an average of ten).
             */
            frameStats: () => {
                const game = (
                    this.scenes.getCurrentScene() as unknown as {
                        game?: {
                            loop?: {
                                actualFps: number;
                                rawDelta: number;
                                delta: number;
                                inFocus: boolean;
                            };
                        };
                    }
                )?.game;
                const loop = game?.loop;
                if (!loop) return null;
                return {
                    fps: Math.round(loop.actualFps),
                    rawDelta: Math.round(loop.rawDelta),
                    delta: Math.round(loop.delta),
                    inFocus: loop.inFocus,
                    simSecondsPerSecond:
                        Math.round(((loop.actualFps * loop.delta) / 1000) * 100) / 100,
                };
            },

            /**
             * Who owns the arrow keys right now.
             *
             * A walk probe pressing into a cutscene looks exactly like a walk
             * probe pressing into a wall — both stand still — and the pond's
             * unlock scene plays on ARRIVAL at the Landing, which is where
             * those probes start walking. So they wait on this instead of
             * guessing, the way the pit spec (#606) had to for Act 1's.
             * Null outside a scene that has a walker.
             */
            walkerInput: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: SceneWalker;
                    cutsceneActive?: boolean;
                    dialogBusy?: boolean;
                    departing?: boolean;
                };
                // The last visit's walker is no walker: its input state says
                // nothing about this visit's (`liveWalker`).
                const player = liveWalker(scene?.player);
                if (!player) return null;
                return {
                    inputLocked: !!player.inputLocked,
                    cutsceneActive: !!scene.cutsceneActive,
                    dialogBusy: !!scene.dialogBusy,
                    departing: !!scene.departing,
                    uiOpen: this.dialogs.hasOpenDialogs(),
                };
            },

            /**
             * Land the main camera on its follow target NOW, instead of
             * waiting out the follow lerp. The lerp closes 10% of the gap a
             * FRAME, so the time it takes is the frame rate's: ~2s at 50fps,
             * 15s+ at the 5-7fps a software-GL runner draws. A probe that
             * needs the camera still (a screenshot mapped through the
             * camera) snaps it rather than polls it. This re-arms the same
             * follow (target, rounding, lerp, offset), which is what
             * Phaser's `startFollow` does on arrival: it puts the scroll on
             * the target at once, bounds included. Returns the scroll it
             * landed on, or null with no camera or no follow.
             */
            snapCamera: () => {
                const cam = this.scenes.getCurrentScene()?.cameras?.main;
                const follow = (cam as unknown as { _follow?: Parameters<NonNullable<typeof cam>['startFollow']>[0] | null } | undefined)
                    ?._follow;
                if (!cam || !follow) return null;
                cam.startFollow(follow, cam.roundPixels, cam.lerp.x, cam.lerp.y, cam.followOffset.x, cam.followOffset.y);
                return { scrollX: cam.scrollX, scrollY: cam.scrollY };
            },

            /**
             * Freeze (or release) the active scene's timer events — its
             * `scene.time` clock, which is what every timed bubble expires on
             * (`ChatBubbleManager`'s `delayedCall`). Rendering, tweens, input
             * and the camera keep running; only `delayedCall`s and timer
             * events stand still. For a probe that has to screenshot a
             * bubble whose life is shorter than a slow runner's round trips
             * (an emote's `BALANCE.emoteBubbleMs` is 2.2s; send to
             * screenshot measured up to 6.6s under software GL). False with
             * no scene clock.
             */
            pauseSceneTimers: (paused: boolean) => {
                const clock = this.scenes.getCurrentScene()?.time;
                if (!clock) return false;
                clock.paused = paused;
                return true;
            },

            /** Main-camera zoom of the active scene — pinch/wheel zoom asserts. */
            cameraZoom: () =>
                this.scenes.getCurrentScene()?.cameras.main.zoom ?? null,

            /**
             * The main camera's framing in screen px: where the map's bounds
             * land on the canvas, so a probe can read a letterbox (the void
             * left / right / above / below the map) without counting pixels.
             */
            cameraFrame: () => {
                const scene = this.scenes.getCurrentScene();
                const cam = scene?.cameras.main;
                if (!cam) return null;
                const pointer = scene.input?.activePointer;
                const bounds = cam.getBounds();
                const view = cam.worldView;
                const zoom = cam.zoom;
                return {
                    zoom,
                    width: cam.width,
                    height: cam.height,
                    bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
                    worldView: { x: view.x, y: view.y, width: view.width, height: view.height },
                    // Screen px of void on each side (0 when the map covers it).
                    bars: {
                        left: Math.max(0, (bounds.x - view.x) * zoom),
                        right: Math.max(0, (view.right - bounds.right) * zoom),
                        top: Math.max(0, (bounds.y - view.y) * zoom),
                        bottom: Math.max(0, (view.bottom - bounds.bottom) * zoom),
                    },
                    // The last real pointer in game px, and the world point
                    // Phaser's hit test gives it (`InputManager.hitTest` sets
                    // `worldX/Y` from this same call): a tap lands where drawn.
                    pointer: pointer
                        ? (() => {
                            const world = cam.getWorldPoint(pointer.x, pointer.y);
                            return { x: pointer.x, y: pointer.y, worldX: world.x, worldY: world.y };
                        })()
                        : null,
                };
            },

            /**
             * The hub's station table and the station its walk-up prompt is
             * currently offering (doc 08) — the REACHABILITY surface.
             *
             * `openHubStation` opens a station's dialog without the walk, so
             * a probe built on it alone can pass while the station sits
             * inside collision geometry and no player can ever get there
             * (which is exactly how Whiscash Pond shipped unreachable). This
             * returns the coordinates to walk to and the prompt the scene
             * actually resolved, so a probe can assert the walk itself.
             * Null outside the hub.
             *
             * Since doc 32 §6 H4 the square IS a district — same base class,
             * same `stationPoints`/`nearestTarget` — so this is
             * `districtStations` narrowed to the hub. Kept as its own hook
             * rather than folded away: probes use it as "the square is
             * staged" and answering `null` anywhere else is the half of the
             * contract they rely on.
             */
            hubStations: () => {
                const scene = this.scenes.getCurrentScene();
                if (scene?.scene.key !== Scenes.HubWorld) return null;
                return this.districtStationsOf(scene);
            },

            /**
             * `hubStations` for a district (doc 32 §6): the LIVE station
             * points — the map's own anchors, not the table's fallbacks — and
             * the key the walk-up prompt resolved this frame.
             *
             * Same reason the hub has one: `openDistrictStation` proves the
             * handler, never the walk, and a station inside collision
             * geometry passes every offline assertion. Null outside a
             * district scene.
             *
             * `promptReady` is the gate a walk-up probe has to wait on, and
             * the reason it is here rather than inferred: the station table
             * lands with the map (`anchorStations`), but `DistrictScene`
             * builds the `[E]` text object only AFTER `onDistrictCreate` has
             * awaited a CDN sprite per keeper, and `updatePrompt` returns
             * early while that object is missing. So for the first seconds on
             * a district EVERY station reads as "no prompt" — a probe that
             * walked up in the meantime would report the station unreachable
             * when it is merely early (which is how `landing-round-trip`
             * failed under `--workers=4` and passed alone).
             */
            districtStations: () =>
                this.districtStationsOf(this.scenes.getCurrentScene()),

            /**
             * Square v5's v4 half (owner 2026-10-22): its lamps (each one's
             * dusk state and glow alphas), its ambient animations (frame,
             * rustling) and the sleeper, plus the gate's touch strip and the
             * town's dusk now. Null outside the square and on the shipped
             * square (the fallback when v5 does not arrive).
             */
            squareV4: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    squareV4Report?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.HubWorld) return null;
                return scene.squareV4Report?.() ?? null;
            },
            /**
             * The square's townsfolk on any square: the ids the story stands
             * up this visit (`expected`) and who is standing (`standing`,
             * with their coat). Null outside the square.
             */
            squareTownsfolk: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    townsfolkReport?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.HubWorld) return null;
                return scene.townsfolkReport?.() ?? null;
            },
            /**
             * Square v5 (owner 2026-10-23): its objects (each one's depth),
             * the night (the light map's mode, ambient and lit count, each
             * window's level and depth, each lamp's level), the plants'
             * offsets, the townsfolk standing (with the shiny Psyduck's
             * coat), the keepers' depths and the leader's light where they
             * stand. Null outside the square and on the shipped square (the
             * fallback when v5 does not arrive).
             */
            /**
             * The Guild Grounds' street lamps (`guild-grounds-lamps.ts`):
             * each lamp's dusk state and glow alphas, as `squareV4` reports
             * the square's. Null off the Guild Grounds, or before its lamps
             * are up.
             */
            guildLamps: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    streetLampReport?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.DistrictNorth) return null;
                return scene.streetLampReport?.() ?? null;
            },
            /**
             * Evensong's door lamps (`EvensongScene.lampReport`, doc 71 A4-7c):
             * each lamp's dusk state and glow alphas. Null off Evensong.
             */
            evensongLamps: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    lampReport?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.RegionEvensong) return null;
                return scene.lampReport?.() ?? null;
            },
            squareV5: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    squareV5Report?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.HubWorld) return null;
                return scene.squareV5Report?.() ?? null;
            },
            /**
             * Pin this session's square without `?dev` or an admin: 'v5'
             * (optionally read from `base`, a folder holding its export —
             * `?square-v5-base=`'s seam), 'shipped' (5327.png, the fallback
             * when v5 does not arrive), or null to lift the pin. Debug hooks
             * only (`SquarePaintingService.useTestSquare`). Applies on the
             * next square entry: follow it with `reenterScene()`.
             */
            useSquare: (choice: SquareTestChoice | null, base?: string) =>
                this.squarePainting.useTestSquare(choice, base),
            /**
             * Pin the square's Movement 3 weather, whatever the story or the
             * day ('rain' | 'sun'), or lift the pin with null: Dev tools →
             * Time and previews → Square weather, without `?dev`. A standing
             * square redraws at once; follow it with `reenterScene()` to test
             * an entry. A spec lifts it in its `finally`.
             */
            pinSquareWeather: (weather: SquareWeather | null) => {
                this.storyDirector.pinSquareWeather(weather ?? undefined);
            },
            /**
             * The square's weather at its last fade-in (owner playtest
             * 2026-11-29): the weather up, the gate's verdict ('ready', or
             * 'timed-out' past `BALANCE.squareWeatherReadyCapMs`), when the
             * gate opened and when the fade-in began (both
             * `performance.now()`, so `readyAt <= revealAt` is "the square
             * faded in on its weather"), and the rain's drops and rings at
             * the gate. Null off the square, or before this visit's gate.
             */
            squareWeatherEntry: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    squareWeatherEntryReport?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.HubWorld) return null;
                return scene.squareWeatherEntryReport?.() ?? null;
            },

            // ─── party chat (doc 23) ───
            /**
             * Send chat as the local player: a Quick Chat phrase id
             * ('context.wait' or its full story.quickchat.* key) sends
             * Quick Chat; anything else is Team Talk (opt-in bypassed —
             * this is the e2e hook, receive-side opt-in still applies).
             */
            sendChat: (input: string): boolean => {
                // quickChatKey('') yields the story.quickchat key prefix
                // (built, not a literal — the story-key validator scans literals)
                const prefix = quickChatKey('');
                const phraseId = input.startsWith(prefix)
                    ? input.slice(prefix.length)
                    : input;
                if (findQuickChatGroup(phraseId)) return this.chat.sendQuickChat(phraseId);
                return this.chat.sendTeamTalk(input, true);
            },
            /** The session chat log (ordered, capped) — two-peer e2e asserts. */
            /**
             * Would the next line be accepted, or is the send throttle
             * (`BALANCE.chatRateLimitMs`) still shut? Reading it does not
             * spend the budget, so a probe spacing two lines can wait on
             * this instead of out-sleeping the interval.
             */
            chatReady: () => this.chat.canSend(),
            /**
             * The multiplayer event log (doc 51 §5): party, world and floor
             * sync on one clock, peers as aliases, no payloads. A copy.
             */
            mpLog: () => this.mpEventLog.snapshot(),
            chatLog: () =>
                this.chat.entries().map(e => ({
                    peerId: e.peerId,
                    name: e.name,
                    kind: e.kind,
                    phraseId: e.phraseId,
                    text: e.text,
                    ts: e.ts,
                    seq: e.seq,
                })),
            /**
             * How many chat bubbles the active scene is currently floating
             * over its sprites (doc 23: a sent line bubbles over your own
             * Pokemon, hub-world.scene.ts's CHAT_BUBBLE handler). Timed
             * canvas text, so — exactly like `hubChatter` above — this is the
             * only way to assert on the layer from outside. null when the
             * scene has no bubble manager (pre-game scenes).
             */
            chatBubbleCount: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    chatBubbles?: { count(): number };
                } | null;
                return scene?.chatBubbles?.count() ?? null;
            },

            /**
             * The same bubbles, each with the numbers that decide whether it
             * is CRISP (W7a — owner playtest 2026-09-15, "a little blurry").
             * `metrics.rasterGlyphPx === metrics.canvasGlyphPx` is the whole
             * rule: one texel of the text raster covering one pixel of the
             * game's fixed 1920x1080 backing store. Also carries the camera
             * zoom the bubble was rasterised for and its whole-pixel
             * position. Empty array when the scene has no bubble layer.
             */
            chatBubbles: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    chatBubbles?: {
                        describe(): { speakerId: string; text: string; metrics: unknown }[];
                    };
                } | null;
                return scene?.chatBubbles?.describe() ?? [];
            },

            /**
             * R22: for every world label and bubble text the active scene
             * draws, device px per texel and the corner's sub-pixel offset,
             * read off the quad handed to the GPU on the next frame against
             * the canvas's device-pixel box. Crisp is 1 and 0. See
             * `world-text-probe.ts`; null before a scene exists.
             */
            worldTextPixelGrid: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as Scene | null;
                if (!scene?.game) return null;
                const { probeWorldTextGrid } = await import(
                    '../../shared/lib/canvas-text/world-text-probe'
                );
                return probeWorldTextGrid(scene);
            },

            /**
             * Every world label the current scene holds, with the CSS px its
             * glyph box reaches the screen at and whether it is held to the
             * readable floor (owner 2026-10-22: prompts unreadable on a phone
             * in the Guild Grounds). See `probeWorldTextSizes`; null before a
             * scene exists.
             */
            worldTextSizes: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as Scene | null;
                if (!scene?.game) return null;
                const { probeWorldTextSizes } = await import(
                    '../../shared/lib/canvas-text/world-text-probe'
                );
                return probeWorldTextSizes(scene);
            },

            /**
             * Draw one damage number over the dungeon leader through the
             * scene's own `showDamageNumber` (the visual only: no HP moves, no
             * event fires), so a probe has a readable dungeon label to
             * measure at whatever zoom the camera is at. False off a floor.
             */
            popLeaderDamageNumber: (damage: number) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    showDamageNumber?: (entityId: string, damage: number) => void;
                } | null;
                if (scene?.scene?.key !== Scenes.Dungeon || typeof scene.showDamageNumber !== 'function') return false;
                scene.showDamageNumber('player', damage);
                return true;
            },

            /**
             * Bring the "Press START" screen up over whatever scene is live —
             * the suite boots with `?title=0`, past it — so a probe can
             * measure its lines. Confirming it (Enter) goes on to the main
             * menu as on a real load; poll `currentScene()` for 'TitleScene'.
             */
            showTitleScreen: () => {
                const scene = this.scenes.getCurrentScene();
                if (!scene) return false;
                scene.scene.start(Scenes.Title, { fadeFrom: 'black' });
                return true;
            },

            /**
             * The title screen's film boxes in client px: the poster, the
             * loop once it plays (null when it is not drawn), and the
             * canvas. Null off the title screen. A layout probe holds them
             * equal to the intro's `<video>` (`showIntroFilm`), since both
             * are placed by `filmRect`.
             */
            titleFilmRects: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    scene?: { key?: string };
                    filmClientRects?: () => unknown;
                } | null;
                if (scene?.scene?.key !== Scenes.Title || typeof scene.filmClientRects !== 'function') return null;
                return scene.filmClientRects();
            },

            /**
             * Raise the intro film's layer and its Skip button over the live
             * scene, as the intro does a beat into the film — the suite boots
             * with `?title=0`, past it — so a layout probe can measure the
             * picture (`.pmd-intro-video`) and the button
             * (`[data-intro-skip]`). Nothing plays: the box is layout, and
             * the film's sound needs the boot gate's gesture. Pressing the
             * button does nothing here (no IntroScene listens). Take it down
             * with `hideIntroFilm`.
             */
            showIntroFilm: () => {
                void this.titleVideo.prepare({ video: String(this.trans.instant('title.intro.aria')) });
                this.titleVideo.reveal();
                this.titleVideo.showSkip(
                    `${this.trans.instant('title.intro.skip')} ▸`,
                    String(this.trans.instant('title.intro.skip_aria')),
                );
                return this.titleVideo.skip() !== null;
            },

            /** Take `showIntroFilm`'s layer down, as the intro does when it ends. */
            hideIntroFilm: () => {
                this.titleVideo.teardown();
            },

            /**
             * Doc 47 P4-7: the NEXT frame's Phaser render-node tree, as
             * `renderNodes.debugToString()` prints it — which node ran under
             * which, one per line. For renderer work (R22 would have wanted
             * it). The F3 menu's "Render graph" button is the same capture.
             * Null before a scene exists; rejects, naming why, when no frame
             * is coming (Canvas renderer, parked loop, hidden tab). See
             * `render-graph.ts`.
             */
            renderGraph: async (): Promise<string | null> => {
                const game = this.scenes.getCurrentScene()?.game;
                if (!game) return null;
                const { captureRenderGraph } = await import(
                    '../../shared/lib/rendering/render-graph'
                );
                return captureRenderGraph(game);
            },

            /**
             * The live renderer's `type`: `Phaser.WEBGL` (2) or `Phaser.CANVAS`
             * (1, the render-failure page's "Play with simple graphics"); null
             * before a scene exists.
             */
            rendererType: (): number | null => this.scenes.getCurrentScene()?.game?.renderer?.type ?? null,

            // ─── emotes (doc 23 §11) ───
            /**
             * Play an emote as the local player, by registry id
             * ('emoji.happy') or by wheel slot index.
             *
             * Goes through `EmoteService`, not `ChatService`, so the probe
             * exercises the OWNERSHIP check too — an id this save does not
             * own returns false here exactly as the wheel would refuse it.
             */
            playEmote: (idOrSlot: string | number): boolean =>
                typeof idOrSlot === 'number'
                    ? this.emotes.playSlot(idOrSlot)
                    : this.emotes.play(idOrSlot),
            /**
             * The wheel's state: what is in each slot, and what this save
             * owns. Canvas and CDK are both out of reach of a DOM query for
             * the parts that matter, and the slot ORDER is the thing a probe
             * needs in order to press the right spoke.
             */
            emoteWheel: () => ({
                open: this.emotes.wheelOpen(),
                slots: [...this.emotes.slots()],
                owned: [...this.emotes.owned()].sort(),
            }),
            /** Put an emote in a slot (or clear it) — the arranging panel's API. */
            setEmoteSlot: (index: number, emoteId: string | null) =>
                this.emotes.setSlot(index, emoteId),
            /** Re-derive ownership after a belt / prize / ledger row moved. */
            refreshEmotes: () => this.emotes.refresh(),
            /**
             * The manifest animation the local walker's body shows now
             * (`PMDAnimationDriver.shownAnimation`: 'Idle', 'Walk', an anim
             * emote's 'Pose'); null with no walker. What proves an emote
             * reached the body, which the canvas keeps from a DOM query.
             */
            walkerAnimation: (): string | null => {
                const scene = this.scenes.getCurrentScene() as unknown as
                    | { player?: { driver?: { shownAnimation: string | null } } }
                    | undefined;
                return scene?.player?.driver?.shownAnimation ?? null;
            },

            /**
             * Ambient town chatter (doc 20 §5): what the square has said in
             * earshot this session, in order. The bubbles are timed canvas
             * text, so this — like the Team Log page it mirrors — is the
             * only way to assert on the layer from outside.
             */
            hubChatter: () =>
                this.chatter.overheard().map(line => ({
                    speaker: line.speaker,
                    speakerName: line.speakerName,
                    text: line.text,
                })),
            /**
             * Hush the town (or let it talk again). Hushed, nothing new is
             * picked, and the exchange in flight is cut now: its pending
             * next line and its bubble go, so no line already on its way can
             * land later. A probe that reads the screen around the walker
             * owns the square this way; it must not rely on being out of
             * earshot, because `resetGame` hands every test the walker at
             * the square's spawn, 43 px from Ampharos (earshot is 96), and
             * an exchange he starts there plays its next line on the scene
             * clock wherever the walker is moved to (deploy run
             * 40291024608). `resetGame` lifts it.
             *
             * Dev and e2e builds only: production admin hooks (`?debug`) do
             * not open this gate, so no player's town can be silenced.
             */
            hushChatter: (on: boolean) => {
                if (!isDevMode() && !environment.debugHooks) return false;
                this.chatter.hush(on);
                if (on) {
                    (this.scenes.getCurrentScene() as unknown as {
                        chatterLayer?: { destroy(): void };
                    } | undefined)?.chatterLayer?.destroy();
                }
                return this.chatter.hushed();
            },

            // ─── read: persistence ───
            getProfile: () => this.save.getProfile(),
            getRoster: () => this.save.getRoster(),
            getBag: () => this.save.getBag(),
            feedGummi: (memberId: string, itemId: string) => this.save.feedGummi(memberId, itemId),
            feedableGummis: (memberId: string) => this.save.feedableGummis(memberId),
            getStorage: () => this.save.getStorage(),
            getMissions: () => this.save.getMissions(),
            isQuizCompleted: () => this.save.isQuizCompleted(),
            highestUnlockedIndex: () => this.progress.highestUnlockedIndex(),

            // ─── setup shortcuts (deterministic e2e arrangement) ───
            completeQuiz: async (nature: string, starter: string) => {
                // Remembered, so the first `resetGame` of a worker does not
                // rebuild a square that is already drawing the right leader.
                // The BOOT stamps the starter through this hook, and without
                // the note `lastStarterSpecies` would still be null and the
                // very first reset would restart the scene for nothing.
                this.lastStarterSpecies = starter;
                // …and the square's one-time team-name prompt is spent with
                // it, like the entry beats the boot spends: a suite that has
                // nothing to say about the team's name must not find a dialog
                // waiting in the square. A spec of the prompt clears it with
                // `setStoryFlag('team-named', false)`.
                const leader = await this.save.completeQuiz(nature, starter);
                await this.save.setStoryFlag(TEAM_NAMED_FLAG);
                return leader;
            },
            /**
             * Rename the team — the name a peer's client floats over this
             * player's head. Presence and chat follow the profile
             * (`SaveService.profileChanges`), so a rename mid-session reaches
             * both; setting it before joining still saves a re-announce.
             */
            setTeamName: (name: string) => this.save.updateProfile({ teamName: name }),
            /** The one-time partner pick (doc 13 §13) without the dialog. */
            recruitPartner: (species: string) => this.save.recruitPartner(species),
            /** Mark a structured story beat done (e.g. 'act1.awakening'). */
            markStoryBeat: (beat: string) => this.storyState.markBeat(beat),
            /**
             * Stamp the game day a clock-anchor beat played on (today's on
             * `ServerClock` when `day` is absent; null forgets it), as the
             * director does after the beat plays. With `markStoryBeat`, a
             * Lantern Festival played today, whose lanterns linger
             * (`festival-afterglow.ts`):
             *   await __pmdTestApi.markStoryBeat('act2.jirachi-day-4')
             *   await __pmdTestApi.setStoryClockDay('act2.jirachi-day-4')
             */
            setStoryClockDay: (beat: string, day?: string | null) =>
                this.storyState.setClockDay(beat, day === undefined ? this.serverClock.gameDay() : day, { overwrite: true }),
            /**
             * The story browser's "Play" for one beat, headless (needs `?dev`):
             * park the real save in the dev slot, write the state just before
             * `beatId` and travel where it plays, so the real scene code plays
             * it. Resolves the refusal (`gate`, `busy`, `no-point`…) or null.
             *   await __pmdTestApi.storyJump('act4.names')
             */
            storyJump: async (beatId: string) => {
                const dev = this.injector.get(StoryDevService);
                const refused = await dev.enterSlot();
                if (refused) return refused;
                const row = dev.points().find(point => point.beatId === beatId);
                return row ? dev.jumpTo(row.index, { travel: true }) : 'no-point';
            },
            /**
             * A Team Log scene ledger replay as it stands
             * (`SceneLedgerStageService`): its phase, whether a replay's
             * throwaway save is parked, and the live scene's key and the
             * species standing on its cutscene stage (a district's
             * `sceneStage`, a dungeon's `cutsceneStage`).
             *   await __pmdTestApi.sceneReplay()
             */
            sceneReplay: () => {
                const status = this.injector.get(SceneLedgerStageService).status();
                const scene = this.scenes.getCurrentScene() as unknown as
                    | {
                          scene: { key: string };
                          sceneStage?: { actorFrames?: () => readonly { species: string }[] } | null;
                          cutsceneStage?: { actorFrames?: () => readonly { species: string }[] } | null;
                      }
                    | undefined;
                const stage = scene?.sceneStage ?? scene?.cutsceneStage;
                return {
                    phase: status?.phase ?? null,
                    parked: this.storyDev.replaying(),
                    scene: scene?.scene.key ?? null,
                    actors: (stage?.actorFrames?.() ?? []).map(frame => frame.species),
                };
            },
            /**
             * Play a player's scene pack (doc 90 §2, PS-5) on the scene the
             * player stands in, as the shelf's Play does: the pack (or a
             * pack file) as JSON text, read and held to the game's validator
             * first. `premises` answers the pack's premises (absent: each is
             * asked in the box). Resolves when the sitting is over.
             *   await __pmdTestApi.playScenePack(JSON.stringify(pack), {})
             */
            playScenePack: async (text: string, premises?: Record<string, string>) => {
                const english: unknown = this.injector.get(TranslateService).translations['en'];
                const read = await readAndValidateScenePack(text, gameScenePackRegistries({ english }));
                if (!read.ok) return { ok: false as const, reason: read.reason, issues: [...read.issues] };
                const played = await this.injector.get(ScenePackPlayerService).play(read.pack, premises ? { premises } : { premises: 'ask' });
                if (!played.ok) return { ok: false as const, reason: played.reason, issues: [] };
                return { ok: true as const, reason: played.result.reason, blocksPlayed: played.result.blocksPlayed, choices: Object.fromEntries(played.result.choices) };
            },
            /**
             * Put up a story box reading `lines`, opened as incidental flavour
             * is (dismissable, the default backdrop). For a probe whose subject
             * is how the box is READ — taps on the page around it
             * (`story-tap-advance.spec.ts`) — not what a scene says in it.
             */
            sayStory: (lines: string[]) => {
                this.dialogs.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, { data: { lines } });
                return true;
            },
            earnMoney: (amount: number) => this.save.earnMoney(amount),
            /**
             * Move carried Poké into Persian's vault, the bank's own Deposit
             * (`SaveService.depositMoney`): false and no change when short.
             * With `earnMoney`, how a spec arranges BANKED money for a vault
             * spend (a deed, a yard upgrade) without the counter's clicks.
             */
            depositMoney: (amount: number) => this.save.depositMoney(amount),
            /** Whiscash Pond probes: drive and read the lake's bite and reel. */
            fishingState: () => ({
                active: this.fishing.active(),
                phase: this.fishing.phase(),
                rod: this.fishing.rod(),
                messages: [...this.fishing.messages()],
                /** The reel's band, fish and meter while a fish is on (0..1 up the column). */
                reel: this.fishing.snapshot3d()?.reel ?? null,
            }),
            /**
             * The pond overlay itself (owner playtest 2026-09-27: full view,
             * not a dialog). `close()` resolves once the lake has gone and
             * woken Phaser — the same order the reset below relies on.
             */
            pond: {
                open: () => {
                    void this.pond.open();
                    return true;
                },
                close: () => this.pond.close(),
                isOpen: () => this.pond.isOpen(),
            },
            /**
             * The Colosseum's 2D/3D choice, the same way: `resetGame` stores
             * 2D, and only the test of the default view clears it.
             */
            colosseumRendererPreference: {
                clear: () => this.colosseumView.clearChoice(),
                state: () => ({
                    choice: this.colosseumView.choice(),
                    stored: localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY),
                }),
            },
            /**
             * The room's renderer. A player's is always 3D (2D is the last
             * resort after a failure, and nothing is stored); every reset
             * pins 2D for this page, `clear()` takes the pin off and
             * `pin2d()` puts it back.
             */
            homeRendererPreference: {
                clear: () => this.homeRenderer.clearChoice(),
                pin2d: () => this.homeRenderer.setRenderer('2d'),
                state: () => ({
                    choice: this.homeRenderer.choice(),
                    renderer: this.homeRenderer.renderer(),
                }),
            },
            /**
             * The camp's 3D view (ticket #3303, B3D-10): this page's camp
             * renderer and whether the view is offered, up or
             * interrupted. Every reset pins 2D, as it does for the room;
             * a test opens 3D through the real J or the dock's button. The
             * live renderer's probe is `camp3d` (state, bench), installed
             * by the view once the camp is drawing.
             */
            campRendererPreference: {
                clear: () => this.campRenderer.clearChoice(),
                pin2d: () => this.campRenderer.setRenderer('2d'),
                state: () => ({
                    choice: this.campRenderer.choice(),
                    renderer: this.campRenderer.renderer(),
                    offered: this.camp3dWalk.offered(),
                    open: this.camp3dWalk.isOpen(),
                    interrupted: this.camp3dWalk.interrupted(),
                }),
            },
            /**
             * The home editor's 3D view (ticket #1583). `enable()` turns the
             * feature on for THIS page — `BALANCE.home3dEnabled` ships off,
             * and the suite has to see the "3D view" button without a build
             * of its own; `resetGame` turns it off again. The button is
             * the editor's real one. `close()` resolves
             * once the view has gone and Phaser is awake. The live
             * renderer's probe is `home3d` (state, bench), installed by the
             * view once the room is drawn.
             */
            /**
             * The furniture material audit (#4820; dev or `debugHooks`
             * only): the model viewer's stage on a hidden canvas, a model
             * at a time on its neutral stage. `capture(id)` answers the
             * id's audit row and its lit and albedo shots as PNGs
             * (`material-audit-session.ts`). Driven by
             * `scripts/capture-furniture-material-audit.cjs`, never a spec.
             */
            materialAudit: {
                /** The targets (every furniture id with a shipped model, family order), the families and the numbers. */
                plan: async () => {
                    if (!isDevMode() && !environment.debugHooks) return null;
                    const { materialAuditPlan } = await import('../../features/dev-tools/lib/material-audit/audit-plan');
                    return materialAuditPlan();
                },
                /** `grades: false` shoots the files without their color grades (the audit's "before"). */
                open: async (options: { grades?: boolean } = {}): Promise<boolean> => {
                    if (!isDevMode() && !environment.debugHooks) return false;
                    const grades = options.grades !== false;
                    if (materialAudit && materialAuditGrades === grades) return true;
                    materialAudit?.close();
                    const { openMaterialAuditSession } = await import('../../features/dev-tools/services/material-audit-session');
                    materialAudit = await openMaterialAuditSession({
                        resolveUrl: relative => this.assets.getAssetUrl(relative),
                        manifest: () => this.modelPrefetch.manifest(),
                        grades,
                    });
                    materialAuditGrades = grades;
                    return true;
                },
                capture: async (id: string): Promise<MaterialAuditCapture> => {
                    if (!materialAudit) return { ok: false, id, reason: 'materialAudit.open() first' };
                    return materialAudit.capture(id);
                },
                close: () => {
                    materialAudit?.close();
                    materialAudit = undefined;
                },
            },
            home3dOverlay: {
                enable: (on = true) => this.home3dOverlay.setForced(on),
                close: () => this.home3dOverlay.close(),
                isOpen: () => this.home3dOverlay.isOpen(),
            },
            /**
             * Which layer is on screen over the game, read each animation
             * frame by a spec sampling a view swap (decorate-entry's 3D
             * journey): `hold`, a Decorate swap's held 3D picture
             * (`View3dHandoverService`); `curtain`, the loading curtain black
             * over everything (`coverOpaque`); `black`, Phaser's canvas shown
             * with its camera faded all the way out (a door's fade, held);
             * `2d`, Phaser's canvas shown with a picture on it; `3d`, a 3D
             * view up with Phaser's canvas hidden; `none`, neither. A state probe, never a screenshot: the canvas's own
             * visibility is what the park sets (`hideCanvasUntilFreshFrame`).
             */
            view3dLayers: () => {
                const canvas = (this.scenes.getCurrentScene()?.game as { canvas?: HTMLCanvasElement } | undefined)?.canvas;
                const phaserVisible = !!canvas && canvas.style.visibility !== 'hidden';
                const hold = this.view3dHandover.hold();
                const curtain = this.sceneLoading.coverOpaque();
                const surfaces = {
                    walk: this.home3dWalk.isOpen(),
                    camp: this.camp3dWalk.isOpen(),
                    editor: this.home3dOverlay.isOpen(),
                };
                const threeUp = surfaces.walk || surfaces.camp || surfaces.editor;
                const shade = cameraShade(this.scenes.getCurrentScene()?.cameras?.main)?.alpha ?? 0;
                const layer = hold?.phase === 'holding' ? 'hold'
                    : curtain ? 'curtain'
                        : phaserVisible ? (shade >= 0.99 ? 'black' : '2d')
                            : threeUp ? '3d' : 'none';
                return {
                    layer,
                    phaserVisible,
                    hold: hold?.phase ?? null,
                    holdFrame: !!hold?.frame,
                    holdIndicator: !!hold?.indicator,
                    curtain,
                    curtainUp: !!this.sceneLoading.curtain(),
                    shade,
                    ...surfaces,
                    renderer: { room: this.home3dWalk.renderer(), camp: this.campRenderer.renderer() },
                };
            },
            /**
             * Phaser's loop, as a 3D view parks it: `running` is false while
             * it sleeps, and `frame` only counts while it runs — so "awake"
             * is a frame number that moves, not a flag that says so.
             */
            phaserLoop: () => {
                const loop = (
                    this.scenes.getCurrentScene() as unknown as {
                        game?: { loop?: { running: boolean; frame: number } };
                    } | undefined
                )?.game?.loop;
                return loop ? { running: loop.running, frame: loop.frame } : null;
            },
            /** The player's Cast — from rest, or after a result card. */
            castFishing: () => this.fishing.cast(),
            startFishing: () => this.fishing.start(),
            fishingPress: () => this.fishing.press(),
            /** Hold (or let go of) the reel, as the player's key/button/finger does. */
            fishingHold: (on: boolean) => this.fishing.setReelHold(on),
            /** The reference controller reels every cast until turned off (a probe's way to a landing). */
            fishingAutoReel: (on: boolean) => this.fishing.autoReelForTest(on),
            endFishing: () => this.fishing.end(),
            /**
             * Script the next bite from the junk table: `junkId` is a
             * FISHING_JUNK id ('berry', 'furniture-driftwood-shelf', ...),
             * `berryItemId` picks the berry (or the material). Replaces one roll outright, so a
             * probe can land each item kind on demand.
             */
            pinFishingCatch: (junkId: string, berryItemId: string | null = null) => {
                const junk = FISHING_JUNK.find(entry => entry.id === junkId);
                if (!junk) throw new Error(`unknown fishing junk: ${junkId}`);
                this.fishing.pinNextCatch({
                    kind: 'junk',
                    junk,
                    berryItemId:
                        junk.kind === 'berry'
                            ? (berryItemId ?? 'oran_berry')
                            : junk.kind === 'material'
                              ? (berryItemId ?? junk.itemIds?.[0] ?? null)
                              : null,
                });
            },
            /** The catch card as drawn, including where the item went. */
            fishingCard: () => this.fishing.lastCatch(),
            /** Leave the pond like the player does (may offer the make-room panel). */
            leaveFishing: () => this.fishing.leave(),
            /** What the pond would say Whiscash is holding. */
            fishingHeld: () => this.fishing.heldForYou(),
            storageContents: () => this.save.getStorage(),
            addToBag: (itemId: string, qty: number) => this.save.addToBag(itemId, qty),
            /**
             * Rescue thank-yous (#2027), through the service hub entry and
             * the expedition board use. `offerRescueThanks` opens the picker
             * the rescued player sees after an answered SOS and resolves
             * immediately (the spec drives the dialog);
             * `receiveRescueThanks` is the rescuer's town-visit pass — add,
             * collect — and starts the announcement without waiting on it,
             * resolving to the thanks ids it collected.
             */
            offerRescueThanks: (jobId: number, rescuerName: string | null = null) => {
                void this.injector.get(RescueThanksService).offer(jobId, rescuerName);
                return true;
            },
            receiveRescueThanks: async () => {
                const thanks = this.injector.get(RescueThanksService);
                const received = await thanks.receivePending();
                void thanks.announce(received);
                return received.map(entry => entry.thanksId);
            },
            rescueThanksJournal: async () => (await this.save.getProfile()).rescueThanksJournal ?? {},
            /**
             * Forced-grant probes (owner playtest 2026-09-12). `grantItem`
             * drives the real ledger path, so a probe can reproduce the
             * full-bag/full-storage dead end and watch the make-room panel
             * open; `owedGrants` is what is still undelivered.
             */
            grantItem: (id: string, itemId: string, qty = 1, interactive = true) =>
                this.grants.grant({ id, itemId, qty, source: 'mission', interactive }),
            owedGrants: () => this.grants.owedCount(),
            /** Deliver everything owed — the same call hub entry makes. */
            drainGrants: (interactive = true) => this.grants.drain({ interactive }),
            bagContents: () => this.save.getBag(),
            /** Every storage limit, `{ kangaskhan, home, materials }`, each `{ used, cap, locked }` (doc 57). */
            storageUsage: () => this.save.getStorageUsage(),
            acceptMission: (mission: Mission) => this.save.acceptMission(mission),
            /**
             * Finish an accepted job without the dungeon — the same queued
             * write the scene's outlaw/client/escort completions make, so
             * the state machine applies (false = refused).
             */
            completeMission: (id: string) => this.save.completeMission(id, {}),
            /**
             * The daily jobs of today's game day on `ServerClock`, as a team
             * that has reached every dungeon is first shown them. Not this
             * save's own board: that is the dialog's, from what it has reached.
             */
            todaysBoard: () => dailyJobsFor({
                dateUtc: this.serverClock.gameDay(),
                reached: DUNGEON_REGISTRY.map(dungeon => dungeon.id),
                posted: [],
            }),
            startTutorialRun: async (seed?: number) => {
                const scene = this.scenes.getCurrentScene();
                if (!scene) return false;
                this.run.startTutorialRun(seed);
                await (scene as BaseScene).transitionToLazy(Scenes.Dungeon);
                return true;
            },
            tutorialState: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    tutorialState?: () => unknown;
                };
                return scene?.tutorialState?.() ?? null;
            },
            /**
             * Offer the tutorial skip on the live floor without a tutorial
             * run (R70's layout probe, `ui-scale-probe`): a stand-in
             * registration with the real `TutorialSkipControlsService`, so
             * the HUD draws its real Skip button beside Face. It never
             * admits: a confirmed warning changes nothing. It lasts until
             * the floor's scene shuts down (the next reset walks home), or
             * until the returned dispose. False off a dungeon floor.
             */
            offerTutorialSkip: () => {
                const scene = this.scenes.getCurrentScene();
                if (!scene || scene.scene.key !== Scenes.Dungeon) return false;
                this.disposeOfferedSkip?.();
                const dispose = this.tutorialSkip.register({
                    scene, isActive: () => true, eligible: () => true, admit: () => false,
                    capture: () => { throw new Error('offerTutorialSkip never admits'); },
                    retire: () => undefined, restore: () => undefined, routeHome: () => Promise.resolve(),
                });
                this.disposeOfferedSkip = () => { dispose(); this.disposeOfferedSkip = undefined; };
                return true;
            },
            withdrawTutorialSkip: () => { this.disposeOfferedSkip?.(); },
            /**
             * Enter the live scene again, from the save as it is now
             * (`BaseScene.rebuildDebugScene`, the rebuild `resetGame` does
             * when the leader changed). For a spec that wrote the save AFTER
             * its reset and wants the scene's entry to read it: a square
             * re-entered with a Partner and the plea owed sends the save on
             * to the beach, as it does on any entry (`beachOwed`). False with
             * no scene to rebuild.
             */
            reenterScene: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    rebuildDebugScene?: () => Promise<void>;
                } | undefined;
                if (!scene?.rebuildDebugScene) return false;
                await scene.rebuildDebugScene();
                return true;
            },
            /**
             * Run a spec's arrangement writes with Phaser's loop asleep, as
             * `resetGame` runs its own (see the park there): one IndexedDB
             * write costs ~3ms on a parked loop and ~550ms on a standing
             * square, so a partner, three beats, a flag and five clears
             * written on the live square cost `board-wrongness` 12s a test on
             * two pinned CPUs (2026-10-22). `work` runs in the page and must
             * not wait on a frame (a tween, a timer, a transition): only
             * writes and reads. The loop wakes whatever `work` does, and the
             * scene reacts to what it wrote once it does.
             */
            arrange: async <T>(work: () => Promise<T>): Promise<T> => {
                const loop = (
                    this.scenes.getCurrentScene() as unknown as {
                        game?: { loop?: { sleep(): void; wake(): void } };
                    } | undefined
                )?.game?.loop;
                loop?.sleep();
                try {
                    return await work();
                } finally {
                    loop?.wake();
                }
            },
            /**
             * A waiting Egg in the Eggs tab of Kangaskhan's storage (doc 91
             * §8), walked `steps` and arrived at `receivedAt` (epoch ms on
             * the server's clock; pin `serverClock` to make it due). What a
             * board turn-in, a day and 250 dungeon steps would leave, without
             * them. Replaces any Egg already waiting. Inside `arrange` on a
             * standing scene.
             *
             *   await api.arrangeEgg({ species: 'Pichu', gender: 'F', steps: 250, receivedAt })
             */
            arrangeEgg: async (egg: { species: string; gender: 'M' | 'F' | null; steps: number; receivedAt: number; floor?: number }) => {
                const floor = egg.floor ?? (egg.gender === 'F' ? 2 : 1);
                await this.save.mutateTownRecords(() => ({
                    patch: {
                        eggs: {
                            v: 1,
                            eggs: [{
                                id: `mission:e2e-${floor}-${egg.species.toLowerCase()}:egg`,
                                species: egg.species,
                                gender: egg.gender,
                                floor,
                                receivedAt: egg.receivedAt,
                                place: 'storage',
                                steps: egg.steps,
                                state: 'waiting',
                                rosterId: null,
                                itemId: null,
                                hatchedAt: null,
                            }],
                        },
                    },
                    result: undefined,
                }));
            },
            /**
             * The save a found child leaves behind, without the floor: the
             * `tutorial-child-found` flag the memory room writes, then the
             * tent the run's settlement grants on the Partner's ground
             * (`DungeonScene.grantTutorialHome`). The plot owes the family's
             * thank-you from here until `act1.tutorial` is recorded, so
             * `tutorial-rescue`'s home test starts on it rather than walking
             * the two floors again. Needs a Partner first (`recruitPartner`).
             */
            arrangeTutorialChildFound: async () => {
                await this.save.setStoryFlag('tutorial-child-found');
                await this.homeDeeds.grantTutorialPlot();
            },
            /**
             * Why the leader's prompt is (or is not) open, in one read:
             * `DungeonScene.turnDiagnostics` — the turn loop's stage and
             * in-flight awaits with their ages, the input owners, the
             * tutorial coach and the game clock. Null outside a dungeon.
             * Shared `takeTurn` attaches it to the error it throws when the
             * prompt stops coming back.
             */
            turnDiagnostics: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    turnDiagnostics?: () => unknown;
                };
                return scene?.turnDiagnostics?.() ?? null;
            },
            startRun: (dungeonId: string, seed?: number) => {
                const def = getDungeonById(dungeonId);
                if (!def) return false;
                this.run.startRun(def, seed);
                return true;
            },
            /** Export data only; never writes a sidecar or detects production water. */
            proposeZoneWater: async (options: WaterProposalOptions, preview = false) => {
                if (!isDevMode() && !environment.debugHooks) return null;
                clearWaterProposal();
                const scene = this.scenes.getCurrentScene();
                if (!scene) return null;
                let cancelled = false;
                let removePreview = () => undefined as void;
                const cleanup = () => {
                    cancelled = true;
                    removePreview();
                    removePreview = () => undefined;
                    if (clearWaterProposal === cleanup) clearWaterProposal = () => undefined;
                    scene.events.off('shutdown', cleanup);
                    scene.events.off('destroy', cleanup);
                };
                clearWaterProposal = cleanup;
                scene.events.once('shutdown', cleanup);
                scene.events.once('destroy', cleanup);
                const authoring = await import('../../features/town/scenes/district/ambience/authoring/painting-proposal');
                if (cancelled || this.scenes.getCurrentScene() !== scene || !scene.scene.isActive()) {
                    cleanup();
                    return null;
                }
                const result = authoring.readPaintingProposal(scene, options);
                if (preview && result.proposal) removePreview = authoring.previewProposal(scene, result);
                else cleanup();
                return result;
            },
            clearZoneWaterPreview: () => {
                if (!isDevMode() && !environment.debugHooks) return false;
                clearWaterProposal();
                return true;
            },
            /** Copied water/painting/lighting facts for the live zone; null anywhere else. */
            zoneAmbience: () => (isDevMode() || environment.debugHooks)
                ? observeZoneWater(this.scenes.getCurrentScene()) : null,
            /**
             * The live Friend Area's night (`ZoneScene.nightReport`): its mood,
             * ambient, each light's level, the lava held full-bright and each
             * lava surface's frame, plus what the light map holds at `points`
             * (painting px). Null off a zone's night.
             */
            zoneNight: (points?: readonly { x: number; y: number }[]) => (isDevMode() || environment.debugHooks)
                ? observeZoneNight(this.scenes.getCurrentScene(), points) : null,
            /**
             * The live outdoor scene's time-of-day layer: the camera's view and
             * bounds, and each lit surface's day draw and night twin with the
             * world rect it draws in. `coversView` is the assertion (the night
             * is one even layer over the whole view) and `viewInsideBounds`
             * that no frame shows past the map. Null off a district.
             */
            timeOfDayLayer: () => (isDevMode() || environment.debugHooks)
                ? observeTimeOfDay(this.scenes.getCurrentScene()) : null,
            /** Whether earlier water atlases are still registered — the leave/re-entry release proof. */
            zoneWaterTexturesLive: (keys: readonly string[]) => (isDevMode() || environment.debugHooks)
                ? liveZoneWaterTextures(this.scenes.getCurrentScene()?.game, keys) : null,
            /** Enter a registry zone; production admin hooks do not open this gate. */
            enterZone: async (slug: string) => {
                // Checked here as well, so production never fetches the chunk.
                if (!isDevMode() && !environment.debugHooks) return false;
                // Shared with the F3 zone browser's Enter, so the two cannot drift.
                const { enterZone } = await import('../../features/town/scenes/zone/enter-zone');
                return enterZone(() => this.scenes.getCurrentScene() as BaseScene | undefined, slug);
            },
            /** Walk into a region map by its scene key (`SaltlightScene`, doc 68 §5). Dev and e2e builds only. */
            enterRegion: async (key: string) => {
                const { enterRegion } = await import('../../features/town/scenes/region/region-scene-keys');
                return enterRegion(() => this.scenes.getCurrentScene() as BaseScene | undefined, key, isDevMode() || environment.debugHooks);
            },
            /**
             * Pin the seed of the run the HUB is about to start, so a probe
             * meets a known floor while still entering through the dungeon
             * list and the party panel.
             *
             * `startRun` above cannot do this, and specs that used it for
             * this purpose were not pinning anything: "Enter!" calls
             * `launchRun`, which starts the run again with a seed of its own
             * (see `DungeonRunService.pinNextRunSeed`). Call this BEFORE the
             * click; it is consumed by the next run start.
             */
            pinNextRunSeed: (seed: number) => this.run.pinNextRunSeed(seed),
            /**
             * Start a run from the square without the Dungeon Gate dialog —
             * the hub's own `launchRun`, so the SOS refusal, the parked
             * expedition, the claimed-rescue seed and the party broadcast all
             * still happen (`HubWorldScene.openDebugRun`).
             *
             * This is what `e2e/helpers/boot.ts` uses. `startRun` above is
             * NOT an entry: it sets the run on the service and changes no
             * scene at all, so a probe that called it sat in the square with
             * a run it could not see.
             *
             * Pin a seed with `pinNextRunSeed` BEFORE calling this; a seed
             * handed to `startRun` would be overwritten by the launch.
             * False when the square is not the live scene, or the id is not
             * in the registry.
             */
            enterDungeon: async (dungeonId: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    openDebugRun?: (id: string) => Promise<boolean>;
                };
                return (await scene?.openDebugRun?.(dungeonId)) ?? false;
            },
            /**
             * Abandon the floor and stand back in the square, parking
             * nothing (`DungeonScene.leaveDebugRun`). False off a floor.
             */
            leaveDungeon: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    leaveDebugRun?: () => void;
                };
                if (!scene?.leaveDebugRun) return false;
                scene.leaveDebugRun();
                return true;
            },
            /** Endless mode (pit-config): arm a pit run before entering. */
            startPitRun: (seed?: number) => this.run.startPitRun(seed),
            /** EventBus listener count for an event name (wiring debug). */
            eventListenerCount: async (event: string) => {
                const { EventBus } = await import('../../shared/events/event-bus');
                return EventBus.listenerCount(event);
            },
            /** Patch a roster entry (e2e arrangement, e.g. pre-leveling). */
            updateRosterEntry: (
                id: string,
                patch: Parameters<SaveService['updateRosterEntry']>[1],
            ) => this.save.updateRosterEntry(id, patch),
            /** Evolve a roster member (species/dexNo swap) — evolution & mega e2e. */
            applyEvolution: (id: string, toSpecies: string, toDexNo: number) =>
                this.save.applyEvolution(id, toSpecies, toDexNo),
            /** Personal clear after the save-backed progression signals are loaded. */
            isDungeonCleared: async (dungeonId: string) => {
                await this.progress.whenLoaded();
                return this.progress.isCleared(dungeonId);
            },
            /** Record a dungeon clear without playing it (story-gate e2e). */
            markCleared: async (dungeonId: string) => {
                const def = getDungeonById(dungeonId);
                if (!def) return false;
                await this.progression.recordClear(def);
                return true;
            },
            /**
             * One-shot story gates (doc 13). Reset one to replay its scene:
             *   await __pmdTestApi.setStoryFlag('team-alakazam-intro', false)
             * then re-enter the hub. No arg lists the flags set so far.
             */
            getStoryFlags: async () => (await this.save.getProfile()).storyFlags,
            setStoryFlag: (flag: string, value = true) => this.save.setStoryFlag(flag, value),
            /** Structured story record (doc 14 §8): beats + choices + witnessed. */
            getStoryRecord: async () => (await this.save.getProfile()).story ?? null,
            /**
             * Act-scale story reset (doc 15 §2 item 2): wipe beats/choices/
             * flags, keep roster/bag/progress. Scope to one act or arc with
             * e.g. resetStory('act1'); no arg wipes everything story.
             */
            resetStory: (scope?: string) => this.storyState.resetStory(scope),
            /**
             * Mission-ledger reset (2026-09-23): drop one accepted/claimed
             * mission doc by id, or all of them, keeping the rest of the
             * profile — the way out of a stuck board without a save wipe.
             *   await __pmdTestApi.resetMissions('daily-2026-09-23-3')
             * Resolves how many docs were removed.
             */
            resetMissions: (id?: string) => this.save.resetMissions(id),
            /**
             * Everything a page RELOAD used to buy an e2e test, without the
             * reload (`e2e/helpers/fixtures.ts`).
             *
             * The Playwright suite paid for its isolation in browser
             * contexts: a fresh context is a fresh IndexedDB, so every spec
             * got a clean save and paid an Angular bootstrap, an RxDB open
             * and a full Phaser boot for it — ~120 of those for 92 tests,
             * and most of a 63-second average test. One shared page can have
             * the same clean save for the price of this call.
             *
             * The order is the whole content of this hook:
             *
             *  1. **Nothing owns the input.** A dialog left open by a failed
             *     test eats the next test's first keypress, and "the wheel
             *     did not open" is a very expensive way to learn that.
             *  2. **Off the floor.** `leaveDebugRun` parks nothing — see its
             *     own doc for why a quicksave here would surface as a
             *     failure in some later, unrelated spec.
             *  3. **Wipe, then re-derive.** The save goes first because
             *     every store below reads it: refresh them in the other
             *     order and they cache the save that is about to vanish.
             *
             * What this does NOT do is put the caller back in the square —
             * `leaveDebugRun` starts the transition and Phaser finishes it a
             * frame later, so the CALLER waits on `currentScene()` (which is
             * a predicate the fixture already owns) rather than this
             * resolving on a guess.
             */
            // Fixture cold boots prepare the save on the menu, then Play.
            // Await that incoming visit and drain its entry before handing it
            // to a test, just as resetGame does for a warm arrival.
            resetLifecycleState: () => {
                const current = this.scenes.getCurrentScene();
                return (current?.game?.scene?.scenes ?? (current ? [current] : [])).map(scene => {
                    const owner = scene as Scene & { debugLifecycleTasks?: readonly string[] };
                    return {
                        key: scene.scene.key,
                        active: scene.scene.isActive(),
                        loading: scene.load.isLoading(),
                        pending: owner.debugLifecycleTasks ?? [],
                    };
                });
            },
            settleResetLifecycle: () => this.endAnyCutscene(Scenes.HubWorld),
            resetGame: async (opts?: {
                starter?: { nature: string; species: string } | null;
                beats?: readonly string[];
                /** Force (or refuse) the scene rebuild the leader check makes. */
                rebuild?: boolean;
            }) => {
                stadiumSprites?.stop();
                stadiumSprites = undefined;
                const resetGame = this.scenes.getCurrentScene()?.game;
                const resetLoop = resetGame?.loop;
                const renderPark = new PhaserLoopPark();
                const phase = (name: string) => console.info(`[resetGame] ${name}`);
                try {
                    phase('dispose overlays');
                    resetLoop?.wake();
                    this.dialogs.closeAll();
                    // …and the overlays that are NOT CDK dialogs, so `closeAll()`
                    // cannot see them. They cover the screen and swallow pointer
                    // events, and `.click()` has no default timeout — so a gallery
                    // left open by `asset-gallery.spec.ts` surfaced as
                    // `bag-stacking` sitting on a click for the full 90 seconds,
                    // with no hint of which test had caused it.
                    // Ordinary fixtures choose 2D before closing the editor:
                    // otherwise its close can expose the walk view again.
                    // Production's fresh-device preference remains unchanged.
                    this.homeRenderer.setRenderer('2d');
                    // …and the camp, which is opt-in anyway: a test that
                    // walked the Forest in 3D does not hand the next one a
                    // camp in 3D.
                    this.campRenderer.setRenderer('2d');
                    // A player's choice of the simple camp is that test's too.
                    this.view2d.choose(false);
                    // A test that opened the Colosseum's gate does not open it
                    // for the next one.
                    this.colosseumGate.useTestGate(false);
                    // …and the arena plays in 2D, as the home does: the 3D view
                    // mirrors the whole display list every frame, and on a
                    // loaded CI runner that put colosseum-reload past its 90s
                    // (62s in 3D against 48s in 2D, median, under a 4x CPU
                    // throttle). The one test of the default clears it
                    // (`colosseumRendererPreference`).
                    this.colosseumView.setChoice('2d');
                    // A speed one test picked is not the next one's: its bouts
                    // start at the default, as on a new device.
                    this.colosseumSpeedChoice.clearChoice();
                    // A map-browser preview left up by a test would keep the
                    // NEXT test's story quiet (`MapPreviewStateService`).
                    this.mapPreview.end();
                    // A story-browser dev slot left up would hold the cloud push,
                    // the ledger and the register for every later test; the
                    // save it parked is the previous test's, and the wipe
                    // below replaces it anyway.
                    this.storyDev.clearBackup();
                    this.gallery.setOpen(false);
                    // The gate's world map is an overlay, not a dialog, so the
                    // dialog sweep never closes it: a test that left it up
                    // handed the next one a square whose hub menu could not
                    // open (story-dev-panel, build-sites 41622249864).
                    if (this.worldMap.isOpen()) this.worldMap.close();
                    // The reset's close is not the player's: the yard's
                    // Decorate walk back out (`whenClosed`) would start a
                    // scene change under the reset's own walk home.
                    this.homeEditor.forgetWhenClosed();
                    this.homeEditor.close();
                    // The pond and the home view are AWAITED: each 3D view wakes
                    // Phaser's loop as it is destroyed, a change detection after
                    // the close, and that wake must land before the park below
                    // rather than after it.
                    await this.pond.close();
                    this.fishing.autoReelForTest(false);
                    await this.home3dOverlay.close();
                    this.home3dOverlay.setForced(false);
                    await this.colosseumView.close();
                    // Walk mode is a separate full-view owner from the editor.
                    // Its disposal restores Phaser's render callback; wake()
                    // alone only restarts the frame clock, not that callback.
                    // The reset ENDS the visit: a renderer an earlier test
                    // carried in through the camp's 3D door must not open the
                    // next test's room in 3D over the 2D chosen above
                    // (decorate-entry after camp-3d-default, 2026-11-21). A
                    // 3D failure's session hold is that test's too.
                    await this.home3dWalk.leaveRoom(true);
                    this.home3dWalk.retry();
                    // The camp's view too: 2D was chosen above, so this waits
                    // for its renderer to dispose and wake Phaser.
                    await this.camp3dWalk.close();
                    this.camp3dWalk.dismissInterruption();
                    // Disposal must restore any full view's callback BEFORE we
                    // capture it. Settlement and rebuild need scene updates (loaders,
                    // timers, transitions), but drawing the square competes with
                    // their IndexedDB/CDN continuations on a two-CPU runner.
                    renderPark.simulate(resetGame);
                    phase('settle outgoing lifecycle');
                    // Settle cutscenes with full views disposed and the loop
                    // running. A story owns input for its whole chain, and one
                    // `closeAll()` does not stop it — closing a line resolves the
                    // `say()` the cutscene is awaiting and it opens the next one.
                    // A test that ends mid-beat (Team Alakazam plays on hub entry
                    // once tiny-woods is cleared) would otherwise hand the NEXT
                    // test a square whose walker never gets its keys back, and
                    // the failure lands in a spec that never mentioned story.
                    await this.endAnyCutscene();

                    const scene = this.scenes.getCurrentScene() as unknown as {
                        leaveDebugRun?: () => void;
                        returnToDebugHub?: () => boolean;
                        game?: { loop?: { sleep(): void; wake(): void } };
                    };
                    // A floor has its own way out — it also has a RUN to stop —
                    // and everything else (a plot, a district, a house) just
                    // walks home. Both start a transition Phaser finishes a frame
                    // later, which is why the caller waits rather than this.
                    // Travel is started only after the fresh save has been written:
                    // an incoming hub reads that save during async creation.
                    // …and unconditionally, because a run's MODE outlives the
                    // floor it was fought on: a pit, a raid, a dojo bout and a
                    // spar all live on `DungeonRunService` and only `endRun`
                    // clears them. A test that Rested out of the pit ends in the
                    // square with nothing to `leaveDebugRun`, and the next one to
                    // enter a dungeon would inherit its mode.
                    this.run.endRun();
                    // Sudowoodo's day stock is a shared read with a 15s
                    // memory, of an answer and of a failure alike: a test
                    // that stubbed a closed counter (wares-shelves) must not
                    // hand the next one a closed counter, nor a cached open
                    // one to a test about to stub it shut.
                    this.reads.invalidate([WARES_STOCK_PATH]);

                    /*
                     * Park the render loop for the duration.
                     *
                     * This is not an optimisation, it is the difference between
                     * the reset being viable at all. Every write below is an
                     * IndexedDB transaction, and IndexedDB is serviced between
                     * tasks on the same thread Phaser's RAF loop is saturating:
                     * measured on a 24-core box, ONE profile upsert costs 3ms
                     * with the square still staging and 550ms once it is
                     * standing (the square settles at ~14fps). A reset is a
                     * dozen of those, so it cost 12 seconds — three times the
                     * page load it was meant to replace.
                     *
                     * Asleep, the same reset is tens of milliseconds. `sleep()`
                     * stops the RAF and `wake()` restarts it with its own delta
                     * cool-down, which is the same pair Phaser uses for a
                     * backgrounded tab, so nothing downstream sees a frame that
                     * lasted a second.
                     */
                    const loop = scene?.game?.loop;
                    loop?.sleep();
                    try {
                        phase('reset persisted state');
                        await this.resetPersistedState(opts);
                        // Four save/record reads; keep these in the same parked
                        // interval rather than resuming rendering between writes
                        // and the last store refresh.
                        phase('refresh emotes');
                        await this.emotes.refresh();
                    } finally {
                        loop?.wake();
                    }

                    // Staged company goes BEFORE the walk home: the square
                    // reads `hasCompany()` on entry, and with a staged party
                    // still `isActive()` it defers the lost child's plea
                    // instead of sending an owed save to the beach.
                    this.session.unstageWorld();
                    this.session.unstageParty();
                    this.session.resetTestIntentLoss();

                    phase('return to hub');
                    const returning = scene?.leaveDebugRun ? (scene.leaveDebugRun(), true) :
                        scene?.returnToDebugHub?.();
                    await this.endAnyCutscene(returning ? Scenes.HubWorld : undefined);

                    this.bindings.reset();
                    this.serverClock.unpin();
                    this.chat.resetSession();
                    this.chatter.hush(false);
                    // A scene reads the save once, in `onCreate`. If the LEADER
                    // changed, the square is still drawing the old one — which
                    // matters the moment two tests want different species (see
                    // `BaseScene.rebuildDebugScene`). Rebuilt only when it did
                    // change, because a rebuild is a scene's whole create cycle
                    // and most resets do not need one.
                    const wanted = opts?.starter?.species ?? null;
                    if (opts?.rebuild ?? wanted !== this.lastStarterSpecies) {
                        phase('rebuild scene');
                        await (
                            this.scenes.getCurrentScene() as unknown as {
                                rebuildDebugScene?: () => Promise<void>;
                            }
                        )?.rebuildDebugScene?.();
                        await this.endAnyCutscene(returning ? Scenes.HubWorld : undefined);
                        this.lastStarterSpecies = wanted;
                    }
                    phase('complete');
                    return true;
                } finally {
                    renderPark.wake();
                    // Even settlement/overlay failures must leave the browser running.
                    resetLoop?.wake();
                }
            },
            /**
             * The save wipe on its own (`SaveService.resetSave`) — every
             * persisted collection back to fresh-install empty, with nothing
             * else touched. `resetGame` above is what a test harness wants;
             * this is for a probe that is measuring the wipe itself.
             */
            resetSave: () => this.save.resetSave(),
            /**
             * The browser closing the save under the tab (PMD-ONLINE-G: iOS
             * with the tab in the background), each IndexedDB connection
             * closed and its `close` event fired, as only the browser can
             * (`DatabaseService.closeSaveLikeTheBrowser`). Returns how many
             * connections it closed. `saveConnectionState` is what the tab
             * made of it: `open`, `reopening` or `closed`
             * (`SaveDatabaseClosedService.state`).
             */
            closeSaveLikeTheBrowser: () => this.db.closeSaveLikeTheBrowser(),
            saveConnectionState: () => this.closedSave.state(),
            /**
             * The save as the cloud snapshot it would push
             * (`SyncService.buildSaveBlob`), and the restore that replaces
             * the local save with one (`SaveService.importBlob`) — what a
             * sign-in or a fresh device runs AFTER this page booted. Export,
             * edit, import stands in for "the cloud save arrived late", which
             * is the case a once-at-boot read of the profile gets wrong.
             */
            exportSave: (): Promise<PmdSaveBlob> => this.injector.get(SyncService).buildSaveBlob(),
            importSave: (blob: PmdSaveBlob) => this.save.importBlob(blob),
            /** Dungeon-unlock reset: back to dungeon 1, nothing cleared. */
            resetProgress: async () => {
                await this.progress.reset();
                await this.progression.refresh();
            },
            /** Unlock-chain shortcut: mark dungeons 1..n cleared (unlocks n+1). */
            clearDungeonsThrough: async (n: number) => {
                for (let i = 1; i <= n; i++) {
                    const def = getDungeonByIndex(i);
                    if (def) await this.progress.markCleared(i, def.id);
                }
                await this.progression.refresh();
            },
            /** All roster members back to the starting level. */
            resetLevels: async (level = 5) => {
                for (const entry of await this.save.getRoster()) {
                    await this.save.updateRosterEntry(entry.id, { level, xp: 0 });
                }
            },
            /**
             * Open a town station dialog (doc 08) without the walk-up: the
             * exact components the owning scene's `openStation` opens, so e2e
             * can exercise shop/storage/team/board flows DOM-only. Works from
             * any scene — it is the dialog, not the counter (doc 32 §3 moved
             * four of these onto the Guild Grounds).
             */
            openHubStation: (station: keyof typeof HUB_STATION_DIALOGS | 'pond') => {
                if (station === 'pond') {
                    void this.pond.open();
                    return true;
                }
                const entry = HUB_STATION_DIALOGS[station];
                if (!entry) return false;
                const { component, ...config } = entry;
                this.dialogs.open(component, config);
                return true;
            },
            /**
             * Every station `openHubStation` knows (the pond aside, which is
             * not a dialog), so a spec that walks all of them cannot miss
             * one added later (`activation-keys.spec.ts`).
             */
            hubStationKeys: () => Object.keys(HUB_STATION_DIALOGS),
            /** Close every open CDK dialog, as a scene handoff does. */
            closeDialogs: () => this.dialogs.closeAll(),
            /**
             * Open one of the phone audit's dialogs no station opens (Set Out,
             * the run results, the café's chef's table, the handbook) with the
             * component, data and options its owner uses (`audit-dialogs.ts`).
             * False for a name it does not know.
             */
            openAuditDialog: (name: string): boolean => {
                if (!isAuditDialog(name)) return false;
                switch (name) {
                    case 'setout':
                        void this.worldMap.openGate();
                        break;
                    case 'results':
                        this.dialogs.open(ExpeditionResultsDialogComponent, {
                            data: SAMPLE_RUN_RESULTS,
                            ...STORY_DIALOG_BACKDROP,
                        });
                        break;
                    case 'cafe':
                        this.dialogs.open(RestaurantLobbyDialogComponent, { data: sampleCafeLobbyData('0001') });
                        break;
                    case 'wiki':
                        void this.handbook.openJournal();
                        break;
                    case 'credits':
                        this.dialogs.openDialog(CREDITS_ROLL_DIALOG, { data: SAMPLE_CREDITS_ROLL });
                        break;
                    case 'move-replace':
                        this.dialogs.openDialog(MOVE_REPLACE_DIALOG, { data: SAMPLE_MOVE_REPLACE });
                        break;
                    case 'relearner':
                        this.dialogs.open(MoveRelearnerDialogComponent);
                        break;
                    case 'pit-tutor':
                        this.dialogs.open(PitTutorDialogComponent, { data: SAMPLE_PIT_TUTOR });
                        break;
                    case 'pit-moves':
                        this.dialogs.open(PitMovesDialogComponent);
                        break;
                }
                return true;
            },
            /**
             * Open the road sign's Visit dialog (doc 22 §6) without walking
             * to it, so directory/offline-face e2e is DOM-only.
             */
            openVisitDialog: () => {
                this.dialogs.open(HomeVisitDialogComponent);
                return true;
            },
            /**
             * Chansey's Form 9-C, without the plot (doc 22 §7). Its sibling
             * above exists for the same reason: the residents dialog is
             * opened by walking into a house, and its own content — two
             * measured icon grids (doc 29 §6c) — is the half a probe needs
             * to look at, not the walk that reaches it.
             */
            openResidentsDialog: () => {
                this.dialogs.open(HomeResidentsDialogComponent);
                return true;
            },
            /**
             * Put Pokémon in the roster's storage slots without playing for
             * them, so a layout probe can see a list long enough to page.
             * `toStorage` by default: the party is three seats and what these
             * lists actually window is everybody else.
             */
            addToRoster: (species: string, level = 10, toStorage = true) =>
                this.save.addToRoster(species, level, { toStorage }),
            /**
             * Recruit the way a dungeon does (doc 65): with an origin, so it
             * joins the party only if its camp is owned and rests in storage
             * otherwise — and asks for its home on the next hub entry.
             */
            recruit: (species: string, level = 10, origin: RosterOrigin = 'wild') =>
                this.save.addToRoster(species, level, { origin }),
            /** Every Friend Area as the camps service sees it, plus carried Poké (doc 65). */
            campState: async () => {
                const [views, profile] = await Promise.all([this.camps.views(), this.save.getProfile()]);
                return {
                    money: profile.money,
                    camps: views.map(view => ({
                        slug: view.slug,
                        owned: view.owned,
                        price: view.price,
                        residents: view.residents.map(entry => entry.id),
                        waiting: view.waiting.map(entry => entry.id),
                    })),
                };
            },
            /** Buy a camp without the counter (arrangement only; the journey e2e buys at the counter). */
            buyCamp: (slug: string) => (isFriendAreaSlug(slug) ? this.camps.buy(slug) : Promise.resolve(null)),
            /** The Friend Areas list, as the Wares row ('shop') or the plot's sign ('visit') opens it. */
            openFriendAreas: (mode: FriendAreasMode = 'shop') => {
                this.dialogs.open(FriendAreasDialogComponent, {
                    data: { mode },
                    backdropClass: 'cdk-overlay-transparent-backdrop',
                });
                return true;
            },
            /**
             * Walk from the plot to an owned Friend Area the way the sign's
             * list does. False off the plot, or for a camp with no map.
             */
            visitCamp: async (slug: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    visitCamp?: (slug: string) => Promise<boolean>;
                };
                if (!scene?.visitCamp || !isFriendAreaSlug(slug)) return false;
                return scene.visitCamp(slug);
            },
            /** The live Friend Area's residents and where they stand; null off a camp. */
            campResidents: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    campReport?: () => unknown;
                };
                return scene?.campReport?.() ?? null;
            },
            /**
             * The directory as the dialog sees it — `source` included, so a
             * Playwright probe can assert the offline face (model homes +
             * `source: 'local'`) without guessing from pixels.
             */
            homeDirectory: async () => this.homes.directory(),
            /**
             * Input bindings (`input-bindings.config.ts`). Until a Controls
             * screen exists these are the only way to REACH a remap, and a
             * probe needs them to prove the remapped key is the one the game
             * answers to:
             *
             *   __pmdTestApi.remapInput('home.rotate', { keys: ['k'] })
             *   __pmdTestApi.inputBindings()['home.rotate']
             *   __pmdTestApi.resetInput()
             */
            inputBindings: () => this.bindings.bindings(),
            remapInput: (action: InputAction, patch: { keys?: string[]; buttons?: number[] }) => {
                if (!ALL_INPUT_ACTIONS.includes(action)) return false;
                this.bindings.setBinding(action, patch);
                return true;
            },
            resetInput: (action?: InputAction) => {
                this.bindings.reset(action);
                return true;
            },
            /**
             * The day as the hub sees it (doc 21 §4): day key, visitor, the
             * day's prize pot and `source`. A probe asserts the offline face — that
             * with the API unreachable the SAME visitor still appears, from
             * the local computation — instead of guessing from the sprite.
             */
            dailyCycle: async () => this.dailyCycle.resolve(),
            /**
             * Pin `ServerClock`: `offsetMs` from this device's clock and/or
             * the `trusted` flag (an omitted field keeps its value). Network
             * syncs are ignored while pinned; `resetGame` releases the pin.
             * Returns `serverClockState()`.
             *
             *   __pmdTestApi.serverClock({ trusted: true })
             *   __pmdTestApi.serverClock({ offsetMs: 3_600_000 })
             */
            serverClock: (opts: { offsetMs?: number; trusted?: boolean } = {}) => {
                this.serverClock.pin(opts);
                return this.serverClock.state();
            },
            /** `now`, `offsetMs`, `trusted`, `gameDay`, `gameWeek`, … */
            serverClockState: () => this.serverClock.state(),
            /**
             * Whether today's Daily Dig has already been played, per the
             * record that survives a reload, plus what it scored and paid.
             * Paired with `dailyCycle()` this is the whole observable state
             * of the one-shot.
             */
            dailyDigState: async () => {
                const day = await this.dailyCycle.resolve();
                return {
                    dayKey: day.dayKey,
                    source: day.source,
                    played: await this.townRecords.dailyDigPlayed(day.dayKey),
                    result: await this.townRecords.dailyDigResult(day.dayKey),
                };
            },
            /**
             * Walk into a home. `model:<id>` and `async:<userId>` resolve
             * without a peer; `live:<peerId>` knocks on a party-mate standing
             * on their own plot, as the road sign's teammate row does (the
             * two-player `home-visit-glide` e2e). Returns the resolved state,
             * never throws.
             */
            visitHome: async (key: string) => {
                const [prefix, ...rest] = key.split(':');
                const id = rest.join(':');
                const target =
                    prefix === 'async'
                        ? ({ kind: 'async', userId: id, teamName: '' } as const)
                        : prefix === 'live'
                            ? ({ kind: 'live', peerId: id, teamName: '' } as const)
                            : ({ kind: 'model', id, teamName: '' } as const);
                // Through the SCENE when one is standing (doc 33 §3, W5a): a
                // visit to a base on another camp is a scene restart, and a
                // probe that begins the visit in the store alone would draw
                // the host's layout on our own ground.
                const scene = this.scenes.getCurrentScene() as unknown as {
                    openDebugVisit?: (t: typeof target) => Promise<boolean>;
                };
                // `false` means the scene is still staging its walker, which
                // a probe retries; the store fallback below is for a caller
                // that is not standing on the plot at all.
                if (scene?.openDebugVisit && (await scene.openDebugVisit(target))) {
                    const live = this.homeVisits.visit();
                    return live
                        ? { status: live.status, source: live.source, plotKey: live.plotKey }
                        : { status: 'empty', source: 'local', plotKey: '' };
                }
                if (scene?.openDebugVisit) {
                    return { status: 'loading', source: 'local', plotKey: '' };
                }
                const state = await this.homeVisits.begin(target);
                return { status: state.status, source: state.source, plotKey: state.plotKey };
            },
            /** Leave whatever house we are in and stand on our own plot. */
            leaveHomeVisit: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    leaveDebugVisit?: () => Promise<boolean>;
                };
                if (scene?.leaveDebugVisit) return scene.leaveDebugVisit();
                this.homeVisits.end();
                return true;
            },

            /**
             * Stamp the home tier Persian's deed ladder would have sold
             * (doc 22 §1.1). A probe that needs a ROOM cannot start at tier
             * 0 — a tent has no grid — and buying the cabin for real costs
             * 3,500 banked Poké and a story beat, neither of which is what
             * such a probe is testing.
             */
            setHomeTier: async (tier: number) => {
                await this.save.updateHome({ tier });
                return tier;
            },

            /**
             * Write the structure the deed would have stood up
             * (`pmdHome.house`, doc 33 §3) and re-read it, so the next plot
             * entry stands it and its room draws its style's surfaces
             * (`HOME_STYLES`). The tier still decides what stands
             * (`homeStructureFor`): a dome wants tier 2, a hut tier 3, and
             * below that the plot stands the plain house. Refuses an id
             * that is not in `HOUSES` rather than letting the clamp turn it
             * into the plain house in silence.
             *
             *   await __pmdTestApi.setHomeTier(2)
             *   await __pmdTestApi.setHomeHouse('dome')   // → 'dome'
             */
            setHomeHouse: async (id: string) => {
                if (!getHouse(id)) throw new Error(`setHomeHouse: ${id} is not a house in HOUSES`);
                await this.save.updateHome({ house: id });
                await this.terrains.load();
                return this.terrains.house();
            },

            /**
             * The home editor (doc 22 §5.4), driven through its own store
             * rather than through canvas input — the overlay's keyboard and
             * pad walks have their own specs, and a probe that wants to
             * assert a PLACED PROP should not have to re-drive them.
             *
             * `place()` returns the store's own verdict, so a refusal (a
             * blocked door, a yard-only piece indoors, an empty storeroom)
             * reads as false here instead of as a missing sprite later.
             *
             *   await __pmdTestApi.homeEditor.open()
             *   __pmdTestApi.homeEditor.select('stump_chair')
             *   __pmdTestApi.homeEditor.cursor(2, 3)
             *   await __pmdTestApi.homeEditor.place()   // → true
             */
            homeEditor: {
                open: () => this.homeEditor.openEditor(),
                inside: (inside = true) => this.homeEditor.setInsideHouse(inside),
                room: (index: number) => this.homeEditor.selectRoom(index),
                select: (furnitureId: string | null) => this.homeEditor.select(furnitureId),
                cursor: (x: number, y: number) => this.homeEditor.setCursor({ x, y }),
                rotate: () => this.homeEditor.rotate(),
                /** Free placement on or off (doc 73 §6), as G / R3 / the HUD toggle do. */
                free: () => this.homeEditor.toggleFreePlacement(),
                /** One arrow press: a tile in Snap, a nudge with a piece in hand in Free. */
                move: (dx: number, dy: number) => this.homeEditor.moveCursor(dx, dy),
                place: () => this.homeEditor.place(),
                /** Enter / pad A with empty hands: carry the piece under the cursor. */
                lift: () => this.homeEditor.lift(),
                putAway: () => this.homeEditor.putAway(),
                close: () => this.homeEditor.close(),
                /**
                 * Re-skin the room from an owned swatch (doc 22 §5.3, and
                 * doc 31 §2.2's animated shape). The store's own verdict, so
                 * "you do not own that one" reads as false here rather than
                 * as a wall that did not change later.
                 *
                 *   await __pmdTestApi.addToBag('swatch_floor_tidepool', 1)
                 *   await __pmdTestApi.homeEditor.open()
                 *   await __pmdTestApi.homeEditor.swatch('swatch_floor_tidepool')
                 */
                swatch: (swatchId: string) => this.homeEditor.applySwatch(swatchId),
                state: () => ({
                    open: this.homeEditor.open(),
                    roomId: this.homeEditor.room()?.id ?? null,
                    placed: (this.homeEditor.room()?.placed ?? []).map(p => ({ ...p })),
                    held: this.homeEditor.heldDef()?.id ?? null,
                    free: this.homeEditor.freePlacement(),
                    /** Is the Bag drawer open (#4474 part 3)? */
                    bag: this.homeEditor.bagOpen(),
                    cursor: { ...this.homeEditor.cursor() },
                    heading: this.homeEditor.heldHeading(),
                    announcement: this.homeEditor.announcement()?.key ?? null,
                    /** The Decorate entry (`decorate-entry.ts`): hidden, open, walk-in, or blocked and why. */
                    entry: { ...this.homeEditor.entry() },
                    /** A blocked press's line, while it shows beside Decorate. */
                    doorNotice: this.homeEditor.doorNotice()?.key ?? null,
                    /** The two surfaces, in whichever shape they are in. */
                    wallpaper: this.homeEditor.room()?.wallpaper ?? null,
                    floor: this.homeEditor.room()?.floor ?? null,
                }),
            },

            /**
             * What the room on screen DOES (doc 31 §2.2, D3): ambience, bgm,
             * mood and light, resolved from its wallpaper + floor + rugs.
             *
             * Read from the room the EDITOR is looking at, not from the
             * scene, so a probe can assert the resolution without a house
             * being open — and the scene resolves the same thing from the
             * same pure function.
             */
            roomEffects: () => resolveRoomEffects(this.homeEditor.room()),

            /**
             * Take the west road to the plot (doc 22 §2) without walking it.
             * Fires the hub's own transition, so the scene comes up exactly
             * as it does in play; poll `currentScene()` for 'PlotScene'.
             */
            openPlot: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    openDebugPlot?: () => void;
                };
                if (!scene?.openDebugPlot) return false;
                scene.openDebugPlot();
                return true;
            },

            /**
             * Take one of the square's roads out (doc 32 §4) without walking
             * it: 'plot' for the west road, 'north' for the Guild Grounds,
             * 'south' for the Landing.
             * Fires the hub's own transition, so the district comes up exactly
             * as it does in play; poll `currentScene()` for the target key.
             */
            openRoad: (name: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    openDebugRoad?: (name: string) => void;
                };
                if (!scene?.openDebugRoad) return false;
                scene.openDebugRoad(name);
                return true;
            },

            /**
             * Start the Stadium's rhythm game from the club floor — the entry
             * point the star dancer's conversation lands on
             * (`ClubScene.startRun`), reached directly so the title film can
             * show the note highway without walking the avatar through the
             * dialog. Resolves false when the club is not the live scene.
             */
            startRhythmRun: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    startRun?: () => Promise<void>;
                    scene?: { key?: string };
                };
                if (scene?.scene?.key !== 'ClubScene' || !scene.startRun) return false;
                void scene.startRun();
                return true;
            },

            /**
             * The rhythm run as the overlay sees it: the phase and every
             * note on the highway with its `progress` (1 at the receptor).
             * The title capture reads this each stepped frame to press a
             * lane as its note arrives, so the film shows hits, not misses.
             */
            rhythmNotes: () => ({
                phase: this.rhythm.phase(),
                running: this.rhythm.running(),
                notes: this.rhythm.notes().map(n => ({ index: n.index, lane: n.lane, progress: n.progress })),
            }),
            /** A keyboard lane press (`RhythmService.press`), judged against the song clock. */
            rhythmPress: (lane: RhythmLane) => this.rhythm.press(lane),
            /** The song clock's drift log (doc 72 section 4): per-beat samples and their summary. */
            rhythmDrift: () => this.rhythm.driftReport(),
            /** Lobby actions use the overlay's service path, without canvas clicks. */
            rhythmOpenLobby: () => this.rhythm.openLobby(),
            rhythmSetReady: (ready: boolean) => this.rhythm.setReady(ready),
            rhythmStartLobby: () => this.rhythm.startLobby(),
            /** The pre-lobby party path: start now, or join the advertised song late. */
            rhythmStart: () => this.rhythm.start(),
            rhythmQuit: () => this.rhythm.quit(),
            rhythmClose: () => this.rhythm.close(),
            rhythmLobby: () => ({
                lobby: this.rhythm.lobby(),
                roomRun: this.rhythm.roomRun(),
                syncStatus: this.rhythm.syncStatus(),
            }),
            /** A Map must become entries to survive browser-probe serialisation. */
            rhythmPeerHits: () => [...this.rhythm.peerHits()].map(([peerId, hits]) => ({ peerId, hits })),
            /**
             * The SHARED run as the Stadium session holds it: `activeRun`
             * (its `runId`, coordinator and our role) and the scoreboard
             * `participants`, ours (`self: true`) included. Both are null / []
             * for a solo run. Two clients in one run read the same `runId`.
             */
            rhythmSession: () => ({
                activeRun: this.rhythm.activeRun(),
                participants: this.rhythm.participants(),
                songMs: this.rhythm.songMs(),
                phase: this.rhythm.phase(),
                snapshot: this.rhythm.snapshot(),
                resultRunId: this.rhythm.resultRunId(),
                clockMaxRttMs: BALANCE.stadiumSync.clockMaxRttMs,
            }),

            /**
             * Spinda's Café as the machine holds it (doc 45 §8.5): phase, tick,
             * hash, desyncs, host, chefs, orders, score, served and lost — a
             * COPY, never the live state. `phase: 'lobby'` before the first
             * service of a visit; the last service's final state stays
             * readable after `ended` until the next one starts. Null when the
             * café is not the live scene.
             *
             *   await __pmdTestApi.openDistrictStation('chef-table') // → confirm
             *   __pmdTestApi.restaurantState().phase // 'countdown' → 'service' → …
             */
            restaurantState: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugRestaurantState?: () => unknown;
                };
                return scene?.debugRestaurantState?.() ?? null;
            },

            /**
             * The live service's room as a click sees it (owner 2026-11-26,
             * click to walk in the kitchen): `{ w, h, cellPx, stations: [{ c,
             * kind, crate, holds }], walkGoal }`, a station's middle at
             * `((c % w) + 0.5) * cellPx, (floor(c / w) + 0.5) * cellPx` in
             * world px, which `worldClientPoint` turns into a real press.
             * Null with no service on screen.
             */
            restaurantGrid: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugRestaurantGrid?: () => unknown;
                };
                return scene?.debugRestaurantGrid?.() ?? null;
            },

            /**
             * The local chef on every tick the kitchen applies, from `true`
             * until `false`: the live list of `{ tick, x, move, run }`, or
             * null with no service on screen. `restaurantState()` read once a
             * frame misses the ticks a late frame applied together.
             */
            restaurantChefTrail: (on: boolean) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugRestaurantChefTrail?: (on: boolean) => unknown;
                };
                return scene?.debugRestaurantChefTrail?.(on) ?? null;
            },

            /**
             * The café while nobody is cooking (owner 2026-11-06): how many idle
             * guests are in the room and where Spinda (and so her walk-up)
             * stands now. Null when the café is not the live scene.
             *
             *   __pmdTestApi.cafeCrowd() // { guests: 2, spinda: { x: 280, y: 40 } }
             */
            cafeCrowd: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugCafeCrowd?: () => unknown;
                };
                return scene?.debugCafeCrowd?.() ?? null;
            },

            /**
             * Marowak's Colosseum (doc 64 v2, the army run), when it is the
             * live scene: carried Poké, the run's phase and its receipt (bout,
             * hearts, purse, the army's squads, the pick it waits on, the
             * sealed bout's seed, how it ended and what it paid, the last
             * settle), the sealed bout's winner as the service replays it, the
             * HUD stage, whether a bout is playing, the speed, the presenter's
             * degrade tier, the pit, the crowd, the camera zoom, each side's
             * standing/HP and the last bout's frame report
             * (`PresenterFrameStats`). Null elsewhere.
             */
            colosseumState: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugColosseumState?: () => unknown;
                };
                return scene?.debugColosseumState?.() ?? null;
            },

            /**
             * Play ladder row `bout` (0-based; 8 is the 30v30 Final) of the card
             * `seed` draws as an EXHIBITION: no Poké, no receipt. Resolves
             * with the presenter's frame report once the bout ends, or null
             * when a real bout is up or this is not the arena.
             */
            colosseumExhibition: async (bout: number, seed: number) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugColosseumExhibition?: (bout: number, seed: number) => Promise<unknown>;
                };
                return (await scene?.debugColosseumExhibition?.(bout, seed)) ?? null;
            },

            /** Playback speed for this visit, 1–3 (the scoreboard's control without the click, and nothing stored). */
            colosseumSpeed: (speed: 1 | 2 | 3) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugColosseumSpeed?: (speed: 1 | 2 | 3) => void;
                };
                if (!scene?.debugColosseumSpeed || ![1, 2, 3].includes(speed)) return false;
                scene.debugColosseumSpeed(speed);
                return true;
            },

            /**
             * Open (or close) Marowak's Colosseum for this session — its arena
             * gate and building — whatever `BALANCE.colosseum.playerOpen` says
             * (`ColosseumGateService`; closing only bites while it is off). Set
             * before entering the Guild Grounds.
             */
            colosseumGate: (open: boolean) => {
                this.colosseumGate.useTestGate(open);
                return true;
            },

            /**
             * Open control in the Colosseum before turn `turn` of every bout
             * from now on, not before turn 1 (null: back to turn 1).
             */
            colosseumHopBell: (turn: number | null) => {
                this.colosseumRun.useTestHopBell(turn);
                return true;
            },

            /**
             * Put `count` of a Colosseum seed or orb (`blast_seed`,
             * `slumber_orb`, … doc 64 §4.3) in the live run's pouch, as the
             * Spoils would, so a test reaches the item panel without winning
             * a bout first. Between bouts only: refused mid-bout, and with no
             * live run. Resolves true once the receipt is saved.
             *
             * Dev and e2e builds only: production admin hooks (`?debug`) do
             * not open this gate, so no player's pouch can be filled.
             */
            colosseumGrantItems: async (item: string, count = 1) => {
                if (!isDevMode() && !environment.debugHooks) return false;
                if (!isConsumableId(item) || !Number.isSafeInteger(count) || count < 1) return false;
                return this.colosseumRun.grantTestItems([{ item, count }]);
            },

            /**
             * Take the live run to the recruit before the Final, every bout
             * won unplayed: the picker at its longest, for a layout check. Or
             * to the recruit before an earlier `bout` (0-based).
             * Between bouts only, with the starter taken, and not on a Daily
             * Card. Resolves true once the receipt is saved.
             *
             * Dev and e2e builds only, as `colosseumGrantItems`.
             */
            colosseumStageLastRecruit: async (bout?: number) => {
                if (!isDevMode() && !environment.debugHooks) return false;
                return this.colosseumRun.stageTestLastRecruit(bout);
            },

            /**
             * Pin the Colosseum presenter's degrade tier for the next bout
             * ('high' | 'medium' | 'low'), or null to let frame times decide.
             */
            colosseumForceTier: (tier: 'high' | 'medium' | 'low' | null) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugColosseumTier?: (tier: 'high' | 'medium' | 'low' | null) => void;
                };
                if (!scene?.debugColosseumTier) return false;
                scene.debugColosseumTier(tier);
                return true;
            },

            /**
             * Submit one of the local chef's intents as if it had been pressed
             * — `{ kind: 'mv', d, x, y }`, `{ kind: 'ia', c }` or
             * `{ kind: 'wk', on, c }` (doc 45 §3.3). Parsed like a wire payload
             * (`kitchen-parse.ts`), and applied on the next tick through the
             * same path a key takes (the loopback solo; R6's outbox in a
             * party). False when it was malformed or no service is running.
             */
            restaurantIntent: (intent: unknown) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugRestaurantIntent?: (raw: unknown) => boolean;
                };
                return scene?.debugRestaurantIntent?.(intent) ?? false;
            },

            /**
             * One HOST input, as the planning panel or the results' Continue
             * would send it (doc 45 §16.6): `{ kind: 'layout', rows, vessels }`,
             * `{ kind: 'radio', at }`, `{ kind: 'buy', u }`, `{ kind: 'open',
             * roster }`, `{ kind: 'next' }`, `{ kind: 'retire' }`. Parsed like
             * a frame's host input and framed on the next tick; false when
             * malformed, when no service runs, or on a guest (only the host
             * frames).
             */
            restaurantHost: (input: unknown) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugRestaurantHost?: (raw: unknown) => boolean;
                };
                return scene?.debugRestaurantHost?.(input) ?? false;
            },

            /**
             * Shorten Spinda's tutorial shift for this café visit
             * (`RestaurantScene.debugTutorialLength`); the machine clamps it to
             * `BALANCE.restaurant.serviceSecondsFloor`. Call it inside the café,
             * before the chef's table offers the shift. False elsewhere.
             */
            restaurantTutorialSeconds: (seconds: number) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugTutorialLength?: (seconds: number) => boolean;
                };
                return scene?.debugTutorialLength?.(seconds) ?? false;
            },

            /**
             * Walk into the café again in another layout (`diner`, `open`,
             * `split`, `terrace`) — the lobby, no service — for a probe that
             * looks at every room (`RestaurantScene.debugEnterLayout`). False
             * outside the café, mid-service or for an unknown layout.
             */
            restaurantRoom: (blueprintId: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugEnterLayout?: (id: string) => boolean;
                };
                return scene?.debugEnterLayout?.(blueprintId) ?? false;
            },

            /**
             * The café's light (`room/cafe-daylight.ts`, owner 2026-11-26): the
             * service day's progress, the town minute and phase it shows, the
             * ambient, each sconce's level and the light map's report. A
             * number pins the progress (0 morning … 1 night) for a still,
             * `null` pins the plain day, `'follow'` hands it back to the
             * service; no argument only reads. Null outside the café.
             */
            restaurantLight: (progress?: number | null | 'follow') => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugCafeLight?: (progress?: number | null | 'follow') => unknown;
                };
                return scene?.debugCafeLight?.(progress) ?? null;
            },

            /**
             * The café's camera (`room/cafe-camera.ts`): `room` (the whole
             * room between the HUD's bars) or `close` (a phone: following the
             * chef), its zoom and how many CSS px an art pixel draws at. Null
             * outside the café.
             */
            restaurantCamera: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugCafeCamera?: () => unknown;
                };
                return scene?.debugCafeCamera?.() ?? null;
            },

            /**
             * Let the crew bot cook this client's chef (`KitchenAutopilot`):
             * every service from now on, the running one included, until
             * `restaurantBot(false)`. In a party, turn it on on EVERY client
             * before the doors open — each runs the whole crew over the same
             * frames and presses only its own chef (doc 45 §8.3).
             */
            restaurantBot: (on: boolean) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugRestaurantBot?: (on: boolean) => boolean;
                };
                return scene?.debugRestaurantBot?.(on === true) ?? false;
            },

            /**
             * Plant a WON run on this save for the Continue tab: day 1 of the
             * last run on screen, re-cooked by the crew bot in the pure machine
             * on a fresh seed until won, its day-2 checkpoint kept (doc 45
             * §13.4). The two-client probe's way past a day its bots lost over
             * a slow link, without an easier card or a softer rule. Resolves
             * `{ runId, day }`, or null without a run to copy.
             */
            restaurantPlantRun: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugPlantRun?: () => Promise<{ runId: string; day: number } | null>;
                };
                return (await scene?.debugPlantRun?.()) ?? null;
            },

            /**
             * Open a district station from the district itself, gates and
             * all (`openHubStation`'s sibling for a scene that owns handlers
             * rather than plain dialogs — the dojo's Gate, the Play Yard's
             * opening beat, the Landing's sleeping pond). False when a
             * district is not the live scene.
             */
            openDistrictStation: async (station: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    openDebugStation?: (key: string) => Promise<void>;
                };
                if (!scene?.openDebugStation) return false;
                await scene.openDebugStation(station);
                return true;
            },

            /**
             * Step into the house on the plot. Resolves true only when a real
             * ROOM is on screen — at tier 0 the door opens onto an empty
             * tent, and a probe asserting on furniture needs to know that.
             */
            openPlotHouse: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    openDebugInterior?: () => Promise<boolean>;
                };
                return (await scene?.openDebugInterior?.()) ?? false;
            },

            /**
             * The base as the plot scene built it (doc 33 §3, W5a): which
             * camp, where its house/sign/pond anchors landed, the
             * structure standing on it, and the yard grid with how many of
             * its cells the ground refuses.
             *
             *   __pmdTestApi.plotBase()
             *   // { terrain: 'forest', house: 'house', door: {x:228,y:204}, … }
             */
            plotBase: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugBase?: () => unknown;
                };
                return scene?.debugBase?.() ?? null;
            },

            /**
             * Which yard cells (grid coordinates, off the grid allowed) the
             * plot's walker can stand on, feet on the cell's centre, on
             * ground joined to where it stands, against the colliders the
             * live scene built: the map's, the house's and every standing
             * yard piece's (`PlotScene.debugYardWalkable`). One boolean a
             * cell; null off the plot or before its walker stands.
             *
             *   __pmdTestApi.plotYardWalkable([{ x: -1, y: 4 }, { x: 0, y: 5 }])
             *   // [true, false]: the ring is open, the well's own cell is not
             */
            plotYardWalkable: (cells: readonly { x: number; y: number }[]) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugYardWalkable?: (cells: readonly { x: number; y: number }[]) => boolean[] | null;
                };
                return scene?.debugYardWalkable?.(cells) ?? null;
            },

            /**
             * Pick the ground without the deed and without the counter — the
             * picker's own write, which is what a spec about ARRIVING on a
             * camp should be skipping. Takes effect on the next entry to the
             * plot, exactly as a pick made at Wares does. Made ON the plot,
             * the yard watcher restages the scene on the new ground in place
             * (`PlotScene.restageForTerrain`), which the camp sweep relies on.
             *
             * Camps only, as the picker is: a home zone is refused out loud
             * rather than clamped, so a spec cannot think it stood a base on
             * one. `seedSavedTerrain` below writes a zone for the specs that
             * need an old save.
             */
            pickTerrain: (id: string) => {
                if (!isCampId(id)) throw new Error(`pickTerrain: ${id} is not one of the four camps`);
                return this.terrains.choose(id);
            },

            /**
             * Write `pmdHome.terrain` raw, with no clamp — the way a build
             * from before 2026-11-05 left a save standing on a home zone
             * (or the plot grant left it on the partner's friend area). For
             * the specs that prove such a save lands on a camp and is asked
             * where it wants to live. The next `terrains.load()` reads it.
             */
            seedSavedTerrain: async (raw: string) => {
                await this.save.updateHome({ terrain: raw });
            },

            /** Make this a save that was never asked which camp it wants to live in: its next arrival home asks. */
            oweCampPick: () => this.save.setStoryFlag(CAMP_PICKED_FLAG, false),

            /**
             * What the interact key would do where the player is pointing
             * (doc 31 §2.3, D2): the resolved verb, whether it was found on
             * an adjacent tile, whether MP-1 refuses it, and whether the
             * leader is currently sitting down.
             *
             *   __pmdTestApi.homeInteract()
             *   // { where: 'interior', verb: 'sit', furnitureId: 'stump_chair', … }
             *
             * `swallowed` and `residentUnderCursor` are what a probe presses
             * ON rather than sleeps past: the first is true while the door
             * guard, the seat grace, a dialog, a visit or the editor would
             * eat the key, the second while somebody is standing on the
             * pointed cell and gets a word in first. Both are states a busy
             * box holds for longer, which is why a fixed wait before a single
             * `keyboard.press` is a race (see `PlotScene.interactSwallowed`).
             */
            homeInteract: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugHomeInteract?: () => unknown;
                };
                return scene?.debugHomeInteract?.() ?? null;
            },

            /**
             * The garden as the plot scene sees it (doc 31 §2.1, D4): the day
             * pointer, every flower's genotype / stage / watering, and what
             * the last day roll did.
             *
             *   __pmdTestApi.gardenState()
             *   // { dayKey: '2026-09-15', flowers: [{ species: 'daisy', … }], … }
             */
            gardenState: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugGarden?: () => unknown;
                };
                return scene?.debugGarden?.() ?? null;
            },

            /**
             * The camp's ground pickups as the plot scene drew them (ticket
             * #3303, step 6): each node's id, material, qty, point and the
             * `pickup:<id>` anchor a walk-up presses. Empty while visiting
             * or once every node is taken; null off the plot.
             *
             *   __pmdTestApi.campPickups()
             *   // [{ id: 'fallen-branch', itemId: 'wood', qty: 1, x: 352, y: 152, anchor: 'pickup:fallen-branch' }, …]
             */
            campPickups: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugPickups?: () => unknown;
                };
                return scene?.debugPickups?.() ?? null;
            },

            /**
             * Take one pickup by node id without the walk: the scene's real
             * press, so the same visitor refusal, sound, line and redraw.
             * Resolves to `CampPickupsService.take`'s answer (`{ ok, … }`),
             * or null off the plot or when nothing was asked of the service
             * (a visitor, a take already in flight). The line it says is a
             * story box the probe advances as any other.
             */
            takeCampPickup: async (nodeId: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugTakePickup?: (id: string) => Promise<unknown>;
                };
                return (await scene?.debugTakePickup?.(String(nodeId))) ?? null;
            },

            /**
             * Water one flower by instance id, through the real service —
             * same can check, same day stamp, same refusals. Skips only the
             * walk and the particle sequence, which is what a probe about
             * GENETICS should be skipping.
             */
            waterFlower: (roomId: string, instanceId: string) =>
                this.garden.water(roomId, instanceId),

            /**
             * Sleep one night: stamps the day and runs the garden roll,
             * without the bed, the confirm or the fade. Resolves to the same
             * shape `gardenState()` returns, after the roll.
             */
            sleepNight: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugSleep?: () => Promise<unknown>;
                };
                return (await scene?.debugSleep?.()) ?? null;
            },

            /**
             * Turn the garden's day over WITHOUT the bed's once-a-night stamp.
             *
             * `sleepNight()` is idempotent within a game day, because a
             * second nap is not a second night (doc 31 §2.3) — so a probe
             * watching a generation grow can only use it once. This runs the
             * same roll the bed runs, as many mornings as a spec needs.
             */
            advanceGardenDay: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugAdvanceGardenDay?: () => Promise<unknown>;
                };
                return (await scene?.debugAdvanceGardenDay?.()) ?? null;
            },

            /**
             * Plant the debug starter garden in the yard, with no shop, no
             * editor and no deed ladder (owner request 2026-09-20).
             *
             * The same call the F3 menu's "Plant a starter garden" makes.
             * Resolves `{ planted, reason? }`; `reason` names the refusal
             * ('no-yard' before the deeds, 'visiting', 'no-room') rather
             * than reporting a silent zero.
             */
            plantStarterGarden: async () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugPlantGarden?: () => Promise<unknown>;
                };
                return (await scene?.debugPlantGarden?.()) ?? null;
            },

            /**
             * Settle the garden now (#4607): the same roll and server-time
             * settle every garden entry point runs, then the plot redraws.
             * Resolves to `gardenState()`'s shape (off the plot: the day,
             * the flowers and the roll), so a spec that moved the pinned
             * clock (`serverClock({ offsetMs, trusted: true })`) reads the
             * stages it grew to.
             */
            settleGarden: async () => {
                const report = await this.garden.rollToToday();
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugShowGarden?: (report: unknown) => Promise<unknown>;
                };
                return (await scene?.debugShowGarden?.(report))
                    ?? { dayKey: report.dayKey, flowers: this.garden.gardenState(), lastRoll: report };
            },

            /** The Garden Ledger as stored (first blooms, unlocked Wilds). */
            gardenLedger: () => this.garden.record(),
            /**
             * Apply a status to the live player through the real
             * StatusEngine (doc 07) — message + HUD chip flow untouched.
             * Requires an active dungeon run; returns whether it stuck.
             */
            applyStatusToPlayer: (status: StatusType) => {
                const engine = this.turnEngine;
                const playerId = this.store.playerEntity()?.id;
                if (!engine || !playerId) return false;
                const player = engine.getEntitiesById(playerId);
                return player ? engine.applyStatusToEntity(player, status) : false;
            },

            /**
             * Lay a known trap relative to the leader (doc 30 §1.2) and
             * report the tile. `dx`/`dy` default to the leader's own tile;
             * pass a neighbour to walk onto it. Hidden, so stepping on it
             * springs it for real through the tile handler.
             */
            placeTrap: (trapType: string, dx = 0, dy = 0) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    placeDebugTrap?: (
                        type: string,
                        dx: number,
                        dy: number,
                    ) => { x: number; y: number } | null;
                };
                return scene?.placeDebugTrap?.(trapType, dx, dy) ?? null;
            },

            /**
             * Take every wild Pokemon off the live floor, and report how
             * many went. `placeTrap`'s opposite number: for a probe whose
             * subject is the PARTY (ally tactics, the leader switch), the
             * wildlife is not a variable it measures — see
             * `TurnEngine.debugClearEnemies`. Zero outside a run.
             */
            clearEnemies: (keep: readonly string[] = []) =>
                this.turnEngine?.debugClearEnemies(keep) ?? 0,
            /**
             * KO every wild Pokémon through the ordinary faint, as the
             * leader's kills (`TurnEngine.debugDefeatEnemies`): in a party
             * the floor host orders each kill to every client, and the last
             * one ends a boss fight. How many fell; zero outside a run.
             */
            defeatEnemies: () => this.turnEngine?.debugDefeatEnemies() ?? 0,
            /**
             * Stand enemy `enemyId` on tile (x, y). Floor host or solo only,
             * and announced as an ordinary move, so a teammate's copy lands
             * there too; false on a puppet, a wall or an occupied tile. See
             * `TurnEngine.debugStageEnemy`.
             */
            stageEnemy: (enemyId: string, x: number, y: number) =>
                this.turnEngine?.debugStageEnemy(enemyId, { x, y }) ?? false,
            /**
             * Flag enemy `enemyId` as a wild shiny, as its 1-in-1,024 spawn roll
             * would have (`BALANCE.shinySpawnChance`), so a probe can stage
             * the first-sight cue (`shiny-sighting.ts`: the sparkle, the
             * sound, the log line) and the minimap's star without searching
             * seeds. The flag only: the sprite keeps the coat it loaded with.
             * Local; false outside a run or for an unknown id.
             */
            stageShiny: (enemyId: string) => {
                const enemy = this.turnEngine?.getAllEnemies().find(e => e.id === enemyId);
                if (!enemy) return false;
                enemy.isShiny = true;
                return true;
            },

            /**
             * Force a Kecleon shop around the leader (doc 30 §1.3) instead
             * of waiting for the generator's 20% roll: marks a carpet, lays
             * the seeded stock on it, draws it, and stands the shopkeeper in
             * the doorway. Returns the carpet tiles and what is on them, so
             * a probe can walk onto a priced ware it can name.
             */
            forceKecleonShop: async (radius = 1) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    forceKecleonShop?: (radius: number) => Promise<{
                        tiles: { x: number; y: number }[];
                        wares: { x: number; y: number; itemKey: string; price: number }[];
                        keeper: { x: number; y: number } | null;
                    } | null>;
                };
                return (await scene?.forceKecleonShop?.(radius)) ?? null;
            },

            /**
             * Kecleon's carpet as drawn: the shop's tiles, and the ones with a
             * live wash on them (`DungeonScene.shopCarpetReport`). Null off a
             * dungeon. A leader switch used to leave `drawn` empty.
             */
            shopCarpet: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    shopCarpetReport?: () => {
                        tiles: { x: number; y: number }[];
                        drawn: { x: number; y: number }[];
                    };
                };
                return scene?.shopCarpetReport?.() ?? null;
            },

            /**
             * Spring a Monster House around the leader (doc 30 §1.7), the
             * counterpart of `forceKecleonShop`. The generator rolls one on
             * about 5% of floors and never on a floor with a shop, so the ambush
             * was unreachable from a probe — 35 floors were walked with a
             * Trigger trap underfoot without meeting one. Marks the room and
             * raises the REAL trigger event, so what follows is the shipped
             * handler: flash, ambush BGM, HUD banner, wave, drop-in.
             */
            forceMonsterHouse: (radius = 2) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    forceMonsterHouse?: (
                        radius: number,
                    ) => { tiles: { x: number; y: number }[] } | null;
                };
                return scene?.forceMonsterHouse?.(radius) ?? null;
            },

            /** Shop ledger: what is held, what it costs, who is angry. */
            shopState: () => ({
                unpaid: this.store.unpaidItems(),
                debt: this.store.shopDebt(),
                hostile: this.store.shopHostile(),
                onCarpet: this.store.onShopCarpet(),
                stolenValue: this.store.shopTheftValue(),
                runMoney: this.store.runMoney(),
            }),

            /** Is a trap sprite drawn on that tile? (the reveal/draw assert). */
            trapSpriteAt: (x: number, y: number) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    trapSpriteAt?: (x: number, y: number) => boolean;
                };
                return scene?.trapSpriteAt?.(x, y) ?? false;
            },

            /**
             * Trigger the stairs floor advance without walking to the tile —
             * emits the same FLOOR_ADVANCED the tile handler fires, so the
             * scene's teardown → rebuild → re-init path runs for real.
             * (EventBus is dynamically imported: it pulls Phaser in, which
             * would break jsdom unit suites if imported statically here.)
             */
            advanceFloor: async () => {
                const { EventBus } = await import('../../shared/events/event-bus');
                const { AppEvents } = await import('../../shared/events/event-types');
                EventBus.emit(AppEvents.FLOOR_ADVANCED, {
                    floor: this.store.floorNumber() + 1,
                });
            },

            /**
             * Land on floor `floor` of the live run — anything past the last
             * regular floor is the boss arena. `advanceFloor` from one floor
             * short, so the arrival is the stairs path (and a party's stairs
             * vote) rather than a rebuild nothing else takes; the arena lands
             * exactly as the `G` debug hotkey lands it, without `?debug`.
             * False off a dungeon floor, in the dojo, or without a run.
             *
             *   await __pmdTestApi.jumpToFloor(99)   // → the guardian's arena
             *   __pmdTestApi.runState().onBossFloor  // true once it is built
             *
             * A PARTY goes down together the way a party does: every member
             * jumps with `{ takeStairs: false }` (the floor counter only, which
             * presence then reports), and once each sees the others on that
             * floor, each takes the stairs with `advanceFloor`. That is the
             * stairs vote, so the whole party resolves it and builds the next
             * floor together; one member's lone jump would leave the others a
             * floor apart and outside the vote (`boss-scene-party.spec.ts`).
             */
            jumpToFloor: async (floor: number, options: { takeStairs?: boolean } = {}) => {
                const def = this.run.dungeon();
                const onFloor = this.scenes.getCurrentScene()?.scene.key === Scenes.Dungeon;
                if (!def || !onFloor || !this.run.isActive() || this.run.isDojo()) return false;
                if (this.run.onBossFloor()) return false;
                const target = Math.max(2, Math.min(Math.floor(floor), def.floors + 1));
                this.store.jumpToFloor(target - 1);
                if (options.takeStairs === false) return true;
                const { EventBus } = await import('../../shared/events/event-bus');
                const { AppEvents } = await import('../../shared/events/event-types');
                EventBus.emit(AppEvents.FLOOR_ADVANCED, { floor: target });
                return true;
            },

            /**
             * Fly the live scene's main camera from one world point to
             * another, zooming as it goes — the one free camera there is.
             * Every scene's camera is otherwise welded to the leader; this
             * unhooks it for the flight and (by default) hands it back after.
             * Resolves true when the flight lands, false with no scene.
             * Used by `scripts/title-capture/` for the intro film's sky shot.
             *
             *   await __pmdTestApi.cameraFly({ fromX: 200, fromY: 150,
             *       toX: 700, toY: 500, zoom: 1.5, ms: 3000 })
             */
            cameraFly: (opts: CameraFlyOptions) => this.cameraFly(opts),

            /**
             * The headline numbers, read from the registries the wiki reads
             * (`features/wiki/wiki.content.ts`) — never a copy. The intro
             * film's subtitles are built from this at capture time, so a
             * count that moves in the game moves in the film on the next
             * capture instead of going stale in a video file.
             */
            titleNumbers: async () => {
                const wiki = await import('../../features/wiki/wiki.content');
                const { allPokemonList } = await import('../../shared/config/pokemon.config');
                const { REGIONS } = await import('../../shared/config/regions/regions.config');
                return {
                    dungeons: DUNGEON_REGISTRY.length,
                    regions: REGIONS.length,
                    // '0000' is the sprite sheet's placeholder, not a species.
                    pokemon: allPokemonList.filter(p => p.id !== '0000').length,
                    moves: wiki.MOVE_SUPPORT.implemented,
                    movesInData: wiki.MOVE_SUPPORT.total,
                    items: wiki.ITEM_COUNTS.total,
                    iqSkills: wiki.IQ_COUNTS.total,
                    dungeonList: DUNGEON_REGISTRY.map(d => ({
                        id: d.id,
                        name: d.displayName,
                        tileset: d.tileset,
                        boss: d.boss.species,
                    })),
                };
            },

            /**
             * Subpixel camera + followed-sprite sample — render-jitter
             * diagnostics (playerPos rounds; this must not).
             *
             * `allies` carries every living local ally's TWEENED sprite
             * position, which `sceneSprites` cannot answer for: that census
             * rounds x/y, and a rounded sample of a rounding bug measures
             * nothing. `screenX/screenY` is where each one actually lands,
             * via the same arithmetic the renderer uses.
             */
            cameraSample: () => this.cameraSample(),
            /**
             * Record the current scene's main camera once per DRAWN frame
             * (the game's POST_RENDER, so each row is the scroll on screen)
             * until `takeCameraTrace()`. A hand-back check reads it with
             * `followJumps` (`follow-handback.ts`): no frame where the follow
             * has the camera may move further than its lerp allows. Starting
             * again drops the trace before. False with no scene.
             */
            startCameraTrace: (maxFrames = 3600) => this.startCameraTrace(maxFrames),
            /** The frames recorded since `startCameraTrace`, and stop recording. */
            takeCameraTrace: (): FollowTraceFrame[] => this.takeCameraTrace(),
            /**
             * The frames so far, still recording: what a wait reads ("the
             * follow has had the camera for N frames since it took over").
             */
            peekCameraTrace: (): FollowTraceFrame[] => this.cameraTraceRun?.frames.slice() ?? [],
            dungeonNativeStage: () => dungeonStageSnapshot(
                this.scenes.getCurrentScene()?.scene.key === 'DungeonScene' ? this.scenes.getCurrentScene() ?? null : null,
                isDevMode() || environment.debugHooks,
            ),
            /**
             * The main camera's running effects: `fading` from a `fadeIn` /
             * `fadeOut` until it completes. Every arrival fades in from black
             * once the map is READY, which is an async moment — so the
             * Phaser parity capture (doc 47 P4-1) steps its frozen clock
             * until this goes false and counts its frames from there. Null
             * before a scene exists.
             */
            cameraEffects: () => {
                const cam = this.scenes.getCurrentScene()?.cameras?.main;
                if (!cam) return null;
                return {
                    fading: cam.fadeEffect.isRunning,
                    flashing: cam.flashEffect.isRunning,
                    alpha: cam.alpha,
                    // How much of the picture a fade or flash covers now, 0 to
                    // 1 (`cameraShade`): 1 is a map faded out to black and held.
                    cover: cameraShade(cam)?.alpha ?? 0,
                };
            },
            /**
             * True when no running scene's loader has a file queued or in
             * flight. Sprites arrive through `scene.load` well after a scene
             * has arrived (a townsperson, a ghost, a weather sheet), so the
             * parity capture (doc 47 P4-1) holds a frame until this has
             * stayed true for a while — a frame taken earlier shows
             * Phaser's missing-texture box where the Pokémon will be. It
             * also HOLDS the capture's frozen clock while a load is in
             * flight, so an atlas lands at the same game time on every run.
             * True before any scene exists: no loader, nothing in flight.
             */
            loadersIdle: () => this.loadersBusy().length === 0,
            /**
             * The current scene's Column_* requests, from loading through
             * removal (including reduced-motion flashes). Captures step past
             * these arrival effects before counting their opening frames.
             * Scenes without a beam renderer have no arrival columns.
             */
            arrivalEffectsIdle: (): boolean => {
                const scene = this.scenes.getCurrentScene() as
                    | (Scene & { beamRenderer?: BeamRenderer })
                    | undefined;
                return scene?.beamRenderer?.arrivalEffectsIdle(scene) ?? true;
            },
            /**
             * What `loadersIdle` is waiting on: per busy scene, the file keys
             * queued, in flight, and how many are being processed. QUEUED
             * files need a game step to start (a file added to a loader that
             * is already running waits for `LoaderPlugin#update`); in-flight
             * and processing ones do not.
             */
            loadersBusy: () => this.loadersBusy(),

            /**
             * The main camera's world bounds and viewport, so a capture can
             * keep a free flight (`cameraFly`) inside the map: a district is
             * smaller than the square, and a pan that starts off its edge
             * films black. Null when there is no live scene.
             */
            cameraBounds: () => {
                const scene = this.scenes.getCurrentScene();
                const camera = scene?.cameras?.main;
                if (!camera) return null;
                const b = camera.getBounds();
                return {
                    useBounds: camera.useBounds,
                    x: b.x,
                    y: b.y,
                    width: b.width,
                    height: b.height,
                    viewWidth: camera.width,
                    viewHeight: camera.height,
                    zoom: camera.zoom,
                };
            },

            /**
             * The walk-jitter series: per-FRAME screen-space deltas for the
             * leader and every ally, sampled for `frames` animation frames.
             *
             * This is the measurement that settled the third ally-jitter
             * report (camera-pixel-grid.ts). Read `flips` — a sprite walking
             * one way should never move backwards on screen, so every
             * reversal is a frame where the picture jumped the other way.
             * Drive a walk while it samples:
             *
             *   const p = __pmdTestApi.renderJitter(60);
             *   // hold a direction for a second
             *   console.table(await p);
             *
             * The sample is taken in a `requestAnimationFrame` callback
             * registered after Phaser's own, so each one reads the frame
             * Phaser has just rendered.
             */
            renderJitter: (frames = 60) =>
                new Promise<RenderJitterReport | null>(resolve => {
                    const first = this.cameraSample();
                    if (!first) {
                        resolve(null);
                        return;
                    }
                    const camera: number[] = [];
                    const leader: number[] = [];
                    const allies = new Map<string, { species: string; deltas: number[] }>();
                    let prev = first;
                    let left = Math.max(1, frames);
                    const tick = () => {
                        const next = this.cameraSample();
                        if (!next) {
                            resolve(null);
                            return;
                        }
                        camera.push(
                            Math.round((next.scrollX - prev.scrollX) * next.zoom * 100) / 100,
                        );
                        leader.push(next.screenX - prev.screenX);
                        for (const ally of next.allies) {
                            const was = prev.allies.find(a => a.id === ally.id);
                            if (!was) continue;
                            const row = allies.get(ally.id) ?? { species: ally.species, deltas: [] };
                            row.deltas.push(ally.screenX - was.screenX);
                            allies.set(ally.id, row);
                        }
                        prev = next;
                        if (--left > 0) {
                            requestAnimationFrame(tick);
                            return;
                        }
                        resolve({
                            zoom: next.zoom,
                            screenPixelGrid: next.screenPixelGrid,
                            camera,
                            leader,
                            flips: signFlips(leader),
                            allies: [...allies.entries()].map(([id, row]) => ({
                                id,
                                species: row.species,
                                deltas: row.deltas,
                                flips: signFlips(row.deltas),
                            })),
                        });
                    };
                    requestAnimationFrame(tick);
                }),

            /**
             * Live camera/physics tuning — render-jitter experiments.
             *
             * `screenPixelGrid` is the A/B for the shipped fix: `false` puts
             * the camera back on Phaser's world-pixel scroll floor (the
             * pre-2026-09-22 behaviour), `true` restores the screen-pixel
             * grid, and `renderJitter()` measures either without a reload.
             *
             *   __pmdTestApi.tuneCamera({ screenPixelGrid: false });
             *   await __pmdTestApi.renderJitter(60);   // walk while it runs
             */
            tuneCamera: (opts: {
                zoom?: number;
                lerp?: number;
                roundPixels?: boolean;
                fixedStep?: boolean;
                screenPixelGrid?: boolean;
            }) => {
                // Structural types: this file must not import Phaser (jsdom)
                const scene = this.scenes.getCurrentScene() as unknown as {
                    cameras?: {
                        main?: {
                            roundPixels: boolean;
                            setZoom(zoom: number): unknown;
                            startFollow(
                                target: unknown,
                                roundPx?: boolean,
                                lerpX?: number,
                                lerpY?: number,
                            ): unknown;
                        };
                    };
                    physics?: { world?: { fixedStep: boolean } };
                    player?: { sprite?: unknown };
                };
                const cam = scene?.cameras?.main;
                if (!cam) return false;
                if (opts.zoom !== undefined) cam.setZoom(opts.zoom);
                if (opts.roundPixels !== undefined) cam.roundPixels = opts.roundPixels;
                if (opts.fixedStep !== undefined && scene?.physics?.world) {
                    scene.physics.world.fixedStep = opts.fixedStep;
                }
                if (opts.lerp !== undefined && scene?.player?.sprite) {
                    cam.startFollow(scene.player.sprite, cam.roundPixels, opts.lerp, opts.lerp);
                }
                if (opts.screenPixelGrid !== undefined) {
                    const gridded = cam as unknown as PixelGridCamera;
                    if (opts.screenPixelGrid) installScreenPixelGrid(gridded);
                    else removeScreenPixelGrid(gridded);
                }
                return true;
            },

            /**
             * Remote hub ghosts (doc 10 §2 presence mirrors) — facing/lag
             * e2e asserts sample this while another client moves.
             */
            hubGhosts: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    hubGhosts?: Map<
                        string,
                        {
                            sprite: {
                                x: number;
                                y: number;
                                anims?: { currentAnim?: { key: string } | null };
                            };
                            track: {
                                latest(): { t: number; x: number; y: number };
                                delay: { target(): number };
                            };
                            walking: boolean;
                            direction: string;
                            label: { text: string };
                            labelView: { colour: string };
                        }
                    >;
                };
                if (!scene?.hubGhosts) return [];
                return [...scene.hubGhosts.entries()].map(([peerId, g]) => {
                    const latest = g.track.latest();
                    return {
                        peerId,
                        x: g.sprite.x,
                        y: g.sprite.y,
                        targetX: latest.x,
                        targetY: latest.y,
                        /** The delay this ghost is drawn at (`GhostTrack`), what its reports' gaps ask for. */
                        interpDelayMs: g.track.delay.target(),
                        walking: g.walking,
                        direction: g.direction,
                        anim: g.sprite.anims?.currentAnim?.key ?? null,
                        /** The name label as drawn: pseudonym and party-tag glyph (doc 50 §7a.3). */
                        label: g.label.text,
                        labelColour: g.labelView.colour,
                    };
                });
            },

            /**
             * A standing teammate nobody is connected as (doc 47 P4-1): the
             * ghost, its shadow and its name label drawn by the map's own
             * ghost layer, without a second client or a signalling relay.
             * The Phaser parity frames use it; a multiplayer spec wants two
             * real clients instead, because the wire is its subject.
             *
             *   __pmdTestApi.stagePeer({ name: 'Eevee', species: 'Eevee', x: 900, y: 700 })
             *
             * The party rail's card reads the rest: `hp`/`maxHp` fill its HP
             * bar, `floor` its "B3F" with `location: 'dungeon'`, and
             * `rankTier` (or a bare `badge` glyph, an older build's) its rank
             * badge, and `dungeonId` the dungeon a card and the gate's Join
             * name (#6463). `level` is its level and `st` its conditions, as
             * presence sends them (`'burn,poison'`). Each defaults to what a standing ghost needs and
             * no more (1/1, floor 0, no rank, no dungeon), so a caller that
             * only wants the ghost passes none of them (the dungeon HUD
             * captures, #3114). With `location: 'south'`, `fl`, `fc` and
             * `fcs` stand it on the shared pier (doc 108 §5): the phase at
             * the lake, the species held up and whether it is shiny.
             */
            stagePeer: (peer: {
                name: string;
                species: string;
                x: number;
                y: number;
                dir?: string;
                location?: PresenceLocation;
                peerId?: string;
                hp?: number;
                maxHp?: number;
                floor?: number;
                /** Which dungeon, with `location: 'dungeon'`: the gate's Join names it (#6463). */
                dungeonId?: string;
                rankTier?: number;
                badge?: string;
                level?: number;
                st?: string;
                fl?: number;
                fc?: string;
                fcs?: number;
            }) =>
                this.session.stagePeer({
                    peerId: peer.peerId ?? `staged-${peer.name}`,
                    name: peer.name,
                    species: peer.species,
                    badge: peer.badge ?? '',
                    ...(peer.rankTier === undefined ? {} : { rankTier: peer.rankTier }),
                    location: peer.location ?? 'hub',
                    floor: peer.floor ?? 0,
                    ...(peer.dungeonId === undefined ? {} : { dungeonId: peer.dungeonId }),
                    ...(peer.level === undefined ? {} : { level: peer.level }),
                    ...(peer.st === undefined ? {} : { st: peer.st }),
                    ...lakeKeysOf(peer),
                    hp: peer.hp ?? 1,
                    maxHp: peer.maxHp ?? 1,
                    x: peer.x,
                    y: peer.y,
                    dir: peer.dir ?? 'down',
                    mv: 0,
                    lastSeen: Date.now(),
                }),

            /**
             * `stagePeer`'s world twin (doc 50 §7a.3): a STRANGER in Zosma,
             * with their party's tag (`pt`, three hex digits) when they are in
             * one. Drawn by the town scenes from `townPeersIn`, as a real
             * world peer would be — the pseudonym, the tag's colour and glyph,
             * and hidden while that pseudonym is muted. Nothing is connected
             * or sent; `resetGame` drops it. `fl`, `fc` and `fcs` as
             * `stagePeer`'s.
             *
             *   __pmdTestApi.stageWorldPeer({ name: 'Brave Charizard #4821', species: 'Charizard', x: 900, y: 700, pt: '3a7' })
             */
            stageWorldPeer: (peer: {
                name: string;
                species: string;
                x: number;
                y: number;
                dir?: string;
                location?: PresenceLocation;
                peerId?: string;
                pt?: string;
                fl?: number;
                fc?: string;
                fcs?: number;
            }) =>
                this.session.stageWorldPeer({
                    peerId: peer.peerId ?? `staged-world-${peer.name}`,
                    name: peer.name,
                    species: peer.species,
                    badge: '',
                    location: peer.location ?? 'hub',
                    floor: 0,
                    hp: 0,
                    maxHp: 0,
                    x: peer.x,
                    y: peer.y,
                    dir: peer.dir ?? 'down',
                    mv: 0,
                    ...(peer.pt === undefined ? {} : { pt: peer.pt }),
                    ...lakeKeysOf(peer),
                    lastSeen: Date.now(),
                }),

            /**
             * Party ghosts in whatever SHARED ROOM is live — a district, the
             * plot, or the Stadium (`PeerGhostLayer.snapshot`). `hubGhosts`
             * above answers for the square and nothing else, which left every
             * other shared room unaskable by the two-client harness; that is a
             * good part of how the club came to ship with no ghosts in it at
             * all (owner 2026-09-21).
             *
             *   __pmdTestApi.worldGhosts()
             *   // [{ peerId, x, y, depth, direction, walking, species, inView }]
             *
             * The square and the districts hold everyone in their room but
             * draw only the ghosts near the camera's view, and say which with
             * `inView` (#5460 step 2). The plot and the Stadium draw every
             * ghost they list, and say `inView: true` for each.
             */
            worldGhosts: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugGhosts?: () => unknown[];
                };
                return scene?.debugGhosts?.() ?? [];
            },

            /**
             * Client px of the middle of `peerId`'s ghost as drawn on this
             * town map, through its main camera and the canvas's box: where a
             * real `page.mouse` click opens their player card (parent #4541,
             * `zosma-party.spec.ts`). Also says whether the canvas is topmost
             * there (a HUD panel would take the press) and whether the map's
             * own hit test names that peer at the point. Null off a town map,
             * with no such ghost drawn, or outside the camera's view. Maths:
             * `player-card-hooks.ts`.
             *
             *   __pmdTestApi.peerScreenPoint(peerId)
             *   // { x, y, onCanvas, onGhost }
             */
            peerScreenPoint: (peerId: string) => {
                const scene = this.scenes.getCurrentScene();
                return isPeerCardScene(scene) ? readPeerScreenPoint(scene, peerId) : null;
            },

            /**
             * The player card (parent #4541) as it stands: whose it is, how it
             * was opened, whether focus is inside it, and its visible lines
             * (heading, team, rank and level, records as "label: value", the
             * friend action, Close). `open: false` with no card up.
             *
             *   __pmdTestApi.playerCard()
             *   // { open, target: { peerId, worldPeerId, name }, openedBy, focused, visible, rows }
             */
            playerCard: () => readPlayerCard(this.playerCard, document),

            /** Elected floor host? (MP asserts must pick host vs puppet by this.) */
            isFloorHost: () => this.floorSync.isHosting(),

            /**
             * What THIS client believes is lying on the floor, and which
             * tiles the party agrees are already spent (doc 10 §2).
             *
             * Floor items are per-client — every peer keeps its own copy and
             * the claim ledger is the only shared fact about them — so an
             * item-duplication bug is invisible from one browser. A two-
             * client probe reads this on both and compares: an item one
             * client still offers after the other banked it is the bug
             * (`scripts/mp-two-clients.mjs --dupe-probe`).
             */
            floorItems: () => ({
                items: (this.turnEngine?.floorItems() ?? [])
                    .map(i => ({ x: i.x, y: i.y, itemKey: i.itemKey, count: i.count }))
                    .sort((a, b) => a.x - b.x || a.y - b.y),
                claimed: [...this.floorSync.claimedTiles()].sort(),
            }),
            /**
             * The rescue and delivery clients standing on this floor, so a
             * probe can walk the leader up to one and finish a request the
             * way a player does ("Leave the dungeon?", Discord 2026-12-19).
             */
            missionClients: () =>
                (this.turnEngine?.missionClients() ?? [])
                    .sort((a, b) => a.x - b.x || a.y - b.y),

            /**
             * What THIS client believes about the floor's traps, and what the
             * party has agreed (doc 30 §1.2).
             *
             * Traps have the same shape of problem floor items do: every
             * client generates its own from the run seed, so a trap that
             * revealed, sprang or was SMASHED on one screen and not another
             * is invisible from inside one browser. Two tabs, both on this:
             * `local` must agree about which traps are visible and which are
             * gone, and `shared` is the ledger they both healed from.
             *
             *   __pmdTestApi.floorTraps()
             *   // { local: [{ x, y, trapType, revealed }], shared: [...] }
             */
            floorTraps: () => ({
                local: this.turnEngine?.trapLocations() ?? [],
                shared: this.floorSync.trapLedger(),
            }),

            /**
             * Remote-teammate mirrors as TILES (doc 10 §2). `dungeonGhosts`
             * is the sprite; this is the grid marker that actually blocks a
             * step and stops a thrown item, and it is deliberately absent
             * from `dungeonState().allies` — see `TurnEngine.peerMirrors`.
             */
            peerMirrors: () => this.turnEngine?.peerMirrors() ?? [],

            /**
             * Party session + reload→rejoin state (doc 10 §2). What
             * `mp-two-clients.mjs --reload` asks a refreshed client to prove:
             * that it is back in the SAME room, without anybody re-reading
             * the code out, and that it knows whether it got there.
             */
            partyState: () => ({
                code: this.session.shareCode(),
                selfId: this.session.selfId,
                peers: this.session.peers().length,
                rejoin: { status: this.rejoin.status(), code: this.rejoin.code() },
            }),

            // ─── player trade (doc 54 TR-6) ───
            //
            // What `mp-two-clients.mjs --trade`, `--trade-reload` and
            // `--trade-void` drive. Every hook acts through the same session
            // calls the trade table makes, and resolves once the session's
            // chain is idle (`TradeSessionService.idle`), so a read straight
            // after one sees what it did. The incoming prompt is answered by
            // clicking it, as a player does.

            /**
             * The live trade as the table shows it (`TradeView`, or null),
             * every `pmdTrades` row, the party members a trade can be asked
             * of, and the kinds `tradeDropIncoming` is discarding.
             */
            tradeState: async () => {
                const trades = this.injector.get(TradeSessionService);
                await trades.idle();
                return {
                    live: trades.live(),
                    ledger: await this.injector.get(TradeLedgerService).rows(),
                    peers: this.session.peers().map(p => ({ peerId: p.peerId, name: p.name })),
                    dropping: [...this.tradeDropKinds],
                };
            },
            /**
             * The Trade button on `peerName`'s Play Together row: asks, and
             * opens this side's table on `asked`. Answers the session's
             * outcome, or `absent` / `ambiguous` when the name names no
             * member or more than one.
             */
            tradeAsk: async (peerName: string) => {
                const matches = this.session.peers().filter(p => p.name === peerName);
                if (matches.length !== 1) return matches.length === 0 ? 'absent' : 'ambiguous';
                const outcome = await this.injector.get(TradePromptService).request(matches[0].peerId);
                await this.injector.get(TradeSessionService).idle();
                return outcome;
            },
            /** My whole side of the live trade, `[itemId, qty][]` (clears both Readys). */
            tradeOffer: async (rows: TradeRow[]) => {
                const trades = this.injector.get(TradeSessionService);
                await trades.offer(rows);
                await trades.idle();
                return trades.live();
            },
            /** Press Ready on the live trade's current terms. */
            tradeReady: async () => {
                const trades = this.injector.get(TradeSessionService);
                await trades.ready();
                await trades.idle();
                return trades.live();
            },
            /**
             * Lose every incoming trade message of `kinds` on this page
             * until called again (`[]` lets all through). How the probe
             * holds a hand-over open across a reload: a `take` that never
             * arrives, or a `give` that never did. Answers the kinds now
             * dropped.
             */
            tradeDropIncoming: (kinds: TradeMessageKind[]) => this.dropIncomingTrade(kinds),
            /**
             * Set the bag's count of each listed item to exactly `qty`
             * (0 removes the stack), loose, and leave every other stack as
             * it was. `addToBag` only adds, so a starter kit or an earlier
             * run on the same page would leave the trade probe's totals
             * unknown. Answers the bag.
             */
            seedBag: async (rows: TradeRow[]) => {
                const listed = new Map(rows);
                const kept = (await this.save.getBag()).filter(row => !listed.has(row.itemId));
                await this.save.setBag([...kept, ...rows.map(([itemId, qty]) => ({ itemId, qty }))]);
                return this.save.getBag();
            },

            /**
             * The party room's connectivity as an exported report carries it
             * (#1406, `e2e/probes/party-connectivity.spec.ts`): the join
             * attempts (`MpEventLogService.attemptSnapshots`, the ticket-1
             * observer's enums, counts and timestamps), the log's
             * connectivity line, relay sockets by state, and per CONNECTED
             * peer only its route, candidate types and measured ping. No
             * room id, peer id or relay URL: `connectionDiagnostics` has all
             * three, and they stay behind.
             */
            partyConnectivity: async () => {
                const diagnostics = await this.session.connectionDiagnostics();
                return {
                    joinedBy: diagnostics.joinedBy,
                    firstPeerAfterJoinMs: diagnostics.firstPeerAfterJoinMs,
                    relays: diagnostics.relays.map(relay => relay.state),
                    peers: diagnostics.peers.map(peer => ({
                        route: peer.route,
                        localCandidate: peer.localCandidate,
                        remoteCandidate: peer.remoteCandidate,
                        relayProtocol: peer.relayProtocol,
                        pingRttMs: peer.pingRttMs,
                        connectedAfterJoinMs: peer.connectedAfterJoinMs,
                    })),
                    attempts: diagnostics.attempts ?? [],
                    connectivity: this.mpEventLog.summary().connectivity,
                };
            },

            /**
             * Point this client at a local Zosma relay (doc 50), and ask it
             * for tickets with no account session — the suite's
             * `POST /api/pmd/world/ticket` stub mints them. The two-player
             * spec's seam (`WorldConfigService.useTestRelay`); call it before
             * the Tab menu is opened, and join through the Zosma row.
             *
             *   __pmdTestApi.useWorldRelay('ws://localhost:44647')
             */
            useWorldRelay: (url: string) => this.worldConfig.useTestRelay(url),

            /**
             * Open every party room after this with these ICE servers in
             * place of the public STUN list and the account's TURN
             * credentials (`PartySessionService.useTestIceServers`): the e2e
             * suite's loopback TURN relay, relay-only
             * (`e2e/helpers/turn-relay.ts`), or a network-matrix topology's
             * servers. Refused unless dev or `environment.debugHooks`. Call
             * it before the party is made.
             *
             *   __pmdTestApi.useIceServers({ iceServers: [{ urls: 'turn:127.0.0.1:40123?transport=udp', username, credential }], iceTransportPolicy: 'relay' })
             */
            useIceServers: (config: TestIceServers) => this.session.useTestIceServers(config),

            /**
             * Drop `percent`% of the floor intents THIS page sends, at random,
             * as a lossy upstream hop would (doc 39 §4 step 9,
             * `PartySessionService.useTestIntentLoss`); 0 turns it off. A
             * host applies its own intents without the wire, so only a
             * non-host loses any. Returns `{ percent, sent, dropped }`, which
             * keep counting across rate changes; `intentLoss()` reads them.
             * Refused above 0 unless dev or `environment.debugHooks`;
             * `resetGame` and a reload turn it off.
             *
             *   __pmdTestApi.setIntentLoss(30)   // drop ~30% from now on
             *   __pmdTestApi.intentLoss()        // { percent: 30, sent: 41, dropped: 12 }
             */
            setIntentLoss: (percent: number): TestIntentLoss => this.session.useTestIntentLoss(percent),
            intentLoss: (): TestIntentLoss => this.session.testIntentLossStats(),

            /**
             * Verify the Guild Register's attestations under an ephemeral
             * public key (base64, raw 32 bytes) the two-peer dojo e2e
             * generated at runtime; its `page.route` stub of
             * `POST /api/pmd/registry/attestation` signs with the private
             * half (doc 62 §9 lane 7, `RegistryService.useTestAttestationKey`).
             * Refused unless dev or `environment.debugHooks`. Then asks for
             * the attestation again, as hub entry does, and says whether one
             * verified — so call it once the save holds its leader. One call
             * is the whole answer: it waits for the stored session to be
             * validated and for any load already out, so a caller awaits it
             * rather than polling it under a short bound (a load persists
             * through the save queue, seconds on a busy hub).
             *
             *   __pmdTestApi.useRegistryKey(publicKeyBase64)
             */
            useRegistryKey: async (publicKey: string) => {
                // A load already out (hub entry's) finishes under the old key
                // first, so its refusal cannot land after the handover. Only
                // waited for: a fresh one here would be a round trip and a
                // save write spent on an answer the old key must refuse.
                await this.registry.attestationSettled();
                this.registry.useTestAttestationKey(publicKey);
                // What hub entry does: ask for, and verify, our attestation.
                // A seat already taken re-seals once it lands (the dojo's
                // `attestationPayload` effect). Signed out, it asks nothing.
                await this.registry.refreshAttestation();
                return {
                    published: this.registry.attestationPayload() !== null,
                    rejection: this.registry.attestationRejection(),
                };
            },

            /**
             * "A `PUT /pmd/save` just landed" (`SavePushedEvents`), without
             * syncing anything: the register's signed mirror is behind, so
             * the attestation is asked for again (doc 62 §7). The suite's
             * stub then answers with whatever the server has filed by now.
             */
            savePushLanded: () => this.injector.get(SavePushedEvents).emit(),

            /** One won bout's tickets, under the daily earn cap — what a Spar start spends. */
            earnDojoTickets: async () => (await this.townRecords.recordDojoOutcome('win')).ticketsEarned,

            /**
             * The save leader, the fighter a dojo seat seals (doc 62 §10.1):
             * its identity and the mirror fields `mirrorOf` hashes. The
             * dojo-seal e2e's attestation stub signs its row from this.
             */
            saveLeader: async () => {
                const leader = await this.save.getLeader();
                return leader && {
                    id: leader.id, species: leader.species, dexNo: leader.dexNo, shiny: leader.shiny === true,
                    level: leader.level, xp: leader.xp, moves: [...leader.moves], iq: leader.iq ?? 0,
                    heldItem: leader.heldItem ?? null,
                    ...(leader.statBoosts ? { statBoosts: { ...leader.statBoosts } } : {}),
                };
            },

            /**
             * The spar this client stands in (doc 62 §10.6 lane 6), or null:
             * the seats, each seat's frozen declaration, the level sync cap,
             * and the fighters the arena actually built for the other seats
             * (`DungeonScene.peerMirrors`).
             */
            sparArena: () => {
                const spar = this.run.sparring();
                if (!spar) return null;
                const frozen = this.dojo.frozenFighters(spar.seed) ?? {};
                const scene = this.scenes.getCurrentScene() as unknown as {
                    peerMirrors?: Map<string, RemotePeerEntity>;
                } | null;
                return {
                    seed: spar.seed,
                    seats: [...spar.seats],
                    levelCap: this.run.dojoLevelCap(),
                    declarations: Object.fromEntries(Object.entries(frozen).map(([peerId, decl]) => [peerId, {
                        pokemonId: decl.pokemonId, species: decl.species, level: decl.mirror.level,
                        moves: [...decl.mirror.moves],
                    }])),
                    fighters: [...(scene?.peerMirrors ?? new Map<string, RemotePeerEntity>())].map(([peerId, body]) => ({
                        peerId, species: body.speciesName, level: body.stats.level, moves: [...body.moves],
                    })),
                };
            },

            /**
             * The world side of the session (doc 50 §7.1): where it stands,
             * our world peer id, the roster as the relay last sent it, and
             * our own party tag with the mark a label draws for it.
             */
            worldState: () => {
                const tag = this.session.partyTag();
                return {
                    state: this.session.worldState(),
                    worldId: this.session.worldId(),
                    selfId: this.session.worldSelfId(),
                    roster: this.session.worldRoster(),
                    partyTag: tag,
                    tagMark: partyTagMark(tag ?? undefined),
                };
            },

            /**
             * Ask the relay for a world peer's card token (#4541,
             * `PartySessionService.requestWorldCard`), as clicking their
             * ghost does, without the card. The relay answers every `card`
             * frame it reads (null for a peer in another room), in order on
             * this socket, so `zosma-party.spec.ts` uses the answer as a
             * barrier: whatever the relay did with our earlier frames, and
             * whatever it sent us before it, is done. Null here is also a
             * timeout, so the spec waits for the answer on the wire.
             *
             *   await __pmdTestApi.worldCardToken(peerId)  // string | null
             */
            worldCardToken: (peerId: string) => this.session.requestWorldCard(peerId),

            /** Round-lockstep view (doc 10 §3) — MP turn-order asserts. */
            roundState: () => ({
                round: this.floorSync.round(),
                myTurn: this.floorSync.myTurn(),
                peers: this.floorSync.roundPeers(),
                /** Ordered-stream position — two clients only compare here. */
                seq: this.floorSync.appliedSeq(),
                delivery: this.floorSync.intentDeliveryStats(),
                /** `{ floor, seq, hash, intentSeen }`: equal seqs must hash equal. */
                fingerprint: this.floorSync.stateFingerprint(),
                /** Why this client gave up on the floor stream (null: it has not). */
                desync: this.floorSync.desync(),
                /** The outbox gave up on an intent and is waiting on a snapshot. */
                intentRecovering: this.floorSync.intentRecovering(),
                liveEnemies: this.turnEngine?.debugEnemyStates() ?? [],
                sharedEnemies: this.floorSync.enemyStates(),
                /** An ordered event is still mid-replay in the scene. */
                replaying: this.floorSync.isReplayPending(),
            }),

            /** Visible '…' wait markers ('self' | peerId) — round HUD asserts. */
            waitMarkers: () => {
                // DungeonScene's `partyPresence` (party-presence.ts)
                const presence = (this.scenes.getCurrentScene() as unknown as {
                    partyPresence?: { waitMarkers: Map<string, { visible: boolean }> };
                } | null)?.partyPresence;
                if (!presence) return [];
                return [...presence.waitMarkers.entries()]
                    .filter(([, marker]) => marker.visible)
                    .map(([key]) => key);
            },

            /**
             * Party presence exactly as it arrived from each peer (doc 10
             * §2): the raw owner-authoritative slice, `st`/`stg` included.
             *
             * This is what "is his burn on my wire?" has to be answered with
             * — separate from `peerStatusBadges` below, which answers "is it
             * on my SCREEN?". Two clients disagreeing about a teammate is one
             * of those two, never both, and a probe that cannot tell them
             * apart cannot say which half to fix.
             */
            partyPeers: () =>
                this.session.peers().map(p => ({
                    peerId: p.peerId,
                    name: p.name,
                    species: p.species,
                    location: p.location ?? null,
                    floor: p.floor,
                    hp: p.hp,
                    maxHp: p.maxHp,
                    st: p.st ?? '',
                    stg: p.stg ?? '',
                    // The pose a ghost is drawn from: where, which way, walking.
                    x: p.x,
                    y: p.y,
                    dir: p.dir,
                    hd: p.hd ?? null,
                    mv: p.mv,
                })),

            /**
             * The status badge ROW the dungeon scene is drawing over each
             * teammate's ghost, by peer id — the same `StatusBadgeRig` the
             * leader uses, so this and `sceneSprites('icon')` are two views
             * of one thing. Empty outside a dungeon or with no ghosts.
             */
            peerStatusBadges: () => {
                const presence = (this.scenes.getCurrentScene() as unknown as {
                    partyPresence?: {
                        statusRigs: Map<string, { row: string[]; statStageRow: string[] }>;
                    };
                } | null)?.partyPresence;
                if (!presence) return [];
                return [...presence.statusRigs.entries()].map(([peerId, rig]) => ({
                    peerId,
                    statuses: [...rig.row],
                    statStages: [...rig.statStageRow],
                }));
            },

            /**
             * Force the 'self' round-wait '…' marker on (bypassing MP sync)
             * so its render fidelity can be asserted in a solo probe.
             * Returns false when not in a dungeon.
             */
            forceWaitMarker: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    partyPresence?: {
                        syncWaitMarker(key: string, sprite: unknown, show: boolean): void;
                    };
                    player?: { sprite: unknown };
                } | null;
                if (!scene?.partyPresence || !scene.player) return false;
                scene.partyPresence.syncWaitMarker('self', scene.player.sprite, true);
                return true;
            },

            /**
             * Render signature of every Phaser Text in the current scene —
             * `resolution` (raster density) and `scaleMode` (0=NEAREST,
             * 1=LINEAR). Crisp world labels report resolution≥5 + LINEAR;
             * a blurry raw label reports resolution 1 + NEAREST.
             */
            textRenderStats: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    children?: { list: unknown[] };
                };
                const list = scene?.children?.list ?? [];
                return (list as Record<string, unknown>[])
                    .filter(o => o['type'] === 'Text')
                    .map(o => {
                        const style = o['style'] as { resolution?: number } | undefined;
                        const tex = o['texture'] as
                            | { source?: { scaleMode?: number }[] }
                            | undefined;
                        return {
                            text: String(o['text'] ?? '').slice(0, 8),
                            resolution: style?.resolution ?? 1,
                            scaleMode: tex?.source?.[0]?.scaleMode ?? 0,
                        };
                    });
            },

            /**
             * Use a move through the real menu action path (same
             * DungeonActionService entry the ground menu submits to) —
             * requires the player to be idle at the action prompt.
             */
            useMove: (moveName: string) => {
                this.actionService.submitAction({ type: 'attack', moveName });
            },

            /**
             * Pass the turn through the same action path the ground menu's
             * "Wait" submits.
             *
             * A two-client probe cannot walk without it: round lockstep holds
             * the mover until every engaged peer has acted, and the turn
             * timeout that covers an idle one is 25s a turn
             * (`BALANCE.coopTurnTimeoutMs`). The client that is not walking spends its
             * action here instead, so a probe costs steps rather than
             * minutes — and, unlike sleeping, it never encodes a wall-clock
             * assumption about how fast the other client is.
             */
            waitTurn: () => {
                this.actionService.submitAction({ type: 'wait' });
            },

            /**
             * Throw a bag item in a direction through the real action path
             * (same intent the ground menu's Throw submits) — MP probes use
             * it to land supportive berries on teammates, and the `--combat`
             * scenario to throw at an enemy on a host-combat floor (doc 55
             * ticket 8), where `throwItem` above would skip the turn loop.
             */
            throwAt: (itemKey: string, direction?: string) => {
                this.actionService.submitAction({
                    type: 'throwItem',
                    itemKey,
                    ...(direction ? { direction: direction as EntityAction['direction'] } : {}),
                });
            },

            /** Put an item straight into the RUN inventory (dungeon bag). */
            addToRunInventory: (itemKey: string, count = 1) =>
                this.store.addToInventory(itemKey, count),

            /**
             * Lay an item near the leader, replicating NOTHING — the stand-in
             * for a seeded spawn both clients already agree on. See
             * `TurnEngine.debugPlaceFloorItem`.
             */
            placeFloorItem: (itemKey: string, dx = 0, dy = 0, count = 1) =>
                this.turnEngine?.debugPlaceFloorItem(itemKey, dx, dy, count) ?? null,
            /**
             * Lay an ordinary staircase on a tile beside the leader, on THIS
             * client only (stairs are not shared floor state), so a spec
             * steps onto it for the real stairs prompt. The tile, or null on
             * one the leader cannot step onto. See `TurnEngine.debugPlaceStairs`.
             */
            placeStairs: (dx: number, dy: number) =>
                this.turnEngine?.debugPlaceStairs(dx, dy) ?? null,
            /** Take what is on a tile (leader-relative), through the real
             *  pickup + multiplayer claim. */
            takeFloorItem: (dx = 0, dy = 0) =>
                this.turnEngine?.debugTakeFloorItem(dx, dy) ?? null,
            /** Put a bag item on the floor through the real scatter + drop. */
            dropFloorItem: (itemKey: string) =>
                this.turnEngine?.debugDropFloorItem(itemKey) ?? false,

            /**
             * Rolling log of PLAY_PARTICLE / PLAY_BEAM payloads this client
             * received (tagged `event: 'particle' | 'beam'`) — MP VFX-parity
             * probes assert an OBSERVER really renders a teammate's move
             * effects (not just the attacker's own client).
             */
            particleLog: () => [...this.particleEvents],
            clearParticleLog: () => void (this.particleEvents.length = 0),

            /**
             * A move of `type` whose particle the LIVE manifest does NOT
             * carry — i.e. one that still exercises the type fallback
             * (doc 30 §1.7). `{ move, key, fallbackKey }`, or null once the
             * type has no unauthored move left.
             *
             *   __pmdTestApi.sheetlessMove('Fire')
             *   // { move: 'Fire Lash', key: 'Fire_Lash', fallbackKey: 'Ember.None' }
             *
             * Exists so a probe never carries a COPY of that set: it shrinks
             * every time someone authors a `particleKey` (#221 authored 137
             * at once), and a hard-coded move silently stops testing the
             * fallback the day its sheet lands. Null outside a dungeon.
             */
            sheetlessMove: (type: string) => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    debugSheetlessMove?: (
                        type: string,
                    ) => { move: string; key: string; fallbackKey: string } | null;
                };
                return scene?.debugSheetlessMove?.(type) ?? null;
            },

            /** Rolling log of ENTITY_DAMAGED events — damage-number probes. */
            damageLog: () => [...this.damageEvents],
            /**
             * This floor's fight as THIS screen has it (doc 55 §6.1):
             *
             *  - `labels`: every damage number drawn, `{ entityId, damage,
             *    at }`, `at` being when it appeared (epoch ms);
             *  - `log`: the combat log's lines, translated;
             *  - `enemies`: `{ id, hp, alive }` from the turn engine,
             *    including a body still standing at 0 HP (`alive: false`).
             *
             * Read on both clients of `mp-two-clients.mjs --combat`; two
             * screens that disagree about one hit is what it is for.
             */
            combatTrace: (): CombatTrace => this.combatTrace(),
            clearDamageLog: () => void (this.damageEvents.length = 0),

            /**
             * Sprite files this scene entry asked the CDN for, per species
             * (sprite-load-meter). The harness behind the narrowing numbers,
             * kept so the next person re-measures instead of rebuilding it:
             *
             *   await __pmdTestApi.spriteLoadStats()        // current scene
             *   await __pmdTestApi.spriteLoadStats('all')   // recent entries
             *   await __pmdTestApi.weighSpriteLoad()        // + real bytes
             *
             * The request count is exact and free. Bytes are not: the asset
             * CDN sends no Timing-Allow-Origin, so the browser reports 0 for
             * them and `weighSpriteLoad` has to HEAD each file — which is
             * why it is a separate, explicit call.
             */
            /**
             * The mixer, end to end — read it, or move a slider and read it
             * back (doc 40 §2.1):
             *
             *   __pmdTestApi.audioMix()                 // current levels
             *   __pmdTestApi.audioMix({ music: 0.2 })   // as the dialog does
             *
             * `graph` is the line that says the iOS fix is live: `running`
             * means music levels are written to a GainNode. `suspended`
             * means the page has not been gestured at yet and levels are
             * still on `el.volume` — which iOS ignores, and which is the
             * whole bug. Anything a probe asserts about volume on iOS has
             * to check this first, or it is asserting on a value the
             * platform threw away.
             */
            audioMix: (next?: { master?: number; music?: number; sfx?: number }) => {
                if (next?.master !== undefined) this.audioSettings.setMaster(next.master);
                if (next?.music !== undefined) this.audioSettings.setMusic(next.music);
                if (next?.sfx !== undefined) this.audioSettings.setSfx(next.sfx);
                return {
                    graph: this.audioGraph.state(),
                    master: this.audioSettings.master(),
                    music: this.audioSettings.music(),
                    sfx: this.audioSettings.sfx(),
                    musicGain: this.audioSettings.musicGain(),
                    sfxGain: this.audioSettings.sfxGain(),
                    // The quick mute and background mute: either one silences
                    // both gains above without moving a slider.
                    muted: this.audioSettings.muted(),
                    muteInBackground: this.audioSettings.muteInBackground(),
                    silenced: this.audioSettings.silenced(),
                };
            },

            /**
             * What is sounding, read-only (owner playtest 2026-11-29: the
             * Landing's sea outlived the Landing, and was loud at master
             * 10%):
             *
             *   __pmdTestApi.audioState()
             *
             * `music` is the music element (its track, whether it plays,
             * and its gain as heard: the GainNode's value when `routed`).
             * `ambience` is `AmbienceService.probe()`: the claims, the
             * place's music, the loop that sounds and every loop element
             * with its gain. A loop's gain at rest is `musicBase` × its
             * `level` × master × music (`mix`). `mapMusic` is the track
             * the live district says is its own (null off a district).
             */
            audioState: () => {
                const scene = this.scenes.getCurrentScene() as unknown as { mapMusic?: () => string } | undefined;
                return {
                    mix: {
                        graph: this.audioGraph.state(),
                        master: this.audioSettings.master(),
                        music: this.audioSettings.music(),
                        sfx: this.audioSettings.sfx(),
                    },
                    musicBase: MUSIC_BASE_VOLUME,
                    music: this.musicPlayer.probe(),
                    ambience: this.ambience.probe(),
                    mapMusic: typeof scene?.mapMusic === 'function' ? scene.mapMusic() : null,
                };
            },

            /**
             * The UI-size preference (Settings → Interface), read it or set
             * it the way the slider does:
             *
             *   __pmdTestApi.uiScale()      // the stored preference
             *   __pmdTestApi.uiScale(2)     // live, as the dialog sets it
             *
             * Setting it is LIVE and PERSISTED, exactly like the slider:
             * `--ui-magnification` is republished on the signal, and the
             * value is written to localStorage, which `resetGame` does not
             * clear. A spec that sets it puts the value it read back.
             */
            uiScale: (next?: number) => {
                if (next !== undefined) this.uiSettings.setScale(next);
                return this.uiSettings.scale();
            },
            /** Settings, Chat: `'hide'` takes the chat and the dungeon's log away, `'show'` brings them back. */
            chatUi: (choice: 'show' | 'hide') => this.uiSettings.setChatUi(choice),
            /** Record one dungeon HUD choice, as its setting or fold does (`DungeonHudPrefs`). */
            setDungeonHud: (...choice: Parameters<UiSettingsService['setDungeonHud']>) => this.uiSettings.setDungeonHud(...choice),

            spriteLoadStats: (scope?: string) =>
                scope === 'all' ? spriteLoadMeter.reports() : spriteLoadMeter.report(scope),
            weighSpriteLoad: (scope?: string) => spriteLoadMeter.weigh(scope),

            /**
             * Resident texture memory and the town-art budget (#3298,
             * `district-texture-budget.ts`): every texture's RGBA estimate,
             * the budget, the town art left after the last sweep, and the
             * recent evictions (the front door's release among them), and
             * `frontDoorMb`, the boot and title art still resident, and
             * `pokemon`, the species whose sheets are held and their size.
             *
             *   __pmdTestApi.textureBudget()
             *   __pmdTestApi.textureBudget({ mb: 16 })    // probe a phone's budget; { mb: null } for the device's
             */
            textureBudget: (opts?: { mb?: number | null }) => {
                const scene = this.scenes.getCurrentScene();
                if (!scene) return null;
                if (opts && 'mb' in opts) {
                    districtTextureLedger(scene.textures).budgetOverrideBytes =
                        typeof opts.mb === 'number' && opts.mb >= 0 ? opts.mb * 1024 * 1024 : null;
                }
                // `frontDoorMb`: boot and title art still resident (front-door-textures.ts), 0 once released.
                const frontDoorMb = Math.round((frontDoorResidentBytes(scene.textures) / (1024 * 1024)) * 100) / 100;
                return { ...textureBudgetReport(scene.textures), frontDoorMb, pokemon: pokemonSheetsHeld(scene.textures) };
            },

            /** Every texture the game holds, by key and RGBA bytes: what a memory probe diffs between two visits (`e2e/perf/town-home-memory.spec.ts`). */
            textureList: () => {
                const scene = this.scenes.getCurrentScene();
                return scene ? textureRows(scene.textures) : [];
            },
            /** Back to the square from a district, a zone or a room, as a reset goes (`BaseScene.returnToDebugHub`). */
            returnToSquare: (): boolean =>
                (this.scenes.getCurrentScene() as unknown as { returnToDebugHub?: () => boolean } | undefined)?.returnToDebugHub?.() ?? false,

            /**
             * Display-list census of the active scene: texture keys of all
             * live sprites/images matching `substr` — VFX probes assert a
             * particle actually SPAWNED, not just that its event fired.
             */
            sceneTextures: (substr: string) => {
                const scene = this.scenes.getCurrentScene();
                if (!scene) return [];
                return scene.children.list
                    .map(o => sceneObjectKeys(o).find(k => k.includes(substr)) ?? '')
                    .filter(k => k.includes(substr));
            },

            /**
             * Watch the CURRENT scene, every `postupdate` until it shuts
             * down, for a live sprite drawn on a freed sheet: no texture, or
             * a frame whose texture was destroyed. That is the state a sweep
             * leaves behind when it frees a sheet under a body its scene
             * still steps (PMD-ONLINE-J: a teammate's dressed ghost in the
             * dungeon being left, whose accessory rig then threw every
             * frame). It catches the state whether or not anything happened
             * to read it that frame. `liveBodySheetReport()` reads what it
             * saw, after the scene is gone too.
             */
            watchLiveBodySheets: () => {
                const scene = this.scenes.getCurrentScene();
                if (!scene) return false;
                const report = { scene: scene.scene.key, frames: 0, dead: [] as string[], shutdown: false };
                this.liveBodySheets = report;
                const check = () => {
                    report.frames++;
                    for (const child of scene.children.list) {
                        // A sprite: what plays an animation off a sheet.
                        const object = child as unknown as {
                            scene?: unknown; active?: boolean; anims?: { currentAnim?: { key: string } | null };
                            texture?: unknown; frame?: { name?: string; texture?: unknown } | null;
                        };
                        if (!object.anims || !object.scene || !object.active) continue;
                        const frame = object.frame;
                        if (object.texture && frame?.texture) continue;
                        const name = `${object.anims.currentAnim?.key ?? 'no anim'} (frame ${frame?.name ?? 'none'})`;
                        if (!report.dead.includes(name)) report.dead.push(name);
                    }
                };
                scene.events.on('postupdate', check);
                scene.events.once('shutdown', () => {
                    report.shutdown = true;
                    scene.events.off('postupdate', check);
                });
                return true;
            },
            liveBodySheetReport: () => (this.liveBodySheets ? { ...this.liveBodySheets, dead: [...this.liveBodySheets.dead] } : null),

            /**
             * The F3 asset gallery (doc 30 §4, ticket A4). `list(kind)` is
             * the tab's rows built from the live manifests; `play(kind, key)`
             * drives the hub's preview stage and resolves false when the key
             * is unknown, its files 404, or no scene has registered a stage.
             * `open`/`close` drive the panel itself so a probe can assert the
             * DOM as well as the canvas.
             *
             *   await __pmdTestApi.gallery.open('beams')
             *   await __pmdTestApi.gallery.play('beams', 'Lightning')
             *   __pmdTestApi.sceneSprites('sheet:beam:')  // frames advancing
             */
            gallery: {
                list: (kind: string) =>
                    this.gallery.rows(kind as GalleryKind).map(row => ({ ...row })),
                play: (kind: string, key: string) => this.gallery.play(kind as GalleryKind, key),
                open: (kind?: string) => {
                    if (kind) this.gallery.kind.set(kind as GalleryKind);
                    this.gallery.setOpen(true);
                },
                close: () => this.gallery.setOpen(false),
                state: () => ({
                    open: this.gallery.open(),
                    kind: this.gallery.kind(),
                    selectedKey: this.gallery.selectedKey(),
                    fps: this.gallery.fps(),
                    loop: this.gallery.loop(),
                    hasStage: this.gallery.hasStage(),
                }),
                verdicts: () => ({ ...this.gallery.allVerdicts() }),
                setVerdict: (kind: string, key: string, verdict: string | null) =>
                    this.gallery.setVerdict(
                        kind as GalleryKind,
                        key,
                        verdict as GalleryVerdict | null,
                    ),
            },

            /**
             * Full render state of live display objects whose texture key
             * (or `displayTexture`, or `name`) matches `substr` — "the event
             * fired and a sprite exists" is not the same as "the player saw
             * it": this exposes the properties that make a particle
             * invisible (alpha/visible/scale/depth, off-camera position, an
             * animation with no frames playing).
             */
            sceneSprites: (substr: string) => {
                const scene = this.scenes.getCurrentScene();
                if (!scene) return [];
                const cam = scene.cameras?.main;
                return scene.children.list
                    .filter(o => sceneObjectKeys(o).some(k => k.includes(substr)))
                    .map(o => {
                        const s = o as unknown as {
                            texture?: { key?: string };
                            frame?: { name?: string };
                            /** TileSprite: the SOURCE art (see sceneObjectKeys). */
                            displayTexture?: { key?: string };
                            displayFrame?: { name?: string };
                            name?: string;
                            x: number;
                            y: number;
                            /**
                             * Feet-anchored art reports (0.5, 1) — the one
                             * number that says a prop is standing on its
                             * cell rather than centred in it (doc 31 §2.3).
                             */
                            originX?: number;
                            originY?: number;
                            alpha?: number;
                            visible?: boolean;
                            depth?: number;
                            scaleX?: number;
                            scaleY?: number;
                            displayWidth?: number;
                            displayHeight?: number;
                            anims?: {
                                isPlaying?: boolean;
                                currentAnim?: { key?: string; frames?: unknown[] };
                            };
                            /**
                             * TileSprite: how far its fill has scrolled. A
                             * scrolling fill is an animation with no frames
                             * in it — the square's river (W6) moves by this
                             * and nothing else on this record changes — so
                             * without it "the water is running" is not a
                             * question the census can answer.
                             */
                            tilePositionX?: number;
                            tilePositionY?: number;
                        };
                        return {
                            // A TileSprite renders through its own canvas
                            // texture, so `texture` there is a UUID and
                            // `displayTexture` is the art — report both, and
                            // let the caller match on whichever it meant.
                            texture: s.displayTexture?.key ?? s.texture?.key,
                            frame: s.displayFrame?.name ?? s.frame?.name,
                            name: s.name || undefined,
                            x: Math.round(s.x),
                            y: Math.round(s.y),
                            originX: s.originX,
                            originY: s.originY,
                            alpha: s.alpha,
                            visible: s.visible,
                            depth: s.depth,
                            scaleX: s.scaleX,
                            scaleY: s.scaleY,
                            w: s.displayWidth,
                            h: s.displayHeight,
                            animPlaying: s.anims?.isPlaying,
                            animKey: s.anims?.currentAnim?.key,
                            animFrames: s.anims?.currentAnim?.frames?.length,
                            tilePositionX: s.tilePositionX,
                            tilePositionY: s.tilePositionY,
                            camScroll: cam ? { x: Math.round(cam.scrollX), y: Math.round(cam.scrollY), zoom: cam.zoom } : null,
                        };
                    });
            },

            throwItem: (itemKey: string, direction?: string) =>
                this.turnEngine?.debugThrowItem(itemKey, direction as never) ?? false,

            /**
             * Co-op revive probes (doc 10 §5), the two halves of it:
             *
             *  - `downSelf` puts THIS client on the floor through the real
             *    faint path, so the party gets the host-ordered `peerFainted`
             *    a real KO would produce.
             *  - `downedTeammates` is what the teammate can then see — the
             *    same list the minimap marks and the bag's revive picker
             *    offers, so a probe asserts the NOTICE rather than guessing
             *    from a ghost's alpha.
             *  - `reviveTeammate` spends a bag seed on one of them through
             *    the real action path (the picker's own intent).
             */
            downSelf: async () => (await this.turnEngine?.debugDownSelf()) ?? false,
            downedTeammates: () => this.store.downedTeammates(),
            reviveTeammate: (peerId: string, itemKey = 'reviver_seed') => {
                this.actionService.submitAction({ type: 'useItem', itemKey, targetPeerId: peerId });
            },

            /**
             * Trigger the in-battle mega evolution through the real action
             * path (same intent the ground menu's "Mega Evolve" submits) —
             * requires the player idle at the action prompt and eligible.
             */
            megaEvolve: () => {
                this.actionService.submitAction({ type: 'megaEvolve' });
            },

            /** Remote dungeon ghosts (facing/anim/motion) — MP replay asserts. */
            dungeonGhosts: () => {
                const presence = (this.scenes.getCurrentScene() as unknown as {
                    partyPresence?: { ghosts: Map<
                        string,
                        {
                            sprite: {
                                x: number;
                                y: number;
                                anims?: { currentAnim?: { key: string } | null };
                            };
                            direction: string;
                            walking: boolean;
                            steps: {
                                pose(): { x: number; y: number };
                                tail: { x: number; y: number };
                                behind: number;
                            };
                        }
                    > };
                } | null)?.partyPresence;
                if (!presence) return [];
                return [...presence.ghosts.entries()].map(([peerId, g]) => {
                    const pose = g.steps.pose();
                    return {
                        peerId,
                        x: g.sprite.x,
                        y: g.sprite.y,
                        direction: g.direction,
                        walking: g.walking,
                        anim: g.sprite.anims?.currentAnim?.key ?? null,
                        // Doc 55 §4.9: the TILE the step queue draws it on
                        // (fractional mid-step), the tile it heads for, and
                        // how many steps it is behind
                        tileX: pose.x,
                        tileY: pose.y,
                        tail: g.steps.tail,
                        behind: g.steps.behind,
                    };
                });
            },

            /** Live enemy roster (id/pos/facing/hp) — MP replication asserts. */
            dungeonEnemies: () =>
                (this.turnEngine?.getAllEnemies() ?? []).map(e => ({
                    id: e.id,
                    x: e.position.x,
                    y: e.position.y,
                    dir: e.direction,
                    hp: e.stats.hp,
                    species: e.speciesName,
                })),
            /** Ally entity ids in the HUD snapshot — leader-only MP asserts. */
            dungeonAllies: () => this.store.allyEntities().map(a => a.id),

            /**
             * Every ally on the live entity grid with its sprite as drawn:
             * whether it is shown (`visible`, `alpha`) and inside the camera's
             * view. The HUD snapshot (`dungeonState().allies`) is synced at turn
             * boundaries, so through a boss floor's intro it still lists the
             * floor before; this reads the grid. A Keeper scene's story guest
             * (Chime at Latios and Rayquaza) is asserted here.
             */
            floorAllies: () => {
                const cam = this.scenes.getCurrentScene()?.cameras?.main;
                return (this.turnEngine?.getAllAllies() ?? []).map(ally => {
                    const s = (ally as unknown as { sprite?: { x: number; y: number; visible: boolean; alpha: number; active: boolean } }).sprite;
                    return {
                        id: ally.id,
                        species: ally.speciesName,
                        x: ally.position.x,
                        y: ally.position.y,
                        hp: ally.stats.hp,
                        shown: !!s && s.active && s.visible && s.alpha > 0,
                        onCamera: !!s && !!cam && cam.worldView.contains(s.x, s.y),
                    };
                });
            },

            /** Peer-mirror peerIds currently ON the local entity grid (MP:
             *  a downed / stairs-waiting teammate drops off, so this shrinks). */
            dungeonPeerMirrors: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    peerMirrors?: Map<string, unknown>;
                };
                return scene?.peerMirrors ? [...scene.peerMirrors.keys()] : [];
            },

            /** Warp-flight internals — is the sprite tween alive and moving? */
            warpDebug: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: { sprite?: { x: number; y: number } };
                    tweens?: {
                        getTweensOf(t: unknown): { progress: number; isPlaying(): boolean }[];
                    };
                };
                const sprite = scene?.player?.sprite;
                if (!sprite || !scene?.tweens) return null;
                const sys = (scene as unknown as { sys?: { isActive(): boolean; isPaused(): boolean } }).sys;
                const game = (scene as unknown as { game?: { loop?: { actualFps: number } } }).game;
                return {
                    spriteY: sprite.y,
                    sceneActive: sys?.isActive() ?? null,
                    scenePaused: sys?.isPaused() ?? null,
                    fps: Math.round(game?.loop?.actualFps ?? -1),
                    tweens: scene.tweens
                        .getTweensOf(sprite)
                        .map(t => {
                            const raw = t as unknown as {
                                state: unknown;
                                paused: boolean;
                                totalElapsed: number;
                                countdown?: number;
                            };
                            return {
                                progress: t.progress,
                                playing: t.isPlaying(),
                                state: String(raw.state),
                                paused: raw.paused,
                                totalElapsed: Math.round(raw.totalElapsed),
                            };
                        }),
                };
            },

            /** Turn/input gate internals — deadlock diagnostics. */
            playerDebugFlags: () => {
                const scene = this.scenes.getCurrentScene() as unknown as {
                    player?: {
                        turnLocked?: boolean;
                        isMoving?: boolean;
                        isWarping?: boolean;
                        isAttacking?: boolean;
                    };
                };
                return {
                    phase: this.store.phase(),
                    turnLocked: scene?.player?.turnLocked ?? null,
                    isMoving: scene?.player?.isMoving ?? null,
                    isWarping: scene?.player?.isWarping ?? null,
                    isAttacking: scene?.player?.isAttacking ?? null,
                };
            },

            /** Dialog-layer input gate state — e2e asserts Phaser suppression. */
            hasOpenDialogs: () => this.dialogs.hasOpenDialogs(),

            /**
             * Warp the live player through the real engine path (same code
             * the warp trap / warp seed uses) — e2e asserts grid+sprite sync.
             */
            warpPlayer: () => {
                const engine = this.turnEngine;
                const playerId = this.store.playerEntity()?.id;
                if (!engine || !playerId) return false;
                const player = engine.getEntitiesById(playerId);
                return player ? engine.warpEntity(player) : false;
            },

            /** Asset reachability probe — canvas e2e skips when the CDN is down. */
            assetUrl: (path: string) => this.assets.getAssetUrl(path),

            // ─── bag stacking + sticky items (doc 30 §1.4) ───
            /**
             * Put items straight into the RUN bag, through the real pickup
             * path — so 120 Oran Berries land as 99 + 21 across two slots,
             * exactly as walking over them would. Returns what fit.
             */
            grantRunItems: (itemKey: string, qty = 1) =>
                this.store.addToInventory(itemKey, qty),
            /** Put an item in quick slot `slot` (0-based), as the bag's own "Quick slot" does. */
            assignQuickSlot: (slot: number, itemKey: string) => this.quickSlots.assign(slot, itemKey),
            /** The run bag as SLOTS: `[{itemKey, count, sticky?}, …]`. */
            runBagStacks: () =>
                this.store.inventory().map(i => ({
                    itemKey: i.itemKey,
                    count: i.count,
                    sticky: i.sticky === true,
                })),
            /** Slots in use vs. the rank's slot cap. */
            runBagSlots: () => ({ used: this.store.inventorySlots(), cap: this.store.bagCap() }),
            /** Spring a Sticky Trap by hand, bag side (G1 wires the real trap). */
            stickRandomItem: () => this.store.makeRandomItemSticky(),
            /**
             * The party's held items and whether each is stuck (doc 30 §1.4) —
             * the held half of `runBagStacks`, so a probe can watch a Sticky
             * Trap glue a scarf on and a Cleanse Orb take it off again.
             */
            heldItems: () =>
                [this.store.playerEntity(), ...this.store.allyEntities()]
                    .filter((e): e is NonNullable<typeof e> => !!e)
                    .map(e => ({
                        id: e.id,
                        speciesName: e.speciesName,
                        heldItem: e.heldItem ?? null,
                        sticky: e.heldItemSticky === true,
                    })),

            // ─── run-state quicksave (doc 05 §4) ───
            getRunState: (dungeonId?: string) => this.db.getRunState(dungeonId),
            listRunStates: () => this.db.listRunStates(),
            saveRunState: (state: Omit<PmdRunState, 'id' | 'updatedAt'>) =>
                this.db.saveRunState(state),
            clearRunState: () => this.db.clearRunState(),
        };
    }

    /**
     * An outdoor scene's LIVE station points — the map's own anchors, not the
     * table's fallbacks — and the key its walk-up prompt resolved this frame.
     * Null for a scene that has none (a dungeon, the main menu, or a district
     * one frame before `create()` has read its map).
     */
    private districtStationsOf(scene: Scene | undefined): {
        stations: { key: string; x: number; y: number }[];
        prompt: string | null;
        /** The [E] text object exists — the gate a walk-up probe waits on (#102). */
        promptReady: boolean;
    } | null {
        const district = scene as unknown as
            | {
                  stationPoints?: Map<string, { x: number; y: number }>;
                  nearestTarget?: string | null;
                  interactPrompt?: unknown;
              }
            | undefined;
        if (!district?.stationPoints) return null;
        return {
            stations: [...district.stationPoints].map(([key, point]) => ({
                key,
                x: point.x,
                y: point.y,
            })),
            prompt: district.nearestTarget ?? null,
            promptReady: !!district.interactPrompt,
        };
    }
}
