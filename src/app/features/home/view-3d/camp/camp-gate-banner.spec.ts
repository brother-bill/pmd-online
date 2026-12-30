import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HIDDEN_FROM_AO } from '../../../../shared/lib/three/hidden-from-ao';
import { GATE_BANNER_GROUP } from '../../config/gate-banner.config';
import { CampGateBanner } from './camp-gate-banner';

/** The Guild's banner at the camp's gate, in 3D (doc 102 §4 idea 6). */
describe('CampGateBanner', () => {
    it('stands the picture on its point at the camp\'s own size, lit and shadowed, and leaves nothing behind', () => {
        const scene = new THREE.Scene();
        const picture = Object.assign(document.createElement('canvas'), { width: 32, height: 64 });
        const heightAt = vi.fn(() => 0.25);
        const banner = new CampGateBanner({ scene, field: { worldPerPx: 1 / 32, heightAt } }, picture, { x: 320, y: 160 });
        const mesh = scene.getObjectByName(GATE_BANNER_GROUP)!.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
        expect(heightAt).toHaveBeenCalledWith(320, 160);
        scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(mesh);
        expect(box.min.toArray()).toEqual([9.5, 0.25, 5]);
        expect(box.max.toArray()).toEqual([10.5, 2.25, 5]);
        expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
        expect(mesh.material.map!.image).toBe(picture);
        // Cut out of a card, it would leave a dark box in the ambient occlusion.
        expect(scene.children[0].userData[HIDDEN_FROM_AO]).toBe(true);
        const freed = [mesh.geometry, mesh.material, mesh.material.map!].map(each => vi.spyOn(each as THREE.BufferGeometry, 'dispose'));
        banner.dispose();
        expect(scene.children).toEqual([]);
        for (const dispose of freed) expect(dispose).toHaveBeenCalledOnce();
    });
});
