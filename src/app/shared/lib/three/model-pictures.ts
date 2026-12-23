import * as THREE from 'three';

import { releaseRenderer } from '../graphics/graphics-settings';
import { PmdModelLibrary, type PmdModelLibraryDeps } from './pmd-model-library';
import { expandByVisibleObject } from './visible-bounds';

/** A picture's side, px: about what the Buy panel's stage takes at 1440p; a tile shrinks it. */
const SIZE = 448;
/** From the front, a little to the side and above, as the room's camera sees a piece. */
const VIEW = new THREE.Vector3(0.55, 0.6, 1).normalize();

/**
 * Still pictures of the home's own 3D models, for a list (the Wares'
 * furniture shelves; owner, 2026-12-21: "we shouldn't be showing 2d sprites
 * of our furniture pieces"). One small renderer draws one model at a time,
 * each fit to its picture; the models are freed as they are drawn.
 *
 * three.js is in here, so this file is only ever a dynamic import
 * (`ModelPictureService`).
 */
export class ModelPictures {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly library: PmdModelLibrary;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.OrthographicCamera();

    constructor(deps: Pick<PmdModelLibraryDeps, 'resolveUrl' | 'manifest'>) {
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        this.renderer.setSize(SIZE, SIZE, false);
        this.library = new PmdModelLibrary({ ...deps, tier: 'phone', textureSupport: this.renderer });
        const sun = new THREE.DirectionalLight(0xfff4e2, 2.2);
        sun.position.set(-1, 2, 1.6);
        this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d86a0, 2), sun);
    }

    /** The model as a PNG, a flower's petals tinted `petals`, or null when it has no file to draw. */
    async draw(modelId: string, petals?: number): Promise<Blob | null> {
        const none = new THREE.Group();
        const model = await this.library.load(modelId, none);
        if (model === none) return null;
        const tinted = petals === undefined ? [] : tintPetals(model, petals);
        this.scene.add(model);
        this.frame(model);
        this.renderer.render(this.scene, this.camera);
        const picture = new Promise<Blob | null>(resolve => this.renderer.domElement.toBlob(resolve));
        this.scene.remove(model);
        for (const material of tinted) material.dispose();
        // The file just drawn stays for the next picture: a flower is asked for in color after color.
        this.library.releaseUnused([model]);
        return picture;
    }

    dispose(): void {
        this.library.dispose();
        releaseRenderer(this.renderer);
    }

    /** Point the camera at the model so that all of it just fits. */
    private frame(model: THREE.Object3D): void {
        const box = expandByVisibleObject(new THREE.Box3(), model);
        const middle = box.getCenter(new THREE.Vector3());
        const reach = box.getSize(new THREE.Vector3()).length();
        this.camera.position.copy(middle).addScaledVector(VIEW, reach * 2);
        this.camera.lookAt(middle);
        this.camera.updateMatrixWorld(true);
        let half = 0;
        const corner = new THREE.Vector3();
        for (let i = 0; i < 8; i++) {
            corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
            corner.applyMatrix4(this.camera.matrixWorldInverse);
            half = Math.max(half, Math.abs(corner.x), Math.abs(corner.y));
        }
        half *= 1.02;
        Object.assign(this.camera, { left: -half, right: half, top: half, bottom: -half, near: reach * 0.1, far: reach * 4 });
        this.camera.updateProjectionMatrix();
    }
}

/** Give the model's white petals their color (its other placements keep theirs), and hand back the copies made. */
function tintPetals(model: THREE.Object3D, tint: number): THREE.Material[] {
    const made: THREE.Material[] = [];
    model.traverse(child => {
        const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
        if (!mesh.isMesh || mesh.material.name !== 'petals') return;
        mesh.material = mesh.material.clone();
        mesh.material.color.multiply(new THREE.Color(tint));
        made.push(mesh.material);
    });
    return made;
}
