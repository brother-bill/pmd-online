import * as THREE from 'three';

import type { ThreeQuality } from '../../../../shared/lib/three/three-quality.service';
import { ThreeStage } from '../../../../shared/lib/three/three-stage';
import { PackFiles } from './pack-files';
import { PACK_LOOK, tonePack } from './pack-room-look';
import { PackPieces } from './pack-room-pieces';
import type { PiecePreviewDeps, PiecePreviewStage } from './piece-preview';

/** The lens, and how it looks down on what stands there, radians. */
const VIEW = { fov: 28, down: 0.42, from: 0.6, room: 1.12 } as const;
/** Radians a second toward the turn that was asked for, and one press of a button. */
const TURN = { ease: 9, step: Math.PI / 4 } as const;
/** A page of its own needs no more pixels than this. */
const DENSEST = 2;

/** One piece of the packs, to be turned: its own small file, never a room. A lazy chunk (`PIECE_PREVIEW_STAGE_LOADER`). */
class PieceStage implements PiecePreviewStage {
    private readonly camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 0.01, 100);
    private readonly stage: ThreeStage;
    private readonly files: PackFiles;
    private readonly turntable = new THREE.Group();
    private pack: PackPieces | null = null;
    private asked = 0;
    private to = 0;
    private radius = 1;

    constructor(private readonly deps: PiecePreviewDeps) {
        this.stage = new ThreeStage<ThreeQuality>(deps.canvas, {
            camera: this.camera,
            draw: dt => this.draw(dt),
            onFrameError: deps.onLost,
            onContextLost: () => deps.onLost(new Error('context lost')),
            quality: 'full',
            pixelRatio: ratio => Math.min(DENSEST, ratio),
        });
        this.files = new PackFiles(deps.fetch);
        const { scene } = this.stage;
        scene.background = new THREE.Color(deps.backdrop);
        const key = new THREE.DirectionalLight(0xffffff, 2.4);
        key.position.copy(PACK_LOOK.keyFrom).multiplyScalar(10);
        scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b4c8, 1.7), key, this.turntable);
        this.stage.start();
    }

    async show(file: number, name: string): Promise<boolean> {
        const asked = ++this.asked;
        const pack = new PackPieces([{ part: { file: 0, col: 0, row: 0 }, root: new THREE.Group() }]);
        try {
            await this.files.bring(pack, { file, name });
        } catch (error) {
            free(pack);
            throw error;
        }
        const piece = pack.single(file, name);
        if (asked !== this.asked || this.stage.isDisposed || !piece) {
            free(pack);
            return false;
        }
        this.clear();
        this.pack = pack;
        this.turntable.add(piece);
        this.radius = Math.max(0.02, new THREE.Box3().setFromObject(piece, true).getBoundingSphere(new THREE.Sphere()).radius);
        this.to = this.turntable.rotation.y = VIEW.from;
        return true;
    }

    turn(way: 1 | -1): void {
        this.to += way * TURN.step;
        if (this.deps.still) this.turntable.rotation.y = this.to;
    }

    drag(radians: number): void {
        this.to += radians;
        this.turntable.rotation.y = this.to;
    }

    resize(width: number, height: number, ratio: number): void {
        const size = this.stage.resize(width, height, ratio);
        if (!size) return;
        this.camera.aspect = size.cssWidth / size.cssHeight;
        this.stage.redraw();
    }

    dispose(): void {
        this.asked++;
        this.clear();
        this.files.dispose();
        this.stage.dispose();
    }

    private draw(dt: number): void {
        const { rotation } = this.turntable;
        rotation.y += (this.to - rotation.y) * Math.min(1, dt * TURN.ease);
        // The whole of it in the narrower way of the picture, whichever way it is turned.
        const half = THREE.MathUtils.degToRad(VIEW.fov / 2);
        const narrow = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect));
        const off = (this.radius * VIEW.room) / Math.sin(narrow);
        this.camera.position.set(0, Math.sin(VIEW.down) * off, Math.cos(VIEW.down) * off);
        this.camera.near = Math.max(0.005, off - this.radius * 2);
        this.camera.far = off + this.radius * 2;
        this.camera.lookAt(0, 0, 0);
        this.camera.updateProjectionMatrix();
        tonePack(this.stage.renderer);
    }

    private clear(): void {
        this.turntable.clear();
        if (this.pack) free(this.pack);
        this.pack = null;
    }
}

function free(pack: PackPieces): void {
    for (const root of pack.roots()) {
        root.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.geometry.dispose();
            for (const material of [mesh.material].flat()) {
                for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
                material.dispose();
            }
        });
    }
}

export function createPiecePreviewStage(deps: PiecePreviewDeps): PiecePreviewStage {
    return new PieceStage(deps);
}
