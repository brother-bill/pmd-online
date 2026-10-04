import * as THREE from 'three';

import { roomTiles } from '../../core/scenes/restaurant/restaurant-map';
import { BALANCE } from '../../shared/config/balance.config';
import { CAFE_3D, type Cafe3dQuality } from '../../shared/config/cafe-3d.config';
import {
    CAFE_COUNTER_ART,
    CAFE_FURNITURE,
    CAFE_STATION_ART,
    CAFE_VESSEL_ART,
    cafeCounterArt,
    type CafeObjectArt,
} from '../../shared/config/restaurant/cafe-furniture';
import { dishTexture, getDish } from '../../shared/config/recipes.config';
import { getFurnitureDef } from '../../shared/config/furniture-registry';
import { compileKitchenGrid, type KitchenGrid, type StationDef } from '../../shared/lib/kitchen/kitchen-grid';
import { componentKey, vesselDoneAt, vesselStage } from '../../shared/lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import { cookTicks, dishFor } from '../../shared/lib/kitchen/kitchen-recipes';
import { chopWork } from '../../shared/lib/kitchen/kitchen-work';
import { itemTexture } from '../../core/scenes/restaurant/stations/kitchen-item-art';
import { CUSTOMER_ANIMATIONS, HUB_NPC_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../shared/lib/three/pmd-billboard';
import { PmdSpriteSheets, type PmdSpriteSheet } from '../../shared/lib/three/pmd-sprite-sheets';
import { getPMDSpriteInfo } from '../../shared/lib/pokemon-data';
import type { SpriteVariant } from '../../shared/lib/dungeon/dungeon-player/sprite-variant';
import { summariseCafe3dBench, type Cafe3dBench } from './cafe-3d-bench';
import type { OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';
import { cafe3dFacingCell, cafe3dPanFor, cafe3dSoundCues } from './cafe-3d-cues';
import type { Cafe3dSoundCue } from './cafe-3d-cues';
import { cafe3dChefAt, cafe3dCustomerAt, cafe3dMoved, type Cafe3dFrame, type Cafe3dPoint } from './cafe-3d-interpolation';

export interface Cafe3dSceneOptions {
    readonly resolveAssetUrl: (relative: string) => string;
    readonly camera: { step(dtSec: number): Readonly<OrbitPose> };
    /** The two ticks to draw between, read once per animation frame (`Cafe3dFrame`). */
    readonly onFrame: (dtSec: number) => Cafe3dFrame;
    readonly onContextLost: () => void;
    readonly onSound?: (cue: Cafe3dSoundCue, pan: number) => void;
    readonly reducedMotion?: boolean;
    /**
     * A chef's coat by its seat's peer id — ours off the roster, a
     * teammate's off their presence (the view's `chefCoat`, as the 2D
     * `KitchenView`'s `coatFor`). Only `shiny` is drawn: the café is town,
     * so never a mega. Base coat by default.
     */
    readonly coatFor?: (peer: string) => SpriteVariant;
}

interface TokenAsset {
    readonly relative: string;
    readonly w: number;
    readonly h: number;
}

interface TokenDescriptor {
    readonly kind: string;
    readonly asset?: TokenAsset;
    readonly colour: number;
}

interface TokenVisual {
    readonly root: THREE.Group;
    readonly signature: string;
}

interface ProgressVisual {
    readonly ring: THREE.Mesh;
    marker: THREE.Object3D;
    ratio: number;
    status: ProgressStatus;
}

interface OrderVisual {
    readonly root: THREE.Group;
    readonly icon: THREE.Sprite;
    readonly material: THREE.SpriteMaterial;
    signature: string;
}

interface ChefVisual {
    readonly billboard: PmdBillboard;
    readonly signature: string;
    mode: 'idle' | 'walk' | 'work';
    facing: { x: number; z: number };
}

interface CustomerVisual {
    readonly billboard: PmdBillboard;
    readonly signature: string;
    cue: THREE.Object3D;
    cueKind: CustomerCueKind;
    mode: 'idle' | 'walk' | 'eat';
    facing: { x: number; z: number };
}

type ProgressStatus = 'none' | 'working' | 'done' | 'warning' | 'burnt';
type CustomerCueKind = 'idle' | 'attention' | 'order' | 'eating' | 'angry';

const WORLD_Y = {
    stationTop: 0.17,
    token: 0.34,
    order: 0.5,
    progress: 0.56,
    held: 0.62,
} as const;

const PROGRESS_COLOURS = {
    work: 0xffb347,
    wash: 0x7fd3ff,
    done: 0x5ad16a,
    warning: 0xffb020,
    burnt: 0x5d5d5d,
} as const;

/** The shared PMD resolver's Substitute sheet, used when a CDN sheet fails. */
const PLACEHOLDER_SPRITE_ID = '0000';

/** Three.js renderer over the existing blueprint and pure kitchen state. */
export class Cafe3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly room = new THREE.Group();
    private readonly decor = new THREE.Group();
    private readonly dynamic = new THREE.Group();
    private readonly camera = new THREE.PerspectiveCamera(CAFE_3D.cameraFovDeg, 1, CAFE_3D.cameraNear, CAFE_3D.cameraFar);
    private readonly viewport = new THREE.Vector2(1, 1);
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly ambient = new THREE.AmbientLight(0xfff1d2, 2.4);
    private readonly key = new THREE.DirectionalLight(0xffdf9b, 3.1);
    private readonly tint = new THREE.Color(0xffffff);
    private readonly centre = new THREE.Vector3();
    private readonly stationTokens = new Map<string, TokenVisual>();
    private readonly heldTokens = new Map<string, TokenVisual>();
    private readonly progress = new Map<number, ProgressVisual>();
    private readonly orders = new Map<number, OrderVisual>();
    private readonly chefs = new Map<number, ChefVisual>();
    private readonly customers = new Map<string, CustomerVisual>();
    private readonly target = makeTargetVisual();
    private readonly sheetLoads = new Map<string, Promise<PmdSpriteSheet>>();
    /** Rejected loads stay negative for this renderer session. */
    private readonly failedSheets = new Map<string, Error>();
    private readonly chefMounts = new Map<string, Promise<boolean>>();
    private readonly customerMounts = new Map<string, Promise<boolean>>();
    private state: KitchenState;
    private activeCustomerKeys = new Set<string>();
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    private benchFrames: number[] | null = null;
    private benchTimer: ReturnType<typeof setTimeout> | null = null;
    private benchResolve: ((bench: Cafe3dBench | null) => void) | null = null;
    private disposed = false;
    private night = false;
    private roomKey = '';
    private quality: Cafe3dQuality = 'full';
    private reducedMotion = false;
    /** The last resize is replayed when Auto changes the DPR cap. */
    private lastSize: [number, number, number] | null = null;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        initial: KitchenState,
        private readonly options: Cafe3dSceneOptions,
    ) {
        this.state = initial;
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.scene.background = new THREE.Color(0xbad7d1);
        this.key.position.set(-4, 8, 5);
        this.scene.add(this.ambient, this.key, this.room, this.decor, this.dynamic);
        this.dynamic.add(this.target);
        this.target.visible = false;
        this.reducedMotion = options.reducedMotion ?? false;
        this.buildRoom(initial);
        this.roomKey = roomKeyOf(initial);
        this.preloadCustomerSpecies(initial);
        canvas.addEventListener('webglcontextlost', this.contextLost, false);
    }

    async showChef(dexId: string): Promise<boolean> {
        const chef = this.state.chefs[0];
        // The roster is authoritative. Keep the id as a guard for the
        // existing view API, but never let it become a second identity source.
        if (!chef || resolveCafe3dSpriteId(chef.species) !== resolveCafe3dSpriteId(dexId)) return false;
        return this.mountChef(0, chef, this.chefShiny(chef));
    }

    start(): void {
        if (this.raf || this.disposed) return;
        this.lastMs = performance.now();
        this.raf = requestAnimationFrame(this.frame);
    }

    resize(width: number, height: number, dpr: number): void {
        if (this.disposed || width <= 0 || height <= 0) return;
        const devicePixelRatio = Number.isFinite(dpr) ? Math.max(1, dpr) : 1;
        this.lastSize = [width, height, devicePixelRatio];
        const maxRatio = this.quality === 'light' ? CAFE_3D.light.maxDevicePixelRatio : CAFE_3D.maxDevicePixelRatio;
        const ratio = Math.min(maxRatio, devicePixelRatio);
        this.renderer.setPixelRatio(ratio);
        this.renderer.setSize(Math.max(1, width / devicePixelRatio), Math.max(1, height / devicePixelRatio), false);
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
        this.renderer.getDrawingBufferSize(this.viewport);
    }

    /**
     * Light keeps the kitchen silhouettes and state markers, but drops the
     * decorative furniture/grid and halves the phone's pixel-density cap.
     * Nothing in the kitchen session or its 20 Hz clock is changed here.
     */
    setQuality(quality: Cafe3dQuality): void {
        if (this.disposed || quality === this.quality) return;
        this.quality = quality;
        this.decor.visible = quality === 'full' || CAFE_3D.light.showDecor;
        if (this.lastSize) this.resize(...this.lastSize);
    }

    get currentQuality(): Cafe3dQuality {
        return this.quality;
    }

    setNight(on: boolean): void {
        this.night = on;
        this.scene.background = new THREE.Color(on ? 0x192743 : 0xbad7d1);
        this.ambient.color.set(on ? 0x6679ad : 0xfff1d2);
        this.ambient.intensity = on ? 1.5 : 2.4;
        this.key.color.set(on ? 0xffc978 : 0xffdf9b);
        this.key.intensity = on ? 2.2 : 3.1;
    }

    get isNight(): boolean {
        return this.night;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    frameCount(): number {
        return this.frames;
    }

    /**
     * Measure rendered frames against wall time. The result is intentionally
     * renderer-only; the caller uses it to choose detail, never to alter the
     * kitchen machine's tick cadence.
     */
    bench(ms: number): Promise<Cafe3dBench | null> {
        if (this.disposed) return Promise.resolve(null);
        this.finishBench(null);
        const frames: number[] = [];
        this.benchFrames = frames;
        const from = performance.now();
        return new Promise(resolve => {
            this.benchResolve = resolve;
            this.benchTimer = setTimeout(() => {
                if (this.benchFrames === frames) this.benchFrames = null;
                this.benchTimer = null;
                this.benchResolve = null;
                if (this.disposed) {
                    resolve(null);
                    return;
                }
                const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                const { calls, triangles } = this.renderer.info.render;
                resolve(summariseCafe3dBench(frames, performance.now() - from, buffer, calls, triangles));
            }, Math.max(0, ms));
        });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.finishBench(null);
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        for (const visual of this.chefs.values()) visual.billboard.dispose();
        for (const visual of this.customers.values()) {
            visual.billboard.dispose();
            disposeObject(visual.cue);
        }
        this.chefs.clear();
        this.customers.clear();
        this.sheetLoads.clear();
        this.failedSheets.clear();
        this.chefMounts.clear();
        this.customerMounts.clear();
        for (const token of this.stationTokens.values()) disposeObject(token.root);
        for (const token of this.heldTokens.values()) disposeObject(token.root);
        for (const order of this.orders.values()) disposeObject(order.root);
        for (const visual of this.progress.values()) {
            disposeObject(visual.ring);
            disposeObject(visual.marker);
        }
        this.stationTokens.clear();
        this.heldTokens.clear();
        this.orders.clear();
        this.progress.clear();
        this.sprites.dispose();
        this.textures.dispose();
        this.scene.traverse(object => {
            const mesh = object as THREE.Mesh;
            mesh.geometry?.dispose();
            const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
            for (const material of materials) material.dispose();
        });
        this.renderer.dispose();
        this.renderer.renderLists.dispose();
        this.renderer.forceContextLoss();
        this.room.clear();
        this.decor.clear();
        this.dynamic.clear();
        this.scene.clear();
    }

    private buildRoom(state: KitchenState): void {
        const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
        const cell = CAFE_3D.cellWorld;
        const ox = -(grid.w * cell) / 2;
        const oz = -(grid.h * cell) / 2;
        this.centre.set(0, 0.2, 0);
        const tiles = roomTiles(grid.w, grid.h, grid.kinds);
        const atlas = `tilesets/${CAFE_3D.paletteTileset}/dungeon-atlas`;

        grid.kinds.forEach((kind, c) => {
            const x = ox + (c % grid.w + 0.5) * cell;
            const z = oz + (Math.floor(c / grid.w) + 0.5) * cell;
            const tile = tiles[c];
            const floorMaterial = new THREE.MeshLambertMaterial({ color: tile.section === 'wall' ? 0x8f7157 : 0xc9ad75 });
            const floor = new THREE.Mesh(new THREE.PlaneGeometry(cell, cell), floorMaterial);
            floor.rotation.x = -Math.PI / 2;
            floor.position.set(x, 0, z);
            this.room.add(floor);
            void this.textures
                .atlasFrame(atlas, `tileset_${CAFE_3D.paletteVariant}_${tile.section}_${tile.index}`)
                .then(texture => {
                    if (this.disposed) return;
                    floorMaterial.map = texture;
                    floorMaterial.color.set(0xffffff);
                    floorMaterial.needsUpdate = true;
                })
                .catch(() => undefined);

            if (kind === 'wall' || kind === 'partition') {
                const wall = new THREE.Mesh(
                    new THREE.BoxGeometry(cell, CAFE_3D.wallHeight, cell),
                    new THREE.MeshLambertMaterial({ color: 0x866348 }),
                );
                wall.position.set(x, CAFE_3D.wallHeight / 2, z);
                this.room.add(wall);
                return;
            }

            const stationIndex = grid.stationAt[c];
            const station = stationIndex >= 0 ? grid.stations[stationIndex] : undefined;
            if (station && station.kind !== 'table' && station.kind !== 'crate') {
                this.buildStation(grid, station, c, x, z);
                return;
            }
            this.buildFurniture(kind, x, z, cell);
        });

        const gridHelper = new THREE.GridHelper(Math.max(grid.w, grid.h) * cell, Math.max(grid.w, grid.h), 0x5b4635, 0x8e765d);
        gridHelper.position.y = 0.004;
        this.decor.add(gridHelper);
    }

    /** Planning edits are state, so the 3D room must follow the committed grid. */
    private syncRoom(state: KitchenState): void {
        const nextKey = roomKeyOf(state);
        if (nextKey === this.roomKey) return;
        for (const child of [...this.room.children]) disposeObject(child);
        for (const child of [...this.decor.children]) disposeObject(child);
        this.room.clear();
        this.decor.clear();
        this.buildRoom(state);
        this.roomKey = nextKey;
    }

    private buildStation(grid: KitchenGrid, station: StationDef, cellIndex: number, x: number, z: number): void {
        const cell = CAFE_3D.cellWorld;
        const base = cafeCounterArt(grid.kinds, cellIndex, grid.w) ?? CAFE_COUNTER_ART.middle;
        const blockMaterial = new THREE.MeshLambertMaterial({ color: 0x8a6a4d });
        const block = new THREE.Mesh(
            new THREE.BoxGeometry(cell * 0.94, WORLD_Y.stationTop, cell * 0.94),
            blockMaterial,
        );
        block.position.set(x, WORLD_Y.stationTop / 2, z);
        this.room.add(block);
        void this.textures.image(`objects/${base.texture}.png`).then(texture => {
            if (this.disposed) return;
            blockMaterial.map = texture;
            blockMaterial.color.set(0xffffff);
            blockMaterial.needsUpdate = true;
        }).catch(() => undefined);
        this.addTopDecal(base, x, WORLD_Y.stationTop + 0.006, z);

        const appliance = CAFE_STATION_ART[station.kind];
        const primitive = this.buildPrimitiveStation(station.kind, x, z);
        if (appliance) this.addTopDecal(appliance, x, WORLD_Y.stationTop + 0.012, z, primitive);
    }

    private buildFurniture(kind: string, x: number, z: number, cell: number): void {
        const art = CAFE_FURNITURE[kind as keyof typeof CAFE_FURNITURE];
        const def = art && getFurnitureDef(art.furniture);
        if (!art || !def?.baseTexture) return;
        const material = new THREE.SpriteMaterial({ color: 0xffffff, transparent: true, alphaTest: 0.15 });
        const sprite = new THREE.Sprite(material);
        const scale = cell * Math.max(0.72, art.h / 16);
        sprite.scale.set(cell * Math.max(0.72, art.w / 16), scale, 1);
        sprite.position.set(x, scale / 2 + 0.02, z);
        this.decor.add(sprite);
        void this.textures.image(`objects/${def.baseTexture}.png`).then(texture => {
            if (this.disposed) return;
            material.map = texture;
            material.needsUpdate = true;
        }).catch(() => undefined);
    }

    /**
     * Station sheets are top-down object art. They are decals on a small
     * textured box while the reviewed primitive is still loading. Missing
     * sheets keep that primitive appliance as the safe fallback.
     */
    private addTopDecal(
        art: CafeObjectArt,
        x: number,
        y: number,
        z: number,
        fallback?: THREE.Object3D,
    ): void {
        const scale = CAFE_3D.cellWorld / 16;
        const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide });
        const decal = new THREE.Mesh(new THREE.PlaneGeometry(art.w * scale, art.h * scale), material);
        decal.rotation.x = -Math.PI / 2;
        decal.position.set(x, y, z);
        this.room.add(decal);
        void this.textures.image(`objects/${art.texture}.png`).then(texture => {
            if (this.disposed) return;
            material.map = texture;
            material.needsUpdate = true;
            if (fallback) disposeObject(fallback);
        }).catch(() => undefined);
    }

    /** Keep a reviewed fallback visible only until the matching sheet loads. */
    private buildPrimitiveStation(kind: string, x: number, z: number): THREE.Group | undefined {
        const root = new THREE.Group();
        root.position.set(x, WORLD_Y.stationTop, z);
        const metal = new THREE.MeshLambertMaterial({ color: 0x464a52 });
        const wood = new THREE.MeshLambertMaterial({ color: 0xd2ad78 });
        const blue = new THREE.MeshLambertMaterial({ color: 0x6398b6 });
        const addBox = (w: number, h: number, d: number, y: number, material: THREE.Material): THREE.Mesh => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
            mesh.position.y = y;
            root.add(mesh);
            return mesh;
        };
        switch (kind) {
            case 'stove': {
                addBox(0.29, 0.025, 0.25, 0.025, metal);
                const burner = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 6, 16), new THREE.MeshLambertMaterial({ color: 0xb4bac1 }));
                burner.rotation.x = -Math.PI / 2;
                burner.position.y = 0.044;
                root.add(burner);
                break;
            }
            case 'board':
                addBox(0.28, 0.025, 0.18, 0.03, wood);
                addBox(0.18, 0.012, 0.025, 0.05, new THREE.MeshLambertMaterial({ color: 0xd9e1e8 }));
                break;
            case 'sink':
                addBox(0.29, 0.04, 0.2, 0.04, blue);
                addBox(0.025, 0.15, 0.025, 0.12, metal).position.x = 0.09;
                break;
            case 'rack':
                for (let i = -1; i <= 1; i += 1) addBox(0.018, 0.14, 0.18, 0.1, metal).position.x = i * 0.07;
                break;
            case 'press':
                addBox(0.18, 0.2, 0.18, 0.1, new THREE.MeshLambertMaterial({ color: 0xd1a74c }));
                addBox(0.12, 0.025, 0.12, 0.22, metal);
                break;
            case 'bin':
                addBox(0.2, 0.16, 0.18, 0.09, new THREE.MeshLambertMaterial({ color: 0x63717a }));
                addBox(0.22, 0.025, 0.2, 0.18, metal);
                break;
            case 'pass':
            case 'hatch':
                addBox(0.3, 0.08, 0.2, 0.1, wood);
                addBox(0.26, 0.025, 0.02, 0.2, new THREE.MeshLambertMaterial({ color: 0xf0c95e }));
                break;
            case 'bell': {
                const bell = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.08, 10), new THREE.MeshLambertMaterial({ color: 0xe4b34c }));
                bell.position.y = 0.09;
                root.add(bell);
                break;
            }
            case 'radio': {
                addBox(0.2, 0.12, 0.14, 0.08, new THREE.MeshLambertMaterial({ color: 0x6b4b78 }));
                const aerial = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), metal);
                aerial.position.set(0.06, 0.2, 0);
                root.add(aerial);
                break;
            }
            case 'mop':
                addBox(0.16, 0.06, 0.14, 0.05, blue);
                addBox(0.025, 0.25, 0.025, 0.17, wood).rotation.z = -0.25;
                break;
            default:
                break;
        }
        if (root.children.length === 0) return undefined;
        this.room.add(root);
        return root;
    }

    private readonly frame = (nowMs: number): void => {
        if (this.disposed) return;
        const frameMs = Math.max(0, nowMs - this.lastMs);
        const dt = Math.min(0.1, frameMs / 1000);
        this.lastMs = nowMs;
        this.benchFrames?.push(frameMs);
        const previous = this.state;
        const tick = this.options.onFrame(dt);
        this.state = tick.state;
        const pose = this.options.camera.step(dt);
        this.placeCamera(pose);
        this.renderKitchen(tick, previous, nowMs);
        this.renderer.render(this.scene, this.camera);
        this.frames += 1;
        this.raf = requestAnimationFrame(this.frame);
    };

    private finishBench(result: Cafe3dBench | null): void {
        if (this.benchTimer !== null) clearTimeout(this.benchTimer);
        this.benchTimer = null;
        this.benchFrames = null;
        const resolve = this.benchResolve;
        this.benchResolve = null;
        resolve?.(result);
    }

    private placeCamera(pose: Readonly<OrbitPose>): void {
        const sp = Math.sin(pose.polar);
        this.camera.position.set(
            this.centre.x + pose.dist * sp * Math.sin(pose.az),
            this.centre.y + pose.dist * Math.cos(pose.polar),
            this.centre.z + pose.dist * sp * Math.cos(pose.az),
        );
        this.camera.lookAt(this.centre);
        this.camera.updateMatrixWorld();
    }

    /**
     * Draws every actor from state; no movement, customer or cooking rule
     * lives here. Positions are the frame's (`cafe3dChefAt` /
     * `cafe3dCustomerAt` — between the last two ticks), and so is "walking":
     * a tick-over-tick move, never a frame-over-frame one.
     */
    private renderActors(frame: Cafe3dFrame, nowMs: number): void {
        const state = frame.state;
        const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
        const liveChefs = new Set<number>();
        state.chefs.forEach((data, index) => {
            liveChefs.add(index);
            const shiny = this.chefShiny(data);
            const signature = actorSignature(data.species, shiny);
            const visual = this.chefs.get(index);
            if (!visual || visual.signature !== signature) {
                void this.mountChef(index, data, shiny).catch(() => undefined);
                return;
            }
            this.placeChef(visual, data, frame.prev.chefs[index], cafe3dChefAt(frame, index) ?? data, grid, nowMs);
        });
        for (const [index, visual] of this.chefs) {
            if (liveChefs.has(index)) continue;
            visual.billboard.dispose();
            this.chefs.delete(index);
        }

        const liveCustomers = new Set<string>();
        for (const group of state.customers) {
            const before = frame.prev.customers.find(candidate => candidate.id === group.id);
            group.members.forEach((member, index) => {
                const key = customerKey(group.id, index);
                liveCustomers.add(key);
                const visual = this.customers.get(key);
                const signature = actorSignature(member.species, false);
                if (!visual || visual.signature !== signature) {
                    void this.mountCustomer(key, member.species).catch(() => undefined);
                    return;
                }
                const at = cafe3dCustomerAt(frame, group.id, index) ?? member;
                this.placeCustomer(visual, group, member, before?.members[index], at, grid, nowMs);
            });
        }
        this.activeCustomerKeys = liveCustomers;
        for (const [key, visual] of this.customers) {
            if (liveCustomers.has(key)) continue;
            visual.billboard.dispose();
            disposeObject(visual.cue);
            this.customers.delete(key);
        }
    }

    private placeChef(
        visual: ChefVisual,
        data: KitchenState['chefs'][number],
        previous: KitchenState['chefs'][number] | undefined,
        at: Cafe3dPoint,
        grid: KitchenGrid,
        nowMs: number,
    ): void {
        const { x, z } = worldPosition(grid, at.x, at.y);
        const billboard = visual.billboard;
        billboard.setAnchor(new THREE.Vector3(x, 0.02, z));
        const [fx, fz] = faceVector(data.face);
        const facing = { x: fx, z: fz };
        const walking = data.move !== 0 && cafe3dMoved(previous, data);
        const mode: ChefVisual['mode'] = data.work >= 0 ? 'work' : walking ? 'walk' : 'idle';
        if (facing.x !== visual.facing.x || facing.z !== visual.facing.z) {
            visual.facing = facing;
            billboard.facing = facing;
        }
        if (mode !== visual.mode) {
            // The scoped chef set has Idle/Walk. Work remains an explicit
            // authoritative mode while station progress supplies its cue.
            billboard.play(mode === 'walk' ? 'Walk' : 'Idle', this.animationNow(nowMs));
            visual.mode = mode;
        }
        this.updateBillboard(billboard, nowMs);
    }

    private placeCustomer(
        visual: CustomerVisual,
        group: KitchenState['customers'][number],
        member: KitchenState['customers'][number]['members'][number],
        previous: KitchenState['customers'][number]['members'][number] | undefined,
        at: Cafe3dPoint,
        grid: KitchenGrid,
        nowMs: number,
    ): void {
        const moved = group.phase === 'walking' || cafe3dMoved(previous, member);
        let direction = moved
            ? directionForDelta(member.x - (previous?.x ?? member.x), member.y - (previous?.y ?? member.y))
            : 0;
        if (!direction && group.table >= 0) {
            const table = grid.stations[group.table];
            if (table) {
                const tableX = (table.c % grid.w + 0.5) * BALANCE.restaurant.cellUnits;
                const tableY = (Math.floor(table.c / grid.w) + 0.5) * BALANCE.restaurant.cellUnits;
                direction = directionForDelta(tableX - member.x, tableY - member.y);
            }
        }
        const [fx, fz] = direction ? faceVector(direction) : [visual.facing.x, visual.facing.z];
        const position = worldPosition(grid, at.x, at.y);
        visual.billboard.setAnchor(new THREE.Vector3(position.x, 0.02, position.z));
        if (fx !== visual.facing.x || fz !== visual.facing.z) {
            visual.facing = { x: fx, z: fz };
            visual.billboard.facing = visual.facing;
        }
        const mode: CustomerVisual['mode'] = group.phase === 'eating' ? 'eat' : moved ? 'walk' : 'idle';
        if (mode !== visual.mode) {
            visual.billboard.play(mode === 'eat' ? 'Eat' : mode === 'walk' ? 'Walk' : 'Idle', this.animationNow(nowMs));
            visual.mode = mode;
        }
        this.updateCustomerCue(visual, group, position.x, position.z);
        this.updateBillboard(visual.billboard, nowMs);
    }

    private updateBillboard(billboard: PmdBillboard, nowMs: number): void {
        this.tint.set(this.night ? 0x9db2df : 0xffffff);
        billboard.update(this.animationNow(nowMs), {
            camera: this.camera,
            viewportPx: this.viewport,
            tint: this.tint,
            worldPerTexel: CAFE_3D.worldPerTexel,
        });
    }

    private preloadCustomerSpecies(state: KitchenState): void {
        const species = new Set(state.schedule.flatMap(arrival => arrival.species));
        for (const speciesName of species) {
            void this.loadSheet(resolveCafe3dSpriteId(speciesName), CUSTOMER_ANIMATIONS, false).catch(() => undefined);
        }
    }

    private loadSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet> {
        const resolvedDexId = resolveCafe3dSpriteId(dexId);
        const key = `${resolvedDexId}|${shiny ? 's' : 'n'}|${animations.join(',')}`;
        let pending = this.sheetLoads.get(key);
        if (!pending) {
            const failure = this.failedSheets.get(key);
            if (failure) return Promise.reject(failure);
            pending = this.sprites.load(resolvedDexId, animations, { shiny });
            this.sheetLoads.set(key, pending);
            pending.then(
                () => undefined,
                error => {
                    const failure = error instanceof Error ? error : new Error(String(error));
                    this.failedSheets.set(key, failure);
                    console.error('[Cafe3D] sprite sheet could not load; using placeholder', key, failure);
                },
            );
        }
        return pending;
    }

    private loadActorSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet> {
        const resolvedDexId = resolveCafe3dSpriteId(dexId);
        if (resolvedDexId === PLACEHOLDER_SPRITE_ID) return this.loadSheet(resolvedDexId, animations, shiny);
        return this.loadSheet(resolvedDexId, animations, shiny).catch(() =>
            this.loadSheet(PLACEHOLDER_SPRITE_ID, animations, shiny),
        );
    }

    private mountChef(index: number, data: KitchenState['chefs'][number], shiny: boolean): Promise<boolean> {
        const signature = actorSignature(data.species, shiny);
        const current = this.chefs.get(index);
        if (current?.signature === signature) return Promise.resolve(true);
        const key = `${index}:${signature}`;
        const existing = this.chefMounts.get(key);
        if (existing) return existing;

        const pending = this.loadActorSheet(data.species, HUB_NPC_ANIMATIONS, shiny).then(sheet => {
            if (this.disposed) return false;
            const latest = this.state.chefs[index];
            if (!latest || actorSignature(latest.species, this.chefShiny(latest)) !== signature) return false;
            this.chefs.get(index)?.billboard.dispose();
            const [fx, fz] = faceVector(latest.face);
            const billboard = new PmdBillboard(sheet, { facing: { x: fx, z: fz }, animation: 'Idle' });
            this.dynamic.add(billboard.mesh);
            this.chefs.set(index, {
                billboard,
                signature,
                mode: 'idle',
                facing: { x: fx, z: fz },
            });
            return true;
        });
        this.chefMounts.set(key, pending);
        pending.then(
            () => {
                if (this.chefMounts.get(key) === pending) this.chefMounts.delete(key);
            },
            () => {
                if (this.chefMounts.get(key) === pending) this.chefMounts.delete(key);
            },
        );
        return pending;
    }

    /** Whether a chef wears its OWNER's shiny coat — every seat, not just ours. */
    private chefShiny(chef: KitchenState['chefs'][number]): boolean {
        return this.options.coatFor?.(chef.peer).shiny === true;
    }

    private mountCustomer(key: string, species: string): Promise<boolean> {
        const signature = actorSignature(species, false);
        const current = this.customers.get(key);
        if (current?.signature === signature) return Promise.resolve(true);
        const mountKey = `${key}:${signature}`;
        const existing = this.customerMounts.get(mountKey);
        if (existing) return existing;

        const pending = this.loadActorSheet(species, CUSTOMER_ANIMATIONS, false).then(sheet => {
            if (this.disposed || !this.activeCustomerKeys.has(key)) return false;
            const old = this.customers.get(key);
            if (old) {
                old.billboard.dispose();
                disposeObject(old.cue);
            }
            const billboard = new PmdBillboard(sheet, { facing: { x: 0, z: 1 }, animation: 'Idle' });
            this.dynamic.add(billboard.mesh);
            const cue = makeCustomerCue('idle', this.dynamic);
            this.customers.set(key, {
                billboard,
                signature,
                cue,
                cueKind: 'idle',
                mode: 'idle',
                facing: { x: 0, z: 1 },
            });
            return true;
        });
        this.customerMounts.set(mountKey, pending);
        pending.then(
            () => {
                if (this.customerMounts.get(mountKey) === pending) this.customerMounts.delete(mountKey);
            },
            () => {
                if (this.customerMounts.get(mountKey) === pending) this.customerMounts.delete(mountKey);
            },
        );
        return pending;
    }

    /**
     * Draws presentation from state; no cooking, order or carrying rule lives
     * here. `previous` is the state the LAST animation frame drew — what the
     * sound cues diff against, so each change is heard once however many
     * frames a tick spans — and is not the frame's `prev` tick.
     */
    private renderKitchen(frame: Cafe3dFrame, previous: KitchenState, nowMs: number): void {
        const state = frame.state;
        this.syncRoom(state);
        this.renderTarget(state);
        this.renderActors(frame, nowMs);
        this.playSoundCues(state, previous);
        const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
        const activeTokens = new Set<string>();
        const activeProgress = new Set<number>();

        grid.stations.forEach((station, at) => {
            const cell = state.cells[at];
            if (!cell) return;
            const stationPosition = cellPosition(grid, station.c);
            const contents = cell.holds
                .map(id => state.items[id])
                .filter((item): item is KitchenItem => item !== undefined);
            if (station.kind === 'crate' && station.crate) {
                const key = `station:${at}:crate`;
                this.placeToken(key, descriptorForIngredient(station.crate), stationPosition.x, WORLD_Y.token, stationPosition.z);
                activeTokens.add(key);
            }
            if (station.kind === 'rack' || station.kind === 'sink') {
                const descriptor: TokenDescriptor = station.kind === 'rack'
                    ? { kind: 'clean-plate', asset: cafeAsset(CAFE_VESSEL_ART.plateClean), colour: 0xf7f7f2 }
                    : { kind: 'dirty-plate', asset: cafeAsset(CAFE_VESSEL_ART.plateDirty), colour: 0x857766 };
                const visibleCount = Math.min(6, cell.count);
                for (let i = 0; i < visibleCount; i += 1) {
                    const key = `station:${at}:count:${i}`;
                    const offset = (i - (visibleCount - 1) / 2) * 0.045;
                    this.placeToken(key, descriptor, stationPosition.x + offset, WORLD_Y.token + i * 0.018, stationPosition.z);
                    activeTokens.add(key);
                }
            }
            if (station.kind === 'mop' && cell.count > 0) {
                const key = `station:${at}:mop`;
                this.placeToken(key, { kind: 'mop', colour: 0x8e6b4d }, stationPosition.x, WORLD_Y.token, stationPosition.z);
                activeTokens.add(key);
            }
            contents.forEach((item, slot) => {
                const key = `station:${at}:hold:${slot}`;
                const xOffset = contents.length > 1 ? (slot - (contents.length - 1) / 2) * 0.07 : 0;
                this.placeToken(key, descriptorForItem(state, item), stationPosition.x + xOffset, WORLD_Y.token, stationPosition.z);
                activeTokens.add(key);
            });

            const work = stationProgress(state, station, at);
            if (work) {
                this.placeProgress(at, stationPosition.x, WORLD_Y.progress, stationPosition.z, work.ratio, work.colour, work.status);
                activeProgress.add(at);
            }
        });

        state.chefs.forEach((chef, index) => {
            const item = state.items[chef.held];
            if (!item) return;
            // Carried with the chef, so between ticks too.
            const at = cafe3dChefAt(frame, index) ?? chef;
            const { x, z } = worldPosition(grid, at.x, at.y);
            const key = `held:${index}`;
            this.placeToken(key, descriptorForItem(state, item), x, WORLD_Y.held, z);
            activeTokens.add(key);
        });

        this.renderOrders(state, grid);
        this.hideUnused(this.stationTokens, activeTokens);
        this.hideUnused(this.heldTokens, activeTokens);
        for (const [at, visual] of this.progress) {
            if (!activeProgress.has(at)) {
                visual.ring.visible = false;
                visual.marker.visible = false;
            }
        }
    }

    private placeToken(key: string, descriptor: TokenDescriptor, x: number, y: number, z: number): void {
        const signature = `${descriptor.kind}:${descriptor.asset?.relative ?? ''}`;
        const map = key.startsWith('held:') ? this.heldTokens : this.stationTokens;
        let visual = map.get(key);
        if (!visual || visual.signature !== signature) {
            if (visual) disposeObject(visual.root);
            visual = makeTokenVisual(descriptor, this.textures, this.dynamic);
            map.set(key, visual);
        }
        visual.root.position.set(x, y, z);
        visual.root.visible = true;
    }

    private placeProgress(
        at: number,
        x: number,
        y: number,
        z: number,
        ratio: number,
        colour: number,
        status: ProgressStatus,
    ): void {
        const safeRatio = Math.max(0.02, Math.min(1, ratio));
        let visual = this.progress.get(at);
        if (!visual || Math.abs(visual.ratio - safeRatio) > 0.01) {
            if (visual) disposeObject(visual.ring);
            const ring = new THREE.Mesh(
                new THREE.RingGeometry(0.105, 0.125, 24, 1, -Math.PI / 2, Math.PI * 2 * safeRatio),
                new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
            );
            ring.rotation.x = -Math.PI / 2;
            this.dynamic.add(ring);
            visual = { ring, marker: new THREE.Group(), ratio: safeRatio, status: 'none' };
            this.progress.set(at, visual);
        }
        if (visual.status !== status) {
            disposeObject(visual.marker);
            visual.marker = makeProgressMarker(status, this.dynamic);
            visual.status = status;
        }
        (visual.ring.material as THREE.MeshBasicMaterial).color.set(colour);
        visual.ring.position.set(x, y, z);
        visual.ring.visible = true;
        visual.marker.position.set(x, y + 0.015, z);
        visual.marker.visible = status !== 'none';
    }

    private renderTarget(state: KitchenState): void {
        const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
        const targetCell = cafe3dFacingCell(state, grid);
        const live = state.phase === 'service' || state.phase === 'lastOrders';
        if (!live || targetCell < 0 || targetCell >= grid.kinds.length) {
            this.target.visible = false;
            return;
        }
        const position = cellPosition(grid, targetCell);
        this.target.position.set(position.x, 0.012, position.z);
        this.target.visible = true;
    }

    private updateCustomerCue(
        visual: CustomerVisual,
        group: KitchenState['customers'][number],
        x: number,
        z: number,
    ): void {
        const kind = customerCueKind(group);
        if (kind !== visual.cueKind) {
            disposeObject(visual.cue);
            visual.cue = makeCustomerCue(kind, this.dynamic);
            visual.cueKind = kind;
        }
        visual.cue.position.set(x, 0.7, z);
        visual.cue.visible = kind !== 'idle';
    }

    private playSoundCues(state: KitchenState, previous: KitchenState): void {
        if (!this.options.onSound || state === previous) return;
        const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
        for (const cue of cafe3dSoundCues(grid, previous, state)) {
            const position = cue.source.kind === 'cell'
                ? cellPosition(grid, cue.source.cell)
                : worldPosition(grid, cue.source.x, cue.source.y);
            const cameraRight = {
                x: this.camera.matrixWorld.elements[0],
                z: this.camera.matrixWorld.elements[2],
            };
            this.options.onSound(cue, cafe3dPanFor(position, {
                x: this.camera.position.x,
                z: this.camera.position.z,
                rightX: cameraRight.x,
                rightZ: cameraRight.z,
            }));
        }
    }

    private animationNow(nowMs: number): number {
        return this.reducedMotion ? 0 : nowMs;
    }

    private renderOrders(state: KitchenState, grid: KitchenGrid): void {
        const active = new Set<number>();
        const tableOrderCount = new Map<number, number>();
        for (const order of state.orders) {
            if (order.served) continue;
            const station = grid.stations[order.table];
            if (!station) continue;
            const at = station.c;
            const index = tableOrderCount.get(at) ?? 0;
            tableOrderCount.set(at, index + 1);
            active.add(order.id);
            const dish = getDish(order.dish);
            const texture = dish ? dishTexture(dish) : null;
            const signature = `${texture ?? ''}:${order.dish}`;
            let visual = this.orders.get(order.id);
            if (!visual || visual.signature !== signature) {
                if (visual) disposeObject(visual.root);
                visual = makeOrderVisual(texture, this.textures, this.dynamic, signature);
                this.orders.set(order.id, visual);
            }
            const position = cellPosition(grid, at);
            visual.root.position.set(position.x + (index - 0.5) * 0.16, WORLD_Y.order, position.z);
            visual.root.visible = true;
        }
        for (const [id, visual] of this.orders) {
            if (active.has(id)) continue;
            disposeObject(visual.root);
            this.orders.delete(id);
        }
    }

    private hideUnused(map: Map<string, TokenVisual>, active: Set<string>): void {
        for (const [key, visual] of map) visual.root.visible = active.has(key);
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}

function worldPosition(grid: KitchenGrid, xUnits: number, yUnits: number): { x: number; z: number } {
    return {
        x: (xUnits / BALANCE.restaurant.cellUnits - grid.w / 2) * CAFE_3D.cellWorld,
        z: (yUnits / BALANCE.restaurant.cellUnits - grid.h / 2) * CAFE_3D.cellWorld,
    };
}

function makeTargetVisual(): THREE.Group {
    const root = new THREE.Group();
    const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(CAFE_3D.cellWorld * 0.82, 0.018, CAFE_3D.cellWorld * 0.82)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
    );
    outline.position.y = 0.01;
    root.add(outline);
    const pointer = new THREE.Mesh(
        new THREE.ConeGeometry(0.045, 0.12, 4),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    pointer.position.y = 0.13;
    root.add(pointer);
    return root;
}

function customerCueKind(group: KitchenState['customers'][number]): CustomerCueKind {
    if (group.angry && group.phase === 'leaving') return 'angry';
    switch (group.phase) {
        case 'waiting': return 'attention';
        case 'ordered': return 'order';
        case 'eating': return 'eating';
        default: return 'idle';
    }
}

/** Small silhouettes keep customer state legible without relying on colour. */
function makeCustomerCue(kind: CustomerCueKind, parent: THREE.Object3D): THREE.Group {
    const root = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({ color: kind === 'angry' ? 0xffd54f : 0xffffff });
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        box.position.set(x, y, z);
        root.add(box);
    };
    switch (kind) {
        case 'attention':
            addBox(0.025, 0.12, 0.025, 0, 0.05, 0);
            addBox(0.035, 0.035, 0.035, 0, -0.04, 0);
            break;
        case 'order':
            addBox(0.12, 0.018, 0.12, 0, 0.02, 0);
            addBox(0.018, 0.1, 0.018, 0.045, 0.08, 0);
            break;
        case 'eating':
            addBox(0.018, 0.13, 0.018, -0.04, 0.04, 0);
            addBox(0.018, 0.13, 0.018, 0.04, 0.04, 0);
            break;
        case 'angry':
            addBox(0.025, 0.14, 0.025, -0.04, 0.04, 0);
            root.children[0].rotation.z = -0.7;
            addBox(0.025, 0.14, 0.025, 0.04, 0.04, 0);
            root.children[1].rotation.z = 0.7;
            break;
        case 'idle':
            break;
    }
    parent.add(root);
    return root;
}

function cellPosition(grid: KitchenGrid, cell: number): { x: number; z: number } {
    return worldPosition(
        grid,
        (cell % grid.w + 0.5) * BALANCE.restaurant.cellUnits,
        (Math.floor(cell / grid.w) + 0.5) * BALANCE.restaurant.cellUnits,
    );
}

function cafeAsset(art: CafeObjectArt): TokenAsset {
    return { relative: `objects/${art.texture}.png`, w: art.w, h: art.h };
}

function itemAsset(itemId: string | undefined): TokenAsset | undefined {
    const texture = itemTexture(itemId);
    return texture ? textureAsset(texture) : undefined;
}

function textureAsset(texture: string): TokenAsset {
    return { relative: `item/${texture}.png`, w: 16, h: 16 };
}

function descriptorForIngredient(itemId: string): TokenDescriptor {
    return { kind: `ingredient:${itemId}`, asset: itemAsset(itemId), colour: fallbackColour(itemId) };
}

function descriptorForItem(state: KitchenState, item: KitchenItem): TokenDescriptor {
    switch (item.kind) {
        case 'ing':
            return descriptorForIngredient(item.itemId ?? 'ingredient');
        case 'pan':
            return { kind: 'pan', asset: cafeAsset(CAFE_VESSEL_ART.pan), colour: 0x2b2b2e };
        case 'pot':
            return { kind: 'pot', colour: item.burnt ? 0x252525 : 0xc0703a };
        case 'plate': {
            const dishId = dishFor(state.menu, 'plate', (item.contents ?? []).map(id => componentKey(state, id)));
            const dish = dishId ? getDish(dishId) : undefined;
            return dish
                ? { kind: `plate:${dish.id}`, asset: textureAsset(dishTexture(dish)), colour: 0xf7f7f2 }
                : { kind: 'plate', asset: cafeAsset(CAFE_VESSEL_ART.plateClean), colour: 0xf7f7f2 };
        }
        case 'bottle':
        case 'mix': {
            const dishId = dishFor(state.menu, 'bottle', [componentKey(state, item.id)]);
            const dish = dishId ? getDish(dishId) : undefined;
            return dish
                ? { kind: `bottle:${dish.id}`, asset: textureAsset(dishTexture(dish)), colour: 0xa05ac8 }
                : { kind: item.kind, colour: 0xa05ac8 };
        }
        case 'dirty':
            return { kind: 'dirty', asset: cafeAsset(CAFE_VESSEL_ART.plateDirty), colour: 0x857766 };
        case 'mop':
            return { kind: 'mop', colour: 0x8e6b4d };
    }
}

function makeTokenVisual(descriptor: TokenDescriptor, textures: PmdAssetTextures, parent: THREE.Object3D): TokenVisual {
    const root = new THREE.Group();
    if (descriptor.asset) {
        const material = new THREE.SpriteMaterial({ color: descriptor.colour, transparent: true, alphaTest: 0.08 });
        const sprite = new THREE.Sprite(material);
        const scale = CAFE_3D.cellWorld / 16;
        sprite.scale.set(descriptor.asset.w * scale * 0.85, descriptor.asset.h * scale * 0.85, 1);
        root.add(sprite);
        void textures.image(descriptor.asset.relative).then(texture => {
            material.map = texture;
            material.color.set(0xffffff);
            material.needsUpdate = true;
        }).catch(() => undefined);
    } else {
        const material = new THREE.MeshLambertMaterial({ color: descriptor.colour });
        const mesh = fallbackToken(descriptor.kind, material);
        root.add(mesh);
    }
    parent.add(root);
    return { root, signature: `${descriptor.kind}:${descriptor.asset?.relative ?? ''}` };
}

function fallbackToken(kind: string, material: THREE.Material): THREE.Mesh {
    if (kind === 'pot') return new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.08, 10), material);
    if (kind === 'plate') return new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.025, 16), material);
    if (kind === 'mop') return new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.035), material);
    if (kind === 'bottle' || kind === 'mix') return new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 10), material);
    return new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.11), material);
}

function makeOrderVisual(
    texture: string | null,
    textures: PmdAssetTextures,
    parent: THREE.Object3D,
    signature: string,
): OrderVisual {
    const root = new THREE.Group();
    const ticket = new THREE.Mesh(
        new THREE.BoxGeometry(0.27, 0.025, 0.27),
        new THREE.MeshLambertMaterial({ color: 0xffd54f }),
    );
    root.add(ticket);
    const material = new THREE.SpriteMaterial({ color: 0xffffff, transparent: true, alphaTest: 0.08 });
    const icon = new THREE.Sprite(material);
    icon.position.y = 0.035;
    icon.scale.set(0.19, 0.19, 1);
    root.add(icon);
    parent.add(root);
    if (texture) {
        void textures.image(`item/${texture}.png`).then(value => {
            material.map = value;
            material.needsUpdate = true;
        }).catch(() => undefined);
    }
    return { root, icon, material, signature };
}

function stationProgress(
    state: KitchenState,
    station: StationDef,
    at: number,
): { ratio: number; colour: number; status: ProgressStatus } | null {
    const cell = state.cells[at];
    if (!cell) return null;
    const held = cell.holds.length > 0 ? state.items[cell.holds[0]] : undefined;
    if (station.kind === 'stove' && held && (held.kind === 'pot' || held.kind === 'pan')) {
        const stage = vesselStage(state, held);
        if (stage === 'empty') return null;
        return {
            ratio: held.contents?.length ? held.progress / Math.max(1, vesselDoneAt(held)) : 0.02,
            colour: stage === 'burnt' ? PROGRESS_COLOURS.burnt : stage === 'warning' ? PROGRESS_COLOURS.warning : stage === 'done' ? PROGRESS_COLOURS.done : PROGRESS_COLOURS.work,
            status: stage === 'burnt' ? 'burnt' : stage === 'warning' ? 'warning' : stage === 'done' ? 'done' : 'working',
        };
    }
    if (station.kind === 'board' && held?.kind === 'ing') {
        const total = chopWork(held.itemId ?? '', state.appliances);
        return { ratio: held.progress / total, colour: PROGRESS_COLOURS.work, status: held.progress >= total ? 'done' : 'working' };
    }
    if (station.kind === 'press' && cell.holds.length > 0) {
        const total = cookTicks('press', cell.holds.length);
        return { ratio: cell.progress / Math.max(1, total), colour: cell.progress >= total ? PROGRESS_COLOURS.done : PROGRESS_COLOURS.work, status: cell.progress >= total ? 'done' : 'working' };
    }
    if (station.kind === 'sink' && cell.count > 0) {
        const total = Math.max(1, Math.round(BALANCE.restaurant.washSecondsPerPlate * BALANCE.restaurant.tickHz));
        return { ratio: cell.progress / total, colour: PROGRESS_COLOURS.wash, status: cell.progress >= total ? 'done' : 'working' };
    }
    if (station.kind === 'hatch' && cell.holds.length > 0) {
        const total = Math.max(1, Math.round(BALANCE.restaurant.upgrades.serving_hatch.carrySeconds * BALANCE.restaurant.tickHz));
        return { ratio: cell.progress / total, colour: cell.progress >= total ? PROGRESS_COLOURS.done : PROGRESS_COLOURS.work, status: cell.progress >= total ? 'done' : 'working' };
    }
    if (cell.worker >= 0 || state.chefs.some(chef => chef.work === station.c)) {
        return { ratio: 0.02, colour: PROGRESS_COLOURS.work, status: 'working' };
    }
    return null;
}

function makeProgressMarker(status: ProgressStatus, parent: THREE.Object3D): THREE.Object3D {
    const marker = new THREE.Group();
    if (status === 'working') {
        for (const [index, height] of [[-1, 0.06], [0, 0.1], [1, 0.08]] as const) {
            const bar = new THREE.Mesh(
                new THREE.BoxGeometry(0.018, height, 0.018),
                new THREE.MeshBasicMaterial({ color: PROGRESS_COLOURS.work }),
            );
            bar.position.set(index * 0.035, height / 2, 0);
            marker.add(bar);
        }
    } else if (status === 'done') {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.045, 0.012, 6, 12),
            new THREE.MeshBasicMaterial({ color: PROGRESS_COLOURS.done }),
        );
        ring.rotation.x = -Math.PI / 2;
        marker.add(ring);
    } else if (status === 'warning') {
        marker.add(new THREE.Mesh(
            new THREE.ConeGeometry(0.045, 0.09, 3),
            new THREE.MeshBasicMaterial({ color: PROGRESS_COLOURS.warning }),
        ));
    } else if (status === 'burnt') {
        marker.add(new THREE.Mesh(
            new THREE.SphereGeometry(0.05, 6, 4),
            new THREE.MeshBasicMaterial({ color: PROGRESS_COLOURS.burnt }),
        ));
    }
    parent.add(marker);
    return marker;
}

function disposeObject(object: THREE.Object3D): void {
    object.removeFromParent();
    object.traverse(child => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of materials) material.dispose();
    });
}

function fallbackColour(id: string): number {
    let hash = 0;
    for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return 0x404040 + (hash & 0x9f9f9f);
}

/** Resolve either the roster's dex id or the restaurant schedule's species name. */
export function resolveCafe3dSpriteId(speciesOrDexId: string): string {
    const value = speciesOrDexId.trim();
    return /^\d+$/.test(value) ? value.padStart(4, '0') : getPMDSpriteInfo(value).spriteId;
}

function actorSignature(species: string, shiny: boolean): string {
    return `${resolveCafe3dSpriteId(species)}:${shiny ? 'shiny' : 'normal'}`;
}

function roomKeyOf(state: KitchenState): string {
    const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
    return [
        state.blueprintId,
        grid.kinds.join(','),
        grid.stations.map(station => `${station.kind}:${station.c}`).join(','),
    ].join('|');
}

function customerKey(group: number, member: number): string {
    return `${group}:${member}`;
}

function directionForDelta(dx: number, dy: number): number {
    const x = Math.sign(dx);
    const y = Math.sign(dy);
    return ({
        '0,-1': 1,
        '1,-1': 2,
        '1,0': 3,
        '1,1': 4,
        '0,1': 5,
        '-1,1': 6,
        '-1,0': 7,
        '-1,-1': 8,
    } as Readonly<Record<string, number>>)[`${x},${y}`] ?? 0;
}

function faceVector(direction: number): readonly [number, number] {
    return ([
        [0, 1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
    ] as const)[direction] ?? [0, 1];
}
