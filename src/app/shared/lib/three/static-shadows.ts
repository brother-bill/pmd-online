import type * as THREE from 'three';

/**
 * Draws a light's shadow map only when it would come out different.
 *
 * three redraws every shadow map inside every `render()` (`autoUpdate`), and
 * a composer renders the scene more than once a frame (the AO pass's
 * normals), so a camp standing still paid for its shadows again and again.
 * `step` runs once a frame before the draw: it hashes everything the map
 * depends on (the light and its box, and each visible caster's place, shape
 * and cut-out) and asks for a new map only when the hash moved.
 *
 * A caster's world matrix is read as the last draw left it, so a caster that
 * moves has its shadow one frame behind it. What the hash cannot see (an
 * attribute rewritten with no version bump, a shader moving the vertices)
 * calls `invalidate()`; no caster does either today.
 */
export class StaticShadows {
    private last = NaN;
    private hash = 0;
    /** One float and its bits: what is hashed. */
    private readonly float = new Float32Array(1);
    private readonly bits = new Int32Array(this.float.buffer);

    constructor(private readonly shadowMap: Pick<THREE.WebGLShadowMap, 'autoUpdate' | 'needsUpdate'>) {
        shadowMap.autoUpdate = false;
    }

    /** The next `step` draws the map, whatever it finds. */
    invalidate(): void {
        this.last = NaN;
    }

    /** Ask for a new map if `scene`'s casters or `light` changed since the last one. Returns whether it did. */
    step(scene: THREE.Object3D, light: THREE.DirectionalLight): boolean {
        this.hash = 0;
        const { camera, mapSize } = light.shadow;
        for (const { x, y, z } of [light.position, light.target.position]) {
            this.add(x);
            this.add(y);
            this.add(z);
        }
        for (const value of [camera.left, camera.right, camera.top, camera.bottom, camera.near, camera.far, mapSize.x, +light.castShadow]) this.add(value);
        scene.traverseVisible(this.visit);
        if (this.hash === this.last) return false;
        this.last = this.hash;
        this.shadowMap.needsUpdate = true;
        return true;
    }

    private readonly visit = (object: THREE.Object3D): void => {
        const mesh = object as THREE.InstancedMesh;
        if (!mesh.castShadow || !mesh.isMesh) return;
        this.add(mesh.id);
        this.add(mesh.geometry.id);
        if (mesh.isInstancedMesh) {
            this.add(mesh.count);
            this.add(mesh.instanceMatrix.version);
        }
        for (const value of mesh.matrixWorld.elements) this.add(value);
        for (const material of [mesh.material].flat()) {
            this.add(+material.visible);
            // Only a cut-out's picture shows in a shadow, at its strip's frame.
            const map = material.alphaTest > 0 && (material as THREE.MeshLambertMaterial).map;
            if (map) {
                this.add(map.id);
                this.add(map.version);
                this.add(map.offset.x);
                this.add(map.offset.y);
            }
        }
    };

    private add(value: number): void {
        this.float[0] = value;
        const h = Math.imul(this.hash ^ this.bits[0], 0x9e3779b1);
        this.hash = h ^ (h >>> 15);
    }
}
