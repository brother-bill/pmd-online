import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_BIOMES, campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_WATER } from '../../config/camp-3d-water.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { SKY_GRADIENT_GLSL, WATER_NORMAL_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL } from '../../../../shared/lib/three/water-shaders';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { CampLook } from './camp-3d-look';
import { CAMP_SKY_GLSL } from './camp-3d-sky-glsl';
import { foliageUniforms } from './camp-3d-materials';
import { bakePondHeights, CampPond, pondRect } from './camp-3d-water';
import { campWorld } from './camp-world';

/** The camp's pond (ticket #3338): the shared water, coloured by depth over the bowl, at camp scale (owner 2026-11-24). */

const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });

describe('CampPond', () => {
    it('draws the shared water\'s waves and ripples, not a copy of them, and reflects the camp\'s own sky, not the lake\'s', () => {
        const pond = new CampPond(world);
        const { fragmentShader } = pond.mesh.material;
        for (const chunk of [WATER_WAVES_GLSL, WATER_RIPPLES_GLSL, WATER_NORMAL_GLSL, CAMP_SKY_GLSL]) {
            expect(fragmentShader).toContain(chunk);
        }
        expect(fragmentShader).not.toContain(SKY_GRADIENT_GLSL);
        expect(fragmentShader).toContain('campSky(r)');
        // The dome draws the same one copy.
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        expect(look.sky.material.fragmentShader).toContain(CAMP_SKY_GLSL);
        look.dispose();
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

    it('draws the camp\'s own shore: the bed through the shallows, a darker deep, a wet band, a foam line, lapping foam and a soft edge', () => {
        const pond = new CampPond(world, undefined, CAMP_3D.water, 0x112233);
        const { fragmentShader, uniforms } = pond.mesh.material;
        expect(fragmentShader).toContain('col = mix(col, uShore,');
        expect(fragmentShader).toContain('col *= mix(1.0, uDeepShade,');
        expect(fragmentShader).toContain('float edge = smoothstep(0.0, uSoftEdge, depth);');
        expect(fragmentShader).toContain('float alpha = water + wet * (1.0 - water);');
        expect(fragmentShader).toContain('abs(depth - uFoamDepth');
        expect((uniforms['uShore'].value as THREE.Color).getHex()).toBe(new THREE.Color(0x112233).getHex());
        const { water } = CAMP_3D;
        const { shore } = CAMP_3D_WATER;
        expect([uniforms['uShoreDepth'].value, uniforms['uSoftEdge'].value, uniforms['uLapDepth'].value]).toEqual([water.shoreDepth, shore.softEdge, water.lapDepth]);
        // Wider than the hard rim it replaced (0.03), and the wet band lies inside the fade, where the bed still shows.
        expect(shore.softEdge).toBeGreaterThan(0.03);
        expect(shore.wetDepth).toBeLessThan(shore.softEdge);
        // The foam line lies inside the lapping band, and is a line, not a fill to the waterline.
        expect(water.lapDepth).toBeGreaterThan(water.foamDepth);
        expect(shore.foamWidth).toBeLessThan(water.foamDepth);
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
        expect((uniforms['uSunDir'].value as THREE.Vector3).equals(look.sunDir)).toBe(true);
        const moon = (uniforms['uLightColor'].value as THREE.Color).clone();
        expect(moon.b).toBeGreaterThan(moon.r);
        look.setTime('golden');
        pond.setLook(look);
        expect((uniforms['uDeep'].value as THREE.Color).getHex()).toBe(new THREE.Color(CAMP_3D.water.deep).getHex());
        // The sun path is the light's colour: warm at golden hour, the moon's cool blue by night.
        const sun = uniforms['uLightColor'].value as THREE.Color;
        expect(sun.r).toBeGreaterThan(sun.b);
        // The reflection's sky is the dome's, its glow round the sun and its haze band too.
        for (const key of ['uZenith', 'uHorizon', 'uGround', 'uGlow', 'uHaze'] as const) {
            expect((uniforms[key].value as THREE.Color).equals(look.skyUniforms[key].value), key).toBe(true);
        }
        expect(uniforms['uHazeBand'].value).toBe(look.skyUniforms.uHazeBand.value);
        expect(uniforms['uHazeBand'].value).toBeGreaterThan(0);
        expect((uniforms['uSunDir'].value as THREE.Vector3).equals(look.sunDir)).toBe(true);
        pond.setTime(4.5);
        expect(uniforms['uTime'].value).toBe(4.5);
        expect(uniforms['uHeight'].value).toBeInstanceOf(THREE.DataTexture);
        pond.dispose();
        look.dispose();
    });

    it('draws camp-scale detail from Medium up, the shared normal on Low and the software row: a define, one recompile', () => {
        const pond = new CampPond(world);
        const { material } = pond.mesh;
        expect(material.fragmentShader).toContain('#ifdef CAMP_WATER_DETAIL');
        expect(material.fragmentShader).toContain('vec3 n = waterNormal(vWorld, dist);');
        // Built detailed; the scene applies its setting at once.
        expect(pond.detailed).toBe(true);
        const version = material.version;
        expect(pond.applyGraphics(graphicsPreset('high'))).toBe(false);
        expect(material.version).toBe(version);
        expect(pond.applyGraphics(graphicsPreset('low'))).toBe(true);
        expect(pond.detailed).toBe(false);
        expect(material.version).toBe(version + 1);
        expect(pond.applyGraphics(graphicsPreset('software'))).toBe(false);
        expect(pond.applyGraphics(graphicsPreset('medium'))).toBe(true);
        expect(pond.detailed).toBe(true);
        expect(graphicsPreset('low').foliageDensity).toBeLessThan(CAMP_3D_WATER.detail.fromDensity);
        expect(graphicsPreset('software').foliageDensity).toBeLessThan(CAMP_3D_WATER.detail.fromDensity);
        expect(graphicsPreset('medium').foliageDensity).toBeGreaterThanOrEqual(CAMP_3D_WATER.detail.fromDensity);
        pond.dispose();
    });

    it('fades the detail out with distance, so nothing is left to alias into sparkle far off (WCAG 2.3.1)', () => {
        const { fade } = CAMP_3D_WATER.detail;
        const fragment = new CampPond(world).mesh.material.fragmentShader;
        expect(fragment).toContain(`detailGrad(vWorld.xz) * (1.0 - smoothstep(${fade.from.toFixed(3)}, ${fade.to.toFixed(3)}, dist))`);
        // Fully faded inside the draw distance of every preset that draws it, and never at the camera's own reach.
        expect(fade.to).toBeLessThan(graphicsPreset('medium').drawDistance);
        expect(fade.from).toBeGreaterThan(CAMP_3D.camera.maxDistance);
    });

    it('runs each of the Canyon\'s river tiles along its axis, and leaves still water still', () => {
        const flowOf = (id: string) => {
            const body = { id, rect: { x: 0, z: 0, w: 4, h: 4 }, waterY: world.waterY, inCamp: true };
            const pond = new CampPond(world, body);
            const flow = (pond.mesh.material.uniforms['uFlow'].value as THREE.Vector2).clone();
            pond.dispose();
            return flow;
        };
        const canyon = campBiome('canyon').world.pools;
        expect(canyon.map(pool => pool.id).sort()).toEqual(Object.keys(CAMP_3D_WATER.flows).sort());
        for (const pool of canyon) {
            const flow = flowOf(pool.id);
            expect(flow.length(), pool.id).toBeGreaterThan(0);
            // Along the tile's long side: west to east, and south under the bridge.
            if (pool.w > pool.h) expect(Math.abs(flow.x), pool.id).toBeGreaterThan(Math.abs(flow.y));
            else expect(Math.abs(flow.y), pool.id).toBeGreaterThan(Math.abs(flow.x));
        }
        expect(flowOf('spring-pool').length()).toBe(0);
        expect(new CampPond(world).mesh.material.uniforms['uFlow'].value).toEqual(new THREE.Vector2(0, 0));
        // Every flow names a real pool.
        const ids = new Set(Object.values(CAMP_BIOMES).flatMap(biome => biome?.world.pools.map(pool => pool.id) ?? []));
        for (const id of Object.keys(CAMP_3D_WATER.flows)) expect(ids.has(id), id).toBe(true);
    });

    it('keeps the Spring\'s foam teal, never white (a white rim read as an outline)', () => {
        const foam = new THREE.Color(campBiome('spring').water.foam);
        const hsl = foam.getHSL({ h: 0, s: 0, l: 0 });
        expect(hsl.s).toBeGreaterThan(0.3);
        expect(hsl.l).toBeLessThan(0.75);
        expect(hsl.h * 360).toBeGreaterThan(150);
        expect(hsl.h * 360).toBeLessThan(200);
    });
});
