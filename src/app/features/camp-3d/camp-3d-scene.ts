import * as THREE from 'three';

import type { PlotFacts, PlotSceneSource } from '../../core/services/home/camp-3d-walk.service';
import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { HOME_3D } from '../../shared/config/home-3d.config';
import { CELL_PX } from '../../shared/lib/home/furniture-draw';
import { getPMDSpriteInfo } from '../../shared/lib/pokemon-data';
import { placeOrbitCamera } from '../../shared/lib/three/orbit-placement';
import { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../shared/lib/three/pmd-billboard';
import { PmdSpriteSheets } from '../../shared/lib/three/pmd-sprite-sheets';
import { StageSetCamera, type StageSetPoint } from '../../shared/lib/three/stage-set-camera';
import type { ThreeQuality } from '../../shared/lib/three/three-quality.service';
import type { Home3dArt, Home3dSheetLookup } from '../home-3d/home-3d-art';
import type { Home3dDefLookup } from '../home-3d/home-3d-layout';
import { Home3dActorBillboards } from '../home-3d/home-3d-scene';
import { camp3dActors, type Camp3dActor } from './camp-3d-actors';
import { Camp3dProps, type Camp3dPropsCounts } from './camp-3d-props';
import type { CampHeightfield } from './camp-heightfield';
import { buildCampTerrain, type CampTerrain } from './camp-terrain';

export interface Camp3dSceneOptions {
    /** The outdoor plot (`Camp3dWalkService`'s source): its facts once, its frame every draw. */
    readonly source: PlotSceneSource;
    /** The camp's ground, decoded from its heightmap (`decodeCampHeightfield`). */
    readonly field: CampHeightfield;
    readonly resolveAssetUrl: (relative: string) => string;
    /** The objects manifest, for animated pieces and the authored house. */
    readonly sheets: Home3dSheetLookup;
    readonly onContextLost: () => void;
    /**
     * A frame threw. The loop has already stopped, so the owner reports it
     * and takes the same way out as a lost context; called once.
     */
    readonly onFrameError: (error: unknown) => void;
    readonly reducedMotion?: boolean;
    /** The quality to start at; absent, Full. */
    readonly quality?: ThreeQuality;
    /** Today's garden day, for the flowers' looks. */
    readonly gardenDay?: string;
    /** The furniture rows; absent, the registry. A spec hands in its own. */
    readonly defs?: Home3dDefLookup;
}

/**
 * The Forest camp in three.js (ticket #3303): the pieces steps 1 to 4 left,
 * put together.
 *
 * - **Ground.** `buildCampTerrain` over the camp's `CampHeightfield`, the
 *   camp painting draped on it once it loads. One draw.
 * - **Props.** `Camp3dProps`: the house through `Home3dHouseFacade`, the
 *   yard's pieces through the room's own layout and builders, laid at
 *   `yardOrigin` on the flat yard square, and the road sign as a card.
 * - **Actors.** The leader, the ghosts and the residents of the plot's
 *   frame, through `Home3dActorBillboards` and `PmdBillboard`, feet at the
 *   heightfield's height (`camp3dActors`).
 * - **Camera.** `StageSetCamera`, following the leader, its pivot at the
 *   ground's height under it.
 *
 * The lifecycle is the home's (`Home3dScene`): one `WebGLRenderer` on the
 * view's canvas, a RAF loop while it is up, and `dispose()` that frees every
 * geometry, material and texture and then `forceContextLoss()`es.
 *
 * Quality: Full caps the pixel ratio at 2 with contact shadows, Light at 1
 * without (`CAMP_3D.quality`). The renderer's shadow map stays off at both.
 */
export class Camp3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(
        CAMP_3D.view.cameraFovDeg, 1, CAMP_3D.view.cameraNear, CAMP_3D.view.cameraFar,
    );
    private readonly viewport = new THREE.Vector2(1, 1);
    private readonly pivot = new THREE.Vector3();
    private readonly tint = new THREE.Color(0xffffff);
    private readonly ambient = new THREE.AmbientLight();
    private readonly key = new THREE.DirectionalLight();
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly field: CampHeightfield;
    private readonly facts: PlotFacts;
    private readonly terrain: CampTerrain;
    private readonly props: Camp3dProps;
    /** The stage set's camera: the view maps its keys, pad and wheel onto it. */
    readonly stageCamera: StageSetCamera;
    /** A loaded billboard joins the scene once, when its sheet lands; `dispose` takes it out. */
    private readonly actors = new Home3dActorBillboards<Camp3dActor>(billboard => this.scene.add(billboard.mesh));
    /** Scratch for an actor's feet: `setAnchor` copies it. */
    private readonly anchor = new THREE.Vector3();
    /** This draw's animation clock, for `drawActor`. */
    private actorClock = 0;
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    private quality: ThreeQuality;
    private reducedMotion: boolean;
    private lastSize: [number, number, number] | null = null;
    private disposed = false;

    constructor(private readonly canvas: HTMLCanvasElement, private readonly options: Camp3dSceneOptions) {
        this.reducedMotion = options.reducedMotion ?? false;
        this.quality = options.quality ?? 'full';
        this.field = options.field;
        this.facts = options.source.facts();
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.renderer = this.createRenderer(canvas);
        // The context exists from here: a throw while the camp is built
        // would leave the view no scene to dispose, so free it before rethrowing.
        let terrain: CampTerrain | null = null;
        let props: Camp3dProps | null = null;
        try {
            this.renderer.outputColorSpace = THREE.SRGBColorSpace;
            // Contact shadows are blobs; a shadow pass is never paid for.
            this.renderer.shadowMap.enabled = false;
            this.scene.background = new THREE.Color(CAMP_3D.view.background);

            const { outdoor, keyPosition } = HOME_3D.lighting;
            this.ambient.color.set(outdoor.ambient.colour);
            this.ambient.intensity = outdoor.ambient.intensity;
            this.key.color.set(outdoor.key.colour);
            this.key.intensity = outdoor.key.intensity;
            this.key.position.set(keyPosition.x, keyPosition.y, keyPosition.z);
            this.scene.add(this.ambient, this.key);

            const { painting } = this.facts;
            terrain = buildCampTerrain(this.field, { painting: { w: painting.w, h: painting.h } });
            this.terrain = terrain;
            this.scene.add(terrain.mesh);
            if (painting.image) this.paintTerrain(painting.image);

            props = new Camp3dProps(this.facts, this.field, { load: art => this.loadArt(art) }, {
                sheets: options.sheets,
                gardenDay: options.gardenDay,
                defs: options.defs,
            });
            this.props = props;
            this.props.setShadowsVisible(CAMP_3D.quality[this.quality].contactShadows);
            this.scene.add(props.group);

            this.stageCamera = new StageSetCamera({ reducedMotion: this.reducedMotion, at: this.startPivot() });
        } catch (error) {
            this.disposed = true;
            props?.dispose();
            terrain?.dispose();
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

    /** The GPU boundary; headless tests keep the real camp, frame loop and camera. */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    }

    start(): void {
        if (this.raf || this.disposed) return;
        this.lastMs = performance.now();
        this.raf = requestAnimationFrame(this.frame);
    }

    /** `width`/`height` in device pixels; the density cap is the quality's. */
    resize(width: number, height: number, dpr: number): void {
        if (this.disposed || width <= 0 || height <= 0) return;
        const devicePixelRatio = Number.isFinite(dpr) ? Math.max(1, dpr) : 1;
        this.lastSize = [width, height, devicePixelRatio];
        this.renderer.setPixelRatio(Math.min(CAMP_3D.quality[this.quality].maxDevicePixelRatio, devicePixelRatio));
        this.renderer.setSize(Math.max(1, width / devicePixelRatio), Math.max(1, height / devicePixelRatio), false);
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
        this.renderer.getDrawingBufferSize(this.viewport);
    }

    /** Light: one pixel per CSS pixel and no contact shadows. The camp itself is the same. */
    setQuality(quality: ThreeQuality): void {
        if (this.disposed || quality === this.quality) return;
        this.quality = quality;
        this.props.setShadowsVisible(CAMP_3D.quality[quality].contactShadows);
        if (this.lastSize) this.resize(...this.lastSize);
    }

    get currentQuality(): ThreeQuality {
        return this.quality;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
        this.stageCamera.setReducedMotion(on);
    }

    frameCount(): number {
        return this.frames;
    }

    /** What the camp draws now: its props, and the actors loaded and asked for. */
    counts(): Camp3dPropsCounts & { readonly actors: number; readonly actorsShown: number } {
        return { ...this.props.counts(), actors: this.actors.ids().length, actorsShown: this.actors.billboards().length };
    }

    /** Where the lens is: the probe's view of the camera. */
    cameraState(): { readonly x: number; readonly y: number; readonly z: number } {
        const { x, y, z } = this.camera.position;
        return { x, y, z };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.actors.dispose();
        this.props.dispose();
        this.terrain.dispose();
        this.sprites.dispose();
        this.textures.dispose();
        this.renderer.dispose();
        this.renderer.renderLists.dispose();
        this.renderer.forceContextLoss();
        this.scene.clear();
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

    /** The camp painting over the ground, once it lands; generic grass until then, and if it never does. */
    private paintTerrain(image: string): void {
        void this.textures.image(image).then(
            texture => {
                if (this.disposed) return;
                const material = this.terrain.mesh.material;
                material.map = texture;
                material.color.set(0xffffff);
                material.needsUpdate = true;
            },
            () => undefined,
        );
    }

    private loadArt(art: Home3dArt): Promise<THREE.Texture> {
        if (art.kind === 'atlas') return this.textures.atlasFrame(art.base, art.frame);
        return art.region ? this.textures.imageRegion(art.image, art.region) : this.textures.image(art.image);
    }

    private readonly mountActor = async (actor: Camp3dActor): Promise<PmdBillboard> => {
        const sheet = await this.sprites.load(getPMDSpriteInfo(actor.species).spriteId, actor.animations, actor.variant);
        return new PmdBillboard(sheet, { facing: actor.facing, animation: actor.animation });
    };

    /** One mounted actor, this draw: stand it on the ground, face it, animate it. */
    private readonly drawActor = (actor: Camp3dActor, billboard: PmdBillboard): void => {
        const clock = this.actorClock;
        billboard.setAnchor(this.anchor.set(actor.anchor.x, actor.feetY, actor.anchor.z));
        billboard.facing = actor.facing;
        if (billboard.animationName !== actor.animation) billboard.play(actor.animation, clock);
        billboard.update(clock, {
            camera: this.camera,
            viewportPx: this.viewport,
            tint: this.tint,
            worldPerTexel: HOME_3D.worldPerTexel,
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
        // The plot's frame, once: the camera follows its leader and its
        // actors are drawn from it.
        const actors = camp3dActors(this.field, this.options.source.frame());
        const leader = actors[0];
        const pose = this.stageCamera.step(dt, leader ? leader.anchor : null);
        const { x, z } = this.stageCamera.pivot;
        const { worldPerPx } = this.field;
        this.pivot.set(x, this.field.heightAt(x / worldPerPx, z / worldPerPx) + CAMP_3D.view.pivotRise, z);
        placeOrbitCamera(this.camera, this.pivot, pose);
        this.props.stepHouse(nowMs, this.reducedMotion);
        // Cards face the view plane, at the camera's yaw (doc 56 §4).
        this.props.faceView(pose.az);
        this.actors.sync(actors, this.mountActor, nowMs);
        // Reduced motion holds every actor on its first frame.
        this.actorClock = this.reducedMotion ? 0 : nowMs;
        this.actors.each(this.drawActor);
        this.renderer.render(this.scene, this.camera);
        this.frames += 1;
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}
