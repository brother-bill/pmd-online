import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { campBiome } from '../../shared/config/camp-biome.config';
import { CampCloudSea, CLOUD_SEA_SIZE, cloudTexture } from './camp-3d-clouds';

/** The sea of cloud under the Cliff's drop (doc 67 §14.7). */
describe('CampCloudSea', () => {
    const clouds = campBiome('cliff').world.drop!.clouds;

    it('is one flat, lit, shadowless plane at its point, as wide as the world round the camp', () => {
        const sea = new CampCloudSea(clouds, new THREE.Vector3(12, -7, 8));
        expect(sea.mesh.position.toArray()).toEqual([12, -7, 8]);
        sea.mesh.geometry.computeBoundingBox();
        const box = sea.mesh.geometry.boundingBox!;
        expect(box.max.y - box.min.y).toBeCloseTo(0, 9);
        expect(box.max.x - box.min.x).toBeCloseTo(CLOUD_SEA_SIZE, 9);
        expect(sea.mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect(sea.mesh.castShadow).toBe(false);
        sea.dispose();
    });

    it('drifts on the clock, and stands still at 0 (reduced motion)', () => {
        const sea = new CampCloudSea(clouds, new THREE.Vector3());
        const map = sea.mesh.material.map!;
        sea.setClock(0);
        expect(map.offset.toArray()).toEqual([0, 0]);
        sea.setClock(30);
        expect(map.offset.x).toBeGreaterThan(0);
        sea.dispose();
    });

    it('tiles seamlessly: its opposite edges match', () => {
        const texture = cloudTexture(clouds.colour, clouds.shade);
        const data = texture.image.data as Uint8Array;
        const side = texture.image.width;
        const at = (i: number, j: number) => data[(j * side + i) * 4];
        let worst = 0;
        for (let k = 0; k < side; k++) {
            worst = Math.max(worst, Math.abs(at(0, k) - at(side - 1, k)), Math.abs(at(k, 0) - at(k, side - 1)));
        }
        expect(worst).toBeLessThan(24);
        texture.dispose();
    });
});
