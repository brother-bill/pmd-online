import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { FlowerSpecies } from '../../../../shared/config/flower-genetics';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { FlowerLook } from '../../../../shared/lib/garden/garden';

/**
 * A flower bed's model in the camp (doc 31 §2.4, the art order's §3).
 *
 * Every flower file has the same tree: a root `flower_<id>` holding `stem`
 * (or `pad` on the lotus, `soil` on the shared seed and sprout) and a node
 * `head` at the base of the flower head, which holds `petals`. The petals
 * mesh has its own material, named `petals`, drawn white so code can tint
 * it; nothing else is tinted. The seed and sprout have no head and no
 * petals, so only the per-cell copy below applies to them.
 *
 * One file is ONE plant, about one cell across at the registry's scale, so
 * a 2×2 bed stands four plants, one on each cell.
 */

/** The node a bud and a wilt pose, and the material the colour tints. */
export const FLOWER_HEAD_NODE = 'head';
export const FLOWER_PETALS_MATERIAL = 'petals';

/** Where the props get a tinted copy of a petals material (one per source and colour, shared). */
export type PetalsMaterialSource = (source: THREE.Material, tint: number) => THREE.Material;

/**
 * Dress a flower model as `look` says: the head posed for a bud or a wilt,
 * the petals tinted, and one plant per cell of a `cells.w × cells.h` bed.
 * The model is the library's clone, so its materials are shared with every
 * other placement of the same file: the tint REPLACES the petals material
 * with `petals(source, tint)`'s, never edits it.
 */
export function dressFlowerModel(
    model: THREE.Object3D,
    look: FlowerLook,
    species: FlowerSpecies | undefined,
    cells: { readonly w: number; readonly h: number },
    petals: PetalsMaterialSource,
): void {
    poseFlowerHead(model, look.stage, species);
    tintPetals(model, look.tint, petals);
    plantPerCell(model, cells);
}

/** Pose the `head` node for a bud (scaled toward its pivot) or a wilt (tipped forward). */
export function poseFlowerHead(model: THREE.Object3D, stage: FlowerLook['stage'], species: FlowerSpecies | undefined): void {
    const head = model.getObjectByName(FLOWER_HEAD_NODE);
    if (!head) return;
    const pose = CAMP_3D.flowerPose;
    if (stage === 'bud') head.scale.multiplyScalar(pose.budHeadScale);
    if (stage === 'wilted') {
        const cluster = species !== undefined && (pose.clusterSpecies as readonly string[]).includes(species);
        head.rotateX(THREE.MathUtils.degToRad(cluster ? pose.wiltDegreesCluster : pose.wiltDegrees));
    }
}

/** Swap every material named `petals` for its tinted copy. */
export function tintPetals(model: THREE.Object3D, tint: number, petals: PetalsMaterialSource): void {
    model.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(material =>
                material.name === FLOWER_PETALS_MATERIAL ? petals(material, tint) : material);
        } else if (mesh.material?.name === FLOWER_PETALS_MATERIAL) {
            mesh.material = petals(mesh.material, tint);
        }
    });
}

/**
 * The plan offsets, in world units from the bed's centre, of each cell's
 * plant: row by row, `cellWorld` apart.
 */
export function flowerCellOffsets(cells: { readonly w: number; readonly h: number }, cellWorld: number): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (let row = 0; row < cells.h; row++) {
        for (let column = 0; column < cells.w; column++) {
            out.push({ x: (column + 0.5 - cells.w / 2) * cellWorld, z: (row + 0.5 - cells.h / 2) * cellWorld });
        }
    }
    return out;
}

/** The plants of a multi-cell bed carry this in `userData` (their cell's index). */
export const FLOWER_PLANT_CELL = 'flowerCell';

/**
 * One plant per cell: the model's content moved onto the first cell, and a
 * copy of it (geometry and materials shared) on each of the others. The
 * offsets are divided by the model's own scale, which the library set on
 * its root (`MODEL_REGISTRY`'s `scale`). A 1×1 bed is left as it is.
 */
export function plantPerCell(model: THREE.Object3D, cells: { readonly w: number; readonly h: number }): void {
    const offsets = flowerCellOffsets(cells, CAMP_3D.worldPerPx * CELL_PX);
    if (offsets.length <= 1) return;
    const plant = new THREE.Group();
    plant.name = 'flower-plant';
    for (const child of [...model.children]) plant.add(child);
    const scaleX = model.scale.x || 1;
    const scaleZ = model.scale.z || 1;
    offsets.forEach((offset, index) => {
        const copy = index === 0 ? plant : plant.clone(true);
        copy.position.set(offset.x / scaleX, 0, offset.z / scaleZ);
        copy.userData[FLOWER_PLANT_CELL] = index;
        model.add(copy);
    });
}
