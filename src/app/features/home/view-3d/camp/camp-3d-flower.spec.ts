import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { flowerPoseFor } from '../../config/flower-pose.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { FlowerLook } from '../../../../shared/lib/garden/garden';
import {
    FLOWER_PLANT_CELL,
    dressFlowerModel,
    flowerCellOffsets,
    flowerFootprints,
    flowerHeads,
    plantPerCell,
    poseFlowerHead,
    tintPetals,
} from './camp-3d-flower';

/**
 * A bloom file's tree as the art order ships it, under the library's root
 * (scale 0.5): `stem` and one head node per flower head, each holding
 * `petals` and, when asked, a `center` in the stem's material.
 */
function bloomModel(headCount = 1, withCenter = false): {
    root: THREE.Group;
    head: THREE.Object3D;
    heads: THREE.Object3D[];
    petals: THREE.Mesh;
    stem: THREE.Mesh;
    centers: THREE.Mesh[];
} {
    const root = new THREE.Group();
    root.scale.setScalar(0.5);
    const plant = new THREE.Group();
    plant.name = 'flower_rose';
    const stemMaterial = new THREE.MeshStandardMaterial({ name: 'stem' });
    const stem = new THREE.Mesh(new THREE.BoxGeometry(), stemMaterial);
    stem.name = 'stem';
    plant.add(stem);
    const heads: THREE.Object3D[] = [];
    const petalMeshes: THREE.Mesh[] = [];
    const centers: THREE.Mesh[] = [];
    for (let i = 0; i < headCount; i++) {
        const head = new THREE.Object3D();
        head.name = i === 0 ? 'head' : `head_${i + 1}`;
        head.position.set(i * 0.3 - 0.3, 0.8, 0);
        const petals = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: 'petals', color: 0xffffff }));
        petals.name = 'petals';
        head.add(petals);
        if (withCenter) {
            const center = new THREE.Mesh(new THREE.BoxGeometry(), stemMaterial);
            center.name = 'center';
            head.add(center);
            centers.push(center);
        }
        plant.add(head);
        heads.push(head);
        petalMeshes.push(petals);
    }
    root.add(plant);
    return { root, head: heads[0], heads, petals: petalMeshes[0], stem, centers };
}

function look(stage: FlowerLook['stage'], tint = 0xd8503c): FlowerLook {
    return { stage, colour: 'red', tint, scale: 1, alpha: 1, still: false, glint: false, damp: false, radiant: false };
}

const tinted = (source: THREE.Material, tint: number): THREE.Material => {
    const copy = source.clone() as THREE.MeshStandardMaterial;
    copy.color.multiply(new THREE.Color(tint));
    return copy;
};

describe('a flower model posed for its stage (art order §3)', () => {
    it('leaves a bloom as authored', () => {
        const { root, head } = bloomModel();
        poseFlowerHead(root, 'bloom', 'rose');
        expect(head.scale.toArray()).toEqual([1, 1, 1]);
        expect(head.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    });

    it('scales a bud\'s head toward its pivot and raises it by the species\' lift', () => {
        const { root, head } = bloomModel();
        poseFlowerHead(root, 'bud', 'mum');
        expect(head.scale.x).toBeCloseTo(flowerPoseFor('mum').budScale, 12);
        expect(head.position.y).toBe(0.8);

        const lifted = bloomModel();
        poseFlowerHead(lifted.root, 'bud', 'lily');
        expect(flowerPoseFor('lily').budLift).toBeGreaterThan(0);
        expect(lifted.head.position.y).toBeCloseTo(0.8 + flowerPoseFor('lily').budLift, 12);
    });

    it('tips a wilt forward toward +Z, less on a species with several heads', () => {
        const single = bloomModel();
        poseFlowerHead(single.root, 'wilted', 'rose');
        expect(single.head.rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(flowerPoseFor('rose').wiltDegrees), 12);
        // Forward: the top of the head moves toward the camera.
        const top = new THREE.Vector3(0, 1, 0).applyQuaternion(single.head.quaternion);
        expect(top.z).toBeGreaterThan(0);

        const cluster = bloomModel();
        poseFlowerHead(cluster.root, 'wilted', 'daisy');
        expect(cluster.head.rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(flowerPoseFor('daisy').wiltDegrees), 12);
        expect(flowerPoseFor('daisy').wiltDegrees).toBeLessThan(flowerPoseFor('rose').wiltDegrees);
    });

    it('poses every head node, head, head_2, head_3, each about its own pivot', () => {
        const { root, heads } = bloomModel(3);
        expect(flowerHeads(root).map(head => head.name)).toEqual(['head', 'head_2', 'head_3']);
        poseFlowerHead(root, 'wilted', 'daisy');
        for (const head of heads) expect(head.rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(flowerPoseFor('daisy').wiltDegrees), 12);
        expect(heads.map(head => head.position.x)).toEqual([-0.3, 0, 0.3]);
    });

    it('lifts each head of a bud by its own row where the heads differ', () => {
        const { root, heads } = bloomModel(3);
        poseFlowerHead(root, 'bud', 'daisy');
        const lifts = flowerPoseFor('daisy').budLiftByHead ?? {};
        expect(Object.keys(lifts).length).toBeGreaterThan(1);
        for (const head of heads) {
            expect(head.scale.x).toBeCloseTo(flowerPoseFor('daisy').budScale, 12);
            expect(head.position.y).toBeCloseTo(0.8 + (lifts[head.name] ?? 0), 12);
        }
    });

    it('moves a head\'s center with it', () => {
        const { root, centers } = bloomModel(1, true);
        poseFlowerHead(root, 'wilted', 'rose');
        root.updateMatrixWorld(true);
        // The center hangs under its head, so its world matrix carries the tip.
        expect(new THREE.Quaternion().setFromRotationMatrix(centers[0].matrixWorld).x).toBeGreaterThan(0);
    });

    it('leaves a node that only starts with head alone', () => {
        const { root } = bloomModel();
        const header = new THREE.Object3D();
        header.name = 'headdress';
        root.add(header);
        poseFlowerHead(root, 'wilted', 'rose');
        expect(header.rotation.x).toBe(0);
    });

    it('does nothing to a seed or sprout, which have no head', () => {
        const root = new THREE.Group();
        const soil = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: 'soil' }));
        root.add(soil);
        expect(() => poseFlowerHead(root, 'wilted', 'rose')).not.toThrow();
    });
});

describe('a flower model\'s petals tinted', () => {
    it('replaces only the material named petals, never editing the shared one', () => {
        const { root, petals, stem } = bloomModel();
        const shared = petals.material as THREE.MeshStandardMaterial;
        const stemMaterial = stem.material;
        tintPetals(root, 0x5a86e0, tinted);
        expect(petals.material).not.toBe(shared);
        expect((petals.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x5a86e0);
        expect(shared.color.getHex()).toBe(0xffffff);
        expect(stem.material).toBe(stemMaterial);
    });

    it('leaves a center untinted: it carries the stem\'s material, not petals', () => {
        const { root, centers, stem } = bloomModel(2, true);
        tintPetals(root, 0x5a86e0, tinted);
        for (const center of centers) expect(center.material).toBe(stem.material);
    });

    it('asks the source once per mesh, so the props can share one copy per color', () => {
        const { root } = bloomModel();
        const source = vi.fn(tinted);
        tintPetals(root, 0xf09ac0, source);
        expect(source).toHaveBeenCalledTimes(1);
        expect(source.mock.calls[0][1]).toBe(0xf09ac0);
    });
});

describe('one plant per cell of a bed', () => {
    it('lays the cells out row by row, a cell apart, about the bed center', () => {
        expect(flowerCellOffsets({ w: 1, h: 1 }, 0.5)).toEqual([{ x: 0, z: 0 }]);
        expect(flowerCellOffsets({ w: 2, h: 2 }, 0.5)).toEqual([
            { x: -0.25, z: -0.25 }, { x: 0.25, z: -0.25 },
            { x: -0.25, z: 0.25 }, { x: 0.25, z: 0.25 },
        ]);
    });

    it('leaves a 1×1 bed with its one plant', () => {
        const { root } = bloomModel();
        plantPerCell(root, { w: 1, h: 1 });
        expect(root.children.map(child => child.name)).toEqual(['flower_rose']);
    });

    it('stands four plants on a 2×2 bed, offsets in the root\'s own scale, geometry shared', () => {
        const { root, stem } = bloomModel();
        plantPerCell(root, { w: 2, h: 2 });
        expect(root.children).toHaveLength(4);
        const cell = CAMP_3D.worldPerPx * 16;
        // World offset = local offset × the root's 0.5.
        const world = root.children.map(child => [child.position.x * 0.5, child.position.z * 0.5]);
        expect(world).toEqual([[-cell / 2, -cell / 2], [cell / 2, -cell / 2], [-cell / 2, cell / 2], [cell / 2, cell / 2]]);
        expect(root.children.map(child => child.userData[FLOWER_PLANT_CELL])).toEqual([0, 1, 2, 3]);
        const stems: THREE.Mesh[] = [];
        root.traverse(child => { if (child.name === 'stem') stems.push(child as THREE.Mesh); });
        expect(stems).toHaveLength(4);
        for (const copy of stems) expect(copy.geometry).toBe(stem.geometry);
    });

    it('dresses before copying, so every plant of a wilted bed is posed and tinted', () => {
        const { root } = bloomModel();
        dressFlowerModel(root, look('wilted', 0x8a8a8a), 'rose', { w: 2, h: 2 }, tinted);
        const heads: THREE.Object3D[] = [];
        const petals: THREE.Mesh[] = [];
        root.traverse(child => {
            if (child.name === 'head') heads.push(child);
            if (child.name === 'petals') petals.push(child as THREE.Mesh);
        });
        expect(heads).toHaveLength(4);
        for (const head of heads) expect(head.rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(flowerPoseFor('rose').wiltDegrees), 12);
        for (const mesh of petals) expect((mesh.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x8a8a8a);
    });
});

describe('a bed\'s shade on the ground', () => {
    it('lies under each plant, not over the whole bed', () => {
        const { root } = bloomModel();
        root.position.set(3, 0.2, -1);
        dressFlowerModel(root, look('bloom'), 'rose', { w: 2, h: 2 }, tinted);
        root.userData['flower'] = 'bloom';
        const cell = CAMP_3D.worldPerPx * CELL_PX;
        const shade = flowerFootprints(root)!;
        expect(shade).toHaveLength(4);
        expect(shade[0].x).toBeCloseTo(3 - cell / 2);
        expect(shade[3].z).toBeCloseTo(-1 + cell / 2);
        for (const spot of shade) {
            expect(spot.y).toBeCloseTo(0.2);
            expect(spot.w).toBeLessThan(cell);
        }
    });

    it('is one spot under a single plant, and nothing for what is not a flower', () => {
        const { root } = bloomModel();
        expect(flowerFootprints(root)).toBeNull();
        root.userData['flower'] = 'seed';
        expect(flowerFootprints(root)).toHaveLength(1);
    });
});
