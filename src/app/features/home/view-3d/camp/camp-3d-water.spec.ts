import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { SKY_GRADIENT_GLSL, WATER_NORMAL_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL } from '../../../../shared/lib/three/water-shaders';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { CampLook } from './camp-3d-look';
import { foliageUniforms } from './camp-3d-materials';
import { bakePondHeights, CampPond, pondRect } from './camp-3d-water';
import { campWorld } from './camp-world';

/** The camp's pond (ticket #3338): the shared water, coloured by depth over the bowl. */

const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });

describe('CampPond', () => {
    it('draws the shared water\'s waves, sky and ripples, not a copy of them', () => {
        const pond = new CampPond(world);
        const { fragmentShader } = pond.mesh.material;
        for (const chunk of [WATER_WAVES_GLSL, SKY_GRADIENT_GLSL, WATER_RIPPLES_GLSL, WATER_NORMAL_GLSL]) {
            expect(fragmentShader).toContain(chunk);
        }
        expect(fragmentShader).toContain('#include <tonemapping_fragment>');
        expect(fragmentShader).toContain('#include <fog_fragment>');
        pond.dispose();
    });

    it('lies flat at the water line over its bowl, one draw, fogged', () => {
        const pond = new CampPond(world);
        const rect = pondRect(world);
        expect(pond.mesh.position.y).toBe(world.waterY);
        expect(pond.mesh.position.x).toBeCloseTo(world.pond.x, 5);
        expect(pond.mesh.position.z).toBeCloseTo(world.pond.z, 5);
        pond.mesh.geometry.computeBoundingBox();
        const box = pond.mesh.geometry.boundingBox!;
        expect(box.max.x - box.min.x).toBeCloseTo(rect.w, 5);
        expect(box.max.y - box.min.y).toBeCloseTo(0, 9);
        expect(pond.mesh.material.fog).toBe(true);
        expect(pond.mesh.material.depthWrite).toBe(false);
        pond.dispose();
    });

    it('bakes the ground under it, deepest at the bowl\'s middle', () => {
        const texels = 32;
        const { data, min, range } = bakePondHeights(world, texels);
        expect(data).toHaveLength(texels * texels);
        expect(min).toBeLessThan(world.waterY);
        const middle = data[(texels / 2) * texels + texels / 2];
        const corner = data[0];
        expect(middle).toBeLessThan(corner);
        expect(min + (middle / 255) * range).toBeCloseTo(world.heightAt(world.pond.x, world.pond.z), 1);
    });

    it('draws the camp\'s own shore: the bed through the shallows, a darker deep, lapping foam and a soft edge', () => {
        const pond = new CampPond(world, undefined, CAMP_3D.water, 0x112233);
        const { fragmentShader, uniforms } = pond.mesh.material;
        expect(fragmentShader).toContain('col = mix(col, uShore,');
        expect(fragmentShader).toContain('col *= mix(1.0, uDeepShade,');
        expect(fragmentShader).toContain('alpha *= smoothstep(0.0, uSoftEdge, depth);');
        expect((uniforms['uShore'].value as THREE.Color).getHex()).toBe(new THREE.Color(0x112233).getHex());
        const { water } = CAMP_3D;
        expect([uniforms['uShoreDepth'].value, uniforms['uSoftEdge'].value, uniforms['uLapDepth'].value]).toEqual([water.shoreDepth, water.softEdge, water.lapDepth]);
        // The edge is soft over less than the foam: the foam still reads at the waterline.
        expect(water.softEdge).toBeLessThan(water.foamDepth);
        expect(water.lapDepth).toBeGreaterThan(water.foamDepth);
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        look.setTime('night');
        pond.setLook(look);
        expect((uniforms['uShore'].value as THREE.Color).getHex()).toBe(new THREE.Color(water.nightShore).getHex());
        pond.dispose();
        look.dispose();
    });

    it('darkens with the night and follows the sun', () => {
        const pond = new CampPond(world);
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const uniforms = pond.mesh.material.uniforms;
        look.setTime('night');
        pond.setLook(look);
        expect((uniforms['uShallow'].value as THREE.Color).getHex()).toBe(new THREE.Color(CAMP_3D.water.nightShallow).getHex());
        expect((uniforms['uLightDir'].value as THREE.Vector3).equals(look.sunDir)).toBe(true);
        look.setTime('golden');
        pond.setLook(look);
        expect((uniforms['uDeep'].value as THREE.Color).getHex()).toBe(new THREE.Color(CAMP_3D.water.deep).getHex());
        pond.setTime(4.5);
        expect(uniforms['uTime'].value).toBe(4.5);
        expect(uniforms['uHeight'].value).toBeInstanceOf(THREE.DataTexture);
        pond.dispose();
        look.dispose();
    });
});
