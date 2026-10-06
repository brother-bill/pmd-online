import * as THREE from 'three';

import { HOME_3D, type Home3dQuality } from '../../shared/config/home-3d.config';
import { HUB_NPC_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../shared/lib/pokemon-data';
import type { RoomLayout } from '../../shared/lib/home/placement';
import { placeOrbitCamera } from '../../shared/lib/three/orbit-placement';
import { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../shared/lib/three/pmd-billboard';
import type { OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';
import { PmdSpriteSheets } from '../../shared/lib/three/pmd-sprite-sheets';
import type { ThreeQualityBench } from '../../shared/lib/three/three-quality.service';
import type { Home3dArt } from './home-3d-art';
import { home3dPieces, home3dResidentSpots, home3dShell, type Home3dResidentSpot } from './home-3d-layout';
import { Home3dRoom, type Home3dRoomArt, type Home3dRoomCounts } from './home-3d-room';

export interface Home3dSceneOptions {
    readonly resolveAssetUrl: (relative: string) => string;
    /** The orbit pose for this frame (`PmdOrbitCamera.step`, plus the view's pad poll). */
    readonly camera: { step(dtSec: number): Readonly<OrbitPose> };
    readonly onContextLost: () => void;
    readonly reducedMotion?: boolean;
    readonly art: Home3dRoomArt;
}

/** A resident to stand in the room: who, which coat, which cell. */
export interface Home3dSceneResident {
    readonly species: string;
    readonly shiny: boolean;
    readonly x: number;
    readonly y: number;
}

/** What a bench saw: the shared Auto verdict's input, plus what the probe prints. */
export interface Home3dBench extends ThreeQualityBench {
    readonly bufferPx: { readonly width: number; readonly height: number };
    readonly drawCalls: number;
}

/**
 * The home's 3D renderer (ticket #1583, step 2) — the café's lifecycle
 * (doc 48) over a room that does not move: one `WebGLRenderer` on the
 * view's own canvas, a RAF loop while it is up, and `dispose()` that frees
 * every geometry, material and texture and then `forceContextLoss()`es, so
 * a phone that opens it ten times does not keep ten contexts.
 *
 * View only: the room is drawn from the editor's layout as it stood when
 * the view opened, and nothing here writes anywhere.
 */
export class Home3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1, HOME_3D.cameraNear, HOME_3D.cameraFar);
    private readonly viewport = new THREE.Vector2(1, 1);
    private readonly pivot = new THREE.Vector3();
    private readonly tint = new THREE.Color(0xffffff);
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly room: Home3dRoom;
    private readonly residents: PmdBillboard[] = [];
    private readonly residentSpots: Home3dResidentSpot[];
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    private benchFrames: number[] | null = null;
    private benchTimer: ReturnType<typeof setTimeout> | null = null;
    private benchResolve: ((bench: Home3dBench | null) => void) | null = null;
    private quality: Home3dQuality = 'full';
    private reducedMotion: boolean;
    private lastSize: [number, number, number] | null = null;
    private disposed = false;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        layout: RoomLayout,
        residents: readonly Home3dSceneResident[],
        private readonly options: Home3dSceneOptions,
    ) {
        this.reducedMotion = options.reducedMotion ?? false;
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.scene.background = new THREE.Color(HOME_3D.fallback.background);

        const ambient = new THREE.AmbientLight(0xfff1d2, 2.4);
        const key = new THREE.DirectionalLight(0xffe4b0, 2.2);
        key.position.set(-3, 6, 5);
        this.scene.add(ambient, key);

        const shell = home3dShell(layout);
        this.pivot.set(shell.centre.x, shell.centre.y, shell.centre.z);
        this.room = new Home3dRoom(shell, home3dPieces(layout), options.art, {
            load: art => this.loadArt(art),
        });
        this.scene.add(this.room.group);

        this.residentSpots = home3dResidentSpots(layout, residents);
        for (const spot of this.residentSpots) void this.mountResident(spot);

        canvas.addEventListener('webglcontextlost', this.contextLost, false);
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
        const maxRatio = this.quality === 'light' ? HOME_3D.light.maxDevicePixelRatio : HOME_3D.maxDevicePixelRatio;
        this.renderer.setPixelRatio(Math.min(maxRatio, devicePixelRatio));
        this.renderer.setSize(Math.max(1, width / devicePixelRatio), Math.max(1, height / devicePixelRatio), false);
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
        this.renderer.getDrawingBufferSize(this.viewport);
    }

    /** Light: one pixel per CSS pixel and no contact shadows. The room itself is the same. */
    setQuality(quality: Home3dQuality): void {
        if (this.disposed || quality === this.quality) return;
        this.quality = quality;
        this.room.setShadowsVisible(quality === 'full' || HOME_3D.light.showShadows);
        if (this.lastSize) this.resize(...this.lastSize);
    }

    get currentQuality(): Home3dQuality {
        return this.quality;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    frameCount(): number {
        return this.frames;
    }

    counts(): Home3dRoomCounts & { readonly residents: number; readonly residentsShown: number } {
        return { ...this.room.counts(), residents: this.residentSpots.length, residentsShown: this.residents.length };
    }

    /** Where the lens is, and which way the cards face: the probe's view of the camera. */
    cameraState(): { readonly x: number; readonly y: number; readonly z: number } {
        const { x, y, z } = this.camera.position;
        return { x, y, z };
    }

    /** Frame times against wall time, for Auto's verdict and the probe. Renderer-only. */
    bench(ms: number): Promise<Home3dBench | null> {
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
                const wallMs = performance.now() - from;
                const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                resolve({
                    frames: frames.length,
                    fps: wallMs > 0 ? Math.round((frames.length * 10_000) / wallMs) / 10 : 0,
                    bufferPx: { width: buffer.x, height: buffer.y },
                    drawCalls: this.renderer.info.render.calls,
                });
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
        for (const billboard of this.residents) billboard.dispose();
        this.residents.length = 0;
        this.room.dispose();
        this.sprites.dispose();
        this.textures.dispose();
        this.renderer.dispose();
        this.renderer.renderLists.dispose();
        this.renderer.forceContextLoss();
        this.scene.clear();
    }

    private loadArt(art: Home3dArt): Promise<THREE.Texture> {
        if (art.kind === 'atlas') return this.textures.atlasFrame(art.base, art.frame);
        return art.region ? this.textures.imageRegion(art.image, art.region) : this.textures.image(art.image);
    }

    private async mountResident(spot: Home3dResidentSpot): Promise<void> {
        try {
            // A named role set, never a FULL variant (sprite-animation-sets.ts).
            const sheet = await this.sprites.load(getPMDSpriteInfo(spot.species).spriteId, HUB_NPC_ANIMATIONS, {
                shiny: spot.shiny,
            });
            if (this.disposed) return;
            // Facing the open front, where the camera is.
            const billboard = new PmdBillboard(sheet, { facing: { x: 0, z: 1 }, animation: 'Idle' });
            billboard.setAnchor(new THREE.Vector3(spot.x, 0, spot.z));
            this.residents.push(billboard);
            this.scene.add(billboard.mesh);
        } catch {
            // A missing sheet leaves the room without that resident, as in 2D.
        }
    }

    private readonly frame = (nowMs: number): void => {
        if (this.disposed) return;
        const frameMs = Math.max(0, nowMs - this.lastMs);
        const dt = Math.min(0.1, frameMs / 1000);
        this.lastMs = nowMs;
        this.benchFrames?.push(frameMs);
        placeOrbitCamera(this.camera, this.pivot, this.options.camera.step(dt));
        this.room.faceCamera(this.camera.position.x, this.camera.position.z);
        // Reduced motion holds every resident on its first frame.
        const clock = this.reducedMotion ? 0 : nowMs;
        for (const billboard of this.residents) {
            billboard.update(clock, {
                camera: this.camera,
                viewportPx: this.viewport,
                tint: this.tint,
                worldPerTexel: HOME_3D.worldPerTexel,
            });
        }
        this.renderer.render(this.scene, this.camera);
        this.frames += 1;
        this.raf = requestAnimationFrame(this.frame);
    };

    private finishBench(result: Home3dBench | null): void {
        if (this.benchTimer !== null) clearTimeout(this.benchTimer);
        this.benchTimer = null;
        this.benchFrames = null;
        const resolve = this.benchResolve;
        this.benchResolve = null;
        resolve?.(result);
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}
