import * as THREE from 'three';

import { flowerLeanRange, FLOWER_LEAN_DEFAULT } from '../../config/flower-sway.config';
import { flowerSwaySeed } from '../../lib/flower-strip-sway';
import {
    campWindGust,
    flowerHeadSway,
    flowerLean,
    flowerSwayShare,
    flowerSwaySpan,
    sproutShear,
    type FlowerHeadSway,
} from '../../lib/flower-sway';
import type { FlowerLeanRange } from '../../lib/flower-pose-fit';
import type { FlowerSpecies } from '../../../../shared/config/flower-genetics';
import type { FlowerLook } from '../../../../shared/lib/garden/garden';
import { flowerHeads } from './camp-3d-flower';

/**
 * The camp's flower models in the wind (`lib/flower-sway.ts` for the
 * numbers): every head node of a bed's model leans across X about its own
 * pivot, and a model with no head (the sprout) leans as a whole, sheared
 * about its feet.
 *
 * **CPU node turns, not a vertex shader.** A head is already a node at its
 * pivot, its `center` moves with it, and three recomputes every node's
 * matrix every frame anyway (nothing in the camp sets `matrixAutoUpdate`
 * off), so a lean is one quaternion per head and the shadow map, the depth
 * pass and every tier's material follow it for free. A shader patch would
 * have to patch the `petals` copies AND the shared `stem` material (a
 * center wears it, so the stem would need a per-vertex weight it does not
 * have), their depth materials too, and would have no instance id to seed
 * from. The cost is in `records/handoffs/2026-11-19-flowers-3d-sway.md`.
 *
 * A head's pose (`poseFlowerHead`: a bud's scale and lift, a wilt's tip) is
 * kept: the lean turns the posed head about its pivot, on top of its rest
 * rotation, and a still wind puts that rest rotation back exactly. A seed
 * and a wilt are never added (`FlowerLook.still`).
 */

interface SwayingHead {
    readonly node: THREE.Object3D;
    /** The head's posed rotation: what a still wind leaves it at. */
    readonly rest: THREE.Quaternion;
    readonly sway: FlowerHeadSway;
    readonly span: FlowerLeanRange;
}

interface ShearedPlant {
    readonly mesh: THREE.Object3D;
    readonly sway: FlowerHeadSway;
    readonly span: FlowerLeanRange;
}

interface SwayingBed {
    readonly x: number;
    readonly z: number;
    readonly heads: readonly SwayingHead[];
    readonly sheared: readonly ShearedPlant[];
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const lean = new THREE.Quaternion();
const shear = new THREE.Matrix4();

export class CampFlowerSway {
    private readonly beds = new Map<THREE.Object3D, SwayingBed>();
    /** Every node is at rest (the last step's wind was still): no work until it blows. */
    private atRest = true;

    /**
     * Sway a dressed flower model (`dressFlowerModel` has posed it and
     * planted one plant a cell): every head node, or, with none, every mesh
     * sheared about its feet. `at` is where the bed stands, world units, for
     * the gust. A still look adds nothing.
     */
    add(
        model: THREE.Object3D,
        look: Pick<FlowerLook, 'stage' | 'still'>,
        species: FlowerSpecies | undefined,
        instanceId: string,
        at: { readonly x: number; readonly z: number },
    ): void {
        const share = flowerSwayShare(look);
        if (share === 0) return;
        const seed = flowerSwaySeed(instanceId);
        const heads: SwayingHead[] = flowerHeads(model).map((node, index) => {
            const sway = flowerHeadSway(seed, index);
            return {
                node,
                rest: node.quaternion.clone(),
                sway,
                span: flowerSwaySpan(flowerLeanRange(species, node.name), sway.degrees, share),
            };
        });
        const sheared: ShearedPlant[] = [];
        if (!heads.length) {
            model.traverse(child => {
                if (!(child as THREE.Mesh).isMesh) return;
                const sway = flowerHeadSway(seed, sheared.length);
                child.matrixAutoUpdate = false;
                child.updateMatrix();
                sheared.push({ mesh: child, sway, span: flowerSwaySpan(FLOWER_LEAN_DEFAULT, sway.degrees, share) });
            });
        }
        if (!heads.length && !sheared.length) return;
        this.beds.set(model, { x: at.x, z: at.z, heads, sheared });
        this.atRest = false;
    }

    /** Stop swaying a model (taken down or replaced), leaving it as it stands. */
    remove(model: THREE.Object3D): void {
        this.beds.delete(model);
    }

    clear(): void {
        this.beds.clear();
    }

    /** The head nodes and sheared plants swaying now: what the budget and a spec count. */
    get nodeCount(): number {
        let count = 0;
        for (const bed of this.beds.values()) count += bed.heads.length + bed.sheared.length;
        return count;
    }

    /**
     * Lean every head for this frame: `seconds` is the scene's `uTime`,
     * `wind` its `uWind` (0 under Reduce Motion, which puts every head back
     * at its pose and then does nothing until the wind blows again).
     */
    step(seconds: number, wind: number): void {
        const still = !(wind > 0);
        if (still && this.atRest) return;
        for (const bed of this.beds.values()) {
            const strength = still ? 0 : wind * campWindGust(seconds, bed.x, bed.z);
            for (const head of bed.heads) {
                const degrees = flowerLean(head.sway, head.span, seconds, strength);
                head.node.quaternion.copy(head.rest);
                if (degrees !== 0) head.node.quaternion.premultiply(lean.setFromAxisAngle(Z_AXIS, THREE.MathUtils.degToRad(degrees)));
            }
            for (const plant of bed.sheared) {
                const k = sproutShear(flowerLean(plant.sway, plant.span, seconds, strength));
                const mesh = plant.mesh;
                // x' = x + k·y in the plant's own frame: the feet (y 0) never move.
                shear.set(
                    1, k, 0, 0,
                    0, 1, 0, 0,
                    0, 0, 1, 0,
                    0, 0, 0, 1,
                );
                mesh.matrix.compose(mesh.position, mesh.quaternion, mesh.scale).multiply(shear);
                mesh.matrixWorldNeedsUpdate = true;
            }
        }
        this.atRest = still;
    }
}
