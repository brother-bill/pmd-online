import * as THREE from 'three';

import type { KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import { compileKitchenGrid } from '../../shared/lib/kitchen/kitchen-grid';
import { CAFE_3D } from '../../shared/config/cafe-3d.config';
import { CAFE_FURNITURE } from '../../shared/config/restaurant/cafe-furniture';
import { getFurnitureDef } from '../../shared/config/furniture-registry';
import { HUB_NPC_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import { roomTiles } from '../../core/scenes/restaurant/restaurant-map';
import { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../shared/lib/three/pmd-billboard';
import { PmdSpriteSheets } from '../../shared/lib/three/pmd-sprite-sheets';
import type { OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';

export interface Cafe3dSceneOptions {
    readonly resolveAssetUrl: (relative: string) => string;
    readonly camera: { step(dtSec: number): Readonly<OrbitPose> };
    readonly onFrame: (dtSec: number) => KitchenState;
    readonly onContextLost: () => void;
}

/** Three.js renderer over the existing blueprint and pure kitchen state. */
export class Cafe3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(CAFE_3D.cameraFovDeg, 1, CAFE_3D.cameraNear, CAFE_3D.cameraFar);
    private readonly viewport = new THREE.Vector2(1, 1);
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly ambient = new THREE.AmbientLight(0xfff1d2, 2.4);
    private readonly key = new THREE.DirectionalLight(0xffdf9b, 3.1);
    private chef: PmdBillboard | null = null;
    private chefRole: 'Idle' | 'Walk' = 'Idle';
    private state: KitchenState;
    private centre = new THREE.Vector3();
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    private disposed = false;
    private night = false;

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
        this.scene.add(this.ambient, this.key);
        this.buildRoom(initial);
        canvas.addEventListener('webglcontextlost', this.contextLost, false);
    }

    async showChef(dexId: string, shiny = false): Promise<boolean> {
        try {
            const sheet = await this.sprites.load(dexId, HUB_NPC_ANIMATIONS, { shiny });
            if (this.disposed) return false;
            this.chef?.dispose();
            this.chef = new PmdBillboard(sheet, { facing: { x: 0, z: 1 }, animation: 'Idle' });
            this.chefRole = 'Idle';
            this.scene.add(this.chef.mesh);
            this.placeChef(this.state, performance.now());
            return true;
        } catch (error) {
            console.error('[Cafe3D] chef sprite could not load', error);
            return false;
        }
    }

    start(): void {
        if (this.raf || this.disposed) return;
        this.lastMs = performance.now();
        this.raf = requestAnimationFrame(this.frame);
    }

    resize(width: number, height: number, dpr: number): void {
        const ratio = Math.min(CAFE_3D.maxDevicePixelRatio, Math.max(1, dpr));
        this.renderer.setPixelRatio(ratio);
        this.renderer.setSize(Math.max(1, width / dpr), Math.max(1, height / dpr), false);
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
        this.renderer.getDrawingBufferSize(this.viewport);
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

    frameCount(): number {
        return this.frames;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.raf);
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.chef?.dispose();
        this.chef = null;
        this.sprites.dispose();
        this.textures.dispose();
        this.scene.traverse(object => {
            if (object === this.chef?.mesh) return;
            const mesh = object as THREE.Mesh;
            mesh.geometry?.dispose();
            const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
            for (const material of materials) material.dispose();
        });
        this.renderer.dispose();
        this.renderer.forceContextLoss();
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
            this.scene.add(floor);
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
                this.scene.add(wall);
                return;
            }

            const art = CAFE_FURNITURE[kind];
            const def = art && getFurnitureDef(art.furniture);
            if (!art || !def?.baseTexture) return;
            const material = new THREE.SpriteMaterial({ color: 0xffffff, transparent: true, alphaTest: 0.15 });
            const sprite = new THREE.Sprite(material);
            const scale = cell * Math.max(0.72, art.h / 16);
            sprite.scale.set(cell * Math.max(0.72, art.w / 16), scale, 1);
            sprite.position.set(x, scale / 2 + 0.02, z);
            this.scene.add(sprite);
            void this.textures.image(`objects/${def.baseTexture}.png`).then(texture => {
                if (this.disposed) return;
                material.map = texture;
                material.needsUpdate = true;
            }).catch(() => undefined);
        });

        const gridHelper = new THREE.GridHelper(Math.max(grid.w, grid.h) * cell, Math.max(grid.w, grid.h), 0x5b4635, 0x8e765d);
        gridHelper.position.y = 0.004;
        this.scene.add(gridHelper);
    }

    private readonly frame = (nowMs: number): void => {
        if (this.disposed) return;
        const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastMs) / 1000));
        this.lastMs = nowMs;
        this.state = this.options.onFrame(dt);
        const pose = this.options.camera.step(dt);
        this.placeCamera(pose);
        this.placeChef(this.state, nowMs);
        this.renderer.render(this.scene, this.camera);
        this.frames += 1;
        this.raf = requestAnimationFrame(this.frame);
    };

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

    private placeChef(state: KitchenState, nowMs: number): void {
        const chef = this.chef;
        const data = state.chefs[0];
        if (!chef || !data) return;
        const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
        const x = (data.x / 256 - grid.w / 2) * CAFE_3D.cellWorld;
        const z = (data.y / 256 - grid.h / 2) * CAFE_3D.cellWorld;
        chef.setAnchor(new THREE.Vector3(x, 0.02, z));
        const [fx, fz] = faceVector(data.face);
        chef.facing = { x: fx, z: fz };
        const role = data.move === 0 ? 'Idle' : 'Walk';
        if (role !== this.chefRole) {
            chef.play(role, nowMs);
            this.chefRole = role;
        }
        chef.update(nowMs, {
            camera: this.camera,
            viewportPx: this.viewport,
            tint: new THREE.Color(this.night ? 0x9db2df : 0xffffff),
            worldPerTexel: CAFE_3D.worldPerTexel,
        });
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}

function faceVector(direction: number): readonly [number, number] {
    return ([
        [0, 1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
    ] as const)[direction] ?? [0, 1];
}
