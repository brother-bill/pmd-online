import * as THREE from 'three';

import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import type { CampWorld } from './camp-world';

/**
 * The camp's ground as ONE mesh (ticket #3338): the slice's terrain, vertex
 * coloured (grass, dirt, rock, sand and mud blended by the world's rules,
 * no texture and so no tiling), lit by Lambert, receiving the sun's shadow.
 *
 * The grid is a tensor grid: one vertex per heightmap texel corner across
 * the camp, so the ground drawn under the walker is the heightfield's own
 * (step 3's painting drape had the same rule; this replaces it), and
 * `coarseStep` apart outside it, out to `size`. One geometry, one
 * material, one draw call.
 */

export interface CampGround {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
    dispose(): void;
}

export interface CampGroundOptions {
    /** The mesh's side, world units, centred on the camp. */
    readonly size: number;
    /** Vertex spacing outside the camp. */
    readonly coarseStep: number;
}

/**
 * Grid lines along one axis: `coarse` apart from `from` to the camp's
 * `lo`, every `fine` across the camp, then `coarse` again to `to`. The
 * camp's own lines are exact multiples of `fine` from `lo`.
 */
export function gridLines(from: number, lo: number, hi: number, to: number, fine: number, coarse: number): number[] {
    const lines: number[] = [];
    const before = Math.max(0, Math.ceil((lo - from) / coarse));
    for (let k = before; k >= 1; k--) lines.push(lo - k * coarse);
    const steps = Math.round((hi - lo) / fine);
    for (let k = 0; k <= steps; k++) lines.push(lo + k * fine);
    const after = Math.max(0, Math.ceil((to - hi) / coarse));
    for (let k = 1; k <= after; k++) lines.push(hi + k * coarse);
    return lines;
}

export function buildCampGround(world: CampWorld, options: CampGroundOptions): CampGround {
    const { camp, centre, field } = world;
    const fine = field.texelPx * field.worldPerPx;
    const half = options.size / 2;
    const xs = gridLines(centre.x - half, camp.x0, camp.x1, centre.x + half, fine, options.coarseStep);
    const zs = gridLines(centre.z - half, camp.z0, camp.z1, centre.z + half, fine, options.coarseStep);
    const cols = xs.length;
    const rows = zs.length;

    const positions = new Float32Array(cols * rows * 3);
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const at = (j * cols + i) * 3;
            positions[at] = xs[i];
            positions[at + 1] = world.heightAt(xs[i], zs[j]);
            positions[at + 2] = zs[j];
        }
    }
    const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let n = 0;
    for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
            const a = j * cols + i;
            const b = a + cols;
            // Counter-clockwise seen from above (+y): a → b → a+1, b → b+1 → a+1.
            index[n++] = a; index[n++] = b; index[n++] = a + 1;
            index[n++] = b; index[n++] = b + 1; index[n++] = a + 1;
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeVertexNormals();

    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const colours = new Float32Array(cols * rows * 3);
    const colour = new THREE.Color();
    for (let v = 0; v < cols * rows; v++) {
        world.groundColour(positions[v * 3], positions[v * 3 + 2], 1 - normals.getY(v), colour);
        colours[v * 3] = colour.r;
        colours[v * 3 + 1] = colour.g;
        colours[v * 3 + 2] = colour.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'camp-3d-ground';
    mesh.receiveShadow = true;
    return { mesh, dispose: () => disposeObject(mesh) };
}
