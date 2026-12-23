import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { flowerPoseFor } from '../../config/flower-pose.config';
import { packFlowers, packHasBud } from '../../../../shared/config/pack-flowers.config';
import { budLiftFor } from '../../lib/flower-pose-fit';
import type { FlowerSpecies } from '../../../../shared/config/flower-genetics';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { FlowerLook } from '../../../../shared/lib/garden/garden';
import type { ContactBlob } from '../../../../shared/lib/three/contact-shadows';

/**
 * A flower bed's model in the camp (doc 31 §2.4, the art order's §3).
 *
 * Every flower file has the same tree. A root `flower_<id>` holds `stem`
 * (`pad` on the lotus, `soil` on the shared seed and sprout) and one or
 * more head nodes, `head`, `head_2`, `head_3` and so on, one per flower
 * head on a plant with several (daisy, cosmos, tulip, bellflower, gracidea,
 * windflower, pansy). Each head node sits at its own pivot: the base of its
 * own petals, or their top for a hanging bellflower bell. It holds a mesh
 * `petals`, whose material `petals` is drawn white so code can tint it, and
 * optionally a mesh `center` (the disc, the stamens, the lip or the pod),
 * which moves with its head and keeps the plant's own `stem` material
 * (`pad` on the lotus), so it is never tinted: only a material named
 * `petals` is. A file with one `head` and no `center` is as valid. The
 * seed and sprout have no head and no petals, so only the per-cell copy
 * below applies to them.
 *
 * One file is ONE plant, about one cell across at the registry's scale, so
 * a 2x2 bed stands four plants, one on each cell.
 *
 * The camp's wind leans each posed head about its pivot, and a sprout as a
 * whole (`camp-3d-flower-sway.ts`), after this file has dressed the model.
 */

/** The head nodes a bud and a wilt pose: `head`, `head_2`, `head_3`, ... */
export const FLOWER_HEAD_NODE = /^head(_\d+)?$/;

/** The material the color tints (a head's `center` keeps its own). */
export const FLOWER_PETALS_MATERIAL = 'petals';

/** Where the props get a tinted copy of a petals material (one per source and color, shared). */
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

/** Every head node of a flower model, in tree order. */
export function flowerHeads(model: THREE.Object3D): THREE.Object3D[] {
    const heads: THREE.Object3D[] = [];
    model.traverse(child => {
        if (FLOWER_HEAD_NODE.test(child.name)) heads.push(child);
    });
    return heads;
}

/**
 * Pose every head node as the species' row says (`flowerPoseFor`): a bud
 * scaled toward its pivot and raised by its lift (`budLiftFor`), a wilt
 * tipped forward about its own pivot. A bud with a file of its own
 * (`packHasBud`) stands as its file has it.
 */
export function poseFlowerHead(model: THREE.Object3D, stage: FlowerLook['stage'], species: FlowerSpecies | undefined): void {
    if (stage !== 'bud' && stage !== 'wilted') return;
    if (packFlowers() && packHasBud(species, stage)) return;
    const pose = flowerPoseFor(species);
    for (const head of flowerHeads(model)) {
        if (stage === 'bud') {
            head.scale.multiplyScalar(pose.budScale);
            head.position.y += budLiftFor(pose, head.name);
        } else {
            head.rotateX(THREE.MathUtils.degToRad(pose.wiltDegrees));
        }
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
 * The plan offsets, in world units from the bed's center, of each cell's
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

/** How much of its cell a plant's own shade covers, across: about its leaves, not the whole cell. */
const PLANT_SHADE_SHARE = 0.5;
const shadeAt = new THREE.Vector3();

/**
 * What a standing flower bed's contact shadow is laid over: one small
 * footprint under each plant, where one over the whole bed would read as a
 * dark tile between plants that stand apart. Null for anything that is not
 * a flower (`userData['flower']`, set as it is stood).
 */
export function flowerFootprints(standing: THREE.Object3D): ContactBlob[] | null {
    if (standing.userData['flower'] === undefined) return null;
    const plants: THREE.Object3D[] = [];
    standing.traverse(child => {
        if (child.userData[FLOWER_PLANT_CELL] !== undefined) plants.push(child);
    });
    const w = CAMP_3D.worldPerPx * CELL_PX * PLANT_SHADE_SHARE;
    return (plants.length ? plants : [standing]).map(plant => {
        const { x, y, z } = plant.getWorldPosition(shadeAt);
        return { x, y, z, w, d: w };
    });
}
