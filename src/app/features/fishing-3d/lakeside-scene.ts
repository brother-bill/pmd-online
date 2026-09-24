import * as THREE from 'three';
import { FISHING_3D as F, type LakePalette, type LakeQuality, type Rgb } from '../../shared/config/fishing-3d.config';
import { BALANCE } from '../../shared/config/balance.config';
import { FISHING_ANIMATIONS, FISHING_CATCH_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import type { FishingUiPhase } from '../../core/services/fishing/fishing.service';
import type { SwimDir3d } from '../../shared/lib/fishing/fishing-machine-3d';
import { PmdBillboard, type BillboardView } from '../../shared/lib/three/pmd-billboard';
import { PmdSpriteSheets } from '../../shared/lib/three/pmd-sprite-sheets';
import { type LakeBench, summariseBench } from './lake-bench';
import { stepNightBlend } from './lake-time';
import type { OrbitPose } from './lakeside-camera';
import { LakesideTackle } from './lakeside-tackle';
import {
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
 * Plain three.js, no Angular — `LakesideViewComponent` owns it and decides
 * WHEN (open, resize, close, context loss); this decides WHAT is drawn.
 * Only this folder and `shared/lib/three/` import three, and both are only
 * reachable through the pond dialog's `@defer` block, so the renderer never
 * lands in the main chunk (`lakeside-chunk.spec.ts` holds that line).
 *
 * The leader stands at the end of the jetty facing the water, idling
 * (`showLeader`, F3D-2): a `PmdBillboard` from `shared/lib/three/`, its sheet
 * fetched by this scene's own `PmdSpriteSheets` and freed with it. The
 * partner is not shown (doc 44 §1.2). The rod, line, bobber, fish and the
 * catch's leap are `LakesideTackle`'s (F3D-5), driven through `setReelPhase`
 * / `setReelWrangle` / `showCatch` by the view as the service publishes.
 * The camera is placed from whatever pose `LakesideCamera` (F3D-3) hands back
 * each frame; this file only turns a pose into a lens.
 */

export interface LakesideSceneOptions {
    /** 0 = day, 1 = night: the blend the lake OPENS at (no fade on open). */
    readonly night: number;
    /** Reduced motion: calm swells, no twinkle, day/night cuts (§3.1). */
    readonly reducedMotion: boolean;
    /**
     * Asked for the pose once per frame, with the frame's seconds. Absent,
     * the camera stays at the start pose.
     */
    readonly camera?: { step(dtSec: number): Readonly<OrbitPose> };
    /** Fired once when the browser takes the GL context away. */
    readonly onContextLost?: () => void;
    /** `AssetService.getAssetUrl`: where the leader's sprite sheet comes from. */
    readonly resolveAssetUrl: (rel: string) => string;
}

const START_POSE: Readonly<OrbitPose> = {
    az: F.orbit.startAzimuth,
    polar: F.orbit.startPolar,
    dist: F.orbit.startDistance,
};

/** Who stands on the jetty: the party leader's sprite id and coat. */
export interface LakesideLeader {
    readonly dexId: string;
    readonly shiny?: boolean;
}

/** The leader faces out over the lake (-z), as `leaderAnchor` says. */
const LEADER_FACING = { x: 0, z: -1 } as const;
/** A catch on the jetty faces the shore — the camera's side — so it is seen front-on. */
const CATCH_FACING = { x: 0, z: 1 } as const;
/** Where the rod is held when the frame's `Offsets` mark no hand: beside the body. */
const HAND_FALLBACK = new THREE.Vector3(0.18, 0.5, 0);

/** What came up on the line, as the lake draws it (doc 44 §2.5). */
export type LakesideCatch =
    | { readonly kind: 'pokemon'; readonly dexId: string; readonly shiny?: boolean }
    | { readonly kind: 'item'; readonly url: string };

export type { OrbitPose } from './lakeside-camera';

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
}

const color = (c: Rgb) => new THREE.Color().setRGB(c[0], c[1], c[2]);

function livePalette(p: LakePalette): LivePalette {
    return {
        zenith: color(p.zenith),
        horizon: color(p.horizon),
        lightDir: new THREE.Vector3(...p.lightDir).normalize(),
        lightColor: color(p.lightColor),
        discSize: p.discSize,
        deep: color(p.deep),
        shallow: color(p.shallow),
        foam: color(p.foam),
        hemiSky: color(p.hemiSky),
        hemiGround: color(p.hemiGround),
        hemiIntensity: p.hemiIntensity,
        sunIntensity: p.sunIntensity,
        spriteTint: color(p.spriteTint),
        fogNear: p.fogNear,
        fogFar: p.fogFar,
        specular: p.specular,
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
}

/** Deterministic scatter, so every screenshot has the same trees. */
function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The lake's surface: a flat square of `segments` quads a side, lying in xz. */
function waterGeometry(segments: number): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(F.water.size, F.water.size, segments, segments);
    geo.rotateX(-Math.PI / 2);
    return geo;
}

/** Height of the land at (x, z): the beach slope, then rolling inland. */
function landHeight(x: number, z: number): number {
    const s = z - shoreZ(x);
    const inland = THREE.MathUtils.smoothstep(s, 8, 40);
    return (
        THREE.MathUtils.clamp(s * 0.22, -1, 0.45) +
        inland * (0.8 * Math.sin(x * 0.05) + 0.6 * Math.sin(z * 0.09 + x * 0.02) + 0.9)
    );
}

export class LakesideScene {
    readonly renderer: THREE.WebGLRenderer;
    readonly camera: THREE.PerspectiveCamera;
    private readonly scene = new THREE.Scene();
    private readonly sky: THREE.Mesh;
    private readonly hemi = new THREE.HemisphereLight();
    private readonly sun = new THREE.DirectionalLight();
    private readonly skyUniforms;
    private readonly waterUniforms;
    private readonly water: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    private quality: LakeQuality = 'full';
    /** The last `resize()`, re-applied when the quality step changes the ratio cap. */
    private lastSize: [number, number, number] | null = null;

    private readonly day = livePalette(F.palettes.day);
    private readonly nightPalette = livePalette(F.palettes.night);
    private readonly palette = livePalette(F.palettes.day);
    private night: number;
    private nightTarget: number;
    private reducedMotion: boolean;

    private readonly pivot: THREE.Vector3;
    private readonly orbit: LakesideSceneOptions['camera'];
    private readonly look = new THREE.Vector3();

    private readonly sprites: PmdSpriteSheets;
    private leader: PmdBillboard | null = null;
    private readonly spriteView: BillboardView;
    private readonly tackle: LakesideTackle;
    private readonly hand = new THREE.Vector3();
    /** The leader's role right now, and when a one-shot (the throw) gives way to Idle. */
    private leaderRole = 'Idle';
    private leaderRoleUntilMs = Infinity;
    private catchBillboard: PmdBillboard | null = null;
    private catchSprite: THREE.Sprite | null = null;
    private catchHopUntilMs = 0;
    /** Bumped per catch shown, so a slow sheet cannot land on the next cast's jetty. */
    private catchToken = 0;

    private readonly startedAt = performance.now();
    private last = this.startedAt;
    private disposed = false;
    /** Frame intervals (ms) while a `bench()` is open; null otherwise. */
    private benchFrames: number[] | null = null;
    private readonly onLost: (e: Event) => void;

    constructor(canvas: HTMLCanvasElement, options: LakesideSceneOptions) {
        // Colour management off: authored values and sprite pixels reach
        // the screen unconverted (doc 44 §5.3). Global to three, and three
        // is ours alone in this app.
        THREE.ColorManagement.enabled = false;
        this.reducedMotion = options.reducedMotion;
        this.orbit = options.camera;
        this.night = this.nightTarget = THREE.MathUtils.clamp(options.night, 0, 1);

        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: false,
            powerPreference: 'high-performance',
        });
        this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        this.onLost = () => {
            if (this.disposed) return;
            this.renderer.setAnimationLoop(null);
            options.onContextLost?.();
        };
        canvas.addEventListener('webglcontextlost', this.onLost);

        this.camera = new THREE.PerspectiveCamera(F.cameraFovDeg, 1, F.cameraNear, F.cameraFar);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.spriteView = {
            camera: this.camera,
            viewportPx: new THREE.Vector2(1, 1),
            // The live palette's own Color: the billboard reads the tint as
            // the day/night blend moves it.
            tint: this.palette.spriteTint,
            worldPerTexel: F.worldPerTexel,
        };
        const anchor = new THREE.Vector3(...F.leaderAnchor);
        this.pivot = anchor.clone().add(new THREE.Vector3(0, F.orbit.pivotRise, 0));

        // ── sky ──
        this.skyUniforms = {
            uZenith: { value: new THREE.Color() },
            uHorizon: { value: new THREE.Color() },
            uFogColor: { value: new THREE.Color() },
            uLightDir: { value: new THREE.Vector3() },
            uLightColor: { value: new THREE.Color() },
            uDiscSize: { value: 0.001 },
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
            uDeep: { value: new THREE.Color() },
            uShallow: { value: new THREE.Color() },
            uFoam: { value: new THREE.Color() },
            uShininess: { value: w.shininess },
            uSpecular: { value: w.specular as number },
            uRipple: { value: this.reducedMotion ? w.reducedMotionRippleStrength : w.rippleStrength },
            uFogNear: { value: 60 },
            uFogFar: { value: 190 },
        };
        const water = new THREE.Mesh(
            waterGeometry(w.segments),
            new THREE.ShaderMaterial({
                uniforms: this.waterUniforms,
                vertexShader: WATER_VERTEX,
                fragmentShader: WATER_FRAGMENT,
            }),
        );
        water.position.set(0, 0, -140);
        this.water = water;
        this.scene.add(water);

        // ── land, lit (Lambert: the cheapest lit material three has) ──
        this.scene.add(this.hemi, this.sun);
        this.scene.fog = new THREE.Fog(0xffffff, 60, 190);
        this.scene.add(this.buildLand());
        this.buildJetty();
        this.buildScenery();
        this.tackle = new LakesideTackle({ reducedMotion: this.reducedMotion });
        this.scene.add(this.tackle.group);

        this.applyPalette();
        this.placeCamera(START_POSE);
    }

    /**
     * Size the drawing buffer to `deviceWidth` x `deviceHeight` DEVICE
     * pixels (what the canvas really covers, pane zoom included), capped at
     * `maxPixelRatio` device pixels per CSS pixel.
     */
    resize(deviceWidth: number, deviceHeight: number, devicePixelRatio: number): void {
        if (this.disposed || deviceWidth <= 0 || deviceHeight <= 0) return;
        this.lastSize = [deviceWidth, deviceHeight, devicePixelRatio];
        const maxRatio = this.quality === 'light' ? F.light.maxPixelRatio : F.maxPixelRatio;
        const cap = Math.min(1, maxRatio / Math.max(devicePixelRatio, 1));
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(
            Math.max(1, Math.round(deviceWidth * cap)),
            Math.max(1, Math.round(deviceHeight * cap)),
            false,
        );
        this.camera.aspect = deviceWidth / deviceHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.getDrawingBufferSize(this.spriteView.viewportPx);
    }

    /**
     * Put `leader` on the end of the jetty, facing the water, idling. Loads
     * the `fishing` role set (never a full variant) through this scene's own
     * sheet registry. Resolves false when the lake closed first or the sheet
     * would not load — the lake stays up without its leader either way.
     */
    async showLeader(leader: LakesideLeader): Promise<boolean> {
        if (this.disposed) return false;
        let billboard: PmdBillboard;
        try {
            const sheet = await this.sprites.load(leader.dexId, FISHING_ANIMATIONS, { shiny: leader.shiny });
            if (this.disposed) return false;
            billboard = new PmdBillboard(sheet, { facing: LEADER_FACING, animation: 'Idle' });
        } catch (error) {
            if (!this.disposed) console.error('[Lakeside] leader sprite did not load', error);
            return false;
        }
        this.leader?.dispose();
        this.leader = billboard;
        billboard.setAnchor(new THREE.Vector3(...F.leaderAnchor));
        billboard.play(this.leaderRole, this.clock());
        this.scene.add(billboard.mesh);
        return true;
    }

    /**
     * The reel moved to `phase` (an edge). The tackle redraws for it, and the
     * leader throws on the cast, strains through the wrangle and the timing
     * bar (`Pull`, falling back per `FISHING_ANIMATION_FALLBACKS`), and stands
     * otherwise.
     */
    setReelPhase(phase: FishingUiPhase): void {
        if (this.disposed) return;
        const now = this.clock();
        this.tackle.setPhase(phase, now);
        if (phase === 'starting' || phase === 'idle') this.clearCatch();
        if (phase === 'wait') this.playLeader('Throw', now, now + F.reel.castMs);
        else if (phase === 'wrangle' || phase === 'timing') this.playLeader('Pull', now);
        else this.playLeader('Idle', now);
    }

    /** The wrangle as it stands: the fish's heading and the rod's lean (-1..1). */
    setReelWrangle(swim: SwimDir3d | null, pullX: number): void {
        this.tackle.setWrangle(swim, pullX);
    }

    /**
     * Put what was caught in the air (doc 44 §2.5): a Pokémon leaps as its
     * own billboard playing `Hop`, an item as its icon; either lands on the
     * jetty beside the leader and stays there until the next cast. Resolves
     * false when there is nothing to draw or the lake closed first — the
     * splash has already happened either way.
     */
    async showCatch(caught: LakesideCatch): Promise<boolean> {
        if (this.disposed) return false;
        const token = ++this.catchToken;
        try {
            if (caught.kind === 'pokemon') {
                const sheet = await this.sprites.load(caught.dexId, FISHING_CATCH_ANIMATIONS, { shiny: caught.shiny });
                if (this.disposed || token !== this.catchToken) return false;
                const billboard = new PmdBillboard(sheet, { facing: CATCH_FACING, animation: 'Idle' });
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

    /** Head towards `night` (0..1); fades over `dayNightBlendMs` unless reduced. */
    setNightTarget(night: number): void {
        this.nightTarget = THREE.MathUtils.clamp(night, 0, 1);
    }

    /**
     * The in-game setting can change while the lake is open (§3.1): the
     * swell calms and the stars stop at once, and the next day/night change
     * cuts. The camera's half is `LakesideCamera.setReducedMotion`.
     */
    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
        this.skyUniforms.uTwinkle.value = on ? 0 : 1;
        this.tackle.setReducedMotion(on);
        this.waterUniforms.uWaveAmp.value = on ? F.water.reducedMotionWaveAmp : F.water.waveAmp;
        this.waterUniforms.uRipple.value = on ? F.water.reducedMotionRippleStrength : F.water.rippleStrength;
    }

    /**
     * D9's quality step (F3D-7). Light draws the water on a coarser plane
     * with its ripple layers and sky lookup compiled out, into a drawing
     * buffer at half the ratio cap; Full is the lake as designed. The
     * shader recompiles once, on the change.
     */
    setQuality(quality: LakeQuality): void {
        if (this.disposed || quality === this.quality) return;
        this.quality = quality;
        const light = quality === 'light';
        this.water.geometry.dispose();
        this.water.geometry = waterGeometry(light ? F.light.waterSegments : F.water.segments);
        this.water.material.defines = light ? { LAKE_LIGHT: '' } : {};
        this.water.material.needsUpdate = true;
        if (this.lastSize) this.resize(...this.lastSize);
    }

    /** Start drawing (three's rAF loop). */
    start(): void {
        if (this.disposed) return;
        this.last = performance.now();
        this.renderer.setAnimationLoop(() => this.frame());
    }

    stop(): void {
        if (!this.disposed) this.renderer.setAnimationLoop(null);
    }

    /**
     * Frame statistics over the next `ms` (doc 44 §9.2): the rate, the
     * interval spread, the buffer and the draw cost. Instrumentation only —
     * reached through `__pmdTestApi.lakeside` behind the debug-hooks gate.
     * Null when the lake closes first.
     */
    bench(ms: number): Promise<LakeBench | null> {
        if (this.disposed) return Promise.resolve(null);
        const frames: number[] = [];
        this.benchFrames = frames;
        const from = performance.now();
        return new Promise(resolve =>
            setTimeout(() => {
                if (this.benchFrames === frames) this.benchFrames = null;
                if (this.disposed) {
                    resolve(null);
                    return;
                }
                const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                const { calls, triangles } = this.renderer.info.render;
                resolve(
                    summariseBench(frames, performance.now() - from, { width: buffer.x, height: buffer.y }, calls, triangles),
                );
            }, ms),
        );
    }

    /**
     * Free the GPU side: every geometry and material, the renderer, and the
     * context itself (`forceContextLoss`) — iOS Safari caps live contexts
     * and reclaims abandoned ones late (doc 44 §8.3). Idempotent.
     */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.renderer.setAnimationLoop(null);
        this.leader?.dispose();
        this.leader = null;
        this.clearCatch();
        this.tackle.dispose();
        this.sprites.dispose();
        this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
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
        this.scene.clear();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
    }

    private frame(): void {
        const now = performance.now();
        this.benchFrames?.push(now - this.last);
        const dtMs = Math.min(now - this.last, 100);
        this.last = now;
        const dt = dtMs / 1000;

        this.placeCamera(this.orbit?.step(dt) ?? START_POSE);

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

        const clock = now - this.startedAt;
        if (clock >= this.leaderRoleUntilMs) this.playLeader('Idle', clock);
        if (this.catchBillboard && this.catchHopUntilMs > 0 && clock >= this.catchHopUntilMs) {
            this.catchHopUntilMs = 0;
            this.catchBillboard.play('Idle', clock);
        }
        this.leader?.update(clock, this.spriteView);
        const hand =
            this.leader?.handWorld(this.camera, this.hand) ??
            this.hand.set(...F.leaderAnchor).add(HAND_FALLBACK);
        this.tackle.update(clock, hand, this.waterUniforms.uWaveAmp.value);
        this.catchBillboard?.update(clock, this.spriteView);
        this.skyUniforms.uTime.value = clock / 1000;
        this.renderer.render(this.scene, this.camera);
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
        const o = F.orbit;
        const { az, polar, dist } = pose;
        const sp = Math.sin(polar);
        const cam = this.camera.position;
        cam.set(
            this.pivot.x + dist * sp * Math.sin(az),
            this.pivot.y + dist * Math.cos(polar),
            this.pivot.z + dist * sp * Math.cos(az),
        );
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

    private applyPalette(): void {
        const p = this.palette;
        lerpPalette(this.day, this.nightPalette, this.night, p);
        const sky = this.skyUniforms;
        sky.uZenith.value.copy(p.zenith);
        sky.uHorizon.value.copy(p.horizon);
        sky.uFogColor.value.copy(p.horizon);
        sky.uLightDir.value.copy(p.lightDir);
        sky.uLightColor.value.copy(p.lightColor);
        sky.uDiscSize.value = p.discSize;
        sky.uNight.value = this.night;
        const water = this.waterUniforms;
        water.uDeep.value.copy(p.deep);
        water.uShallow.value.copy(p.shallow);
        water.uFoam.value.copy(p.foam);
        water.uSpecular.value = p.specular;
        water.uFogNear.value = p.fogNear;
        water.uFogFar.value = p.fogFar;
        const fog = this.scene.fog as THREE.Fog;
        fog.color.copy(p.horizon);
        fog.near = p.fogNear;
        fog.far = p.fogFar;
        this.hemi.color.copy(p.hemiSky);
        this.hemi.groundColor.copy(p.hemiGround);
        this.hemi.intensity = p.hemiIntensity * Math.PI;
        this.sun.color.copy(p.lightColor);
        this.sun.intensity = p.sunIntensity * Math.PI;
        this.sun.position.copy(p.lightDir).multiplyScalar(100);
    }

    /** The beach and the grass behind it, vertex-coloured by height. */
    private buildLand(): THREE.Mesh {
        const geo = new THREE.PlaneGeometry(240, 90, 120, 45);
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, 0, 40);
        const pos = geo.attributes['position'] as THREE.BufferAttribute;
        const colors: number[] = [];
        const wet = color([0.5, 0.43, 0.32]);
        const sand = color([0.86, 0.77, 0.56]);
        const grass = color([0.34, 0.54, 0.24]);
        const grassDark = color([0.2, 0.38, 0.18]);
        const c = new THREE.Color();
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const y = landHeight(x, z);
            pos.setY(i, y);
            if (y < 0.1) c.copy(wet);
            else if (y < 0.32) c.copy(sand);
            else c.copy(grass).lerp(grassDark, THREE.MathUtils.smoothstep(z - shoreZ(x), 8, 40));
            colors.push(c.r, c.g, c.b);
        }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.computeVertexNormals();
        return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    }

    /** The deck the leader stands at the end of, on three pairs of posts. */
    private buildJetty(): void {
        const wood = new THREE.MeshLambertMaterial({ color: color([0.55, 0.37, 0.21]) });
        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 7.5), wood);
        deck.position.set(0, 0.39, 0.25);
        this.scene.add(deck);
        const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6);
        for (const z of [-3.4, -1, 1.4]) {
            for (const x of [-0.72, 0.72]) {
                const post = new THREE.Mesh(postGeo, wood);
                post.position.set(x, -0.35, z);
                this.scene.add(post);
            }
        }
    }

    /** Trees on the near bank and low fogged hills on the far one. */
    private buildScenery(): void {
        const rand = mulberry32(F.sceneryScatterSeed);
        const count = F.treeCount;
        const crowns = new THREE.InstancedMesh(
            new THREE.ConeGeometry(1.1, 3.2, 7),
            new THREE.MeshLambertMaterial({ color: color([0.16, 0.36, 0.2]) }),
            count,
        );
        const trunks = new THREE.InstancedMesh(
            new THREE.CylinderGeometry(0.16, 0.2, 1, 5),
            new THREE.MeshLambertMaterial({ color: color([0.55, 0.37, 0.21]) }),
            count,
        );
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const at = new THREE.Vector3();
        const scale = new THREE.Vector3();
        for (let i = 0; i < count; i++) {
            let x = 0;
            let z = 0;
            // Keep the jetty's end of the beach clear.
            do {
                x = (rand() - 0.5) * 140;
                z = shoreZ(x) + 7 + rand() * 45;
            } while (Math.abs(x) < 5 && z < 16);
            const s = 0.8 + rand() * 0.8;
            const ground = landHeight(x, z);
            scale.set(s, s, s);
            m.compose(at.set(x, ground + 0.5 * s, z), q, scale);
            trunks.setMatrixAt(i, m);
            m.compose(at.set(x, ground + 2.6 * s, z), q, scale);
            crowns.setMatrixAt(i, m);
        }
        this.scene.add(crowns, trunks);

        const hillMat = new THREE.MeshLambertMaterial({ color: color([0.2, 0.33, 0.3]), flatShading: true });
        for (let i = 0; i < F.hillCount; i++) {
            const r = 25 + rand() * 30;
            const hill = new THREE.Mesh(new THREE.ConeGeometry(r, 14 + rand() * 24, 7), hillMat);
            hill.position.set(-200 + i * 30 + rand() * 12, 2, -115 - rand() * 35);
            this.scene.add(hill);
        }
    }
}
