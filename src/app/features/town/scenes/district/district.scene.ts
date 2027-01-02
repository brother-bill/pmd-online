import { effect, Injector } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import type { EffectRef } from '@angular/core';
import { TutorialSkipService } from '../../../story/services/tutorial-skip.service';
import { StoryTextDialogComponent } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { InputHold } from '../../../../core/scenes/base/input-holds';
import { GROUND_TIMBER } from '../../../../core/scenes/district-kit/district-ground-surfaces';
import { loadGroundSurfaceTimber } from '../../../../core/scenes/district-kit/district-ground-surfaces-renderer';
import { readGroundSurfaces } from '../../../../core/scenes/district-kit/district-map';
import { DistrictAmbience, readAmbiencePixels } from '../../../../core/scenes/district-kit/ambience/district-ambience';
import type { DistrictAmbienceOptions } from '../../../../core/scenes/district-kit/ambience/district-ambience';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { ambienceQualityOfPreset } from '../../../../shared/lib/graphics/graphics-settings';
import type { DistrictWorldArt } from '../../../../core/scenes/district-kit/district-descriptor';
import {
    districtTextureLedger, districtTexturePrefixes, formatTextureSweep, sweepDistrictTextures, textureRows,
} from '../../../../shared/lib/rendering/district-texture-budget';
import { DistrictLighting, DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import { placeTrackAt, placeTrackChange, placeTrackFollowsHour } from '../../../../core/scenes/district-kit/place-music';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import type { LightingFrame, LightingProfile, LightingSurfaceDraw, LightingTarget, LightingRegistration } from '../../../../shared/lib/lighting/lighting.types';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { lightingAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import { setPokemonBaseTint } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { chatBubbleAnchor } from '../../../multiplayer/lib/chat/bubble-anchor';
import { overheadStackFor, type OverheadStack } from '../../../multiplayer/lib/chat/overhead-stack';
import type Phaser from 'phaser';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import type { SceneLoadEnd } from '../../../../core/scenes/base/scene-load-visit';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { inject, isDevMode } from '@angular/core';
import { BaseScene } from '../../../../core/scenes/base/base.scene';
import { HubWorldPlayer } from '../../../../core/scenes/hub-props/HubWorldPlayer';
import { AssetService } from '../../../../core/services/asset.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StorySayService } from '../../../story/services/story-say.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ROSTER_ROWS_SYNC } from '../../../../core/services/sync/roster-rows/roster-rows-sync';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { MusicService } from '../../../../core/services/music/music.service';
import { AmbienceService } from '../../../../core/services/ambience/ambience.service';
import type { AmbienceId } from '../../../../core/services/ambience/ambience-registry';
import { storyScore, storyScoreCue, type StoryScore } from '../../../story/config/story-score.config';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import type { PeerPresence, PresenceLocation } from '../../../multiplayer/services/party-session.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { WorldMapService } from '../../services/world-map.service';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../shared/config/balance.config';
import { runDeparture, type DepartureFailure } from './district-departure';
import { townTravelStop } from '../../config/town-travel';
import { faceInPlaceRoutes, type FaceInPlaceRoutes } from '../../../../core/scenes/hub-props/face-in-place';
import { TownFaceHoldService } from '../../../../core/services/input/town-face-hold.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import type { InputAction } from '../../../../shared/config/input-bindings.config';
import { emotePortraitIcon } from '../../../multiplayer/lib/emote/emote-portrait';
import { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { warmPortraitsBounded } from '../../../../shared/lib/portraits/warm-portraits';
import { spriteVariantFor, spriteVariantKey } from '../../../../shared/lib/sprites/sprite-variant';
import { StoryStateService } from '../../../story/services/story-state.service';
import { StoryDirectorService } from '../../../story/services/story-director.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import type { HeldKeyItem } from '../../../../shared/config/story-key-items.config';
import { emoteBellSfx } from './emote-bell';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { EmoteService } from '../../../multiplayer/services/emote.service';
import { IdleEmotes, padHasInput } from '../../../multiplayer/lib/emote/idle-emotes';
import { HubChatterService } from '../../../story/services/hub-chatter.service';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import {
    HUB_PLAYER_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
    animationsForMoves,
} from '../../../../shared/config/sprite-animation-sets';
import { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneRun } from '../../../../shared/lib/cutscene-stage/cutscene-run';
import type { DirectorEmote } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import { TalkStaging, spriteTalkBody, stageActorTalkBody } from '../../../../shared/lib/cutscene-stage/talk-staging';
import type { TalkBody } from '../../../../shared/lib/cutscene-stage/talk-staging';
import { TalkFraming } from './talk-framing';
import type { StageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { RewardSceneStaging } from '../../../story/lib/reward-scene';
import type { RewardSceneHost } from '../../../story/services/reward-scene.service';
import type { MapStageHold, MapStageHost } from './map-stage-host';
import type { CutsceneDirectorSfx } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneAnimationDecl, StageActorFrame } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { leaderStandIn } from '../../../story/lib/leader-stand-in';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryMoment } from '../../../story/lib/campaign';
import type { DueStoryBeat } from '../../../story/lib/story-director';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { DistrictMapData, MapPoint, MapRect, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { PROMPT_LIFT_PX, nearestWithin, promptPosition, walkUpReach } from '../../../../core/scenes/district-kit/district-map';
import { pickPointerTarget, pickWalkUpTarget, type PointerHitTests } from '../../../../core/scenes/district-kit/walk-up-priority';
import type { DistrictDescriptor, DistrictExit, MountedDistrictMap } from '../../../../core/scenes/district-kit/district-descriptor';
import { DistrictExitMarkers } from './district-exit-markers';
import type { ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import { EXIT_ARROWS, exitDirectionKey, exitNameOfPromptKey, exitPromptKey, exitPromptPoint, exitSigns } from '../../../../core/scenes/district-kit/district-exit-signs';
import { releaseCollider } from '../../../../core/scenes/district-kit/collider-swap';
import { bindPromptUpdates } from './prompt-lifetime';
import { InteractEdge } from '../../../../shared/lib/input/interact-edge';
import {
    aboveTextureKey,
    arrivalPoint,
    belowTextureKey,
    districtCacheKey,
    mountDistrictMap,
} from '../../../../core/scenes/district-kit/district-descriptor';
import { mountMissingPainting, paintingMissing } from '../../../../core/scenes/district-kit/district-missing-painting';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { FORGOTTEN_TINT, stationSitterPoint } from '../../../../core/scenes/district-kit/district-stations';
import type { DistrictInteractable, InteractableHost } from '../../../../core/scenes/district-kit/district-interactables';
import {
    InteractableRegistry,
    cycleLineIndex,
    isInteractableKey,
    resolveLabelParams,
    runInteractable,
    sitterInteractable,
} from '../../../../core/scenes/district-kit/district-interactables';
import { mountDistrictPois } from './district-poi';
import type { DistrictPoi, PlacedPoiNpc } from './district-poi';
import type { DistrictPropSet } from './district-props';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { ChatBubbleManager } from '../../../multiplayer/lib/chat/chat-bubbles';
import type { EmoteStage } from '../../../multiplayer/lib/chat/emote-stage';
import { createSceneEmoteStage } from '../../../multiplayer/lib/emote/scene-emote-stage';
import { emoteNameKey, getEmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import type { ChatterHost } from './district-chatter';
import { DistrictChatter, castWithinEarshot } from './district-chatter';
import type { BubbleLike } from '../../../multiplayer/lib/chat/chat-bubbles';
import { AppEvents } from '../../../../shared/events';
import { mountSceneChat } from '../../../multiplayer/lib/chat/scene-chat-layer';
import type { SceneChatBody, SceneChatLayer } from '../../../multiplayer/lib/chat/scene-chat-layer';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { activeGamepad, padButtonPressed } from '../../../../shared/lib/input/gamepad-poll';
import { BeamRenderer } from '../../../dungeon/lib/sheets/beam-renderer.service';
import {
    emitColumn,
    fadeSpriteForColumn,
    resolveBeamGeometry,
} from '../../../dungeon/lib/sheets/column-vfx';
import { worldToTile } from '../../../../shared/config/dungeon-grid/dungeon.config';
import {
    DISTRICT_DEPTHS,
    SHADOW_DEPTH_GAP,
    addWorldText,
    districtPropDepth,
    fadeCameraToBlack,
    followWithFixedZoom,
    installDistrictViewportFit,
    keepLabelOnMap,
    monDepth,
    obstacleShapes,
    refollowWalker,
    sortMonByFeet,
} from '../../../../core/scenes/district-kit/district-plumbing';
import { addPaintingFrame } from '../../../../core/scenes/district-kit/district-painting-frame';
import { refreshWorldTextZoom, gameOf } from '../../../../shared/lib/canvas-text/canvas-text';
import { makeWorldTextReadable } from '../../../../shared/lib/canvas-text/screen-text-size';
import { makeWalkUpMarkerLabel, makeWalkUpPromptClickable, WALK_UP_MARKER, WalkUpMarkers, type WalkUpSpot } from '../../../../shared/lib/walk-up-prompt/walk-up-prompt';
import { cropToView, mountLetterboxBackdrop, outdoorFitZoom, paintingViewRect } from '../../../../core/scenes/district-kit/district-letterbox';
import { renderScaleOf } from '../../../../shared/lib/canvas-text/device-pixel-canvas';
import { installDistrictPhysics } from '../../../../core/scenes/district-kit/district-physics';
import {
    PeerGhostLayer,
    drawnGhostBox,
    ghostFootprint,
    inGhostBox,
    placeGhostFootprint,
    walkerHitBox,
} from './peer-ghosts';
import type { DrawnGhost } from './peer-ghosts';
import type { GhostBox } from './peer-ghosts';
import { PlayerCardService, type PlayerCardOpenedBy, type PlayerCardOpenOptions } from '../../services/player-card/player-card.service';
import { ownCardTargetOf, playerCardTargetOf, type PlayerCardTarget } from '../../services/player-card/player-card-target';
import { snapshotFigure } from '../../../../shared/lib/pokemon-sprite/figure-snapshot';
import { peerSpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { portraitLooksOf } from '../../../../shared/lib/portraits/species-portrait';
import { formatAccessoryLook } from '../../../../shared/config/accessories.config';
import { worldBoxToClient } from './world-box-to-client';
import { GhostNameplate } from './ghost-nameplate';
import { GuildMarkService } from '../../services/guild-roll/guild-mark.service';
import { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import { townGhostLabel, visibleTownPeers } from '../../../multiplayer/lib/town-peers';
import type { GhostLabelView } from '../../../multiplayer/lib/town-peers';
import type { GhostViewRect } from '../../lib/ghost-motion/ghost-view';
import { resolveKeeperSwap } from './keeper-swap';
import type { KeeperSwap } from './keeper-swap';
import { angleToDir8, deltaToDir } from '../../../../shared/lib/grid/grid-util';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { RaidScheduleService } from '../../../dungeon/services/raid-schedule.service';
import { runDisplayName } from '../../../story/config/run-display-name';
import { townPose } from '../../../multiplayer/lib/presence-pose';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { Scenes } from '../../../../shared/enums/scenes';
import { TownRunFollow, claimRunStartSlot } from './town-run-follow';
import type { Subscription } from 'rxjs';
import { RosterIdentityService } from '../../../../core/services/save/roster-identity.service';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { markDistrictStage } from './district-timing';
import {
    ClickWalk,
    isWalkPress,
    pressWalksGround,
    pickClickTarget,
    suppressCanvasContextMenu,
} from '../../../../core/scenes/district-kit/click-walk';
import type { ClickCandidate, ClickWalkEnd, ClickWalkTarget } from '../../../../core/scenes/district-kit/click-walk';
import { hideClickWalkMarker, showClickWalkMarker } from '../../../../core/scenes/district-kit/click-walk-marker';
import { loadStoryImage, BACKDROP_LOAD_TIMEOUT_MS } from '../../../story/scenes/story-backdrops';
import { StashLabelsService } from '../../services/stash-labels.service';
import { StoryMapService } from '../../services/story-map.service';
import {
    REGION_STORIES,
    readStandAt,
    regionPaintingTextureKey,
    regionStoryHandOffData,
    regionStoryPainting,
    type RegionStory,
    type RegionStoryBack,
} from '../region/region-story-handoff';
import { GUILD_HALL_STORY_PAINTING, guildHallStoryHandOffData, type GuildHallStory } from './guild-hall-story';

/** A peer's ghost as a walk-up (`[E]` opens their card): `peer:<their peer id>`. */
const PEER_PROMPT_PREFIX = 'peer:';

export function peerPromptKey(peerId: string): string {
    return `${PEER_PROMPT_PREFIX}${peerId}`;
}

/** The peer a walk-up key names, or null when it is not a peer's. */
export function peerIdOfPromptKey(key: string | null | undefined): string | null {
    return key?.startsWith(PEER_PROMPT_PREFIX) ? key.slice(PEER_PROMPT_PREFIX.length) : null;
}

/** How far above its sprite's origin a ghost's name label hangs, world px (its bottom edge). */
export const GHOST_LABEL_DY_PX = 26;
/** A ghost name label's height when its own cannot be read (8 world px text), world px. */
const GHOST_LABEL_FALLBACK_HEIGHT_PX = 10;
/** Clear air between a ghost's name label and the walk-up prompt over it, world px. */
const PEER_PROMPT_GAP_PX = 2;

/** One walk-up target for the `[E]` prompt. */
export interface DistrictPromptTarget extends MapPoint {
    key: string;
    /**
     * The label goes over the player rather than the target: a camp's
     * swimmer is walked up to on the shore, out of reach.
     */
    onPlayer?: boolean;
    /** How far over its point the label hangs (`DistrictInteractable.labelLiftPx`). */
    labelLiftPx?: number;
    /** Where its art is, for a click (`DistrictInteractable.clickBox`). */
    clickBox?: DistrictInteractable['clickBox'];
    /** Offered only this near, when nearer than the map's radius (`DistrictStationDef.promptReachPx`). */
    reachPx?: number;
}

/** A station's live sprites, for cutscene reactions and chatter anchors. */
export interface DistrictStationNpc {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    /**
     * The keeper's own animation driver, for the few things that have to make
     * them MOVE rather than stand there — today just the place-swap, which
     * turns them to face the walker they are stepping around.
     */
    driver?: PMDAnimationDriver;
}

/**
 * The body an interactable is drawn as, when it has one: its sprites, and
 * the way it faces at rest — what a talk turns it back to afterwards.
 */
export interface DistrictInteractableBody extends DistrictStationNpc {
    facing: Direction8;
}

/** A visit's arrival story (`DistrictScene.playArrivalStory`), as the story browser reads it. */
export interface DistrictArrivalStory {
    /** The arrival moment was answered and any scene it started has ended. */
    settled: boolean;
    /** The beat the director handed the arrival; null before the answer, or when it handed none. */
    beat: string | null;
}

/**
 * One outdoor map (doc 32 §1/§6, H1).
 *
 * The square and the west road had grown two copies of the same eleven
 * things: station point anchors, exit rect anchors, object-layer colliders
 * (including ellipse→circle), a fixed-zoom lerp-follow camera with
 * `fixedStep = false` and `roundPixels`, a `HubWorldPlayer` plus its
 * initialisation wait and collider re-attach, crisp world text at that zoom,
 * the nearest-within-radius `[E]` prompt glued on postupdate, the
 * `isUiCaptured` gate, an exit zone with a walked-INTO-it intent check and a
 * fade-out handoff, presence broadcast with ghost reconcile, the `?debug`
 * click logger, the story-text wrapper, and the anti-pop-in alpha fade with
 * its per-visit reset. A third outdoor map would have been a third copy, so
 * all of it lives here and each map states only what it IS
 * (`DistrictDescriptor`) and what it does for a living (the hooks below).
 *
 * Subclass hooks, in the order they run:
 * - `onDistrictPreload()` — extra art for this map;
 * - `onDistrictCreate()` — props, stations, stores (the player, colliders and
 *   camera all exist by now);
 * - `districtPois()` — this map's points of interest (`district-poi.ts`),
 *   mounted right after `onDistrictCreate` and not waited for;
 * - `onDistrictReady()` — input handlers and extra update listeners, after the
 *   prompt and the exits are live and just before the scene fades in.
 *
 * All four outdoor maps ride this now: the west road and the two painted
 * districts from H1–H3, and the square itself since H4 — which is why the
 * square's two shapes that nothing else had (a map with NO "Stations" layer,
 * and a walker loaded scoped to the leader's own moves) are descriptor flags
 * and hooks here rather than a fourth copy of the plumbing over there.
 */
export abstract class DistrictScene extends BaseScene implements RewardSceneHost, MapStageHost {
    protected readonly inputDevice = inject(InputDeviceService);

    protected readonly assetService = inject(AssetService);
    protected readonly dialogService = inject(DialogService);
    protected readonly storySay = inject(StorySayService);
    /** A cutscene's map (`story-map.ts`): handed to every story context, taken down when a scene ends. */
    protected readonly storyMap = inject(StoryMapService);
    /** Nib's stash labels (`stash-labels.ts`): handed to the square's story context, taken down when a scene ends. */
    protected readonly stashLabels = inject(StashLabelsService);
    protected readonly save = inject(SaveService);
    private readonly rosterRows = inject(ROSTER_ROWS_SYNC);
    protected readonly interactionDb = inject(DatabaseService);
    protected readonly interactionAuth = inject(PmdAuthService);
    private readonly skipRecovery = inject(TutorialSkipService);
    private readonly recoveryInjector = inject(Injector);
    private releaseRecoveryFailure?: () => void;
    private interactableOwner?: object;
    private readonly rosterIdentity = inject(RosterIdentityService);
    protected readonly appearance = inject(AppearanceService);
    private releaseAppearance?: () => void;

    protected readonly musicService = inject(MusicService);
    protected readonly placeSound = inject(AmbienceService);
    protected readonly session = inject(PartySessionService);
    protected readonly hubMenu = inject(HubMenuService);
    private readonly debugTools = inject(DEV_TOOLS);
    /**
     * The dungeon gate's world map (doc 41). A design-space overlay rather
     * than a dialog, so it is not in `hasOpenDialogs()` — every gate below
     * that asks "is the UI up" asks this too, exactly as it asks the Tab menu.
     */
    protected readonly worldMap = inject(WorldMapService);
    protected readonly trans = inject(TranslationService);
    protected readonly pokemonLoader = inject(PokemonLoaderService);
    protected readonly portraits = inject(PortraitLoaderService);
    protected readonly storyState = inject(StoryStateService);
    protected readonly storyDirector = inject(StoryDirectorService);
    private readonly chatCapture = inject(ChatService);
    /** The wheel's send, for the emotes a body does by itself (`mountIdleEmotes`). */
    private readonly emotes = inject(EmoteService);
    protected readonly guildMarks = inject(GuildMarkService);
    private readonly guildEmblems = inject(GuildEmblemSheetService);
    /** The player card (parent #4541): a peer's ghost opens it, on maps that say so (`peerCardsEnabled`). */
    protected readonly playerCard = inject(PlayerCardService);
    /**
     * The card THIS map opened, by its opening number, and whose it is: a
     * peer's, the player's own (`own`, with the leader it was opened
     * for), or a guildmate's over the body standing in for them (`body`, its
     * interactable key); null with none. `footprint` is the body's box as first drawn
     * for this opening, measured from its position (`ghostFootprint`): the
     * card's anchor, carried with the body.
     */
    private peerCard: { opening: number; peerId: string; own?: { rosterId: string }; body?: string; footprint?: GhostBox } | null = null;
    /** Takes this visit's own-card opener back off the Tab menu (`HubMenuService.setOwnCardOpener`). */
    private releaseOwnCardOpener?: () => void;
    /** Releases this map's peer cards from the chat line menu's View profile (`HubMenuService.setPeerCardOpener`). */
    private releasePeerCardOpener?: () => void;
    /** Takes this visit's fast travel back off the Tab menu (`HubMenuService.setTraveler`). */
    private releaseTraveler?: () => void;
    private readonly inputBindings = inject(InputBindingsService);
    private readonly faceHold = inject(TownFaceHoldService);
    /**
     * Bumped by every own-card ask and by shutdown: an ask that waited on a
     * leader read (`openOwnCard`) puts the card up only while it is still
     * the newest one of this visit.
     */
    private ownCardAsk = 0;
    /** Emote particles over a speaker (doc 23 §11.3); the manifest is game-wide. */
    private readonly chatParticles = inject(ParticleLoaderService);
    protected readonly chatterService = inject(HubChatterService);
    protected readonly beamRenderer = inject(BeamRenderer);
    protected readonly run = inject(DungeonRunService);
    protected readonly raidSchedule = inject(RaidScheduleService);

    /** Position broadcast tick (hub PRESENCE_SEND_MS sibling). */
    private static readonly PRESENCE_SEND_MS = 50;

    /** The walker. Named `player` — `__pmdTestApi.playerPos()` reads it. */
    player!: HubWorldPlayer;

    protected map!: DistrictMapData;
    protected worldArt!: DistrictWorldArt;
    protected obstacles?: Phaser.Physics.Arcade.StaticGroup;
    protected playerCollider?: Phaser.Physics.Arcade.Collider;
    protected spawnPoint: MapPoint = { x: 0, y: 0 };
    /** Exit rects in play this visit, keyed as on the map's "Exits" layer. */
    protected exitRects = new Map<string, MapRect>();
    /**
     * The same exits as the player sees them this visit (`district-exit-signs.ts`):
     * drawn by `exitMarkers`, offered by the walk-up prompt, handed to a 3D view.
     */
    protected exitSignsHere: ExitSign[] = [];
    private exitMarkers?: DistrictExitMarkers;
    /** Screen readers hear an exit's prompt once per approach (`announceExitPrompt`). */
    private readonly exitAnnouncer = inject(LiveAnnouncer);
    private announcedExit: string | null = null;

    protected interactPrompt?: Phaser.GameObjects.Text;
    /**
     * Where the prompt is drawn this frame: over the THING it names, or over
     * the player when it names no thing.
     *
     * One walk-up label, not two. The square used to carry a name over every
     * counter all the time AND a `[E] <name>` over the player's head once you
     * were near one — so walking up to Persian printed "Persian Bank" twice,
     * the two boxes overlapping, and the far-away names told you nothing you
     * could act on. The name now belongs to the counter and appears only
     * within `BALANCE.walkUpPromptRadiusPx`, which is the moment it becomes
     * true: you can interact NOW.
     *
     * Null means the prompt names something with no place on the map — the
     * plot's "stand up", its interior verbs, a yard stool — and those stay
     * glued to the player, which is the thing they are about.
     */
    protected promptAnchor: (MapPoint & { readonly labelLiftPx?: number }) | null = null;
    private promptStack?: OverheadStack;
    /** The prompt target the walk-up resolved this frame, or null. */
    protected nearestTarget: string | null = null;
    /**
     * Click (or tap) to walk (`click-walk.ts`): the walk under way, if any.
     * One per scene object; every visit cancels the last one's. Made on
     * first use, so a scene double built from the prototype has one too.
     */
    protected get clickWalk(): ClickWalk {
        return (this.clickWalkState ??= new ClickWalk());
    }
    private clickWalkState?: ClickWalk;
    /** The ground marker where a click walk ends. */
    private clickMarker?: Phaser.GameObjects.Graphics;
    /** Whether this map set the canvas's pointing-hand cursor (a target is under the mouse). */
    private clickCursorShown = false;
    protected dialogBusy = false;
    protected departing = false;
    /** Drops THIS visit's Tab-menu veto — identity-checked, see the service. */
    private releaseHubMenuGate?: () => void;
    private releaseViewportFit?: () => void;
    private baseWorldZoom?: number;
    private readonly districtLabels = new Set<Phaser.GameObjects.Text>();
    /** Gives back `session.onRunStart` — identity-checked, see `claimRunStartSlot`. */
    private releaseRunStart?: () => void;
    /** This map's Follow / Stay prompt (doc 50 §7a.5), made on first use. */
    private runFollow?: TownRunFollow;
    /**
     * The `from` this visit arrived with (the road we came down, 'dungeon'
     * for a team home from an expedition). Set before any hook runs.
     */
    protected arrivedFrom?: string;

    /** Prompt depth; the plot raises it above its interior overlay. */
    protected promptDepth: number = DISTRICT_DEPTHS.ghostLabel;
    /**
     * Nudge world labels — the walk-up prompt and the road signposts — fully
     * inside the map. On for the square, whose dungeon gate sits at x=881 of
     * 944 and whose prompt would otherwise run off the camera bounds; off for
     * the plot and the districts, which never clamped.
     */
    protected clampLabelsToMap = false;

    /** Station positions this visit — the map's anchors over the defaults. */
    protected readonly stationPoints = new Map<string, MapPoint>();
    /** Station keepers by key — cutscene reactions and chatter hang off these. */
    protected readonly stationNpcs = new Map<string, DistrictStationNpc>();
    /**
     * The bodies SAT at a station's table, by station key (`StationSitter`).
     *
     * Kept apart from `stationNpcs` on purpose: everything that map reaches
     * for — the chatter cast, the forgotten tint, the place-swap — is a
     * keeper's business, and a sitter has none of it. The only thing anyone
     * asks of this one is to look away while a cutscene stages its own cast
     * on the same chairs.
     */
    protected readonly stationSitters = new Map<string, DistrictStationNpc>();
    /**
     * The keepers a walk-in trades places with (`keeper-swap.ts`) — the ones
     * standing on ground the player walks over, which is every keeper the
     * painting does NOT put behind a counter.
     */
    private readonly swappableKeepers = new Set<string>();
    /** True for the ~180ms two bodies take to step past each other. */
    private keeperSwapping = false;
    /**
     * This visit's walk-up things that are not counters — townsfolk and
     * points of interest (`district-interactables.ts`). `addInteractable` /
     * `clearInteractables`; cleared with the rest of the visit.
     */
    protected readonly interactables = new InteractableRegistry<DistrictInteractableBody>();
    /** The game day a `daily` talk row is seeded by. */
    private readonly interactableClock = inject(ServerClock);
    /** The bubbles and emote stage an `emote` row plays on, made on first use. */
    private interactableBubbles?: ChatBubbleManager;
    private interactableEmotes?: EmoteStage;
    /**
     * The `objects/` sheets a point of interest's props are drawn from. Its
     * own name: the maps that draw their own dressing keep a private
     * `sheetLoader`, and it is the same root service either way.
     */
    private readonly poiSheets = inject(SheetLoaderService);
    /** This visit's point-of-interest art and townsfolk (`districtPois`). */
    private poiProps?: DistrictPropSet;
    private poiNpcs: DistrictInteractableBody[] = [];

    /**
     * True while a scripted scene owns input (gates stations and exits).
     * Mirrored to `HubMenuService.cutscene` so the hub overlays (clock,
     * online badge) hide for it.
     */
    protected get cutsceneActive(): boolean {
        return this.cutsceneFlag;
    }
    protected set cutsceneActive(active: boolean) {
        this.cutsceneFlag = active;
        // Optional on purpose: scene doubles built from the prototype (specs)
        // assign this flag without any services behind it.
        const hubMenu = this.hubMenu as Partial<HubMenuService> | undefined;
        hubMenu?.setCutscene?.(this, active);
    }
    private cutsceneFlag = false;
    /** The story beat whose scene is being played (`playingBeat`): what `runStoryScene` scores. */
    private beatInPlay: string | null = null;
    /** The ambient bed the story score holds for the scene now playing, if it claimed one. */
    private scoreClaim: AmbienceId | null = null;
    /** This visit's arrival story (`playArrivalStory`), as `arrivalStoryForDebug` reads it. */
    private visitArrival: DistrictArrivalStory = { settled: true, beat: null };
    protected sceneDirector?: CutsceneDirector;
    /** The run of the story playing now (`runStoryScene`), whose lines `sayStory` says. */
    private storyRunInPlay?: CutsceneRun;
    protected sceneStage?: CutsceneStage;
    /** The ambient-chatter layer, once a map has mounted one. */
    protected chatterLayer?: DistrictChatter;

    private exitZones: Phaser.GameObjects.Zone[] = [];
    private exitOverlaps: Phaser.Physics.Arcade.Collider[] = [];
    /**
     * Party peers standing on THIS map. The reconcile lives in `peer-ghosts.ts`
     * since the Stadium grew one too (owner 2026-09-21) — built lazily because
     * a subclass's constructor runs before this field would initialise.
     */
    private ghostLayer?: PeerGhostLayer;
    /**
     * Chat bubbles and emotes over everyone standing on this map — the walker
     * and every ghost (doc 23 §2). One layer for every town map, the square
     * included: until 2026-10-21 only the square mounted one, so a line said
     * at home, north or south never left the log.
     */
    private chatLayer?: SceneChatLayer;
    /**
     * The story's key items as this save holds them, for the bell an emote
     * rings (`emoteBellSfx`): read on arrival and again after every story
     * write, so an emote, which cannot wait on a read, asks this copy.
     */
    private emoteBellItems: readonly HeldKeyItem[] = [];
    /** Which read of `emoteBellItems` is the latest; an older answer is dropped. */
    private emoteBellRead = 0;
    private readonly emoteSfx = inject(BattleSfxService);
    private lastPresenceSync = 0;
    /** `visiblePeersIn`'s last answer per location, and what it was computed from. */
    private visiblePeersMemo?: Map<PresenceLocation, { key: readonly unknown[]; peers: PeerPresence[] }>;
    /** The save-level evolution prompt for the currently mounted walker. */
    private rosterIdentitySubscription?: Subscription;
    /** Coalesces close/event bursts while a replacement atlas is loading. */
    /**
     * The roster entry the walker is drawn as, kept as each arrival and each
     * leader swap applies it (`applyLeaderAppearance`): its species and coat
     * are what a second renderer of this map (the home's 3D view) draws.
     * That is the Town look (`SaveService.getTownLook`), which is the leader
     * unless the player picked another Pokémon for town at Chansey; the
     * seal, level and moves stay the real leader's.
     */
    protected leader?: PmdRosterEntry;
    private leaderRefresh?: Promise<void>;
    private leaderRefreshQueued = false;

    /**
     * What this map IS, this visit.
     *
     * Not `readonly` any more, and only one scene moves it: the plot, whose
     * ground is a save read (doc 33 §3, W5a). `resolveDescriptor` below is
     * where that happens, and it happens before anything is loaded or drawn.
     */
    protected descriptor: DistrictDescriptor;

    constructor(baseDescriptor: DistrictDescriptor) {
        super(baseDescriptor.key);
        this.descriptor = baseDescriptor;
    }

    /**
     * Does this map know which descriptor it is before `preload` runs?
     *
     * Every district does — `north.json` is the Guild Grounds and always will
     * be — so the map, the painting and the tileset are queued in `preload`
     * with everything else. The plot does NOT: which of doc 33's four camps
     * you are standing on comes out of `pmdHome`, which is an RxDB read, and
     * Phaser's `preload` is synchronous. So it declares this, skips the
     * preload queue, and `onCreate` runs the loader itself once the answer is
     * in (`ensureDistrictAssets`).
     */
    protected readonly resolvesDescriptorLate: boolean = false;

    /**
     * For a map that resolves late: how long its files may go without one
     * byte heard before the map is built without them (`SceneLoadVisit.start`):
     * the stand-in for a painting, a failed build for a map file. Unset, each
     * file has the scene's request bound instead.
     */
    protected readonly mapQuietLimitMs?: number;

    /**
     * Placeholder markers and the click logger show only while Dev tools →
     * Maps → Collider markers is on (off by default, behind the developer
     * gate). Read as each map is built, so a flip applies on the next entry.
     */
    protected get debugMarkers(): boolean {
        return this.debugTools.isOn('colliderMarkers');
    }

    // ─── preload ───

    override onPreload(): void {
        // This visit's claims on town-map art start here, before anything is
        // queued; the previous visit's claims lapse with it (#3298).
        districtTextureLedger(this.textures).beginVisit(this.scene.key, this.districtTexturePrefixes());
        if (!this.resolvesDescriptorLate) this.queueDistrictAssets(this.descriptor);
        // A map with points of interest needs the objects manifest to name
        // their art by; every outdoor map queues it already, and this skips
        // whatever is held.
        if (this.districtPois().length > 0) this.poiSheets.preloadManifests(this, ['objects']);
        this.onDistrictPreload();
    }

    /**
     * Queue a descriptor's own art and map, skipping anything already held.
     *
     * Everything is keyed by `districtCacheKey`, so a scene that draws more
     * than one map over its life (the plot's four camps) keeps one set of
     * assets per map rather than one per scene — see `cacheKey`'s note.
     */
    private queueDistrictAssets(descriptor: DistrictDescriptor): void {
        const key = districtCacheKey(descriptor);
        // Held by name, held or not yet loaded: the home room draws a camp it
        // is not standing on, and that painting is this visit's too.
        districtTextureLedger(this.textures).hold(this.scene.key, [
            ...(descriptor.image ? [belowTextureKey(descriptor)] : []),
            ...(descriptor.imageAbove ? [aboveTextureKey(descriptor)] : []),
            ...(descriptor.tileset ? [descriptor.tileset.textureKey] : []),
        ]);
        if (descriptor.ambience?.biome) this.poiSheets.preloadManifests(this, ['bg']);
        if (!this.cache.tilemap.exists(key)) {
            this.load.tilemapTiledJSON(
                key,
                descriptor.mapOnCdn
                    ? this.assetService.getAssetUrl(descriptor.mapJson)
                    : descriptor.mapJson,
            );
        }
        if (descriptor.image && !this.textures.exists(belowTextureKey(descriptor))) {
            this.load.image(
                belowTextureKey(descriptor),
                this.assetService.getAssetUrl(descriptor.image),
            );
        }
        if (descriptor.imageAbove && !this.textures.exists(aboveTextureKey(descriptor))) {
            this.load.image(
                aboveTextureKey(descriptor),
                this.assetService.getAssetUrl(descriptor.imageAbove),
            );
        }
        const tileset = descriptor.tileset;
        // The tileset image is usually already in the game (an outdoor map is
        // reached from another one), so only fetch it when it is not.
        if (tileset?.imageUrl && !this.textures.exists(tileset.textureKey)) {
            this.load.image(tileset.textureKey, this.assetService.getAssetUrl(tileset.imageUrl));
        }
    }

    /**
     * Which map this visit is. Answered before anything is loaded or drawn.
     *
     * The default is "the one the constructor was given", which is every
     * district. The plot overrides it — see `resolvesDescriptorLate`.
     */
    protected async resolveDescriptor(): Promise<DistrictDescriptor> {
        return this.descriptor;
    }

    /**
     * Claim the place's ambient bed (`AmbienceService.play`) before the
     * district's music starts, when it has one: the music is then the bed's
     * (`placeMusic()`) from the first note. Nothing by default, and no await
     * either, so every other district's music starts exactly when it did.
     */
    protected beforeDistrictMusic(): Promise<void> | void {}

    /**
     * Run the loader mid-`create` for a descriptor resolved too late to ride
     * `preload`, and settle when its assets are actually in the cache.
     *
     * Phaser's loader is perfectly happy to be started outside `preload`; what
     * it will not do is tell `create` to wait. So this returns a promise on
     * `COMPLETE` — and resolves immediately when nothing was queued, which is
     * the second and every later visit to the same terrain.
     *
     * Protected for the home room, which draws a camp it is not standing on
     * (the yard pane's ground, owner playtest 2026-10-07).
     *
     * `quietLimitMs` is for a map the scene has another one for: `quiet` when
     * nothing was heard of its files for that long (`SceneLoadVisit.start`).
     */
    protected async ensureDistrictAssets(descriptor: DistrictDescriptor, quietLimitMs?: number): Promise<SceneLoadEnd> {
        const visit = new SceneLoadVisit(this);
        try {
            visit.check();
            this.queueDistrictAssets(descriptor);
            const end = this.load.list.size > 0 ? await visit.start(quietLimitMs) : 'settled';
            visit.check();
            const entry = this.cache.tilemap.get(districtCacheKey(descriptor)) as { data?: TiledMapJson } | undefined;
            if (entry?.data) await this.ensureGroundSurfaceAssets(entry.data);
            visit.check();
            return end;
        } finally { visit.close(); }
    }

    /** Map authoring is read only after its JSON arrives. No invisible fallback supports. */
    private async ensureGroundSurfaceAssets(json: TiledMapJson): Promise<void> {
        await loadGroundSurfaceTimber(this, readGroundSurfaces(json), () => this.assetService.getAssetUrl(GROUND_TIMBER.image));
    }

    /** Extra art this map needs. */
    protected onDistrictPreload(): void {}

    /**
     * Key prefixes of the art this map owns, for the texture budget
     * (`district-texture-budget.ts`): its own namespace, from the
     * descriptor this visit resolved, plus `extraTexturePrefixes`.
     */
    private districtTexturePrefixes(): string[] {
        return [...districtTexturePrefixes(districtCacheKey(this.descriptor)), ...this.extraTexturePrefixes()];
    }

    /** Art this map owns outside its own namespace (the square's v4 river, a plot's furniture). */
    protected extraTexturePrefixes(): readonly string[] {
        return [];
    }

    /**
     * The entry-side texture sweep (#3298): once this map is on screen, and
     * so after the map that was left has shut down, art past the budget goes,
     * oldest visit first. Never this visit's, never anything a live scene
     * draws. Logged behind the debug gate.
     */
    private sweepTownTextures(): void {
        try {
            const ledger = districtTextureLedger(this.textures);
            ledger.declarePrefixes(this.scene.key, this.districtTexturePrefixes());
            const plan = sweepDistrictTextures(this);
            if (isDevMode() || this.debugTools.canUseDevTools()) {
                const resident = textureRows(this.textures).reduce((sum, row) => sum + row.bytes, 0);
                console.info(formatTextureSweep(this.scene.key, plan, resident));
            }
        } catch (error) {
            // A sweep that fails keeps everything: memory, never a blank map.
            console.warn('[Textures] sweep skipped', error);
        }
    }

    // ─── create ───

    /** The town's clock and the player's lighting settings (a zone's night reads both). */
    protected readonly lightingClock = inject(TownLightingService);
    private readonly lightingVisit = new DistrictLightingVisit();
    private districtLighting?: DistrictLighting;
    protected readonly ambienceSettings = inject(UiSettingsService);
    /** Video settings: Low and the software row draw the zone ambience Light. */
    protected readonly ambienceGraphics = inject(GraphicsSettingsService);
    private districtAmbience?: DistrictAmbience;

    /** Initialise the settings bridge, then retain its untouched OS fallback. */
    protected effectiveReducedMotion = (): boolean => {
        this.ambienceSettings.reduceMotion();
        return prefersReducedMotion();
    };

    protected preloadAmbienceSheets(): void { this.poiSheets.preloadManifests(this, ['bg']); }

    /** Copied snapshots for existing scene-based browser probes. */
    ambienceDiagnostics() { return this.districtAmbience?.diagnostics(); }

    protected clearDistrictAmbience(): void {
        this.districtAmbience?.destroy();
        this.districtAmbience = undefined;
    }

    /** Mount this visit's ambience; returns it (its `spec()` is the sidecar's one parse), or undefined with no painting. */
    protected mountDistrictAmbience(options: DistrictAmbienceOptions): DistrictAmbience | undefined {
        this.clearDistrictAmbience();
        const painting = this.worldArt.below;
        const image = this.descriptor.image;
        if (!painting || !image) return undefined;
        const current = this.lightingVisit.current();
        const alive = () => current() && this.scene.isActive();
        this.poiSheets.initFromCache(this, ['bg']);
        this.districtAmbience = new DistrictAmbience(this, options, {
            isVisitValid: alive, reducedMotion: this.effectiveReducedMotion,
            lightingFrame: () => this.outdoorLightingFrame(),
            registerLighting: this.districtLighting ? target => this.registerLightingArt(target)! : undefined,
            quality: () => ambienceQualityOfPreset(this.ambienceGraphics.preset()),
        }, {
            paintingKey: belowTextureKey(this.descriptor),
            painting: { width: painting.frame.realWidth, height: painting.frame.realHeight },
            pixels: signal => readAmbiencePixels(this.assetService.getAssetUrl(image), alive, signal),
            sheets: this.poiSheets,
            alwaysDaytime: () => this.ambienceSettings.alwaysDaytime() || this.descriptor.lighting?.alwaysDaytime === true,
        });
        return this.districtAmbience;
    }

    /** World art only: text, readable signs and overhead UI are deliberately excluded. */
    protected registerLightingArt(target: LightingTarget): LightingRegistration | undefined {
        return this.districtLighting?.register(target);
    }
    protected registerLightAnchor(sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite): LightingRegistration | undefined {
        return this.districtLighting?.lightAnchor(sprite);
    }
    protected suspendOutdoorLighting(): void { this.districtLighting?.suspend(); }
    /**
     * Put up (or, with `undefined`, take down) the town lighting on a scene
     * whose own map has none: the home room while it shows the YARD, which is
     * outdoors (owner playtest 2026-10-07). Art registered after this —
     * `registerDistrictArt` included — joins it; anything lit before is let
     * go with the old one.
     */
    protected adoptOutdoorLighting(profile: LightingProfile | undefined): void {
        this.districtLighting?.destroy();
        this.districtLighting = profile
            ? DistrictLighting.create(this, { lighting: profile }, this.lightingClock)
            : undefined;
    }
    protected resumeOutdoorLighting(): void { this.districtLighting?.resume(); }
    /**
     * The lighting ON SCREEN now, baked — the map's own, or the one a subclass
     * adopted while staging (the home room's yard pane). Awaiting only the
     * map's let the yard fade in at daylight and pop to dusk a beat later.
     */
    protected outdoorLightingReady(): Promise<void> {
        return this.districtLighting?.ready() ?? Promise.resolve();
    }
    /**
     * The map is up and the player is free to walk it: no story, dialog, road
     * out or room door, each of which may hold the camera shut a while.
     */
    override pictureDue(): boolean {
        return this.revealAt !== null && this.acceptsInput && !this.cutsceneActive && !this.departing &&
            !this.dialogBusy && this.player?.inputLocked === false;
    }
    /** When this visit's fade-in began (`performance.now()`), or null before it has. */
    revealStartedAt(): number | null {
        return this.revealAt ?? null;
    }
    private revealAt: number | null = null;
    /**
     * The lit surfaces as drawn now, each day draw with its night twin
     * (`__pmdTestApi.timeOfDayLayer`, `shell/test-api/time-of-day-observation.ts`).
     */
    timeOfDayDraws(): LightingSurfaceDraw[] {
        return this.districtLighting?.surfaceDraws() ?? [];
    }
    /** The town's light right now, for a scene that only borrows its mood (a room). */
    protected outdoorLightingFrame(): LightingFrame {
        return lightingAtTime(this.lightingClock.now(), this.lightingClock.profile(this.descriptor.lighting ?? {}));
    }

    override async onCreate(data?: object): Promise<void> {
        const currentVisit = this.lightingVisit.begin();
        this.clearDistrictAmbience();
        const alive = () => currentVisit() && this.scene.isActive();
        this.districtLighting?.destroy();
        this.districtLighting = undefined;
        let lighting: DistrictLighting | undefined;
        let revealed = false;
        this.revealAt = null;
        markDistrictStage(this.scene.key, 'create');
        try {
            if (!(await this.recoverTutorialSkipAtEntry(currentVisit))) return;
            await this.finishBagReturnsAtEntry();
            await this.settleParkedHandsAtEntry();
            await this.endFalseFusionsAtEntry();
            if (!currentVisit()) return;
            // Scene instances are reused across transitions (remove: false) —
            // reset per-visit state or a second visit arrives pre-departed.
            this.departing = false;
            this.dialogBusy = false;
            this.cutsceneActive = false;
            // Unsettled from the first frame on a map that asks on arrival:
            // the walker is free well before the question is raised.
            this.visitArrival = { settled: !this.raisesArrivalStory(), beat: null };
            this.nearestTarget = null;
            this.playerCollider = undefined;
            this.exitZones = [];
            this.exitOverlaps = [];
            this.exitMarkers?.destroy();
            this.exitMarkers = undefined;
            this.exitSignsHere = [];
            this.announcedExit = null;
            this.chatterLayer = undefined;
            this.stationPoints.clear();
            this.stationNpcs.clear();
            this.stationSitters.clear();
            this.swappableKeepers.clear();
            this.keeperSwapping = false;
            this.clearInteractables();
            this.poiProps = undefined;
            this.poiNpcs = [];
            this.resetVisitState();

            // The Tab / START menu (doc 08) opens on every town map, not just the
            // square — this is the map's own veto over it, and it is registered
            // FIRST because a cutscene can start before the walker exists.
            // A player card up keeps Tab and Escape for itself (it is modal
            // for the map): Tab walks its pieces, Escape backs out of it.
            this.releaseHubMenuGate = this.hubMenu.setSceneGate(
                () => this.hubMenuAllowed() && this.playerCard?.capturesInput() !== true,
            );

            // Hold the scene invisible until staged (the hub's anti-pop-in).
            this.cameras.main.setAlpha(0);

            // Which map this is, and its assets, BEFORE the zoom, the music or
            // the first `add.image`: on the plot all three are the terrain's.
            if (this.resolvesDescriptorLate) {
                const descriptor = await this.resolveDescriptor();
                if (!alive()) return;
                this.descriptor = descriptor;
                await this.ensureDistrictAssets(this.descriptor, this.mapQuietLimitMs);
                if (!alive()) return;
            }

            this.releaseViewportFit?.();
            this.releaseViewportFit = undefined;
            this.baseWorldZoom = this.descriptor.zoom;
            this.cameras.main.setZoom(this.baseWorldZoom);
            // A place whose ambient bed is up (the Landing's, once its pond is open)
            // plays the bed's music instead of its own track, so the hook
            // claims it first rather than crossfading over the theme later.
            const claiming = this.beforeDistrictMusic();
            if (claiming) {
                await claiming;
                if (!alive()) return;
            }
            this.musicService.play(this.mapMusic(), { crossfadeMs: 600, fadeInMs: 600 });

            const json = this.mapJson();
            if (!json) {
                console.error(`[District] ${this.descriptor.key}: map JSON missing from the cache`);
                await this.onDistrictUnavailable(alive);
                return;
            }
            await this.ensureGroundSurfaceAssets(json);
            if (!alive()) return;
            lighting = DistrictLighting.create(this, this.descriptor, this.lightingClock);
            this.districtLighting = lighting;
            const from = (data as { from?: string } | undefined)?.from;
            this.arrivedFrom = from;
            // The way back from a region story stands the walker where it
            // stood before the hand-off (`region-story-handoff.ts`).
            const mounted = standArrivalAt(
                mountDistrictMap(this, this.descriptor, json, {
                    from,
                    debug: this.debugMarkers,
                }),
                readStandAt(data),
            );
            // A subclass may refuse a map that mounted without what it needs
            // (a native home's painting or supports). Admission precedes the
            // map's adoption, the lighting mount, ambience and the walker.
            if (!this.districtMapReady(mounted)) {
                await this.onDistrictUnavailable(alive);
                return;
            }
            this.adoptMap(mounted);
            this.standInForMissingPainting();
            // The part of the painting the camera may show: all of it, less a
            // generator's border (Halfturn's white edge columns, owner
            // playtest 2026-11-29). The fit, the camera bounds, the crop and
            // the letterbox all read this one rect.
            const fullMap = { width: this.map.widthPx, height: this.map.heightPx };
            const view = paintingViewRect(fullMap, this.descriptor.paintingInset);
            cropToView(mounted.art.below, fullMap, view);
            cropToView(mounted.art.above, fullMap, view);
            const onBaseZoom = (zoom: number): void => this.setWorldTextZoom(zoom);
            if (this.descriptor.fitViewportWidth) {
                this.releaseViewportFit = installDistrictViewportFit(this, this.descriptor.zoom, this.map.widthPx, onBaseZoom);
            } else if (this.letterboxesSmallMap()) {
                // A map smaller than the camera: a little more zoom if a
                // little covers it, else centred over a backdrop
                // (district-letterbox.ts, owner 2026-10-21). A Friend Area
                // picks its zoom for whole device px first (#4613).
                const descriptor = this.descriptor;
                const map = { width: view.width, height: view.height };
                const game = gameOf(this);
                this.releaseViewportFit = installDistrictViewportFit(this, descriptor.zoom, map.width, onBaseZoom,
                    camera => outdoorFitZoom(descriptor, camera, map, renderScaleOf(game)));
            }
            if (this.letterboxesSmallMap()) {
                const backdrop = mountLetterboxBackdrop(this, mounted.art.below, fullMap, view,
                    this.descriptor.letterboxMargin);
                // The margin is the painting continued, so it takes the
                // painting's night (operator 2026-11-22: an unlit mirror read
                // as a lighter or darker strip with a seam at the map's edge).
                // A 'black' margin (an interior, #6940) has no mirrors.
                for (const mirror of backdrop.mirrors) lighting?.register({ sprite: mirror, kind: 'surface' });
            }
            lighting?.mount(mounted.art);
            if (this.descriptor.ambience) this.mountDistrictAmbience(this.descriptor.ambience);
            installDistrictPhysics(this);

            // The walker is the Town look (Chansey, owner 2026-12-06), which
            // is the leader unless the player picked another body for town.
            const { leader, look } = await this.save.getTownLook();
            if (!alive()) return;
            const walkerDexId = String(look?.dexNo ?? 0).padStart(4, '0');
            this.onLeaderResolved(walkerDexId, look, leader);
            this.player = this.injectableService.createInjectableClass(HubWorldPlayer, [
                this,
                this.spawnPoint.x,
                this.spawnPoint.y,
                walkerDexId,
                // The LEADER's moves: the Tab menu flourishes those.
                this.playerAnimations(leader),
                // Its own held stone shows in town (owner 2026-12-04, `MegaRule`).
                spriteVariantFor(look, 'held-stone'),
            ]);
            await this.waitForPlayerInitialization(alive);
            if (!alive()) return;

            // Resolve the arrival before building the walker: sprite, shadow and
            // Arcade body start together, then the camera follows that position.
            // Outdoor walkers have no dungeon grid to warp after construction.
            await this.applyLeaderAppearance(look);
            if (!alive()) return;
            this.rosterIdentitySubscription?.unsubscribe();
            this.rosterIdentitySubscription = this.rosterIdentity.changes.subscribe(({ after }) => {
                // The leader evolving, or the Town look (whoever it is) doing so.
                if (after.partySlot === 0 || after.id === this.leader?.id) void this.refreshLeaderSprite();
            });
            this.player.face(mounted.facing);
            this.attachPlayerCollider();
            followWithFixedZoom(this, this.player.sprite, this.baseWorldZoom ?? this.descriptor.zoom, view,
                { centreShortAxes: this.letterboxesSmallMap() });

            // Any open dialog / the Tab menu owns input: the walker stops (Phaser
            // reads key STATE, so only a shared gate can stop it).
            this.player.isUiCaptured = () => this.isUiCaptured();
            // Turn in place: the dungeon's hold, less what this map binds.
            const face = this.faceInPlaceRoutes();
            this.player.enableFaceInPlace?.(face.keys, face.button);
            this.faceHold?.set(this, face.button !== null);
            // Friends → Your card in the Tab menu, on a map whose walker opens it.
            this.releaseOwnCardOpener?.();
            this.releaseOwnCardOpener = this.ownCardEnabled()
                ? this.hubMenu.setOwnCardOpener(() => this.openOwnCardFromMenu())
                : undefined;
            // A chat line's View profile, for whoever is standing on this map.
            this.releasePeerCardOpener?.();
            this.releasePeerCardOpener = this.peerCardsEnabled()
                ? this.hubMenu.setPeerCardOpener({
                    has: peerId => this.peerCardOpenable(peerId),
                    open: peerId => this.peerCardOpenable(peerId) && this.openPeerCard(peerId),
                })
                : undefined;
            // The menu's Travel page, on a town map that can be left that way.
            this.releaseTraveler?.();
            this.releaseTraveler = this.townTravelEnabled()
                ? this.hubMenu.setTraveler({ ready: () => this.mayTravel(), travel: stopId => this.travelTo(stopId) })
                : undefined;

            if (this.debugMarkers) this.setupClickLogger();

            await this.onDistrictCreate();
            if (!alive()) return;
            // …then this map's points of interest, on the terms the townsfolk
            // already have: the map works without any of them, and each is an
            // atlas fetch, so nothing waits on them.
            void this.trackDebugLifecycle(this.mountPois(alive), false, 'points of interest');

            // Held to the on-screen floor: the Landing's width fit draws this
            // map's 12 world px at zoom 5 on a phone and the Guild Grounds at
            // 3, and the words have to read in both (screen-text-size.ts).
            this.interactPrompt = makeWorldTextReadable(this.addDistrictText(0, 0, '', 12, { color: '#ffd54f' }))
                .setOrigin(0.5, 1)
                .setDepth(this.promptDepth)
                .setVisible(false);
            // The prompt is a control too (owner 2026-12-02, the walk-up
            // rule): a click or a tap on its words does what its key does.
            makeWalkUpPromptClickable(this.interactPrompt, () => this.pressPrompt());
            this.mountPromptMarkers();
            this.attachExitOverlaps();
            this.mountExitMarkers(alive);

            // The prompt GLUES to the sprite on postupdate — after physics has
            // moved it this frame. Setting it in update() lags one step behind and
            // the label visibly shakes against the smooth sprite.
            const prompt = this.interactPrompt;
            bindPromptUpdates(this.events, prompt, {
                update: () => this.updatePrompt(),
                follow: () => this.followPrompt(),
                release: () => {
                    if (this.interactPrompt !== prompt) return;
                    this.promptStack?.remove(prompt);
                    this.promptStack = undefined;
                    this.interactPrompt = undefined;
                    this.nearestTarget = null;
                },
            });
            this.mountChatLayer();
            this.installClickWalk();
            // Presence: peers see us HERE, never as a ghost on another map.
            // The frame's delta keeps the ghosts' glide frame-rate independent.
            const syncPresence = (_time: number, delta: number) => this.syncPresence(delta);
            this.onFrame('update', syncPresence);
            // …and the emotes the walker does by itself: a run in circles
            // spins, two quiet minutes nap (owner 2026-12-19).
            this.mountIdleEmotes();
            // …and the card of whoever was clicked: closed when they leave, re-anchored as they move.
            this.onFrame('postupdate', () => this.syncPeerCard());
            // …and the leader's own row, every frame: the one thing on the map
            // that moves under its own power (W8). A ghost is re-sorted where it
            // is re-positioned, and a keeper stands still except for the ~180ms
            // of a place-swap, which re-sorts it from its own tween — so this
            // handler is the whole of the continuously-moving half.
            const sortWalker = () => this.updateWalkerDepth();
            this.onFrame('update', sortWalker);
            // …and whether this frame's walk is a walk INTO somebody (owner
            // 2026-09-20). Same cadence, same reason: it is a question about the
            // walker, and only the walker moves under its own power.
            const swapKeeper = () => this.updateKeeperSwap();
            this.onFrame('update', swapKeeper);
            // …and, on a map whose track follows the hour (the square's and the
            // camp's night, Evensong's dusk), whether its phase has turned
            // while the player stood here.
            if (placeTrackFollowsHour(this.descriptor)) {
                let checkAt = 0;
                this.onFrame('update', time => {
                    if (time < checkAt) return;
                    checkAt = time + BALANCE.nightMusic.checkMs;
                    this.followHourMusic();
                });
            }

            // A party run start is honoured on every town map (doc 50 §7a.5).
            // Taken before the subclass's ready hook, so it holds the slot by
            // the time anything on this map can be interacted with.
            this.releaseRunStart?.();
            this.releaseRunStart = claimRunStartSlot(this.session, payload =>
                this.onPartyRunStart(payload),
            );

            await this.onDistrictReady();
            if (!alive()) return;
            markDistrictStage(this.scene.key, 'ready');

            await this.outdoorLightingReady();
            if (!alive()) return;
            this.revealAt = performance.now();
            this.cameras.main.setAlpha(1);
            this.cameras.main.fadeIn(400, 0, 0, 0);
            revealed = true;
            markDistrictStage(this.scene.key, 'reveal');
            this.sweepTownTextures();
        } catch (error) {
            if (!(error instanceof SceneLoadCancelled)) throw error;
        } finally {
            if (!revealed) {
                if (currentVisit()) this.clearDistrictAmbience();
                lighting?.destroy();
                if (this.districtLighting === lighting) this.districtLighting = undefined;
            }
        }
    }


    /** No layout, player, presence or party slot exists before this local admission. */
    private async recoverTutorialSkipAtEntry(currentVisit: () => boolean): Promise<boolean> {
        this.releaseRecoveryFailure?.();
        const events = this.events;
        const generation = this.interactionDb.saveGeneration, account = this.interactionAuth.accountVersion;
        const signedIn = this.interactionAuth.isSignedIn();
        let retired = false;
        const retire = () => { retired = true; };
        events.once('shutdown', retire); events.once('destroy', retire);
        const owned = () => !retired && currentVisit() && generation === this.interactionDb.saveGeneration &&
            account === this.interactionAuth.accountVersion && signedIn === this.interactionAuth.isSignedIn();
        const failed = () => {
            if (!owned()) return false;
            const notice = this.dialogService.open(StoryTextDialogComponent, {
                data: { lines: [String(this.trans.instant('story.tutorial.skip.recoveryFailed'))] },
                restoreFocus: false,
            });
            // Return to the real Play retry surface, without staging this map.
            const lifetime: { watcher?: EffectRef } = {};
            const close = () => { retired = true; lifetime.watcher?.destroy(); notice.close(); };
            this.releaseRecoveryFailure = close;
            events.once('shutdown', close); events.once('destroy', close);
            lifetime.watcher = effect(() => { if (!owned()) close(); }, { injector: this.recoveryInjector, manualCleanup: true });
            notice.closed.subscribe(() => {
                lifetime.watcher?.destroy();
                events.off('shutdown', close); events.off('destroy', close);
                if (this.releaseRecoveryFailure === close) this.releaseRecoveryFailure = undefined;
                if (owned()) this.transitionToKey(Scenes.MainMenu);
            });
            return false;
        };
        try {
            const pending = await this.interactionDb.getTutorialSkipSettlement();
            if (!owned()) return false;
            if (!pending) return true;
            const recovered = await this.skipRecovery.recoverPending();
            if (!owned()) return false;
            if (!recovered) return failed();
            if (this.scene.key !== Scenes.Plot && await this.save.getStoryFlag('tutorial-skip-home-pending')) {
                if (!owned()) return false;
                const key = await this.ensureCampScene();
                if (owned()) this.transitionToKey(key, {});
                return false;
            }
            return owned();
        } catch {
            return failed();
        } finally {
            events.off('shutdown', retire); events.off('destroy', retire);
        }
    }

    /**
     * A finished run's bag that was still on its way home when the page
     * closed is brought home before this map reads the bag, offers a parked
     * run or follows a party into one. A failure is reported and tried again
     * at the next entry: that run cannot be resumed meanwhile
     * (`DungeonScene.guardSavedRun`).
     */
    private async finishBagReturnsAtEntry(): Promise<void> {
        try {
            await this.save.finishBagReturns();
        } catch (error) {
            this.crashReports.reportRejection('district/finish-bag-return')(error);
        }
    }

    /**
     * A run left by a reload has its members' held slots put back as it was
     * parked, before this map lets anyone give, take or release, or ends
     * or resumes the run (`parked-hands.ts`). After the bag returns: a run
     * that is over keeps the hands it ended with.
     */
    private async settleParkedHandsAtEntry(): Promise<void> {
        try {
            await this.save.settleParkedHands();
        } catch (error) {
            this.crashReports.reportRejection('district/settle-parked-hands')(error);
        }
    }

    /**
     * A fused Pokémon whose partner left the box is plain again before this
     * map draws it or lets anyone use it (doc 113 §4). Not over a roster that
     * is only part of another device's: the sync asks once the rest is in.
     */
    private async endFalseFusionsAtEntry(): Promise<void> {
        try {
            if (this.rosterRows.whole()) await this.save.endFalseFusions();
        } catch (error) {
            this.crashReports.reportRejection('district/end-false-fusions')(error);
        }
    }

    /** Per-visit state a subclass must clear before anything is staged. */
    protected resetVisitState(): void {}

    /** Bind the current roster identity even when two leaders share a species. */
    protected async applyLeaderAppearance(leader?: PmdRosterEntry): Promise<void> {
        this.leader = leader;
        this.releaseAppearance?.();
        const player = this.player;
        if (!leader) {
            player?.driver?.setAccessories([]);
            this.session.updateLocalStatus({ accessories: '' });
            return;
        }
        // The look's saved nudges (parent #7316) ride on the body and on the
        // wire: `formatAccessoryLook` puts a token after the ids for each worn
        // slot nudged.
        this.releaseAppearance = await this.appearance.bind(this, leader.id, (ids, fit) => {
            player?.driver?.setAccessories(ids, fit);
            this.session.updateLocalStatus({ accessories: formatAccessoryLook(ids, fit) });
        });
    }

    /**
     * The leader is known and nothing of this visit has loaded yet — the one
     * moment a map can sweep the sprite cache (the square does: a run's whole
     * cast is still in it and the square's own is not in yet) or broadcast
     * something read off the leader. Nothing is on screen at this point.
     *
     * `walkerDexId` and `walker` are the body the town draws (the Town look,
     * the leader unless one is set); `leader` is the real one, for anything
     * that is not a look (the seal).
     */
    protected onLeaderResolved(_walkerDexId: string, _walker?: PmdRosterEntry, _leader?: PmdRosterEntry): void {}

    /**
     * The animation set the walker loads (see `sprite-animation-sets`).
     * Undefined takes `HubWorldPlayer`'s own default; the square narrows it to
     * the leader's own moves, because the square is where the Tab menu's move
     * flourish is used and a FULL variant load is ~35 atlases per species.
     */
    protected playerAnimations(leader?: PmdRosterEntry): readonly string[] {
        return animationsForMoves(leader?.moves, HUB_PLAYER_ANIMATIONS);
    }

    /** Whether the mounted map may be adopted. Ordinary districts always admit it. */
    protected districtMapReady(_mounted: MountedDistrictMap): boolean { return true; }

    /**
     * The map is missing or not ready, and this visit stops staging. A
     * subclass may offer a recoverable fallback; `isCurrent` says whether
     * this exact visit is still the scene's own. Without one the build fails
     * out loud: the loading card offers Try again and the main menu, and the
     * error is reported. Settling here instead lifted the card onto a camera
     * still at alpha 0, a black town with its HUD up and nothing said.
     */
    protected async onDistrictUnavailable(isCurrent: () => boolean): Promise<void> {
        if (isCurrent()) throw new Error(`${this.descriptor.key}: the map did not load`);
    }

    /** Props, stations and stores — the player and camera already exist. */
    protected async onDistrictCreate(): Promise<void> {}

    /**
     * This map's points of interest (`district-poi.ts`): props, townsfolk and
     * things to inspect, as rows. Each map lists its own in a file beside its
     * stations and returns them here; `src/testing/poi-placement.ts` is the
     * spec-side judge of where they stand.
     */
    protected districtPois(): readonly DistrictPoi[] {
        return [];
    }

    /**
     * Mount `districtPois()` for this visit. Footprints join the obstacle
     * group, so the walker's existing collider bumps into them; townsfolk
     * stand up the way a sitter does and register as interactables once
     * drawn. See `mountDistrictPois` for the order.
     */
    private async mountPois(alive: () => boolean): Promise<void> {
        const pois = this.districtPois();
        if (pois.length === 0) return;
        if (!this.poiSheets.isReady('objects')) this.poiSheets.initFromCache(this, ['objects']);
        const props = await mountDistrictPois<DistrictInteractableBody>(this, pois, {
            map: this.descriptor.key,
            anchors: this.map.anchors,
            loader: this.poiSheets,
            reducedMotion: prefersReducedMotion(),
            alive,
            addSolid: rect => { this.addSolidRect(rect); },
            addInteractable: (def, body) => this.addInteractable(def, body),
            standNpc: placed => this.standPoiNpc(placed, alive),
        });
        if (alive()) this.poiProps = props;
    }

    /**
     * One solid footprint, as the map's own rect colliders are built: a
     * point of interest's prop, or a building a subclass stands up (the
     * Guild Grounds' Colosseum). It joins the obstacle group, so the
     * walker's existing collider bumps into it and it goes with the visit.
     * A runtime solid must also reach `station-reach.ts` as `extra` in the
     * spec that proves its map is still walkable. Returns the collider (to
     * take it down before the visit ends: a Friend Area's lamp whose sheet
     * failed to load), or undefined with no obstacle group.
     */
    protected addSolidRect(rect: MapRect): Phaser.GameObjects.Rectangle | undefined {
        if (!this.obstacles) return undefined;
        const collider = this.add.rectangle(
            rect.x + rect.w / 2,
            rect.y + rect.h / 2,
            rect.w,
            rect.h,
            0xff0000,
            0,
        );
        this.physics.add.existing(collider, true);
        this.obstacles.add(collider);
        return collider;
    }

    /**
     * One point-of-interest townsfolk: one Idle group like a sitter (they
     * stand; nobody walks them), y-sorted by their feet, no collider. Null
     * when they could not be drawn — silent, the way every townsfolk is.
     */
    private async standPoiNpc(
        placed: PlacedPoiNpc,
        alive: () => boolean,
    ): Promise<DistrictInteractableBody | null> {
        const { npc, x, y } = placed;
        return this.standBody({ x, y }, { spriteId: String(npc.dexNo).padStart(4, '0'), species: npc.species, facing: npc.facing }, alive);
    }

    /**
     * Stand a Pokémon at `at` for this visit, as `standPoiNpc` says. It
     * steps out for a cutscene with the townsfolk; `removeBody` takes it down
     * before the visit ends.
     */
    protected async standBody(
        at: MapPoint,
        who: { spriteId: string; species: string; facing: Direction8 },
        alive: () => boolean,
    ): Promise<DistrictInteractableBody | null> {
        try {
            const manager = await this.pokemonLoader.loadPokemon(this, who.spriteId, who.species, { animations: HUB_STATION_ANIMATIONS });
            if (!manager || !alive()) return null;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(at.x, at.y);
            driver.ensureAnimations();
            driver.setIdle(who.facing);
            sortMonByFeet(sprites.sprite, sprites.shadow);
            // Arriving mid-cutscene, they wait in the wings with the sitters.
            if (this.cutsceneActive) {
                sprites.sprite.setVisible(false);
                sprites.shadow.setVisible(false);
            }
            const body = { ...sprites, driver, facing: who.facing };
            this.poiNpcs.push(body);
            return body;
        } catch {
            return null;
        }
    }

    /** Take a `standBody` body down mid-visit. */
    protected removeBody(body: DistrictInteractableBody): void {
        this.poiNpcs = this.poiNpcs.filter(other => other !== body);
        body.sprite.destroy();
        body.shadow.destroy();
    }

    /** Input handlers and extra update listeners, just before the fade-in. */
    protected async onDistrictReady(): Promise<void> {}

    /** The raw Tiled JSON, as `load.tilemapTiledJSON` left it in the cache. */
    private mapJson(): TiledMapJson | undefined {
        const entry = this.cache.tilemap.get(districtCacheKey(this.descriptor)) as
            | { data?: TiledMapJson }
            | undefined;
        return entry?.data;
    }

    /** Take the mounted map's numbers, then let the subclass read its own. */
    private adoptMap(mounted: MountedDistrictMap): void {
        this.map = mounted.data;
        this.worldArt = mounted.art;
        this.obstacles = mounted.obstacles;
        this.exitRects = mounted.exits;
        this.spawnPoint = mounted.spawn;
        this.anchorStations(mounted.data);
        this.cutCounterFronts();
        this.onMapRead(mounted.data);
    }

    /** The painting frame a station's counter front is drawn from (`DistrictStationDef.behindCounter`). */
    private counterFrontFrame(station: DistrictStationDef): string {
        return `district:${districtCacheKey(this.descriptor)}:counter-front:${station.key}`;
    }

    /**
     * Cut each painted counter a keeper stands behind out of the painting,
     * BEFORE the lighting bakes the painting's dusk twin (the twin copies the
     * painting's frames when it is baked, as the square's bridge cuts are).
     */
    private cutCounterFronts(): void {
        const painting = this.worldArt?.below?.texture;
        if (!painting) return;
        for (const station of this.districtStations()) {
            if (station.behindCounter) addPaintingFrame(painting, this.counterFrontFrame(station), station.behindCounter.front);
        }
    }

    /**
     * The counter, drawn again over its keeper: the painting's own pixels,
     * at the counter's own bottom edge in the y-sort, lit as the painting is.
     */
    private mountCounterFront(station: DistrictStationDef): void {
        const counter = station.behindCounter;
        if (!counter) return;
        const painting = this.worldArt?.below;
        if (!painting || !painting.texture.has(this.counterFrontFrame(station))) return;
        const { x, y, h } = counter.front;
        const front = this.add.image(x, y, painting.texture.key, this.counterFrontFrame(station))
            .setOrigin(0, 0)
            .setDepth(districtPropDepth(y + h))
            .setName(`counter-front:${station.key}`);
        this.registerLightingArt({ sprite: front, kind: 'surface' });
    }

    /** Anchors this map's own features (the plot's door/sign/pond points). */
    protected onMapRead(_map: DistrictMapData): void {}

    // ─── the player ───

    /**
     * (Re)attach the player↔obstacles collider. The leader sprite can be
     * rebuilt under us (a leader swap, an evolution), and the collider holds
     * the OLD sprite object.
     */
    protected attachPlayerCollider(): void {
        // Cleared BEFORE the destroy, and the destroy guarded on the collider
        // still belonging to a world. Phaser's `Collider.destroy()` calls
        // `this.world.removeCollider(this)` and then nulls `world`, so a second
        // destroy — or one after the physics world was torn down — dereferences
        // null and takes the scene down with it. That is a whole class of bug
        // rather than one call site, so it is refused here rather than policed
        // at each caller.
        const stale = this.playerCollider;
        this.playerCollider = undefined;
        releaseCollider(stale);
        if (!this.player?.sprite || !this.obstacles) return;
        this.playerCollider = this.physics.add.collider(this.player.sprite, this.obstacles);
    }

    /**
     * Everything that references the walking sprite, re-pointed at a rebuilt
     * one: the collider, the exit overlaps and the camera follow.
     */
    protected reattachToPlayerSprite(): void {
        this.attachPlayerCollider();
        this.attachExitOverlaps();
        if (this.player?.sprite) refollowWalker(this.cameras.main, this.player.sprite);
    }

    /**
     * Back on the spawn a first arrival stands on, facing the way it faces
     * (`BaseScene.returnToDebugHub`, for a shared e2e page).
     *
     * `Body.reset` rather than a sprite move: it also drops the velocity, and
     * the body's own `preUpdate` re-derives the feet box from the sprite next
     * frame (`walker-body.ts`). The camera is put there too, because a fresh
     * arrival's is.
     */
    protected override standOnDebugSpawn(): void {
        const sprite = this.player?.sprite;
        const body = sprite?.body as Phaser.Physics.Arcade.Body | undefined;
        if (!body || !this.map) return;
        const { spawn, facing } = arrivalPoint(this.descriptor, this.map);
        body.reset(spawn.x, spawn.y);
        this.player.face(facing);
        this.cameras.main.centerOn(spawn.x, spawn.y);
    }

    /**
     * Y-sort the leader against the map, every frame (W1 for the square's
     * flowers, W8 for everything with feet).
     *
     * Unconditional, and that is the change W8 made here: the square used to
     * hold this until its first flower bed had loaded, on the reasoning that
     * with no scenery up there was nothing to sort against. There is now —
     * every Pokémon on the map is in this band — so a leader left on
     * `PMDAnimationDriver`'s own depth of 10 is behind the keeper they are
     * standing in front of for as long as an atlas takes to arrive.
     *
     * The plot overrides this: its yard sorts relative to the YARD's origin,
     * not the map's, and it has its own handler for that.
     */
    protected updateWalkerDepth(): void {
        const sprite = this.player?.sprite;
        if (!sprite) return;
        const depth = monDepth(sprite);
        if (sprite.depth !== depth) sprite.setDepth(depth);
        const shadow = this.player.shadow;
        if (shadow && shadow.depth !== depth - SHADOW_DEPTH_GAP) {
            shadow.setDepth(depth - SHADOW_DEPTH_GAP);
        }
    }

    // ─── trading places with a keeper (owner 2026-09-20) ───

    /**
     * Walk into a station keeper and the two step past each other.
     *
     * Runs on `update`, next to the walker's own y-sort, because it is the
     * same shape of question: something about the walker, every frame, on
     * every outdoor map. The gate is deliberately the same one the `[E]`
     * prompt uses (`isUiCaptured`) plus the two this scene owns — a swap
     * during a cutscene would fight the director for the walker's position,
     * and a swap while a dialog is open would move the counter you are
     * talking to out from under you.
     *
     * Works on keyboard, gamepad and touch without knowing which is which:
     * the decision reads the walker's Arcade VELOCITY, which is where all
     * three devices have already met (`HubWorldPlayer.update`).
     */
    protected updateKeeperSwap(): void {
        if (this.keeperSwapping || this.swappableKeepers.size === 0) return;
        if (this.dialogBusy || this.cutsceneActive || this.departing) return;
        if (this.isUiCaptured()) return;
        const sprite = this.player?.sprite;
        const body = sprite?.body as Phaser.Physics.Arcade.Body | undefined;
        if (!sprite || !body) return;
        const candidates: { key: string; point: MapPoint }[] = [];
        for (const key of this.swappableKeepers) {
            const point = this.stationPoints.get(key);
            if (point) candidates.push({ key, point });
        }
        const swap = resolveKeeperSwap(
            { x: sprite.x, y: sprite.y },
            { x: body.velocity.x, y: body.velocity.y },
            candidates,
            BALANCE.keeperSwapMinDot,
        );
        if (swap) this.runKeeperSwap(swap);
    }

    /**
     * Carry out an exchange `resolveKeeperSwap` has already decided.
     *
     * The two positions are exchanged in ONE step, before either sprite
     * moves: the walker's destination and the keeper's are both read off the
     * decision, and `stationPoints` — which is what the walk-up prompt, the
     * chatter layer and `__pmdTestApi.districtStations()` all treat as where
     * this station IS — is re-anchored to the keeper's new spot immediately.
     * There is no frame in which both occupy one point, and none in which the
     * town disagrees with itself about where the keeper is standing.
     *
     * The tweens are only the art catching up with that decision.
     */
    private runKeeperSwap(swap: KeeperSwap): void {
        const npc = this.stationNpcs.get(swap.key);
        const player = this.player;
        const sprite = player?.sprite;
        if (!npc || !player || !sprite) return;

        this.keeperSwapping = true;
        this.stationPoints.set(swap.key, { ...swap.keeperTo });
        // The walker is physics-driven, so its velocity has to go before the
        // tween owns its position — otherwise Arcade keeps integrating and
        // the two fight for the same transform.
        (sprite.body as Phaser.Physics.Arcade.Body | undefined)?.setVelocity(0, 0);
        player.inputLocked = true;

        const stepping = deltaToDir(swap.walkerTo.x - sprite.x, swap.walkerTo.y - sprite.y);
        player.face(stepping);
        // The keeper steps the other way, and faces that way while doing it:
        // two bodies going round each other, not one sliding through.
        const aside = deltaToDir(swap.keeperTo.x - npc.sprite.x, swap.keeperTo.y - npc.sprite.y);
        npc.driver?.setIdle(aside);

        const duration = BALANCE.keeperSwapMs;
        this.tweens.add({
            targets: sprite,
            x: swap.walkerTo.x,
            y: swap.walkerTo.y,
            duration,
            onComplete: () => {
                this.keeperSwapping = false;
                // A cutscene that started mid-step owns the walker now; only
                // the lock this swap took is the one it may give back.
                if (!this.cutsceneActive) player.inputLocked = false;
            },
        });
        this.tweens.add({
            targets: [npc.sprite, npc.shadow],
            x: swap.keeperTo.x,
            y: swap.keeperTo.y,
            duration,
            // The keeper is the one thing on an outdoor map that normally
            // never moves, so its row is set once at creation. While it IS
            // moving it has to be re-sorted like anything else with feet.
            onUpdate: () => sortMonByFeet(npc.sprite, npc.shadow),
            onComplete: () => sortMonByFeet(npc.sprite, npc.shadow),
        });
    }

    /**
     * Wait for the walker's own load, for as long as it takes.
     *
     * This polled `player.sprite` for five seconds and then threw. The load
     * is a manifest, an AnimData file and an atlas off the CDN, so on a slow
     * connection (or a loaded CI runner) the bound ran out first, `onCreate`
     * rejected with the camera still at alpha 0, and the map stayed black
     * with the walker arriving a moment later into a scene nobody finished
     * building. `HubWorldPlayer.ready` settles on the load itself: built,
     * retired by a shutdown, or failed with the loader's own error.
     *
     * A retired walker is this visit's end, not a failure, so `alive` (the
     * visit's own check, not just `scene.isActive()`) decides. A restart
     * while the walker loads (a reset's `rebuildDebugScene`, the plot's
     * `restageForTerrain`) retires the old visit's walker with no sprite and
     * leaves the scene active for the NEW visit. Asked of the scene alone,
     * the old visit threw here: its rejection failed the new visit's curtain
     * (`BaseScene.create`, `sceneLoading.fail`) and rejected the e2e reset
     * waiting on it ("PlotScene player sprite failed to initialize",
     * operator 2026-11-29).
     */
    protected async waitForPlayerInitialization(alive: () => boolean): Promise<void> {
        const player = this.player;
        await player?.ready;
        if (!player?.sprite && alive()) {
            throw new Error(`${this.descriptor.key} player sprite failed to initialize`);
        }
    }

    /**
     * This map's veto over the Tab / START menu (`HubMenuService`).
     *
     * The same two reasons a station walk-up is refused: a scripted scene
     * owns input, or a dialog of ours is mid-flight. Deliberately NOT
     * `isUiCaptured()` — that one already answers "the menu is open", which
     * would make this say no to the menu it is open for. A subclass with an
     * overlay of its own ANDs it on here (the plot's placement editor).
     */
    protected hubMenuAllowed(): boolean {
        return this.acceptsInput && !this.cutsceneActive && !this.dialogBusy && !this.worldMap.isOpen();
    }

    /** The shared input gate; a subclass ORs its own overlays onto it. */
    protected isUiCaptured(): boolean {
        // A map still loading (or already leaving) takes no input: the
        // walker stands, and no prompt, keeper swap or click walk acts on a
        // map whose colliders, exits and keepers are still arriving (owner
        // 2026-12-06, dec7: "ignore input until the new one is ready").
        return !this.acceptsInput || this.dialogService.hasOpenDialogs() || this.hubMenu.open() ||
            this.worldMap.isOpen() || this.cutsceneActive || this.chatCapture.inputCaptured() ||
            // A player card up is modal for the map, wherever focus is
            // (owner 2026-12-06). A scene double built from the prototype
            // has no injected card.
            this.playerCard?.capturesInput() === true;
    }

    /**
     * What holds the walker still right now, for the bug report; none when it
     * may walk. A dialog is not named: the report's own form is one, and no
     * way into the form opens over another.
     */
    inputHolds(): readonly InputHold[] {
        const holds: InputHold[] = [];
        if (this.chatCapture.inputCaptured()) holds.push('chat');
        if (this.hubMenu.open()) holds.push('menu');
        if (this.worldMap.isOpen()) holds.push('map');
        if (this.playerCard?.capturesInput() === true) holds.push('card');
        if (this.cutsceneActive) holds.push('story');
        if (this.departing || this.handingOff) holds.push('leave');
        else if (!this.acceptsInput) holds.push('load');
        if (this.player?.inputLocked && !this.cutsceneActive && !this.departing) holds.push('lock');
        if (this.player?.facingInPlace) holds.push('turn');
        if (holds.length === 0 && this.isUiCaptured() && !this.dialogService.hasOpenDialogs()) holds.push('other');
        return holds;
    }

    // ─── the stations (doc 32 §3) ───

    /**
     * The counters this map mounts, as data. A district states its table and
     * `openStation` handlers; everything below — the anchors, the labels, the
     * keepers, the forgotten rendering, the prompt and the `[E]` — is the
     * same on every map, which is why the Landing (H3) added three stations
     * and no second copy of any of it.
     */
    protected districtStations(): readonly DistrictStationDef[] {
        return [];
    }

    /**
     * Anchor every station to the map's "Stations" layer.
     *
     * The painted districts ship their interactables ON the map, so a point
     * that is missing there is a converter regression, not a design choice —
     * say so rather than drift silently. The square ships no such layer at
     * all (`stationsOnMap: false`), so its table IS the source and the
     * fallback is the normal path, not a warning eleven times a visit.
     */
    private anchorStations(map: DistrictMapData): void {
        const expectAnchors = this.descriptor.stationsOnMap !== false;
        for (const station of this.districtStations()) {
            const anchor = map.anchors.get(station.anchor);
            if (!anchor && expectAnchors) {
                console.warn(
                    `[District] ${this.descriptor.key}: ${this.descriptor.mapJson} has no ` +
                        `'${station.anchor}' point — station '${station.key}' falls back to ` +
                        `(${station.x},${station.y})`,
                );
            }
            this.stationPoints.set(station.key, anchor ?? { x: station.x, y: station.y });
        }
    }

    /** Live position of a station (the yard's tables, the pond's bank). */
    protected stationPoint(station: DistrictStationDef): MapPoint {
        return this.stationPoints.get(station.key) ?? { x: station.x, y: station.y };
    }

    /** Live position of any station by key, or null — cutscene anchors. */
    protected stationAt(key: string): MapPoint | null {
        const point = this.stationPoints.get(key);
        return point ? { ...point } : null;
    }

    /**
     * Is this station's gate shut right now? A forgotten place states that in
     * WORDS in its walk-up prompt or dialog as well as by colour (WCAG 1.4.1).
     */
    protected stationForgotten(_station: DistrictStationDef): boolean {
        return false;
    }

    /** The station name used by the keyboard/gamepad interaction prompt. */
    protected stationPromptLabel(station: DistrictStationDef): string {
        if (station.label !== undefined) return station.label;
        return station.labelKey ? this.storyText(station.labelKey) : '';
    }

    /** Extra art for one station (the Play Yard's table stand-ins). */
    protected decorateStation(_station: DistrictStationDef, _point: MapPoint): void {}

    /**
     * Stage the map's counters: props, and a keeper for the ones that have
     * one. A station whose gate is shut renders the way it did in the square
     * — `hidden` (no keeper, the closed dojo) or `gray` (the keeper tinted
     * out, the sleeping pond), declared per row rather than branched on here.
     */
    protected async createStations(): Promise<void> {
        // Every counter is staged AT ONCE, not one after another. Each one is
        // a CDN sprite sheet (a keeper, a sitter, or both), and the map sits
        // at camera alpha 0 — no chat layer, no presence, no `[E]` — until
        // the last of them settles. Awaited in a row, the Guild Grounds'
        // twelve sheets (nine keepers, three sitters) cost their SUM: 6–8s
        // on CI's 2-core runner between walker control and joining the room
        // (run 39651760110). Together they cost the slowest one.
        //
        // Nothing here depends on its neighbour: `createStation` runs its
        // synchronous half (point, decoration) in row order before its first
        // await, every sprite sorts by its own feet (W8) rather than by when
        // it arrived, and a keeper's or a sitter's failure is already caught
        // inside — so one sheet that never comes cannot hold the rest. A
        // station that THROWS (a decoration bug, not a sprite) still fails
        // the visit, as it did, but only after its neighbours have settled.
        const staged = await Promise.allSettled(this.districtStations().map(station => this.createStation(station)));
        const failed = staged.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
    }

    /**
     * Stage ONE counter. Factored out of `createStations` for the square's
     * daily visitor (doc 20 §8), which cannot exist until the day has
     * resolved — it arrives a network round-trip after the map is built and
     * has to be staged exactly the way every other station was.
     */
    protected async createStation(station: DistrictStationDef): Promise<void> {
        const point = this.stationPoint(station);
        // Runtime-added stations (the visitor) were never anchored, so record
        // the point here — `__pmdTestApi.districtStations()` reads this map,
        // and a station missing from it reads as absent.
        this.stationPoints.set(station.key, point);
        const forgotten = this.stationForgotten(station);

        this.decorateStation(station, point);
        this.mountCounterFront(station);

        // A shut gate that renders `hidden` draws no cast at all — the
        // keeper the square's closed dojo never had, and a sitter with it.
        const castHidden = forgotten && (station.forgottenAs ?? 'hidden') === 'hidden';
        if (castHidden) return;
        // The sitter and the keeper are two separate sheets with nothing in
        // common but the row: fetched together, like the rows themselves.
        await Promise.all([
            this.createStationSitter(station, point),
            this.createStationKeeper(station, point, forgotten),
        ]);
    }

    /**
     * Put a different keeper behind a counter mid-visit (doc 70 A3-3a: the
     * party post changes hands in the middle of a square scene). The row is
     * the caller's to have changed; this takes the old keeper off and stages
     * the row's new one the way `createStation` would have.
     */
    protected async restageStationKeeper(station: DistrictStationDef): Promise<void> {
        const old = this.stationNpcs.get(station.key);
        if (old) {
            old.sprite.destroy();
            old.shadow.destroy();
            this.stationNpcs.delete(station.key);
        }
        this.swappableKeepers.delete(station.key);
        await this.createStationKeeper(station, this.stationPoint(station), this.stationForgotten(station));
    }

    /** The counter's keeper, if the row names one — silent on failure. */
    protected async createStationKeeper(station: DistrictStationDef, point: MapPoint, forgotten: boolean): Promise<void> {
        if (!station.npcId) return;
        const currentVisit = this.lightingVisit.current();
        try {
            // Counter NPCs only idle — one atlas group, not the ~35 a full
            // variant load would fetch and not the Walk they never play.
            // A species whose dump has no Idle gets Walk INSTEAD
            // (`ANIMATION_FALLBACKS`), so it is one group either way.
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                station.npcId,
                station.npcName ?? station.key,
                // A fixed coat (the purple TM Kecleon) is its own manager:
                // managers are cached per species+coat, and switching a shared
                // one to draw a second coat raced the brother at the next
                // counter — one of the two Kecleons came up wrong or blank
                // whenever their loads overlapped (owner report 2026-10-04).
                { animations: station.keeperAnimations ?? HUB_STATION_ANIMATIONS, shiny: station.shiny, variantId: station.npcVariant },
            );
            if (!manager || !currentVisit() || !this.scene.isActive()) return;
            const driver = new PMDAnimationDriver(this, manager);
            // Behind a painted counter: up the map, the counter cut over them (`mountCounterFront`).
            const sprites = driver.initSprites(point.x, point.y + (station.behindCounter?.keeperDy ?? 0));
            driver.ensureAnimations();
            driver.setIdle('down');
            // A keeper stands on the map like anything else with feet (W8):
            // south of them you are in front, north of them you are behind.
            // Pinned flat at 40 it was "behind" from every side, including
            // from the square of grass the walk-up prompt asks you to stand on.
            sortMonByFeet(sprites.sprite, sprites.shadow);
            if (forgotten) {
                setPokemonBaseTint(sprites.sprite, FORGOTTEN_TINT);
                sprites.sprite.setAlpha(0.85);
            }
            this.stationNpcs.set(station.key, { ...sprites, driver });
            // A keeper standing on ground the player walks over trades places
            // with them rather than being walked through (`keeper-swap.ts`).
            if (station.swappable) this.swappableKeepers.add(station.key);
        } catch {
            /* the keeper's sprite is flavor — the station still works */
        }
    }

    /**
     * Sit this station's sitter down, if it declares one (`StationSitter`).
     *
     * Scenery that happens to be a species: one Idle group like every other
     * body that only stands (a PMD sheet has no Sit, and `setIdle` falls back
     * to Walk on a variant that lacks even Idle), y-sorted by its feet like
     * everything else standing on an outdoor map (W8) so the board it is
     * drawn against sorts the way a townsfolk beside it already does.
     *
     * What it deliberately is NOT: it takes no collider, claims no walk-up
     * prompt of the TABLE's and joins neither `swappableKeepers` nor the
     * chatter cast. (A sitter whose row declares `talk` does take a prompt of
     * its own, at its seat — an interactable, see `sitterInteractable` — and
     * the nearer of it and the table wins.) So it
     * cannot be walked into, cannot be shoved out of its chair, and cannot
     * stand between the player and the tile the table's `[E]` is asking them
     * to stand on — the sitter is beside the board, and the approach is the
     * same geometry `district-station-reach.spec.ts` already floods.
     *
     * Silent on failure, the way a keeper's sprite is: a table nobody could
     * load a Chatot for is a table, not a broken station.
     *
     * Staged WITH the station rather than with the set dressing, and awaited
     * like the keeper beside it, because that is what it is: the row says who
     * is at this counter, and one body per row arrives before the map fades
     * in. The map's own 29 townsfolk are the un-awaited ones — they are the
     * town being busy, and nobody notices which second they turn up. These
     * three are the thing the player came to the yard to see.
     */
    private async createStationSitter(station: DistrictStationDef, point: MapPoint): Promise<void> {
        const currentVisit = this.lightingVisit.current();
        const sitter = station.sitter;
        const seat = stationSitterPoint(station, point);
        if (!sitter || !seat) return;
        try {
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                sitter.npcId,
                sitter.npcName,
                { animations: HUB_STATION_ANIMATIONS },
            );
            if (!manager || !currentVisit() || !this.scene.isActive()) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(seat.x, seat.y);
            driver.ensureAnimations();
            driver.setIdle(seat.facing);
            sortMonByFeet(sprites.sprite, sprites.shadow);
            this.stationSitters.set(station.key, { ...sprites, driver });
            const talk = sitterInteractable(this.descriptor.key, station, seat);
            if (talk) this.addInteractable(talk, { ...sprites, driver, facing: seat.facing });
            // Staged mid-cutscene (the square's daily visitor arrives a
            // round-trip late), this one joins the others in hiding.
            if (this.cutsceneActive) {
                sprites.sprite.setVisible(false);
                sprites.shadow.setVisible(false);
            }
        } catch {
            /* an empty chair is a quieter yard, never an error */
        }
    }

    /**
     * Where a station's sitter sits, and which way — what a cutscene stages
     * its own cast on, so the tableau it plays and the tableau it leaves
     * behind are the same one (the Play Yard's opening, doc 26 §6).
     */
    protected sitterAt(key: string): (MapPoint & { facing: Direction8 }) | null {
        const station = this.districtStations().find(row => row.key === key);
        return station ? stationSitterPoint(station, this.stationPoint(station)) : null;
    }

    /**
     * The tables' permanent sitters step out while a scene stages its own
     * cast — otherwise the Play Yard's opening spawns a second Alakazam into
     * the chair the first one is already in.
     */
    protected setStationSittersVisible(visible: boolean): void {
        // A point of interest's townsfolk step out with them.
        for (const sitter of [...this.stationSitters.values(), ...this.poiNpcs]) {
            sitter.sprite.setVisible(visible);
            sitter.shadow.setVisible(visible);
        }
    }

    /**
     * Re-read every keeper tint that reflects a live condition (the
     * dojo's doors, the pond's water). Called when a dialog closes: a station
     * visit can be the very thing that opens the gate next door.
     */
    protected refreshStationTints(): void {
        for (const station of this.districtStations()) {
            const forgotten = this.stationForgotten(station);
            const npc = this.stationNpcs.get(station.key);
            if (!npc) continue;
            setPokemonBaseTint(npc.sprite, forgotten ? FORGOTTEN_TINT : 0xffffff);
            npc.sprite.setAlpha(forgotten ? 0.85 : 1);
        }
    }

    /**
     * Open a station without the walk (`__pmdTestApi.openDistrictStation`) —
     * the district's `openHubStation`. Runs the REAL handler, gates and all.
     */
    openDebugStation(key: string): Promise<void> {
        const exitName = exitNameOfPromptKey(key);
        if (exitName !== null) {
            this.leaveBy(exitName);
            return Promise.resolve();
        }
        if (isInteractableKey(key)) return this.interactWith(key).then(() => undefined);
        const peerId = peerIdOfPromptKey(key);
        if (peerId !== null) {
            this.openPeerCard(peerId);
            return Promise.resolve();
        }
        return this.openStation(key);
    }

    /** What walking up and pressing E does here. */
    protected async openStation(_key: string): Promise<void> {}

    /**
     * `[E]`, Space or the pad's X: the walk-up in reach, else (nothing in
     * reach, and the walker standing still) the player's own card. Standing
     * still, so a press on the way up to a keeper, a moment before they are
     * in reach, never pops the card up instead.
     */
    protected interactWithNearestStation(): void {
        if (this.nearestTarget) {
            this.useWalkUp(this.nearestTarget);
            return;
        }
        if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return;
        if (this.player?.isMoving) return;
        this.openOwnCard('key');
    }

    /**
     * A click or a tap on the prompt's words: what its key does. A map
     * whose key does more than the base walk-up (the plot's `interact`)
     * says so here.
     */
    protected pressPrompt(): void {
        if (!this.interactPrompt?.visible || !this.nearestTarget) return;
        this.useWalkUp(this.nearestTarget);
    }

    // ─── the walk-up markers (owner 2026-12-02, `walk-up-prompt.ts`) ───

    /** The `!` over whatever this map has waiting to be talked to (`promptMarkerKeys`). */
    private promptMarkers?: WalkUpMarkers;

    /**
     * The walk-up keys with something waiting: a story scene that only
     * starts when the player talks to them. Each gets a gold `!` over it, on
     * screen from as far as the camera shows it, so the player can find who
     * to talk to before they are in reach. None by default.
     */
    protected promptMarkerKeys(): readonly string[] {
        return [];
    }

    private mountPromptMarkers(): void {
        this.promptMarkers?.destroy();
        const markers = new WalkUpMarkers(
            () => makeWalkUpMarkerLabel(
                makeWorldTextReadable(this.addDistrictText(0, 0, WALK_UP_MARKER.text, 14, { ...WALK_UP_MARKER.style })),
                this.promptDepth,
            ),
            () => this.effectiveReducedMotion(),
        );
        this.promptMarkers = markers;
        this.onFrame('postupdate', () => {
            if (this.promptMarkers !== markers) return;
            markers.draw(this.promptMarkerSpots());
        });
        // Its labels are this visit's display list, which the shutdown
        // sweeps; the next visit's create builds a new set.
    }

    /** Where the markers stand this frame: over each waiting body's head, never while a scene or a card owns the screen. */
    private promptMarkerSpots(): WalkUpSpot[] {
        if (this.cutsceneActive || this.playerCard.isOpen() || this.isUiCaptured()) return [];
        const spots: WalkUpSpot[] = [];
        for (const key of this.promptMarkerKeys()) {
            // The prompt stands where its marker would.
            if (key === this.nearestTarget && this.interactPrompt?.visible) continue;
            const sprite = (this.stationNpcs.get(key) ?? this.interactables.bodyOf(key))?.sprite;
            if (!sprite?.visible) continue;
            spots.push({ key, x: sprite.x, y: sprite.y, label: '', headPx: sprite.displayHeight * sprite.originY });
        }
        return spots;
    }

    /**
     * Do what `[E]` does at the walk-up `key`: the prompt's press, and a
     * click walk's arrival (`onClickWalkEnd`). Gated the same for both.
     */
    protected useWalkUp(key: string): void {
        if (this.dialogBusy || this.cutsceneActive) return;
        if (this.isUiCaptured()) return;
        // An exit's prompt leaves by it, exactly as walking into it would
        // (`leaveBy`): the same gates, the same fade.
        const exitName = exitNameOfPromptKey(key);
        if (exitName !== null) {
            this.leaveBy(exitName);
            return;
        }
        // An interactable's key is namespaced (`npc:` / `poi:`), so it is
        // routed here and never reaches a subclass's `openStation`.
        if (isInteractableKey(key)) {
            void this.interactWith(key);
            return;
        }
        // A peer's key opens their card, and never reaches `openStation` either.
        const peerId = peerIdOfPromptKey(key);
        if (peerId !== null) {
            this.openPeerCard(peerId);
            return;
        }
        void this.openStation(key);
    }

    // ─── interactables (district-interactables.ts) ───

    /**
     * Put a townsfolk or a point of interest on this map for this visit.
     * `body` is its sprite, when it has one: the prompt hangs over it, a
     * talk turns it to face the leader, an emote plays on it.
     */
    protected addInteractable(def: DistrictInteractable, body?: DistrictInteractableBody): void {
        this.interactables.add(def, body);
    }

    /** Drop every interactable, and any emote bubble still up over one. */
    protected clearInteractables(): void {
        this.interactables.clear();
        this.interactableBubbles?.destroyAll();
    }

    /**
     * Press `[E]` at an interactable. Gated exactly as a station walk-up is
     * (`dialogBusy`, `cutsceneActive`, `isUiCaptured()`), and checked again
     * inside the runner, so the debug path cannot open one over a dialog.
     */
    protected interactWith(key: string): Promise<boolean> {
        return runInteractable(this.interactables, key, this.interactableHost(key));
    }

    private interactableHost(key: string): InteractableHost {
        const visit = this.debugLifecycleVisit;
        const registry = this.interactables;
        const generation = this.interactionDb.saveGeneration;
        const account = this.interactionAuth.accountVersion;
        const token = {};
        const body = registry.bodyOf(key);
        const currentVisit = () => this.scene.isActive() && this.debugLifecycleVisit === visit &&
            this.interactables === registry && this.interactableOwner === token;
        const current = () => currentVisit() && this.interactionDb.saveGeneration === generation &&
            this.interactionAuth.accountVersion === account && registry.bodyOf(key) === body && (!body || body.sprite.active);
        return {
            ownsInteraction: () => currentVisit,
            ownsResult: () => current,
            recordChoice: async (id, value, owned) =>
                (await this.interactionDb.withSaveMutation(generation, owned,
                    saveOwned => this.storyState.setChoiceOwned(id, value, () => owned() && saveOwned()))) === true,
            blocked: () => this.dialogBusy || this.cutsceneActive || this.isUiCaptured(),
            hasStation: key =>
                this.stationPoints.has(key) ||
                this.districtStations().some(station => station.key === key),
            openStation: key => this.openStation(key),
            day: () => this.interactableClock.gameDay(),
            setBusy: busy => {
                if (busy) this.interactableOwner = token;
                if (this.interactableOwner !== token) return;
                this.dialogBusy = busy;
                if (!busy) this.interactableOwner = undefined;
            },
            faceLeader: key => {
                const turnBack = this.faceInteractableToLeader(key);
                return turnBack ? () => {
                    if (currentVisit() && registry.bodyOf(key) === body) turnBack();
                } : null;
            },
            say: async (lineKey, talk, firstTalk) => {
                const speaker = talk.speaker;
                const line = (key: string): StoryLine => ({
                    text: this.storyText(key),
                    ...(speaker ? { speaker: { dexNo: speaker.dexNo,
                        name: this.storyState.speciesName(speaker.species), emotion: speaker.emotion ?? 'Normal',
                        ...(speaker.variant ? { variant: speaker.variant } : {}) } } : {}),
                });
                const choice = talk.choice;
                if (choice && lineKey === choice.prompt) {
                    if (firstTalk && choice.legacy) {
                        const old = await this.storyState.getChoice(choice.legacy.id);
                        if (!current()) return {};
                        if (old === choice.legacy.is) {
                            await this.sayStory([line(choice.legacy.line)]);
                            if (!current()) return {};
                        }
                    }
                    if (!current()) return {};
                    return this.sayStory([{ ...line(lineKey), choice: { id: choice.id,
                        options: choice.options.map(option => ({ key: option.key, label: this.storyText(option.label) })) } }]);
                }
                return this.sayStory([
                    {
                        text: this.storyText(lineKey),
                        ...(speaker
                            ? {
                                  speaker: {
                                      dexNo: speaker.dexNo,
                                      name: this.storyState.speciesName(speaker.species),
                                      emotion: speaker.emotion ?? 'Normal',
                                      ...(speaker.variant ? { variant: speaker.variant } : {}),
                                  },
                              }
                            : {}),
                    },
                ]);
            },
            emote: (key, emoteId) => {
                const def = getEmoteDef(emoteId);
                if (!def) return;
                this.interactableEmoteStage().perform(key, def, this.storyText(emoteNameKey(emoteId)));
            },
            openCard: key => this.openInteractableCard(key),
        };
    }

    /** The player card a `card` interactable opens (`openBodyCard`); a map with such a row says whose. */
    protected openInteractableCard(_key: string): boolean {
        return false;
    }

    /** Turn a body to the leader; the returned call turns it back. */
    private faceInteractableToLeader(key: string): (() => void) | null {
        const body = this.interactables.bodyOf(key);
        const leader = this.player?.sprite;
        const driver = body?.driver;
        if (!body || !driver || !leader || !body.sprite.active) return null;
        driver.setIdle(deltaToDir(leader.x - body.sprite.x, leader.y - body.sprite.y));
        return () => {
            // The visit may have ended under the dialog; a destroyed sprite
            // is not turned back.
            if (body.sprite.active) driver.setIdle(body.facing);
        };
    }

    /** Where an interactable's bubble hangs: over its head, or its point. */
    private interactableAnchor(key: string): MapPoint | null {
        const body = this.interactables.bodyOf(key);
        if (body) return body.sprite.visible ? chatBubbleAnchor(body.sprite) : null;
        const def = this.interactables.get(key);
        return def ? { x: def.x, y: def.y } : null;
    }

    /**
     * The scene emote stage an `emote` row plays on (`createSceneEmoteStage`,
     * the hub's and the dungeon's one implementation), with a bubble layer of
     * its own: a townsfolk's emote must not evict the ambient chatter's line.
     * Made on first use, so a map nobody emotes on builds none of it.
     */
    private interactableEmoteStage(): EmoteStage {
        if (this.interactableEmotes) return this.interactableEmotes;
        const reducedMotion = prefersReducedMotion();
        const bubbles = new ChatBubbleManager(
            this,
            (text, iconKey) =>
                createSpeechBubble(this, text, {
                    zoom: this.cameras.main?.zoom ?? this.descriptor.zoom,
                    textSizeWorldPx: 8,
                    depth: 62,
                    maxWidthPx: 130,
                    reducedMotion,
                    ...(iconKey
                        ? { icon: emotePortraitIcon(iconKey) }
                        : {}),
                }),
            key => {
                const sprite = this.interactables.bodyOf(key)?.sprite;
                return sprite?.visible ? overheadStackFor(sprite) : null;
            },
        );
        const emotes = createSceneEmoteStage({
            scene: this,
            bubbles,
            portraits: this.portraits,
            reducedMotion,
            speaker: key => {
                const body = this.interactables.bodyOf(key);
                const driver = body?.driver;
                return {
                    // Idled back to its OWN facing afterwards — the driver
                    // does not report one, and 'down' would turn a sitter
                    // away from its board.
                    driver: driver
                        ? {
                              playNamed: (anim, dir) => driver.playNamed(anim, dir as Direction8),
                              setIdle: dir => driver.setIdle(dir as Direction8),
                              playEmote: (anim, dir, hold) => driver.playEmote(anim, dir as Direction8, hold),
                              endEmote: dir => driver.endEmote(dir as Direction8),
                              hasAnimation: (anim, dir) => driver.hasAnimation(anim, dir as Direction8),
                              preloadAnimations: names => driver.preloadAnimations(names),
                              direction: body.facing,
                          }
                        : null,
                    head: this.interactableAnchor(key),
                    spriteId: driver?.spriteId ?? null,
                    coat: driver?.portraitCoat,
                    hasAnimation: name => driver?.hasAnimationInManifest(name) ?? false,
                };
            },
        });
        const follow = () => bubbles.updatePositions(key => this.interactableAnchor(key));
        this.onFrame('postupdate', follow);
        this.events.once('shutdown', () => {
            bubbles.destroyAll();
            if (this.interactableBubbles === bubbles) {
                this.interactableBubbles = undefined;
                this.interactableEmotes = undefined;
            }
        });
        this.interactableBubbles = bubbles;
        this.interactableEmotes = emotes;
        return emotes;
    }

    /**
     * E / Space / gamepad X open the nearest station, and any UI closing
     * re-reads what the town looks like now. Both are the same on every
     * district with counters on it; a map with none never calls this.
     *
     * Edge-triggered from arrival (`InteractEdge`): a press still held from
     * the scene before — the one that walked out of the Stadium — is not a
     * press here, or a door whose arrival point is in its own radius takes
     * the player straight back in. One rule for every map, set up fresh
     * every visit because this runs from every `onCreate`.
     */
    protected installStationInput(): void {
        const edge = new InteractEdge();
        const onKey = (event?: KeyboardEvent) => {
            if (edge.key(event)) this.interactWithNearestStation();
        };
        this.input.keyboard?.on('keydown-E', onKey);
        this.input.keyboard?.on('keydown-SPACE', onKey);
        // Gamepad X (W3C button 2) = interact, the pad equivalent of E.
        const updatePadInteract = () => {
            if (edge.pad(padButtonPressed(activeGamepad(), LibGamepadButton.X))) {
                this.interactWithNearestStation();
            }
        };
        // A station visit can change rank, party or a story beat — all of
        // them gate chatter, so re-snapshot on the way out.
        let uiWasCaptured = false;
        const updateUiCapture = () => {
            const captured =
                this.dialogService.hasOpenDialogs() || this.hubMenu.open() || this.worldMap.isOpen();
            if (uiWasCaptured && !captured) {
                void this.chatterService.refresh();
                this.onUiClosed();
            }
            uiWasCaptured = captured;
        };
        this.onFrame('update', updatePadInteract);
        this.onFrame('update', updateUiCapture);
    }

    /** Any dialog just closed — re-read whatever it might have changed. */
    protected onUiClosed(): void {
        this.refreshStationTints();
        void this.refreshLeaderSprite();
    }

    /**
     * Re-read the canonical slot-0 row and atomically replace the walker when
     * its species changed. Evolution calls this from `RosterIdentityService`
     * while the Spring dialog is still open; the close path remains the
     * fallback for leader changes made by other town UI.
     */
    protected refreshLeaderSprite(): Promise<void> {
        this.leaderRefreshQueued = true;
        if (this.leaderRefresh) return this.leaderRefresh;
        const refresh = this.drainLeaderRefreshes()
            .catch(this.crashReports.reportRejection('district/leader-sprite-refresh'))
            .finally(() => {
                if (this.leaderRefresh === refresh) this.leaderRefresh = undefined;
                if (this.leaderRefreshQueued && this.scene.isActive()) {
                    void this.refreshLeaderSprite();
                }
            });
        this.leaderRefresh = refresh;
        return refresh;
    }

    private async drainLeaderRefreshes(): Promise<void> {
        while (this.leaderRefreshQueued) {
            this.leaderRefreshQueued = false;
            // A Town look picked or ended at Chansey lands here too.
            const { leader, look } = await this.save.getTownLook();
            if (!look || !this.scene.isActive() || !this.player) return;
            const dexId = String(look.dexNo).padStart(4, '0');
            // A stone given or taken in a dialog repaints the walker here.
            const variant = spriteVariantFor(look, 'held-stone');
            if (
                dexId !== this.player.currentPokemonId ||
                spriteVariantKey(variant) !== this.player.currentCoat
            ) {
                await this.player.switchPokemon(dexId, this.playerAnimations(leader), variant);
                if (!this.scene.isActive() || !this.player?.sprite) return;
                this.reattachToPlayerSprite();
            }
            await this.applyLeaderAppearance(look);
        }
    }

    /**
     * Who can be overheard on this map (doc 20 §5).
     *
     * The cast ids ARE the station keys, so a keeper who moves districts
     * keeps every line they had — the content did not move, only the sprites
     * did. An exchange whose other speaker stayed behind simply stops being
     * eligible on both maps, which is what `chatterMatches` already does for
     * a gated station.
     */
    protected stationChatterHost(): ChatterHost {
        return {
            speakerAt: castId => {
                const npc = this.stationNpcs.get(castId);
                if (!npc || !npc.sprite.visible) return null;
                return chatBubbleAnchor(npc.sprite);
            },
            stackFor: castId => {
                const npc = this.stationNpcs.get(castId);
                return npc?.sprite.visible ? overheadStackFor(npc.sprite) : null;
            },
            castInEarshot: () => castWithinEarshot(this.player?.sprite, this.castSprites()),
            busy: () =>
                this.cutsceneActive ||
                this.dialogBusy ||
                this.dialogService.hasOpenDialogs() ||
                this.hubMenu.open() ||
                this.worldMap.isOpen() ||
                this.chatterBusy(),
            alive: () => this.scene.isActive(),
        };
    }

    /** Map-specific reasons the town should hold its tongue. */
    protected chatterBusy(): boolean {
        return false;
    }

    /** Station sprites keyed by CAST id (a table has no voice). */
    private *castSprites(): Generator<[string, DistrictStationNpc]> {
        for (const station of this.districtStations()) {
            if (!station.cast) continue;
            const npc = this.stationNpcs.get(station.key);
            if (npc) yield [station.cast, npc];
        }
    }

    // ─── the walk-up prompt ───

    /**
     * Walk-up targets on this map: the stations, this visit's interactables
     * and the peers' ghosts, in one list. `updatePrompt` offers the nearest
     * world target in reach, and a peer only when none is even inside the
     * map's radius (`pickWalkUpTarget`).
     */
    protected promptTargets(): DistrictPromptTarget[] {
        return [
            ...this.districtStations().map(station => ({
                key: station.key,
                ...this.stationPoint(station),
                ...(station.promptReachPx !== undefined ? { reachPx: station.promptReachPx } : {}),
            })),
            ...this.interactables.targets(),
            ...this.peerPromptTargets(),
        ];
    }

    /** The prompt text for a target, WITHOUT the `[E]`. */
    protected promptLabel(key: string): string {
        const peerId = peerIdOfPromptKey(key);
        if (peerId !== null) return this.peersHere().find(peer => peer.peerId === peerId)?.name ?? '';
        if (isInteractableKey(key)) {
            const label = this.interactables.get(key)?.label;
            return label
                ? this.storyText(
                      label.key,
                      resolveLabelParams(label, species => this.storyState.speciesName(species)),
                  )
                : '';
        }
        const station = this.districtStations().find(candidate => candidate.key === key);
        return station ? this.stationPromptLabel(station) : '';
    }

    protected interactionPrompt(label: string): string {
        return this.inputDevice.worldPrompt(label, ['E'], [LibGamepadButton.X]);
    }

    protected updatePrompt(): void {
        this.promptAnchor = null;
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt) return;
        // A way out competes like any walk-up, measured to the nearest point
        // of its trigger: nearest wins. Not "stations first": every camp's
        // road sign stands at the mouth of its road home, and a road that
        // always yielded to it would never say where it goes (seen live on
        // the Forest camp, 2026-11-13). The last steps INTO a road are always
        // nearer the road than anything beside it.
        //
        // The map comes before the players on it: a peer has the prompt only
        // when no station, townsfolk, sign or road is in reach. Someone
        // standing on the bulletin board is nearer than the board's point,
        // and by nearest alone they made it unusable (owner 2026-12-02).
        // A peer in reach does not take it from a world walk-up the walker
        // is merely short of either: inside the map's radius the world wins
        // (`pickWalkUpTarget`, owner 2026-12-03). Every key, the pad and the
        // touch deck press what this picks (`interactWithNearestStation`).
        const world: DistrictPromptTarget[] = [];
        const peers: DistrictPromptTarget[] = [];
        for (const target of this.promptTargets()) (peerIdOfPromptKey(target.key) === null ? world : peers).push(target);
        const exit = this.nearestExitTarget(sprite.x, sprite.y);
        if (exit) world.push(exit);
        const nearest = pickWalkUpTarget(sprite.x, sprite.y, BALANCE.walkUpPromptRadiusPx, world, peers);
        this.nearestTarget = nearest?.key ?? null;
        // A player card up hides the prompt: it would draw under the card's
        // text (owner 2026-11-20, '[E] Milotic' behind the card). So does a
        // cutscene, which owns input: its cast can stand where the walker
        // arrived, and the hall's induction (R84) played under "[E] To Guild
        // Grounds" because the team comes in on the door. What is in reach
        // is still worked out, so it comes back the frame either goes (and
        // a screen reader hears the way out then, not over the scene).
        if (nearest && !this.playerCard.isOpen() && !this.cutsceneActive) {
            this.promptAnchor = nearest.onPlayer
                ? null
                : { x: nearest.x, y: nearest.y, ...(nearest.labelLiftPx !== undefined ? { labelLiftPx: nearest.labelLiftPx } : {}) };
            this.interactPrompt.setText(this.interactionPrompt(this.walkUpLabel(nearest.key))).setVisible(true);
        } else {
            this.interactPrompt.setVisible(false);
        }
        this.announceExitPrompt();
        this.followPrompt();
    }

    // ─── click to walk (click-walk.ts, owner 2026-11-20) ───

    /**
     * Whether a click or a tap on this map's canvas walks the leader. A map
     * whose canvas presses already mean something else says no (the plot's
     * editor, the café's chop board).
     */
    protected clickWalkEnabled(): boolean {
        return true;
    }

    /**
     * Every visit: a left or right click (or a tap) on the canvas walks,
     * unless a player card is up, which the press closes instead
     * (`pressCanvas`). Phaser drops a scene's input listeners at its
     * shutdown, so these are this visit's own, as `installStationInput`'s
     * keys are.
     */
    protected installClickWalk(): void {
        this.clickWalk.cancel();
        if (!this.clickWalkEnabled() || !this.player) return;
        this.player.autoWalk = this.clickWalk;
        suppressCanvasContextMenu(this.game?.canvas);
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            if (!isWalkPress(pointer, this.game?.canvas)) return;
            this.pressCanvas(this.pointerWorld(pointer), this.walksGround(pointer));
        });
        this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => this.updateClickCursor(pointer));
    }

    /**
     * A press on the canvas at `at`. With a player card up it closes the
     * card and goes no further: the card is modal for the map, so a press
     * outside it (the card is HTML over the canvas, so a press on it never
     * gets here) is the player dismissing it, never a walk or a second
     * card (owner 2026-12-06). Focus inside the card goes back to the page,
     * where the game reads its keys. Anything else is a click walk
     * (`walksGround`: whether this press may walk to bare ground).
     */
    protected pressCanvas(at: MapPoint, walksGround = true): boolean {
        if (this.playerCard?.isOpen()) {
            // Only a card nothing else is over: a dialog or the menu on top
            // owns the press.
            if (this.dialogBusy || this.cutsceneActive || this.dialogService.hasOpenDialogs() || this.hubMenu.open()) {
                return false;
            }
            this.dismissPlayerCard();
            return true;
        }
        return this.clickWalkTo(at, walksGround);
    }

    /** Whether this pointer walks to bare ground: a finger does, the mouse unless its player turned it off. */
    private walksGround(pointer: Phaser.Input.Pointer): boolean {
        return pressWalksGround(pointer, this.ambienceSettings.mouseWalk());
    }

    /** Take down whatever card is up, focus inside it handed back to the page. */
    private dismissPlayerCard(): void {
        const active = typeof document === 'undefined' ? null : document.activeElement;
        if (active instanceof HTMLElement && active.closest('.player-card')) active.blur();
        this.peerCard = null;
        this.playerCard.close();
    }

    /** Where on the map a pointer is, through the world camera (not whichever camera is on top). */
    private pointerWorld(pointer: Phaser.Input.Pointer): MapPoint {
        const point = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        return { x: point.x, y: point.y };
    }

    /**
     * Whether a click may start a walk now: never while a dialog, the menu,
     * the chat or a story owns input, nor mid-departure, nor once the scene
     * is handing off (`handingOff`: the next scene may already have swept
     * this one's sprite sheets, so nothing here reads a body's drawn box
     * then). Keys and the stick are refused by the same gates
     * (`HubWorldPlayer.update`). The cursor asks this first, so it reads no
     * box either.
     */
    protected clickWalkAllowed(): boolean {
        return this.clickWalkEnabled() && !!this.player?.sprite && !!this.map && !!this.obstacles &&
            !this.player.inputLocked && !this.cutsceneActive && !this.dialogBusy && !this.departing &&
            !this.handingOff && !this.isUiCaptured();
    }

    /**
     * A click at `at` on the map. On a walk-up (a keeper, a townsfolk, a
     * sign, a road): walk up to it, then use it (`onClickWalkEnd`). On bare
     * ground: walk there, round whatever is in the way, or to the nearest
     * spot that can be stood on. Replaces a walk under way. False when the
     * click was refused (`clickWalkAllowed`), or when it is on bare ground
     * or a road and this press does not walk there (`walksGround`).
     */
    protected clickWalkTo(at: MapPoint, walksGround = true): boolean {
        if (!this.clickWalkAllowed()) return false;
        // A keeper, a townsfolk or a sign under the click wins over any
        // walker drawn across it, the player's own included: someone
        // standing at the bulletin board must never make it unusable
        // (owner 2026-12-02, `pickPointerTarget`). A walker with nothing
        // behind it still opens their card: your own walker yours, and a
        // peer's ghost theirs, where they stand, never walked to.
        const pick = pickPointerTarget(at, this.pointerHitTests());
        if (pick?.kind === 'own' && this.openOwnCard('pointer')) return true;
        if (pick?.kind === 'peer' && this.openPeerCard(pick.peerId, 'pointer')) return true;
        const walkUp = pick?.kind === 'walk-up' ? pick.target : null;
        if (!walkUp && !walksGround) return false;
        const ground = this.stageGround();
        const sprite = this.player.sprite;
        if (!ground) return false;
        const from = { x: sprite.x, y: sprite.y };
        // A road's mouth is ground a body can stand on, so a walker in it
        // keeps the click; only bare road walks to the road.
        const target = walkUp ?? this.clickTargetAt(at);
        if (target) {
            this.clickWalk.start(ground, from, target.point, {
                target,
                onEnd: end => this.onClickWalkEnd(target, end),
            });
            this.hideClickMarker();
            return true;
        }
        const goal = this.clickWalk.start(ground, from, at, {
            onEnd: () => this.hideClickMarker(),
            onCancel: () => this.hideClickMarker(),
        });
        this.showClickMarker(goal);
        return true;
    }

    /**
     * The walk-up a click at `at` is on, or null for bare ground. The
     * candidates are this map's prompt targets as they stand (a sprite is
     * hit on its drawn box, a bodiless one near its point); a road is hit
     * on its mouth or its marked path, and only when nothing else is.
     */
    protected clickTargetAt(at: MapPoint): ClickWalkTarget | null {
        const hit = this.walkUpClickTargetAt(at);
        if (hit || !this.exitPromptsShown()) return hit;
        for (const sign of this.exitSignsHere) {
            if (!inRect(at, sign.trigger) && !inRect(at, sign.path)) continue;
            return {
                key: exitPromptKey(sign.name),
                point: exitPromptPoint(sign, at.x, at.y),
                ...(sign.reachPx !== undefined ? { reachPx: sign.reachPx } : {}),
            };
        }
        return null;
    }

    /**
     * The station, townsfolk or sign a click at `at` is on (its drawn box,
     * or near its point when it has no body), or null. No road and no peer:
     * a peer is no walk-up for a click (`peerCardAt` answers for their body),
     * so a click beside a ghost walks there rather than up to them.
     */
    private walkUpClickTargetAt(at: MapPoint): ClickWalkTarget | null {
        const candidates: ClickCandidate[] = this.promptTargets().filter(target => peerIdOfPromptKey(target.key) === null).map(target => {
            const box = this.walkUpBox(target.key) ?? target.clickBox;
            return {
                key: target.key,
                point: { x: target.x, y: target.y },
                box,
                ...(target.reachPx !== undefined ? { reachPx: target.reachPx } : {}),
                // Painted on the map with a reach sized to its art (the
                // square's bulletin board): a click anywhere on that art
                // means it, a walker standing across it or not.
                ...(!box && target.reachPx !== undefined
                    ? { hitRadiusPx: Math.max(BALANCE.clickWalk.targetHitRadiusPx, walkUpReach(target, BALANCE.walkUpPromptRadiusPx)) }
                    : {}),
            };
        });
        return pickClickTarget(at, candidates);
    }

    /** This map's three hit tests, for `pickPointerTarget`: the world's walk-ups, your walker, a peer's ghost. */
    private pointerHitTests(): PointerHitTests<ClickWalkTarget> {
        return {
            walkUpAt: at => this.walkUpClickTargetAt(at),
            ownAt: at => this.ownCardAt(at),
            peerAt: at => this.peerCardAt(at),
        };
    }

    /** The drawn box of a walk-up's body, when it has a visible one. */
    private walkUpBox(key: string): ClickCandidate['box'] {
        const sprite = (this.stationNpcs.get(key) ?? this.interactables.bodyOf(key))?.sprite;
        if (!sprite?.visible || !sprite.active || typeof sprite.getBounds !== 'function') return null;
        const bounds = sprite.getBounds();
        return { left: bounds.x, top: bounds.y, right: bounds.x + bounds.width, bottom: bounds.y + bounds.height };
    }

    /**
     * A click walk to a walk-up is over. In reach of it, and with it still
     * offered from where the walker stands (a prompt a map hides from the
     * wrong side of a wall stays hidden): face it and use it, as `[E]`
     * would. Anything else leaves the walker standing where it stopped.
     */
    protected onClickWalkEnd(target: ClickWalkTarget, end: ClickWalkEnd): void {
        if (end !== 'reached') return;
        const sprite = this.player?.sprite;
        if (!sprite) return;
        const point = this.offeredWalkUpPoint(target.key, sprite);
        if (!point || Math.hypot(point.x - sprite.x, point.y - sprite.y) > walkUpReach(point, BALANCE.walkUpPromptRadiusPx)) return;
        if (point.x !== sprite.x || point.y !== sprite.y) {
            this.player.face(angleToDir8(Math.atan2(point.y - sprite.y, point.x - sprite.x)));
        }
        this.useWalkUp(target.key);
    }

    /** Where the walk-up `key` measures from now, and its own reach, if this map offers it at all. */
    private offeredWalkUpPoint(key: string, at: MapPoint): (MapPoint & { reachPx?: number }) | null {
        const sign = this.exitSignFor(key);
        if (sign) return this.exitPromptsShown() ? { ...exitPromptPoint(sign, at.x, at.y), reachPx: sign.reachPx } : null;
        return this.promptTargets().find(target => target.key === key) ?? null;
    }

    /** The pointing hand over a walk-up, so a player can see it is there to click. */
    private updateClickCursor(pointer: Phaser.Input.Pointer): void {
        // Phaser hears the mouse move on the canvas only, so this is never over the HUD.
        const at = this.pointerWorld(pointer);
        const over = this.clickWalkAllowed() &&
            (pickPointerTarget(at, this.pointerHitTests()) !== null ||
                (this.walksGround(pointer) && this.clickTargetAt(at) !== null));
        if (over === this.clickCursorShown) return;
        this.clickCursorShown = over;
        this.input.setDefaultCursor(over ? 'pointer' : '');
    }

    /** A small ring on the ground where a click walk ends; it pulses unless motion is reduced. */
    private showClickMarker(at: MapPoint): void {
        this.hideClickMarker();
        this.clickMarker = showClickWalkMarker(this, at, {
            depth: DISTRICT_DEPTHS.exitMarker,
            reducedMotion: this.effectiveReducedMotion(),
        });
    }

    private hideClickMarker(): void {
        const marker = this.clickMarker;
        this.clickMarker = undefined;
        hideClickWalkMarker(this, marker);
    }

    // ─── the ways out, as the player sees them (district-exit-signs.ts) ───

    /** Draw this visit's exits: their signs from the rects the overlaps fire on. */
    protected mountExitMarkers(alive: () => boolean): void {
        this.exitMarkers?.destroy();
        this.exitSignsHere = [
            ...exitSigns(this.descriptor.exits, this.exitRects, {
                width: this.map.widthPx,
                height: this.map.heightPx,
            }).filter(sign => this.exitSignShown(sign.name)),
            ...this.moreExitSigns(),
        ];
        this.exitMarkers = new DistrictExitMarkers(this, this.exitSignsHere, {
            reducedMotion: this.effectiveReducedMotion(),
            assetUrl: relative => this.assetService.getAssetUrl(relative),
            alive,
        });
    }

    /**
     * Whether a scene exit in `descriptor.exits` is drawn and prompted as a
     * road (its sign, chevrons and walk-up prompt). An exit that is not still
     * departs when walked into; it is a way out another prompt already names
     * (the square's guild stairs, a station of their own). All are, by default.
     */
    protected exitSignShown(_name: string): boolean {
        return true;
    }

    /**
     * Ways out this map has that are not a scene exit in `descriptor.exits`
     * (the square's Dungeon Gate, which opens a dialog): drawn, prompted and
     * announced like any road. Pressing at one is `useWalkUp`'s, so a map
     * that adds one answers its key there. None by default.
     */
    protected moreExitSigns(): ExitSign[] {
        return [];
    }

    /**
     * Whether this map offers its exits as walk-up prompts right now. A
     * map whose roads are shut for a spell says so here (the café while
     * its kitchen runs); a road shut by a gate still offers itself, and
     * walking or pressing into it says why (`canDepart`).
     */
    protected exitPromptsShown(): boolean {
        return true;
    }

    /** The nearest exit in walk-up reach of (x, y), measured to its trigger; null for none. */
    protected nearestExitTarget(x: number, y: number): DistrictPromptTarget | null {
        if (!this.exitSignsHere.length || !this.exitPromptsShown()) return null;
        return nearestWithin(x, y, BALANCE.walkUpPromptRadiusPx, this.exitSignsHere.map(sign => ({
            key: exitPromptKey(sign.name),
            ...exitPromptPoint(sign, x, y),
            ...(sign.reachPx !== undefined ? { reachPx: sign.reachPx } : {}),
        })));
    }

    /** The sign behind a walk-up key, or undefined when the key is not an exit's. */
    protected exitSignFor(key: string | null | undefined): ExitSign | undefined {
        const name = exitNameOfPromptKey(key);
        return name === null ? undefined : this.exitSignsHere.find(sign => sign.name === name);
    }

    /** A walk-up's words, WITHOUT the key: an exit's own, else the map's `promptLabel`. */
    protected walkUpLabel(key: string): string {
        const sign = this.exitSignFor(key);
        return sign ? this.exitPromptLabel(sign) : this.promptLabel(key);
    }

    /** "To Pokémon Square →": where the road goes and which way, the arrow pointing out. */
    protected exitPromptLabel(sign: ExitSign): string {
        return this.storyText('story.district.exit.prompt', {
            place: this.storyText(sign.placeKey),
            arrow: EXIT_ARROWS[sign.dir],
        });
    }

    /**
     * Say an exit's prompt to a screen reader as it comes into reach — once
     * per approach, never per frame — in words rather than an arrow glyph.
     */
    protected announceExitPrompt(): void {
        const sign = this.interactPrompt?.visible ? this.exitSignFor(this.nearestTarget) : undefined;
        const name = sign?.name ?? null;
        if (name === this.announcedExit) return;
        this.announcedExit = name;
        if (!sign) return;
        void this.exitAnnouncer?.announce(this.exitAnnouncement(sign), 'polite');
    }

    /** What a screen reader hears as an exit comes into reach: where it goes, and which way, in words. */
    protected exitAnnouncement(sign: ExitSign): string {
        return this.storyText('story.district.exit.announce', {
            place: this.storyText(sign.placeKey),
            direction: this.storyText(exitDirectionKey(sign.dir)),
        });
    }

    /**
     * Leave by the exit named `name` from its prompt (E / pad X / the touch
     * deck's button): walking into it does the same. Every gate a walk-in
     * meets still holds — a shut road still says why — but no walking
     * direction is asked for, because pressing is the intent.
     */
    protected leaveBy(name: string): void {
        const exit = this.descriptor.exits[name];
        if (!exit || !this.player?.sprite || !this.mayLeave(name)) return;
        this.depart(exit);
    }

    private followPrompt(): void {
        // A peer walks: their prompt follows their body, over their name label.
        const promptPeer = this.promptAnchor ? peerIdOfPromptKey(this.nearestTarget) : null;
        if (promptPeer !== null) this.promptAnchor = this.peerPromptAnchor(promptPeer) ?? this.promptAnchor;
        const prompt = this.interactPrompt;
        const player = this.player?.sprite;
        const npc = this.promptAnchor && this.nearestTarget
            ? (this.stationNpcs.get(this.nearestTarget) ??
                  this.interactables.bodyOf(this.nearestTarget))?.sprite
            : undefined;
        const entity = this.promptAnchor ? npc : player;
        if (entity && !entity.visible) prompt?.setVisible(false);
        const stack = prompt?.visible && entity?.visible ? overheadStackFor(entity) : undefined;
        if (this.promptStack !== stack && prompt) this.promptStack?.remove(prompt);
        this.promptStack = stack;
        if (!player || !prompt?.visible) return;
        stack?.show(prompt, prompt.displayHeight);
        const at = stack?.position(prompt) ?? promptPosition(this.promptAnchor, player);
        prompt.setPosition(at.x, at.y);
        this.keepOnMap(prompt);
    }

    /** Nudge a world label inside the map, on maps that ask for it. */
    protected keepOnMap(label: Phaser.GameObjects.Text): void {
        // An exit's prompt hangs over the map's very edge (the Landing's road
        // home is its top row), so it is always held on the map.
        if (!this.clampLabelsToMap && !(label === this.interactPrompt && this.exitSignFor(this.nearestTarget))) return;
        keepLabelOnMap(label, this.map.widthPx, this.map.heightPx);
    }

    // ─── the ways out ───

    /** (Re)attach every exit overlap — the leader sprite can be rebuilt. */
    protected attachExitOverlaps(): void {
        for (const overlap of this.exitOverlaps) overlap.destroy();
        this.exitOverlaps = [];
        if (!this.player?.sprite) return;
        for (const [name, rect] of this.exitRects) {
            const exit = this.descriptor.exits[name];
            if (!exit) continue;
            let zone = this.exitZones.find(candidate => candidate.name === name);
            if (!zone) {
                zone = this.add.zone(
                    rect.x + rect.w / 2,
                    rect.y + rect.h / 2,
                    rect.w,
                    rect.h,
                );
                zone.name = name;
                this.physics.add.existing(zone, true);
                this.exitZones.push(zone);
            }
            this.exitOverlaps.push(
                this.physics.add.overlap(this.player.sprite, zone, () =>
                    this.maybeDepart(name, exit),
                ),
            );
        }
    }

    /**
     * Walking INTO an exit departs; standing in it does not. The check is on
     * input INTENT, not body velocity — at a map's edge Arcade zeroes velocity
     * every step, so the body is still even while the player holds the key.
     */
    protected maybeDepart(name: string, exit: DistrictExit): void {
        if (!this.mayLeave(name)) return;
        if (!this.player?.isMoving) return;
        // A click walk leaves only by the road it was sent to: a route that
        // brushes another road's mouth on its way somewhere is not a walk into it.
        if (this.clickWalk.active && this.clickWalk.targetKey !== exitPromptKey(name)) return;
        if (exit.intent && !this.player.direction.includes(exit.intent)) return;
        this.depart(exit);
    }

    /** The gates every way out of a map shares, walked into or pressed. */
    private mayLeave(name: string): boolean {
        if (this.departing || this.dialogBusy || this.cutsceneActive) return false;
        if (!this.canDepart(name)) return false;
        return !this.dialogService.hasOpenDialogs();
    }

    /**
     * Go: lock the walker, play the road's column, fade, hand off — watched
     * from start to finish (`runDeparture`), so a road that fails or hangs
     * gives the map back instead of leaving it black (`giveBackDeparture`).
     */
    private depart(exit: DistrictExit): void {
        void this.leaveFor(exit.to, () => this.departTo(exit), {
            onStart: () => {
                // Stopped ON the trigger, so walking on is the retry when the road is
                // given back. A slow frame's leftover steps carried the walker over
                // the forest camp's 8px strip onto the open bank its 3D view has
                // behind it, where no step outward crosses the strip again.
                this.player.halt();
                this.onDepartureStart();
                // A road out reads as a portal (doc 30 §3.3, A5) — a white column on
                // the leader, under the fade out.
                if (exit.portal) {
                    emitColumn(exit.portal);
                    fadeSpriteForColumn(this, this.player.sprite, exit.portal);
                }
            },
            onGivenBack: () => {
                this.onDepartureGivenBack();
                this.sayRoadStalled();
            },
        });
    }

    /**
     * The one way this map holds its walker to hand over to another scene: a
     * road out, a party follow, a story told elsewhere. Lock, fade, `handOff`,
     * all of it watched (`runDeparture`), so whoever takes the walker cannot
     * forget to give it back: a handoff refused, thrown or never made ends in
     * `giveBackDeparture`, and any other end is the map shutting down.
     * Resolves once it is settled. `fadeMs: 0` leaves the fade to a door's
     * own curtain (`transitionToLazy`).
     */
    protected leaveFor(
        to: string,
        handOff: () => Promise<void> | void,
        { fadeMs = 300, live = () => true, onStart, onGivenBack }: {
            fadeMs?: number;
            /** Is this still the visit that asked? */
            live?: () => boolean;
            /** With the walker held, before the fade. */
            onStart?: () => void;
            onGivenBack?: () => void;
        } = {},
    ): Promise<void> {
        this.departing = true;
        if (this.player) this.player.inputLocked = true;
        onStart?.();
        this.departure?.cancel();
        const departure = runDeparture({
            // The late arrival fade-in can replace this fade-out. Use the same
            // takeover-safe helper as interiors or the exit stays locked forever.
            fade: () => (fadeMs > 0 ? this.fadeOut(fadeMs) : Promise.resolve()),
            handOff,
            live: () => live() && this.scene.isActive(),
            leaving: () => this.handingOff,
            hidden: () => typeof document !== 'undefined' && document.hidden,
            giveBack: (reason, error) => {
                if (this.departure === departure) this.departure = undefined;
                this.giveBackDeparture(to, reason, error);
                if (this.scene.isActive()) onGivenBack?.();
            },
        }, BALANCE.sceneLoading.roadOutLimitMs);
        this.departure = departure;
        return departure.done.then(() => {
            if (this.departure === departure) this.departure = undefined;
        });
    }

    /** The road out in flight (`depart`), until it hands off or gives the map back. */
    private departure?: { readonly done: Promise<void>; cancel(): void };

    /**
     * Hand off to an exit's destination, constructing it first if this visit
     * never came through it (`transitionTo`). A key alone is not enough even
     * for a road HOME: a save that skipped the tutorial reaches its camp
     * straight from the beach or the floor, and the square is not built yet
     * (owner prod 2026-11-28). Nothing once the road was given back
     * (`departing` is clear): a subclass that awaited something first (the
     * camp's 3D view) must not leave late.
     */
    protected departTo(exit: DistrictExit): Promise<void> | void {
        if (!this.departing) return;
        return this.transitionTo(exit.to, { from: exit.spawnOnArrival });
    }

    /** A road out has begun: whatever the map shows over the fade (a HUD button) goes now. */
    protected onDepartureStart(): void {}

    /** A road out failed and the map is the player's again: put back what `onDepartureStart` took down. */
    protected onDepartureGivenBack(): void {}

    /**
     * The way out did not open (`runDeparture`): refused, thrown, or not
     * handed off in time. Fade the map back in and give the walker back. A
     * road also puts the HUD back and says so in one line (`depart`): walking
     * into it again is the retry.
     */
    private giveBackDeparture(to: string, reason: DepartureFailure, error?: unknown): void {
        this.departing = false;
        this.crashReports.captureDegradation('district/road-out', `Road out gave the map back (${reason})`, {
            'road.from': this.scene?.key ?? '', 'road.to': to, 'road.reason': reason,
        });
        if (error !== undefined) this.crashReports.captureException(error, { tags: { where: 'district/road-out' } });
        if (!this.scene.isActive()) return;
        const sprite = this.player?.sprite;
        if (sprite) {
            this.tweens.killTweensOf(sprite);
            sprite.alpha = 1;
        }
        if (this.player) this.player.inputLocked = false;
        this.cameras.main.fadeIn(BALANCE.sceneLoading.fadeInMs, 0, 0, 0);
    }

    /** The latest road given back's line: an earlier one still waiting is not said. */
    private roadStalledLine?: object;

    /**
     * The one line a road given back says. A curtain down for ANOTHER scene
     * (a lazy door's chunk that failed) already says so, with its own Retry
     * and way out. This map's own arrival curtain says nothing about the
     * road: the walker is free from part-way through `onCreate`, before the
     * curtain lifts at its end, and the camp's road home is a step from its
     * spawn. A road refused in that window was given back with no line at
     * all (e2e plot-round-trip, 2026-12-01), so the line waits for this
     * map's curtain to go, as everything a map opens on arrival does.
     */
    private sayRoadStalled(): void {
        const loading = this.sceneLoading;
        const key = this.scene.key;
        const curtain = loading?.curtain();
        if (curtain && curtain.target !== key) return;
        const line = {};
        this.roadStalledLine = line;
        void (loading?.whenClear(key) ?? Promise.resolve())
            .then(() => {
                // Walked into the road again meanwhile, or gone: that road speaks for itself.
                if (line !== this.roadStalledLine || this.departing || !this.scene.isActive()) return;
                return this.sayStory([this.storyText('story.town.road.stalled')]);
            })
            .catch(this.crashReports.reportRejection('district/road-stalled'));
    }

    /**
     * A party member started a run (doc 50 §7a.5). Everywhere but the square
     * this asks Follow / Stay, and Follow walks out to the square carrying the
     * run — the same fade as any road out, and whatever the map was doing
     * ends in its own shutdown. The square overrides it to follow on the spot.
     */
    protected onPartyRunStart(payload: RunStartPayload): void {
        this.runFollow ??= new TownRunFollow({
            dialogs: this.dialogService,
            trans: this.trans,
            // A road out already in flight is a scene already leaving.
            isActive: () => this.scene.isActive() && !this.departing,
            runActive: () => this.run.isActive(),
            dungeonName: dungeonId => this.runDisplayName(dungeonId),
            // `transitionTo`, not the key: the square may not be built yet
            // (a camp reached straight from a tutorial skip).
            leaveToFollow: arrival =>
                void this.leaveFor(Scenes.HubWorld, () => this.transitionTo(Scenes.HubWorld, arrival)),
        });
        void this.runFollow.offer(payload);
    }

    /** A run's name as the player reads it: the pit and the raid are no registry dungeon. */
    protected runDisplayName(dungeonId: string): string {
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        return runDisplayName(dungeonId, week.raid, key => String(this.trans.instant(key)));
    }

    /** Subclass veto: an interior is open, a visit is in flight, a cutscene. */
    protected canDepart(_name: string): boolean {
        return true;
    }

    // ─── turn in place (`face-in-place.ts`) ───

    /**
     * The actions this map binds itself while its walker walks, whose keys
     * and buttons the turn-in-place hold leaves alone (the camp's editor on
     * Ⓨ, its 3D camera's recenter on C). None by default.
     */
    protected faceInPlaceTakenBy(): readonly InputAction[] {
        return [];
    }

    /** The turn-in-place hold this map's walker is armed with: the dungeon's, less `faceInPlaceTakenBy`. */
    protected faceInPlaceRoutes(): FaceInPlaceRoutes {
        const taken = this.faceInPlaceTakenBy();
        return faceInPlaceRoutes(
            taken.flatMap(action => this.inputBindings?.keysFor(action) ?? []),
            taken.flatMap(action => this.inputBindings?.buttonsFor(action) ?? []),
        );
    }

    // ─── fast travel (the town menu's Travel page, `town-travel.ts`) ───

    /**
     * Whether the Tab menu's Travel page can leave from this map. Off by
     * default; the town's own maps (the square, the Guild Grounds, the
     * Landing, the guild hall and the camp) turn it on. A region is out of
     * town, and the café's and the Stadium's ways out are their doors.
     */
    protected townTravelEnabled(): boolean {
        return false;
    }

    /** Subclass veto over fast travel right now (the camp: an interior open, a visit). */
    protected travelAllowed(): boolean {
        return true;
    }

    /**
     * Fast travel to a stop (`TOWN_TRAVEL_STOPS`): false, and nothing done,
     * for an unknown stop or while this map could not be left by a road
     * either (`mayTravel`). A stop on another map is a road out with no road
     * (`depart`: the fade, the handoff, the give-back if it fails), landing
     * where that map's road or door lands. A stop on THIS map is a fade in
     * place to that arrival (`warpTo`), since a scene cannot hand off to
     * itself.
     */
    travelTo(stopId: string): boolean {
        const stop = townTravelStop(stopId);
        if (!stop || !this.mayTravel()) return false;
        if (stop.scene === this.scene.key) {
            this.warpTo(stop.from);
            return true;
        }
        this.depart({ to: stop.scene, spawnOnArrival: stop.from });
        return true;
    }

    /** The gates a road out has, without a road: nothing leaving, scripted, open or vetoed. */
    protected mayTravel(): boolean {
        if (!this.townTravelEnabled() || !this.player?.sprite || !this.map) return false;
        if (this.departing || this.dialogBusy || this.cutsceneActive || !this.acceptsInput) return false;
        if (this.dialogService.hasOpenDialogs()) return false;
        return this.travelAllowed();
    }

    /**
     * Stand at this map's arrival for `from`, behind a fade: out, put the
     * walker down where that road or door lands it (facing as it would),
     * and back in. The walker is locked for the fade, as on a road out, and
     * `departing` keeps a second pick or an exit from starting meanwhile.
     */
    private warpTo(from: string): void {
        this.departing = true;
        this.player.inputLocked = true;
        this.clickWalk.cancel();
        void this.fadeOut(300)
            .then(() => {
                if (!this.scene.isActive()) return;
                const body = this.player?.sprite?.body as Phaser.Physics.Arcade.Body | undefined;
                if (body && this.map) {
                    const { spawn, facing } = arrivalPoint(this.descriptor, this.map, from);
                    body.reset(spawn.x, spawn.y);
                    this.player.face(facing);
                    this.cameras.main.centerOn(spawn.x, spawn.y);
                }
            })
            .catch(this.crashReports.reportRejection('district/travel-warp'))
            .finally(() => {
                this.departing = false;
                if (!this.scene.isActive()) return;
                if (this.player) this.player.inputLocked = false;
                this.cameras.main.fadeIn(BALANCE.sceneLoading.fadeInMs, 0, 0, 0);
            });
    }

    // ─── idle emotes (owner 2026-12-19, `idle-emotes.ts`) ───

    /**
     * The spin and the nap for this visit: the detectors are pure
     * (`IdleEmotes`); this hands them the walker, the gate and the wheel's
     * send, and feeds them input. Every key, pointer and wheel event on the
     * page counts (captured, so a control that stops one still wakes the
     * nap), and so does a pad, which sends the page no event, read each
     * frame. The nap is also checked on a timer of its own: a hidden tab
     * draws no frames and may still fall asleep, once.
     */
    private mountIdleEmotes(): void {
        const idle = new IdleEmotes({
            walker: () => (this.player?.sprite ? this.player : null),
            allowed: () => this.idleEmotesAllowed(),
            play: emoteId => this.emotes.playNatural(emoteId),
        }, Date.now());
        this.onFrame('update', () => {
            const now = Date.now();
            if (padHasInput(activeGamepad())) idle.input(now);
            idle.frame(now);
        });
        if (typeof window === 'undefined') return;
        const onInput = () => idle.input(Date.now());
        const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;
        const options = { capture: true, passive: true };
        for (const type of events) window.addEventListener(type, onInput, options);
        const timer = window.setInterval(() => idle.tick(Date.now()), BALANCE.idleEmotes.afkCheckMs);
        const release = () => {
            for (const type of events) window.removeEventListener(type, onInput, options);
            window.clearInterval(timer);
            this.events.off('shutdown', release);
            this.events.off('destroy', release);
        };
        this.events.once('shutdown', release);
        this.events.once('destroy', release);
    }

    /**
     * May the walker spin or nap by itself now: a town map standing and
     * taking input, with no menu, dialog, chat typing, player card, cutscene
     * or hand-off holding it (`isUiCaptured` and the two this scene owns).
     * A subclass ANDs on its own (the café's service).
     */
    protected idleEmotesAllowed(): boolean {
        return this.scene.isActive() && !this.handingOff && !this.departing && !this.dialogBusy &&
            !this.cutsceneActive && this.player?.inputLocked !== true && !this.isUiCaptured();
    }

    // ─── presence and ghosts (doc 10 §2) ───

    protected syncPresence(deltaMs?: number): void {
        // A party, a world, or both (doc 50 §7.1): anyone to see us and be seen.
        if (!this.session.hasCompany()) {
            if (this.ghosts().size > 0) this.destroyGhosts();
            return;
        }
        this.ghosts().render(this.peersHere(), deltaMs);

        const now = Date.now();
        if (now - this.lastPresenceSync < DistrictScene.PRESENCE_SEND_MS) return;
        this.lastPresenceSync = now;
        const pose = this.presencePose();
        if (!pose) return;
        this.session.updateLocalStatus({
            location: this.descriptor.presence,
            placeKey: this.descriptor.placeKey ?? '',
            ...this.presenceExtras(),
            // 1/4-px floats, the heading and the `dir` derived from it (doc 73 phase P).
            ...townPose(pose.x, pose.y, pose.heading),
            mv: pose.moving ? 1 : 0,
        });
    }

    /**
     * Where this player stands, which way they face and whether they are
     * walking, as everyone else's ghost of them is drawn: the walker's own,
     * or null before it is built. A map whose player is sometimes another
     * body overrides it (the café's chef during a service, whose walker is
     * hidden and only dragged along).
     */
    protected presencePose(): { x: number; y: number; heading: number; moving: boolean } | null {
        const sprite = this.player?.sprite;
        if (!sprite) return null;
        return { x: sprite.x, y: sprite.y, heading: this.player.heading, moving: this.player.isMoving };
    }

    /** Map-specific presence fields (the plot's `homeOwner`). */
    protected presenceExtras(): Record<string, string | number> {
        return {};
    }

    /**
     * Peers whose ghost belongs on THIS map, excluding ourselves: the party
     * and, in a world, the strangers standing here too (doc 50 §7.2), less
     * any stranger we muted (§10.3).
     */
    protected peersHere(): PeerPresence[] {
        return this.visiblePeersIn(this.descriptor.presence);
    }

    /**
     * `visibleTownPeers` for any town location — the café sign counts the one
     * next door. Asked every frame, so the last answer per location is kept
     * while nothing it reads has changed (`townPeersKey`, the mute list): with
     * 30+ players in Zosma it rebuilt the same arrays and sets 60 times a
     * second (owner 2026-12-03). A double without those keys is never kept.
     */
    protected visiblePeersIn(location: PresenceLocation): PeerPresence[] {
        const key = this.townPeersMemoKey();
        const memo = key ? this.visiblePeersMemo?.get(location) : undefined;
        if (key && memo && sameKeys(memo.key, key)) return memo.peers;
        const peers = visibleTownPeers(this.session, location, name => this.chatCapture.isMuted(name));
        if (key) (this.visiblePeersMemo ??= new Map()).set(location, { key, peers });
        return peers;
    }

    /** See `visiblePeersIn`; null when the session or chat cannot say (a spec's double). */
    private townPeersMemoKey(): readonly unknown[] | null {
        const session = this.session as Partial<Pick<PartySessionService, 'townPeersKey'>>;
        const chat = this.chatCapture as Partial<Pick<ChatService, 'mutesKey'>> | undefined;
        if (typeof session.townPeersKey !== 'function' || typeof chat?.mutesKey !== 'function') return null;
        return [...session.townPeersKey(), chat.mutesKey()];
    }

    /** A ghost's floating label: the name, and its party tag (doc 50 §7a.3). */
    protected ghostLabel(peer: PeerPresence): GhostLabelView {
        return townGhostLabel(this.session, peer, this.storyText('story.party.tag.yours'), this.guildMarks.of(peer));
    }

    /** A ghost's label at its head, with its Guild's emblem before it. */
    protected addGhostNameplate(x: number, y: number, view: GhostLabelView): GhostNameplate {
        const words = makeWorldTextReadable(this.addDistrictText(x, y, view.text, 8, { color: view.colour }))
            .setOrigin(0.5, 1)
            .setDepth(DISTRICT_DEPTHS.ghostLabel);
        return new GhostNameplate(this, words, this.guildEmblems, view.emblem);
    }

    /**
     * The ghost layer for this map, built on first use.
     *
     * The reconcile itself — spawn, species-change rebuild, lerp, warp, walk
     * edges, accessory push, teardown — is `PeerGhostLayer`'s, shared with the
     * Stadium so there is one answer to "draw the people standing here".
     * What an outdoor map states is only what is outdoor-specific: the crisp
     * world-text factory at this camera's zoom, the feet y-sort, and the
     * camera's view a ghost off it is culled against (`ghostViewRect`).
     */
    private ghosts(): PeerGhostLayer {
        this.ghostLayer ??= new PeerGhostLayer(this, this.pokemonLoader, {
            labelDy: GHOST_LABEL_DY_PX,
            addLabel: (x, y, view) => this.addGhostNameplate(x, y, view),
            labelFor: peer => this.ghostLabel(peer),
            sort: (sprite, shadow) => void sortMonByFeet(sprite, shadow),
            viewRect: () => this.ghostViewRect(),
            isActive: () => this.scene.isActive(),
        });
        return this.ghostLayer;
    }

    /**
     * The view a ghost is culled against (#5460 step 2): the main camera's
     * `worldView`, so a crowded Zosma district (`north`, `south`) holds and
     * moves everyone in its room but draws and animates only who is near
     * the screen, as the square does. Undefined draws every ghost: the plot
     * says so, because its 3D views draw the ghosts (`peerGhostDrawn`) under
     * a camera that is not this one.
     */
    protected ghostViewRect(): GhostViewRect | undefined {
        return this.cameras?.main?.worldView;
    }

    protected destroyGhosts(): void {
        this.ghostLayer?.destroyAll();
    }

    // ─── the player card (parent #4541) ───

    /**
     * Whether a peer's ghost here opens their card: a click or a tap on it
     * (no walk), and `[E]` / the pad's interact as a walk-up. Off by
     * default; the square and the town's districts turn it on, and the
     * plot and the café, whose canvas presses mean other things, leave it
     * off.
     */
    protected peerCardsEnabled(): boolean {
        return false;
    }

    /** The peer whose ghost is drawn at `at` (world px), or null. The square answers from its own ghosts. */
    protected peerGhostAt(at: MapPoint): string | null {
        return this.ghostLayer?.bodyAt(at) ?? null;
    }

    /** One peer's ghost as drawn (world px), or null. The square answers from its own ghosts. */
    protected peerGhostBox(peerId: string): GhostBox | null {
        return this.ghostLayer?.boxOf(peerId) ?? null;
    }

    /**
     * One peer's ghost as this map draws it this frame (`PeerGhostLayer.drawn`),
     * or undefined while none stands here: the plot's 3D frames place a
     * visitor where the 2D ghost glides, not on the raw presence report.
     */
    protected peerGhostDrawn(peerId: string): DrawnGhost | undefined {
        return this.ghostLayer?.drawn(peerId);
    }

    /** Every drawn ghost's position (world px). The square answers from its own ghosts. */
    protected peerGhostsStanding(): { peerId: string; x: number; y: number }[] {
        return this.ghostLayer?.standing() ?? [];
    }

    /** The top of a ghost's name label (world px), or null when it has none drawn. */
    protected peerGhostLabelTop(peerId: string): number | null {
        return this.ghostLayer?.labelTop(peerId) ?? null;
    }

    /**
     * Whether the player's own walker opens their own card here (#4561): a
     * click or a tap on it, `[E]` with nothing in reach, and the Tab menu's
     * Friends → Your card. Wherever peers' cards open, by default.
     */
    protected ownCardEnabled(): boolean {
        return this.peerCardsEnabled();
    }

    /** A click at `at` (world px) is on the walker's body (`walkerHitBox`), where the own card opens. */
    private ownCardAt(at: MapPoint): boolean {
        const sprite = this.player?.sprite;
        if (!this.ownCardEnabled() || !sprite) return false;
        return inGhostBox(at, walkerHitBox(sprite));
    }

    /** How many times this visit's look studio has greeted (`visitLookStudio`), and for which visit. */
    private lookStudioTalks = { visit: -1, talks: 0 };

    /**
     * A look studio's `[E]` (Smeargle's, on the Guild Grounds' stall row;
     * owner 2026-11-22): the keeper's greeting, the next of `greetings` each
     * time this visit, with the keeper's own face, and then the player's own
     * card over their walker, open in Edit look. A `key` opening, whatever
     * pressed it, so focus moves into the card: the player came here to
     * choose a look. The studio is Edit look itself: no shop, no prices.
     *
     * Gated as every walk-up is. A greeting that did not play (a dialog up,
     * a cutscene) opens nothing, and nor does one the visit ended under or
     * one another surface took input after (the Tab menu, chat). Resolves
     * whether the greeting played.
     */
    protected async visitLookStudio(stationKey: string, greetings: readonly string[]): Promise<boolean> {
        const station = this.districtStations().find(row => row.key === stationKey);
        if (!station?.npcId || !station.npcName) return false;
        if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return false;
        const visit = this.debugLifecycleVisit;
        if (this.lookStudioTalks.visit !== visit) this.lookStudioTalks = { visit, talks: 0 };
        const lineKey = greetings[cycleLineIndex(this.lookStudioTalks.talks++, greetings.length)];
        if (!lineKey) return false;
        const current = () => this.scene.isActive() && this.debugLifecycleVisit === visit;
        this.dialogBusy = true;
        try {
            await this.sayStory([
                {
                    text: this.storyText(lineKey),
                    speaker: {
                        dexNo: Number(station.npcId),
                        name: this.storyState.speciesName(station.npcName),
                        emotion: 'Normal',
                    },
                },
            ]);
        } finally {
            if (current()) this.dialogBusy = false;
        }
        if (!current()) return true;
        // The story box only SCHEDULES its close when a line ends (a
        // macrotask, so a scene's next line can reuse it), and while it is
        // open the card is refused. The greeting is the whole talk: shut it.
        if (!this.dialogBusy && !this.cutsceneActive) this.storySay.close();
        if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return true;
        this.openOwnCard('key', { editLook: true });
        return true;
    }

    /**
     * Put up the player's own card: the card other players see of them, from
     * their own presence row, over their walker, with Edit look. Its figure
     * is drawn here, for whatever look Edit look asks for, in the leader's
     * own coat. Stops a click walk under way. False with no leader or walker
     * yet, or on a map whose walker opens nothing.
     *
     * The card is for the leader the SAVE holds, so while a leader read is
     * under way (`refreshLeaderSprite`, after a dialog or the Tab menu
     * closed) it goes up once that read lands, not before. Put up for the
     * leader `this.leader` held a moment earlier, the read's answer would
     * close it the next frame (`syncPeerCard`: "no longer the one walking")
     * whenever that answer is a different roster row, and the press would
     * have done nothing a player could see. True means the card is up or
     * will be; a newer ask, another card opening, the UI taking input or the
     * map shutting down in the meantime drops the waiting one.
     */
    protected openOwnCard(openedBy: PlayerCardOpenedBy = 'key', options: PlayerCardOpenOptions = {}): boolean {
        if (!this.leader || !this.player?.sprite || !this.ownCardEnabled()) return false;
        this.clickWalk.cancel();
        const ask = ++this.ownCardAsk;
        const refreshing = this.leaderRefresh;
        if (!refreshing) return this.putUpOwnCard(openedBy, options);
        const player = this.player;
        const opening = this.playerCard.opening();
        void this.leaderSettled(refreshing).then(() => {
            if (ask !== this.ownCardAsk || this.player !== player || !this.scene.isActive()) return;
            if (this.playerCard.opening() !== opening || this.ownCardBlocked()) return;
            this.putUpOwnCard(openedBy, options);
        });
        return true;
    }

    /** Every leader read under way, `first` and any queued behind it, has landed. */
    private async leaderSettled(first: Promise<void>): Promise<void> {
        let pending: Promise<void> | undefined = first;
        // Bounded: each pass is a whole read, and a read only queues another
        // when something changed the roster while it ran.
        for (let pass = 0; pending && pass < 4; pass++) {
            await pending;
            pending = this.leaderRefresh;
        }
    }

    /**
     * What stops a waiting own card going up: a dialog, the Tab menu, the
     * world map or a cutscene took input while the leader was read. (The
     * card's own capture is not one; another card opening is checked by its
     * opening number.)
     */
    private ownCardBlocked(): boolean {
        return this.dialogService.hasOpenDialogs() || this.hubMenu.open() || this.worldMap.isOpen() ||
            this.cutsceneActive || this.chatCapture.inputCaptured();
    }

    /** `openOwnCard`'s card, for the leader as it stands now. */
    private putUpOwnCard(openedBy: PlayerCardOpenedBy, options: PlayerCardOpenOptions): boolean {
        const leader = this.leader;
        if (!leader || !this.player?.sprite || !this.ownCardEnabled()) return false;
        const target = ownCardTargetOf(this.session.localPresence(), {
            rosterId: leader.id,
            nickname: leader.nickname,
            species: leader.species,
            shiny: leader.shiny === true,
            looks: portraitLooksOf(leader),
            origin: leader.origin,
        });
        const variant = spriteVariantFor(leader, 'held-stone');
        const opening = this.playerCard.open(
            target,
            openedBy,
            (accessories, fit) => snapshotFigure(this, this.pokemonLoader, { species: leader.species, variant, accessories, fit }),
            options,
        );
        this.peerCard = { opening, peerId: target.peerId, own: { rosterId: leader.id } };
        this.publishPeerCardAnchor();
        return true;
    }

    /**
     * Friends → Your card in the Tab menu. Always a `key` opening, whatever
     * device pressed the row (a mouse click included); only a click or tap
     * on a walker in the world is a `pointer` one. Every opening moves
     * focus into the card.
     *
     * The menu closing re-reads the leader a frame later anyway
     * (`onUiClosed`), and a swap or a save written underneath the map
     * changes it. That read starts here, so the card waits for it
     * (`openOwnCard`) instead of opening for the old row and being closed
     * by the answer: the e2e reset re-stamps the starter as a new roster
     * row without rebuilding the square, and `own-card-edit-look` lost its
     * card that way (2026-11-21).
     */
    private openOwnCardFromMenu(): boolean {
        if (!this.leader || !this.player?.sprite || !this.ownCardEnabled()) return false;
        void this.refreshLeaderSprite();
        return this.openOwnCard('key');
    }

    /** The peer a click at `at` opens the card of, or null (cards off here, or no ghost there). */
    private peerCardAt(at: MapPoint): string | null {
        return this.peerCardsEnabled() ? this.peerGhostAt(at) : null;
    }

    /**
     * Every drawn ghost as a walk-up, so `[E]` opens their card. They join
     * the stations and townsfolk in one list, but `updatePrompt` offers a
     * peer only when no world target (a station, a townsfolk, a sign, a
     * road) is inside the map's radius at all, however near the peer
     * stands (`pickWalkUpTarget`).
     */
    private peerPromptTargets(): DistrictPromptTarget[] {
        if (!this.peerCardsEnabled()) return [];
        return this.peerGhostsStanding().map(({ peerId, x, y }) => ({ key: peerPromptKey(peerId), x, y }));
    }

    /**
     * Where the walk-up prompt over a peer measures from (`promptPosition`
     * lifts it `PROMPT_LIFT_PX.target`), so it stands just over their name
     * label rather than on it. Null when their ghost is not drawn.
     */
    private peerPromptAnchor(peerId: string): MapPoint | null {
        const body = this.peerGhostsStanding().find(ghost => ghost.peerId === peerId);
        if (!body) return null;
        const labelTop = this.peerGhostLabelTop(peerId) ?? body.y - GHOST_LABEL_DY_PX - GHOST_LABEL_FALLBACK_HEIGHT_PX;
        return { x: body.x, y: labelTop - PEER_PROMPT_GAP_PX + PROMPT_LIFT_PX.target };
    }

    /**
     * Can `peerId`'s card go up from outside the map (a chat line's View
     * profile)? They stand here, no cutscene or other card holds the map, and
     * the map is not on its way out.
     */
    private peerCardOpenable(peerId: string): boolean {
        if (this.handingOff || this.cutsceneActive || this.playerCard.isOpen()) return false;
        return this.peersHere().some(peer => peer.peerId === peerId);
    }

    /**
     * Put up `peerId`'s card: their presence row as it stands now, and the
     * figure (their Pokémon in what it wears) once it is drawn. Stops a
     * click walk under way. False when they are not standing here.
     * `openedBy` is a click or tap (`pointer`) or the walk-up press (`key`);
     * the card takes focus either way, and holds the map until it closes.
     */
    protected openPeerCard(peerId: string, openedBy: PlayerCardOpenedBy = 'key'): boolean {
        const peer = this.peersHere().find(candidate => candidate.peerId === peerId);
        if (!peer) return false;
        this.clickWalk.cancel();
        const target = playerCardTargetOf(this.session, peer);
        const opening = this.playerCard.open(target, openedBy);
        this.peerCard = { opening, peerId };
        this.publishPeerCardAnchor();
        const card = this.playerCard;
        // The look as the card reads it (`playerCardTargetOf`), nudges and all.
        snapshotFigure(this, this.pokemonLoader, {
            species: peer.species,
            variant: peerSpriteVariant(peer, 'town'),
            accessories: target.presence.accessories,
            fit: target.presence.fit,
        }).then(
            figure => card.setFigure(opening, figure),
            () => card.setFigure(opening, null),
        );
        return true;
    }

    /**
     * Put up `target`'s card over the interactable body `key` that stands in
     * for them (a guildmate in the hall's corner). The figure is the body's
     * own species. False with no body there.
     */
    protected openBodyCard(key: string, target: PlayerCardTarget): boolean {
        if (!this.interactables.bodyOf(key)?.sprite.active) return false;
        this.clickWalk.cancel();
        const { species } = target.presence;
        const opening = this.playerCard.open(target, 'key', (accessories, fit) =>
            snapshotFigure(this, this.pokemonLoader, { species, accessories, fit }));
        this.peerCard = { opening, peerId: target.peerId, body: key };
        this.publishPeerCardAnchor();
        return true;
    }

    /**
     * Every frame while this map's card is up: closed when that peer is no
     * longer standing here (they left, the party and the world both ended)
     * or we muted them, re-anchored on their ghost otherwise. A card the
     * player closed, or one another opening replaced, is forgotten.
     */
    protected syncPeerCard(): void {
        const card = this.peerCard;
        // A leaving map reads no drawn box (`clickWalkAllowed`): its sheets
        // may be swept already, and its shutdown closes the card.
        if (!card || this.handingOff) return;
        if (this.playerCard.opening() !== card.opening || !this.playerCard.target()) {
            this.peerCard = null;
            return;
        }
        // The player's own card: closed when the leader it was opened for
        // is no longer the one walking (a swap at the desk, a rebuild).
        if (card.own) {
            if (this.leader?.id !== card.own.rosterId || !this.player?.sprite) this.closePeerCard();
            else this.publishPeerCardAnchor();
            return;
        }
        // A stand-in's card goes with its body (a mute or a block takes it down).
        if (card.body !== undefined) {
            if (!this.interactables.bodyOf(card.body)?.sprite.active) this.closePeerCard();
            else this.publishPeerCardAnchor();
            return;
        }
        // A muted stranger is hidden (`visibleTownPeers`), so they are gone
        // from here; a party-mate never is, but their card still goes.
        const peer = this.session.hasCompany() ? this.peersHere().find(candidate => candidate.peerId === card.peerId) : undefined;
        if (!peer || this.chatCapture.isMuted(peer.name)) {
            this.closePeerCard();
            return;
        }
        this.publishPeerCardAnchor();
    }

    /** Take down the card this map opened, if it is still the one up. */
    protected closePeerCard(): void {
        const card = this.peerCard;
        this.peerCard = null;
        if (card) this.playerCard?.close(card.opening);
    }

    /**
     * The card's body in client px, through the world camera and the
     * canvas's on-page box: the box drawn when the card opened, carried with
     * the body's position (`ghostFootprint`), so a walk or idle frame of
     * another size never moves the card; only the body moving (a peer
     * walking, the camera settling) does. Null while the body is not drawn.
     */
    private publishPeerCardAnchor(): void {
        const card = this.peerCard;
        if (!card || this.handingOff) return;
        // Our own walker, or the body standing in for a guildmate; else a peer's ghost.
        const walker = card.body !== undefined ? this.interactables.bodyOf(card.body)?.sprite : this.player?.sprite;
        const local = !!card.own || card.body !== undefined;
        const drawn = local ? (walker ? drawnGhostBox(walker) : null) : this.peerGhostBox(card.peerId);
        const body = !drawn ? undefined : local ? walker : this.peerGhostsStanding().find(ghost => ghost.peerId === card.peerId);
        if (drawn && body && !card.footprint) card.footprint = ghostFootprint(drawn, body);
        const box = drawn && body && card.footprint ? placeGhostFootprint(card.footprint, body) : null;
        const camera = this.cameras?.main;
        const canvas = this.game?.canvas?.getBoundingClientRect();
        const anchor = box && camera && canvas
            ? worldBoxToClient(
                box,
                camera.worldView,
                { x: camera.x, y: camera.y, width: camera.width, height: camera.height },
                { width: this.scale.width, height: this.scale.height },
                { x: canvas.left, y: canvas.top, width: canvas.width, height: canvas.height },
            )
            : null;
        this.playerCard.setAnchor(card.opening, anchor);
    }

    // ─── chat bubbles (doc 23 §2, §11.3) ───

    /** This map's chat layer, mounted per visit; torn down by its own shutdown hook. */
    private mountChatLayer(): void {
        this.chatLayer = mountSceneChat({
            ...this.chatLayerTuning(),
            scene: this,
            body: key => this.chatBody(key),
            textSizeWorldPx: 8,
            reducedMotion: prefersReducedMotion(),
            portraits: this.portraits,
            particles: this.chatParticles,
            onParticle: (speakerId, sheetKey, at) => this.onEmoteParticle(speakerId, sheetKey, at),
            // The held bell rings once as its holder's emote starts (doc 71
            // §15 item 15); `emote-bell.ts` says whose bell rings on whom.
            accentSfx: speakerId => emoteBellSfx(speakerId, this.emoteBellItems),
            playSfx: key => void this.emoteSfx.play(key).catch(() => undefined),
            announce: text => void this.exitAnnouncer?.announce(text, 'polite'),
            listen: handler => this.onBus(AppEvents.CHAT_BUBBLE, handler),
            isActive: () => this.scene.isActive() && !this.chatShownElsewhere(),
        });
        this.watchEmoteBells();
    }

    /**
     * Does another view draw this map's speakers now, their bubbles and
     * emotes with them? This one then performs and announces nothing, so
     * nothing is said twice.
     */
    protected chatShownElsewhere(): boolean {
        return false;
    }

    /**
     * Keep `emoteBellItems` current for this visit: one read on arrival, and
     * one more each time the story's revision moves (a beat played here, the
     * party post's return among them).
     */
    private watchEmoteBells(): void {
        this.emoteBellItems = [];
        void this.readEmoteBells();
        let seen = this.storyState.revision();
        this.onFrame('update', () => {
            const revision = this.storyState.revision();
            if (revision === seen) return;
            seen = revision;
            void this.readEmoteBells();
        });
    }

    /** `StoryDirectorService.keyItems` never throws; a failed read lists nothing, so nothing rings. */
    private async readEmoteBells(): Promise<void> {
        const read = ++this.emoteBellRead;
        const { items } = await this.storyDirector.keyItems();
        if (read === this.emoteBellRead) this.emoteBellItems = items;
    }

    /**
     * A map's own say over its bubbles: their depth (61, over the town's
     * prompts, unless a map draws UI of its own below that) and a lifetime
     * per line (`undefined` keeps the reading time). The café puts them
     * under its kitchen marks and shortens them during a service.
     */
    protected chatLayerTuning(): { depth?: number; lifetimeMs?: (text: string) => number | undefined } {
        return {};
    }

    /**
     * An emote's `Emote_*` particle just played over a speaker on this map
     * (`SceneEmoteStageDeps.onParticle`), at `at` (world px, beside the
     * head). Nothing here; the plot hands it to its 3D views.
     */
    protected onEmoteParticle(_speakerId: string, _sheetKey: string, _at: { x: number; y: number }): void {
        // The town's maps have no second renderer.
    }

    /** How long a particle sheet plays once, ms, at the 2D loader's 30 fps; null for a sheet the manifest lacks. */
    protected particleSheetMs(sheetKey: string): number | null {
        const sheet = this.chatParticles.sheet(sheetKey);
        return sheet ? (Math.max(1, sheet.frames_per_row) * 1000) / 30 : null;
    }

    /**
     * A speaker key's body on THIS map: 'self' is the walker, anything else a
     * peer's ghost — so a peer's bubble can only ever hang over their own
     * ghost (MP-1). The square overrides it for its interpolated ghosts.
     */
    protected chatBody(key: string): SceneChatBody | null {
        if (key === 'self') return { sprite: this.player?.sprite, driver: this.player?.driver };
        const body = this.ghostLayer?.body(key);
        return body ? (body as unknown as SceneChatBody) : null;
    }

    /** The bubbles on screen — `__pmdTestApi.chatBubbleCount()` / `chatBubbles()`. */
    get chatBubbles(): ChatBubbleManager | undefined {
        return this.chatLayer?.bubbles;
    }

    /**
     * Who this client sees standing on this map — `__pmdTestApi.worldGhosts()`.
     * The two-client harness's only way to ask a district what it renders;
     * `hubGhosts` answered for the square alone.
     */
    debugGhosts(): unknown[] {
        return this.ghostLayer?.snapshot() ?? [];
    }

    // ─── ambient chatter (doc 20 §5) ───

    /**
     * Mount the town-chatter layer on this map (doc 32 §6 H2).
     *
     * The plumbing is `DistrictChatter`'s; what each map states is who can
     * speak on it and where their bubble hangs. A map that never calls this
     * is simply a quiet one — the plot is, deliberately: the west road has
     * one tent and no cast.
     *
     * (The square still runs its own copy until H4 rebases it onto this
     * class; it calls the same `DistrictChatter`, so there is one
     * implementation of the layer rather than two.)
     */
    protected mountChatter(host: ChatterHost, createBubble: (text: string) => BubbleLike): void {
        this.chatterLayer = new DistrictChatter(this, this.chatterService, host, createBubble);
        // Glued on postupdate for the same reason the prompt is: update()
        // lags a physics step and the text shakes against the sprite.
        const followChatter = () => this.chatterLayer?.follow();
        const updateChatter = () => this.chatterLayer?.update();
        this.onFrame('postupdate', followChatter);
        this.onFrame('update', updateChatter);
        // One cooldown of quiet on arrival: the map fades in, story beats get
        // first refusal, and nobody bickers over a cutscene.
        this.chatterLayer.quietForOneCooldown();
        void this.chatterService.refresh();
    }

    /**
     * The column channel (doc 30 §3.3, A5): a `PLAY_BEAM` with `column: true`
     * lands as a shaft of light on the leader. The square installs the same
     * listener; a map that never installs it still fades the sprite, it just
     * does not draw the shaft.
     */
    protected installColumnChannel(): void {
        this.onBus(AppEvents.PLAY_BEAM, data => {
            const geometry = resolveBeamGeometry(data, () => {
                const sprite = this.player?.sprite;
                return sprite ? { x: worldToTile(sprite.x), y: worldToTile(sprite.y) } : null;
            });
            if (!geometry) return;
            void this.beamRenderer.play(this, geometry.from, geometry.to, data.key, {
                fps: data.fps,
                holdMs: data.holdMs,
                flashFrame: data.flashFrame,
            });
        });
    }

    // ─── story moments (doc 35 §2.1) ───

    /**
     * Raise a story moment and keep only a beat whose HOME this is.
     *
     * The director also offers beats as pushes (every hub beat declares the
     * default `pushAt: ['hub-enter']`, which a district arrival is too), but
     * nothing played a pushed beat before the director existed, so a push is
     * left unplayed — not dismissed — exactly as `DungeonScene` does.
     */
    protected async raiseStoryMoment(moment: StoryMoment): Promise<DueStoryBeat | null> {
        const { due } = await this.storyDirector.moment(moment);
        return due?.delivery === 'home' ? due : null;
    }

    /**
     * Does this map raise a story moment on arrival (`playArrivalStory`)?
     * Read as each visit starts, so `arrivalStoryForDebug` is unsettled from
     * the first frame rather than from the end of the map's ready hook.
     */
    protected raisesArrivalStory(): boolean {
        return false;
    }

    /**
     * This visit's arrival story: the director's answer to the arrival
     * moment, then `play`, which stages whatever scene that answer starts.
     * Settled once both are done, however they ended.
     *
     * Published for the story browser (`arrivalStoryForDebug`). Its travel
     * into a station used to open the station while the arrival was still
     * asking: the walker is free from the first frame and the question is
     * raised only at the end of the ready hook, so Spinda's café scene (A2-2a)
     * started under, or over, whatever station the travel opened, and was
     * cut short there (R80).
     */
    protected async playArrivalStory(
        answer: Promise<DueStoryBeat | null>,
        play: (due: DueStoryBeat | null) => Promise<void>,
    ): Promise<void> {
        const story: DistrictArrivalStory = { settled: false, beat: null };
        this.visitArrival = story;
        try {
            const due = await answer;
            if (this.visitArrival !== story) return;
            story.beat = due?.beat.id ?? null;
            await play(due);
        } finally {
            story.settled = true;
        }
    }

    /**
     * The story browser's read of this visit's arrival: `settled` once the
     * arrival moment was answered and any scene it started has ended, and
     * the beat the director handed it (null: none). Settled from the start
     * on a map that asks nothing on arrival.
     */
    arrivalStoryForDebug(): DistrictArrivalStory {
        return { ...this.visitArrival };
    }

    /**
     * Record a beat the scene just played: through the director when it
     * handed that beat out, otherwise straight onto the save.
     *
     * The second path is for the beats a scene still plays by its OWN gate
     * where the campaign registry declares a different one (the square's
     * cast-less entry, the chat badge before the charter, the pond's own
     * gates, the Play Yard's table). `markBeat` is exactly what those sites wrote before the
     * director; what it skips is the director's own bookkeeping (a campaign's
     * `completionBeat` — `square.complete`, which nothing reads yet — and its
     * milestone stamps, which `StoryDirectorService.status()` heals on read).
     */
    protected async recordStoryBeat(due: DueStoryBeat | null, beat: string): Promise<void> {
        if (due?.beat.id === beat) await this.storyDirector.played(due);
        else await this.storyState.markBeat(beat);
    }

    // ─── scripted scenes (doc 13 / doc 15 §0) ───

    /** PMD story dialogue (portraits + emotions); resolves the choices made. */
    protected async sayStory(lines: (string | StoryLine)[]): Promise<StoryTextResult> {
        // A story's line is a step of its run: none is said once the scene
        // has gone, and one open when it went ends the script there.
        const run = this.storyRunInPlay;
        run?.check();
        // StorySayService, not a dialog per call: back-to-back beats reuse
        // the open box instead of closing and reopening it between sentences.
        const said = this.storySay.say(lines, {
            disableClose: true,
            backdropClass: 'cdk-overlay-transparent-backdrop',
        });
        return run ? run.wait(said) : said;
    }

    /**
     * The keyed say-pipeline bound to the story cast; null pre-cast. Always
     * the party as it stands (`current`): a district scene plays around the
     * live leader, and the recorded pair beside it can be the same Pokémon
     * twice (in-game report 2026-12-27; see `StoryCast`).
     */
    protected async buildStoryScript(): Promise<StoryScript | null> {
        const cast = await this.storyState.cast();
        if (!cast) return null;
        // `{{nib}}` and the other story-wide params (doc 70 §14 item 9).
        return new StoryScript(this.trans, cast.current, await this.storyState.storyParams());
    }

    /**
     * Degraded pipeline for scenes with no Partner lines: the leader fills
     * both cast slots. Null pre-quiz (empty roster).
     */
    protected async buildLeaderStandInScript(): Promise<StoryScript | null> {
        const leader = await this.save.getLeader();
        if (!leader) return null;
        const stand = leaderStandIn(leader, (await this.storyState.protagonistName()) ?? this.storyState.memberName(leader));
        return new StoryScript(this.trans, { hero: stand, partner: stand }, await this.storyState.storyParams());
    }

    /**
     * Scene-entry helper (doc 15 §0): input/camera boilerplate, portrait
     * pre-warm and the cast-swap garnish, hoisted out of the square by
     * doc 32 §6 H2 — the Play Yard's opening beat moved north with its
     * station, and a second copy of this would have been the third.
     *
     * `animations` is the scene's up-front declaration (`CutsceneStage`):
     * those animations are in place before the first beat and the cast loads
     * scoped to them.
     *
     * A scene that shuts down under the story (the story browser jumps, the
     * party pulls the player on, the player leaves) ends its run
     * (`cutscene-run.ts`). The script stops at the step it reached, and this
     * rejects with `CutsceneCancelledError`, so whatever the caller does after
     * the story (recording its beat, healing the pond) does not happen: the
     * beat stays due and plays again on the next visit. A visit lost any
     * other way (a replacement visit) resolves undefined, as before.
     */
    protected async runStoryScene<T>(
        script: StoryScript,
        portraitDexNos: number[],
        scene: () => Promise<T>,
        animations?: CutsceneAnimationDecl,
    ): Promise<T | undefined> {
        const player = this.player;
        const session = this.session;
        const visit = this.lightingVisit.current();
        const director = new CutsceneDirector(this);
        const run = director.run;
        const stage = new CutsceneStage(this, this.pokemonLoader, this.stageGround(), sortMonByFeet);
        this.sceneDirector = director;
        this.sceneStage = stage;
        const outerRun = this.storyRunInPlay;
        this.storyRunInPlay = run;
        const ownsVisit = () => visit() && this.scene.isActive() && this.player === player &&
            this.sceneStage === stage && this.sceneDirector === director;
        // Speakers face whoever they talk to, and stay clear of the box
        // (`talk-staging.ts`, owner R2/R3); scripts' own turns win.
        const framing = new TalkFraming(() => this.cameras?.main ?? null, () => this.game.canvas ?? null, this.effectiveReducedMotion);
        const talk = new TalkStaging({
            bodies: () => this.talkBodies(stage, script),
            speaker: () => this.storySay.currentSpeaker(),
            hero: () => ({ who: 'hero', species: script.cast.hero.species }),
            onLine: (speaker, addressee) => framing.line(speaker, addressee),
        });
        const stopTalk = this.onFrame('update', () => {
            if (!ownsVisit()) return;
            try {
                talk.step();
                framing.step();
            } catch (error) {
                // Presentation only: a fault stops the turning, never the scene, and is reported once.
                stopTalk();
                this.crashReports.reportRejection('district/talk-staging')(error);
            }
        });
        // The visit was lost before the script began: cancelled when the
        // scene shut down, nothing played when a replacement visit took over.
        const lost = (): undefined => {
            run.check();
            return undefined;
        };
        this.cutsceneActive = true;
        player.inputLocked = true;
        // The beat's music (`story-score.config.ts`): its track, or silence,
        // from the first line; the map's own track comes back in `finally`.
        const endScore = this.startStoryScore(this.beatInPlay);
        // A scene stages its OWN cast, on the same chairs the tables' sitters
        // are in — both at once is two Alakazams at one chess board.
        this.setStationSittersVisible(false);
        session.updateLocalStatus({ inCutscene: 1 });
        try {
            // Warm the cast so emotion swaps never flash mid-dialogue. The
            // dex numbers ARE the cutscene's portrait declaration — every
            // emotion any of its lines can ask for gets fetched and decoded
            // here, which is what lets the box paint a new face in the same
            // tick the line changes (`applyPortraitSync`). Awaited on
            // purpose, and before the first `say()`: a warm that is still in
            // flight is no warm at all. `portrait-prefetch.spec.ts` pins the
            // "every emotion" half of that. But the walker is held for it, so
            // on a slow link the story starts after
            // `BALANCE.cutsceneAssets.portraitWaitMs` with the faces it has.
            await warmPortraitsBounded(this.portraits, portraitDexNos);
            if (!ownsVisit()) return lost();

            // "You look different today" is about the ORIGINAL pair: said
            // once, when the leader is no longer the quiz starter, by the
            // Partner who knew that body — unless the player now leads AS
            // that Partner, when whoever stands beside them says it.
            const cast = await this.storyState.cast();
            if (!ownsVisit()) return lost();
            if (cast && cast.current.hero.rosterId !== cast.original.hero.rosterId) {
                const said = await this.save.getStoryFlag('act1-castswap-said');
                if (!ownsVisit()) return lost();
                if (!said) {
                    const witness =
                        cast.original.partner.rosterId === cast.current.hero.rosterId
                            ? cast.current
                            : { hero: cast.current.hero, partner: cast.original.partner };
                    // Not necessarily in the scene's declaration — warm it too.
                    await warmPortraitsBounded(this.portraits, [witness.partner.dexNo]);
                    if (!ownsVisit()) return lost();
                    await this.sayStory([
                        new StoryScript(this.trans, witness).partner('story.common.castswap.1', 'Happy'),
                    ]);
                    if (!ownsVisit()) return lost();
                    await this.save.setStoryFlag('act1-castswap-said');
                    if (!ownsVisit()) return lost();
                }
            }

            // present() awaits animation loading too: an old declaration must
            // not start its callback on a replacement visit's stage/player.
            const played = await stage.present(animations, async () => ownsVisit() ? scene() : undefined);
            // A script whose scene went under it, but whose last steps were
            // bounded rather than cancelled (`bounded` resolves on its
            // deadline), did not play either.
            run.check();
            return played;
        } finally {
            this.storyRunInPlay = outerRun;
            // A run that ended under the story (its scene shut down, or a
            // debug rebuild ended it first) leaves the line it was on up,
            // unread: the box goes with the story, not over the next scene.
            if (run.cancelled) this.storySay.close();
            // However the scene ended (its last line, a skip, a scene change
            // under it), a map or a stash panel it brought up goes with it.
            this.storyMap?.hide();
            this.stashLabels?.hide();
            stopTalk();
            framing.clear();
            if (ownsVisit()) talk.end();
            stage.destroyAll();
            director.clearStripes();
            endScore?.(ownsVisit());
            if (ownsVisit()) {
                this.sceneDirector = undefined;
                this.sceneStage = undefined;
                this.cutsceneActive = false;
                player.inputLocked = false;
                this.setPlayerVisible(true);
                // The cast is gone; the yard goes back to being played in.
                this.setStationSittersVisible(true);
                session.updateLocalStatus({ inCutscene: 0 });
                this.restoreCameraFollow();
            }
        }
    }

    /**
     * Play `run` as `beat`'s scene: every `runStoryScene` inside it is scored
     * by the beat's row of `story-score.config.ts`, and the scene's music cue
     * (`playScoreCue`) resolves through the same row. Nests: an outer beat
     * comes back when the inner one ends.
     */
    protected async playingBeat<T>(beat: string, run: () => Promise<T>): Promise<T> {
        const outer = this.beatInPlay ?? null;
        this.beatInPlay = beat;
        try {
            return await run();
        } finally {
            this.beatInPlay = outer;
        }
    }

    /**
     * The scene's music cue, mid-scene (a cutscene context's `playScoreCue`):
     * the beat's `cue`, a `track` row's opening (no change), or nothing; with
     * no scored beat, the evening theme (`storyScoreCue`).
     */
    protected playScoreCue(): void {
        const track = storyScoreCue(this.beatInPlay ?? null, beat => this.storyScoreRow(beat));
        if (!track) return;
        const { fadeInMs, crossfadeMs } = BALANCE.storyScore;
        void this.musicService.play(track, { fadeInMs, crossfadeMs });
    }

    /**
     * The beat's opening track again, after its cue took over: a `track`
     * row's `track`; any other row, or no beat, plays nothing. A3-2a: the
     * door shut on the evening song, the scene's own track under the hold.
     */
    protected playScoreOpening(): void {
        const row = this.beatInPlay ? this.storyScoreRow(this.beatInPlay) : undefined;
        if (row?.kind !== 'track') return;
        const { fadeInMs, crossfadeMs } = BALANCE.storyScore;
        void this.musicService.play(row.track, { fadeInMs, crossfadeMs });
    }

    /** `beat`'s row of the story score (`story-score.config.ts`); a spec's probe may stand in its own rows. */
    protected storyScoreRow(beat: string): StoryScore | undefined {
        return storyScore(beat);
    }

    /**
     * The map's own track: the ambient bed's music while one is claimed, else
     * the descriptor's for the hour (its `nightBgm` at night, its `duskBgm`
     * at dusk, `placeTrackAt`).
     */
    protected mapMusic(): string {
        return this.placeSound.placeMusic() ?? this.hourMusic();
    }

    /** The map's own track for the hour. The player's home may play a chosen song instead. */
    protected hourMusic(): string {
        return placeTrackAt(this.descriptor, this.lightingClock);
    }

    /**
     * Night or dusk fell or ended while the map was up: crossfade to the hour's track,
     * but only while the music is still the map's own (`placeTrackChange`).
     * A claimed ambient bed owns the place's music, so it is left alone.
     */
    private followHourMusic(): void {
        if (this.placeSound.placeMusic() !== null) return;
        const next = placeTrackChange(this.descriptor, this.hourMusic(), this.musicService.current());
        if (next === null) return;
        const ms = BALANCE.nightMusic.crossfadeMs;
        void this.musicService.play(next, { crossfadeMs: ms, fadeInMs: ms });
    }

    /**
     * Apply `beat`'s opening (`story-score.config.ts`) as its scene starts:
     * a `track` crossfades in, `silence` fades the map's track out, and any
     * row's ambient bed is held for the scene (unless the map already holds
     * it; under a track it is a pure loop, ducked). Returns how to end it:
     * the bed let go, and, while the visit is still the scene's, the map's
     * own track back when the row took the music. Null when there is nothing
     * to undo (no row, or a `map` / `scene` row with no cue and no bed: the
     * scene manages its own music).
     */
    private startStoryScore(beat: string | null): ((ownsVisit: boolean) => void) | null {
        // Falsy, not just null: a scene double built from the prototype has no field initializers.
        const score = beat ? this.storyScoreRow(beat) : undefined;
        if (!score) return null;
        const { fadeInMs, crossfadeMs, restoreMs } = BALANCE.storyScore;
        const takesMusic = score.kind === 'track' || score.kind === 'silence' || score.cue !== undefined;
        if (!takesMusic && !score.ambience) return null;
        if (score.kind === 'track') {
            void this.musicService.play(score.track, { fadeInMs, crossfadeMs });
        } else if (score.kind === 'silence') {
            void this.musicService.stop(crossfadeMs);
        }
        if (score.ambience && !this.placeSound.isClaimed(score.ambience)) {
            this.placeSound.play(score.ambience);
            this.scoreClaim = score.ambience;
        }
        return ownsVisit => {
            this.releaseScoreClaim();
            if (ownsVisit && takesMusic) void this.musicService.play(this.mapMusic(), { fadeInMs: restoreMs, crossfadeMs: restoreMs });
        };
    }

    /** Let go of the bed the story score claimed, if any; the map's own music is the caller's to restore. */
    private releaseScoreClaim(): void {
        const claim = this.scoreClaim;
        if (!claim) return;
        this.scoreClaim = null;
        this.placeSound.stop(claim, { handBackMusic: false });
    }

    /**
     * Everyone on this map a story line can be said by (`talk-staging.ts`):
     * the stage's actors, the walker as the hero, and every station keeper,
     * who is turned back to the counter when the scene ends.
     */
    protected talkBodies(stage: CutsceneStage, script: StoryScript): TalkBody[] {
        const bodies = stage.liveActors().map(actor => stageActorTalkBody(actor));
        const walker = this.player;
        if (walker?.sprite) {
            bodies.push(spriteTalkBody({
                sprite: walker.sprite,
                species: script.cast.hero.species,
                dexNo: script.cast.hero.dexNo,
                who: 'hero',
                facing: () => walker.direction,
                turn: direction => walker.face(direction),
                busy: () => walker.driver?.posed ?? false,
            }));
        }
        for (const station of this.districtStations()) {
            const npc = this.stationNpcs.get(station.key);
            const driver = npc?.driver;
            if (!npc || !driver || !station.npcName) continue;
            bodies.push(spriteTalkBody({
                sprite: npc.sprite,
                species: station.npcName,
                facing: () => driver.facing,
                turn: direction => driver.setIdle(direction),
                busy: () => driver.posed || this.tweens.isTweening(npc.sprite),
                persistent: true,
            }));
        }
        return bodies;
    }

    /**
     * The ground a story's cast walks on (`StageGround`): every obstacle the
     * walker collides with right now, the map's edges, and the ground the
     * player is standing on. Read when a scene starts, so a solid stood up
     * or swapped since the map was read is in it. Undefined before the map
     * is up, which leaves the stage's walks the straight lines they were.
     */
    protected stageGround(): StageGround | undefined {
        if (!this.obstacles || !this.map) return undefined;
        const sprite = this.player?.sprite;
        return stageGround({
            width: this.map.widthPx,
            height: this.map.heightPx,
            colliders: obstacleShapes(this.obstacles.getChildren()),
            home: sprite ? { x: sprite.x, y: sprite.y } : this.spawnPoint,
        });
    }

    /**
     * `RewardSceneHost`: a reward scene (`reward-scene.ts`) staged on this
     * map, wherever the player stands, through the same entry helper as
     * every story scene — so input, portraits, the party's `inCutscene` bit
     * and the camera are handled exactly as they are for those. Null while
     * another scene holds the stage, or before there is a player to thank;
     * the service then plays the dialogue-only form.
     */
    stageRewardScene<T>(
        script: StoryScript,
        portraitDexNos: number[],
        animations: CutsceneAnimationDecl,
        play: (staging: RewardSceneStaging) => Promise<T>,
    ): Promise<T | undefined> | null {
        if (!this.scene.isActive() || this.cutsceneActive || !this.player?.sprite) return null;
        const playerSprite = this.player.sprite;
        return this.runStoryScene(
            script,
            portraitDexNos,
            () =>
                play({
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    playerSprite,
                }),
            animations,
        );
    }

    /**
     * `MapStageHost` (doc 90 §1.4, PS-6): this map lent to a player's story.
     * The walker is held and hidden, as a story scene holds it, and the
     * story's cast stands on this map's ground with this map's y-sort; the
     * stage and director are adopted as the scene's story's (`sceneStage`),
     * so the camp's 3D view draws them too. The camera stays where the
     * walker stands until the story pans it. Null while another scene holds
     * the stage, or before there is a walker.
     */
    holdForMapStage(sfx?: CutsceneDirectorSfx): MapStageHold | null {
        if (!this.scene.isActive() || this.cutsceneActive || !this.player?.sprite || !this.map) return null;
        const player = this.player;
        const visit = this.currentVisit();
        const director = new CutsceneDirector(this, sfx);
        const stage = new CutsceneStage(this, this.pokemonLoader, this.stageGround(), sortMonByFeet);
        this.sceneDirector = director;
        this.sceneStage = stage;
        this.cutsceneActive = true;
        player.inputLocked = true;
        this.setPlayerVisible(false);
        let held = true;
        return {
            scene: this,
            director,
            stage,
            points: new Map([...this.map.anchors, ...this.stationPoints]),
            spawn: { ...this.spawnPoint },
            isLive: () => held && visit() && !director.cancelled,
            release: () => {
                if (!held) return;
                held = false;
                stage.destroyAll();
                director.clearStripes();
                if (!visit() || this.sceneStage !== stage) return;
                this.sceneDirector = undefined;
                this.sceneStage = undefined;
                this.cutsceneActive = false;
                if (this.player === player) {
                    player.inputLocked = false;
                    this.setPlayerVisible(true);
                }
                this.restoreCameraFollow();
            },
        };
    }

    /**
     * The camera back on the walker after a scene moved it. Nothing to do once
     * the scene has shut down: Phaser's camera manager has no `main` then
     * (PMD-ONLINE-T), and the walker is destroyed.
     */
    protected restoreCameraFollow(): void {
        const camera = this.cameras?.main;
        const sprite = this.player?.sprite;
        if (!camera || !sprite?.scene) return;
        refollowWalker(camera, sprite);
    }

    /**
     * The story playing on this map, cast by cast, for a renderer other than
     * Phaser (the camp's 3D view, ticket #3303): copies of the stage's
     * actors, empty with no story on. Read-only — the stage stays this
     * scene's.
     */
    protected stageActorFrames(): StageActorFrame[] {
        return this.sceneStage?.actorFrames() ?? [];
    }

    /**
     * A story's emotion glyphs up on this map now (`CutsceneDirector.emote`),
     * for a renderer other than Phaser: each with the feet of the body it
     * pops over. Empty with no story on, or no glyph up.
     */
    protected stageEmoteFrames(): DirectorEmote[] {
        return this.sceneDirector?.activeEmotes() ?? [];
    }

    /**
     * The animation a body on this map shows now (`PMDAnimationDriver.shownAnimation`):
     * 'self' for the walker, else a peer's ghost; null for a body not
     * standing here. A second renderer (the home's and the camp's 3D views)
     * plays the same one, so an emote's Dance shows there too.
     */
    protected bodyAnimation(key: string): string | null {
        const driver = key === 'self' ? this.player?.driver : this.ghostLayer?.body(key)?.driver;
        return driver?.shownAnimation ?? null;
    }

    /** Story scenes stage the cast as actors; the live player hides meanwhile. */
    protected setPlayerVisible(visible: boolean): void {
        this.player?.sprite?.setVisible(visible);
        this.player?.shadow?.setVisible(visible);
    }

    // ─── helpers ───

    /**
     * Awaitable fade to black. Settles on the arrival fade-in taking the
     * effect over as well as on its own completion — read `fadeCameraToBlack`
     * before touching this; waiting on `FADE_OUT_COMPLETE` alone wedges the
     * scene for good.
     */
    protected fadeOut(ms: number): Promise<void> {
        return fadeCameraToBlack(this.cameras.main, ms, CAMERA_FADE_EVENTS);
    }

    /** True while this visit to the map is the live one (a later visit, or a shutdown, ends it). */
    protected currentVisit(): () => boolean {
        const visit = this.lightingVisit.current();
        return () => visit() && this.scene.isActive();
    }

    /**
     * Hand a story scene to the region map it happens on
     * (`region-story-handoff.ts`, R85): the walker held, this map faded out,
     * and the region loaded behind the curtain with the scene in its data
     * and, for a scene that returns, where the walker stands now. The region
     * plays it on arrival and records the beat; this records nothing.
     *
     * False, with nothing done, when the scene waits for the region's
     * painting (`waitsForPainting`) and it is not in the texture cache within
     * a story painting's wait: the caller tells the scene over its own
     * painting, as it did before the regions were walkable. A painting that
     * loads here is the one the region draws (`queueDistrictAssets` skips a
     * held texture), so a story never stands on the missing-painting
     * stand-in. True once handed off, or when this map was left on the way.
     */
    protected async handOffRegionStory(story: RegionStory, alive: () => boolean): Promise<boolean> {
        const row = REGION_STORIES[story.beat];
        return this.handOffStoryScene(
            {
                scene: row.scene,
                painting: row.waitsForPainting ? { key: regionPaintingTextureKey(story.beat), path: regionStoryPainting(story.beat) } : null,
                returns: row.returns,
                data: back => regionStoryHandOffData({ story, back }),
            },
            alive,
        );
    }

    /**
     * Hand a story scene to the guild hall (`guild-hall-story.ts`), as
     * `handOffRegionStory` hands one to a region: the hall's painting first,
     * then the walker held, this map faded out and the hall loaded with the
     * scene and the way back. False, with nothing done, when the hall's
     * painting does not load: the caller tells it over the `guild-hall`
     * painting instead.
     */
    protected async handOffGuildHallStory(story: GuildHallStory, alive: () => boolean): Promise<boolean> {
        return this.handOffStoryScene(
            {
                scene: Scenes.GuildHall,
                painting: GUILD_HALL_STORY_PAINTING,
                returns: true,
                data: back => guildHallStoryHandOffData({ story, back }),
            },
            alive,
        );
    }

    /** The hand-off both of those make (see `handOffRegionStory`). */
    private async handOffStoryScene(
        to: {
            scene: Scenes;
            painting: { key: string; path: string } | null;
            returns: boolean;
            data: (back: RegionStoryBack | null) => object;
        },
        alive: () => boolean,
    ): Promise<boolean> {
        if (to.painting) {
            const painted = await loadStoryImage(this, to.painting.key, to.painting.path, BACKDROP_LOAD_TIMEOUT_MS);
            if (!alive()) return true;
            if (!painted) return false;
        }
        const sprite = this.player?.sprite;
        const back = to.returns && sprite
            ? { scene: this.scene.key as Scenes, at: { x: sprite.x, y: sprite.y }, facing: this.player.direction }
            : null;
        await this.leaveFor(to.scene, () => this.transitionToLazy(to.scene, to.data(back)), { fadeMs: 500, live: alive });
        return true;
    }

    /**
     * A CDN path as a URL, through the one joiner (`AssetService`). Public
     * for the story staging kit, which loads a cutscene backdrop on the
     * scene it is handed (`base/story-backdrops.ts`).
     */
    assetUrl(path: string): string {
        return this.assetService.getAssetUrl(path);
    }

    /** One story key to prose (a missing key renders AS the key, doc 14 §3). */
    protected storyText(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** An item's name in the player's language. */
    protected itemText(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.storyText(key, params));
    }

    /**
     * Whether this scene's camera treats a map smaller than the view as
     * `district-letterbox.ts` says: zoom a step if a step covers it, else
     * centre it over a backdrop. Every outdoor map does; the home ROOM
     * (an interior on the same scene class) frames itself and says no.
     */
    protected letterboxesSmallMap(): boolean {
        return true;
    }

    /**
     * A scene that drives its own camera's zoom (the café's close camera on a
     * phone) re-rasters every district label at the new one, as a viewport fit does.
     */
    protected setWorldTextZoom(zoom: number): void {
        if (this.baseWorldZoom === zoom) return;
        this.baseWorldZoom = zoom;
        for (const label of this.districtLabels) refreshWorldTextZoom(label, zoom, gameOf(this));
    }

    /**
     * A painted map whose painting did not load says so (ticket 5066: the six
     * region maps drew black with a 32 px missing-texture square for weeks,
     * and nothing but the console knew). The stand-in draws the ground and
     * the walls (`mountMissingPainting`), a line over the arrival point says
     * the painting is missing, and the miss is reported as a degradation, so
     * it reaches the issue tracker as well as the player.
     */
    private standInForMissingPainting(): void {
        const image = this.descriptor.image;
        if (!paintingMissing(this, image, belowTextureKey(this.descriptor))) return;
        console.error(`[District] ${this.descriptor.key}: painting '${image}' did not load; drawing the stand-in`);
        this.crashReports.captureDegradation('district/painting-missing', `Map painting did not load (${image})`, {
            'district.key': this.descriptor.key, 'district.image': image ?? '',
        });
        this.worldArt.below?.setVisible(false);
        mountMissingPainting(this, { width: this.map.widthPx, height: this.map.heightPx }, this.map.colliders);
        makeWorldTextReadable(
            this.addDistrictText(this.spawnPoint.x, this.spawnPoint.y - 28, this.storyText('story.district.paintingMissing'), 8, {
                color: '#ffffff',
                align: 'center',
                wordWrap: { width: 180 },
            }),
        )
            .setOrigin(0.5, 1)
            .setDepth(DISTRICT_DEPTHS.ghostLabel);
    }

    /** Crisp world text at this map's fixed zoom. */
    protected addDistrictText(
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
    ): Phaser.GameObjects.Text {
        const label = addWorldText(this, this.baseWorldZoom ?? this.descriptor.zoom, x, y, text, sizeWorldPx, overrides);
        // Any outdoor map's base zoom can move with the viewport now, so
        // every label re-rasters with it (`installDistrictViewportFit`).
        this.districtLabels.add(label);
        label.once('destroy', () => this.districtLabels.delete(label));
        return label;
    }

    /**
     * Coordinate picker: click anywhere to log that spot's world coords plus
     * the player's exact position — every anchor on a hand-painted map is a
     * first pass, so keep the logger handy.
     */
    private setupClickLogger(): void {
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            const sprite = this.player?.sprite;
            console.info(
                `[${this.descriptor.key} dev] click { x: ${Math.round(pointer.worldX)}, ` +
                    `y: ${Math.round(pointer.worldY)} }` +
                    (sprite
                        ? ` | player { x: ${Math.round(sprite.x)}, y: ${Math.round(sprite.y)} }`
                        : ''),
            );
        });
    }

    protected override onShutdown(): void {
        // A cutscene's map, stash panel and story box never outlive the map
        // they were shown on. The script stops on its own (its run ended
        // with the scene), and a line left open would sit over the next scene.
        if (this.cutsceneActive) {
            this.storyMap?.hide();
            this.stashLabels?.hide();
            this.storySay.close();
        }
        this.departure?.cancel();
        this.departure = undefined;
        this.interactableOwner = undefined;
        this.ownCardAsk++;
        this.closePeerCard();
        this.clickWalk.cancel();
        this.hideClickMarker();
        if (this.clickCursorShown) this.input?.setDefaultCursor?.('');
        this.clickCursorShown = false;
        this.releaseViewportFit?.();
        this.releaseViewportFit = undefined;
        this.baseWorldZoom = undefined;
        this.districtLabels.clear();
        this.lightingVisit.cancel();
        this.sceneStage?.destroyAll();
        this.sceneDirector?.clearStripes();
        this.sceneStage = undefined;
        this.sceneDirector = undefined;
        this.districtAmbience?.destroy();
        this.districtAmbience = undefined;
        this.exitMarkers?.destroy();
        this.exitMarkers = undefined;
        this.announcedExit = null;
        this.districtLighting?.destroy();
        this.districtLighting = undefined;
        this.releaseRunStart?.();
        this.releaseRunStart = undefined;
        this.rosterIdentitySubscription?.unsubscribe();
        this.rosterIdentitySubscription = undefined;
        this.leaderRefreshQueued = false;
        this.releaseHubMenuGate?.();
        this.releaseHubMenuGate = undefined;
        this.releaseOwnCardOpener?.();
        this.releaseOwnCardOpener = undefined;
        this.releasePeerCardOpener?.();
        this.releasePeerCardOpener = undefined;
        this.releaseTraveler?.();
        this.releaseTraveler = undefined;
        // A scene double built from the prototype has no injected service.
        this.faceHold?.set(this, false);
        // A story scene cut short by leaving (a party's run start followed
        // mid-line) ends as nobody's visit, so its own cleanup skips the
        // presence bit. Left at 1, it rode into the dungeon: the floor host
        // exempts an "in a scene" member from the turn clock, and a boss
        // floor holds its fight for them (owner report 2026-11-28).
        if (this.cutsceneActive) this.session.updateLocalStatus({ inCutscene: 0 });
        this.cutsceneActive = false;
        // …and a bed the story score held for it goes with it (the next scene plays its own music).
        this.releaseScoreClaim();
        this.chatterLayer?.destroy();
        this.chatterLayer = undefined;
        this.stationNpcs.clear();
        this.stationSitters.clear();
        this.clearInteractables();
        this.poiProps?.destroy();
        this.poiProps = undefined;
        this.poiNpcs = [];
        this.swappableKeepers.clear();
        this.keeperSwapping = false;
        // Bubbles must never leak across visits (doc 23 §2). The layer's own
        // shutdown hook runs after this and finds nothing left.
        this.chatLayer?.destroy();
        this.chatLayer = undefined;
        this.ghostLayer?.reset();
        this.player?.destroy();
        this.obstacles?.destroy(true, true);
        this.obstacles = undefined;
    }
}

function inRect(at: MapPoint, rect: Readonly<MapRect>): boolean {
    return at.x >= rect.x && at.x <= rect.x + rect.w && at.y >= rect.y && at.y <= rect.y + rect.h;
}

/**
 * An arrival with a `standAt` (the way back from a region story) stands
 * there and faces that way instead of at its spawn, held inside the map.
 * Any other arrival is the map's own.
 */
export function standArrivalAt(
    mounted: MountedDistrictMap,
    standAt: { at: MapPoint; facing: Direction8 } | null,
): MountedDistrictMap {
    if (!standAt) return mounted;
    const x = Math.min(Math.max(standAt.at.x, 0), mounted.data.widthPx);
    const y = Math.min(Math.max(standAt.at.y, 0), mounted.data.heightPx);
    return { ...mounted, spawn: { x, y }, facing: standAt.facing };
}

/** Two memo keys of the same length whose entries are the same objects. */
function sameKeys(a: readonly unknown[], b: readonly unknown[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
