import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { FLOWER_SWAY } from '../../config/flower-sway.config';
import { flowerPoseFor } from '../../config/flower-pose.config';
import { campWindGust } from '../../lib/flower-sway';
import type { FlowerLook } from '../../../../shared/lib/garden/garden';
import { dressFlowerModel } from './camp-3d-flower';
import { CampFlowerSway } from './camp-3d-flower-sway';

/** A bloom file's tree under the library's root: `stem`, and heads each holding `petals` and a `center`. */
function bloomModel(headCount: number): { root: THREE.Group; heads: THREE.Object3D[]; stem: THREE.Mesh; centers: THREE.Mesh[] } {
    const root = new THREE.Group();
    root.scale.setScalar(0.5);
    const plant = new THREE.Group();
    plant.name = 'flower_daisy';
    const stemMaterial = new THREE.MeshStandardMaterial({ name: 'stem' });
    const stem = new THREE.Mesh(new THREE.BoxGeometry(), stemMaterial);
    stem.name = 'stem';
    plant.add(stem);
    const heads: THREE.Object3D[] = [];
    const centers: THREE.Mesh[] = [];
    for (let i = 0; i < headCount; i++) {
        const head = new THREE.Object3D();
        head.name = i === 0 ? 'head' : `head_${i + 1}`;
        head.position.set(i * 0.3 - 0.3, 0.4, 0);
        const petals = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: 'petals' }));
        petals.name = 'petals';
        const center = new THREE.Mesh(new THREE.BoxGeometry(), stemMaterial);
        center.name = 'center';
        head.add(petals, center);
        plant.add(head);
        heads.push(head);
        centers.push(center);
    }
    root.add(plant);
    return { root, heads, stem, centers };
}

/** The shared sprout's tree: one `soil` mesh, soil and shoot together, no head. */
function sproutModel(): { root: THREE.Group; soil: THREE.Mesh } {
    const root = new THREE.Group();
    root.scale.setScalar(0.5);
    const plant = new THREE.Group();
    plant.name = 'flower_sprout';
    const soil = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: 'soil' }));
    soil.name = 'soil';
    plant.add(soil);
    root.add(plant);
    return { root, soil };
}

function look(stage: FlowerLook['stage']): FlowerLook {
    const still = stage === 'seed' || stage === 'wilted';
    return { stage, colour: 'red', tint: 0xffffff, scale: 1, alpha: 1, still, glint: false, damp: false, radiant: false };
}

const keep = (source: THREE.Material): THREE.Material => source;
const AT = { x: 3, z: -2 };

/** The lean about Z a head carries now, degrees (its rest is upright here). */
function leanOf(node: THREE.Object3D): number {
    const euler = new THREE.Euler().setFromQuaternion(node.quaternion, 'XYZ');
    expect(euler.x).toBeCloseTo(0, 12);
    expect(euler.y).toBeCloseTo(0, 12);
    return THREE.MathUtils.radToDeg(euler.z);
}

describe('a flower model in the camp\'s wind (CampFlowerSway)', () => {
    it('leans every head about its own pivot across X only, each out of step, its center with it', () => {
        const { root, heads, stem, centers } = bloomModel(3);
        dressFlowerModel(root, look('bloom'), 'daisy', { w: 1, h: 1 }, keep);
        const pivots = heads.map(head => head.position.clone());
        const sway = new CampFlowerSway();
        sway.add(root, look('bloom'), 'daisy', 'bed-1', AT);
        expect(sway.nodeCount).toBe(3);
        sway.step(2.5, 1);
        const leans = heads.map(leanOf);
        expect(leans.every(lean => lean !== 0)).toBe(true);
        expect(new Set(leans.map(lean => lean.toFixed(6))).size).toBe(3);
        // Turned about the pivot: the node has not moved, and the center is still its child.
        heads.forEach((head, i) => expect(head.position.toArray()).toEqual(pivots[i].toArray()));
        centers.forEach((center, i) => expect(center.parent).toBe(heads[i]));
        expect(stem.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    });

    it('stays inside each head\'s range and the swing\'s maximum, over the gust\'s whole cycle', () => {
        const { root, heads } = bloomModel(3);
        dressFlowerModel(root, look('bloom'), 'daisy', { w: 1, h: 1 }, keep);
        const sway = new CampFlowerSway();
        sway.add(root, look('bloom'), 'daisy', 'bed-1', AT);
        let reached = 0;
        for (let t = 0; t < 30; t += 0.05) {
            sway.step(t, 1);
            for (const head of heads) {
                const lean = leanOf(head);
                expect(Math.abs(lean)).toBeLessThanOrEqual(FLOWER_SWAY.degrees.max + 1e-9);
                reached = Math.max(reached, Math.abs(lean));
            }
            // The daisy's third head touches the cell's +X side: it may lean only 1 degree toward it (a negative lean).
            expect(leanOf(heads[2])).toBeGreaterThanOrEqual(-1 - 1e-9);
        }
        expect(reached).toBeGreaterThan(FLOWER_SWAY.degrees.min * 0.65);
    });

    it('is the same motion for the same bed on every client, and a different one for another bed', () => {
        const a = bloomModel(2);
        const b = bloomModel(2);
        const c = bloomModel(2);
        for (const model of [a, b, c]) dressFlowerModel(model.root, look('bloom'), 'tulip', { w: 1, h: 1 }, keep);
        const sway = new CampFlowerSway();
        sway.add(a.root, look('bloom'), 'tulip', 'bed-1', AT);
        sway.add(b.root, look('bloom'), 'tulip', 'bed-1', AT);
        sway.add(c.root, look('bloom'), 'tulip', 'bed-2', AT);
        sway.step(4.2, 1);
        expect(a.heads.map(head => head.quaternion.toArray())).toEqual(b.heads.map(head => head.quaternion.toArray()));
        expect(a.heads.map(head => head.quaternion.toArray())).not.toEqual(c.heads.map(head => head.quaternion.toArray()));
    });

    it('rides the camp\'s gust: the same head leans further in a stronger gust', () => {
        expect(campWindGust(0, 0, 0)).toBeCloseTo(0.65, 12);
        for (let t = 0; t < 20; t += 0.37) {
            const gust = campWindGust(t, AT.x, AT.z);
            expect(gust).toBeGreaterThanOrEqual(0.3 - 1e-9);
            expect(gust).toBeLessThanOrEqual(1 + 1e-9);
        }
        const full = bloomModel(1);
        const half = bloomModel(1);
        for (const model of [full, half]) dressFlowerModel(model.root, look('bloom'), 'rose', { w: 1, h: 1 }, keep);
        const strong = new CampFlowerSway();
        strong.add(full.root, look('bloom'), 'rose', 'bed-1', AT);
        const weak = new CampFlowerSway();
        weak.add(half.root, look('bloom'), 'rose', 'bed-1', AT);
        // `wind` is the scene's uWind: half of it, half the lean.
        strong.step(1.7, 1);
        weak.step(1.7, 0.5);
        expect(leanOf(full.heads[0])).not.toBe(0);
        expect(leanOf(half.heads[0])).toBeCloseTo(leanOf(full.heads[0]) / 2, 9);
    });

    it('keeps a bud\'s pose and swings it less; holds a wilt and a seed still', () => {
        const bud = bloomModel(1);
        dressFlowerModel(bud.root, look('bud'), 'rose', { w: 1, h: 1 }, keep);
        const bloom = bloomModel(1);
        dressFlowerModel(bloom.root, look('bloom'), 'rose', { w: 1, h: 1 }, keep);
        const posed = { scale: bud.heads[0].scale.clone(), position: bud.heads[0].position.clone() };
        const sway = new CampFlowerSway();
        sway.add(bud.root, look('bud'), 'rose', 'bed-1', AT);
        sway.add(bloom.root, look('bloom'), 'rose', 'bed-1', AT);
        sway.step(3.1, 1);
        expect(bud.heads[0].scale.toArray()).toEqual(posed.scale.toArray());
        expect(bud.heads[0].position.toArray()).toEqual(posed.position.toArray());
        expect(bud.heads[0].scale.x).toBeCloseTo(flowerPoseFor('rose').budScale, 12);
        expect(Math.abs(leanOf(bud.heads[0]))).toBeCloseTo(Math.abs(leanOf(bloom.heads[0])) * FLOWER_SWAY.budFactor, 9);

        const wilt = bloomModel(2);
        dressFlowerModel(wilt.root, look('wilted'), 'daisy', { w: 1, h: 1 }, keep);
        const wilted = wilt.heads.map(head => head.quaternion.toArray());
        const still = new CampFlowerSway();
        still.add(wilt.root, look('wilted'), 'daisy', 'bed-2', AT);
        const seed = sproutModel();
        still.add(seed.root, look('seed'), undefined, 'bed-3', AT);
        expect(still.nodeCount).toBe(0);
        still.step(3.1, 1);
        expect(wilt.heads.map(head => head.quaternion.toArray())).toEqual(wilted);
        expect(seed.soil.matrixAutoUpdate).toBe(true);
    });

    it('puts every head back at its pose exactly when the wind stills (Reduce Motion), then does nothing', () => {
        const { root, heads } = bloomModel(3);
        dressFlowerModel(root, look('bloom'), 'daisy', { w: 1, h: 1 }, keep);
        const sway = new CampFlowerSway();
        sway.add(root, look('bloom'), 'daisy', 'bed-1', AT);
        sway.step(5, 1);
        expect(heads.some(head => head.quaternion.w !== 1)).toBe(true);
        sway.step(0, 0);
        for (const head of heads) expect(head.quaternion.toArray()).toEqual([0, 0, 0, 1]);
        // At rest, a still wind touches nothing: a node set by hand stays as it is.
        heads[0].quaternion.set(0, 0, 0.1, 0.995);
        sway.step(0, 0);
        expect(heads[0].quaternion.z).toBe(0.1);
    });

    it('leans a sprout whole, sheared about its feet, on each cell of its bed', () => {
        const { root } = sproutModel();
        dressFlowerModel(root, look('sprout'), undefined, { w: 2, h: 2 }, keep);
        const sway = new CampFlowerSway();
        sway.add(root, look('sprout'), undefined, 'bed-1', AT);
        expect(sway.nodeCount).toBe(4);
        sway.step(2.2, 1);
        const soils: THREE.Mesh[] = [];
        root.traverse(child => {
            if ((child as THREE.Mesh).isMesh) soils.push(child as THREE.Mesh);
        });
        expect(soils).toHaveLength(4);
        for (const soil of soils) {
            expect(soil.matrixAutoUpdate).toBe(false);
            const feet = new THREE.Vector3(0.2, 0, -0.1).applyMatrix4(soil.matrix);
            expect(feet.toArray()).toEqual([0.2, 0, -0.1]);
            const tip = new THREE.Vector3(0, 0.6, 0).applyMatrix4(soil.matrix);
            expect(tip.x).not.toBe(0);
            expect(tip.y).toBeCloseTo(0.6, 12);
            expect(tip.z).toBe(0);
            const degrees = THREE.MathUtils.radToDeg(Math.atan(Math.abs(tip.x) / 0.6));
            expect(degrees).toBeLessThanOrEqual(FLOWER_SWAY.degrees.max * FLOWER_SWAY.sproutFactor + 1e-9);
        }
        expect(new Set(soils.map(soil => soil.matrix.elements[4])).size).toBe(4);
        sway.step(0, 0);
        for (const soil of soils) expect(soil.matrix.elements[4]).toBe(0);
    });

    it('lets go of a model taken down', () => {
        const { root, heads } = bloomModel(1);
        const sway = new CampFlowerSway();
        sway.add(root, look('bloom'), 'rose', 'bed-1', AT);
        sway.remove(root);
        expect(sway.nodeCount).toBe(0);
        sway.step(2, 1);
        expect(heads[0].quaternion.toArray()).toEqual([0, 0, 0, 1]);
    });
});
