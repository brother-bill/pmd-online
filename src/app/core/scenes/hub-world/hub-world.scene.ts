import type { GameObjects } from 'phaser';
import { inject, isDevMode } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { Scenes } from '../../../shared/enums/scenes';
import { AppEvents } from '../../../shared/events';
import { HubWorldPlayer } from '../../../shared/class/HubWorldPlayer';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { DungeonScene } from '../index';
import { AssetService } from '../../services/asset.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { ItemGrantService } from '../../services/grant/item-grant.service';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { ProgressService } from '../../services/progress/progress.service';
import { DungeonSelectDialogComponent } from '../../../shared/components/dialog/dungeon-select-dialog/dungeon-select-dialog.component';
import { KecleonShopDialogComponent } from '../../../shared/components/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { StorageDialogComponent } from '../../../shared/components/dialog/storage-dialog/storage-dialog.component';
import { TeamManagementDialogComponent } from '../../../shared/components/dialog/team-management-dialog/team-management-dialog.component';
import { BulletinBoardDialogComponent } from '../../../shared/components/dialog/bulletin-board-dialog/bulletin-board-dialog.component';
import { PartyDialogComponent } from '../../../shared/components/dialog/party-dialog/party-dialog.component';
import { TableDialogComponent } from '../../../shared/components/dialog/table-dialog/table-dialog.component';
import { RpsDialogComponent } from '../../../shared/components/dialog/rps-dialog/rps-dialog.component';
import type { RpsDialogData } from '../../../shared/components/dialog/rps-dialog/rps-dialog.component';
import type { RpsMatchResult } from '../../../shared/lib/minigames/rock-paper-scissors';
import { LuminousSpringDialogComponent } from '../../../shared/components/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { TradePostDialogComponent } from '../../../shared/components/dialog/trade-post-dialog/trade-post-dialog.component';
import { PondDialogComponent } from '../../../shared/components/dialog/pond-dialog/pond-dialog.component';
import { PersianBankDialogComponent } from '../../../shared/components/dialog/persian-bank-dialog/persian-bank-dialog.component';
import { AudioSettingsDialogComponent } from '../../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { ConfirmDialogComponent } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { TeamLogDialogComponent } from '../../../shared/components/dialog/team-log-dialog/team-log-dialog.component';
import { ExpeditionBoardDialogComponent } from '../../../shared/components/dialog/expedition-board-dialog/expedition-board-dialog.component';
import type {
    ExpeditionBoardData,
    ExpeditionBoardResult,
    ExpeditionRow,
} from '../../../shared/components/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { PartySessionService } from '../../services/party/party-session.service';
import { HubMenuService } from '../../services/hub-menu/hub-menu.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import {
    REGISTERED_LABEL_KEY,
    REGISTERED_SEAL_EMOJI,
} from '../../../shared/config/registry.config';
import { runDisplayName } from '../../../shared/config/run-display-name';
import { RaidScheduleService } from '../../services/raid/raid-schedule.service';
import { RegistryService } from '../../services/registry/registry.service';
import { resumeFrozenRaid } from './frozen-raid';
import { MusicService } from '../../services/music/music.service';
import { HUB_BGM, STORY_BGM } from '../../../shared/config/music-registry';
import { PersonalityQuizScene } from '../index';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import {
    HUB_NPC_ANIMATIONS,
    HUB_PLAYER_ANIMATIONS,
    animationsForMoves,
} from '../../../shared/config/sprite-animation-sets';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { getPMDSpriteInfo, getPMDMove } from '../../../shared/lib/pokemon-data';
import { ParticleLoaderService } from '../../../shared/lib/dungeon/particle/particle-loader.service';
import { playParticleEvent } from '../../../shared/lib/dungeon/particle/play-particle-event';
import { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import { BeamRenderer } from '../../../shared/lib/dungeon/sheets/beam-renderer.service';
import {
    emitColumn,
    fadeSpriteForColumn,
    resolveBeamGeometry,
} from '../../../shared/lib/dungeon/sheets/column-vfx';
import { worldToTile } from '../../../shared/config/dungeon.config';
import { AssetGalleryService } from '../../services/gallery/asset-gallery.service';
import { HubGalleryStage } from './hub-gallery-stage';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    playAnimatedProp,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import { AMBIENT_DEPTH, HUB_AMBIENT_PROPS } from './hub-ambient-props';
import { addCrispText } from '../../../shared/lib/canvas-text/canvas-text';
import { createSpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import { ChatBubbleManager } from '../../../shared/lib/chat/chat-bubbles';
import { ChatService } from '../../services/chat/chat.service';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type {
    CutsceneAnimationDecl,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import {
    playTeamAlakazamIntro,
    teamAlakazamAnimations,
    TEAM_ALAKAZAM_DEX_NOS,
} from './team-alakazam-cutscene';
import {
    playAwakeningScene,
    awakeningAnimations,
    AWAKENING_CHOICE_ID,
} from './awakening-cutscene';
import {
    playGuildInduction,
    guildInductionAnimations,
    GUILD_DEX_NOS,
} from './guild-induction-cutscene';
import {
    playVignetteBell,
    vignetteBellAnimations,
    BELL_CHOICE_ID,
} from './vignette-bell-cutscene';
import { playPlotGrant, PLOT_GRANT_DEX_NOS } from './plot-cutscene';
import { PlotScene } from '../plot/plot.scene';
import {
    playPondUnlock,
    pondCutsceneAnimations,
    POND_CUTSCENE_DEX_NOS,
} from './pond-cutscene';
import { FishingService } from '../../services/fishing/fishing.service';
import {
    playCharterScene,
    charterAnimations,
    CHARTER_DEX_NOS,
} from './charter-cutscene';
import { StoryStateService } from '../../services/story/story-state.service';
import { HubChatterService } from '../../services/story/hub-chatter.service';
import type { ChatterPlay } from '../../services/story/hub-chatter.service';
import { HUB_CAST } from '../../../shared/config/hub-chatter';
import type { HubCastId } from '../../../shared/config/hub-chatter';
import { FeatureGateService } from '../../services/town/feature-gate.service';
import { HomeDeedsService } from '../../services/home/home-deeds.service';
import { getTownFeature } from '../../../shared/config/town-features';
import type { TownFeatureId } from '../../../shared/config/town-features';
import { StoryScript } from '../../../shared/lib/story/story-script';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type {
    StoryLine,
    StoryTextData,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { firstValueFrom } from 'rxjs';
import { TableProp } from './table-prop';
import {
    YARD_OPENING_BEAT,
    YARD_OPENING_DEX_NOS,
    playYardOpening,
    yardOpeningAnimations,
} from './yard-opening-cutscene';
import { DatabaseService } from '../../services/database/database.service';
import type { PmdRunState } from '../../services/database/database.service';
import { SaveService } from '../../services/save/save.service';
import { RescueService, rescueJobIdFrom } from '../../services/rescue/rescue.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { TownRecordsService } from '../../services/town-records/town-records.service';
import { DojoDialogComponent } from '../../../shared/components/dialog/dojo-dialog/dojo-dialog.component';
import type { DojoBoutChoice } from '../../../shared/components/dialog/dojo-dialog/dojo-dialog.component';
import { LevelSyncDialogComponent } from '../../../shared/components/dialog/level-sync-dialog/level-sync-dialog.component';
import type {
    LevelSyncBriefRow,
    LevelSyncData,
} from '../../../shared/components/dialog/level-sync-dialog/level-sync-dialog.component';
import { getDojoBout, getDojoRuleset } from '../../../shared/config/dojo.config';
import type { DojoBout } from '../../../shared/config/dojo.config';
import { previewLevelSync } from '../../../shared/lib/dungeon/dojo/level-sync';
import { CoinFlipDialogComponent } from '../../../shared/components/dialog/coin-flip-dialog/coin-flip-dialog.component';
import { DailyCycleService } from '../../services/daily/daily-cycle.service';
import { VISITOR_LINE_SUFFIXES, visitorPersona } from '../../../shared/config/daily-visitor';
import type { Mission } from '@singularity/pmd-contracts';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';

/**
 * Slow path to the Marowak Dojo (doc 19 §3.1 row 5): Silver rank, for a
 * player who never finished Act 1 but has clearly earned the invitation.
 * Tier numbers are RANK_TIERS' own (Normal 1 … Guildmaster 10).
 */
const DOJO_RANK_TIER = 3;

type StationKey =
    | 'gate'
    | 'shop'
    | 'tmshop'
    | 'megashop'
    | 'wareshop'
    | 'storage'
    | 'team'
    | 'board'
    | 'quiz'
    | 'party'
    | 'spring'
    | 'bank'
    | 'guild'
    | 'pond'
    | 'plot'
    | 'yard'
    | 'dojo'
    | 'post'
    | 'yard-chess'
    | 'yard-gummi'
    | 'yard-memory'
    | 'coin'
    | 'visitor'
    | 'rps';

interface HubStation {
    key: StationKey;
    label: string;
    /** i18n key that overrides `label` when present (keyed town content). */
    labelKey?: string;
    /** Play Yard tables (doc 26 §2): draw a primitive table prop here. */
    table?: boolean;
    x: number;
    y: number;
    /** Padded dex id of the NPC sprite manning the station (omit for signs). */
    npcId?: string;
    npcName?: string;
    /** Non-default sprite variant (purple Kecleon is 0352's '0001'). */
    npcVariant?: string;
    /** Extra label lift so side-by-side stations (the Kecleon brothers) stack instead of overlap. */
    labelOffsetY?: number;
    /**
     * Town feature owning this station (doc 19): forgotten features render
     * as a gray prop and play their keeper's closed line on walk-up.
     */
    feature?: TownFeatureId;
}

/** Walk-up interaction radius in pixels. */
const STATION_RADIUS = 56;

/**
 * How long one ambient line holds the square's single chatter bubble: long
 * enough to read, capped so a four-line argument doesn't outlast the walk
 * past it. Same per-character rate as chat, so the two read at one speed.
 */
function chatterLineDelay(text: string): number {
    return Math.min(
        BALANCE.hubChatterLineMaxMs,
        BALANCE.hubChatterLineGapMs + text.length * BALANCE.chatBubblePerCharMs,
    );
}

/**
 * Where the day's visitor stands (doc 20 §8) — the north rim of the
 * crossroads medallion, which is the one spot in the square everybody walks
 * past on the way to everywhere else.
 *
 * Picked off the live map rather than guessed: the hub tilemap's `obstacles`
 * object layer is the only thing that collides here (`createColliders`), and
 * this point is >26px clear of every collider in it and >90px from every
 * other station, so the visitor never overlaps a prop or steals another
 * station's walk-up prompt. A Tiled "Stations" point named 'visitor'
 * overrides it, exactly like every hardcoded station coordinate.
 */
const VISITOR_POINT = { x: 505, y: 268 } as const;

export class HubWorldScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);
    private readonly dialogService = inject(DialogService);
    private readonly grants = inject(ItemGrantService);
    private readonly run = inject(DungeonRunService);
    private readonly progress = inject(ProgressService);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly session = inject(PartySessionService);
    private readonly raidSchedule = inject(RaidScheduleService);
    private readonly dailyCycle = inject(DailyCycleService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly rescue = inject(RescueService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly particleLoader = inject(ParticleLoaderService);
    private readonly sheetLoader = inject(SheetLoaderService);
    private readonly beamRenderer = inject(BeamRenderer);
    private readonly gallery = inject(AssetGalleryService);

    /** The F3 gallery's preview stage while this visit is live (doc 30 §4). */
    private galleryStage: HubGalleryStage | null = null;
    private readonly musicService = inject(MusicService);
    private readonly storyState = inject(StoryStateService);
    private readonly guildRegistry = inject(RegistryService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly trans = inject(TranslationService);
    private readonly fishing = inject(FishingService);
    private readonly chat = inject(ChatService);
    private readonly chatter = inject(HubChatterService);

    /** Pokémon Square stations (doc 08) — positions picked on the live map (dev click logger). */
    private readonly stations: HubStation[] = [
        { key: 'gate', label: 'Dungeon Gate', x: 881, y: 318 },
        { key: 'shop', label: 'Kecleon Shop', x: 286, y: 237, npcId: '0352', npcName: 'Kecleon' },
        { key: 'tmshop', label: 'Kecleon TMs', x: 303, y: 237, npcId: '0352', npcName: 'Kecleon', npcVariant: '0001', labelOffsetY: -18 },
        { key: 'megashop', label: 'Mega Stones', x: 269, y: 237, npcId: '0352', npcName: 'Kecleon', labelOffsetY: -36 },
        // The cousin is the GREEN Kecleon (doc 22 §5.2) — the default variant,
        // deliberately not a new one: only '0000'/'0001' are on the CDN today.
        { key: 'wareshop', label: 'Kecleon Wares', x: 320, y: 237, npcId: '0352', npcName: 'Kecleon', labelOffsetY: -54 },
        { key: 'storage', label: 'Kangaskhan Storage', x: 324, y: 484, npcId: '0115', npcName: 'Kangaskhan' },
        { key: 'team', label: 'Team', x: 773, y: 260, npcId: '0113', npcName: 'Chansey' },
        { key: 'bank', label: 'Persian Bank', x: 653, y: 259, npcId: '0053', npcName: 'Persian' },
        { key: 'board', label: 'Bulletin Board', x: 430, y: 400 },
        { key: 'quiz', label: 'Quiz Tent', x: 652, y: 474, npcId: '0202', npcName: 'Wobbuffet' },
        // Meowth's coin toss (doc 21 §4): the once-a-day one-shot. He stands
        // on the east arm of the crossroads, a few steps off the medallion
        // the day's visitor takes. Coordinates read off the live map's
        // obstacle layer (clear of every collider, >80px from every other
        // station); a Tiled "Stations" point named 'coin' overrides them.
        { key: 'coin', label: "Meowth's Coin Toss", labelKey: 'story.daily.coin.station', x: 575, y: 305, npcId: '0052', npcName: 'Meowth' },
        { key: 'party', label: 'Play Together', x: 388, y: 264, npcId: '0446', npcName: 'Munchlax' },
        { key: 'spring', label: 'Luminous Spring', x: 60, y: 340, npcId: '0490', npcName: 'Manaphy' },
        // Lampkeepers' Guild (doc 15 A1-4) — Ampharos, the Light Pokémon.
        // Coords are a first pass near the board; move via the Tiled
        // "Stations" object layer (point named 'guild') when the map gets one.
        { key: 'guild', label: "Lampkeepers' Guild", x: 476, y: 356, npcId: '0181', npcName: 'Ampharos' },
        // Trade Post (doc 24 §5) — Pelipper, postmaster. Coords are a first
        // pass beside the board; move via the Tiled "Stations" object layer
        // (point named 'post') when the map gets one.
        { key: 'post', label: 'Trade Post', x: 543, y: 400, npcId: '0279', npcName: 'Pelipper' },
        // Marowak Dojo (doc 19 §1, dojo-config). First-pass coords on the
        // square's east side; a Tiled "Stations" point named 'dojo'
        // overrides them, like every other station.
        { key: 'dojo', label: 'Marowak Dojo', x: 773, y: 430, npcId: '0105', npcName: 'Marowak' },
        // Play Yard (doc 26): Munchlax's board notice plus three tables.
        // Coordinates are a FIRST PASS picked off the live map, same as the
        // guild's — move them via the Tiled "Stations" object layer (points
        // named 'yard', 'yard-chess', …) once the map gains them, which the
        // anchorStationsFromMap pass below already honours.
        { key: 'yard', label: 'Play Yard', labelKey: 'story.yard.station.notice', x: 540, y: 392, npcId: '0446', npcName: 'Munchlax' },
        { key: 'yard-chess', label: 'Chess Table', labelKey: 'story.yard.station.chess', x: 508, y: 420, table: true, labelOffsetY: -6 },
        { key: 'yard-gummi', label: 'Gummi Drop Table', labelKey: 'story.yard.station.gummi', x: 572, y: 420, table: true, labelOffsetY: -6 },
        { key: 'yard-memory', label: 'Concentration Table', labelKey: 'story.yard.station.memory', x: 540, y: 446, table: true, labelOffsetY: -6 },
        // Rock-paper-scissors (doc 21 §4) — Munchlax, hands behind his back,
        // a little way off from the Play Together post so the two prompts
        // never overlap. This is the minigame's DEMONSTRATION mount: the set
        // is played and its result handed back, and nothing is gated on it.
        // What a win eventually opens (doc 21 §4 says a 5-day streak yields
        // the Play Yard key) is progression's call and lands with the
        // streak ledger, not here. First-pass coords, overridden by a Tiled
        // "Stations" point named 'rps' like every other station.
        // (Two steps south-east of the spawn point at 300,300 — close enough
        // to be the first thing a new player can try, far enough that they
        // do not spawn standing inside his interact radius.)
        { key: 'rps', label: 'Hand Game', labelKey: 'story.rps.station.label', x: 330, y: 360, npcId: '0446', npcName: 'Munchlax' },
        // Whiscash Pond (doc 27 / T3) — the west river, on the east bank two
        // steps south of the bridge, looking straight across the water at
        // Manaphy's spring (60,340). Feature-flag gated until the T0
        // forgotten-place web replaces the flag; a Tiled "Stations" point
        // named 'pond' still overrides these, like every other station.
        //
        // The doc's first-pass coords were (60,430) and the owner could not
        // reach them (playtest 2026-09-12). That spot is SEALED: the shipped
        // obstacle layer fences the whole south-west quarter off — the rail
        // at y 336–360 runs from x -5 to x 133 and the river collider closes
        // x 133–166 from y 336 down to y 563, so x<133 / y>360 is scenery no
        // walk can enter (BFS over every collider from the spawn point; the
        // nearest a player could stand was 111px away, twice the 56px
        // STATION_RADIUS). Same BFS says this point is stood-next-to from all
        // EIGHT octants, 17px off the water and 128px from the nearest other
        // station, and `hub-station-reach.spec.ts` keeps it that way.
        ...(BALANCE.fishingEnabled
            ? [{ key: 'pond' as const, label: 'Whiscash Pond', x: 180, y: 384, npcId: '0340', npcName: 'Whiscash' }]
            : []),
        // Forgotten places (doc 19): sign props until each feature's ticket
        // lands. PLACEHOLDER coords along the west/south edges (dev click
        // logger first pass) — a Tiled "Stations" point per key overrides.
        // Labels are re-resolved from each feature's `.name` i18n key at
        // create time; the literals here are only the pre-create fallback.
        { key: 'plot', label: 'The Overgrown Plot', x: 170, y: 520, feature: 'plot' },
    ];
    private interactPrompt?: Phaser.GameObjects.Text;
    private nearestStation: HubStation | null = null;
    /** Rotates Ampharos's standing/ambient lines between visits (doc 23 §7). */
    private guildLineCursor = 0;
    /** Static station NPC sprites by key — cutscenes hide one while a staged twin walks. */
    private readonly stationNpcSprites = new Map<
        string,
        { sprite: Phaser.GameObjects.Sprite; shadow: Phaser.GameObjects.Sprite }
    >();
    private dialogBusy = false;
    /**
     * `square.pond` beat resolved on create. While false the pond is a
     * "forgotten place" stand-in: graypatch-tinted NPC, closed line on
     * interact (T0's real forgotten-prop pattern replaces this).
     */
    private pondUnlocked = false;
    private pondSprite?: Phaser.GameObjects.Sprite;
    private pondLabel?: Phaser.GameObjects.Text;
    /** Every Tiled "Stations" point by name — see applyStationAnchors. */
    private readonly stationAnchors = new Map<string, { x: number; y: number }>();
    /**
     * Bumped on every hub entry. The scene INSTANCE is reused across
     * transitions (remove: false), so a visit's async tail can still be
     * awaiting when the next visit starts — anything that stages an object
     * after an await compares this and bails if the square has moved on.
     */
    private hubVisitId = 0;
    /** Meowth's label, re-read after a flip so "done today" shows in-world. */
    private coinLabel?: Phaser.GameObjects.Text;
    /** Today's flip already claimed, per the mirrored record (doc 21 §4). */
    private coinFlipSpent = false;
    /** Last fishing phase seen by the update poll — emotes fire on edges. */
    private lastFishingPhase = 'idle';
    /** Party members mirrored in the square (doc 10 §2 presence), by peer id. */
    private hubGhosts = new Map<
        string,
        {
            sprite: Phaser.GameObjects.Sprite;
            shadow: Phaser.GameObjects.Sprite;
            label: Phaser.GameObjects.Text;
            driver: PMDAnimationDriver;
            /** Timestamped position+facing reports — rendered INTERP_DELAY in the past. */
            snaps: { t: number; x: number; y: number; dir?: Direction8; mv?: number }[];
            /** lastSeen of the newest snapshot, to dedupe presence reports. */
            lastSeen: number;
            walking: boolean;
            direction: Direction8;
            /** Last fishing pose seen (presence fs) — splash fires on edges. */
            fs: number;
        }
    >();
    private hubGhostsLoading = new Set<string>();
    private lastHubPresenceSync = 0;
    /** Chat bubbles over the leader + hub ghosts (doc 23 §2). */
    private chatBubbles?: ChatBubbleManager;
    /**
     * Ambient town chatter (doc 20 §5) — a SECOND bubble layer, over the
     * station NPCs. Separate from `chatBubbles` because the two have
     * different anchors and different lifetimes, and because a teammate's
     * message must never be evicted by Kecleon having an opinion.
     */
    private chatterBubbles?: ChatBubbleManager;
    /** Wall-clock ms before which the town stays quiet (cooldown + entry grace). */
    private chatterQuietUntil = 0;
    /** An exchange is mid-flight — nothing else may start. */
    private chatterSpeaking = false;
    /** The one pending next-line timer (exchanges never overlap). */
    private chatterTimer?: Phaser.Time.TimerEvent;
    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    private obstacles!: Phaser.Physics.Arcade.StaticGroup;
    /** Fixed hub camera zoom — hub text rasterises 1:1 against it. */
    private static readonly HUB_ZOOM = 4;
    /** Player↔obstacles collider — re-attached when the leader sprite swaps. */
    private playerCollider?: Phaser.Physics.Arcade.Collider;
    /** Guards refreshLeaderSprite against overlapping dialog-close bursts. */
    private leaderRefreshInFlight = false;
    private player!: HubWorldPlayer;
    /** Map pixel size — station labels clamp inside it so edge stations stay readable. */
    private mapWidthPx = 0;
    private mapHeightPx = 0;

    // ─── The west road (doc 22 §2, T2a) ───
    /** Return spawn when arriving from the plot; 'spawn-west' point overrides. */
    private westSpawn = { x: 20, y: 236 };
    /** West-exit trigger; an "Exits" rect named 'plot' overrides it. The
     *  shipped map has no Exits layer, so this fallback IS the exit today.
     *  Re-picked from the design's first-pass (0,380): that spot sits in a
     *  pocket the shipped obstacle layer walls off completely — the only
     *  reachable west-edge ground is y 8–272 / 304–328 (BFS over the map's
     *  colliders, runtime-verified), so the road mouth lives at y 200–272,
     *  west of the Kecleon shops. */
    private plotExitRect = { x: 0, y: 200, w: 12, h: 72 };
    private plotExitOverlap?: Phaser.Physics.Arcade.Collider;
    private plotExitZone?: Phaser.GameObjects.Zone;
    private plotSign?: Phaser.GameObjects.Image;
    /** square.plot beat cache — the road is a forgotten place before it. */
    private plotRemembered = false;
    /** Closed-line re-arm: shown once per approach, reset on walking away. */
    private plotClosedShown = false;
    private plotDeparting = false;

    constructor() {
        super(Scenes.HubWorld);
    }

    override onPreload() {
        this.load.image('tiles', this.assetService.getAssetUrl('feature/hub-world/5327.png'));
        // this.load.image('tiles', 'assets/feature/hub-world/5327-2.png');
        this.load.tilemapTiledJSON(
            'map',
            this.assetService.getAssetUrl('feature/hub-world/pokemon-square-final.json'),
        );

        // Preload the default Pokemon sprite data
        const defaultPokemonId = '0000';
        const pokemonIdPadded = defaultPokemonId.padStart(4, '0');

        // Preload manifest for default Pokemon
        this.load.json(
            `pokemon_${pokemonIdPadded}_manifest`,
            this.assetService.getAssetUrl(`sprites/${pokemonIdPadded}/manifest.json`),
        );

        // Move-flourish particles (doc 08): same rig as the dungeon
        this.particleLoader.preloadManifest(this);
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the hub
        // gallery (A4) and the animated props (A6) read them from here.
        this.sheetLoader.preloadManifests(this);

        // Forgotten-place prop (doc 19): the same object-sprite family the
        // dungeon loads (Stairs_Down.None, Trap_*.None)
        this.load.image('Sign.None', this.assetService.getAssetUrl('objects/Sign.None.png'));

        // West-road marker (doc 22 §2): a forgotten sign until square.plot
        this.load.image('sign-none', this.assetService.getAssetUrl('objects/Sign.None.png'));
    }

    override onInit() {}

    override async onCreate(data?: { from?: string }) {
        this.hubVisitId++;
        // Bulletin board Expeditions tab → reopen the frozen-run review
        // (resume/abandon). EventBus so BOTH open paths (station walk-up
        // and the e2e test-api hook) reach the scene the same way.
        this.onBus(AppEvents.OPEN_EXPEDITION_REVIEW, () => {
            if (this.scene.isActive() && !this.run.isActive()) {
                void this.resolveFrozenRun();
            }
        });
        // Hold the scene invisible until the square is fully staged: the
        // map otherwise renders at zoom 1 ("tiny") until setupCamera runs,
        // and NPCs pop in one by one after the leader. Camera alpha (not a
        // fade effect) so not even the first frame leaks through; the
        // reveal below fades in from black once createStations resolves.
        this.cameras.main.setAlpha(0);
        this.cameras.main.setZoom(4);

        // Hub theme loops for the whole square visit (crossfades from
        // whatever the dungeon was playing)
        this.musicService.play(HUB_BGM, { crossfadeMs: 600, fadeInMs: 600 });

        this.input.keyboard?.on('keydown-ENTER', () => void this.openDungeonSelect());

        // A party member started a shared-seed run (doc 10 §2) — follow them
        this.session.onRunStart = payload => {
            if (this.run.isActive()) return;
            void this.followPartyRun(payload);
        };

        // Add background image
        this.background = this.add.image(0, 0, 'tiles');
        this.background.setOrigin(0, 0);

        // Create tilemap
        const map = this.make.tilemap({ key: 'map' });
        this.mapWidthPx = map.widthInPixels;
        this.mapHeightPx = map.heightInPixels;
        const tileset = map.addTilesetImage('pokemon-square-base', 'tiles');
        if (!tileset) {
            console.error('Tileset not found');
            return;
        }

        // Create layers
        const _belowLayer = map.createLayer('Below Player', tileset, 0, 0);
        const _worldLayer = map.createLayer('World (Collide)', tileset, 0, 0);
        const _aboveLayer = map.createLayer('Above Player', tileset, 0, 0);

        // Stations anchor to the map's "Stations" object layer when present
        this.applyStationAnchors(map);
        this.applyExitAnchors(map);

        // Initialize player at spawn position — the west road mouth when
        // returning from the plot, the square's center otherwise
        const fromPlot = data?.from === 'plot';
        const spawnX = fromPlot ? this.westSpawn.x : 300;
        const spawnY = fromPlot ? this.westSpawn.y : 300;

        // Walk the square as the team leader (quiz starter / promoted member)
        const leader = await this.save.getLeader();
        const leaderDexId = String(leader?.dexNo ?? 0).padStart(4, '0');

        // Sprite eviction at the hub↔dungeon boundary, on the ENTRY side.
        // A Phaser transition starts the incoming scene before the outgoing
        // one shuts down, so sweeping on the way OUT would destroy managers
        // the next scene had already begun loading. Here the run's cast —
        // every enemy, boss, outlaw and escort of the floor just left — is
        // still cached and nothing of this visit is loaded yet.
        this.pokemonLoader.unloadAllExcept([leaderDexId]);

        // Guild Register (doc 28): hub entry is the checkpoint where anything
        // the register missed catches up — queued mints/releases/field reports
        // replay, and the signed attestation refreshes for T5b's lobby. Both
        // are fire-and-forget and no-op when signed out or offline: the square
        // must never wait on, or be blocked by, the register (doc 19 §7).
        void this.guildRegistry.syncPending();
        void this.guildRegistry.refreshAttestation();
        // Presence carries the leader's seal so teammates' sidebars and hub
        // ghosts read it (cosmetic — MP-1 keeps the real gate on the
        // attestation, never on a peer's own claim).
        this.session.updateLocalStatus({ vf: leader?.registered === true ? 1 : 0 });

        // Create player and wait for initialization. The walker idles, walks
        // and flourishes the leader's own moves (doc 08) — nothing else — so
        // it loads that set rather than the ~35-animation full manifest.
        this.player = this.injectableService.createInjectableClass(HubWorldPlayer, [
            this,
            spawnX,
            spawnY,
            leaderDexId,
            animationsForMoves(leader?.moves, HUB_PLAYER_ANIMATIONS),
        ]);

        // Wait for player to be fully initialized. A fast dungeon entry can
        // shut this scene down mid-wait — everything below touches torn-down
        // Phaser systems (physics is null post-shutdown), so bail out.
        await this.waitForPlayerInitialization();
        if (!this.scene.isActive()) return;

        // Handle collisions (needs player.sprite to exist)
        this.createColliders(map);

        // Set up camera (needs player.sprite to exist)
        this.setupCamera();

        // Development mode controls
        if (isDevMode()) {
            this.setupDevControls();
        }

        // Pokémon Square stations: walk up + press E/Space (doc 08)
        this.pondUnlocked = await this.storyState.hasBeat('square.pond');
        await this.createStations();

        // The daily cycle (doc 20 §8 / doc 21 §4). Deliberately NOT awaited:
        // the visitor is one server round-trip behind the rest of the square
        // and arriving a moment late is invisible, whereas holding the fade-in
        // on a network read is exactly the "hub blocked by a fetch" the
        // offline rule forbids. Both calls self-guard on scene.isActive().
        void this.createDailyVisitor();
        void this.refreshCoinStation();

        // The west road (doc 22 §2): forgotten sign or open exit to the plot
        await this.createPlotGate();

        // Any open dialog OR the Tab menu OR a focused chat input OR the
        // fishing minigame owns input: the walker stops (Phaser reads key
        // STATE, so only a shared gate can stop it — doc 10 input worlds)
        this.player.isUiCaptured = () =>
            this.dialogService.hasOpenDialogs() ||
            this.hubMenu.open() ||
            this.chat.inputCaptured() ||
            this.fishing.active() ||
            // The asset gallery has a filter box: a typed 'd' must not also
            // walk the leader out from under the preview stage (doc 30 §4).
            this.gallery.open();

        // Hub Tab menu hooks (doc 08): the Angular overlay owns the menu;
        // move picks flourish here and replicate to the party as an emote
        this.hubMenu.canOpen = () => !this.cutsceneActive && !this.dialogBusy;
        this.particleLoader.initFromCache(this);
        this.sheetLoader.initFromCache(this);
        this.installVfxChannels();
        // Ambient props (doc 30 §3.2, A6). Deliberately NOT awaited, like the
        // daily visitor: the square is scenery-complete without them and each
        // one is a separate atlas fetch, so holding the fade-in on them would
        // trade a visible delay for a flower.
        void this.createAmbientProps();
        this.hubMenu.onUseMove = moveName => {
            const sprite = this.player?.sprite;
            if (sprite) {
                this.player.playMoveAnim(moveName);
                this.playMoveVfx(moveName, sprite.x, sprite.y, this.player.direction);
            }
            if (this.session.isActive()) this.session.sendEmote(moveName);
        };
        // A teammate flourished a move — replay it on their ghost
        this.session.onEmote = (moveName, fromPeerId) =>
            this.playGhostEmote(fromPeerId, moveName);

        // Home from an expedition (doc 30 §3.3, A5): the team materialises in
        // the square the same white column it left the floor in. Emitted
        // AFTER installVfxChannels — the beam channel is this scene's own
        // subscription, and a column fired before it exists goes nowhere.
        if (data?.from === 'dungeon') {
            emitColumn('hub-dungeon-return');
            fadeSpriteForColumn(this, this.player.sprite, 'hub-dungeon-return');
        }

        // Everything is staged — reveal the square with a fade from black
        this.cameras.main.setAlpha(1);
        this.cameras.main.fadeIn(400, 0, 0, 0);

        this.input.keyboard?.on('keydown-E', () => this.interactWithNearestStation());
        this.input.keyboard?.on('keydown-SPACE', () => this.interactWithNearestStation());
        // ESC → audio settings, so volume is reachable without the main menu.
        // The open-flag guard matters: ESC also closes the CDK dialog, and
        // without it the same keypress would instantly reopen a fresh one.
        let audioDialogOpen = false;
        this.input.keyboard?.on('keydown-ESC', () => {
            if (
                this.dialogBusy ||
                this.cutsceneActive ||
                audioDialogOpen ||
                this.dialogService.hasOpenDialogs() ||
                this.hubMenu.open() || // ESC is closing the Tab menu right now
                // ESC is closing the chat input/panel — inputCaptured keeps a
                // short grace after blur so the SAME keypress can't fall
                // through here and open audio settings (doc 23 §4)
                this.chat.inputCaptured() ||
                this.chat.panelOpen() ||
                // ESC is closing the asset gallery (doc 30 §4)
                this.gallery.open()
            ) {
                return;
            }
            audioDialogOpen = true;
            const ref = this.dialogService.open(AudioSettingsDialogComponent);
            // Reset next tick: the closing ESC keydown must not see the
            // flag already cleared (CDK and Phaser share the same event)
            ref.closed.subscribe(() => setTimeout(() => (audioDialogOpen = false)));
        });
        this.events.on('update', () => this.updateStationPrompt());
        // The prompt GLUES to the sprite on postupdate — after physics has
        // moved it this frame (same pattern as the player shadow). Setting
        // its position in update() lagged one physics step behind and the
        // label visibly shook against the smooth sprite, worst on diagonals.
        this.events.on('postupdate', () => {
            const sprite = this.player?.sprite;
            if (sprite && this.interactPrompt?.visible) {
                this.interactPrompt.setPosition(sprite.x, sprite.y - 24);
                this.keepLabelOnMap(this.interactPrompt);
            }
        });

        // Chat bubbles (doc 23 §2): one per speaker, above where the ghost
        // name label sits, glued on postupdate like the interact prompt.
        const reducedMotion = prefersReducedMotion();
        this.chatBubbles = new ChatBubbleManager(this, text =>
            createSpeechBubble(this, text, {
                // Hub text rule (addHubText): size 8 → HUB_ZOOM × 8/16 integer
                textSizeWorldPx: 8,
                resolution: Math.max(
                    1,
                    Math.round(HubWorldScene.HUB_ZOOM * 0.5 * (window.devicePixelRatio || 1)),
                ),
                depth: 61,
                reducedMotion,
            }),
        );
        const bubbleAnchor = (key: string): { x: number; y: number } | null => {
            if (key === 'self') {
                const s = this.player?.sprite;
                return s ? { x: s.x, y: s.y - 26 } : null;
            }
            const ghost = this.hubGhosts.get(key);
            return ghost ? { x: ghost.sprite.x, y: ghost.sprite.y - 26 } : null;
        };
        this.onBus(AppEvents.CHAT_BUBBLE, ({ speakerId, text }) => {
            if (!text || !this.chatBubbles || !this.scene.isActive()) return;
            // Speaker not mirrored in the square (e.g. mid-dungeon) — log only
            if (!bubbleAnchor(speakerId)) return;
            this.chatBubbles.show(speakerId, text);
            this.chatBubbles.updatePositions(bubbleAnchor);
        });
        this.events.on('postupdate', () => this.chatBubbles?.updatePositions(bubbleAnchor));

        // Ambient chatter (doc 20 §5): the town talking without being asked.
        // Same bubble craft as chat, anchored ABOVE the station sign so the
        // label stays readable, and glued on postupdate for the same reason
        // the interact prompt is — update() lags a physics step and the text
        // visibly shakes. (The NPCs are static today; a wandering cast is
        // coming, and an anchor that only works for furniture is a trap.)
        this.chatterBubbles = new ChatBubbleManager(this, text =>
            createSpeechBubble(this, text, {
                textSizeWorldPx: 8,
                resolution: Math.max(
                    1,
                    Math.round(HubWorldScene.HUB_ZOOM * 0.5 * (window.devicePixelRatio || 1)),
                ),
                depth: 62,
                maxWidthPx: 130,
                reducedMotion,
            }),
        );
        this.events.on('postupdate', () =>
            this.chatterBubbles?.updatePositions(key => this.chatterAnchor(key)),
        );
        this.events.on('update', () => this.updateAmbientChatter());
        // One cooldown of quiet on arrival: the square fades in, story beats
        // get first refusal, and nobody bickers over a cutscene.
        this.chatterQuietUntil = Date.now() + BALANCE.hubChatterCooldownMs;
        void this.chatter.refresh();

        // Team management / Luminous Spring can change WHO the leader is or
        // what species they are — when any UI closes, re-check and swap the
        // walking sprite in place (evolution + leader-change sprite bug).
        let uiWasCaptured = false;
        this.events.on('update', () => {
            const captured = this.dialogService.hasOpenDialogs() || this.hubMenu.open();
            if (uiWasCaptured && !captured) {
                void this.refreshLeaderSprite();
                // A station visit can change rank, party or a story beat —
                // all of them gate chatter, so re-snapshot on the way out.
                void this.chatter.refresh();
            }
            uiWasCaptured = captured;
        });

        // Gamepad X (W3C button 2) = interact, the pad equivalent of E —
        // stations were keyboard-only from a controller before.
        // interactWithNearestStation self-guards (dialogs/cutscene/menu).
        let prevPadInteract = false;
        this.events.on('update', () => {
            const pressed = padButtonPressed(activeGamepad(), 2);
            if (pressed && !prevPadInteract) this.interactWithNearestStation();
            prevPadInteract = pressed;
        });

        // Party presence: broadcast our square position, mirror teammates
        this.events.on('update', () => this.syncHubPresence());

        // Leaving the hub (dungeon start, scene swap) reels the line in —
        // the minigame is hub-only and must not tick over other scenes.
        this.events.once('shutdown', () => this.fishing.end());

        // Fishing minigame feedback on the canvas side: the bite pops '!'
        // over the player (CutsceneDirector.emote), the landing a '♪'.
        this.events.on('update', () => {
            const phase = this.fishing.phase();
            if (phase === this.lastFishingPhase) return;
            this.lastFishingPhase = phase;
            const sprite = this.player?.sprite;
            if (!sprite) return;
            if (phase === 'bite') {
                void new CutsceneDirector(this, {
                    onExclaim: () => void this.battleSfx.play('EVT_Emote_Exclaim_Surprised'),
                }).emote(sprite, '!');
            } else if (phase === 'landed') {
                void new CutsceneDirector(this).emote(sprite, '♪');
            }
        });

        // Hub-entry sequence — these each own the screen, so they must run
        // one after another, never concurrently (a frozen-run Resume dialog
        // once opened on top of a playing cutscene)
        void this.runHubEntryFlow();
    }

    /**
     * Ordered hub-entry interactions: frozen-run resolution first (it can
     * leave the hub entirely), then one-shot story beats — and only if we
     * are actually staying in the square.
     */
    private async runHubEntryFlow(): Promise<void> {
        // Lazy repair before anything reads the home ladder: a save that met
        // the registry's old auto-mark has the plot beat and no home tier,
        // which locks the deeds forever (audit 2026-09-11 §F1). Silent and
        // idempotent — a player with no plot yet has nothing to heal.
        try {
            await this.homeDeeds.healGrantedPlot();
        } catch (error) {
            console.error('[Hub] plot-grant backfill failed', error);
        }
        try {
            await this.resolveFrozenRun();
        } catch (error) {
            console.error('[Hub] frozen-run resolution failed', error);
        }
        // Resuming an expedition (or following a party run) leaves the hub —
        // story beats wait for the next visit
        if (this.run.isActive() || !this.scene.isActive()) return;
        // Owed grants land HERE (2026-09-12). Everything a run-end teardown,
        // a rank-up or an interrupted reload left in `pmdPendingGrants` is
        // placed silently if it fits, and only stops to ask for room if it
        // genuinely does not. Deliberately BEFORE the story beats: a beat
        // that hands over another item should not find the bag still full,
        // and this is the last point the player has full agency before a
        // cutscene owns the screen.
        try {
            await this.grants.drain({ interactive: true });
        } catch (error) {
            console.error('[Hub] owed-grant delivery failed', error);
        }
        if (!this.scene.isActive()) return;
        await this.maybePlayStoryCutscenes();
    }

    // ─── Story cutscenes (doc 13) ───

    /**
     * Named stage waypoints, resolved from the LIVE map at play time — the
     * stations array is re-anchored from the Tiled object layer on create,
     * so scripts survive hub redesigns (the answer to "what if a new shop
     * opens where the actors used to walk").
     */
    private storyWaypoint(name: 'gate' | 'spawn', dx = 0, dy = 0): StagePoint {
        if (name === 'spawn') return { x: 300 + dx, y: 300 + dy };
        const station = this.stations.find(s => s.key === name);
        return { x: (station?.x ?? 300) + dx, y: (station?.y ?? 150) + dy };
    }

    /**
     * The evening hill over town (doc 15 A1-6). First-pass coords near the
     * spring's rise; a Tiled "Stations" point named 'hill' overrides them.
     */
    private hillPoint: StagePoint = { x: 140, y: 150 };

    /** Live position of a manned station's NPC (cutscene reaction targets). */
    private stationNpcAt(key: string): StagePoint | null {
        const station = this.stations.find(s => s.key === key && s.npcId);
        return station ? { x: station.x, y: station.y } : null;
    }

    /** Hide/show a station's static NPC while a staged twin acts for it. */
    private setStationNpcVisible(key: string, visible: boolean): void {
        const sprites = this.stationNpcSprites.get(key);
        sprites?.sprite.setVisible(visible);
        sprites?.shadow.setVisible(visible);
    }

    /**
     * One story key to prose for cast-less hub messages ({{param}} syntax,
     * doc 14 §3). A missing key renders AS the key, same as StoryScript.t —
     * authors see the gap instead of a silent blank.
     */
    private storyText(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Display name for any id an SOS or parked-run message can hold — the
     * pit and the weekly raid aren't registry entries, so the raw ids would
     * otherwise leak into dialogue as 'the-pit' / 'weekly-raid'.
     */
    private runDisplayName(dungeonId: string): string {
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        return runDisplayName(dungeonId, week.raid);
    }

    /** PMD story dialogue (portraits + emotions); resolves the choices made. */
    private async sayStory(lines: (string | StoryLine)[]): Promise<StoryTextResult> {
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: { lines },
                disableClose: true,
                backdropClass: 'cdk-overlay-transparent-backdrop',
            },
        );
        const picks = (await firstValueFrom(ref.closed)) as unknown as
            | StoryTextResult
            | undefined;
        return picks ?? {};
    }

    /**
     * One-shot hub story beats (doc 15 Act 1), highest-priority first and
     * ONE per hub entry — the square breathes between scenes, and vignettes
     * never stack onto plot beats.
     */
    private async maybePlayStoryCutscenes(): Promise<void> {
        try {
            await this.progress.whenLoaded();
            // Full cast (hero + Partner). Null pre-quiz or on partner-less
            // legacy saves — partner-driven scenes wait for it.
            const castScript = await this.buildStoryScript();

            // A1-1 awakening: first hub entry with quiz + partner pick done
            if (castScript && !(await this.storyState.hasBeat('act1.awakening'))) {
                const script = castScript;
                const picks = await this.runStoryScene(
                    script,
                    [script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () =>
                        playAwakeningScene({
                            scene: this,
                            stage: this.sceneStage!,
                            director: this.sceneDirector!,
                            script,
                            say: lines => this.sayStory(lines),
                            waypoint: (name, dx, dy) => this.storyWaypoint(name, dx, dy),
                            setPlayerVisible: v => this.setPlayerVisible(v),
                            playerSprite: this.player.sprite,
                            stopMusic: () => void this.musicService.stop(400),
                            playDuskTheme: () =>
                                this.musicService.play(STORY_BGM.duskBeach, { fadeInMs: 2000 }),
                            crossfadeToHubTheme: () => this.musicService.crossfadeTo(HUB_BGM, 1500),
                            restoreCamera: () => this.restoreCameraFollow(),
                        }),
                    awakeningAnimations(script),
                );
                const tone = picks?.[AWAKENING_CHOICE_ID];
                if (tone) await this.storyState.setChoice(AWAKENING_CHOICE_ID, tone);
                await this.storyState.markBeat('act1.awakening');
                return;
            }

            // A1-3 Team Alakazam: after Tiny Woods falls. No Partner lines
            // in the scene, so partner-less legacy saves still get it — the
            // leader stands in for the cast slots the template never reads.
            const alakazamScript = castScript ?? (await this.buildLeaderStandInScript());
            if (
                alakazamScript &&
                this.progress.isCleared('tiny-woods') &&
                !(await this.save.getStoryFlag('team-alakazam-intro'))
            ) {
                const script = alakazamScript;
                await this.runStoryScene(script, TEAM_ALAKAZAM_DEX_NOS, () =>
                    playTeamAlakazamIntro({
                        stage: this.sceneStage!,
                        director: this.sceneDirector!,
                        script,
                        speciesName: s => this.storyState.speciesName(s),
                        say: lines => this.sayStory(lines),
                        waypoint: (name, dx, dy) => this.storyWaypoint(name, dx, dy),
                        npcAt: key => this.stationNpcAt(key),
                        playerSprite: this.player.sprite,
                        playSfx: key => void this.battleSfx.play(key),
                        playSting: () =>
                            this.musicService.play(STORY_BGM.teamCharm, {
                                fadeInMs: 600,
                                crossfadeMs: 400,
                            }),
                        endSting: () => this.musicService.crossfadeTo(HUB_BGM, 900),
                        restoreCamera: () => this.restoreCameraFollow(),
                    }),
                    teamAlakazamAnimations(),
                );
                await this.save.setStoryFlag('team-alakazam-intro');
                await this.storyState.markBeat('act1.alakazam-sighting');
                return;
            }

            // A1-6 vignette #1: hub entry after dungeon 4, plays once
            if (
                castScript &&
                this.progress.isCleared('mt-blaze') &&
                !(await this.storyState.hasBeat('act1.vignette-bell'))
            ) {
                const script = castScript;
                const picks = await this.runStoryScene(
                    script,
                    [script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () =>
                        playVignetteBell({
                            scene: this,
                            stage: this.sceneStage!,
                            director: this.sceneDirector!,
                            script,
                            say: lines => this.sayStory(lines),
                            hillWaypoint: () => ({ ...this.hillPoint }),
                            setPlayerVisible: v => this.setPlayerVisible(v),
                            playEveningTheme: () =>
                                this.musicService.play(STORY_BGM.endOfDay, { fadeInMs: 1500 }),
                            crossfadeToHubTheme: () => this.musicService.crossfadeTo(HUB_BGM, 1200),
                            restoreCamera: () => this.restoreCameraFollow(),
                        }),
                    vignetteBellAnimations(script),
                );
                const tone = picks?.[BELL_CHOICE_ID];
                if (tone) await this.storyState.setChoice(BELL_CHOICE_ID, tone);
                await this.storyState.markBeat('act1.vignette-bell');
                return;
            }

            // T3 `square.pond` unlock (doc 27 §1): the second Tiny Woods
            // visit found the Old Rod. Clear COUNTS aren't representable
            // until T0's progression web lands, so the fast path reads
            // first-graypatch + tiny-woods cleared (the graypatch beat
            // itself needs Mt. Thunder, well past a second Tiny Woods run);
            // the slow path is the rank tier. Brief-sanctioned fallback.
            if (BALANCE.fishingEnabled && !this.pondUnlocked) {
                const profile = await this.save.getProfile();
                const fastPath =
                    (await this.storyState.hasBeat('act1.first-graypatch')) &&
                    this.progress.isCleared('tiny-woods');
                const slowPath = rankForRp(profile.rankPoints).tier >= BALANCE.fishPondRankTier;
                if (fastPath || slowPath) {
                    const script =
                        castScript ?? (await this.buildLeaderStandInScript());
                    if (script) {
                        const pondStation = this.stations.find(s => s.key === 'pond');
                        await this.runStoryScene(script, POND_CUTSCENE_DEX_NOS, () =>
                            playPondUnlock({
                                stage: this.sceneStage!,
                                director: this.sceneDirector!,
                                script,
                                speciesName: s => this.storyState.speciesName(s),
                                say: lines => this.sayStory(lines),
                                pondPoint: {
                                    x: pondStation?.x ?? 180,
                                    y: pondStation?.y ?? 384,
                                },
                                springPoint: this.stationNpcAt('spring'),
                                playerSprite: this.player.sprite,
                                playSfx: key => void this.battleSfx.play(key),
                                restoreCamera: () => this.restoreCameraFollow(),
                            }),
                            pondCutsceneAnimations(),
                        );
                        await this.storyState.markBeat('square.pond');
                        this.pondUnlocked = true;
                        this.setPondLocked(false);
                        return;
                    }
                }
            }

            // square.charter (doc 19): once the team is inducted, Ampharos
            // finally asks Kangaskhan for the founding ledger. No cast
            // lines, so the leader stand-in covers partner-less saves.
            const charterScript = castScript ?? (await this.buildLeaderStandInScript());
            if (
                charterScript &&
                (await this.storyState.hasBeat('act1.guild-induction')) &&
                !(await this.storyState.hasBeat('square.charter'))
            ) {
                const script = charterScript;
                await this.runStoryScene(script, CHARTER_DEX_NOS, () =>
                    playCharterScene({
                        stage: this.sceneStage!,
                        director: this.sceneDirector!,
                        script,
                        speciesName: s => this.storyState.speciesName(s),
                        say: lines => this.sayStory(lines),
                        npcAt: key => this.stationNpcAt(key),
                        setStationNpcVisible: (key, visible) =>
                            this.setStationNpcVisible(key, visible),
                        playSfx: key => void this.battleSfx.play(key),
                        restoreCamera: () => this.restoreCameraFollow(),
                    }),
                    charterAnimations(),
                );
                await this.storyState.markBeat('square.charter');
                // The recovered charter opens the Team Log, once, right here
                this.openSimpleDialog(TeamLogDialogComponent);
                return;
            }

            // square.plot (doc 22 §2): Persian grants the west-road plot.
            // Gated on act1.guild-induction because T0 (the Charter page)
            // has not merged — re-gate on 'square.charter' when it lands.
            if (
                castScript &&
                (await this.storyState.hasBeat('act1.guild-induction')) &&
                !(await this.storyState.hasBeat('square.plot'))
            ) {
                const script = castScript;
                await this.runStoryScene(
                    script,
                    [...PLOT_GRANT_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () =>
                        playPlotGrant({
                            director: this.sceneDirector!,
                            script,
                            speciesName: s => this.storyState.speciesName(s),
                            say: lines => this.sayStory(lines),
                            npcAt: key => this.stationNpcAt(key),
                            playerSprite: this.player.sprite,
                            playSfx: key => void this.battleSfx.play(key),
                            restoreCamera: () => this.restoreCameraFollow(),
                        }),
                );
                await this.storyState.markBeat('square.plot');
                // The campsite exists from this moment (home.config tier 0)
                await this.save.updateHome({ tier: 0, visibility: 'private' });
                this.openPlotRoad();
                return;
            }
        } catch (error) {
            console.error('[Story] cutscene failed', error);
        }
    }

    /** True while a scripted scene owns input (gates stations/dungeon select). */
    private cutsceneActive = false;
    private sceneDirector?: CutsceneDirector;
    private sceneStage?: CutsceneStage;

    /** The keyed say-pipeline bound to the recorded cast; null pre-cast. */
    private async buildStoryScript(): Promise<StoryScript | null> {
        const cast = await this.storyState.cast();
        if (!cast) return null;
        return new StoryScript(this.trans, cast);
    }

    /**
     * Degraded pipeline for scenes with no Partner lines: the leader fills
     * both cast slots. Null pre-quiz (empty roster).
     */
    private async buildLeaderStandInScript(): Promise<StoryScript | null> {
        const leader = await this.save.getLeader();
        if (!leader) return null;
        const stand = {
            rosterId: leader.id,
            species: leader.species,
            dexNo: leader.dexNo,
            name: this.storyState.speciesName(leader.species),
        };
        return new StoryScript(this.trans, { hero: stand, partner: stand });
    }

    /**
     * Scene-entry helper (doc 15 §0): input/camera/status boilerplate,
     * portrait pre-warm, and the once-per-act cast-swap garnish — when the
     * live leader isn't the story hero, the Partner gets one aside before
     * the scene ("Still you, though. I'd know you anywhere.").
     *
     * `animations` is the scene's up-front declaration (CutsceneStage):
     * those animations are in place before the first beat, and the cast
     * loads scoped to them. Omit it and the scene runs exactly as before —
     * full sprite loads, missing animations caught by the driver's
     * on-demand fallback.
     */
    private async runStoryScene<T>(
        script: StoryScript,
        portraitDexNos: number[],
        scene: () => Promise<T>,
        animations?: CutsceneAnimationDecl,
    ): Promise<T | undefined> {
        this.sceneDirector = new CutsceneDirector(this);
        this.sceneStage = new CutsceneStage(this, this.pokemonLoader);
        this.cutsceneActive = true;
        this.player.inputLocked = true;
        this.session.updateLocalStatus({ inCutscene: 1 });
        try {
            // Warm all portraits so emotion swaps never flash mid-dialogue
            await this.portraits.preloadPortraitsFor(portraitDexNos);

            const leader = await this.save.getLeader();
            if (
                leader &&
                leader.id !== script.cast.hero.rosterId &&
                !(await this.save.getStoryFlag('act1-castswap-said'))
            ) {
                await this.sayStory([script.partner('story.common.castswap.1', 'Happy')]);
                await this.save.setStoryFlag('act1-castswap-said');
            }

            return await this.sceneStage.present(animations, scene);
        } finally {
            this.sceneStage.destroyAll();
            this.sceneDirector = undefined;
            this.sceneStage = undefined;
            this.cutsceneActive = false;
            this.player.inputLocked = false;
            this.setPlayerVisible(true);
            this.session.updateLocalStatus({ inCutscene: 0 });
            this.restoreCameraFollow();
        }
    }

    private restoreCameraFollow(): void {
        if (this.player?.sprite) {
            this.camera.startFollow(this.player.sprite, true, 0.1, 0.1);
        }
    }

    /** Story scenes stage the cast as actors; the live player hides meanwhile. */
    private setPlayerVisible(visible: boolean): void {
        this.player?.sprite?.setVisible(visible);
        this.player?.shadow?.setVisible(visible);
    }

    /** Render ghosts this far in the past — buys jitter room over the ~50ms send tick. */
    private static readonly GHOST_INTERP_DELAY_MS = 120;
    /** Position broadcast tick — with the interp delay this is the felt latency floor. */
    private static readonly PRESENCE_SEND_MS = 50;
    /** A jump larger than this between reports is a warp — snap, don't glide. */
    private static readonly GHOST_TELEPORT_DIST = 160;

    /**
     * Hub presence (doc 10 §2): broadcast our pixel position and mirror
     * party members as walking ghosts. Ghosts render the peer's timestamped
     * snapshot stream a fixed delay in the past (netcode-style entity
     * interpolation), so remote motion is as steady as local motion instead
     * of the rubber-band lerp-to-latest it used to be.
     */
    private syncHubPresence(): void {
        if (!this.session.isActive()) {
            if (this.hubGhosts.size > 0) this.destroyHubGhosts();
            return;
        }

        this.reconcileHubGhosts();

        const renderT = Date.now() - HubWorldScene.GHOST_INTERP_DELAY_MS;
        for (const ghost of this.hubGhosts.values()) {
            const snaps = ghost.snaps;
            if (snaps.length === 0) continue;
            // Drop history well behind the render time (keep one anchor)
            while (snaps.length > 2 && snaps[1].t <= renderT) snaps.shift();

            const s0 = snaps[0];
            const s1 = snaps.length > 1 ? snaps[1] : undefined;
            let x = s0.x;
            let y = s0.y;
            let moving = false;
            if (s1 && renderT > s0.t) {
                const f = Math.min(1, (renderT - s0.t) / Math.max(1, s1.t - s0.t));
                x = s0.x + (s1.x - s0.x) * f;
                y = s0.y + (s1.y - s0.y) * f;
                moving = f < 1 && Math.hypot(s1.x - s0.x, s1.y - s0.y) > 0.5;
            }
            // Sender-reported walk state beats the positional guess: it can't
            // flap idle/walk on buffer underruns or sub-pixel segments
            const segMv = (s1 ?? s0).mv;
            if (segMv !== undefined) moving = s0.mv === 1 || s1?.mv === 1;
            ghost.sprite.setPosition(x, y);
            ghost.shadow.setPosition(x, y);
            ghost.label.setPosition(x, y - 26);

            // Face what the segment we're rendering reported; fall back to
            // inferring from the segment delta for peers without dir
            const segDir =
                (s1 ?? s0).dir ??
                (s1
                    ? this.hubDirectionFrom(s1.x - s0.x, s1.y - s0.y, ghost.direction)
                    : ghost.direction);
            if (moving) {
                if (!ghost.walking || segDir !== ghost.direction) {
                    ghost.driver.playWalk(segDir);
                    ghost.walking = true;
                    ghost.direction = segDir;
                }
            } else if (ghost.walking || segDir !== ghost.direction) {
                ghost.direction = segDir;
                ghost.driver.setIdle(segDir);
                ghost.walking = false;
            }
        }

        const now = Date.now();
        if (now - this.lastHubPresenceSync < HubWorldScene.PRESENCE_SEND_MS) return;
        this.lastHubPresenceSync = now;

        const sprite = this.player?.sprite;
        if (sprite) {
            this.session.updateLocalStatus({
                location: 'hub',
                x: Math.round(sprite.x),
                y: Math.round(sprite.y),
                dir: this.player.direction,
                mv: this.player.isMoving ? 1 : 0,
            });
        }
    }

    private reconcileHubGhosts(): void {
        const inHub = this.session.peersInHub();
        const present = new Set(inHub.map(p => p.peerId));

        for (const [peerId, ghost] of this.hubGhosts) {
            if (!present.has(peerId)) {
                ghost.sprite.destroy();
                ghost.shadow.destroy();
                ghost.label.destroy();
                this.hubGhosts.delete(peerId);
            }
        }

        for (const peer of inHub) {
            const existing = this.hubGhosts.get(peer.peerId);
            if (existing) {
                // One snapshot per presence report (lastSeen = receive time)
                if (peer.lastSeen !== existing.lastSeen) {
                    existing.lastSeen = peer.lastSeen;
                    const prev = existing.snaps[existing.snaps.length - 1];
                    const snap = {
                        t: peer.lastSeen,
                        x: peer.x,
                        y: peer.y,
                        dir: peer.dir as Direction8 | undefined,
                        mv: peer.mv,
                    };
                    if (
                        prev &&
                        Math.hypot(snap.x - prev.x, snap.y - prev.y) >
                            HubWorldScene.GHOST_TELEPORT_DIST
                    ) {
                        // Warp (station exit, scene staging): jump, don't glide
                        existing.snaps.length = 0;
                    }
                    existing.snaps.push(snap);
                    if (existing.snaps.length > 20) existing.snaps.shift();
                }
                // Cutscene marker (doc 13): teammates see why this player is idle
                existing.label.setText(this.hubGhostLabel(peer));
                // Splash edge (fs 2 = bite/landing): same '!' the owner sees
                const fs = peer.fs ?? 0;
                if (fs !== existing.fs) {
                    existing.fs = fs;
                    if (fs === 2) void new CutsceneDirector(this).emote(existing.sprite, '!');
                }
                continue;
            }
            if (this.hubGhostsLoading.has(peer.peerId)) continue;
            this.hubGhostsLoading.add(peer.peerId);
            void this.spawnHubGhost(
                peer.peerId,
                peer.species,
                this.hubGhostLabel(peer),
                peer.x,
                peer.y,
                (peer.dir as Direction8) || 'down',
            );
        }
    }

    /**
     * A hub ghost's floating label: team name, the cutscene marker, and the
     * guild seal (doc 28 §2).
     *
     * Canvas text can't host the SVG seal the Angular surfaces draw, so this
     * is the emoji glyph AND the keyed word — the same "never colour or icon
     * alone" rule, met with the only two ingredients Phaser text has.
     * Unsealed peers get no marker: absence of a credential is the quiet
     * state, and every roster/register surface spells it out in full.
     */
    private hubGhostLabel(peer: {
        name: string;
        inCutscene?: number;
        vf?: number;
        fs?: number;
    }): string {
        const seal =
            peer.vf === 1
                ? ` ${REGISTERED_SEAL_EMOJI} ${this.storyText(REGISTERED_LABEL_KEY)}`
                : '';
        if (peer.inCutscene) return `${peer.name} 🎬 in a scene…${seal}`;
        // Fishing pose (doc 27, presence fs): the ghost shows the rod.
        if ((peer.fs ?? 0) > 0) return `${peer.name} 🎣${seal}`;
        return `${peer.name}${seal}`;
    }

    private async spawnHubGhost(
        peerId: string,
        species: string,
        name: string,
        x: number,
        y: number,
        dir: Direction8,
    ): Promise<void> {
        try {
            const spriteInfo = getPMDSpriteInfo(species);
            // A ghost walks and flourishes like the local player, but its
            // owner's moveset is not ours to read — so it takes the WIDE
            // hub-player set, not a guessed narrow one, and playGhostEmote's
            // driver loads anything else the emote names on demand.
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                spriteInfo.spriteId,
                species,
                { animations: HUB_PLAYER_ANIMATIONS },
            );
            if (!manager || this.hubGhosts.has(peerId)) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(x, y);
            driver.ensureAnimations();
            driver.setIdle(dir);
            // Slightly translucent so teammates read as remote, not local
            sprites.sprite.setAlpha(0.85).setDepth(40);
            sprites.shadow.setAlpha(0.4);
            const label = this.addHubText(x, y - 26, name, 8, { color: '#80d8ff' })
                .setOrigin(0.5, 1)
                .setDepth(60);
            this.hubGhosts.set(peerId, {
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                label,
                driver,
                snaps: [{ t: Date.now(), x, y, dir }],
                lastSeen: 0,
                walking: false,
                direction: dir,
                fs: 0,
            });
        } catch {
            /* ghost sprite is flavor — presence still shows in the sidebar */
        } finally {
            this.hubGhostsLoading.delete(peerId);
        }
    }

    /** Inside the deadzone the current facing holds — never default to 'down'. */
    private hubDirectionFrom(dx: number, dy: number, fallback: Direction8): Direction8 {
        const sx = Math.abs(dx) > 4 ? Math.sign(dx) : 0;
        const sy = Math.abs(dy) > 4 ? Math.sign(dy) : 0;
        if (sy < 0) return sx < 0 ? 'up-left' : sx > 0 ? 'up-right' : 'up';
        if (sy > 0) return sx < 0 ? 'down-left' : sx > 0 ? 'down-right' : 'down';
        return sx < 0 ? 'left' : sx > 0 ? 'right' : fallback;
    }

    /** A teammate flourished a move (doc 08) — their ghost plays it, then idles. */
    private playGhostEmote(peerId: string, moveName: string): void {
        const ghost = this.hubGhosts.get(peerId);
        if (!ghost) return;
        // Particles show even mid-walk; the body anim only replaces idle
        this.playMoveVfx(moveName, ghost.sprite.x, ghost.sprite.y, ghost.direction);
        if (ghost.walking) return;
        const anim = ghost.driver.resolveAttackAnim(
            getPMDMove(moveName).animationType,
            moveName,
            ghost.direction,
        );
        if (anim === 'Attack') ghost.driver.playAttack(ghost.direction);
        else ghost.driver.playNamed(anim, ghost.direction);
        this.time.delayedCall(900, () => {
            if (!ghost.walking && this.hubGhosts.has(peerId)) {
                ghost.driver.setIdle(ghost.direction);
            }
        });
    }

    /**
     * Subscribe the square to the app's two VFX channels, and stand up the
     * asset gallery's preview stage (design doc 30 §4, ticket A4).
     *
     * The hub had neither subscription: its only effect path was
     * `playMoveVfx`, which calls the particle loader directly, so nothing
     * emitted from outside the scene could paint here. That is fine for the
     * flourish and wrong for everything else — the gallery plays through
     * these events precisely so a preview exercises the same code a move
     * does, and A5's `Column_*` on dungeon entry/exit will arrive on the
     * beam channel too.
     *
     * Both handlers anchor on the leader when the payload names no position,
     * which is the hub's equivalent of the dungeon's player anchor.
     */
    private installVfxChannels(): void {
        this.onBus(AppEvents.PLAY_PARTICLE, data => {
            const sprite = this.player?.sprite;
            if (!sprite) return;
            const center = sprite.getCenter();
            void playParticleEvent(this, this.particleLoader, data, {
                x: center.x,
                y: center.y,
            });
        });
        this.onBus(AppEvents.PLAY_BEAM, data => {
            const geometry = resolveBeamGeometry(data, () => {
                const sprite = this.player?.sprite;
                return sprite
                    ? { x: worldToTile(sprite.x), y: worldToTile(sprite.y) }
                    : null;
            });
            if (!geometry) return;
            void this.beamRenderer.play(this, geometry.from, geometry.to, data.key, {
                fps: data.fps,
                holdMs: data.holdMs,
                flashFrame: data.flashFrame,
            });
        });

        this.galleryStage = new HubGalleryStage(this, {
            particles: this.particleLoader,
            sheets: this.sheetLoader,
            pokemon: this.pokemonLoader,
            assets: this.assetService,
            leader: () => this.player?.sprite,
        });
        this.gallery.registerStage(this.galleryStage);
    }

    /**
     * Combat-free move VFX (doc 08 flourish): the move's particle layers +
     * use-SFX at a square position, shaped by animationType the same way the
     * dungeon's emitParticleForCombat shapes real combat.
     */
    private playMoveVfx(moveName: string, x: number, y: number, dir: Direction8): void {
        this.battleSfx.playMove(moveName);
        const move = getPMDMove(moveName);
        if (!move.particleKey) return;
        const allKeys = this.particleLoader.resolveAllParticleKeys(move.particleKey);
        const keys =
            allKeys.length > 0
                ? allKeys
                : ([this.particleLoader.resolveParticleKey(move.particleKey)].filter(
                      Boolean,
                  ) as string[]);
        if (keys.length === 0) return;

        const TILE = 16;
        const v = this.hubDirToVec(dir);
        for (const key of keys) {
            switch (move.animationType) {
                case 'projectile':
                    void this.particleLoader.playTo(
                        this,
                        key,
                        x,
                        y,
                        x + v.x * 3 * TILE,
                        y + v.y * 3 * TILE,
                        { dir, speed: 220 },
                    );
                    break;
                case 'melee':
                    // One tile ahead — where the swing would land
                    void this.particleLoader.playOnceAt(
                        this,
                        key,
                        x + v.x * TILE,
                        y + v.y * TILE,
                        dir,
                    );
                    break;
                default:
                    void this.particleLoader.playOnceAt(this, key, x, y, dir);
                    break;
            }
        }
    }

    private hubDirToVec(d: Direction8): { x: number; y: number } {
        const vx = d.includes('left') ? -1 : d.includes('right') ? 1 : 0;
        const vy = d.includes('up') ? -1 : d.includes('down') ? 1 : 0;
        return { x: vx, y: vy };
    }

    private destroyHubGhosts(): void {
        for (const ghost of this.hubGhosts.values()) {
            ghost.sprite.destroy();
            ghost.shadow.destroy();
            ghost.label.destroy();
        }
        this.hubGhosts.clear();
        this.hubGhostsLoading.clear();
    }

    /**
     * Frozen-run resolution (doc 05 §4): a runState doc means the last run
     * didn't end cleanly — a mid-run refresh ('active') or an SOS awaiting
     * rescue. Offer resume / continue-from-floor / settle the collapse.
     */
    /**
     * Hub expedition board (doc 05 §4 extension): EVERY parked run — story
     * dungeons and the pit — is listed for resume/abandon, so players can
     * switch modes and come back. "Later" keeps them all parked. The board
     * reopens after an abandon until the player resumes or dismisses.
     */
    private async resolveFrozenRun(): Promise<void> {
        if (this.run.isActive()) return;
        for (;;) {
            const states = await this.db.listRunStates();
            const rows: ExpeditionRow[] = [];
            for (const state of states) {
                if (state.dungeonId !== PIT_ID && !getDungeonById(state.dungeonId)) {
                    await this.db.clearRunState(state.dungeonId);
                    continue;
                }
                if (state.status === 'awaiting-rescue') {
                    const rescueStatus = await this.resolveRescueStatus(state);
                    if (rescueStatus === 'expired') continue; // penalty applied
                    rows.push({ state, rescueStatus });
                } else {
                    rows.push({ state });
                }
            }
            if (rows.length === 0) return;

            const ref = this.dialogService.open<
                ExpeditionBoardDialogComponent,
                ExpeditionBoardData
            >(ExpeditionBoardDialogComponent, { data: { rows }, disableClose: true });
            const result = (await firstValueFrom(
                ref.closed,
            )) as unknown as ExpeditionBoardResult;
            if (!result) return; // Later — everything stays parked

            if (result.action === 'resume') {
                if (result.state.dungeonId === PIT_ID) {
                    this.launchFrozenPit(result.state);
                } else {
                    const def = getDungeonById(result.state.dungeonId);
                    if (def) void this.launchFrozenRun(def, result.state);
                }
                return;
            }
            if (result.state.status === 'awaiting-rescue') {
                // Give up on the SOS: same cost as a natural expiry, so
                // abandoning can't be used to dodge the collapse penalty
                const giveUp = await this.dialogService.confirm({
                    title: 'Give up on the rescue?',
                    body: 'Your SOS will be withdrawn and the collapse penalty applies.',
                    confirmLabel: 'Give up',
                    cancelLabel: 'Keep waiting',
                });
                if (!giveUp) continue;
                if (result.state.rescueJobId != null) {
                    // Best-effort: pull the job off other boards; offline is
                    // fine, it dies by natural expiry
                    void this.rescue.cancel(result.state.rescueJobId);
                }
                await this.settleCollapse(result.state);
                continue;
            }
            // Abandon: voluntary retreat — the run's locked loot banks to
            // STORAGE (other parked runs keep their own carried items) and
            // its locked money is finally credited
            await this.bankLootToStorage(result.state.inventory);
            if (result.state.money) await this.save.earnMoney(result.state.money);
            await this.db.clearRunState(result.state.dungeonId);
        }
    }

    /** The collapse lands (doc 05 §4 rule 5): money cut, partial loot, run cleared. */
    private async settleCollapse(state: PmdRunState): Promise<void> {
        // The cut is taken from the balance inside the lock: a quicksave or a
        // mission payout landing between the read and the write would either
        // be erased or have the penalty applied to the wrong balance.
        await this.save.mutateProfile(current => {
            const lost = Math.floor(current.money * BALANCE.collapseMoneyLossPct);
            return lost > 0
                ? { patch: { money: current.money - lost }, result: lost }
                : { patch: {}, result: 0 };
        });
        await this.bankLootToStorage(state.inventory, 1 - BALANCE.collapseItemLossPct);
        // The SOS thank-you was set aside at post time — no rescue came, so
        // it returns in full (not subject to the collapse loss cut). The
        // 'rescued' resume path never gets here, so a paid-out reward can't
        // double-refund.
        if (state.rescueRewardItem) {
            await this.save.bankToStorage(state.rescueRewardItem, 1);
        }
        // state.money (run-locked findings) is deliberately NOT credited:
        // carried money is what a collapse takes
        await this.db.clearRunState(state.dungeonId);
    }

    /**
     * A run's locked items coming home go STRAIGHT to storage (2026-07-15):
     * the rank-capped bag can't absorb a whole expedition's haul, and run
     * items never had home-bag copies to merge with.
     */
    private async bankLootToStorage(
        inventory: { itemKey: string; count: number }[],
        keepFraction = 1,
    ): Promise<void> {
        for (const item of inventory) {
            const qty = Math.floor(item.count * keepFraction);
            if (qty > 0) {
                await this.save.bankToStorage(item.itemKey, qty);
            }
        }
    }

    /**
     * Rescue lifecycle for one awaiting-rescue row (doc 05 §4): 'waiting'
     * keeps the row frozen, 'rescued' arms Continue, 'expired' applies the
     * collapse penalty and clears the run here.
     */
    private async resolveRescueStatus(
        state: PmdRunState,
    ): Promise<'waiting' | 'rescued' | 'expired'> {
        const jobs = await this.rescue.listMine();
        const job = jobs.find(j => j.id === state.rescueJobId);
        if (job && (job.status === 'open' || job.status === 'claimed')) {
            return 'waiting';
        }
        if (job?.status === 'rescued') {
            return 'rescued';
        }
        if (!job && state.rescueJobId != null) {
            return 'waiting'; // offline — ask the server again next visit
        }
        // Expired (or deleted): the collapse lands now (§4 rule 5)
        await this.settleCollapse(state);
        await this.dialogService.confirm({
            title: 'No rescue came…',
            body: 'The SOS expired. Your team was carried home — the collapse penalty applies.',
            confirmLabel: 'OK',
            cancelLabel: 'Close',
        });
        return 'expired';
    }

    /** Resume a parked pit run: the level-5 copies pick up where they rested. */
    private launchFrozenPit(state: PmdRunState): void {
        this.run.startPitRun(state.runSeed);
        this.run.pitAdvanceTo(state.floorNumber);
        this.run.setResume({
            floor: state.floorNumber,
            belly: state.belly,
            inventory: state.inventory,
            party: state.party,
            turnCount: state.turnCount,
            turnsOnFloor: state.turnsOnFloor,
            pitParty: state.pitParty,
            lootedTiles: state.lootedTiles,
        });
        if (this.session.isActive()) {
            this.session.broadcastRunStart(PIT_ID, this.run.runSeed(), {
                floor: state.floorNumber,
            });
        }
        void this.changeScene();
    }

    /**
     * Resume a parked raid run. A raid that was quicksaved in a PREVIOUS week
     * is abandoned rather than resumed: the schedule has rotated, so the boss
     * waiting at floor 20 is no longer the one the save was made against.
     */
    private async launchFrozenRaid(state: PmdRunState): Promise<void> {
        const week = await this.raidSchedule.resolve();
        const outcome = await resumeFrozenRaid(this.run, week, state, id =>
            this.db.clearRunState(id),
        );
        if (outcome === 'stale-week') {
            await this.sayStory([
                this.storyText('story.hub.raid.stale.1'),
                this.storyText('story.hub.raid.stale.2', { boss: week.raid.boss }),
            ]);
            return;
        }
        if (outcome === 'unavailable') {
            await this.sayStory([this.storyText('story.hub.raid.none.1')]);
            return;
        }
        if (this.session.isActive()) {
            this.session.broadcastRunStart(RAID_ID, this.run.runSeed(), {
                floor: state.floorNumber,
                raidWeekKey: week.weekKey,
            });
        }
        void this.changeScene();
    }

    /** Relaunch a frozen run at its quicksaved floor with the same seed. */
    private async launchFrozenRun(def: DungeonDef, state: PmdRunState): Promise<void> {
        this.run.startRun(def, state.runSeed);
        const resumeFloor = Math.min(state.floorNumber, def.floors);
        this.run.setResume({
            floor: resumeFloor,
            belly: state.belly,
            inventory: state.inventory,
            party: state.party,
            turnCount: state.turnCount,
            turnsOnFloor: state.turnsOnFloor,
            lootedTiles: state.lootedTiles,
        });
        if (this.session.isActive()) {
            const missions = await this.acceptedMissionsFor(def.id);
            this.run.setSharedMissions(missions);
            this.session.broadcastRunStart(def.id, this.run.runSeed(), {
                floor: resumeFloor,
                missions,
            });
        }
        void this.changeScene();
    }

    /**
     * Anchor stations to a Tiled object layer named "Stations" (doc 08):
     * point objects named by station key (gate, shop, storage, team, board,
     * quiz, party, spring) override the hardcoded defaults. Maps without
     * the layer keep the defaults, so annotation can land map-side later.
     */
    private applyStationAnchors(map: Phaser.Tilemaps.Tilemap): void {
        const layer = map.getObjectLayer('Stations');
        if (!layer) return;
        for (const obj of layer.objects) {
            if (typeof obj.x !== 'number' || typeof obj.y !== 'number') continue;
            // Story-set anchors ride the same layer ('hill' = A1-6's evening rise)
            if (obj.name === 'hill') {
                this.hillPoint = { x: Math.round(obj.x), y: Math.round(obj.y) };
                continue;
            }
            // Return spawn from the west-road plot (doc 22 §2)
            if (obj.name === 'spawn-west') {
                this.westSpawn = { x: Math.round(obj.x), y: Math.round(obj.y) };
                continue;
            }
            // Remembered by name as well as applied: the day's visitor is
            // added to `stations` AFTER create (its species isn't known until
            // the daily cycle resolves), so by the time it exists the map is
            // long out of scope. Without this its Tiled point would be the
            // one anchor in the square that silently did nothing.
            this.stationAnchors.set(obj.name, { x: Math.round(obj.x), y: Math.round(obj.y) });
            const station = this.stations.find(s => s.key === obj.name);
            if (station) {
                station.x = Math.round(obj.x);
                station.y = Math.round(obj.y);
            }
        }
    }

    /**
     * Exit triggers from a Tiled "Exits" object layer (rects by name, the
     * way applyStationAnchors reads "Stations"). The shipped hub JSON has
     * no such layer yet, so the hardcoded 'plot' fallback rect is live —
     * annotation can land map-side later without a code change.
     */
    private applyExitAnchors(map: Phaser.Tilemaps.Tilemap): void {
        const layer = map.getObjectLayer('Exits');
        if (!layer) return;
        for (const obj of layer.objects) {
            if (obj.name === 'plot' && typeof obj.x === 'number' && typeof obj.y === 'number') {
                this.plotExitRect = {
                    x: obj.x,
                    y: obj.y,
                    w: obj.width ?? 12,
                    h: obj.height ?? 60,
                };
            }
        }
    }

    /**
     * The west road (doc 22 §2): while `square.plot` is unremembered the
     * road mouth is a FORGOTTEN PLACE — a gray sign and a closed line on
     * walk-up (the three-state pattern openGuildStation uses). Once
     * Persian's scene marks the beat, walking left through the trigger
     * fades out and hands off to the PlotScene.
     */
    private async createPlotGate(): Promise<void> {
        // Scene instances are reused across transitions (remove: false) —
        // reset per-visit state or a return trip arrives pre-departed
        this.plotDeparting = false;
        this.plotClosedShown = false;
        this.plotSign = undefined;
        this.plotExitOverlap = undefined;
        this.plotExitZone = undefined;
        try {
            this.plotRemembered = await this.storyState.hasBeat('square.plot');
        } catch {
            this.plotRemembered = false; // unreadable save → keep the road shut
        }
        if (!this.scene.isActive()) return;

        if (!this.plotRemembered) {
            // Gray = the town's memory of the place has faded (doc 22 §2)
            this.plotSign = this.add
                .image(this.plotExitRect.x + 24, this.plotExitRect.y + this.plotExitRect.h / 2, 'sign-none')
                .setDisplaySize(16, 16)
                .setTint(0x8a8a8a)
                .setDepth(8);
        }

        this.attachPlotExitOverlap();

        // Re-arm the closed line once the player walks away from the mouth
        this.events.on('update', () => {
            const sprite = this.player?.sprite;
            if (
                this.plotClosedShown &&
                sprite &&
                sprite.x > this.plotExitRect.x + this.plotExitRect.w + 48 &&
                !this.dialogService.hasOpenDialogs()
            ) {
                this.plotClosedShown = false;
            }
        });
    }

    /** (Re)attach the west-exit overlap — the leader sprite can be rebuilt. */
    private attachPlotExitOverlap(): void {
        this.plotExitOverlap?.destroy();
        this.plotExitOverlap = undefined;
        if (!this.player?.sprite) return;
        if (!this.plotExitZone) {
            const rect = this.plotExitRect;
            this.plotExitZone = this.add.zone(
                rect.x + rect.w / 2,
                rect.y + rect.h / 2,
                rect.w,
                rect.h,
            );
            this.physics.add.existing(this.plotExitZone, true);
        }
        this.plotExitOverlap = this.physics.add.overlap(this.player.sprite, this.plotExitZone, () =>
            this.onPlotExitTouched(),
        );
    }

    private onPlotExitTouched(): void {
        if (this.plotDeparting || this.cutsceneActive || this.dialogBusy) return;
        if (this.dialogService.hasOpenDialogs() || this.hubMenu.open()) return;

        if (!this.plotRemembered) {
            if (this.plotClosedShown) return;
            this.plotClosedShown = true;
            void this.sayStory([this.storyText('story.home.closed.1')]);
            return;
        }
        // Walking INTO the exit (leftward) departs; brushing past doesn't.
        // Input intent, not body velocity: pressed against the world-bounds
        // wall Arcade zeroes velocity.x every step, and the exit hugs x=0.
        if (!this.player?.isMoving || !this.player.direction.includes('left')) return;
        this.plotDeparting = true;
        this.player.inputLocked = true;
        // The west road reads as a portal (doc 30 §3.3, A5) — a white column
        // on the leader, under the fade out.
        emitColumn('hub-plot-portal');
        fadeSpriteForColumn(this, this.player.sprite, 'hub-plot-portal');
        this.cameras.main.fadeOut(300, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            void this.transitionTo(Scenes.Plot, PlotScene, { from: 'hub' });
        });
    }

    /**
     * Take the west road without walking it (`__pmdTestApi.openPlot`, doc 11).
     *
     * The plot is the one scene an e2e cannot otherwise reach: getting there
     * means pressing left against an exit zone for as long as the fade takes,
     * on a canvas, at whatever frame rate the runner manages. This is the
     * same transition the exit fires — `openHubStation`'s sibling.
     */
    openDebugPlot(): void {
        void this.transitionTo(Scenes.Plot, PlotScene, { from: 'hub' });
    }

    /** Persian's grant just played — the road opens without a scene reload. */
    private openPlotRoad(): void {
        this.plotRemembered = true;
        this.plotSign?.destroy();
        this.plotSign = undefined;
    }

    /**
     * Hub canvas text (2026-07-23). Two rules make it look right:
     * 1. Pokemon-MD shapes cleanly ONLY at its native 16px grid — smaller
     *    fontSizes break its advances ("Kec leon"). So every label
     *    rasterises at 16px and SCALES down to the wanted world size.
     * 2. The raster must land on integer device pixels: resolution =
     *    HUB_ZOOM × (size/16) × dpr. (The old 5× default was NEAREST-
     *    minified 4/5 at the zoom-4 camera and chewed the glyphs.)
     * Pick sizes where HUB_ZOOM × size/16 is an integer: 4, 8, 12, 16.
     * The gray pill backgrounds became a PMD-style dark outline.
     */
    private addHubText(
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
    ): Phaser.GameObjects.Text {
        const scale = sizeWorldPx / 16;
        return addCrispText(this, x, y, text, {
            fontSize: '16px',
            resolution: Math.max(
                1,
                Math.round(HubWorldScene.HUB_ZOOM * scale * (window.devicePixelRatio || 1)),
            ),
            stroke: '#1d1f3e',
            strokeThickness: 3,
            ...overrides,
        }).setScale(scale);
    }

    /** Resolved on create: false while the dojo is still a forgotten place. */
    private dojoUnlocked = false;

    /**
     * The dojo Gate (doc 19 §3.1 row 5): Act 1 complete, or Silver rank as
     * the slow path. Both reads are LOCAL — no Gate may touch the network
     * (doc 21 §6 OFF-1), so the doors behave identically offline.
     */
    private async isDojoUnlocked(): Promise<boolean> {
        try {
            const [beatenLugia, profile] = await Promise.all([
                this.storyState.hasBeat('act1.lugia'),
                this.save.getProfile(),
            ]);
            return beatenLugia || rankForRp(profile.rankPoints).tier >= DOJO_RANK_TIER;
        } catch {
            // Fresh install / unreadable profile: closed, never crashed open
            return false;
        }
    }

    /**
     * The words over a station.
     *
     * `labelKey` wins over `label` wherever it is set — the literal is the
     * pre-i18n fallback, not the shipped string. (It was declared and then
     * never read, so the Play Yard's four keyed labels were rendering their
     * English literals in every locale; honouring it here is that fix and
     * the daily stations' only route to a keyed name.)
     *
     * Two stations also state a live condition in words rather than by
     * colour: the dojo while its doors are shut, and Meowth once today's
     * flip is spent.
     */
    private stationLabel(station: HubStation): string {
        if (station.key === 'dojo' && !this.dojoUnlocked) {
            return this.storyText('story.square.dojo.label.closed');
        }
        if (station.key === 'coin' && this.coinFlipSpent) {
            return this.storyText('story.daily.coin.station-spent');
        }
        return station.labelKey ? this.storyText(station.labelKey) : station.label;
    }

    /** Muted label tint for forgotten places (the gray of doc 19's fiction). */
    private static readonly FORGOTTEN_LABEL_COLOR = '#8892a8';

    private async createStations(): Promise<void> {
        // Town-feature states, evaluated once per hub entry (doc 19). A
        // feature remembered mid-visit re-renders on the next entry.
        const remembered = await this.featureGates.refresh();
        // The dojo keeps its own Gate until it becomes a registry feature.
        this.dojoUnlocked = await this.isDojoUnlocked();

        for (const station of this.stations) {
            if (station.table) new TableProp(this, station.x, station.y);
            const forgotten =
                (station.feature !== undefined && !remembered[station.feature]) ||
                (station.key === 'dojo' && !this.dojoUnlocked);
            // Feature stations take their display name from the feature's
            // i18n subtree; the hardcoded label is only the fallback.
            const labelText = station.feature
                ? this.storyText(`${getTownFeature(station.feature).keyBase}.name`)
                : this.stationLabel(station);
            const labelY = station.y - 30 + (station.labelOffsetY ?? 0);
            const label = this.addHubText(station.x, labelY, labelText, 12, {
                color:
                    station.key === 'gate'
                        ? '#ffd54f'
                        : forgotten
                          ? HubWorldScene.FORGOTTEN_LABEL_COLOR
                          : '#ffffff',
            })
                .setOrigin(0.5, 1)
                .setDepth(50);
            this.keepLabelOnMap(label);
            if (station.key === 'pond') this.pondLabel = label;
            if (station.key === 'coin') this.coinLabel = label;

            // Forgotten-place prop (doc 19): a sign, grayed out — the label
            // text plus the prop carry the state, never colour alone (the
            // walk-up line says it in words too).
            if (station.feature) {
                this.add
                    .image(station.x, station.y, 'Sign.None')
                    .setAlpha(forgotten ? 0.55 : 1)
                    .setDepth(30);
            }

            if (station.key === 'gate') {
                // Make the adventure entry point unmissable (doc 08 §1)
                const sub = this.addHubText(station.x, station.y - 16, 'Start your adventure!', 8, {
                    color: '#ffffff',
                })
                    .setOrigin(0.5, 1)
                    .setDepth(50);
                this.keepLabelOnMap(sub);
            }

            if (station.npcId && !forgotten) {
                try {
                    // Counter NPCs only idle — skip the ~30 combat/cutscene
                    // atlases a full variant load would fetch per species.
                    const manager = await this.pokemonLoader.loadPokemon(
                        this,
                        station.npcId,
                        station.npcName ?? labelText,
                        { animations: HUB_NPC_ANIMATIONS },
                    );
                    if (manager) {
                        // The manager is cached per species, so a variant switch is
                        // global — but an already-playing idle loop keeps its own
                        // animation key. Switch, start the purple idle, switch back.
                        if (station.npcVariant) await manager.switchVariant(station.npcVariant);
                        const driver = new PMDAnimationDriver(this, manager);
                        const sprites = driver.initSprites(station.x, station.y);
                        driver.ensureAnimations();
                        driver.setIdle('down');
                        sprites.sprite.setDepth(40);
                        this.stationNpcSprites.set(station.key, sprites);
                        if (station.npcVariant) await manager.switchVariant('0000');
                        if (station.key === 'pond') this.pondSprite = sprites.sprite;
                    }
                } catch {
                    /* NPC sprite is flavor — the station still works */
                }
            }
        }
        this.setPondLocked(!this.pondUnlocked);

        this.interactPrompt = this.addHubText(0, 0, '', 12, { color: '#ffd54f' })
            .setOrigin(0.5, 1)
            .setDepth(60)
            .setVisible(false);
    }

    // ─── the daily cycle (doc 20 §8 / doc 21 §4) ───

    /**
     * The Pokémon visiting the square today.
     *
     * Who it is comes from `DailyCycleService`: api-time's answer when it can
     * be had, the identical pure function on the device clock when it cannot
     * (doc 21 §6 fallback 1). Either way every player on a given UTC day gets
     * the same visitor, which is the whole promise of the feature — and an
     * offline player is never told anything is wrong, because from where they
     * stand nothing is.
     *
     * Failures degrade one step at a time and never reach the player as an
     * error: no persona for the species (a contract ahead of this client) or
     * no sprite on the CDN means the square is simply empty today, which is
     * doc 21 §6's third fallback — content that is genuinely optional does
     * not happen, silently.
     */
    /**
     * The square's animated scenery (doc 30 §3.2, A6): flower beds around the
     * stations, the pond's shimmer, the gate's updraft, the assembly post.
     *
     * Each sheet is one atlas, fetched once per session and mounted wherever
     * the table asks for it. Every failure is silent by design — a prop that
     * does not load is a square with one less flower in it.
     *
     * The phase is the prop's INDEX in the table, so two beds of the same
     * flower are visibly out of step and every player sees the same square.
     * Under the reduced-motion opt-out every one of them holds frame 0.
     */
    private async createAmbientProps(): Promise<void> {
        const visitId = this.hubVisitId;
        const reducedMotion = prefersReducedMotion();

        for (const [index, prop] of HUB_AMBIENT_PROPS.entries()) {
            const ok = await ensureAnimatedProp(this, this.sheetLoader, prop.sheet);
            // The scene instance is reused across transitions: a load that
            // lands after the player has walked into a dungeon must not add
            // a sprite to the square they already left.
            if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
            if (!ok) continue;
            const handle = animatedPropHandle(this, this.sheetLoader, prop.sheet);
            if (!handle) continue;
            const sprite = this.add
                .sprite(prop.x, prop.y, handle.texture, handle.stillFrame)
                .setDepth(prop.depth ?? AMBIENT_DEPTH)
                .setAlpha(prop.alpha ?? 1);
            playAnimatedProp(sprite, handle, { phase: index, reducedMotion });
        }
    }

    private async createDailyVisitor(): Promise<void> {
        const visitId = this.hubVisitId;
        // The scene instance is reused across transitions, so last visit's
        // entry is still in the array — drop it before adding today's, or the
        // square accumulates visitors one dungeon run at a time.
        const stale = this.stations.findIndex(s => s.key === 'visitor');
        if (stale >= 0) this.stations.splice(stale, 1);
        this.stationNpcSprites.delete('visitor');

        const day = await this.dailyCycle.resolve();
        // A previous visit's resolve can still be in flight when the next one
        // starts (a quick dungeon in and out beats the 4s day read), and two
        // tails both pushing would stage two visitors on one square.
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;

        const persona = visitorPersona(day.visitor.species);
        if (!persona) {
            console.warn(
                `[Daily] no persona for ${day.visitor.species} — no visitor in the square today`,
            );
            return;
        }

        const name = this.storyState.speciesName(day.visitor.species);
        const anchor = this.stationAnchors.get('visitor') ?? VISITOR_POINT;
        const station: HubStation = {
            key: 'visitor',
            label: name,
            x: anchor.x,
            y: anchor.y,
            npcId: String(day.visitor.dexNo).padStart(4, '0'),
            npcName: name,
        };
        this.stations.push(station);

        const label = this.addHubText(station.x, station.y - 30, name, 12, { color: '#ffffff' })
            .setOrigin(0.5, 1)
            .setDepth(50);
        this.keepLabelOnMap(label);

        try {
            // A visitor stands and idles like any counter NPC, so it takes the
            // same narrow set — never a FULL load (see sprite-animation-sets).
            const manager = await this.pokemonLoader.loadPokemon(this, station.npcId!, name, {
                shiny: day.visitor.shiny,
                animations: HUB_NPC_ANIMATIONS,
            });
            if (!manager || !this.scene.isActive() || visitId !== this.hubVisitId) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(station.x, station.y);
            driver.ensureAnimations();
            driver.setIdle('down');
            sprites.sprite.setDepth(40);
            this.stationNpcSprites.set('visitor', sprites);
        } catch {
            /* The sprite is flavor — the visitor is still talkable */
        }
    }

    /**
     * Today's visitor, in their own voice: a greeting, one want and one
     * opinion (doc 20 §8 rule 2). Nothing here is a reward and nothing here
     * gates anything, so it is identical offline.
     */
    private async openVisitorStation(): Promise<void> {
        const day = this.dailyCycle.current() ?? this.dailyCycle.localDay();
        const persona = visitorPersona(day.visitor.species);
        if (!persona) return;
        const speaker = {
            dexNo: day.visitor.dexNo,
            name: this.storyState.speciesName(day.visitor.species),
            emotion: 'Normal',
        };
        const lines: StoryLine[] = VISITOR_LINE_SUFFIXES.map(suffix => ({
            text: this.storyText(`${persona.keyBase}.${suffix}`),
            speaker,
        }));
        // The shiny coat is a roughly-once-a-month flourish: SAY it as well
        // as render it, or a player who can't make out the palette never
        // learns that today's visitor was the rare one.
        if (day.visitor.shiny) {
            lines.unshift({ text: this.storyText('story.visitor.shiny') });
        }
        this.dialogBusy = true;
        try {
            await this.sayStory(lines);
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * Re-read whether today's flip is spent and say so over Meowth's head.
     *
     * Local-only and total: the day key comes from the last resolution (or
     * this device's clock) and the record is in the save, so this answers
     * with the server down. A read that throws leaves the label alone rather
     * than inventing an available flip.
     */
    private async refreshCoinStation(): Promise<void> {
        try {
            const day = this.dailyCycle.current() ?? this.dailyCycle.localDay();
            this.coinFlipSpent = await this.townRecords.coinFlipSpentToday(day.dayKey);
        } catch {
            return;
        }
        if (!this.scene.isActive() || !this.coinLabel?.scene) return;
        const station = this.stations.find(s => s.key === 'coin');
        if (!station) return;
        this.coinLabel.setText(this.stationLabel(station));
        this.keepLabelOnMap(this.coinLabel);
    }

    /**
     * Meowth's coin toss (doc 21 §4): one line in his voice, then the panel.
     *
     * The refusal path lives in the panel, not here — the toss is offered the
     * same way whether or not the server can be reached, and the honest "it
     * needs a connection" is said once the player has actually asked for it.
     * Anything else would be a station that greys itself out for a player who
     * is simply offline.
     */
    private async openCoinFlipStation(): Promise<void> {
        const meowth = {
            dexNo: 52,
            name: this.storyState.speciesName('Meowth'),
            emotion: 'Normal',
        };
        await this.refreshCoinStation();
        this.dialogBusy = true;
        try {
            await this.sayStory([
                {
                    text: this.storyText(
                        this.coinFlipSpent
                            ? 'story.daily.coin.greet-spent'
                            : 'story.daily.coin.greet',
                    ),
                    speaker: meowth,
                },
            ]);
        } finally {
            this.dialogBusy = false;
        }
        this.dialogBusy = true;
        const ref = this.dialogService.open(CoinFlipDialogComponent);
        ref.closed.subscribe(() => {
            this.dialogBusy = false;
            void this.refreshCoinStation();
        });
    }

    /**
     * Forgotten-pond stand-in (T0's pattern, T3's flag): while locked the
     * elder and his sign wear the graypatch gray (0x9aa0a8 — the same coat
     * the dungeon graypatch room uses), and wake to full color on unlock.
     */
    private setPondLocked(locked: boolean): void {
        if (locked) {
            this.pondSprite?.setTint(0x9aa0a8).setAlpha(0.85);
            this.pondLabel?.setTint(0x9aa0a8);
        } else {
            this.pondSprite?.clearTint().setAlpha(1);
            this.pondLabel?.clearTint();
        }
    }

    /**
     * Nudge a world-space label fully inside the map so edge stations
     * (the gate sits at x=881 of 944) don't run off the camera bounds.
     */
    private keepLabelOnMap(label: Phaser.GameObjects.Text, margin = 4): void {
        if (!this.mapWidthPx) return;
        const halfW = label.displayWidth / 2;
        label.x = Phaser.Math.Clamp(label.x, halfW + margin, this.mapWidthPx - halfW - margin);
        // Origin (0.5, 1): y is the label's bottom edge
        label.y = Phaser.Math.Clamp(
            label.y,
            label.displayHeight + margin,
            this.mapHeightPx - margin,
        );
    }

    private updateStationPrompt(): void {
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt) return;

        let nearest: HubStation | null = null;
        let nearestDist = STATION_RADIUS;
        for (const station of this.stations) {
            const dist = Phaser.Math.Distance.Between(sprite.x, sprite.y, station.x, station.y);
            if (dist < nearestDist) {
                nearest = station;
                nearestDist = dist;
            }
        }
        this.nearestStation = nearest;

        if (nearest) {
            // Position happens on postupdate (post-physics) — setting it
            // here lagged the sprite by a step and shook while walking
            this.interactPrompt.setText(`[E] ${this.stationLabel(nearest)}`).setVisible(true);
        } else {
            this.interactPrompt.setVisible(false);
        }
    }

    // ─── Ambient chatter (doc 20 §5) ───

    /** Every cast id the hub knows how to stage a line for. */
    private static readonly CHATTER_CAST_IDS: ReadonlySet<string> = new Set(
        HUB_CAST.map(member => member.id),
    );

    /**
     * Where an ambient bubble hangs: above the NPC AND above its station
     * sign (labels sit at y-30 with a 12px box), so a line never covers the
     * name of the shop it is about.
     */
    private chatterAnchor(castId: string): { x: number; y: number } | null {
        const npc = this.stationNpcSprites.get(castId);
        if (!npc || !npc.sprite.visible) return null;
        return { x: npc.sprite.x, y: npc.sprite.y - 46 };
    }

    /** Cast members whose sprite is standing within earshot of the player. */
    private castInEarshot(): Set<HubCastId> {
        const sprite = this.player?.sprite;
        const present = new Set<HubCastId>();
        if (!sprite) return present;
        for (const [key, npc] of this.stationNpcSprites) {
            if (!HubWorldScene.CHATTER_CAST_IDS.has(key) || !npc.sprite.visible) continue;
            const distance = Phaser.Math.Distance.Between(
                sprite.x,
                sprite.y,
                npc.sprite.x,
                npc.sprite.y,
            );
            if (distance <= BALANCE.hubChatterRadiusPx) present.add(key as HubCastId);
        }
        return present;
    }

    /**
     * The ambient poll. Chatter is SCENERY: it yields to every other surface,
     * never opens a dialog, never touches input, and stays quiet rather than
     * repeating itself (the service returns null when everything eligible was
     * said too recently).
     */
    private updateAmbientChatter(): void {
        if (!this.chatterBubbles || this.chatterSpeaking) return;
        const now = Date.now();
        if (now < this.chatterQuietUntil) return;

        // Somebody else owns the square — reset the clock and try later.
        if (
            this.cutsceneActive ||
            this.dialogBusy ||
            this.dialogService.hasOpenDialogs() ||
            this.hubMenu.open() ||
            this.chat.panelOpen() ||
            this.fishing.active()
        ) {
            this.chatterQuietUntil = now + BALANCE.hubChatterCooldownMs;
            return;
        }
        if (!this.chatter.ready()) return;

        const present = this.castInEarshot();
        // Nothing in earshot is not a cooldown — walk up to a counter and the
        // shopkeeper should have something to say without a 14s penalty.
        if (present.size === 0) return;

        this.chatterQuietUntil = now + BALANCE.hubChatterCooldownMs;
        const play = this.chatter.pick(present, now);
        if (play) this.playChatter(play);
    }

    /**
     * Stage one entry: bubbles in turn over their speakers, each replacing
     * the last so only one ambient line is ever on screen. Input is never
     * captured and nothing is awaited — the player can walk off mid-argument
     * and the argument finishes behind them, which is what a town does.
     */
    private playChatter(play: ChatterPlay): void {
        this.chatterSpeaking = true;
        const showLine = (index: number): void => {
            const line = play.lines[index];
            // A cutscene or a dialog opening mid-exchange takes the square:
            // drop the rest, and the log keeps only what was actually shown.
            if (
                !line ||
                !this.chatterBubbles ||
                !this.scene.isActive() ||
                this.cutsceneActive ||
                this.dialogBusy
            ) {
                this.chatterSpeaking = false;
                return;
            }
            if (!this.chatterAnchor(line.speaker)) {
                this.chatterSpeaking = false;
                return;
            }
            this.chatterBubbles.destroyAll();
            this.chatterBubbles.show(line.speaker, line.text);
            this.chatterBubbles.updatePositions(key => this.chatterAnchor(key));
            this.chatter.noteHeard(line);

            if (index + 1 >= play.lines.length) {
                this.chatterSpeaking = false;
                this.chatterQuietUntil = Date.now() + BALANCE.hubChatterCooldownMs;
                return;
            }
            this.chatterTimer = this.time.delayedCall(chatterLineDelay(line.text), () =>
                showLine(index + 1),
            );
        };
        showLine(0);
    }

    private interactWithNearestStation(): void {
        // cutsceneActive: Space/Enter advance dialogue, not stations
        if (!this.nearestStation || this.dialogBusy || this.cutsceneActive) return;
        if (this.dialogService.hasOpenDialogs() || this.hubMenu.open()) return;
        // Typing 'e'/space into the gallery's filter box, same as the chat field
        if (this.gallery.open()) return;
        // Space/E belong to the minigame while a line is in the water
        if (this.fishing.active()) return;
        // Typing 'e'/space into the chat field must not open a station
        if (this.chat.inputCaptured()) return;
        void this.openStation(this.nearestStation.key);
    }

    private async openStation(key: StationKey): Promise<void> {
        switch (key) {
            case 'gate':
                await this.openDungeonSelect();
                return;
            case 'shop':
                this.openSimpleDialog(KecleonShopDialogComponent);
                return;
            case 'tmshop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'tms' });
                return;
            case 'megashop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'megas' });
                return;
            case 'wareshop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'wares' });
                return;
            case 'bank':
                this.openSimpleDialog(PersianBankDialogComponent);
                return;
            case 'storage':
                this.openSimpleDialog(StorageDialogComponent);
                return;
            case 'team':
                this.openSimpleDialog(TeamManagementDialogComponent);
                return;
            case 'board':
                this.openSimpleDialog(BulletinBoardDialogComponent);
                return;
            case 'quiz':
                this.openQuizTent();
                return;
            case 'party':
                this.openSimpleDialog(PartyDialogComponent);
                return;
            case 'spring':
                this.openSimpleDialog(LuminousSpringDialogComponent);
                return;
            case 'guild':
                await this.openGuildStation();
                return;
            case 'post':
                await this.openTradePost();

                return;
            case 'dojo':
                await this.openDojoStation();

                return;
            case 'yard':
                await this.openPlayYard();
                return;
            case 'rps':
                await this.openHandGame();
                return;
            case 'yard-chess':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'chess' });
                return;
            case 'yard-gummi':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'gummi-drop' });
                return;
            case 'yard-memory':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'concentration' });

                return;
            case 'pond':
                await this.openPondStation();
                return;
            case 'coin':
                await this.openCoinFlipStation();
                return;
            case 'visitor':
                await this.openVisitorStation();
                return;
            case 'plot':
                await this.openTownStation(key);
                return;
        }
    }

    /**
     * The Marowak Dojo (doc 19 §1, dojo-config).
     *
     * Gated per doc 19 §3.1 row 5: the doors open once Act 1 is finished
     * (`act1.lugia`), with a slow path at rank Silver for a player who took
     * the town at their own pace. Both are LOCAL reads — no Gate may touch
     * the network (doc 21 §6 OFF-1), so the dojo is exactly as open with
     * the server down as with it up.
     *
     * Before then the building is a forgotten place with a closed line, not
     * an error and not an invisible door: the player is told there is
     * something here and told what it is waiting for.
     */
    private async openDojoStation(): Promise<void> {
        if (this.selectOpen || this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        // Re-read rather than trusting the create-time flag: a player can
        // finish Act 1 and walk straight back into the square this visit.
        this.dojoUnlocked = await this.isDojoUnlocked();
        if (!this.dojoUnlocked) {
            await this.sayStory([this.storyText('story.square.dojo.closed')]);
            return;
        }

        // Marowak has to be beaten once before he stays (doc 20 §8): until
        // then he is a visitor sweeping a wall of names that aren't there.
        const record = await this.townRecords.dojo();
        await this.sayStory([
            this.storyText(
                record.marowakResident ? 'story.square.dojo.open' : 'story.square.dojo.first.1',
            ),
        ]);

        // Loop, because backing out of the level-sync brief means "not this
        // bout", not "not the dojo": a player who reads what the cap will do
        // to their team and changes their mind lands back on the mat list
        // rather than out in the square.
        for (;;) {
            this.selectOpen = true;
            const ref = this.dialogService.open<DojoDialogComponent, undefined>(
                DojoDialogComponent,
            );
            const choice = (await firstValueFrom(ref.closed)) as unknown as
                | DojoBoutChoice
                | undefined;
            this.selectOpen = false;
            if (!choice) return;
            if ((await this.launchDojoBout(choice)) !== 'declined') return;
        }
    }

    /**
     * Enter a bout. A team still awaiting rescue stays home — sparring
     * while your own team is down is the one thing Marowak would refuse to
     * officiate. No parked-run check: a bout writes no run state, so there
     * is never one of its own to clobber.
     *
     * The level-sync brief runs LAST, immediately before the run starts:
     * it is the last thing the player reads, and it is the only place the
     * game says out loud that a capped copy fights with a derived moveset
     * (doc 25 §5.1). Declining it starts nothing and says so — 'declined'
     * sends the caller back to the mat list, where the other two outcomes
     * are finished with the dojo either way.
     */
    private async launchDojoBout(
        choice: DojoBoutChoice,
    ): Promise<'started' | 'declined' | 'blocked'> {
        const bout = getDojoBout(choice.boutId);
        if (!bout) return 'blocked';
        const sos = await this.pendingSosState();
        if (sos) {
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: this.runDisplayName(sos.dungeonId),
                }),
                this.storyText('story.square.dojo.sos.2'),
            ]);
            return 'blocked';
        }
        if (!(await this.confirmLevelSync(bout, choice.unrestricted))) return 'declined';
        if (!this.run.startDojoBout(choice.boutId, undefined, choice.unrestricted)) {
            return 'blocked';
        }
        this.dialogService.closeAll();
        void this.changeScene();
        return 'started';
    }

    /**
     * The level-sync brief (doc 25 §5.1): what the cap does to THIS party,
     * member by member, before a single turn is taken. The rows come from
     * the same `previewLevelSync` the scene's entrant copies are built
     * from, so what the player agreed to is what walks onto the mat.
     *
     * On the open mat the cap is null: the brief then says there is no sync,
     * that the bag comes along, and that the win pays nothing.
     *
     * Returns false when the player backs out.
     */
    private async confirmLevelSync(bout: DojoBout, unrestricted: boolean): Promise<boolean> {
        const levelCap = unrestricted ? null : getDojoRuleset(bout.ruleset).levelCap;
        const party = await this.save.getParty();
        const rows: LevelSyncBriefRow[] = previewLevelSync(party, levelCap).map(row => ({
            ...row,
            name: this.storyState.speciesName(row.species),
        }));
        const ref = this.dialogService.open<LevelSyncDialogComponent, LevelSyncData>(
            LevelSyncDialogComponent,
            {
                // A question the player must answer, like every other
                // confirm: the role belongs to the CDK container.
                role: 'alertdialog',
                disableClose: true,
                data: {
                    levelCap,
                    boutName: this.storyText(`story.dojo.bout.${bout.id}.name`),
                    rows,
                },
            },
        );
        return ((await firstValueFrom(ref.closed)) as unknown as boolean) === true;
    }

    /**
     * The Play Yard notice (doc 26 §6). Munchlax's opening plays once, then
     * the notice board opens the table picker. Everything here works with
     * the server down and with nobody else online — the personas are the
     * authored offline face of the yard, not a consolation prize.
     */
    private async openPlayYard(): Promise<void> {
        try {
            if (!(await this.storyState.hasBeat(YARD_OPENING_BEAT))) {
                const script =
                    (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
                if (script) {
                    await this.runStoryScene(script, YARD_OPENING_DEX_NOS, () =>
                        playYardOpening({
                            stage: this.sceneStage!,
                            director: this.sceneDirector!,
                            script,
                            speciesName: s => this.storyState.speciesName(s),
                            say: lines => this.sayStory(lines),
                            tableAt: key => this.stationAt(key),
                            playerSprite: this.player.sprite,
                            playSfx: key => void this.battleSfx.play(key),
                            restoreCamera: () => this.restoreCameraFollow(),
                        }),
                        yardOpeningAnimations(),
                    );
                    await this.storyState.markBeat(YARD_OPENING_BEAT);
                }
            }
        } catch (error) {
            // A cutscene failure must never gate the feature behind it.
            console.error('[Story] play yard opening failed', error);
        }
        this.openSimpleDialog(TableDialogComponent);
    }

    /**
     * Munchlax's hand game (doc 21 §4) — the rock-paper-scissors minigame's
     * demonstration caller.
     *
     * This is deliberately the WHOLE integration: walk up, play a set, take
     * the result back as a value, and say something about it. The minigame
     * writes nothing and unlocks nothing; a future caller that wants a
     * streak ledger or a key reads the same `RpsMatchResult` and does its
     * own persisting.
     *
     * No network on any branch. The set is local (the tell is computed from
     * the UTC day key, the hands from a locally minted seed), so this
     * station behaves identically with the server down — and because
     * nothing is claimed, there is no one-shot reward to protect.
     */
    private async openHandGame(): Promise<void> {
        if (this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dialogBusy = true;
        try {
            await this.sayStory([this.storyText('story.rps.hub.walk-up')]);
            // `onResult` rather than the close value alone: Escape, the pad's
            // B button and a scene handoff all close with `undefined`, and a
            // set the player finished must not evaporate because of how they
            // shut the panel.
            let settled: RpsMatchResult | undefined;
            const ref = this.dialogService.open<RpsDialogComponent, RpsDialogData>(
                RpsDialogComponent,
                { data: { onResult: match => (settled = match) } },
            );
            const closedWith = (await firstValueFrom(ref.closed)) as unknown as
                | RpsMatchResult
                | undefined;
            const result = closedWith ?? settled;
            // Walking out mid-set is not a loss — an undecided set has no
            // result, and he says so rather than claiming one.
            await this.sayStory([
                this.storyText(
                    result === undefined
                        ? 'story.rps.hub.after-away'
                        : result.won
                          ? 'story.rps.hub.after-win'
                          : 'story.rps.hub.after-loss',
                ),
            ]);
        } finally {
            this.dialogBusy = false;
        }
    }

    /** Live position of any station (Play Yard tables included). */
    private stationAt(key: string): StagePoint | null {
        const station = this.stations.find(s => s.key === key);
        return station ? { x: station.x, y: station.y } : null;

    }

    /**
     * Whiscash Pond (doc 27): a closed line while forgotten (`square.pond`
     * unset), the Fish/Log/Rods dialog once the unlock scene has played.
     */
    private async openPondStation(): Promise<void> {
        if (!this.pondUnlocked) {
            try {
                const script =
                    (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
                if (!script) return;
                const whiscash = script.as({
                    species: 'Whiscash',
                    dexNo: 340,
                    name: this.storyState.speciesName('Whiscash'),
                });
                await this.sayStory([whiscash('story.square.pond.closed')]);
            } catch (error) {
                console.error('[Story] pond closed line failed', error);
            }
            return;
        }
        this.openSimpleDialog(PondDialogComponent);
    }

    /**
     * A town-feature station (doc 19): forgotten places answer in the
     * keeper's voice and stay shut; remembered ones open a keyed
     * "coming soon" placeholder — the sibling feature tickets swap in the
     * real dialog here and change nothing else.
     */
    private async openTownStation(id: TownFeatureId): Promise<void> {
        const def = getTownFeature(id);
        if (!(await this.featureGates.isRemembered(id))) {
            await this.sayStory([this.storyText(`${def.keyBase}.closed`)]);
            return;
        }
        const data: ConfirmData = {
            title: this.storyText(`${def.keyBase}.name`),
            body: this.storyText(`${def.keyBase}.soon`),
            confirmLabel: this.storyText('story.square.soon.ok'),
            cancelLabel: this.storyText('story.square.soon.close'),
        };
        this.openSimpleDialog(ConfirmDialogComponent, data);
    }

    /**
     * Lampkeepers' Guild (doc 15 A1-4): the induction plays once the town
     * has seen a real team walk through (A1-3); before that the desk is
     * closed, after it the Guildmaster has a standing line.
     */
    private async openGuildStation(): Promise<void> {
        try {
            const script = await this.buildStoryScript();
            if (!script) return;
            const master = script.as({
                species: 'Ampharos',
                dexNo: 181,
                name: this.storyState.speciesName('Ampharos'),
            });
            if (!(await this.storyState.hasBeat('act1.alakazam-sighting'))) {
                await this.sayStory([master('story.act1.guild.closed.1')]);
                return;
            }
            if (await this.storyState.hasBeat('act1.guild-induction')) {
                // Chat badge beat (doc 23 §7): once, the Guildmaster hands
                // the team its Quick Chat words; afterwards the standing
                // line rotates with two chat-flavored ambient lines.
                if (!(await this.storyState.hasBeat('square.chat-intro'))) {
                    await this.sayStory([master('story.square.chat.badge')]);
                    await this.storyState.markBeat('square.chat-intro');
                    return;
                }
                const standingLines = [
                    'story.act1.guild.done.1',
                    'story.square.chat.ambient.1',
                    'story.square.chat.ambient.2',
                ] as const;
                await this.sayStory([
                    master(standingLines[this.guildLineCursor++ % standingLines.length]),
                ]);
                return;
            }
            await this.runStoryScene(script, [...GUILD_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo], () =>
                playGuildInduction({
                    scene: this,
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    setPlayerVisible: v => this.setPlayerVisible(v),
                    playerSprite: this.player.sprite,
                    playSfx: key => void this.battleSfx.play(key),
                    playGuildTheme: () =>
                        this.musicService.play(STORY_BGM.guild, { fadeInMs: 800, crossfadeMs: 500 }),
                    crossfadeToHubTheme: () => this.musicService.crossfadeTo(HUB_BGM, 1000),
                    restoreCamera: () => this.restoreCameraFollow(),
                }),
                guildInductionAnimations(script),
            );
            await this.storyState.markBeat('act1.guild-induction');
        } catch (error) {
            console.error('[Story] guild induction failed', error);
        }
    }

    /**
     * Pelipper's Trade Post (doc 24 §5). The first visit reads postal
     * regulation 7-C — the in-world statement of the whole design: the Post
     * only ever handles goods it registered itself, so nothing can be
     * conjured out of a player's pack. After that the counter opens straight
     * away with a standing line.
     */
    private async openTradePost(): Promise<void> {
        const pelipper = {
            species: 'Pelipper',
            dexNo: 279,
            name: this.storyState.speciesName('Pelipper'),
        };
        const say = (key: string) => ({
            text: this.storyText(key),
            speaker: { dexNo: pelipper.dexNo, name: pelipper.name, emotion: 'Normal' },
        });
        this.dialogBusy = true;
        try {
            if (await this.storyState.hasBeat('square.post-intro')) {
                await this.sayStory([say('story.square.post.return.1')]);
            } else {
                await this.sayStory([
                    this.storyText('story.square.post.intro.1'),
                    say('story.square.post.intro.2'),
                    say('story.square.post.intro.3'),
                    say('story.square.post.intro.4'),
                    say('story.square.post.intro.5'),
                ]);
                await this.storyState.markBeat('square.post-intro');
            }
        } finally {
            this.dialogBusy = false;
        }
        this.openSimpleDialog(TradePostDialogComponent);
    }

    private openSimpleDialog(
        component: Parameters<DialogService['open']>[0],
        data?: unknown,
    ): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
        ref.closed.subscribe(() => (this.dialogBusy = false));
    }

    /** Quiz tent (doc 08 §6): retakes add starters, never wipe progress. */
    private openQuizTent(): void {
        this.dialogBusy = true;
        // disableClose off: backing out of the tent must stay possible
        void this.dialogService.confirm(
            {
                title: 'Quiz Tent',
                body: 'Retake the personality quiz? The result joins your roster as a new starter — your progress is never reset.',
                confirmLabel: 'Take the quiz',
                cancelLabel: 'Not now',
            },
            { disableClose: false },
        ).then(async confirmed => {
            this.dialogBusy = false;
            if (!confirmed) return;
            await this.transitionTo(Scenes.PersonalityQuiz, PersonalityQuizScene);
        });
    }

    private async waitForPlayerInitialization(): Promise<void> {
        // Poll until sprite is ready (max 5 seconds)
        const maxWait = 5000;
        const pollInterval = 50;
        let waited = 0;

        while (!this.player?.sprite && waited < maxWait) {
            // Leaving the hub (fast dungeon entry) cancels the wait — the
            // sprite is being torn down, not failing
            if (!this.scene.isActive()) return;
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            waited += pollInterval;
        }

        if (!this.player?.sprite) {
            if (!this.scene.isActive()) return;
            throw new Error('Player sprite failed to initialize');
        }
    }

    private createColliders(map: Phaser.Tilemaps.Tilemap) {
        const obstaclesLayer = map.getObjectLayer('obstacles');

        if (obstaclesLayer && obstaclesLayer.objects) {
            this.obstacles = this.physics.add.staticGroup();

            const debugGraphics = isDevMode() ? this.add.graphics().setAlpha(0.75) : null;

            obstaclesLayer.objects.forEach((object: Phaser.Types.Tilemaps.TiledObject) => {
                let collider: Phaser.GameObjects.Arc | Phaser.GameObjects.Rectangle;

                if (object.ellipse) {
                    const radius = object.width ? object.width / 2 : 32;

                    collider = this.add.circle(
                        object.x! + radius,
                        object.y! + radius,
                        radius,
                        0xff0000,
                        isDevMode() ? 0 : 0,
                    );

                    this.physics.add.existing(collider, true);

                    const body = collider.body as Phaser.Physics.Arcade.StaticBody;
                    body.setCircle(radius);
                } else {
                    collider = this.add.rectangle(
                        object.x! + (object.width ?? 0) / 2,
                        object.y! + (object.height ?? 0) / 2,
                        object.width!,
                        object.height!,
                        0xff0000,
                        isDevMode() ? 0 : 0,
                    );

                    this.physics.add.existing(collider, true);
                }

                this.obstacles.add(collider);

                if (debugGraphics) {
                    debugGraphics.lineStyle(2, 0x00ff00, 1); // Green outline
                    if (collider instanceof Phaser.GameObjects.Arc) {
                        const ellipse = new Phaser.Geom.Ellipse(
                            collider.x,
                            collider.y,
                            collider.radius * 2,
                            collider.radius * 2,
                        );
                        debugGraphics.strokeEllipseShape(ellipse);
                    } else if (collider instanceof Phaser.GameObjects.Rectangle) {
                        const geomRect = new Phaser.Geom.Rectangle(
                            collider.x - collider.width / 2,
                            collider.y - collider.height / 2,
                            collider.width,
                            collider.height,
                        );
                        debugGraphics.strokeRectShape(geomRect);
                    }
                }
            });

            // Add collision between player and obstacles
            if (this.player?.sprite) {
                this.playerCollider = this.physics.add.collider(
                    this.player.sprite,
                    this.obstacles,
                );
            }
        } else {
            console.warn('No obstacles layer found or it contains no objects.');
        }
    }

    /**
     * Re-check the leader after any UI closes and swap the walking sprite
     * in place when the species changed (leader swap in team management,
     * Luminous Spring evolution). The collider and camera follow reference
     * the OLD sprite object, so both re-attach to the rebuilt one.
     */
    private async refreshLeaderSprite(): Promise<void> {
        if (this.leaderRefreshInFlight || !this.player) return;
        this.leaderRefreshInFlight = true;
        try {
            const leader = await this.save.getLeader();
            if (!leader || !this.scene.isActive()) return;
            const dexId = String(leader.dexNo).padStart(4, '0');
            if (dexId === this.player.currentPokemonId) return;
            await this.player.switchPokemon(
                dexId,
                animationsForMoves(leader.moves, HUB_PLAYER_ANIMATIONS),
            );
            if (!this.scene.isActive() || !this.player?.sprite) return;
            this.playerCollider?.destroy();
            this.playerCollider = this.physics.add.collider(this.player.sprite, this.obstacles);
            // The west-exit overlap references the old sprite too
            this.attachPlotExitOverlap();
            this.camera?.startFollow(this.player.sprite, true, 0.1, 0.1);
        } catch (error) {
            console.error('[Hub] leader sprite refresh failed', error);
        } finally {
            this.leaderRefreshInFlight = false;
        }
    }

    private setupCamera() {
        this.camera = this.cameras.main;
        this.camera.setBounds(0, 0, this.background.width, this.background.height);

        // The lerp follow needs the sprite to move smoothly PER RENDER FRAME:
        // with the default fixed 60Hz physics step, any refresh rate ≠ 60fps
        // packs 0/1/2 steps into a rendered frame (uneven walk deltas) while
        // the lerped camera glides through the average — the followed sprite
        // visibly oscillates a few px back/forth whenever the camera moves.
        // Variable step makes walk deltas uniform at any refresh rate; hub
        // physics is just walking + static colliders, nothing needs the
        // determinism of a fixed step.
        this.physics.world.fixedStep = false;

        if (this.player?.sprite) {
            this.camera.startFollow(this.player.sprite, true, 0.1, 0.1);
            // Tight PMD-style framing on the leader. Integer zoom: every
            // texel maps to exactly 4 screen px, so sprites stay uniform
            // and roundPixels never steps unevenly (fractional zooms did).
            this.camera.setZoom(HubWorldScene.HUB_ZOOM);
            this.camera.roundPixels = true;
        }
    }

    private setupDevControls() {
        // Coordinate picker for placing cutscene actors/waypoints: click
        // anywhere to log that spot's world coords (StagePoint units) plus
        // the player's exact position — copy the numbers straight into
        // storyWaypoint offsets or StagePoints.
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            const p = this.player?.sprite;
            console.info(
                `[Hub dev] click { x: ${Math.round(pointer.worldX)}, y: ${Math.round(pointer.worldY)} }` +
                    (p ? ` | player { x: ${Math.round(p.x)}, y: ${Math.round(p.y)} }` : ''),
            );
        });

        // Zoom tuning only — brackets, NOT Q/E (E interacts) and no arrow-key
        // camera scroll (arrows move the player; scrolling fought the follow)
        const zoomInKey = this.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.CLOSED_BRACKET,
        );
        const zoomOutKey = this.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.OPEN_BRACKET,
        );

        this.events.on('update', () => {
            if (zoomInKey && Phaser.Input.Keyboard.JustDown(zoomInKey)) {
                this.camera.zoom = Phaser.Math.Clamp(this.camera.zoom + 0.1, 0.5, 5);
            }
            if (zoomOutKey && Phaser.Input.Keyboard.JustDown(zoomOutKey)) {
                this.camera.zoom = Phaser.Math.Clamp(this.camera.zoom - 0.1, 0.5, 5);
            }
        });
    }

    protected override onShutdown(): void {
        // Bubbles must never leak across scene visits (doc 23 §2)
        this.chatBubbles?.destroyAll();
        this.chatBubbles = undefined;
        // …and neither may a half-finished argument: the pending line timer
        // holds a closure over sprites this teardown is about to destroy.
        this.chatterTimer?.remove(false);
        this.chatterTimer = undefined;
        this.chatterSpeaking = false;
        this.chatterBubbles?.destroyAll();
        this.chatterBubbles = undefined;
        this.session.onRunStart = undefined;
        this.session.onEmote = undefined;
        this.hubMenu.canOpen = undefined;
        this.hubMenu.onUseMove = undefined;
        if (this.galleryStage) {
            this.galleryStage.clear();
            this.gallery.unregisterStage(this.galleryStage);
            this.galleryStage = null;
        }
        this.stationNpcSprites.clear();
        this.destroyHubGhosts();
        this.player?.destroy();
        this.obstacles?.destroy(true, true);
    }

    private selectOpen = false;

    private async openDungeonSelect(): Promise<void> {
        if (
            this.selectOpen ||
            this.cutsceneActive ||
            this.dialogService.hasOpenDialogs() ||
            this.hubMenu.open() ||
            // Enter in the chat input SENDS — it must never open the gate
            this.chat.inputCaptured() ||
            this.gallery.open()
        ) {
            return;
        }
        this.selectOpen = true;
        await this.progress.whenLoaded();
        const ref = this.dialogService.open<DungeonSelectDialogComponent>(
            DungeonSelectDialogComponent,
        );
        ref.closed.subscribe(result => {
            this.selectOpen = false;
            const def = result as DungeonDef | undefined;
            if (def?.id === PIT_ID) {
                void this.launchPit();
            } else if (def?.id === RAID_ID) {
                void this.launchRaid();
            } else if (def) {
                void this.launchRun(def);
            }
        });
    }

    /**
     * Follow a teammate's shared-seed run — same launch rules as solo, but
     * every sit-out is VISIBLE (a silently stranded teammate reads as a
     * broken party) and any open dialog is closed before the handoff (a
     * stray dialog would gate input over the dungeon).
     */
    private async followPartyRun(payload: {
        dungeonId: string;
        runSeed: number;
        floor?: number;
        missions?: Mission[];
        raidWeekKey?: string;
    }): Promise<void> {
        const dungeonName = this.runDisplayName(payload.dungeonId);

        // Our team is down awaiting rescue: story follows are blocked, and
        // the pit follow is fine (copies never touch the collapsed team).
        if (payload.dungeonId !== PIT_ID && (await this.pendingSosState())) {
            this.dialogService.closeAll();
            await this.sayStory([
                `Your teammate set out for ${dungeonName} — but your team is still awaiting rescue.`,
                'You stay behind until they are safe (the pit is always open).',
            ]);
            return;
        }

        // A parked run in the teammate's dungeon (pit included) would be
        // clobbered by the shared-seed run's first quicksave. Let the
        // player choose: send its loot home and follow, or stay behind.
        const parked = (await this.db.listRunStates()).find(
            s => s.dungeonId === payload.dungeonId,
        );
        if (parked) {
            this.dialogService.closeAll();
            const follow = await this.dialogService.confirm({
                title: `Follow into ${dungeonName}?`,
                body:
                    `You have a parked expedition there (B${parked.floorNumber}F). ` +
                    'Following banks its carried items to storage first.',
                confirmLabel: 'Send items to storage & follow',
                cancelLabel: 'Stay behind',
            });
            if (!follow) return;
            await this.bankLootToStorage(parked.inventory);
            await this.db.clearRunState(parked.dungeonId);
        }

        const isSpecialRun = payload.dungeonId === PIT_ID || payload.dungeonId === RAID_ID;
        const def = isSpecialRun ? null : getDungeonById(payload.dungeonId);
        if (!isSpecialRun && !def) {
            console.warn('[Party] unknown dungeon in runStart payload', payload.dungeonId);
            return;
        }
        this.dialogService.closeAll();
        if (payload.dungeonId === PIT_ID) {
            this.run.startPitRun(payload.runSeed);
            // A resumed pit re-anchors depth scaling to the parked floor
            if (payload.floor && payload.floor > 1) this.run.pitAdvanceTo(payload.floor);
        } else if (payload.dungeonId === RAID_ID) {
            // Every client resolves the week from its OWN clock, so a
            // teammate who crossed the week boundary mid-session would build
            // a different boss on the same seed. Refusing to follow is the
            // safe half of that race — better to sit out than to desync.
            const week = await this.raidSchedule.resolve();
            // The starter announced a week; if ours disagrees, the two clients
            // would build different bosses on the same seed. Sitting out is
            // the safe half of that race.
            if (payload.raidWeekKey && payload.raidWeekKey !== week.weekKey) {
                await this.sayStory([
                    'Your teammate is raiding a different week than your game shows.',
                    'Sitting this one out rather than splitting the party.',
                ]);
                return;
            }
            if (!this.run.startRaidRun(week, payload.runSeed)) {
                await this.sayStory(['You could not reach this week’s raid.']);
                return;
            }
        } else {
            this.run.startRun(def!, payload.runSeed);
        }
        // Resumed expedition: land on the resumer's floor (same seed +
        // different floor was the "we see different dungeons" split-brain)
        if (payload.floor && payload.floor > 1) {
            this.run.setJoinFloor(payload.floor);
        }
        // The starter's missions are the run's missions for everyone
        this.run.setSharedMissions(payload.missions ?? null);
        void this.changeScene();
    }

    /**
     * The SOS run keeping new story expeditions blocked (doc 05 §4): the
     * team is down in that dungeon until rescued or the job expires. The
     * pit is exempt — level-5 copies never touch the collapsed team.
     */
    private async pendingSosState(): Promise<PmdRunState | null> {
        const states = await this.db.listRunStates();
        return states.find(s => s.status === 'awaiting-rescue') ?? null;
    }

    /** Endless mode (pit-config): everyone descends as a level-5 copy. */
    private async launchPit(): Promise<void> {
        // A parked pit run would be clobbered by a fresh run's first
        // quicksave (same doc id) — resume it instead of losing its loot.
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === PIT_ID);
        if (parked) {
            this.launchFrozenPit(parked);
            return;
        }
        this.run.startPitRun();
        if (this.session.isActive()) {
            this.session.broadcastRunStart(PIT_ID, this.run.runSeed());
        }
        void this.changeScene();
    }

    /**
     * This week's raid (raid-config). Unlike a story expedition it is always
     * repeatable — a player who already claimed the legendary can re-enter
     * purely to carry teammates to theirs — so there is no clear-gate here,
     * only the same parked-run and SOS rules every other run obeys.
     */
    private async launchRaid(): Promise<void> {
        const sos = await this.pendingSosState();
        if (sos) {
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: this.runDisplayName(sos.dungeonId),
                }),
                this.storyText('story.hub.sos.raid.2'),
            ]);
            return;
        }
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === RAID_ID);
        if (parked) {
            await this.launchFrozenRaid(parked);
            return;
        }
        // api-time decides which week is live; the local clock is only the
        // offline fallback (RaidScheduleService).
        const week = await this.raidSchedule.resolve();
        if (!this.run.startRaidRun(week)) {
            await this.sayStory([this.storyText('story.hub.raid.none.1')]);
            return;
        }
        if (this.session.isActive()) {
            this.session.broadcastRunStart(RAID_ID, this.run.runSeed(), {
                raidWeekKey: week.weekKey,
            });
        }
        void this.changeScene();
    }

    private async launchRun(def: DungeonDef): Promise<void> {
        const sos = await this.pendingSosState();
        if (sos) {
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: this.runDisplayName(sos.dungeonId),
                }),
                this.storyText('story.hub.sos.run.2', { pit: PIT_NAME }),
            ]);
            return;
        }
        // A parked expedition here would be clobbered by a fresh run's
        // first quicksave (same doc id) — resume it instead.
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === def.id);
        if (parked) {
            await this.sayStory([
                `You already have an expedition waiting in ${def.displayName} — returning to it.`,
            ]);
            void this.launchFrozenRun(def, parked);
            return;
        }
        // A claimed player-rescue replays the fallen team's exact seed
        // (doc 05 §4) so the rescuer walks the identical floors
        const rescueSeed = await this.claimedRescueSeed(def.id);
        this.run.startRun(def, rescueSeed ?? undefined);
        // Party sessions share the seed so everyone generates the
        // exact same floors (doc 10 §2) — and the starter's missions, so
        // every client stages identical objectives in identical order
        if (this.session.isActive()) {
            const missions = await this.acceptedMissionsFor(def.id);
            this.run.setSharedMissions(missions);
            this.session.broadcastRunStart(def.id, this.run.runSeed(), { missions });
        }
        void this.changeScene();
    }

    /** My accepted missions targeting this dungeon (the shared run list). */
    private async acceptedMissionsFor(dungeonId: string): Promise<Mission[]> {
        const docs = await this.save.getMissions();
        return docs
            .filter(d => d.status === 'accepted')
            .map(d => d.missionJson as unknown as Mission)
            .filter(m => m.dungeonId === dungeonId);
    }

    /** Seed of my claimed rescue job in this dungeon, if I carry its mission. */
    private async claimedRescueSeed(dungeonId: string): Promise<number | null> {
        const missions = await this.save.getMissions();
        const carriesRescueHere = missions.some(
            m =>
                m.status === 'accepted' &&
                rescueJobIdFrom(m.id) !== null &&
                (m.missionJson as unknown as Mission).dungeonId === dungeonId,
        );
        if (!carriesRescueHere) return null;
        const mine = await this.rescue.listMine();
        const job = mine.find(j => j.status === 'claimed' && j.dungeonId === dungeonId);
        if (!job) return null;
        const seed = Number(job.seed);
        return Number.isFinite(seed) ? seed | 0 : null;
    }

    async changeScene() {
        await this.transitionTo(Scenes.Dungeon, DungeonScene);
    }
}
