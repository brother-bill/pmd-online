import Phaser from 'phaser';
import type { PostCredit, UnlockRunRef } from '@singularity/pmd-contracts';
import type { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { BALANCE, getEnemyBpCap } from '../../../shared/config/balance.config';
import { capQueuedFileTimeouts } from '../../../core/boot/boot-file-retry';
import { bossEncounterScript, bossFirstMetFlag, bossFormeChange, bossHidingPeeks, bossStoryAlsoPlays, bossWaveBreak, bossStoryBeatOf, bossStoryPartyNeed, bossVisitFor, GUARDIAN_TEMPLATE_SHORT, isGuardianTemplate, storyChoiceHpScale } from '../config/boss-encounters.config';
import { BOSS_FORME_TINTS, bossFloorPhases, bossFormeForm, bossFormeId, bossFormeOf, drawsForme } from '../lib/boss/boss-phases';
import { floorEncounterBeats } from './floor-encounter';
import { endStaging, floorStagingHost, layFloorProp, liveEntityBody, newStagingState, playStagingDirection, returnFromStaging } from './floor-staging';
import type { FloorProp, FloorStage } from './floor-staging';
import { hidingFloorFor, type HidingFloorRow } from '../config/hiding-floor.config';
import { clampHidingStep, hidingFloorOver, hidingFloorPlays, hidingStepAfter } from '../lib/boss/hiding-floor';
import { isStoryGuestId, storyGuestOnFloor } from './story-guests';
import { isKeeperDirection, keeperVowWatcher } from './keeper-scene';
import type { KeeperBlock, KeeperLine } from './keeper-scene';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { crewHpScales, descentCrewOpening, type DescentCrewMember } from '../../story/config/story-descents.config';
import { bossWaveId, bossWaveOf, bossWavePlan, waveFall, type BossWavePlan } from '../lib/boss/boss-waves';
import type { BossEncounterScript, BossVisit, EncounterMemory } from '../config/boss-encounters.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { bossAttackKit, bossAttackKitDamageScale, bossFixedKit, bossHearsPerishSong, bossUsesLevelKit, dungeonName, type BossScript, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { heldBonuses } from '../lib/turn-system/held-item-gate';
import { BOSS_BATTLE_BGM, BOSS_CUTSCENE_BGM, bossFightTrack, bossIntroRow, bossIntroTrack, bossOutroTrack } from '../../../shared/config/music-registry';
import { PIT_BOSS_INTERVAL, PIT_ID } from '../../../shared/config/pit-config';
import type { PokemonConfig } from '../../../shared/config/pokemon.config';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import { HAZE_MOVE } from '../lib/turn-system/move-support';
import { computeUiScaleVars } from '../../../shared/config/ui-scale.config';
import { StoryTextDialogComponent } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { BossArenaBackdrop } from '../lib/boss/boss-arena-backdrop';
import type { BossArenaBackdropObservation } from '../lib/boss/boss-arena-backdrop';
import { arenaFloorRect, arenaSlotsAround, buildBossArena } from '../lib/boss/boss-arena-builder';
import type { BossArena } from '../lib/boss/boss-arena-builder';
import { bossAlwaysShiny, storyBossShiny, storyBossShinyChance } from '../lib/boss/boss-variant';
import { SHINY_SIGHTING_SFX } from '../config/shiny-sighting-sfx.config';
import { CrewTells, crewSpares } from '../lib/boss/crew-tells';
import type { CrewTell } from '../../story/config/story-runs.config';
import { isEnemy } from '../lib/turn-system/entity-queries';
import {
    bossCutsceneCenter,
    bossCutsceneFlanks,
    bossCutsceneTile,
} from '../lib/boss/boss-cutscene-staging';
import { BossSceneCamera } from '../lib/cutscene/boss-scene-camera';
import { InvertedArena, type InvertedArenaSnapshot } from '../lib/boss/inverted-arena';
import { BossFightChain, crewFightChains, type BossFightChainSnapshot } from './boss-fight-chain';
import { invertedArenaFor } from '../config/inverted-arena.config';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneAnimationDecl, CutsceneStage } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { stageDirection } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { TalkStaging, spriteTalkBody } from '../../../shared/lib/cutscene-stage/talk-staging';
import type { TalkBody } from '../../../shared/lib/cutscene-stage/talk-staging';
import type { CanvasBox, Cover, Rect } from '../lib/cutscene/cutscene-framing';
import { cssToViewRect, rectAround, spriteBounds, standsInWorld } from '../lib/cutscene/cutscene-framing';
import type { CssRect } from '../lib/cutscene/scene-covers';
import {
    estimateStoryBoxCovers,
    liveUiMagnification,
    measureHudCovers,
    measureHudTopBand,
    measureStoryBoxCovers,
    storyBoxAtRest,
    storyBoxSettling,
    topmost,
} from '../lib/cutscene/scene-covers';
import { readStoryInsets } from '../ui/touch-controls/touch-deck-band';
import { dungeonPropDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import type { DungeonPlayer } from '../lib/dungeon-player/dungeon-player';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { peerSpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { DungeonItemManager } from '../lib/dungeon-item-manager/dungeon-item-manager';
import type { DungeonObjectManager } from '../lib/dungeon-object-manager/dungeon-object-manager';
import type { DungeonLoaderService } from '../lib/dungeon-renderer/dungeon-loader.service';
import { SimpleDungeonRenderer } from '../lib/dungeon-renderer/simple-dungeon-renderer';
import type { DungeonStateManager } from '../lib/dungeon-state';
import { runFloorLootKey } from '../lib/run-loot-key';
import { bossOfferOpen, bossRecruitChance, bossRecruitRoll, rankForRp } from '../lib/progression';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import type { CutsceneLoadingCueService } from '../../../core/services/scene/cutscene-loading-cue.service';
import { keeperCastOf, keeperSceneAnimations, keeperShapeAnimations, keeperStageAnimationsOf } from './cutscene-assets';
import { bounded } from '../../../core/scenes/base/camera-fade';
import type { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import {
    EnemyEntity,
    EnemySpawner,
    spawnArtDeadline,
    createFoeStats,
    getBossMoveset,
    getDefaultMoveset,
} from '../lib/turn-system';
import type {
    DungeonTurnStore,
    EntityGrid,
    GridPosition,
    PlayerEntityAdapter,
    SpawnOptions,
    TurnEngine,
} from '../lib/turn-system';
import { iqMoneyMultiplier } from '../lib/turn-system/iq-skills';
import { bossStoryRewardOwed } from '../lib/boss-story-reward';
import type { SecretRoom } from '../lib/secret-room/secret-room-builder';
import { assignArenaSlots } from '../../multiplayer/lib/mp-spawn';
import { bossCrowd, bossHpMultiplier, entrantPeers, runEntrants, scaledBossMaxHp } from '../../multiplayer/lib/run-entrants';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import type { StoryMomentKind } from '../../story/lib/campaign';
import type { DueStoryBeat } from '../../story/lib/story-director';
import { guestStoryOutcome, guestStoryWrite, partySceneBeat, type GuestStoryOutcome, type PartySceneNeed } from '../../story/lib/party-story';
import type { StoryScript } from '../../story/lib/story-script';
import type { EnemyCarry } from '../lib/turn-system';
import type { AssetService } from '../../../core/services/asset.service';
import type { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import type { AmbienceService } from '../../../core/services/ambience/ambience.service';
import type { PopulationService } from '../../multiplayer/services/population.service';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import { CREDITS_ROLL_DIALOG } from '../../../core/dialogs/credits-roll.dialog';
import { creditsRollData } from './keeper-credits';
import type { StorySayService } from '../../story/services/story-say.service';
import type { DungeonRunService } from '../services/dungeon-run.service';
import type { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { LoggerService } from '../../../core/services/logger/logger.service';
import type { MusicService } from '../../../core/services/music/music.service';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import type { PartySceneWaitService } from '../../multiplayer/services/party-scene-wait.service';
import {
    bossSceneId,
    scenePhaseCheck,
    scenePhaseRank,
    sceneVerdict,
    sceneWaitNotice,
    type FloorSceneState,
    type ScenePhase,
    type SceneWaitKind,
} from '../../multiplayer/lib/scene-sync';
import { mplog } from '../../multiplayer/lib/mp-debug';
import type { PartySessionService } from '../../multiplayer/services/party-session.service';
import { PartyVoteCancelledError, PartyVoteUnsupportedError } from '../../multiplayer/services/party-vote.service';
import { CutsceneCancelledError, cutsceneRunFor, isCutsceneCancelled } from '../../../shared/lib/cutscene-stage/cutscene-run';
import type { PartyVoteService } from '../../multiplayer/services/party-vote.service';
import type { PhoneLayoutService } from '../services/phone-layout/phone-layout.service';
import type { ProgressService } from '../../../core/services/progress/progress.service';
import type { RegistryService } from '../../../core/services/registry/registry.service';
import type { RegisterListService } from '../services/register-list/register-list.service';
import { newRecruitId, type ReceiptAsk, type RecruitJoin } from '../../../shared/lib/registry/waiting-receipts';
import type { SaveService } from '../../../core/services/save/save.service';
import type { StoryDirectorService } from '../../story/services/story-director.service';
import type { StoryStateService } from '../../story/services/story-state.service';
import type { TestApiHooks } from '../../dev-tools/services/test-api-hooks.service';
import type { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import type {
    BossCutsceneContext,
    BossEncounterContext,
    BossEncounterState,
    BossPartyChoice,
    BossPassOptions,
    CutsceneActor,
    CutsceneBody,
    ResultsHeading,
    WitnessedSceneSkip,
} from './boss-cutscene';
import { offerBossRecruit, type BossAnswer } from './boss-recruit-offer';
import { askRecruitNickname } from './recruit-nickname-ask';
import { STORY_DIALOG_BACKDROP } from './story-dialog-backdrop';
import { loadStoryProp, storyPropTextureKey } from '../../story/scenes/story-backdrops';

/** Why a raid claim paid no Post credit, for the reasons a raid can have; any other reads "other". */
const RAID_NO_CREDIT_KEYS: Readonly<Partial<Record<string, string>>> = {
    'no-run': 'story.register.prize.no-credit.no-run',
    'daily-cap': 'story.register.prize.no-credit.daily-cap',
};

/** One shiny of a boss that fights as a group, as it joins. */
export interface BossGroupMember {
    /** Its spawn slot. */
    readonly slot: number;
    /** Every other shiny of its group has already joined on this run. */
    readonly last: boolean;
}

/**
 * What the boss floor borrows from `DungeonScene` (doc 03 §1). The scene
 * builds it as live getters over its own fields (`DungeonScene.bossFloorHost`),
 * so every read here is the scene's value NOW — an engine, grid or player
 * swapped by a rebuild is the one the visit guards compare against.
 *
 * Everything that belongs to the boss floor alone lives on `BossFloor`
 * instead: the cutscene's camera hold, its stand-ins, the party vote, the
 * visit and the story beat. What stays here is shared with the rest of the
 * floor — the arena the whole scene builds on, the turn system, the
 * cutscene flags the round auto-pass and the ghosts read.
 */
export interface BossFloorHost {
    /** The Phaser scene itself: what a renderer, sprite or director is built on. */
    readonly stage: Phaser.Scene;

    // ─── Services ───
    readonly run: DungeonRunService;
    readonly session: PartySessionService;
    readonly floorSync: FloorSyncService;
    readonly partyVote: PartyVoteService;
    readonly saveService: SaveService;
    readonly progress: ProgressService;
    readonly grants: ItemGrantService;
    readonly guildRegistry: RegistryService;
    readonly registerList: Pick<RegisterListService, 'askLine' | 'shinyLine'>;
    readonly dialogService: DialogService;
    readonly storySay: StorySayService;
    readonly storyState: StoryStateService;
    readonly storyDirector: StoryDirectorService;
    readonly trans: TranslationService;
    readonly dungeonTurnStore: DungeonTurnStore;
    readonly musicService: MusicService;
    readonly battleSfx: BattleSfxService;
    /** The place's ambient bed, for a Keeper scene's `ambience` (absent in a stand-in host: no bed). */
    readonly placeSound?: AmbienceService;
    /**
     * The population counts (`PopulationService`), for the sky of wells'
     * online pulses (`BossEncounterContext.skyPulses`). Absent in a stand-in
     * host: the authored sky.
     */
    readonly population?: Pick<PopulationService, 'watch' | 'population'>;
    readonly uiSettings: UiSettingsService;
    readonly phoneLayout: PhoneLayoutService;
    readonly assetService: AssetService;
    readonly pokemonLoader: PokemonLoaderService;
    readonly dungeonLoader: DungeonLoaderService;
    readonly sheetLoader: SheetLoaderService;
    readonly testApi: TestApiHooks;
    readonly crashReports: CrashReportService;
    readonly logger: LoggerService;
    /** "Waiting for <name> to finish the scene" (`scene-sync.ts`); absent on a stand-in host. */
    readonly sceneWait?: PartySceneWaitService;

    // ─── The floor, as the scene holds it now ───
    readonly turnEngine: TurnEngine | undefined;
    readonly entityGrid: EntityGrid | undefined;
    readonly player: DungeonPlayer | undefined;
    readonly playerAdapter: PlayerEntityAdapter | undefined;
    readonly leaderEntry: PmdRosterEntry | undefined;
    readonly currentPokemonId: string;
    readonly currentMapName: string;
    readonly dungeonState: DungeonStateManager;
    readonly itemManager: DungeonItemManager | undefined;
    readonly objectManager: DungeonObjectManager | undefined;
    /** Same-floor party ghosts; the boss scene frames the visible ones. */
    readonly ghostSprites: ReadonlyMap<string, { sprite: Phaser.GameObjects.Sprite }>;
    /** The scene's one shared cutscene stage (the tutorial uses it too). */
    readonly cutsceneStage: CutsceneStage | undefined;
    enemies: EnemyEntity[];
    dungeonRenderer: SimpleDungeonRenderer;
    bossArena: BossArena | undefined;
    bossBackdrop: BossArenaBackdrop | undefined;
    /** Intro already shown this boss-floor visit (`DungeonScene.bossIntroDone`). */
    bossIntroDone: boolean;
    /** Live boss HP/positions carried across a mid-fight rebuild. */
    bossCarry: { id: string; position: GridPosition; hp: number }[] | null;
    enemyCarry: EnemyCarry[] | null;
    /** OUR boss intro is playing — live ghosts hide behind stand-ins. */
    bossIntroActive: boolean;
    /** Any scripted cutscene owns our input (mirrored into the store). */
    cutsceneActive: boolean;
    builtFloorNumber: number;
    openingFloor: boolean;
    secretRoom: SecretRoom | undefined;
    mpSeededSpawn: { x: number; y: number } | null;
    lastReportedPos: { x: number; y: number };

    // ─── The scene's own machinery ───
    fadeToBlack(ms: number): Promise<void>;
    beginFloorEntry(floor: number): void;
    captureCarryOver(): void;
    cleanupTurnSystem(preserveMissionItemClaims?: boolean, preserveBossBackdrop?: boolean): void;
    /** The floor is left: a client's box in the bag is carried out (#7152). */
    carryTreasuresOut(): void;
    clearBazaarStalls(): void;
    bossArenaAmbienceObservation(): BossArenaBackdropObservation | null;
    resolveMpSpawn(x: number, y: number): { x: number; y: number };
    mpSpawnAssignments(x: number, y: number): Map<string, { x: number; y: number }>;
    spawnLeader(x: number, y: number): DungeonPlayer;
    followLeader(): void;
    /**
     * Where the follow holds the view's center on the leader at `zoom`
     * (the HUD bar's offset included), clamped to the floor's bounds unless
     * `bounds` is false; null without a leader. What a return to the
     * follow lands on, so the re-armed follow does not jump.
     */
    leaderFollowCenter(zoom?: number, bounds?: boolean): { x: number; y: number } | null;
    /** The Pit bosses' line, over `body` and in the log (`pit-boss-shout.ts`). */
    shoutPitBoss(species: string, body: CutsceneActor | null): void;
    initTurnSystem(playerSpawnX: number, playerSpawnY: number, freshEntry?: boolean): Promise<void>;
    advanceFloor(): Promise<void>;
    seedFloorSyncEnemies(): void;
    /** This floor's boss is joining, or its Pit trial paying: on the run and, durably, its parked row and the save; false takes it back. `member`: one shiny of a group boss. */
    noteBossTaken(taken: boolean, member?: BossGroupMember): Promise<void>;
    /**
     * With receipts on (doc 28 §3.1.16), this floor's boss or trial prize
     * joins through the kept yes, its mark in the same write, and this
     * answers true. False, having done nothing, everywhere else. `id` is the
     * roster id it joins under, made up when absent.
     */
    joinBossOnce(recruit: RecruitJoin, member?: BossGroupMember, id?: string): Promise<boolean>;
    /** The receipt this floor's boss gets if it joins, or undefined where the Guild Register files none. */
    bossReceipt(boss: Pick<RecruitJoin, 'species' | 'shiny'>, member?: BossGroupMember): ReceiptAsk | undefined;
    /** Did this floor's boss (or, of a group boss, the member in `slot`) already join on this run, or its Pit trial already pay? */
    bossTaken(slot?: number): Promise<boolean>;
    /** With no account, what that means for a Pokémon that joined, once per save (`RegisterListService.sayNoAccount`). */
    sayNoAccount?(): Promise<void>;
    /** In the log: can this Pit trial's prize be registered with the Guild? */
    sayPrizeRegisters?(species: string): void;
    refreshLeaderSwitchLock(): void;
    resyncPlayerGrid(from: GridPosition): void;
    /** Warm the speakers' portraits, waiting at most `BALANCE.cutsceneAssets.portraitWaitMs`. */
    preloadCutscenePortraits(dexNos: number[]): Promise<void>;
    /** Start a coming cutscene's sprite and portrait downloads; waits for none. */
    prewarmCutscene?(assets: { species?: readonly string[]; dexNos?: readonly number[]; animations?: CutsceneAnimationDecl }): void;
    /** Declare a scene's animations on the cutscene stage before its spawns (`CutsceneStage.ensureLoaded`); waits for none. */
    declareCutsceneAnimations?(decl: CutsceneAnimationDecl): void;
    /** "Loading scene…" while a cutscene waits on assets (`CutsceneLoadingCueService`). */
    readonly cutsceneCue?: Pick<CutsceneLoadingCueService, 'track' | 'clear'>;
    spawnCutsceneActor(species: string, pos: GridPosition, variant?: SpriteVariant): Promise<CutsceneActor | null>;
    buildDungeonStoryScript(): Promise<StoryScript>;
    raiseDungeonMoment(kind: StoryMomentKind): Promise<DueStoryBeat | null>;
    setGraypatch(on: boolean): void;
    healGraypatch(ms: number): Promise<void>;
    /** A waiting party scene's Return to town: Rest, and home (`PartySceneWaitService`). */
    leaveSceneToTown?(): void;
    /** The live floor's stage for a staging direction (`floor-staging.ts`): a forme change's beat (owner R82). */
    floorStage?(): FloorStage | null;
}

/**
 * A Hiding floor's walk on one arena visit (doc 71 §15 item 7,
 * `BossFloor.hiding`): the row, the board it is judged on, how many peeks
 * the team has reached (`step`: the host's order in a party), the peek
 * whose bush stands here (`shown`) and the last one whose line this client
 * said (`said`), and whether every peek is reached and the intro has begun.
 */
interface HidingWalk {
    readonly dungeonId: string;
    readonly row: HidingFloorRow;
    readonly engine: TurnEngine;
    /** The boss's intro on the live floor (`DungeonScene.runHiddenBossIntro`). */
    readonly introFromHiding: () => Promise<void>;
    step: number;
    shown: number;
    said: number;
    bush: FloorProp | null;
    /** A peek (or the end) is being staged: the poll stages nothing else meanwhile. */
    busy: boolean;
    over: boolean;
}

/** A boss scene's hold on the camera — `BossFloor.bossScene`. */
export interface BossSceneState {
    camera: BossSceneCamera;
    step: (time: number, delta: number) => void;
    /** `BossSceneCamera.pin`, on POST_UPDATE — after the warp has moved the camera. */
    pin: () => void;
    bossDexNo: number;
    heroDexNo: number;
    bossTile: GridPosition;
    planned: GridPosition[] | null;
    lone: CutsceneActor | null;
    /** The lone boss's last bounds — the frame holds them after the white destroys it. */
    lastBossBounds: Rect | null;
    /** The hero's body on its combat slot, once `settleBossFormation` has placed it. */
    heroSlot: Rect | null;
    /** Speakers face whoever they address (`talk-staging.ts`); the camera above frames them. */
    talk: TalkStaging;
}

/**
 * The boss floor (doc 03 §1), carved out of `DungeonScene`: the arena build,
 * the guardian's spawn and gimmick script, the intro and outro cutscenes
 * with their camera and party vote, and what a beaten guardian hands over —
 * a recruit, a raid prize, a Pit trial prize.
 *
 * A pure move: every await, RNG draw and save write is in the order it had
 * in the scene, and the scene still decides WHEN each of these runs
 * (`initTurnSystem`, `returnToHub`, the stairs). The scene owns this through
 * a lazy `bossFloor` getter, so a stand-in built over
 * `Object.create(DungeonScene.prototype)` gets a real controller over its
 * own fields — which is how the specs drive it.
 */
export class BossFloor {
    /** Peer stand-ins staged during the boss intro; destroyed when it ends. */
    bossStandIns: CutsceneActor[] = [];
    /**
     * The scene's cameos (`ctx.spawn`: a Keeper's steeds, a rival bursting
     * in), framed with the cast while the boss scene holds the camera.
     */
    private bossCameos: CutsceneActor[] = [];
    /** The species each staged actor was spawned as, for talk staging's match. */
    private readonly actorSpecies = new WeakMap<CutsceneActor, string>();
    /**
     * The boss scene's camera (boss-scene-camera.ts) while a boss intro or
     * outro holds it, with what it frames: the boss's species and tile, the
     * hero's dex number (the speaker pan), the lone cutscene boss once it is
     * on screen, and — during the walk-in only — the tiles the party is
     * walking to, which stand in for the party until it gets there.
     */
    bossScene: BossSceneState | null = null;
    /**
     * The story box measured on this floor, CSS px — what the boss scene
     * frames around once it has seen one (the estimate before that). The
     * first box measured replaces the estimate; after that only a taller one
     * does, so the camera never breathes between two lines.
     */
    private bossSceneBoxCovers: CssRect[] | null = null;
    /** Remaining HP-fraction triggers for the current bossScript (doc 03 §1). */
    private bossScriptThresholds: number[] = [];
    /**
     * Giratina's turned, inverted arena (doc 70 §14 item 11,
     * `inverted-arena.ts`) while its fight is on: null on every other arena,
     * and before the fight starts or after it ends.
     */
    private invertedArena: InvertedArena | null = null;
    /**
     * A story crew member's chain of light on the live boss (doc 70 §14
     * item 8, `boss-fight-chain.ts`: Chime's) while its fight is on: null
     * on every other arena, and before the fight starts or once the outro
     * has begun.
     */
    private fightChain: BossFightChain | null = null;
    /**
     * A `phases` boss (owner R82, `boss-phases.ts`), for this arena visit:
     * the forme the fight is on (`formeIndex`, into `BossDef.phases`), the
     * one whose body actually stands (`formeStanding`: behind `formeIndex`
     * only while the next forme loads), that body, the tile the fallen one
     * stood on, the HP scale and coat the first forme was built with (each
     * later forme is built with the same, so a member leaving mid-fight
     * cannot give two clients two max HPs), and the change in flight.
     * Kept across a same-floor rebuild; cleared by a new arena.
     */
    private formeIndex = 0;
    private formeStanding = 0;
    private formeBody: EnemyEntity | null = null;
    private formeTile: GridPosition | null = null;
    private formeHpScale = 1;
    private formeShiny = false;
    /**
     * A descent crew fought in waves (doc 71 A4-5c, `boss-waves.ts`), for
     * this arena visit, as the formes above: the wave the fight is on
     * (`waveIndex`, into the plan's members), the one whose body stands
     * (`waveStanding`: behind only while the next wave loads), the tile the
     * fallen one stood on, the HP scale every wave is built with before its
     * own `loyal-mercy` (`waveHpBase`, so a member leaving mid-fight cannot
     * give two clients two max HPs), each crew member's mercy scale (solo
     * only, empty in a party), and the change in flight (the next wave
     * standing, the fallen one's line). Kept across a same-floor rebuild;
     * cleared by a new arena.
     */
    private waveIndex = 0;
    private waveStanding = 0;
    private waveTile: GridPosition | null = null;
    private waveHpBase = 1;
    /** The crowd this arena's wall was scaled to (`bossCrowd`); null before its first build. */
    private crowdAtBuild: number | null = null;
    private waveMercy: readonly number[] = [];
    private waveChange: Promise<void> | null = null;
    /**
     * The spawn slots of this arena whose boss rolled the shiny coat and may
     * ask to join: slot 0 for a single guardian, any of them for a boss that
     * fights as a group (Tiny Woods' Bidoof), none for a story crew of
     * several. The coat is a pure hash of the shared run seed, so every party
     * member holds the same answer.
     */
    shinySlots: readonly number[] = [];
    /**
     * Whether a boss of this arena is shiny. A shiny one always asks to join,
     * and joins shiny (owner, 2026-12-06, #5810), on the player's first clear
     * too (owner, 2026-12-23). `DungeonScene.returnToHub` reads it for that
     * gate, so the coat is never rolled a second time there.
     */
    get guardianShiny(): boolean {
        return this.shinySlots.length > 0;
    }
    private formeChange: Promise<void> | null = null;
    /**
     * Dev tools' "Defeat every enemy" is felling the whole fight
     * (`resolveWholeFightForDev`): a forme stood up meanwhile says no line,
     * unless the Boss phase scenes switch asked for them.
     */
    private formeLinesMuted = false;
    /**
     * The story beat this boss-floor visit is (doc 35 §2.1 `boss-floor`),
     * asked of the director when the intro starts and played when the
     * guardian falls. Lives as long as the scene's `bossIntroDone`, so a
     * mid-fight rebuild keeps the answer rather than asking again.
     */
    bossStoryBeat: Promise<DueStoryBeat | null> | null = null;
    /**
     * What the party's scene asks of this FOLLOWER's own save
     * (`BossEncounter.story.partyNeeds`, doc 71 §16.1), read once per visit
     * beside `bossStoryBeat` and kept as long: null for the starter, solo,
     * or a row that asks nothing.
     */
    private partySceneNeed: Promise<PartySceneNeed | null> | null = null;
    /**
     * A story run's FOLLOWER: the run's beat when it is due on this
     * follower's own save, else null (`readStoryRunOwnBeat`). Read once per
     * visit beside `bossStoryBeat`, so the scene's own writes (its choices)
     * cannot change the answer between the outro and the fall.
     */
    private storyRunOwnBeat: Promise<string | null> | null = null;
    /**
     * The party's story scene fell back to the guardian template this visit
     * (a legacy peer, or no party votes): nobody saw the Keeper's scene, so
     * a guest witnesses nothing (doc 68 §3.8).
     */
    private storySceneFellBack = false;
    /**
     * The skip for a key scene this save witnessed early (doc 68 §3.8),
     * read once per visit on the first context built and shared by the
     * intro's and the outro's (`BossEncounterContext.witnessedSkip`), so the
     * answer the intro got is the one the outro plays by. Null until read.
     */
    private witnessedSkip: Promise<WitnessedSceneSkip | null> | null = null;
    /**
     * First visit or revisit (boss-encounters.config.ts), decided once at
     * run start from the party flag — never from `bossIntroDone`, which is per
     * boss-floor visit. Never rejects.
     */
    private bossVisit: Promise<BossVisit> = Promise.resolve('revisit');
    /**
     * Ends the population watch the sky of wells started (`skyPulses`).
     * Null until a sky first asks for the count; ended at scene shutdown.
     */
    private stopWatchingPopulation: (() => void) | null = null;
    private bossChoiceAbort?: AbortController;
    /**
     * Whether this save is still owed the boss's story reward
     * (`boss-story-reward.ts`): decided at run start, before the clear can
     * land, and never rejects.
     */
    private bossRewardOwed: Promise<boolean> = Promise.resolve(false);
    /**
     * The story reward this run paid into its run money, after the IQ
     * multiplier (0 when none). The settlement banks it with the run money,
     * records it as paid and names it on the results as the first clear's.
     */
    storyRewardPaid = 0;
    /** The first encounter was passed without a fight: no boss drop, no recruit. */
    bossPassedWithoutFight = false;
    /** The results' heading a story scene asked for on this run (`BossEncounterContext.setResultsHeading`), or null. */
    resultsHeading: ResultsHeading | null = null;
    private bossEncounterState: BossEncounterState | null = null;
    /**
     * Where OUR presentation of the party's scene is (`scene-sync.ts`):
     * null with no scene open on this floor. The floor host orders its own
     * moves on the stream; a guest only records them, and enters `battle`
     * and `outro` when the host's stream has.
     */
    private scenePhase: ScenePhase | null = null;
    /** Dialogue batches we closed in this phase; ordered as the host's `step`. */
    private sceneStep = 0;
    /** The guest went on without an ordered scene: an older host. No phase checks then. */
    private legacyScene = false;
    /** When our phase was first seen ahead of the host's (`scenePhaseCheck`). */
    private sceneAheadSince: number | null = null;
    /** The one resync an ahead phase gets per scene. */
    private sceneAheadResynced = false;
    /** The phase check's poll while a scene is open. */
    private sceneWatch: Phaser.Time.TimerEvent | null = null;
    /**
     * This arena's Hiding floor walk (doc 71 §15 item 7), or null: every
     * other floor, and a visit whose scene is not the Keeper row's own.
     * Kept across a same-floor rebuild; cleared by a new arena.
     */
    private hiding: HidingWalk | null = null;

    constructor(private readonly host: BossFloorHost) {}

    // ─── The party's scene, ordered by the floor host (scene-sync.ts) ───

    private sceneId(): string {
        return bossSceneId(this.host.dungeonTurnStore.floorNumber());
    }

    /**
     * Our own stream is the authority: solo, a floor nobody else syncs, or
     * the floor host. Read live, so a host who left hands the scene over
     * with the floor (election and handover are the floor sync's).
     */
    private leadsScene(): boolean {
        const session = this.host.session;
        const sync = this.host.floorSync;
        return !session.isActive() || !sync.isSyncing() || sync.isHosting();
    }

    private sharedScene(): FloorSceneState | null {
        return this.host.session.isActive() ? this.host.floorSync.scene() : null;
    }

    /** Enter a phase here and, as the authority, order it for the party. */
    private enterScenePhase(phase: ScenePhase): void {
        if (this.scenePhase === null) {
            this.legacyScene = false;
            this.sceneAheadSince = null;
            this.sceneAheadResynced = false;
            this.startSceneWatch();
        }
        this.scenePhase = phase;
        this.sceneStep = 0;
        if (this.leadsScene()) this.host.floorSync.hostAnnounceScenePhase(this.sceneId(), phase, 0);
        if (phase === 'done') this.stopSceneWatch();
    }

    /** We closed a dialogue batch: the host orders it as the phase's next step. */
    private announceSceneStep(): void {
        if (this.scenePhase === null) return;
        this.sceneStep++;
        if (this.leadsScene()) {
            this.host.floorSync.hostAnnounceScenePhase(this.sceneId(), this.scenePhase, this.sceneStep);
        }
    }

    /**
     * May this client END the fight (the engine's annihilation gate)? The
     * host may; a guest only once the host's stream has ordered the outro.
     * No ordered scene at all is an older host, which never says: the guest
     * then ends its fight as it always did.
     */
    mayEndFight(): boolean {
        // A Hiding floor's walk has no fight on it to end.
        if (this.scenePhase === 'hiding') return false;
        if (this.leadsScene()) return true;
        const shared = this.sharedScene();
        if (!shared) return true;
        return sceneVerdict({ sceneId: this.sceneId(), want: 'outro', shared, leading: false }) !== 'wait';
    }

    /** The host's stream moved the scene (`FloorSyncService.onScenePhase`). */
    onSharedScene(scene: FloorSceneState): void {
        if (scene.sceneId !== this.sceneId()) return;
        // A fight our board already emptied for is over once the host says so.
        if (scene.phase === 'outro' || scene.phase === 'done') this.host.turnEngine?.recheckAnnihilation();
    }

    private startSceneWatch(): void {
        this.stopSceneWatch();
        this.sceneWatch = this.host.stage.time?.addEvent({
            delay: BALANCE.partySceneWait.pollMs,
            loop: true,
            callback: () => this.checkScenePhase(),
        }) ?? null;
    }

    private stopSceneWatch(): void {
        this.sceneWatch?.remove(false);
        this.sceneWatch = null;
    }

    /**
     * The phase check every client runs while a scene is open. A guest in a
     * phase the host never ordered (`ahead`) for longer than a delivery's
     * grace resyncs from the host's snapshot instead of carrying on; and an
     * engine whose board emptied before the gate opened ends its fight the
     * moment it may (the host left and we lead now, or the outro arrived).
     */
    checkScenePhase(now = Date.now()): void {
        const local = this.scenePhase;
        if (local === null) return;
        const leading = this.leadsScene();
        if (!this.legacyScene) {
            const check = scenePhaseCheck(local, this.sceneId(), this.sharedScene(), leading);
            if (check !== 'ahead') {
                this.sceneAheadSince = null;
            } else {
                this.sceneAheadSince ??= now;
                if (!this.sceneAheadResynced && now - this.sceneAheadSince >= BALANCE.partySceneWait.aheadGraceMs) {
                    this.sceneAheadResynced = true;
                    mplog('resync', `scene ${this.sceneId()}: ${local} is ahead of the host's ${this.sharedScene()?.phase ?? 'nothing'} — resync`);
                    void this.host.floorSync.resync();
                }
            }
        }
        if (local === 'battle' && this.mayEndFight()) this.host.turnEngine?.recheckAnnihilation();
    }

    /** The floor host's display name, or '' when nobody has told us one. */
    private sceneHostName(): string {
        const hostId = this.host.floorSync.currentHostId();
        return this.host.session.peers().find(peer => peer.peerId === hostId)?.name ?? '';
    }

    /** Show the waiting notice for `owner`, past its bound with Return to town. */
    private showSceneWait(owner: object, kind: SceneWaitKind, names: string[], linkDown: boolean, elapsedMs: number): void {
        this.host.sceneWait?.show(
            owner,
            sceneWaitNotice({ kind, names, linkDown, elapsedMs }, BALANCE.partySceneWait),
            () => this.host.leaveSceneToTown?.(),
        );
    }

    /**
     * A guest at a phase gate: hold until the host's stream has reached
     * `want`, saying who we wait for the whole time. Ends early when we
     * come to lead (the host left), when the floor goes away, or when no
     * scene was ever ordered (an older host). The awaited host's link going
     * down is said out loud; when it comes back, the floor resyncs from its
     * snapshot once, which is the reconnect path. A wait past its bound
     * offers Return to town and keeps waiting.
     */
    private async waitForSceneGate(want: ScenePhase, active: () => boolean): Promise<void> {
        const owner = {};
        const started = Date.now();
        let resynced = false;
        let linkWasDown = false;
        try {
            for (;;) {
                if (!active()) return;
                const shared = this.sharedScene();
                const verdict = sceneVerdict({ sceneId: this.sceneId(), want, shared, leading: this.leadsScene() });
                if (verdict !== 'wait') {
                    mplog('host', `scene ${this.sceneId()}: ${want} (${verdict}) after ${Date.now() - started}ms`);
                    return;
                }
                const elapsed = Date.now() - started;
                if (!shared && !this.host.floorSync.partySpeaksScene()) {
                    // A member's build predates the ordered scene: the host
                    // orders nothing, so there is nothing to wait for.
                    this.legacyScene = true;
                    mplog('host', `scene ${this.sceneId()}: a member's build predates the ordered scene — going on unordered`);
                    return;
                }
                if (!shared && elapsed >= BALANCE.partySceneWait.legacyHostMs) {
                    // Nothing ordered at all: a host from before the ordered scene.
                    this.legacyScene = true;
                    mplog('host', `scene ${this.sceneId()}: no host order in ${elapsed}ms — going on unordered`);
                    return;
                }
                const hostId = this.host.floorSync.currentHostId();
                const linkDown = !!hostId && !this.host.session.peers().some(peer => peer.peerId === hostId);
                if (linkWasDown && !linkDown && !resynced) {
                    resynced = true;
                    mplog('resync', `scene ${this.sceneId()}: the host's link is back — resync`);
                    void this.host.floorSync.resync();
                }
                linkWasDown ||= linkDown;
                if (!resynced && elapsed >= BALANCE.partySceneWait.resyncAfterMs) {
                    resynced = true;
                    void this.host.floorSync.resync();
                }
                const name = this.sceneHostName();
                this.showSceneWait(owner, 'host', name ? [name] : [], linkDown, elapsed);
                await new Promise<void>(resolve => setTimeout(resolve, BALANCE.partySceneWait.pollMs));
            }
        } finally {
            this.host.sceneWait?.clear(owner);
        }
    }

    // ─── A Hiding floor (doc 71 §15 item 7, hiding-floor.ts) ───

    /**
     * Does this arena hide its boss on this visit? It has a row
     * (`hiding-floor.config.ts`) and its Keeper scene has a peek block for
     * each tile, the scene this floor plays is the Keeper row's own beat
     * (the first visit's: a revisit, the wild pair and free play keep the
     * ordinary floor), the story guardian's scene can play, and in a party
     * every member's build speaks the `hiding` phase. A guest whose host
     * has already opened its intro (or gone past it) walks nothing and goes
     * into its own. A walk already open on this arena (a same-floor
     * rebuild) goes on.
     */
    async hidingFloorDue(): Promise<boolean> {
        const dungeonId = this.host.run.dungeon()?.id;
        if (!dungeonId) return false;
        if (this.hiding?.dungeonId === dungeonId) return !this.hiding.over;
        const row = hidingFloorFor(dungeonId);
        if (!row || bossHidingPeeks(dungeonId)?.length !== row.peeks.length) return false;
        if (!this.isStoryGuardianRun() || !this.supportsBossPartyChoices()) return false;
        const shared = this.sharedScene();
        if (!this.leadsScene() && shared?.sceneId === this.sceneId() && scenePhaseRank(shared.phase) > scenePhaseRank('hiding')) {
            return false;
        }
        return hidingFloorPlays({
            row,
            sceneBeat: await this.sceneStoryBeat(),
            rowBeat: bossStoryBeatOf(dungeonId),
            partySpeaks: !this.host.session.isActive() || this.host.floorSync.partySpeaksHiding(),
        });
    }

    /** A walk is open on this arena: the stage it asks the director for once, a rebuild does not ask again. */
    hidingWalkOpen(): boolean {
        return this.hiding !== null && !this.hiding.over;
    }

    /**
     * Open the Hiding floor's walk on `engine`'s board. The boss is not on
     * it, the turn loop runs and the party walks freely; `pollHiding` shows
     * each peek in turn. The authority orders the phase (`hiding`, `step`
     * the peeks reached), and a guest takes the host's step. Once every
     * peek is reached, `introFromHiding` plays the boss's intro on the live
     * floor. A same-floor rebuild keeps the peeks reached and the lines
     * said, and stands the bush up again at the current peek.
     */
    beginHiding(engine: TurnEngine, introFromHiding: () => Promise<void>): void {
        const dungeonId = this.host.run.dungeon()?.id;
        const row = hidingFloorFor(dungeonId);
        if (!dungeonId || !row) return;
        const kept = this.hiding?.dungeonId === dungeonId ? this.hiding : null;
        kept?.bush?.destroy();
        const step = kept?.step ?? 0;
        this.hiding = {
            dungeonId,
            row,
            engine,
            introFromHiding,
            step,
            // A rebuild stands the current peek up again, quietly: its line was said.
            shown: Math.min(step, row.peeks.length - 1) - 1,
            said: kept?.said ?? -1,
            bush: null,
            busy: false,
            over: false,
        };
        if (this.scenePhase === null) this.enterScenePhase('hiding');
        // A rebuild's walk orders the step it kept (a fresh one ordered 0 above).
        if (step > 0) this.announceHidingStep();
        mplog('host', `scene ${this.sceneId()}: hiding — ${row.peeks.length} peeks, ${step} reached`);
    }

    /** The authority orders the walk's step for the party (a no-op solo, as every scene order is). */
    private announceHidingStep(): void {
        const walk = this.hiding;
        if (!walk || this.scenePhase !== 'hiding') return;
        this.sceneStep = walk.step;
        if (this.leadsScene()) this.host.floorSync.hostAnnounceScenePhase(this.sceneId(), 'hiding', walk.step);
    }

    /** A guest: the host's step (never back), or every peek reached once the host's stream is past the walk. */
    private followHostHiding(walk: HidingWalk): void {
        const shared = this.sharedScene();
        if (!shared || shared.sceneId !== this.sceneId()) return;
        const step = shared.phase === 'hiding' ? clampHidingStep(walk.row, shared.step) : walk.row.peeks.length;
        if (step <= walk.step) return;
        walk.step = step;
        if (this.scenePhase === 'hiding') this.sceneStep = step;
    }

    /**
     * Where the party's walkers stand on THIS board: our leader, and each
     * teammate's leader as its grid marker (`RemotePeerEntity`). The
     * authority judges the peeks on these, so a party has one answer.
     */
    private hidingWalkers(): GridPosition[] {
        const walkers: GridPosition[] = [];
        const player = this.host.player;
        if (player) walkers.push({ ...player.currentGridPosition });
        for (const ally of this.host.entityGrid?.getAllAllies() ?? []) {
            if (ally.isRemotePeer && ally.stats.hp > 0) walkers.push({ ...ally.position });
        }
        return walkers;
    }

    /**
     * Every frame (`DungeonScene`'s update), while a walk is open. The
     * authority counts the current peek reached when any walker on its
     * board stands at it, and orders the step; a guest takes the host's.
     * Staging waits for `canStage` (no dialog, menu or scene up, the leader
     * not mid-step; asked only while a walk is open) and the last peek's staging, then shows the peeks in
     * order, each line said once. With every peek reached the bush goes,
     * and the boss's intro begins from where the last one was.
     */
    pollHiding(canStage: () => boolean): void {
        const walk = this.hiding;
        if (!walk || walk.over || this.host.turnEngine !== walk.engine) return;
        if (this.leadsScene()) {
            const next = hidingStepAfter(walk.row, walk.step, this.hidingWalkers());
            if (next !== walk.step) {
                walk.step = next;
                mplog('host', `scene ${this.sceneId()}: hiding — peek ${next} of ${walk.row.peeks.length} reached`);
                this.announceHidingStep();
            }
        } else {
            this.followHostHiding(walk);
        }
        if (walk.busy || !canStage()) return;
        const last = walk.row.peeks.length - 1;
        if (walk.shown < Math.min(walk.step, last)) {
            this.stageHiding(walk, () => this.showPeek(walk, walk.shown + 1));
        } else if (hidingFloorOver(walk.row, walk.step)) {
            this.stageHiding(walk, () => this.leaveHiding(walk));
        }
    }

    /** One staging step of the walk, the poll held off until it ends. */
    private stageHiding(walk: HidingWalk, work: () => Promise<void>): void {
        walk.busy = true;
        void work()
            .catch(this.host.crashReports.reportRejection('dungeon/hiding-floor'))
            .finally(() => {
                walk.busy = false;
            });
    }

    /** The walk is still this visit's: the same arena, board and scene. */
    private hidingLive(walk: HidingWalk): boolean {
        return this.hiding === walk && this.host.turnEngine === walk.engine && this.host.stage.scene.isActive();
    }

    /**
     * Peek `index`: the last bush goes, the mask bush stands on the peek's
     * tile (`layFloorProp`), and the first time this client shows it, the
     * camera goes to it and the peek's block is said (its clack and line,
     * `KeeperSceneSpec.peeks`). The input is held while it plays.
     */
    private async showPeek(walk: HidingWalk, index: number): Promise<void> {
        const active = () => this.hidingLive(walk) && !walk.over;
        const release = this.host.playerAdapter?.holdPrompt();
        const held = this.host.cutsceneActive;
        this.host.cutsceneActive = true;
        try {
            const before = walk.bush;
            walk.bush = null;
            await before?.remove();
            if (!active()) return;
            const tile = walk.row.peeks[index];
            const art = { key: storyPropTextureKey('maskBush'), load: () => loadStoryProp(this.host.stage, 'maskBush') };
            const bush = await layFloorProp(this.host.stage, art, tile, {
                reducedMotion: this.host.uiSettings.reduceMotion(),
                inMs: BALANCE.hidingFloor.bushInMs,
                outMs: BALANCE.hidingFloor.bushOutMs,
                alive: active,
            });
            if (!active()) {
                bush?.destroy();
                return;
            }
            walk.bush = bush;
            walk.shown = index;
            if (walk.said >= index) return;
            walk.said = index;
            await this.sayPeek(walk, index, active);
        } finally {
            this.host.cutsceneActive = held;
            release?.();
        }
    }

    /** The peek's block on the live floor, the camera on the bush while it is said (a cut under Reduce motion). */
    private async sayPeek(walk: HidingWalk, index: number, active: () => boolean): Promise<void> {
        const def = this.host.run.dungeon();
        const block = bossHidingPeeks(walk.dungeonId)?.[index];
        if (!def || !block) return;
        const tile = walk.row.peeks[index];
        const bushBody = (): CutsceneBody | null => {
            const image = walk.bush?.image;
            if (!image?.active) return null;
            return {
                target: () => (image.active ? { x: image.x, y: image.y - image.displayHeight / 2, displayHeight: image.displayHeight } : null),
                facing: () => 'down',
                face: () => undefined,
                walkTo: async () => undefined,
                playOnce: async () => undefined,
                preloadAnimations: async () => undefined,
            };
        };
        const stage = this.host.floorStage?.() ?? null;
        const staging = newStagingState();
        const host = stage ? floorStagingHost(stage, { origin: { ...tile }, body: bushBody, displayOnly: true }) : null;
        try {
            if (host) await bounded(playStagingDirection(host, { pan: 'keeper' }, staging));
            if (!active()) return;
            const speaker = { species: def.boss.species, dexNo: def.boss.dexNo, name: def.boss.species };
            await this.sayOnLiveFloor(block, speaker, { origin: { ...tile }, body: bushBody, active });
            if (host && active()) await returnFromStaging(host, staging, active);
        } finally {
            if (host && active()) endStaging(host, staging);
        }
    }

    /**
     * Every peek is reached: the last bush goes, and the boss jumps out of
     * it. Its intro plays on the live floor (`introFromHiding`), from the
     * boss's own tile, which is where the last peek was.
     */
    private async leaveHiding(walk: HidingWalk): Promise<void> {
        walk.over = true;
        const bush = walk.bush;
        walk.bush = null;
        mplog('host', `scene ${this.sceneId()}: hiding — every peek reached, the intro`);
        await bush?.remove();
        if (!this.hidingLive(walk)) return;
        await walk.introFromHiding();
    }

    /** Read-only view of a Hiding floor's walk, for specs and `__pmdTestApi`; null with none. */
    hidingSnapshot(): { dungeonId: string; step: number; shown: number; said: number; peeks: number; over: boolean } | null {
        const walk = this.hiding;
        if (!walk) return null;
        return { dungeonId: walk.dungeonId, step: walk.step, shown: walk.shown, said: walk.said, peeks: walk.row.peeks.length, over: walk.over };
    }

    /** Drop the walk and its bush: a new arena, or the scene going down. */
    private dropHiding(): void {
        this.hiding?.bush?.destroy();
        this.hiding = null;
    }

    /** Read-only view of the party scene, for `__pmdTestApi.partyScene()`. */
    sceneSnapshot(): { sceneId: string; local: ScenePhase | null; step: number; shared: FloorSceneState | null; leading: boolean; legacy: boolean } {
        return {
            sceneId: this.sceneId(),
            local: this.scenePhase,
            step: this.sceneStep,
            shared: this.sharedScene(),
            leading: this.leadsScene(),
            legacy: this.legacyScene,
        };
    }

    /**
     * Run start (`onPreload`): decide the visit — not awaited, only the boss
     * floor needs the answer — and forget the last run's encounter.
     */
    beginRun(): void {
        this.shoutDue = false;
        this.bossVisit = this.decideBossVisit();
        this.bossRewardOwed = this.decideBossRewardOwed();
        this.storyRewardPaid = 0;
        this.bossPassedWithoutFight = false;
        this.shinySlots = [];
        this.bossEncounterState = null;
        this.resultsHeading = null;
    }

    /** Read-only debug snapshot; callers cannot mutate the live encounter. */
    encounterSnapshot(): BossEncounterState | null {
        return this.bossEncounterState ? { ...this.bossEncounterState } : null;
    }

    /** Ask the director, once per visit, for the beat the guardian's fall plays. */
    askStoryBeat(): void {
        this.bossStoryBeat = this.raiseBossFloorMoment();
        this.partySceneNeed = this.readPartySceneNeed();
        this.storyRunOwnBeat = this.readStoryRunOwnBeat();
        this.storySceneFellBack = false;
        this.witnessedSkip = null;
    }

    /**
     * Offer the skip (doc 68 §3.8) when the beat this floor plays is due on
     * this save, witnessed (seen early as a guest) and so not yet played,
     * and the run is solo. In a party the scene plays in full on every
     * client, so the party's votes and steps stay in line. Null: no offer.
     */
    private async readWitnessedSkip(): Promise<WitnessedSceneSkip | null> {
        const due = await (this.bossStoryBeat ?? Promise.resolve(null));
        if (!due || due.beat.home.kind !== 'boss') return null;
        if (this.host.session.isActive() || this.host.run.partyStory?.()) return null;
        if (this.host.run.storyRun?.()) return null;
        try {
            if (await this.host.storyState.hasBeat(due.beat.id)) return null;
            return (await this.host.storyState.hasWitnessed(due.beat.id)) ? { skipped: null } : null;
        } catch (error) {
            // An unread save offers nothing: the scene plays in full.
            this.host.crashReports.reportRejection('dungeon/witnessed-skip')(error);
            return null;
        }
    }

    /**
     * A follower's own save against the party scene's need (`partyNeeds`):
     * Pecharunt's finale plays for a member at `act4.festival` or past it,
     * and the wild Pecharunt for one before it. Null when nothing is asked.
     */
    private async readPartySceneNeed(): Promise<PartySceneNeed | null> {
        const word = this.host.run.partyStory?.() ?? null;
        const dungeonId = this.host.run.dungeon()?.id;
        const need = dungeonId ? bossStoryPartyNeed(dungeonId) : null;
        if (!word || word.starter || !need) return null;
        try {
            return { beat: need.beat, met: await this.host.storyState.hasBeat(need.needs) };
        } catch (error) {
            // An unread save is not ready for the scene: the wild pair, and
            // nothing of the finale written to it.
            this.host.crashReports.reportRejection('dungeon/party-scene-need')(error);
            return { beat: need.beat, met: false };
        }
    }

    /**
     * A story run's follower (doc 68 §3.2 item 5b): the run's beat when the
     * director would hand it out on this follower's own save now
     * (`dueBeat`), else null. Null as well for the starter, solo, and
     * outside a story run, where nothing asks.
     */
    private async readStoryRunOwnBeat(): Promise<string | null> {
        const story = this.host.run.storyRun?.();
        if (!story || !this.host.run.isFollowingParty?.()) return null;
        return (await this.host.storyDirector.dueBeat(story.beat)) ? story.beat : null;
    }

    /** The beat this save's director handed this floor, or null. */
    private async ownStoryBeat(): Promise<string | null> {
        return (await (this.bossStoryBeat ?? Promise.resolve(null)))?.beat.id ?? null;
    }

    /**
     * The beat whose scene plays here (doc 68 §3.8): in a party the
     * starter's save decides (`RunStartPayload.storyBeat`), so every member
     * plays one scene and its votes line up; solo, ours. A follower whose
     * own save is not ready for that scene (`partySceneNeed`) plays none.
     */
    private async sceneStoryBeat(): Promise<string | null> {
        return partySceneBeat(this.host.run.partyStory?.() ?? null, await this.ownStoryBeat(), await this.partySceneNeed);
    }

    /**
     * What a GUEST's save records for the party's scene (`guestStoryOutcome`),
     * or null for the starter, solo, or a starter too old to say. A guest
     * whose outcome is not `played` writes no choice: the scene's votes are
     * the party's, and their own save asks again when it plays the beat.
     */
    private async guestOutcome(): Promise<GuestStoryOutcome | null> {
        const story = this.host.run.storyRun?.();
        if (story) return this.storyRunGuestOutcome(story.beat);
        const word = this.host.run.partyStory?.() ?? null;
        if (!word || word.starter) return null;
        const sceneBeat = this.storySceneFellBack ? null : partySceneBeat(word, null, await this.partySceneNeed);
        const tally = this.host.run.storyTally?.(this.host.dungeonTurnStore.floorNumber()) ?? { done: 0, total: 0 };
        return guestStoryOutcome(sceneBeat, await this.ownStoryBeat(), tally);
    }

    /**
     * A story run's follower (doc 68 §3.2 item 5b): the scene is the run's
     * own, whoever started it, so the follower is judged against the run's
     * beat, with its own save's answer (`storyRunOwnBeat`) and its share of
     * the run's floors. Null for the starter and solo, who play the beat as
     * the run's owner. A scene that fell back to the template was seen by
     * nobody, so it is `none`, as on an expedition.
     */
    private async storyRunGuestOutcome(beat: string): Promise<GuestStoryOutcome | null> {
        if (!this.host.run.isFollowingParty?.()) return null;
        const own = await (this.storyRunOwnBeat ?? this.readStoryRunOwnBeat());
        const tally = this.host.run.storyTally?.(this.host.dungeonTurnStore.floorNumber()) ?? { done: 0, total: 0 };
        return guestStoryOutcome(this.storySceneFellBack ? null : beat, own, tally);
    }

    /**
     * Players who played today, for the sky of wells' online pulses (doc 70
     * §9, doc 13 §9): `GET /pmd/population`'s `playedToday`, or its
     * `online` (playing now) when the body has no `playedToday` or api-time
     * could not count it. The sky caps it (`skyPulseCount`,
     * `BALANCE.skyOfWellsMaxPulses`).
     * The first read starts the population watch (`PopulationService.watch`,
     * ref-counted with the title's and the square's), so only a floor that
     * raises the sky polls; the watch runs until scene shutdown. The count a
     * square or title already read is shown at once and refreshed by it.
     * Null with no population on the host, before any count, or when
     * api-time could count neither (and always in a build with no server,
     * where the watch reads nothing): the authored sky.
     */
    private skyPulses(): number | null {
        const population = this.host.population;
        if (!population) return null;
        this.stopWatchingPopulation ??= population.watch();
        const counts = population.population();
        return counts?.playedToday ?? counts?.online ?? null;
    }

    /** Scene shutdown, first half: reject an open party choice. */
    abortChoice(): void {
        this.bossChoiceAbort?.abort();
        this.bossChoiceAbort = undefined;
    }

    /** Scene shutdown, second half: drop the camera hold and the floor's measurements. */
    shutdown(): void {
        this.stopSceneWatch();
        this.stopWatchingPopulation?.();
        this.stopWatchingPopulation = null;
        this.scenePhase = null;
        this.dropHiding();
        this.dropInvertedArena();
        this.dropFightChain();
        if (this.bossScene) {
            this.bossScene.camera.destroy();
            this.host.stage.events.off('update', this.bossScene.step);
            this.bossScene = null;
        }
        this.bossSceneBoxCovers = null;
        this.bossStoryBeat = null;
        this.partySceneNeed = null;
        this.storyRunOwnBeat = null;
        this.witnessedSkip = null;
    }

    /** Enter the fixed boss arena after floor 5's stairs (doc 03 §1). */
    async enterBossFloor(): Promise<void> {
        // Pit: the arena floor belongs to its segment — re-skin BEFORE the
        // boss latch (pitAdvanceTo clears it)
        if (this.host.run.isPit()) {
            this.host.run.pitAdvanceTo(this.host.dungeonTurnStore.floorNumber() + 1);
        }
        const def = this.host.run.dungeon();
        if (!def) return;

        await this.host.fadeToBlack(prefersReducedMotion()
            ? BALANCE.floorEntryReducedFadeMs
            : BALANCE.floorEntryFadeOutMs);
        this.host.builtFloorNumber = this.host.dungeonTurnStore.floorNumber() + 1;
        this.host.beginFloorEntry(this.host.builtFloorNumber);
        this.host.openingFloor = false;

        // Warm every cutscene stinger now — the arena build + walk-in give
        // the downloads a head start, so the guardian's "snap" cue lands on
        // the beat for first-time (cache-cold) players.
        // A boss with its own arrival, fight or after-battle track warms those.
        // A row that comes in on the first line walks in on the room's theme.
        this.host.musicService.preload([
            bossIntroTrack(def.id) ?? BOSS_CUTSCENE_BGM.depths,
            ...(bossIntroRow(def.id)?.firstLine ? [BOSS_CUTSCENE_BGM.depths] : []),
            bossFightTrack(def.id) ?? BOSS_CUTSCENE_BGM.fight,
            bossOutroTrack(def.id) ?? BOSS_CUTSCENE_BGM.heartwarming,
            BOSS_BATTLE_BGM,
        ]);

        this.host.floorSync.hostCarryEscorts();
        this.host.captureCarryOver();
        this.host.run.enterBossFloor();
        // By the stairs: somebody who rejoins a party in the arena has heard it
        this.shoutDue = this.host.run.isPit();
        this.host.bossIntroDone = false;
        this.bossStoryBeat = null;
        this.partySceneNeed = null;
        this.storyRunOwnBeat = null;
        this.witnessedSkip = null;
        // A new arena is a new scene: nothing of the last one's phase carries.
        this.stopSceneWatch();
        this.scenePhase = null;
        this.dropHiding();
        this.host.bossCarry = null;
        this.resetFormes();
        this.host.enemyCarry = null; // a new floor never restores the old one's mobs
        this.host.cleanupTurnSystem(true);
        this.host.carryTreasuresOut();

        this.host.player?.destroy();

        // Fixed arena replaces PIGO generation for this floor
        this.host.secretRoom = undefined;
        this.host.clearBazaarStalls();
        // The arena is the floor after the last regular one (advanceFloor is below)
        const arena = await this.raiseArena(this.host.dungeonTurnStore.floorNumber() + 1);
        if (!arena) return;

        this.host.dungeonTurnStore.advanceFloor();
        this.host.dungeonTurnStore.resetForNewFloor();

        const arenaSpawn = arena.playerSpawn;
        this.host.mpSeededSpawn = { ...arenaSpawn };
        const spawn = this.host.resolveMpSpawn(arenaSpawn.x, arenaSpawn.y);
        this.host.spawnLeader(spawn.x, spawn.y);
        this.host.followLeader();

        await this.host.initTurnSystem(spawn.x, spawn.y, false);
    }

    /** The trial's guardian has yet to shout at this party (`shoutPitBoss`). */
    private shoutDue = false;

    private guardianShouts(species: string, lone: CutsceneActor | null): void {
        if (!this.shoutDue) return;
        this.shoutDue = false;
        this.host.shoutPitBoss(species, lone);
    }

    /**
     * Build the run's boss arena as floor `arenaFloor`: the tiles, their
     * painting and the floor state, with nobody on it yet. The stairs lead
     * here (`enterBossFloor`), and so does a rejoin or a late join of a party
     * already in it (`DungeonScene.buildDungeon`). Null when the visit ended
     * during the art load.
     */
    async raiseArena(arenaFloor: number): Promise<BossArena | null> {
        const def = this.host.run.dungeon();
        if (!def) return null;
        this.host.run.enterBossFloor();
        const arena = this.host.bossArena = buildBossArena(def.boss.count ?? 1);
        const previousRoots = new Set(this.host.stage.children.list);
        if (this.host.dungeonRenderer) this.host.dungeonRenderer.destroy();
        this.host.dungeonRenderer = new SimpleDungeonRenderer(
            this.host.stage,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
            this.host.currentMapName,
            this.host.dungeonLoader.atlasKey(this.host.currentMapName),
        );
        this.host.dungeonRenderer.renderTiles(arena.tiles);
        const backdrop = this.host.bossBackdrop = new BossArenaBackdrop(this.host.stage, { sheets: this.host.sheetLoader });
        this.host.testApi.registerBossArenaAmbienceReader(() => this.host.bossArenaAmbienceObservation());
        await backdrop.show(
            def.id,
            arena,
            this.host.stage.children.list.filter(root => !previousRoots.has(root)),
            key => this.host.assetService.getAssetUrl(key),
            prefersReducedMotion,
        );
        if (this.host.bossBackdrop !== backdrop) return null; // the floor ended during the art load
        // A pile here is worth the arena's own depth; the Pit counts none.
        // Its loot pool is keyed as that floor too.
        this.host.dungeonState.setMoneyLevel(
            this.host.run.isActive() ? this.host.run.dl() : 1,
            this.host.run.isPit() ? 1 : arenaFloor,
        );
        this.host.dungeonState.processGenerationResult(
            arena.tiles,
            runFloorLootKey(this.host.run, arenaFloor),
        );
        this.host.itemManager?.clear();
        this.host.objectManager?.clear();
        return arena;
    }

    /**
     * Spawn the boss (or swarm) at the arena's north positions. A `carry`
     * from a mid-fight rebuild restores surviving bosses (HP + position)
     * and skips the already-defeated ones.
     */
    async spawnBosses(
        carry?: { id: string; position: GridPosition; hp: number }[],
    ): Promise<EnemyEntity[]> {
        const def = this.host.run.dungeon();
        const arena = this.host.bossArena;
        const grid = this.host.entityGrid;
        const engine = this.host.turnEngine;
        const player = this.host.player;
        const runId = this.host.run.runInstanceId();
        const active = () => this.host.stage.scene.isActive() && this.host.entityGrid === grid &&
            this.host.turnEngine === engine && this.host.bossArena === arena && this.host.player === player && this.host.run.runInstanceId() === runId;
        if (!def || !arena || !grid || !active()) return [];

        const level = this.host.run.bossLevel();
        const isSwarm = (def.boss.count ?? 1) > 1;
        // The wall scales with the crowd it faces: allies fielded plus the
        // run's other entrants (doc 50 §7a.5, `bossCrowd`), so a solo team of
        // three meets the wall a party of three players does.
        // Counted once, as the fight is first built: a floor rebuilt in the
        // middle of it (a leader switch) keeps the wall it began with, also
        // when a member has fainted or was sent home since.
        const extraMembers = carry && this.crowdAtBuild !== null ? this.crowdAtBuild : bossCrowd(
            grid.getAllAllies().length,
            this.host.session.isActive() ? this.host.session.peers() : null,
        );
        this.crowdAtBuild = extraMembers;
        const isRaid = this.host.run.isRaid();
        // An opening boss's EoS scale belongs to its dungeon's own run, not a
        // story descent through it (which has a level of its own).
        const dungeonId = this.host.run.descent?.() ? undefined : def.id;
        const hpMultiplier = bossHpMultiplier({ extraMembers, isSwarm, isRaid, dungeonId });
        // A crew (a story run's gang, doc 68 §1.2): one species per spawn
        // slot, each with its own kit. Everyone else: the def's one species.
        const descentCrew = this.host.run.descent?.()?.crew;
        const storyCrew = this.host.run.storyRun?.()?.crew;
        const crew = storyCrew ?? descentCrew;
        // A descent crew fought in waves (doc 71 A4-5c, `boss-waves.ts`):
        // the slots hold the members standing at the start, and the wave
        // slot the wave the fight is on (the carried one after a rebuild).
        const waves = this.liveWaves();
        const slotCrew = storyCrew ?? (descentCrew ? descentCrewOpening(descentCrew) : undefined);
        const waveOf = (i: number): number | null => {
            if (!waves || i !== waves.slot) return null;
            const carried = carry?.map(c => bossWaveOf(c.id)).find(w => w?.slot === i);
            return Math.min(carried ? carried.wave : this.waveIndex, waves.members.length - 1);
        };
        /** The slot's member's place in the whole crew: its `loyal-mercy` scale and its shiny roll. */
        const crewIndexAt = (i: number): number => {
            const wave = waveOf(i);
            if (waves && wave !== null) return waves.crewIndex[wave];
            return descentCrew && slotCrew ? descentCrew.indexOf(slotCrew[i]) : i;
        };
        // A `phases` boss (owner R82) stands as the forme the fight is on:
        // the first on a fresh arena, the carried one after a rebuild.
        const phases = bossFloorPhases(def.boss, !!crew);
        const formeOf = (i: number): number => {
            if (!phases || i > 0) return 0;
            const carried = carry?.map(c => bossFormeOf(c.id)).find(f => f?.slot === i);
            return carried ? carried.forme : this.formeIndex;
        };
        const speciesAt = (i: number): string => {
            if (phases && i === 0) return phases[Math.min(formeOf(i), phases.length - 1)];
            const wave = waveOf(i);
            if (waves && wave !== null) return waves.members[wave].species;
            return slotCrew?.[i]?.species ?? def.boss.species;
        };
        // `loyal-mercy` (doc 71 A4-5c): a friend the team was kind to comes
        // in weaker, each wave's body alike. Solo only: every client of a
        // party must build the same HP.
        const hpScales = descentCrew && !this.host.session.isActive() ? await this.crewMercyScales(descentCrew) : [];
        // `latias-home` (doc 68 §2.4): the story fight answers a choice the
        // save made earlier, on every boss of the arena. Solo only, as above.
        const choiceScale = this.host.session.isActive()
            ? 1
            : await storyChoiceHpScale(def.id, await this.sceneStoryBeat(), id => this.host.storyState.getChoice(id));
        // Swarms keep the level-appropriate kit — two Hyper Fang Bidoofs
        // would end a fresh starter — and so does a guardian held to its
        // level kit, the moves its modern level-up list teaches by its level
        // (`bossUsesLevelKit`: Frosty Forest's Articuno, Mt. Blaze's Moltres),
        // or to a kit its registry row names in its place (`bossFixedKit`:
        // Western Cave's Mewtwo); other lone
        // guardians fight with their real moves, capped at the same tier the
        // AI is allowed to select. A guardian with no attack of its own to use
        // fights with the ones its row names (`bossAttackKit`: Cosmog,
        // Cosmoem, Deoxys's formes), and the cap does not bind those.
        const bossBpCap = isRaid
            ? BALANCE.raidBossMoveBpCap
            : Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(this.host.run.dl()));
        const levelKit = bossUsesLevelKit(def.boss, { crew: !!crew, raid: isRaid, pit: this.host.run.isPit() });
        const attackKitFor = (species: string) => bossAttackKit(def.boss, species, { pit: this.host.run.isPit() });
        const movesFor = async (species: string): Promise<string[]> => {
            const attacks = attackKitFor(species);
            if (attacks) return [...attacks];
            if (!levelKit) return getBossMoveset(species, level, 9, bossBpCap);
            const named = bossFixedKit(def.boss, species);
            return named ? [...named] : getDefaultMoveset(species, level);
        };
        // A story crew member with a fixed kit (`StoryRunCrewMember.moves`,
        // Chime's Heal Bell) fights with it as given, keyed by its slot so a
        // second body of the same species keeps the generic kit.
        const fixedKit = (i: number): readonly string[] | undefined => storyCrew?.[i]?.moves;
        const kitKey = (i: number): string => (fixedKit(i) ? `slot:${i}` : speciesAt(i));
        if (!carry) this.resetFormes();
        const kits = new Map<string, string[]>();
        for (let i = 0; i < arena.bossSpawns.length; i++) {
            const key = kitKey(i);
            const fixed = fixedKit(i);
            if (!kits.has(key)) kits.set(key, fixed ? [...fixed] : await movesFor(speciesAt(i)));
        }

        if (!active()) return [];
        const bosses: EnemyEntity[] = [];
        /** Each spawned crew member's tell, by body id (`listenForCrewTells`). */
        const crewTells = new Map<string, CrewTell>();
        const discard = () => {
            for (const boss of bosses) { grid.remove(boss); boss.destroy(); }
            return [];
        };
        // A group's shinies (`maybeRecruitBoss`), on the roll each body below
        // is built with. Read for every slot, so a member already beaten when
        // the floor is rebuilt still asks. A story crew is not the dungeon's
        // boss, and none of it asks.
        if (isSwarm) {
            this.shinySlots = crew ? [] : arena.bossSpawns.map((_, i) => i).filter(i => this.rollBossShiny(i, def.boss.species, isRaid));
        }
        for (let i = 0; i < arena.bossSpawns.length; i++) {
            const forme = formeOf(i);
            const wave = waveOf(i);
            const id = phases && i === 0 ? bossFormeId(i, forme) : wave !== null ? bossWaveId(i, wave) : `boss-${i}`;
            // Rebuild path: a boss missing from the carry was already defeated
            // — unless its next forme or wave was still loading when the
            // floor was rebuilt, and then that one stands now, on the fallen
            // one's tile. A wave that fell never stands again.
            const carried = carry?.find(c => c.id === id);
            const formeChanging = !!phases && i === 0 && this.formeIndex > this.formeStanding;
            const waveChanging = wave !== null && this.waveIndex > this.waveStanding;
            const changing = formeChanging || waveChanging;
            const changeTile = formeChanging ? this.formeTile : waveChanging ? this.waveTile : null;
            if (carry && !carried && !changing) continue;

            // The coat (`rollBossShiny`, a pure hash of the shared run seed).
            // A wave rolls under its place in the whole crew, so the waves
            // after the first never share the first one's roll.
            const bossShiny = this.rollBossShiny(wave !== null ? crewIndexAt(i) : i, speciesAt(i), isRaid);
            // The coat a single guardian's offer reads (`maybeRecruitBoss`);
            // a group's are read above.
            if (!isSwarm && i === 0) this.shinySlots = bossShiny ? [0] : [];
            // A shiny boss is announced as the fight opens, with the wild
            // shiny's cue (`DungeonScene.watchShinySightings`): fetched now,
            // so its sound lands on the sparkle.
            if (bossShiny) this.host.battleSfx.preload(SHINY_SIGHTING_SFX.key);
            // A boss fights with its real kit (getBossMoveset above), and
            // that kit is what its sprite has to be able to play — a
            // guardian rendering a frozen frame mid-fight is the failure
            // this whole narrowing has to not cause.
            const species = speciesAt(i);
            const moves = kits.get(kitKey(i)) ?? [];
            const hpScale = hpMultiplier * (hpScales[crewIndexAt(i)] ?? 1) * choiceScale;
            const boss = await this.buildBossBody({
                id,
                species,
                level,
                moves,
                shiny: bossShiny,
                isRaid,
                hpScale,
                hp: carried?.hp,
                position: carried ? carried.position : changeTile ?? arena.bossSpawns[i],
                hearsPerishSong: bossHearsPerishSong(def.boss, { crew: !!crew }),
                ignoresPowerCap: !fixedKit(i) && !!attackKitFor(species),
                damageScale: fixedKit(i) ? 1 : bossAttackKitDamageScale(def.boss, species, { pit: this.host.run.isPit() }),
                alive: active,
            });
            if (!active()) { boss?.destroy(); return discard(); }
            if (!boss) continue;
            // Nib never targets the Partner (doc 68 §2.4, `crew-tells.ts`).
            const tell = storyCrew?.[i]?.tell;
            const spares = crewSpares(tell, this.partnerAlly()?.id ?? null);
            if (spares) boss.spares = spares;
            if (tell) crewTells.set(boss.id, tell);
            if (phases && i === 0) {
                this.formeHpScale = hpScale;
                this.formeShiny = bossShiny;
                this.formeStanding = this.formeIndex = forme;
                this.formeBody = boss;
            }
            if (wave !== null) {
                // Each later wave is built on the same base, with its own mercy.
                this.waveHpBase = hpMultiplier * choiceScale;
                this.waveMercy = hpScales;
                this.waveStanding = this.waveIndex = wave;
            }
            // `claim`: a teammate's mirror on the tile yields to the boss.
            grid.claim(boss);
            bosses.push(boss);
        }
        if (engine && crewTells.size > 0) this.listenForCrewTells(engine, crewTells);
        return bosses;
    }

    /**
     * A story crew's `after-hit` tells (doc 68 §2.4): Zangoose's apology and
     * Sableye's brag, in the log after each hit that member lands on the
     * team. The engine is this floor's own, so the hook ends with the floor.
     */
    private listenForCrewTells(engine: TurnEngine, byBody: ReadonlyMap<string, CrewTell>): void {
        const tells = new CrewTells(byBody);
        if (!tells.speaks) return;
        engine.onEnemyStruck = (enemy, results) => {
            const key = tells.afterStrike(enemy.id, results, id => {
                const target = engine.getEntitiesById(id);
                return target !== undefined && !isEnemy(target);
            });
            if (key) engine.addMessage(key, { name: enemy.speciesName });
        };
    }

    /**
     * One boss body, as `spawnBosses` builds it and a `phases` boss's next
     * forme is built: its sprite (in the forme's own art when the CDN has
     * it), stats by species name scaled by `hpScale`, full HP or the carried
     * `hp`, the boss flags, and the name over a body drawn as a stand-in.
     * Null when the sprite did not load; the body is not on the board yet.
     */
    private async buildBossBody(opts: {
        id: string;
        species: string;
        level: number;
        moves: readonly string[];
        shiny: boolean;
        isRaid: boolean;
        hpScale: number;
        hp?: number;
        position: GridPosition;
        /** Perish Song reaches it (`bossHearsPerishSong`); bosses resist it otherwise. */
        hearsPerishSong: boolean;
        /** Its moves are its row's `attackKit`, which the boss power cap does not bind. */
        ignoresPowerCap?: boolean;
        /** Its own factor on the boss damage scalar (`bossAttackKitDamageScale`). */
        damageScale?: number;
        /** Still this visit? Asked once the sprite has loaded, before a body is built. */
        alive: () => boolean;
    }): Promise<EnemyEntity | null> {
        const { species } = opts;
        // A boss fights with its real kit (getBossMoveset), and that kit is
        // what its sprite has to be able to play — a guardian rendering a
        // frozen frame mid-fight is the failure this narrowing must not cause.
        // A raid boss also casts Haze outside its kit (`EnemyAI.raidStageReset`).
        const casts = opts.isRaid ? [...opts.moves, HAZE_MOVE] : opts.moves;
        const sprite = getPMDSpriteInfo(species);
        const form = bossFormeForm(species);
        const manager = await this.host.pokemonLoader.loadPokemon(
            this.host.stage,
            sprite.spriteId,
            species,
            { shiny: opts.shiny, animations: animationsForMoves(casts), ...(form ? { form } : {}) },
        );
        if (!manager || !opts.alive()) return null;

        const stats = createFoeStats(species, opts.level, this.host.run.guardianStrength());
        stats.maxHp = scaledBossMaxHp(stats.maxHp, opts.hpScale);
        stats.hp = opts.hp !== undefined ? Math.min(stats.maxHp, Math.max(1, opts.hp)) : stats.maxHp;

        const driver = new PMDAnimationDriver(this.host.stage, manager);
        const boss = new EnemyEntity(
            opts.id,
            species,
            sprite.spriteId,
            { ...opts.position },
            this.host.stage,
            driver,
            stats,
            [...opts.moves],
        );
        boss.isBoss = true;
        boss.isRaidBoss = opts.isRaid;
        boss.isShiny = opts.shiny;
        boss.hearsPerishSong = opts.hearsPerishSong;
        boss.ignoresPowerCap = opts.ignoresPowerCap ?? false;
        boss.bossDamageScale = opts.damageScale ?? 1;
        boss.direction = 'down';
        // A guardian with no sprite on the CDN stands as the Substitute
        // doll: its name goes over it, so the player knows who they
        // face (owner R7). Nothing for a guardian with its own art.
        boss.showNameplate();
        // A forme the CDN has no art for stands as the base sprite, told
        // apart by its tint and its name (owner R82).
        if (!drawsForme(form, manager.getCurrentVariantId?.())) {
            boss.dressAsForme(BOSS_FORME_TINTS[species] ?? 0xffffff);
        }
        return boss;
    }

    /**
     * Does the boss in spawn slot `i` (or a crew member rolled under its
     * place in the crew) wear the shiny coat? Pit trials guard SHINY
     * legendaries (guaranteed prize); story bosses roll
     * BALANCE.shinyBossChance from the run seed under this visit's coat
     * salt, which a resume keeps (owner 2026-12-19) — a pure hash, not the shared rng stream, so every party member
     * (who all hold the starter's salt) sees the same coat no matter when
     * their boss floor builds, while a shared expedition code cannot promise
     * one (`floor-contents.ts`, owner 2026-12-10). A legendary story boss
     * rolls the legendary odds instead (`storyBossShinyChance`, owner
     * 2026-12-12). `bossAlwaysShiny` is also what the Set Out gate states.
     */
    private rollBossShiny(i: number, species: string, isRaid: boolean): boolean {
        return (
            // The weekly raid legendary IS the shiny — never a roll.
            bossAlwaysShiny({ isPit: this.host.run.isPit(), isRaid }) ||
            (this.host.run.isActive() &&
                storyBossShiny(
                    this.host.run.contentsRunSeed(this.host.dungeonTurnStore.floorNumber()),
                    this.host.dungeonTurnStore.floorNumber(),
                    i,
                    storyBossShinyChance(species),
                ))
        );
    }

    // ─── A `phases` boss's formes (owner R82, boss-phases.ts) ───

    /** A new arena, or a fresh spawn on this one: the fight starts on the first forme, and the first wave. */
    private resetFormes(): void {
        this.formeIndex = 0;
        this.formeStanding = 0;
        this.formeBody = null;
        this.formeTile = null;
        this.formeHpScale = 1;
        this.formeShiny = false;
        this.formeChange = null;
        this.waveIndex = 0;
        this.waveStanding = 0;
        this.waveTile = null;
        this.waveHpBase = 1;
        this.waveMercy = [];
        this.waveChange = null;
    }

    /** The formes this floor's boss is fought as, or null (`bossFloorPhases`). */
    private livePhases(): readonly string[] | null {
        const def = this.host.run.dungeon();
        const crew = this.host.run.storyRun?.()?.crew ?? this.host.run.descent?.()?.crew;
        return bossFloorPhases(def?.boss, !!crew);
    }

    /** The phases snapshot, for the test API and the specs. */
    formeSnapshot(): { formes: readonly string[]; index: number; standing: number; changing: boolean } | null {
        const formes = this.livePhases();
        if (!formes) return null;
        return { formes, index: this.formeIndex, standing: this.formeStanding, changing: this.formeChange !== null };
    }

    /**
     * The engine's annihilation gate asks this first (`DungeonScene`): the
     * board has emptied. With a forme still to come, the defeat is not a
     * win: the next forme is set standing on the fallen one's tile, and the
     * fight goes on (true). False when there is no forme left, which is the
     * only fall that ends a `phases` fight.
     *
     * Every client gets here from its own copy of the same defeat (its own
     * kill, or the host's ordered `enemyDefeated`), whatever path took the
     * body off, so every client stands the same forme under the same id
     * with the same HP. Nothing goes on the wire for it.
     */
    holdForNextForme(): boolean {
        if (this.formeChange) return true;
        const formes = this.livePhases();
        const engine = this.host.turnEngine;
        if (!formes || !engine || !this.host.bossArena) return false;
        const next = this.formeIndex + 1;
        if (next >= formes.length) return false;
        const tile = this.formeBody ? { ...this.formeBody.position } : { ...this.host.bossArena.bossSpawns[0] };
        this.formeIndex = next;
        this.formeTile = tile;
        const change = this.standForme(next, formes[next], tile, engine, { sayLine: !this.formeLinesMuted })
            .catch(this.host.crashReports.reportRejection('dungeon/boss-forme'))
            .finally(() => {
                if (this.formeChange === change) this.formeChange = null;
                // A forme that could not stand leaves the board empty: the
                // gate is asked again, and the fight goes on to the next one
                // or ends. A rebuilt floor stands it itself (`spawnBosses`).
                if (this.host.turnEngine === engine && this.formeStanding < next) engine.recheckAnnihilation();
            });
        this.formeChange = change;
        return true;
    }

    /** Build forme `index` and put it on the board, then let it say its line (unless `sayLine` is false). */
    private async standForme(
        index: number,
        species: string,
        tile: GridPosition,
        engine: TurnEngine,
        opts: { sayLine: boolean },
    ): Promise<void> {
        const runId = this.host.run.runInstanceId();
        const active = () => this.host.turnEngine === engine && this.host.run.runInstanceId() === runId && engine.isLive();
        const level = this.host.run.bossLevel();
        const isRaid = this.host.run.isRaid();
        const bossBpCap = isRaid
            ? BALANCE.raidBossMoveBpCap
            : Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(this.host.run.dl()));
        const def = this.host.run.dungeon();
        const attacks = def && bossAttackKit(def.boss, species, { pit: this.host.run.isPit() });
        const moves = attacks ?? await getBossMoveset(species, level, 9, bossBpCap);
        if (!active()) return;
        const boss = await this.buildBossBody({
            id: bossFormeId(0, index),
            species,
            level,
            moves,
            shiny: this.formeShiny,
            isRaid,
            hpScale: this.formeHpScale,
            position: tile,
            // Only a guardian fought as itself has formes (`bossFloorPhases`
            // never gives a crew any), so no crew is standing here.
            hearsPerishSong: bossHearsPerishSong(def?.boss, { crew: false }),
            ignoresPowerCap: !!attacks,
            damageScale: def ? bossAttackKitDamageScale(def.boss, species, { pit: this.host.run.isPit() }) : 1,
            alive: active,
        });
        if (!boss) return;
        if (!active()) { boss.destroy(); return; }
        // The roster repair may have stood a plain copy under this id from
        // the host's snapshot while ours loaded: ours, the boss, replaces it.
        const copy = engine.getAllEnemies().find(enemy => enemy.id === boss.id);
        if (copy) boss.stats.hp = Math.min(boss.stats.maxHp, Math.max(1, copy.stats.hp));
        if (!(copy ? engine.replaceEnemy(copy, boss) : engine.addReplicatedEnemy(boss))) return;
        this.formeStanding = index;
        this.formeBody = boss;
        this.host.enemies = engine.getAllEnemies() as EnemyEntity[];
        // The shared roster names the forme on every client from its own
        // stand-up, as the opening seed named the first.
        this.host.seedFloorSyncEnemies();
        engine.addMessage('dungeon.log.boss.forme-change', { name: boss.speciesName });
        if (opts.sayLine) await this.sayFormeChange(species, boss, active);
    }

    /**
     * The forme change (or a crew's wave change) in flight, or null: what
     * Dev tools' "Defeat every enemy" waits for between two rounds of faints
     * (`TurnEngine.debugDefeatAllEnemies`' `next`).
     */
    pendingFormeChange(): Promise<void> | null {
        return this.formeChange ?? this.waveChange;
    }

    /**
     * Dev tools' "Defeat every enemy" (R79), and the story browser's "Play
     * the outro" (R78) through it, on a boss fought in phases (owner
     * playtest 2026-11-29: Deoxys's formes stood between Play the outro and
     * the outro). The defeat runs `fell` for the whole fight: each forme
     * that rises falls in turn through the real defeat path, and only the
     * last fall wins, once, so the outro, the clear and the rewards are a
     * real win's. With `phaseScenes` false (the Boss phase scenes switch
     * off) the formes rise without their lines; the change itself, its log
     * line and its replicated id are as in play. Generic over
     * `BossDef.phases`; a boss fought as itself just falls.
     */
    async resolveWholeFightForDev<T>(
        phaseScenes: boolean,
        fell: (next: () => Promise<void> | null) => Promise<T>,
    ): Promise<T> {
        const muted = this.formeLinesMuted;
        this.formeLinesMuted = !phaseScenes;
        try {
            return await fell(() => this.pendingFormeChange());
        } finally {
            this.formeLinesMuted = muted;
        }
    }

    /**
     * The forme's line (`KeeperFormeChange`), on the live floor: a staging
     * beat between story boxes, as a floor encounter plays one, holding the
     * input while it is up. Nothing for a forme with no line (a raid or a
     * Pit trial wearing the dungeon's boss).
     */
    private async sayFormeChange(species: string, boss: EnemyEntity, active: () => boolean): Promise<void> {
        const def = this.host.run.dungeon();
        if (!def || !this.isStoryGuardianRun()) return;
        const change = bossFormeChange(def.id, species);
        if (!change) return;
        const form = bossFormeForm(species);
        const coat = form || boss.isShiny ? { ...(form ? { variantId: form } : {}), ...(boss.isShiny ? { shiny: true } : {}) } : undefined;
        const speaker = { species, dexNo: def.boss.dexNo, name: def.boss.species, ...(coat ? { variant: coat } : {}) };
        await this.sayOnLiveFloor(change.beats, speaker, {
            origin: { ...boss.position },
            body: () => (boss.stats.hp > 0 && typeof boss.cinematicTarget === 'function' ? liveEntityBody(boss) : null),
            active,
        });
    }

    /**
     * A block said on the live floor mid-fight (a forme's change, a wave's
     * break): its lines as story boxes, its staging directions and `{ sfx }`
     * between them, holding the input while it is up. A line that is not
     * the hero's, the Partner's or the narrator's is said as `speaker`.
     */
    private async sayOnLiveFloor(
        block: KeeperBlock,
        speaker: { species: string; dexNo: number; name: string; variant?: { variantId?: string; shiny?: boolean } },
        opts: { origin: GridPosition; body: () => CutsceneBody | null; active: () => boolean },
    ): Promise<void> {
        const { active } = opts;
        const beats = floorEncounterBeats(block);
        if (beats.length === 0) return;
        const script = await this.host.buildDungeonStoryScript();
        if (!active()) return;
        const stage = this.host.floorStage?.() ?? null;
        const staging = newStagingState();
        const host = stage ? floorStagingHost(stage, { origin: { ...opts.origin }, body: opts.body, displayOnly: false }) : null;
        const release = this.host.playerAdapter?.holdPrompt();
        const held = this.host.cutsceneActive;
        this.host.cutsceneActive = true;
        let batch: KeeperLine[] = [];
        const flush = async () => {
            if (batch.length === 0) return;
            const lines = batch.map(line => {
                const emotion = line.emotion ?? 'Normal';
                if (line.who === 'hero') return script.hero(line.key, emotion);
                if (line.who === 'partner') return script.partner(line.key, emotion);
                if (line.who === 'narrator') return script.narrator(line.key);
                return script.as(speaker)(line.key, emotion);
            });
            batch = [];
            await this.host.storySay.say(lines, { disableClose: true, ...STORY_DIALOG_BACKDROP });
        };
        try {
            for (const entry of beats) {
                if (!active()) return;
                if (!isKeeperDirection(entry)) {
                    batch.push(entry);
                    continue;
                }
                await flush();
                if ('sfx' in entry) void this.host.battleSfx.play(entry.sfx);
                else if (host) await bounded(playStagingDirection(host, entry, staging));
            }
            await flush();
        } finally {
            this.host.storySay.close();
            if (host && active()) endStaging(host, staging);
            this.host.cutsceneActive = held;
            release?.();
        }
    }

    // ─── A descent crew's waves (doc 71 A4-5c, boss-waves.ts) ───

    /** This floor's crew waves, or null: a story descent's crew with `wave` members (never a story run's gang). */
    private liveWaves(): BossWavePlan | null {
        if (this.host.run.storyRun?.()?.crew) return null;
        return bossWavePlan(this.host.run.descent?.()?.crew);
    }

    /** The waves snapshot, for the test API and the specs. */
    waveSnapshot(): { members: readonly string[]; index: number; standing: number; changing: boolean } | null {
        const plan = this.liveWaves();
        if (!plan) return null;
        return {
            members: plan.members.map(member => member.species),
            index: this.waveIndex,
            standing: this.waveStanding,
            changing: this.waveChange !== null,
        };
    }

    /**
     * The engine says a body left the board (`TurnEngine.onEnemyLeftBoard`,
     * before its annihilation check). When it is the wave the fight is on,
     * that wave's line is said, and the next wave stands on its tile at full
     * HP (`loyal-mercy` aside).
     *
     * Every client gets here from its own copy of the same defeat (its own
     * kill, or the host's ordered `enemyDefeated`), whatever path took the
     * body off, so every client stands the same wave under the same id with
     * the same HP. Nothing goes on the wire for it.
     */
    waveLeftBoard(enemy: DungeonEntity): void {
        const plan = this.liveWaves();
        const engine = this.host.turnEngine;
        if (!plan || !engine || !this.host.bossArena || !engine.isLive()) return;
        const fall = waveFall(plan, enemy.id, this.waveIndex);
        if (!fall) return;
        this.startWaveChange(plan, engine, { ...enemy.position }, fall.next, {
            member: plan.members[fall.fell],
            shiny: (enemy as Partial<EnemyEntity>).isShiny === true,
        });
    }

    /**
     * The engine's annihilation gate asks this beside `holdForNextForme`:
     * the board has emptied. Held (true) while a wave's change is in
     * flight, its line included, so the outro never starts under the last
     * wave's break; and when a wave could not stand (its sprite never
     * loaded) and another comes after it, that one stands on its tile
     * instead. False otherwise: the fight ends when Pecharunt and the last
     * wave have fallen.
     */
    holdForNextWave(): boolean {
        if (this.waveChange) return true;
        const plan = this.liveWaves();
        const engine = this.host.turnEngine;
        if (!plan || !engine || !this.host.bossArena) return false;
        const next = this.waveIndex + 1;
        if (this.waveStanding >= this.waveIndex || next >= plan.members.length) return false;
        const tile = this.waveTile ?? { ...this.host.bossArena.bossSpawns[plan.slot] };
        this.startWaveChange(plan, engine, tile, next, null);
        return true;
    }

    /** Stand wave `next` (if any) on `tile` and say the fallen one's line, as one change in flight. */
    private startWaveChange(
        plan: BossWavePlan,
        engine: TurnEngine,
        tile: GridPosition,
        next: number | null,
        fallen: { member: DescentCrewMember; shiny: boolean } | null,
    ): void {
        const runId = this.host.run.runInstanceId();
        const active = () => this.host.turnEngine === engine && this.host.run.runInstanceId() === runId && engine.isLive();
        if (next !== null) {
            this.waveIndex = next;
            this.waveTile = { ...tile };
        }
        const standing = next !== null ? this.standWave(plan, next, tile, engine, active) : null;
        // In a party a teammate can fell the next wave while the last one's
        // line is still up here: the lines wait their turn, never two boxes.
        const before = this.waveChange;
        const say = async (member: DescentCrewMember, shiny: boolean) => {
            if (before) await before;
            if (active()) await this.sayWaveBreak(member, shiny, tile, active);
        };
        const line = fallen && !this.formeLinesMuted ? say(fallen.member, fallen.shiny) : null;
        const change: Promise<void> = Promise.all([standing, line])
            .then(() => undefined)
            .catch(this.host.crashReports.reportRejection('dungeon/boss-wave'))
            .finally(() => {
                if (this.waveChange === change) this.waveChange = null;
                // The gate held while this was in flight: ask it again, on
                // whichever engine is live now (a rebuilt floor stands a
                // wave still loading itself, `spawnBosses`). With the next
                // wave standing the board is not empty and nothing happens.
                this.host.turnEngine?.recheckAnnihilation();
            });
        this.waveChange = change;
    }

    /** Build wave `index` and put it on the board. */
    private async standWave(plan: BossWavePlan, index: number, tile: GridPosition, engine: TurnEngine, active: () => boolean): Promise<void> {
        const def = this.host.run.dungeon();
        if (!def) return;
        const member = plan.members[index];
        const crewIndex = plan.crewIndex[index];
        const level = this.host.run.bossLevel();
        const isRaid = this.host.run.isRaid();
        const bossBpCap = isRaid
            ? BALANCE.raidBossMoveBpCap
            : Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(this.host.run.dl()));
        const moves = bossUsesLevelKit(def.boss, { crew: true, raid: isRaid, pit: this.host.run.isPit() })
            ? await getDefaultMoveset(member.species, level)
            : await getBossMoveset(member.species, level, 9, bossBpCap);
        if (!active()) return;
        const boss = await this.buildBossBody({
            id: bossWaveId(plan.slot, index),
            species: member.species,
            level,
            moves,
            shiny: this.rollBossShiny(crewIndex, member.species, isRaid),
            isRaid,
            hpScale: this.waveHpBase * (this.waveMercy[crewIndex] ?? 1),
            position: tile,
            hearsPerishSong: bossHearsPerishSong(def.boss, { crew: true }),
            alive: active,
        });
        if (!boss) return;
        if (!active()) { boss.destroy(); return; }
        // The roster repair may have stood a plain copy under this id from
        // the host's snapshot while ours loaded: ours, the boss, replaces it.
        const copy = engine.getAllEnemies().find(enemy => enemy.id === boss.id);
        if (copy) boss.stats.hp = Math.min(boss.stats.maxHp, Math.max(1, copy.stats.hp));
        if (!(copy ? engine.replaceEnemy(copy, boss) : engine.addReplicatedEnemy(boss))) return;
        this.waveStanding = index;
        this.host.enemies = engine.getAllEnemies() as EnemyEntity[];
        // The shared roster names the wave on every client from its own
        // stand-up, as the opening seed named the first.
        this.host.seedFloorSyncEnemies();
        engine.addMessage('dungeon.log.boss.wave', { name: boss.speciesName });
    }

    /** The fallen wave's line (`KeeperWaveBreak`), on the live floor, in its own face. Nothing for a member with none. */
    private async sayWaveBreak(member: DescentCrewMember, shiny: boolean, tile: GridPosition, active: () => boolean): Promise<void> {
        const def = this.host.run.dungeon();
        if (!def || !this.isStoryGuardianRun()) return;
        const wave = bossWaveBreak(def.id, member.species);
        if (!wave) return;
        const speaker = { species: member.species, dexNo: member.dexNo, name: member.species, ...(shiny ? { variant: { shiny: true } } : {}) };
        // The body has fallen: the staging plays at its tile, with no body to move.
        await this.sayOnLiveFloor(wave.beats, speaker, { origin: tile, body: () => null, active });
    }

    /** Each descent crew member's HP scale from this save's `loyal-mercy-*` answers. */
    private async crewMercyScales(crew: readonly DescentCrewMember[]): Promise<number[]> {
        const kind = new Set<string>();
        for (const member of crew) {
            if (member.mercy && (await this.host.storyState.getChoice(member.mercy)) === 'kind') kind.add(member.mercy);
        }
        return crewHpScales(crew, id => kind.has(id), BALANCE.loyalMercyHpScale);
    }

    /** The species this arena's fight can stand up, its formes and a crew's later waves included. */
    fightSpecies(): string[] {
        const def = this.host.run.dungeon();
        if (!def) return [];
        const crew = this.host.run.storyRun?.()?.crew ?? this.host.run.descent?.()?.crew;
        return [
            def.boss.species,
            ...(crew?.map(member => member.species) ?? []),
            ...(bossFloorPhases(def.boss, !!crew) ?? []),
        ];
    }

    /** Does this arena's boss call the dungeon's wild Pokémon for help (`runBossScript`)? */
    callsForHelp(): boolean {
        return this.host.run.dungeon()?.boss.script === 'add-waves';
    }

    /**
     * Gimmick bossScript (doc 03 §1): arm HP-threshold triggers, checked at
     * the end of every world phase. Stat-weak mythicals fight with tricks —
     * flee-and-chase warps away, add-waves calls dungeon mobs for backup.
     */
    armBossScript(enemyPool: PokemonConfig[], spawnOptions?: SpawnOptions): void {
        const script = this.host.run.dungeon()?.boss.script;
        // A `phases` boss's changes run off its falls (`holdForNextForme`), not HP thresholds.
        if (!script || script === 'phases' || !this.host.turnEngine) return;
        this.bossScriptThresholds = [0.66, 0.33];
        this.host.turnEngine.onWorldPhaseEnd = () =>
            this.runBossScript(script, enemyPool, spawnOptions);
    }

    private async runBossScript(
        script: BossScript,
        enemyPool: PokemonConfig[],
        spawnOptions?: SpawnOptions,
    ): Promise<void> {
        const engine = this.host.turnEngine;
        const boss = engine?.getAllEnemies().find(e => (e as EnemyEntity).isBoss);
        if (!engine || !boss) return;

        const hpPct = boss.stats.hp / boss.stats.maxHp;
        while (this.bossScriptThresholds.length > 0 && hpPct <= this.bossScriptThresholds[0]) {
            this.bossScriptThresholds.shift();
            if (script === 'flee-and-chase') {
                if (engine.warpEntity(boss)) {
                    engine.addMessage('dungeon.log.boss.teleported', {
                        name: boss.speciesName,
                    });
                }
            } else if (this.host.bossArena && this.host.entityGrid && this.host.playerAdapter) {
                // MP: waves are host-authoritative — puppets receive them via
                // the enemyReinforced replication path (per-client RNG spawns
                // here produced different species/tiles on each screen)
                if (this.host.session.isActive() && !this.host.floorSync.isHosting()) continue;
                let called = 0;
                // One bound for both: this is awaited inside the round.
                const artBy = spawnArtDeadline();
                for (let i = 0; i < 2; i++) {
                    const wave = await EnemySpawner.spawnSingleEnemy(
                        this.host.stage,
                        this.host.bossArena.tiles,
                        this.host.entityGrid,
                        this.host.pokemonLoader,
                        enemyPool,
                        this.host.playerAdapter.position,
                        this.host.enemies.length,
                        spawnOptions,
                        artBy,
                    );
                    if (engine.isHalted()) {
                        wave?.destroy();
                        return;
                    }
                    // Announced only once it is really on OUR board: a wave
                    // `addEnemy` refused would otherwise stand on every
                    // screen but the host's (doc 51 §3 C).
                    if (wave && engine.addEnemy(wave)) {
                        called++;
                        this.host.floorSync.hostAnnounceReinforcement(
                            wave.id,
                            wave.speciesName,
                            wave.stats.level,
                            { ...wave.position },
                            wave.isShiny === true,
                        );
                    }
                }
                if (called > 0) {
                    engine.addMessage('dungeon.log.boss.called-help', {
                        name: boss.speciesName,
                    });
                    // Resync the scene's list (the engine owns the live array)
                    this.host.enemies = engine.getAllEnemies() as EnemyEntity[];
                }
            }
        }
    }

    /**
     * Mount the arena's own world over the fight, once the intro is over
     * and the fight is on (first visit and revisit alike): Giratina's turned,
     * inverted arena (`inverted-arena.config.ts`); nothing on any other
     * arena. Local presentation: each client mounts its own, from its own
     * board's HP, its own Reduce motion and its own leader.
     */
    mountInvertedArena(): void {
        this.dropInvertedArena();
        const row = invertedArenaFor(this.host.run.dungeon()?.id);
        if (!row) return;
        this.invertedArena = new InvertedArena(this.host.stage, row, {
            bossHpShare: () => this.bossHpShare(),
            reducedMotion: () => this.host.uiSettings.reduceMotion(),
            turnInput: turns => this.host.player?.setViewQuarterTurns(turns),
            tiles: () => this.host.dungeonRenderer ?? null,
            gridLook: look => this.host.player?.setRotationGridLook(look),
        });
    }

    /**
     * Hold a story crew member's chain of light on its live body for the
     * fight (`StoryRunCrewMember.chain`, `boss-fight-chain.ts`): Chime's,
     * on the Skyreach run; nothing on any other arena. Mounted once the
     * intro is over; local presentation, from this client's own board.
     */
    mountFightChain(): void {
        this.dropFightChain();
        const links = crewFightChains(this.host.run.storyRun?.()?.crew);
        if (links.length === 0) return;
        this.fightChain = new BossFightChain(this.host.stage, links, {
            // Each body's joints are `EnemyEntity.cinematicJoints`.
            bodies: () => this.host.turnEngine?.getAllEnemies() ?? [],
            reducedMotion: () => this.host.uiSettings.reduceMotion(),
        });
    }

    /** Take the fight's chain down at once (the outro begins, so its own `{ chains }` takes over; the floor ends). */
    dropFightChain(): void {
        this.fightChain?.destroy();
        this.fightChain = null;
    }

    /** The fight's chains as they stand, or null when none is mounted (diagnostics, specs). */
    fightChainSnapshot(): BossFightChainSnapshot[] | null {
        return this.fightChain ? this.fightChain.snapshot() : null;
    }

    /** The fight is over (the outro, a Pit trial won): turn back, give the colors back, then take it down. */
    endInvertedArena(): void {
        this.invertedArena?.end();
    }

    /** Take the arena's world down at once (the floor ends, the scene shuts down). */
    dropInvertedArena(): void {
        this.invertedArena?.destroy();
        this.invertedArena = null;
    }

    /** The turned, inverted arena as it stands, or null when none is up (diagnostics, specs). */
    invertedArenaSnapshot(): InvertedArenaSnapshot | null {
        return this.invertedArena?.active ? this.invertedArena.snapshot() : null;
    }

    /**
     * The boss side's remaining HP share on this client's board: every boss
     * body's HP over their max together. Null with no engine or no boss on
     * the board (a rebuild's gap, a fallen boss already gone): the arena
     * holds its turn on a null, and `endInvertedArena` turns it back.
     */
    private bossHpShare(): number | null {
        const engine = this.host.turnEngine;
        if (!engine) return null;
        let hp = 0;
        let max = 0;
        for (const enemy of engine.getAllEnemies()) {
            if (!(enemy as EnemyEntity).isBoss) continue;
            hp += Math.max(0, enemy.stats.hp);
            max += Math.max(0, enemy.stats.maxHp);
        }
        return max > 0 ? hp / max : null;
    }

    /** 2–4 scripted dialogue boxes before the fight (doc 03 §1). */
    async showBossIntro(): Promise<void> {
        const def = this.host.run.dungeon();
        if (!def) return;

        const count = def.boss.count ?? 1;
        const name = dungeonName(key => String(this.host.trans.instant(key)), def);
        const params = { dungeon: name, species: def.boss.species, count: String(count) };
        const keys =
            count > 1
                ? [
                      'story.dungeon.boss.intro.swarm-1',
                      'story.dungeon.boss.intro.swarm-2',
                      'story.dungeon.boss.intro.swarm-3',
                  ]
                : [
                      'story.dungeon.boss.intro.solo-1',
                      'story.dungeon.boss.intro.solo-2',
                      'story.dungeon.boss.intro.solo-3',
                  ];
        const lines = keys.map(key => this.registerText(key, params));

        const ref = this.host.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            { data: { lines }, disableClose: true, ...STORY_DIALOG_BACKDROP },
        );
        await firstValueFrom(ref.closed);
    }

    /** Parties share the negotiated flag; solo retains its save-based first visit. */
    private async decideBossVisit(): Promise<BossVisit> {
        const def = this.host.run.dungeon();
        if (!def || !this.isStoryGuardianRun()) return 'revisit';
        if (this.host.session.isActive()) return this.host.run.hostFirstClear() ? 'first' : 'revisit';
        let cleared = false;
        try {
            await this.host.progress.whenLoaded();
            cleared = this.host.progress.isCleared(def.id);
            const flag = bossFirstMetFlag(def.id);
            const firstMet = await this.host.saveService.getStoryFlag(flag);
            if (cleared && !firstMet) await this.host.saveService.setStoryFlag(flag);
            return bossVisitFor({ cleared, firstMet });
        } catch (error) {
            this.host.crashReports.reportRejection('dungeon/boss-visit')(error);
            return bossVisitFor({ cleared, firstMet: false });
        }
    }

    /**
     * Is this save still owed the boss's story reward? A raid or the pit
     * plays no story scene, so never. A failed flag read decides on the
     * cleared set alone, which is the rule's own first half.
     */
    private async decideBossRewardOwed(): Promise<boolean> {
        const def = this.host.run.dungeon();
        if (!def || !this.isStoryGuardianRun()) return false;
        try {
            await this.host.progress.whenLoaded();
            return await bossStoryRewardOwed(def.id, {
                isCleared: id => this.host.progress.isCleared(id),
                getStoryFlag: flag => this.host.saveService.getStoryFlag(flag),
            });
        } catch (error) {
            this.host.crashReports.reportRejection('dungeon/boss-reward-owed')(error);
            return !this.host.progress.isCleared(def.id);
        }
    }

    /**
     * A raid wears a real dungeon's id to borrow its tileset and spawn
     * table, but it is not that dungeon's story guardian; the pit's guardian
     * descends rather than clears. Neither plays a story scene.
     */
    private isStoryGuardianRun(): boolean {
        return !this.host.run.isRaid() && !this.host.run.isPit();
    }

    /** Solo always can; a party only while every client speaks party votes. */
    private supportsBossPartyChoices(): boolean {
        return !this.host.session.isActive() ||
            (this.host.run.partyVotesEnabled() && this.host.session.supportsPartyVotes());
    }

    /**
     * What a boss scene may read from the save: choices and beats from the
     * story record, flags from the profile (keeper-scene.ts).
     */
    private encounterMemory(recordChoices = true): EncounterMemory {
        const story = this.host.storyState;
        const save = this.host.saveService;
        return {
            getChoice: id => story.getChoice(id),
            setChoice: (id, option) => recordChoices ? story.setChoice(id, option) : Promise.resolve(),
            hasBeat: beat => story.hasBeat(beat),
            getStoryFlag: flag => save.getStoryFlag(flag),
            guestWithTeam: flag => this.storyGuestAlly(flag) !== null,
        };
    }

    /**
     * The story guest that sets `flag` on joining (`story-guests.ts`), as the
     * live ally standing on this floor with the team, or null: it is not this
     * dungeon's guest, it never came, or it fainted on the way.
     */
    private storyGuestAlly(flag: string): EnemyEntity | null {
        const ally = storyGuestOnFloor(flag, this.host.run.dungeon()?.id, this.host.entityGrid?.getAllAllies() ?? []);
        return ally as EnemyEntity | null;
    }

    /** The run's first ally that is not a story guest: the Partner a scene names (null with none on the floor). */
    private partnerAlly(): EnemyEntity | null {
        const ally = (this.host.entityGrid?.getAllAllies() ?? []).find(entity => !isStoryGuestId(entity.id));
        return (ally as EnemyEntity | undefined) ?? null;
    }

    /** The encounter this boss floor plays (boss-encounters.config.ts). */
    private async bossEncounterFor(
        ctx: BossEncounterContext,
    ): Promise<{ script: BossEncounterScript; visit: BossVisit }> {
        const visit = await this.bossVisit;
        const storyGuardian = this.isStoryGuardianRun() && this.supportsBossPartyChoices();
        if (!storyGuardian) this.storySceneFellBack = true;
        // A story Keeper (Act 2 on) plays its scene for the beat the
        // director handed this floor, not for the dungeon's first clear;
        // in a party, the beat the starter's director handed it (§3.8).
        const storyBeat = await this.sceneStoryBeat();
        const rowBeat = bossStoryBeatOf(ctx.dungeonId);
        const storyMet = rowBeat ? await this.host.storyState.hasBeat(rowBeat) : false;
        const outcome = await this.guestOutcome();
        return {
            script: bossEncounterScript(ctx.dungeonId, visit, {
                storyGuardian,
                storyState: this.encounterMemory(outcome === null || outcome === 'played'),
                storyBeat,
                storyMet,
            }),
            visit,
        };
    }

    // ─── Cinematic boss interaction (doc 03 §1, full variant) ───

    /**
     * Start the boss intro's downloads while the floor is still staging
     * (owner playtest 2026-11-04): the guardian's sprite and its Keeper
     * cast's, then every speaker's portraits once the story cast is read.
     * The intro's own spawns and its bounded portrait wait then join these
     * loads instead of starting them one after another. Waits for nothing;
     * never throws.
     */
    prewarmBossIntro(): void {
        const def = this.host.run.dungeon();
        if (!def || !this.host.prewarmCutscene) return;
        const cast = keeperCastOf(def.id);
        this.host.prewarmCutscene({
            // A species with no sprite is staged too, as the placeholder
            // (owner R7), so its body is prewarmed like any other.
            species: [def.boss.species, ...cast.species],
            // The one-shots its scenes' `{ anim }` directions play, so the
            // first one is the pose and not the stand-in while it loads. The
            // placeholder lacks most of them, and the loader skips what a
            // sprite does not have (`loadAnimations`).
            animations: keeperStageAnimationsOf(def.id, def.boss.species),
        });
        const leaderDexNo = this.host.leaderEntry?.dexNo ?? (parseInt(this.host.currentPokemonId, 10) || 1);
        void this.host.buildDungeonStoryScript().then(
            script => this.host.prewarmCutscene?.({
                dexNos: [leaderDexNo, def.boss.dexNo, script.cast.partner.dexNo, ...cast.dexNos],
            }),
            () => this.host.prewarmCutscene?.({ dexNos: [leaderDexNo, def.boss.dexNo, ...cast.dexNos] }),
        );
    }

    /**
     * `work`, counted as a cutscene's wait on its assets (the "Loading
     * scene…" cue) for as long as a scene waits on it: `bounded`, as the
     * scenes' own waits are, so a sprite still loading after the scene has
     * moved on without it does not keep the cue up.
     */
    private trackAssets<T>(work: Promise<T>): Promise<T> {
        void this.host.cutsceneCue?.track(bounded(work)).catch(() => undefined);
        return work;
    }

    /** Shared context handed to the boss cutscene script. */
    private async buildBossCutsceneCtx(): Promise<BossEncounterContext | null> {
        const def = this.host.run.dungeon();
        const arena = this.host.bossArena;
        const player = this.host.player;
        const runId = this.host.run.runInstanceId();
        const isActive = () => this.host.stage.scene.isActive() && this.host.player === player && this.host.run.runInstanceId() === runId;
        if (!def || !arena || !player || arena.bossSpawns.length === 0) return null;
        // A line asked or answered after the visit was lost: the scene's own
        // run ending (it shut down) is the cutscene's cancellation, which the
        // intro ends on cleanly; anything else is the vote's, as before.
        const sceneRun = cutsceneRunFor(this.host.stage);
        const visitLost = (): Error => sceneRun.cancelled ? new CutsceneCancelledError() : new PartyVoteCancelledError();

        const director = new CutsceneDirector(this.host.stage, {
            onFlash: () => void this.host.battleSfx.play('EVT_Battle_Flash'),
            onExclaim: () => void this.host.battleSfx.play('EVT_Emote_Exclaim_Surprised'),
        });
        const bossTile = bossCutsceneTile(arena);
        // Presentation is local: frame the guardian above our hero. The
        // distinct combat slots are applied only under the final whiteout.
        const walkInTarget = bossCutsceneCenter(arena);
        // Owed for the whole run once owed: a scene that pays twice (a
        // Keeper's gift and a scene that also plays) is still the first clear.
        const rewardOwed = await this.bossRewardOwed;
        const script = await this.host.buildDungeonStoryScript();
        const witnessedSkip = await (this.witnessedSkip ??= this.readWitnessedSkip());
        return {
            director,
            music: this.host.musicService,
            sfx: this.host.battleSfx,
            player,
            playerDexNo: this.host.leaderEntry?.dexNo ?? (parseInt(this.host.currentPokemonId, 10) || 1),
            boss: { species: def.boss.species, dexNo: def.boss.dexNo },
            dungeonId: def.id,
            runSeed: this.host.run.runSeed(),
            runId,
            progress: this.host.progress,
            isActive,
            setEncounterStep: step => {
                if (isActive() && this.bossEncounterState?.dungeonId === def.id) this.bossEncounterState.step = step;
            },
            setResultsHeading: results => {
                if (isActive()) this.resultsHeading = { ...results };
            },
            firstVisit: (await this.bossVisit) === 'first',
            storyRewardOwed: () => rewardOwed,
            partyChoice: choice => {
                if (!isActive()) return Promise.reject(new PartyVoteCancelledError());
                return this.bossPartyChoice(choice);
            },
            spawn: async (species, pos) => {
                if (!isActive()) return null;
                // A species with no sprite anywhere (Zarude, 893) stands
                // as the placeholder with its name over it (owner R7: "missing
                // pokemon sprites should still appear instead of being
                // invisible"); `spawnCutsceneActor` writes the name.
                const actor = await this.trackAssets(this.host.spawnCutsceneActor(species, pos));
                if (!isActive()) { actor?.destroy(); return null; }
                if (actor) {
                    this.actorSpecies.set(actor, species);
                    this.bossCameos.push(actor);
                    this.bossScene?.camera.refresh();
                }
                return actor;
            },
            passWithoutFight: options => this.passBossWithoutFight(options, isActive),
            script,
            // StorySayService, not a dialog per batch: consecutive beats
            // reuse the box that is already open, so the panel and the
            // speaker's portrait never blink out between two sentences.
            say: async lines => {
                if (!isActive()) throw visitLost();
                // The scene is talking: whatever it still waits on, it is
                // not "loading" any more.
                this.host.cutsceneCue?.clear();
                // The boss scene frames around the box: measure it once it
                // has settled, in case it is taller than assumed.
                this.measureBossSceneBoxSoon();
                const result = await this.host.storySay.say(lines, { disableClose: true, ...STORY_DIALOG_BACKDROP });
                if (!isActive()) throw visitLost();
                // A closed batch is the scene's next step, which the host orders.
                this.announceSceneStep();
                return result;
            },
            spawnLoneBoss: async pos => {
                if (!isActive()) return null;
                // The same rule as the cast's `spawn`: a guardian with no
                // sprite anywhere (Okidogi, 1014) stands as the placeholder,
                // named, and the reveal beat's "!" lands on that body.
                const lone = await this.trackAssets(this.host.spawnCutsceneActor(def.boss.species, pos));
                if (!isActive()) { lone?.destroy(); return null; }
                if (lone) this.actorSpecies.set(lone, def.boss.species);
                this.bossSceneStaged(lone);
                return lone;
            },
            bossRevealed: lone => {
                if (isActive()) this.guardianShouts(def.boss.species, lone);
            },
            placeGoldenChest: pos => this.placeGoldenChest(pos),
            // Chest money is run-locked (doc 03): profile-credited only on
            // a successful exit — parking mid-run can't bank it early.
            // Paid only while the save is owed it (`boss-story-reward.ts`),
            // whatever the caller asked: the scene's line follows
            // `storyRewardOwed`, this is the gate.
            awardMoney: amount => {
                if (!rewardOwed) return;
                const paid = Math.round(
                    amount * (this.host.playerAdapter ? iqMoneyMultiplier(this.host.playerAdapter) : 1),
                );
                this.storyRewardPaid += paid;
                this.host.dungeonTurnStore.earnRunMoney(paid);
            },
            // What the story reward is sized by (`bossStoryRewardMoney`).
            dungeonLevel: this.host.run.dl(),
            walkAlliesTo: center => this.walkAlliesToFlank(center),
            walkInTarget,
            bossTile,
            // The stage a bespoke encounter may reach for (Lugia's gray sea).
            scene: this.host.stage,
            setGraypatch: on => this.host.setGraypatch(on),
            healGraypatch: ms => this.host.healGraypatch(ms),
            reducedMotion: () => this.host.uiSettings.reduceMotion(),
            partnerBody: () => (isActive() ? this.partnerCutsceneBody() : null),
            guestBody: flag => {
                const ally = isActive() ? this.storyGuestAlly(flag) : null;
                return ally ? this.allyCutsceneBody(ally) : null;
            },
            reframe: () => this.bossScene?.camera.refresh(),
            cameraTarget: point => this.bossScene?.camera.clampTarget(point) ?? point,
            placeSound: this.host.placeSound,
            skyPulses: () => this.skyPulses(),
            // The roll is this client's own: its save, its pace. Not a box,
            // so it is not a step of the scene the host orders.
            rollCredits: async credits => {
                if (!isActive()) throw visitLost();
                const data = await creditsRollData(credits, this.encounterMemory(false), script);
                if (!isActive()) throw visitLost();
                this.host.cutsceneCue?.clear();
                this.host.storySay.close();
                await firstValueFrom(this.host.dialogService.openDialog(CREDITS_ROLL_DIALOG, { data }).closed);
                if (!isActive()) throw visitLost();
            },
            ...(witnessedSkip ? { witnessedSkip } : {}),
            // A Hiding floor said its peeks on the floor: the intro does not say them again.
            peeksPlayed: this.hiding !== null,
            declareKeeperAnimations: spec => {
                if (!isActive()) return;
                const needs = keeperSceneAnimations(spec, def.boss.species);
                this.host.declareCutsceneAnimations?.([...needs.stage, ...keeperShapeAnimations(needs.shapes, script.cast)]);
                if (needs.hero.length) void player.preloadAnimations(needs.hero);
                if (needs.partner.length) void this.partnerCutsceneBody()?.preloadAnimations(needs.partner);
            },
        };
    }

    /**
     * The Partner as a Keeper scene directs it: the run's first ally that is
     * not a story guest (the party's slot 1, the story's Partner; a guest
     * left standing when the Partner has fainted is still the guest), walked straight to its tile with
     * the entity grid kept in step, as the walk-in does
     * (`walkAlliesToFlank`). Null with no ally on the floor (a co-op run is
     * leader-only).
     */
    private partnerCutsceneBody(): CutsceneBody | null {
        const ally = this.partnerAlly();
        return ally ? this.allyCutsceneBody(ally) : null;
    }

    /** A live ally as a Keeper scene directs it, walked with the entity grid kept in step; null for one with no cinematic body. */
    private allyCutsceneBody(ally: EnemyEntity): CutsceneBody | null {
        if (typeof ally.cinematicTarget !== 'function') return null;
        const moveOnGrid = (from: GridPosition) => this.host.entityGrid?.moveEntity(ally, from, { ...ally.position });
        return {
            target: () => ally.cinematicTarget(),
            facing: () => ally.direction,
            face: direction => ally.cinematicFace(direction),
            walkTo: async (tile, { speedPxPerSec, snap }) => {
                const from = { ...ally.position };
                if (from.x === tile.x && from.y === tile.y) return;
                if (snap) ally.warpTo(tile, stageDirection(tile.x - from.x, tile.y - from.y));
                else await ally.cinematicWalkTo(tile, speedPxPerSec);
                moveOnGrid(from);
            },
            playOnce: (name, fallback, maxMs) => ally.cinematicPlayOnce(name, fallback, maxMs),
            preloadAnimations: names => ally.preloadAnimations(names),
            dance: async ({ reducedMotion }) => {
                if (typeof ally.cinematicDance === 'function') await ally.cinematicDance(reducedMotion);
            },
            joints: () => (typeof ally.cinematicJoints === 'function' ? ally.cinematicJoints() : null),
        };
    }

    /**
     * Where every party member stands when the boss cutscene hands over to
     * the fight: the arena's `partySpawns` formation re-anchored on the
     * walk-in center, handed out by party order (sorted peer id — the one
     * ordering every client already agrees on, and unlike join order it is
     * the same list everywhere).
     *
     * Derived, never negotiated: each client places its OWN player from this
     * map and mirrors the rest, so nobody sends a "spawn me here" intent and
     * nobody has to be displaced off a tile a teammate already holds.
     */
    private bossFormation(): Map<string, GridPosition> {
        const arena = this.host.bossArena;
        if (!arena || arena.bossSpawns.length === 0) return new Map();
        // The run's entrants (doc 50 §7a.5), deliberately not peersOnFloor:
        // arrivals are staggered, so a floor-filtered list would give two
        // clients two different formations for the same fight — and not the
        // whole party either, which held a slot open for a member in town.
        const ids = this.host.session.isActive()
            ? runEntrants(this.host.session.selfId, this.host.session.peers())
            : [this.host.session.selfId];
        const data = this.host.dungeonRenderer?.getDataManager();
        return assignArenaSlots(
            ids,
            arenaSlotsAround(arena, bossCutsceneCenter(arena)),
            (tx, ty) => {
                const tile = data?.getTileAt(tx, ty);
                return !!tile && tile.type !== 0;
            },
        );
    }

    /**
     * Cutscene: the WHOLE party falls in behind the walk-in target — the
     * local player's allies as live entities, and each party peer as a
     * display-only stand-in (their leader species) that walks in from the
     * spawn tile. Presentation flanks stay behind this client's hero; combat
     * slots are independent and take over only under the final whiteout.
     * Allies (solo only, party runs are leader-only) use the same flanks.
     */
    private async walkAlliesToFlank(center: GridPosition): Promise<void> {
        const allies = (this.host.entityGrid?.getAllAllies() ?? []) as EnemyEntity[];
        const peers = this.bossFlankPeers();
        const flanks = bossCutsceneFlanks(center, allies.length + peers.length);

        const allyWalks = allies.slice(0, flanks.length).map(async (ally, i) => {
            if (typeof ally.cinematicWalkTo !== 'function') return;
            const from = { ...ally.position };
            await ally.cinematicWalkTo(flanks[i], 72);
            this.host.entityGrid?.moveEntity(ally, from, { ...ally.position });
        });

        const entrance = this.host.bossArena?.playerSpawn;
        // Each stand-in walks in from the tile its peer actually arrived on,
        // so the cutscene mirrors what that client is really doing.
        const arrivals =
            entrance && peers.length > 0
                ? this.host.mpSpawnAssignments(entrance.x, entrance.y)
                : new Map<string, GridPosition>();
        const standInWalks = peers.map(async (peer, index) => {
            const slot = flanks[allies.length + index];
            const from = arrivals.get(peer.peerId) ?? entrance;
            if (!slot || !from) return;
            const actor = await this.host.spawnCutsceneActor(
                peer.species,
                from,
                peerSpriteVariant(peer, 'dungeon'),
            );
            if (!actor) return;
            this.actorSpecies.set(actor, peer.species);
            this.bossStandIns.push(actor);
            const targetX = tileToWorld(slot.x);
            const targetY = tileToWorld(slot.y);
            const dist = Math.hypot(targetX - actor.sprite.x, targetY - actor.sprite.y);
            actor.driver?.playWalk('up');
            await new Promise<void>(resolve => {
                this.host.stage.tweens.add({
                    targets: [actor.sprite, actor.shadow],
                    x: targetX,
                    y: targetY,
                    duration: Math.max(1, (dist / 72) * 1000),
                    ease: 'Linear',
                    onComplete: () => {
                        actor.driver?.setIdle('up');
                        resolve();
                    },
                });
            });
        });

        await Promise.all([...allyWalks, ...standInWalks]);
    }

    /** The party peers a boss cutscene stages as stand-ins (this floor's). */
    private bossFlankPeers() {
        return this.host.session.isActive()
            ? this.host.session.peersOnFloor(this.host.dungeonTurnStore.floorNumber())
            : [];
    }

    /** How many flank slots the walk-in fills: our allies, then the peers. */
    private bossFlankCount(): number {
        return (this.host.entityGrid?.getAllAllies().length ?? 0) + this.bossFlankPeers().length;
    }

    // ─── The boss scene's camera (boss-scene-camera.ts) ───

    /**
     * Take the camera for a boss scene and ease it onto the cast. `planned`
     * is the walk-in's destination tiles, which stand in for the party until
     * the lone boss appears (by then the party is standing on them).
     */
    private openBossScene(ctx: BossCutsceneContext, planned: GridPosition[] | null): void {
        void this.closeBossScene(true);
        const camera = new BossSceneCamera({
            camera: this.host.stage.cameras.main,
            reducedMotion: () => this.host.uiSettings.reduceMotion(),
            cast: () => this.bossSceneCast(),
            covers: () => this.bossSceneCovers(),
            cssPerViewPx: () => (this.bossSceneCanvasBox()?.height ?? 0) / (this.host.stage.cameras.main.height || 1),
            speaker: () => this.bossSceneSpeaker(),
            // Unclamped: the scene lifts the floor's bounds while it holds the
            // camera, and `BossSceneCamera` clamps a painted arena's itself.
            leader: zoom => this.host.leaderFollowCenter(zoom, false),
            refollow: () => this.host.followLeader(),
            stage: () => this.host.bossBackdrop?.paintedRect() ?? null,
            floor: () => this.bossSceneFloor(),
        });
        const talk = new TalkStaging({
            bodies: () => this.bossTalkBodies(ctx),
            speaker: () => this.host.storySay.currentSpeaker(),
            hero: () => ({ who: 'hero', dexNo: ctx.playerDexNo }),
        });
        let talking = true;
        const step = (_time: number, delta: number) => {
            camera.step(delta);
            if (!talking) return;
            try {
                talk.step();
            } catch (error) {
                // Presentation only: a fault stops the turning, never the scene, and is reported once.
                talking = false;
                this.host.crashReports.reportRejection('dungeon/talk-staging')(error);
            }
        };
        const pin = () => camera.pin();
        this.bossScene = {
            camera,
            step,
            pin,
            bossDexNo: ctx.boss.dexNo,
            heroDexNo: ctx.playerDexNo,
            bossTile: ctx.bossTile,
            planned,
            lone: null,
            lastBossBounds: null,
            heroSlot: null,
            talk,
        };
        this.host.stage.events.on('update', step);
        this.host.stage.events.on(Phaser.Scenes.Events.POST_UPDATE, pin);
        camera.frame();
    }

    /**
     * Hand the camera back: eased onto the leader and the dungeon's zoom
     * (cut under Reduce motion, or `immediate` on a failed scene), the
     * follow re-armed. Resolves when it is — input opens after.
     */
    private async closeBossScene(immediate = false): Promise<void> {
        const scene = this.bossScene;
        if (!scene) return;
        this.bossCameos = [];
        scene.talk.end();
        await scene.camera.release(immediate);
        this.host.stage.events.off('update', scene.step);
        this.host.stage.events.off(Phaser.Scenes.Events.POST_UPDATE, scene.pin);
        if (this.bossScene === scene) this.bossScene = null;
    }

    /**
     * Everyone in a boss or Keeper scene a line can be said by: the hero,
     * the Partner (the run's first ally), the lone boss, the cast a scene
     * spawned and the peers' stand-ins.
     */
    private bossTalkBodies(ctx: BossCutsceneContext): TalkBody[] {
        const scene = this.host.stage;
        const bodies: TalkBody[] = [];
        const player = this.host.player;
        if (player?.sprite) {
            bodies.push(spriteTalkBody({
                sprite: player.sprite,
                species: ctx.script.cast.hero.species,
                dexNo: ctx.playerDexNo,
                who: 'hero',
                facing: () => player.direction,
                turn: direction => player.face(direction),
                busy: () => scene.tweens.isTweening(player.sprite!),
                // The fight starts from the hero's facing: hand it back as the scene left it.
                persistent: true,
            }));
        }
        const ally = this.partnerAlly() ?? undefined;
        const allyAt = ally && typeof ally.cinematicTarget === 'function' ? ally.cinematicTarget() : null;
        if (ally && allyAt) {
            bodies.push({
                ref: allyAt,
                species: ally.speciesName,
                who: 'partner',
                at: () => {
                    const at = ally.cinematicTarget();
                    return at ? { x: at.x, y: at.y } : null;
                },
                facing: () => ally.direction,
                turn: direction => ally.cinematicFace(direction),
                busy: () => scene.tweens.isTweening(allyAt),
                persistent: true,
            });
        }
        // Every other ally on the floor (a story guest such as Chime, a third
        // member) answers its own lines by species, and keeps its facing for the fight.
        // A peer's mirror is not this client's to stage (its stand-in is, below).
        const others = (this.host.entityGrid?.getAllAllies() ?? []).filter(entity => !entity.isRemotePeer) as EnemyEntity[];
        for (const other of others) {
            if (other === ally || other.stats.hp <= 0 || typeof other.cinematicTarget !== 'function') continue;
            const otherAt = other.cinematicTarget();
            if (!otherAt) continue;
            bodies.push({
                ref: otherAt,
                species: other.speciesName,
                at: () => {
                    const at = other.cinematicTarget();
                    return at ? { x: at.x, y: at.y } : null;
                },
                facing: () => other.direction,
                turn: direction => other.cinematicFace(direction),
                busy: () => scene.tweens.isTweening(otherAt),
                persistent: true,
            });
        }
        const lone = this.bossScene?.lone;
        for (const actor of [...(lone ? [lone] : []), ...this.bossCameos, ...this.bossStandIns]) {
            const species = this.actorSpecies.get(actor);
            const driver = actor.driver;
            if (!species || !driver || !actor.sprite.scene) continue;
            bodies.push(spriteTalkBody({
                sprite: actor.sprite,
                species,
                ...(actor === lone ? { dexNo: ctx.boss.dexNo } : {}),
                facing: () => driver.facing,
                turn: direction => driver.setIdle(direction),
                busy: () => (driver.posed ?? false) || scene.tweens.isTweening(actor.sprite),
            }));
        }
        return bodies;
    }

    /**
     * The map a boss scene stands on, WORLD px (`BossSceneCameraHost.floor`):
     * the arena's painting where it has one, otherwise the arena's tiles.
     * The camera keeps every framing on it (owner playtest 2026-11-29).
     */
    private bossSceneFloor(): Rect | null {
        const painted = this.host.bossBackdrop?.paintedRect() ?? null;
        if (painted) return painted;
        return arenaFloorRect(this.host.bossArena);
    }

    /** The lone boss is on screen (or failed to load): frame the real cast. */
    private bossSceneStaged(lone: CutsceneActor | null): void {
        const scene = this.bossScene;
        if (!scene) return;
        scene.lone = lone;
        scene.planned = null;
        scene.camera.refresh();
    }

    /** Everyone in the boss scene, as sprite bounds (WORLD px). */
    private bossSceneCast(): Rect[] {
        const scene = this.bossScene;
        if (!scene) return [];
        const hero = this.host.player?.sprite ? spriteBounds(this.host.player.sprite) : null;
        const tile = DungeonConfig.TILE.TILE_SIZE;
        // An unseen body is drawn the hero's size: a party member's frame is
        // within a tile of it, and the margin covers the rest.
        const slot = (at: GridPosition): Rect =>
            rectAround(tileToWorld(at.x), tileToWorld(at.y), hero?.width ?? tile, hero?.height ?? tile);
        const cast: Rect[] = [this.bossSceneBossRect(scene)];
        if (scene.planned) {
            cast.push(...scene.planned.map(slot));
            return cast;
        }
        const heroAt = scene.heroSlot ?? hero;
        if (heroAt) cast.push(heroAt);
        for (const ally of this.host.entityGrid?.getAllAllies() ?? []) cast.push(slot(ally.position));
        for (const actor of [...this.bossStandIns, ...this.bossCameos]) {
            // A cameo pinned to a painting or a blank stage is not on the floor.
            if (actor.sprite.scene && standsInWorld(actor.sprite)) cast.push(spriteBounds(actor.sprite));
        }
        for (const ghost of this.host.ghostSprites.values()) {
            if (ghost.sprite.visible) cast.push(spriteBounds(ghost.sprite));
        }
        return cast;
    }

    /**
     * The boss: its sprite once it is on screen, otherwise two tiles square
     * on its tile — before it appears, and after the outro turns it into a
     * chest, so the frame does not jump when it comes and goes. After the
     * intro's white destroys the lone boss, its last bounds: the real boss
     * the white clears on stands on the same tile with the same frame.
     */
    private bossSceneBossRect(scene: BossSceneState): Rect {
        const lone = scene.lone?.sprite;
        if (lone?.scene) {
            scene.lastBossBounds = spriteBounds(lone);
            return scene.lastBossBounds;
        }
        if (scene.lastBossBounds) return scene.lastBossBounds;
        const size = DungeonConfig.TILE.TILE_SIZE * 2;
        return rectAround(tileToWorld(scene.bossTile.x), tileToWorld(scene.bossTile.y), size, size);
    }

    /** The speaker of the line on screen, when it is the boss or our hero. */
    private bossSceneSpeaker(): Rect | null {
        const scene = this.bossScene;
        const who = this.host.storySay.currentSpeaker();
        if (!scene || !who) return null;
        if (who.dexNo === scene.bossDexNo) return this.bossSceneBossRect(scene);
        if (who.dexNo === scene.heroDexNo && this.host.player?.sprite) return spriteBounds(this.host.player.sprite);
        return null;
    }

    /**
     * What is drawn over the canvas, in the camera's view px: the HUD's top
     * bar and the story box with its face — measured, or estimated until a
     * box has been seen on this floor.
     */
    private bossSceneCovers(): Cover[] {
        const canvas = this.bossSceneCanvasBox();
        if (!canvas) return [];
        const cam = this.host.stage.cameras.main;
        const view = (rects: CssRect[], edge: Cover['edge']): Cover[] =>
            rects.flatMap(rect => {
                const at = cssToViewRect(rect, canvas, cam.width, cam.height);
                return at ? [{ ...at, edge }] : [];
            });
        // A phone folds the HUD's corners for the scene (PhoneLayoutService);
        // read the same signal rather than measure a fade still running.
        // The floor pill stays up when the corners fold, so its band does too.
        const hud = [
            ...(this.host.phoneLayout.hudFolded() ? [] : measureHudCovers()),
            ...measureHudTopBand(canvas),
        ];
        return [
            ...view(hud, 'top'),
            ...view(this.bossSceneBoxCovers ?? this.estimateBossSceneBox(canvas), 'bottom'),
            ...view(this.host.phoneLayout.hudFolded() ? [] : measureHudCovers(document, 'bottom'), 'bottom'),
        ];
    }

    private bossSceneCanvasBox(): CanvasBox | null {
        const canvas = this.host.stage.game.canvas;
        if (!canvas || typeof document === 'undefined') return null;
        const box = canvas.getBoundingClientRect();
        return box.width > 0 && box.height > 0 ? box : null;
    }

    /** The story box as it will open on this screen (scene-covers.ts). */
    private estimateBossSceneBox(canvas: CanvasBox): CssRect[] {
        const magnification =
            liveUiMagnification() ??
            Number(computeUiScaleVars(canvas.width, canvas.height, this.host.uiSettings.scale())['--ui-magnification']);
        return estimateStoryBoxCovers(window.innerWidth, window.innerHeight, magnification, {
            compact: this.host.phoneLayout.phone(),
            insets: readStoryInsets(document.documentElement),
        });
    }

    /**
     * Measure the story box once its entry animation has settled. The first
     * box seen replaces the estimate; after that only a TALLER one does, so
     * the framing can widen once for a long line and never breathes back.
     */
    private measureBossSceneBoxSoon(): void {
        this.measureBossSceneBoxWhile(() => false);
    }

    /**
     * Measure the box once it has settled, and again every
     * `dialogSettleMs` while `open()` holds: a party vote's box grows as its
     * replies appear, after the prompt has typed, and keeps that height for
     * the lines after it. Measured only after the next `say`, it re-framed
     * the scene on the line after the reply: on Mew's "Wrong!", the camera
     * moved away from a box that had not changed (owner playtest 2026-11-29).
     * Measured while the vote is open, the framing widens as the question's
     * box does, and the reply moves nothing.
     */
    private measureBossSceneBoxWhile(open: () => boolean): void {
        if (!this.bossScene) return;
        const scene = this.bossScene;
        this.host.stage.time.delayedCall(BALANCE.bossSceneCamera.dialogSettleMs, () => {
            if (this.bossScene !== scene || typeof document === 'undefined') return;
            this.measureBossSceneBox(scene);
            if (open()) this.measureBossSceneBoxWhile(open);
        });
    }

    /** A boss scene's box is still changing height, or its camera still moving. */
    private bossSceneUnsettled(): boolean {
        const scene = this.bossScene;
        if (!scene || typeof document === 'undefined') return false;
        return storyBoxSettling() || scene.camera.moving;
    }

    /** Measure the box now: a taller one than known re-frames the scene. */
    private measureBossSceneBox(scene: BossSceneState): void {
        const measured = measureStoryBoxCovers();
        const known = this.bossSceneBoxCovers;
        if (measured.length > 0 && !(known && topmost(measured) >= topmost(known) - 1)) {
            this.bossSceneBoxCovers = measured;
            scene.camera.refresh();
        }
    }

    /**
     * A vote was answered: before the script says the reply, let the
     * question's box finish changing height, frame around it, and let that
     * re-frame land. The poll above runs on the GAME clock, every
     * `dialogSettleMs`, and the box grows on the page's after its replies
     * appear; an answer inside that gap (the e2e reader answers within a
     * few frames, a pad player or a co-op vote can too) left the growth to
     * be measured on the reply line, and the camera moved on the reply: on
     * Mew's "Right!" in an e2e run on two pinned CPUs (2026-11-30), and on
     * a loaded box on "Wrong!", which `boss-encounters.spec.ts` forbids
     * (the owner's report of 2026-11-29). Waiting here keeps that move on
     * the question's box. When the box is already still and the camera at
     * rest nothing waits (`bossSceneUnsettled`), and the reply follows in
     * the same task.
     */
    private async settleBossSceneForReply(): Promise<void> {
        const scene = this.bossScene;
        if (!scene) return;
        await storyBoxAtRest(BALANCE.bossSceneCamera.replySettleMaxMs);
        if (this.bossScene !== scene) return;
        this.measureBossSceneBox(scene);
        await scene.camera.whenStill();
    }

    /**
     * Cinematic intro: resolves once the boss swarm is spawned and the
     * screen has faded back in — the engine's run() starts right after.
     */
    async runBossIntroCinematic(
        enemyPool: PokemonConfig[],
        spawnOptions?: SpawnOptions,
    ): Promise<void> {
        const engine = this.host.turnEngine;
        const grid = this.host.entityGrid;
        const player = this.host.player;
        const runId = this.host.run.runInstanceId();
        const visitActive = () => this.host.stage.scene.isActive() && this.host.turnEngine === engine &&
            this.host.entityGrid === grid && this.host.player === player && this.host.run.runInstanceId() === runId;
        const ctx = await this.buildBossCutsceneCtx();
        const active = () => visitActive() && ctx?.isActive?.() !== false;
        if (!active()) return;
        if (!ctx || !engine) {
            // Missing pieces (shouldn't happen) — fall back to the classic intro
            const bosses = await this.spawnBosses();
            if (!active()) { this.discardBosses(bosses, grid); return; }
            this.host.enemies = bosses;
            engine?.setEnemies(bosses);
            this.host.seedFloorSyncEnemies();
            await this.showBossIntro();
            if (!active()) return;
            return;
        }

        const gridFrom = { ...ctx.player.currentGridPosition };
        this.bossEncounterState ??= {
            dungeonId: ctx.dungeonId, firstVisit: ctx.firstVisit,
            step: null, promptKey: null, openChoice: false, outcome: null,
        };
        this.host.session.updateLocalStatus({ inCutscene: 1 });
        this.host.cutsceneActive = true;
        this.host.bossIntroActive = true;
        ctx.player.turnLocked = true;
        this.host.refreshLeaderSwitchLock();
        // The party's scene opens: the host orders it, a guest plays its own
        // copy of the lines at its own pace (scene-sync.ts).
        this.enterScenePhase('intro');
        try {
            await this.host.preloadCutscenePortraits([
                ctx.playerDexNo,
                ctx.boss.dexNo,
                ctx.script.cast.partner.dexNo,
            ]);
            if (!active()) return;
            // Frame the room the party is about to walk up into: the tiles it
            // is walking TO, and the boss's.
            this.openBossScene(ctx, [
                ctx.walkInTarget,
                ...bossCutsceneFlanks(ctx.walkInTarget, this.bossFlankCount()),
            ]);
            try {
                const { script } = await this.bossEncounterFor(ctx);
                if (!active()) return;
                try {
                    await script.intro(ctx);
                    if (!isGuardianTemplate(script) && !this.supportsBossPartyChoices()) throw new PartyVoteUnsupportedError();
                } catch (error) {
                    if (!(error instanceof PartyVoteUnsupportedError) || !active()) throw error;
                    // A newly connected legacy peer plays the original combat encounter.
                    // Discard presentation and partial votes; no ballot outcome is invented.
                    this.storySceneFellBack = true;
                    this.host.storySay.close();
                    this.host.cutsceneStage?.destroyAll();
                    this.bossStandIns = [];
                    this.bossPassedWithoutFight = false;
                    this.host.run.setPartyVotesEnabled(false);
                    await GUARDIAN_TEMPLATE_SHORT.intro(ctx);
                }
            } finally {
                this.host.cutsceneCue?.clear();
                // Own the whole presentation cast, including a stand-in whose
                // asset load finished late and an actor left by a failed beat.
                if (active()) {
                    // The talk is over: the hero and the Partner face the way
                    // the scene left them, so the fight does not start with
                    // the hero turned to whoever spoke last.
                    this.bossScene?.talk.end();
                    this.host.cutsceneStage?.destroyAll();
                    this.bossStandIns = [];
                    this.host.resyncPlayerGrid(gridFrom);
                    this.settleBossFormation();
                }
            }

            if (!active()) return;
            if (this.bossPassedWithoutFight) {
                await ctx.director.fadeFromWhite(700);
                if (!active()) return;
                await this.closeBossScene();
                if (!active()) return;
                // The party agreed by vote: no fight, the scene is over.
                this.enterScenePhase('done');
                await this.commitBossPass(() => active());
                return;
            }
            if (this.bossEncounterState) this.bossEncounterState.outcome = 'fight';
            // A guest who read faster than the host does NOT start the fight
            // (owner report 2026-11-28: it built its own, and was handed the
            // outro while the host was still in it). It is done reading, so
            // it says so to the party, and holds on the white until the
            // host's stream says the fight is on, with a notice saying why.
            if (!this.leadsScene()) {
                this.host.session.updateLocalStatus({ inCutscene: 0 });
                await this.waitForSceneGate('battle', active);
                if (!active()) return;
            }
            // Screen is white: only the registry's combatants survive. A
            // guest who got here late skips the ones the host's stream has
            // already seen fall, so both boards hold the same actors.
            const fallen = new Set(this.leadsScene() ? [] : this.host.floorSync.sharedEnemyRoster()?.defeated ?? []);
            if (!await this.openBattle(fallen, active, enemyPool, spawnOptions)) return;
            await ctx.director.fadeFromWhite(700);
            if (!active()) return;
            // The white has cleared on the fight: an arena with a world of
            // its own turns it on now (Giratina's, doc 70 §14 item 11).
            this.mountInvertedArena();
            this.host.session.updateLocalStatus({ inCutscene: 0 });
            // The white clears on the framed arena, real bosses in place;
            // then the camera eases home to the leader before input opens.
            // A teammate still reading holds the fight either way.
            await Promise.all([this.closeBossScene(), this.waitForBossReaders()]);
            if (!active()) return;
        } catch (error) {
            // The scene shut down under the intro (`cutscene-run.ts`): the
            // script stopped at the step it reached, and the scene's shutdown
            // reset the floor, so it ends as every other `!active()` exit here.
            // A party vote cancelled because the visit was lost (a new run,
            // another leader, the party left: `visitLost`, `bossPartyChoice`)
            // is the same normal end, not a crash (Sentry 2026-12-02,
            // "PartyVoteCancelledError: Party vote cancelled"). On a visit
            // that is still live a cancelled vote would leave the floor with
            // no fight, so that one is still a fault and is still thrown.
            if (isCutsceneCancelled(error)) return;
            if (error instanceof PartyVoteCancelledError && !active()) return;
            throw error;
        } finally {
            if (active()) {
                void this.closeBossScene(true);
                this.host.session.updateLocalStatus({ inCutscene: 0 });
                this.host.cutsceneActive = false;
                this.host.bossIntroActive = false;
                this.host.refreshLeaderSwitchLock();
            }
        }
    }

    private discardBosses(bosses: readonly EnemyEntity[], grid: EntityGrid | undefined): void {
        for (const boss of bosses) { grid?.remove(boss); boss.destroy(); }
    }

    /**
     * The registry's combatants on the board, less the `fallen` the party's
     * stream has already seen go down, and the fight open. False when the
     * visit ended while they loaded.
     */
    private async openBattle(
        fallen: ReadonlySet<string>,
        active: () => boolean,
        enemyPool: PokemonConfig[],
        spawnOptions?: SpawnOptions,
    ): Promise<boolean> {
        const grid = this.host.entityGrid;
        const spawned = await this.spawnBosses();
        if (!active()) { this.discardBosses(spawned, grid); return false; }
        this.discardBosses(spawned.filter(boss => fallen.has(boss.id)), grid);
        const bosses = spawned.filter(boss => !fallen.has(boss.id));
        this.host.enemies = bosses;
        this.host.turnEngine?.setEnemies(bosses);
        this.host.seedFloorSyncEnemies();
        this.armBossScript(enemyPool, spawnOptions);
        // The host's swarm is on the board (and seeded, so a guest's
        // snapshot carries it): the fight is on, for the whole party.
        this.enterScenePhase('battle');
        // A crew member fighting on its chain (Chime's, doc 70 §14 item
        // 8) is bound before the white clears, so the chain the intro
        // showed is still there when the fight is.
        this.mountFightChain();
        return true;
    }

    /**
     * We joined a party already in this arena (a reload, a late join): stand
     * in the fight as the party's stream has it. True when that settled how
     * this client enters: straight into the fight, less the guardians already
     * down (none left ends it for us as for the party, `recheckAnnihilation`),
     * or out with a party that passed the boss by without one. False when the
     * party is not at the fight yet, or nobody is left in the arena to say:
     * the intro is ours to play, and the votes already settled in it are
     * replayed to us (`PartyVoteService`).
     *
     * Reading the intro again over a fight that is on would hold every
     * teammate's turn (`waitForBossReaders`).
     */
    async joinFight(enemyPool: PokemonConfig[], spawnOptions?: SpawnOptions): Promise<boolean> {
        const engine = this.host.turnEngine;
        const player = this.host.player;
        const runId = this.host.run.runInstanceId();
        const active = () => this.host.stage.scene.isActive() && this.host.turnEngine === engine &&
            this.host.player === player && this.host.run.runInstanceId() === runId;
        // The floor is asked for as it is built (`FloorSyncService.startFloor`)
        const { floorSync, session } = this.host;
        const started = Date.now();
        while (
            active() && session.isActive() && !this.sharedScene() && floorSync.isCatchingUp() &&
            Date.now() - started < BALANCE.partySceneWait.legacyHostMs
        ) {
            await new Promise<void>(resolve => setTimeout(resolve, BALANCE.partySceneWait.pollMs));
        }
        if (!active()) return true;
        const shared = this.sharedScene();
        if (!shared || shared.sceneId !== this.sceneId() || scenePhaseRank(shared.phase) < scenePhaseRank('battle')) return false;
        const roster = floorSync.sharedEnemyRoster();
        const fallen = new Set(roster?.defeated ?? []);
        const fought = [...Object.keys(roster?.enemies ?? {}), ...fallen].some(id => id.startsWith('boss-'));
        if (shared.phase === 'done' && !fought) {
            this.bossPassedWithoutFight = true;
            this.enterScenePhase('done');
            await this.commitBossPass(active);
            return true;
        }
        mplog('host', `scene ${this.sceneId()}: joined in ${shared.phase} — ${fallen.size} already down`);
        if (!await this.openBattle(fallen, active, enemyPool, spawnOptions)) return true;
        const dungeonId = this.host.run.dungeon()?.id ?? '';
        void this.host.musicService.play(bossFightTrack(dungeonId) ?? BOSS_CUTSCENE_BGM.fight, { crossfadeMs: 400 });
        this.mountInvertedArena();
        return true;
    }

    private bossVoteVoters(): readonly string[] {
        if (!this.host.session.isActive()) return [this.host.session.selfId];
        return this.host.floorSync.floorHostCandidates(this.host.dungeonTurnStore.floorNumber());
    }

    private async bossPartyChoice(choice: BossPartyChoice): Promise<string> {
        if (!this.supportsBossPartyChoices()) throw new PartyVoteUnsupportedError();
        const dungeonId = this.host.run.dungeon()!.id;
        const runId = this.host.run.runInstanceId();
        const player = this.host.player;
        const script = await this.host.buildDungeonStoryScript();
        if (!this.host.stage.scene.isActive() || this.host.run.runInstanceId() !== runId || this.host.player !== player) {
            throw new PartyVoteCancelledError();
        }
        const baseId = `boss:${runId}:${dungeonId}:${choice.step}`;
        let localRetry = false;
        for (;;) {
            const voteId = localRetry ? `${baseId}:solo` : baseId;
            const line = script.choice(voteId, choice.promptKey, choice.optionKeys, choice.speaker);
            if (line.choice) line.choice.options = line.choice.options.map(option => ({
                ...option,
                label: option.key.startsWith('story.') ? script.t(option.key) : option.label,
            }));
            const controller = new AbortController();
            this.bossChoiceAbort = controller;
            let choose!: (option: string | null) => void;
            const ballot = new Promise<string | null>(resolve => { choose = resolve; });
            const result = this.host.partyVote.run({
                voteId, options: choice.optionKeys, tieBreak: choice.tieBreak,
                seed: this.host.run.runSeed(), voters: () => this.bossVoteVoters(),
                hostId: () => this.host.session.isActive()
                    ? this.host.floorSync.currentHostId() ?? this.host.session.selfId : this.host.session.selfId,
                choose: ballot, signal: controller.signal,
            }).then(verdict => verdict.option);
            if (this.bossEncounterState) {
                this.bossEncounterState.step = choice.step;
                this.bossEncounterState.promptKey = choice.promptKey;
                this.bossEncounterState.openChoice = true;
            }
            if (line.choice) line.choice.party = {
                progress: () => this.host.partyVote.progress(), result, choose,
            };
            if (line.choice && choice.vow) line.choice.vow = { watcher: keeperVowWatcher(script) };
            let voting = true;
            this.measureBossSceneBoxWhile(() => voting);
            try {
                const [, option] = await Promise.all([
                    this.host.storySay.say([line], { disableClose: true, ...STORY_DIALOG_BACKDROP }),
                    result,
                ]);
                // Held: the question's box stays up (no close between the
                // batches) while the framing catches up with it.
                if (this.bossSceneUnsettled()) await this.host.storySay.hold(() => this.settleBossSceneForReply());
                if (controller.signal.aborted || !this.host.stage.scene.isActive()) throw new PartyVoteCancelledError();
                return option;
            } catch (error) {
                if (!(error instanceof PartyVoteCancelledError) || controller.signal.aborted ||
                    !this.host.stage.scene.isActive() || this.host.session.isActive() || localRetry) throw error;
                // A departed player decides locally; cancellation never invents a verdict.
                localRetry = true;
            } finally {
                voting = false;
                choose(null);
                if (this.bossChoiceAbort === controller) this.bossChoiceAbort = undefined;
                if (this.bossEncounterState) this.bossEncounterState.openChoice = false;
            }
        }
    }

    /** Script selects the outcome; only the scene commits it after staging closes. */
    private async passBossWithoutFight(options: BossPassOptions = {}, isActive = () => true): Promise<void> {
        if (!isActive()) throw new PartyVoteCancelledError();
        if (!this.supportsBossPartyChoices()) throw new PartyVoteUnsupportedError();
        // A first encounter may pass (Mew's quiz, Articuno's calm), and so
        // may a story scene the director handed this floor whatever the
        // visit (Jirachi going to sleep in Wish Cave, doc 68 A2-4c).
        const handedBeat = (await this.sceneStoryBeat()) !== null;
        if (!this.isStoryGuardianRun() || ((await this.bossVisit) !== 'first' && !handedBeat)) {
            throw new Error('Only a first story encounter may pass without fighting');
        }
        if (!isActive()) throw new PartyVoteCancelledError();
        if (options.gift) await this.host.grants.grant({
            id: `encounter:${this.host.run.dungeon()!.id}:${this.host.run.runSeed()}`,
            ...options.gift, source: 'boss',
        });
        if (!isActive()) throw new PartyVoteCancelledError();
        this.bossPassedWithoutFight = true;
        if (this.bossEncounterState) this.bossEncounterState.outcome = 'pass';
    }

    private async commitBossPass(isActive = () => true): Promise<void> {
        if (!isActive()) return;
        const dungeonId = this.host.run.dungeon()!.id;
        await this.recordBossStoryBeat();
        if (!isActive()) return;
        await this.host.saveService.setStoryFlag(bossFirstMetFlag(dungeonId));
        if (!isActive()) return;
        this.host.turnEngine?.stop();
        this.host.dungeonTurnStore.addMessage('dungeon.log.floor.passed');
        this.host.dungeonTurnStore.setEndReason('clear');
    }

    bossReadersActive(): boolean {
        return !!this.host.bossArena && this.host.session.isActive() && this.host.session
            .peersOnFloor(this.host.dungeonTurnStore.floorNumber())
            .some(peer => peer.inCutscene === 1);
    }

    /** Who on this floor is still reading the boss scene, by display name. */
    private bossReaderNames(): string[] {
        return this.host.session
            .peersOnFloor(this.host.dungeonTurnStore.floorNumber())
            .filter(peer => peer.inCutscene === 1)
            .map(peer => peer.name ?? '')
            .filter(name => name.length > 0);
    }

    /**
     * Whoever finished first holds its engine before run(): no input,
     * automatic pass or enemy phase until the readers on this floor finish.
     * Disconnects disappear from presence naturally. The hold is visible
     * ("Waiting for <name> to finish the scene") and bounded
     * (`BALANCE.partySceneWait.readerHoldMs`): after it the fight starts,
     * and the round's turn clock speaks for a reader who never came back.
     *
     * The engine asks for its first turn while our own intro may still be
     * on screen. We are one of the readers then, not someone waiting on
     * them: no notice over our own lines, and the bound counts from the
     * moment our own part of the scene is over.
     */
    waitForBossReaders(): Promise<void> {
        if (!this.bossReadersActive()) return Promise.resolve();
        const owner = {};
        let started: number | null = null;
        return new Promise(resolve => {
            const finish = () => {
                this.host.stage.events.off('update', check);
                this.host.stage.events.off(Phaser.Scenes.Events.SHUTDOWN, finish);
                this.host.sceneWait?.clear(owner);
                resolve();
            };
            const check = () => {
                if (!this.bossReadersActive()) {
                    finish();
                    return;
                }
                // Our own walk (a Hiding floor's) is a scene of ours too: the
                // host's intro is ours next, not a wait to announce.
                if (this.scenePhase === 'hiding' || this.scenePhase === 'intro' || this.scenePhase === 'outro') {
                    started = null;
                    this.host.sceneWait?.clear(owner);
                    return;
                }
                started ??= Date.now();
                const elapsed = Date.now() - started;
                if (elapsed >= BALANCE.partySceneWait.readerHoldMs) {
                    finish();
                    return;
                }
                this.showSceneWait(owner, 'readers', this.bossReaderNames(), false, elapsed);
            };
            this.host.stage.events.on('update', check);
            this.host.stage.events.once(Phaser.Scenes.Events.SHUTDOWN, finish);
            check();
        });
    }

    /** Post-victory cutscene, run inside the engine's annihilation hook. */
    async runBossOutroCinematic(): Promise<void> {
        // The guardian fell: the host orders the outro for the party. A
        // guest only gets here once that order arrived (`mayEndFight`).
        this.enterScenePhase('outro');
        // Giratina's world lets go with the last hit: the view turns back
        // to 0° and the colors come back under the outro.
        this.endInvertedArena();
        // The fight's chain comes down; the outro binds its own.
        this.dropFightChain();
        const ctx = await this.buildBossCutsceneCtx();
        if (!ctx) {
            this.enterScenePhase('done');
            return;
        }
        const gridFrom = { ...ctx.player.currentGridPosition };
        this.host.session.updateLocalStatus({ inCutscene: 1 });
        this.host.cutsceneActive = true;
        this.host.refreshLeaderSwitchLock();
        try {
            await this.host.preloadCutscenePortraits([
                ctx.playerDexNo,
                ctx.boss.dexNo,
                ctx.script.cast.partner.dexNo,
            ]);
            // The party stands where the fight left it.
            this.openBossScene(ctx, null);

            // The same encounter the intro played: raids and the pit get the
            // template (bossEncounterFor), for the same reason they skip the
            // story beats — a weekly raid is not meeting that legendary in
            // the story.
            const { script, visit } = await this.bossEncounterFor(ctx);
            const picks = await script.outro(ctx);
            // A guest who only witnesses keeps no choice from the scene (§3.8).
            const outcome = await this.guestOutcome();
            const recordPicks = outcome === null || outcome === 'played';
            for (const [choiceId, option] of Object.entries(recordPicks ? picks ?? {} : {})) {
                await this.host.storyState.setChoice(choiceId, option);
            }
            await this.recordBossStoryBeat();
            // The first encounter is on record: a save whose clear never
            // lands (or predates the table) still never replays it.
            if (visit === 'first') {
                await this.host.saveService.setStoryFlag(bossFirstMetFlag(ctx.dungeonId));
            }
        } catch (error) {
            this.host.logger.error('Boss outro cutscene failed', error);
        } finally {
            this.host.cutsceneCue?.clear();
            this.host.cutsceneStage?.destroyAll();
            await this.closeBossScene();
            this.host.session.updateLocalStatus({ inCutscene: 0 });
            this.host.cutsceneActive = false;
            this.host.refreshLeaderSwitchLock();
            this.host.resyncPlayerGrid(gridFrom);
            this.enterScenePhase('done');
        }
    }

    /** The `boss-floor` moment, for a guardian whose fall is a story beat. */
    private raiseBossFloorMoment(): Promise<DueStoryBeat | null> {
        // A raid wears a real dungeon's id so it can borrow the tileset and
        // spawn table — but it is NOT that dungeon's story guardian. Without
        // this gate, clearing the Mewtwo or Lugia raid would mark Act 1 beats
        // (and 'act1.complete') for a player who never met them in the story.
        // The pit's guardian descends rather than clears, and never had one.
        if (this.host.run.isRaid() || this.host.run.isPit()) return Promise.resolve(null);
        return this.host.raiseDungeonMoment('boss-floor');
    }

    /**
     * Spine writes on guardian victories (doc 15 Act 1 scene index): the beat
     * the director handed this boss floor, whatever act it is in (Act 2's
     * Keepers, doc 68). A story run's fall plays the run's own beat, which
     * lives in town (the square hands the chase out), so the director was
     * never asked for it here: solo and for the run's starter, as it is; for
     * a follower in a party (doc 68 §3.2 item 5b), by `guestStoryOutcome`
     * against that beat, so a follower behind the starter or below
     * `BALANCE.storyGuestCreditShare` of the run witnesses a key one
     * (`act3.chime`) and gets nothing of one that is not (`act2.rascal-chase`).
     */
    private async recordBossStoryBeat(): Promise<void> {
        const outcome = await this.guestOutcome();
        const sceneBeat = await this.sceneStoryBeat();
        const due = await this.bossStoryBeat;
        this.bossStoryBeat = null;
        const storyRun = this.host.run.storyRun?.();
        if (storyRun) {
            if (outcome !== null) {
                const write = guestStoryWrite(outcome);
                if (write === 'witness') await this.host.storyDirector.witnessed(storyRun.beat);
                if (write !== 'play') return;
            }
            await this.host.storyDirector.playedBeat(storyRun.beat);
            return;
        }
        // A guest in someone else's party (doc 68 §3.8): the starter's scene
        // played. It counts as this save's own beat only when it was due here
        // too and the guest did the run (`BALANCE.storyGuestCreditShare`);
        // otherwise a key scene seen to its end is witnessed, and nothing
        // else is written. A guest's own due beat that the starter's save did
        // not call for is not played: the host decides what plays.
        if (outcome !== null) {
            // A personal key scene (doc 70 §15.1) is a `replay`: witnessed,
            // for a later replay, and never credit (`guestStoryWrite`).
            const write = guestStoryWrite(outcome);
            if (write === 'witness' && sceneBeat) await this.host.storyDirector.witnessed(sceneBeat);
            if (write !== 'play') return;
        }
        if (!due || due.beat.home.kind !== 'boss') return;
        // Uxie reads act1.mewtwo at 23–25: "So the proud one told you that much."
        await this.host.storyDirector.played(due);
        if (due.beat.id === 'act1.lugia') await this.host.storyState.markBeat('act1.complete');
        await this.playAlsoPlays(due.beat.id);
    }

    /**
     * The beats a story scene played besides its own (`alsoPlays`, doc 71
     * §19 item 9: Pecharunt's unbinding and farewell), after its own beat,
     * each only where it is now due on this save.
     */
    private async playAlsoPlays(beatId: string): Promise<void> {
        const dungeonId = this.host.run.dungeon()?.id;
        if (!dungeonId || bossStoryBeatOf(dungeonId) !== beatId) return;
        for (const id of bossStoryAlsoPlays(dungeonId)) await this.host.storyDirector.playedBeat(id);
    }

    /** Place only this client's hero in its combat slot under the whiteout.
     * Peers remain where their own presence says they are; a local cinematic
     * must never reposition somebody who is still reading on another screen.
     */
    private settleBossFormation(): void {
        const formation = this.bossFormation();
        if (formation.size === 0 || !this.host.entityGrid) return;
        const mine = formation.get(this.host.session.selfId);
        if (mine) this.frameHeroSlot(mine);
        if (mine && this.host.playerAdapter) {
            const from = { ...this.host.playerAdapter.position };
            if (from.x !== mine.x || from.y !== mine.y) {
                // warpTo before the grid commit — the rollbackPlayerTo
                // pattern (grid + sprite + camera together). claimStep, not
                // moveEntity: a mirror still a tile stale on our slot yields.
                this.host.playerAdapter.warpTo({ ...mine });
                this.host.entityGrid.claimStep(this.host.playerAdapter, from, { ...mine });
                this.host.lastReportedPos = { ...mine };
            }
        }
    }

    /**
     * The boss scene's camera takes the hero's combat slot into the shot
     * before the warp (`BossSceneCamera.settle`): in co-op the slot can be
     * two tiles from where the scene framed the hero, and on a phone the
     * last line's pan may not hold either.
     */
    private frameHeroSlot(slot: GridPosition): void {
        const scene = this.bossScene;
        const sprite = this.host.player?.sprite;
        const from = this.host.playerAdapter?.position;
        if (!scene || !sprite || !from) return;
        // The body as drawn now, moved by the tiles between here and the slot.
        const body = spriteBounds(sprite);
        scene.heroSlot = {
            ...body,
            x: body.x + tileToWorld(slot.x) - tileToWorld(from.x),
            y: body.y + tileToWorld(slot.y) - tileToWorld(from.y),
        };
        scene.camera.settle(scene.heroSlot, this.bossSceneBossRect(scene));
    }

    /**
     * The golden treasure chest prop (texture lives on the CDN item set).
     * Sorted with the Pokémon by its tile row, so the hero walking up to it
     * from below draws over it (owner 2026-10-05).
     */
    private async placeGoldenChest(pos: GridPosition): Promise<{ destroy(): void } | null> {
        const key = 'Chest_Gold.None';
        if (!this.host.stage.textures.exists(key)) {
            await new Promise<void>(resolve => {
                this.host.stage.load.image(key, this.host.assetService.getAssetUrl(`item/${key}.png`));
                // The victory cutscene awaits this chest, and a mid-scene
                // load gets no request bound from Phaser (`timeout: 0`): a
                // hung request held the cutscene for good. Timed out, the
                // chest is skipped as a missing one is.
                capQueuedFileTimeouts(this.host.stage.load.list, BALANCE.sceneLoading.fileTimeoutMs);
                this.host.stage.load.once('complete', () => resolve());
                this.host.stage.load.once('loaderror', () => resolve());
                this.host.stage.load.start();
            });
        }
        if (!this.host.stage.textures.exists(key)) return null;

        const tile = DungeonConfig.TILE.TILE_SIZE;
        const chest = this.host.stage.add
            .image(tileToWorld(pos.x), tileToWorld(pos.y), key)
            .setDisplaySize(tile, tile)
            .setDepth(dungeonPropDepth(pos.y));
        return { destroy: () => chest.destroy() };
    }

    // ─── What a beaten guardian hands over ───

    /**
     * Weekly raid reward (raid-config, #7153): the shiny legendary offers
     * itself to everyone who cleared the raid, once per week each.
     *
     * This runs on the game of each member who cleared, for that player
     * alone: it reads this save's own week and writes this save's roster,
     * and what a teammate already has changes nothing here. A member who
     * stayed in town is in no raid run, so theirs has no week to claim.
     *
     * Claiming is unconditional — no recruit-rate roll. Twenty floors and a
     * raid boss IS the roll.
     */
    async maybeClaimRaidReward(def: DungeonDef): Promise<void> {
        const weekKey = this.host.run.raidWeekKey();
        if (!weekKey) return;

        if (await this.hasRaidPrize(weekKey)) {
            this.host.dungeonTurnStore.addMessage('dungeon.log.recruit.raid-already-yours', {
                name: def.boss.species,
            });
            return;
        }

        const level = this.host.run.bossLevel();
        const moves = await getDefaultMoveset(def.boss.species, level);

        // Roster cap (doc 28 §4). A raid prize is the one acquisition that
        // must NOT be refused outright — twenty floors and a raid boss earned
        // it. With no room it is held on the register and the week stays
        // UNCLAIMED, so the Register page can hand it over the moment space
        // exists. Nothing is dropped and nothing is claimed twice.
        if (!(await this.host.saveService.canAddToRoster())) {
            await this.host.guildRegistry.holdPrize({
                species: def.boss.species,
                level,
                moves,
                shiny: true,
                isBossRecruit: true,
                weekKey,
                origin: 'raid',
                prizeSource: 'weekly-raid',
                run: this.prizeRun(def.id),
            });
            const held = this.host.dialogService.open<StoryTextDialogComponent, StoryTextData>(
                StoryTextDialogComponent,
                {
                    data: {
                        lines: [
                            this.registerText('story.register.cap.raid_held', {
                                species: def.boss.species,
                                cap: String(BALANCE.rosterCap),
                            }),
                        ],
                    },
                    ...STORY_DIALOG_BACKDROP,
                },
            );
            await firstValueFrom(held.closed);
            return;
        }

        const entry = await this.host.saveService.addToRoster(def.boss.species, level, {
            moves,
            isBossRecruit: true,
            shiny: true,
            // Straight to storage: a raid party is already full, and a
            // silently-dropped legendary would be the worst possible bug here.
            toStorage: true,
            origin: 'raid',
            prizeSource: 'weekly-raid',
            run: this.prizeRun(def.id),
        });
        await this.host.saveService.markRaidClaimed(weekKey);
        // What the claim paid into the Post Vault, once the register answers;
        // null when it never says (an older server, no answer).
        let answered = false;
        const credit = new Promise<PostCredit | null>(resolve => {
            void this.host.guildRegistry
                .register(entry, 'raid', { weekKey }, resolve)
                .finally(() => resolve(null));
        });
        void credit.then(() => (answered = true));
        // Nothing here reads it any more, but older clients still do.
        this.host.session.updateLocalStatus({ rc: 1 });

        const ref = this.host.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: {
                    lines: [
                        this.registerText('story.dungeon.boss.raid-shiny', { species: def.boss.species }),
                        this.registerText('story.register.prize.claimed', { species: def.boss.species }),
                    ],
                },
                ...STORY_DIALOG_BACKDROP,
            },
        );
        await firstValueFrom(ref.closed);
        await this.nameRecruit(entry.id);
        // Usually answered while that box was read. A slow answer never holds
        // the run's end up: its line comes when it comes, if this floor stands.
        const told = credit.then(paid => this.tellRaidCredit(paid));
        if (answered) await told;
    }

    /** One line on what a raid claim paid into the Post Vault, or that it paid nothing (doc 100 §6). */
    private async tellRaidCredit(credit: PostCredit | null): Promise<void> {
        if (!credit || !this.host.stage.scene.isActive()) return;
        const line = credit.paid > 0
            ? this.registerText('story.register.prize.credit', { poke: String(credit.paid) })
            : this.registerText(RAID_NO_CREDIT_KEYS[credit.reason ?? ''] ?? 'story.register.prize.no-credit.other');
        const ref = this.host.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            { data: { lines: [line] }, ...STORY_DIALOG_BACKDROP },
        );
        await firstValueFrom(ref.closed);
    }

    /**
     * Does this player already have that week's raid legendary: taken home,
     * or held at the Guild Register until the roster has room? A held one
     * leaves the week unclaimed on purpose, so the flag alone would miss it.
     */
    private async hasRaidPrize(weekKey: string): Promise<boolean> {
        if (await this.host.saveService.hasClaimedRaid(weekKey)) return true;
        const held = await this.host.guildRegistry.pendingPrizes();
        return held.some(prize => prize.origin === 'raid' && prize.weekKey === weekKey);
    }

    /**
     * Boss recruitment (doc 03 §2): 20% base on a revisit. A shiny guardian
     * skips the roll and always asks, and joins in its shiny coat (owner,
     * 2026-12-06, #5810): a boss cannot be rescued, so a failed roll lost the
     * shiny for good. The caller (`DungeonScene.returnToHub`) comes here on a
     * revisit, and on a first clear only for a shiny one (owner, 2026-12-23).
     * Either way a full roster still refuses.
     *
     * Owning one already (owner, 2026-12-20, #7036): solo, the boss asks
     * anyway, in either coat. In a party, a member who already has one is
     * not asked and the log says why, and the members without one are. The
     * roll stays shared; only who is asked differs per client.
     *
     * Never twice on one run (owner, 2026-12-23): a boss that joined and was
     * then met again on a resume of its floor asks nothing (`payBossOnce`).
     *
     * A boss that fights as a group (Tiny Woods' Bidoof, Mt. Steel's Meltan;
     * owner, 2026-12-23): only its shiny members ask, each once and with no
     * roll. A plain one never does, on any visit.
     */
    async maybeRecruitBoss(def: DungeonDef): Promise<void> {
        const shiny = this.guardianShiny;
        const group = (def.boss.count ?? 1) > 1;
        if (group && !shiny) return;
        // Who may ask: a group's shinies by slot, or the one guardian.
        const candidates: readonly (number | undefined)[] = group ? this.shinySlots : [undefined];
        const asking: (number | undefined)[] = [];
        for (const slot of candidates) if (!(await this.host.bossTaken(slot))) asking.push(slot);
        if (asking.length === 0) return;
        const profile = await this.host.saveService.getProfile();
        const leader = await this.host.saveService.getLeader();
        const mods = {
            rankBonus: rankForRp(profile.rankPoints).recruitBonus,
            // The leader's body says whether Klutz silences its Friend Bow.
            itemBonus: heldBonuses({ heldItem: leader?.heldItem, stats: this.host.playerAdapter?.stats })?.recruitBonus ?? 0,
        };
        // The shared run seed, not Math.random: every party member draws the
        // same roll, so the boss cannot join on one screen and not another.
        // The coat is the same hash on every screen too, so a shiny asks
        // everyone.
        if (!shiny && bossRecruitRoll(this.host.run.runSeed(), def.id) >= bossRecruitChance(mods)) return;

        // Checked after the roll, so the line below only appears when the
        // boss would otherwise have asked. "In a party" is the run's
        // entrants, the list the boss HP scaling reads.
        const inParty = this.host.session.isActive() && entrantPeers(this.host.session.peers()).length > 0;
        // Read once, before the first offer, and not at all when a shiny of
        // this group already joined on this run (a resume): the first of two
        // shinies joining does not stop the second from asking.
        const joinedBefore = asking.length < candidates.length;
        const owned = !joinedBefore && (await this.host.saveService.hasBossRecruit(def.boss.species));
        if (!bossOfferOpen({ owned, inParty })) {
            this.host.dungeonTurnStore.addMessage('dungeon.log.recruit.boss-owned-party', {
                name: def.boss.species,
            });
            return;
        }

        let left = asking.length;
        for (const slot of asking) {
            const answer = await this.offerBoss(def, shiny, slot === undefined ? undefined : { slot, last: left === 1 });
            if (answer === 'full') return; // said once, not once a member
            if (answer === 'joined') left--;
        }
    }

    /**
     * One boss's offer to join (`offerBossRecruit`), its nickname, and the box
     * that says it did, and of a shiny that it can't be registered, when it
     * can't. `member` names a group boss's shiny, for its own mark.
     */
    private async offerBoss(def: DungeonDef, shiny: boolean, member?: BossGroupMember): Promise<BossAnswer> {
        let joinedAs = '';
        const receipt = this.host.bossReceipt({ species: def.boss.species, shiny }, member);
        const answer = await offerBossRecruit(this.host, {
            species: def.boss.species,
            level: this.host.run.bossLevel(),
            shiny,
            receipt,
            once: (handOver, recruit, id) => {
                joinedAs = id;
                return this.payBossOnce(handOver, recruit, member, id);
            },
        });
        if (answer !== 'joined') return answer;
        await this.nameRecruit(joinedAs);
        const stays = shiny && BALANCE.recruitReceipts ? this.host.registerList.shinyLine(receipt) : undefined;
        const ref = this.host.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: {
                    lines: [
                        this.registerText('story.dungeon.boss.recruit.added', { species: def.boss.species }),
                        ...(stays ? [this.registerText(stays)] : []),
                    ],
                },
                ...STORY_DIALOG_BACKDROP,
            },
        );
        await firstValueFrom(ref.closed);
        await this.host.sayNoAccount?.();
        return 'joined';
    }

    /** A Pokémon the arena handed over: does it get a nickname? One that fails is reported and holds nothing up. */
    private async nameRecruit(id: string): Promise<void> {
        await askRecruitNickname(this.host, id).catch(this.host.crashReports.reportRejection('dungeon/recruit-nickname'));
    }

    /**
     * Hand this floor's boss over with the parked row already saying so
     * (`PmdRunState.bossTakenFloor`). The row outlives the hand-over: it
     * holds the run's bag until the settlement ends, or until the Pit's next
     * floor is saved, so a reload in between resumes this very fight. Marked
     * first, no reload can find the Pokémon in the save and the boss still
     * on offer (owner 2026-12-23). A hand-over that fails gives the mark
     * back: nothing joined, so the resume may ask again. A group boss's
     * shinies (`member`) are each marked on their own.
     *
     * With receipts on, the mark goes down with the whole Pokémon beside it
     * (`joinBossOnce`), so a page that closes between the two loses neither,
     * and with what the Guild Register is asked for it (`bossReceiptAsk`).
     */
    private async payBossOnce(handOver: () => Promise<unknown>, recruit: RecruitJoin, member?: BossGroupMember, id?: string): Promise<void> {
        if (await this.host.joinBossOnce(recruit, member, id)) return;
        try {
            await this.host.noteBossTaken(true, member);
            await handOver();
        } catch (error) {
            await this.host.noteBossTaken(false, member).catch(this.host.crashReports.reportRejection('dungeon/boss-taken-back'));
            throw error;
        }
    }

    /**
     * Pit arena beaten (pit-config): mint the shiny prize into storage and
     * DESCEND — returning 'continue' suppresses the engine's clear. The
     * engine already stop()ped (dungeonActive false), so revive the store
     * before rebuilding the next floor. A trial that already paid on this
     * run (a resume of its floor) mints nothing and descends.
     */
    async handlePitBossVictory(): Promise<'continue'> {
        this.endInvertedArena();
        // The trial is over for the party: the host orders it like an outro
        // (a guest's gate opens on it), and the descent ends the scene.
        if (this.scenePhase !== null) {
            this.enterScenePhase('outro');
            this.enterScenePhase('done');
        }
        const def = this.host.run.dungeon();
        let prizeId: string | null = null;
        const trial = Math.floor(this.host.dungeonTurnStore.floorNumber() / PIT_BOSS_INTERVAL);
        if (def && !(await this.host.bossTaken())) {
            const species = def.boss.species;
            const level = this.host.run.bossLevel();
            const moves = await getDefaultMoveset(species, level);
            const prize = {
                moves,
                isBossRecruit: true,
                shiny: true,
                origin: 'boss' as const,
                prizeSource: 'pit-trial' as const,
                run: this.prizeRun(PIT_ID),
            };
            const recruit: RecruitJoin = { species, level, toStorage: true, ...prize };
            // Roster cap (doc 28 §4). A trial prize is earned the same way a
            // raid prize is, so it gets the same deal: with no room it waits
            // on the register instead of evaporating into a full roster.
            if (await this.host.saveService.canAddToRoster()) {
                const id = newRecruitId(species);
                await this.payBossOnce(
                    () => this.host.saveService.addToRoster(species, level, { ...prize, id, toStorage: true }),
                    recruit,
                    undefined,
                    id,
                );
                prizeId = id;
                this.host.dungeonTurnStore.addMessage('dungeon.log.recruit.trial-prize', {
                    trial,
                    name: species,
                });
            } else {
                await this.payBossOnce(() => this.host.guildRegistry.holdPrize({ species, level, ...prize }), recruit);
                this.host.dungeonTurnStore.addMessage(
                    'story.register.cap.prize_held',
                    { species, cap: BALANCE.rosterCap },
                );
            }
            this.host.sayPrizeRegisters?.(species);
            // Never while a party waits for this player on the next floor.
            if (!this.host.session.isActive()) {
                if (prizeId) await this.nameRecruit(prizeId);
                await this.host.sayNoAccount?.();
            }
        }
        const director = new CutsceneDirector(this.host.stage);
        await director.flashWhite(2);
        this.host.dungeonTurnStore.resumeDungeon();
        this.host.bossArena = undefined;
        await this.host.advanceFloor();
        // In a party, once its next floor is up: nobody waits for the answer.
        if (prizeId && this.host.session.isActive()) void this.nameRecruit(prizeId);
        return 'continue';
    }

    /**
     * Where a prize was won, for the unlock audit ledger (owner 2026-09-21).
     *
     * The floor is what the server's one hard rule about a recruit reads: a
     * shiny boss prize has to come off a floor that can hold a boss arena — a
     * multiple of `PIT_BOSS_INTERVAL` in the Pit, past `RAID_FLOORS` in a
     * raid. The seed is the PARTY's shared run seed, so four players reporting
     * the same raid legendary name the same run rather than four of them. A
     * Pit run names its order too (doc 106 §5.4): whose trial a floor is
     * depends on the day the run began.
     */
    private prizeRun(dungeonId: string): UnlockRunRef {
        return {
            dungeonId,
            floor: this.host.dungeonTurnStore.floorNumber(),
            seed: String(this.host.run.runSeed()),
            ...this.host.run.pitOrder?.(),
        };
    }

    /**
     * One keyed line for the Guild Register's in-dungeon messages (doc 28),
     * resolved here because it is shown in a story box, not the combat log
     * (which carries keys and resolves them at render). A missing key
     * renders as the key, same convention as StoryScript.t.
     */
    private registerText(key: string, params?: Record<string, string>): string {
        const value = this.host.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
