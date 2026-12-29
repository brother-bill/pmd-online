import * as THREE from 'three';
import { mulberry32 } from '@singularity/pmd-contracts';
import { FISHING_3D as F, type LakePalette, type LakeWater, type Rgb } from '../config/fishing-3d.config';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    DEFAULT_GRAPHICS_LIMITS,
    GraphicsFrameCap,
    graphicsPixelRatio,
    graphicsPreset,
    webglGpuRenderer,
    type GraphicsLimits,
    type GraphicsPreset,
    type GraphicsSettings,
} from '../../../shared/lib/graphics/graphics-settings';
import {
    FISHING_ANIMATIONS,
    FISHING_CATCH_ANIMATIONS,
    LAKE_FLYER_ANIMATIONS,
} from '../../../shared/config/sprite-animation-sets';
import type { LakePhase, TacklePose } from './lake-reel';
import { aimBillboardRim, PMD_BILLBOARD_DEPTH_NUDGE, PmdBillboard, type BillboardView } from '../../../shared/lib/three/pmd-billboard';
import { pmdRolePlaysOnce } from '../../../shared/lib/three/pmd-actor-billboards';
import { PmdSpriteSheets, type PmdAnimationSheet, type PmdSpriteSheetsOptions } from '../../../shared/lib/three/pmd-sprite-sheets';
import { orbitPosition } from '../../../shared/lib/three/orbit-placement';
import { releaseSharedThreeObjects } from '../../../shared/lib/three/shared-three-objects';
import { ThreeStage } from '../../../shared/lib/three/three-stage';
import type { CampSeason } from '../../../shared/config/pack-seasons.config';
import { PmdModelLibrary, type PmdModelLibraryDeps, type PmdModelLibraryStats } from '../../../shared/lib/three/pmd-model-library';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { CHAT_SELF } from '../../multiplayer/lib/chat/chat-protocol';
import type { EmoteDriverLike } from '../../multiplayer/lib/chat/emote-stage';
import type { PierAngler } from '../lib/pier/pier-anglers';
import { pierDrawnCount, type PierPlace } from '../lib/pier/pier-places';
import { lakeArmPosts, lakeArmsLayout, lakeArmsRect, lakeGrass, lakeLayout, lakeProps, lakeSightLines, landHeight, standsBefore } from './lake-layout';
import { pierFeet } from './lake-pier';
import { headOf, LakesideAnglers, type LakesideAnglersCounts } from './lakeside-anglers';
import { lakeBillboardLook } from './lakeside-billboard';
import { lakeEmoteDriver, showLakeEmote, type LakeEmote } from './lakeside-emote';
import { LakesideGrass } from './lakeside-grass';
import { LakesideDressing, type LakeDressingCounts, type LakePlaceholders } from './lakeside-dressing';
import { type LakeBench, summariseBench } from './lake-bench';
import { lakePaletteLeg, lakeStarWeight, stepNightBlend, type LakePaletteStop, type LakeTwilight } from './lake-time';
import { LakesideSkyLanterns } from './lakeside-sky-lanterns';
import type { OrbitPose } from '../../../shared/lib/three/pmd-orbit-camera';
import { LakesideTackle } from './lakeside-tackle';
import {
    LAKE_SEASON_GRASS,
    paintLakeTextures,
    pixelLambert,
    worldBoxUv,
    type LakeTextures,
} from './lakeside-textures';
import {
    LAKESIDE_FLYER_COUNT,
    LAKESIDE_FLYER_DEX_ID,
    lakesideFlyerPose,
} from './lakeside-wildlife';
import { lakeContactBlobs, LakesideContacts, type LakeFootprint } from './lakeside-contacts';
import {
    DECK_SHADE_GLSL,
    shoreZ,
    SKY_FRAGMENT,
    SKY_VERTEX,
    WATER_FRAGMENT,
    WATER_VERTEX,
} from './lakeside-shaders';

/**
 * The lake itself (doc 44 §1.2, §6, §7): sky dome, water, beach, jetty and
 * the far bank, the spike's scene ported into a class with a lifecycle.
 *
 * The art pass (F3D-6, D2): the near objects — jetty, beach, grass, reeds,
 * rocks, the near bank's trees — are pixel-textured (`lakeside-textures.ts`,
 * 16 texels to the unit, nearest, no mipmaps); the far bank's hills and
 * treeline are flat-shaded low-poly that the fog takes. The sky lerps through
 * four palettes — day, dusk, night, dawn (§7) — and the leader wears a rim
 * of the sky's light on the edge facing the sun or moon (§5.4).
 *
 * Plain three.js, no Angular — `LakesideViewComponent` owns it and decides
 * WHEN (open, resize, close, context loss); this decides WHAT is drawn. The
 * renderer, the frame loop, sizing, the context and its disposal are a
 * `ThreeStage`'s (doc 67 §3.1), composed as the home room composes it; the
 * lake keeps its scene graph and frees it before the stage.
 *
 * Detail is Settings → Video's (#3531), applied live: `setGraphics` takes
 * the store's row (`lakeGraphics`: the water, the near shore's scenery and
 * the fog's reach) and its render scale, `setLimits` the DPR and fps caps.
 *
 * Only this folder and `shared/lib/three/` import three, and both are only
 * reachable through the pond overlay's `@defer` block, so the renderer never
 * lands in the main chunk (`lakeside-chunk.spec.ts` holds that line).
 *
 * The leader stands at the end of the jetty facing the water, idling
 * (`showLeader`, F3D-2): a `PmdBillboard` from `shared/lib/three/`, its sheet
 * fetched by this scene's own `PmdSpriteSheets` and freed with it. The
 * partner is not shown (doc 44 §1.2). The rod, line, bobber, fish and the
 * catch's leap are `LakesideTackle`'s (F3D-5), driven through `setReelPhase`
 * / `showCatch` by the view as the service publishes. Everyone else on the
 * shared pier, their lines and their catches are `LakesideAnglers`'
 * (doc 108 §4), handed over by `setAnglers`.
 * The camera is placed from whatever pose the view's `StageSetCamera` hands
 * back each frame; this file only turns a pose into a lens.
 */

export interface LakesideSceneOptions {
    /** 0 = day, 1 = night: the blend the lake OPENS at (no fade on open). */
    readonly night: number;
    /** The twilight the blend passes through (dawn before noon, dusk after). */
    readonly twilight: LakeTwilight;
    /** Reduced motion: calm swells, no twinkle, day/night cuts (§3.1). */
    readonly reducedMotion: boolean;
    /**
     * Asked for the pose once per frame, with the frame's seconds. Absent,
     * the camera stays at the start pose.
     */
    readonly camera?: { step(dtSec: number): Readonly<OrbitPose> };
    /** Fired once when the browser takes the GL context away. */
    readonly onContextLost?: () => void;
    /**
     * A frame threw: the loop has stopped, and the owner reports it and
     * takes the lost context's way out. Absent, `onContextLost` hears it.
     */
    readonly onFrameError?: (error: unknown) => void;
    /**
     * Settings → Video's row and the preset it is (null for Custom). A
     * function is asked once, with the GPU the new context runs on, before
     * the first frame: Auto guesses from it (`GraphicsAutoRun.begin`), so the
     * lake is built at the guess. `setGraphics` moves it live. Absent, High.
     */
    readonly graphics?: LakeGraphicsChoice | ((gpu: string) => LakeGraphicsChoice);
    /** The DPR and fps caps beside the preset; `setLimits` moves them. */
    readonly limits?: GraphicsLimits;
    /**
     * Fired when the line and bobber change pose — on the phase edge itself
     * (synchronously, inside `setReelPhase`) and when a reel-in finishes on
     * a frame — so the view can hold Cast back until the tackle is stowed.
     */
    readonly onTacklePose?: (pose: TacklePose) => void;
    /** Fired as each frame is drawn: what hangs over the canvas is placed by it (`eachHead`). */
    readonly onDrawn?: () => void;
    /** `AssetService.getAssetUrl`: where the leader's sprite sheet comes from. */
    readonly resolveAssetUrl: (rel: string) => string;
    /**
     * The model library's wiring past the asset URL, as the camp's view
     * passes it: `onTimeout` (the connection banner's), the tier manifest
     * and the prefetched bytes (`ModelPrefetchService`), the dev and e2e
     * preview registry, and a spec's fetch and parser. The library is the
     * lake's, fetching at the preset's model tier, disposed with it.
     */
    readonly models?: Omit<PmdModelLibraryDeps, 'resolveUrl' | 'tier' | 'textureSupport'>;
    /** The season the bank's grass is painted in; absent, summer's. */
    readonly season?: CampSeason;
    /** Seams for specs: a headless renderer, and the sheets' fetchers. The defaults are the browser's. */
    readonly createRenderer?: (canvas: HTMLCanvasElement) => THREE.WebGLRenderer;
    readonly spriteSheets?: Omit<PmdSpriteSheetsOptions, 'resolveUrl'>;
}

/**
 * Settings → Video as the lake reads it (#3531): the store's row
 * (`GraphicsSettingsService.settings`, and the preset it is, null for
 * Custom) turned into the lake's own levers by `FISHING_3D.graphics`.
 * Three-free and pure, so a spec pins every row without a renderer.
 *
 * What is not here: the pixel ratio is `graphicsPixelRatio` over the same
 * row (the stage's rule), and the fps cap is a limit beside the row
 * (`GraphicsFrameCap`), both as in the camp.
 */
export interface LakeGraphics {
    /** Full, or D9's Light plane with `LAKE_LIGHT` compiled in. */
    readonly water: LakeWater;
    /** The water plane's segments a side. */
    readonly waterSegments: number;
    /** The share of the near shore's reeds, rocks and trees drawn: the row's foliage density times its cover share. */
    readonly sceneryShare: number;
    /** World units: the fog closes no further out than this. */
    readonly fogFarMax: number;
    /** How many of the shared pier's places are drawn, nearest first (`FISHING_3D.pier.drawn`), their lines with them: at Low, the arms'. */
    readonly pierDrawn: number;
}

export function lakeGraphics(settings: GraphicsSettings, preset: GraphicsPreset | null): LakeGraphics {
    const g = F.graphics;
    const water: LakeWater = preset
        ? g.water[preset]
        : settings.renderScale < g.customLightWaterBelowRenderScale
          ? 'light'
          : 'full';
    return {
        water,
        waterSegments: water === 'light' ? g.lightWaterSegments : F.water.segments,
        sceneryShare: share(settings.foliageDensity) * share(settings.coverShare),
        fogFarMax: settings.drawDistance * g.fogPerDrawDistance,
        pierDrawn: pierDrawnCount(settings, preset),
    };
}

/**
 * How many of `full` scattered instances to draw at `share`: all at 1 or
 * over, none at 0, and otherwise at least one, so a sparse row still has a
 * reed on the shore rather than an empty beach.
 */
export function lakeSceneryCount(full: number, share: number): number {
    if (!(share > 0)) return 0;
    if (share >= 1) return full;
    return Math.min(full, Math.max(1, Math.ceil(full * share)));
}

/**
 * A palette's fog under the preset's bound: the far edge pulled in to
 * `fogFarMax`, and the near edge with it in proportion, so the fog's ramp
 * keeps its shape. Within the bound, the palette's own.
 */
export function lakeFogRange(near: number, far: number, fogFarMax: number): { readonly near: number; readonly far: number } {
    if (!(fogFarMax > 0) || far <= fogFarMax) return { near, far };
    return { near: near * (fogFarMax / far), far: fogFarMax };
}

function share(value: number): number {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

/** What Settings → Video has the lake draw at: the store's row, and which preset it is (null for Custom). */
export interface LakeGraphicsChoice {
    readonly settings: GraphicsSettings;
    readonly preset: GraphicsPreset | null;
}

const START_POSE: Readonly<OrbitPose> = {
    az: F.camera.startAzimuth,
    polar: F.camera.pitch,
    dist: F.camera.startDistance,
};

/** Who stands on the jetty: the Town look's sprite id, in the coat, form and look the town draws it in. */
export interface LakesideLeader extends Readonly<SpriteVariant> {
    readonly dexId: string;
}

/** The leader faces out over the lake (-z), as `leaderAnchor` says. */
const LEADER_FACING = { x: 0, z: -1 } as const;
/** What your Pokémon does for a cheer: in every sprite. */
const CHEER_ROLE = 'Hop';
/** A catch on the jetty faces the shore — the camera's side — so it is seen front-on. */
const CATCH_FACING = { x: 0, z: 1 } as const;
/** Where the rod is held when the frame's `Offsets` mark no hand: beside the body. */
const HAND_FALLBACK = new THREE.Vector3(0.18, 0.5, 0);

/** What came up on the line, as the lake draws it (doc 44 §2.5). */
export type LakesideCatch =
    | { readonly kind: 'pokemon'; readonly dexId: string; readonly shiny?: boolean; readonly form?: string }
    | { readonly kind: 'item'; readonly url: string };

/** Your Pokémon cheering for another angler. */
interface LeaderCheer {
    /** Where it turns, world XZ off its own feet; null to stay as it stands. */
    readonly towards: { readonly x: number; readonly z: number } | null;
    hop: LakeEmote | null;
    /** When it faces the lake again; null until it has turned. */
    untilMs: number | null;
}

interface LivePalette {
    zenith: THREE.Color;
    horizon: THREE.Color;
    lightDir: THREE.Vector3;
    lightColor: THREE.Color;
    discSize: number;
    deep: THREE.Color;
    shallow: THREE.Color;
    foam: THREE.Color;
    hemiSky: THREE.Color;
    hemiGround: THREE.Color;
    hemiIntensity: number;
    sunIntensity: number;
    spriteTint: THREE.Color;
    fogNear: number;
    fogFar: number;
    specular: number;
    rim: THREE.Color;
    rimStrength: number;
    sunGlow: number;
    farBank: THREE.Color;
    bankReflection: THREE.Color;
}

/**
 * An authored display value, stored as given: `setRGB` in the working space
 * converts nothing, colour management on or off (doc 44 §5.3). Never a hex or
 * a CSS string here (`new Color(0x…)`, `setHex`, `setStyle`): those are read
 * as sRGB and linearized while management is on, which three's default is.
 */
const color = (c: Rgb) => new THREE.Color().setRGB(c[0], c[1], c[2]);

/**
 * The sprites' light at a palette stop (#4819): what a round object takes
 * from the lake's own lights, half the hemisphere's sky and ground at its
 * intensity and a quarter of the sun or moon, which is the rule the camp
 * and the room light their cards by (doc 79 §6, `meanLight`). The lake's
 * sprites are unlit, so this is their tint: the fisher, a catch and the
 * flyers stand in the light the jetty and the models around them do,
 * at every stop. Until #4819 each palette carried a tint of its own, and
 * after dark the fisher read 1.6 to 2.2 times its deck (doc 79 §9).
 */
export function lakeSpriteLight(p: LakePalette): THREE.Color {
    const k = p.hemiIntensity / 2;
    const s = p.sunIntensity / 4;
    return new THREE.Color().setRGB(
        k * (p.hemiSky[0] + p.hemiGround[0]) + s * p.lightColor[0],
        k * (p.hemiSky[1] + p.hemiGround[1]) + s * p.lightColor[1],
        k * (p.hemiSky[2] + p.hemiGround[2]) + s * p.lightColor[2],
    );
}

/** The light on the flat sand at a stop: the hemisphere's sky and the sun or moon over it. */
function flatLight(p: LakePalette): [number, number, number] {
    const up = Math.max(0, p.lightDir[1] / Math.hypot(...p.lightDir));
    return [0, 1, 2].map(i => p.hemiSky[i] * p.hemiIntensity + p.lightColor[i] * p.sunIntensity * up) as [number, number, number];
}

/** The shore's foam at a stop (`FISHING_3D.water.foam`): the day's foam in this stop's light, so it laps the sand at one brightness all day. */
export function lakeFoam(p: LakePalette): THREE.Color {
    const here = flatLight(p);
    const day = flatLight(F.palettes.day);
    const foam = F.water.foam;
    return new THREE.Color().setRGB(foam[0] * (here[0] / day[0]), foam[1] * (here[1] / day[1]), foam[2] * (here[2] / day[2]));
}

function livePalette(p: LakePalette): LivePalette {
    return {
        zenith: color(p.zenith),
        horizon: color(p.horizon),
        lightDir: new THREE.Vector3(...p.lightDir).normalize(),
        lightColor: color(p.lightColor),
        discSize: p.discSize,
        deep: color(p.deep),
        shallow: color(p.shallow),
        foam: lakeFoam(p),
        hemiSky: color(p.hemiSky),
        hemiGround: color(p.hemiGround),
        hemiIntensity: p.hemiIntensity,
        sunIntensity: p.sunIntensity,
        spriteTint: lakeSpriteLight(p),
        fogNear: p.fogNear,
        fogFar: p.fogFar,
        specular: p.specular,
        rim: color(p.rim),
        rimStrength: p.rimStrength,
        sunGlow: p.sunGlow,
        farBank: color(p.farBank),
        bankReflection: color(p.bankReflection),
    };
}

function lerpPalette(a: LivePalette, b: LivePalette, t: number, out: LivePalette): void {
    const lerp = THREE.MathUtils.lerp;
    out.zenith.copy(a.zenith).lerp(b.zenith, t);
    out.horizon.copy(a.horizon).lerp(b.horizon, t);
    out.lightDir.copy(a.lightDir).lerp(b.lightDir, t).normalize();
    out.lightColor.copy(a.lightColor).lerp(b.lightColor, t);
    out.discSize = lerp(a.discSize, b.discSize, t);
    out.deep.copy(a.deep).lerp(b.deep, t);
    out.shallow.copy(a.shallow).lerp(b.shallow, t);
    out.foam.copy(a.foam).lerp(b.foam, t);
    out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
    out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
    out.hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
    out.sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t);
    out.spriteTint.copy(a.spriteTint).lerp(b.spriteTint, t);
    out.fogNear = lerp(a.fogNear, b.fogNear, t);
    out.fogFar = lerp(a.fogFar, b.fogFar, t);
    out.specular = lerp(a.specular, b.specular, t);
    out.rim.copy(a.rim).lerp(b.rim, t);
    out.rimStrength = lerp(a.rimStrength, b.rimStrength, t);
    out.sunGlow = lerp(a.sunGlow, b.sunGlow, t);
    out.farBank.copy(a.farBank).lerp(b.farBank, t);
    out.bankReflection.copy(a.bankReflection).lerp(b.bankReflection, t);
}

/** The lake's surface: a flat square of `segments` quads a side, lying in xz. */
function waterGeometry(segments: number): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(F.water.size, F.water.size, segments, segments);
    geo.rotateX(-Math.PI / 2);
    return geo;
}

export class LakesideScene {
    readonly camera: THREE.PerspectiveCamera;
    private readonly stage: ThreeStage<LakeWater>;
    /** The stage's scene, which the lake fills and frees. */
    private readonly scene: THREE.Scene;
    private readonly sky: THREE.Mesh;
    private readonly hemi = new THREE.HemisphereLight();
    private readonly sun = new THREE.DirectionalLight();
    private readonly skyUniforms;
    private readonly waterUniforms;
    private readonly water: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    /** Settings → Video's row (`setGraphics`), and what the lake reads of it. */
    private settings: GraphicsSettings = graphicsPreset('high');
    private detail: LakeGraphics = lakeGraphics(this.settings, 'high');
    /** The caps beside it (`setLimits`). */
    private limits: GraphicsLimits;
    /** The fps cap (Settings → Video's `fpsCap`): the stage's `frameDue`. */
    private readonly frameCap = new GraphicsFrameCap();
    /**
     * The near scenery (doc 44 §13): the jetty, the shore, the bank and the
     * fisher's things, each its model once in and its procedural piece (or
     * nothing) until then, the scatter thinned by the row's density.
     */
    private readonly dressing: LakesideDressing;
    /** The near bank's grass (`FISHING_3D.grass`): the camp's tufts, from Medium up. */
    private readonly grass: LakesideGrass;
    /** Where the dressing's models come from, at the preset's model tier. */
    private readonly models: PmdModelLibrary;
    /** The soft dark under every piece on the deck or the shore, and under the leader (`FISHING_3D.contact`). */
    private readonly contacts: LakesideContacts;
    /** The dressing's `version` and the leader the blobs were last laid for. */
    private contactsLaid: { version: number; leader: number; anglers: number } | null = null;
    /** The jetty's and the pier's arms' shade in the water's and the land's shaders: one set of uniforms, shared. */
    private readonly deckShade = deckShadeUniforms();

    /** The four stops of the sky lerp (§7), by name. */
    private readonly stops: Record<LakePaletteStop, LivePalette> = {
        day: livePalette(F.palettes.day),
        dusk: livePalette(F.palettes.dusk),
        night: livePalette(F.palettes.night),
        dawn: livePalette(F.palettes.dawn),
    };
    private readonly palette = livePalette(F.palettes.day);
    private night: number;
    private nightTarget: number;
    private twilight: LakeTwilight;
    private readonly textures: LakeTextures;
    private farBankMaterial: THREE.MeshLambertMaterial | null = null;
    /** The rim's colour and step, handed to the billboards each frame. */
    private readonly rim = { color: new THREE.Color(), step: new THREE.Vector2(0, 1) };
    private reducedMotion: boolean;

    private readonly pivot: THREE.Vector3;
    private readonly orbit: LakesideSceneOptions['camera'];
    private readonly look = new THREE.Vector3();

    private readonly sprites: PmdSpriteSheets;
    private leader: PmdBillboard | null = null;
    /** Everyone else who is fishing (doc 108 §4). */
    private readonly anglers: LakesideAnglers;
    /** The distant birds' one load: part of the lake the others' pictures wait for. */
    private readonly wildlife: Promise<void>;
    private armsUp = false;
    private readonly blocking = new THREE.Box3();
    /** Two distant instances share the one lazily loaded Wingull Hover atlas. */
    private readonly flyers: PmdBillboard[] = [];
    private readonly flyerAnchor = new THREE.Vector3();
    /** What every billboard here is drawn against; rebuilt (same camera, buffer size and tint objects) when reduced motion changes. */
    private spriteView: BillboardView;
    private readonly tackle: LakesideTackle;
    private reportedTacklePose: TacklePose;
    private readonly onTacklePose: ((pose: TacklePose) => void) | undefined;
    private readonly onDrawn: (() => void) | undefined;
    private readonly hand = new THREE.Vector3();
    /** The leader's role right now, and when a one-shot (the throw) gives way to Idle. */
    private leaderRole = 'Idle';
    private leaderRoleUntilMs = Infinity;
    /** The top of the leader's head over their feet, world units. */
    private leaderHead = 0;
    /** Loads one animation of the leader's, in their coat. */
    private leaderSheets: (role: string) => Promise<PmdAnimationSheet | undefined> = () => Promise.resolve(undefined);
    private leaderEmote: LakeEmote | null = null;
    private cheer: LeaderCheer | null = null;
    private catchBillboard: PmdBillboard | null = null;
    private catchSprite: THREE.Sprite | null = null;
    /** A Lantern Festival's lanterns in the sky, while its afterglow lasts (`setSkyLanterns`). */
    private skyLanterns: LakesideSkyLanterns | null = null;
    private catchHopUntilMs = 0;
    /** Bumped per catch shown, so a slow sheet cannot land on the next cast's jetty. */
    private catchToken = 0;

    private readonly startedAt = performance.now();
    /** The RAF time of the last drawn frame, for the bench's intervals. */
    private lastDrawMs: number | null = null;
    private disposed = false;
    /** Frame intervals (ms) while a `bench()` is open; null otherwise. */
    private benchFrames: number[] | null = null;

    constructor(canvas: HTMLCanvasElement, options: LakesideSceneOptions) {
        // Pixels in, pixels out (doc 44 §5.3), WITHOUT touching three's
        // global `ColorManagement.enabled`: that switch is the module's, so
        // turning it off here changed the camp's and the home room's colours
        // for the rest of the session. The lake does not need it. It only
        // gates `ColorManagement.convert`, and nothing the lake draws goes
        // through a conversion: the output space is linear (no encode), every
        // texture is `NoColorSpace` (no decode), and every authored colour is
        // `setRGB` in the working space (`color` below, the tackle's), which
        // stores the numbers as given whether management is on or off.
        // `lakeside-colour-management.spec.ts` holds both halves.
        this.reducedMotion = options.reducedMotion;
        this.orbit = options.camera;
        this.night = this.nightTarget = THREE.MathUtils.clamp(options.night, 0, 1);
        this.twilight = options.twilight;
        this.textures = paintLakeTextures(F.sceneryScatterSeed, options.season ? LAKE_SEASON_GRASS[options.season] : undefined);
        this.limits = options.limits ?? DEFAULT_GRAPHICS_LIMITS;
        this.frameCap.setFps(this.limits.fpsCap);

        this.camera = new THREE.PerspectiveCamera(F.cameraFovDeg, 1, F.cameraNear, F.cameraFar);
        this.stage = new ThreeStage<LakeWater>(canvas, {
            camera: this.camera,
            draw: (dt, nowMs) => this.draw(dt, nowMs),
            // A frame the cap says is early is neither drawn nor rendered; the next drawn one takes its seconds.
            frameDue: nowMs => this.frameCap.due(nowMs),
            onFrameError: error => (options.onFrameError ? options.onFrameError(error) : options.onContextLost?.()),
            onContextLost: () => options.onContextLost?.(),
            // The camp's rule: the preset's render scale over the device's
            // ratio under the player's cap (Settings → Video).
            pixelRatio: (dpr, _quality, size) => graphicsPixelRatio(this.settings, dpr, this.limits.devicePixelRatioCap, size),
            quality: 'full',
            createRenderer: options.createRenderer,
        });
        // The context exists from here: a throw while the lake is built
        // would leave the view no scene to dispose, so free it first, and
        // the models and the dressing if they were made.
        const built: { dispose(): void }[] = [];
        try {
            // The stage draws in sRGB; the lake is pixels in, pixels out (doc 44 §5.3, above).
            this.stage.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
            this.scene = this.stage.scene;
            // The row, once the context can say which GPU it runs on.
            const graphics = options.graphics;
            const choice = typeof graphics === 'function' ? graphics(webglGpuRenderer(this.stage.renderer)) : graphics;
            if (choice) {
                this.settings = choice.settings;
                this.detail = lakeGraphics(choice.settings, choice.preset);
            }
            // A tiered model is fetched at the preset's tier; `setGraphics` swaps it live.
            this.models = new PmdModelLibrary({
                ...options.models,
                tier: this.settings.modelTier,
                textureSupport: this.stage.renderer,
                resolveUrl: options.resolveAssetUrl,
            });
            built.push(this.models);

            this.sprites = new PmdSpriteSheets({ ...options.spriteSheets, resolveUrl: options.resolveAssetUrl, renderer: this.stage.renderer });
            this.spriteView = {
                camera: this.camera,
                viewportPx: new THREE.Vector2(1, 1),
                // The live palette's own Color: the billboard reads the tint as
                // the day/night blend moves it.
                tint: this.palette.spriteTint,
                worldPerTexel: F.worldPerTexel,
                rim: this.rim,
            };
            const anchor = new THREE.Vector3(...F.leaderAnchor);
            this.pivot = anchor.clone().add(new THREE.Vector3(0, F.cameraAim.pivotRise, 0));

            // ── sky ──
            this.skyUniforms = {
                uZenith: { value: new THREE.Color() },
                uHorizon: { value: new THREE.Color() },
                uFogColor: { value: new THREE.Color() },
                uLightDir: { value: new THREE.Vector3() },
                uLightColor: { value: new THREE.Color() },
                uDiscSize: { value: 0.001 },
                uGlow: { value: 0 },
                uNight: { value: 0 },
                uTwinkle: { value: this.reducedMotion ? 0 : 1 },
                uTime: { value: 0 },
            };
            this.sky = new THREE.Mesh(
                new THREE.SphereGeometry(400, 32, 16),
                new THREE.ShaderMaterial({
                    uniforms: this.skyUniforms,
                    vertexShader: SKY_VERTEX,
                    fragmentShader: SKY_FRAGMENT,
                    side: THREE.BackSide,
                    depthWrite: false,
                }),
            );
            this.sky.renderOrder = -1;
            this.sky.frustumCulled = false;
            this.scene.add(this.sky);

            // ── water ──
            const w = F.water;
            this.waterUniforms = {
                uTime: this.skyUniforms.uTime,
                uWaveAmp: { value: this.reducedMotion ? w.reducedMotionWaveAmp : w.waveAmp },
                uZenith: this.skyUniforms.uZenith,
                uHorizon: this.skyUniforms.uHorizon,
                uFogColor: this.skyUniforms.uFogColor,
                uLightDir: this.skyUniforms.uLightDir,
                uLightColor: this.skyUniforms.uLightColor,
                uDiscSize: this.skyUniforms.uDiscSize,
                uGlow: this.skyUniforms.uGlow,
                uBank: { value: new THREE.Color() },
                uTexels: { value: F.art.texelsPerUnit as number },
                uDeep: { value: new THREE.Color() },
                uShallow: { value: new THREE.Color() },
                uFoam: { value: new THREE.Color() },
                uShininess: { value: w.shininess },
                uSpecular: { value: w.specular as number },
                uSpecularFloor: { value: w.specularFresnelFloor },
                uSpecularMax: { value: w.specularMax },
                uRipple: { value: this.reducedMotion ? w.reducedMotionRippleStrength : w.rippleStrength },
                uFogNear: { value: 60 },
                uFogFar: { value: 190 },
                ...this.deckShade,
            };
            const water = new THREE.Mesh(
                waterGeometry(this.detail.waterSegments),
                new THREE.ShaderMaterial({
                    uniforms: this.waterUniforms,
                    vertexShader: WATER_VERTEX,
                    fragmentShader: WATER_FRAGMENT,
                    defines: this.detail.water === 'light' ? { LAKE_LIGHT: '' } : {},
                }),
            );
            water.position.set(0, 0, -140);
            this.water = water;
            this.scene.add(water);

            // ── land, lit (Lambert: the cheapest lit material three has) ──
            this.scene.add(this.hemi, this.sun);
            this.scene.fog = new THREE.Fog(0xffffff, 60, 190);
            this.scene.add(this.buildLand());
            const layout = lakeLayout();
            this.dressing = new LakesideDressing([...layout, ...lakeArmsLayout()], this.models, this.buildPlaceholders());
            built.unshift(this.dressing);
            this.scene.add(this.dressing.group);
            // Under the snow there is none to see.
            const tufts = options.season === 'winter' ? [] : lakeGrass(lakeSightLines(), layout);
            this.grass = new LakesideGrass(tufts, this.textures.grass.mean, this.reducedMotion);
            built.unshift(this.grass);
            this.scene.add(this.grass.group);
            this.contacts = new LakesideContacts();
            built.unshift(this.contacts);
            this.scene.add(this.contacts.group);
            this.buildFarBank();
            this.tackle = new LakesideTackle({ reducedMotion: this.reducedMotion });
            this.reportedTacklePose = this.tackle.pose;
            this.onTacklePose = options.onTacklePose;
            this.onDrawn = options.onDrawn;
            this.scene.add(this.tackle.group);

            this.anglers = new LakesideAnglers({
                ...options.spriteSheets,
                resolveUrl: options.resolveAssetUrl,
                renderer: this.stage.renderer,
                reducedMotion: this.reducedMotion,
                drawn: this.detail.pierDrawn,
            });
            built.unshift(this.anglers);
            this.scene.add(this.anglers.group);

            this.stage.setQuality(this.detail.water);
            this.applyScenery();
            this.applyPalette();
            this.placeCamera(START_POSE);
            this.wildlife = this.loadWildlife();
        } catch (error) {
            for (const part of built) part.dispose();
            this.stage.dispose();
            throw error;
        }
    }

    /**
     * Size the drawing buffer to `deviceWidth` x `deviceHeight` DEVICE
     * pixels (what the canvas really covers, pane zoom included); the pixel
     * ratio is the preset's under the player's cap (`graphicsPixelRatio`).
     */
    resize(deviceWidth: number, deviceHeight: number, devicePixelRatio: number): void {
        if (this.disposed || !this.stage.resize(deviceWidth, deviceHeight, devicePixelRatio)) return;
        this.camera.aspect = deviceWidth / deviceHeight;
        this.camera.updateProjectionMatrix();
        this.spriteView.viewportPx.copy(this.stage.viewport);
    }

    /**
     * Put `leader` on the end of the jetty, facing the water, idling. Loads
     * the `fishing` role set (never a full variant) through this scene's own
     * sheet registry. Resolves false when the lake closed first or the sheet
     * would not load — the lake stays up without its leader either way.
     */
    async showLeader(leader: LakesideLeader): Promise<boolean> {
        if (this.disposed) return false;
        const { dexId, ...coat } = leader;
        let billboard: PmdBillboard;
        let head: number;
        try {
            const sheet = await this.sprites.load(dexId, FISHING_ANIMATIONS, coat);
            if (this.disposed) return false;
            billboard = new PmdBillboard(sheet, { facing: LEADER_FACING, animation: 'Idle' });
            head = headOf(sheet);
            lakeBillboardLook(billboard.mesh);
        } catch (error) {
            if (!this.disposed) console.error('[Lakeside] leader sprite did not load', error);
            return false;
        }
        this.leader?.dispose();
        this.leader = billboard;
        this.leaderHead = head;
        this.leaderSheets = role => this.sprites.load(dexId, [role], coat).then(sheet => sheet.animations.get(role), () => undefined);
        billboard.setAnchor(new THREE.Vector3(...F.leaderAnchor));
        billboard.play(this.leaderRole, this.clock());
        this.scene.add(billboard.mesh);
        return true;
    }

    /**
     * Fishing moved to `phase` (an edge). The tackle redraws for it, and the
     * leader throws on the cast and stands through the bite and result.
     *
     * Only `landed` keeps a catch on the jetty: every other phase takes the
     * last one away and drops one still loading. Not `starting` alone: a cast
     * from a result goes `landed` → `idle` → `starting` → `wait` with nothing
     * drawn between, so the edge heard here can be `wait` (owner report
     * 2026-12-26: the old catch stood by the leader until the next one).
     */
    setReelPhase(phase: LakePhase): void {
        if (this.disposed) return;
        const now = this.clock();
        this.tackle.setPhase(phase, now);
        this.reportTacklePose();
        if (phase !== 'landed') {
            this.catchToken++;
            this.clearCatch();
        }
        this.setLeaderEmote(null);
        // One still waiting for the throw to end goes on after it.
        if (phase !== 'wait' || this.cheer?.untilMs != null) this.endCheer();
        if (phase === 'wait') this.playLeader('Throw', now, now + F.reel.castMs);
        else this.playLeader('Idle', now);
    }

    /**
     * Put what was caught in the air (doc 44 §2.5): a Pokémon leaps as its
     * own billboard playing `Hop`, an item as its icon; either lands on the
     * jetty beside the leader and stays there until the next cast. Resolves
     * false when there is nothing to draw, or a cast or the lake closing came
     * first — the splash has already happened either way.
     */
    async showCatch(caught: LakesideCatch): Promise<boolean> {
        if (this.disposed) return false;
        const token = ++this.catchToken;
        try {
            if (caught.kind === 'pokemon') {
                const sheet = await this.sprites.load(caught.dexId, FISHING_CATCH_ANIMATIONS, { shiny: caught.shiny, form: caught.form });
                if (this.disposed || token !== this.catchToken) return false;
                const billboard = new PmdBillboard(sheet, { facing: CATCH_FACING, animation: 'Idle' });
                lakeBillboardLook(billboard.mesh);
                this.clearCatch();
                this.catchBillboard = billboard;
                const now = this.clock();
                billboard.play('Hop', now);
                this.catchHopUntilMs = now + BALANCE.fish3dLeapMs;
                this.tackle.showCatch(
                    { kind: 'billboard', object: billboard.mesh, setAnchor: p => billboard.setAnchor(p) },
                    now,
                );
                return true;
            }
            const texture = await new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(caught.url);
            if (this.disposed || token !== this.catchToken) {
                texture.dispose();
                return false;
            }
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
            // In the lake's light, as the billboards are: the live palette's own Color, so the blend moves it.
            sprite.material.color = this.palette.spriteTint;
            const size = F.reel.itemSize;
            sprite.scale.set(size, size, 1);
            this.clearCatch();
            this.catchSprite = sprite;
            this.tackle.showCatch(
                { kind: 'billboard', object: sprite, setAnchor: p => sprite.position.set(p.x, p.y + size / 2, p.z) },
                this.clock(),
            );
            return true;
        } catch (error) {
            if (!this.disposed) console.error('[Lakeside] the catch could not be drawn', error);
            return false;
        }
    }

    /**
     * Head towards `night` (0..1) through `twilight`; fades over
     * `dayNightBlendMs` unless reduced. A new twilight lands at once — the
     * clock only swaps it at noon, when the blend is at day and it shows
     * nothing.
     */
    setNightTarget(night: number, twilight: LakeTwilight = this.twilight): void {
        this.nightTarget = THREE.MathUtils.clamp(night, 0, 1);
        if (twilight !== this.twilight) {
            this.twilight = twilight;
            this.applyPalette();
        }
    }

    /**
     * The in-game setting can change while the lake is open (§3.1): the
     * swell calms and the stars stop at once, the next day/night change
     * cuts, and a sprite's change of size snaps. The camera's half is `StageSetCamera.setReducedMotion`, the view's.
     */
    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
        this.skyUniforms.uTwinkle.value = on ? 0 : 1;
        this.tackle.setReducedMotion(on);
        this.waterUniforms.uWaveAmp.value = on ? F.water.reducedMotionWaveAmp : F.water.waveAmp;
        this.waterUniforms.uRipple.value = on ? F.water.reducedMotionRippleStrength : F.water.rippleStrength;
        this.grass.setReducedMotion(on);
        this.anglers.setReducedMotion(on);
    }

    /**
     * Settings → Video's row (#3531), applied live, `preset` naming it (null
     * for Custom): the water (`lakeGraphics`: Light at Low and on a
     * software rasterizer, one shader recompile on a change), the share of
     * the near shore's scenery drawn, the models' tier, the fog's reach, and
     * the pixel ratio (the row's render scale).
     */
    setGraphics(settings: GraphicsSettings, preset: GraphicsPreset | null): void {
        if (this.disposed) return;
        const tierChanged = settings.modelTier !== this.settings.modelTier;
        this.settings = settings;
        const detail = lakeGraphics(settings, preset);
        const before = this.detail;
        this.detail = detail;
        if (detail.water !== before.water || detail.waterSegments !== before.waterSegments) {
            this.water.geometry.dispose();
            this.water.geometry = waterGeometry(detail.waterSegments);
            this.water.material.defines = detail.water === 'light' ? { LAKE_LIGHT: '' } : {};
            this.water.material.needsUpdate = true;
        }
        this.applyScenery();
        if (tierChanged) {
            // Each model stays until its file at the new tier is in; then the old tier's files go.
            this.models.setTier(settings.modelTier);
            void this.dressing.reloadModels().then(() => {
                if (!this.disposed) this.models.releaseUnused(this.dressing.modelObjects());
            });
        }
        this.anglers.setDrawn(detail.pierDrawn);
        if (detail.fogFarMax !== before.fogFarMax) this.applyPalette();
        this.stage.setQuality(detail.water);
        this.stage.refit();
    }

    /** The caps beside the preset (Settings → Video, Advanced): the pixel ratio cap and the fps cap. */
    setLimits(limits: GraphicsLimits): void {
        if (this.disposed) return;
        this.limits = limits;
        this.frameCap.setFps(limits.fpsCap);
        this.stage.refit();
    }

    /** What the video settings draw now, for the probe. */
    graphicsState(): {
        readonly water: LakeWater;
        readonly waterSegments: number;
        /** Near-scenery pieces drawn: as models, placeholders, or a lake slot still waiting for its file. */
        readonly scenery: number;
        readonly dressing: LakeDressingCounts;
        readonly models: PmdModelLibraryStats;
        readonly fogFar: number;
        readonly renderScale: number;
        readonly limits: GraphicsLimits;
        readonly anglers: LakesideAnglersCounts;
    } {
        const dressing = this.dressing.counts();
        return {
            water: this.detail.water,
            waterSegments: this.detail.waterSegments,
            scenery: dressing.shown,
            dressing,
            models: this.models.stats(),
            fogFar: (this.scene.fog as THREE.Fog | null)?.far ?? 0,
            renderScale: this.settings.renderScale,
            limits: this.limits,
            anglers: this.anglers.counts(),
        };
    }

    /** Resolves once every model the dressing asked for has answered (loaded, or stays its placeholder): for the probe. */
    modelsSettled(): Promise<void> {
        return this.dressing.settled();
    }

    /** Start drawing (the stage's rAF loop). */
    start(): void {
        if (this.disposed) return;
        this.stage.start();
    }

    /** The GPU behind the lake, for Auto's first guess. */
    gpuRenderer(): string {
        return this.stage.gpuRenderer();
    }

    /**
     * Frame statistics over the next `ms` (doc 44 §9.2): the rate, the
     * interval spread, the buffer and the draw cost, over the frames drawn
     * (a frame the fps cap skipped is not one). Instrumentation only —
     * reached through `__pmdTestApi.lakeside` behind the debug-hooks gate.
     * Null when the lake closes first.
     */
    async bench(ms: number): Promise<LakeBench | null> {
        if (this.disposed) return null;
        const frames: number[] = [];
        this.benchFrames = frames;
        const from = performance.now();
        const stage = await this.stage.bench(ms);
        if (this.benchFrames === frames) this.benchFrames = null;
        if (!stage || this.disposed) return null;
        return summariseBench(frames, performance.now() - from, stage.bufferPx, stage.drawCalls, this.stage.renderer.info.render.triangles);
    }

    /**
     * The Lantern Festival's lanterns in the sky over the lake, on or off
     * (`lakeside-sky-lanterns.ts`): the view turns them on while a
     * festival's afterglow lasts (`festival-afterglow.ts`) and off when it
     * ends. Built on the first on, freed on the off.
     */
    setSkyLanterns(on: boolean): void {
        if (this.disposed || on === (this.skyLanterns !== null)) return;
        if (on) {
            this.skyLanterns = new LakesideSkyLanterns();
            this.scene.add(this.skyLanterns.group);
            this.skyLanterns.update(this.clock() / 1000, this.night, this.reducedMotion, this.stage.viewport.y, this.camera.fov);
        } else {
            this.skyLanterns?.dispose();
            this.skyLanterns = null;
        }
    }

    /**
     * The shared pier's two arms (doc 108 §3), up or down: their decks, their
     * shade, and the pads and the mooring post moved clear of them. The
     * camera is the view's and stays where it is.
     */
    setPierArms(up: boolean): void {
        if (this.disposed) return;
        this.armsUp = up;
        this.dressing.setArms(up);
        this.deckShade.uArmsRect.value.set(...(up ? lakeArmsRect() : NO_ARMS));
    }

    /** Who else is fishing (`PierService.anglers()`), as it stands now. */
    setAnglers(anglers: readonly PierAngler[]): void {
        if (!this.disposed) this.anglers.set(anglers, this.clock());
    }

    /**
     * Your own Pokémon is on the jetty, or never will be: once the rest of
     * the lake has answered too, the others' pictures may load.
     */
    async loadAnglers(): Promise<void> {
        await Promise.all([this.wildlife, this.dressing.settled()]);
        if (!this.disposed) this.anglers.open();
    }

    /** Are the festival's sky lanterns up? (A probe's and a spec's read.) */
    skyLanternsShown(): boolean {
        return this.skyLanterns !== null;
    }

    /**
     * Free the lake's side — every geometry, material and texture it built
     * — and then the stage: the renderer, and the context itself
     * (`forceContextLoss`), since iOS Safari caps live contexts and reclaims
     * abandoned ones late (doc 44 §8.3). Idempotent.
     */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        releaseSharedThreeObjects(this.stage.renderer, this.stage.scene);
        this.benchFrames = null;
        this.cheer = null;
        this.leader?.dispose();
        this.leader = null;
        for (const flyer of this.flyers) flyer.dispose();
        this.flyers.length = 0;
        this.clearCatch();
        this.skyLanterns?.dispose();
        this.skyLanterns = null;
        this.tackle.dispose();
        this.anglers.dispose();
        this.sprites.dispose();
        // The dressing's instances and placeholders, then the models' files.
        this.dressing.dispose();
        this.grass.dispose();
        this.contacts.dispose();
        this.models.dispose();
        for (const tex of Object.values(this.textures)) tex.texture.dispose();
        const geometries = new Set<THREE.BufferGeometry>();
        const materials = new Set<THREE.Material>();
        this.scene.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (mesh.geometry) geometries.add(mesh.geometry);
            const material = mesh.material;
            if (Array.isArray(material)) material.forEach(m => materials.add(m));
            else if (material) materials.add(material);
        });
        for (const g of geometries) g.dispose();
        for (const m of materials) {
            for (const value of Object.values(m)) {
                if (value instanceof THREE.Texture) value.dispose();
            }
            m.dispose();
        }
        this.stage.dispose();
    }

    /**
     * One drawn frame (the stage's `draw`, on a frame the fps cap let
     * through): `dtSec` since the last drawn frame, clamped to 0.1 s,
     * `nowMs` the RAF clock.
     */
    private draw(dtSec: number, nowMs: number): void {
        if (this.benchFrames && this.lastDrawMs !== null) this.benchFrames.push(nowMs - this.lastDrawMs);
        this.lastDrawMs = nowMs;
        const dtMs = dtSec * 1000;

        this.placeCamera(this.orbit?.step(dtSec) ?? START_POSE);

        if (this.night !== this.nightTarget) {
            this.night = stepNightBlend(
                this.night,
                this.nightTarget,
                dtMs,
                F.dayNightBlendMs,
                this.reducedMotion,
            );
            this.applyPalette();
        }

        const clock = nowMs - this.startedAt;
        if (clock >= this.leaderRoleUntilMs) this.playLeader('Idle', clock);
        if (this.catchBillboard && this.catchHopUntilMs > 0 && clock >= this.catchHopUntilMs) {
            this.catchHopUntilMs = 0;
            this.catchBillboard.play('Idle', clock);
        }
        this.stepCheer(clock);
        if (this.leader && this.leaderEmote && this.leaderRole === 'Idle') {
            const { leader, leaderEmote: { role } } = this;
            showLakeEmote(this.leaderEmote, leader, clock, () => leader.play(role, clock, { once: pmdRolePlaysOnce(role) }));
        }
        this.aimRim();
        this.leader?.update(clock, this.spriteView);
        for (let i = 0; i < this.flyers.length; i++) {
            const flyer = this.flyers[i];
            const pose = lakesideFlyerPose(i, clock, this.reducedMotion);
            flyer.facing.x = pose.facing.x;
            flyer.facing.z = pose.facing.z;
            flyer.setAnchor(this.flyerAnchor.set(pose.x, pose.y, pose.z));
            flyer.update(this.reducedMotion ? 0 : clock, this.spriteView);
        }
        const hand =
            this.leader?.handWorld(this.camera, this.hand) ??
            this.hand.set(...F.leaderAnchor).add(HAND_FALLBACK);
        this.tackle.update(clock, hand, this.waterUniforms.uWaveAmp.value);
        this.reportTacklePose();
        this.anglers.update(clock, this.spriteView, this.waterUniforms.uWaveAmp.value);
        this.layContacts();
        this.catchBillboard?.update(clock, this.spriteView);
        this.keepLeaderInSight();
        this.skyLanterns?.update(clock / 1000, this.night, this.reducedMotion, this.stage.viewport.y, this.camera.fov);
        this.skyUniforms.uTime.value = clock / 1000;
        this.grass.step(clock / 1000);
        this.onDrawn?.();
    }

    /**
     * Everybody in the picture, by who they are (`CHAT_SELF`, or an angler's
     * arrival), with the top of their head as this frame draws it: shares of
     * the canvas from its top left. One whose head is past a side edge is left
     * out: a label there would hang over somebody else.
     */
    eachHead(visit: (id: string, x: number, y: number) => void): void {
        const show = (id: string, top: THREE.Vector3): void => {
            top.project(this.camera);
            if (top.z < 1 && Math.abs(top.x) <= 1) visit(id, (top.x + 1) / 2, (1 - top.y) / 2);
        };
        if (this.leader) {
            const up = this.look.setFromMatrixColumn(this.camera.matrixWorld, 1);
            const top = this.hand.set(...F.leaderAnchor).addScaledVector(up, this.leaderHead);
            // Your own "!" stays in sight under a bubble.
            const mark = this.tackle.markTop;
            if (mark !== null) top.y = Math.max(top.y, mark);
            show(CHAT_SELF, top);
        }
        this.anglers.eachHead(this.camera, show);
    }

    /** The body an emote of `id`'s plays on (as `eachHead` names them), or null while they have none here. */
    emoteDriver(id: string): EmoteDriverLike | null {
        if (id !== CHAT_SELF) return this.anglers.emoteDriver(id);
        const find = () => {
            const billboard = this.leader;
            return billboard && { billboard, load: this.leaderSheets, set: (emote: LakeEmote | null) => this.setLeaderEmote(emote) };
        };
        return find() && lakeEmoteDriver(find);
    }

    /**
     * Your Pokémon cheers for the angler at `place` (doc 108 §4): it turns to
     * them, hops once and faces the lake again; under reduced motion it only
     * turns. It waits for a throw to end, and any other phase of your line
     * ends it.
     */
    cheerFor(place: PierPlace | null): void {
        if (this.disposed || !this.leader) return;
        this.endCheer();
        const feet = place && pierFeet(place);
        const [x, , z] = F.leaderAnchor;
        this.cheer = { towards: feet && { x: feet.x - x, z: feet.z - z }, hop: null, untilMs: null };
    }

    private stepCheer(nowMs: number): void {
        const { cheer, leader } = this;
        if (!cheer || !leader || this.leaderRole !== 'Idle') return;
        if (cheer.untilMs === null) {
            cheer.untilMs = nowMs + F.pier.cheerTurnMs;
            if (cheer.towards) leader.facing = { ...cheer.towards };
            if (!this.reducedMotion) void this.hopFor(cheer, leader);
        } else if (nowMs >= cheer.untilMs) {
            this.endCheer();
        }
    }

    /** The first hop of a visit waits for its sheet; one that comes after the turn is over is not shown. */
    private async hopFor(cheer: LeaderCheer, leader: PmdBillboard): Promise<void> {
        const sheet = leader.hasRole(CHEER_ROLE) ? undefined : await this.leaderSheets(CHEER_ROLE);
        if (this.cheer !== cheer) return;
        if (sheet) leader.adopt(CHEER_ROLE, sheet);
        if (!leader.hasRole(CHEER_ROLE)) return;
        cheer.hop = { role: CHEER_ROLE, loop: false, on: null };
        cheer.untilMs = this.clock() + F.pier.cheerTurnMs;
        this.setLeaderEmote(cheer.hop);
    }

    private endCheer(): void {
        const { cheer, leader } = this;
        if (!cheer) return;
        this.cheer = null;
        if (leader) leader.facing = { ...LEADER_FACING };
        // An emote of your own since then plays on.
        if (cheer.hop && this.leaderEmote === cheer.hop) this.setLeaderEmote(null);
    }

    private setLeaderEmote(emote: LakeEmote | null): void {
        if (this.leaderEmote && !emote) this.leader?.play(this.leaderRole, this.clock());
        this.leaderEmote = emote;
    }

    /** Load one approved small atlas, then reuse it for two distant flybys. */
    private async loadWildlife(): Promise<void> {
        try {
            const sheet = await this.sprites.load(LAKESIDE_FLYER_DEX_ID, LAKE_FLYER_ANIMATIONS);
            if (this.disposed) return;
            for (let i = 0; i < LAKESIDE_FLYER_COUNT; i++) {
                const pose = lakesideFlyerPose(i, 0, this.reducedMotion);
                const flyer = new PmdBillboard(sheet, { facing: pose.facing, animation: 'Hover' });
                lakeBillboardLook(flyer.mesh);
                flyer.setAnchor(this.flyerAnchor.set(pose.x, pose.y, pose.z));
                this.flyers.push(flyer);
                this.scene.add(flyer.mesh);
            }
        } catch (error) {
            if (!this.disposed) console.error('[Lakeside] background sprite did not load', error);
        }
    }

    /**
     * Lay the contact blobs again when what stands changed: a piece shown,
     * hidden or swapped for its model (the dressing's `version`), the
     * leader arriving on the deck, or another angler coming or going.
     */
    private layContacts(): void {
        const version = this.dressing.version;
        const leader = this.leader?.shadowWidth() ?? 0;
        const anglers = this.anglers.version;
        const laid = this.contactsLaid;
        if (laid && laid.version === version && laid.leader === leader && laid.anglers === anglers) return;
        this.contactsLaid = { version, leader, anglers };
        const footprints: LakeFootprint[] = this.dressing.footprints();
        if (leader) {
            const [x, y, z] = F.leaderAnchor;
            footprints.push({ x, y, z, w: leader, d: leader * F.contact.leader.depthShare, yaw: 0, onDeck: true, actor: true });
        }
        footprints.push(...this.anglers.footprints());
        this.contacts.set(lakeContactBlobs(footprints));
    }

    /**
     * Draw the leader, and the catch beside them, over whatever of the pier
     * stands between them and the lens: at the far camera stop a post of the
     * right arm crossed their feet, and a very large neighbor could stand in
     * front of them. With nothing there, and always without the arms, both
     * sort where they stand.
     */
    private keepLeaderInSight(): void {
        const leader = this.leader;
        if (!leader) return;
        const [x, , z] = F.leaderAnchor;
        const lens = this.camera.position;
        const box = this.blocking.makeEmpty();
        if (this.armsUp) {
            const { left, right } = leader.drawnHalfWidths();
            const half = Math.max(left, right);
            for (const post of ARM_POSTS) {
                if (!standsBefore(lens, { x, z }, half, post)) continue;
                box.expandByPoint(this.look.set(post.x - post.r, post.y0, post.z - post.r));
                box.expandByPoint(this.look.set(post.x + post.r, post.y1, post.z + post.r));
            }
            this.anglers.eachBody((feet, r) => {
                if (!standsBefore(lens, { x, z }, half, { x: feet.x, z: feet.z, r })) return;
                // Their card's one depth: their feet, nudged towards the lens.
                const at = this.look.set(feet.x, feet.y, feet.z);
                box.expandByPoint(at.lerp(lens, PMD_BILLBOARD_DEPTH_NUDGE / at.distanceTo(lens)));
            });
        }
        leader.clearDepthOf(box.isEmpty() ? null : box, this.camera);
        this.catchBillboard?.sortNearer(leader.depthNudge);
        if (this.catchSprite) this.catchSprite.material.depthTest = box.isEmpty();
    }

    private reportTacklePose(): void {
        const pose = this.tackle.pose;
        if (pose === this.reportedTacklePose) return;
        this.reportedTacklePose = pose;
        this.onTacklePose?.(pose);
    }

    /** The scene's clock: the billboards', the tackle's and the water's (ms). */
    private clock(): number {
        return performance.now() - this.startedAt;
    }

    private playLeader(role: string, nowMs: number, untilMs = Infinity): void {
        this.leaderRoleUntilMs = untilMs;
        if (role === this.leaderRole) return;
        this.leaderRole = role;
        this.leader?.play(role, nowMs);
    }

    private clearCatch(): void {
        this.catchBillboard?.dispose();
        this.catchBillboard = null;
        if (this.catchSprite) {
            this.catchSprite.removeFromParent();
            this.catchSprite.material.map?.dispose();
            this.catchSprite.material.dispose();
            this.catchSprite = null;
        }
        this.catchHopUntilMs = 0;
    }

    private placeCamera(pose: Readonly<OrbitPose>): void {
        const o = F.cameraAim;
        const cam = orbitPosition(pose, this.pivot, this.camera.position);
        cam.y = Math.max(cam.y, o.minCameraY);
        // Aim a little past and above the pivot along the same heading, so
        // the leader sits in the lower third with the lake and sky above —
        // and the heading, which picks the sprite's row (F3D-2), is unchanged.
        this.look
            .set(this.pivot.x - cam.x, 0, this.pivot.z - cam.z)
            .normalize()
            .multiplyScalar(o.lookAhead)
            .add(this.pivot);
        this.look.y += o.lookRise;
        this.camera.lookAt(this.look);
        this.sky.position.copy(cam);
    }

    /**
     * Point the rim at the sun or moon as this frame's camera sees it
     * (§5.4): the light's direction on screen, snapped to a texel step, and
     * full strength only when the light is behind the sprite.
     */
    private aimRim(): void {
        const p = this.palette;
        aimBillboardRim(this.rim, p.lightDir, this.camera, p.rim, p.rimStrength);
    }

    /**
     * Draw the row's share of the near shore's scenery: the first instances
     * of each scattered mesh. The scatter is seeded and in no order, so a
     * smaller share is the same shore, thinned evenly, not one end of it.
     */
    private applyScenery(): void {
        const share = this.detail.sceneryShare;
        this.dressing.applyShare(full => lakeSceneryCount(full, share));
        this.grass.applyGraphics(this.settings);
    }

    private applyPalette(): void {
        const p = this.palette;
        const leg = lakePaletteLeg(this.night, this.twilight);
        lerpPalette(this.stops[leg.from], this.stops[leg.to], leg.t, p);
        const sky = this.skyUniforms;
        sky.uZenith.value.copy(p.zenith);
        sky.uHorizon.value.copy(p.horizon);
        sky.uFogColor.value.copy(p.horizon);
        sky.uLightDir.value.copy(p.lightDir);
        sky.uLightColor.value.copy(p.lightColor);
        sky.uDiscSize.value = p.discSize;
        sky.uGlow.value = p.sunGlow;
        sky.uNight.value = lakeStarWeight(this.night);
        const water = this.waterUniforms;
        water.uDeep.value.copy(p.deep);
        water.uShallow.value.copy(p.shallow);
        water.uFoam.value.copy(p.foam);
        water.uSpecular.value = p.specular;
        water.uBank.value.copy(p.bankReflection);
        this.farBankMaterial?.color.copy(p.farBank);
        const fog = this.scene.fog as THREE.Fog;
        fog.color.copy(p.horizon);
        // The preset's draw distance bounds how far out the air stays clear.
        const range = lakeFogRange(p.fogNear, p.fogFar, this.detail.fogFarMax);
        fog.near = water.uFogNear.value = range.near;
        fog.far = water.uFogFar.value = range.far;
        this.hemi.color.copy(p.hemiSky);
        this.hemi.groundColor.copy(p.hemiGround);
        this.hemi.intensity = p.hemiIntensity * Math.PI;
        this.sun.color.copy(p.lightColor);
        this.sun.intensity = p.sunIntensity * Math.PI;
        this.sun.position.copy(p.lightDir).multiplyScalar(100);
    }

    /**
     * The beach and the grass behind it: one mesh, two pixel textures. Each
     * vertex carries which ground it is (`aLand`: 0 wet sand, 1 sand, 2
     * grass, by height), and the fragment picks the texture per TEXEL with a
     * hashed jitter, so the sand/grass edge breaks on the pixel grid the way
     * a PMD tile edge does instead of smearing across a quad. Vertex colour
     * only darkens the ground inland, for depth.
     */
    private buildLand(): THREE.Mesh {
        const { grass, sand } = this.textures;
        const geo = new THREE.PlaneGeometry(240, 90, 120, 45);
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, 0, 40);
        const pos = geo.attributes['position'] as THREE.BufferAttribute;
        const uv = geo.attributes['uv'] as THREE.BufferAttribute;
        const colors: number[] = [];
        const kinds: number[] = [];
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const y = landHeight(x, z);
            pos.setY(i, y);
            uv.setXY(i, (x * F.art.texelsPerUnit) / grass.width, (-z * F.art.texelsPerUnit) / grass.height);
            kinds.push(y < 0.1 ? 0 : y < 0.32 ? 1 : 2);
            const shade = 1 - 0.28 * THREE.MathUtils.smoothstep(z - shoreZ(x), 8, 40);
            colors.push(shade, shade, shade);
        }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.setAttribute('aLand', new THREE.Float32BufferAttribute(kinds, 1));
        geo.computeVertexNormals();
        const material = new THREE.MeshLambertMaterial({ vertexColors: true, map: grass.texture });
        const uniforms = {
            uSandMap: { value: sand.texture },
            uSandMean: { value: sand.mean },
            uGrassMean: { value: grass.mean },
            uLandTexels: { value: new THREE.Vector2(grass.width, grass.height) },
            ...this.deckShade,
        };
        material.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nattribute float aLand;\nvarying float vLand;\nvarying vec2 vLandXz;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = aLand;\nvLandXz = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;');
            shader.fragmentShader = shader.fragmentShader
                .replace(
                    '#include <common>',
                    [
                        '#include <common>',
                        'varying float vLand;',
                        'uniform sampler2D uSandMap;',
                        'uniform vec3 uSandMean;',
                        'uniform vec3 uGrassMean;',
                        'uniform vec2 uLandTexels;',
                        'varying vec2 vLandXz;',
                        DECK_SHADE_GLSL,
                    ].join('\n'),
                )
                .replace(
                    '#include <map_fragment>',
                    /* glsl */ `
    vec2 landCell = floor( vMapUv * uLandTexels );
    float landJitter = fract( sin( dot( landCell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5;
    float landKind = vLand + landJitter * 0.7;
    vec3 sandC = texture2D( uSandMap, vMapUv ).rgb;
    vec3 grassC = texture2D( map, vMapUv ).rgb;
    const vec3 WET = vec3( 0.66, 0.66, 0.74 );
    vec3 texC = landKind < 0.5 ? sandC * WET : ( landKind < 1.5 ? sandC : grassC );
    vec3 meanC = vLand < 0.5 ? uSandMean * WET : ( vLand < 1.5 ? uSandMean : uGrassMean );
    texC = mix( texC, meanC, smoothstep( ${F.art.detailFadeNear.toFixed(1)}, ${F.art.detailFadeFar.toFixed(1)}, length( vViewPosition ) ) );
    diffuseColor.rgb *= texC;
    // The jetty's foot on the beach: the deck's shade, as on the water beside it.
    diffuseColor.rgb *= 1.0 - deckShade( vLandXz );
`,
                );
        };
        material.customProgramCacheKey = () => 'lake-land';
        return new THREE.Mesh(geo, material);
    }

    /**
     * The procedural pieces the dressing's slots stand until their models
     * are in (doc 44 §13), each built as it always was, at its own size, so
     * the lake looks as it did while a file is missing: the jetty
     * (`lake_jetty`), the reed clump (both reed slots), the three rocks
     * (`lake_pebbles`) and the three trees (one conifer slot a size). Each is
     * built at its piece's origin; the dressing draws it once per piece.
     */
    private buildPlaceholders(): LakePlaceholders {
        const { planks, bark, reeds, rock, leaves } = this.textures;
        const d = F.dressing;
        const placeholders: Record<string, THREE.Object3D> = { jetty: this.buildJetty(planks, bark) };

        // A reed clump: two crossed, alpha-tested cards, one draw.
        const card = new THREE.PlaneGeometry(1, 2);
        card.translate(0, 1, 0);
        const crossed = card.clone().rotateY(Math.PI / 2);
        const clumpGeo = mergeCards([card, crossed]);
        card.dispose();
        crossed.dispose();
        placeholders['reeds'] = new THREE.Mesh(clumpGeo, pixelLambert(reeds, { alphaTest: 0.5, side: THREE.DoubleSide }));

        // Three rock sizes, never scaled, so every rock keeps 16 texels to the unit.
        const rockMat = pixelLambert(rock, { flatShading: true });
        d.rockSizes.forEach((size, k) => {
            const geo = new THREE.IcosahedronGeometry(size, 0);
            geo.scale(1, 0.6, 1);
            worldBoxUv(geo, rock);
            placeholders[`rock:${k}`] = new THREE.Mesh(geo, rockMat);
        });

        // Pixel-textured crowns and trunks in three fixed sizes (never scaled,
        // so the texel density holds), standing on the piece's ground.
        const crownMat = pixelLambert(leaves, { flatShading: true });
        const trunkMat = pixelLambert(bark);
        d.treeSizes.forEach((s, k) => {
            const crownGeo = new THREE.ConeGeometry(1.1 * s, 3.2 * s, 7);
            worldBoxUv(crownGeo, leaves);
            const trunkGeo = new THREE.CylinderGeometry(0.16 * s, 0.2 * s, s, 5);
            worldBoxUv(trunkGeo, bark);
            const tree = new THREE.Group();
            const crown = new THREE.Mesh(crownGeo, crownMat);
            crown.position.y = 2.6 * s;
            const trunk = new THREE.Mesh(trunkGeo, trunkMat);
            trunk.position.y = 0.5 * s;
            tree.add(crown, trunk);
            placeholders[`tree:${k}`] = tree;
        });
        return placeholders;
    }

    /**
     * The deck the leader stands at the end of: cross-laid planks on two
     * stringers, three pairs of posts, all textured in the same wood ramp,
     * laid out in the world as it always was and shifted onto the jetty
     * slot's piece (`lake_jetty` in `FISHING_3D.dressing.props`).
     */
    private buildJetty(planks: LakeTextures['planks'], bark: LakeTextures['bark']): THREE.Object3D {
        const deckMat = pixelLambert(planks);
        const woodMat = pixelLambert(bark);
        const jetty = new THREE.Group();
        const deckGeo = new THREE.BoxGeometry(1.6, 0.12, 7.5);
        deckGeo.translate(0, 0.39, 0.25);
        // Offset so the deck's left edge is the texture's first column: the
        // nails land near both edges rather than down the middle.
        worldBoxUv(deckGeo, planks, { x: 0.8 });
        jetty.add(new THREE.Mesh(deckGeo, deckMat));
        for (const x of [-0.7, 0.7]) {
            const stringer = new THREE.BoxGeometry(0.12, 0.16, 7.4);
            stringer.translate(x, 0.25, 0.25);
            worldBoxUv(stringer, bark);
            jetty.add(new THREE.Mesh(stringer, woodMat));
        }
        for (const z of [-3.4, -1, 1.4]) {
            for (const x of [-0.72, 0.72]) {
                const post = new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6);
                post.translate(x, -0.35, z);
                worldBoxUv(post, bark);
                jetty.add(new THREE.Mesh(post, woodMat));
            }
        }
        // The pieces are world-placed (their texels line up across the deck);
        // the jetty's piece puts them back where they were.
        const piece = lakeProps().find(p => p.slot === 'lake_jetty');
        if (piece) for (const part of jetty.children) part.position.set(-piece.x, -piece.y, -piece.z);
        return jetty;
    }

    /**
     * The far bank (D2's fogged low-poly half): a flat-shaded strip of shore
     * rising out of the water, a treeline of cones along its crest, and the
     * hills behind. One material, tinted per palette (`farBank`), so the
     * whole bank turns violet at dusk and slate at night; the fog does the
     * rest. No textures out here — they would only crawl.
     *
     * All three stand on arcs round the leader (`farBankArc`), so the shore
     * is one distance off in every direction the camera looks, and its fog
     * is measured as the water's is, straight-line from the camera
     * (`radialFog`): the haze is the same on both halves of the frame.
     */
    private buildFarBank(): void {
        const rand = mulberry32(F.sceneryScatterSeed + 2);
        const a = F.art;
        const mat = new THREE.MeshLambertMaterial({ color: color(F.palettes.day.farBank), flatShading: true });
        radialFog(mat);
        this.farBankMaterial = mat;
        const [cx, , cz] = F.leaderAnchor;
        const at = new THREE.Vector3();

        // Ring segments run round the arc, rings run outwards: 60 units deep.
        const half = a.farBankHalfArc;
        const bank = new THREE.RingGeometry(a.farShoreRadius, a.farShoreRadius + 60, 96, 6, Math.PI / 2 - half, 2 * half);
        bank.rotateX(-Math.PI / 2);
        bank.translate(cx, 0, cz);
        const pos = bank.attributes['position'] as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
            const dx = pos.getX(i) - cx;
            const dz = pos.getZ(i) - cz;
            const back = Math.hypot(dx, dz) - a.farShoreRadius;
            // The swell along the crest, by distance round the arc (as it was along x).
            const along = Math.atan2(dx, -dz) * a.farShoreRadius;
            pos.setY(i, -0.6 + Math.min(back, 12) * 0.22 + 0.6 * Math.sin(along * 0.11) + rand() * 0.5);
        }
        bank.deleteAttribute('normal');
        bank.computeVertexNormals();
        this.scene.add(new THREE.Mesh(bank, mat));

        const treeGeo = new THREE.ConeGeometry(1.6, 6, 5);
        const trees = new THREE.InstancedMesh(treeGeo, mat, a.farTreeCount);
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        for (let i = 0; i < a.farTreeCount; i++) {
            const angle = farBankArc(i / a.farTreeCount, half) + (rand() - 0.5) * (4 / a.farShoreRadius);
            const r = a.farShoreRadius + 4 + rand() * 12;
            const s = 0.7 + rand() * 0.9;
            scale.set(s, s * (0.8 + rand() * 0.6), s);
            arcPoint(angle, r, at);
            m.compose(at.set(at.x, 1.4 + 3 * scale.y, at.z), q, scale);
            trees.setMatrixAt(i, m);
        }
        this.scene.add(trees);

        const [nearHill, farHill] = a.farHillRadius;
        for (let i = 0; i < F.hillCount; i++) {
            const r = 25 + rand() * 30;
            const hill = new THREE.Mesh(new THREE.ConeGeometry(r, 14 + rand() * 24, 7), mat);
            const angle = farBankArc((i + rand() * 0.4) / F.hillCount, half);
            arcPoint(angle, nearHill + rand() * (farHill - nearHill), at);
            hill.position.set(at.x, 2, at.z);
            this.scene.add(hill);
        }
    }
}

/** The arms' posts, which stand over their decks. */
const ARM_POSTS = lakeArmPosts();

/** Where the arms' shade is while there are none: a point far off the lake, which shades nothing on it. */
const NO_ARMS = [1e4, 1e4, 1e4, 1e4] as const;

/** The decks' shade's uniforms (`DECK_SHADE_GLSL`), from `FISHING_3D.contact.deckShade`, the arms down. */
function deckShadeUniforms(): { uDeckRect: { value: THREE.Vector4 }; uArmsRect: { value: THREE.Vector4 }; uDeckShade: { value: THREE.Vector2 } } {
    const { deck, margin, strength } = F.contact.deckShade;
    return {
        uDeckRect: { value: new THREE.Vector4(deck.x - deck.w / 2, deck.z - deck.d / 2, deck.x + deck.w / 2, deck.z + deck.d / 2) },
        uArmsRect: { value: new THREE.Vector4(...NO_ARMS) },
        uDeckShade: { value: new THREE.Vector2(margin, strength) },
    };
}

/**
 * Where `share` (0..1, left to right) of the way round the far bank's arc
 * is, as an angle off straight out over the lake (-z): -`half` at the left
 * end, +`half` at the right.
 */
export function farBankArc(share: number, half: number): number {
    return (share * 2 - 1) * half;
}

/** The point `r` world units off the leader at `angle` off straight out (-z), +x to the right. */
export function arcPoint(angle: number, r: number, out: THREE.Vector3): THREE.Vector3 {
    const [cx, , cz] = F.leaderAnchor;
    return out.set(cx + r * Math.sin(angle), 0, cz - r * Math.cos(angle));
}

/**
 * Fog `material` by its straight-line distance from the camera, as the
 * water's shader does, instead of three's view depth (`-mvPosition.z`).
 * View depth is shorter than the distance off the frame's centre line, so a
 * bank at one distance would clear towards both edges and stop matching the
 * water fogged in front of it.
 */
export function radialFog(material: THREE.Material): void {
    const before = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        shader.vertexShader = shader.vertexShader.replace(
            '#include <fog_vertex>',
            '#ifdef USE_FOG\n\tvFogDepth = length( mvPosition.xyz );\n#endif',
        );
    };
    material.customProgramCacheKey = () => 'lake-radial-fog';
}

/** Two or more non-indexed cards as one geometry: a reed clump is one draw. */
function mergeCards(cards: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
    const parts = cards.map(c => (c.index ? c.toNonIndexed() : c));
    const merged = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv'] as const) {
        const arrays = parts.map(p => (p.attributes[name] as THREE.BufferAttribute).array as Float32Array);
        const out = new Float32Array(arrays.reduce((n, arr) => n + arr.length, 0));
        let offset = 0;
        for (const arr of arrays) {
            out.set(arr, offset);
            offset += arr.length;
        }
        merged.setAttribute(name, new THREE.BufferAttribute(out, name === 'uv' ? 2 : 3));
    }
    for (const p of parts) if (!cards.includes(p)) p.dispose();
    return merged;
}
