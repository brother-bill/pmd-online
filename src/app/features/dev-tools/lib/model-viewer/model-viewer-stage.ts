import * as THREE from 'three';

import type { StageTime } from '../../../../shared/lib/three/stage-time';
import { getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { MODEL_REGISTRY, type ModelRow } from '../../../../shared/config/model-registry';
import { modelFileCandidates, type ModelManifest } from '../../../../shared/lib/graphics/model-tiers';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { applyMaterialGrade, materialGradeOf } from '../../../../shared/lib/three/material-grade';
import { MODEL_FILE, PmdModelLibrary, type ModelParser } from '../../../../shared/lib/three/pmd-model-library';
import { StageLightRig } from '../../../../shared/lib/three/stage-look';
import { StageSetCamera } from '../../../../shared/lib/three/stage-set-camera';
import type { ThreeQuality } from '../../../../shared/lib/three/three-quality.service';
import { ThreeStage } from '../../../../shared/lib/three/three-stage';
import { CAMP_3D } from '../../../home/config/camp-3d.config';
import { Camp3dLights, type Camp3dLampSource } from '../../../home/view-3d/camp/camp-3d-lights';
import { campStageRows } from '../../../home/view-3d/camp/camp-3d-look';
import { CAMP_TIMES, campTimeBlend } from '../../../home/view-3d/camp/camp-time-of-day';
import { home3dLampSources } from '../../../home/view-3d/home/home-3d-lamps';
import { home3dPiece } from '../../../home/view-3d/home/home-3d-layout';
import { home3dModelSpots, home3dStandModel, type Home3dModelSpot } from '../../../home/view-3d/home/home-3d-models';
import { MATERIAL_AUDIT, type MaterialAuditAngle } from '../../config/material-audit.config';
import { MODEL_VIEWER } from '../../config/model-viewer.config';
import {
    modelViewerFrame,
    type ModelViewerFacts,
    type ModelViewerFootprint,
    type ModelViewerRequest,
    type ModelViewerShown,
    type ModelViewerStage,
    type ModelViewerStageDeps,
} from './model-viewer';

/**
 * The model viewer's stage: a lazy chunk of its own, fetched the first time
 * a row is chosen (`model-viewer-chunk.spec.ts`). Nothing here is a second
 * copy of a view's machinery:
 *
 * - the renderer and its loop are `ThreeStage`'s, disposed with
 *   `forceContextLoss()` when the dialog closes;
 * - the model comes from `PmdModelLibrary` (HEAD on a file the manifest
 *   does not list, the tier fallback of `modelFileCandidates`), never a bare
 *   `GLTFLoader`; one library for the dialog's life, and each new model
 *   frees the files nothing stands as any more (`releaseUnused`);
 * - the first view, and Reset view, hold the whole model in frame
 *   (`modelViewerFrame`: the sphere round what stands, fitted to the
 *   narrower field of view, so a house's roof is never cut off and a pickup
 *   is not a speck);
 * - zoom is `StageSetCamera`'s; turning is a turntable under the model in
 *   eighths of a turn, all the way round (a model is not a painted set, so
 *   its back is worth seeing), eased as the camera's stops are and snapped
 *   under Reduce Motion;
 * - the light is the camp look's three rows (`CAMP_3D.look.times`) through
 *   the shared stage rig (`StageLightRig`, `shared/lib/three/stage-look.ts`),
 *   the camp's own fill, key and ACES exposure, and a furniture row that
 *   gives light lights the stage as the camp's do (`Camp3dLights` over
 *   `home3dLampSources`);
 * - "as placed" stands a second copy fitted as the room fits it
 *   (`home3dModelSpots` / `home3dStandModel` on a one-piece room).
 *
 * The material audit (#4820) shoots what stands here on a NEUTRAL stage
 * (`captureNeutral`): the same models from the same library, on a plain
 * backdrop under a fixed even light, from fixed angles, plus an unlit
 * albedo pass whose pixels it samples (the tier files' textures are KTX2,
 * so a color is read off a render, never off texture bytes).
 */

/** The turntable's center, which the key always lights, and how far off the key stands. */
const STAGE_CENTER = { x: 0, y: 0, z: 0 } as const;
const KEY_DISTANCE = 20;

/** One angle of the neutral stage: three square RGBA frames, rows top down. */
export interface NeutralShot {
    readonly width: number;
    readonly height: number;
    /** Lit on the neutral stage: what a reader looks at. */
    readonly lit: Uint8Array;
    /** Unlit (each mesh's map, base color and vertex colors only) over a black backdrop. */
    readonly albedoOnBlack: Uint8Array;
    /** The same over a white backdrop: where the two differ, the backdrop shows through. */
    readonly albedoOnWhite: Uint8Array;
}

/** What a headless spec swaps in: the GPU and the CDN. */
export interface ModelViewerStageSeams {
    readonly createRenderer?: (canvas: HTMLCanvasElement) => THREE.WebGLRenderer;
    readonly fetch?: typeof fetch;
    readonly createParser?: () => Promise<ModelParser>;
    /** The library's miss set; absent, one of the stage's own (so a miss is reported from this dialog's requests). */
    readonly misses?: Set<string>;
}

/** A shown placement: the clone, the turntable it spins on, and what was made for it alone. */
interface Placement {
    readonly clone: THREE.Object3D;
    readonly turntable: THREE.Group;
    /** Materials copied for the room fit (its grade must not tint the yard copy); freed with it. */
    readonly ownMaterials: readonly THREE.Material[];
}

/** The one-piece room a furniture row is fitted in, as the room's own code reads it. */
function sampleRoom(def: FurnitureDef): { room: RoomLayout; item: PlacedItem } {
    const item: PlacedItem = { instanceId: `model-viewer-${def.id}`, furnitureId: def.id, x: 2, y: 4, rot: 0, layer: def.layer };
    return { room: { id: 'model-viewer', w: 16, h: 16, placed: [item] }, item };
}

function boxSize(object: THREE.Object3D): THREE.Vector3 {
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    return box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
}

function round3(value: number): number {
    return Math.round(value * 1000) / 1000;
}

function vec(size: THREE.Vector3): { x: number; y: number; z: number } {
    return { x: round3(size.x), y: round3(size.y), z: round3(size.z) };
}

function smoothstep(t: number): number {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
}

/** Triangles, meshes and each texture's size under `root`. */
export function measureModel(root: THREE.Object3D): Pick<ModelViewerFacts, 'triangles' | 'meshes' | 'textures'> {
    let triangles = 0;
    let meshes = 0;
    const textures = new Set<THREE.Texture>();
    root.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        meshes += 1;
        const index = mesh.geometry.index;
        const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        triangles += Math.floor((index ? index.count : position?.count ?? 0) / 3);
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
            for (const value of Object.values(material ?? {})) {
                if ((value as Partial<THREE.Texture> | null)?.isTexture) textures.add(value as THREE.Texture);
            }
        }
    });
    return {
        triangles,
        meshes,
        textures: [...textures].map(texture => {
            const image = texture.image as { width?: number; height?: number } | null | undefined;
            return { width: image?.width ?? 0, height: image?.height ?? 0 };
        }),
    };
}

export class ModelViewerThreeStage implements ModelViewerStage {
    private readonly camera = new THREE.PerspectiveCamera(MODEL_VIEWER.fovDeg, 1, 0.02, 400);
    private readonly stage: ThreeStage;
    private readonly library: PmdModelLibrary;
    private readonly view = new StageSetCamera({ reducedMotion: false, config: MODEL_VIEWER.camera });
    private readonly misses: Set<string>;
    private readonly timedOut = new Set<string>();
    private readonly registry: Readonly<Record<string, ModelRow>>;
    private readonly manifest: Promise<ModelManifest | null>;

    /** The camp's light rig over its three rows; no fog and no shadow map on a turntable. */
    private readonly rig: StageLightRig<StageTime>;
    private readonly hemi: THREE.HemisphereLight;
    private readonly sun: THREE.DirectionalLight;
    private readonly lamps = new Camp3dLights();
    private readonly ground = new THREE.Group();
    private readonly pivot = new THREE.Vector3();

    private placements: Placement[] = [];
    /** What the camera holds in frame: the shown models' footprints, read at layout. */
    private footprints: ModelViewerFootprint[] = [];
    private look = new THREE.Vector3(0, 0.25, 0);
    private yaw = 0;
    private turning: { from: number; to: number; t: number } | null = null;
    /** Bumped by each `show`: a load overtaken by a later one is dropped. */
    private ticket = 0;
    private disposed = false;

    constructor(private readonly deps: ModelViewerStageDeps, seams: ModelViewerStageSeams = {}) {
        this.registry = deps.registry ?? MODEL_REGISTRY;
        this.misses = seams.misses ?? new Set<string>();
        this.view.setReducedMotion(deps.reducedMotion);
        this.stage = new ThreeStage<ThreeQuality>(deps.canvas, {
            camera: this.camera,
            draw: dt => this.draw(dt),
            onFrameError: error => deps.onFrameError(error),
            onContextLost: () => deps.onContextLost(),
            quality: 'full',
            ...(seams.createRenderer ? { createRenderer: seams.createRenderer } : {}),
        });
        // Read once for the dialog's life: the library and the "missing" report read the same answer.
        this.manifest = deps.manifest().catch(() => null);
        this.library = new PmdModelLibrary({
            resolveUrl: deps.resolveUrl,
            registry: this.registry,
            ...(deps.grades ? { grades: deps.grades } : {}),
            misses: this.misses,
            manifest: () => this.manifest,
            textureSupport: this.stage.renderer,
            onTimeout: (url, elapsedMs) => {
                this.timedOut.add(url);
                deps.onTimeout?.(url, elapsedMs);
            },
            ...(seams.fetch ? { fetch: seams.fetch } : {}),
            ...(seams.createParser ? { createParser: seams.createParser } : {}),
        });
        this.rig = new StageLightRig(this.stage.scene, campStageRows(CAMP_3D.look.times), { order: CAMP_TIMES, initial: campTimeBlend('day') });
        this.hemi = this.rig.fill;
        this.sun = this.rig.key;
        this.stage.scene.add(this.lamps.group, this.ground);
        // Every tier's light pool, as the camp draws it on High.
        this.lamps.applyGraphics({ modelTier: 'high', foliageDensity: 1 });
        this.setTime('day');
        this.buildGround(MODEL_VIEWER.minGridCells);
        this.stage.start();
    }

    async show(request: ModelViewerRequest): Promise<ModelViewerShown> {
        if (this.disposed) return { kind: 'stale' };
        const ticket = ++this.ticket;
        const row = this.registry[request.id];
        if (!row || row.status !== 'shipped') {
            this.clearPlacements();
            this.library.releaseUnused([]);
            return row ? { kind: 'placeholder' } : { kind: 'missing', urls: [] };
        }
        this.library.setTier(request.tier);
        const empty = new THREE.Object3D();
        const model = await this.library.load(request.id, empty);
        if (ticket !== this.ticket || this.disposed) return this.overtaken();
        if (model === empty) {
            this.clearPlacements();
            this.library.releaseUnused([]);
            return this.whyMissing(request, row);
        }

        const def = request.placed ? getFurnitureDef(request.id) : undefined;
        const spot = def ? this.roomSpot(def) : null;
        // The same template again: a clone, no request.
        const second = spot ? await this.library.load(request.id, empty) : null;
        if (ticket !== this.ticket || this.disposed) return this.overtaken();

        this.clearPlacements();
        const yard = this.place(model, []);
        let room: ModelViewerFacts['room'] = null;
        if (spot && second && second !== empty) {
            const ownMaterials = ownMaterialsOf(second);
            const holder = home3dStandModel(second, spot);
            holder.position.set(0, 0, 0);
            const placement = this.place(holder, ownMaterials, second);
            room = {
                size: vec(boxSize(placement.turntable)),
                footprint: { w: spot.w, d: spot.d },
                pictureHeight: round3(spot.maxH),
            };
        }
        this.library.releaseUnused(this.placements.map(placement => placement.clone));
        this.layOut();
        this.lightPieces(getFurnitureDef(request.id));

        const url = String(model.userData[MODEL_FILE] ?? '');
        const file = this.library.stats().files.find(entry => entry.url === url);
        return {
            kind: 'loaded',
            facts: {
                url,
                tier: file?.tier ?? null,
                bytes: file?.bytes ?? null,
                ...measureModel(model),
                size: vec(boxSize(yard.turntable)),
                room,
            },
        };
    }

    setTime(time: StageTime): void {
        const blend = campTimeBlend(time);
        this.rig.setBlend(blend);
        this.rig.follow(STAGE_CENTER, KEY_DISTANCE);
        this.rig.applyTo(this.stage.renderer);
        this.stage.scene.background = new THREE.Color(CAMP_3D.look.times[time].horizon);
        this.lamps.setTime(blend);
    }

    turn(direction: -1 | 1): void {
        const to = (this.turning?.to ?? this.yaw) + Math.sign(direction) * MODEL_VIEWER.turnStep;
        this.aimYaw(to);
    }

    zoom(direction: -1 | 1): void {
        this.view.zoomStep(direction);
    }

    wheel(deltaPx: number): void {
        this.view.wheel(deltaPx);
    }

    reset(): void {
        this.view.recentre();
        // The nearest whole turn: front on, without unwinding every turn taken.
        const current = this.turning?.to ?? this.yaw;
        this.aimYaw(Math.round(current / (Math.PI * 2)) * Math.PI * 2);
    }

    resize(width: number, height: number, dpr: number): void {
        const size = this.stage.resize(width, height, dpr);
        if (!size) return;
        const aspect = size.cssWidth / size.cssHeight;
        if (aspect === this.camera.aspect) return;
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();
        // A narrower stage needs the camera further back to keep the model whole.
        if (this.footprints.length) this.frame();
    }

    /**
     * Shoot what stands on the stage (call `show` first, not "as placed")
     * from each angle on the neutral stage: the lit frame and the two
     * albedo frames (`NeutralShot`). Synchronous, so the stage's own loop
     * never draws between a render and its read-back, and everything the
     * neutral stage changes (the backdrop, the light, the grid, the lamps,
     * the tone mapping, the turn, the drawing buffer, each mesh's material)
     * is put back before it returns.
     */
    captureNeutral(angles: readonly MaterialAuditAngle[], sizePx: number = MATERIAL_AUDIT.shotPx): NeutralShot[] {
        if (this.disposed || !this.placements.length) return [];
        const renderer = this.stage.renderer;
        const scene = this.stage.scene;
        const look = MATERIAL_AUDIT.look;
        const saved = {
            background: scene.background,
            toneMapping: renderer.toneMapping,
            exposure: renderer.toneMappingExposure,
            hemiSky: this.hemi.color.clone(),
            hemiGround: this.hemi.groundColor.clone(),
            hemiIntensity: this.hemi.intensity,
            sun: this.sun.color.clone(),
            sunIntensity: this.sun.intensity,
            sunPosition: this.sun.position.clone(),
            lamps: this.lamps.group.visible,
            ground: this.ground.visible,
            yaw: this.yaw,
        };
        const backdrop = new THREE.Color(look.background);
        const black = new THREE.Color(0x000000);
        const white = new THREE.Color(0xffffff);
        const camera = new THREE.PerspectiveCamera(MATERIAL_AUDIT.fovDeg, 1, 0.01, 100);
        const meshes = this.placements.flatMap(placement => meshesUnder(placement.turntable));
        const originals = meshes.map(mesh => mesh.material);
        const albedo = meshes.map(mesh => albedoMaterialFor(mesh.material));
        try {
            this.setYaw(0);
            this.ground.visible = false;
            this.lamps.group.visible = false;
            renderer.toneMapping = THREE.NoToneMapping;
            renderer.toneMappingExposure = 1;
            this.hemi.color.setHex(look.hemiSky);
            this.hemi.groundColor.setHex(look.hemiGround);
            this.hemi.intensity = look.hemiIntensity;
            this.sun.color.setHex(look.key);
            this.sun.intensity = look.keyIntensity;
            renderer.setPixelRatio(1);
            renderer.setSize(sizePx, sizePx, false);

            const sphere = this.standingSphere();
            const shots: NeutralShot[] = [];
            for (const angle of angles) {
                neutralCamera(camera, sphere, angle);
                // The key keeps its place relative to the camera, so each angle is lit alike.
                const key = new THREE.Vector3(look.keyFrom.x, look.keyFrom.y, look.keyFrom.z).normalize().multiplyScalar(20);
                key.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(angle.azimuthDeg));
                this.sun.position.copy(sphere.center).add(key);
                this.sun.target.position.copy(sphere.center);
                this.sun.target.updateMatrixWorld();

                scene.background = backdrop;
                const lit = this.renderAndRead(camera, sizePx);
                meshes.forEach((mesh, i) => (mesh.material = albedo[i]));
                scene.background = black;
                const albedoOnBlack = this.renderAndRead(camera, sizePx);
                scene.background = white;
                const albedoOnWhite = this.renderAndRead(camera, sizePx);
                meshes.forEach((mesh, i) => (mesh.material = originals[i]));
                shots.push({ width: sizePx, height: sizePx, lit, albedoOnBlack, albedoOnWhite });
            }
            return shots;
        } finally {
            meshes.forEach((mesh, i) => (mesh.material = originals[i]));
            for (const materials of albedo) for (const material of Array.isArray(materials) ? materials : [materials]) material.dispose();
            scene.background = saved.background;
            renderer.toneMapping = saved.toneMapping;
            renderer.toneMappingExposure = saved.exposure;
            this.hemi.color.copy(saved.hemiSky);
            this.hemi.groundColor.copy(saved.hemiGround);
            this.hemi.intensity = saved.hemiIntensity;
            this.sun.color.copy(saved.sun);
            this.sun.intensity = saved.sunIntensity;
            this.sun.position.copy(saved.sunPosition);
            this.sun.target.position.set(0, 0, 0);
            this.lamps.group.visible = saved.lamps;
            this.ground.visible = saved.ground;
            this.setYaw(saved.yaw);
            this.stage.refit();
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.ticket += 1;
        this.clearPlacements();
        this.library.dispose();
        this.lamps.dispose();
        this.rig.dispose();
        this.clearGround();
        this.stage.dispose();
    }

    /** The turntable's yaw now, radians: for a spec. */
    get turntableYaw(): number {
        return this.yaw;
    }

    /** The lens, as the last frame placed it: for a spec. */
    get lens(): THREE.PerspectiveCamera {
        return this.camera;
    }

    /** What stands on the stage: for a spec. */
    get standing(): readonly THREE.Object3D[] {
        return this.placements.map(placement => placement.clone);
    }

    // ─── internals ───

    /** The sphere round everything standing, unturned. */
    private standingSphere(): THREE.Sphere {
        const box = new THREE.Box3();
        for (const placement of this.placements) {
            placement.turntable.updateMatrixWorld(true);
            box.expandByObject(placement.turntable);
        }
        const sphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), MODEL_VIEWER.minFitRadius) : box.getBoundingSphere(new THREE.Sphere());
        sphere.radius = Math.max(sphere.radius, MODEL_VIEWER.minFitRadius);
        return sphere;
    }

    /** Draw one frame into the canvas and read it straight back, rows top down (GL reads bottom up). */
    private renderAndRead(camera: THREE.Camera, sizePx: number): Uint8Array {
        const renderer = this.stage.renderer;
        renderer.setRenderTarget(null);
        renderer.render(this.stage.scene, camera);
        const gl = renderer.getContext();
        const raw = new Uint8Array(sizePx * sizePx * 4);
        gl.readPixels(0, 0, sizePx, sizePx, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        const rows = new Uint8Array(raw.length);
        const stride = sizePx * 4;
        for (let y = 0; y < sizePx; y++) rows.set(raw.subarray((sizePx - 1 - y) * stride, (sizePx - y) * stride), y * stride);
        return rows;
    }

    private overtaken(): ModelViewerShown {
        // A file that landed after the later request's release is freed now.
        if (!this.disposed) this.library.releaseUnused(this.placements.map(placement => placement.clone));
        return { kind: 'stale' };
    }

    private async whyMissing(request: ModelViewerRequest, row: ModelRow): Promise<ModelViewerShown> {
        const manifest = await this.manifest;
        const urls = modelFileCandidates(request.id, row, request.tier, manifest).map(candidate => this.deps.resolveUrl(candidate.path));
        const late = urls.find(url => this.timedOut.has(url));
        if (late) {
            this.timedOut.delete(late);
            return { kind: 'timeout', url: late };
        }
        return { kind: 'missing', urls: urls.filter(url => this.misses.has(url)) };
    }

    /** The spot the room would stand this row on, or null for a row no room stands as a model. */
    private roomSpot(def: FurnitureDef): Home3dModelSpot | null {
        const { room } = sampleRoom(def);
        return home3dModelSpots(room).find(spot => spot.modelId === def.id) ?? null;
    }

    private place(object: THREE.Object3D, ownMaterials: readonly THREE.Material[], clone: THREE.Object3D = object): Placement {
        const turntable = new THREE.Group();
        turntable.rotation.y = this.yaw;
        turntable.add(object);
        this.stage.scene.add(turntable);
        const placement: Placement = { clone, turntable, ownMaterials };
        this.placements.push(placement);
        return placement;
    }

    /** Side by side on the x axis (the yard copy left), the grid sized round them, the camera fitted. */
    private layOut(): void {
        // Each placement's box in its turntable's own frame (no turn, no offset).
        const boxes = this.placements.map(placement => {
            const { position, rotation } = placement.turntable;
            const yaw = rotation.y;
            rotation.y = 0;
            position.set(0, 0, 0);
            placement.turntable.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(placement.turntable);
            rotation.y = yaw;
            return box.isEmpty() ? new THREE.Box3(new THREE.Vector3(), new THREE.Vector3()) : box;
        });
        // Each turns about its own axis, so a pair stands a full sweep apart and never collides mid-turn.
        const reaches = boxes.map(horizontalReach);
        const widths = reaches.map(reach => reach * 2);
        const total = widths.reduce((sum, w) => sum + w, 0) + MODEL_VIEWER.pairGap * Math.max(0, widths.length - 1);
        let x = -total / 2;
        this.placements.forEach((placement, i) => {
            placement.turntable.position.set(widths.length > 1 ? x + widths[i] / 2 : 0, 0, 0);
            x += widths[i] + MODEL_VIEWER.pairGap;
        });
        this.footprints = this.placements.map((placement, i) => ({
            x: placement.turntable.position.x,
            reach: reaches[i],
            minY: boxes[i].min.y,
            maxY: boxes[i].max.y,
        }));
        const reach = this.footprints.reduce((most, f) => Math.max(most, Math.abs(f.x) + f.reach), 0);
        const extent = Math.max(reach * 2, MODEL_VIEWER.cellWorld);
        const cells = Math.ceil(extent / MODEL_VIEWER.cellWorld) + MODEL_VIEWER.gridMarginCells * 2;
        this.buildGround(Math.max(MODEL_VIEWER.minGridCells, cells + (cells % 2)));
        this.frame();
    }

    /** Aim at the shown models' middle and stand back until all of them are in frame; Reset view comes back here. */
    private frame(): void {
        const frame = modelViewerFrame(this.footprints, this.camera.fov, this.camera.aspect);
        this.look.set(frame.target.x, frame.target.y, frame.target.z);
        this.view.fitTo(frame.distance);
    }

    /** A row that gives light lights the stage at each placement, as the camp's pieces do. */
    private lightPieces(def: FurnitureDef | undefined): void {
        const sources: Camp3dLampSource[] = [];
        if (def?.emissive) {
            const { room, item } = sampleRoom(def);
            const piece = home3dPiece(room, item);
            const light = piece ? home3dLampSources([piece])[0] : undefined;
            if (light && piece) {
                this.placements.forEach((placement, i) => {
                    sources.push({
                        ...light,
                        id: `${light.id}-${i}`,
                        x: placement.turntable.position.x,
                        y: light.y - piece.y,
                        z: 0,
                        ground: 0,
                        fire: false,
                    });
                });
            }
        }
        this.lamps.setSources(sources);
    }

    private clearPlacements(): void {
        for (const placement of this.placements) {
            placement.turntable.removeFromParent();
            for (const material of placement.ownMaterials) material.dispose();
        }
        // The clones' geometry, materials and textures are the library's (`releaseUnused`, `dispose`).
        this.placements = [];
        this.footprints = [];
        this.lamps.setSources([]);
    }

    private buildGround(cells: number): void {
        this.clearGround();
        const size = cells * MODEL_VIEWER.cellWorld;
        const grid = new THREE.GridHelper(size, cells, MODEL_VIEWER.colors.gridCentre, MODEL_VIEWER.colors.grid);
        grid.position.y = 0.002;
        const cell = new THREE.Mesh(
            new THREE.PlaneGeometry(MODEL_VIEWER.cellWorld, MODEL_VIEWER.cellWorld),
            new THREE.MeshBasicMaterial({ color: MODEL_VIEWER.colors.cell, transparent: true, opacity: MODEL_VIEWER.cellOpacity, depthWrite: false }),
        );
        cell.rotation.x = -Math.PI / 2;
        cell.position.set(MODEL_VIEWER.cellWorld / 2, 0.001, MODEL_VIEWER.cellWorld / 2);
        this.ground.add(grid, cell);
    }

    private clearGround(): void {
        for (const child of [...this.ground.children]) {
            child.removeFromParent();
            const mesh = child as THREE.Mesh;
            mesh.geometry?.dispose();
            const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
            for (const material of materials) material.dispose();
        }
    }

    private aimYaw(to: number): void {
        if (this.deps.reducedMotion || MODEL_VIEWER.turnSec <= 0) {
            this.turning = null;
            this.setYaw(to);
            return;
        }
        this.turning = { from: this.yaw, to, t: 0 };
    }

    private setYaw(yaw: number): void {
        this.yaw = yaw;
        for (const placement of this.placements) placement.turntable.rotation.y = yaw;
    }

    private draw(dtSec: number): void {
        if (this.turning) {
            this.turning.t += dtSec;
            const { from, to, t } = this.turning;
            if (t >= MODEL_VIEWER.turnSec) {
                this.turning = null;
                this.setYaw(to);
            } else {
                this.setYaw(from + (to - from) * smoothstep(t / MODEL_VIEWER.turnSec));
            }
        }
        const pose = this.view.step(dtSec, null);
        this.pivot.set(this.view.pivot.x + this.look.x, this.look.y, this.view.pivot.z + this.look.z);
        placeOrbitCamera(this.camera, this.pivot, pose);
        this.sun.target.position.set(0, 0, 0);
        this.lamps.step(performance.now(), this.deps.reducedMotion, { x: 0, z: 0 });
        // The camp's grade for this draw: one uniform per page, whichever view drew last (`stage-grade.ts`).
        this.rig.applyGrade(this.stage.renderer);
    }
}

/** Every mesh under `root`. */
function meshesUnder(root: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    root.traverse(child => {
        if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    });
    return meshes;
}

/**
 * The albedo pass's stand-in for a mesh's material: unlit, with the same
 * map, base color, vertex colors, color grade, sides and alpha, so what reaches the
 * frame is the surface's own color and no light's. Its maps stay the
 * library's; only the stand-in is freed.
 */
export function albedoMaterialFor(material: THREE.Material | THREE.Material[]): THREE.Material | THREE.Material[] {
    if (Array.isArray(material)) return material.map(one => albedoMaterialFor(one) as THREE.Material);
    const source = material as THREE.Material & { map?: THREE.Texture | null; color?: THREE.Color; alphaMap?: THREE.Texture | null };
    const albedo = new THREE.MeshBasicMaterial({
        map: source.map ?? null,
        alphaMap: source.alphaMap ?? null,
        color: source.color ? source.color.clone() : new THREE.Color(0xffffff),
        vertexColors: source.vertexColors,
        side: source.side,
        transparent: source.transparent,
        opacity: source.opacity,
        alphaTest: source.alphaTest,
        toneMapped: false,
    });
    // A graded model's albedo is its graded color: the audit measures what a player sees.
    const grade = materialGradeOf(source);
    if (grade) applyMaterialGrade(albedo, grade);
    return albedo;
}

/** Stand `camera` where the sphere fills its view `MATERIAL_AUDIT.fitMargin` times over, from `angle`. */
export function neutralCamera(camera: THREE.PerspectiveCamera, sphere: THREE.Sphere, angle: MaterialAuditAngle): void {
    const distance = (sphere.radius * MATERIAL_AUDIT.fitMargin) / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2);
    const azimuth = THREE.MathUtils.degToRad(angle.azimuthDeg);
    const elevation = THREE.MathUtils.degToRad(angle.elevationDeg);
    camera.position.set(
        sphere.center.x + distance * Math.sin(azimuth) * Math.cos(elevation),
        sphere.center.y + distance * Math.sin(elevation),
        sphere.center.z + distance * Math.cos(azimuth) * Math.cos(elevation),
    );
    camera.near = Math.max(0.01, distance - sphere.radius * 2);
    camera.far = distance + sphere.radius * 2;
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    camera.lookAt(sphere.center);
    camera.updateMatrixWorld(true);
}

/** The farthest a box reaches from the vertical axis through its frame's origin: its corners' ground distance. */
function horizontalReach(box: THREE.Box3): number {
    const x = Math.max(Math.abs(box.min.x), Math.abs(box.max.x));
    const z = Math.max(Math.abs(box.min.z), Math.abs(box.max.z));
    return Math.hypot(x, z);
}

/** Give a clone materials of its own, so a grade set on them reaches no other placement; returns the copies. */
function ownMaterialsOf(root: THREE.Object3D): THREE.Material[] {
    const copies: THREE.Material[] = [];
    root.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(material => {
                const copy = material.clone();
                copies.push(copy);
                return copy;
            });
        } else if (mesh.material) {
            const copy = mesh.material.clone();
            copies.push(copy);
            mesh.material = copy;
        }
    });
    return copies;
}

/** The factory the dialog's loader hands back (`MODEL_VIEWER_STAGE_LOADER`). */
export function createModelViewerStage(deps: ModelViewerStageDeps): ModelViewerStage {
    return new ModelViewerThreeStage(deps);
}
