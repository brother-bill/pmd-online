import * as THREE from 'three';

import { HOME_3D, type Home3dQuality } from '../../../../shared/config/home-3d.config';
import { ambientAtHour, homeStyleAmbient } from '../../../../shared/config/home/home-style.config';
import { PMD_GOLD } from '../../../../shared/config/ui-colours.config';
import {
    DEFAULT_GRAPHICS_LIMITS,
    graphicsPixelRatio,
    graphicsPreset,
    webglGpuRenderer,
    type GraphicsLimits,
    type GraphicsSettings,
} from '../../../../shared/lib/graphics/graphics-settings';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { collectLights } from '../../../../shared/lib/three/card-lighting';
import type { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
import type * as ObjectOutlineChunk from '../../../../shared/lib/three/object-outline-rings';
import { nearFor, placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { PmdActorBillboards } from '../../../../shared/lib/three/pmd-actor-billboards';
import type { PmdActorSunShadows } from '../../../../shared/lib/three/pmd-actor-sun-shadows';
import { PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';
import type { OrbitPose } from '../../../../shared/lib/three/pmd-orbit-camera';
import { PmdSpriteSheets, type PmdAnimationSheet } from '../../../../shared/lib/three/pmd-sprite-sheets';
import { releaseSharedThreeObjects } from '../../../../shared/lib/three/shared-three-objects';
import type { StageGradeValue } from '../../../../shared/lib/three/stage-grade';
import { blendStageGrade, StageLightRig, type StageBlend } from '../../../../shared/lib/three/stage-look';
import type { StagePost } from '../../../../shared/lib/three/stage-post';
import type * as StagePostChunk from '../../../../shared/lib/three/stage-post';
import { StaticShadows } from '../../../../shared/lib/three/static-shadows';
import { createStageRenderer, ThreeStage } from '../../../../shared/lib/three/three-stage';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import type { Home3dRoomFrame } from '../../services/home-3d-frame';
import { home3dActorInsideWalls, home3dActors, home3dRoomBodyWidth, type Home3dActor } from '../shared/home-3d-actors';
import { home3dShell, type Home3dShell } from '../shared/home-3d-layout';

export interface Home3dSceneOptions {
    readonly resolveAssetUrl: (relative: string) => string;
    readonly camera: {
        /** The pose for this frame. */
        step(dtSec: number): Readonly<OrbitPose>;
        /** Where on the floor the lens looks, read after `step`. */
        targetX(): number;
        targetZ(): number;
    };
    readonly onContextLost: () => void;
    /**
     * A frame threw. The loop has already stopped (no next frame is asked
     * for), so the owner reports it and takes the same way out as a lost
     * context; called once.
     */
    readonly onFrameError: (error: unknown) => void;
    readonly reducedMotion?: boolean;
    /** Who is in the room (walker, ghosts, residents): asked for once per drawn frame. */
    readonly frame?: () => Home3dRoomFrame | null;
    /**
     * The town lighting's tint for now (`LightingFrame.tint`), how far into
     * the night it is, and how far into the dusk. Absent: noon.
     */
    readonly outdoorLight?: () => { readonly tint: number; readonly nightStrength: number; readonly duskMix: number };
    /**
     * Settings → Video's row (`GraphicsSettingsService.settings`), or a
     * function of the GPU string the new context tells that returns it, so
     * Auto can guess from the real GPU before the first frame (the camp's
     * way). `setGraphics` moves it live. Absent, High.
     */
    readonly graphics?: GraphicsSettings | ((gpu: string) => GraphicsSettings);
    /** The caps beside the preset; only the pixel ratio cap reaches the room. */
    readonly limits?: GraphicsLimits;
    /**
     * The hover outline's chunk (`object-outline-rings.ts`, its hull and
     * ring shaders): asked for once, at the room's first draw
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
    /** Smooth the models' edges at every preset. */
    readonly smoothEdges?: boolean;
}

/** What lights the room, for a set that is lit its own way. */
export interface Home3dLights {
    readonly fill: THREE.HemisphereLight;
    readonly key: THREE.DirectionalLight;
}

/**
 * The set the scene draws (`Home3dScene.dress`): a furnished room with its
 * own walls, floor and lamps (`PackSet`). The scene's lights, shadow map,
 * post chain and Pokémon light and people it. Its owner builds it and
 * disposes it.
 */
export interface Home3dDressing {
    readonly group: THREE.Object3D;
    /** How many times `HOME_3D.worldPerTexel` its Pokémon are drawn at, for a set built to another scale. */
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
    /** What stands behind it, in place of `HOME_3D.fallback.background`. */
    readonly backdrop?: THREE.Color;
    /** Relight the room's lights its own way, after each reading of the hour. */
    light?(lights: Home3dLights): void;
    /** Its own curve and exposure, before each draw. */
    tone?(renderer: THREE.WebGLRenderer): void;
}

/** A body no lamp of the set reaches. */
const WHITE = new THREE.Color(0xffffff);

/** The clock's answer when there is none: noon, white. */
const NOON = { tint: 0xffffff, nightStrength: 0, duskMix: 0 } as const;

/** The one light row the rooms stand on (`HOME_3D.lighting.indoor`): a set leans it its own way. */
type Home3dLightRow = 'indoor';
const INDOOR: StageBlend<Home3dLightRow> = { indoor: 1 };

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
 * `HOME_3D.lighting.indoor`, the key's shadow softness, no fog (the room's
 * own box is fitted by `home3dKeyShadowFrame`). Added to `scene`.
 */
export function home3dLightRig(scene: THREE.Scene): StageLightRig<Home3dLightRow> {
    const { indoor, shadow } = HOME_3D.lighting;
    return new StageLightRig(scene, { indoor }, { order: ['indoor'], initial: INDOOR, shadow });
}

/**
 * Does this setting draw the room through the post chain (`stage-post.ts`)?
 * Wherever it wants AO: High and Ultra, or a Custom row with AO on, where
 * bloom then follows its own switch. Medium wants bloom alone, and the room
 * at Medium stays drawn straight, as Low and the software row are: a 4x MSAA
 * half-float target is not paid for bloom alone. None of them downloads the
 * chain.
 */
export function home3dPostWanted(settings: Pick<GraphicsSettings, 'ambientOcclusion' | 'bloom'>): boolean {
    return settings.ambientOcclusion;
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

/** The hour on a room's light (`HOME_3D.lighting.hour`): for the key and the fill. */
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

/** Where the key light stands and the box its shadow map covers, for one room. */
export interface Home3dKeyShadowFrame {
    /** The point the key aims at: the middle of the room's box. */
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
    /** How far from it the key stands, whichever way a set lights it from. */
    readonly distance: number;
    /** The shadow camera's half extent, and its depth range from the key. */
    readonly halfExtent: number;
    readonly near: number;
    readonly far: number;
}

/**
 * The key light's shadow frame for a room: aimed at the middle of the
 * room's box, and standing just outside the sphere round that box, which
 * the shadow camera's square and depth cover whole, `shadow.margin` wider.
 * So the key may come from any side: the set says which (`Home3dDressing.light`).
 */
export function home3dKeyShadowFrame(shell: Home3dShell): Home3dKeyShadowFrame {
    const { shadow } = HOME_3D.lighting;
    const { floor } = shell;
    const wall = HOME_3D.wallThickness;
    const height = Math.max(shell.faceHeight, HOME_3D.cellWorld * 4);
    const radius = Math.hypot(floor.w + 2 * wall, floor.d + 2 * wall, height) / 2 + shadow.margin;
    const distance = radius + 1;
    return {
        target: { x: floor.x, y: height / 2, z: floor.z },
        distance,
        halfExtent: radius,
        near: distance - radius - shadow.margin,
        far: distance + radius,
    };
}

/** What the room's video settings draw now: for a spec and the probe. */
export interface Home3dGraphicsState {
    /** The key light's shadow map edge, px; 0 with none. */
    readonly shadowMapSize: number;
}

/**
 * The furnished rooms' 3D renderer, on a `ThreeStage`: the stage owns the
 * `WebGLRenderer`, the RAF loop and the context. It lights, shadows and
 * peoples the set it is given (`dress`), and `dispose()` frees what it made
 * before the stage; the set is its owner's (`PackRoomStage`).
 */
export class Home3dScene {
    private readonly stage: ThreeStage<Home3dQuality>;
    private readonly camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1, HOME_3D.cameraNear, HOME_3D.cameraFar);
    private readonly pivot = new THREE.Vector3();
    /** The fill, the key and the exposure (`home3dLightRig`), built with the stage. */
    private readonly rig: StageLightRig<Home3dLightRow>;
    private readonly key: THREE.DirectionalLight;
    /** The rig's fill, sky over ground. */
    private readonly fill: THREE.HemisphereLight;
    private readonly mood = new THREE.Color();
    /** Scratch: the mood at the ground's share of the sky's light, so a lean keeps the fill's split. */
    private readonly moodGround = new THREE.Color();
    /** When the light last read the clock; -Infinity forces a read. */
    private lightSampledAt = Number.NEGATIVE_INFINITY;
    private readonly sprites: PmdSpriteSheets;
    private layout: RoomLayout;
    private shell: Home3dShell;
    /**
     * The hover outline: whatever the set says is rung (`Home3dDressing.outlined`),
     * as drawn. Nothing stands while nothing is ringed. Built from its own
     * chunk (`options.loadOutline`, asked for at the first draw) the first
     * time something is ringed; null until then.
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
    /** The lights this draw lights the residents with (`collectLights`), as it lights the cards and the models. */
    private readonly lights: THREE.Light[] = [];
    /** Scratch for an actor's feet: `setAnchor` copies it. */
    private readonly anchor = new THREE.Vector3();
    /** Scratch: the room a body keeps clear round its feet (`seatOf`). */
    private readonly seatBox = new THREE.Box3();
    /** This draw's animation clock, for `drawActor`. */
    private actorClock = 0;
    private readonly reducedMotion: boolean;
    private disposed = false;
    /** The set standing, or null before the first (`dress`). */
    private dressing: Home3dDressing | null = null;
    /** The Pokémon cast their own shapes, where the key casts at all: a chunk the first set asks for. */
    private sunShadows: PmdActorSunShadows | null = null;
    private sunShadowsLoading: Promise<void> | null = null;
    /** Scratch: level, from the pivot to the lens: a set is seen from every side, so its bodies stand upright facing it. */
    private readonly towardsCamera = new THREE.Vector3();
    private readonly bodyReach = new THREE.Vector3();
    private readonly bodyTint = new THREE.Color();
    /** Settings → Video's row (`setGraphics`). */
    private graphics: GraphicsSettings = graphicsPreset('high');
    /** The key light's shadow map, drawn again only when a caster or the light moved; null where the renderer has none. */
    private shadows: StaticShadows | null = null;
    /** The post chain (`stage-post.ts`), once a setting has asked for it and its chunk landed (`ensurePost`). */
    private post: StagePost | null = null;
    private postLanding: Promise<void> = Promise.resolve();
    private postLoading = false;
    /** Has the first draw asked for the post chain (`applyPost`)? A new setting asks again on its own. */
    private postAsked = false;

    constructor(canvas: HTMLCanvasElement, layout: RoomLayout, private readonly options: Home3dSceneOptions) {
        this.reducedMotion = options.reducedMotion ?? false;
        const limits = options.limits ?? DEFAULT_GRAPHICS_LIMITS;
        this.stage = new ThreeStage<Home3dQuality>(canvas, {
            camera: this.camera,
            draw: (dt, nowMs) => this.draw(dt, nowMs),
            render: dt => this.render(dt),
            onFrameError: error => options.onFrameError(error),
            onContextLost: () => options.onContextLost(),
            // The camp's rule: the preset's render scale over the device's
            // ratio under the player's cap (Settings → Video).
            pixelRatio: (dpr, _quality, area) => graphicsPixelRatio(this.graphics, dpr, limits.devicePixelRatioCap, area),
            quality: 'full',
            createRenderer: next => this.createRenderer(next),
        });
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl, renderer: this.stage.renderer });
        // The fill and the key (no GPU work: lights only), the key's target in
        // the scene so a room's frame moves it (`aimKey`).
        this.rig = home3dLightRig(this.stage.scene);
        this.key = this.rig.key;
        this.fill = this.rig.fill;
        // The context exists from here: a throw would leave the view no
        // scene to dispose, so free it before rethrowing.
        try {
            // The settings, once the context can say which GPU it runs on.
            const graphics = options.graphics;
            this.graphics = typeof graphics === 'function' ? graphics(webglGpuRenderer(this.stage.renderer)) : graphics ?? graphicsPreset('high');
            this.stage.scene.background = new THREE.Color(HOME_3D.fallback.background);

            // The graded curve from the first frame: set once, its exposure and grade by each hour (`light`).
            this.rig.applyTo(this.stage.renderer);
            const actorShadows = this.actors.shadowGroup;
            if (actorShadows) this.stage.scene.add(actorShadows);
            const shadowMap = this.shadowMap();
            if (shadowMap) {
                shadowMap.type = THREE.PCFShadowMap;
                shadowMap.enabled = false;
                this.shadows = new StaticShadows(shadowMap);
            }
            this.layout = layout;
            this.shell = this.fitRoom(layout);
            this.applyShadows();
            this.light(0);
        } catch (error) {
            this.disposed = true;
            this.rig.dispose();
            this.sprites.dispose();
            this.stage.dispose();
            throw error;
        }
    }

    /** The GPU boundary; headless tests keep the real room, frame loop and camera. */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return createStageRenderer(canvas, this.options.smoothEdges);
    }

    start(): void {
        if (this.disposed) return;
        this.stage.start();
    }

    /** Draw at once at the size it now has (`ThreeStage.redraw`). */
    drawNow(): void {
        if (!this.disposed) this.stage.redraw();
    }

    /** The post chain is here, or is not coming: a room first drawn without it has every shader linked twice, a second of a frozen picture. */
    postReady(): Promise<void> {
        this.applyPost();
        return this.postLanding;
    }

    /** The room the set stands in, again: another size moves the pivot, the key's shadow box and the walls the bodies keep inside. */
    showRoom(layout: RoomLayout): void {
        if (this.disposed) return;
        this.layout = layout;
        this.shell = this.fitRoom(layout);
        this.relight();
    }

    /** Stand `dressing`, or take the last one out with null. The last one's owner may dispose it once this returns. */
    dress(dressing: Home3dDressing | null): void {
        if (this.disposed) return;
        if (this.dressing) this.stage.scene.remove(this.dressing.group);
        this.dressing = dressing;
        if (dressing) {
            this.stage.scene.add(dressing.group);
            this.ensureSunShadows();
        }
        this.stage.scene.background = dressing?.backdrop ?? new THREE.Color(HOME_3D.fallback.background);
        this.relight();
    }

    /**
     * What the lights are now, for a spec: the fill's sky and ground, the
     * key, the exposure, and the hour's grade after the curve
     * (`home3dGradeBlend`, on every program).
     */
    lighting(): {
        readonly fillSky: number;
        readonly fillGround: number;
        readonly key: number;
        readonly exposure: number;
        readonly grade: StageGradeValue;
    } {
        return {
            fillSky: this.fill.color.getHex(),
            fillGround: this.fill.groundColor.getHex(),
            key: this.key.color.getHex(),
            exposure: this.stage.renderer.toneMappingExposure,
            grade: this.rig.grade,
        };
    }

    /**
     * Light the room, on the rig's row (`HOME_3D.lighting.indoor`): the
     * light at the hour (`home3dWindowHour`: the key from sun through the
     * sunset to moon, falling to `moonShare` by night, the fill with it),
     * leaned toward the house's ambient at that hour (by its alpha times
     * `moodMix`). Then the set takes both lights its own way
     * (`Home3dDressing.light`).
     *
     * The light is laid ONCE: on the lights, which light every lit surface
     * and the residents with them. The time of day's grade is the curve's
     * (`HOME_3D.lighting.grade` by the hour), on every program alike.
     * Re-read at most once a `outdoorSampleMs`: the sky moves over minutes,
     * not frames.
     */
    private light(nowMs: number): void {
        const { outdoorSampleMs, moodMix } = HOME_3D.lighting;
        if (nowMs - this.lightSampledAt < outdoorSampleMs) return;
        this.lightSampledAt = nowMs;
        const frame = this.options.outdoorLight?.() ?? NOON;
        const hour = home3dWindowHour(frame);
        // The row's own numbers again, before the hour and the set lean them.
        this.rig.setBlend(INDOOR);
        // The time of day's grade is the hour's; the curve takes it with the row's exposure.
        blendStageGrade(HOME_GRADE_ROWS, HOME_3D.lighting.grade, home3dGradeBlend(hour), this.rig.grade);
        this.rig.applyGrade(this.stage.renderer);
        home3dWindowKeyColour(this.key.color, hour);
        this.key.intensity *= hour.keyShare;
        this.fill.intensity *= hour.fillShare;
        const tint = ambientAtHour(homeStyleAmbient('house'), frame);
        this.mood.set(tint.colour);
        const lean = clamp01(tint.alpha * moodMix);
        // The ground leans to the mood at its own share of the sky's light, so the split holds.
        home3dGroundShare(this.fill, this.moodGround).multiply(this.mood);
        this.fill.color.lerp(this.mood, lean);
        this.fill.groundColor.lerp(this.moodGround, lean);
        this.key.color.lerp(this.mood, lean);
        this.dressing?.light?.({ fill: this.fill, key: this.key });
    }

    /** Read the light again on the next draw rather than at the next `outdoorSampleMs`: the hour was moved. */
    relight(): void {
        this.lightSampledAt = Number.NEGATIVE_INFINITY;
    }

    /** The outline's meshes standing now (`ObjectOutline.meshes`), and what they ring: for a spec and the probe. */
    outlined(): { readonly objects: readonly THREE.Object3D[]; readonly meshes: readonly THREE.Mesh[] } {
        return { objects: this.outline?.outlined ?? [], meshes: this.outline?.meshes() ?? [] };
    }

    /** Settles once the outline's chunk landed or failed; at once with none asked for. */
    outlineSettled(): Promise<void> {
        return this.outlineLoading ?? Promise.resolve();
    }

    /** `width`/`height` in device pixels; the pixel ratio is the preset's under the cap (`graphicsPixelRatio`). */
    resize(width: number, height: number, dpr: number): void {
        const size = this.disposed ? null : this.stage.resize(width, height, dpr);
        if (!size) return;
        this.sizePost();
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
    }

    /**
     * The video settings (Settings → Video, the camp's presets), applied
     * live:
     * - the pixel ratio: the preset's render scale over the device's ratio
     *   under the player's cap (`graphicsPixelRatio`);
     * - the key light's shadow map (`shadowMapSize`, 0 for none);
     * - AO and bloom: the post chain (`stage-post.ts` at `HOME_3D.post`)
     *   wherever the setting wants AO (`home3dPostWanted`), its chunk asked
     *   for the first time one does; elsewhere the room draws straight to
     *   the canvas.
     */
    setGraphics(settings: GraphicsSettings): void {
        if (this.disposed) return;
        this.graphics = settings;
        this.applyShadows();
        this.stage.refit();
        this.sizePost();
        this.applyPost();
    }

    get currentGraphics(): GraphicsSettings {
        return this.graphics;
    }

    /** What the video settings draw now. */
    graphicsState(): Home3dGraphicsState {
        return { shadowMapSize: this.key.castShadow ? this.key.shadow.mapSize.x : 0 };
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
        if (!changed) return;
        this.stage.scene.traverse(object => {
            const material = (object as THREE.Mesh).material;
            for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true;
        });
    }

    /** Measure a room: the pivot over its middle, the key aimed at its box and its shadow camera fitted round it (`home3dKeyShadowFrame`). */
    private fitRoom(layout: RoomLayout): Home3dShell {
        const shell = home3dShell(layout);
        this.pivot.set(shell.centre.x, shell.centre.y, shell.centre.z);
        const { target, distance, halfExtent, near, far } = home3dKeyShadowFrame(shell);
        // From the row's side until the set turns it its own way, at this same distance.
        this.rig.follow(target, distance);
        const camera = this.key.shadow.camera;
        camera.left = -halfExtent;
        camera.right = halfExtent;
        camera.top = halfExtent;
        camera.bottom = -halfExtent;
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
        return shell;
    }

    /** How many residents are drawn. */
    residentsShown(): number {
        return this.actors.billboards().filter(entry => entry.id.startsWith('roster:')).length;
    }

    /** Where the lens is. */
    cameraState(): { readonly x: number; readonly y: number; readonly z: number } {
        const { x, y, z } = this.camera.position;
        return { x, y, z };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        releaseSharedThreeObjects(this.stage.renderer, this.stage.scene);
        this.outline?.dispose();
        this.outline = null;
        this.actors.dispose();
        this.sunShadows?.dispose();
        this.sunShadows = null;
        this.sprites.dispose();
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
        this.postLanding = load().then(chunk => chunk.createStagePost(this.stage.renderer, this.stage.scene, this.camera, {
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

    /** What the AO pass must not see: what the set names, the bodies' own shadows and the billboards. */
    private hiddenFromAo(): THREE.Object3D[] {
        return [...(this.dressing?.hiddenFromAo() ?? []), ...(this.sunShadows?.meshes() ?? []), ...this.actors.billboards().map(entry => entry.billboard.mesh)];
    }

    /**
     * What sits the post chain out, drawn after its output as a straight
     * render draws it (`StagePostOptions.afterOutput`): the sprites and their
     * contact shadows, the hover rings, whose color is UI, and what the set
     * names. None of it takes AO or bloom.
     */
    private afterOutput(): THREE.Object3D[] {
        const actorShadows = this.actors.shadowGroup;
        return [
            // Else the corner shading of what stands behind a Pokémon is laid over it (owner 2026-12-21).
            ...this.actors.billboards().map(entry => entry.billboard.mesh),
            ...(actorShadows ? [actorShadows] : []),
            ...(this.outline?.meshes() ?? []),
            ...(this.dressing?.afterOutput?.() ?? []),
        ];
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

    /** The room a body keeps clear round its feet, which it is drawn over; null with no set. */
    private seatOf(): THREE.Box3 | null {
        if (!this.dressing) return null;
        const across = 2 * this.dressing.bodyClearance;
        return this.seatBox.setFromCenterAndSize(this.anchor, this.bodyReach.set(across, 0, across));
    }

    /** Where an actor's feet are drawn this frame: its x kept inside the walls (`drawActor`), its z the frame's. */
    private drawnFeet(actor: Home3dActor): { x: number; z: number } {
        return { x: this.drawnX.get(actor.id) ?? actor.anchor.x, z: actor.anchor.z };
    }

    /** How high an actor stands over the room's floor: 0, but on a seat of the set. */
    private raised(actor: Home3dActor): number {
        return this.dressing?.raised.get(actor.id) ?? 0;
    }

    /** One sprite texel, world units: at the set's own scale. */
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
        const off = this.dressing?.seated?.get(actor.id);
        if (off) {
            // Sorted off the front of its seat: whole from the front, and behind the backrest from the back.
            const [x, z] = [this.camera.position.x - this.anchor.x, this.camera.position.z - this.anchor.z];
            billboard.sortNearer(((off.x * x + off.z * z) / Math.max(1e-3, Math.hypot(x, z))) * this.dressing!.bodyClearance);
        } else billboard.clearDepthOf(this.seatOf(), this.camera);
        // Lit by the room's own lights, and tinted by the set's lamps: never a second grade.
        // …and never wider than the floor between the side walls, so the clamp below can always hold it.
        billboard.update(clock, {
            camera: this.camera,
            viewportPx: this.stage.viewport,
            tint: this.dressing?.tintAt(this.anchor.x, y, this.anchor.z, this.bodyTint) ?? WHITE,
            worldPerTexel: this.worldPerTexel,
            lights: this.lights,
            // Sorted upright, so a wall behind never cuts a tall Pokémon's head (owner 2026-11-21).
            upright: this.towardsCamera,
            maxWidth: home3dRoomBodyWidth(this.shell),
        });
        // …and its drawn body kept inside the side walls, whatever its size; a sitter stays on its seat.
        const x = actor.seated ? actor.anchor.x : home3dActorInsideWalls(actor.anchor.x, billboard.drawnHalfWidths(), this.shell);
        this.drawnX.set(actor.id, x);
        billboard.setAnchor(this.anchor.set(x, y, actor.anchor.z));
    };

    /** Ask for the bodies' own shadows, unless they are here or on their way. */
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

    /** One frame's placing, before the stage renders it. */
    private draw(dt: number, nowMs: number): void {
        const roomFrame = this.options.frame?.() ?? null;
        const { camera: view } = this.options;
        const pose = view.step(dt);
        this.pivot.x = view.targetX();
        this.pivot.z = view.targetZ();
        placeOrbitCamera(this.camera, this.pivot, pose);
        this.camera.near = nearFor(pose.dist, HOME_3D.cameraNear);
        this.camera.updateProjectionMatrix();
        this.towardsCamera.subVectors(this.camera.position, this.pivot).setY(0).normalize();
        this.light(nowMs);
        this.ring();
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

    /** Ring what the set says is rung now. */
    private ring(): void {
        const { dressing } = this;
        const ringed = dressing?.outlined() ?? [];
        // At the first draw, and again at a new hover if that load failed.
        if (!this.outlineAsked || (ringed.length > 0 && !this.ringing)) this.ensureOutline();
        this.outlineAsked = true;
        this.ringing = ringed.length > 0;
        if (!this.outline && ringed.length > 0 && this.outlineChunk) {
            this.outline = new this.outlineChunk.ObjectOutline({ colour: PMD_GOLD, widthPx: HOME_3D.highlight.outlinePx, name: 'home-3d-outline' });
        }
        this.outline?.recolor(dressing?.outlineColor ?? PMD_GOLD);
        this.outline?.rewiden(dressing?.outlinePx ?? HOME_3D.highlight.outlinePx);
        this.outline?.set([...ringed]);
    }
}
