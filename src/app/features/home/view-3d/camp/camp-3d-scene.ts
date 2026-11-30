import * as THREE from 'three';

import type { PlotFacts, PlotPoint, PlotSceneSource, PlotTap } from '../../services/camp-3d-walk.service';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_WATER, CAMP_FALLS_KIND } from '../../config/camp-3d-water.config';
import { campBiome, type CampBiomeDrop, type CampBiomeLightColumn, type CampBiomeSnowfall } from '../../config/camp-biome.config';
import { campSceneryFor } from '../../config/camp-scenery.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import type { Cell } from '../../../../shared/lib/home-layout/placement';
import type { PlacementMode } from '../../../../shared/lib/home-snapshot/placement-pose';
import {
    DEFAULT_GRAPHICS_LIMITS,
    GraphicsFrameCap,
    graphicsPixelRatio,
    graphicsPreset,
    type GraphicsLimits,
    type GraphicsSettings,
} from '../../../../shared/lib/graphics/graphics-settings';
import { PMD_GOLD } from '../../../../shared/config/ui-colours.config';
import { collectLights } from '../../../../shared/lib/three/card-lighting';
import type { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
import { canvasPointOf, visibleScreenBox, type ScreenBox } from '../../../../shared/lib/three/visible-bounds';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { PmdActorBillboards } from '../../../../shared/lib/three/pmd-actor-billboards';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { ActorSteadyScale, type ActorScaleEaseConfig } from '../../../../shared/lib/three/pmd-actor-scale';
import { aimBillboardRim, PMD_BILLBOARD_SET_FRONT, PmdBillboard, type BillboardRim } from '../../../../shared/lib/three/pmd-billboard';
import { PmdModelLibrary, type PmdModelLibraryDeps, type PmdModelLibraryStats } from '../../../../shared/lib/three/pmd-model-library';
import { PmdSpriteSheets, type PmdAnimationSheet } from '../../../../shared/lib/three/pmd-sprite-sheets';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { particleSheetPath } from '../../../../shared/lib/three/particle-sheet-path';
import { StageSetCamera, type StageSetPoint } from '../../../../shared/lib/three/stage-set-camera';
import { webglGpuRenderer } from '../../../../shared/lib/three/three-stage';
import type { ThreeQualityBench } from '../../../../shared/lib/three/three-quality.service';
import type { Home3dArt, Home3dSheetLookup } from '../home/home-3d-art';
import type { Home3dCursorState } from '../home/home-3d-cursor';
import { home3dOutlineTarget } from '../home/home-3d-editor-surface';
import type { Home3dDefLookup } from '../home/home-3d-layout';
import type { Home3dPick, Home3dViewRect } from '../home/home-3d-pick';
import { home3dRingRocks } from '../home/home-3d-effects';
import { home3dQualityOf, home3dSurfaceAnisotropy } from '../home/home-3d-decal';
import { camp3dActors, type Camp3dActor } from './camp-3d-actors';
import type { Home3dActorReach } from '../home/home-3d-actors';
import { clearArm, insideAnyBound, type FoliageBound } from './camp-3d-camera-clear';
import type { Camp3dDigOutline, Camp3dWater } from './camp-3d-effects';
import type { Camp3dEditor, Camp3dEditorDrawn, Camp3dPlotRect } from './camp-3d-editor';
import type * as Camp3dEditorChunk from './camp-3d-editor';
import type { EmoteParticles } from '../home/home-3d-emote-particles';
import { CampFoliage, FULL_FOLIAGE, type FoliageCounts, type FoliageDetail } from './camp-3d-foliage';
import type { CampCrowns } from './camp-3d-foliage-geometry';
import type * as Camp3dBladeGrassChunk from './camp-3d-blade-grass';
import type * as Camp3dWildFlowersChunk from './camp-3d-wild-flowers';
import type * as Camp3dVfxChunk from './camp-3d-vfx';
import type * as Camp3dFallsChunk from './camp-3d-falls';
import { CampLazyWildFlowers } from './camp-3d-wild-flower-host';
import { campCoverKeepOut, CampLazyLawn } from './camp-3d-grass';
import { buildCampGround, campGroundDetail, type CampGround, type CampGroundOptions } from './camp-3d-ground';
import { CampLook } from './camp-3d-look';
import { asCampTimeBlend, campTimeDistance, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import { Camp3dGarden, type Camp3dGardenRestage } from './camp-3d-garden';
import { cardRimUniforms, foliageUniforms, LAWN_GROWN } from './camp-3d-materials';
import { campGrowRadius, CampRevealGate, settledWithin } from '../../lib/camp-reveal';
import type { CampPost } from './camp-3d-post';
import { Camp3dProps, type Camp3dModelSource, type Camp3dPropsCounts } from './camp-3d-props';
import { CampScenery, campSceneryPlacements, sceneryStandIns, type CampSceneryCounts, type SceneryPlacement } from './camp-3d-scenery';
import { CampLightColumn } from './camp-3d-light-column';
import { Camp3dLights } from './camp-3d-lights';
import type { Home3dLampState } from '../home/home-3d-lamps';
import { CampExits } from './camp-3d-exits';
import type * as Camp3dSnowfallChunk from './camp-3d-snowfall';
import type * as Camp3dCloudsChunk from './camp-3d-clouds';
import { CampPond } from './camp-3d-water';
import { campYardSquare, type CampHeightfield } from './camp-heightfield';
import { campWorld, type CampWorld } from './camp-world';
import { camp3dGroundAt } from './camp-3d-walk-pick';

export interface Camp3dSceneOptions {
    /** The outdoor plot (`Camp3dWalkService`'s source): its facts once, its frame every draw. */
    readonly source: PlotSceneSource;
    /** The camp's ground, decoded from its heightmap (`decodeCampHeightfield`). */
    readonly field: CampHeightfield;
    /** The bushes' and shrubs' builds (`CAMP_CROWNS`, their own chunk, loaded beside the heightmap). */
    readonly crowns: CampCrowns;
    readonly resolveAssetUrl: (relative: string) => string;
    /** The objects manifest, for animated pieces and the authored house. */
    readonly sheets: Home3dSheetLookup;
    readonly onContextLost: () => void;
    /**
     * A frame threw. The loop has already stopped, so the owner reports it
     * and takes the same way out as a lost context; called once.
     */
    readonly onFrameError: (error: unknown) => void;
    /**
     * After every drawn frame, with the camera where it drew: the view
     * floats its chips (`plotToCanvas`) and names the leader from here.
     */
    readonly framed?: () => void;
    readonly reducedMotion?: boolean;
    /**
     * The video settings to start at (#3531, `GraphicsSettingsService.settings`);
     * absent, the High preset. A function is asked once, with the GPU string
     * the new context tells, before anything is built or drawn: that is where
     * Auto makes its first guess, so a software rasteriser starts at its
     * own row (`software`, below Low) rather than drawing, fetching and
     * loading High's first.
     */
    readonly graphics?: GraphicsSettings | ((gpu: string) => GraphicsSettings);
    /** The pixel ratio and fps caps beside them; absent, `DEFAULT_GRAPHICS_LIMITS`. */
    readonly limits?: GraphicsLimits;
    /** A row or the town clock's blend of the three (`campTimeAtTime`); absent, `CAMP_3D.look.defaultTime` (golden hour). */
    readonly timeOfDay?: CampTimeOfDay | CampTimeBlend;
    /** Today's garden day, for the flowers' looks. */
    readonly gardenDay?: string;
    /** The furniture rows; absent, the registry. A spec hands in its own. */
    readonly defs?: Home3dDefLookup;
    /** How much of the world to build; absent, all of it. A spec builds a sliver. */
    readonly foliage?: FoliageDetail;
    readonly ground?: CampGroundOptions;
    /**
     * The model library's wiring past the asset URL: the view's
     * `onTimeout` (the connection banner's), and a spec's registry, fetch
     * and parser, and the tier manifest and prefetched bytes
     * (`ModelPrefetchService`). The library is the scene's, disposed with it.
     */
    readonly models?: Omit<PmdModelLibraryDeps, 'resolveUrl' | 'tier' | 'textureSupport'>;
    /**
     * The 2D particle manifest's row for a short key, resolved as the 2D
     * plot resolves it (`ParticleLoaderService.sheet`), or null: a
     * watering's drops and splash, and a watered bed's sparkle, play those
     * sheets. Absent, or null for a
     * key, that sheet plays nothing and raises nothing.
     */
    readonly particleSheet?: (shortKey: string) => ParticleFlipbookSheet | null;
    /**
     * Stage the arrival (owner 2026-11-30, `CAMP_REVEAL`): the loop starts
     * once the scene's programs are compiled, and the lawn, the wild flowers
     * and the landscaping's models are asked for only once the first frame
     * worth showing (`revealReady`) is drawn. Absent, everything at once.
     */
    readonly staged?: boolean;
}

/** What the yard's effects draw now (`Camp3dScene.effects`): for a spec and the probe. */
export interface Camp3dEffectsState {
    /** The yard pieces a ring is rocking, by instance id. */
    readonly rocking: readonly string[];
    /** Is the dig-up target's outline drawn? */
    readonly dig: boolean;
    /** How many drops and splashes drew last frame. */
    readonly water: { readonly drops: number; readonly splashes: number };
    /** How many emote particles drew last frame. */
    readonly emotes: number;
}

/**
 * What a bench saw: the shared Auto verdict's input, plus what the probe
 * prints (`ThreeStageBench`'s shape) and the phone budget's memory (doc 58
 * §1.7): the renderer's live textures and geometries, and the highest JS
 * heap read at any frame of the window, where the browser tells
 * (`performance.memory`, Chromium; null elsewhere).
 */
export interface Camp3dBench extends ThreeQualityBench {
    readonly bufferPx: { readonly width: number; readonly height: number };
    readonly drawCalls: number;
    readonly textures: number;
    readonly geometries: number;
    readonly peakHeapBytes: number | null;
}

/**
 * The camp's actors and its house (`campWalkerClearance`, the probe's), world
 * units: the house's standing box (null with none) and each drawn body. A
 * body is clear of the house unless its 2D feet (half a body, 8 px, either
 * side) stand inside the box, or it stands in front within the box's width
 * and its depth is not in front of the box's front face
 * (`e2e/helpers/wall-clearance.ts` judges it).
 */
export interface Camp3dWalkerClearance {
    readonly house: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number } | null;
    readonly actors: Home3dActorReach[];
}

export interface Camp3dCounts extends Camp3dPropsCounts {
    readonly actors: number;
    readonly actorsShown: number;
    readonly foliage: FoliageCounts;
    /** Grass blades (`CampBiomeGrass.blades`), both layers, drawn now: none on Light, none on a camp without grass. */
    readonly grass: number;
    /**
     * The ground cover with the lawn (clover, ferns, specks, litter;
     * `CAMP_GROUND_COVER`), plants drawn now. Absent where none grows: until
     * the lawn lands, on a camp whose row is off and on one with no grass.
     * Its key comes from the lawn's chunk (`CampLawn.cover`), because the
     * camp chunk is at its gzip ceiling (`camp-3d-chunk.spec.ts`).
     */
    readonly groundCover?: number;
    /** The flower models growing wild (`CAMP_3D.wildFlowers`), plants drawn now: none on Light, none until their files land. */
    readonly wildFlowers: number;
    /** The authored landscaping (#3519): placed, shown at this setting, standing as models. */
    readonly scenery: CampSceneryCounts;
    /** Snowflakes falling now (the Snow's): none on the software row, a share on Low. */
    readonly snowflakes: number;
    /** The furniture lights now (`Camp3dLights`): the pool in the light count, the lights handed out, the glows drawn. */
    readonly lamps: Home3dLampState;
    /** The beds that drank today, each on wet soil under a sparkle (`Camp3dGarden.markCount`, #4607). */
    readonly damp: number;
}

/** The draw rate the frame cap holds: the lower of the player's cap and a probe's pace, 0 for neither. */
function drawFps(fpsCap: number, paceFps: number): number {
    return fpsCap > 0 && paceFps > 0 ? Math.min(fpsCap, paceFps) : fpsCap || paceFps;
}

/** The JS heap in use, where the browser tells (Chromium's `performance.memory`); null elsewhere. */
function heapBytes(): number | null {
    const memory = (performance as Performance & { memory?: { usedJSHeapSize?: unknown } }).memory;
    return typeof memory?.usedJSHeapSize === 'number' ? memory.usedJSHeapSize : null;
}

/**
 * The Forest camp in three.js (tickets #3303, #3338): the pieces steps 1 to 4
 * left, put together, drawn to the camp vertical slice's spec
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch).
 *
 * - **Ground.** `buildCampGround` over `campWorld`: the camp's authored
 *   heightfield where the walker stands, procedural hills, a path and a
 *   pond bowl round it, vertex coloured, with a fine grain and a crisp
 *   dirt edge near the camera in its own shader (bumped on the desktop
 *   model tiers, `campGroundDetail`). One draw. Rebuilt when a setting
 *   changes `groundStepScale` (the software row's coarser hills).
 * - **World.** `CampFoliage`: instanced oaks and conifers (opaque cut-out
 *   canopies, never a transparent sort) with baked billboards past the
 *   impostor distance, flowers, ferns, bushes and rocks, and the lawn,
 *   `CampBladeGrass`'s single blades where the biome grows grass, all in
 *   one wind; `CampPond`, the water at camp scale; `CampLook`,
 *   the sky, sun, fill, fog and tone per time of day.
 * - **Props.** `Camp3dProps`: the house through `Home3dHouseFacade`, the
 *   yard's pieces through the room's own layout and builders, laid at
 *   `yardOrigin` on the flat yard square, the ground pickups of the plot's
 *   frame, and the road sign as the slot signs' crossroads model. Each
 *   has a model slot, asked of the scene's `PmdModelLibrary`; while a slot is a placeholder the
 *   library makes no request and the drawing above is what stands.
 * - **Furniture lights.** `Camp3dLights`: each yard piece whose row has
 *   `emissive` lights the camp as the night comes, a fixed pool of point
 *   lights on High and Ultra (the pieces nearest the pivot take them), a
 *   glow on the ground under each piece below that, one draw, which tints
 *   the actors near it. A piece that burns gives its fire's light alone.
 * - **Actors.** The leader, the ghosts, the residents and a story's cast
 *   (B3D-12) of the plot's frame, through `PmdActorBillboards` and
 *   `PmdBillboard`, feet at the heightfield's height (`camp3dActors`), each
 *   on a soft contact shadow there (one draw for all of them), lit by the
 *   scene's own lights as a standing card is and taking the sun's shadow
 *   map where there is one (`card-lighting.ts`), so a Pokémon beside a
 *   model reads as standing in the same light.
 * - **Camera.** `StageSetCamera`, following the leader, its pivot at the
 *   ground's height under it.
 *
 * The lifecycle is the home's (`Home3dScene`): one `WebGLRenderer` on the
 * view's canvas, a RAF loop while it is up, and `dispose()` that frees every
 * geometry, material, texture and render target and then
 * `forceContextLoss()`es.
 *
 * Settings (`setGraphics`, #3531's presets): the pixel ratio, the sun's
 * shadow map (the contact blobs stay under it, fainter),
 * the cover's density, the grass (Full's alone, `campGrassShown`), the draw
 * and impostor distances, AO and bloom through a lazily loaded post chain
 * (which also lays the height mist wherever it runs, Medium and up),
 * and the models' tier, whose files are swapped in place as the new tier's
 * land (`Camp3dProps.reloadModels`). `setLimits` caps the pixel ratio and
 * the frame rate. All of it applies live. Nothing here adds a rule or a
 * collider: the camp's mechanics are
 * the 2D plot's.
 */
export class Camp3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(
        CAMP_3D.view.cameraFovDeg, 1, CAMP_3D.view.cameraNear, CAMP_3D.view.cameraFar,
    );
    private readonly viewport = new THREE.Vector2(1, 1);
    private readonly pivot = new THREE.Vector3();
    /** The arm's share in use (`clearArm`): eased back out, snapped in. */
    private arm = 1;
    /** What the lens keeps clear of: the forest drawn now and the scenery standing (`refreshLensBounds`). */
    private lensBounds: readonly FoliageBound[] = [];
    /** Scratch for `keepLensClear`. */
    private readonly lensAt = new THREE.Vector3();
    /** The actors' rim, aimed at the sun or moon every draw (`aimBillboardRim`). */
    private readonly rim: BillboardRim = { color: new THREE.Color(0, 0, 0), step: new THREE.Vector2(0, 1) };
    /** The standing cards' rim, the same light at `CAMP_3D.look.cardRim` (`rimCard`). */
    private readonly cardRim = cardRimUniforms();
    /** The row the forest's billboards were last baked under, and the mean light then (`CampLook.meanLight`). */
    private bakedTime: CampTimeOfDay | null = null;
    private readonly bakedLight = new THREE.Color();
    /** Scratch: the mean light now, and the billboards' shade from it. */
    private readonly lightNow = new THREE.Color();
    private readonly impostorShade = new THREE.Color();
    private readonly uniforms = foliageUniforms();
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly field: CampHeightfield;
    private readonly facts: PlotFacts;
    private readonly world: CampWorld;
    private readonly look: CampLook;
    private ground: CampGround;
    /** The `groundStepScale` the ground was built at. */
    private groundStepScale: number;
    /** The camp's water: the west pond, and any pool inside the camp (`CampWorld.waters`). */
    private readonly waters: readonly CampPond[];
    /** The pieces with falls painted on (`CAMP_FALLS_KIND`, the Spring's ledge): none, no falls chunk. */
    private readonly ledges: readonly SceneryPlacement[];
    /** Their falls, moving, once the chunk lands (`updateFalls`). */
    private falls: Camp3dFallsChunk.CampFalls | null = null;
    private fallsLoading: Promise<void> | null = null;
    /** The biome's shaft of light (the Spring's), or none. */
    private readonly lightColumn: CampLightColumn | null;
    /** The ways off the camp, marked (`PlotFacts.exits`). */
    private readonly exits: CampExits;
    /** The biome's falling snow (the Snow's), once its chunk lands (`startSnowfall`), or none. */
    private snowfall: Camp3dSnowfallChunk.CampSnowfall | null = null;
    private snowfallLoading: Promise<void> | null = null;
    /** The sea of cloud under the Cliff's drop, once its chunk lands (`startClouds`), or none. */
    private clouds: Camp3dCloudsChunk.CampCloudSea | null = null;
    private cloudsLoading: Promise<void> | null = null;
    private readonly foliage: CampFoliage;
    /** The flower models growing wild, where the biome lists them (`cover.wildFlowers`): their own chunk. */
    private readonly wildFlowers: CampLazyWildFlowers | null;
    /** What `PmdModelLibrary.load` hands back for a model it has no file for: the wild flowers' "none". */
    private readonly noModel = new THREE.Object3D();
    private readonly grass: CampLazyLawn;
    /**
     * What stands on the camp. Built once with the view: a new yard restages
     * it piece by piece (`Camp3dProps.restage`, doc 77 §2.2, A3), so the
     * house and every unchanged piece stay up.
     */
    private readonly props: Camp3dProps;
    /** The walk's click ray (`walkPick`, `groundAt`) and its NDC point: scratch. */
    private readonly walkRay = new THREE.Raycaster();
    private readonly walkNdc = new THREE.Vector2();
    /** The garden's watch over the frame and its marks (wet soil, sparkles, rings) (`Camp3dGarden`): it says when to restage the props. */
    private readonly garden: Camp3dGarden;
    private readonly scenery: CampScenery;
    private readonly models: PmdModelLibrary;
    /** The stage set's camera: the view maps its keys, pad and wheel onto it. */
    readonly stageCamera: StageSetCamera;
    /**
     * A loaded billboard joins the scene once, when its sheet lands;
     * `dispose` takes it out. Each stands on a soft contact shadow on the
     * heightfield, the whole party one draw.
     */
    private readonly actors = new PmdActorBillboards<Camp3dActor>(billboard => this.scene.add(billboard.mesh), {
        contactShadows: {
            name: 'camp-3d-actor-shadows',
            feet: actor => actor.anchor,
            ground: actor => actor.feetY,
            lift: CAMP_3D.view.shadowLift,
        },
    });
    /** The lights this draw lights the actors with (`collectLights`), as it lights the cards and the models. */
    private readonly lights: THREE.Light[] = [];
    /**
     * The yard's furniture lights (`Camp3dLights`): a fixed pool of point
     * lights on the tiers that afford them, a glow on the ground below them.
     * Built once with the scene, so a restaged yard only hands the pool on.
     */
    private readonly lamps = new Camp3dLights();
    /** Scratch: an actor's tint from the glows near it. */
    private readonly actorTint = new THREE.Color(1, 1, 1);
    /** Scratch for an actor's feet: `setAnchor` copies it. */
    private readonly anchor = new THREE.Vector3();
    /** Scratch: the seated leader's seat as drawn this frame (`seatOf`). */
    private readonly seatBox = new THREE.Box3();
    /** This draw's animation clock, for `drawActor`. */
    private actorClock = 0;
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    private graphics: GraphicsSettings;
    private limits: GraphicsLimits;
    private readonly frameCap = new GraphicsFrameCap();
    /** The probe's draw-rate ceiling (`pace`), fps; 0 is none. */
    private paceFps = 0;
    private post: CampPost | null = null;
    private postLoading = false;
    private reducedMotion: boolean;
    private lastSize: [number, number, number] | null = null;
    private disposed = false;
    /** Benches in flight: each counts the frames drawn until its timer ends. */
    private readonly benches = new Map<ReturnType<typeof setTimeout>, {
        frames: number;
        peakHeapBytes: number | null;
        readonly resolve: (bench: Camp3dBench | null) => void;
    }>();
    /** Scratch for `plotToCanvas`. */
    private readonly projected = new THREE.Vector3();
    /** The one size every actor's sprite is drawn at this draw, whatever its depth (`HOME_3D.actorSteadySize`). */
    private readonly steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
    /** This draw's rung pieces (`home3dRingRocks`): scratch, handed to the props. */
    private readonly rocks = new Map<string, number>();
    /**
     * What the 2D plot plays over the yard (`walkEffectsLayer`), none drawn
     * until it plays: the dig-up carry's target on the ground under the
     * actors, a watering's drops and splash and an emote's `Emote_*`
     * particle over the walker or a ghost, the 2D sheets. Their builders
     * ride in the editor's chunk, which the camp asks for after its first
     * drawn frame, so they stand from then on; null until it lands.
     */
    private walkEffects: { readonly dig: Camp3dDigOutline; readonly water: Camp3dWater; readonly emotes: EmoteParticles } | null = null;
    /**
     * The yard editor's layer (doc 77 §2.2, A2): the cursor, pick and
     * see-through, built on the editor's first call. Null for the walk,
     * which therefore draws exactly as it did.
     */
    private editor: Camp3dEditor | null = null;
    /**
     * The editor layer's module, once it is here. It is a lazy chunk of its
     * own (`camp-3d-chunk.spec.ts`): the walk's first paint does not need
     * it, so the camp asks for it after its first drawn frame, or at the
     * editor's first call if that comes sooner (the docked editor's door).
     * A spec hands in its own, already loaded.
     */
    protected editorChunk: typeof Camp3dEditorChunk | null = null;
    private editorLoading = false;
    /**
     * What the editor was asked for before its chunk landed: the last
     * cursor and highlight, applied when it does. Null when nothing was.
     */
    private editorAsked: { cursor: Home3dCursorState | null; highlight: string | null } | null = null;
    /**
     * The hover outline (`home3dOutlineTarget`, the room's rule): the
     * editor's highlighted yard piece while its cursor is up, the walk-up
     * prompt's target (a piece, the house, a sign, a pickup) on the walk,
     * ringed in gold as drawn, a model as its model. Nothing stands while
     * nothing is ringed. Its hull and ring shaders ride in the editor's
     * chunk (`camp-3d-chunk.spec.ts`), which the camp asks for after its
     * first drawn frame, long before a walk reaches a prompt: built from
     * that chunk the first time something is ringed (`outlineLayer`).
     */
    private outline: ObjectOutline | null = null;
    /** The camera's distance when the editor's cursor came up: where it goes back when it goes. */
    private walkDistance: number | null = null;
    /** The editor's cursor stands where a pointer put it, and the camera holds still (`setCursor`'s `holdFollow`). */
    private followHeld = false;
    /**
     * The camera has been stood on the leader (`StageSetCamera.settleOn`):
     * on the first drawn frame that has one, so that frame is already the
     * follow's framing, at the follow's distance (owner 2026-11-30: the
     * camp opened on the middle of the plot and only closed in on the
     * leader at its first step).
     */
    private cameraOnLeader = false;
    /** Opens once the reveal is drawn (`CAMP_REVEAL.deferred`); open from the start unstaged. */
    private readonly staging: CampRevealGate;
    /** `revealReady`'s answer, asked once. */
    private reveal: Promise<void> | null = null;
    /** The frame count at which the deferred half opens, once the required set is in; null before. */
    private openAtFrame: number | null = null;
    /** The deferred half's backstop (`CAMP_3D.reveal.openMs`). */
    private openTimer: ReturnType<typeof setTimeout> | null = null;
    /** The leader's sprite stands: resolved on the first draw that has its billboard, or at once for a source with no walker. */
    private leaderIn: () => void = () => undefined;
    private readonly leaderShown: Promise<void>;
    /** When the lawn's grow began (ms, the draw clock), -1 until its first draw; null while nothing grows. */
    private growFrom: number | null = null;
    /** How far the ring must travel to pass every plant (`campGrowRadius`). */
    private growReach = 0;
    /** The model library, each model compiled (`precompile`) before it is handed on to stand, so its arrival draws without a hitch. */
    private readonly compiledModels: Camp3dModelSource = {
        load: (id, placeholder) => this.models.load(id, placeholder).then(model => (model === placeholder ? model : this.precompile(model).then(() => model))),
    };
    /** The share of the canvas's width, on the right, the camera frames clear of (`setFrameInset`). */
    private inset = 0;
    /** The flat yard square on the plot (`campYardSquare`), whose scenery the editor may see through. */
    private readonly yardSquare: Camp3dPlotRect | null;

    /** How a change of the actors' whole scale eases in: `HOME_3D.actorScaleEase`, none (a snap) under reduced motion. */
    private get scaleEase(): ActorScaleEaseConfig | undefined {
        return this.reducedMotion ? undefined : HOME_3D.actorScaleEase;
    }

    constructor(private readonly canvas: HTMLCanvasElement, private readonly options: Camp3dSceneOptions) {
        this.reducedMotion = options.reducedMotion ?? false;
        this.staging = new CampRevealGate(!options.staged);
        // The docked editor's source draws no walker: nobody to wait for.
        this.leaderShown = options.source.garden ? Promise.resolve() : new Promise<void>(resolve => (this.leaderIn = resolve));
        this.limits = options.limits ?? DEFAULT_GRAPHICS_LIMITS;
        this.frameCap.setFps(this.limits.fpsCap);
        this.field = options.field;
        this.facts = options.source.facts();
        this.yardSquare = campYardSquareOf(this.facts);
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.renderer = this.createRenderer(canvas);
        // The settings, once the context can say which GPU it runs on.
        const graphics = options.graphics;
        this.graphics = typeof graphics === 'function' ? graphics(webglGpuRenderer(this.renderer)) : graphics ?? graphicsPreset('high');
        // A tiered model is fetched at the preset's tier; `setGraphics` swaps it live.
        this.models = new PmdModelLibrary({
            ...options.models,
            tier: this.graphics.modelTier,
            textureSupport: this.renderer,
            resolveUrl: options.resolveAssetUrl,
        });
        // The context exists from here: a throw while the camp is built
        // would leave the view no scene to dispose, so free what was built
        // and the context before rethrowing.
        const built: { dispose(): void }[] = [];
        try {
            this.renderer.outputColorSpace = THREE.SRGBColorSpace;
            // The rig's graded curve (`stage-grade.ts`), set again with its grade before every draw.
            this.renderer.toneMapping = THREE.CustomToneMapping;
            this.renderer.shadowMap.type = THREE.PCFShadowMap;
            this.renderer.shadowMap.enabled = false;

            // The camp's biome (doc 67 §14): what grows, lies and shines round it.
            const biome = campBiome(this.facts.terrainId);
            this.world = campWorld(this.field, this.facts, biome.world);
            this.look = new CampLook(this.scene, this.uniforms, biome.look, this.facts.terrainId);
            built.push(this.look);
            this.groundStepScale = this.graphics.groundStepScale;
            this.ground = this.buildGround(this.groundStepScale);
            built.push(this.ground);
            this.scene.add(this.ground.mesh);
            this.waters = this.world.waters.map(body => new CampPond(this.world, body, biome.water, biome.world.colours.sand));
            for (const water of this.waters) {
                built.push(water);
                this.scene.add(water.mesh);
            }
            this.lightColumn = this.buildLightColumn(biome.lightColumn);
            if (this.lightColumn) {
                built.push(this.lightColumn);
                this.scene.add(this.lightColumn.mesh);
            }
            this.exits = new CampExits(this.world, this.facts.exits ?? []);
            built.push(this.exits);
            this.scene.add(this.exits.group);
            if (biome.snowfall) this.startSnowfall(biome.snowfall);
            const drop = biome.world.drop;
            if (drop && this.world.lipY !== null) {
                this.startClouds(drop.clouds, new THREE.Vector3(this.world.centre.x, this.world.lipY - drop.clouds.below, this.world.centre.z));
            }
            // The authored landscaping, worked out first: a piece on a painted
            // solid prop has the forest stand a rock on its box until it ships.
            const sceneryPlacements = campSceneryPlacements(campSceneryFor(this.facts.terrainId), this.world);
            this.ledges = sceneryPlacements.filter(p => p.kind === CAMP_FALLS_KIND);
            // The yard's grid, the ways off and Sudowoodo's stall: no shrub or tuft grows there. Nor at a
            // ledge's foot (it stands square: yaw 0), where its falls come down the bank: blades stood over them.
            const keepOut = [
                ...campCoverKeepOut(this.facts, this.world),
                ...this.ledges.map(p => ({ x0: p.x - p.hx * 0.75, z0: p.z, x1: p.x + p.hx * 0.75, z1: p.z + p.hz * 1.3 })),
            ];
            this.foliage = new CampFoliage(
                this.world, this.uniforms, options.foliage ?? FULL_FOLIAGE, biome, sceneryStandIns(sceneryPlacements, this.field.worldPerPx),
                { seed: this.facts.terrainId, keepOut, crowns: options.crowns },
            );
            built.push(this.foliage);
            this.scene.add(this.foliage.group, this.foliage.contactsGroup);
            const grassShare = (options.foliage ?? FULL_FOLIAGE).cover * biome.grass.share;
            const ground = options.ground ?? CAMP_3D.world;
            const mesh = { size: ground.size, coarseStep: ground.coarseStep * this.groundStepScale };
            // The blades (owner 2026-11-23) load as their own chunk, in the camp's own
            // look; a camp without grass (the Snow) asks for none and draws none.
            const blades = biome.grass.blades;
            // Where the camp's row is on, the blades' chunk asks for the ground cover's
            // beside them (`campLawn`), on their ground reading.
            // Staged, the chunk is fetched now but the lawn built only after the reveal, compiled, then grown in.
            this.grass = new CampLazyLawn(blades
                ? () => Promise.all([this.loadBladeGrass(), this.staging.opened]).then(([chunk]) => chunk.campLawn(this.world, this.uniforms, {
                    seed: this.facts.terrainId, share: grassShare, keepOut, mesh, look: blades,
                })).then(lawn => this.precompile(lawn.group).then(() => {
                    this.growLawn();
                    return lawn;
                }))
                : null);
            built.push(this.grass);
            this.scene.add(this.grass.group);
            // The flower models, a few singles, where the biome grows them: the chunk, and each
            // model at its phone tier, asked for the first time a setting shows them.
            const wild = biome.cover.wildFlowers;
            this.wildFlowers = wild
                ? new CampLazyWildFlowers(() => Promise.all([this.loadWildFlowers(), this.staging.opened]).then(([chunk]) => new chunk.CampWildFlowers(
                    chunk.scatterWildFlowers(this.world, wild, {
                        seed: this.facts.terrainId,
                        keepOut,
                        clear: chunk.campFlowerKeepOut(this.facts, this.field.worldPerPx, biome.cover.hedges),
                        detail: (options.foliage ?? FULL_FOLIAGE).cover,
                        lawn: biome.grass.blades,
                    }),
                    this.uniforms,
                    id => this.models.load(id, this.noModel, 'phone').then(model => (model === this.noModel ? null : model)),
                )))
                : null;
            if (this.wildFlowers) {
                built.push(this.wildFlowers);
                this.scene.add(this.wildFlowers.group);
            }
            // The actors' contact shadows: one draw for the whole party, laid every draw.
            const actorShadows = this.actors.shadowGroup;
            if (actorShadows) this.scene.add(actorShadows);
            this.props = this.buildProps(this.facts, options.gardenDay);
            built.push(this.props);
            built.push(this.lamps);
            this.scene.add(this.lamps.group);
            this.lamps.setSources(this.props.lampSources());
            this.garden = new Camp3dGarden(this.facts, this.field, options.gardenDay, options.defs, {
                sheet: key => options.particleSheet?.(key) ?? null,
                texture: sheet => this.textures.image(particleSheetPath(sheet)),
                // Its own chunk, fetched on the first wet bed: the camp's carries no flipbook.
                player: () => import('../../../../shared/lib/three/particle-sheet-player').then(chunk => chunk.ParticleSheetPlayer),
            });
            this.garden.setReducedMotion(this.reducedMotion);
            built.push(this.garden);
            this.scene.add(this.garden.group);

            // The authored landscaping: nothing drawn, nothing asked for, until a slot ships.
            this.scenery = new CampScenery(
                sceneryPlacements,
                // Set dressing: asked for after the reveal, each model compiled before it stands.
                { load: (id, placeholder) => this.staging.opened.then(() => this.compiledModels.load(id, placeholder)) },
                () => {
                    this.updateFalls();
                    this.foliage.setKeepOut(this.scenery.keepOut());
                    this.wildFlowers?.setKeepOut(this.scenery.keepOut());
                    this.refreshLensBounds();
                },
            );
            built.push(this.scenery);
            this.scene.add(this.scenery.group);

            this.stageCamera = new StageSetCamera({ reducedMotion: this.reducedMotion, at: this.startPivot(), config: CAMP_3D.camera });
            this.applyTime(options.timeOfDay ?? CAMP_3D.look.defaultTime);
            this.applyGraphics();
        } catch (error) {
            this.disposed = true;
            for (const part of built.reverse()) part.dispose();
            this.models.dispose();
            this.sprites.dispose();
            this.textures.dispose();
            this.renderer.dispose();
            this.renderer.renderLists.dispose();
            this.renderer.forceContextLoss();
            this.scene.clear();
            throw error;
        }

        canvas.addEventListener('webglcontextlost', this.contextLost, false);
    }

    /**
     * The GPU boundary; headless tests keep the real camp, frame loop and camera.
     *
     * No multisampled canvas (`antialias: false`, the room's and the lake's
     * choice too). Every preset from Medium up draws through the post chain,
     * whose own target is 4x MSAA (`CAMP_3D.post.msaaSamples`), so the
     * canvas's samples were paid for and thrown away there. That left Low,
     * the preset for the weakest devices, as the only one they ever showed
     * in, and on a software rasteriser four samples a pixel is most of a
     * frame (build-sites 41593141075: CI's SwiftShader drew the camp at Low
     * too slowly for one screenshot in ten seconds).
     */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    }

    /** The post chain's own lazy chunk; a spec hands in its own. */
    protected async loadPost(): Promise<CampPost> {
        const { createCampPost } = await import('./camp-3d-post');
        return createCampPost(this.renderer, this.scene, this.camera, () => this.hiddenFromAo(), this.look, this.world.waterY);
    }


    /**
     * Start the loop. Staged on a context that links off the main thread
     * (`parallelCompile`), once what the opening frame draws is compiled
     * (`framedObjects`, the lens on the leader): that frame then links
     * nothing on the main thread. Elsewhere at once, as unstaged: a program
     * asked for ahead there is linked by the next draw that asks whether it
     * linked, behind every other one asked for. The deferred half's backstop
     * is armed here.
     */
    start(): void {
        if (this.raf || this.disposed || this.starting) return;
        const begin = () => {
            this.starting = false;
            if (this.raf || this.disposed) return;
            this.lastMs = performance.now();
            this.raf = requestAnimationFrame(this.frame);
        };
        if (this.staging.isOpen) return begin();
        this.openTimer ??= setTimeout(() => this.staging.open(), CAMP_3D.reveal.openMs);
        // Once the reveal is drawn: the rest of what is drawn, one program a
        // drawn frame where the context links off the main thread, and the
        // pictures, one a drawn frame, so a zoom or a turn uploads nothing.
        void this.staging.opened.then(() => {
            if (this.parallelCompile) this.compileQueue = this.uncompiled(this.drawnObjects());
            this.queueUploads();
        });
        if (!this.parallelCompile) return begin();
        this.starting = true;
        this.aimOpening();
        void this.precompile(this.framedObjects()).then(begin);
    }

    /** Staged, the loop waits on its first precompile. */
    private starting = false;

    /**
     * The first frame worth showing (`CAMP_REVEAL.required`): the house's
     * model's answer, the yard's and the leader's sprite within `limitMs`,
     * the Cliff's clouds, then what the next frame draws compiled
     * (`framedObjects`; nothing where the context cannot link off the main
     * thread). A few drawn frames later (`CAMP_3D.reveal.afterFrames`) the
     * deferred half is asked for. Asked once; never rejects.
     */
    revealReady(limitMs: number): Promise<void> {
        this.reveal ??= Promise.all([
            settledWithin(Promise.all([this.props.settled(), this.leaderShown]), limitMs),
            this.props.houseSettled(),
            this.cloudsLoading,
        ]).then(() => this.precompile(this.framedObjects())).then(() => {
            this.openAtFrame = this.frames + CAMP_3D.reveal.afterFrames;
        });
        return this.reveal;
    }

    /** Has the deferred half been asked for? For a spec and the probe. */
    get revealed(): boolean {
        return this.staging.isOpen;
    }

    /**
     * Can this context link a program off the main thread
     * (KHR_parallel_shader_compile)? Chromium's software rasterizer cannot:
     * there a program asked for ahead is linked at the next draw that asks
     * whether it linked, behind every other one asked for, so a camp that
     * compiled its whole scene before its first frame showed nothing for 129 s
     * at Ultra (2026-11-30). Without it nothing is compiled ahead, bar what a
     * zoom or a turn is about to draw (`aboutToDraw`).
     */
    private get parallelCompile(): boolean {
        return this.renderer.extensions?.has('KHR_parallel_shader_compile') === true;
    }

    /**
     * Compile what `objects` draw against this scene's lights (`compile`),
     * and wait for it to link (`isReady`), within `CAMP_3D.reveal.compileMs`.
     * An object is walked whole (a model, the lawn); a list is just those
     * objects. Nothing where the context cannot link off the main thread
     * (`parallelCompile`). Never rejects.
     */
    private precompile(objects: THREE.Object3D | readonly THREE.Object3D[]): Promise<void> {
        if (this.disposed || !this.parallelCompile) return Promise.resolve();
        const waiting = this.compileNow(objects);
        // `compileAsync`'s wait, a few ms a tick.
        return new Promise<void>(resolve => {
            const until = performance.now() + CAMP_3D.reveal.compileMs;
            const poll = () => {
                const from = performance.now();
                while (waiting.length && performance.now() - from < 4) {
                    if (!this.linked(waiting[0])) break;
                    waiting.shift();
                }
                if (!waiting.length || this.disposed || performance.now() >= until) resolve();
                else setTimeout(poll, 10);
            };
            poll();
        });
    }

    /**
     * Ask for `objects`' programs now, as they will be drawn: into the post
     * chain's buffer (no curve, linear out) while a setting asks for the
     * chain, else to the canvas. Returns the materials asked for.
     */
    private compileNow(objects: THREE.Object3D | readonly THREE.Object3D[]): THREE.Material[] {
        const renderer = this.renderer;
        if (typeof renderer.compile !== 'function') return [];
        const list = 'length' in objects ? objects : null;
        const root = list ? ({ traverse: (visit: (o: THREE.Object3D) => void) => list.forEach(visit), traverseVisible: () => undefined } as unknown as THREE.Object3D) : objects as THREE.Object3D;
        const throughPost = this.graphics.ambientOcclusion || this.graphics.bloom;
        const drawing = renderer.getRenderTarget();
        try {
            if (throughPost) renderer.setRenderTarget(this.compileTarget ??= new THREE.WebGLRenderTarget(1, 1));
            return [...renderer.compile(root, this.camera, this.scene)];
        } catch {
            return [];
        } finally {
            if (throughPost) renderer.setRenderTarget(drawing);
        }
    }

    /** Has `material` a program, linked? Without the extension a program is called ready at once (three's rule). */
    private linked(material: THREE.Material): boolean {
        const program = (this.renderer.properties?.get(material) as { currentProgram?: { isReady(): boolean } } | undefined)?.currentProgram;
        return !!program && program.isReady();
    }

    /** Has every material `object` draws with a program asked for yet? */
    private hasPrograms(object: THREE.Object3D): boolean {
        const material = (object as THREE.Mesh).material;
        const materials = Array.isArray(material) ? material : material ? [material] : [];
        return materials.every(m => !!(this.renderer.properties?.get(m) as { currentProgram?: unknown } | undefined)?.currentProgram);
    }

    /** Every drawable the scene draws now, wherever the lens points: no hidden variant. */
    private drawnObjects(frustum?: THREE.Frustum): THREE.Object3D[] {
        const out: THREE.Object3D[] = [];
        this.scene.traverseVisible(object => {
            const drawable = object as THREE.Mesh & { isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
            if (!(drawable.isMesh || drawable.isPoints || drawable.isLine || drawable.isSprite)) return;
            if (frustum && object.frustumCulled && !(drawable.isSprite ? frustum.intersectsSprite(object as THREE.Sprite) : frustum.intersectsObject(object))) return;
            out.push(object);
        });
        return out;
    }

    /** Of `objects`, one an unasked material: what is left to compile, in order. */
    private uncompiled(objects: readonly THREE.Object3D[]): THREE.Object3D[] {
        const seen = new Set<THREE.Material>();
        return objects.filter(object => {
            const material = (object as THREE.Mesh).material;
            const first = Array.isArray(material) ? material[0] : material;
            if (!first || seen.has(first) || this.hasPrograms(object)) return false;
            seen.add(first);
            return true;
        });
    }

    /** What the lens draws as it stands (the camera placed for the coming frame): the required set's programs. */
    private framedObjects(): THREE.Object3D[] {
        this.camera.updateMatrixWorld();
        this.frustumScratch.setFromProjectionMatrix(this.frustumMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
        return this.drawnObjects(this.frustumScratch);
    }

    /** Scratch for `framedObjects` and `aboutToDraw`. */
    private readonly frustumScratch = new THREE.Frustum();
    private readonly frustumMatrix = new THREE.Matrix4();
    private readonly goalLens = new THREE.PerspectiveCamera();
    /** The goal pose `aboutToDraw` last looked through, so a held zoom does not walk the scene each frame. */
    private goalSeen = '';
    /** After the reveal, what is drawn and not yet compiled, one a drawn frame (`compileNext`); what a zoom or turn is about to draw goes first. */
    private compileQueue: THREE.Object3D[] = [];

    /** Place the lens for the opening frame: on the leader, at the player's framing (`settleOn`), as the first draw will. */
    private aimOpening(): void {
        const leader = camp3dActors(this.field, this.options.source.frame())[0];
        if (leader && !this.cameraOnLeader && !this.stageCamera.inCinematic) {
            this.cameraOnLeader = true;
            this.stageCamera.settleOn(leader.anchor);
        }
        const pose = this.stageCamera.step(0, null);
        const { x, z } = this.stageCamera.pivot;
        this.pivot.set(x, this.world.heightAt(x, z) + CAMP_3D.view.pivotRise, z);
        placeOrbitCamera(this.camera, this.pivot, pose);
    }

    /**
     * A zoom or a turn under way: what the lens will draw at the goal it is
     * easing to, and not yet asked for, goes to the front of the queue, so
     * its program is linking before the ease brings it into the frame (the
     * pond, at the first zoom out). On every context: this is the one
     * compile ahead a context without the extension gets.
     */
    private aboutToDraw(pose: Readonly<{ az: number; polar: number; dist: number }>): void {
        const goal = this.stageCamera.goal;
        const moving = Math.abs(goal.dist - pose.dist) > 0.25 || Math.abs(goal.az - pose.az) > 1e-3;
        const key = `${goal.az.toFixed(3)}:${goal.dist.toFixed(2)}`;
        if (!moving || key === this.goalSeen) return;
        this.goalSeen = key;
        const lens = this.goalLens;
        lens.copy(this.camera);
        placeOrbitCamera(lens, this.pivot, goal);
        lens.updateProjectionMatrix();
        this.frustumScratch.setFromProjectionMatrix(this.frustumMatrix.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse));
        const soon = this.uncompiled(this.drawnObjects(this.frustumScratch));
        if (soon.length) this.compileQueue = [...soon, ...this.compileQueue.filter(object => !soon.includes(object))];
    }

    /** One queued object's program asked for, this drawn frame, if it still has none. */
    private compileNext(): void {
        while (this.compileQueue.length) {
            const next = this.compileQueue.shift()!;
            if (!next.parent || this.hasPrograms(next)) continue;
            this.compileNow([next]);
            return;
        }
    }

    /**
     * The pictures the drawn materials hold, handed to the GPU one a drawn
     * frame after the reveal (`initTexture`): three uploads a texture the
     * first time something drawn samples it, so the pond's maps waited for
     * the first zoom out to show the pond.
     */
    private uploads: THREE.Texture[] = [];

    private queueUploads(): void {
        if (this.disposed || typeof this.renderer.initTexture !== 'function') return;
        const seen = new Set<THREE.Texture>();
        const take = (value: unknown) => {
            const texture = value as THREE.Texture | null;
            if (!texture?.isTexture || seen.has(texture) || (texture as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) return;
            seen.add(texture);
            this.uploads.push(texture);
        };
        this.scene.traverseVisible(object => {
            const material = (object as THREE.Mesh).material;
            for (const m of Array.isArray(material) ? material : material ? [material] : []) {
                for (const value of Object.values(m)) take(value);
                for (const uniform of Object.values((m as THREE.ShaderMaterial).uniforms ?? {})) take(uniform?.value);
            }
        });
    }

    /** One queued picture to the GPU, if its image is in (an image still loading uploads on its own when it lands). */
    private uploadNext(): void {
        const texture = this.uploads.pop();
        const image = texture?.image as { complete?: boolean } | null | undefined;
        if (!texture || texture.version === 0 || !image || image.complete === false) return;
        this.renderer.initTexture(texture);
    }

    /** The buffer `compileNow` binds for a program the post chain draws. */
    private compileTarget: THREE.WebGLRenderTarget | null = null;

    /** The lawn landed: it grows in from the leader outwards (`uGrow`), or stands whole at once under reduced motion. */
    private growLawn(): void {
        const grow = this.uniforms.uGrow.value;
        if (this.reducedMotion || this.disposed) {
            grow.z = LAWN_GROWN;
            this.growFrom = null;
            return;
        }
        const { x, z } = this.stageCamera.pivot;
        const { centre } = this.world;
        this.growReach = CAMP_3D.grass.reach + Math.hypot(x - centre.x, z - centre.z) + CAMP_3D.reveal.growBand;
        grow.set(x, z, 0, CAMP_3D.reveal.growBand);
        this.growFrom = -1;
    }

    /** One draw of the lawn's grow: the ring out from where it started, whole once it has passed every plant. */
    private stepGrow(nowMs: number): void {
        if (this.growFrom === null) return;
        if (this.growFrom < 0) this.growFrom = nowMs;
        const radius = this.reducedMotion ? null : campGrowRadius(nowMs - this.growFrom, CAMP_3D.reveal.growMs, this.growReach);
        this.uniforms.uGrow.value.z = radius ?? LAWN_GROWN;
        if (radius === null) this.growFrom = null;
    }

    /** `width`/`height` in device pixels; the pixel ratio is the setting's (`graphicsPixelRatio`). */
    resize(width: number, height: number, dpr: number): void {
        if (this.disposed || width <= 0 || height <= 0) return;
        const devicePixelRatio = Number.isFinite(dpr) ? Math.max(1, dpr) : 1;
        this.lastSize = [width, height, devicePixelRatio];
        const pixelRatio = graphicsPixelRatio(this.graphics, devicePixelRatio, this.limits.devicePixelRatioCap);
        const cssWidth = Math.max(1, width / devicePixelRatio);
        const cssHeight = Math.max(1, height / devicePixelRatio);
        this.renderer.setPixelRatio(pixelRatio);
        this.renderer.setSize(cssWidth, cssHeight, false);
        this.post?.setSize(cssWidth, cssHeight, pixelRatio);
        this.project(width, height);
        this.renderer.getDrawingBufferSize(this.viewport);
        this.props.setFireViewport(this.viewport.y, this.camera.fov);
        this.snowfall?.setViewport(this.viewport.y, this.camera.fov);
    }

    /**
     * The video settings (#3531): a preset's row, or a Custom one. A new
     * model tier re-asks for every model that stands; each old one stays
     * until its new file lands, then the old files are freed.
     */
    setGraphics(settings: GraphicsSettings): void {
        if (this.disposed) return;
        const tierChanged = settings.modelTier !== this.graphics.modelTier;
        this.graphics = settings;
        this.applyGraphics();
        if (tierChanged) {
            this.models.setTier(settings.modelTier);
            void Promise.all([this.props.reloadModels(), this.scenery.reloadModels()]).then(() => {
                if (!this.disposed) {
                    this.models.releaseUnused([...this.props.modelObjects(), ...this.scenery.modelObjects(), ...(this.wildFlowers?.modelObjects() ?? [])]);
                }
            });
        }
    }

    get currentGraphics(): GraphicsSettings {
        return this.graphics;
    }

    /** The pixel ratio cap and the fps cap (Settings → Video, Advanced). */
    setLimits(limits: GraphicsLimits): void {
        if (this.disposed) return;
        this.limits = limits;
        this.frameCap.setFps(drawFps(limits.fpsCap, this.paceFps));
        if (this.lastSize) this.resize(...this.lastSize);
    }

    /**
     * Draw at most `fps` frames a second, under the player's own cap; 0 (or
     * anything not a positive number) lifts it. The e2e seam's
     * (`__pmdTestApi.camp3d.pace`), never a player's: on CI's software
     * rasteriser every camp frame is a quarter of a second of both CPUs,
     * and a walk that waited on Phaser frames and round trips beside it
     * paid for each one (doc 67 §9.2). Phaser's loop is its own, so the
     * walker keeps stepping at the display's rate whatever this is.
     */
    pace(fps: number): void {
        if (this.disposed) return;
        this.paceFps = Number.isFinite(fps) && fps > 0 ? fps : 0;
        this.frameCap.setFps(drawFps(this.limits.fpsCap, this.paceFps));
    }

    /** Is a probe's pace (`pace`) holding the draw rate down? */
    get paced(): boolean {
        return this.paceFps > 0;
    }

    get currentLimits(): GraphicsLimits {
        return this.limits;
    }

    /** Which model files stand, and at which tier: the probe's, and the e2e seam's. */
    modelStats(): PmdModelLibraryStats {
        return this.models.stats();
    }

    /**
     * A row, or the town clock's blend of the three. Uniforms only, except
     * when the nearest row changes: then the forest's billboards are baked
     * again. A blend no further than `1e-4` from the one drawn is nothing to do.
     */
    setTimeOfDay(time: CampTimeOfDay | CampTimeBlend): void {
        const blend = asCampTimeBlend(time);
        if (this.disposed || campTimeDistance(blend, this.look.blend) < 1e-4) return;
        this.applyTime(blend);
    }

    /** The row with the most of the light: the one the billboards were baked under. */
    get timeOfDay(): CampTimeOfDay {
        return this.look.time;
    }

    /** How much of each row the light is now. */
    get timeBlend(): CampTimeBlend {
        return this.look.blend;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
        this.stageCamera.setReducedMotion(on);
        // A lawn growing in stands whole at once.
        if (on && this.growFrom !== null) this.stepGrow(0);
        // A watered bed's sparkle goes under Reduce Motion; its wet soil stays.
        this.garden.setReducedMotion(on);
    }

    /** The ring's rock, the dig outline and the watering, as drawn now. */
    effects(): Camp3dEffectsState {
        return {
            rocking: this.disposed ? [] : this.props.rockingPieces(),
            dig: this.walkEffects?.dig.mesh.visible ?? false,
            water: this.walkEffects?.water.playing() ?? { drops: 0, splashes: 0 },
            emotes: this.walkEffects?.emotes.playing() ?? 0,
        };
    }

    frameCount(): number {
        return this.frames;
    }

    /**
     * One draw of the camp as it stands: this view's grade, then the post
     * chain or a plain render. Each frame ends in it; a Decorate swap calls
     * it once more (no step, no frame counted) to copy the picture in the
     * same task (`View3dHandoverService.registerView`).
     */
    redraw(dt = 0): void {
        // The grade is one uniform per page: this view's, for this draw.
        this.look.rig.applyGrade(this.renderer);
        if (this.post && this.postActive) this.post.render(dt);
        else this.renderer.render(this.scene, this.camera);
    }

    /** The GPU string this view's context tells (Auto's first input); '' where the browser hides it or the context is gone. */
    gpuRenderer(): string {
        return webglGpuRenderer(this.renderer);
    }

    /** What the camp draws now: its props, the actors loaded and asked for, and the world's cover. */
    counts(): Camp3dCounts {
        return {
            ...this.props.counts(),
            actors: this.actors.ids().length,
            actorsShown: this.actors.billboards().length,
            foliage: this.foliage.counts(),
            grass: this.grass.count,
            // The ground cover's own count, where the lawn grows one (`CampCoveredLawn`).
            ...this.grass.lawn?.cover,
            wildFlowers: this.wildFlowers?.count ?? 0,
            scenery: this.scenery.counts(),
            snowflakes: this.snowfall?.count ?? 0,
            lamps: this.lamps.state(),
            damp: this.garden.markCount(),
        };
    }

    /** Where the lens is: the probe's view of the camera. */
    cameraState(): { readonly x: number; readonly y: number; readonly z: number } {
        const { x, y, z } = this.camera.position;
        return { x, y, z };
    }

    /**
     * A plot-world px, `lift` world units over the ground there, as CSS px
     * on a `width` × `height` canvas — where the camera drew it last. Null
     * behind the lens or past its far plane.
     */
    plotToCanvas(px: number, py: number, lift: number, width: number, height: number): { x: number; y: number } | null {
        const ground = this.field.toWorld(px, py);
        this.camera.updateMatrixWorld();
        const at = this.projected.set(ground.x, ground.y + lift, ground.z).project(this.camera);
        if (!(at.z > -1 && at.z < 1)) return null;
        return { x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height };
    }

    /**
     * A height over an actor's feet at a plot-world px (a chat line's, a
     * story glyph's: `CAMP_3D.chatHeadWorld`), as high as the body is DRAWN
     * there: the actors hold one size whatever their depth
     * (`ActorSteadyScale`), so a head far behind the pivot is higher over
     * its feet than perspective puts it, and one in front lower.
     */
    actorLift(px: number, py: number, lift: number): number {
        const feet = this.field.toWorld(px, py);
        return lift * this.steady.worldScaleAt(this.camera.position.distanceTo(this.projected.set(feet.x, feet.y, feet.z)));
    }

    /**
     * The yard editor's cursor and the piece in hand (`Home3dCursorState`,
     * in the yard's own room space), or null for none (doc 77 §2.2). While
     * there is one the camera follows the cursor's centre in place of the
     * leader, at the editor's distance (`CAMP_3D.editor`), and every frame
     * draws what stands in its way see-through: the yard's pieces, the
     * house and the scenery on the yard square, never the cursor's
     * subjects. With none, the walk's distance and looks come back.
     *
     * `holdFollow`: the cursor stands where a pointer put it
     * (`HomeEditorStore.cursorByPointer`), and the camera holds still
     * rather than follow it. A yard cell is half a world unit and the
     * follow's dead zone is too, so following a hover two cells over
     * panned the yard one cell under the still pointer, and the click a
     * frame later landed one cell right of the ghost (home-3d.spec.ts's
     * yard click, 2026-11-21). The room's editor never follows its cursor;
     * the camp still does for the keys and the pad.
     */
    setCursor(state: Home3dCursorState | null, holdFollow = false): void {
        this.followHeld = holdFollow;
        if (this.disposed || (!state && !this.editor && !this.editorAsked)) return;
        const editor = this.editorLayer();
        if (!editor) {
            this.editorAsked = { cursor: state, highlight: this.editorAsked?.highlight ?? null };
            return;
        }
        const was = editor.active;
        editor.setCursor(state);
        if (!was && editor.active) {
            this.walkDistance = this.stageCamera.goal.dist;
            this.fitEditor();
        } else if (was && !editor.active) {
            this.stageCamera.fitTo(CAMP_3D.camera.startDistance);
            if (this.walkDistance !== null) this.stageCamera.zoomTo(this.walkDistance);
            this.walkDistance = null;
        }
    }

    /** The selection highlight: one yard piece, by instance id, or none (`Home3dRoom.setHighlight`'s rule). */
    setHighlight(instanceId: string | null): void {
        if (this.disposed || (instanceId === null && !this.editor && !this.editorAsked)) return;
        const editor = this.editorLayer();
        if (editor) editor.setHighlight(instanceId);
        else this.editorAsked = { cursor: this.editorAsked?.cursor ?? null, highlight: instanceId };
    }

    /**
     * The yard cell under a client point on the canvas at `rect`, snapped
     * or, under `free` placement (doc 73 §6), a float cell: the room's
     * pick, the ray moved into the yard's space. Null off the yard's plane
     * or on a camp with no yard.
     */
    pick(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Cell | null {
        return this.disposed ? null : this.editorLayer()?.pick(rect, clientX, clientY, mode) ?? null;
    }

    /**
     * What a walk's click at a client point on the canvas at `rect` lands on
     * (owner 2026-11-21): what the props stand there first (`Camp3dProps.walkHit`:
     * the house's door, a sign, a pickup, a yard piece), else the ground
     * under it (`groundAt`). Null off the ground (the sky), or disposed.
     */
    walkPick(rect: Home3dViewRect, clientX: number, clientY: number): PlotTap | null {
        if (this.disposed || !this.aimWalkRay(rect, clientX, clientY)) return null;
        const hit = this.props.walkHit(this.walkRay);
        if (hit) return hit;
        const point = this.groundUnderRay();
        return point ? { point, piece: null } : null;
    }

    /**
     * The ground under a client point, plot px: where the walker's feet would
     * stand there (`CampWorld.walkHeightAt`, `camp3dGroundAt`), whatever
     * stands on it. The held right button faces this. Null off the ground.
     */
    groundAt(rect: Home3dViewRect, clientX: number, clientY: number): PlotPoint | null {
        if (this.disposed || !this.aimWalkRay(rect, clientX, clientY)) return null;
        return this.groundUnderRay();
    }

    /** Aim the walk's ray from the lens, as it drew last, through a client point. False for an empty canvas. */
    private aimWalkRay(rect: Home3dViewRect, clientX: number, clientY: number): boolean {
        if (rect.width <= 0 || rect.height <= 0) return false;
        this.walkNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
        this.camera.updateMatrixWorld();
        this.walkRay.setFromCamera(this.walkNdc, this.camera);
        return true;
    }

    private groundUnderRay(): PlotPoint | null {
        const world = this.world;
        return camp3dGroundAt(this.walkRay.ray, { worldPerPx: this.field.worldPerPx, heightAt: (x, z) => world.walkHeightAt(x, z) });
    }

    /** Where Free placement aims a piece from a client point (`home3dFreePoint`'s offset). */
    pickFree(rect: Home3dViewRect, clientX: number, clientY: number): Cell | null {
        return this.disposed ? null : this.editorLayer()?.pickFree(rect, clientX, clientY) ?? null;
    }

    /** The standing yard piece under a client point, at its anchor cell; else `pick`'s cell, with no piece. */
    pickPiece(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Home3dPick | null {
        return this.disposed ? null : this.editorLayer()?.pickPiece(rect, clientX, clientY, mode) ?? null;
    }

    /** Where a yard cell's centre is on screen, client px: for the e2e seam's real click. Null with no yard. */
    cellToClient(rect: Home3dViewRect, cell: Cell): { x: number; y: number } | null {
        return this.disposed ? null : this.editorLayer()?.cellToClient(rect, cell) ?? null;
    }

    /**
     * Where a point in the yard's room space (a piece's top, for the name
     * chip) is drawn on a `width` x `height` CSS px canvas, through the
     * camera as it drew last. Null behind the lens, or with no yard.
     */
    yardToCanvas(point: THREE.Vector3Like, width: number, height: number): { x: number; y: number } | null {
        return this.disposed ? null : this.editorLayer()?.yardToCanvas(point, width, height) ?? null;
    }

    /**
     * One yard piece's box on a `width` x `height` CSS px canvas, as it is
     * drawn (`visibleScreenBox`): its model's own vertices where one stands,
     * else its picture. The piece toolbar stands on its top. Null for a
     * piece not drawn, or off the lens.
     */
    pieceScreenBox(instanceId: string, width: number, height: number): ScreenBox | null {
        if (this.disposed) return null;
        const objects = this.props.pieceObjects(instanceId);
        if (!objects.length) return null;
        this.camera.updateMatrixWorld();
        return visibleScreenBox(objects, point => canvasPointOf(point, this.camera, width, height));
    }

    /** The outline's meshes standing now (`ObjectOutline.meshes`), and what they ring: for a spec and the probe. */
    outlined(): { readonly objects: readonly THREE.Object3D[]; readonly meshes: readonly THREE.Mesh[] } {
        return { objects: this.outline?.outlined ?? [], meshes: this.outline?.meshes() ?? [] };
    }

    /**
     * What this draw outlines (`home3dOutlineTarget`), as the props stand
     * it. The walk's prompt counts only while the view shows its chip: no
     * story on and the camera following the walker.
     */
    private outlineObjects(frame: ReturnType<PlotSceneSource['frame']>): THREE.Object3D[] {
        const editing = this.editor?.active ?? false;
        const prompt = frame && !frame.stageActors.length && frame.camera.following ? frame.prompt : null;
        const target = home3dOutlineTarget(editing, this.editor?.highlighted ?? null, prompt);
        if (!target) return [];
        if (target.kind === 'piece') return this.props.pieceObjects(target.instanceId);
        const object = target.kind === 'house' ? this.props.houseObject()
            : target.kind === 'sign' ? this.props.signObject()
                : target.kind === 'wares' ? this.props.wares
                    // A slot's sign stands only in its own lot view (`Home3dScene`), never on the camp.
                    : target.kind === 'lot' ? null
                        : this.props.pickupObject(target.id);
        return object ? [object] : [];
    }

    /** What the editor layer draws now, or null while the camp has none: for a spec and the probe. */
    editorDrawn(): Camp3dEditorDrawn | null {
        return this.disposed ? null : this.editor?.drawn() ?? null;
    }

    /**
     * Frame the camp clear of the right-hand `fraction` of the canvas (the
     * docked palette's), as `Home3dScene.setFrameInset` frames the room:
     * the lens's centre moves to the middle of what is left, so the pivot
     * (the cursor, or the leader) is drawn there. The picture still fills
     * the canvas, and the pick and every projection read the same matrix.
     */
    setFrameInset(fraction: number): void {
        const inset = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
        if (this.disposed || inset === this.inset) return;
        this.inset = inset;
        if (this.lastSize) this.project(this.lastSize[0], this.lastSize[1]);
    }

    /** Frame times against wall time, for Auto's verdict and the probe (`Home3dScene.bench`'s). */
    bench(ms: number): Promise<Camp3dBench | null> {
        if (this.disposed) return Promise.resolve(null);
        const from = performance.now();
        return new Promise(resolve => {
            const sample = { frames: 0, peakHeapBytes: heapBytes(), resolve };
            const timer = setTimeout(() => {
                this.benches.delete(timer);
                const wallMs = performance.now() - from;
                const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                const { render, memory } = this.renderer.info;
                resolve({
                    frames: sample.frames,
                    fps: wallMs > 0 ? Math.round((sample.frames * 10_000) / wallMs) / 10 : 0,
                    bufferPx: { width: buffer.x, height: buffer.y },
                    drawCalls: render.calls,
                    textures: memory.textures,
                    geometries: memory.geometries,
                    peakHeapBytes: sample.peakHeapBytes,
                });
            }, Math.max(0, ms));
            this.benches.set(timer, sample);
        });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        if (this.openTimer !== null) clearTimeout(this.openTimer);
        for (const [timer, sample] of this.benches) {
            clearTimeout(timer);
            sample.resolve(null);
        }
        this.benches.clear();
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.outline?.dispose();
        this.outline = null;
        this.editor?.dispose();
        this.editor = null;
        this.actors.dispose();
        this.props.dispose();
        this.garden.dispose();
        this.scenery.dispose();
        this.models.dispose();
        this.foliage.dispose();
        this.grass.dispose();
        this.wildFlowers?.dispose();
        this.falls?.dispose();
        for (const water of this.waters) water.dispose();
        this.lightColumn?.dispose();
        this.exits.dispose();
        this.snowfall?.dispose();
        this.clouds?.dispose();
        this.lamps.dispose();
        this.walkEffects?.dig.dispose();
        this.walkEffects?.water.dispose();
        this.walkEffects?.emotes.dispose();
        this.walkEffects = null;
        this.ground.dispose();
        this.look.dispose();
        this.post?.dispose();
        this.post = null;
        this.compileTarget?.dispose();
        this.sprites.dispose();
        this.textures.dispose();
        this.renderer.dispose();
        this.renderer.renderLists.dispose();
        this.renderer.forceContextLoss();
        this.scene.clear();
    }

    /** Is this draw going through the post chain? */
    private get postActive(): boolean {
        return this.post !== null && (this.graphics.ambientOcclusion || this.graphics.bloom);
    }

    /** What the AO pass must not see: the sky, the water, every cut-out card and billboard. */
    private hiddenFromAo(): THREE.Object3D[] {
        return [
            this.look.sky,
            ...this.waters.map(water => water.mesh),
            ...(this.falls?.meshes ?? []),
            ...(this.lightColumn ? [this.lightColumn.mesh] : []),
            ...this.exits.hiddenFromAo,
            ...(this.snowfall ? [this.snowfall.points] : []),
            ...(this.clouds ? [this.clouds.mesh] : []),
            ...this.foliage.hiddenFromAo,
            ...this.grass.meshes,
            ...(this.wildFlowers?.meshes ?? []),
            ...this.props.cardMeshes(),
            ...this.scenery.hiddenFromAo(),
            ...(this.editor?.hiddenFromAo() ?? []),
            ...(this.outline?.meshes() ?? []),
            this.props.shadowMesh(),
            ...this.props.fireMeshes(),
            ...this.garden.group.children,
            ...this.actors.billboards().map(entry => entry.billboard.mesh),
            ...(this.actors.shadowMesh ? [this.actors.shadowMesh] : []),
            this.lamps.glowMesh,
            ...(this.walkEffects ? [this.walkEffects.dig.mesh, ...this.walkEffects.water.meshes(), ...this.walkEffects.emotes.meshes()] : []),
        ];
    }

    private applyTime(time: CampTimeOfDay | CampTimeBlend): void {
        const look = this.look;
        look.setTime(time);
        const blend = look.blend;
        // The curve's exposure and the time's grade, which every program takes (the snow, the
        // particles and the actors with the rest): no view-side tint duplicates it.
        look.rig.applyGrade(this.renderer);
        for (const water of this.waters) water.setLook(look);
        this.falls?.setLook(look);
        this.lightColumn?.setTime(blend);
        this.exits.setTime(blend);
        this.props.setFireTime(blend);
        this.lamps.setTime(blend);
        if (look.time !== this.bakedTime) {
            // A new nearest row: the billboards baked again, under the light now.
            this.foliage.bakeImpostors(this.renderer, look.hemi, look.sun, look.sunDir);
            this.bakedTime = look.time;
            look.meanLight(this.bakedLight);
            this.foliage.setImpostorShade(this.impostorShade.setRGB(1, 1, 1));
            return;
        }
        // Between bakes, the billboards shaded by the light now over the light they were baked under.
        const now = look.meanLight(this.lightNow);
        const ratio = (a: number, b: number) => (b > 1e-6 ? Math.min(4, a / b) : 1);
        this.impostorShade.setRGB(ratio(now.r, this.bakedLight.r), ratio(now.g, this.bakedLight.g), ratio(now.b, this.bakedLight.b));
        this.foliage.setImpostorShade(this.impostorShade);
    }

    /**
     * The rim at the sun or moon as this draw's camera sees it: the actors'
     * (`aimBillboardRim`) and the standing cards', one light at two scales.
     */
    private aimRim(): void {
        const { look } = this;
        const { actorRim, cardRim } = CAMP_3D.look;
        const backlight = aimBillboardRim(this.rim, look.sunDir, this.camera, look.rimColour, look.rimStrength * actorRim);
        this.cardRim.uCardRimStep.value.copy(this.rim.step);
        this.cardRim.uCardRim.value.copy(look.rimColour).multiplyScalar(look.rimStrength * cardRim * backlight);
    }

    private applyGraphics(): void {
        const settings = this.graphics;
        const shadows = settings.shadowMapSize > 0;
        const resized = this.look.setShadowMap(settings.shadowMapSize);
        // A campfire's point light coming or going changes every lit program
        // too, and so does the furniture pool's share of the light count.
        const fireLight = this.props.applyFireGraphics(settings);
        const lampLights = this.lamps.applyGraphics(settings);
        if (this.renderer.shadowMap.enabled !== shadows || resized || fireLight || lampLights) {
            this.renderer.shadowMap.enabled = shadows;
            // Turning the shadow map on or off changes every lit program.
            this.relightPrograms();
        }
        // The yard's contact blobs stay at every tier, fainter under a shadow map.
        this.props.setShadowMapped(shadows);
        // Its rugs are sampled as the room's floor is, at the tier's anisotropy.
        this.props.setSurfaceAnisotropy(home3dSurfaceAnisotropy(home3dQualityOf(settings), this.renderer.capabilities?.getMaxAnisotropy() ?? 1));
        this.look.setDrawDistance(settings.drawDistance);
        if (settings.groundStepScale !== this.groundStepScale) this.rebuildGround(settings.groundStepScale);
        this.ground.setDetail(campGroundDetail(settings));
        this.scenery.applyGraphics(settings);
        this.foliage.applyGraphics(settings);
        // A piece the setting hides gives its ground back to the forest.
        this.foliage.setKeepOut(this.scenery.keepOut());
        this.refreshLensBounds();
        this.grass.applyGraphics(settings);
        this.wildFlowers?.setKeepOut(this.scenery.keepOut());
        this.wildFlowers?.applyGraphics(settings);
        this.snowfall?.applyGraphics(settings);
        // The water's camp-scale detail: Medium and up (a define; Low and the software row keep today's cost).
        for (const water of this.waters) water.applyGraphics(settings);
        this.updateFalls();
        if (settings.ambientOcclusion || settings.bloom) this.ensurePost();
        this.post?.setEffects(settings);
        if (this.lastSize) this.resize(...this.lastSize);
    }

    /** Every lit program built again: the shadow map, or the scene's light count, changed. */
    private relightPrograms(): void {
        this.scene.traverse(object => {
            const material = (object as THREE.Mesh).material;
            for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true;
        });
    }

    /** The camp's props from `facts`, every plain mesh casting and taking shadow, added to the scene. */
    private buildProps(facts: PlotFacts, gardenDay: string | undefined): Camp3dProps {
        const props = new Camp3dProps(facts, this.field, { load: art => this.loadArt(art) }, {
            sheets: this.options.sheets,
            gardenDay,
            defs: this.options.defs,
            models: this.compiledModels,
            rim: this.cardRim,
            restood: ({ fires }) => this.restood(fires),
            vfx: () => this.loadVfx(),
        });
        castShadows(props);
        this.scene.add(props.group);
        return props;
    }

    /**
     * The yard moved under the open view (`Camp3dGarden.sync`: a bed planted,
     * watered, grown or bred, or the editor's commit on every Lift and
     * placement): only its changed pieces are built or taken down
     * (`Camp3dProps.restage`), each new one brought to the live settings,
     * time and viewport, and shown once its model has answered.
     */
    private restageYard(next: Camp3dGardenRestage): void {
        void this.props.restage(next.facts, next.gardenDay);
        castShadows(this.props);
    }

    /** A restaged piece came or went: the pool lights the yard on screen, and a campfire's light moves the light count. */
    private restood(fires: boolean): void {
        if (this.disposed) return;
        this.lamps.setSources(this.props.lampSources());
        if (fires) this.relightPrograms();
    }

    /**
     * Resolves once the props have their models' answers, a restage's
     * pieces too (`Camp3dProps.settled`): what the first frame worth
     * showing waits for. Never rejects.
     */
    async propsSettled(): Promise<void> {
        // The Cliff's clouds with them: the fall is never shown ending on bare ground (`startClouds`).
        await Promise.all([this.props.settled(), this.cloudsLoading]);
    }

    /** Resolves once the house has its model's answer (`Camp3dProps.houseSettled`). Never rejects. */
    houseSettled(): Promise<void> {
        return this.props.houseSettled();
    }

    /**
     * The biome's light column on its point of the camp: its foot on the
     * water of the pool it stands in, or on the ground; that pool's surface
     * glows round the foot.
     */
    private buildLightColumn(config: CampBiomeLightColumn | null): CampLightColumn | null {
        if (!config) return null;
        const x = config.x * this.field.worldPerPx;
        const z = config.y * this.field.worldPerPx;
        const under = this.waters.find(water => {
            const { rect } = water.body;
            return x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.h;
        });
        const y = Math.max(this.world.heightAt(x, z), under?.body.waterY ?? -Infinity);
        under?.setGlow(x, z, config.glowRadius, config.colour, 1);
        return new CampLightColumn(config, new THREE.Vector3(x, y, z));
    }

    /** The ground at a setting's spacing: the camp's grid is the heightfield's always; outside it `coarseStep × stepScale`. */
    private buildGround(stepScale: number): CampGround {
        const { size, coarseStep } = this.options.ground ?? CAMP_3D.world;
        return buildCampGround(this.world, { size, coarseStep: coarseStep * stepScale, detail: campGroundDetail(this.graphics) });
    }

    private rebuildGround(stepScale: number): void {
        this.scene.remove(this.ground.mesh);
        this.ground.dispose();
        this.groundStepScale = stepScale;
        this.ground = this.buildGround(stepScale);
        this.scene.add(this.ground.mesh);
    }

    /** Load the post chain once, the first time a setting asks for it. Until it lands, or if it never does, the camp draws straight. */
    private ensurePost(): void {
        if (this.post || this.postLoading) return;
        this.postLoading = true;
        this.loadPost().then(
            post => {
                this.postLoading = false;
                if (this.disposed) {
                    post.dispose();
                    return;
                }
                this.post = post;
                post.setEffects(this.graphics);
                if (this.lastSize) this.resize(...this.lastSize);
            },
            () => {
                this.postLoading = false;
            },
        );
    }

    /** The editor's layer, built on its first call; null until its chunk is here (`ensureEditor`). */
    private editorLayer(): Camp3dEditor | null {
        if (this.editor) return this.editor;
        const chunk = this.editorChunk;
        if (!chunk) {
            this.ensureEditor();
            return null;
        }
        this.editor = new chunk.Camp3dEditor({
            scene: this.scene,
            camera: this.camera,
            field: this.field,
            props: this.props,
            scenery: this.scenery,
            yardSquare: this.yardSquare,
            textures: { load: art => this.loadArt(art) },
            defs: this.options.defs,
        });
        return this.editor;
    }

    /**
     * The hover outline, built from the editor's chunk the first time
     * something is `wanted` ringed; null until then, and while that chunk
     * is not here yet (asked for again, so a failed load is retried).
     */
    private outlineLayer(wanted: boolean): ObjectOutline | null {
        if (this.outline || !wanted) return this.outline;
        const chunk = this.editorChunk;
        if (!chunk) {
            this.ensureEditor();
            return null;
        }
        this.outline = new chunk.ObjectOutline({ colour: PMD_GOLD, widthPx: HOME_3D.highlight.outlinePx, name: 'camp-3d-outline' });
        return this.outline;
    }

    /**
     * The dig target, the watering and the emote particles, built from the
     * editor's chunk as soon as it is here; null until then. Something
     * `wanted` (the frame carries a dig or an effect) asks for the chunk
     * again, so a failed load is retried.
     */
    private walkEffectsLayer(wanted: boolean): Camp3dScene['walkEffects'] {
        if (this.walkEffects) return this.walkEffects;
        const chunk = this.editorChunk;
        if (!chunk) {
            if (wanted) this.ensureEditor();
            return null;
        }
        const sheet = (key: string) => this.options.particleSheet?.(key) ?? null;
        const texture = (art: ParticleFlipbookSheet) => this.textures.image(particleSheetPath(art));
        const dig = new chunk.Camp3dDigOutline(this.field);
        const water = new chunk.Camp3dWater(this.field, { sheet, texture });
        const emotes = new chunk.EmoteParticles({ name: 'camp-3d-emote', sheet, texture, place: effect => this.field.toWorld(effect.x, effect.y),
            liftScale: feet => this.steady.worldScaleAt(this.camera.position.distanceTo(this.projected.set(feet.x, feet.y, feet.z))),
        });
        this.scene.add(dig.mesh, water.group, emotes.group);
        this.walkEffects = { dig, water, emotes };
        return this.walkEffects;
    }

    /** The editor layer's own lazy chunk; a spec hands in its own (`editorChunk`). */
    protected loadEditor(): Promise<typeof Camp3dEditorChunk> {
        return import('./camp-3d-editor');
    }

    /** The blade lawn's chunk (`camp-3d-blade-grass.ts`), asked for at build by a camp that grows blades. */
    protected loadBladeGrass(): Promise<typeof Camp3dBladeGrassChunk> {
        return import('./camp-3d-blade-grass');
    }

    /** The wild flowers' chunk (`camp-3d-wild-flowers.ts`), asked for the first time a setting shows them. */
    protected loadWildFlowers(): Promise<typeof Camp3dWildFlowersChunk> {
        return import('./camp-3d-wild-flowers');
    }

    /**
     * The effects chunk (`camp-3d-vfx.ts`: the fires' flames, embers and
     * smoke), asked for the first time a setting lights a standing fire:
     * never on Low or the software row. The fires' lights and glow are this
     * chunk's, so the light count never moves when it lands.
     */
    protected loadVfx(): Promise<typeof Camp3dVfxChunk> {
        return import('./camp-3d-vfx');
    }

    /**
     * The falls over each ledge's painted ones (`camp-3d-falls.ts`, their
     * own chunk): asked for the first time a setting draws them (the water
     * detail's rule, Medium up; never on Low or the software row), drawn
     * only while a ledge's model stands. A chunk that fails is asked again.
     */
    private updateFalls(): void {
        const on = this.graphics.foliageDensity >= CAMP_3D_WATER.detail.fromDensity;
        if (on && this.ledges.length > 0 && !this.fallsLoading) {
            this.fallsLoading = this.loadFalls().then(
                chunk => {
                    if (this.disposed) return;
                    this.falls = new chunk.CampFalls(this.ledges, this.world, campBiome(this.facts.terrainId).water);
                    this.falls.setLook(this.look);
                    this.scene.add(this.falls.group);
                    this.updateFalls();
                },
                () => {
                    this.fallsLoading = null;
                },
            );
        }
        if (this.falls) this.falls.group.visible = on && this.scenery.standingPieces().some(p => p.kind === CAMP_FALLS_KIND);
    }

    /**
     * The Snow's falling snow (`camp-3d-snowfall.ts`), its own chunk: only
     * the Snow's biome asks for it, so no other camp downloads it. It
     * takes the light, the setting and the viewport as they stand when it
     * lands. A chunk that fails leaves the camp without snow.
     */
    private startSnowfall(config: CampBiomeSnowfall): void {
        this.snowfallLoading = this.loadSnowfall().then(
            chunk => {
                if (this.disposed) return;
                const snow = (this.snowfall = new chunk.CampSnowfall(config));
                this.scene.add(snow.points);
                snow.applyGraphics(this.graphics);
                snow.setViewport(this.viewport.y, this.camera.fov);
            },
            () => undefined,
        );
    }

    /**
     * The sea of cloud under a drop (`camp-3d-clouds.ts`, the Cliff's), its
     * own chunk: only a biome with a drop asks for it, so no other camp
     * downloads it. The first frame worth showing waits for it with the props
     * (`propsSettled`), so the fall never reads as ending on bare ground. A
     * chunk that fails leaves the drop without clouds.
     */
    private startClouds(config: CampBiomeDrop['clouds'], at: THREE.Vector3): void {
        this.cloudsLoading = this.loadClouds().then(
            chunk => {
                if (this.disposed) return;
                this.clouds = new chunk.CampCloudSea(config, at);
                this.scene.add(this.clouds.mesh);
            },
            () => undefined,
        );
    }

    /** The clouds' chunk; a spec hands in its own. */
    protected loadClouds(): Promise<typeof Camp3dCloudsChunk> {
        return import('./camp-3d-clouds');
    }

    /** Settles once the clouds' chunk landed or failed; at once with none asked for. */
    cloudsSettled(): Promise<void> {
        return this.cloudsLoading ?? Promise.resolve();
    }

    /** The snowfall's chunk; a spec hands in its own. */
    protected loadSnowfall(): Promise<typeof Camp3dSnowfallChunk> {
        return import('./camp-3d-snowfall');
    }

    /** Settles once the snowfall's chunk landed or failed; at once with none asked for. */
    snowfallSettled(): Promise<void> {
        return this.snowfallLoading ?? Promise.resolve();
    }

    /** The falls' chunk; a spec hands in its own. */
    protected loadFalls(): Promise<typeof Camp3dFallsChunk> {
        return import('./camp-3d-falls');
    }

    /** Settles once the falls' chunk landed or failed; at once with none asked for. */
    fallsSettled(): Promise<void> {
        return this.fallsLoading ?? Promise.resolve();
    }

    /** Settles once the fires' particles stand: their chunk landed or failed; at once with none asked for. */
    vfxSettled(): Promise<void> {
        return this.props.fireVfxSettled();
    }

    /** Settles once the wild flowers stand: their chunk and every model landed or failed; at once with none asked for. */
    wildFlowersSettled(): Promise<void> {
        return this.wildFlowers?.ready ?? Promise.resolve();
    }

    /** Settles once the lawn (and its ground cover) stands: when its chunk lands (or fails), at once with none asked for. */
    grassSettled(): Promise<void> {
        return this.grass.ready;
    }

    /**
     * Load the editor's chunk once, and apply what was asked of it meanwhile.
     * Until it lands, or if it never does, the camp draws no cursor and
     * every pick is null; the next ask tries again.
     */
    private ensureEditor(): void {
        if (this.editorChunk || this.editorLoading || this.disposed) return;
        this.editorLoading = true;
        this.loadEditor().then(
            chunk => {
                this.editorLoading = false;
                this.editorChunk = chunk;
                const asked = this.editorAsked;
                this.editorAsked = null;
                if (this.disposed || !asked) return;
                if (asked.cursor) this.setCursor(asked.cursor, this.followHeld);
                if (asked.highlight !== null) this.setHighlight(asked.highlight);
            },
            () => {
                this.editorLoading = false;
            },
        );
    }

    /**
     * Fit the yard (`Camp3dEditor.fitDistance`, in the editor's chunk) in
     * the area the dock leaves, as the room's view fits on each new frame.
     */
    private fitEditor(): void {
        this.stageCamera.fitTo(this.editor!.fitDistance(this.camera.aspect * (1 - this.inset)));
    }

    /** The projection: the canvas's aspect, the lens shifted left by half the dock inset (`Home3dScene`'s). */
    private project(width: number, height: number): void {
        this.camera.aspect = width / Math.max(1, height);
        if (this.inset > 0) this.camera.setViewOffset(width, height, (width * this.inset) / 2, 0, width, height);
        else this.camera.clearViewOffset();
        this.camera.updateProjectionMatrix();
        // A new frame fits the yard again while the editor is up.
        if (this.editor?.active) this.fitEditor();
    }

    /** The camera's first pivot: the leader if the plot has one, else the middle of the yard. */
    private startPivot(): StageSetPoint {
        const leader = camp3dActors(this.field, this.options.source.frame())[0];
        if (leader) return leader.anchor;
        const { yardOrigin, yard } = this.facts;
        const half = yard ? { x: (yard.w * CELL_PX) / 2, y: (yard.h * CELL_PX) / 2 } : { x: 0, y: 0 };
        const centre = this.field.toWorld(yardOrigin.x + half.x, yardOrigin.y + half.y);
        return { x: centre.x, z: centre.z };
    }

    /**
     * The camp's pictures: an image or an atlas frame. A weave is the room's
     * alone (`loadHome3dArt`, kept out of this chunk): it names no frame, so
     * here it is refused as the atlas's missing frame.
     */
    private loadArt(art: Home3dArt): Promise<THREE.Texture> {
        if (art.kind === 'image') return art.region ? this.textures.imageRegion(art.image, art.region) : this.textures.image(art.image);
        return this.textures.atlasFrame(art.base, art.kind === 'atlas' ? art.frame : '');
    }

    private readonly mountActor = async (actor: Camp3dActor): Promise<PmdBillboard> => {
        const sheet = await this.sprites.load(getPMDSpriteInfo(actor.species).spriteId, actor.animations, actor.variant);
        return new PmdBillboard(sheet, { facing: actor.facing, animation: actor.animation });
    };

    /** One role beyond an actor's mounted set, as its own one-role sheet of the same species and coat. */
    private readonly loadRole = async (actor: Camp3dActor, role: string): Promise<PmdAnimationSheet | undefined> => {
        const sheet = await this.sprites.load(getPMDSpriteInfo(actor.species).spriteId, [role], actor.variant);
        return sheet.animations.get(role);
    };

    /** The seat a seated actor sits on, as the props draw it this frame; null off a seat, or with none there. */
    private seatOf(actor: Camp3dActor): THREE.Box3 | null {
        if (!actor.seated) return null;
        return this.props.seatBounds(actor, this.seatBox) ? this.seatBox : null;
    }

    /** One mounted actor, this draw: stand it on the ground, face it, animate it. */
    private readonly drawActor = (actor: Camp3dActor, billboard: PmdBillboard): void => {
        billboard.mesh.visible = actor.visible;
        if (!actor.visible) return;
        const clock = this.actorClock;
        billboard.setAnchor(this.anchor.set(actor.anchor.x, actor.feetY, actor.anchor.z));
        billboard.facing = actor.facing;
        // What the 2D body plays: Walk, Idle, a mood's Sleep, an emote's Dance (loaded on first ask).
        this.actors.playRole(actor.id, billboard, actor.animation, clock, this.loadRole);
        // As fast as 2D plays it: the sprinting leader's Walk at the run's speed.
        billboard.setSpeed(actor.speed, clock);
        // A seated leader is drawn over its seat, card, box or model (doc 77 §6).
        billboard.clearDepthOf(this.seatOf(actor), this.camera);
        // Lit as a standing card is, by the scene's own lights: the night is
        // theirs, never a second tint. On a glow tier, which has no point
        // light for a lit piece, the glows near the actor tint it instead.
        billboard.update(clock, {
            camera: this.camera,
            viewportPx: this.viewport,
            tint: this.lamps.actorTint(actor.anchor.x, actor.anchor.z, this.actorTint),
            worldPerTexel: HOME_3D.worldPerTexel,
            rim: this.rim,
            lights: this.lights,
            // Sorted upright, so the house behind the doorstep never cuts a tall Pokémon's head (owner 2026-11-21).
            upright: PMD_BILLBOARD_SET_FRONT,
            // One size while it walks: sized by the view's steady distance, never its own (owner 2026-11-27).
            scaleDistance: this.steady.distanceFor(this.camera.position.distanceTo(this.anchor)),
            scaleHysteresisPx: this.steady.hysteresisPx,
            // …and a change of that size (a zoom) eased in, not jumped (owner 2026-11-29).
            scaleEase: this.scaleEase,
        });
    };

    /**
     * One animation frame. The next one is asked for only after this one
     * drew, and a throw is handed to `onFrameError` rather than escaping
     * (the home scene's rule: a silent throw froze the view).
     */
    private readonly frame = (nowMs: number): void => {
        if (this.disposed) return;
        this.raf = 0;
        // A tick the fps cap says is early draws nothing and waits for the next.
        if (!this.frameCap.due(nowMs)) {
            this.raf = requestAnimationFrame(this.frame);
            return;
        }
        try {
            this.draw(nowMs);
        } catch (error) {
            this.options.onFrameError(error);
            return;
        }
        if (!this.disposed) this.raf = requestAnimationFrame(this.frame);
    };

    private draw(nowMs: number): void {
        const dt = Math.min(0.1, Math.max(0, nowMs - this.lastMs) / 1000);
        this.lastMs = nowMs;
        // Reduced motion stills the wind and the water with the actors.
        const seconds = this.reducedMotion ? 0 : nowMs / 1000;
        this.uniforms.uTime.value = seconds;
        this.uniforms.uWind.value = this.reducedMotion ? 0 : 1;
        for (const water of this.waters) water.setTime(seconds);
        this.falls?.setTime(seconds);
        this.lightColumn?.setClock(seconds);
        this.exits.setClock(seconds);
        this.clouds?.setClock(seconds);
        // The plot's frame, once: the camera follows its leader, and its
        // actors and pickups are drawn from it.
        const frame = this.options.source.frame();
        // A source with no walker (the docked editor's) hands its garden on its own.
        const restage = this.garden.sync(frame ? frame.garden : this.options.source.garden?.() ?? undefined);
        if (restage) this.restageYard(restage);
        const actors = camp3dActors(this.field, frame);
        const leader = actors[0];
        // The first frame with a leader stands the camera on it, unless the editor or a story already has the camera.
        if (leader && !this.cameraOnLeader) {
            this.cameraOnLeader = true;
            if (!this.editor?.active && !this.stageCamera.inCinematic) this.stageCamera.settleOn(leader.anchor);
        }
        // The editor's cursor, while it is up, is what the camera follows,
        // and nothing while a pointer put it there (`setCursor`'s hold).
        const pose = this.stageCamera.step(dt, this.followHeld ? null : this.editor?.followTarget() ?? (leader ? leader.anchor : null));
        const { x, z } = this.stageCamera.pivot;
        this.pivot.set(x, this.world.heightAt(x, z) + CAMP_3D.view.pivotRise, z);
        placeOrbitCamera(this.camera, this.pivot, pose);
        this.keepLensClear(dt);
        // A zoom or a turn: what its goal will draw, asked for before the ease brings it in.
        if (this.frames > 0) this.aboutToDraw(pose);
        // The actors' one size this draw, off the lens as it now stands from its pivot, a change of it eased in.
        this.steady.step(HOME_3D.worldPerTexel, this.camera.position.distanceTo(this.pivot), THREE.MathUtils.degToRad(this.camera.fov), this.viewport.y, nowMs, this.scaleEase);
        this.look.follow(this.pivot, this.camera);
        this.aimRim();
        this.snowfall?.step(this.pivot, seconds);
        this.props.syncPickups(frame?.pickups ?? []);
        this.props.stepHouse(nowMs, this.reducedMotion);
        this.props.stepFires(seconds, this.reducedMotion);
        // Animated furniture plays its strip; reduced motion holds frame one.
        this.props.stepStrips(nowMs, this.reducedMotion);
        // The flowers lean on the foliage's own clock and wind.
        this.props.stepFlowers(seconds, this.uniforms.uWind.value);
        // Cards face the view plane, at the camera's yaw (doc 56 §4).
        this.props.faceView(pose.az);
        // A rung bell rocks about its feet across the screen (no rock under
        // Reduce Motion).
        const rocks = home3dRingRocks(frame?.effects, nowMs, this.reducedMotion, this.rocks);
        this.props.setRocks(rocks, pose.az);
        // The editor's cursor and see-through, once the camera and the cards stand for this draw.
        this.editor?.frame(this.lastSize ? this.lastSize[1] / this.lastSize[2] : this.viewport.y, pose.az);
        // The outline rings what is drawn of its subject now, so a model that lands mid-hover is the one ringed.
        const ringed = this.outlineObjects(frame);
        this.outlineLayer(ringed.length > 0)?.set(ringed);
        // The dig-up carry's target, on the ground; a watering's drops and
        // splash, graded by the time of day in the curve as the snow is.
        const effects = this.walkEffectsLayer(!!frame?.dig || !!frame?.effects?.length);
        effects?.dig.set(frame?.dig);
        effects?.water.sync(frame?.effects);
        effects?.water.step(nowMs);
        // The watered beds' sparkles, graded in the curve as the splash is.
        this.garden.step(nowMs);
        effects?.emotes.sync(frame?.effects);
        effects?.emotes.step(nowMs);
        this.actors.sync(actors, this.mountActor, nowMs);
        if (leader && this.actors.billboards().some(entry => entry.id === leader.id)) this.leaderIn();
        this.stepGrow(nowMs);
        // Reduced motion holds every actor on its first frame.
        this.actorClock = this.reducedMotion ? 0 : nowMs;
        // The pieces nearest the pivot take the pool (or glow), before the
        // actors are lit by it; reduced motion holds a flame steady.
        this.lamps.step(nowMs, this.reducedMotion, this.pivot);
        collectLights(this.scene, this.lights);
        this.actors.each(this.drawActor);
        this.actors.drawShadows(this.camera);
        this.redraw(dt);
        this.compileNext();
        this.uploadNext();
        this.frames += 1;
        // The first paint is drawn: now the yard editor's chunk, so Decorate opens at once.
        if (this.frames === 1) this.ensureEditor();
        // The reveal is on screen: the deferred half, and every program again (the forest past the frame's edges too).
        if (this.openAtFrame !== null && this.frames >= this.openAtFrame) {
            this.openAtFrame = null;
            this.staging.open();
        }
        if (this.benches.size > 0) {
            const heap = heapBytes();
            for (const sample of this.benches.values()) {
                sample.frames += 1;
                if (heap !== null) sample.peakHeapBytes = Math.max(sample.peakHeapBytes ?? 0, heap);
            }
        }
        this.options.framed?.();
    }

    /**
     * Shorten the camera's arm until the lens stands clear of every tree and
     * bush (`clearArm`, owner playtest 2026-11-04), and point the foliage's
     * fade at the leader. In at once, so no frame is drawn from inside a
     * plant; back out eased, unless motion is reduced.
     */
    private refreshLensBounds(): void {
        const scenery = this.scenery.bounds();
        this.lensBounds = scenery.length ? [...this.foliage.solidBounds, ...scenery] : this.foliage.solidBounds;
    }

    private keepLensClear(dt: number): void {
        const { arm } = CAMP_3D.cameraClear;
        const bounds = this.lensBounds;
        const clear = clearArm(this.pivot, this.camera.position, bounds, arm);
        if (clear <= this.arm || this.reducedMotion) {
            this.arm = clear;
        } else {
            // Easing out may not pass THROUGH a plant: a step that would land
            // inside one jumps to the clear point beyond it.
            const eased = this.arm + (clear - this.arm) * (1 - Math.exp(-arm.easeOut * dt));
            this.lensAt.copy(this.camera.position).sub(this.pivot).multiplyScalar(eased).add(this.pivot);
            this.arm = insideAnyBound(this.lensAt, bounds, arm.margin) ? clear : eased;
        }
        if (this.arm < 1) {
            this.camera.position.sub(this.pivot).multiplyScalar(this.arm).add(this.pivot);
            this.camera.updateMatrixWorld();
        }
        this.uniforms.uFocus.value.copy(this.pivot);
        this.uniforms.uFadeOn.value = 1;
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}

/**
 * Every plain mesh the props stand or may stand (`Camp3dProps.traverseAll`)
 * takes shadow, and every one but a floor piece casts it: a rug lies on the
 * ground, and its own shadow would only fall on itself (#4720). Idempotent.
 */
function castShadows(props: Camp3dProps): void {
    props.traverseAll(object => {
        if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return;
        // A fire's flame is cards a shader turns to the lens: no shadow, and no shadow draw.
        if (object.userData['castsNoShadow'] === true) return;
        object.castShadow = object.userData['pieceKind'] !== 'floor';
        object.receiveShadow = true;
    });
}

/**
 * The flat yard square on the plot: the largest yard there can be round the
 * house's door (`campYardSquare`), else the yard the facts hold, else none.
 */
function campYardSquareOf(facts: PlotFacts): Camp3dPlotRect | null {
    if (facts.house) return campYardSquare(facts.house.door);
    const { yard, yardOrigin } = facts;
    return yard ? { x: yardOrigin.x, y: yardOrigin.y, w: yard.w * CELL_PX, h: yard.h * CELL_PX } : null;
}
