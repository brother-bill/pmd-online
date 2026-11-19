import * as THREE from 'three';

import { HOME_3D } from '../../config/home-3d.config';

/**
 * Soft contact shadows: the dark blob on the ground under a piece, a model
 * or an actor, so nothing that stands on the ground floats above it, at
 * every video tier. Every blob of one owner is an instance of ONE mesh, so
 * a yard of forty pieces or a party of eight is one draw.
 *
 * The blob is a flat quad on the ground, `w` along x and `d` along z,
 * turned by `yaw`, shaded by a radial falloff (`contactShadowFalloff`)
 * baked once into a small alpha map: full darkness over its core, easing
 * to nothing at its rim, so it reads as the soft shade under a thing and
 * never as a cut-out disc. Unlit, black, see-through, never writing depth
 * (a blob never hides what lies on the ground beside it), fogged with the
 * scene, and casting nothing.
 */

/** One blob on the ground: its centre (world units, `y` the ground's height there), its size, and its turn. */
export interface ContactBlob {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Across, along x before the turn. */
    readonly w: number;
    /** Deep, along z before the turn. */
    readonly d: number;
    /** Radians about +y; absent, square to the grid. */
    readonly yaw?: number;
}

/**
 * The blob's darkness at `r` (0 the centre, 1 the rim) as a share of its
 * peak: 1 over the core (`HOME_3D.contactShadow.core`), a smoothstep down
 * to 0 at the rim, 0 beyond it.
 */
export function contactShadowFalloff(r: number, core: number = HOME_3D.contactShadow.core): number {
    if (!(r >= 0)) return r < 0 ? 1 : 0;
    if (r >= 1) return 0;
    if (r <= core) return 1;
    const t = (1 - r) / (1 - core);
    return t * t * (3 - 2 * t);
}

/** The falloff baked into an alpha map (`alphaMap` reads green): `size` texels a side, linearly filtered. */
export function contactShadowTexture(size: number = HOME_3D.contactShadow.textureSize): THREE.DataTexture {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = ((x + 0.5) / size) * 2 - 1;
            const v = ((y + 0.5) / size) * 2 - 1;
            const value = Math.round(255 * contactShadowFalloff(Math.hypot(u, v)));
            const at = (y * size + x) * 4;
            data[at] = value;
            data[at + 1] = value;
            data[at + 2] = value;
            data[at + 3] = 255;
        }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}

const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const scale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * One owner's contact shadows: every blob an instance of one mesh, in
 * `group` (add that, never the mesh: the mesh is rebuilt when the blobs
 * outgrow it). `set` lays a whole list; `begin`/`push`/`end` lay a frame's
 * without building one (the actors, every draw).
 */
export class ContactShadows {
    readonly group = new THREE.Group();
    private readonly geometry: THREE.PlaneGeometry;
    private readonly material: THREE.MeshBasicMaterial;
    private readonly texture: THREE.DataTexture;
    private instanced: THREE.InstancedMesh;
    private laid = 0;
    private disposed = false;

    constructor(name: string, opacity: number, capacity = 8) {
        this.group.name = `${name}-group`;
        this.texture = contactShadowTexture();
        this.geometry = new THREE.PlaneGeometry(1, 1);
        this.geometry.rotateX(-Math.PI / 2);
        this.material = new THREE.MeshBasicMaterial({
            color: 0x000000,
            alphaMap: this.texture,
            transparent: true,
            opacity,
            depthWrite: false,
        });
        this.instanced = this.build(name, Math.max(1, capacity));
        this.instanced.count = 0;
    }

    /** The one mesh drawn now: for a pass that must not see it (GTAO) and a spec. */
    get mesh(): THREE.InstancedMesh {
        return this.instanced;
    }

    /** Blobs laid now. */
    get count(): number {
        return this.instanced.count;
    }

    get opacity(): number {
        return this.material.opacity;
    }

    setOpacity(opacity: number): void {
        this.material.opacity = opacity;
    }

    /** Every blob, at once. */
    set(blobs: readonly ContactBlob[]): void {
        this.begin();
        for (const blob of blobs) this.push(blob.x, blob.y, blob.z, blob.w, blob.d, blob.yaw);
        this.end();
    }

    begin(): void {
        this.laid = 0;
    }

    push(x: number, y: number, z: number, w: number, d: number, yaw?: number): void {
        if (this.disposed || !(w > 0) || !(d > 0)) return;
        if (this.laid >= this.instanced.instanceMatrix.count) this.grow();
        position.set(x, y, z);
        if (yaw === undefined || yaw === 0) rotation.identity();
        else rotation.setFromAxisAngle(UP, yaw);
        scale.set(w, 1, d);
        this.instanced.setMatrixAt(this.laid, matrix.compose(position, rotation, scale));
        this.laid += 1;
    }

    end(): void {
        if (this.disposed) return;
        this.instanced.count = this.laid;
        this.instanced.instanceMatrix.needsUpdate = true;
        this.instanced.visible = this.laid > 0;
    }

    /** The blob at `index` as laid: its centre and size (for a spec and the probe). */
    blobAt(index: number): { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly d: number; readonly yaw: number } | null {
        if (index < 0 || index >= this.instanced.count) return null;
        this.instanced.getMatrixAt(index, matrix);
        matrix.decompose(position, rotation, scale);
        const yaw = 2 * Math.atan2(rotation.y, rotation.w);
        return { x: position.x, y: position.y, z: position.z, w: scale.x, d: scale.z, yaw: Math.abs(yaw) < 1e-12 ? 0 : yaw };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        this.instanced.dispose();
        this.geometry.dispose();
        this.material.dispose();
        this.texture.dispose();
    }

    private build(name: string, capacity: number): THREE.InstancedMesh {
        const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        mesh.name = name;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        // The blobs move every draw (the actors): their bounds are never worth keeping.
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        return mesh;
    }

    /** Twice the room, the blobs laid so far kept. */
    private grow(): void {
        const old = this.instanced;
        const next = this.build(old.name, old.instanceMatrix.count * 2);
        for (let i = 0; i < this.laid; i++) {
            old.getMatrixAt(i, matrix);
            next.setMatrixAt(i, matrix);
        }
        next.count = this.laid;
        old.removeFromParent();
        // The geometry and material are shared: only the old instance buffer goes.
        old.dispose();
        this.instanced = next;
    }
}
