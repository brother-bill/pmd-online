import * as THREE from 'three';

import { HOME_3D, type Home3dQuality } from '../../../../shared/config/home-3d.config';
import { ambientAtHour, homeStyleAmbient, type HomeStyleId } from '../../../../shared/config/home/home-style.config';
import {
    AMBIENCE_PARTICLE,
    AMBIENCE_SCALE,
    LIGHT_TINT,
    type RoomAmbience,
    type RoomLight,
    type RoomLightTint,
} from '../../../../shared/config/room-effects.config';
import { furnitureLightStrength } from '../../lib/furniture-light-3d';
import {
    DEFAULT_GRAPHICS_LIMITS,
    graphicsPixelRatio,
    graphicsPreset,
    webglGpuRenderer,
    type GraphicsLimits,
    type GraphicsSettings,
} from '../../../../shared/lib/graphics/graphics-settings';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import { resolveRoomEffects } from '../../lib/room-effects';
import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { home3dActorInsideWalls, home3dActors, home3dRoomBodyWidth, type Home3dActor, type Home3dActorReach } from './home-3d-actors';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import type { Cell, PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { PlacementMode } from '../../../../shared/lib/home-snapshot/placement-pose';
import { PMD_GOLD } from '../../../../shared/config/ui-colours.config';
import { collectLights } from '../../../../shared/lib/three/card-lighting';
import type { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
import type * as ObjectOutlineChunk from '../../../../shared/lib/three/object-outline-rings';
import { canvasPointOf, visibleScreenBox, type ScreenBox } from '../../../../shared/lib/three/visible-bounds';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { PmdActorBillboards } from '../../../../shared/lib/three/pmd-actor-billboards';
import type { PmdActorSunShadows } from '../../../../shared/lib/three/pmd-actor-sun-shadows';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { PMD_BILLBOARD_SET_FRONT, PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { seatItemAt } from '../../lib/home-interact';
import { MODEL_FILE, PmdModelLibrary, type PmdModelLibraryDeps } from '../../../../shared/lib/three/pmd-model-library';
import type { OrbitPose } from '../../../../shared/lib/three/pmd-orbit-camera';
import { PmdSpriteSheets, type PmdAnimationSheet } from '../../../../shared/lib/three/pmd-sprite-sheets';
import { particleSheetPath, type ParticleFlipbook, type ParticleFlipbookSheet, type ParticleFlipbookSpot } from '../../../../shared/lib/three/particle-flipbook';
import type { StagePost } from '../../../../shared/lib/three/stage-post';
import type * as StagePostChunk from '../../../../shared/lib/three/stage-post';
import { StaticShadows } from '../../../../shared/lib/three/static-shadows';
import { createStageRenderer, ThreeStage, type ThreeStageBench } from '../../../../shared/lib/three/three-stage';
import { blendStageGrade, StageLightRig, type StageBlend } from '../../../../shared/lib/three/stage-look';
import type { StageGradeValue } from '../../../../shared/lib/three/stage-grade';
import type { Home3dArt } from './home-3d-art';
import { loadHome3dArt } from './home-3d-art-loader';
import { home3dQualityOf as decalQualityOf, home3dSurfaceAnisotropy } from './home-3d-decal';
import { Home3dCursor, type Home3dCursorState, type Home3dGhostKind, type Home3dGhostModel } from './home-3d-cursor';
import { Home3dDigOutline, home3dAmbienceSpots, home3dRingRocks } from './home-3d-effects';
import { home3dWindowLight } from './home-3d-diorama';
import { home3dOutlineTarget } from './home-3d-editor-surface';
import type { EmoteParticles } from './home-3d-emote-particles';
import type * as Home3dEmoteChunk from './home-3d-emote-particles';
import { Home3dLamps, home3dLampSources, type Home3dLampMode, type Home3dLampState } from './home-3d-lamps';
import { HOME_3D_WORLD_PER_PX, home3dFreePoint, home3dPieces, home3dPiecesOn, home3dShell, type Home3dShell } from './home-3d-layout';
import type { Home3dHouseLook } from './home-3d-house';
import { Home3dPicker, type Home3dPick, type Home3dViewRect } from './home-3d-pick';
import { home3dModelShapeKey, home3dModelSpot, home3dModelSpots, home3dYardStandsModel } from './home-3d-models';
import { Home3dRoom, type Home3dModelSource, type Home3dRoomArt, type Home3dRoomCounts } from './home-3d-room';
import { Home3dOccluders } from './home-3d-see-through';

const NONE: ReadonlySet<string> = new Set();

export interface Home3dSceneOptions {
    readonly resolveAssetUrl: (relative: string) => string;
    /**
     * The pose for this frame (`Home3dStageCamera.step`, plus the view's pad
     * poll), given the room frame this draw reads (`frame`) — read ONCE a
     * tick and shared, never rebuilt by the camera.
     */
    readonly camera: {
        step(dtSec: number, frame: Home3dRoomFrame | null): Readonly<OrbitPose>;
        /** The follow's damped, clamped x pivot, read AFTER step; null keeps the room centred. */
        targetX?(): number | null;
        /** The same along z; absent or null keeps the room centred. */
        targetZ?(): number | null;
    };
    readonly onContextLost: () => void;
    /**
     * A frame threw. The loop has already stopped (no next frame is asked
     * for), so the owner reports it and takes the same way out as a lost
     * context; called once.
     */
    readonly onFrameError: (error: unknown) => void;
    readonly reducedMotion?: boolean;
    readonly art: Home3dRoomArt;
    /** The live room (walker, ghosts, residents, prompt): asked for once per drawn frame. */
    readonly frame?: () => Home3dRoomFrame | null;
    /** The frame this draw read, once the camera stands where it will render from. */
    readonly framed?: (frame: Home3dRoomFrame | null) => void;
    /**
     * The town lighting's tint for now (`LightingFrame.tint`), how far into
     * the night it is, and how far into the dusk (`duskMix`, which fades in
     * an authored house's own night sheet) — read while the YARD is on
     * screen, which is lit like the town outside rather than like a room
     * (owner playtest 2026-10-07). Absent: the yard is lit at noon.
     */
    readonly outdoorLight?: () => { readonly tint: number; readonly nightStrength: number; readonly duskMix: number };
    /**
     * The structure the room is in (`HOME_STYLES`): its ambient is the
     * room's light where no set, rug or swatch names one, as in 2D
     * (`PlotScene.applyRoomLight`). Absent: the house.
     */
    readonly style?: HomeStyleId;
    /**
     * Settings → Video's row (`GraphicsSettingsService.settings`), or a
     * function of the GPU string the new context tells that returns it, so
     * Auto can guess from the real GPU before the first frame and the first
     * model load (the camp's way). `setGraphics` moves it live. Absent, High.
     */
    readonly graphics?: GraphicsSettings | ((gpu: string) => GraphicsSettings);
    /** The caps beside the preset; only the pixel ratio cap reaches the room. `setLimits` moves them. */
    readonly limits?: GraphicsLimits;
    /**
     * The room's furniture models (owner 2026-11-04): the library's deps
     * but its URLs, its renderer and its tier, which are the scene's (the
     * tier is the preset's). Absent, no piece is asked for as a model and
     * every one stays its picture.
     */
    readonly models?: Omit<PmdModelLibraryDeps, 'resolveUrl' | 'textureSupport' | 'tier'>;
    /**
     * The 2D particle manifest's row for a short key, resolved as the 2D
     * room resolves it (`ParticleLoaderService.sheet`), or null: the room's
     * ambience, and a watered bed's sparkle, play those sheets. Absent, or
     * null for the key (a sheet the manifest lacks, `snow` today), that one
     * plays nothing and raises no error.
     */
    readonly particleSheet?: (shortKey: string) => ParticleFlipbookSheet | null;
    /**
     * The garden's day the room scene drew its flowers on when the view
     * opened (`Home3dSceneFacts.gardenDay`): each bed stands as its stage's
     * model, tinted and posed, with its damp mark and radiant ring on the
     * floor. A frame's own `gardenDay` takes over from it while frames come.
     * Absent: no bed is damp (stage, tint and radiant need no day).
     */
    readonly gardenDay?: string;
    /**
     * The hover outline's chunk (`object-outline-rings.ts`, its hull and
     * ring shaders): asked for once, at the room's first draw, so it is
     * here before a walk reaches a prompt or the editor's cursor comes up
     * (`home-3d-chunk.spec.ts`). Absent: the room rings nothing.
     */
    readonly loadOutline?: () => Promise<typeof ObjectOutlineChunk>;
    /**
     * The post chain's chunk (`stage-post.ts`, the camp's GTAO and bloom,
     * #4819): asked for only when a setting wants AO (`home3dPostWanted`),
     * so Low, Medium and the software row never fetch it, and
     * built at the room's numbers (`HOME_3D.post`). Asked for at the first
     * draw, and again by a new setting that wants it. Absent: the room draws
     * straight to the canvas at every preset.
     */
    readonly loadPost?: () => Promise<typeof StagePostChunk>;
    /** Smooth the models' edges at every preset: for a set of modeled furniture, where the room's own is pixel art. */
    readonly smoothEdges?: boolean;
}

/** What lights the room, for a set that is lit its own way. */
export interface Home3dLights {
    readonly fill: THREE.HemisphereLight;
    readonly key: THREE.DirectionalLight;
}

/**
 * A set of its own standing in the room's place (`Home3dScene.dress`): the
 * furnished test rooms of the Dev tools, whose files bring their own walls
 * and floor. The room's lights, shadow map, post chain and residents light
 * and people it; its lamps are its own. Its owner builds it and disposes it.
 */
export interface Home3dDressing {
    readonly group: THREE.Object3D;
    /** How many times the room's own size its Pokémon are drawn at, for a set built to another scale. */
    readonly actorScale: number;
    /** How far its Pokémon keep off its furniture: each is sorted this much nearer the lens, so nothing beside it cuts it. */
    readonly bodyClearance: number;
    /** How high a Pokémon stands over the floor, by its id: on a seat. */
    readonly raised: ReadonlyMap<string, number>;
    /** Which way a seated Pokémon looks off its seat, by its id, level and one long: its back is to the seat's back. */
    readonly seated?: ReadonlyMap<string, { readonly x: number; readonly z: number }>;
    /** What its lamps add to a body's color where it stands, into `out`. */
    tintAt(x: number, y: number, z: number, out: THREE.Color): THREE.Color;
    /** What the hover outline goes round. */
    outlined(): readonly THREE.Object3D[];
    /** That outline's color, or null for the game's own. */
    readonly outlineColor?: string | null;
    /** And how wide it is, CSS px. */
    readonly outlinePx?: number;
    /** What the AO pass must not see: glass. */
    hiddenFromAo(): readonly THREE.Object3D[];
    /** What it draws over the finished picture, whatever stands before it. */
    afterOutput?(): readonly THREE.Object3D[];
    /** What stands behind it, in place of the room's dark. */
    readonly backdrop?: THREE.Color;
    /** Relight the room's lights its own way, after each reading of the hour. */
    light?(lights: Home3dLights): void;
    /** Its own curve and exposure, before each draw. */
    tone?(renderer: THREE.WebGLRenderer): void;
}

/** What the room's effects draw now: for a spec and the probe. */
export interface Home3dEffectsState {
    /** The pieces a ring is rocking, by instance id. */
    readonly rocking: readonly string[];
    /** Is the dig-up target's outline drawn? */
    readonly dig: boolean;
    /** The ambience playing: its manifest key and how many emitters drew last frame; null with none. */
    readonly ambience: { readonly key: string; readonly emitters: number } | null;
    /** How many emote particles drew last frame. */
    readonly emotes: number;
}

/** The residents' tint: none, the room's lights grade them as they grade the cards. */
const WHITE = new THREE.Color(0xffffff);

/** The clock's answer when there is none: noon, white. */
const NOON = { tint: 0xffffff, nightStrength: 0, duskMix: 0 } as const;

/** The room's two light rows (`HOME_3D.lighting`): a room is lit from inside, the yard by the town. */
export type Home3dLightRow = 'indoor' | 'outdoor';
const LIGHT_ROWS: readonly Home3dLightRow[] = ['indoor', 'outdoor'];
const INDOOR: StageBlend<Home3dLightRow> = { indoor: 1, outdoor: 0 };
const OUTDOOR: StageBlend<Home3dLightRow> = { indoor: 0, outdoor: 1 };

/** The hour's grade rows (`HOME_3D.lighting.grade`), in blend order. */
export type Home3dGradeRow = 'day' | 'dusk' | 'night';
const HOME_GRADE_ROWS: readonly Home3dGradeRow[] = ['day', 'dusk', 'night'];

/**
 * How much of each grade row the hour is: the night as it comes in
 * (`1 - day`), the sunset while it is still day, and the rest of the day.
 * The shares sum to 1.
 */
export function home3dGradeBlend(hour: Pick<Home3dWindowHour, 'day' | 'sunset'>): StageBlend<Home3dGradeRow> {
    return { day: Math.max(0, hour.day - hour.sunset), dusk: hour.sunset, night: 1 - hour.day };
}

/**
 * The room's light rig (doc 79 §6): the fill, the key and the exposure of
 * `HOME_3D.lighting`'s rows, the key's shadow softness, no fog (the room's
 * own box is fitted by `home3dKeyShadowFrame`). Added to `scene`.
 */
export function home3dLightRig(scene: THREE.Scene): StageLightRig<Home3dLightRow> {
    const { indoor, outdoor, shadow } = HOME_3D.lighting;
    return new StageLightRig(scene, { indoor, outdoor }, { order: LIGHT_ROWS, initial: INDOOR, shadow });
}

/** The placeholder a model load hands back when there is no model: never drawn. */
const NO_MODEL = new THREE.Object3D();

/**
 * Does this setting draw the room through the post chain (`stage-post.ts`)?
 * Wherever it wants AO: High and Ultra, or a Custom row with AO on, where
 * bloom then follows its own switch. Medium wants bloom alone, and the room
 * at Medium stays drawn straight, as Low and the software row are: on the
 * phone model tier its lamps glow rather than cast, so nothing in it clears
 * the bloom's threshold, and a 4x MSAA half-float target would be paid for
 * nothing. None of them downloads the chain.
 */
export function home3dPostWanted(settings: Pick<GraphicsSettings, 'ambientOcclusion' | 'bloom'>): boolean {
    return settings.ambientOcclusion;
}

/**
 * The room's tier for a video preset: `light` on the phone model tier (Low,
 * Medium and the software row), `full` above it. It picks how the lamps
 * light (a glow on the floor, or point lights) and how sharply the floor
 * and walls are sampled (`HOME_3D.surfaces.anisotropy`).
 */
export function home3dQualityOf(settings: Pick<GraphicsSettings, 'modelTier'>): Home3dQuality {
    return decalQualityOf(settings);
}

/**
 * The fill's ground over its sky, channel by channel (linear), into `out`:
 * what share of a colour the ground takes when the mood leans both.
 */
export function home3dGroundShare(fill: THREE.HemisphereLight, out = new THREE.Color()): THREE.Color {
    const { color: sky, groundColor: ground } = fill;
    const share = (g: number, s: number) => (s > 0 ? Math.min(1, g / s) : 0);
    return out.setRGB(share(ground.r, sky.r), share(ground.g, sky.g), share(ground.b, sky.b));
}

/** The hour on a room's window light (`HOME_3D.lighting.hour`): for the key, the fill and the shaft. */
export interface Home3dWindowHour {
    /** 1 - the town's `nightStrength`: 1 by day, 0 by night. */
    readonly day: number;
    /** The town's `duskMix` while it is still day: 1 at its 19:00 dusk, 0 at noon and by night. */
    readonly sunset: number;
    /** The key's intensity over the row's: 1 by day, `duskShare` at the sunset, `moonShare` by night. */
    readonly keyShare: number;
    /** The fill's intensity over the row's: 1 by day, `duskFill` at the sunset, `nightFill` by night. */
    readonly fillShare: number;
}

/** A town frame's hour on the room's window light (`HOME_3D.lighting.hour`). */
export function home3dWindowHour(frame: { readonly nightStrength: number; readonly duskMix: number }): Home3dWindowHour {
    const { moonShare, duskShare, duskFill, nightFill } = HOME_3D.lighting.hour;
    const day = 1 - clamp01(Number.isFinite(frame.nightStrength) ? frame.nightStrength : 0);
    const sunset = clamp01(Number.isFinite(frame.duskMix) ? frame.duskMix : 0) * day;
    return {
        day,
        sunset,
        keyShare: (moonShare + (1 - moonShare) * day) * (1 - (1 - duskShare) * sunset),
        fillShare: (nightFill + (1 - nightFill) * day) * (1 - (1 - duskFill) * sunset),
    };
}

const hourColour = new THREE.Color();

/** The window key's colour at `hour`, in place on `colour` (the row's sun): leaned to the sunset's, then to the moon's by night. */
export function home3dWindowKeyColour(colour: THREE.Color, hour: Home3dWindowHour): THREE.Color {
    const { dusk, duskColourMix, moon } = HOME_3D.lighting.hour;
    return colour.lerp(hourColour.set(dusk), duskColourMix * hour.sunset).lerp(hourColour.set(moon), 1 - hour.day);
}

/**
 * Toward a room's key, unit length: up the window's shaft indoors
 * (`home3dWindowLight`, the way its light comes), `keyPosition`'s way in
 * the yard, which has no window.
 */
export function home3dKeyFrom(shell: Home3dShell): THREE.Vector3 {
    if (!shell.outdoors) return home3dWindowLight(shell).toward;
    const { keyPosition: from } = HOME_3D.lighting;
    return new THREE.Vector3(from.x, from.y, from.z).normalize();
}

/** Where the key light stands and the box its shadow map covers, for one room. */
export interface Home3dKeyShadowFrame {
    /** The point the key aims at: the middle of the room's box. */
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
    /** The key, along `home3dKeyFrom`'s direction from the target: the window's, or the yard's sun. */
    readonly position: { readonly x: number; readonly y: number; readonly z: number };
    /** The shadow camera's half extent, and its depth range from the key. */
    readonly halfExtent: number;
    readonly near: number;
    readonly far: number;
}

/**
 * The key light's shadow frame for a room: the key comes the WINDOW's way
 * in a room (`home3dKeyFrom`: parallel to the line from the opening to its
 * patch, so its shadows run the shaft's way across the patch) and the
 * sun's in the yard, aimed at the middle of the room's box, and stands just
 * outside the sphere round that box, which the shadow camera's square and
 * depth cover whole, `shadow.margin` wider. Only the direction lights: the
 * box stays the room's, as tight as before. The yard has no wall: its box
 * is the ground and four cells up.
 */
export function home3dKeyShadowFrame(shell: Home3dShell): Home3dKeyShadowFrame {
    const { shadow } = HOME_3D.lighting;
    const toward = home3dKeyFrom(shell);
    const { floor } = shell;
    const wall = HOME_3D.wallThickness;
    const height = Math.max(shell.faceHeight, HOME_3D.cellWorld * 4);
    const target = { x: floor.x, y: height / 2, z: floor.z };
    const radius = Math.hypot(floor.w + 2 * wall, floor.d + 2 * wall, height) / 2 + shadow.margin;
    const distance = radius + 1;
    const position = {
        x: target.x + toward.x * distance,
        y: target.y + toward.y * distance,
        z: target.z + toward.z * distance,
    };
    return { target, position, halfExtent: radius, near: distance - radius - shadow.margin, far: distance + radius };
}

/** What the room's video settings draw now: for a spec and the probe. */
export interface Home3dGraphicsState {
    readonly quality: Home3dQuality;
    readonly modelTier: GraphicsSettings['modelTier'];
    /** The key light's shadow map edge, px; 0 with none. */
    readonly shadowMapSize: number;
    readonly devicePixelRatioCap: number;
}

/** A resident to stand in the room: who, which coat, which cell. */
/**
 * The room's actors and its walls (`roomActorClearance` in `home-3d-probe.ts`), world
 * units. A body is clear of the walls when `x - left` and `x + right` lie
 * inside the side walls' faces and it sorts upright with `depthZ` in front
 * of the back wall's face (`e2e/helpers/wall-clearance.ts` judges it).
 */
export interface Home3dActorClearance {
    readonly walls: { readonly left: number; readonly right: number; readonly back: number };
    readonly actors: Home3dActorReach[];
}

export interface Home3dSceneResident {
    readonly species: string;
    readonly shiny: boolean;
    readonly x: number;
    readonly y: number;
}

/**
 * The home's 3D renderer (ticket #1583), on a `ThreeStage`: the stage owns
 * the `WebGLRenderer`, the RAF loop, the bench and the context, and
 * `dispose()` frees every geometry, material and texture before it.
 *
 * Step 3 edits through it without it writing anything: the view hands it
 * the editor's room whenever the room changes (`showRoom`) and the
 * editor's cursor whenever that moves (`setCursor`), and asks it which
 * cell a pointer is over (`pick`). The answer goes to `HomeEditorStore`.
 */
export class Home3dScene {
    private readonly stage: ThreeStage<Home3dQuality>;
    private readonly camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1, HOME_3D.cameraNear, HOME_3D.cameraFar);
    private readonly pivot = new THREE.Vector3();
    /** The fill, the key and the exposure (`home3dLightRig`), built with the stage. */
    private readonly rig: StageLightRig<Home3dLightRow>;
    /** The rig's key: the window's side indoors, the sun in the yard. */
    private readonly key: THREE.DirectionalLight;
    /** The rig's fill, sky over ground. */
    private readonly fill: THREE.HemisphereLight;
    /** The pieces that give light, and the point lights or glow they give it with. */
    private readonly lamps = new Home3dLamps();
    /** The room's own light, from what is in it (`resolveRoomEffects`): a set's, a rug's or a swatch's, else none. */
    private roomLight: RoomLight | undefined;
    private readonly mood = new THREE.Color();
    /** Scratch: the mood at the ground's share of the sky's light, so a lean keeps the fill's split. */
    private readonly moodGround = new THREE.Color();
    /** When the yard last read the clock; -Infinity forces a read. */
    private lightSampledAt = Number.NEGATIVE_INFINITY;
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly models: PmdModelLibrary | null = null;
    /** The room's pictures and models still on their way, for `whenSettled`. */
    private readonly loading = new Set<Promise<unknown>>();
    private readonly modelSource: Home3dModelSource = {
        load: id => this.track(this.models ? this.models.load(id, NO_MODEL) : Promise.resolve(NO_MODEL))
            .then(model => (model === NO_MODEL ? null : model)),
        // A slot that gave no model is asked again (`Home3dRoom`'s retries): the library fetches
        // only a file that failed on the way, and answers a 404 or a placeholder from memory.
        retryable: () => this.models !== null,
    };
    private room: Home3dRoom;
    private layout: RoomLayout;
    private surfaceKey: string;
    private cursor: Home3dCursor;
    private readonly picker = new Home3dPicker();
    private readonly cursorAt = new THREE.Vector3();
    /** The editor's cursor as last set, for the see-through. */
    private cursorState: Home3dCursorState | null = null;
    /** What stands on the cursor's cells: its subject, never see-through. */
    private subjects: ReadonlySet<string> = NONE;
    private readonly occluders = new Home3dOccluders();
    /** This frame's occluders: scratch, handed to the room. */
    private readonly occluding = new Set<string>();
    private readonly projected = new THREE.Vector3();
    /** The selection highlight's piece, carried into a rebuilt room. */
    private highlight: string | null = null;
    /**
     * The hover outline (`home3dOutlineTarget`): the highlight's piece while
     * editing, the walk-up prompt's target while walking, ringed in gold as
     * drawn, a model as its model. Nothing stands while nothing is ringed.
     * Built from its own chunk (`options.loadOutline`, asked for at the
     * first draw) the first time something is ringed; null until then.
     */
    private outline: ObjectOutline | null = null;
    /** The outline's chunk once it landed; null before, or with no loader. */
    private outlineChunk: typeof ObjectOutlineChunk | null = null;
    /** Its load, once asked for (`ensureOutline`); null before, or after a failed load. */
    private outlineLoading: Promise<void> | null = null;
    /** Was the outline asked to ring something last draw? A new hover after a failed load asks for the chunk again. */
    private ringing = false;
    /** Has the first draw asked for the outline's chunk? */
    private outlineAsked = false;
    /**
     * A loaded billboard joins the scene once, when its sheet lands;
     * `dispose` takes it out. Each stands on a soft contact shadow on the
     * floor, the whole room's residents one draw.
     */
    private readonly actors = new PmdActorBillboards<Home3dActor>(billboard => this.stage.scene.add(billboard.mesh), {
        contactShadows: { name: 'home-3d-actor-shadows', feet: actor => this.drawnFeet(actor), ground: actor => this.raised(actor), lift: HOME_3D.floorLift.shadow },
    });
    /** Each actor's feet as drawn this frame, kept inside the side walls (`home3dActorInsideWalls`): its shadow stands there too. */
    private readonly drawnX = new Map<string, number>();
    /** The widest a drawn body may be in this room (`home3dRoomBodyWidth`); null in the yard. */
    private get bodyWidth(): number | null {
        return home3dRoomBodyWidth(this.room.shell);
    }
    /** The lights this draw lights the residents with (`collectLights`), as it lights the cards and the models. */
    private readonly lights: THREE.Light[] = [];
    /** Scratch for an actor's feet: `setAnchor` copies it. */
    private readonly anchor = new THREE.Vector3();
    /** Scratch: the seated leader's seat as drawn this frame (`seatOf`). */
    private readonly seatBox = new THREE.Box3();
    /** This draw's animation clock, for `drawActor`. */
    private actorClock = 0;
    private cssHeight = 1;
    /** The share of the canvas's width, on the right, the room is framed clear of (`setFrameInset`). */
    private inset = 0;
    private reducedMotion: boolean;
    /** This draw's rung pieces (`home3dRingRocks`): scratch, handed to the room. */
    private readonly rocks = new Map<string, number>();
    /** The dig-up carry's target, on the floor under the actors. */
    private readonly digOutline = new Home3dDigOutline();
    /**
     * An emote's `Emote_*` particle over the walker or a ghost (gap 5), the
     * 2D sheets, on the floor's feet. Its own chunk with the sparkle's player
     * (`loadEmotes`), asked for by the first frame that carries an effect, as
     * the camp's emotes ride its editor chunk: the room's first draw needs
     * neither. Null until it lands.
     */
    private emoteParticles: EmoteParticles | null = null;
    private emotesLoading: Promise<void> | null = null;
    /**
     * The room's ambience (doc 31 §2.2): which sheet over which room
     * (`key`), and its flipbook once the sheet's picture is in. Null with
     * none: no ambience named, no sheet for it, or Reduce Motion.
     */
    private ambience: { readonly key: string; readonly sheet: string; flipbook: ParticleFlipbook | null } | null = null;
    /** More of them over spots of their own (`playAt`), by which it is. */
    private readonly placed = new Map<RoomAmbience, { flipbook: ParticleFlipbook | null }>();
    /** The last ambience's sheet and chunk, until both landed or one failed (`ambienceSettled`). */
    private ambienceLoading: Promise<void> | null = null;
    private disposed = false;
    /** What stands in the room's place, or null for the room itself (`dress`). */
    private dressing: Home3dDressing | null = null;
    /** A dressing's Pokémon cast their own shapes, where the key casts at all: a chunk the first dressing asks for. */
    private sunShadows: PmdActorSunShadows | null = null;
    private sunShadowsLoading: Promise<void> | null = null;
    /** Scratch: level, from the pivot to the lens, for a dressing's upright bodies. */
    private readonly towardsCamera = new THREE.Vector3();
    private readonly bodyReach = new THREE.Vector3();
    private readonly bodyTint = new THREE.Color();
    /** The garden's day the beds are drawn on (`options.gardenDay`, then each frame's). */
    private gardenDay: string | undefined;
    /** The GPU's anisotropy cap, read once from the renderer (1 where it gives none, as a headless spec's). */
    private maxAnisotropy = 1;
    /** Settings → Video's row (`setGraphics`). */
    private graphics: GraphicsSettings = graphicsPreset('high');
    /** The key light's shadow map, drawn again only when a caster or the light moved; null where the renderer has none. */
    private shadows: StaticShadows | null = null;
    /** The post chain (`stage-post.ts`), once a setting has asked for it and its chunk landed (`ensurePost`). */
    private post: StagePost | null = null;
    private postLoading = false;
    /** Has the first draw asked for the post chain (`applyPost`)? A new setting asks again on its own. */
    private postAsked = false;
    /** The caps beside it (`setLimits`). */
    private limits: GraphicsLimits;

    constructor(
        canvas: HTMLCanvasElement,
        layout: RoomLayout,
        private readonly options: Home3dSceneOptions,
        /** Changes when the room's shell must be rebuilt rather than its pieces synced (`showRoom`). */
        surfaceKey = '',
    ) {
        this.reducedMotion = options.reducedMotion ?? false;
        this.gardenDay = options.gardenDay;
        this.limits = options.limits ?? DEFAULT_GRAPHICS_LIMITS;
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.stage = new ThreeStage<Home3dQuality>(canvas, {
            camera: this.camera,
            draw: (dt, nowMs) => this.draw(dt, nowMs),
            render: dt => this.render(dt),
            onFrameError: error => options.onFrameError(error),
            onContextLost: () => options.onContextLost(),
            // The camp's rule: the preset's render scale over the device's
            // ratio under the player's cap (Settings → Video).
            pixelRatio: dpr => graphicsPixelRatio(this.graphics, dpr, this.limits.devicePixelRatioCap),
            quality: 'full',
            createRenderer: next => this.createRenderer(next),
        });
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl, renderer: this.stage.renderer });
        // The fill and the key (no GPU work: lights only), the key's target in
        // the scene so a room's frame moves it (`aimKey`).
        this.rig = home3dLightRig(this.stage.scene);
        this.key = this.rig.key;
        this.fill = this.rig.fill;
        // The context exists from here: a throw while the room is built
        // would leave the view no scene to dispose, so free it before rethrowing.
        let room: Home3dRoom | null = null;
        try {
            // The settings, once the context can say which GPU it runs on.
            const graphics = options.graphics;
            this.graphics = typeof graphics === 'function' ? graphics(webglGpuRenderer(this.stage.renderer)) : graphics ?? graphicsPreset('high');
            this.stage.setQuality(home3dQualityOf(this.graphics));
            if (options.models) {
                this.models = new PmdModelLibrary({
                    ...options.models,
                    // A tiered model is fetched at the preset's tier; `setGraphics` swaps it live.
                    tier: this.graphics.modelTier,
                    textureSupport: this.stage.renderer,
                    resolveUrl: options.resolveAssetUrl,
                });
            }
            this.stage.scene.background = new THREE.Color(HOME_3D.fallback.background);

            // The graded curve from the first frame: set once, its exposure and grade by each row and hour (`light`).
            this.rig.applyTo(this.stage.renderer);
            this.stage.scene.add(this.lamps.group, this.digOutline.mesh);
            const actorShadows = this.actors.shadowGroup;
            if (actorShadows) this.stage.scene.add(actorShadows);
            this.lamps.setMode(this.lampMode(this.stage.quality));
            const shadowMap = this.shadowMap();
            if (shadowMap) {
                shadowMap.type = THREE.PCFShadowMap;
                shadowMap.enabled = false;
                this.shadows = new StaticShadows(shadowMap);
            }

            const capabilities = (this.stage.renderer as Partial<Pick<THREE.WebGLRenderer, 'capabilities'>>).capabilities;
            this.maxAnisotropy = Math.max(1, capabilities ? capabilities.getMaxAnisotropy() : 1);
            this.layout = layout;
            this.surfaceKey = surfaceKey;
            room = this.buildRoom(layout, options.art);
            this.room = room;
            this.applyShadows();
            this.light(0);
            this.cursor = this.buildCursor(layout);
        } catch (error) {
            this.disposed = true;
            room?.dispose();
            this.rig.dispose();
            this.lamps.dispose();
            this.models?.dispose();
            this.sprites.dispose();
            this.textures.dispose();
            this.stage.dispose();
            throw error;
        }
    }

    /** The GPU boundary; headless tests keep the real room, frame loop and camera. */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return createStageRenderer(canvas, this.options.smoothEdges);
    }

    /** Retired rooms settle false; only the current room may finish the current visit. */
    isReady(): boolean { return !this.disposed && this.room.isReady; }

    async whenReady(): Promise<boolean> {
        while (!this.disposed) {
            const room = this.room;
            const success = await room.ready;
            if (this.disposed) return false;
            if (room === this.room) return success;
        }
        return false;
    }

    /**
     * Resolves once every picture and model the room has asked for so far
     * has landed or failed, or after `maxMs`: the first frame worth showing
     * (`Home3dViewComponent` holds the door's cover until then). Pictures
     * asked for while waiting are waited for too.
     */
    async whenSettled(maxMs: number): Promise<void> {
        const deadline = new Promise<void>(resolve => setTimeout(resolve, maxMs));
        const drained = (async () => {
            while (!this.disposed && this.loading.size > 0) await Promise.allSettled([...this.loading]);
        })();
        await Promise.race([drained, deadline]);
    }

    /** The instance ids drawn as a 3D model now: the probe's view of the furniture. */
    modelled(): string[] {
        return this.disposed ? [] : this.room.modelled();
    }

    start(): void {
        if (this.disposed) return;
        this.stage.start();
    }

    /**
     * The editor's room, again: after a placement, a pick-up, an undo, a
     * new swatch or a switch of room. Pieces are synced in place; a
     * different shell (another room, another size, other surfaces —
     * `surfaceKey`) is rebuilt, and the camera's pivot moves with it.
     */
    showRoom(layout: RoomLayout, art: Home3dRoomArt, surfaceKey: string): void {
        if (this.disposed) return;
        const sameShell =
            surfaceKey === this.surfaceKey &&
            layout.id === this.layout.id &&
            layout.w === this.layout.w &&
            layout.h === this.layout.h;
        this.layout = layout;
        this.subjects = this.subjectsOf(this.cursorState);
        if (sameShell) {
            const pieces = home3dPieces(layout);
            this.room.sync(pieces);
            this.standModels(this.room, layout);
            this.lamps.setSources(this.dressing ? [] : home3dLampSources(pieces));
            // A rug, a swatch or a set that names an ambience changes it at once.
            this.syncAmbience();
            // A rug or a set that names a light changes the room's at once.
            const light = this.roomLightOf(layout, this.room.shell.outdoors);
            if (light !== this.roomLight) {
                this.roomLight = light;
                this.lightSampledAt = Number.NEGATIVE_INFINITY;
            }
            return;
        }
        this.surfaceKey = surfaceKey;
        // The rings come off the room going; the next draw rings the new one's.
        this.outline?.set([]);
        this.room.dispose();
        this.room = this.buildRoom(layout, art);
        this.room.setHighlight(this.highlight);
        this.cursor.dispose();
        this.cursor = this.buildCursor(layout);
        this.lightSampledAt = Number.NEGATIVE_INFINITY;
        this.light(performance.now());
    }

    /**
     * Stand `dressing` where the room is drawn, hiding the room's own shell
     * and pieces, or put the room back with null. It stays through
     * `showRoom`, and the last one's owner may dispose it once this returns.
     */
    dress(dressing: Home3dDressing | null): void {
        if (this.disposed) return;
        if (this.dressing) this.stage.scene.remove(this.dressing.group);
        this.dressing = dressing;
        this.room.group.visible = !dressing;
        this.lamps.setSources(dressing ? [] : home3dLampSources(home3dPieces(this.layout)));
        if (dressing) {
            this.stage.scene.add(dressing.group);
            this.ensureSunShadows();
        }
        this.stage.scene.background = dressing?.backdrop ?? new THREE.Color(HOME_3D.fallback.background);
        this.relight();
    }

    /**
     * What the lights are now, for the probe: which world, the fill's sky and
     * ground, the key, the exposure ACES reads, the hour's grade after the
     * curve (`home3dGradeBlend`, on every program), the room's own light
     * (`LIGHT_TINT`'s name, or null for the style's), and the lamps.
     */
    lighting(): {
        readonly outdoors: boolean;
        readonly fillSky: number;
        readonly fillGround: number;
        readonly key: number;
        readonly exposure: number;
        readonly grade: StageGradeValue;
        readonly roomLight: RoomLight | null;
        readonly lamps: Home3dLampState;
    } {
        return {
            outdoors: this.room.shell.outdoors,
            fillSky: this.fill.color.getHex(),
            fillGround: this.fill.groundColor.getHex(),
            key: this.key.color.getHex(),
            exposure: this.stage.renderer.toneMappingExposure,
            grade: this.rig.grade,
            roomLight: this.roomLight ?? null,
            lamps: this.lamps.state(),
        };
    }

    /**
     * The room's light now, as the 2D room lays it (`PlotScene.applyRoomLight`):
     * the room-effects light when one wins (a choice, never biased by the
     * hour), else the structure's ambient leaned toward the hour outside.
     */
    private roomTint(frame: { readonly tint: number; readonly nightStrength: number; readonly duskMix: number }): RoomLightTint {
        if (this.roomLight) return LIGHT_TINT[this.roomLight];
        return ambientAtHour(homeStyleAmbient(this.options.style ?? 'house'), frame);
    }

    /**
     * Light the room, on the rig's row for its world (`HOME_3D.lighting`):
     * the fill, the key and ACES's exposure. In a ROOM: the window's light
     * at the hour (`home3dWindowHour`: the key from sun through the sunset
     * to moon, falling to `moonShare` by night, the fill with it), and the
     * shaft and its patch the same; then `indoor`'s warm light leaned
     * toward the room's tint (`roomTint`, by its alpha times `moodMix`), so
     * a set, a rug or the structure warms or cools the room as it does in
     * 2D. By night the lamps carry the room. In the
     * YARD: the town's light for this instant — `outdoor`'s white sun and
     * sky through the town tint, the sun going out with the night, and the
     * same tint on the unlit sign and house (the 2D plot's grade).
     *
     * The light is laid ONCE: on the lights, which light every lit surface
     * and the residents with them (`drawActor` draws them white). The time
     * of day's grade is the curve's (`HOME_3D.lighting.grade` by the hour),
     * on every program alike, the unlit effects included: no tint of the
     * room's own duplicates it. Either way the lamps come up as the day
     * goes. Re-read at most once a `outdoorSampleMs`: the sky moves over
     * minutes, not frames.
     */
    private light(nowMs: number): void {
        const { outdoorSampleMs, moodMix } = HOME_3D.lighting;
        if (nowMs - this.lightSampledAt < outdoorSampleMs) return;
        this.lightSampledAt = nowMs;
        const frame = this.options.outdoorLight?.() ?? NOON;
        const hour = home3dWindowHour(frame);
        const { day } = hour;
        this.lamps.setStrength(furnitureLightStrength(day));
        const outdoors = this.room.shell.outdoors;
        this.rig.setBlend(outdoors ? OUTDOOR : INDOOR);
        // The time of day's grade is the hour's, indoors and out; the curve takes it with the row's exposure.
        blendStageGrade(HOME_GRADE_ROWS, HOME_3D.lighting.grade, home3dGradeBlend(hour), this.rig.grade);
        this.rig.applyGrade(this.stage.renderer);
        if (!outdoors) {
            // The window's light at the hour: the key's colour and strength, and the fill it throws about.
            home3dWindowKeyColour(this.key.color, hour);
            this.key.intensity *= hour.keyShare;
            this.fill.intensity *= hour.fillShare;
            const tint = this.roomTint(frame);
            this.mood.set(tint.colour);
            const lean = clamp01(tint.alpha * moodMix);
            // The ground leans to the mood at its own share of the sky's light, so the split holds.
            home3dGroundShare(this.fill, this.moodGround).multiply(this.mood);
            this.fill.color.lerp(this.mood, lean);
            this.fill.groundColor.lerp(this.moodGround, lean);
            this.key.color.lerp(this.mood, lean);
            this.room.setLightTint(0xffffff);
            this.room.setDaylight(day, hour.sunset);
            this.dressing?.light?.({ fill: this.fill, key: this.key });
            return;
        }
        this.mood.set(frame.tint);
        this.fill.color.multiply(this.mood);
        this.fill.groundColor.multiply(this.mood);
        this.key.color.multiply(this.mood);
        this.key.intensity *= day;
        this.room.setLightTint(frame.tint);
        this.room.setDuskMix(frame.duskMix);
    }

    /** The room's effects light; the yard is lit by the town, never by a rug or a set. */
    private roomLightOf(layout: RoomLayout, outdoors: boolean): RoomLight | undefined {
        return outdoors ? undefined : resolveRoomEffects(layout).light;
    }

    /** Point lights on `full`; a glow on the floor on `light`, the phone model tier's (`home3dQualityOf`). */
    private lampMode(quality: Home3dQuality): Home3dLampMode {
        return quality === 'light' ? 'glow' : 'lights';
    }

    /**
     * The editor's cursor and the piece in hand, or null for none. While
     * there is one, every frame draws the standing pieces in its way
     * see-through (`HOME_3D.seeThrough`); with none — walk mode, the editor
     * closed — every piece is opaque again at once.
     */
    setCursor(state: Home3dCursorState | null): void {
        if (this.disposed) return;
        this.cursor.set(state);
        this.cursorState = state;
        this.subjects = this.subjectsOf(state);
        if (!state) {
            this.room.setSeeThrough(NONE);
            this.room.setHouseSeeThrough(() => false);
        }
        if (state) {
            const { rect } = state;
            const midU = (rect.u0 + rect.u1) / 2;
            const midV = (rect.v0 + rect.v1) / 2;
            if (rect.surface === 'floor') this.cursorAt.set(midU, 0, midV);
            else this.cursorAt.set(midU, midV, this.room.shell.wallZ);
        }
    }

    /**
     * The floor or wall cell under a client point on the canvas at `rect` — the first raycaster (`Home3dPicker`) —
     * snapped to its cell or, under `free` placement (doc 73 §6), a float cell.
     */
    pick(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Cell | null {
        if (this.disposed) return null;
        return this.picker.pick(this.camera, this.layout, rect, clientX, clientY, mode);
    }

    /**
     * Where Free placement aims a piece from a client point (doc 73 §6): the
     * `free` pick, offset as `PlotScene.editorPoint` offsets it (`home3dFreePoint`).
     */
    pickFree(rect: Home3dViewRect, clientX: number, clientY: number): Cell | null {
        const point = this.pick(rect, clientX, clientY, 'free');
        return point ? home3dFreePoint(this.layout, point) : null;
    }

    /** The standing piece under a client point, at its anchor cell; else `pick`'s cell, with no piece. */
    pickPiece(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Home3dPick | null {
        if (this.disposed) return null;
        return this.picker.pickPiece(this.camera, this.layout, rect, clientX, clientY, this.room.standingPieces(), mode);
    }

    /** The selection highlight: one piece, by instance id, or none (`Home3dRoom.setHighlight`). */
    setHighlight(instanceId: string | null): void {
        if (this.disposed) return;
        this.highlight = instanceId;
        this.room.setHighlight(instanceId);
    }

    /**
     * Where a world point is drawn on a `width` x `height` CSS px canvas,
     * from the top left — through the camera as it stands this frame, view
     * offset and all. Null when the point is behind the lens.
     */
    toCanvas(point: THREE.Vector3Like, width: number, height: number): { x: number; y: number } | null {
        if (this.disposed) return null;
        const ndc = this.projected.set(point.x, point.y, point.z).project(this.camera);
        if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || ndc.z < -1 || ndc.z > 1) return null;
        return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
    }

    /**
     * One piece's box on a `width` x `height` CSS px canvas, as it is drawn
     * this frame (`visibleScreenBox`): its model's own vertices where one
     * stands, else its picture, box or decal. The piece toolbar stands on
     * its top. Null for a piece not drawn, or off the lens.
     */
    pieceScreenBox(instanceId: string, width: number, height: number): ScreenBox | null {
        if (this.disposed) return null;
        const objects = this.room.pieceObjects(instanceId);
        return objects.length ? visibleScreenBox(objects, point => canvasPointOf(point, this.camera, width, height)) : null;
    }

    /** Where a cell's centre is on screen, client px — for the e2e seam's real click. */
    cellToClient(rect: Home3dViewRect, cell: Cell): { x: number; y: number } {
        return this.picker.project(this.camera, this.layout, rect, cell);
    }

    /** The instance ids the room draws now, whether the cursor crosses a refusal out, and which piece is lit. */
    drawn(): {
        readonly instanceIds: readonly string[];
        readonly cursorCrossed: boolean;
        readonly ghost: boolean;
        /** What the piece in hand is drawn as: its model wherever the room stands one, else its picture. */
        readonly ghostKind: Home3dGhostKind;
        readonly highlighted: string | null;
        readonly seeThrough: readonly string[];
    } {
        return {
            instanceIds: this.room.instanceIds(),
            cursorCrossed: this.cursor.crossed,
            ghost: this.cursor.ghostObject !== null,
            ghostKind: this.cursor.ghostKind,
            highlighted: this.room.highlightedPiece(),
            seeThrough: this.room.seenThrough(),
        };
    }

    /** Read the light again on the next draw rather than at the next `outdoorSampleMs`: a probe pinned the hour. */
    relight(): void {
        this.lightSampledAt = Number.NEGATIVE_INFINITY;
    }

    /** The outline's meshes standing now (`ObjectOutline.meshes`), and what they ring: for a spec and the probe. */
    outlined(): { readonly objects: readonly THREE.Object3D[]; readonly meshes: readonly THREE.Mesh[] } {
        return { objects: this.outline?.outlined ?? [], meshes: this.outline?.meshes() ?? [] };
    }

    /**
     * Load the emotes' chunk once and build them; a failed load is asked
     * for again by the next frame with an effect. An emote listed while it
     * loads plays from where its clock stands when it lands.
     */
    private ensureEmotes(): void {
        if (this.emoteParticles || this.emotesLoading || this.disposed) return;
        this.emotesLoading = this.loadEmotes().then(
            chunk => {
                if (this.disposed) return;
                this.emoteParticles = new chunk.EmoteParticles({
                    name: 'home-3d-emote',
                    sheet: key => this.options.particleSheet?.(key) ?? null,
                    texture: sheet => this.textures.image(particleSheetPath(sheet)),
                    // Cell-space px to the centred floor, as the actors stand.
                    place: effect => ({
                        x: effect.x * HOME_3D_WORLD_PER_PX - (this.layout.w * HOME_3D.cellWorld) / 2,
                        y: 0,
                        z: effect.y * HOME_3D_WORLD_PER_PX - (this.layout.h * HOME_3D.cellWorld) / 2,
                    }),
                });
                this.stage.scene.add(this.emoteParticles.group);
            },
            () => {
                this.emotesLoading = null;
            },
        );
    }

    /** The emotes' chunk, which carries the particle sheets' player the room's sparkle uses too; a spec hands in its own. */
    protected loadEmotes(): Promise<typeof Home3dEmoteChunk> {
        return import('./home-3d-emote-particles');
    }

    /** Settles once the emotes' chunk landed or failed; at once with none asked for. */
    emotesSettled(): Promise<void> {
        return this.emotesLoading ?? Promise.resolve();
    }

    /** Settles once the room's ambience sheet and the chunk its flipbook rides landed or failed; at once with none asked for. */
    ambienceSettled(): Promise<void> {
        return this.ambienceLoading ?? Promise.resolve();
    }

    /** Settles once the outline's chunk landed or failed; at once with none asked for. */
    outlineSettled(): Promise<void> {
        return this.outlineLoading ?? Promise.resolve();
    }

    /** What the yard's authored house shows now (cell, night share), or null without one — for a spec and the probe. */
    houseLook(): Home3dHouseLook | null {
        return this.disposed ? null : this.room.houseLook();
    }

    /**
     * The top of a friend-plot slot's sign (doc 22 §6.4), world units, where
     * the view stands its words over it; null without one, or until drawn.
     */
    lotSignTop(): { readonly x: number; readonly y: number; readonly z: number } | null {
        return this.disposed ? null : this.room.lotSignTop();
    }

    /** `width`/`height` in device pixels; the pixel ratio is the preset's under the cap (`graphicsPixelRatio`). */
    resize(width: number, height: number, dpr: number): void {
        const size = this.disposed ? null : this.stage.resize(width, height, dpr);
        if (!size) return;
        this.sizePost();
        this.cssHeight = size.cssHeight;
        this.camera.aspect = width / Math.max(1, height);
        this.project(width, height);
    }

    /**
     * Frame the room clear of the right-hand `fraction` of the canvas (the
     * docked palette's): the lens's centre moves to the middle of what is
     * left, so the pivot — the room, or the follow — is drawn there. The
     * picture still fills the canvas; the pick and the probe's projection
     * read the same matrix, so a click lands where it is drawn.
     */
    setFrameInset(fraction: number): void {
        const inset = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
        if (this.disposed || inset === this.inset) return;
        this.inset = inset;
        const size = this.stage.size;
        if (size) this.project(size.width, size.height);
    }

    /**
     * The video settings (Settings → Video, the camp's presets), applied
     * live:
     * - the pixel ratio: the preset's render scale over the device's ratio
     *   under the player's cap (`graphicsPixelRatio`, with `setLimits`);
     * - the key light's shadow map (`shadowMapSize`, 0 for none): the
     *   furniture models cast it, and the contact blobs stay under it,
     *   fainter (`Home3dRoom.setShadowMapped`);
     * - the model tier: every model that stands is asked for again at the
     *   new one, each old one staying until its new file lands, and then
     *   the files nothing stands as are freed;
     * - the room's tier (`home3dQualityOf`): on the phone model tier the
     *   lamps glow rather than cast, and the floor and walls are sampled
     *   with less anisotropy (`HOME_3D.surfaces.anisotropy`);
     * - AO and bloom: the post chain (`stage-post.ts` at `HOME_3D.post`)
     *   wherever the setting wants AO (`home3dPostWanted`), its chunk asked
     *   for the first time one does; elsewhere the room draws straight to
     *   the canvas.
     * The room itself is the same at every preset, its contact shadows
     * included: one draw.
     */
    setGraphics(settings: GraphicsSettings): void {
        if (this.disposed) return;
        const tierChanged = settings.modelTier !== this.graphics.modelTier;
        this.graphics = settings;
        const quality = home3dQualityOf(settings);
        if (quality !== this.stage.quality) {
            this.stage.setQuality(quality);
            // The pool hides on Light (one recompile, here) and the glow takes over.
            this.lamps.setMode(this.lampMode(quality));
            this.room.setSurfaceAnisotropy(this.surfaceAnisotropy());
        }
        this.applyShadows();
        this.stage.refit();
        this.sizePost();
        this.applyPost();
        const models = this.models;
        if (tierChanged && models) {
            models.setTier(settings.modelTier);
            const room = this.room;
            void room.reloadModels(this.modelSource).then(() => {
                // Only the room still standing says what is in use: a room
                // rebuilt meanwhile asked at the new tier already.
                // The piece in hand's model is in use too: the library clones in it, by their file.
                const held: THREE.Object3D[] = [];
                if (this.cursor.ghostKind === 'model') this.cursor.ghostObject?.traverse(node => {
                    if (node.userData[MODEL_FILE] !== undefined) held.push(node);
                });
                if (!this.disposed && this.room === room) models.releaseUnused([...room.modelObjects(), ...held]);
            });
        }
    }

    /** The caps beside the preset (Settings → Video, Advanced): the room reads the pixel ratio cap. */
    setLimits(limits: GraphicsLimits): void {
        if (this.disposed) return;
        this.limits = limits;
        this.stage.refit();
        this.sizePost();
    }

    get currentGraphics(): GraphicsSettings {
        return this.graphics;
    }

    get currentLimits(): GraphicsLimits {
        return this.limits;
    }

    /** What the video settings draw now: the room's tier, the model tier, the shadow map and the cap. */
    graphicsState(): Home3dGraphicsState {
        return {
            quality: this.stage.quality,
            modelTier: this.models?.currentTier ?? this.graphics.modelTier,
            shadowMapSize: this.key.castShadow ? this.key.shadow.mapSize.x : 0,
            devicePixelRatioCap: this.limits.devicePixelRatioCap,
        };
    }

    /** The renderer's shadow map, where it has one (a headless spec's fake may not). */
    private shadowMap(): THREE.WebGLShadowMap | null {
        return (this.stage.renderer as Partial<Pick<THREE.WebGLRenderer, 'shadowMap'>>).shadowMap ?? null;
    }

    /**
     * The key light's shadow map at the preset's size, or none at 0. Turning
     * it on or off, or a new size, changes every lit program, so each
     * material is recompiled once, here.
     */
    private applyShadows(): void {
        const size = this.graphics.shadowMapSize;
        const on = size > 0;
        let changed = this.key.castShadow !== on;
        if (this.rig.setShadowMap(size)) {
            changed = true;
            this.shadows?.invalidate();
        }
        const shadowMap = this.shadowMap();
        if (shadowMap && shadowMap.enabled !== on) {
            shadowMap.enabled = on;
            changed = true;
        }
        this.room.setShadowMapped(on);
        if (!changed) return;
        this.stage.scene.traverse(object => {
            const material = (object as THREE.Mesh).material;
            for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true;
        });
    }

    /** Aim the key at a room's box and fit its shadow camera round it (`home3dKeyShadowFrame`). */
    private aimKey(shell: Home3dShell): void {
        const frame = home3dKeyShadowFrame(shell);
        this.key.target.position.set(frame.target.x, frame.target.y, frame.target.z);
        this.key.position.set(frame.position.x, frame.position.y, frame.position.z);
        this.key.target.updateMatrixWorld();
        const camera = this.key.shadow.camera;
        camera.left = -frame.halfExtent;
        camera.right = frame.halfExtent;
        camera.top = frame.halfExtent;
        camera.bottom = -frame.halfExtent;
        camera.near = frame.near;
        camera.far = frame.far;
        camera.updateProjectionMatrix();
    }

    /** The floor's and walls' anisotropy on this tier, within the GPU's cap (`HOME_3D.surfaces.anisotropy`). */
    private surfaceAnisotropy(): number {
        return home3dSurfaceAnisotropy(this.stage.quality, this.maxAnisotropy);
    }

    get currentQuality(): Home3dQuality {
        return this.stage.quality;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
        // Reduce Motion turns the ambience off, as 2D does, rather than freezing it.
        this.syncAmbience();
        // And a watered bed's sparkle; its wet soil stays.
        this.room.garden.setReducedMotion(on);
    }

    /** The ring's rock, the dig outline and the ambience, as drawn now. */
    effects(): Home3dEffectsState {
        const ambience = this.ambience;
        return {
            rocking: this.disposed ? [] : this.room.rockingPieces(),
            dig: this.digOutline.mesh.visible,
            ambience: ambience ? { key: ambience.sheet, emitters: ambience.flipbook?.playing ?? 0 } : null,
            emotes: this.emoteParticles?.playing() ?? 0,
        };
    }

    frameCount(): number {
        return this.stage.frameCount();
    }

    /**
     * One more draw of the room as it stands, through its own `render` (no
     * `draw` step, no frame counted): a Decorate swap copies the picture in
     * the same task (`View3dHandoverService.registerView`).
     */
    redraw(): void {
        if (!this.disposed) this.render(0);
    }

    /** The GPU behind the stage, for Auto's first guess. */
    gpuRenderer(): string {
        return this.stage.gpuRenderer();
    }

    counts(): Home3dRoomCounts & { readonly residents: number; readonly residentsShown: number } {
        return { ...this.room.counts(), residents: this.actors.ids().filter(id => id.startsWith('roster:')).length, residentsShown: this.actors.billboards().filter(entry => entry.id.startsWith('roster:')).length };
    }

    /** Where the lens is, and which way the cards face: the probe's view of the camera. */
    cameraState(): { readonly x: number; readonly y: number; readonly z: number } {
        const { x, y, z } = this.camera.position;
        return { x, y, z };
    }

    /** Frame times against wall time, for the probe and the test API. Renderer-only. */
    bench(ms: number): Promise<ThreeStageBench | null> {
        return this.stage.bench(ms);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.outline?.dispose();
        this.outline = null;
        this.actors.dispose();
        this.sunShadows?.dispose();
        this.sunShadows = null;
        this.cursor.dispose();
        this.clearAmbience();
        for (const { flipbook } of this.placed.values()) flipbook?.dispose();
        this.placed.clear();
        this.digOutline.dispose();
        this.emoteParticles?.dispose();
        this.room.dispose();
        this.lamps.dispose();
        this.models?.dispose();
        this.sprites.dispose();
        this.textures.dispose();
        this.rig.dispose();
        this.post?.dispose();
        this.post = null;
        this.stage.dispose();
    }

    /** Is this frame drawn through the post chain? Only once it is here, and while the setting wants it (`home3dPostWanted`). */
    private get postActive(): boolean {
        return this.post !== null && home3dPostWanted(this.graphics);
    }

    /** The frame's render (`ThreeStage`'s `render`): through the post chain while it is active, else straight to the canvas. */
    private render(dt: number): void {
        // The grade is one uniform per page: this view's, for this draw.
        this.rig.applyGrade(this.stage.renderer);
        this.dressing?.tone?.(this.stage.renderer);
        // At the first draw, as the outline's chunk is: a room never drawn fetches neither.
        if (!this.postAsked) {
            this.postAsked = true;
            this.applyPost();
        }
        if (this.key.castShadow) this.shadows?.step(this.stage.scene, this.key);
        if (this.post && this.postActive) this.post.render(dt);
        else this.stage.renderer.render(this.stage.scene, this.camera);
    }

    /** Ask for the post chain if the setting wants it, and set its passes to the setting's. */
    private applyPost(): void {
        if (home3dPostWanted(this.graphics)) this.ensurePost();
        this.post?.setEffects(this.graphics);
    }

    /**
     * Load the post chain once (`options.loadPost`), the first time a setting
     * asks for it, and build it at the room's numbers. Until it lands, or if
     * it never does, the room draws straight. On a GPU that cannot draw into
     * the chain's half-float target the chain is `null` (iOS audit A4), and
     * `postLoading` stays held: the room draws straight for good, asking
     * nothing again.
     */
    private ensurePost(): void {
        const load = this.options.loadPost;
        if (!load || this.post || this.postLoading || this.disposed) return;
        this.postLoading = true;
        load().then(chunk => chunk.createStagePost(this.stage.renderer, this.stage.scene, this.camera, {
            numbers: this.options.smoothEdges ? { ...HOME_3D.post, msaaSamples: 4 } : HOME_3D.post,
            hiddenFromAo: () => this.hiddenFromAo(),
            afterOutput: () => this.afterOutput(),
        })).then(
            post => {
                this.postLoading = !post;
                if (this.disposed) {
                    post?.dispose();
                    return;
                }
                this.post = post;
                post?.setEffects(this.graphics);
                this.sizePost();
            },
            () => {
                this.postLoading = false;
            },
        );
    }

    /** The post chain's targets at the stage's size and pixel ratio, after every resize and refit. */
    private sizePost(): void {
        const size = this.stage.size;
        if (!this.post || !size) return;
        this.post.setSize(size.cssWidth, size.cssHeight, this.stage.renderer.getPixelRatio());
    }

    /**
     * What the AO pass must not see, the camp's rule (`Camp3dScene.hiddenFromAo`):
     * the room's cut-out cards and decals (`Home3dRoom.hiddenFromAo`) and
     * the residents' billboards.
     */
    private hiddenFromAo(): THREE.Object3D[] {
        return [...this.room.hiddenFromAo(), ...(this.dressing?.hiddenFromAo() ?? []), ...(this.sunShadows?.meshes() ?? []), ...this.actors.billboards().map(entry => entry.billboard.mesh)];
    }

    /**
     * What sits the post chain out, drawn after its output as a straight
     * render draws it (`StagePostOptions.afterOutput`): what the room blends
     * over the picture (`Home3dRoom.afterOutput`), the sprites and their contact
     * shadows, the lamps' glow, the effects (the dig outline, the emotes,
     * the ambience), and the editor's marks, whose colors are UI (the
     * cursor, the hover rings). None of it takes AO or bloom.
     */
    private afterOutput(): THREE.Object3D[] {
        const actorShadows = this.actors.shadowGroup;
        return [
            ...this.room.afterOutput(),
            // Else the corner shading of what stands behind a Pokémon is laid over it (owner 2026-12-21).
            ...this.actors.billboards().map(entry => entry.billboard.mesh),
            ...(actorShadows ? [actorShadows] : []),
            this.lamps.glowMesh,
            this.digOutline.mesh,
            ...(this.emoteParticles ? [this.emoteParticles.group] : []),
            ...(this.ambience?.flipbook ? [this.ambience.flipbook.mesh] : []),
            ...[...this.placed.values()].flatMap(({ flipbook }) => (flipbook ? [flipbook.mesh] : [])),
            this.cursor.group,
            ...(this.outline?.meshes() ?? []),
            ...(this.dressing?.afterOutput?.() ?? []),
        ];
    }

    /** The projection: the camera's aspect, shifted left by half the inset. */
    private project(width: number, height: number): void {
        if (this.inset > 0) this.camera.setViewOffset(width, height, (width * this.inset) / 2, 0, width, height);
        else this.camera.clearViewOffset();
        this.camera.updateProjectionMatrix();
    }

    private buildRoom(layout: RoomLayout, art: Home3dRoomArt): Home3dRoom {
        const shell = home3dShell(layout);
        this.pivot.set(shell.centre.x, shell.centre.y, shell.centre.z);
        this.aimKey(shell);
        const pieces = home3dPieces(layout);
        const room = new Home3dRoom(shell, pieces, art, { load: next => this.track(this.loadArt(next)) }, {
            sheet: key => this.options.particleSheet?.(key) ?? null,
            texture: sheet => this.textures.image(particleSheetPath(sheet)),
            // Fetched on the first wet bed, the emotes' player.
            player: () => this.loadEmotes().then(chunk => chunk.ParticleSheetPlayer),
        });
        room.garden.setReducedMotion(this.reducedMotion);
        room.setSurfaceAnisotropy(this.surfaceAnisotropy());
        room.setShadowMapped(this.key.castShadow);
        this.standModels(room, layout);
        // The yard's house asks the camp's chain (doc 77 §3.2, B1); its facade is held meanwhile.
        room.standHouse(this.modelSource);
        this.lamps.setSources(this.dressing ? [] : home3dLampSources(pieces));
        room.group.visible = !this.dressing;
        this.roomLight = this.roomLightOf(layout, shell.outdoors);
        this.stage.scene.add(room.group);
        this.syncAmbience();
        return room;
    }

    /**
     * The room's models, its flower beds' at their look on the garden's
     * day, and the garden's marks on the floor. After `sync`, with the same
     * layout.
     */
    private standModels(room: Home3dRoom, layout: RoomLayout): void {
        room.syncModels(home3dModelSpots(layout, undefined, this.gardenDay), this.modelSource);
        room.syncGarden(layout, this.gardenDay);
    }

    /**
     * A frame's garden day. A roll or a watering that moved it restands
     * the beds (a model only where its look changed) and redraws their
     * marks; the same day changes nothing. A string compare a frame.
     */
    private followGardenDay(frame: Home3dRoomFrame | null): void {
        if (!frame || frame.gardenDay === this.gardenDay) return;
        this.gardenDay = frame.gardenDay;
        this.standModels(this.room, this.layout);
    }

    /**
     * Play the room's ambience, as the 2D room does (`PlotScene.applyRoomAmbience`):
     * the sheet its rows name (`resolveRoomEffects(...).ambience`,
     * `AMBIENCE_PARTICLE`), at `AMBIENCE_SCALE`, looping over the 2D room's
     * own emitter cells, all of it one draw (`ParticleFlipbook`). Idempotent:
     * the same sheet over the same room keeps playing. Off under Reduce
     * Motion; nothing, and no error, when the manifest has no such sheet or
     * its picture never arrives.
     */
    private syncAmbience(): void {
        if (this.disposed) return;
        const layout = this.layout;
        const ambience = this.reducedMotion ? undefined : resolveRoomEffects(layout).ambience;
        const sheet = ambience ? this.options.particleSheet?.(AMBIENCE_PARTICLE[ambience]) ?? null : null;
        const key = ambience && sheet ? `${sheet.key}@${layout.w}x${layout.h}` : null;
        if (key === (this.ambience?.key ?? null)) return;
        this.clearAmbience();
        if (!ambience || !sheet || !key) return;
        const playing: { readonly key: string; readonly sheet: string; flipbook: ParticleFlipbook | null } = { key, sheet: sheet.key, flipbook: null };
        this.ambience = playing;
        // The flipbook rides the emotes' chunk (`loadEmotes`), fetched beside the sheet's picture.
        this.ambienceLoading = Promise.all([this.textures.image(particleSheetPath(sheet)), this.loadEmotes()]).then(
            ([texture, chunk]) => {
                if (this.disposed || this.ambience !== playing) return;
                playing.flipbook = this.ambienceFlipbook(chunk.ParticleFlipbook, sheet, texture, ambience, home3dAmbienceSpots(layout));
                this.stage.scene.add(playing.flipbook.mesh);
            },
            () => undefined,
        );
    }

    /** Play these over spots of the caller's own, in place of the last ones played so; what was playing already goes on. */
    playAt(wanted: ReadonlyMap<RoomAmbience, readonly ParticleFlipbookSpot[]>): void {
        if (this.disposed) return;
        for (const [ambience, { flipbook }] of this.placed) {
            const spots = this.reducedMotion ? undefined : wanted.get(ambience);
            if (spots) flipbook?.setSpots(spots);
            else {
                flipbook?.dispose();
                this.placed.delete(ambience);
            }
        }
        if (this.reducedMotion) return;
        for (const [ambience, spots] of wanted) {
            const sheet = this.placed.has(ambience) ? null : this.options.particleSheet?.(AMBIENCE_PARTICLE[ambience]);
            if (!sheet) continue;
            const playing: { flipbook: ParticleFlipbook | null } = { flipbook: null };
            this.placed.set(ambience, playing);
            void Promise.all([this.textures.image(particleSheetPath(sheet)), this.loadEmotes()]).then(([texture, chunk]) => {
                if (this.disposed || this.placed.get(ambience) !== playing) return;
                playing.flipbook = this.ambienceFlipbook(chunk.ParticleFlipbook, sheet, texture, ambience, spots);
                this.stage.scene.add(playing.flipbook.mesh);
            }, () => undefined);
        }
    }

    private ambienceFlipbook(
        Flipbook: typeof Home3dEmoteChunk.ParticleFlipbook, sheet: ParticleFlipbookSheet, texture: THREE.Texture, ambience: RoomAmbience, spots: readonly ParticleFlipbookSpot[],
    ): ParticleFlipbook {
        const flipbook = new Flipbook(sheet, texture, {
            name: 'home-3d-ambience',
            worldPerPx: HOME_3D_WORLD_PER_PX * AMBIENCE_SCALE[ambience],
            loop: true,
            opacity: HOME_3D.effects.ambienceOpacity,
        });
        flipbook.setSpots(spots);
        return flipbook;
    }

    private clearAmbience(): void {
        this.ambience?.flipbook?.dispose();
        this.ambience = null;
    }

    /**
     * The piece in hand's model (owner playtest 2026-11-21: it must never
     * switch to its 2D picture as it is lifted, moved or turned): the spot
     * the room would stand it on at the cursor (`home3dModelSpot`, the
     * garden's day and all), stood and seated by the room's own rules. Null
     * where the room draws the piece as its picture: no slot, no library,
     * or a yard piece other than a flower bed or a flat row's model
     * (`Home3dRoom.syncModels`, `home3dYardStandsModel`).
     */
    private ghostModel(item: PlacedItem): Home3dGhostModel | null {
        if (!this.models) return null;
        const room = this.room;
        const spot = home3dModelSpot(this.layout, item, undefined, this.gardenDay);
        if (!spot || (room.shell.outdoors && !home3dYardStandsModel(spot))) return null;
        return {
            key: home3dModelShapeKey(spot),
            stand: () => this.modelSource.load(spot.modelId).then(model => (model ? room.standGhostModel(model, spot) : null)),
            place: holder => room.placeGhostModel(holder, spot),
        };
    }

    /** The pieces standing on the cursor's cells, and the one it snapped to. */
    private subjectsOf(state: Home3dCursorState | null): ReadonlySet<string> {
        if (!state?.cells) return state?.target ? new Set([state.target]) : NONE;
        const on = home3dPiecesOn(this.layout, state.cells);
        if (state.target) on.add(state.target);
        return on;
    }

    /** This frame's see-through: whatever stands between the lens and the cursor, once the camera and the cards are placed. */
    private seeThrough(): void {
        const state = this.cursorState;
        if (!state) return;
        const standing = this.room.standingPieces();
        const target = state.target ? standing.get(state.target) : undefined;
        this.occluders.find(this.camera, state.rect, this.room.shell.wallZ, standing, this.subjects, [this.cursor.ghostObject, target], this.occluding);
        this.room.setSeeThrough(this.occluding);
        // The yard's house, model or facade, goes see-through by the same sight lines.
        this.room.setHouseSeeThrough(house => this.occluders.hides(house));
    }

    private buildCursor(layout: RoomLayout): Home3dCursor {
        const cursor = new Home3dCursor(layout, { load: art => this.loadArt(art) }, item => this.ghostModel(item));
        this.stage.scene.add(cursor.group);
        return cursor;
    }

    /** Count a load towards `whenSettled` until it lands or fails. */
    private track<T>(load: Promise<T>): Promise<T> {
        this.loading.add(load);
        const done = () => { this.loading.delete(load); };
        load.then(done, done);
        return load;
    }

    private loadArt(art: Home3dArt): Promise<THREE.Texture> {
        return loadHome3dArt(this.textures, art);
    }

    private readonly mountActor = async (actor: Home3dActor): Promise<PmdBillboard> => {
        const sheet = await this.sprites.load(getPMDSpriteInfo(actor.species).spriteId, actor.animations, actor.variant);
        return new PmdBillboard(sheet, { facing: actor.facing, animation: actor.animation });
    };

    /** One role beyond an actor's mounted set, as its own one-role sheet of the same species and coat. */
    private readonly loadRole = async (actor: Home3dActor, role: string): Promise<PmdAnimationSheet | undefined> => {
        const sheet = await this.sprites.load(getPMDSpriteInfo(actor.species).spriteId, [role], actor.variant);
        return sheet.animations.get(role);
    };

    /** The seat a seated actor sits on, as drawn this frame; null off a seat, or with no seat drawn there. */
    private seatOf(actor: Home3dActor): THREE.Box3 | null {
        if (this.dressing) {
            const across = 2 * this.dressing.bodyClearance;
            return this.seatBox.setFromCenterAndSize(this.anchor, this.bodyReach.set(across, 0, across));
        }
        if (!actor.seated) return null;
        const seat = seatItemAt(this.layout, { x: Math.floor(actor.x / CELL_PX), y: Math.floor(actor.y / CELL_PX) });
        return seat && this.room.pieceBounds(seat.instanceId, this.seatBox) ? this.seatBox : null;
    }

    /** Where an actor's feet are drawn this frame: its x kept inside the walls (`drawActor`), its z the frame's. */
    private drawnFeet(actor: Home3dActor): { x: number; z: number } {
        return { x: this.drawnX.get(actor.id) ?? actor.anchor.x, z: actor.anchor.z };
    }

    /** How high an actor stands over the room's floor: 0, but on a dressing's seat. */
    private raised(actor: Home3dActor): number {
        return this.dressing?.raised.get(actor.id) ?? 0;
    }

    /** One sprite texel, world units: the room's, or a dressing's own scale of it. */
    private get worldPerTexel(): number {
        return HOME_3D.worldPerTexel * (this.dressing?.actorScale ?? 1);
    }

    /** One mounted actor, this draw: stand it, face it, animate it. */
    private readonly drawActor = (actor: Home3dActor, billboard: PmdBillboard): void => {
        const clock = this.actorClock;
        const y = this.raised(actor);
        // Where it was drawn last frame, so this frame's scale reads the same spot.
        billboard.setAnchor(this.anchor.set(this.drawnX.get(actor.id) ?? actor.anchor.x, y, actor.anchor.z));
        billboard.facing = actor.facing;
        // What the 2D body plays: Walk, Idle, a mood's Sleep, an emote's Dance (loaded on first ask).
        this.actors.playRole(actor.id, billboard, actor.animation, clock, this.loadRole);
        // As fast as 2D plays it: the sprinting leader's Walk at the run's speed.
        billboard.setSpeed(actor.speed, clock);
        // A seated leader is drawn over its seat, card, box or model (doc 77 §6).
        const off = this.dressing?.seated?.get(actor.id);
        if (off) {
            // Sorted off the front of its seat: whole from the front, and behind the backrest from the back.
            const [x, z] = [this.camera.position.x - this.anchor.x, this.camera.position.z - this.anchor.z];
            billboard.sortNearer(((off.x * x + off.z * z) / Math.max(1e-3, Math.hypot(x, z))) * this.dressing!.bodyClearance);
        } else billboard.clearDepthOf(this.seatOf(actor), this.camera);
        // Lit as a standing card is, by the room's own lights (its mood, the
        // key, a lamp's point light): the tint is theirs, never a second grade.
        // …and never wider than the floor between the side walls, so the clamp below can always hold it.
        billboard.update(clock, {
            camera: this.camera,
            viewportPx: this.stage.viewport,
            tint: this.dressing?.tintAt(this.anchor.x, y, this.anchor.z, this.bodyTint) ?? WHITE,
            worldPerTexel: this.worldPerTexel,
            lights: this.lights,
            // Sorted upright, so the back wall never cuts a tall Pokémon's head (owner 2026-11-21).
            upright: this.dressing ? this.towardsCamera : PMD_BILLBOARD_SET_FRONT,
            maxWidth: this.bodyWidth,
        });
        // …and its drawn body kept inside the side walls, whatever its size; a sitter stays on its seat.
        const x = actor.seated ? actor.anchor.x : home3dActorInsideWalls(actor.anchor.x, billboard.drawnHalfWidths(), this.room.shell);
        this.drawnX.set(actor.id, x);
        billboard.setAnchor(this.anchor.set(x, y, actor.anchor.z));
    };

    /** Ask for the dressing's shadows, unless they are here or on their way. */
    private ensureSunShadows(): void {
        this.sunShadowsLoading ??= import('../../../../shared/lib/three/pmd-actor-sun-shadows').then(
            chunk => {
                if (this.disposed) return;
                this.sunShadows = new chunk.PmdActorSunShadows('home-3d-actor-sun-shadows');
                this.stage.scene.add(this.sunShadows.group);
            },
            () => {
                this.sunShadowsLoading = null;
            },
        );
    }

    /** Ask for the outline's chunk (`options.loadOutline`), unless it is here or on its way. */
    private ensureOutline(): void {
        const load = this.options.loadOutline;
        if (!load || this.outlineChunk || this.outlineLoading || this.disposed) return;
        this.outlineLoading = load().then(
            chunk => {
                this.outlineChunk = chunk;
            },
            () => {
                this.outlineLoading = null;
            },
        );
    }

    /** What this draw outlines (`home3dOutlineTarget`), as the room draws it: a piece, the yard's house, a slot's sign. */
    private outlineObjects(roomFrame: Home3dRoomFrame | null): THREE.Object3D[] {
        const target = home3dOutlineTarget(this.cursorState !== null, this.highlight, roomFrame?.prompt);
        if (this.dressing) return [...this.dressing.outlined()];
        if (!target) return [];
        if (target.kind === 'piece') return this.room.pieceObjects(target.instanceId);
        const object = target.kind === 'house' ? this.room.houseObject() : target.kind === 'lot' ? this.room.signObject() : null;
        return object ? [object] : [];
    }

    /** One frame's placing, before the stage renders it. */
    private draw(dt: number, nowMs: number): void {
        // The room frame, once: the camera follows its walker, the view
        // places its prompt from it, and its actors are drawn from it.
        const roomFrame = this.options.frame?.() ?? null;
        this.followGardenDay(roomFrame);
        const pose = this.options.camera.step(dt, roomFrame);
        this.pivot.x = this.options.camera.targetX?.() ?? this.room.shell.centre.x;
        this.pivot.z = this.options.camera.targetZ?.() ?? this.room.shell.centre.z;
        placeOrbitCamera(this.camera, this.pivot, pose);
        // A set may be seen from every side, so its bodies stand upright facing the lens, not the room's front.
        if (this.dressing) this.towardsCamera.subVectors(this.camera.position, this.pivot).setY(0).normalize();
        this.light(nowMs);
        // The authored house's flicker cell; reduced motion holds its first phase.
        this.room.stepHouse(nowMs, this.reducedMotion);
        // Animated furniture plays its strip; reduced motion holds frame one.
        // A diary opens and shuts with its Team Log (the frame's opening and closing).
        this.room.stepStrips(nowMs, this.reducedMotion, roomFrame?.effects);
        // The lamps nearest the pivot take the lights; reduced motion holds a flame steady.
        this.lamps.step(nowMs, this.reducedMotion, this.pivot);
        // Cards face the view plane, at the camera's yaw (doc 56 §4).
        this.room.faceView(pose.az);
        // A rung bell rocks about its feet across the screen (no rock under Reduce Motion).
        this.room.setRocks(home3dRingRocks(roomFrame?.effects, nowMs, this.reducedMotion, this.rocks), pose.az);
        // The dig-up carry's target, on the floor.
        this.digOutline.set(this.layout, roomFrame?.dig);
        // An emote's particle over its speaker, the sparkles and the ambience:
        // their own colours, graded by the time of day in the curve.
        if (roomFrame?.effects?.length) this.ensureEmotes();
        this.emoteParticles?.sync(roomFrame?.effects);
        this.emoteParticles?.step(nowMs);
        this.room.garden.step(nowMs);
        this.ambience?.flipbook?.step(nowMs);
        for (const { flipbook } of this.placed.values()) flipbook?.step(nowMs);
        // One CSS px at the cursor's distance, so its lines keep their width at any zoom.
        const distance = this.camera.position.distanceTo(this.cursorAt);
        const worldPerPx = (2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / this.cssHeight;
        this.cursor.frame(worldPerPx, pose.az);
        this.seeThrough();
        // The outline rings what is drawn of its subject now, so a model that lands mid-hover is the one ringed.
        const ringed = this.outlineObjects(roomFrame);
        // At the first draw, and again at a new hover if that load failed.
        if (!this.outlineAsked || (ringed.length > 0 && !this.ringing)) this.ensureOutline();
        this.outlineAsked = true;
        this.ringing = ringed.length > 0;
        if (!this.outline && ringed.length > 0 && this.outlineChunk) {
            this.outline = new this.outlineChunk.ObjectOutline({ colour: PMD_GOLD, widthPx: HOME_3D.highlight.outlinePx, name: 'home-3d-outline' });
        }
        if (this.dressing) {
            this.outline?.recolor(this.dressing.outlineColor ?? PMD_GOLD);
            this.outline?.rewiden(this.dressing.outlinePx ?? HOME_3D.highlight.outlinePx);
        }
        this.outline?.set(ringed);
        this.options.framed?.(roomFrame);
        const actors = home3dActors(this.layout, roomFrame);
        this.actors.sync(actors, this.mountActor, nowMs);
        // An actor gone takes its drawn spot with it.
        for (const id of this.drawnX.keys()) if (!actors.some(actor => actor.id === id)) this.drawnX.delete(id);
        // Reduced motion holds every actor on its first frame.
        this.actorClock = this.reducedMotion ? 0 : nowMs;
        collectLights(this.stage.scene, this.lights);
        this.actors.each(this.drawActor);
        this.actors.drawShadows();
        this.sunShadows?.lay(this.actors.billboards(), this.dressing && this.key, this.camera);
    }
}
