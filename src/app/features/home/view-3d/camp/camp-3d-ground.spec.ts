import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { buildCampGround, gridLines } from './camp-3d-ground';
import { campWorld } from './camp-world';

/** The camp's ground (ticket #3338): one vertex-coloured mesh, the heightfield's own vertices over the camp. */

const field = campTestField();
const world = campWorld(field, { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });
const fine = field.texelPx * field.worldPerPx;

describe('gridLines', () => {
    it('is coarse outside the camp and one texel apart across it', () => {
        const lines = gridLines(-10, 0, 2, 12, 0.25, 3);
        expect(lines).toEqual([-12, -9, -6, -3, 0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 5, 8, 11, 14]);
    });

    it('needs no coarse lines when the camp fills the span', () => {
        expect(gridLines(0, 0, 1, 1, 0.5, 3)).toEqual([0, 0.5, 1]);
    });
});

describe('buildCampGround', () => {
    const ground = buildCampGround(world, { size: 40, coarseStep: 2.5 });
    const geometry = ground.mesh.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const colour = geometry.getAttribute('color');

    it('is one mesh with one vertex-coloured Lambert material, receiving the sun\'s shadow', () => {
        expect(ground.mesh.name).toBe('camp-3d-ground');
        expect(ground.mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect(ground.mesh.material.vertexColors).toBe(true);
        expect(ground.mesh.material.map).toBeNull();
        expect(ground.mesh.receiveShadow).toBe(true);
        expect(colour.count).toBe(position.count);
    });

    it('stands every vertex on the world, and every camp vertex on a heightfield texel corner', () => {
        let inside = 0;
        for (let i = 0; i < position.count; i++) {
            const x = position.getX(i);
            const z = position.getZ(i);
            expect(position.getY(i)).toBeCloseTo(world.heightAt(x, z), 5);
            if (world.campDistance(x, z) === 0) {
                inside++;
                expect(x / fine).toBeCloseTo(Math.round(x / fine), 5);
                expect(position.getY(i)).toBeCloseTo(field.heightAt(x / field.worldPerPx, z / field.worldPerPx), 5);
            }
        }
        // Every texel corner of the 40×40 test field.
        expect(inside).toBe(41 * 41);
    });

    it('faces up everywhere', () => {
        for (let i = 0; i < normal.count; i++) expect(normal.getY(i)).toBeGreaterThan(0);
    });

    it('frees its geometry and material', () => {
        const geometryDispose = vi.spyOn(geometry, 'dispose');
        const materialDispose = vi.spyOn(ground.mesh.material, 'dispose');
        ground.dispose();
        expect(geometryDispose).toHaveBeenCalled();
        expect(materialDispose).toHaveBeenCalled();
    });
});
