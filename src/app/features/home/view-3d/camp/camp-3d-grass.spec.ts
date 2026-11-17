import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { GRAPHICS_PRESET_ORDER, graphicsForQuality, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { CampGrass, campGrassShown, grassGround, scatterCampGrass } from './camp-3d-grass';
import { foliageUniforms } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * The camp's grass (ticket #3303 step 7): one instanced draw, seeded by
 * the camp, on grass ground only, and Full's alone.
 */

const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });
const SHARE = 0.1;
const MAX = Math.round(CAMP_3D.grass.tufts * SHARE);

function instances(mesh: THREE.InstancedMesh): THREE.Vector3[] {
    const m = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return new THREE.Vector3().setFromMatrixPosition(m);
    });
}

describe('scatterCampGrass', () => {
    const tufts = scatterCampGrass(world, 'forest', MAX);

    it('grows the same lawn from the same camp, and another from another', () => {
        expect(tufts.length).toBeGreaterThan(MAX / 2);
        expect(scatterCampGrass(world, 'forest', MAX)).toEqual(tufts);
        const other = scatterCampGrass(world, 'beach', MAX);
        expect(other.slice(0, 20)).not.toEqual(tufts.slice(0, 20));
    });

    it('takes nothing from the gameplay RNG, and the scatter nothing from Math.random', () => {
        const gameplay = vi.fn(() => 0.5);
        setGameplayRng(gameplay);
        const random = vi.spyOn(Math, 'random');
        scatterCampGrass(world, 'forest', MAX);
        expect(random).not.toHaveBeenCalled();
        random.mockRestore();
        // Nor does the mesh round it (three draws its object ids from Math.random, not the camp).
        new CampGrass(world, foliageUniforms(), { seed: 'forest', share: SHARE }).dispose();
        expect(gameplay).not.toHaveBeenCalled();
    });

    it('grows on grass ground only: off the yard\'s dirt and the path, out of the pond, off the tree bank', () => {
        const yard = world.yard!;
        let inCamp = 0;
        let outside = 0;
        for (const { x, z } of tufts) {
            expect(grassGround(world, x, z)).toBe(true);
            expect(world.dirtWeight(x, z)).toBeLessThan(0.25);
            expect(world.pondField(x, z)).toBeGreaterThan(1.12);
            expect(world.onBank(x, z)).toBe(false);
            // Never on the yard's square, where the pieces stand.
            expect(x > yard.x0 && x < yard.x1 && z > yard.z0 && z < yard.z1).toBe(false);
            expect(Math.hypot(x - world.centre.x, z - world.centre.z)).toBeLessThanOrEqual(CAMP_3D.grass.reach + 1e-9);
            if (world.campDistance(x, z) === 0) inCamp++;
            else outside++;
        }
        // The walked camp and the hills round it both get a lawn.
        expect([inCamp, outside].every(n => n > 0)).toBe(true);
    });
});

describe('campGrassShown', () => {
    it('is Full\'s alone: Light (Low) draws no grass, Full (High) does, and so do Medium and Ultra', () => {
        expect(campGrassShown(graphicsForQuality('light'))).toBe(false);
        expect(campGrassShown(graphicsForQuality('full'))).toBe(true);
        expect(GRAPHICS_PRESET_ORDER.filter(preset => campGrassShown(graphicsPreset(preset)))).toEqual(['medium', 'high', 'ultra']);
    });
});

describe('CampGrass', () => {
    const grass = new CampGrass(world, foliageUniforms(), { seed: 'forest', share: SHARE });

    it('is one instanced draw: named, opaque, casting no shadow, never frustum culled', () => {
        const { mesh } = grass;
        expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
        expect(mesh.name).toBe('camp-3d-grass');
        expect([mesh.castShadow, mesh.receiveShadow, mesh.frustumCulled]).toEqual([false, true, false]);
        const material = mesh.material as THREE.MeshLambertMaterial;
        expect([material.transparent, material.depthWrite, material.vertexColors]).toEqual([false, true, true]);
        expect(grass.scattered).toBe(scatterCampGrass(world, 'forest', MAX).length);
    });

    it('hides on Light and shows its share on Full, as a thinner lawn of the same tufts', () => {
        grass.applyGraphics(graphicsForQuality('light'));
        expect([grass.count, grass.mesh.visible]).toEqual([0, false]);
        grass.applyGraphics(graphicsForQuality('full'));
        expect(grass.count).toBe(Math.floor(grass.scattered * graphicsPreset('high').foliageDensity));
        expect(grass.mesh.visible).toBe(true);
        const high = instances(grass.mesh);
        grass.applyGraphics(graphicsPreset('ultra'));
        expect(grass.count).toBe(grass.scattered);
        expect(instances(grass.mesh).slice(0, high.length)).toEqual(high);
        // Just under the line: none.
        grass.applyGraphics({ foliageDensity: CAMP_3D.grass.fromDensity - 0.01 });
        expect(grass.count).toBe(0);
    });

    it('stands every tuft on the world\'s ground', () => {
        grass.applyGraphics(graphicsPreset('ultra'));
        // Instance matrices are float32.
        for (const at of instances(grass.mesh)) expect(at.y).toBeCloseTo(world.heightAt(at.x, at.z) - 0.02, 5);
    });

    it('frees its geometry and material', () => {
        const group = new THREE.Group();
        group.add(grass.mesh);
        const geometry = vi.spyOn(grass.mesh.geometry, 'dispose');
        const material = vi.spyOn(grass.mesh.material as THREE.Material, 'dispose');
        grass.dispose();
        expect(geometry).toHaveBeenCalled();
        expect(material).toHaveBeenCalled();
        expect(grass.mesh.parent).toBeNull();
    });
});
