import Phaser from 'phaser';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { inject, isDevMode } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadButton } from '@singularity/ngx-ui';

import { Scenes } from '../../../shared/enums/scenes';
import {
    CLUB_BAR,
    CLUB_BARFLY_TALK,
    CLUB_CAST,
    CLUB_CONTROLS_CARD,
    CLUB_DANCER_ANIMATIONS,
    CLUB_FLOOR,
    CLUB_PLAYER_ANIMATIONS,
    CLUB_PULSE,
    CLUB_SITTER_ANIMATIONS,
    CLUB_SPOTLIGHTS,
    CLUB_WALK,
    CLUB_ZOOM,
    DEFAULT_CHART_ID,
    type ClubCastMember,
} from '../config/rhythm.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { CLUB_BGM } from '../../../shared/config/music-registry';
import { getEmoteDef, resolveEmoteAnimation } from '../../../shared/config/emotes/emote-registry';
import { addWorldText } from '../../../shared/lib/canvas-text/canvas-text';
import { renderScaleOf } from '../../../shared/lib/canvas-text/device-pixel-canvas';
import {
    addReadableWorldText,
    canvasTextScaleOf,
    cssPxPerGamePx,
    screenTextSize,
} from '../../../shared/lib/canvas-text/screen-text-size';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { itemNameLine, itemNameText } from '../../../shared/lib/items/item-name';
import { translateLine, type LogParams } from '../../../shared/lib/log-line/log-line';
import { hasLiveTextureFrame } from '../../../shared/lib/pokemon-sprite/animation-lifetime';
import {
    CONTROLS_CARD_CHIP,
    CONTROLS_CARD_HELP_BUTTON,
    CONTROLS_CARD_HELP_KEY,
    ControlsCardClock,
    controlsCardLines,
} from './club-controls-card';
import { HubWorldPlayer } from '../../../core/scenes/hub-props/HubWorldPlayer';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { PhaserLoopPark } from '../../../shared/lib/rendering/phaser-park';
import { fillGradientRect } from '../../../shared/lib/rendering/gradient-fill';
import { AppEvents } from '../../../shared/events';
import { mountSceneChat } from '../../multiplayer/lib/chat/scene-chat-layer';
import type { SceneChatBody, SceneChatLayer } from '../../multiplayer/lib/chat/scene-chat-layer';
import type { ChatBubbleManager } from '../../multiplayer/lib/chat/chat-bubbles';
import { AppearanceService } from '../../../core/services/appearance/appearance.service';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { StorySayService } from '../../story/services/story-say.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { EnterClaimService } from '../../../core/services/input/enter-claim.service';
import { MusicService } from '../../../core/services/music/music.service';
import { RhythmEffectsService } from '../services/rhythm-effects.service';
import { RhythmService } from '../services/rhythm.service';
import { STADIUM_GUILD_MARKS } from '../services/stadium-guild-marks';
import { SaveService } from '../../../core/services/save/save.service';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { nearestWithin } from '../../../core/scenes/district-kit/district-map';
import { ClickWalk, isWalkPress, pressWalksGround, suppressCanvasContextMenu } from '../../../core/scenes/district-kit/click-walk';
import type { ClickWalkEnd, ClickWalkTarget } from '../../../core/scenes/district-kit/click-walk';
import { hideClickWalkMarker, showClickWalkMarker } from '../../../core/scenes/district-kit/click-walk-marker';
import type { StageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import { angleToDir8 } from '../../../shared/lib/grid/grid-util';
import {
    clubCounterCollider,
    clubGround,
    clubTargetInReach,
    pickClubClickTarget,
    type ClubClickCandidate,
} from './club-click-walk';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { buildColliders } from '../../../core/scenes/district-kit/district-plumbing';
import { installDistrictPhysics } from '../../../core/scenes/district-kit/district-physics';
import { PeerGhostLayer } from '../../town/scenes/district/peer-ghosts';
import type { GhostSprite } from '../../town/scenes/district/peer-ghosts';
import { townGhostLabel, visibleTownPeers } from '../../multiplayer/lib/town-peers';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { HubMenuService } from '../../../core/services/town-menu/hub-menu.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { RaidScheduleService } from '../../dungeon/services/raid-schedule.service';
import { runDisplayName } from '../../story/config/run-display-name';
import { dir8ToHeading } from '../../../shared/lib/grid/heading';
import { townPose } from '../../multiplayer/lib/presence-pose';
import type { RunStartPayload } from '../../multiplayer/lib/protocol';
import { TownRunFollow, claimRunStartSlot } from '../../town/scenes/district/town-run-follow';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import {
    approachZoom,
    beatPulse,
    clubWalkBounds,
    dancerSpots,
    floorRingStep,
    floorTileColour,
    pickBarflyLine,
    floorTiles,
    sortClubActor,
    spotlightAngleDeg,
    starEntry,
    starLobbyLine,
    stoolSpots,
    resolveClubVisit,
    wardrobePresence,
    castSettledWithin,
    type FloorTile,
} from './club-stage';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-cancelled';
import { coneTriangle, hueRing } from '../../../shared/lib/lights/rgb-rig';

/** Scene data: where to go back to when the player leaves the club. */
export interface ClubSceneData {
    /** Scene key to return to. Defaults to the hub. */
    from?: string;
    /** Chart to offer. Defaults to Stadium Rave. */
    chartId?: string;
}

/** Sprite scale on this stage — the canvas is 1920x1080 at camera zoom 1. */
const DANCER_SCALE = 3;
const STAR_SCALE = 3.6;
const DJ_SCALE = 2.9;
const BAR_SCALE = 2.7;
/** Half-width of the star's lane; the crowd is pushed out of it. */
const STAR_CLEARANCE = 180;

/** The horizon: wall above, dance floor below. */
const FLOOR_Y = 700;
/** Stage centre — left of screen centre, because the bar owns the right. */
const STAGE_CX = 820;
const RIG_Y = 40;
const CONE_LENGTH = 980;
const CONE_SPREAD_DEG = 7;

/**
 * Draw order. Spelled out because this room now has sixteen Pokémon, a bar
 * they can stand behind and a floor they reflect in, and "why is the barkeep
 * in front of his own counter" is not a question worth rediscovering.
 *
 * ## The gap between 8 and 40 is where the bodies are
 *
 * Nothing that STANDS ON THE FLOOR has a number here any more. The crowd, the
 * two on the stools, the star, the DJ and (since the walker landed) the player
 * are all y-sorted into the districts' one actor band by `sortClubActor` —
 * which lands between ~25.3 and ~25.7 for this room's floor, i.e. inside the
 * hole in this table. Fixed depths per ROLE cannot express "in front of":
 * they give the same answer from every side, so a player walking down the
 * floor would draw over a dancer they are standing behind.
 *
 * The two exceptions are the ones who are NOT on the floor:
 * - `barkeep` is behind his own counter (`barFront`), permanently, and never
 *   moves — sorting him by his feet would put him on top of it.
 * - `doorway` is a hole in the floor, not a thing standing on it.
 *
 * The overhead band starts at 40 rather than the 20 it shipped at for exactly
 * one reason: the actor band is at 25, so a cone at 20 would be light drawn
 * UNDER the dancers it is lighting.
 */
const DEPTH = {
    wall: 0,
    farScenery: 1,
    floor: 2,
    sheen: 3,
    /** The way out, painted into the floor at the front-left. */
    doorway: 3.5,
    reflection: 4,
    /** Where a click walk ends (`click-walk-marker.ts`): on the floor, over its mirrors. */
    clickMarker: 4.5,
    barBack: 5,
    barkeepShadow: 6,
    barkeep: 7,
    /** The counter itself — in front of the keeper, behind the customers. */
    barFront: 8,
    // ~25.3–25.7: every body on the floor, y-sorted. See `sortClubActor`.
    cone: 40,
    haze: 42,
    spark: 44,
    /**
     * A teammate's floating name label — never y-sorted; it is UI, not a body
     * (the districts' `ghostLabel`). Just UNDER the room's own nameplates, so
     * a crowded floor can never bury the star's plate under peer names.
     */
    ghostLabel: 49,
    text: 50,
} as const;

/**
 * How far below a dancer's own origin their reflection's origin sits. The
 * sprite's origin is its centre, so this is roughly half a body plus half of
 * the squashed mirror — measured by eye at `DANCER_SCALE`, which is the only
 * scale anything reflected is drawn at.
 */
const REFLECTION_DROP = 74;

/**
 * How a reflection differs from the thing it reflects: squashed towards the
 * floor line, dimmed, and tinted the room's own violet. Named because the
 * squash is arithmetic as well as art — an accessory's mirror has to land on
 * the same floor as the body's, and `updateWornReflections` derives its
 * position from this exact number.
 */
const REFLECTION_SQUASH = 0.62;
const REFLECTION_ALPHA = 0.22;
const REFLECTION_TINT = 0x8f7dff;

/** Texture minted once for the room's particles — see `ensureSparkTexture`. */
const SPARK_TEXTURE = 'pmd-club-spark';

/**
 * The way out, front-left on the dance floor.
 *
 * At the FRONT rather than in the back wall because the camera looks into
 * this room from its entrance: the way out is towards the viewer, and the
 * back wall is already carrying the booth, the speaker stacks, the stage and
 * the bar. `x` is the centre of the steps and `y` their top edge, which is
 * also the point the walk-up radius is measured from.
 */
const DOOR = { x: 210, y: 1000, halfWidth: 110 } as const;
/** The doorway's walk-up: a way out, so a click that does not walk to bare floor does not walk there either. */
const WAY_OUT: ClubTarget['id'] = 'leave';

/** Keys that are only half of a chord: pressing Shift to type `?` must not put the card away first. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

/**
 * A thing on the floor you can walk up to and press E at.
 *
 * `x`/`y` is the point the RADIUS is measured from — a spot on the floor you
 * can actually stand next to. `labelX`/`labelY` is where the prompt hangs,
 * which is a different question: the bar's point is under its counter and its
 * label belongs above it. Two plain numbers rather than a second `MapPoint`
 * so that positioning the label allocates nothing, sixty times a second.
 */
interface ClubTarget extends MapPoint {
    id: 'dance' | 'bar' | 'barfly' | 'leave';
    labelX: number;
    labelY: number;
    /** i18n key for the prompt's label, WITHOUT the `[E]`. */
    key: string;
    /** An item's name is a nested line, so it follows a language switch too. */
    params?: LogParams;
    act: () => void | Promise<void>;
}

/** A live, shown sprite's drawn box, for a click to hit; null for none. */
function spriteBox(sprite: Phaser.GameObjects.Sprite | null): ClubClickCandidate['box'] {
    if (!sprite?.active || !sprite.visible || typeof sprite.getBounds !== 'function') return null;
    const bounds = sprite.getBounds();
    return { left: bounds.x, top: bounds.y, right: bounds.x + bounds.width, bottom: bounds.y + bounds.height };
}

/** A sprite and the upside-down copy of it in the polished floor. */
interface Reflection {
    source: Phaser.GameObjects.Sprite;
    mirror: Phaser.GameObjects.Sprite;
    /** Floor line this pair mirrors about, for a body that never moves. */
    baseY: number;
    /**
     * A MOVING body's mirror instead tracks its source, this far below it.
     * Only the player has one — everybody else in this room stands still, and
     * a constant is cheaper than a subtraction sixty times a second.
     */
    dropY?: number;
    /**
     * The driver whose ACCESSORIES ride on this body, when it has one.
     *
     * A hat is not part of the body sprite — it is a separate image the rig
     * poses every `postupdate` (`PokemonAccessoryRig`), so a mirror that
     * copies only texture and frame reflects a bare head, and the wardrobe
     * stops at the waterline (owner 2026-09-22). Held as the DRIVER rather
     * than as its images because the set changes while the room is open: a
     * wardrobe save rebuilds the rig, and a teammate's hat arrives, changes
     * and leaves on the presence tick.
     */
    driver?: PMDAnimationDriver;
    /** One mirror per attachment image, reconciled against the rig each frame. */
    attachments?: Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image>;
}

/**
 * The Stadium — a club floor with a rhythm game in it (doc 26 §10.4).
 *
 * The operator's ask was "a stadium rave song, coloured ceiling spotlights
 * moving and dancing Pokémon using their dancing animations; talking to the
 * star dancer lets you jump into your own game". This scene is the room; the
 * game itself is `RhythmOverlayComponent` over the top of it, because the
 * highway is text and lines and the browser draws those better than a canvas
 * does (see that component's header).
 *
 * ## The second pass (owner playtest 2026-09-20)
 *
 * "The dance room leaves a lot to be desired. needs much more special
 * effects/lighting, changing rgb tiled flooring, maybe reflections, more
 * pokemon, scenery, a bar with stools, you can drink dream juice."
 *
 * All of that is here, and all of it is still **no new art** — see below. The
 * room now has six moving cones instead of four, a sixty-tile RGB floor that
 * rotates through a hue ring, mirror reflections of everybody standing on it,
 * fifteen Pokémon instead of seven, a DJ booth with speaker stacks, a back
 * wall of silhouettes, neon strips, a haze, drifting sparks, and a bar with
 * three stools that sells Dream Juice.
 *
 * ## No new art
 *
 * Every pixel here is either an existing sprite sheet or a primitive. The
 * lights are additive triangles redrawn per frame (`coneTriangle` +
 * `spotlightAngleDeg`); the room is rectangles, circles and one generated
 * 8×8 dot for the particles; the dancers are the ordinary manifest sprites
 * playing the `dance` emote's animation chain (`Dance -> Twirl -> Rotate ->
 * Idle`), which is exactly how the emote wheel already makes a Pokémon dance.
 * A species whose sheet has no `Dance` spins instead of rendering nothing —
 * that degrade is `resolveEmoteAnimation`'s, not a second safety net here.
 *
 * ## What it costs, measured
 *
 * The owner reported choppiness elsewhere in the same session, so this was
 * measured rather than asserted — headless Chromium on SwiftShader (software
 * rasterisation), `__pmdTestApi.frameStats()`, 1600x900, 2026-09-20:
 *
 * | scene | median fps |
 * |---|---|
 * | the square / Guild Grounds | 25-28 |
 * | this club, everything on | 14 |
 * | this club with the floor, haze, cast and five of six cones removed | 16-18 |
 *
 * Read that bottom row before optimising anything here: **an EMPTY club still
 * measures 16-18.** The gap to a district is not the content, it is that a
 * district is a tilemap — one textured quad — and this room is painted, so a
 * software rasteriser shades every pixel of it. Everything the second pass
 * added costs about 4 fps of 18 in that renderer, which is fill a real GPU
 * does not notice. Bisected individually: the six cones cost ~0 (one cone
 * measures the same as six), the fifteen Pokémon cost ~1, the floor and haze
 * together ~3, and the wall's gradient ~2.
 *
 * Two things were still changed on the strength of it, because both were free:
 * the RGB floor is ONE `Graphics` rather than sixty `Rectangle`s (Phaser
 * Shapes are not batched — that was 59 needless draw calls a frame), and the
 * haze is a 380px band on the horizon rather than a full-screen additive wash
 * (1.7M fewer blended pixels a frame).
 *
 * Per frame the scene now does: six `Graphics.clear()` + one triangle each,
 * one texture/frame compare per reflection (~10), and one integer compare for
 * the floor. The floor's geometry is rebuilt only when the hue ring turns —
 * ~8 times a second at the shipped period, so ~52 frames in 60 touch it not at
 * all. Everything else that moves (neon strips, speaker drivers, disco
 * speckle, the record, sparks) is a Phaser tween or the particle emitter, i.e.
 * no per-frame JavaScript of ours.
 *
 * ## You DO walk in here now (owner playtest 2026-09-20)
 *
 * "I can't see myself moving around the room at all. Not sure if its a
 * rendering / zindex issue."
 *
 * It was neither: there was no avatar. The room shipped with a left/right
 * SELECTOR over two fixed targets, on the reasoning that a walkable interior
 * would need `DistrictScene`'s whole apparatus for a room with one
 * conversation in it. That reasoning expired when the room grew a bar with
 * three stools, a DJ, a plinth, speaker stacks and fifteen Pokémon.
 *
 * It did not, in the end, need the apparatus — only the IDIOM:
 *
 * - The avatar is a `HubWorldPlayer` on the player's real leader (the same
 *   class, the same species, the same accessories the square walks around
 *   with), so analog/octant movement, the stick deadzone, WASD, the arrows
 *   and the touch pad are all inherited rather than rewritten.
 * - Interaction is `nearestWithin(BALANCE.walkUpPromptRadiusPx)` with ONE
 *   moving `[E]` prompt, exactly as a district station works. The selector,
 *   its left/right keys and its pad edges are gone — two input models
 *   fighting over the arrow keys is how a walker stops being able to walk.
 * - Depth is `sortClubActor`, the districts' feet-sort. See `DEPTH`.
 * - Movement is the square's (owner 2026-11-26: "it would be nice if
 *   movement controls are the same in the hub world and in the cafe and
 *   dance stadium"): the sprint is the walker's own at the square's pace in
 *   body lengths (`HubWorldPlayer.paceScale`), and a click or a tap walks,
 *   up to a walk-up first, through the outdoor maps' `ClickWalk`
 *   (`club-click-walk.ts`). Neither does anything during a song.
 *
 * What it does NOT have, and does not need: a tilemap, a following camera (the
 * room is one screen at zoom 1) or exit zones.
 *
 * ## Other people are in here now (owner 2026-09-21)
 *
 * "when in the stadium (dance room), it doesn't support multiplayer (players
 * aren't able to see each other in there, they get a different instance it
 * seems and their body remains in the hub world while they are in the dance
 * floor)."
 *
 * Two bugs wearing one coat, and both were the same omission: this room never
 * told the presence layer it existed. Adding `presence: 'club'` to the scene
 * registry fixes both at once —
 *
 * - **the corpse on the lawn.** Presence is last-writer-wins per peer and a
 *   district stops broadcasting when its scene shuts down, so a client that
 *   walked in here left its final `location: 'north'` standing in the Guild
 *   Grounds for everyone who stayed outside. `announceArrival` takes the
 *   club's turn to speak, on the first frame, before the avatar even loads;
 * - **the empty dance floor.** `peersIn('club')` is then a real guest list,
 *   and `PeerGhostLayer` — the districts' own reconcile, extracted rather than
 *   copied — draws it. No new netcode: the ghosts, the facing and the glide
 *   are doc 10 §2's, and all this room says for itself is that a body here is
 *   drawn at `CLUB_WALK.scale` and sorted by `sortClubActor`.
 *
 * ### One hall or one per party? Per party.
 *
 * Not a choice made in this file — presence rides the party's own Trystero
 * room, so `peersIn` can only ever return people you are already playing with,
 * and a shared hall would need a second room that nothing else in the game
 * has. It is also the safer default: it matches how the rest of the game pairs
 * people and it cannot drop a stranger into a private session. The cost is
 * that a solo player's Stadium is still empty of real players, which is the
 * thing an owner might reasonably want overturned — and overturning it is a
 * new room, not a change here.
 *
 * The rhythm game itself stays single-player. This is about SEEING each other
 * on the floor.
 *
 * ## Where you can and cannot walk
 *
 * `CLUB_WALK` is the box, and it is chosen so that three of the four things
 * you must not walk into need no collision at all — the DJ booth, the star's
 * plinth and the back wall all end ABOVE the box's top edge. The fourth, the
 * bar counter, hangs down into the floor band, so it is the one static
 * collider this room owns. The stools are deliberately not solid, for the
 * same reason a district's townsfolk are not: you walk past them, and the
 * feet-sort is what makes that read correctly.
 *
 * ## Leaving, and why Ⓑ no longer does it
 *
 * The doorway at the front-left is a walk-up target like any other, so [E],
 * Ⓧ on a pad and a tap on touch leave. Esc no longer does (owner
 * 2026-12-01): it is the game's menu key, and opens the town menu here as
 * it does on every town map.
 * Ⓑ was retired the moment this room got a walker: `HubWorldPlayer` reads Ⓑ
 * as RUN, in this room as in every other, so a club that also left on Ⓑ would
 * eject anybody who tried to run across it.
 *
 * ## Reduced motion
 *
 * The lights park (they do not go out), the floor keeps its rainbow and stops
 * rotating, the beat swell is zero, the sparks are never created and the
 * dancers hold their first frame. The note highway itself keeps moving under
 * the opt-out, because the notes moving IS the game — see the overlay's WCAG
 * note.
 */
export class ClubScene extends BaseScene {
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly music = inject(MusicService);
    private readonly rhythm = inject(RhythmService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly storySay = inject(StorySayService);
    private readonly storyState = inject(StoryStateService);
    private readonly save = inject(SaveService);
    private readonly appearance = inject(AppearanceService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly session = inject(PartySessionService);
    /** Mute & hide (doc 50 §10.3): a muted stranger is not drawn on the floor. */
    private readonly chat = inject(ChatService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly guildMarks = inject(STADIUM_GUILD_MARKS);
    private readonly hubMenu = inject(HubMenuService);
    /** Enter is ours only while a walk-up is in range; chat's the rest of the time. */
    private readonly enterClaim = inject(EnterClaimService);
    /** Says an emote performed on this floor to a screen reader (`mountSceneChat`'s `announce`). */
    private readonly announcer = inject(LiveAnnouncer);
    private readonly run = inject(DungeonRunService);
    private readonly raidSchedule = inject(RaidScheduleService);

    /** Drops this visit's Tab-menu veto — identity-checked, see the service. */
    private releaseHubMenuGate?: () => void;
    /** Gives back `session.onRunStart` — identity-checked, see `claimRunStartSlot`. */
    private releaseRunStart?: () => void;
    /** Releases `RhythmService.setFloorCompany` — who the results' Again sees here. */
    private releaseFloorCompany?: () => void;
    private readonly effects = inject(RhythmEffectsService);
    /**
     * The room drawn one frame in `lowEffectsClubDrawEvery` while a song
     * runs over it on the low-effects path (`followDrawRate`). Made on first
     * use, like every other per-visit hold here.
     */
    private drawRate?: PhaserLoopPark;
    private drawThrottled = false;
    /** The room's Follow / Stay prompt (doc 50 §7a.5), made on first use. */
    private runFollow?: TownRunFollow;

    private returnTo: string = Scenes.HubWorld;
    private chartId = DEFAULT_CHART_ID;
    private reducedMotion = false;

    private cones: Phaser.GameObjects.Graphics[] = [];
    private dancers: PMDAnimationDriver[] = [];
    private star: PMDAnimationDriver | null = null;
    /** Under the star's nameplate: a lobby somebody else has open, and its count. */
    private starLobbyLabel: Phaser.GameObjects.Text | null = null;
    /** The text it was last given, so it re-rasterises only on a change. */
    private starLobbyText = '';
    private reflections: Reflection[] = [];
    private clubVisitId = 0;
    private danceTimers: Phaser.Time.TimerEvent[] = [];

    private visitActive(visit: number): boolean {
        return visit === this.clubVisitId && this.scene.isActive();
    }

    /** The RGB floor: the tile geometry, the quads drawing it, the palette. */
    private tileDefs: FloorTile[] = [];
    private floorLayer: Phaser.GameObjects.Graphics | null = null;
    private palette: number[] = [];
    /** Ring step painted last frame; -1 forces the first paint. */
    private paintedStep = -1;

    /**
     * The player's own walker. Public because `__pmdTestApi.playerPos()` and
     * `walkerInput()` both read `scene.player.sprite` — the same shape every
     * district exposes, so a probe needs nothing club-specific to drive it.
     */
    player?: HubWorldPlayer;

    /**
     * Click (or tap) to walk (`club-click-walk.ts`): the walk under way, the
     * floor it walks over (built on first use each visit), the ring where a
     * ground click ends, and whether the pointing hand is up over a target.
     */
    private clickWalkState?: ClickWalk;
    private clickGround?: StageGround;
    private clickMarker?: Phaser.GameObjects.Graphics;
    private clickCursorShown = false;
    /** The two walk-ups with a body to click: the star and the talking barfly. */
    private starSprite: Phaser.GameObjects.Sprite | null = null;
    private barflySprite: Phaser.GameObjects.Sprite | null = null;

    /** Walk-up targets, the one prompt over them, and which one it is on. */
    private targets: ClubTarget[] = [];
    private nearestTarget: ClubTarget | null = null;
    private interactPrompt: Phaser.GameObjects.Text | null = null;
    /**
     * The controls card in the top-left corner (or the `[?] Controls` chip
     * it leaves behind): its text, its backing, its tap target, what they
     * were drawn for, and the clock that fades it (`club-controls-card.ts`).
     */
    private controlsText: Phaser.GameObjects.Text | null = null;
    private controlsPanel: Phaser.GameObjects.Graphics | null = null;
    private controlsHit: Phaser.GameObjects.Zone | null = null;
    private controlsSizeWorldPx = 0;
    private controlsShown = '';
    private controlsClock: ControlsCardClock | null = null;
    /** Pad edges for the card: Ⓨ brings it back, any other button puts it away. */
    private padHelpDown = true;
    private padOtherDown = true;
    /** Transient line under the bar ("Cheers!", "You are short…"). */
    private notice: Phaser.GameObjects.Text | null = null;
    private noticeTimer: Phaser.Time.TimerEvent | null = null;

    /** Pad edge state — gameplay polls, it does not listen (doc 10). */
    private padInteractDown = false;

    /** Hold-to-zoom: the key, and where the camera has got to. */
    private zoomKey: Phaser.Input.Keyboard.Key | null = null;
    private cameraZoom = 1;
    /** Last rhythm phase seen, so the scene reacts to transitions only. */
    private lastPhase = 'idle';
    /** Next wall-clock ms at which the dance animations get re-kicked. */
    private nextDanceRefresh = 0;
    /** One bar purchase at a time — the dialog is awaited, the pad is not. */
    private ordering = false;
    /** The Dream Bar Psyduck: talking now, and the line he said last (-1: none yet). */
    private barflyTalking = false;
    private barflyLastLine = -1;

    /** Peers on THIS dance floor (doc 26 §10.6; doc 50 §7.1) — see `syncPresence`. */
    private ghostLayer?: PeerGhostLayer;
    /** Chat bubbles over the walker and every ghost on the floor (doc 23 §2). */
    private chatLayer?: SceneChatLayer;
    /** Next wall-clock ms at which our own position goes on the wire. */
    private lastPresenceSync = 0;
    /** A ghost's source sprite, so its reflection dies with it. */
    private readonly ghostMirrorSources = new Map<string, GhostSprite>();
    /**
     * What the leader is wearing, as of the last wardrobe read or save.
     *
     * Kept on the scene because the two things that need it arrive in either
     * order: `bindWardrobe` resolves off a local profile read and the body off
     * a CDN fetch. Whichever lands second dresses the avatar (`buildPlayer`
     * applies this; the bind applies to the driver when there is one).
     */
    private accessoryIds: string[] = [];
    /** The worn slots' saved nudges (parent #7316), beside `accessoryIds` for the same reason. */
    private accessoryFit: AccessoryFit = {};

    constructor() {
        super(Scenes.Club);
    }

    protected override onInit(data?: object): void {
        // Every entry sets both, from its own payload (`resolveClubVisit`):
        // a "set it when given" field on a reused scene is the previous
        // visit's answer to where the door leads.
        const visit = resolveClubVisit(data as ClubSceneData | undefined);
        if (visit.missingFrom && isDevMode()) {
            console.warn(
                `[Club] entered without a 'from' — leaving will go to ${visit.returnTo}. ` +
                    'Pass { from: this.scene.key } from whatever opened the Stadium.',
            );
        }
        this.returnTo = visit.returnTo;
        this.chartId = visit.chartId;
    }

    protected override onPreload(): void {}

    /**
     * Ready (the curtain lifts, `BaseScene.create`) once the cast has
     * arrived, or `BALANCE.stadiumCastWaitMs` has gone by: the room is drawn
     * at once and its cast a sheet at a time, and a curtain that lifted with
     * the room let the dancers pop in after it (doc 66 §4).
     */
    protected override onCreate(): Promise<void> {
        const visit = ++this.clubVisitId;
        return this.castReady(this.buildVisit(), visit);
    }

    /**
     * The room's own wait for its cast. A cast that fails is reported and
     * still lets the curtain up. A visit left while it waited (`onShutdown`
     * moves `clubVisitId` on) publishes no arrival (`SceneLoadCancelled`),
     * so an old wait never lifts a later visit's curtain early.
     */
    private async castReady(cast: Promise<void>, visit: number): Promise<void> {
        void cast.catch(this.crashReports.reportRejection('club/cast'));
        await castSettledWithin(cast, BALANCE.stadiumCastWaitMs);
        if (visit !== this.clubVisitId) throw new SceneLoadCancelled();
    }

    /** Everything a visit builds, all of it now; resolves when the cast has loaded (`castReady`). */
    private buildVisit(): Promise<void> {
        this.reducedMotion = prefersReducedMotion();
        // Before the walker: `HubWorldPlayer` registers its own `update`
        // handler, and Arcade must already be stepping by hand when it does
        // (the districts' ordering, and their reason — a fixed 60Hz step packs
        // 0/1/2 steps into a rendered frame, and this room renders slowly).
        installDistrictPhysics(this);
        this.buildRoom();
        this.buildFloor();
        this.buildDoorway();
        this.buildBar();
        this.buildRig();
        this.buildTargets();
        this.buildSparks();
        const cast = this.buildCast();
        // Chat bubbles over everyone on the floor — the districts' one layer,
        // mounted once a visit. A speaker's body is looked up per line, so a
        // walker or ghost still loading simply has no bubble yet. This room
        // is a painting at zoom 1 with bodies drawn at `CLUB_WALK.scale`, so
        // the bubble's world sizes scale with them.
        this.chatLayer = mountSceneChat({
            scene: this,
            body: key => this.chatBody(key),
            textSizeWorldPx: 8 * CLUB_WALK.scale,
            maxWidthPx: 110 * CLUB_WALK.scale,
            reducedMotion: prefersReducedMotion(),
            announce: text => void this.announcer.announce(text, 'polite'),
            listen: handler => this.onBus(AppEvents.CHAT_BUBBLE, handler),
            isActive: () => this.scene.isActive(),
        });
        void this.buildPlayer();
        this.installClickWalk();

        // The FIRST thing on the wire, before the walker's own sheet has even
        // been asked for: "I am in the club now." Everything else this scene
        // does about multiplayer is a consequence of that one line arriving —
        // see `syncPresence`.
        this.announceArrival();

        // Stadium runs in the party become discoverable — listening only. A
        // run starts on the dance action, never on entry (doc 26 §10.6).
        this.rhythm.openDiscovery();
        // The results' Again reopens a lobby when anybody else is still here:
        // the star's own rule, read from the same floor.
        this.releaseFloorCompany?.();
        this.releaseFloorCompany = this.rhythm.setFloorCompany(() => this.peersHere().length);

        this.music.play(CLUB_BGM, { loop: true, fadeInMs: 600 });

        this.installInteractKeys();
        // No Escape here: it opens the town menu in this room as in every
        // other (owner 2026-12-01, one menu key for the game). The doorway
        // is the way out.
        // The controls card: `?` brings it back, any other fresh key puts it
        // away (see `onControlsKey`).
        this.input.keyboard?.on('keydown', (event: KeyboardEvent) => this.onControlsKey(event));

        // The Esc / START menu (doc 08) is town-wide, and the dance floor is
        // town. This room's veto is the highway: START is one of the rhythm
        // input's own buttons while a run is up (`rhythm-input.ts`), and a
        // menu over the notes would take the arrows the chart is asking for.
        // A drink confirm is the other — `canInteract` already refuses both.
        this.releaseHubMenuGate = this.hubMenu.setSceneGate(
            () => !this.rhythm.active() && !this.ordering,
        );

        // The dance floor is town, so a party run start is honoured here too
        // (doc 50 §7a.5) — the room is not a `DistrictScene`, so it takes
        // the slot itself, on the same terms the maps do.
        this.releaseRunStart?.();
        this.releaseRunStart = claimRunStartSlot(this.session, payload =>
            this.onPartyRunStart(payload),
        );

        // Hold-to-zoom. A HELD key, so it is `addKey` + `isDown` every frame
        // (the walker's SHIFT-run idiom), not a keydown listener — a keydown
        // repeat rate is the OS's, and this has to answer to the beat.
        // Z is free in this room: the only other claimant in the game is the
        // dungeon's Z-target (`dungeon-player.ts`), which is a different
        // scene, and `input-bindings.config.ts` (the remappable actions) does
        // not name it at all. The dungeon's binding is untouched.
        if (!this.reducedMotion) {
            this.zoomKey = this.input.keyboard?.addKey('Z') ?? null;
        }
        return cast;
    }

    protected override onUpdate(time: number, delta: number): void {
        // The beat the room moves to. The club's ambience IS the chart's
        // track, so the audio clock is on the beat whether or not a run is
        // up; the scene clock only stands in when the browser will not say.
        const clock = this.music.positionMs() ?? time;
        const pulse = this.reducedMotion ? 0 : beatPulse(clock) * CLUB_PULSE.amplitude;

        this.updateCones(time, pulse);
        this.updateFloor(time, pulse);
        this.updateReflections();
        this.updateWalker();
        this.updateZoom(delta);
        this.syncPresence(delta);
        this.pollPad();

        const phase = this.rhythm.phase();
        if (phase !== this.lastPhase) {
            // A run stops the music to play the chart from the top. Hand the
            // room its own ambience back the moment the run stops being
            // JUDGED — the results panel used to sit over a silent club.
            // Never while a synchronized run holds the track: the ambience IS
            // the chart's file, and restarting it would undo a shared start
            // or a recovery seek.
            const wasRunning = this.lastPhase === 'leadIn' || this.lastPhase === 'playing';
            const nowRunning = phase === 'leadIn' || phase === 'playing';
            const handBack = (wasRunning && !nowRunning) || (this.lastPhase !== 'idle' && phase === 'idle');
            if (handBack && !this.rhythm.holdsMusic()) {
                this.music.play(CLUB_BGM, { loop: true, fadeInMs: 400 });
            }
            this.lastPhase = phase;
        }
        this.followDrawRate();

        this.updatePrompts();
        this.updateStarLobby();

        // PMD dance animations are short and not all of them loop; re-issuing
        // the play call is cheaper than inspecting each manifest's repeat.
        if (time >= this.nextDanceRefresh) {
            this.nextDanceRefresh = time + 4000;
            if (!this.reducedMotion) this.kickDance();
        }
    }

    /**
     * While a song runs on the low-effects path (a phone, or a Low video
     * verdict: `RhythmEffectsService`), the room is backdrop behind the
     * highway, and its six additive cones over a full-screen floor were what
     * made the owner's phone hot (2026-11-06). So it is drawn one frame in
     * `lowEffectsClubDrawEvery` (20 a second at 60 Hz) and still SIMULATED
     * every frame: presence, the ghosts, the music hand-back above and the
     * pad all keep the frame rate. Nothing judged reads the canvas. A desktop
     * keeps every frame.
     */
    private followDrawRate(): void {
        const throttle = this.rhythm.running() && this.effects.low();
        if (throttle === this.drawThrottled) return;
        this.drawThrottled = throttle;
        this.drawRate ??= new PhaserLoopPark();
        if (throttle) this.drawRate.throttle(this.game, BALANCE.stadiumRender.lowEffectsClubDrawEvery);
        else this.drawRate.wake();
    }

    protected override onShutdown(): void {
        ++this.clubVisitId;
        this.drawRate?.wake();
        this.drawThrottled = false;
        for (const timer of this.danceTimers) timer.remove();
        this.danceTimers = [];
        for (const entry of this.reflections) this.destroyReflection(entry);
        // A run must not outlive the room it was started in: `abandon` settles
        // it (the notes played are still paid for) and then takes the overlay
        // down, which a bare `quit` no longer does — it leaves the results
        // panel standing, and over a scene change that panel would float on
        // the next map.
        if (this.rhythm.active()) void this.rhythm.abandon();
        // After the abandon: its settle has already said goodbye to the run.
        // Closing discovery cancels whatever is still in flight — an entry,
        // clock samples, the heartbeat — so nothing lands on the next scene.
        this.rhythm.closeDiscovery();
        this.releaseHubMenuGate?.();
        this.releaseHubMenuGate = undefined;
        this.releaseRunStart?.();
        this.releaseRunStart = undefined;
        this.releaseFloorCompany?.();
        this.releaseFloorCompany = undefined;
        this.noticeTimer?.remove();
        this.noticeTimer = null;
        // The bodies go with the room. Our own departure is announced by
        // whatever scene we hand over to — every world scene broadcasts its
        // own `location` on the first frame, which is exactly the step this
        // room used to skip (see `announceArrival`).
        this.chatLayer?.destroy();
        this.chatLayer = undefined;
        this.ghostLayer?.reset();
        this.ghostLayer = undefined;
        this.ghostMirrorSources.clear();
        this.accessoryIds = [];
        this.accessoryFit = {};
        this.lastPresenceSync = 0;
        this.cones = [];
        this.dancers = [];
        this.star = null;
        // The label goes with the display list. Kept, the next visit's first
        // frames wrote to it before the star had loaded and made its own
        // (`updateText` on a destroyed Text: "reading 'drawImage'" of null).
        this.starLobbyLabel = null;
        this.starLobbyText = '';
        this.reflections = [];
        this.tileDefs = [];
        this.floorLayer = null;
        this.palette = [];
        this.paintedStep = -1;
        this.targets = [];
        this.setNearestTarget(null);
        this.interactPrompt = null;
        this.clickWalkState?.cancel();
        this.hideClickMarker();
        if (this.clickCursorShown) this.input?.setDefaultCursor?.('');
        this.clickCursorShown = false;
        this.clickGround = undefined;
        this.starSprite = null;
        this.barflySprite = null;
        this.controlsText = null;
        this.controlsPanel = null;
        this.controlsHit = null;
        this.controlsSizeWorldPx = 0;
        this.controlsShown = '';
        this.controlsClock = null;
        // `barflyLastLine` is NOT reset: he remembers his last saying across
        // visits, so leaving and coming straight back never repeats it.
        this.barflyTalking = false;
        this.notice = null;
        this.zoomKey = null;
        this.cameraZoom = 1;
        // The walker owns its own lifetime (`PlayerLifetime` listens for the
        // scene's shutdown) — dropping the reference is all this side does.
        this.player = undefined;
    }

    // ------------------------------------------------------------ the room

    private buildRoom(): void {
        const { width, height } = this.scale;
        this.cameras.main.setBackgroundColor('#05020e');
        // The room's own edges, and the ONLY thing that keeps the hold-to-zoom
        // camera from showing past them. Deliberately the painting's extent
        // and not `CLUB_WALK`: that box is the FLOOR, the part of the room a
        // body may stand on, and a camera clamped to it could never show the
        // ceiling rig the zoom is rising out of. Both read their extent from
        // the same place — the 1920x1080 stage — so there is still one idea of
        // how big this room is.
        this.cameras.main.setBounds(0, 0, width, height);

        // Back wall: a vertical gradient rather than a flat fill, so the room
        // has a ceiling that falls away instead of a lid.
        const wall = this.add.graphics().setDepth(DEPTH.wall);
        // (Banded on Canvas: `gradient-fill.ts`.)
        fillGradientRect(wall, this, { x: 0, y: 0, w: width, h: FLOOR_Y }, [0x1b0d3c, 0x1b0d3c, 0x0a0520, 0x0a0520]);
        // Floor slab under the tiles, so the grout between them is not the
        // camera's background colour.
        wall.fillStyle(0x07041a, 1).fillRect(0, FLOOR_Y, width, height - FLOOR_Y);

        this.buildWallPanels();
        this.buildSilhouettes();
        this.buildSpeakers();
        this.buildBooth();
        this.buildStage();
        this.buildHaze();
    }

    /** Vertical wall ribs + two neon strips that breathe. */
    private buildWallPanels(): void {
        const { width } = this.scale;
        const ribs = this.add.graphics().setDepth(DEPTH.farScenery).setAlpha(0.5);
        ribs.fillStyle(0x2a1660, 1);
        for (let x = 40; x < width; x += 160) ribs.fillRect(x, 60, 26, FLOOR_Y - 120);

        for (const [index, y] of [150, 470].entries()) {
            const strip = this.add
                .rectangle(width / 2, y, width - 80, 10, index === 0 ? 0x3ddcff : 0xff3d7f)
                .setDepth(DEPTH.farScenery)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setAlpha(0.35);
            if (this.reducedMotion) continue;
            this.tweens.add({
                targets: strip,
                alpha: 0.7,
                duration: 1800 + index * 430,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });
        }
    }

    /**
     * A back wall of heads. Not sprites: fifteen animated Pokémon is already
     * the honest cost of this room, and a crowd reads as a crowd at this size
     * from silhouette alone.
     */
    private buildSilhouettes(): void {
        const { width } = this.scale;
        const crowd = this.add.graphics().setDepth(DEPTH.farScenery).setAlpha(0.72);
        crowd.fillStyle(0x140a30, 1);
        for (let i = 0; i < 22; i++) {
            const x = 30 + i * (width / 22) + ((i % 3) - 1) * 14;
            const bob = (i % 4) * 9;
            crowd.fillCircle(x, FLOOR_Y - 178 - bob, 30);
            crowd.fillRect(x - 26, FLOOR_Y - 178 - bob, 52, 182);
        }
    }

    /** Two speaker stacks, flanking the stage, pumping on the beat. */
    private buildSpeakers(): void {
        for (const side of [-1, 1]) {
            const x = STAGE_CX + side * 400;
            const box = this.add.graphics().setDepth(DEPTH.farScenery);
            box.fillStyle(0x140b2c, 1).fillRect(x - 58, FLOOR_Y - 300, 116, 300);
            box.lineStyle(3, 0x3a2470, 1).strokeRect(x - 58, FLOOR_Y - 300, 116, 300);
            box.fillStyle(0x0a0520, 1);
            box.fillCircle(x, FLOOR_Y - 232, 40);
            box.fillCircle(x, FLOOR_Y - 96, 54);

            const driver = this.add
                .circle(x, FLOOR_Y - 96, 40, 0xff3d7f)
                .setDepth(DEPTH.farScenery)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setAlpha(0.2);
            if (this.reducedMotion) continue;
            this.tweens.add({
                targets: driver,
                scale: 1.18,
                alpha: 0.42,
                duration: CLUB_PULSE.beatMs,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeOut',
            });
        }
    }

    /** The DJ booth, back left, with a spinning record on it. */
    private buildBooth(): void {
        const x = 250;
        const y = FLOOR_Y - 40;
        const booth = this.add.graphics().setDepth(DEPTH.farScenery);
        booth.fillStyle(0x201046, 1).fillRect(x - 150, y - 150, 300, 150);
        booth.lineStyle(4, 0x6a4bd0, 1).strokeRect(x - 150, y - 150, 300, 150);
        booth.fillStyle(0x2d1a63, 1).fillRect(x - 170, y - 166, 340, 22);

        const record = this.add
            .circle(x + 92, y - 84, 34, 0x0d0722)
            .setDepth(DEPTH.farScenery + 0.1)
            .setStrokeStyle(3, 0xffd23d, 0.8);
        if (this.reducedMotion) return;
        this.tweens.add({
            targets: record,
            angle: 360,
            duration: 2600,
            repeat: -1,
            ease: 'Linear',
        });
    }

    /** The star's plinth. */
    private buildStage(): void {
        // Top edge at the star's FEET, not at her waist: a plinth whose lip
        // crosses the sprite reads as a screen behind her instead of a step
        // she is standing on.
        const top = FLOOR_Y - 104;
        const stage = this.add.graphics().setDepth(DEPTH.farScenery);
        stage.fillStyle(0x1a0f3a, 1).fillRect(STAGE_CX - 200, top, 400, FLOOR_Y - top + 10);
        stage.fillStyle(0x2a1660, 1).fillRect(STAGE_CX - 212, top - 12, 424, 16);
        stage.lineStyle(3, 0x8a5cff, 1).strokeRect(STAGE_CX - 212, top - 12, 424, 16);
        stage.fillStyle(0x3ddcff, 0.3).fillRect(STAGE_CX - 212, top - 12, 424, 4);
        // A pool of light on the lip, so the star is standing IN something.
        stage.fillStyle(0xffd23d, 0.1).fillEllipse(STAGE_CX, top - 4, 300, 44);
    }

    /**
     * A wash of colour over the whole room, plus disco speckle.
     *
     * The speckle is fourteen small additive dots on independent alpha
     * tweens — a disco ball's throw, for the cost of fourteen tweens and no
     * per-frame work. Each dot is a fraction of a percent of the screen, so
     * it is nowhere near the "large area" a general flash needs, and it fades
     * rather than blinking.
     */
    private buildHaze(): void {
        const { width } = this.scale;
        // A BAND on the horizon, not a full-screen wash. Additive blending
        // over 1920x1080 is two megapixels of overdraw every frame for an
        // effect the six cones already provide; 340px of it reads the same
        // and is what the cones are rising out of.
        const haze = this.add.graphics().setDepth(DEPTH.haze).setBlendMode(Phaser.BlendModes.ADD);
        fillGradientRect(haze, this, { x: 0, y: FLOOR_Y - 260, w: width, h: 260 }, [0x000000, 0x000000, 0x2a0b4a, 0x2a0b4a], 0.42);
        fillGradientRect(haze, this, { x: 0, y: FLOOR_Y, w: width, h: 120 }, [0x2a0b4a, 0x2a0b4a, 0x000000, 0x000000], 0.42);

        const ball = this.add
            .circle(STAGE_CX, RIG_Y + 90, 44, 0xd8d0ff)
            .setDepth(DEPTH.farScenery)
            .setAlpha(0.75);
        this.add
            .rectangle(STAGE_CX, RIG_Y + 24, 8, 92, 0x3a2470)
            .setDepth(DEPTH.farScenery - 0.1)
            .setOrigin(0.5, 1);

        for (let i = 0; i < 8; i++) {
            const dot = this.add
                .circle(
                    120 + ((i * 421) % (width - 240)),
                    FLOOR_Y - 340 + ((i * 271) % 620),
                    7 + (i % 3) * 3,
                    0xffffff,
                )
                .setDepth(DEPTH.haze + 0.1)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setAlpha(0.12);
            if (this.reducedMotion) continue;
            this.tweens.add({
                targets: dot,
                alpha: 0.45,
                duration: 1200 + ((i * 173) % 1400),
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });
        }

        if (this.reducedMotion) return;
        this.tweens.add({
            targets: ball,
            scaleX: 0.82,
            duration: 2400,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    /**
     * The way out: steps down and out of the room, with a lit lintel over
     * them. Primitives, like everything else here — no new art.
     *
     * Drawn just above the floor's sheen and below the reflections, because
     * it is a hole in the floor rather than a thing standing on it, and the
     * walker who stands ON it is y-sorted far above either.
     */
    private buildDoorway(): void {
        const { height } = this.scale;
        const door = this.add.graphics().setDepth(DEPTH.doorway);
        // Three steps, each wider than the last, receding out of the room.
        for (let step = 0; step < 3; step++) {
            const half = DOOR.halfWidth + step * 26;
            const top = DOOR.y + step * 26;
            door.fillStyle(step % 2 === 0 ? 0x160c30 : 0x1d1040, 1);
            door.fillRect(DOOR.x - half, top, half * 2, height - top);
        }
        // The lintel: a lit bar over the opening, so it reads as a door and
        // not as a stain on the floor.
        door.fillStyle(0x2a1660, 1).fillRect(DOOR.x - DOOR.halfWidth - 14, DOOR.y - 26, DOOR.halfWidth * 2 + 28, 20);
        door.lineStyle(3, 0x5cff9b, 0.9).strokeRect(DOOR.x - DOOR.halfWidth - 14, DOOR.y - 26, DOOR.halfWidth * 2 + 28, 20);
        door.fillStyle(0x5cff9b, 0.16).fillEllipse(DOOR.x, DOOR.y + 6, DOOR.halfWidth * 2, 40);
    }

    // ----------------------------------------------------------- the floor

    /**
     * The RGB tiled floor, plus the sheen that sells the reflections.
     *
     * ONE `Graphics`, not sixty `Rectangle`s. Phaser's Shapes are not
     * texture-batched the way sprites are — each one flushes its own batch —
     * so the first pass spent sixty draw calls a frame on the floor alone,
     * and the club measured at half the district's framerate because of it
     * (12 fps against 26, headless, 2026-09-20). A Graphics is one draw call,
     * and the geometry rebuild it costs happens only when the hue ring turns:
     * ~8 times a second, not 60.
     */
    private buildFloor(): void {
        const { width, height } = this.scale;
        this.tileDefs = floorTiles(CLUB_FLOOR, width);
        this.palette = hueRing(CLUB_FLOOR.ringSize, CLUB_FLOOR.saturation, CLUB_FLOOR.value);
        const alpha = this.reducedMotion ? CLUB_FLOOR.reducedAlpha : CLUB_FLOOR.alpha;

        this.floorLayer = this.add.graphics().setDepth(DEPTH.floor).setAlpha(alpha);
        this.paintedStep = -1;

        // A dark gloss from the horizon down, so an upside-down sprite on top
        // of it reads as a reflection in a polished floor rather than as a
        // second Pokémon standing on its head.
        const sheen = this.add.graphics().setDepth(DEPTH.sheen);
        fillGradientRect(sheen, this, { x: 0, y: FLOOR_Y, w: width, h: height - FLOOR_Y }, [0x000000, 0x000000, 0x0d0726, 0x0d0726], 0.55);
    }

    private updateFloor(time: number, pulse: number): void {
        const layer = this.floorLayer;
        if (!layer) return;
        const step = floorRingStep(CLUB_FLOOR, time, this.reducedMotion);
        const base = this.reducedMotion ? CLUB_FLOOR.reducedAlpha : CLUB_FLOOR.alpha;

        // The swell is one property on one object, so it can run every frame;
        // the repaint rebuilds sixty quads of geometry, so it runs only when
        // the ring has actually turned.
        if (step !== this.paintedStep) {
            this.paintedStep = step;
            layer.clear();
            for (const tile of this.tileDefs) {
                layer.fillStyle(floorTileColour(this.palette, tile, step), 1);
                layer.fillRect(tile.x, tile.y, tile.width, tile.height);
            }
        }
        if (pulse !== 0) layer.setAlpha(base + pulse);
    }

    // ------------------------------------------------------------- the rig

    private buildRig(): void {
        const { width } = this.scale;
        // The truss the cones hang from.
        const truss = this.add.graphics().setDepth(DEPTH.farScenery);
        truss.fillStyle(0x241442, 1).fillRect(0, RIG_Y - 22, width, 26);
        truss.lineStyle(2, 0x4c2f8c, 1);
        for (let x = 20; x < width; x += 60) truss.lineBetween(x, RIG_Y - 22, x + 30, RIG_Y + 4);

        for (const def of CLUB_SPOTLIGHTS) {
            const graphics = this.add
                .graphics({ x: 0, y: 0 })
                .setDepth(DEPTH.cone)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setAlpha(this.reducedMotion ? 0.14 : 0.2);
            graphics.setData('def', def);
            graphics.setData('apexX', def.anchorX * width);
            this.cones.push(graphics);

            // The lamp body, so a parked cone still has something hanging
            // over it under the reduced-motion opt-out.
            this.add
                .rectangle(def.anchorX * width, RIG_Y + 6, 34, 26, 0x1a0e38)
                .setDepth(DEPTH.farScenery + 0.2)
                .setStrokeStyle(2, def.colour, 0.9);
        }
        this.updateCones(0, 0);
    }

    private updateCones(time: number, pulse: number): void {
        for (const graphics of this.cones) {
            const def = graphics.getData('def') as (typeof CLUB_SPOTLIGHTS)[number];
            const apexX = graphics.getData('apexX') as number;
            const angle = spotlightAngleDeg(def, time, this.reducedMotion);
            const cone = coneTriangle(apexX, RIG_Y, angle, CONE_LENGTH, CONE_SPREAD_DEG);
            graphics.clear();
            graphics.fillStyle(def.colour, 1);
            graphics.fillTriangle(cone.x1, cone.y1, cone.x2, cone.y2, cone.x3, cone.y3);
            if (pulse !== 0) graphics.setAlpha(0.2 + pulse);
        }
    }

    /**
     * Drifting sparks over the dance floor.
     *
     * Capped hard: one every 520ms with a 3.2s life is ~7 alive, and the
     * emitter is never built at all under the reduced-motion opt-out.
     */
    private buildSparks(): void {
        if (this.reducedMotion) return;
        const { width } = this.scale;
        this.ensureSparkTexture();
        this.add
            .particles(0, 0, SPARK_TEXTURE, {
                x: { min: 120, max: width - 120 },
                y: { min: FLOOR_Y + 40, max: 1040 },
                lifespan: 3200,
                speedY: { min: -70, max: -26 },
                speedX: { min: -16, max: 16 },
                scale: { start: 1, end: 0 },
                alpha: { start: 0.7, end: 0 },
                frequency: 520,
                quantity: 1,
                blendMode: Phaser.BlendModes.ADD,
            })
            .setDepth(DEPTH.spark);
    }

    /** An 8×8 white dot, minted once per texture registry. */
    private ensureSparkTexture(): void {
        if (this.textures.exists(SPARK_TEXTURE)) return;
        const dot = this.add.graphics().setVisible(false);
        dot.fillStyle(0xffffff, 1).fillCircle(4, 4, 4);
        dot.generateTexture(SPARK_TEXTURE, 8, 8);
        dot.destroy();
    }

    // ------------------------------------------------------------- the bar

    /**
     * The bar (owner playtest 2026-09-20). Counter, back shelf, bottles,
     * stools — all primitives, all in one place, all sized from `CLUB_BAR`.
     */
    private buildBar(): void {
        const bar = CLUB_BAR;

        // Back shelf, behind the keeper.
        const back = this.add.graphics().setDepth(DEPTH.barBack);
        back.fillStyle(0x160c30, 1).fillRect(bar.x + 20, bar.y - 250, bar.width - 40, 210);
        back.lineStyle(3, 0x4c2f8c, 1).strokeRect(bar.x + 20, bar.y - 250, bar.width - 40, 210);
        back.fillStyle(0x2a1660, 1).fillRect(bar.x + 30, bar.y - 150, bar.width - 60, 8);
        const bottleStep = (bar.width - 80) / Math.max(1, bar.bottles);
        for (let i = 0; i < bar.bottles; i++) {
            const bx = bar.x + 52 + bottleStep * i;
            const hue = [0x9b5cff, 0x3ddcff, 0xffd23d, 0xff3d7f][i % 4]!;
            back.fillStyle(hue, 0.85);
            back.fillRect(bx, bar.y - 196, 14, 46);
            back.fillRect(bx + 5, bar.y - 210, 4, 16);
        }

        // Stools. Seat + post + foot ring, in front of the counter.
        const stools = this.add.graphics().setDepth(DEPTH.barFront - 0.1);
        for (const spot of stoolSpots(bar, bar.stools, bar.stoolStepPx, bar.stoolInsetPx)) {
            stools.fillStyle(0x3a2470, 1).fillRect(spot.x - 7, spot.y, 14, 92);
            stools.fillStyle(0x6a4bd0, 1).fillEllipse(spot.x, spot.y, 74, 26);
            stools.lineStyle(4, 0x2a1660, 1).strokeEllipse(spot.x, spot.y + 58, 52, 14);
        }

        // The counter itself, last, so it stands in front of its own keeper.
        const counter = this.add.graphics().setDepth(DEPTH.barFront);
        counter.fillStyle(0x24123f, 1).fillRect(bar.x, bar.y, bar.width, bar.height);
        counter.fillStyle(0x6a4bd0, 1).fillRect(bar.x - 10, bar.y - 14, bar.width + 20, 18);
        counter.lineStyle(3, 0x8a5cff, 1).strokeRect(bar.x, bar.y, bar.width, bar.height);
        counter.fillStyle(0xffd23d, 0.18).fillRect(bar.x - 10, bar.y - 14, bar.width + 20, 4);

        this.nameplate(bar.x + bar.width / 2, bar.y - 272, 'story.rhythm.club.bar');
    }

    // ------------------------------------------------------------ the cast

    private async buildCast(): Promise<void> {
        const visit = this.clubVisitId;
        const danceRow = getEmoteDef('dance');
        const bar = CLUB_BAR;

        // The star, on her plinth, facing the room.
        const star = await this.spawn(CLUB_CAST.star, STAGE_CX, FLOOR_Y - 140, {
            scale: STAR_SCALE,
        });
        if (!this.visitActive(visit)) return;
        if (star) {
            // No reflection for the star: she is up on a plinth, and the
            // polished floor is below it. A mirror image of somebody who is
            // not standing on the mirror is the tell that it is a trick.
            this.star = star.driver;
            this.starSprite = star.sprite;
            this.playDance(star.driver, danceRow);
            this.nameplate(STAGE_CX, FLOOR_Y - 210, 'story.rhythm.club.star');
            this.starLobbyLabel = addReadableWorldText(this, 1, STAGE_CX, FLOOR_Y - 182, '', 18, {
                color: '#ffd76a',
                align: 'center',
            })
                .setOrigin(0.5)
                .setDepth(DEPTH.text)
                .setVisible(false);
        }

        // The DJ, up on the booth.
        const dj = await this.spawn(CLUB_CAST.dj, 250, FLOOR_Y - 210, {
            scale: DJ_SCALE,
        });
        if (!this.visitActive(visit)) return;
        if (dj) {
            this.dancers.push(dj.driver);
            this.playDance(dj.driver, danceRow);
            this.nameplate(250, FLOOR_Y - 290, 'story.rhythm.club.dj');
        }

        // The barkeep, behind his counter. He pours; he does not dance.
        const keep = await this.spawn(CLUB_CAST.barkeep, bar.x + bar.width / 2, bar.y - 42, {
            scale: BAR_SCALE,
            depth: DEPTH.barkeep,
            shadowDepth: DEPTH.barkeepShadow,
            animations: CLUB_SITTER_ANIMATIONS,
        });
        if (!this.visitActive(visit)) return;
        keep?.driver.setIdle('down');

        // The floor.
        const spots = dancerSpots(
            CLUB_CAST.crowd.length,
            { left: 210, right: 1430, frontY: 905, backY: 790 },
            STAR_CLEARANCE,
        );
        for (let i = 0; i < CLUB_CAST.crowd.length; i++) {
            const spot = spots[i]!;
            const driver = await this.spawn(CLUB_CAST.crowd[i]!, spot.x, spot.y, {
                scale: DANCER_SCALE,
            });
            if (!this.visitActive(visit)) return;
            if (!driver) continue;
            this.dancers.push(driver.driver);
            this.mirror(driver.sprite, spot.y + REFLECTION_DROP, undefined, driver.driver);
            // Stagger the start so the floor is a crowd, not a chorus line.
            this.danceTimers.push(this.time.delayedCall(spot.phaseMs, () => {
                if (this.visitActive(visit)) this.playDance(driver.driver, danceRow);
            }));
        }

        // The two on the stools.
        const stools = stoolSpots(bar, bar.stools, bar.stoolStepPx, bar.stoolInsetPx);
        for (let i = 0; i < CLUB_CAST.barflies.length && i < stools.length; i++) {
            const seat = stools[i]!;
            const sitter = await this.spawn(CLUB_CAST.barflies[i]!, seat.x, seat.y - 18, {
                scale: 2.5,
                animations: CLUB_SITTER_ANIMATIONS,
            });
            if (!this.visitActive(visit)) return;
            if (!sitter) continue;
            if (i === CLUB_BARFLY_TALK.seat) this.barflySprite = sitter.sprite;
            // `Sit` where the sheet has it, `Idle` where it does not — the
            // driver's own degrade, not a second one here.
            if (sitter.driver.hasAnimationInManifest('Sit')) sitter.driver.playNamed('Sit', 'up');
            else sitter.driver.setIdle('up');
        }
    }

    // ---------------------------------------------------------- the player

    /**
     * YOU, in the room (owner playtest 2026-09-20).
     *
     * A `HubWorldPlayer` on the real leader — the same class, and therefore
     * the same movement, that the square and every district builds. Nothing
     * about walking is re-implemented here: the analog/octant facing, the
     * stick's 0.15 deadzone, WASD, the arrows, SHIFT-to-run and the touch
     * pad's impersonated stick all come with the class.
     *
     * The three things this room DOES have to say:
     *
     * 1. **Scale.** A district draws its Pokémon at scale 1 under a camera
     *    zoomed to 3; this room is a painting at zoom 1, so the walker is
     *    drawn at the crowd's own `CLUB_WALK.scale` and is the same size as
     *    the dancers next to it. Arcade rescales the body with the sprite
     *    (`Body.updateBounds` reads the transform), so the 16×16 box becomes
     *    48×48 and the feet stay on the sprite's bottom edge.
     * 2. **Bounds.** `clubWalkBounds` turns `CLUB_WALK` into the Arcade world
     *    rectangle; `setCollideWorldBounds` is already on from the class.
     * 3. **The counter**, which is the only scenery inside the box.
     *
     * Failure is survivable on purpose: if the leader's sheet never arrives
     * the room still works from the prompts, exactly as it did before there
     * was an avatar at all.
     */
    private async buildPlayer(): Promise<void> {
        const visit = this.clubVisitId;
        // The Stadium is town: the body is the Town look (the leader unless
        // one was picked at Chansey), and so is the wardrobe it wears.
        const leader = (await this.save.getTownLook()).look;
        if (!this.visitActive(visit)) return;

        // Before the sheet, not after it: the wardrobe is a local profile read
        // and the body is a CDN fetch that can take seconds on a cold cache,
        // and what the party sees must not wait on the second one. See
        // `bindWardrobe` — it also survives the sheet never arriving at all.
        void this.bindWardrobe(leader);

        const bounds = clubWalkBounds(CLUB_WALK, CLUB_WALK.scale);
        this.physics.world.setBounds(bounds.x, bounds.y, bounds.width, bounds.height);

        const player = this.injectableService.createInjectableClass(HubWorldPlayer, [
            this,
            CLUB_WALK.spawnX,
            CLUB_WALK.spawnY,
            String(leader?.dexNo ?? 0).padStart(4, '0'),
            CLUB_PLAYER_ANIMATIONS,
            spriteVariantFor(leader, 'held-stone'),
            'intended-only',
        ]) as HubWorldPlayer;
        this.player = player;
        // The square's pace in body lengths: this room draws the body at
        // ×`CLUB_WALK.scale` under a zoom-1 camera, where the square draws it
        // at ×1 under zoom 3 (`HubWorldPlayer.paceScale`).
        player.paceScale = CLUB_WALK.scale;
        // Click (or tap) to walk steers it whenever no key or stick is held.
        player.autoWalk = this.clickWalk;

        // The sheet is a CDN fetch; `HubWorldPlayer` builds its sprites when
        // it lands. Await that load itself, never a number of seconds: a
        // sheet that outlasted a bound used to arrive unscaled and unsorted
        // into a room that had already given up on it. A failed load is
        // logged by the walker and leaves the room without an avatar.
        await player.ready.catch(() => undefined);
        if (!this.visitActive(visit)) return;
        if (!player.isReady()) {
            console.warn('[Club] the leader sprite never arrived — no avatar this visit');
            return;
        }

        player.sprite.setScale(CLUB_WALK.scale).setName('club-avatar');
        player.shadow.setScale(CLUB_WALK.scale).setName('club-avatar-shadow');
        sortClubActor(player.sprite, player.shadow, CLUB_WALK.scale);
        // Facing the camera, not the stage (owner 2026-09-22). An `up` facing
        // is the one facing that HIDES a wardrobe: both hats render `behind`
        // the head there and the pendant is hidden outright
        // (`accessories.config`), so a player who walked in, stood still and
        // looked for the hat they had just put on found nothing — with the
        // whole feature working. Facing down also matches the crowd, who all
        // dance towards the room.
        player.face('down');
        // Whatever the leader is wearing rides on this body.
        player.driver?.setAccessories(this.accessoryIds, this.accessoryFit);
        // Your own reflection in the polished floor, like every dancer's —
        // built here, before anything that can throw, because a room where
        // everyone else is mirrored and you are not is worse than no mirrors.
        // The driver comes with it, so the hat is in the floor too.
        this.mirror(
            player.sprite,
            player.sprite.y + REFLECTION_DROP,
            REFLECTION_DROP,
            player.driver,
        );

        // The one piece of scenery inside the walk box. Everything else you
        // must not walk into (booth, plinth, back wall) is already above the
        // box's top edge — see `CLUB_WALK`.
        // The click walk's floor reads the same rect (`clubCounterCollider`).
        const counter = buildColliders(this, [clubCounterCollider(CLUB_BAR)]);
        this.physics.add.collider(player.sprite, counter);

        // An open dialog owns input — Phaser reads key STATE, so only a gate
        // like this stops the walker while the drink confirm is up.
        // The Tab menu owns input the same way a dialog does (the districts'
        // gate, spelled the same here) — Phaser reads key STATE, so only a
        // shared flag stops the avatar walking behind an open menu.
        player.isUiCaptured = () => this.dialogs.hasOpenDialogs() || this.hubMenu.open();
    }

    /**
     * What you are wearing — on this body, and on the wire (owner 2026-09-22:
     * "Wardrobe items aren't reflected in the Stadium dance floor. Is it
     * replicated to other players for them to see too?").
     *
     * The answer was "only by accident". The local avatar has been wardrobe-
     * bound since it shipped, and every OTHER client already dresses its
     * ghosts off presence (`PeerGhostLayer.step`) — but nothing in this room
     * ever WROTE the field. A hat reached the party only because the Guild
     * Grounds had written it on the way through (`DistrictScene`'s
     * `applyLeaderAppearance`) and presence merges, so the last outdoor value
     * stood. That covers exactly one path in, and none of:
     *
     * - reload → rejoin from inside the club (nothing outdoors ever ran),
     * - joining a party while already on the dance floor (same),
     * - changing wardrobe or leader while the room is live — the bind used to
     *   update the DRIVER and stop there, so your hat changed for you and for
     *   nobody else.
     *
     * So the bind does both now, and it is the districts' two lines, not a
     * second mechanism: apply locally, broadcast. `wardrobePresence` is the
     * normalisation both ends share.
     *
     * Deliberately NOT gated on the player sprite existing. It is started
     * before the sheet is even asked for, and `this.accessoryIds` is what
     * `buildPlayer` dresses the body with when it lands — so a slow CDN
     * delays the avatar, never the broadcast, and a sheet that never arrives
     * still leaves the party seeing the right hat on your ghost.
     */
    private async bindWardrobe(leader?: { id: string }): Promise<void> {
        const visit = this.clubVisitId;
        // No leader is a real state (an empty roster mid-story), and it has to
        // be SAID: presence merges, so leaving the field alone would keep
        // whatever the last leader was wearing on a body that no longer is.
        if (!leader) {
            this.accessoryIds = [];
            this.accessoryFit = {};
            this.session.updateLocalStatus(wardrobePresence([]));
            return;
        }
        try {
            // Releases itself on this scene's shutdown (`AppearanceService.bind`).
            await this.appearance.bind(this, leader.id, (ids, fit) => {
                if (!this.visitActive(visit)) return;
                this.accessoryIds = ids;
                this.accessoryFit = fit;
                this.player?.driver?.setAccessories(ids, fit);
                this.session.updateLocalStatus(wardrobePresence(ids, fit));
            });
        } catch {
            // A hat that fails to load is not a reason to be standing in the
            // club without a body — this must not take the walker down.
            console.warn('[Club] accessories did not load — walking bare-headed');
        }
    }

    /**
     * The walker's two per-frame questions: may it move, and what row is it
     * on. Both are about the ONE thing in this room that moves under its own
     * power, which is why neither is a loop.
     */
    private updateWalker(): void {
        const player = this.player;
        if (!player?.isReady()) return;
        // The highway owns the arrow keys while a run is up, so the avatar
        // must not also be walking on them — it stands and idles instead.
        player.inputLocked = this.rhythm.active();
        sortClubActor(player.sprite, player.shadow, CLUB_WALK.scale);
    }

    /**
     * Hold-to-zoom, on the beat (owner playtest 2026-09-20).
     *
     * Hold Z — or a shoulder button, which is what the touch deck's L and R
     * pills already send — and the camera closes smoothly on your own sprite;
     * let go and it opens back out. The maths is `approachZoom`, and the
     * reasons it is an exponential approach rather than a tween are there.
     *
     * ## Three deliberate refusals
     *
     * **Suppressed while a run is up.** The note highway is DOM drawn OVER the
     * canvas (`RhythmOverlayComponent`), so it cannot zoom with the camera: a
     * zoom mid-run would slide the room out from under a highway that stayed
     * nailed to the screen, and the two would visibly disagree about where the
     * floor is. It is also the moment the player's hands are busiest and the
     * avatar is input-locked and standing still, so there is nothing to close
     * in on. Holding Z during a run does nothing, and the camera returns to 1
     * if a run starts mid-hold — it is not left stuck in.
     *
     * **Off entirely under `prefers-reduced-motion`.** A camera that can be
     * driven in and out four times a second is exactly the vestibular trigger
     * that setting exists for, and unlike the room's lights there is no
     * information in it to preserve — so this one is disabled rather than
     * tamed, the key is never even bound, and the hint that advertises it is
     * never built.
     *
     * **It parks.** Once the camera has landed on its target this does no work
     * at all: no `setZoom`, no `centerOn`, nothing. The cost when nobody is
     * holding the key is one `isDown` read and two comparisons.
     */
    private updateZoom(deltaMs: number): void {
        if (this.reducedMotion) return;
        const held = !this.rhythm.active() && (this.zoomKey?.isDown === true || this.padZoomHeld());
        const target = held ? CLUB_ZOOM.max : 1;
        const settled = this.cameraZoom === target;
        // Parked means BOTH: settled AND settled at 1. Settled at `max` is a
        // sustained hold, and the camera has to keep following a walker who
        // is still moving under it — stopping there would freeze the shot at
        // wherever the zoom happened to finish.
        if (settled && target === 1) return;

        const camera = this.cameras.main;
        if (!settled) {
            this.cameraZoom = approachZoom(
                this.cameraZoom,
                target,
                deltaMs,
                CLUB_ZOOM.rateHz,
                CLUB_ZOOM.epsilon,
            );
            camera.setZoom(this.cameraZoom);
        }
        // Centre on the avatar going in, and on the room coming out, so a
        // release always lands back on the shot the room is composed for.
        // `setBounds` clamps the scroll either way, which is what stops the
        // zoomed view running off the edge of the painting.
        const sprite = this.player?.sprite;
        if (this.cameraZoom > 1 && sprite) camera.centerOn(sprite.x, sprite.y);
        else camera.centerOn(this.scale.width / 2, this.scale.height / 2);
    }

    /**
     * The pad's half of hold-to-zoom: either shoulder trigger, held.
     *
     * The gameplay input world (`gamepad-poll.ts`), like everything else this
     * scene polls — not `LibGamepadService`, which owns menus. A trigger
     * because the face buttons are all spoken for in this room (Ⓐ is the
     * walker's flourish, Ⓑ its run, Ⓧ interact) and because the touch deck
     * already renders L and R pills that send exactly these two, so mobile
     * gets the feature with no new affordance and no new code path.
     */
    private padZoomHeld(): boolean {
        const pad = activeGamepad();
        return (
            padButtonPressed(pad, LibGamepadButton.LT) ||
            padButtonPressed(pad, LibGamepadButton.RT)
        );
    }

    /**
     * Load a species and stand it somewhere. Returns null when the sheet does
     * not arrive — one dancer short is still a club, and the room must not
     * take the prompt down with it.
     */
    private async spawn(
        member: ClubCastMember,
        x: number,
        y: number,
        opts: {
            scale: number;
            /**
             * A FIXED depth, for the one body that is not standing on the
             * floor (the barkeep, behind his counter). Everybody else omits
             * it and is y-sorted by their feet — once, here, because nothing
             * in this room moves except the player.
             */
            depth?: number;
            shadowDepth?: number;
            animations?: readonly string[];
        },
    ): Promise<{ driver: PMDAnimationDriver; sprite: Phaser.GameObjects.Sprite } | null> {
        const visit = this.clubVisitId;
        try {
            const manager = await this.pokemonLoader.loadPokemon(this, member.dexNo, member.name, {
                animations: opts.animations ?? CLUB_DANCER_ANIMATIONS,
            });
            if (!manager || !this.visitActive(visit)) return null;
            const driver = new PMDAnimationDriver(this, manager, undefined, 'intended-only');
            const sprites = driver.initSprites(x, y);
            driver.ensureAnimations();
            sprites.sprite.setName(`club-actor-${member.name}`);
            sprites.shadow.setName(`club-actor-${member.name}-shadow`);
            driver.setIdle('down');
            sprites.sprite.setScale(opts.scale);
            sprites.shadow.setScale(opts.scale);
            if (opts.depth === undefined) {
                sortClubActor(sprites.sprite, sprites.shadow, opts.scale);
            } else {
                sprites.sprite.setDepth(opts.depth);
                sprites.shadow.setDepth(opts.shadowDepth ?? opts.depth - 1);
            }
            return { driver, sprite: sprites.sprite };
        } catch {
            return null;
        }
    }

    /**
     * Mirror a dancer into the floor (owner playtest: "maybe reflections").
     *
     * A second sprite, flipped, dimmed and squashed, whose texture and frame
     * are copied from the original once a frame. Deliberately NOT a second
     * animation: running the driver twice would double the animation state
     * machines and could drift a frame out of step with the thing it is
     * supposed to be a reflection of.
     */
    private mirror(
        source: Phaser.GameObjects.Sprite,
        baseY: number,
        dropY?: number,
        driver?: PMDAnimationDriver,
    ): void {
        const mirrorSprite = this.add
            .sprite(source.x, baseY, '')
            .setVisible(false)
            .setName(`club-reflection-${source.name}`)
            .setDepth(DEPTH.reflection)
            .setOrigin(source.originX, source.originY)
            .setScale(source.scaleX, -source.scaleY * REFLECTION_SQUASH)
            .setAlpha(REFLECTION_ALPHA)
            .setTint(REFLECTION_TINT);
        this.reflections.push({
            source,
            mirror: mirrorSprite,
            baseY,
            dropY,
            driver,
            attachments: driver ? new Map() : undefined,
        });
    }

    private destroyReflection(entry: Reflection): void {
        entry.mirror.destroy();
        for (const attachment of entry.attachments?.values() ?? []) attachment.destroy();
        entry.attachments?.clear();
    }

    private reflectionFrameReady(source: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite): boolean {
        const key = source.texture?.key;
        return !!source.scene && !!key && !key.startsWith('__') &&
            !key.includes('placeholder') && hasLiveTextureFrame(source.frame);
    }

    private updateReflections(): void {
        this.reflections = this.reflections.filter(entry => {
            const source = entry.source;
            if (!source.scene) {
                this.destroyReflection(entry);
                return false;
            }
            const ready = this.reflectionFrameReady(source) && !!entry.driver?.hasIntendedFrame();
            entry.mirror.setVisible(false);
            if (ready) {
                if (entry.mirror.texture.key !== source.texture.key ||
                    entry.mirror.frame.name !== source.frame.name) {
                    entry.mirror.setTexture(source.texture.key, source.frame.name);
                }
                entry.mirror.setPosition(source.x,
                    entry.dropY === undefined ? entry.baseY : source.y + entry.dropY);
                entry.mirror.setOrigin(source.originX, source.originY);
                entry.mirror.setScale(source.scaleX, -source.scaleY * REFLECTION_SQUASH);
                entry.mirror.setFlip(source.flipX, source.flipY);
                entry.mirror.setVisible(source.visible);
            }
            this.updateWornReflections(entry);
            return true;
        });
    }

    /**
     * …and whatever that body is WEARING, into the same floor.
     *
     * The body's mirror is the model for the arithmetic: the floor flips about
     * the line the body's own origin sits on (`entry.mirror.y`) and squashes
     * what is above it. So a hat standing `dy` above that line lands `dy *
     * REFLECTION_SQUASH` BELOW it, its rotation reverses with the flip, and
     * everything else — texture, frame, origin, visibility, the flips the rig
     * already applied — is copied, exactly as the body's is. Poses are never
     * recomputed here: the rig has already resolved this frame's (the scene's
     * `postupdate` runs before this), and a second resolve is a second chance
     * to disagree with the thing it is a reflection OF.
     *
     * Reconciled rather than built once, because the set changes underneath
     * this: `setAccessories` destroys the rig and builds a new one, so an
     * image held from last frame is a dead Phaser object. The map is keyed by
     * the live image, so a rebuild is a miss and a removal is an orphan, and
     * both are handled without anybody having to announce them.
     */
    private updateWornReflections(entry: Reflection): void {
        const attachments = entry.attachments;
        if (!attachments) return;
        const worn = entry.driver?.accessoryImages() ?? [];
        for (const [image, mirror] of attachments) {
            if (!worn.includes(image)) {
                mirror.destroy();
                attachments.delete(image);
            }
        }
        for (const image of worn) {
            if (!this.reflectionFrameReady(image)) {
                attachments.get(image)?.destroy();
                attachments.delete(image);
                continue;
            }
            let mirror = attachments.get(image);
            if (!mirror) {
                mirror = this.add
                    .image(image.x, entry.mirror.y, image.texture.key, image.frame.name)
                    .setVisible(false)
                    .setName(`club-worn-reflection-${entry.source.name}`)
                    .setAlpha(REFLECTION_ALPHA)
                    .setTint(REFLECTION_TINT);
                attachments.set(image, mirror);
            }
            // An accessory sorts a hair in front of or behind its body, and
            // its reflection has to keep that ordering or a `behind` hat draws
            // over the back of the head it is tucked behind.
            const depth = DEPTH.reflection + (image.depth >= entry.source.depth ? 0.001 : -0.001);
            if (mirror.depth !== depth) mirror.setDepth(depth);
            if (
                mirror.texture.key !== image.texture.key ||
                mirror.frame.name !== image.frame.name
            ) {
                mirror.setTexture(image.texture.key, image.frame.name);
            }
            mirror.setOrigin(image.originX, image.originY);
            mirror.setScale(image.scaleX, -image.scaleY * REFLECTION_SQUASH);
            mirror.setFlip(image.flipX, image.flipY);
            mirror.setRotation(-image.rotation);
            mirror.x = image.x;
            mirror.y = entry.mirror.y - (image.y - entry.source.y) * REFLECTION_SQUASH;
            mirror.setVisible(image.visible && entry.mirror.visible);
        }
    }

    // ────────────────────────────────── presence and ghosts (doc 26 §10.6)

    /** Position broadcast tick — the districts' `PRESENCE_SEND_MS` sibling. */
    private static readonly PRESENCE_SEND_MS = 50;

    /**
     * How far above a ghost's origin its name hangs, and how big that name is.
     *
     * The districts' 26 px at `CLUB_WALK.scale`: this room draws a body three
     * times as many WORLD pixels tall (scale 3 at zoom 1, against a district's
     * scale 1 under a camera zoomed to 3), so a label at the outdoor offset
     * would sit halfway down the ghost's chest.
     */
    private static readonly GHOST_LABEL_DY = 26 * CLUB_WALK.scale;
    private static readonly GHOST_LABEL_PX = 16;

    /**
     * "I am in the club now", the moment the room opens.
     *
     * This is the fix for the half of the bug that everyone OUTSIDE could see
     * (owner 2026-09-21: "their body remains in the hub world while they are
     * in the dance floor"). Presence is last-writer-wins per peer, and a
     * district stops broadcasting the instant its scene shuts down — so a
     * client that walked in here simply left its final `location: 'north'`
     * standing on the lawn, and from outside a dancer read as an idle,
     * unresponsive player. Nothing was ever wrong with the departure path: the
     * club just never took its turn to speak.
     *
     * Sent from `onCreate`, not from the walker's `then`: the sheet is a CDN
     * fetch that can take seconds on a cold cache, and the corpse must not
     * outlive the fade. The spawn point stands in for a position we do not
     * have yet, and the first `syncPresence` tick replaces it.
     *
     * `accessories` is deliberately NOT written here, and it is the one field
     * that benefits from being left alone. Presence is a merge, so omitting it
     * keeps whatever the map outside last said you were wearing — which is
     * right — where writing the empty list this scene knows at `onCreate` (the
     * profile has not been read yet) would strip a hat off your ghost on every
     * other client for as long as that read takes. `bindWardrobe` writes the
     * field the moment it has an answer, on every path in, including the ones
     * with no map outside at all.
     */
    private announceArrival(): void {
        if (!this.session.hasCompany()) return;
        this.session.updateLocalStatus({
            location: 'club',
            // The facing the walker actually spawns at (`buildPlayer`), down
            // (heading 0) — a peer's ghost is idled at it the frame it spawns
            // now, and an `up` facing hides both hats and the pendant.
            ...townPose(CLUB_WALK.spawnX, CLUB_WALK.spawnY, dir8ToHeading('down')),
            mv: 0,
        });
    }

    /**
     * Our position out, the party's positions in — the districts' presence
     * loop, in a room that is not a district.
     *
     * The club joins the SAME presence room the districts use, keyed by the
     * club rather than by the map it stands on (`location: 'club'` in the
     * scene registry). No second netcode layer: peers, ghosts, facing and
     * glide are all doc 10 §2's, and the only thing this room adds is a
     * different y-sort and a bigger sprite.
     */
    private syncPresence(deltaMs: number): void {
        // A party, a world, or both (doc 50 §7.1): the Stadium is a public room.
        if (!this.session.hasCompany()) {
            if (this.ghostLayer && this.ghostLayer.size > 0) this.ghostLayer.destroyAll();
            return;
        }
        this.ghosts().render(this.peersHere(), deltaMs);

        const now = Date.now();
        if (now - this.lastPresenceSync < ClubScene.PRESENCE_SEND_MS) return;
        this.lastPresenceSync = now;
        const sprite = this.player?.sprite;
        if (!sprite) return;
        this.session.updateLocalStatus({
            location: 'club',
            // 1/4-px floats, the heading and the `dir` derived from it (doc 73 phase P).
            ...townPose(sprite.x, sprite.y, this.player!.heading),
            mv: this.player!.isMoving ? 1 : 0,
        });
    }

    /** 'self' is the walker; anything else a ghost on this floor, or nobody. */
    private chatBody(key: string): SceneChatBody | null {
        if (key === 'self') return { sprite: this.player?.sprite, driver: this.player?.driver };
        const body = this.ghostLayer?.body(key);
        return body ? (body as unknown as SceneChatBody) : null;
    }

    /** The bubbles on screen — `__pmdTestApi.chatBubbleCount()` / `chatBubbles()`. */
    get chatBubbles(): ChatBubbleManager | undefined {
        return this.chatLayer?.bubbles;
    }

    /**
     * Who this client sees on the dance floor — `__pmdTestApi.worldGhosts()`.
     * The two-client harness's only way to ask, and the ticket's acceptance
     * check ("both enter the Stadium and can see each other move").
     */
    debugGhosts(): unknown[] {
        return this.ghostLayer?.snapshot() ?? [];
    }

    /**
     * Everyone on this dance floor, excluding ourselves: the party and, in a
     * world, the strangers dancing here too, less any we muted (doc 50 §7.1,
     * §10.3) — the districts' rule, from the same helper.
     */
    private peersHere(): PeerPresence[] {
        return visibleTownPeers(this.session, 'club', name => this.chat.isMuted(name));
    }

    /** The ghost layer for this room, built on first use. */
    private ghosts(): PeerGhostLayer {
        const visit = this.clubVisitId;
        this.ghostLayer ??= new PeerGhostLayer(this, this.pokemonLoader, {
            scale: CLUB_WALK.scale,
            labelDy: ClubScene.GHOST_LABEL_DY,
            animations: CLUB_PLAYER_ANIMATIONS,
            readinessPolicy: 'intended-only',
            addLabel: (x, y, view) =>
                this.guildMarks.nameplate(
                    this,
                    addReadableWorldText(this, 1, x, y, view.text, ClubScene.GHOST_LABEL_PX, {
                        color: view.colour,
                        align: 'center',
                    })
                        .setOrigin(0.5, 1)
                        .setDepth(DEPTH.ghostLabel),
                    view.emblem,
                ),
            labelFor: peer =>
                townGhostLabel(this.session, peer, this.trans.instant('story.party.tag.yours'), this.guildMarks.of(peer)),
            sort: (sprite, shadow) => {
                (sprite as Phaser.GameObjects.Sprite).setName('club-peer');
                (shadow as Phaser.GameObjects.Sprite).setName('club-peer-shadow');
                sortClubActor(sprite, shadow, CLUB_WALK.scale);
            },
            isActive: () => this.visitActive(visit),
            // A room where everyone else is mirrored and your teammate is not
            // is the tell that the floor is a trick — `buildPlayer`'s reason,
            // applied to the other bodies that move.
            onSpawn: (peerId, sprite, driver) => {
                if (!this.visitActive(visit)) return;
                this.ghostMirrorSources.set(peerId, sprite);
                this.mirror(
                    sprite as unknown as Phaser.GameObjects.Sprite,
                    sprite.y + REFLECTION_DROP,
                    REFLECTION_DROP,
                    driver,
                );
            },
            onDespawn: peerId => {
                if (this.visitActive(visit)) this.unmirror(peerId);
            },
        });
        return this.ghostLayer;
    }

    /**
     * Drop a ghost's reflection when the ghost goes.
     *
     * Not optional bookkeeping: `updateReflections` reads `source.frame` every
     * frame, and a `Reflection` left pointing at a destroyed sprite is a
     * per-frame read of a dead Phaser object for as long as the room is open.
     */
    private unmirror(peerId: string): void {
        const source = this.ghostMirrorSources.get(peerId);
        this.ghostMirrorSources.delete(peerId);
        if (!source) return;
        this.reflections = this.reflections.filter(entry => {
            if ((entry.source as unknown as GhostSprite) !== source) return true;
            entry.mirror.destroy();
            // …and the hat that was floating in the floor under them.
            for (const attachment of entry.attachments?.values() ?? []) attachment.destroy();
            entry.attachments?.clear();
            return false;
        });
    }

    private nameplate(x: number, y: number, key: string): void {
        addReadableWorldText(this, 1, x, y, this.trans.instant(key), 22, {
            color: '#ffffff',
            align: 'center',
        })
            .setOrigin(0.5)
            .setDepth(DEPTH.text);
    }

    /**
     * Play the `dance` emote's animation on a driver, degrading through its
     * chain. Under reduced motion the sprite holds its idle instead.
     */
    private playDance(driver: PMDAnimationDriver, row = getEmoteDef('dance')): void {
        if (this.reducedMotion || !row) {
            driver.setIdle('down');
            return;
        }
        const animation = resolveEmoteAnimation(row, name => driver.hasAnimationInManifest(name));
        if (animation) driver.playNamed(animation, 'down');
        else driver.setIdle('down');
    }

    private kickDance(): void {
        const row = getEmoteDef('dance');
        if (this.star) this.playDance(this.star, row);
        for (const dancer of this.dancers) this.playDance(dancer, row);
    }

    // --------------------------------------------------------- the targets

    /**
     * The three walk-up targets, the one prompt over them, and the hints.
     *
     * The district idiom, now that there is somebody here to be NEAR
     * something: every target is a POINT, `nearestWithin` picks the closest
     * one inside `BALANCE.walkUpPromptRadiusPx`, and a single `[E]` label
     * moves to it. The selector this replaced lit whichever target you had
     * last cycled to, from anywhere in the room.
     *
     * The radius is the districts' one knob, times this room's scale: a
     * district's 56px is measured on a 32px sprite under a camera zoomed to
     * 3, and everything here is drawn three times as large in world pixels,
     * so the same 56 would be a third of the reach it is everywhere else.
     *
     * Where the points are is a decision about the painting:
     * - `dance` sits on the floor at the front of the star's plinth, which
     *   is as close to her as anyone can stand.
     * - `bar` sits just under the counter's front edge — the closest the
     *   counter's collider lets a body get.
     * - `leave` sits on the doorway at the front-left.
     */
    private buildTargets(): void {
        this.targets = [
            {
                id: 'dance',
                x: STAGE_CX,
                y: FLOOR_Y + 20,
                labelX: STAGE_CX,
                labelY: FLOOR_Y - 90,
                key: 'story.rhythm.club.prompt',
                act: () => this.startRun(),
            },
            {
                id: 'bar',
                x: CLUB_BAR.x + CLUB_BAR.width / 2,
                y: CLUB_BAR.y + CLUB_BAR.height + 18,
                labelX: CLUB_BAR.x + CLUB_BAR.width / 2,
                labelY: CLUB_BAR.y - 10,
                key: 'story.rhythm.club.barPrompt',
                // BOTH params, always: a missing one renders as the literal
                // `{{item}}` on the canvas, where nothing type-checks it.
                params: { item: itemNameLine(CLUB_BAR.itemId), price: CLUB_BAR.price },
                act: () => this.orderDrink(),
            },
            ...this.barflyTarget(),
            {
                id: 'leave',
                x: DOOR.x,
                y: DOOR.y,
                labelX: DOOR.x,
                // Higher above its point than the other two need to be: the
                // doorway is the one target you stand ON rather than in front
                // of, so a short lift prints the prompt across your own face.
                labelY: DOOR.y - 120,
                key: 'story.rhythm.club.leavePrompt',
                act: () => this.leave(),
            },
        ];

        // ONE label, moved to whichever target is nearest — never scaled (see
        // `addWorldText`: its scale IS the raster factor, and overwriting it
        // renders the prompt at the raster's own 64px).
        this.interactPrompt = addReadableWorldText(this, 1, 0, 0, '', 26, {
            color: '#ffd76a',
            align: 'center',
        })
            .setOrigin(0.5, 1)
            .setDepth(DEPTH.text)
            .setVisible(false)
            // Named so `__pmdTestApi.sceneSprites` can find it: a Text's own
            // texture key is a generated canvas id, so the NAME is the only
            // handle a probe has on "is the walk-up prompt lit, and at which
            // target" (`sceneObjectKeys` matches on it).
            .setName('club-prompt');

        // The controls card: up on entry, then it fades on its own. Built
        // (and rebuilt when the screen or the text size changes) by
        // `updateControlsCard`. A held button from the doorway is not a
        // fresh press, so the pad edges start "down".
        this.controlsPanel = this.add.graphics().setDepth(DEPTH.text - 0.01);
        this.controlsHit = this.add.zone(0, 0, 1, 1).setOrigin(0, 0).setDepth(DEPTH.text)
            .setInteractive({ useHandCursor: true })
            .setName('club-controls-hit');
        this.controlsHit.on('pointerdown', () => {
            if (!this.rhythm.active()) this.controlsClock?.toggle(this.time.now);
        });
        this.controlsClock = new ControlsCardClock({
            holdMs: BALANCE.stadiumControlsHoldMs,
            // Reduced motion: no fade, it just goes.
            fadeMs: this.reducedMotion ? 0 : BALANCE.stadiumControlsFadeMs,
        });
        this.controlsClock.show(this.time.now);
        this.padHelpDown = true;
        this.padOtherDown = true;
        this.updateControlsCard(false);

        this.notice = addReadableWorldText(this, 1, CLUB_BAR.x + CLUB_BAR.width / 2, CLUB_BAR.y - 382, '', 20, {
            color: '#ffd76a',
            align: 'center',
        })
            .setOrigin(0.5)
            .setDepth(DEPTH.text)
            .setVisible(false);

        this.updatePrompts();
    }

    /**
     * The controls card (`CLUB_CONTROLS_CARD`) in the top-left corner, or,
     * once its clock has run out, the one-line `[?] Controls` chip that
     * brings it back. Both on a dark backing, at a size this screen can read.
     *
     * Called every frame, and cheap when nothing moved: the size is one
     * `screenTextSize` sum, the text one string join, and the label is only
     * rebuilt when the size changes (a resize, a phone turned, the player's
     * text-size setting) and only re-set when the text does (the card going
     * to the chip, or a pad picked up swapping `[Z]` for the trigger's glyph).
     */
    private updateControlsCard(runActive: boolean): void {
        const panel = this.controlsPanel;
        const clock = this.controlsClock;
        const hit = this.controlsHit;
        if (!panel || !clock || !hit) return;
        // The highway owns the screen while a run is up, and a card that
        // reappeared when it ended would be news nobody asked for.
        if (runActive) {
            clock.dismiss();
            this.controlsText?.setVisible(false);
            panel.setVisible(false);
            if (hit.input) hit.input.enabled = false;
            return;
        }
        const card = CLUB_CONTROLS_CARD;
        const game = this.game as unknown;
        const size = screenTextSize({
            requestedWorldPx: card.sizeWorldPx,
            cssPxPerWorldPx: cssPxPerGamePx(game),
            textScale: canvasTextScaleOf(game),
            minCssPx: card.minCssPx,
            devicePxPerWorldPx: renderScaleOf(game).x,
        }).sizeWorldPx;
        const alpha = clock.alpha(this.time.now);
        const lines = alpha > 0 ? controlsCardLines(this.reducedMotion) : [CONTROLS_CARD_CHIP];
        const device = this.inputDevice.promptDevice();
        const text = lines
            .map(line => {
                const label = this.trans.instant(line.key);
                const shortcut = device === 'touch' ? (line.touch ?? '') : this.inputDevice.shortcut(line.keys, line.buttons, device);
                return shortcut ? `[${shortcut}] ${label}` : label;
            })
            .join('\n');

        let label = this.controlsText;
        const rebuilt = !label || Math.abs(size - this.controlsSizeWorldPx) > 1e-6;
        if (rebuilt) {
            label?.destroy();
            label = addWorldText(this, 1, 0, 0, text, size, {
                color: card.textColour,
                align: 'left',
                // In the raster's 16px grid, like every world label's font size.
                lineSpacing: Math.round(16 * card.lineSpacing),
            })
                .setOrigin(0, 0)
                .setDepth(DEPTH.text)
                .setName('club-controls');
            this.controlsText = label;
            this.controlsSizeWorldPx = size;
        } else if (text !== this.controlsShown) {
            label!.setText(text);
        }
        // The chip is never faded: it is the way back, so it is always legible.
        const shown = alpha > 0 ? alpha : 1;
        label!.setVisible(true).setAlpha(shown);
        panel.setVisible(true).setAlpha(shown);
        if (hit.input) hit.input.enabled = true;
        if (!rebuilt && text === this.controlsShown) return;
        this.controlsShown = text;

        // Lay the card in the top-left corner and draw its backing to the
        // text's own size; the tap target is the backing.
        const padX = card.padX + size * 0.4;
        const padY = card.padY + size * 0.2;
        const w = Math.ceil(label!.displayWidth + padX * 2);
        const h = Math.ceil(label!.displayHeight + padY * 2);
        const x = card.left;
        const y = card.top;
        label!.setPosition(x + padX, y + padY);
        // `Zone.setSize` resizes its input hit area along with it.
        hit.setPosition(x, y).setSize(w, h);
        panel.clear()
            .fillStyle(card.panelColour, card.panelAlpha)
            .fillRoundedRect(x, y, w, h, 8)
            .lineStyle(2, card.borderColour, 0.9)
            .strokeRoundedRect(x, y, w, h, 8);
    }

    /**
     * The card's keyboard half. `?` toggles it (WCAG 2.1.1: the chip is not
     * pointer-only); any other fresh key puts the card away, since a player
     * who is pressing keys is playing, not reading. Auto-repeat, bare
     * modifiers (the Shift of a `?`) and typing in a text field are ignored.
     */
    private onControlsKey(event: KeyboardEvent): void {
        const clock = this.controlsClock;
        if (!clock || event.repeat || this.rhythm.active()) return;
        const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
        if (event.key === CONTROLS_CARD_HELP_KEY) {
            clock.toggle(this.time.now);
            return;
        }
        if (MODIFIER_KEYS.has(event.key)) return;
        clock.dismiss();
    }

    /**
     * Which target the player is standing at, and where its label hangs.
     *
     * The label does NOT follow the walker — it sits on the target, which in
     * this room never moves — so unlike a district's there is nothing here to
     * glue on `postupdate`; a fixed label cannot shake against a smooth
     * sprite. `setText` is a no-op on an unchanged string (Phaser's own early
     * return), so re-stating it every frame re-rasterises nothing, and
     * re-reading it every frame is what keeps `[E]` and `[Ⓧ]` correct the
     * instant the player picks up a pad.
     */
    private updatePrompts(): void {
        const prompt = this.interactPrompt;
        if (!prompt) return;
        const active = this.rhythm.active();
        // The card (and its chip) go while the highway is up: its zoom line
        // advertises a key that is ignored then, and the screen is the highway's.
        this.updateControlsCard(active);
        if (active) this.notice?.setVisible(false);

        const sprite = this.player?.sprite;
        if (active || !sprite) {
            this.setNearestTarget(null);
            if (prompt.visible) prompt.setVisible(false);
            return;
        }

        const nearest = nearestWithin(
            sprite.x,
            sprite.y,
            BALANCE.walkUpPromptRadiusPx * CLUB_WALK.scale,
            this.targets,
        );
        this.setNearestTarget(nearest);
        if (!nearest) {
            if (prompt.visible) prompt.setVisible(false);
            return;
        }
        prompt
            .setText(
                this.inputDevice.worldPrompt(
                    translateLine(nearest, (key, params) => this.trans.instant(key, params)),
                    ['E'],
                    [LibGamepadButton.X],
                ),
            )
            .setPosition(nearest.labelX, nearest.labelY)
            .setVisible(true);
    }

    /**
     * The star's nameplate mentions a lobby somebody else has open, with its
     * count (`starLobbyLine`). Canvas, so decorative: the overlay's floor
     * notice says the same thing to a screen reader.
     */
    private updateStarLobby(): void {
        const label = this.starLobbyLabel;
        if (!label) return;
        const line = starLobbyLine(this.rhythm.roomRun(), this.session.selfId);
        const text = line
            ? this.trans.instant('story.rhythm.lobby.nameplate', {
                  name: line.name ?? this.trans.instant('story.rhythm.party.unnamed'),
                  count: line.count,
                  capacity: line.capacity,
              })
            : '';
        if (text === this.starLobbyText) return;
        this.starLobbyText = text;
        label.setText(text).setVisible(text !== '');
    }

    /**
     * The walk-up in range, and with it the Enter claim (`EnterClaimService`):
     * held while there is something to use, so the chat widget leaves the
     * press to `activate`, and let go otherwise, so Enter opens chat.
     */
    private setNearestTarget(target: ClubTarget | null): void {
        this.nearestTarget = target;
        this.enterClaim.set(this, target !== null);
    }

    private installInteractKeys(): void {
        // A held key is one press: its repeats would use a walk-up it is
        // carried to, or ask again what the same Enter just answered.
        const onKey = (event: KeyboardEvent) => {
            if (!event.repeat) void this.activate();
        };
        // Keyboard. The overlay owns the arrows while a run is up, and the
        // walker owns them the rest of the time; these only ever fire on the
        // club floor (see `canInteract`). E and SPACE are the districts'
        // interact keys, spelled the same way here — and the left/right
        // selector they replaced is GONE, because A/D are now the walker's.
        this.input.keyboard?.on('keydown-E', onKey);
        this.input.keyboard?.on('keydown-SPACE', onKey);
        // Enter too, but only at a walk-up: away from one it opens chat, as
        // everywhere else (player report 2026-12-06). `updatePrompts` holds
        // the claim the chat widget reads, so the two never both act.
        this.input.keyboard?.on('keydown-ENTER', onKey);
    }

    private async activate(): Promise<void> {
        if (!this.canInteract()) return;
        await this.nearestTarget?.act();
    }

    // ------------------------------------------- click to walk (the square's)

    /** The walk under way, if any (`ClickWalk`, the outdoor maps' own). */
    private get clickWalk(): ClickWalk {
        return (this.clickWalkState ??= new ClickWalk());
    }

    /**
     * Every visit: a left or right click, or a tap, on the canvas walks, as
     * on every outdoor map (`DistrictScene.installClickWalk`). Phaser drops a
     * scene's input listeners at its shutdown, so these are this visit's own.
     * A press on something interactive drawn in the room (the controls
     * card's chip) is that thing's, never a walk.
     */
    private installClickWalk(): void {
        this.clickWalk.cancel();
        suppressCanvasContextMenu(this.game?.canvas);
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer, over: readonly unknown[] = []) => {
            if (over.length > 0 || !isWalkPress(pointer, this.game?.canvas)) return;
            this.clickWalkTo(this.pointerWorld(pointer), this.walksGround(pointer));
        });
        this.input.on('pointermove', (pointer: Phaser.Input.Pointer, over: readonly unknown[] = []) =>
            this.updateClickCursor(pointer, over.length > 0));
    }

    /** Whether this pointer walks to bare floor: a finger does, the mouse unless its player turned it off. */
    private walksGround(pointer: Phaser.Input.Pointer): boolean {
        return pressWalksGround(pointer, this.uiSettings.mouseWalk());
    }

    /** Where in the room a pointer is, through the camera (hold-to-zoom moves it). */
    private pointerWorld(pointer: Phaser.Input.Pointer): MapPoint {
        const point = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        return { x: point.x, y: point.y };
    }

    /**
     * Whether a press may start a walk now: never during a song (the
     * highway owns the room, `canInteract`), nor while a dialog or the menu
     * owns input, nor before the walker has a body, nor once the room is
     * handing off (`handingOff`: the next scene may already have swept its
     * sprite sheets, and `spriteBox` would read a swept frame). Keys and the
     * stick are refused by the same gates (`HubWorldPlayer.update`).
     */
    private clickWalkAllowed(): boolean {
        const player = this.player;
        return this.canInteract() && !this.handingOff && !!player?.isReady() && !player.inputLocked && !player.isUiCaptured?.();
    }

    /**
     * A press at `at`. On a walk-up (the star, the bar, the barfly, the
     * doorway): walk up to it, then use it (`onClickWalkEnd`). On bare floor:
     * walk there, round the counter, or to the nearest spot a body can stand
     * on. Replaces a walk under way. False when the press was refused, or is
     * on bare floor or the doorway and does not walk there (`walksGround`).
     */
    clickWalkTo(at: MapPoint, walksGround = true): boolean {
        if (!this.clickWalkAllowed()) return false;
        const sprite = this.player!.sprite;
        const from = { x: sprite.x, y: sprite.y };
        const ground = (this.clickGround ??= clubGround(
            { width: this.scale.width, height: this.scale.height },
            clubWalkBounds(CLUB_WALK, CLUB_WALK.scale),
            [clubCounterCollider(CLUB_BAR)],
            from,
            CLUB_WALK.scale,
        ));
        const target = this.clickTargetAt(at);
        if (!walksGround && (!target || target.key === WAY_OUT)) return false;
        if (target) {
            this.hideClickMarker();
            this.clickWalk.start(ground, from, target.point, {
                target,
                onEnd: end => this.onClickWalkEnd(target, end),
            });
            return true;
        }
        const goal = this.clickWalk.start(ground, from, at, {
            onEnd: () => this.hideClickMarker(),
            onCancel: () => this.hideClickMarker(),
        });
        this.showClickMarker(goal);
        return true;
    }

    /** The walk-up a press at `at` is on, or null for bare floor (`pickClubClickTarget`). */
    private clickTargetAt(at: MapPoint): ClickWalkTarget | null {
        const point = (id: ClubTarget['id']) => {
            const target = this.targets.find(candidate => candidate.id === id);
            return target ? { x: target.x, y: target.y } : null;
        };
        const candidate = (id: ClubTarget['id'], box: ClubClickCandidate['box']): ClubClickCandidate[] => {
            const at = point(id);
            return at ? [{ id, point: at, box }] : [];
        };
        const bodies = [
            ...candidate('barfly', spriteBox(this.barflySprite)),
            ...candidate('dance', spriteBox(this.starSprite)),
        ];
        // The counter with its keeper over it, and the doorway's steps.
        const areas = [
            ...candidate('bar', {
                left: CLUB_BAR.x,
                top: CLUB_BAR.y - 130,
                right: CLUB_BAR.x + CLUB_BAR.width,
                bottom: CLUB_BAR.y + CLUB_BAR.height,
            }),
            ...candidate('leave', {
                left: DOOR.x - DOOR.halfWidth - 14,
                top: DOOR.y - 26,
                right: DOOR.x + DOOR.halfWidth + 14,
                bottom: this.scale.height,
            }),
        ];
        return pickClubClickTarget(at, bodies, areas, CLUB_WALK.scale);
    }

    /**
     * A click walk to a walk-up is over. Where `[E]` would use it (the room's
     * own reach): face it and use it. Anything else leaves the walker
     * standing where it stopped, as outdoors.
     */
    private onClickWalkEnd(clicked: ClickWalkTarget, end: ClickWalkEnd): void {
        if (end === 'stuck') return;
        const sprite = this.player?.sprite;
        const target = this.targets.find(candidate => candidate.id === clicked.key);
        if (!sprite || !target || !clubTargetInReach(sprite, target, CLUB_WALK.scale)) return;
        if (target.x !== sprite.x || target.y !== sprite.y) {
            this.player!.face(angleToDir8(Math.atan2(target.y - sprite.y, target.x - sprite.x)));
        }
        if (this.canInteract()) void target.act();
    }

    /** The pointing hand over a walk-up, so a player can see it is there to click. */
    private updateClickCursor(pointer: Phaser.Input.Pointer, overInteractive: boolean): void {
        // An interactive object (the chip) brings its own hand cursor.
        const target = !overInteractive && this.clickWalkAllowed() ? this.clickTargetAt(this.pointerWorld(pointer)) : null;
        const over = target !== null && (target.key !== WAY_OUT || this.walksGround(pointer));
        if (over === this.clickCursorShown) return;
        this.clickCursorShown = over;
        this.input.setDefaultCursor(over ? 'pointer' : '');
    }

    private showClickMarker(at: MapPoint): void {
        this.hideClickMarker();
        this.clickMarker = showClickWalkMarker(this, at, {
            depth: DEPTH.clickMarker,
            scale: CLUB_WALK.scale,
            reducedMotion: this.reducedMotion,
        });
    }

    private hideClickMarker(): void {
        const marker = this.clickMarker;
        this.clickMarker = undefined;
        hideClickWalkMarker(this, marker);
    }

    // --------------------------------------------------------- the barkeep

    /**
     * Buy a Dream Juice (doc 26 §10.4b).
     *
     * Money first, then the bag, in the order `KecleonShopDialog` uses and
     * for the same reason: `spendMoney` is the atomic one, so a player who is
     * short is never handed the bottle. Room in the bag is checked BEFORE the
     * charge, so nobody is charged for a drink that has nowhere to go — and
     * if the bag fills between the two (it cannot today, but the check and
     * the charge are two awaits), the money goes straight back.
     */
    private async orderDrink(): Promise<void> {
        if (this.ordering) return;
        this.ordering = true;
        try {
            const name = itemNameText(CLUB_BAR.itemId, (key, params) => this.trans.instant(key, params));
            const wanted = await this.dialogs.confirm({
                title: this.trans.instant('story.rhythm.club.drinkTitle', { item: name }),
                body: this.trans.instant('story.rhythm.club.drinkBody', {
                    item: name,
                    price: CLUB_BAR.price,
                }),
                confirmLabel: this.trans.instant('story.rhythm.club.drinkYes'),
                cancelLabel: this.trans.instant('story.rhythm.club.drinkNo'),
                defaultTo: 'cancel',
            });
            if (!wanted || !this.scene.isActive()) return;

            if (!(await this.save.canAddToBag(CLUB_BAR.itemId))) {
                this.say('story.rhythm.club.drinkNoRoom');
                return;
            }
            if (!(await this.save.spendMoney(CLUB_BAR.price))) {
                this.say('story.rhythm.club.drinkBroke');
                return;
            }
            if (!(await this.save.addToBag(CLUB_BAR.itemId, 1, { enforceCap: true }))) {
                await this.save.earnMoney(CLUB_BAR.price);
                this.say('story.rhythm.club.drinkNoRoom');
                return;
            }
            this.say('story.rhythm.club.drinkPoured', { item: name });
            this.pourVfx();
        } finally {
            this.ordering = false;
        }
    }

    /**
     * The Dream Bar's talking barfly (`CLUB_BARFLY_TALK`): a walk-up target in
     * front of his stool, named like every townsfolk ("Talk to Psyduck").
     */
    private barflyTarget(): ClubTarget[] {
        const member = CLUB_CAST.barflies[CLUB_BARFLY_TALK.seat];
        const seat = stoolSpots(CLUB_BAR, CLUB_BAR.stools, CLUB_BAR.stoolStepPx, CLUB_BAR.stoolInsetPx)[CLUB_BARFLY_TALK.seat];
        if (!member || !seat) return [];
        return [{
            id: 'barfly',
            // In front of the stool: as close as the floor lets a body stand.
            x: seat.x,
            y: seat.y + 40,
            labelX: seat.x,
            labelY: seat.y - 96,
            key: 'story.town.talkTo',
            params: { name: this.storyState.speciesName(member.name) },
            act: () => this.talkToBarfly(),
        }];
    }

    /** One saying, with his own face, never the one he said last. */
    private async talkToBarfly(): Promise<void> {
        const member = CLUB_CAST.barflies[CLUB_BARFLY_TALK.seat];
        if (this.barflyTalking || !member) return;
        const lines = CLUB_BARFLY_TALK.lines;
        const index = pickBarflyLine(lines.length, this.barflyLastLine, Math.random());
        const key = lines[index];
        if (!key) return;
        this.barflyLastLine = index;
        this.barflyTalking = true;
        try {
            await this.storySay.say([{
                text: this.trans.instant(key),
                speaker: { dexNo: Number(member.dexNo), name: this.storyState.speciesName(member.name),
                    emotion: CLUB_BARFLY_TALK.emotion },
            }], { disableClose: true, backdropClass: 'cdk-overlay-transparent-backdrop' });
        } finally {
            this.barflyTalking = false;
        }
    }

    /** A line over the bar that fades on its own. */
    private say(key: string, params?: Record<string, string | number>): void {
        if (!this.notice) return;
        this.notice.setText(this.trans.instant(key, params)).setVisible(true).setAlpha(1);
        this.noticeTimer?.remove();
        this.noticeTimer = this.time.delayedCall(2600, () => this.notice?.setVisible(false));
    }

    /** A small burst over the counter when a bottle lands on it. */
    private pourVfx(): void {
        if (this.reducedMotion) return;
        this.ensureSparkTexture();
        const emitter = this.add
            .particles(CLUB_BAR.x + CLUB_BAR.width / 2, CLUB_BAR.y - 20, SPARK_TEXTURE, {
                lifespan: 900,
                speed: { min: 40, max: 140 },
                angle: { min: 200, max: 340 },
                scale: { start: 1.4, end: 0 },
                alpha: { start: 0.9, end: 0 },
                tint: 0x9b5cff,
                blendMode: Phaser.BlendModes.ADD,
                emitting: false,
            })
            .setDepth(DEPTH.spark);
        emitter.explode(18);
        this.time.delayedCall(1200, () => emitter.destroy());
    }

    // ------------------------------------------------------------- the ask

    /**
     * Nothing on the floor answers input while the highway is up — or while
     * any dialog owns it.
     *
     * The dialog half is not belt-and-braces over `ordering`. A press that
     * reaches the floor over an open dialog (Space, Enter, E) would use
     * whatever the avatar faces, and a use of the doorway would transition
     * the scene out from under it — the dialog's promise then resolves into
     * a club that has already shut down. `ordering`
     * happens to cover today's one dialog; `hasOpenDialogs` covers the next
     * one too, and it is the same gate the walker itself runs on.
     *
     * The town menu is the third: it is not a CDK dialog, so `hasOpenDialogs`
     * cannot see it, and it answers Space and Enter itself — without this the
     * one press would confirm a menu row AND use whatever the avatar happens
     * to be standing in front of.
     */
    private canInteract(): boolean {
        return (
            this.scene.isActive() &&
            !this.rhythm.active() &&
            !this.ordering &&
            !this.hubMenu.open() &&
            !this.dialogs.hasOpenDialogs()
        );
    }

    /**
     * THE ENTRY POINT the star dancer's conversation lands on. Public so a
     * dialog, a test hook or a station handler can start a run without
     * reaching into the scene's internals.
     *
     * Alone on the floor it is today's immediate start; with anybody else
     * here (muted strangers excluded, as everywhere) it is the star's
     * choices — see `starEntry`.
     */
    async startRun(): Promise<void> {
        if (!this.scene.isActive() || this.rhythm.active()) return;
        if (starEntry(this.peersHere().length) === 'choose') {
            this.rhythm.choose(this.chartId);
            return;
        }
        await this.rhythm.start(this.chartId);
    }

    /**
     * A party member started a run: ask Follow / Stay, never just go — a
     * chart mid-run is the player's own. Follow leaves for the square with
     * the run (its shutdown settles the chart), where the square's follow
     * path takes over.
     */
    private onPartyRunStart(payload: RunStartPayload): void {
        this.runFollow ??= new TownRunFollow({
            dialogs: this.dialogs,
            trans: this.trans,
            isActive: () => this.scene.isActive(),
            runActive: () => this.run.isActive(),
            dungeonName: dungeonId =>
                runDisplayName(
                    dungeonId,
                    (this.raidSchedule.current() ?? this.raidSchedule.localWeek()).raid,
                    key => String(this.trans.instant(key)),
                ),
            // `transitionTo`: it constructs the square if this session never built it.
            leaveToFollow: arrival => void this.transitionTo(Scenes.HubWorld, arrival)
                .catch(this.crashReports.reportRejection('club/follow-run')),
        });
        void this.runFollow.offer(payload);
    }

    /** Leave the club, back to whichever map sent us here. */
    leave(): void {
        if (!this.canInteract()) return;
        // No music call here on purpose: the scene we hand back to sets its
        // own BGM on create, and starting the club's track one frame before
        // that is an audible blip for nothing.
        this.transitionToKey(this.returnTo, { from: Scenes.Club });
    }

    /**
     * Pad polling — the gameplay input world (`gamepad-poll.ts`), not
     * `LibGamepadService`. Edge-detected so a held button is one press.
     *
     * Ⓧ ONLY, which is exactly what a district station takes, and the whole
     * of what this room now reads off a pad directly. The other three faces
     * belong to the walker: `HubWorldPlayer` reads Ⓐ as its flourish and Ⓑ as
     * run, and the stick and d-pad are movement. That is why Ⓑ no longer
     * leaves — a club that left on the run button would eject anybody who
     * tried to run across it — and why the doorway is a walk-up target
     * instead, so a pad can still get out without borrowing a key.
     */
    private pollPad(): void {
        const pad = activeGamepad();
        const interact = padButtonPressed(pad, LibGamepadButton.X);
        if (interact && !this.padInteractDown) void this.activate();
        this.padInteractDown = interact;

        // The controls card: Ⓨ toggles it, any other fresh button puts it away.
        const help = padButtonPressed(pad, CONTROLS_CARD_HELP_BUTTON);
        const other = (pad?.buttons ?? []).some(
            (_, index) => index !== CONTROLS_CARD_HELP_BUTTON && padButtonPressed(pad, index),
        );
        if (!this.rhythm.active()) {
            if (help && !this.padHelpDown) this.controlsClock?.toggle(this.time.now);
            else if (other && !this.padOtherDown) this.controlsClock?.dismiss();
        }
        this.padHelpDown = help;
        this.padOtherDown = other;
    }
}
